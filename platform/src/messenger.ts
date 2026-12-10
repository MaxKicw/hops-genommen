// Schickt Nachrichten an Landwirte und protokolliert sie als Ereignis.
import type { PlatformEvent } from "../../shared/types.ts";
import { getFarmer, insertEvent, logOutbound } from "./db.ts";
import { env } from "./env.ts";
import { toWaId } from "./phone.ts";
import { type Button, type OutMessage, plainText, sendWhatsApp } from "./whatsapp.ts";

const WINDOW_MS = 24 * 3600 * 1000;

const waConfig = () => ({
	token: env.WA_ACCESS_TOKEN,
	phoneNumberId: env.WA_PHONE_NUMBER_ID,
	graphVersion: env.WA_GRAPH_VERSION,
});

type FarmerLike = {
	id: string;
	phone: string;
	whatsapp_status: string;
	last_inbound_at: string | null;
};

export function windowOpen(f: FarmerLike): boolean {
	return !!f.last_inbound_at && Date.now() - Date.parse(f.last_inbound_at) < WINDOW_MS;
}

/**
 * Antwort im laufenden Chat (der Landwirt hat gerade geschrieben, das 24-h-Fenster ist offen).
 */
export async function reply(
	f: FarmerLike,
	body: string,
	buttons?: Button[],
): Promise<PlatformEvent["delivery"]> {
	const msg: OutMessage = buttons?.length
		? { kind: "buttons", body, buttons }
		: { kind: "text", body };
	return deliver(f, msg);
}

/**
 * Proaktive Benachrichtigung. Im 24-h-Fenster als normale Nachricht, sonst über die Vorlage
 * WA_TEMPLATE_NAME. Nur an Landwirte, die zugestimmt (opted_in) oder uns geschrieben haben (connected).
 */
export async function notify(
	farmerId: string | null | undefined,
	type: string,
	body: string,
	refs: { offerId?: string; matchId?: number; buttons?: Button[] } = {},
): Promise<PlatformEvent["delivery"]> {
	const f = farmerId ? await getFarmer(farmerId) : null;
	let delivery: PlatformEvent["delivery"] = "none";
	if (f) {
		if (f.whatsapp_status !== "connected" && f.whatsapp_status !== "opted_in") delivery = "skipped";
		else if (windowOpen(f))
			delivery = await deliver(
				f,
				refs.buttons?.length
					? { kind: "buttons", body, buttons: refs.buttons }
					: { kind: "text", body },
			);
		else if (env.WA_TEMPLATE_NAME)
			delivery = await deliver(f, {
				kind: "template",
				name: env.WA_TEMPLATE_NAME,
				lang: env.WA_TEMPLATE_LANG || "de",
				params: [body],
			});
		else delivery = "skipped";
	}
	await insertEvent({
		type,
		farmerId: f?.id ?? farmerId ?? undefined,
		offerId: refs.offerId,
		matchId: refs.matchId,
		message: body,
		delivery,
	});
	return delivery;
}

async function deliver(f: FarmerLike, msg: OutMessage): Promise<PlatformEvent["delivery"]> {
	const res = await sendWhatsApp(waConfig(), toWaId(f.phone), msg);
	await logOutbound(
		f.phone,
		f.id,
		msg.kind === "buttons" ? "interactive" : msg.kind,
		plainText(msg),
		res.status,
		res.id,
		res.error,
	);
	if (res.status === "sent") return "whatsapp";
	if (res.status === "dry_run") return "dry_run";
	console.error("whatsapp send failed", res.error);
	return "failed";
}
