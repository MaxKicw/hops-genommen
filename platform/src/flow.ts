// The flow from docs/FLOW.md: report → request bids automatically → collect bids → grower accepts one.
// Used by the API, the voice agent tools and the WhatsApp chat.
import type { HopOffer, OfferSource } from "../../shared/types.ts";
import {
	type MatchRow,
	type OfferRow,
	db,
	getBuyerRow,
	getBuyers,
	getMatches,
	getOffer,
	insertEvent,
	insertOffer,
	nowIso,
	openBids,
	toOffer,
	updateFarmer,
	upsertFarmer,
} from "./db.ts";
import { isContractRequest, rankBuyers, typeLabel } from "./matching.ts";
import { notifyGrower } from "./messenger.ts";
import { sendMail } from "./notify.ts";
import { eur } from "./pages.ts";
import { normalizePhone } from "./phone.ts";

export class InputError extends Error {}

export const farmerUrl = (origin: string, o: Pick<OfferRow, "farmer_token">) =>
	`${origin}/p/${o.farmer_token}`;

export const offerLine = (o: Pick<HopOffer, "quantityKg" | "variety" | "harvestYear" | "form">) =>
	`${o.quantityKg.toLocaleString("de-DE")} kg ${o.variety}, Ernte ${o.harvestYear}, ${o.form}`;

const alphaDe = (o: HopOffer) =>
	o.alphaPercent !== undefined ? ` Alphasäure: ${o.alphaPercent.toLocaleString("de-DE")} %.` : "";
const alphaEn = (o: HopOffer) =>
	o.alphaPercent !== undefined ? ` Alpha acid: ${o.alphaPercent} %.` : "";

const spoken = (n: number) =>
	n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---------- 1. Report ----------

export type OfferInput = {
	farmerName: string;
	farmerPhone: string;
	region: string;
	variety: string;
	quantityKg: number;
	harvestYear: number;
	form?: string; // default "Rohhopfen": growers deliver dried raw hops
	alphaPercent?: number;
	priceIdeaEurPerKg?: number;
	source: OfferSource;
	whatsappOptIn?: boolean; // agreed on the phone to get messages by WhatsApp
};

export async function createOffer(input: OfferInput, origin: string) {
	const phone = normalizePhone(input.farmerPhone);
	if (!phone) throw new InputError("farmerPhone ist keine gültige Telefonnummer");
	const farmer = await upsertFarmer(phone, input.farmerName);
	if (
		input.whatsappOptIn &&
		(farmer.whatsapp_status === "none" || farmer.whatsapp_status === "pending")
	) {
		await updateFarmer(farmer.id, { whatsapp_status: "opted_in" });
	}

	const row: OfferRow = {
		id: crypto.randomUUID(),
		farmer_name: input.farmerName,
		farmer_phone: phone,
		region: input.region,
		variety: input.variety,
		quantity_kg: input.quantityKg,
		harvest_year: input.harvestYear,
		form: input.form?.trim() || "Rohhopfen",
		price_idea_eur_per_kg: input.priceIdeaEurPerKg ?? null,
		status: "neu",
		farmer_token: crypto.randomUUID(),
		created_at: nowIso(),
		source: input.source,
		farmer_id: farmer.id,
		alpha_percent: input.alphaPercent ?? null,
	};
	await insertOffer(row);

	// Requests go out right away, no approval. Only the sale needs approval (acceptance).
	const offer = toOffer(row);
	const { contacted, skipped } = await requestBids(row, origin);
	const url = farmerUrl(origin, row);
	const greeting =
		input.source === "phone"
			? `Grüß Gott ${offer.farmerName}, danke für Ihren Anruf! `
			: input.source === "whatsapp"
				? "Passt! "
				: "";
	const next = contacted
		? `${contacted} Abnehmer sind angefragt, jedes Gebot kommt sofort hier rein. Verkauft wird erst, wenn Sie ein Gebot annehmen.`
		: "Wir suchen passende Abnehmer und melden uns.";

	await notifyGrower({
		farmerId: farmer.id,
		phone,
		type: "offer_created",
		offerId: offer.id,
		body: `${greeting}Wir haben ${offerLine(offer)}. ${next} Alle Gebote: ${url}`,
		smsBody: contacted
			? `Hops genommen: Danke, ${offer.farmerName}! Wir haben ${offerLine(offer)}. ${contacted} Abnehmer sind angefragt, jedes Gebot kommt per SMS. Verkauft wird erst, wenn Sie ein Gebot annehmen. Alle Gebote: ${url}`
			: `Hops genommen: Danke, ${offer.farmerName}! Wir haben ${offerLine(offer)}. Wir suchen passende Abnehmer und melden uns per SMS. Alle Infos: ${url}`,
	});

	return {
		offer: { ...offer, status: contacted ? ("angefragt" as const) : offer.status },
		farmerUrl: url,
		contacted,
		skipped,
	};
}

// ---------- 2. Request ----------

async function proposeBuyers(offer: HopOffer): Promise<number> {
	const existing = await getMatches(offer.id);
	const alreadyAsked = new Set(
		existing.filter((m) => m.status !== "matched").map((m) => m.buyer_id),
	);
	await db()
		.prepare("DELETE FROM matches WHERE offer_id = ? AND status = 'matched'")
		.bind(offer.id)
		.run();

	const candidates = (await getBuyers()).filter((b) => !alreadyAsked.has(b.id));
	const ranked = rankBuyers(offer, candidates);
	if (!ranked.length) return 0;
	const ts = nowIso();
	await db().batch(
		ranked.map(({ buyer, reason }) =>
			db()
				.prepare(
					`INSERT INTO matches (offer_id, buyer_id, buyer_name, buyer_type, country, channel, contact, reason, status, token, created_at, updated_at)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'matched', ?, ?, ?)`,
				)
				.bind(
					offer.id,
					buyer.id,
					buyer.name,
					buyer.type,
					buyer.country,
					buyer.type === "marktplatz" ? "marketplace" : "email",
					buyer.email ?? null,
					reason,
					crypto.randomUUID(),
					ts,
					ts,
				),
		),
	);
	return ranked.length;
}

/** Automatically after the call, or again after registry changes. Nobody is asked twice. */
export async function requestBids(offerRow: OfferRow, origin: string) {
	const offer = toOffer(offerRow);
	if (offer.status === "verkauft")
		return { contacted: 0, skipped: [] as { buyerName: string; reason: string }[] };
	await proposeBuyers(offer);
	const proposed = (await getMatches(offer.id)).filter((m) => m.status === "matched");
	const sendable = proposed.filter((m) => m.contact);
	const skipped = proposed
		.filter((m) => !m.contact)
		.map((m) => ({ buyerName: m.buyer_name, reason: "keine E-Mail in der Kartei" }));
	const contract = isContractRequest(offer);

	for (const m of sendable) {
		const en = m.country !== "Germany";
		const link = `${origin}/b/${m.token}`;
		const subject = en
			? `${contract ? "Forward contract" : "Offer"}: ${offer.quantityKg} kg ${offer.variety} (${offer.region}, crop ${offer.harvestYear})`
			: `${contract ? "Vertragsanfrage" : "Angebot"}: ${offerLine(offer)} aus der ${offer.region}`;
		const body = en
			? `Hello ${m.buyer_name},\n\na grower from ${offer.region}, Germany, offers ${offer.quantityKg} kg ${offer.variety} (crop ${offer.harvestYear}, ${offer.form}).${alphaEn(offer)}\nWe are collecting bids. You can name your price here, no login needed:\n${link}\n\nBest regards\nHops genommen`
			: `Guten Tag ${m.buyer_name},\n\nein Pflanzer aus der ${offer.region} bietet ${offerLine(offer)} an${contract ? " und sucht dafür einen Abnahmevertrag" : ""}.${alphaDe(offer)}\nWir holen dazu Gebote ein. Ihr Gebot geben Sie hier ab, ohne Anmeldung:\n${link}\n\nViele Grüße\nHops genommen`;
		await sendMail({ offerId: offer.id, to: m.contact!, subject, body });
		await db()
			.prepare("UPDATE matches SET status = 'contacted', updated_at = ? WHERE id = ?")
			.bind(nowIso(), m.id)
			.run();
	}

	if (sendable.length)
		await db()
			.prepare("UPDATE offers SET status = 'angefragt' WHERE id = ? AND status = 'neu'")
			.bind(offer.id)
			.run();
	return { contacted: sendable.length, skipped };
}

// ---------- 3. Collect ----------

export async function placeBid(
	m: MatchRow,
	o: OfferRow,
	bid: { price: number; qty: number; note: string | null },
	origin: string,
): Promise<MatchRow> {
	await db()
		.prepare(
			"UPDATE matches SET status = 'replied', bid_eur_per_kg = ?, bid_quantity_kg = ?, bid_note = ?, bid_at = ?, updated_at = ? WHERE id = ?",
		)
		.bind(bid.price, bid.qty, bid.note, nowIso(), nowIso(), m.id)
		.run();

	const bids = openBids(await getMatches(o.id));
	const best = bids[0];
	const isBest = best?.id === m.id;
	const qty = bid.qty.toLocaleString("de-DE");
	const who = `${m.buyer_name} (${typeLabel(m.buyer_type ?? undefined)})`;
	const url = farmerUrl(origin, o);
	await notifyGrower({
		farmerId: o.farmer_id,
		phone: o.farmer_phone,
		type: "bid_received",
		offerId: o.id,
		matchId: m.id,
		body: `Neues Gebot für Ihre ${o.variety}: ${eur(bid.price)} für ${qty} kg von ${who}.${bids.length > 1 ? (isBest ? " Das ist das beste bisher." : ` Bestes bisher: ${eur(best!.bid_eur_per_kg!)} von ${best!.buyer_name}.`) : ""} Alle Gebote: ${url}`,
		smsBody: `Hops genommen: Neues Gebot für Ihre ${o.variety}: ${eur(bid.price)} für ${qty} kg von ${who}. Alle Gebote: ${url}`,
		buttons: [
			{ id: `accept:${m.id}`, title: "Annehmen" },
			{ id: "bids", title: "Alle Gebote" },
		],
	});
	return {
		...m,
		status: "replied",
		bid_eur_per_kg: bid.price,
		bid_quantity_kg: bid.qty,
		bid_note: bid.note,
	};
}

// ---------- 4. Check ----------

/** What the agent reads out on the phone, also used for STATUS in WhatsApp */
export async function bidsOverview(offers: OfferRow[]) {
	const result = [];
	for (const o of offers) {
		const matches = await getMatches(o.id);
		const bids = openBids(matches);
		const best = bids[0];
		const sold = matches.find((m) => m.status === "accepted");
		const line = offerLine(toOffer(o));
		const text = sold
			? `${line} ist verkauft an ${sold.buyer_name} zu ${spoken(sold.bid_eur_per_kg!)} Euro pro Kilo.`
			: best
				? `Für ${line} gibt es ${bids.length} ${bids.length === 1 ? "Gebot" : "Gebote"}. Das beste: ${spoken(best.bid_eur_per_kg!)} Euro pro Kilo von ${best.buyer_name}.`
				: `Für ${line} gibt es noch kein Gebot.`;
		result.push({ offer: o, text, sold: Boolean(sold), best: sold ? undefined : best, bids });
	}
	return result;
}

// ---------- 5. Accept: the only approval ----------

export type AcceptResult = { ok: true; text: string } | { ok: false; status: number; text: string };

export async function acceptBid(
	o: OfferRow,
	matchId: string,
	origin: string,
): Promise<AcceptResult> {
	const matches = await getMatches(o.id);
	const win = matches.find((m) => String(m.id) === matchId);
	if (o.status !== "verkauft" && (!win || win.status !== "replied" || win.bid_eur_per_kg === null))
		return { ok: false, status: 404, text: "Dieses Gebot gibt es nicht." };

	// Atomic: only one acceptance per offer, even with two clicks at the same time
	const sold = await db()
		.prepare("UPDATE offers SET status = 'verkauft' WHERE id = ? AND status != 'verkauft'")
		.bind(o.id)
		.run();
	if (!sold.meta.changes || !win)
		return { ok: false, status: 409, text: "Dieses Angebot ist bereits verkauft." };

	const losers = matches.filter((m) => m.id !== win.id && m.status === "replied");
	const buyer = win.buyer_id ? await getBuyerRow(win.buyer_id) : null;
	await db().batch([
		db()
			.prepare("UPDATE matches SET status = 'accepted', updated_at = ? WHERE id = ?")
			.bind(nowIso(), win.id),
		db()
			.prepare(
				"UPDATE matches SET status = 'declined', updated_at = ? WHERE offer_id = ? AND id != ? AND status IN ('replied', 'contacted', 'matched')",
			)
			.bind(nowIso(), o.id, win.id),
	]);

	const offer = toOffer(o);
	const price = eur(win.bid_eur_per_kg!);
	const qty = (win.bid_quantity_kg ?? o.quantity_kg).toLocaleString("de-DE");

	// Winner: now gets the grower's contact for fulfilment
	if (win.contact) {
		const en = win.country !== "Germany";
		await sendMail({
			offerId: o.id,
			to: win.contact,
			subject: en
				? `Accepted: ${qty} kg ${o.variety} at ${eur(win.bid_eur_per_kg!, "en")}`
				: `Zuschlag: ${qty} kg ${o.variety} zu ${price}`,
			body: en
				? `Hello ${win.buyer_name},\n\nthe grower has accepted your bid: ${qty} kg ${o.variety} (crop ${o.harvest_year}, ${o.form}) at ${eur(win.bid_eur_per_kg!, "en")}.\nPlease contact the grower to arrange the details:\n${o.farmer_name}, ${o.farmer_phone}\nPlease check the hop certificate when you arrange delivery.\n\nBest regards\nHops genommen`
				: `Guten Tag ${win.buyer_name},\n\nder Pflanzer hat Ihr Gebot angenommen: ${qty} kg ${o.variety}, Ernte ${o.harvest_year}, ${o.form}, zu ${price}.\nBitte melden Sie sich zur Abwicklung direkt beim Pflanzer:\n${o.farmer_name}, ${o.farmer_phone}\nBitte lassen Sie sich bei der Abwicklung das Hopfenzertifikat zeigen.\n\nViele Grüße\nHops genommen`,
		});
	}

	// All other bidders: polite decline
	for (const m of losers.filter((m) => m.contact)) {
		const en = m.country !== "Germany";
		await sendMail({
			offerId: o.id,
			to: m.contact!,
			subject: en
				? `Sold: ${o.variety} from ${o.region}`
				: `Vergeben: ${o.variety} aus der ${o.region}`,
			body: en
				? `Hello ${m.buyer_name},\n\nthank you for your bid. The grower has accepted another offer this time.\n\nBest regards\nHops genommen`
				: `Guten Tag ${m.buyer_name},\n\ndanke für Ihr Gebot. Der Pflanzer hat sich diesmal für ein anderes Angebot entschieden.\n\nViele Grüße\nHops genommen`,
		});
	}

	const contact = [buyer?.phone, win.contact].filter(Boolean).join(", ");
	const soldText = `Verkauft! ${qty} kg ${o.variety} an ${win.buyer_name} zu ${price}. ${win.buyer_name} meldet sich zur Abwicklung bei Ihnen${contact ? ` (Kontakt: ${contact})` : ""}. Übersicht: ${farmerUrl(origin, o)}`;
	await notifyGrower({
		farmerId: o.farmer_id,
		phone: o.farmer_phone,
		type: "offer_sold",
		offerId: o.id,
		matchId: win.id,
		body: soldText,
		smsBody: `Hops genommen: ${soldText}`,
	});

	return {
		ok: true,
		text: `Verkauft: ${offerLine(offer)} an ${win.buyer_name} zu ${price}. ${win.buyer_name} meldet sich zur Abwicklung.`,
	};
}

/** Accept only if the offer belongs to this phone number (phone agent and WhatsApp) */
export async function acceptBidForPhone(
	phone: string | null,
	matchId: number,
	origin: string,
): Promise<AcceptResult> {
	const m =
		phone && Number.isInteger(matchId)
			? await db().prepare("SELECT * FROM matches WHERE id = ?").bind(matchId).first<MatchRow>()
			: null;
	const o = m && (await getOffer(m.offer_id));
	if (!m || !o || o.farmer_phone !== phone)
		return {
			ok: false,
			status: 404,
			text: "Dieses Gebot habe ich unter Ihrer Nummer nicht gefunden.",
		};
	const r = await acceptBid(o, String(m.id), origin);
	await insertEvent({
		type: r.ok ? "accept_confirmed" : "accept_failed",
		farmerId: o.farmer_id ?? undefined,
		offerId: o.id,
		matchId: m.id,
		message: r.text,
		delivery: "none",
	});
	return r;
}
