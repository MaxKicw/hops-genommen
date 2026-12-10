import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "hopps-platform",
		compatibilityDate: "2026-12-07",
		entrypoint,
		env: {
			DB: bindings.d1({ name: "hopps-db" }),
			// WhatsApp Cloud API (Meta). Secrets siehe README, sie sind optional:
			// ohne WA_ACCESS_TOKEN werden Nachrichten nur protokolliert (dry_run).
			WA_GRAPH_VERSION: bindings.text("v23.0"),
			WA_BUSINESS_NUMBER: bindings.text(""), // z. B. 4915551234567, für wa.me-Links
			WA_TEMPLATE_NAME: bindings.text("hopps_update"), // für Nachrichten außerhalb des 24-h-Fensters
			WA_TEMPLATE_LANG: bindings.text("de"),
		},
	},
});
