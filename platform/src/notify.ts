// SMS via Telnyx, email via Resend. Without a key everything is a dry run:
// the message still lands in the outbox (table messages) and shows in the dashboard.

export type NotifyConfig = {
	telnyxApiKey?: string;
	smsFrom?: string; // SMS-capable number or alphanumeric sender, e.g. "Hopfen"
	resendApiKey?: string;
	mailFrom?: string; // e.g. "Hops genommen <angebote@your-domain.de>"
	agentPhone: string; // number the grower can call
};

export function readConfig(env: object): NotifyConfig {
	const vars = env as Record<string, unknown>;
	const str = (k: string) =>
		typeof vars[k] === "string" && vars[k] !== "" ? (vars[k] as string) : undefined;
	return {
		telnyxApiKey: str("TELNYX_API_KEY"),
		smsFrom: str("SMS_FROM"),
		resendApiKey: str("RESEND_API_KEY"),
		mailFrom: str("MAIL_FROM"),
		agentPhone: str("AGENT_PHONE") ?? "+49 89 41629441",
	};
}

type Outgoing = { offerId?: string; to: string; subject?: string; body: string };

async function log(
	db: D1Database,
	channel: "sms" | "email",
	m: Outgoing,
	status: string,
	error?: string,
) {
	await db
		.prepare(
			"INSERT INTO messages (offer_id, channel, to_addr, subject, body, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		)
		.bind(
			m.offerId ?? null,
			channel,
			m.to,
			m.subject ?? null,
			m.body,
			status,
			error ?? null,
			new Date().toISOString(),
		)
		.run();
}

async function deliver(
	channel: "sms" | "email",
	db: D1Database,
	m: Outgoing,
	send: (() => Promise<Response>) | undefined,
) {
	if (!send) return log(db, channel, m, "dry-run");
	try {
		const res = await send();
		if (res.ok) return log(db, channel, m, "sent");
		return log(db, channel, m, "failed", `${res.status} ${(await res.text()).slice(0, 300)}`);
	} catch (e) {
		return log(db, channel, m, "failed", String(e));
	}
}

export function sendSms(db: D1Database, cfg: NotifyConfig, m: Outgoing) {
	const { telnyxApiKey, smsFrom } = cfg;
	const send =
		telnyxApiKey && smsFrom
			? () =>
					fetch("https://api.telnyx.com/v2/messages", {
						method: "POST",
						headers: {
							authorization: `Bearer ${telnyxApiKey}`,
							"content-type": "application/json",
						},
						body: JSON.stringify({ from: smsFrom, to: m.to, text: m.body }),
					})
			: undefined;
	return deliver("sms", db, m, send);
}

export function sendMail(db: D1Database, cfg: NotifyConfig, m: Outgoing) {
	const { resendApiKey, mailFrom } = cfg;
	const send =
		resendApiKey && mailFrom
			? () =>
					fetch("https://api.resend.com/emails", {
						method: "POST",
						headers: {
							authorization: `Bearer ${resendApiKey}`,
							"content-type": "application/json",
						},
						body: JSON.stringify({
							from: mailFrom,
							to: [m.to],
							subject: m.subject ?? "",
							text: m.body,
						}),
					})
			: undefined;
	return deliver("email", db, m, send);
}
