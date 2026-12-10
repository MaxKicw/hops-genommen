import { env, exports } from "cloudflare:workers";

export const BASE = "https://hopps.test";
export const AUTH = { authorization: "Bearer test-token", "content-type": "application/json" };

export function api(path: string, init: Omit<RequestInit, "headers"> = {}) {
	return exports.default.fetch(BASE + path, { ...init, headers: AUTH });
}

let seq = 0;
/** Simuliert eine eingehende WhatsApp-Nachricht (Text oder Button). */
export async function waIn(from: string, input: { text?: string; button?: string; name?: string }) {
	const id = `wamid.test.${Date.now()}.${++seq}`;
	const message = input.button
		? {
				from,
				id,
				type: "interactive",
				interactive: {
					type: "button_reply",
					button_reply: { id: input.button, title: input.button },
				},
			}
		: { from, id, type: "text", text: { body: input.text ?? "" } };
	const body = {
		object: "whatsapp_business_account",
		entry: [
			{
				changes: [
					{
						field: "messages",
						value: {
							contacts: [{ wa_id: from, profile: { name: input.name ?? "Testhof" } }],
							messages: [message],
						},
					},
				],
			},
		],
	};
	const res = await exports.default.fetch(BASE + "/whatsapp/webhook", {
		method: "POST",
		body: JSON.stringify(body),
	});
	return { res, id, body };
}

/** Letzte ausgehende Nachricht an diese Nummer (dry_run, weil kein WA_ACCESS_TOKEN gesetzt ist). */
export async function lastOut(
	phoneE164: string,
): Promise<{ body: string; kind: string; status: string } | null> {
	return env.DB.prepare(
		"SELECT body, kind, status FROM wa_messages WHERE phone = ? AND direction = 'out' ORDER BY id DESC LIMIT 1",
	)
		.bind(phoneE164)
		.first();
}

export async function events(
	type: string,
): Promise<{ type: string; delivery: string; message: string; farmer_id: string }[]> {
	return (
		await env.DB.prepare("SELECT * FROM events WHERE type = ? ORDER BY id")
			.bind(type)
			.all<{ type: string; delivery: string; message: string; farmer_id: string }>()
	).results;
}
