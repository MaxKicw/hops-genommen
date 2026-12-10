// Messages to growers. WhatsApp first (if the grower agreed or wrote to us), SMS as fallback.
// Every message is logged: as an event (timeline) and in the outbox (messages).
import type { PlatformEvent } from "../../shared/types.ts";
import { type FarmerRow, getFarmer, insertEvent, logOutbound, logOutbox } from "./db.ts";
import { env } from "./env.ts";
import { sendSms } from "./notify.ts";
import { toWaId } from "./phone.ts";
import { type Button, type OutMessage, plainText, sendWhatsApp } from "./whatsapp.ts";

const WINDOW_MS = 24 * 3600 * 1000;

const waConfig = () => ({
	token: env.WA_ACCESS_TOKEN,
	phoneNumberId: env.WA_PHONE_NUMBER_ID,
	graphVersion: env.WA_GRAPH_VERSION,
});

type FarmerLike = Pick<FarmerRow, "id" | "phone" | "whatsapp_status" | "last_inbound_at">;

export const windowOpen = (f: FarmerLike) =>
	!!f.last_inbound_at && Date.now() - Date.parse(f.last_inbound_at) < WINDOW_MS;

export const whatsappAllowed = (f: FarmerLike | null | undefined) =>
	!!f && (f.whatsapp_status === "connected" || f.whatsapp_status === "opted_in");

/** Reply inside a running chat (the grower just wrote, the 24 h window is open). */
export async function reply(
	f: FarmerLike,
	body: string,
	buttons?: Button[],
	offerId?: string,
): Promise<PlatformEvent["delivery"]> {
	return deliverWhatsApp(
		f,
		buttons?.length ? { kind: "buttons", body, buttons } : { kind: "text", body },
		offerId,
	);
}

/**
 * Proactive message to a grower.
 * - WhatsApp if allowed: as a normal message in the 24 h window, else via the template WA_TEMPLATE_NAME.
 * - Otherwise SMS (smsBody, defaults to body). After STOP the grower gets nothing on WhatsApp, only SMS.
 */
export async function notifyGrower(opts: {
	farmerId?: string | null;
	phone: string;
	type: string;
	body: string;
	smsBody?: string;
	buttons?: Button[];
	offerId?: string;
	matchId?: number;
}): Promise<PlatformEvent["delivery"]> {
	const f = opts.farmerId ? await getFarmer(opts.farmerId) : null;
	let delivery: PlatformEvent["delivery"] = "skipped";

	if (whatsappAllowed(f)) {
		if (windowOpen(f!))
			delivery = await deliverWhatsApp(
				f!,
				opts.buttons?.length
					? { kind: "buttons", body: opts.body, buttons: opts.buttons }
					: { kind: "text", body: opts.body },
				opts.offerId,
			);
		else if (env.WA_TEMPLATE_NAME)
			delivery = await deliverWhatsApp(
				f!,
				{
					kind: "template",
					name: env.WA_TEMPLATE_NAME,
					lang: env.WA_TEMPLATE_LANG || "de",
					params: [opts.body],
				},
				opts.offerId,
			);
	}
	if (delivery === "skipped" || delivery === "failed") {
		const r = await sendSms({
			offerId: opts.offerId,
			to: opts.phone,
			body: opts.smsBody ?? `Hops genommen: ${opts.body}`,
		});
		delivery = r === "failed" ? "failed" : "sms";
	}

	await insertEvent({
		type: opts.type,
		farmerId: f?.id ?? opts.farmerId ?? undefined,
		offerId: opts.offerId,
		matchId: opts.matchId,
		message: opts.body,
		delivery,
	});
	return delivery;
}

async function deliverWhatsApp(
	f: FarmerLike,
	msg: OutMessage,
	offerId?: string,
): Promise<PlatformEvent["delivery"]> {
	const res = await sendWhatsApp(waConfig(), toWaId(f.phone), msg);
	const kind = msg.kind === "buttons" ? "interactive" : msg.kind;
	await logOutbound(f.phone, f.id, kind, plainText(msg), res.status, res.id, res.error);
	if (offerId)
		await logOutbox({
			offerId,
			channel: "whatsapp",
			to: f.phone,
			body: plainText(msg),
			status: res.status === "dry_run" ? "dry-run" : res.status,
			error: res.error,
		});
	if (res.status === "sent") return "whatsapp";
	if (res.status === "dry_run") return "dry_run";
	console.error("whatsapp send failed", res.error);
	return "failed";
}
