import { exports } from "cloudflare:workers";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { Buyer, BuyerMatch, HopOffer, OutboxMessage } from "../../shared/types.ts";

const BASE = "https://hopps.test";
// API calls carry the token; /b/ and /p/ are public and ignore it
const call = (path: string, init: RequestInit = {}) =>
	exports.default.fetch(`${BASE}${path}`, {
		...init,
		headers: { authorization: "Bearer test-token", ...(init.headers as Record<string, string>) },
	});
const post = (path: string, body: unknown, method = "POST") =>
	call(path, {
		method,
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body),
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
	uncontracted: true,
	alphaPercent: 7.5,
};

it("responds on the health route", async () => {
	const response = await call("/health");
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

it("treats the quantity as free by default and refuses contracted hops", async () => {
	const { uncontracted: _, ...withoutAnswer } = offerInput;
	const free = await post("/offers", { ...withoutAnswer, farmerPhone: "+49 160 9990002" });
	expect(free.status).toBe(201);

	const contracted = await post("/offers", {
		...offerInput,
		farmerPhone: "+49 160 9990000",
		uncontracted: false,
	});
	expect(contracted.status).toBe(422);
	expect(((await contracted.json()) as { text: string }).text).toContain("schon im Vertrag");
	const bids = (await (await post("/tools/get-bids", { farmerPhone: "+491609990000" })).json()) as {
		offers: unknown[];
	};
	expect(bids.offers).toHaveLength(0); // no offer was created

	const garbled = await post("/offers", { ...offerInput, uncontracted: "vielleicht" });
	expect(garbled.status).toBe(400);
	expect(await garbled.json()).toMatchObject({ invalid: ["uncontracted"] });
});

it("defaults the form to Rohhopfen and rejects an impossible alpha value", async () => {
	const { form: _, ...withoutForm } = offerInput;
	const res = await post("/offers", {
		...withoutForm,
		farmerPhone: "+49 160 9990001",
		alphaPercent: undefined,
	});
	expect(res.status).toBe(201);
	expect(((await res.json()) as HopOffer).form).toBe("Rohhopfen");

	const bad = await post("/offers", { ...offerInput, alphaPercent: 80 });
	expect(bad.status).toBe(400);
	expect(await bad.json()).toMatchObject({ invalid: ["alphaPercent"] });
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

describe("Ablauf: Anruf → automatische Anfrage → Gebote → Zuschlag", () => {
	let offer: HopOffer & { farmerUrl: string; contacted: number; skipped: { buyerName: string }[] };

	beforeAll(async () => {
		// Registry: A buyer for Perle, B buyers for all varieties, brewery without email, non-matching and blocked buyer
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
		await post("/buyers", {
			name: "Händler Zwei",
			type: "haendler",
			email: "z@test.local",
			priority: 2,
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
			name: "Gesperrt",
			type: "haendler",
			email: "x@test.local",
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
	const bidLinks = async () =>
		(await details()).messages
			.filter((m) => m.channel === "email" && m.body.includes("/b/"))
			.map((m) => m.body.match(/https:\/\/hopps\.test(\/b\/[\w-]+)/)![1]!);
	const placeBid = (link: string, body: string) =>
		call(link, {
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body,
		});
	const farmerPath = () => new URL(offer.farmerUrl).pathname;

	it("fragt direkt nach dem Anruf automatisch an, ohne Freigabe", async () => {
		expect(offer.farmerPhone).toBe("+491701234567");
		expect(offer.status).toBe("angefragt");
		expect(offer.contacted).toBe(4); // incl. "Test-Händler" from the registry test
		expect(offer.skipped.map((s) => s.buyerName)).toEqual(["Brauerei ohne Mail"]);

		const { matches, messages } = await details();
		const names = matches.map((m) => m.buyerName);
		expect(names[0]).toBe("Genossenschaft Test");
		expect(names).not.toContain("Nur Tettnanger");
		expect(names).not.toContain("Gesperrt");
		expect(matches[0]!.reason).toContain("A-Kunde");
		expect(messages.filter((m) => m.channel === "email")).toHaveLength(4);
		expect(messages.find((m) => m.channel === "email")!.body).toContain("Alphasäure: 7,5 %");
	});

	it("schickt dem Pflanzer eine Bestätigung mit Link", async () => {
		const sms = (await details()).messages.filter((m) => m.channel === "sms");
		expect(sms).toHaveLength(1);
		expect(sms[0]).toMatchObject({ to: "+491701234567", status: "dry-run" });
		expect(sms[0]!.body).toContain("4 Abnehmer sind angefragt");
		expect(sms[0]!.body).toContain(offer.farmerUrl);
	});

	it("sammelt Gebote ein und benachrichtigt den Pflanzer bei jedem", async () => {
		const [l1, l2] = await bidLinks();
		const page = await call(l1!);
		expect(page.status).toBe(200);
		const pageHtml = await page.text();
		expect(pageHtml).toContain("Perle");
		expect(pageHtml).toContain("7,5 %"); // alpha acid shown to buyers
		expect(pageHtml).not.toContain("1701234567"); // grower's phone stays private
		expect(pageHtml).not.toContain("Preisidee"); // no anchor for bids

		const res = await placeBid(l1!, "bidEurPerKg=3%2C10&bidQuantityKg=2000&bidNote=Abholung+KW+2");
		expect(res.status).toBe(200);
		expect(await res.text()).toContain("Danke");
		expect((await placeBid(l2!, "bidEurPerKg=3%2C40")).status).toBe(200);

		const { matches, messages } = await details();
		expect(matches.filter((m) => m.status === "replied")).toHaveLength(2);
		const sms = messages.filter((m) => m.channel === "sms");
		expect(sms.at(-1)!.body).toContain("Neues Gebot");
		expect(sms.at(-1)!.body).toContain("3,40");
	});

	it("lehnt ungültige Gebote ab", async () => {
		const [link] = await bidLinks();
		const res = await call(link!, {
			method: "POST",
			headers: { "content-type": "application/json", accept: "application/json" },
			body: JSON.stringify({ bidEurPerKg: "viel" }),
		});
		expect(res.status).toBe(400);
	});

	it("zeigt dem Pflanzer seine Gebote, das beste oben, mit Annehmen-Button", async () => {
		const res = await call(farmerPath());
		expect(res.status).toBe(200);
		const text = await res.text();
		expect(text).toContain("Bestes Gebot");
		expect(text.indexOf("3,40")).toBeLessThan(text.indexOf("3,10"));
		expect(text).toContain("Dieses Gebot annehmen");
	});

	it("liest am Telefon die Gebote vor und nennt das beste", async () => {
		const res = (await (
			await post("/tools/get-bids", { farmerPhone: "+49 170 1234567" })
		).json()) as {
			text: string;
			offers: { bestMatchId?: string; farmerName?: string }[];
		};
		expect(res.offers[0]!.farmerName).toBe("Testhof"); // for the greeting at call start
		expect(res.text).toContain("2 Gebote");
		expect(res.text).toContain("3,40 Euro pro Kilo");
		expect(res.offers[0]!.bestMatchId).toBeDefined();
	});

	it("verkauft nur über den Zuschlag des Pflanzers: Bestätigungsseite, dann Annahme", async () => {
		const best = (await details()).matches.find((m) => m.bidEurPerKg === 3.4)!;

		const confirm = await call(`${farmerPath()}/accept?m=${best.id}`);
		expect(confirm.status).toBe(200);
		expect(await confirm.text()).toContain("Wirklich verkaufen?");
		expect((await details()).offer.status).toBe("angefragt"); // confirmation page alone sells nothing

		const res = await call(`${farmerPath()}/accept`, {
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body: `matchId=${best.id}`,
		});
		expect(res.status).toBe(200);
		expect(await res.text()).toContain("Verkauft");

		const { offer: o, matches, messages } = await details();
		expect(o.status).toBe("verkauft");
		expect(matches.find((m) => m.id === best.id)!.status).toBe("accepted");
		expect(matches.filter((m) => m.status === "accepted")).toHaveLength(1);
		expect(
			matches
				.filter((m) => m.id !== best.id)
				.every((m) => m.status === "declined" || m.status === "matched"),
		).toBe(true);

		const mails = messages.filter((m) => m.channel === "email");
		const zuschlag = mails.find((m) => m.subject?.startsWith("Zuschlag"))!;
		expect(zuschlag.body).toContain("+491701234567"); // winner gets the contact for fulfilment
		expect(zuschlag.body).toContain("Hopfenzertifikat");
		expect(mails.filter((m) => m.subject?.startsWith("Vergeben"))).toHaveLength(1);
		expect(messages.at(-1)!.body).toContain("Verkauft!");
	});

	it("nimmt nach dem Verkauf keine Gebote und keinen zweiten Zuschlag mehr an", async () => {
		const [, , l3] = await bidLinks();
		expect((await placeBid(l3!, "bidEurPerKg=5")).status).toBe(409);
		const other = (await details()).matches.find((m) => m.status === "declined" && m.bidEurPerKg)!;
		const res = await post("/tools/accept-bid", {
			farmerPhone: "+491701234567",
			matchId: other.id,
		});
		expect(res.status).toBe(409);
	});

	it("nimmt am Telefon nur Gebote der eigenen Nummer an", async () => {
		const res = await post("/tools/accept-bid", { farmerPhone: "+49999", matchId: "1" });
		expect(res.status).toBe(404);
	});

	it("fragt bei erneutem Einholen niemanden doppelt an", async () => {
		await call(`/offers/${offer.id}/request-bids`, { method: "POST" });
		const { matches } = await details();
		const ids = matches.map((m) => m.buyerId);
		expect(new Set(ids).size).toBe(ids.length);
	});
});

describe("Zuschlag am Telefon", () => {
	it("nimmt das beste Gebot per acceptBid an", async () => {
		await post("/buyers", {
			name: "Telefon-Händler",
			type: "haendler",
			email: "tel@test.local",
			priority: 1,
		});
		const created = (await (
			await post("/offers", { ...offerInput, farmerPhone: "+49 171 5550000", variety: "Herkules" })
		).json()) as HopOffer;
		const d = (await (await call(`/offers/${created.id}`)).json()) as { messages: OutboxMessage[] };
		const link = d.messages
			.find((m) => m.channel === "email")!
			.body.match(/https:\/\/hopps\.test(\/b\/[\w-]+)/)![1]!;
		await call(link, {
			method: "POST",
			headers: { "content-type": "application/x-www-form-urlencoded" },
			body: "bidEurPerKg=2%2C80",
		});

		const bids = (await (
			await post("/tools/get-bids", { farmerPhone: "+491715550000" })
		).json()) as {
			offers: { bestMatchId: string }[];
		};
		const res = await post("/tools/accept-bid", {
			farmerPhone: "0171 5550000",
			matchId: bids.offers[0]!.bestMatchId,
		});
		expect(res.status).toBe(200);
		expect(((await res.json()) as { text: string }).text).toContain("Verkauft");

		const after = (await (
			await post("/tools/get-bids", { farmerPhone: "+491715550000" })
		).json()) as { text: string };
		expect(after.text).toContain("ist verkauft");
	});
});

it("liefert für unbekannte Links eine 404", async () => {
	expect((await call("/b/gibt-es-nicht")).status).toBe(404);
	expect((await call("/p/gibt-es-nicht")).status).toBe(404);
});
