import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "hopps-platform",
		compatibilityDate: "2026-12-07",
		entrypoint,
		// Daily at 03:00 UTC: offers past valid_until become "abgelaufen" (see scheduled() in src/index.ts)
		triggers: [triggers.scheduled({ schedule: "0 3 * * *" })],
		workersDev: true, // the live URL the Telnyx tools call; keep it on explicitly

		env: {
			DB: bindings.d1({ name: "hopps-db" }),
			// WhatsApp Cloud API (Meta). Secrets siehe README, sie sind optional:
			// ohne WA_ACCESS_TOKEN werden Nachrichten nur protokolliert (dry_run).
			WA_GRAPH_VERSION: bindings.text("v23.0"),
			WA_BUSINESS_NUMBER: bindings.text(""), // z. B. 4915551234567, für wa.me-Links
			WA_TEMPLATE_NAME: bindings.text("hopps_update"), // für Nachrichten außerhalb des 24-h-Fensters
			WA_TEMPLATE_LANG: bindings.text("de"),
			// TeXML app for the callback about a new bid. Empty = dry run.
			// The hackathon number +49 89 41629441 went back to Walkahead on 2026-12-11; it was
			// "3111779911665190490" (TeXML app of the hopps-hopfenmakler assistant) until then.
			CALL_CONNECTION_ID: bindings.text(""),
		},
	},
});
