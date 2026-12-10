import { exports } from "cloudflare:workers";
import { expect, it } from "vite-plus/test";

it("responds on the health route", async () => {
	const response = await exports.default.fetch("https://example.com/");
	expect(response.status).toBe(200);
});

it("rejects an offer with missing fields", async () => {
	const response = await exports.default.fetch("https://example.com/offers", {
		method: "POST",
		body: JSON.stringify({ variety: "Perle" }),
	});
	expect(response.status).toBe(400);
});
