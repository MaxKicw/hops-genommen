import { env } from "cloudflare:workers";
import type { HopOffer } from "../../shared/types.ts";

const json = (data: unknown, status = 200) => Response.json(data, { status });

type OfferRow = {
	id: string;
	farmer_name: string;
	farmer_phone: string;
	region: string;
	variety: string;
	quantity_kg: number;
	harvest_year: number;
	form: string;
	price_idea_eur_per_kg: number | null;
	created_at: string;
};

const toOffer = (r: OfferRow): HopOffer => ({
	id: r.id,
	farmerName: r.farmer_name,
	farmerPhone: r.farmer_phone,
	region: r.region,
	variety: r.variety,
	quantityKg: r.quantity_kg,
	harvestYear: r.harvest_year,
	form: r.form,
	priceIdeaEurPerKg: r.price_idea_eur_per_kg ?? undefined,
	createdAt: r.created_at,
});

// Tool-Call `createOffer` vom Telnyx-Assistant (und später WhatsApp)
async function createOffer(req: Request): Promise<Response> {
	const b = (await req.json().catch(() => null)) as Partial<HopOffer> | null;
	const missing = (["farmerName", "farmerPhone", "region", "variety", "quantityKg", "harvestYear", "form"] as const).filter(
		(k) => b?.[k] === undefined || b?.[k] === "",
	);
	if (!b || missing.length) return json({ error: "missing fields", missing }, 400);

	const offer: HopOffer = {
		id: crypto.randomUUID(),
		farmerName: String(b.farmerName),
		farmerPhone: String(b.farmerPhone),
		region: String(b.region),
		variety: String(b.variety),
		quantityKg: Number(b.quantityKg),
		harvestYear: Number(b.harvestYear),
		form: String(b.form),
		priceIdeaEurPerKg: b.priceIdeaEurPerKg === undefined ? undefined : Number(b.priceIdeaEurPerKg),
		createdAt: new Date().toISOString(),
	};

	await env.DB.prepare(
		`INSERT INTO offers (id, farmer_name, farmer_phone, region, variety, quantity_kg, harvest_year, form, price_idea_eur_per_kg, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	)
		.bind(
			offer.id,
			offer.farmerName,
			offer.farmerPhone,
			offer.region,
			offer.variety,
			offer.quantityKg,
			offer.harvestYear,
			offer.form,
			offer.priceIdeaEurPerKg ?? null,
			offer.createdAt,
		)
		.run();

	return json(offer, 201);
}

export default {
	async fetch(req): Promise<Response> {
		const { pathname } = new URL(req.url);

		if (req.method === "POST" && pathname === "/offers") return createOffer(req);

		if (req.method === "GET" && pathname === "/offers") {
			const { results } = await env.DB.prepare("SELECT * FROM offers ORDER BY created_at DESC").all<OfferRow>();
			return json(results.map(toOffer));
		}

		const m = pathname.match(/^\/offers\/([^/]+)\/matches$/);
		if (req.method === "GET" && m) {
			const { results } = await env.DB.prepare("SELECT * FROM matches WHERE offer_id = ?").bind(m[1]).all();
			return json(results);
		}

		if (pathname === "/") return new Response("hopps-platform ok");
		return json({ error: "not found" }, 404);
	},
} satisfies ExportedHandler;
