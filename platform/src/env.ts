import { env as baseEnv } from "cloudflare:workers";

// Secrets sind optional (siehe README). Fehlen sie, läuft WhatsApp im dry_run:
// Nachrichten werden nur in wa_messages protokolliert, nicht verschickt.
export interface AppEnv extends Env {
	API_TOKEN?: string; // schützt die REST-API (Bearer-Token)
	WA_ACCESS_TOKEN?: string; // Meta Cloud API, System-User-Token
	WA_PHONE_NUMBER_ID?: string; // Meta Cloud API, ID der WhatsApp-Business-Nummer
	WA_APP_SECRET?: string; // prüft die Signatur eingehender Webhooks
	WA_VERIFY_TOKEN?: string; // Webhook-Verifizierung bei Meta
	WA_ALLOW_UNSIGNED?: string; // nur für Tests: "1" erlaubt Webhooks ohne Signatur
	TELNYX_API_KEY?: string; // SMS und Rückruf über Telnyx
	CALL_CONNECTION_ID?: string; // TeXML-Verbindung der Agent-Nummer; ohne sie läuft der Rückruf als dry run
}

export const env = baseEnv as AppEnv;
