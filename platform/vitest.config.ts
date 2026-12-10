import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [
		cloudflareTest(async () => {
			const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
			return {
				config: true,
				miniflare: {
					bindings: {
						TEST_MIGRATIONS: migrations,
						API_TOKEN: "test-token",
						WA_ALLOW_UNSIGNED: "1",
						WA_BUSINESS_NUMBER: "4915550000000",
					},
				},
			};
		}),
	],
	test: { setupFiles: ["./test/apply-migrations.ts"] },
});
