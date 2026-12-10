import type { Buyer, BuyerType } from "../../shared/types.ts";
import { breweriesNear, breweryAsBuyer, breweryById } from "./brewerydb.ts";
import { handleInbound, handleStatuses } from "./chat.ts";
import { connectForm, connectSubmit } from "./connect.ts";
import {
	type BuyerRow,
	db,
	getBuyers,
	getFarmer,
	getMatchByToken,
	getMatches,
	getOffer,
	getOfferByToken,
	insertEvent,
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
	InputError,
	acceptBid,
	acceptBidForPhone,
	bidsOverview,
	createOffer,
	farmerUrl,
	placeBid,
	requestBids,
} from "./flow.ts";
import { regionCoords } from "./matching.ts";
import { notifyGrower } from "./messenger.ts";
import { readConfig } from "./notify.ts";
import { bidPage, confirmPage, farmerPage } from "./pages.ts";
import { normalizePhone } from "./phone.ts";
import { parseWebhook, verifySignature } from "./whatsapp.ts";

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
	if (!env.API_TOKEN) return true; // local without token
	const h = req.headers.get("authorization") ?? "";
	const token = h.startsWith("Bearer ") ? h.slice(7) : (req.headers.get("x-api-key") ?? "");
	return token === env.API_TOKEN;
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

async function postOffer(req: Request, origin: string): Promise<Response> {
	const b = await readBody(req);
	const required = [
		"farmerName",
		"farmerPhone",
		"region",
		"variety",
		"quantityKg",
		"harvestYear",
	] as const;
	const missing = required.filter((k) => b?.[k] === undefined || b?.[k] === null || b?.[k] === "");
	if (!b || missing.length) {
		await insertEvent({
			type: "offer_rejected",
			message: `missing ${missing.join(",")}; received ${JSON.stringify(b)?.slice(0, 500)}`,
			delivery: "none",
		});
		return json({ error: "missing fields", missing }, 400);
	}

	const quantityKg = toNumber(b.quantityKg);
	const harvestYear = toNumber(b.harvestYear);
	const priceIdea = toNumber(b.priceIdeaEurPerKg);
	const alpha = toNumber(b.alphaPercent);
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
		uncontracted === undefined && "uncontracted",
		!normalizePhone(text(b.farmerPhone)) && "farmerPhone",
	].filter(Boolean);
	if (invalid.length) {
		await insertEvent({
			type: "offer_rejected",
			message: `invalid ${invalid.join(",")}; received ${JSON.stringify(b).slice(0, 500)}`,
			delivery: "none",
		});
		return json({ error: "invalid fields", invalid }, 400);
	}
	if (!uncontracted)
		return json(
			{
				error: "not free",
				text: "Für Hopfen, der schon im Vertrag ist, holen wir keine Gebote ein. Melden Sie sich gern, wenn Sie freie Ware haben.",
			},
			422,
		);

	const source = b.source === "phone" || b.source === "whatsapp" ? b.source : "api";
	const r = await createOffer(
		{
			farmerName: text(b.farmerName),
			farmerPhone: text(b.farmerPhone),
			region: text(b.region),
			variety: text(b.variety),
			quantityKg: quantityKg!,
			harvestYear: harvestYear!,
			form: text(b.form),
			alphaPercent: alpha,
			priceIdeaEurPerKg: priceIdea,
			source,
			whatsappOptIn:
				b.whatsappOptIn === true || b.whatsappOptIn === "true" || b.whatsappOptIn === "ja",
		},
		origin,
	);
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

// ---------- Router ----------

async function route(req: Request): Promise<Response> {
	const url = new URL(req.url);
	const { pathname, origin } = url;
	const parts = pathname.split("/").filter(Boolean);
	const M = req.method;

	// Public
	if (M === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
	if (pathname === "/") return new Response("hopps-platform ok");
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
			return await route(req);
		} catch (e) {
			if (e instanceof InputError) return json({ error: e.message }, 400);
			console.error(e);
			return json({ error: "server error" }, 500);
		}
	},
} satisfies ExportedHandler;
