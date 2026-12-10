import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vite-plus/test";
import { api, BASE, events, lastOut, waIn } from "./helpers.ts";

type Offer = {
	id: string;
	farmerId: string;
	quantityKg: number;
	priceIdeaEurPerKg?: number;
	source: string;
	status: string;
	harvestYear: number;
};

async function offersOf(phone: string): Promise<Offer[]> {
	const f = await env.DB.prepare("SELECT id FROM farmers WHERE phone = ?")
		.bind(phone)
		.first<{ id: string }>();
	if (!f) return [];
	return (await (await api(`/offers?farmerId=${f.id}`)).json()) as Offer[];
}

type Details = {
	offer: Offer;
	matches: { id: string; status: string; bidEurPerKg?: number }[];
	messages: { channel: string; body: string }[];
};
const details = async (id: string) => (await (await api(`/offers/${id}`)).json()) as Details;
const bidLinks = async (id: string) =>
	(await details(id)).messages
		.filter((m) => m.channel === "email")
		.map((m) => /https:\/\/hopps\.test(\/b\/[\w-]+)/.exec(m.body)![1]!);
const placeBid = (link: string, price: string) =>
	exports.default.fetch(BASE + link, {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded" },
		body: `bidEurPerKg=${encodeURIComponent(price)}`,
	});

describe("Bestätigung nach dem Anruf", () => {
	it("schickt mit Zustimmung die Zusammenfassung per WhatsApp-Vorlage (kein offenes 24-h-Fenster)", async () => {
		const res = await api("/offers", {
			method: "POST",
			body: JSON.stringify({
				farmerName: "Huber",
				farmerPhone: "+4915122222222",
				region: "Hallertau",
				variety: "Perle",
				quantityKg: 2000,
				harvestYear: 2026,
				form: "Pellets T90",
				source: "phone",
				whatsappOptIn: true,
			}),
		});
		expect(res.status).toBe(201);
		const out = await lastOut("+4915122222222");
		expect(out?.kind).toBe("template");
		expect(out?.status).toBe("dry_run");
		expect(out?.body).toContain("danke für Ihren Anruf");
		expect(out?.body).toContain("2.000 kg Perle, Ernte 2026, Pellets T90");
		expect(out?.body).toContain("/p/");
		expect((await events("offer_created")).at(-1)?.delivery).toBe("dry_run");
	});

	it("schickt ohne Zustimmung eine SMS statt WhatsApp", async () => {
		const created = (await (
			await api("/offers", {
				method: "POST",
				body: JSON.stringify({
					farmerName: "Maier",
					farmerPhone: "+4915133333333",
					region: "Spalt",
					variety: "Herkules",
					quantityKg: 500,
					harvestYear: 2026,
					form: "Dolden",
					source: "phone",
				}),
			})
		).json()) as Offer;
		expect(await lastOut("+4915133333333")).toBeNull();
		expect((await events("offer_created")).at(-1)?.delivery).toBe("sms");
		const sms = (await details(created.id)).messages.filter((m) => m.channel === "sms");
		expect(sms).toHaveLength(1);
	});
});

describe("WhatsApp-Chat", () => {
	it("verbindet eine unbekannte Nummer automatisch und begrüßt mit Menü", async () => {
		const { res } = await waIn("4915144444444", { text: "Hallo", name: "Gruber" });
		expect(res.status).toBe(200);
		const f = await env.DB.prepare("SELECT * FROM farmers WHERE phone = ?")
			.bind("+4915144444444")
			.first<{ name: string; whatsapp_status: string }>();
		expect(f?.name).toBe("Gruber");
		expect(f?.whatsapp_status).toBe("connected");
		const out = await lastOut("+4915144444444");
		expect(out?.kind).toBe("interactive");
		expect(out?.body).toContain("Hopfenmakler");
		expect(out?.body).toContain("Gebote");
	});

	it("nimmt Hopfen Schritt für Schritt auf", async () => {
		const p = "4915155555555";
		await waIn(p, { text: "angebot", name: "Hof Brandl" });
		expect((await lastOut("+" + p))?.body).toContain("Welche Sorte");
		await waIn(p, { text: "Perle" });
		expect((await lastOut("+" + p))?.body).toContain("Wie viel");
		await waIn(p, { text: "4 Zentner" });
		expect((await lastOut("+" + p))?.body).toContain("Erntejahr");
		await waIn(p, { text: "heuer" });
		expect((await lastOut("+" + p))?.body).toContain("Form");
		await waIn(p, { button: "form:Dolden" });
		expect((await lastOut("+" + p))?.body).toContain("Anbaugebiet");
		await waIn(p, { text: "Hallertau" });
		expect((await lastOut("+" + p))?.body).toContain("Preisvorstellung");
		await waIn(p, { text: "9,50" });
		const confirm = await lastOut("+" + p);
		expect(confirm?.body).toContain("Stimmt das so?");
		expect(confirm?.body).toContain("200 kg Perle");
		expect(confirm?.body).toContain("Verkauft wird erst, wenn Sie ein Gebot annehmen");
		await waIn(p, { button: "confirm_offer" });

		const offers = await offersOf("+" + p);
		expect(offers).toHaveLength(1);
		expect(offers[0]).toMatchObject({
			quantityKg: 200,
			priceIdeaEurPerKg: 9.5,
			source: "whatsapp",
			harvestYear: new Date().getUTCFullYear(),
		});
		const out = await lastOut("+" + p);
		expect(out?.kind).toBe("text"); // in the 24 h window no template needed
		expect(out?.body).toContain("Alle Gebote");
	});

	it("versteht Hopfen in einem Satz und fragt nur, was fehlt", async () => {
		const p = "4915166666666";
		await waIn(p, { text: "Hallo", name: "Hof Lang" });
		await waIn(p, { text: "2 Tonnen Perle, Ernte 2026, Pellets aus der Hallertau" });
		expect((await lastOut("+" + p))?.body).toContain("Preisvorstellung");
		await waIn(p, { text: "keine" });
		expect((await lastOut("+" + p))?.body).toContain(
			"2.000 kg Perle, Ernte 2026, Pellets T90, Hallertau",
		);
		await waIn(p, { text: "ja" });
		const offers = await offersOf("+" + p);
		expect(offers[0]).toMatchObject({ quantityKg: 2000, source: "whatsapp" });
		expect(offers[0].priceIdeaEurPerKg).toBeUndefined();
	});

	it("verarbeitet doppelt zugestellte Webhooks nur einmal", async () => {
		const p = "4915177777777";
		const { body } = await waIn(p, { text: "Hallo", name: "Doppelt" });
		const count = () =>
			env.DB.prepare("SELECT COUNT(*) AS n FROM wa_messages WHERE phone = ?")
				.bind("+" + p)
				.first<{ n: number }>();
		const before = await count();
		await exports.default.fetch(BASE + "/whatsapp/webhook", {
			method: "POST",
			body: JSON.stringify(body),
		});
		expect((await count())?.n).toBe(before?.n);
	});

	it("Abbrechen beendet die Eingabe", async () => {
		const p = "4915188888888";
		await waIn(p, { text: "angebot", name: "Abbrecher" });
		await waIn(p, { text: "abbrechen" });
		expect((await lastOut("+" + p))?.body).toContain("abgebrochen");
		expect(
			await env.DB.prepare("SELECT * FROM wa_sessions WHERE phone = ?")
				.bind("+" + p)
				.first(),
		).toBeNull();
	});
});

describe("Gebote per WhatsApp: melden, Gebote bekommen, bestes annehmen", () => {
	it("läuft vom Chat bis zum Verkauf", async () => {
		for (const [name, email] of [
			["WA-Händler Eins", "eins@test.local"],
			["WA-Händler Zwei", "zwei@test.local"],
		])
			await api("/buyers", {
				method: "POST",
				body: JSON.stringify({ name, email, type: "haendler", priority: 1 }),
			});

		const p = "4915199999999";
		await waIn(p, { text: "Hallo", name: "Hof Wimmer" });
		await waIn(p, { text: "3 Tonnen Herkules 2026 Pellets Hallertau" });
		await waIn(p, { text: "keine" });
		await waIn(p, { text: "ja" });
		const [offer] = await offersOf("+" + p);
		expect(offer.status).toBe("angefragt");
		expect((await lastOut("+" + p))?.body).toMatch(/\d+ Abnehmer sind angefragt/);

		// Two buyers bid via their email link
		const [l1, l2] = await bidLinks(offer.id);
		await placeBid(l1!, "3,10");
		const first = await lastOut("+" + p);
		expect(first?.kind).toBe("interactive");
		expect(first?.body).toContain("Neues Gebot für Ihre Herkules: 3,10");
		await placeBid(l2!, "3,40");
		expect((await lastOut("+" + p))?.body).toContain("Das ist das beste bisher");

		// GEBOTE: best first
		await waIn(p, { text: "Gebote" });
		const list = (await lastOut("+" + p))!.body;
		expect(list).toContain("2 Gebote");
		expect(list.indexOf("3,40")).toBeLessThan(list.indexOf("3,10"));

		// Someone else cannot sell this grower's hops
		const best = (await details(offer.id)).matches.find((m) => m.bidEurPerKg === 3.4)!;
		await waIn("4917000000099", { button: `confirm_accept:${best.id}`, name: "Fremd" });
		expect((await details(offer.id)).offer.status).toBe("angefragt");

		// ANNEHMEN asks first, "ja" sells
		await waIn(p, { text: "annehmen" });
		expect((await lastOut("+" + p))?.body).toContain("Wirklich verkaufen?");
		expect((await details(offer.id)).offer.status).toBe("angefragt");
		await waIn(p, { text: "ja" });

		const after = await details(offer.id);
		expect(after.offer.status).toBe("verkauft");
		expect(after.matches.find((m) => m.id === best.id)?.status).toBe("accepted");
		expect((await lastOut("+" + p))?.body).toContain("Verkauft!");
		expect(
			after.messages.some((m) => m.channel === "email" && m.body.includes("+4915199999999")),
		).toBe(true);

		// No second sale
		await waIn(p, { button: `accept:${best.id}` });
		expect((await lastOut("+" + p))?.body).toContain("kein offenes Gebot");

		const evs = (await (await api(`/events?offerId=${offer.id}`)).json()) as { type: string }[];
		expect(evs.map((e) => e.type)).toEqual(
			expect.arrayContaining([
				"offer_created",
				"bid_received",
				"accept_requested",
				"accept_confirmed",
				"offer_sold",
			]),
		);
	});

	it("schickt nach STOP neue Gebote per SMS", async () => {
		await api("/buyers", {
			method: "POST",
			body: JSON.stringify({
				name: "SMS-Händler",
				email: "sms@test.local",
				type: "haendler",
				priority: 1,
				varieties: ["Saphir"],
			}),
		});
		const p = "4915211111111";
		await waIn(p, { text: "Hallo", name: "Hof Stopp" });
		await waIn(p, { text: "1 Tonne Saphir 2026 Dolden Hallertau" });
		await waIn(p, { text: "keine" });
		await waIn(p, { text: "ja" });
		await waIn(p, { text: "STOP" });
		const [offer] = await offersOf("+" + p);
		const [link] = await bidLinks(offer.id);
		await placeBid(link!, "4");
		expect((await events("bid_received")).at(-1)?.delivery).toBe("sms");
	});

	it("Rückruf wird als Ereignis gemerkt", async () => {
		const p = "4915222222222";
		await waIn(p, { text: "Hallo", name: "Hof Ruf" });
		await waIn(p, { button: "callback" });
		expect((await lastOut("+" + p))?.body).toContain("wir rufen Sie unter +4915222222222 zurück");
		expect((await events("callback_requested")).at(-1)).toBeTruthy();
	});
});

describe("Eigene Nummer verbinden (/connect)", () => {
	it("zeigt das Formular", async () => {
		const res = await exports.default.fetch(BASE + "/connect");
		expect(res.status).toBe(200);
		expect(await res.text()).toContain("<form");
	});

	it("vergibt einen Code und verbindet die Nummer, sobald er per WhatsApp kommt", async () => {
		const form = new FormData();
		form.set("name", "Hof Kastl");
		form.set("phone", "0151 23456789");
		const res = await exports.default.fetch(BASE + "/connect", { method: "POST", body: form });
		const html = await res.text();
		const code = /HOPPS ([A-Z0-9]{6})/.exec(html)?.[1];
		expect(code).toBeTruthy();
		expect(html).toContain("https://wa.me/4915550000000?text=HOPPS%20" + code);
		const pending = await env.DB.prepare("SELECT whatsapp_status FROM farmers WHERE phone = ?")
			.bind("+4915123456789")
			.first<{ whatsapp_status: string }>();
		expect(pending?.whatsapp_status).toBe("pending");

		await waIn("4915123456789", { text: `HOPPS ${code}` });
		const f = await env.DB.prepare("SELECT * FROM farmers WHERE phone = ?")
			.bind("+4915123456789")
			.first<{ whatsapp_status: string; connect_code: string | null; name: string }>();
		expect(f).toMatchObject({
			whatsapp_status: "connected",
			connect_code: null,
			name: "Hof Kastl",
		});
		expect((await lastOut("+4915123456789"))?.body).toContain(
			"Ihr WhatsApp ist jetzt mit Hops genommen verbunden",
		);
	});

	it("übernimmt die Nummer, von der der Code tatsächlich kommt", async () => {
		const form = new FormData();
		form.set("name", "Hof Seidl");
		form.set("phone", "+49 151 00000001");
		const html = await (
			await exports.default.fetch(BASE + "/connect", { method: "POST", body: form })
		).text();
		const code = /HOPPS ([A-Z0-9]{6})/.exec(html)![1];
		await waIn("4915100000002", { text: `hopps ${code.toLowerCase()}` });
		const f = await env.DB.prepare("SELECT * FROM farmers WHERE phone = ?")
			.bind("+4915100000002")
			.first<{ name: string; whatsapp_status: string }>();
		expect(f).toMatchObject({ name: "Hof Seidl", whatsapp_status: "connected" });
	});
});
