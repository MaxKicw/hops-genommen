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

describe("Bestätigung nach dem Anruf", () => {
	it("schickt mit Zustimmung die Zusammenfassung über die Vorlage (kein offenes 24-h-Fenster)", async () => {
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
		expect(out?.body).toContain("Perle, 2.000 kg, Ernte 2026, Pellets T90, Hallertau");
		const ev = (await events("offer_created")).at(-1);
		expect(ev?.delivery).toBe("dry_run");
	});

	it("schickt ohne Zustimmung nichts, protokolliert aber das Ereignis", async () => {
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
		});
		expect(await lastOut("+4915133333333")).toBeNull();
		expect((await events("offer_created")).at(-1)?.delivery).toBe("skipped");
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
	});

	it("nimmt ein Angebot Schritt für Schritt auf", async () => {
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
		expect(confirm?.body).toContain("Passt das so?");
		expect(confirm?.body).toContain("Perle, 200 kg");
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
		expect(out?.kind).toBe("text"); // im 24-h-Fenster keine Vorlage nötig
		expect(out?.body).toContain("Ihr Angebot ist eingestellt");
	});

	it("versteht ein Angebot in einem Satz und fragt nur, was fehlt", async () => {
		const p = "4915166666666";
		await waIn(p, { text: "Hallo", name: "Hof Lang" });
		await waIn(p, { text: "2 Tonnen Perle, Ernte 2026, Pellets aus der Hallertau" });
		expect((await lastOut("+" + p))?.body).toContain("Preisvorstellung");
		await waIn(p, { text: "keine" });
		expect((await lastOut("+" + p))?.body).toContain(
			"Perle, 2.000 kg, Ernte 2026, Pellets T90, Hallertau",
		);
		await waIn(p, { text: "ja" });
		const offers = await offersOf("+" + p);
		expect(offers[0]).toMatchObject({ quantityKg: 2000, source: "whatsapp" });
		expect(offers[0].priceIdeaEurPerKg).toBeUndefined();
	});

	it("verarbeitet doppelt zugestellte Webhooks nur einmal", async () => {
		const p = "4915177777777";
		const { body } = await waIn(p, { text: "Hallo", name: "Doppelt" });
		const before = await env.DB.prepare("SELECT COUNT(*) AS n FROM wa_messages WHERE phone = ?")
			.bind("+" + p)
			.first<{ n: number }>();
		await exports.default.fetch(BASE + "/whatsapp/webhook", {
			method: "POST",
			body: JSON.stringify(body),
		});
		const after = await env.DB.prepare("SELECT COUNT(*) AS n FROM wa_messages WHERE phone = ?")
			.bind("+" + p)
			.first<{ n: number }>();
		expect(after?.n).toBe(before?.n);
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

describe("Benachrichtigungen und Prozesse", () => {
	it("meldet Matches, Antworten und nimmt Rückruf, Status, Zurückziehen und STOP an", async () => {
		const p = "4915199999999";
		await waIn(p, { text: "Hallo", name: "Hof Wimmer" });
		await waIn(p, { text: "3 Tonnen Herkules 2026 Pellets Hallertau" });
		await waIn(p, { text: "keine" });
		await waIn(p, { text: "ja" });
		const [offer] = await offersOf("+" + p);

		// Connector-Team legt Matches an
		const mres = await api(`/offers/${offer.id}/matches`, {
			method: "POST",
			body: JSON.stringify([
				{
					buyerName: "Tokyo Craft",
					country: "JP",
					channel: "email",
					contact: "test@example.com",
					reason: "braut IPAs mit Herkules",
				},
				{
					buyerName: "Brew Lab",
					country: "US",
					channel: "marketplace",
					reason: "sucht deutsche Bitterhopfen",
				},
			]),
		});
		expect(mres.status).toBe(201);
		const matches = (await mres.json()) as { id: number; status: string }[];
		expect(matches).toHaveLength(2);
		expect(matches[0].status).toBe("matched");
		expect((await lastOut("+" + p))?.body).toContain(
			"2 passende Brauereien gefunden: Tokyo Craft (JP), Brew Lab (US)",
		);

		// Brauerei antwortet -> Benachrichtigung mit Rückruf-Button
		await api(`/matches/${matches[0].id}`, {
			method: "PATCH",
			body: JSON.stringify({ status: "contacted" }),
		});
		expect((await lastOut("+" + p))?.body).toContain("Wir haben Tokyo Craft (JP)");
		await api(`/matches/${matches[0].id}`, {
			method: "PATCH",
			body: JSON.stringify({ status: "replied" }),
		});
		const replied = await lastOut("+" + p);
		expect(replied?.kind).toBe("interactive");
		expect(replied?.body).toContain("hat auf Ihr Angebot Herkules geantwortet");

		// Landwirt tippt "Rückruf bitte"
		await waIn(p, { button: `callback:${matches[0].id}` });
		const cb = (await events("callback_requested")).at(-1);
		expect(cb?.message).toContain("Tokyo Craft");
		expect((await lastOut("+" + p))?.body).toContain("wir rufen Sie unter +4915199999999 zurück");

		// Status
		await waIn(p, { text: "status" });
		const status = await lastOut("+" + p);
		expect(status?.body).toContain(
			"1) Herkules, 3.000 kg, Ernte 2026: 2 Brauerei(en), 1 Antwort(en)",
		);
		expect(status?.body).toContain("Tokyo Craft (JP) hat geantwortet");

		// Zurückziehen
		await waIn(p, { text: "zurückziehen 1" });
		expect((await offersOf("+" + p))[0].status).toBe("withdrawn");
		expect((await lastOut("+" + p))?.body).toContain("zurückgezogen");

		// STOP: keine Benachrichtigungen mehr
		await waIn(p, { text: "STOP" });
		await api(`/matches/${matches[1].id}`, {
			method: "PATCH",
			body: JSON.stringify({ status: "declined" }),
		});
		expect((await events("match_declined")).at(-1)?.delivery).toBe("skipped");

		// Ereignisse fürs Dashboard
		const evs = (await (await api(`/events?offerId=${offer.id}`)).json()) as { type: string }[];
		expect(evs.map((e) => e.type)).toEqual(
			expect.arrayContaining([
				"offer_created",
				"matches_found",
				"match_contacted",
				"match_replied",
				"callback_requested",
				"offer_withdrawn",
				"match_declined",
			]),
		);
	});

	it("lehnt ungültige Match-Status ab", async () => {
		const res = await api("/matches/1", {
			method: "PATCH",
			body: JSON.stringify({ status: "gewonnen" }),
		});
		expect([400, 404]).toContain(res.status);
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
