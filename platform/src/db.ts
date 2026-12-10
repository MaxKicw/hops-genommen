import type { Buyer, BuyerMatch, BuyerType, HopOffer, OutboxMessage } from "../../shared/types.ts";

// Rows as stored in D1 (snake_case) and their mapping to the shared types

export type OfferRow = {
	id: string;
	farmer_name: string;
	farmer_phone: string;
	region: string;
	variety: string;
	quantity_kg: number;
	harvest_year: number;
	form: string;
	price_idea_eur_per_kg: number | null;
	status: "neu" | "angefragt" | "verkauft";
	farmer_token: string | null;
	created_at: string;
	alpha_percent: number | null;
};

export type BuyerRow = {
	id: string;
	name: string;
	type: BuyerType;
	email: string | null;
	phone: string | null;
	city: string | null;
	country: string;
	lat: number | null;
	lon: number | null;
	priority: number;
	varieties: string;
	notes: string | null;
	source: "kartei" | "openbrewerydb";
	external_id: string | null;
	active: number;
	created_at: string;
};

export type MatchRow = {
	id: number;
	offer_id: string;
	buyer_id: string | null;
	buyer_name: string;
	buyer_type: BuyerType | null;
	country: string;
	channel: "email" | "marketplace";
	contact: string | null;
	reason: string;
	status: BuyerMatch["status"];
	token: string | null;
	bid_eur_per_kg: number | null;
	bid_quantity_kg: number | null;
	bid_note: string | null;
	bid_at: string | null;
};

export type MessageRow = {
	id: number;
	offer_id: string | null;
	channel: "sms" | "email";
	to_addr: string;
	subject: string | null;
	body: string;
	status: OutboxMessage["status"];
	error: string | null;
	created_at: string;
};

const opt = <T>(v: T | null): T | undefined => (v === null ? undefined : v);

export const toOffer = (r: OfferRow): HopOffer => ({
	id: r.id,
	farmerName: r.farmer_name,
	farmerPhone: r.farmer_phone,
	region: r.region,
	variety: r.variety,
	quantityKg: r.quantity_kg,
	harvestYear: r.harvest_year,
	form: r.form,
	alphaPercent: opt(r.alpha_percent),
	priceIdeaEurPerKg: opt(r.price_idea_eur_per_kg),
	status: r.status,
	createdAt: r.created_at,
});

export const toBuyer = (r: BuyerRow): Buyer => ({
	id: r.id,
	name: r.name,
	type: r.type,
	email: opt(r.email),
	phone: opt(r.phone),
	city: opt(r.city),
	country: r.country,
	lat: opt(r.lat),
	lon: opt(r.lon),
	priority: Math.min(3, Math.max(1, r.priority)) as Buyer["priority"],
	varieties: r.varieties
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean),
	notes: opt(r.notes),
	source: r.source,
	externalId: opt(r.external_id),
	active: r.active === 1,
	createdAt: r.created_at,
});

// The link token stays internal, it doesn't belong in the dashboard
export const toMatch = (r: MatchRow): BuyerMatch => ({
	id: String(r.id),
	offerId: r.offer_id,
	buyerId: opt(r.buyer_id),
	buyerName: r.buyer_name,
	buyerType: opt(r.buyer_type),
	country: r.country,
	channel: r.channel,
	contact: opt(r.contact),
	reason: r.reason,
	status: r.status,
	bidEurPerKg: opt(r.bid_eur_per_kg),
	bidQuantityKg: opt(r.bid_quantity_kg),
	bidNote: opt(r.bid_note),
	bidAt: opt(r.bid_at),
});

export const toMessage = (r: MessageRow): OutboxMessage => ({
	id: r.id,
	offerId: opt(r.offer_id),
	channel: r.channel,
	to: r.to_addr,
	subject: opt(r.subject),
	body: r.body,
	status: r.status,
	error: opt(r.error),
	createdAt: r.created_at,
});

// Phone numbers as +49… so the agent finds offers by caller ID
export function normalizePhone(raw: string): string {
	const cleaned = raw.replace(/[^\d+]/g, "");
	if (cleaned.startsWith("+")) return cleaned;
	if (cleaned.startsWith("00")) return "+" + cleaned.slice(2);
	if (cleaned.startsWith("0")) return "+49" + cleaned.slice(1);
	return cleaned;
}
