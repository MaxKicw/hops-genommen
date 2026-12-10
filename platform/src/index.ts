import { env } from "cloudflare:workers";
import type { Buyer, BuyerType, HopOffer } from "../../shared/types.ts";
import { breweriesNear, breweryAsBuyer, breweryById } from "./brewerydb.ts";
import {
	type BuyerRow,
	type MatchRow,
	type MessageRow,
	type OfferRow,
	normalizePhone,
	toBuyer,
	toMatch,
	toMessage,
	toOffer,
} from "./db.ts";
import { isContractRequest, rankBuyers, regionCoords, typeLabel } from "./matching.ts";
import { readConfig, sendMail, sendSms } from "./notify.ts";
import { bidPage, confirmPage, eur, farmerPage } from "./pages.ts";

// Flow: call → createOffer → requests go out automatically to 3–5 buyers from the registry → SMS to grower
// → bids come in via the email link → SMS per bid → grower accepts one → emails to all bidders. See docs/FLOW.md

const CORS = {
	"access-control-allow-origin": "*",
	"access-control-allow-methods": "GET, POST, PATCH, OPTIONS",
	"access-control-allow-headers": "content-type, authorization",
};

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: CORS });
const html = (body: string, status = 200) =>
	new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });

const db = () => env.DB;
const cfg = () => readConfig(env);
const now = () => new Date().toISOString();
const BUYER_TYPES: BuyerType[] = ["haendler", "genossenschaft", "marktplatz", "brauerei"];

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
	const type = req.headers.get("content-type") ?? "";
	if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
		const form = await req.formData().catch(() => null);
		return form ? Object.fromEntries(form.entries()) : null;
	}
	const body = (await req.json().catch(() => null)) as unknown;
	return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
}

// Safely turn form and JSON values into text
const text = (v: unknown): string =>
	typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "";

const toNumber = (v: unknown) => {
	if (v === undefined || v === null || v === "") return undefined;
	const n = Number(text(v).replace(",", "."));
	return Number.isFinite(n) ? n : NaN;
};

// ---------- Loading data ----------

const getOffer = async (id: string) =>
	db().prepare("SELECT * FROM offers WHERE id = ?").bind(id).first<OfferRow>();

const getMatches = async (offerId: string) =>
	(
		await db()
			.prepare("SELECT * FROM matches WHERE offer_id = ? ORDER BY id")
			.bind(offerId)
			.all<MatchRow>()
	).results;

const getBuyers = async () =>
	(await db().prepare("SELECT * FROM buyers ORDER BY priority, name").all<BuyerRow>()).results.map(
		toBuyer,
	);

const farmerUrl = (origin: string, o: OfferRow) => `${origin}/p/${o.farmer_token}`;

const offerLine = (o: HopOffer) =>
	`${o.quantityKg.toLocaleString("de-DE")} kg ${o.variety}, Ernte ${o.harvestYear}, ${o.form}`;

const alphaDe = (o: HopOffer) =>
	o.alphaPercent !== undefined ? ` Alphasäure: ${o.alphaPercent.toLocaleString("de-DE")} %.` : "";
const alphaEn = (o: HopOffer) =>
	o.alphaPercent !== undefined ? ` Alpha acid: ${o.alphaPercent} %.` : "";

// "ja", "yes", true, "true", 1 → true; "nein", "no", false, "false", 0 → false
const toBool = (v: unknown) => {
	const s = text(v).trim().toLowerCase();
	if (["true", "ja", "yes", "1"].includes(s)) return true;
	if (["false", "nein", "no", "0"].includes(s)) return false;
	return undefined;
};

// ---------- Create offer (tool call createOffer from the Telnyx assistant) ----------

async function createOffer(req: Request, origin: string): Promise<Response> {
	const b = await readBody(req);
	const required = [
		"farmerName",
		"farmerPhone",
		"region",
		"variety",
		"quantityKg",
		"harvestYear",
	] as const;
	const missing = required.filter((k) => b?.[k] === undefined || b?.[k] === "");
	if (!b || missing.length) return json({ error: "missing fields", missing }, 400);

	// Only free quantity. Default: free, because the grower calls to sell. Only an explicit
	// "under contract" from the agent stops the offer (selling it would breach the contract)
	const uncontracted =
		b.uncontracted === undefined || b.uncontracted === "" ? true : toBool(b.uncontracted);
	if (uncontracted === undefined)
		return json({ error: "invalid fields", invalid: ["uncontracted"] }, 400);
	if (!uncontracted)
		return json(
			{
				error: "not free",
				text: "Für Hopfen, der schon im Vertrag ist, holen wir keine Gebote ein. Melden Sie sich gern, wenn Sie freie Ware haben.",
			},
			422,
		);

	const quantityKg = toNumber(b.quantityKg);
	const harvestYear = toNumber(b.harvestYear);
	const priceIdea = toNumber(b.priceIdeaEurPerKg);
	const alpha = toNumber(b.alphaPercent);
	const invalid = [
		!(quantityKg! > 0) && "quantityKg",
		!(Number.isInteger(harvestYear) && harvestYear! >= 2000 && harvestYear! <= 2100) &&
			"harvestYear",
		priceIdea !== undefined && !(priceIdea > 0) && "priceIdeaEurPerKg",
		alpha !== undefined && !(alpha > 0 && alpha <= 25) && "alphaPercent",
	].filter(Boolean);
	if (invalid.length) return json({ error: "invalid fields", invalid }, 400);

	const row: OfferRow = {
		id: crypto.randomUUID(),
		farmer_name: text(b.farmerName),
		farmer_phone: normalizePhone(text(b.farmerPhone)),
		region: text(b.region),
		variety: text(b.variety),
		quantity_kg: quantityKg!,
		harvest_year: harvestYear!,
		form: text(b.form).trim() || "Rohhopfen",
		price_idea_eur_per_kg: priceIdea ?? null,
		status: "neu",
		farmer_token: crypto.randomUUID(),
		created_at: now(),
		alpha_percent: alpha ?? null,
	};

	await db()
		.prepare(
			`INSERT INTO offers (id, farmer_name, farmer_phone, region, variety, quantity_kg, harvest_year, form, price_idea_eur_per_kg, status, farmer_token, created_at, alpha_percent)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.bind(...Object.values(row))
		.run();

	// Requests go out right away, no approval. Only the sale needs approval (acceptance).
	const offer = toOffer(row);
	const { contacted, skipped } = await requestBids(row, origin);

	await sendSms(db(), cfg(), {
		offerId: offer.id,
		to: offer.farmerPhone,
		body: contacted
			? `Hops genommen: Danke, ${offer.farmerName}! Wir haben ${offerLine(offer)}. ${contacted} Abnehmer sind angefragt, jedes Gebot kommt per SMS. Verkauft wird erst, wenn Sie ein Gebot annehmen. Alle Gebote: ${farmerUrl(origin, row)}`
			: `Hops genommen: Danke, ${offer.farmerName}! Wir haben ${offerLine(offer)}. Wir suchen passende Abnehmer und melden uns per SMS. Alle Infos: ${farmerUrl(origin, row)}`,
	});

	return json(
		{
			...offer,
			status: contacted ? "angefragt" : offer.status,
			farmerUrl: farmerUrl(origin, row),
			contacted,
			skipped,
		},
		201,
	);
}

// ---------- Select buyers (from the registry, by priority) ----------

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

	await db().batch(
		ranked.map(({ buyer, reason }) =>
			db()
				.prepare(
					`INSERT INTO matches (offer_id, buyer_id, buyer_name, buyer_type, country, channel, contact, reason, status, token)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'matched', ?)`,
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
				),
		),
	);
	return ranked.length;
}

// ---------- Request bids: automatically after the call, or again after registry changes ----------

async function requestBids(offerRow: OfferRow, origin: string) {
	const offer = toOffer(offerRow);
	if (offer.status === "verkauft") return { contacted: 0, skipped: [] };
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
		await sendMail(db(), cfg(), { offerId: offer.id, to: m.contact!, subject, body });
		await db().prepare("UPDATE matches SET status = 'contacted' WHERE id = ?").bind(m.id).run();
	}

	if (sendable.length) {
		await db().prepare("UPDATE offers SET status = 'angefragt' WHERE id = ?").bind(offer.id).run();
	}
	return { contacted: sendable.length, skipped };
}

// ---------- Acceptance: the grower accepts a bid. This is the only approval ----------

type AcceptResult = { ok: true; text: string } | { ok: false; status: number; text: string };

async function acceptBid(o: OfferRow, matchId: string, origin: string): Promise<AcceptResult> {
	if (o.status === "verkauft")
		return { ok: false, status: 409, text: "Dieses Angebot ist bereits verkauft." };
	const matches = await getMatches(o.id);
	const win = matches.find((m) => String(m.id) === matchId);
	if (!win || win.status !== "replied" || win.bid_eur_per_kg === null)
		return { ok: false, status: 404, text: "Dieses Gebot gibt es nicht." };

	const losers = matches.filter((m) => m.id !== win.id && m.status === "replied");
	const buyer = win.buyer_id
		? await db().prepare("SELECT * FROM buyers WHERE id = ?").bind(win.buyer_id).first<BuyerRow>()
		: null;

	await db().batch([
		db().prepare("UPDATE offers SET status = 'verkauft' WHERE id = ?").bind(o.id),
		db().prepare("UPDATE matches SET status = 'accepted' WHERE id = ?").bind(win.id),
		db()
			.prepare(
				"UPDATE matches SET status = 'declined' WHERE offer_id = ? AND id != ? AND status IN ('replied', 'contacted', 'matched')",
			)
			.bind(o.id, win.id),
	]);

	const offer = toOffer(o);
	const price = eur(win.bid_eur_per_kg);
	const qty = (win.bid_quantity_kg ?? o.quantity_kg).toLocaleString("de-DE");

	// Winner: now gets the grower's contact for fulfilment
	if (win.contact) {
		const en = win.country !== "Germany";
		await sendMail(db(), cfg(), {
			offerId: o.id,
			to: win.contact,
			subject: en
				? `Accepted: ${qty} kg ${o.variety} at ${eur(win.bid_eur_per_kg, "en")}`
				: `Zuschlag: ${qty} kg ${o.variety} zu ${price}`,
			body: en
				? `Hello ${win.buyer_name},\n\nthe grower has accepted your bid: ${qty} kg ${o.variety} (crop ${o.harvest_year}, ${o.form}) at ${eur(win.bid_eur_per_kg, "en")}.\nPlease contact the grower to arrange the details:\n${o.farmer_name}, ${o.farmer_phone}\nPlease check the hop certificate when you arrange delivery.\n\nBest regards\nHops genommen`
				: `Guten Tag ${win.buyer_name},\n\nder Pflanzer hat Ihr Gebot angenommen: ${qty} kg ${o.variety}, Ernte ${o.harvest_year}, ${o.form}, zu ${price}.\nBitte melden Sie sich zur Abwicklung direkt beim Pflanzer:\n${o.farmer_name}, ${o.farmer_phone}\nBitte lassen Sie sich bei der Abwicklung das Hopfenzertifikat zeigen.\n\nViele Grüße\nHops genommen`,
		});
	}

	// All other bidders: polite decline
	for (const m of losers.filter((m) => m.contact)) {
		const en = m.country !== "Germany";
		await sendMail(db(), cfg(), {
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
	await sendSms(db(), cfg(), {
		offerId: o.id,
		to: o.farmer_phone,
		body: `Hops genommen: Verkauft! ${qty} kg ${o.variety} an ${win.buyer_name} zu ${price}. ${win.buyer_name} meldet sich zur Abwicklung bei Ihnen${contact ? ` (Kontakt: ${contact})` : ""}. Übersicht: ${farmerUrl(origin, o)}`,
	});

	return {
		ok: true,
		text: `Verkauft: ${offerLine(offer)} an ${win.buyer_name} zu ${price}. ${win.buyer_name} meldet sich zur Abwicklung.`,
	};
}

// ---------- Bid page for buyers ----------

async function bid(req: Request, token: string, origin: string): Promise<Response> {
	const m = await db()
		.prepare("SELECT * FROM matches WHERE token = ?")
		.bind(token)
		.first<MatchRow>();
	const o = m && (await getOffer(m.offer_id));
	if (!m || !o) return html("<h1>Link ungültig</h1>", 404);
	const lang = m.country === "Germany" ? "de" : "en";
	const wantsJson = (req.headers.get("accept") ?? "").includes("application/json");

	// No more bids after acceptance
	if (o.status === "verkauft" || m.status === "declined") {
		const closed =
			m.status === "accepted"
				? lang === "de"
					? "Ihr Gebot hat den Zuschlag bekommen. Die Kontaktdaten des Pflanzers haben Sie per Mail."
					: "Your bid was accepted. You received the grower's contact details by email."
				: lang === "de"
					? "Dieses Angebot ist bereits vergeben."
					: "This offer has already been sold.";
		if (req.method === "GET") return html(bidPage(toOffer(o), toMatch(m), lang, closed, true));
		return wantsJson
			? json({ error: closed }, 409)
			: html(bidPage(toOffer(o), toMatch(m), lang, closed, true), 409);
	}

	if (req.method === "GET") return html(bidPage(toOffer(o), toMatch(m), lang));

	const b = await readBody(req);
	const price = toNumber(b?.bidEurPerKg);
	const qty = toNumber(b?.bidQuantityKg) ?? o.quantity_kg;
	if (!(price! > 0 && price! < 1000) || !(qty > 0)) {
		const msg =
			lang === "de" ? "Bitte einen gültigen Preis eingeben." : "Please enter a valid price.";
		return wantsJson
			? json({ error: msg }, 400)
			: html(bidPage(toOffer(o), toMatch(m), lang, msg), 400);
	}
	const note =
		typeof b?.bidNote === "string" && b.bidNote.trim() ? b.bidNote.trim().slice(0, 500) : null;

	await db()
		.prepare(
			"UPDATE matches SET status = 'replied', bid_eur_per_kg = ?, bid_quantity_kg = ?, bid_note = ?, bid_at = ? WHERE id = ?",
		)
		.bind(price, qty, note, now(), m.id)
		.run();

	await sendSms(db(), cfg(), {
		offerId: o.id,
		to: o.farmer_phone,
		body: `Hops genommen: Neues Gebot für Ihre ${o.variety}: ${eur(price!)} für ${qty.toLocaleString("de-DE")} kg von ${m.buyer_name} (${typeLabel(m.buyer_type ?? undefined)}). Alle Gebote: ${farmerUrl(origin, o)}`,
	});

	const updated = {
		...m,
		status: "replied" as const,
		bid_eur_per_kg: price!,
		bid_quantity_kg: qty,
		bid_note: note,
	};
	if (wantsJson) return json(toMatch(updated));
	const thanks =
		lang === "de"
			? "Danke! Ihr Gebot ist beim Pflanzer angekommen."
			: "Thank you! Your bid has been sent to the grower.";
	return html(bidPage(toOffer(o), toMatch(updated), lang, thanks));
}

// ---------- Tool call getBids: the grower calls and asks for bids ----------

async function getBidsForPhone(req: Request): Promise<Response> {
	const b = await readBody(req);
	if (!b?.farmerPhone) return json({ error: "missing fields", missing: ["farmerPhone"] }, 400);
	const phone = normalizePhone(text(b.farmerPhone));
	const offers = (
		await db()
			.prepare("SELECT * FROM offers WHERE farmer_phone = ? ORDER BY created_at DESC LIMIT 3")
			.bind(phone)
			.all<OfferRow>()
	).results;
	if (!offers.length)
		return json({ text: "Unter dieser Nummer haben wir noch kein Angebot.", offers: [] });

	const spoken = (n: number) =>
		n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
	const result = [];
	for (const o of offers) {
		const matches = await getMatches(o.id);
		const bids = matches
			.filter((m) => m.bid_eur_per_kg !== null && m.status !== "declined")
			.sort((a, b) => b.bid_eur_per_kg! - a.bid_eur_per_kg!);
		const best = bids[0];
		const sold = matches.find((m) => m.status === "accepted");
		const text = sold
			? `${offerLine(toOffer(o))} ist verkauft an ${sold.buyer_name} zu ${spoken(sold.bid_eur_per_kg!)} Euro pro Kilo.`
			: best
				? `Für ${offerLine(toOffer(o))} gibt es ${bids.length} ${bids.length === 1 ? "Gebot" : "Gebote"}. Das beste: ${spoken(best.bid_eur_per_kg!)} Euro pro Kilo von ${best.buyer_name}.`
				: `Für ${offerLine(toOffer(o))} gibt es noch kein Gebot.`;
		result.push({
			offerId: o.id,
			farmerName: o.farmer_name, // for the greeting at call start
			text,
			sold: Boolean(sold),
			// For the acceptBid tool call: ID of the best bid
			bestMatchId: !sold && best ? String(best.id) : undefined,
			bids: bids.map(toMatch),
		});
	}
	return json({ text: result.map((r) => r.text).join(" "), offers: result });
}

// ---------- Tool call acceptBid: the grower accepts a bid by phone ----------

async function acceptBidByPhone(req: Request, origin: string): Promise<Response> {
	const b = await readBody(req);
	const missing = ["farmerPhone", "matchId"].filter((k) => !b?.[k]);
	if (!b || missing.length) return json({ error: "missing fields", missing }, 400);
	const m = await db()
		.prepare("SELECT * FROM matches WHERE id = ?")
		.bind(Number(text(b.matchId)))
		.first<MatchRow>();
	const o = m && (await getOffer(m.offer_id));
	// Only the grower (same number) may accept
	if (!m || !o || o.farmer_phone !== normalizePhone(text(b.farmerPhone)))
		return json({ text: "Dieses Gebot habe ich unter Ihrer Nummer nicht gefunden." }, 404);
	const r = await acceptBid(o, String(m.id), origin);
	return json({ text: r.text }, r.ok ? 200 : r.status);
}

// ---------- Buyer registry ----------

function buyerFields(b: Record<string, unknown>, partial: boolean) {
	const out: Record<string, unknown> = {};
	const errors: string[] = [];
	const str = (k: string, col = k) => {
		if (b[k] === undefined) return;
		out[col] = b[k] === null || b[k] === "" ? null : text(b[k]);
	};
	str("name");
	str("email");
	str("phone");
	str("city");
	str("country");
	str("notes");
	if (b.type !== undefined) {
		if (BUYER_TYPES.includes(b.type as BuyerType)) out.type = b.type;
		else errors.push("type");
	}
	if (b.priority !== undefined) {
		const p = Number(b.priority);
		if ([1, 2, 3].includes(p)) out.priority = p;
		else errors.push("priority");
	}
	for (const k of ["lat", "lon"])
		if (b[k] !== undefined) out[k] = b[k] === null ? null : Number(b[k]);
	if (b.varieties !== undefined)
		out.varieties = Array.isArray(b.varieties) ? b.varieties.join(",") : text(b.varieties);
	if (b.active !== undefined) out.active = b.active ? 1 : 0;
	if (!partial) for (const k of ["name", "type"]) if (!out[k]) errors.push(k);
	return { out, errors };
}

async function insertBuyer(fields: Record<string, unknown>): Promise<Buyer> {
	const row = { id: crypto.randomUUID(), country: "Germany", created_at: now(), ...fields };
	const cols = Object.keys(row);
	await db()
		.prepare(`INSERT INTO buyers (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`)
		.bind(...Object.values(row).map((v) => v ?? null))
		.run();
	return toBuyer(
		(await db().prepare("SELECT * FROM buyers WHERE id = ?").bind(row.id).first<BuyerRow>())!,
	);
}

async function buyersRoute(req: Request, url: URL, parts: string[]): Promise<Response> {
	// GET /buyers
	if (parts.length === 1 && req.method === "GET") return json(await getBuyers());

	// POST /buyers
	if (parts.length === 1 && req.method === "POST") {
		const b = await readBody(req);
		if (!b) return json({ error: "invalid body" }, 400);
		const { out, errors } = buyerFields(b, false);
		if (errors.length) return json({ error: "invalid fields", invalid: errors }, 400);
		return json(await insertBuyer({ source: "kartei", ...out }), 201);
	}

	// GET /buyers/nearby?region=Hallertau&limit=20 – nearby breweries from Open Brewery DB
	if (parts[1] === "nearby" && req.method === "GET") {
		const region = url.searchParams.get("region") ?? "Hallertau";
		const limit = Math.min(Number(url.searchParams.get("limit") ?? 20) || 20, 40);
		const inKartei = new Set((await getBuyers()).map((b) => b.externalId).filter(Boolean));
		const list = await breweriesNear(regionCoords(region), limit);
		return json(list.map((b) => ({ ...b, inKartei: inKartei.has(b.openBreweryId) })));
	}

	// POST /buyers/import { openBreweryId } – import brewery into the registry
	if (parts[1] === "import" && req.method === "POST") {
		const b = await readBody(req);
		const id = b?.openBreweryId ? text(b.openBreweryId) : "";
		if (!id) return json({ error: "missing fields", missing: ["openBreweryId"] }, 400);
		const existing = await db()
			.prepare("SELECT * FROM buyers WHERE external_id = ?")
			.bind(id)
			.first<BuyerRow>();
		if (existing) return json(toBuyer(existing));
		const brewery = await breweryById(id);
		if (!brewery) return json({ error: "brewery not found" }, 404);
		const { varieties, active, externalId, ...rest } = breweryAsBuyer(brewery);
		return json(
			await insertBuyer({
				...rest,
				external_id: externalId,
				varieties: varieties.join(","),
				active: active ? 1 : 0,
			}),
			201,
		);
	}

	// PATCH /buyers/:id – change priority, email, varieties etc.
	if (parts.length === 2 && req.method === "PATCH") {
		const b = await readBody(req);
		if (!b) return json({ error: "invalid body" }, 400);
		const { out, errors } = buyerFields(b, true);
		if (errors.length) return json({ error: "invalid fields", invalid: errors }, 400);
		const cols = Object.keys(out);
		if (cols.length) {
			await db()
				.prepare(`UPDATE buyers SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`)
				.bind(...Object.values(out), parts[1])
				.run();
		}
		const row = await db()
			.prepare("SELECT * FROM buyers WHERE id = ?")
			.bind(parts[1])
			.first<BuyerRow>();
		return row ? json(toBuyer(row)) : json({ error: "not found" }, 404);
	}

	return json({ error: "not found" }, 404);
}

// ---------- Router ----------

export default {
	async fetch(req): Promise<Response> {
		const url = new URL(req.url);
		const { pathname, origin } = url;
		const parts = pathname.split("/").filter(Boolean);
		const M = req.method;

		if (M === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
		if (pathname === "/") return new Response("hopps-platform ok");

		try {
			// Offers
			if (pathname === "/offers" && M === "POST") return await createOffer(req, origin);
			if (pathname === "/offers" && M === "GET") {
				const { results } = await db()
					.prepare("SELECT * FROM offers ORDER BY created_at DESC")
					.all<OfferRow>();
				return json(results.map(toOffer));
			}
			if (parts[0] === "offers" && parts[1]) {
				const o = await getOffer(parts[1]);
				if (!o) return json({ error: "not found" }, 404);
				const action = parts[2];
				if (!action && M === "GET") {
					const messages = (
						await db()
							.prepare("SELECT * FROM messages WHERE offer_id = ? ORDER BY id")
							.bind(o.id)
							.all<MessageRow>()
					).results;
					return json({
						offer: toOffer(o),
						farmerUrl: farmerUrl(origin, o),
						matches: (await getMatches(o.id)).map(toMatch),
						messages: messages.map(toMessage),
					});
				}
				if (action === "matches" && M === "GET") return json((await getMatches(o.id)).map(toMatch));
				// Request again, e.g. after adding buyers. Nobody is asked twice
				if (action === "request-bids" && M === "POST") return json(await requestBids(o, origin));
			}

			// Voice agent: read and accept bids
			if (pathname === "/tools/get-bids" && M === "POST") return await getBidsForPhone(req);
			if (pathname === "/tools/accept-bid" && M === "POST")
				return await acceptBidByPhone(req, origin);

			// Bid page (buyer)
			if (parts[0] === "b" && parts[1] && (M === "GET" || M === "POST"))
				return await bid(req, parts[1], origin);

			// Grower page: /p/:token, acceptance via /p/:token/accept
			if (parts[0] === "p" && parts[1]) {
				const o = await db()
					.prepare("SELECT * FROM offers WHERE farmer_token = ?")
					.bind(parts[1])
					.first<OfferRow>();
				if (!o) return html("<h1>Link ungültig</h1>", 404);
				const matches = (await getMatches(o.id)).map(toMatch);

				if (!parts[2] && M === "GET")
					return html(farmerPage(toOffer(o), matches, cfg().agentPhone, parts[1]));

				if (parts[2] === "accept" && M === "GET") {
					const m = matches.find((x) => x.id === url.searchParams.get("m"));
					if (!m || m.status !== "replied" || o.status === "verkauft")
						return html(farmerPage(toOffer(o), matches, cfg().agentPhone, parts[1]), 404);
					return html(confirmPage(toOffer(o), m, parts[1]));
				}

				if (parts[2] === "accept" && M === "POST") {
					const b = await readBody(req);
					const r = await acceptBid(o, text(b?.matchId), origin);
					const fresh = (await getOffer(o.id))!;
					return html(
						farmerPage(
							toOffer(fresh),
							(await getMatches(o.id)).map(toMatch),
							cfg().agentPhone,
							parts[1],
							r.text,
						),
						r.ok ? 200 : r.status,
					);
				}
			}

			// Buyer registry
			if (parts[0] === "buyers") return await buyersRoute(req, url, parts);

			// Outbox (SMS and email) for the dashboard
			if (pathname === "/messages" && M === "GET") {
				const offerId = url.searchParams.get("offerId");
				const stmt = offerId
					? db()
							.prepare("SELECT * FROM messages WHERE offer_id = ? ORDER BY id DESC LIMIT 200")
							.bind(offerId)
					: db().prepare("SELECT * FROM messages ORDER BY id DESC LIMIT 200");
				return json((await stmt.all<MessageRow>()).results.map(toMessage));
			}
		} catch (e) {
			return json({ error: "server error", detail: String(e) }, 500);
		}

		return json({ error: "not found" }, 404);
	},
} satisfies ExportedHandler;
