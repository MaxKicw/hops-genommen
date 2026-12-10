import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";
import { api, BASE } from "./helpers.ts";

const offer = {
	farmerName: "Testhof",
	farmerPhone: "0151 1111111",
	region: "Hallertau",
	variety: "Perle",
	quantityKg: 2000,
	harvestYear: 2026,
	form: "Pellets T90",
};

describe("API", () => {
	it("health ist öffentlich", async () => {
		const res = await exports.default.fetch(BASE + "/health");
		expect(res.status).toBe(200);
	});

	it("verlangt das Token", async () => {
		const res = await exports.default.fetch(BASE + "/offers");
		expect(res.status).toBe(401);
	});

	it("lehnt fehlende Felder ab", async () => {
		const res = await api("/offers", {
			method: "POST",
			body: JSON.stringify({ variety: "Perle" }),
		});
		expect(res.status).toBe(400);
		expect(((await res.json()) as { missing: string[] }).missing).toContain("farmerPhone");
	});

	it("legt Angebot an, normalisiert die Nummer und verknüpft den Landwirt", async () => {
		const res = await api("/offers", {
			method: "POST",
			body: JSON.stringify({ ...offer, source: "phone" }),
		});
		expect(res.status).toBe(201);
		const created = (await res.json()) as {
			id: string;
			farmerPhone: string;
			farmerId: string;
			source: string;
		};
		expect(created.farmerPhone).toBe("+491511111111");
		expect(created.source).toBe("phone");
		const list = (await (await api("/offers")).json()) as { id: string }[];
		expect(list.some((o) => o.id === created.id)).toBe(true);
		const farmer = (await (await api(`/farmers/${created.farmerId}`)).json()) as {
			phone: string;
			whatsappStatus: string;
		};
		expect(farmer.phone).toBe("+491511111111");
		expect(farmer.whatsappStatus).toBe("none");
	});

	it("lehnt kaputte Nummern ab", async () => {
		const res = await api("/offers", {
			method: "POST",
			body: JSON.stringify({ ...offer, farmerPhone: "abc" }),
		});
		expect(res.status).toBe(400);
	});
});
