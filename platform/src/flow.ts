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
	boolToInt,
	insertEvent,
	insertOffer,
	isOpen,
	nowIso,
	openBids,
	toOffer,
	updateFarmer,
	upsertFarmer,
} from "./db.ts";
import { rankBuyers, typeLabel } from "./matching.ts";
import { notifyGrower } from "./messenger.ts";
import { callGrower, sendMail } from "./notify.ts";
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

// The buyer pays 5 % of the purchase sum to hops genommen. The grower pays nothing.
export const COMMISSION_RATE = 0.05;
export const DEFAULT_VALID_DAYS = 14;

const addDays = (iso: string, days: number) =>
	new Date(new Date(iso).getTime() + days * 86_400_000).toISOString();

const sumEur = (n: number, lang: "de" | "en" = "de") =>
	n.toLocaleString(lang === "de" ? "de-DE" : "en-US", { style: "currency", currency: "EUR" });

/** "Wolnzach (Hallertau)" or just "Hallertau" */
export const placeLine = (o: { city?: string | null; region: string }) =>
	o.city ? `${o.city} (${o.region})` : o.region;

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
	city?: string; // town of the farm; empty = from the farmer's profile
	organic?: boolean;
	originSeal?: boolean;
	validDays?: number; // default 14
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
	// The town goes into the farmer's profile, so the next offer (web form, call) can reuse it
	const city = input.city?.trim() || farmer.city || null;
	if (city && city !== farmer.city) await updateFarmer(farmer.id, { city });
	const createdAt = nowIso();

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
		created_at: createdAt,
		source: input.source,
		farmer_id: farmer.id,
		alpha_percent: input.alphaPercent ?? null,
		city,
		organic: boolToInt(input.organic),
		origin_seal: boolToInt(input.originSeal),
		valid_until: addDays(createdAt, input.validDays ?? DEFAULT_VALID_DAYS),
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
	if (!isOpen(offerRow))
		return { contacted: 0, skipped: [] as { buyerName: string; reason: string }[] };
	await proposeBuyers(offer);
	const proposed = (await getMatches(offer.id)).filter((m) => m.status === "matched");
	const sendable = proposed.filter((m) => m.contact);
	const skipped = proposed
		.filter((m) => !m.contact)
		.map((m) => ({ buyerName: m.buyer_name, reason: "keine E-Mail in der Kartei" }));
	const place = placeLine(offerRow);
	const until = new Date(offerRow.valid_until ?? offerRow.created_at).toLocaleDateString("de-DE");
	const untilEn = new Date(offerRow.valid_until ?? offerRow.created_at).toLocaleDateString("en-GB");

	for (const m of sendable) {
		const en = m.country !== "Germany";
		const link = `${origin}/b/${m.token}`;
		const subject = en
			? `Offer: ${offer.quantityKg} kg ${offer.variety} (${place}, crop ${offer.harvestYear})`
			: `Angebot: ${offerLine(offer)} aus ${place}`;
		const body = en
			? `Hello ${m.buyer_name},\n\na grower from ${place}, Germany, offers ${offer.quantityKg} kg ${offer.variety} (crop ${offer.harvestYear}, ${offer.form}).${alphaEn(offer)}${offer.organic ? " Organic." : ""}${offer.originSeal ? " With origin seal." : ""}\nWe are collecting bids until ${untilEn}. You can name your price here, no login needed:\n${link}\n\nBest regards\nHops genommen`
			: `Guten Tag ${m.buyer_name},\n\nein Pflanzer aus ${place} bietet ${offerLine(offer)} an.${alphaDe(offer)}${offer.organic ? " Bio." : ""}${offer.originSeal ? " Mit Herkunftssiegel." : ""}\nWir holen dazu Gebote ein, das Angebot gilt bis ${until}. Ihr Gebot geben Sie hier ab, ohne Anmeldung:\n${link}\n\nViele Grüße\nHops genommen`;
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

/** Marks a match that came from a bid on the open website (unverified buyer) */
export const WEB_BID_REASON = "Gebot über den Marktplatz";

/** Nobody gets a call about a bid at night: 8 to 20 o'clock German time */
export function callAllowed(now = new Date()): boolean {
	const h = Number(
		new Intl.DateTimeFormat("en-GB", {
			hour: "2-digit",
			hourCycle: "h23",
			timeZone: "Europe/Berlin",
		})
			.formatToParts(now)
			.find((p) => p.type === "hour")!.value,
	);
	return h >= 8 && h < 20;
}

export async function placeBid(
	m: MatchRow,
	o: OfferRow,
	bid: { price: number; qty: number; note: string | null },
	origin: string,
	opts: { fromWeb?: boolean } = {},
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
	const kind = typeLabel(m.buyer_type ?? undefined);
	// A bidder from the open website is not verified: their self-typed name never goes into an SMS
	// or into the voice agent (phishing, prompt injection). The grower sees it on the bid page only.
	const who = opts.fromWeb
		? `einem neuen Käufer (${kind}, über die Website)`
		: `${m.buyer_name} (${kind})`;
	const bestName = (b: MatchRow) =>
		b.reason === WEB_BID_REASON ? `einem neuen Käufer` : b.buyer_name;
	const url = farmerUrl(origin, o);

	// Below the grower's price idea: the bid is kept and shown on the grower page, but nobody is
	// woken up for it, no SMS, no call. The price idea itself stays hidden from buyers.
	if (o.price_idea_eur_per_kg !== null && bid.price < o.price_idea_eur_per_kg) {
		await insertEvent({
			type: "bid_below_price_idea",
			farmerId: o.farmer_id ?? undefined,
			offerId: o.id,
			matchId: m.id,
			delivery: "skipped",
		});
		return {
			...m,
			status: "replied",
			bid_eur_per_kg: bid.price,
			bid_quantity_kg: bid.qty,
			bid_note: bid.note,
		};
	}

	await notifyGrower({
		farmerId: o.farmer_id,
		phone: o.farmer_phone,
		type: "bid_received",
		offerId: o.id,
		matchId: m.id,
		body: `Neues Gebot für Ihre ${o.variety}: ${eur(bid.price)} für ${qty} kg von ${who}.${bids.length > 1 ? (isBest ? " Das ist das beste bisher." : ` Bestes bisher: ${eur(best!.bid_eur_per_kg!)} von ${bestName(best!)}.`) : ""} Alle Gebote: ${url}`,
		smsBody: `Hops genommen: Neues Gebot für Ihre ${o.variety}: ${eur(bid.price)} für ${qty} kg von ${who}. Alle Gebote: ${url}`,
		buttons: [
			{ id: `accept:${m.id}`, title: "Annehmen" },
			{ id: "bids", title: "Alle Gebote" },
		],
	});
	// The agent calls the grower about a buyer's first bid (not about changes), only in the daytime
	// Several bids in a row lead to one call, not one each: at most one call per offer in 15 minutes.
	// Only calls that really went out count, a dry run or a failed attempt doesn't
	const recentCall = await db()
		.prepare(
			"SELECT 1 FROM messages WHERE offer_id = ? AND channel = 'call' AND status = 'sent' AND created_at > ? LIMIT 1",
		)
		.bind(o.id, new Date(Date.now() - 15 * 60_000).toISOString())
		.first();
	if (!m.bid_at && !recentCall && callAllowed()) {
		const text = opts.fromWeb
			? `Ein neuer Käufer, ${kind}, bietet über die Website ${eur(bid.price)} für ${qty} kg ${o.variety}.`
			: `${m.buyer_name} bietet ${eur(bid.price)} für ${qty} kg ${o.variety}.`;
		await callGrower({
			offerId: o.id,
			to: o.farmer_phone,
			body: `Rückruf zum neuen Gebot: ${text}`,
			vars: {
				callback_reason: "neues_gebot",
				bid_text: text,
				bid_buyer: opts.fromWeb ? `neuer Käufer (${kind})` : m.buyer_name,
				bid_price: eur(bid.price),
				bid_quantity_kg: String(bid.qty),
				offer_variety: o.variety,
				best_so_far: isBest ? "ja" : "nein",
			},
		});
	}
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
			: o.status === "abgelaufen"
				? `${line} ist abgelaufen. Sie können es über den Link in Ihrer SMS wieder einstellen.`
				: o.status === "zurueckgezogen"
					? `${line} haben Sie zurückgezogen.`
					: best
						? `Für ${line} gibt es ${bids.length} ${bids.length === 1 ? "Gebot" : "Gebote"}. Das beste: ${spoken(best.bid_eur_per_kg!)} Euro pro Kilo von ${best.buyer_name}.`
						: `Für ${line} gibt es noch kein Gebot.`;
		result.push({
			offer: o,
			text,
			sold: Boolean(sold),
			best: sold || !isOpen(o) ? undefined : best,
			bids,
		});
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
	if (o.status === "abgelaufen" || o.status === "zurueckgezogen")
		return {
			ok: false,
			status: 409,
			text: "Dieses Angebot ist nicht mehr aktiv. Stellen Sie es erst wieder ein.",
		};
	const matches = await getMatches(o.id);
	const win = matches.find((m) => String(m.id) === matchId);
	if (o.status !== "verkauft" && (!win || win.status !== "replied" || win.bid_eur_per_kg === null))
		return { ok: false, status: 404, text: "Dieses Gebot gibt es nicht." };

	// Atomic: only one acceptance per offer, even with two clicks at the same time
	const sold = await db()
		.prepare(
			"UPDATE offers SET status = 'verkauft' WHERE id = ? AND status IN ('neu', 'angefragt')",
		)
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
	const qtyKg = win.bid_quantity_kg ?? o.quantity_kg;
	const qty = qtyKg.toLocaleString("de-DE");
	const total = qtyKg * win.bid_eur_per_kg!;
	const commission = total * COMMISSION_RATE;
	const farm = [o.farmer_name, o.city, o.farmer_phone].filter(Boolean).join(", ");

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
				? `Hello ${win.buyer_name},\n\nthe grower has accepted your bid: ${qty} kg ${o.variety} (crop ${o.harvest_year}, ${o.form}) at ${eur(win.bid_eur_per_kg!, "en")}.\nPlease contact the grower directly to arrange delivery and payment:\n${farm}\nPlease check the hop certificate when you arrange delivery.\n\nPurchase total: ${sumEur(total, "en")}. Your commission to hops genommen (5 % of the purchase total, paid by you as the buyer): ${sumEur(commission, "en")}.\n\nBest regards\nHops genommen`
				: `Guten Tag ${win.buyer_name},\n\nder Pflanzer hat Ihr Gebot angenommen: ${qty} kg ${o.variety}, Ernte ${o.harvest_year}, ${o.form}, zu ${price}.\nBitte melden Sie sich zur Abwicklung (Lieferung, Zahlung) direkt beim Pflanzer:\n${farm}\nBitte lassen Sie sich bei der Abwicklung das Hopfenzertifikat zeigen.\n\nKaufsumme: ${sumEur(total)}. Ihre Provision an hops genommen (5 % der Kaufsumme, zahlbar von Ihnen als Käufer): ${sumEur(commission)}.\n\nViele Grüße\nHops genommen`,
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

// ---------- 6. Validity: extend, withdraw, relist (grower page, dashboard) ----------

export type LifecycleResult =
	| { ok: true; text: string }
	| { ok: false; status: number; text: string };

/** +14 days, counted from the current end (or from now, if that has passed) */
export async function extendOffer(o: OfferRow): Promise<LifecycleResult> {
	if (!isOpen(o))
		return { ok: false, status: 409, text: "Nur offene Angebote lassen sich verlängern." };
	const from = o.valid_until && o.valid_until > nowIso() ? o.valid_until : nowIso();
	const until = addDays(from, DEFAULT_VALID_DAYS);
	await db().prepare("UPDATE offers SET valid_until = ? WHERE id = ?").bind(until, o.id).run();
	await insertEvent({
		type: "offer_extended",
		farmerId: o.farmer_id ?? undefined,
		offerId: o.id,
		message: `gültig bis ${until}`,
		delivery: "none",
	});
	return {
		ok: true,
		text: `Angebot verlängert bis ${new Date(until).toLocaleDateString("de-DE")}.`,
	};
}

/** Buyers can no longer bid. Bids stay stored; relisting brings them back */
export async function withdrawOffer(o: OfferRow): Promise<LifecycleResult> {
	if (!isOpen(o))
		return { ok: false, status: 409, text: "Nur offene Angebote lassen sich zurückziehen." };
	await db()
		.prepare(
			"UPDATE offers SET status = 'zurueckgezogen' WHERE id = ? AND status IN ('neu', 'angefragt')",
		)
		.bind(o.id)
		.run();
	await insertEvent({
		type: "offer_withdrawn",
		farmerId: o.farmer_id ?? undefined,
		offerId: o.id,
		delivery: "none",
	});
	return { ok: true, text: "Angebot zurückgezogen. Käufer können nicht mehr bieten." };
}

/** Expired or withdrawn back to open, for another 14 days */
export async function relistOffer(o: OfferRow): Promise<LifecycleResult> {
	if (o.status !== "abgelaufen" && o.status !== "zurueckgezogen")
		return {
			ok: false,
			status: 409,
			text: "Nur abgelaufene oder zurückgezogene Angebote lassen sich wieder einstellen.",
		};
	const asked = (await getMatches(o.id)).some((m) => m.status !== "matched");
	const until = addDays(nowIso(), DEFAULT_VALID_DAYS);
	await db()
		.prepare("UPDATE offers SET status = ?, valid_until = ? WHERE id = ?")
		.bind(asked ? "angefragt" : "neu", until, o.id)
		.run();
	await insertEvent({
		type: "offer_relisted",
		farmerId: o.farmer_id ?? undefined,
		offerId: o.id,
		message: `gültig bis ${until}`,
		delivery: "none",
	});
	return {
		ok: true,
		text: `Angebot ist wieder online, bis ${new Date(until).toLocaleDateString("de-DE")}.`,
	};
}
