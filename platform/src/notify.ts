// SMS via Telnyx (without a key: dry run). Email is always a dry run, never sent.
// the message still lands in the outbox (table messages) and shows in the dashboard.
import { logOutbox } from "./db.ts";
import { env } from "./env.ts";

export type NotifyConfig = {
	telnyxApiKey?: string;
	smsFrom?: string; // SMS-capable number or alphanumeric sender, e.g. "Hopfen"
	agentPhone: string; // number the grower can call
};

export function readConfig(): NotifyConfig {
	const vars = env as unknown as Record<string, unknown>;
	const str = (k: string) =>
		typeof vars[k] === "string" && vars[k] !== "" ? (vars[k] as string) : undefined;
	return {
		telnyxApiKey: str("TELNYX_API_KEY"),
		smsFrom: str("SMS_FROM"),
		agentPhone: str("AGENT_PHONE") ?? "+49 89 41629441",
	};
}

type Outgoing = { offerId?: string; to: string; subject?: string; body: string };

async function deliver(
	channel: "sms" | "email",
	m: Outgoing,
	send: (() => Promise<Response>) | undefined,
): Promise<"sent" | "dry-run" | "failed"> {
	if (!send) {
		await logOutbox({ ...m, channel, status: "dry-run" });
		return "dry-run";
	}
	try {
		const res = await send();
		if (res.ok) {
			await logOutbox({ ...m, channel, status: "sent" });
			return "sent";
		}
		await logOutbox({
			...m,
			channel,
			status: "failed",
			error: `${res.status} ${(await res.text()).slice(0, 300)}`,
		});
	} catch (e) {
		await logOutbox({ ...m, channel, status: "failed", error: String(e) });
	}
	return "failed";
}

export function sendSms(m: Outgoing) {
	const { telnyxApiKey, smsFrom } = readConfig();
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
	return deliver("sms", m, send);
}

// Emails to buyers are NEVER sent, by design: the demo must not write to real companies.
// They only land in the outbox (messages, status "dry-run") so the dashboard can show them.
// There is deliberately no key or switch that turns real sending on.
export function sendMail(m: Outgoing) {
	return deliver("email", m, undefined);
}
