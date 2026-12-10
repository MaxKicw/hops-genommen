import { handleInbound, handleStatuses } from "./chat.ts";
import { connectForm, connectSubmit } from "./connect.ts";
import {
	getFarmer,
	getOffer,
	listEvents,
	listFarmers,
	listMatches,
	listMessages,
	listOffers,
	toEvent,
	toFarmer,
	toMatch,
	toOffer,
} from "./db.ts";
import { env } from "./env.ts";
import { notify } from "./messenger.ts";
import {
	InputError,
	type MatchInput,
	addMatches,
	changeMatch,
	createOffer,
	withdrawOffer,
} from "./service.ts";
import { parseWebhook, verifySignature } from "./whatsapp.ts";

const json = (data: unknown, status = 200) => Response.json(data, { status });

function authorized(req: Request): boolean {
	if (!env.API_TOKEN) return true; // lokal ohne Token
	const h = req.headers.get("authorization") ?? "";
	const token = h.startsWith("Bearer ") ? h.slice(7) : (req.headers.get("x-api-key") ?? "");
	return token === env.API_TOKEN;
}

async function readJson<T>(req: Request): Promise<T | null> {
	return (await req.json().catch(() => null)) as T | null;
}

// Tool-Call `createOffer` vom Telnyx-Assistant, Dashboard oder anderen Quellen
async function postOffer(req: Request): Promise<Response> {
	const b = await readJson<Record<string, unknown>>(req);
	const required = [
		"farmerName",
		"farmerPhone",
		"region",
		"variety",
		"quantityKg",
		"harvestYear",
		"form",
	] as const;
	const missing = required.filter((k) => b?.[k] === undefined || b?.[k] === null || b?.[k] === "");
	if (!b || missing.length) return json({ error: "missing fields", missing }, 400);
	const quantityKg = Number(b.quantityKg);
	const harvestYear = Number(b.harvestYear);
	const price =
		b.priceIdeaEurPerKg === undefined || b.priceIdeaEurPerKg === null || b.priceIdeaEurPerKg === ""
			? undefined
			: Number(b.priceIdeaEurPerKg);
	if (!(quantityKg > 0) || !Number.isInteger(harvestYear) || (price !== undefined && !(price > 0)))
		return json({ error: "quantityKg, harvestYear oder priceIdeaEurPerKg ungültig" }, 400);
	const source = b.source === "phone" || b.source === "whatsapp" ? b.source : "api";
	const offer = await createOffer({
		farmerName: String(b.farmerName),
		farmerPhone: String(b.farmerPhone),
		region: String(b.region),
		variety: String(b.variety),
		quantityKg,
		harvestYear,
		form: String(b.form),
		priceIdeaEurPerKg: price,
		source,
		whatsappOptIn:
			b.whatsappOptIn === true || b.whatsappOptIn === "true" || b.whatsappOptIn === "ja",
	});
	return json(offer, 201);
}

async function whatsappWebhook(req: Request): Promise<Response> {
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
	// Fehler loggen, aber 200 antworten: sonst stellt Meta den Webhook immer wieder zu.
	try {
		await handleStatuses(statuses);
		for (const m of messages) await handleInbound(m);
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

async function route(req: Request): Promise<Response> {
	const url = new URL(req.url);
	const { pathname } = url;
	const m = req.method;

	// öffentlich
	if (pathname === "/") return new Response("hopps-platform ok");
	if (pathname === "/connect" && m === "GET") return connectForm();
	if (pathname === "/connect" && m === "POST") return connectSubmit(req);
	if (pathname === "/whatsapp/webhook" && m === "GET") return verifyWebhook(url);
	if (pathname === "/whatsapp/webhook" && m === "POST") return whatsappWebhook(req);

	// API (Bearer-Token, sobald API_TOKEN gesetzt ist)
	if (!authorized(req)) return json({ error: "unauthorized" }, 401);

	if (pathname === "/offers" && m === "POST") return postOffer(req);
	if (pathname === "/offers" && m === "GET")
		return json((await listOffers(url.searchParams.get("farmerId") ?? undefined)).map(toOffer));

	let p = pathname.match(/^\/offers\/([^/]+)$/);
	if (p && m === "GET") {
		const o = await getOffer(p[1]);
		return o ? json(toOffer(o)) : json({ error: "not found" }, 404);
	}
	p = pathname.match(/^\/offers\/([^/]+)\/withdraw$/);
	if (p && m === "POST") {
		const o = await withdrawOffer(p[1]);
		return o ? json(o) : json({ error: "not found" }, 404);
	}
	p = pathname.match(/^\/offers\/([^/]+)\/matches$/);
	if (p && m === "GET") return json((await listMatches(p[1])).map(toMatch));
	if (p && m === "POST") {
		const b = await readJson<MatchInput | MatchInput[]>(req);
		if (!b) return json({ error: "invalid json" }, 400);
		const created = await addMatches(p[1], Array.isArray(b) ? b : [b]);
		return created ? json(created, 201) : json({ error: "not found" }, 404);
	}
	p = pathname.match(/^\/matches\/(\d+)$/);
	if (p && m === "PATCH") {
		const b = await readJson<{ status?: string; contact?: string }>(req);
		if (!b) return json({ error: "invalid json" }, 400);
		return (await changeMatch(Number(p[1]), b))
			? json({ ok: true })
			: json({ error: "not found" }, 404);
	}
	if (pathname === "/events" && m === "GET")
		return json(
			(
				await listEvents({
					farmerId: url.searchParams.get("farmerId") ?? undefined,
					offerId: url.searchParams.get("offerId") ?? undefined,
				})
			).map(toEvent),
		);
	if (pathname === "/farmers" && m === "GET") return json((await listFarmers()).map(toFarmer));
	p = pathname.match(/^\/farmers\/([^/]+)$/);
	if (p && m === "GET") {
		const f = await getFarmer(p[1]);
		return f ? json(toFarmer(f)) : json({ error: "not found" }, 404);
	}
	p = pathname.match(/^\/farmers\/([^/]+)\/messages$/);
	if (p && m === "GET") {
		const f = await getFarmer(p[1]);
		return f ? json(await listMessages(f.phone)) : json({ error: "not found" }, 404);
	}
	if (pathname === "/notify" && m === "POST") {
		const b = await readJson<{ farmerId?: string; text?: string; type?: string; offerId?: string }>(
			req,
		);
		if (!b?.farmerId || !b.text) return json({ error: "farmerId und text nötig" }, 400);
		const f = await getFarmer(b.farmerId);
		if (!f) return json({ error: "not found" }, 404);
		const delivery = await notify(f.id, b.type ?? "custom", b.text, { offerId: b.offerId });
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
			return json({ error: "internal error" }, 500);
		}
	},
} satisfies ExportedHandler;
