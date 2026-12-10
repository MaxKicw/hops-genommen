import type { Buyer, BuyerType, OfferSource } from "../../shared/types.ts";
import { breweriesNear, breweryAsBuyer, breweryById } from "./brewerydb.ts";
import { handleInbound, handleStatuses } from "./chat.ts";
import { connectForm, connectSubmit } from "./connect.ts";
import {
	type BuyerRow,
	type OfferRow,
	db,
	expireDueOffers,
	getBuyers,
	getFarmer,
	getMatchByToken,
	getMatches,
	getOffer,
	getOfferByToken,
	insertEvent,
	isOpen,
	listEvents,
	listFarmers,
	listOffers,
	listOutbox,
	listWaMessages,
	nowIso,
	toBuyer,
	toEvent,
	toFarmer,
	toMatch,
	toOffer,
} from "./db.ts";
import { env } from "./env.ts";
import {
	COMMISSION_RATE,
	InputError,
	type LifecycleResult,
	type OfferInput,
	acceptBid,
	extendOffer,
	relistOffer,
	withdrawOffer,
	acceptBidForPhone,
	bidsOverview,
	createOffer,
	farmerUrl,
	placeBid,
	WEB_BID_REASON,
	requestBids,
} from "./flow.ts";
import { regionCoords } from "./matching.ts";
import { notifyGrower } from "./messenger.ts";
import { readConfig } from "./notify.ts";
import { type Award, bidPage, confirmPage, farmerPage, newOfferPage } from "./pages.ts";
import { normalizePhone } from "./phone.ts";
import { parseWebhook, verifySignature } from "./whatsapp.ts";
// Clickable prototype from the dashboard team, served on "/" (sample data only)
import prototypeHtml from "../../prototype/index.html?raw";

// Flow: call or WhatsApp → createOffer → requests go out automatically to 3–5 buyers from the registry
// → bids come in via the email link → grower gets each bid (WhatsApp, else SMS) → grower accepts one. See docs/FLOW.md

const CORS = {
	"access-control-allow-origin": "*",
	"access-control-allow-methods": "GET, POST, PATCH, OPTIONS",
	"access-control-allow-headers": "content-type, authorization, x-api-key",
};

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: CORS });
const html = (body: string, status = 200) =>
	new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
const BUYER_TYPES: BuyerType[] = ["haendler", "genossenschaft", "marktplatz", "brauerei"];

/** API token. Public without token: /, /connect, /whatsapp/webhook, /b/:token (buyers), /p/:token (growers) */
function authorized(req: Request): boolean {
	// Fail closed: a deploy without the secret must not open the API
	if (!env.API_TOKEN) return false;
	const h = req.headers.get("authorization") ?? "";
	const token = h.startsWith("Bearer ") ? h.slice(7) : (req.headers.get("x-api-key") ?? "");
	const a = new TextEncoder().encode(token);
	const b = new TextEncoder().encode(env.API_TOKEN);
	return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}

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

// ---------- Create offer (tool call createOffer from the Telnyx assistant, dashboard) ----------

// "ja", "yes", true, "true", 1 → true; "nein", "no", false, "false", 0 → false
const toBool = (v: unknown) => {
	const s = text(v).trim().toLowerCase();
	if (["true", "ja", "yes", "1"].includes(s)) return true;
	if (["false", "nein", "no", "0"].includes(s)) return false;
	return undefined;
};

type OfferCheck =
	| { ok: true; input: OfferInput }
	| { ok: false; status: number; body: Record<string, unknown> };

/** Same rules for the API (phone agent, dashboard) and the grower's web form */
function checkOffer(b: Record<string, unknown> | null, source: OfferSource): OfferCheck {
	const required = [
		"farmerName",
		"farmerPhone",
		"region",
		"variety",
		"quantityKg",
		"harvestYear",
	] as const;
	const missing = required.filter((k) => b?.[k] === undefined || b?.[k] === null || b?.[k] === "");
	if (!b || missing.length)
		return { ok: false, status: 400, body: { error: "missing fields", missing } };

	const quantityKg = toNumber(b.quantityKg);
	const harvestYear = toNumber(b.harvestYear);
	const priceIdea = toNumber(b.priceIdeaEurPerKg);
	const alpha = toNumber(b.alphaPercent);
	const validDays = toNumber(b.validDays);
	const optBool = (v: unknown) =>
		v === undefined || v === null || v === "" ? undefined : (toBool(v) ?? null);
	const organic = optBool(b.organic);
	const originSeal = optBool(b.originSeal);
	// Only free quantity. Default: free, because the grower calls to sell. Only an explicit
	// "under contract" from the agent stops the offer (selling it would breach the contract)
	const uncontracted =
		b.uncontracted === undefined || b.uncontracted === null || b.uncontracted === ""
			? true
			: toBool(b.uncontracted);
	const invalid = [
		!(quantityKg! > 0) && "quantityKg",
		!(Number.isInteger(harvestYear) && harvestYear! >= 2000 && harvestYear! <= 2100) &&
			"harvestYear",
		priceIdea !== undefined && !(priceIdea > 0) && "priceIdeaEurPerKg",
		alpha !== undefined && !(alpha > 0 && alpha <= 25) && "alphaPercent",
		validDays !== undefined &&
			!(Number.isInteger(validDays) && validDays >= 1 && validDays <= 90) &&
			"validDays",
		organic === null && "organic",
		originSeal === null && "originSeal",
		uncontracted === undefined && "uncontracted",
		!normalizePhone(text(b.farmerPhone)) && "farmerPhone",
	].filter(Boolean);
	if (invalid.length) return { ok: false, status: 400, body: { error: "invalid fields", invalid } };
	if (!uncontracted)
		return {
			ok: false,
			status: 422,
			body: {
				error: "not free",
				text: "Für Hopfen, der schon im Vertrag ist, holen wir keine Gebote ein. Melden Sie sich gern, wenn Sie freie Ware haben.",
			},
		};

	return {
		ok: true,
		input: {
			farmerName: text(b.farmerName),
			farmerPhone: text(b.farmerPhone),
			region: text(b.region),
			city: text(b.city).trim() || undefined,
			variety: text(b.variety).trim(),
			quantityKg: quantityKg!,
			harvestYear: harvestYear!,
			form: text(b.form),
			alphaPercent: alpha,
			organic: organic ?? undefined,
			originSeal: originSeal ?? undefined,
			validDays,
			priceIdeaEurPerKg: priceIdea,
			source,
			whatsappOptIn: toBool(b.whatsappOptIn) === true,
		},
	};
}

async function postOffer(req: Request, origin: string): Promise<Response> {
	const b = await readBody(req);
	const source: OfferSource =
		b?.source === "phone" || b?.source === "whatsapp" || b?.source === "web" ? b.source : "api";
	const c = checkOffer(b, source);
	if (!c.ok) {
		// Log rejected calls (e.g. a misconfigured Telnyx tool). 422 is a normal answer, not an error
		if (c.status === 400)
			await insertEvent({
				type: "offer_rejected",
				message: `${c.body.missing ? `missing ${(c.body.missing as string[]).join(",")}` : `invalid ${(c.body.invalid as string[]).join(",")}`}; received ${JSON.stringify(b)?.slice(0, 500)}`,
				delivery: "none",
			});
		return json(c.body, c.status);
	}
	const r = await createOffer(c.input, origin);
	return json(
		{ ...r.offer, farmerUrl: r.farmerUrl, contacted: r.contacted, skipped: r.skipped },
		201,
	);
}

// ---------- Bid page for buyers ----------

async function bid(req: Request, token: string, origin: string): Promise<Response> {
	const m = await getMatchByToken(token);
	const o = m && (await getOffer(m.offer_id));
	if (!m || !o) return html("<h1>Link ungültig</h1>", 404);
	const lang = m.country === "Germany" ? "de" : "en";
	const wantsJson = (req.headers.get("accept") ?? "").includes("application/json");

	// No more bids after acceptance, expiry or withdrawal
	if (!isOpen(o) || m.status === "declined") {
		const de = lang === "de";
		const closed =
			m.status === "accepted"
				? de
					? "Ihr Gebot hat den Zuschlag bekommen. Melden Sie sich direkt beim Hof."
					: "Your bid was accepted. Please contact the farm directly."
				: o.status === "verkauft" || m.status === "declined"
					? de
						? "Dieses Angebot ist bereits vergeben."
						: "This offer has already been sold."
					: de
						? "Dieses Angebot ist nicht mehr verfügbar."
						: "This offer is no longer available.";
		// Only the winning buyer sees the farm's details and the commission
		let award: Award | undefined;
		if (m.status === "accepted" && m.bid_eur_per_kg !== null) {
			const loc = de ? "de-DE" : "en-US";
			const total = (m.bid_quantity_kg ?? o.quantity_kg) * m.bid_eur_per_kg;
			const money = (n: number) => n.toLocaleString(loc, { style: "currency", currency: "EUR" });
			award = {
				farm: [o.farmer_name, o.city, o.farmer_phone].filter(Boolean).join(", "),
				total: money(total),
				commission: money(total * COMMISSION_RATE),
			};
		}
		const page = bidPage(toOffer(o), toMatch(m), lang, closed, true, award);
		if (req.method === "GET") return html(page);
		return wantsJson ? json({ error: closed }, 409) : html(page, 409);
	}

	if (req.method === "GET") return html(bidPage(toOffer(o), toMatch(m), lang));

	const b = await readBody(req);
	const price = toNumber(b?.bidEurPerKg);
	const qty = toNumber(b?.bidQuantityKg) ?? o.quantity_kg;
	if (!(price! > 0 && price! < 1000) || !(qty > 0 && qty <= o.quantity_kg)) {
		const msg =
			lang === "de" ? "Bitte einen gültigen Preis eingeben." : "Please enter a valid price.";
		return wantsJson
			? json({ error: msg }, 400)
			: html(bidPage(toOffer(o), toMatch(m), lang, msg), 400);
	}
	const note =
		typeof b?.bidNote === "string" && b.bidNote.trim() ? b.bidNote.trim().slice(0, 500) : null;
	const updated = await placeBid(m, o, { price: price!, qty, note }, origin);

	if (wantsJson) return json(toMatch(updated));
	const thanks =
		lang === "de"
			? "Danke! Ihr Gebot ist beim Pflanzer angekommen."
			: "Thank you! Your bid has been sent to the grower.";
	return html(bidPage(toOffer(o), toMatch(updated), lang, thanks));
}

// ---------- Tool calls for the voice agent ----------

async function getBidsForPhone(req: Request): Promise<Response> {
	const b = await readBody(req);
	if (!b?.farmerPhone) return json({ error: "missing fields", missing: ["farmerPhone"] }, 400);
	const phone = normalizePhone(text(b.farmerPhone));
	const offers = phone ? await listOffers({ phone }, 3) : [];
	if (!offers.length)
		return json({ text: "Unter dieser Nummer haben wir noch kein Angebot.", offers: [] });
	const overview = await bidsOverview(offers);
	return json({
		text: overview.map((r) => r.text).join(" "),
		offers: overview.map((r) => ({
			offerId: r.offer.id,
			farmerName: r.offer.farmer_name, // for the greeting at call start
			city: r.offer.city ?? undefined, // the agent doesn't ask for the town again
			status: r.offer.status,
			text: r.text,
			sold: r.sold,
			bestMatchId: r.best ? String(r.best.id) : undefined, // for the acceptBid tool call
			bids: r.bids.map(toMatch),
		})),
	});
}

async function acceptBidByPhone(req: Request, origin: string): Promise<Response> {
	const b = await readBody(req);
	const missing = ["farmerPhone", "matchId"].filter((k) => !b?.[k]);
	if (!b || missing.length) return json({ error: "missing fields", missing }, 400);
	const r = await acceptBidForPhone(
		normalizePhone(text(b.farmerPhone)),
		Number(text(b.matchId)),
		origin,
	);
	return json({ text: r.text }, r.ok ? 200 : r.status);
}

// ---------- WhatsApp webhook (Meta) ----------

async function whatsappWebhook(req: Request, origin: string): Promise<Response> {
	const raw = await req.text();
	if (env.WA_APP_SECRET) {
		if (!(await verifySignature(env.WA_APP_SECRET, raw, req.headers.get("x-hub-signature-256"))))
			return json({ error: "bad signature" }, 401);
	} else if (env.WA_ALLOW_UNSIGNED !== "1") {
		return json({ error: "WA_APP_SECRET fehlt" }, 503);
	}
	let body: unknown;
	try {
		body = JSON.parse(raw);
	} catch {
		return json({ error: "invalid json" }, 400);
	}
	const { messages, statuses } = parseWebhook(body);
	// Log errors but answer 200: otherwise Meta keeps redelivering the webhook
	try {
		await handleStatuses(statuses);
		for (const m of messages) await handleInbound(m, origin);
	} catch (e) {
		console.error("whatsapp webhook failed", e);
	}
	return json({ ok: true });
}

function verifyWebhook(url: URL): Response {
	const ok =
		url.searchParams.get("hub.mode") === "subscribe" &&
		!!env.WA_VERIFY_TOKEN &&
		url.searchParams.get("hub.verify_token") === env.WA_VERIFY_TOKEN;
	return ok
		? new Response(url.searchParams.get("hub.challenge") ?? "")
		: new Response("forbidden", { status: 403 });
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
	const row = { id: crypto.randomUUID(), country: "Germany", created_at: nowIso(), ...fields };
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
	if (parts.length === 1 && req.method === "GET") return json(await getBuyers());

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

// ---------- Validity and the grower's web form ----------

function lifecycle(o: OfferRow, action: string): Promise<LifecycleResult> {
	return action === "extend"
		? extendOffer(o)
		: action === "withdraw"
			? withdrawOffer(o)
			: relistOffer(o);
}

/** /p/:token/new: the grower posts another offer. Name, phone, region and town come from the profile */
async function newOfferForm(
	req: Request,
	o: OfferRow,
	token: string,
	origin: string,
): Promise<Response> {
	const farmer = o.farmer_id ? await getFarmer(o.farmer_id) : null;
	const profile = {
		name: farmer?.name ?? o.farmer_name,
		region: o.region,
		city: farmer?.city ?? o.city ?? undefined,
	};
	if (req.method === "GET") return html(newOfferPage(token, profile));
	if (req.method !== "POST") return json({ error: "not found" }, 404);

	const b = (await readBody(req)) ?? {};
	const c = checkOffer(
		{
			...b,
			farmerName: profile.name,
			farmerPhone: o.farmer_phone,
			region: profile.region,
			city: profile.city,
			organic: b.organic ? "ja" : "nein",
			originSeal: b.originSeal ? "ja" : "nein",
		},
		"web",
	);
	const values = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, text(v)]));
	if (!c.ok) {
		const fields = [
			...((c.body.missing as string[]) ?? []),
			...((c.body.invalid as string[]) ?? []),
		];
		const msg = `Bitte prüfen: ${fields.join(", ")}`;
		return html(newOfferPage(token, profile, msg, values), c.status);
	}
	const r = await createOffer(c.input, origin);
	return Response.redirect(r.farmerUrl, 303);
}

// ---------- Bid from the public page ----------

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A buyer bids straight from "/": known by email, otherwise added to the registry (source "web").
 *  First bid only: changes go through the personal link we hand back, so nobody can overwrite
 *  someone else's bid just by knowing their email. */
async function publicBid(req: Request, offerId: string, origin: string): Promise<Response> {
	const o = await getOffer(offerId);
	if (!o) return json({ error: "Angebot nicht gefunden." }, 404);
	if (!isOpen(o)) return json({ error: "Dieses Angebot ist nicht mehr verfügbar." }, 409);
	const b = (await readBody(req)) ?? {};
	// Only plain name characters: no links, no markup, nothing that reads like an instruction
	const name = text(b.name)
		.replace(/[^\p{L}\p{N} &.,'’-]/gu, " ")
		.replace(/\s+/g, " ")
		.trim()
		.slice(0, 60);
	const email = text(b.email).trim().toLowerCase().slice(0, 200);
	const type = BUYER_TYPES.includes(b.type as BuyerType) ? (b.type as BuyerType) : "brauerei";
	const price = toNumber(b.bidEurPerKg);
	const qty = toNumber(b.bidQuantityKg) ?? o.quantity_kg;
	const note = text(b.bidNote).trim().slice(0, 500) || null;
	const missing = [
		!name && "Name",
		!(email && EMAIL.test(email)) && "E-Mail",
		!(price! > 0 && price! < 1000) && "Preis",
		!(qty > 0 && qty <= o.quantity_kg) && "Menge",
	].filter(Boolean);
	if (missing.length) return json({ error: `Bitte prüfen: ${missing.join(", ")}` }, 400);

	// Rate limits, counted per hashed IP and per offer (no raw IP is stored)
	const ip = req.headers.get("cf-connecting-ip") ?? "";
	const digest = new Uint8Array(
		await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip)),
	);
	const ipHash = `ip:${[...digest.slice(0, 8)].map((x) => x.toString(16).padStart(2, "0")).join("")}`;
	const since = (ms: number) => new Date(Date.now() - ms).toISOString();
	const count = async (sql: string, ...args: unknown[]) =>
		(
			await db()
				.prepare(sql)
				.bind(...args)
				.first<{ n: number }>()
		)?.n ?? 0;
	const perIp = await count(
		"SELECT count(*) AS n FROM events WHERE type = 'public_bid' AND message = ? AND created_at > ?",
		ipHash,
		since(3_600_000),
	);
	const perOffer = await count(
		"SELECT count(*) AS n FROM events WHERE type = 'public_bid' AND offer_id = ? AND created_at > ?",
		o.id,
		since(86_400_000),
	);
	if (perIp >= 5 || perOffer >= 20)
		return json({ error: "Zu viele Gebote in kurzer Zeit. Bitte später noch einmal." }, 429);

	let buyerRow = await db()
		.prepare("SELECT * FROM buyers WHERE lower(email) = ? ORDER BY created_at LIMIT 1")
		.bind(email)
		.first<BuyerRow>();
	// The website may only create and use its own, unverified buyers. A buyer from the registry
	// bids through the personal link in their request email, so nobody can bid in their name.
	if (buyerRow && (buyerRow.source !== "web" || buyerRow.active !== 1))
		return json(
			{
				error:
					"Mit dieser E-Mail können Sie hier nicht bieten. Bitte nutzen Sie den Link in Ihrer Anfrage-Mail.",
			},
			403,
		);
	if (!buyerRow) {
		const id = crypto.randomUUID();
		await db()
			.prepare(
				"INSERT INTO buyers (id, name, type, email, source, created_at) VALUES (?, ?, ?, ?, 'web', ?)",
			)
			.bind(id, name, type, email, nowIso())
			.run();
		buyerRow = (await db()
			.prepare("SELECT * FROM buyers WHERE id = ?")
			.bind(id)
			.first<BuyerRow>())!;
	}
	const buyer = toBuyer(buyerRow);

	let m = (await getMatches(o.id)).find((x) => x.buyer_id === buyer.id);
	if (m?.bid_at)
		return json(
			{
				error: "Sie haben schon geboten. Ändern können Sie Ihr Gebot über Ihren persönlichen Link.",
			},
			409,
		);
	if (!m) {
		const ts = nowIso();
		await db()
			.prepare(
				`INSERT INTO matches (offer_id, buyer_id, buyer_name, buyer_type, country, channel, contact, reason, status, token, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, 'email', ?, ?, 'contacted', ?, ?, ?)`,
			)
			.bind(
				o.id,
				buyer.id,
				buyer.name,
				buyer.type,
				buyer.country,
				email,
				WEB_BID_REASON,
				crypto.randomUUID(),
				ts,
				ts,
			)
			.run();
		m = (await getMatches(o.id)).find((x) => x.buyer_id === buyer.id)!;
	}
	const updated = await placeBid(m, o, { price: price!, qty, note }, origin, { fromWeb: true });
	await insertEvent({
		type: "public_bid",
		offerId: o.id,
		matchId: updated.id,
		message: ipHash,
		delivery: "none",
	});
	return json({ ok: true, bidUrl: `${origin}/b/${m.token}`, bid: toMatch(updated) }, 201);
}

// ---------- Router ----------

async function route(req: Request): Promise<Response> {
	const url = new URL(req.url);
	const { pathname, origin } = url;
	const parts = pathname.split("/").filter(Boolean);
	const M = req.method;

	// Public
	if (M === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
	if (pathname === "/" && M === "GET") return html(prototypeHtml);
	if (pathname === "/health") return new Response("hopps-platform ok");
	// Browsers ask for this on every visit; not an API call, so no 401 event
	if (pathname === "/favicon.ico") return new Response(null, { status: 204 });
	// Open offers for the public page on "/": only what buyers see, never name, phone or price idea
	if (pathname === "/public/offers" && M === "GET")
		return json(
			(await listOffers()).filter(isOpen).map((o) => ({
				id: o.id,
				variety: o.variety,
				region: o.region,
				city: o.city ?? undefined,
				quantityKg: o.quantity_kg,
				harvestYear: o.harvest_year,
				form: o.form,
				alphaPercent: o.alpha_percent ?? undefined,
				organic: o.organic === 1,
				originSeal: o.origin_seal === 1,
				source: o.source,
				validUntil: o.valid_until,
				createdAt: o.created_at,
			})),
		);
	if (
		parts[0] === "public" &&
		parts[1] === "offers" &&
		parts[2] &&
		parts[3] === "bids" &&
		M === "POST"
	)
		return publicBid(req, parts[2], origin);
	if (pathname === "/connect" && M === "GET") return connectForm();
	if (pathname === "/connect" && M === "POST") return connectSubmit(req);
	if (pathname === "/whatsapp/webhook" && M === "GET") return verifyWebhook(url);
	if (pathname === "/whatsapp/webhook" && M === "POST") return whatsappWebhook(req, origin);

	// Bid page (buyer), secret link from the email
	if (parts[0] === "b" && parts[1] && (M === "GET" || M === "POST"))
		return bid(req, parts[1], origin);

	// Grower page: /p/:token, acceptance via /p/:token/accept (secret link from WhatsApp/SMS)
	if (parts[0] === "p" && parts[1]) {
		const o = await getOfferByToken(parts[1]);
		if (!o) return html("<h1>Link ungültig</h1>", 404);
		const matches = (await getMatches(o.id)).map(toMatch);
		const agentPhone = readConfig().agentPhone;
		if (!parts[2] && M === "GET")
			return html(farmerPage(toOffer(o), matches, agentPhone, parts[1]));
		if (parts[2] === "accept" && M === "GET") {
			const m = matches.find((x) => x.id === url.searchParams.get("m"));
			if (!m || m.status !== "replied" || o.status === "verkauft")
				return html(farmerPage(toOffer(o), matches, agentPhone, parts[1]), 404);
			return html(confirmPage(toOffer(o), m, parts[1]));
		}
		if (["extend", "withdraw", "relist"].includes(parts[2] ?? "") && M === "POST") {
			const r = await lifecycle(o, parts[2]!);
			const fresh = (await getOffer(o.id))!;
			return html(
				farmerPage(toOffer(fresh), matches, agentPhone, parts[1], r.text),
				r.ok ? 200 : r.status,
			);
		}
		if (parts[2] === "new") return newOfferForm(req, o, parts[1], origin);
		if (parts[2] === "accept" && M === "POST") {
			const b = await readBody(req);
			const r = await acceptBid(o, text(b?.matchId), origin);
			const fresh = (await getOffer(o.id))!;
			return html(
				farmerPage(
					toOffer(fresh),
					(await getMatches(o.id)).map(toMatch),
					agentPhone,
					parts[1],
					r.text,
				),
				r.ok ? 200 : r.status,
			);
		}
	}

	// Everything below needs the API token
	if (!authorized(req)) {
		// Log rejected calls (e.g. a misconfigured Telnyx tool), never the token itself
		const h = req.headers.get("authorization") ?? "";
		const shape = h ? `${h.split(" ")[0]} … (${h.length} Zeichen)` : "kein Authorization-Header";
		await insertEvent({
			type: "api_unauthorized",
			message: `${M} ${pathname}: ${shape}`,
			delivery: "none",
		});
		return json({ error: "unauthorized" }, 401);
	}

	if (pathname === "/offers" && M === "POST") return postOffer(req, origin);
	if (pathname === "/offers" && M === "GET")
		return json(
			(await listOffers({ farmerId: url.searchParams.get("farmerId") ?? undefined })).map(toOffer),
		);
	if (parts[0] === "offers" && parts[1]) {
		const o = await getOffer(parts[1]);
		if (!o) return json({ error: "not found" }, 404);
		const action = parts[2];
		if (!action && M === "GET")
			return json({
				offer: toOffer(o),
				farmerUrl: farmerUrl(origin, o),
				matches: (await getMatches(o.id)).map(toMatch),
				messages: (await listOutbox(o.id)).reverse(),
				events: (await listEvents({ offerId: o.id })).map(toEvent).reverse(),
			});
		if (action === "matches" && M === "GET") return json((await getMatches(o.id)).map(toMatch));
		// Request again, e.g. after adding buyers. Nobody is asked twice
		if (action === "request-bids" && M === "POST") return json(await requestBids(o, origin));
		// Validity: +14 days, withdraw, relist (dashboard; the grower uses /p/:token/...)
		if (["extend", "withdraw", "relist"].includes(action ?? "") && M === "POST") {
			const r = await lifecycle(o, action!);
			return json({ text: r.text, offer: toOffer((await getOffer(o.id))!) }, r.ok ? 200 : r.status);
		}
	}

	// Voice agent: read and accept bids
	if (pathname === "/tools/get-bids" && M === "POST") return getBidsForPhone(req);
	if (pathname === "/tools/accept-bid" && M === "POST") return acceptBidByPhone(req, origin);

	// Buyer registry
	if (parts[0] === "buyers") return buyersRoute(req, url, parts);

	// Outbox (SMS, email, WhatsApp) and timeline for the dashboard
	if (pathname === "/messages" && M === "GET")
		return json(await listOutbox(url.searchParams.get("offerId")));
	if (pathname === "/events" && M === "GET")
		return json(
			(
				await listEvents({
					farmerId: url.searchParams.get("farmerId") ?? undefined,
					offerId: url.searchParams.get("offerId") ?? undefined,
				})
			).map(toEvent),
		);

	// Growers and their WhatsApp
	if (pathname === "/farmers" && M === "GET") return json((await listFarmers()).map(toFarmer));
	if (parts[0] === "farmers" && parts[1]) {
		const f = await getFarmer(parts[1]);
		if (!f) return json({ error: "not found" }, 404);
		if (!parts[2] && M === "GET") return json(toFarmer(f));
		if (parts[2] === "messages" && M === "GET") return json(await listWaMessages(f.phone));
	}
	if (pathname === "/notify" && M === "POST") {
		const b = await readBody(req);
		const f = b?.farmerId ? await getFarmer(text(b.farmerId)) : null;
		if (!f || !b?.text) return json({ error: "farmerId und text nötig" }, 400);
		const delivery = await notifyGrower({
			farmerId: f.id,
			phone: f.phone,
			type: text(b.type) || "custom",
			body: text(b.text),
			offerId: b.offerId ? text(b.offerId) : undefined,
		});
		return json({ delivery });
	}

	return json({ error: "not found" }, 404);
}

export default {
	async fetch(req): Promise<Response> {
		try {
			// Cheap, and keeps every page right even between cron runs. Never blocks the request
			await expireDueOffers().catch((e) => console.error("expire failed", e));
			return await route(req);
		} catch (e) {
			if (e instanceof InputError) return json({ error: e.message }, 400);
			console.error(e);
			return json({ error: "server error" }, 500);
		}
	},
	// Daily cron (cloudflare.config.ts): close offers past valid_until
	async scheduled(): Promise<void> {
		const n = await expireDueOffers();
		if (n)
			await insertEvent({
				type: "offers_expired",
				message: `${n} Angebote abgelaufen`,
				delivery: "none",
			});
	},
} satisfies ExportedHandler;
