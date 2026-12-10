import { env, exports } from "cloudflare:workers";
import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { Buyer, BuyerMatch, HopOffer, OutboxMessage } from "../../shared/types.ts";

const BASE = "https://hopps.test";
const call = (path: string, init?: RequestInit) => exports.default.fetch(`${BASE}${path}`, init);
const post = (path: string, body: unknown, method = "POST") =>
	call(path, {
		method,
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
	});

const testEnv = env as unknown as { DB: D1Database; TEST_MIGRATIONS: D1Migration[] };

beforeAll(async () => {
	await applyD1Migrations(testEnv.DB, testEnv.TEST_MIGRATIONS);
});

afterEach(() => vi.restoreAllMocks());

const offerInput = {
	priceIdeaEurPerKg: 3,
	farmerName: "Testhof",
	farmerPhone: "0170 1234567",
	region: "Hallertau",
	variety: "Perle",
	quantityKg: 2000,
	harvestYear: 2026,
	form: "Dolden",
};

it("responds on the health route", async () => {
	const response = await call("/");
	expect(response.status).toBe(200);
});

it("rejects an offer with missing fields", async () => {
	const response = await post("/offers", { variety: "Perle" });
	expect(response.status).toBe(400);
});

it("rejects an offer with a quantity that is not a number", async () => {
	const response = await post("/offers", { ...offerInput, quantityKg: "zwei Tonnen" });
	expect(response.status).toBe(400);
	expect(await response.json()).toMatchObject({ invalid: ["quantityKg"] });
});

describe("Kundenkartei", () => {
	it("legt Abnehmer an und ändert die Priorität", async () => {
		const created = await post("/buyers", {
			name: "Test-Händler",
			type: "haendler",
			email: "h@test.local",
			priority: 2,
		});
		expect(created.status).toBe(201);
		const buyer = (await created.json()) as Buyer;
		expect(buyer).toMatchObject({
			name: "Test-Händler",
			priority: 2,
			source: "kartei",
			active: true,
		});

		const patched = (await (
			await post(`/buyers/${buyer.id}`, { priority: 1 }, "PATCH")
		).json()) as Buyer;
		expect(patched.priority).toBe(1);
	});

	it("lehnt unbekannte Typen ab", async () => {
		const res = await post("/buyers", { name: "X", type: "bank" });
		expect(res.status).toBe(400);
	});

	it("zeigt Brauereien im Umkreis aus der Open Brewery DB", async () => {
		vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
			Response.json([
				{
					id: "obdb-1",
					name: "Testbräu",
					brewery_type: "brewpub",
					city: "Mainburg",
					country: "Germany",
					latitude: "48.64",
					longitude: "11.79",
					phone: null,
					website_url: null,
				},
				{
					id: "obdb-2",
					name: "Zu",
					brewery_type: "closed",
					city: "Au",
					country: "Germany",
					latitude: null,
					longitude: null,
					phone: null,
					website_url: null,
				},
			]),
		);
		const list = (await (await call("/buyers/nearby?region=Hallertau&limit=5")).json()) as {
			name: string;
			inKartei: boolean;
		}[];
		expect(list).toEqual([expect.objectContaining({ name: "Testbräu", inKartei: false })]);
	});
});

describe("Ablauf: Anruf → Anfrage → Gebot → SMS", () => {
	let offer: HopOffer & { farmerUrl: string; proposedBuyers: number };

	beforeAll(async () => {
		// Kartei: A-Kunde mit Perle, B-Kunde für alle Sorten, Brauerei ohne Mail, inaktiver und unpassender Abnehmer
		await post("/buyers", {
			name: "Genossenschaft Test",
			type: "genossenschaft",
			email: "g@test.local",
			priority: 1,
			varieties: ["Perle", "Herkules"],
		});
		await post("/buyers", {
			name: "Händler Alle",
			type: "haendler",
			email: "a@test.local",
			priority: 2,
			lat: 48.7,
			lon: 11.8,
		});
		await post("/buyers", { name: "Brauerei ohne Mail", type: "brauerei", priority: 3 });
		await post("/buyers", {
			name: "Nur Tettnanger",
			type: "haendler",
			email: "t@test.local",
			priority: 1,
			varieties: ["Tettnanger"],
		});
		await post("/buyers", {
			name: "Inaktiv",
			type: "haendler",
			email: "i@test.local",
			priority: 1,
			active: false,
		});

		const res = await post("/offers", offerInput);
		expect(res.status).toBe(201);
		offer = (await res.json()) as typeof offer;
	});

	const details = async () =>
		(await (await call(`/offers/${offer.id}`)).json()) as {
			matches: BuyerMatch[];
			messages: OutboxMessage[];
			offer: HopOffer;
		};

	it("normalisiert die Nummer und schickt eine Bestätigungs-SMS mit Link", async () => {
		expect(offer.farmerPhone).toBe("+491701234567");
		expect(offer.status).toBe("neu");
		const { messages } = await details();
		expect(messages[0]).toMatchObject({ channel: "sms", to: "+491701234567", status: "dry-run" });
		expect(messages[0]!.body).toContain(offer.farmerUrl);
	});

	it("schlägt passende Abnehmer nach Priorität vor", async () => {
		const { matches } = await details();
		const names = matches.map((m) => m.buyerName);
		expect(names[0]).toBe("Genossenschaft Test");
		expect(names).not.toContain("Nur Tettnanger");
		expect(names).not.toContain("Inaktiv");
		expect(matches[0]!.reason).toContain("A-Kunde");
		expect(matches.every((m) => m.status === "matched")).toBe(true);
	});

	it("schreibt nach der Freigabe nur Abnehmer mit E-Mail an", async () => {
		const res = (await (await call(`/offers/${offer.id}/release`, { method: "POST" })).json()) as {
			contacted: number;
			skipped: { buyerName: string }[];
		};
		expect(res.contacted).toBeGreaterThanOrEqual(2);
		expect(res.skipped.map((s) => s.buyerName)).toContain("Brauerei ohne Mail");

		const { messages, offer: o } = await details();
		expect(o.status).toBe("angefragt");
		expect(messages.filter((m) => m.channel === "email")).toHaveLength(res.contacted);
		expect(messages.at(-1)).toMatchObject({ channel: "sms" });
	});

	it("nimmt ein Gebot über die Gebotsseite an und benachrichtigt den Pflanzer", async () => {
		const mail = (await details()).messages.find((m) => m.channel === "email")!;
		const link = mail.body.match(/https:\/\/hopps\.test(\/b\/[\w-]+)/)![1]!;

		const page = await call(link);
		expect(page.status).toBe(200);
		const pageHtml = await page.text();
		expect(pageHtml).toContain("Perle");
		expect(pageHtml).not.toContain("1701234567"); // Telefonnummer des Pflanzers bleibt privat
		expect(pageHtml).not.toContain("Preisidee"); // kein Anker für die Gebote

		const res = await call(link, {
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body: "bidEurPerKg=3%2C10&bidQuantityKg=2000&bidNote=Abholung+KW+2",
		});
		expect(res.status).toBe(200);
		expect(await res.text()).toContain("Danke");

		const { matches, messages } = await details();
		expect(matches.find((m) => m.status === "replied")).toMatchObject({
			bidEurPerKg: 3.1,
			bidQuantityKg: 2000,
		});
		expect(messages.at(-1)!.body).toContain("Neues Gebot");
		expect(messages.at(-1)!.body).toContain("3,10");
	});

	it("lehnt ungültige Gebote ab", async () => {
		const mail = (await details()).messages.find((m) => m.channel === "email")!;
		const link = mail.body.match(/https:\/\/hopps\.test(\/b\/[\w-]+)/)![1]!;
		const res = await call(link, {
			method: "POST",
			headers: { "content-type": "application/json", accept: "application/json" },
			body: JSON.stringify({ bidEurPerKg: "viel" }),
		});
		expect(res.status).toBe(400);
	});

	it("zeigt dem Pflanzer seine Gebote auf der Handy-Seite", async () => {
		const res = await call(new URL(offer.farmerUrl).pathname);
		expect(res.status).toBe(200);
		const text = await res.text();
		expect(text).toContain("Bestes Gebot");
		expect(text).toContain("3,10");
	});

	it("liest dem Pflanzer am Telefon seine Gebote vor", async () => {
		const res = (await (
			await post("/tools/get-bids", { farmerPhone: "+49 170 1234567" })
		).json()) as { text: string };
		expect(res.text).toContain("1 Gebot");
		expect(res.text).toContain("3,10 Euro pro Kilo");
	});

	it("fragt bei erneutem Matching niemanden doppelt an", async () => {
		await call(`/offers/${offer.id}/match`, { method: "POST" });
		const { matches } = await details();
		const ids = matches.map((m) => m.buyerId);
		expect(new Set(ids).size).toBe(ids.length);
	});
});

it("liefert für unbekannte Links eine 404", async () => {
	expect((await call("/b/gibt-es-nicht")).status).toBe(404);
	expect((await call("/p/gibt-es-nicht")).status).toBe(404);
});
