import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [cloudflare()],
	// src/index.ts bundles ../prototype/index.html (served on "/"), which lives outside platform/
	server: { fs: { allow: [".."] } },
	fmt: { useTabs: true },
	lint: {
		options: { typeAware: true, typeCheck: true },
	},
});
