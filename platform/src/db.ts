import type {
	BuyerMatch,
	Farmer,
	HopOffer,
	OfferSource,
	PlatformEvent,
	WhatsAppStatus,
} from "../../shared/types.ts";
import { env } from "./env.ts";

const db = () => env.DB;
export const nowIso = () => new Date().toISOString();

// ---------- Landwirte ----------

type FarmerRow = {
	id: string;
	name: string | null;
	phone: string;
	whatsapp_status: WhatsAppStatus;
	connect_code: string | null;
	last_inbound_at: string | null;
	created_at: string;
};

export const toFarmer = (r: FarmerRow): Farmer => ({
	id: r.id,
	name: r.name ?? undefined,
	phone: r.phone,
	whatsappStatus: r.whatsapp_status,
	lastInboundAt: r.last_inbound_at ?? undefined,
	createdAt: r.created_at,
});

export async function getFarmerByPhone(phone: string): Promise<FarmerRow | null> {
	return db().prepare("SELECT * FROM farmers WHERE phone = ?").bind(phone).first<FarmerRow>();
}

export async function getFarmer(id: string): Promise<FarmerRow | null> {
	return db().prepare("SELECT * FROM farmers WHERE id = ?").bind(id).first<FarmerRow>();
}

export async function getFarmerByCode(code: string): Promise<FarmerRow | null> {
	return db()
		.prepare("SELECT * FROM farmers WHERE connect_code = ?")
		.bind(code.toUpperCase())
		.first<FarmerRow>();
}

export async function listFarmers(): Promise<FarmerRow[]> {
	return (
		await db().prepare("SELECT * FROM farmers ORDER BY created_at DESC LIMIT 500").all<FarmerRow>()
	).results;
}

/** Legt den Landwirt an oder holt ihn; ein fehlender Name wird ergänzt. */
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
		Pick<FarmerRow, "name" | "phone" | "whatsapp_status" | "connect_code" | "last_inbound_at">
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

// ---------- Angebote ----------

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
	created_at: string;
	source: OfferSource;
	farmer_id: string | null;
	status: "open" | "withdrawn";
};

export const toOffer = (r: OfferRow): HopOffer => ({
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
	source: r.source,
	farmerId: r.farmer_id ?? undefined,
	status: r.status,
});

export async function insertOffer(o: HopOffer): Promise<void> {
	await db()
		.prepare(
			`INSERT INTO offers (id, farmer_name, farmer_phone, region, variety, quantity_kg, harvest_year, form, price_idea_eur_per_kg, created_at, source, farmer_id, status)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`,
		)
		.bind(
			o.id,
			o.farmerName,
			o.farmerPhone,
			o.region,
			o.variety,
			o.quantityKg,
			o.harvestYear,
			o.form,
			o.priceIdeaEurPerKg ?? null,
			o.createdAt,
			o.source ?? "api",
			o.farmerId ?? null,
		)
		.run();
}

export async function getOffer(id: string): Promise<OfferRow | null> {
	return db().prepare("SELECT * FROM offers WHERE id = ?").bind(id).first<OfferRow>();
}

export async function listOffers(farmerId?: string, limit = 200): Promise<OfferRow[]> {
	const q = farmerId
		? db()
				.prepare("SELECT * FROM offers WHERE farmer_id = ? ORDER BY created_at DESC LIMIT ?")
				.bind(farmerId, limit)
		: db().prepare("SELECT * FROM offers ORDER BY created_at DESC LIMIT ?").bind(limit);
	return (await q.all<OfferRow>()).results;
}

export async function setOfferStatus(id: string, status: "open" | "withdrawn"): Promise<void> {
	await db().prepare("UPDATE offers SET status = ? WHERE id = ?").bind(status, id).run();
}

// ---------- Matches ----------

type MatchRow = {
	id: number;
	offer_id: string;
	buyer_name: string;
	country: string;
	channel: BuyerMatch["channel"];
	contact: string | null;
	reason: string;
	status: BuyerMatch["status"];
	created_at: string | null;
	updated_at: string | null;
};

export const toMatch = (r: MatchRow): BuyerMatch => ({
	id: r.id,
	offerId: r.offer_id,
	buyerName: r.buyer_name,
	country: r.country,
	channel: r.channel,
	contact: r.contact ?? undefined,
	reason: r.reason,
	status: r.status,
	createdAt: r.created_at ?? undefined,
	updatedAt: r.updated_at ?? undefined,
});

export async function listMatches(offerId: string): Promise<MatchRow[]> {
	return (
		await db()
			.prepare("SELECT * FROM matches WHERE offer_id = ? ORDER BY id")
			.bind(offerId)
			.all<MatchRow>()
	).results;
}

export async function getMatch(id: number): Promise<MatchRow | null> {
	return db().prepare("SELECT * FROM matches WHERE id = ?").bind(id).first<MatchRow>();
}

export async function insertMatch(
	m: Omit<BuyerMatch, "id" | "createdAt" | "updatedAt">,
): Promise<MatchRow> {
	const ts = nowIso();
	const row = await db()
		.prepare(
			`INSERT INTO matches (offer_id, buyer_name, country, channel, contact, reason, status, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
		)
		.bind(
			m.offerId,
			m.buyerName,
			m.country,
			m.channel,
			m.contact ?? null,
			m.reason,
			m.status,
			ts,
			ts,
		)
		.first<MatchRow>();
	if (!row) throw new Error("insert match failed");
	return row;
}

export async function updateMatch(
	id: number,
	patch: { status?: BuyerMatch["status"]; contact?: string },
): Promise<void> {
	await db()
		.prepare(
			"UPDATE matches SET status = COALESCE(?, status), contact = COALESCE(?, contact), updated_at = ? WHERE id = ?",
		)
		.bind(patch.status ?? null, patch.contact ?? null, nowIso(), id)
		.run();
}

// ---------- Ereignisse ----------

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
	farmerId: r.farmer_id ?? undefined,
	offerId: r.offer_id ?? undefined,
	matchId: r.match_id ?? undefined,
	message: r.message ?? undefined,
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

// ---------- WhatsApp-Nachrichten ----------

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
	return r.meta.changes > 0; // false = schon verarbeitet (Meta schickt Webhooks ggf. doppelt)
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

export async function listMessages(phone: string): Promise<Record<string, unknown>[]> {
	return (
		await db()
			.prepare("SELECT * FROM wa_messages WHERE phone = ? ORDER BY id DESC LIMIT 200")
			.bind(phone)
			.all()
	).results;
}

// ---------- Chat-Sitzungen ----------

export type Draft = {
	name?: string;
	variety?: string;
	quantityKg?: number;
	harvestYear?: number;
	form?: string;
	region?: string;
	priceIdeaEurPerKg?: number;
	priceAsked?: boolean;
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
