import type {
	Buyer,
	BuyerMatch,
	BuyerType,
	Farmer,
	HopOffer,
	OfferSource,
	OfferStatus,
	OutboxMessage,
	PlatformEvent,
	WhatsAppStatus,
} from "../../shared/types.ts";
import { env } from "./env.ts";

// Rows as stored in D1 (snake_case), their mapping to the shared types, and small queries

export const db = () => env.DB;
export const nowIso = () => new Date().toISOString();
const opt = <T>(v: T | null): T | undefined => (v === null ? undefined : v);

// ---------- Offers ----------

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
	status: OfferStatus;
	farmer_token: string | null;
	created_at: string;
	source: OfferSource;
	farmer_id: string | null;
	alpha_percent: number | null;
	city: string | null;
	organic: number | null;
	origin_seal: number | null;
	valid_until: string | null;
};

const optBool = (v: number | null) => (v === null ? undefined : v === 1);
export const boolToInt = (v: boolean | undefined) => (v === undefined ? null : v ? 1 : 0);

/** Open = buyers can bid and the grower can accept */
export const isOpen = (o: Pick<OfferRow, "status">) =>
	o.status === "neu" || o.status === "angefragt";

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
	city: opt(r.city),
	organic: optBool(r.organic),
	originSeal: optBool(r.origin_seal),
	validUntil: opt(r.valid_until),
	priceIdeaEurPerKg: opt(r.price_idea_eur_per_kg),
	status: r.status,
	source: r.source,
	farmerId: opt(r.farmer_id),
	createdAt: r.created_at,
});

export async function insertOffer(r: OfferRow): Promise<void> {
	await db()
		.prepare(
			`INSERT INTO offers (id, farmer_name, farmer_phone, region, variety, quantity_kg, harvest_year, form, price_idea_eur_per_kg, status, farmer_token, created_at, source, farmer_id, alpha_percent, city, organic, origin_seal, valid_until)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.bind(
			r.id,
			r.farmer_name,
			r.farmer_phone,
			r.region,
			r.variety,
			r.quantity_kg,
			r.harvest_year,
			r.form,
			r.price_idea_eur_per_kg,
			r.status,
			r.farmer_token,
			r.created_at,
			r.source,
			r.farmer_id,
			r.alpha_percent,
			r.city,
			r.organic,
			r.origin_seal,
			r.valid_until,
		)
		.run();
}

/** Offers past valid_until close. Runs daily (cron) and before every request, so the status is never stale */
export async function expireDueOffers(now = nowIso()): Promise<number> {
	const r = await db()
		.prepare(
			"UPDATE offers SET status = 'abgelaufen' WHERE status IN ('neu', 'angefragt') AND valid_until IS NOT NULL AND valid_until <= ?",
		)
		.bind(now)
		.run();
	return r.meta.changes ?? 0;
}

export const getOffer = (id: string) =>
	db().prepare("SELECT * FROM offers WHERE id = ?").bind(id).first<OfferRow>();

export const getOfferByToken = (token: string) =>
	db().prepare("SELECT * FROM offers WHERE farmer_token = ?").bind(token).first<OfferRow>();

export async function listOffers(
	filter: { farmerId?: string; phone?: string } = {},
	limit = 200,
): Promise<OfferRow[]> {
	const q = filter.farmerId
		? db()
				.prepare("SELECT * FROM offers WHERE farmer_id = ? ORDER BY created_at DESC LIMIT ?")
				.bind(filter.farmerId, limit)
		: filter.phone
			? db()
					.prepare("SELECT * FROM offers WHERE farmer_phone = ? ORDER BY created_at DESC LIMIT ?")
					.bind(filter.phone, limit)
			: db().prepare("SELECT * FROM offers ORDER BY created_at DESC LIMIT ?").bind(limit);
	return (await q.all<OfferRow>()).results;
}

// ---------- Buyers ----------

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
	source: "kartei" | "openbrewerydb" | "web";
	external_id: string | null;
	active: number;
	created_at: string;
};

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

export const getBuyers = async () =>
	(await db().prepare("SELECT * FROM buyers ORDER BY priority, name").all<BuyerRow>()).results.map(
		toBuyer,
	);

export const getBuyerRow = (id: string) =>
	db().prepare("SELECT * FROM buyers WHERE id = ?").bind(id).first<BuyerRow>();

// ---------- Matches (one request to one buyer, incl. the bid) ----------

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
	created_at?: string | null;
	updated_at?: string | null;
};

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

export const getMatches = async (offerId: string) =>
	(
		await db()
			.prepare("SELECT * FROM matches WHERE offer_id = ? ORDER BY id")
			.bind(offerId)
			.all<MatchRow>()
	).results;

export const getMatch = (id: number) =>
	db().prepare("SELECT * FROM matches WHERE id = ?").bind(id).first<MatchRow>();

export const getMatchByToken = (token: string) =>
	db().prepare("SELECT * FROM matches WHERE token = ?").bind(token).first<MatchRow>();

/** Bids still open for acceptance, best first */
export const openBids = (matches: MatchRow[]) =>
	matches
		.filter((m) => m.status === "replied" && m.bid_eur_per_kg !== null)
		.sort((a, b) => b.bid_eur_per_kg! - a.bid_eur_per_kg!);

// ---------- Outbox (SMS, email, WhatsApp) ----------

export type MessageRow = {
	id: number;
	offer_id: string | null;
	channel: OutboxMessage["channel"];
	to_addr: string;
	subject: string | null;
	body: string;
	status: OutboxMessage["status"];
	error: string | null;
	created_at: string;
};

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

export async function logOutbox(m: {
	offerId?: string;
	channel: OutboxMessage["channel"];
	to: string;
	subject?: string;
	body: string;
	status: OutboxMessage["status"];
	error?: string;
}): Promise<void> {
	await db()
		.prepare(
			"INSERT INTO messages (offer_id, channel, to_addr, subject, body, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		)
		.bind(
			m.offerId ?? null,
			m.channel,
			m.to,
			m.subject ?? null,
			m.body,
			m.status,
			m.error ?? null,
			nowIso(),
		)
		.run();
}

export async function listOutbox(offerId?: string | null): Promise<OutboxMessage[]> {
	const stmt = offerId
		? db()
				.prepare("SELECT * FROM messages WHERE offer_id = ? ORDER BY id DESC LIMIT 200")
				.bind(offerId)
		: db().prepare("SELECT * FROM messages ORDER BY id DESC LIMIT 200");
	return (await stmt.all<MessageRow>()).results.map(toMessage);
}

// ---------- Growers ----------

export type FarmerRow = {
	id: string;
	name: string | null;
	phone: string;
	whatsapp_status: WhatsAppStatus;
	connect_code: string | null;
	last_inbound_at: string | null;
	created_at: string;
	city?: string | null;
};

export const toFarmer = (r: FarmerRow): Farmer => ({
	id: r.id,
	name: opt(r.name),
	city: opt(r.city ?? null),
	phone: r.phone,
	whatsappStatus: r.whatsapp_status,
	lastInboundAt: opt(r.last_inbound_at),
	createdAt: r.created_at,
});

export const getFarmerByPhone = (phone: string) =>
	db().prepare("SELECT * FROM farmers WHERE phone = ?").bind(phone).first<FarmerRow>();
export const getFarmer = (id: string) =>
	db().prepare("SELECT * FROM farmers WHERE id = ?").bind(id).first<FarmerRow>();
export const getFarmerByCode = (code: string) =>
	db()
		.prepare("SELECT * FROM farmers WHERE connect_code = ?")
		.bind(code.toUpperCase())
		.first<FarmerRow>();

export async function listFarmers(): Promise<FarmerRow[]> {
	return (
		await db().prepare("SELECT * FROM farmers ORDER BY created_at DESC LIMIT 500").all<FarmerRow>()
	).results;
}

/** Gets the grower or creates them; fills in a missing name. */
export async function upsertFarmer(phone: string, name?: string): Promise<FarmerRow> {
	const existing = await getFarmerByPhone(phone);
	if (existing) {
		if (name && !existing.name) {
			await db().prepare("UPDATE farmers SET name = ? WHERE id = ?").bind(name, existing.id).run();
			existing.name = name;
		}
		return existing;
	}
	const row: FarmerRow = {
		id: crypto.randomUUID(),
		name: name ?? null,
		phone,
		whatsapp_status: "none",
		connect_code: null,
		last_inbound_at: null,
		created_at: nowIso(),
	};
	await db()
		.prepare(
			"INSERT INTO farmers (id, name, phone, whatsapp_status, created_at) VALUES (?, ?, ?, ?, ?)",
		)
		.bind(row.id, row.name, row.phone, row.whatsapp_status, row.created_at)
		.run();
	return row;
}

export async function updateFarmer(
	id: string,
	patch: Partial<
		Pick<
			FarmerRow,
			"name" | "phone" | "whatsapp_status" | "connect_code" | "last_inbound_at" | "city"
		>
	>,
): Promise<void> {
	const keys = Object.keys(patch) as (keyof typeof patch)[];
	if (!keys.length) return;
	await db()
		.prepare(`UPDATE farmers SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`)
		.bind(...keys.map((k) => patch[k] ?? null), id)
		.run();
}

export async function deleteFarmerIfUnused(id: string): Promise<void> {
	const used = await db()
		.prepare("SELECT 1 FROM offers WHERE farmer_id = ? LIMIT 1")
		.bind(id)
		.first();
	if (!used) await db().prepare("DELETE FROM farmers WHERE id = ?").bind(id).run();
}

// ---------- Events ----------

type EventRow = {
	id: number;
	type: string;
	farmer_id: string | null;
	offer_id: string | null;
	match_id: number | null;
	message: string | null;
	delivery: PlatformEvent["delivery"];
	created_at: string;
};

export const toEvent = (r: EventRow): PlatformEvent => ({
	id: r.id,
	type: r.type,
	farmerId: opt(r.farmer_id),
	offerId: opt(r.offer_id),
	matchId: opt(r.match_id),
	message: opt(r.message),
	delivery: r.delivery,
	createdAt: r.created_at,
});

export async function insertEvent(e: Omit<PlatformEvent, "id" | "createdAt">): Promise<void> {
	await db()
		.prepare(
			"INSERT INTO events (type, farmer_id, offer_id, match_id, message, delivery, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
		)
		.bind(
			e.type,
			e.farmerId ?? null,
			e.offerId ?? null,
			e.matchId ?? null,
			e.message ?? null,
			e.delivery,
			nowIso(),
		)
		.run();
}

export async function listEvents(filter: {
	farmerId?: string;
	offerId?: string;
}): Promise<EventRow[]> {
	const where: string[] = [];
	const args: string[] = [];
	if (filter.farmerId) {
		where.push("farmer_id = ?");
		args.push(filter.farmerId);
	}
	if (filter.offerId) {
		where.push("offer_id = ?");
		args.push(filter.offerId);
	}
	const sql = `SELECT * FROM events ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY id DESC LIMIT 200`;
	return (
		await db()
			.prepare(sql)
			.bind(...args)
			.all<EventRow>()
	).results;
}

// ---------- WhatsApp messages (chat history incl. delivery status from Meta) ----------

export async function logInbound(
	phone: string,
	farmerId: string | null,
	waMessageId: string,
	kind: string,
	body: string | undefined,
): Promise<boolean> {
	const r = await db()
		.prepare(
			"INSERT OR IGNORE INTO wa_messages (farmer_id, phone, direction, wa_message_id, kind, body, status, created_at) VALUES (?, ?, 'in', ?, ?, ?, 'received', ?)",
		)
		.bind(farmerId, phone, waMessageId, kind, body ?? null, nowIso())
		.run();
	return r.meta.changes > 0; // false = already processed (Meta may deliver webhooks twice)
}

export async function logOutbound(
	phone: string,
	farmerId: string | null,
	kind: string,
	body: string,
	status: string,
	waMessageId?: string,
	error?: string,
): Promise<void> {
	await db()
		.prepare(
			"INSERT INTO wa_messages (farmer_id, phone, direction, wa_message_id, kind, body, status, error, created_at) VALUES (?, ?, 'out', ?, ?, ?, ?, ?, ?)",
		)
		.bind(farmerId, phone, waMessageId ?? null, kind, body, status, error ?? null, nowIso())
		.run();
}

export async function updateMessageStatus(
	waMessageId: string,
	status: string,
	error?: string,
): Promise<void> {
	await db()
		.prepare(
			"UPDATE wa_messages SET status = ?, error = COALESCE(?, error) WHERE wa_message_id = ?",
		)
		.bind(status, error ?? null, waMessageId)
		.run();
}

export async function listWaMessages(phone: string): Promise<Record<string, unknown>[]> {
	return (
		await db()
			.prepare("SELECT * FROM wa_messages WHERE phone = ? ORDER BY id DESC LIMIT 200")
			.bind(phone)
			.all()
	).results;
}

// ---------- WhatsApp chat sessions ----------

export type Draft = {
	name?: string;
	variety?: string;
	quantityKg?: number;
	harvestYear?: number;
	form?: string;
	region?: string;
	priceIdeaEurPerKg?: number;
	priceAsked?: boolean;
	matchId?: number; // bid waiting for "Ja, verkaufen"
};

export async function getSession(phone: string): Promise<{ state: string; draft: Draft } | null> {
	const r = await db()
		.prepare("SELECT * FROM wa_sessions WHERE phone = ?")
		.bind(phone)
		.first<{ state: string; draft: string; updated_at: string }>();
	if (!r) return null;
	if (Date.now() - Date.parse(r.updated_at) > 24 * 3600 * 1000) {
		await clearSession(phone);
		return null;
	}
	return { state: r.state, draft: JSON.parse(r.draft) as Draft };
}

export async function saveSession(phone: string, state: string, draft: Draft): Promise<void> {
	await db()
		.prepare(
			"INSERT INTO wa_sessions (phone, state, draft, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(phone) DO UPDATE SET state = excluded.state, draft = excluded.draft, updated_at = excluded.updated_at",
		)
		.bind(phone, state, JSON.stringify(draft), nowIso())
		.run();
}

export async function clearSession(phone: string): Promise<void> {
	await db().prepare("DELETE FROM wa_sessions WHERE phone = ?").bind(phone).run();
}
