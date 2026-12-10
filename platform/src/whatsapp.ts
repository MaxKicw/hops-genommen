// WhatsApp Cloud API (Meta): Nachrichten senden, Webhooks prüfen und auslesen.

export type WaConfig = {
	token?: string;
	phoneNumberId?: string;
	graphVersion: string;
};

export type Button = { id: string; title: string }; // title max. 20 Zeichen, max. 3 Buttons

export type OutMessage =
	| { kind: "text"; body: string }
	| { kind: "buttons"; body: string; buttons: Button[] }
	| { kind: "template"; name: string; lang: string; params: string[] };

export type SendResult = { status: "sent" | "dry_run" | "failed"; id?: string; error?: string };

/** Vorlagen-Parameter dürfen keine Zeilenumbrüche, Tabs oder >4 Leerzeichen enthalten. */
export function templateParam(text: string): string {
	return text
		.replace(/\s*\n+\s*/g, " · ")
		.replace(/\t/g, " ")
		.replace(/ {2,}/g, " ")
		.slice(0, 1000);
}

/** Klartext einer Nachricht, für Protokoll und Vorlagen. */
export function plainText(m: OutMessage): string {
	return m.kind === "template" ? m.params.join(" | ") : m.body;
}

export function buildPayload(to: string, m: OutMessage): Record<string, unknown> {
	const base = { messaging_product: "whatsapp", recipient_type: "individual", to };
	if (m.kind === "text")
		return { ...base, type: "text", text: { body: m.body.slice(0, 4096), preview_url: false } };
	if (m.kind === "buttons")
		return {
			...base,
			type: "interactive",
			interactive: {
				type: "button",
				body: { text: m.body.slice(0, 1024) },
				action: {
					buttons: m.buttons.slice(0, 3).map((b) => ({
						type: "reply",
						reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) },
					})),
				},
			},
		};
	return {
		...base,
		type: "template",
		template: {
			name: m.name,
			language: { code: m.lang },
			components: [
				{
					type: "body",
					parameters: m.params.map((p) => ({ type: "text", text: templateParam(p) })),
				},
			],
		},
	};
}

export async function sendWhatsApp(cfg: WaConfig, to: string, m: OutMessage): Promise<SendResult> {
	if (!cfg.token || !cfg.phoneNumberId) return { status: "dry_run" };
	try {
		const res = await fetch(
			`https://graph.facebook.com/${cfg.graphVersion}/${cfg.phoneNumberId}/messages`,
			{
				method: "POST",
				headers: { authorization: `Bearer ${cfg.token}`, "content-type": "application/json" },
				body: JSON.stringify(buildPayload(to, m)),
			},
		);
		const data = (await res.json().catch(() => ({}))) as {
			messages?: { id: string }[];
			error?: { message?: string };
		};
		if (!res.ok) return { status: "failed", error: data.error?.message ?? `HTTP ${res.status}` };
		return { status: "sent", id: data.messages?.[0]?.id };
	} catch (e) {
		return { status: "failed", error: e instanceof Error ? e.message : String(e) };
	}
}

/** Prüft X-Hub-Signature-256 (HMAC-SHA256 über den Roh-Body mit dem App-Secret). */
export async function verifySignature(
	appSecret: string,
	rawBody: string,
	header: string | null,
): Promise<boolean> {
	if (!header?.startsWith("sha256=")) return false;
	const key = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(appSecret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const sig = new Uint8Array(
		await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)),
	);
	const expected = [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
	const given = header.slice("sha256=".length).toLowerCase();
	if (given.length !== expected.length) return false;
	let diff = 0;
	for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
	return diff === 0;
}

export type Inbound = {
	from: string; // wa_id, ohne +
	id: string;
	name?: string; // Profilname aus WhatsApp
	kind: "text" | "button" | "other";
	text?: string;
	buttonId?: string;
	rawType: string;
};

export type StatusUpdate = { id: string; status: string; error?: string };

type WebhookBody = {
	entry?: {
		changes?: {
			value?: {
				contacts?: { wa_id?: string; profile?: { name?: string } }[];
				messages?: {
					from: string;
					id: string;
					type: string;
					text?: { body?: string };
					interactive?: {
						type?: string;
						button_reply?: { id: string; title: string };
						list_reply?: { id: string; title: string };
					};
					button?: { payload?: string; text?: string };
				}[];
				statuses?: {
					id: string;
					status: string;
					errors?: { title?: string; message?: string }[];
				}[];
			};
		}[];
	}[];
};

export function parseWebhook(body: unknown): { messages: Inbound[]; statuses: StatusUpdate[] } {
	const messages: Inbound[] = [];
	const statuses: StatusUpdate[] = [];
	for (const entry of (body as WebhookBody)?.entry ?? []) {
		for (const change of entry.changes ?? []) {
			const v = change.value;
			if (!v) continue;
			const names = new Map((v.contacts ?? []).map((c) => [c.wa_id, c.profile?.name]));
			for (const m of v.messages ?? []) {
				const base = {
					from: m.from,
					id: m.id,
					name: names.get(m.from) ?? undefined,
					rawType: m.type,
				};
				if (m.type === "text") messages.push({ ...base, kind: "text", text: m.text?.body ?? "" });
				else if (m.type === "interactive") {
					const r = m.interactive?.button_reply ?? m.interactive?.list_reply;
					messages.push({ ...base, kind: "button", buttonId: r?.id, text: r?.title });
				} else if (m.type === "button")
					messages.push({
						...base,
						kind: "button",
						buttonId: m.button?.payload,
						text: m.button?.text,
					});
				else messages.push({ ...base, kind: "other" });
			}
			for (const s of v.statuses ?? [])
				statuses.push({
					id: s.id,
					status: s.status,
					error: s.errors?.[0]?.message ?? s.errors?.[0]?.title,
				});
		}
	}
	return { messages, statuses };
}
