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
	channel: "sms" | "email" | "call",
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

export const AGENT_ASSISTANT_ID = "assistant-36eb4dae-f256-433c-bfe9-5b6822ad47c0";

/** The phone agent calls the grower back, e.g. about a new bid. Without key and connection: dry run.
 *  The assistant gets the reason as dynamic variables and starts with it (see agent/PROMPT.md). */
export function callGrower(m: Outgoing & { vars: Record<string, string> }) {
	const { telnyxApiKey, agentPhone } = readConfig();
	const connection = (env as unknown as Record<string, string | undefined>).CALL_CONNECTION_ID;
	const send =
		telnyxApiKey && connection
			? () =>
					fetch(`https://api.telnyx.com/v2/texml/ai_calls/${encodeURIComponent(connection)}`, {
						method: "POST",
						headers: {
							authorization: `Bearer ${telnyxApiKey}`,
							"content-type": "application/json",
						},
						body: JSON.stringify({
							From: agentPhone.replace(/[^+\d]/g, ""),
							To: m.to,
							AIAssistantId: AGENT_ASSISTANT_ID,
							AIAssistantDynamicVariables: m.vars,
							Timeout: 30,
							TimeLimit: 600,
						}),
					})
			: undefined;
	return deliver("call", m, send);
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
