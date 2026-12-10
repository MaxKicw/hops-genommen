import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { parseForm, parseHarvestYear, parsePrice, parseQuantityKg } from "../src/parse.ts";
import { normalizePhone } from "../src/phone.ts";
import { buildPayload, parseWebhook, sendWhatsApp, verifySignature } from "../src/whatsapp.ts";

describe("Eingaben verstehen", () => {
	it.each([
		["2 Tonnen", 2000],
		["2,5 t", 2500],
		["1.500 kg", 1500],
		["4 Zentner", 200],
		["2000", 2000],
		["zwei", null],
	])("Menge %s", (input, kg) => expect(parseQuantityKg(input)).toBe(kg));

	it("Jahr, Form, Preis", () => {
		const now = new Date("2026-12-10T00:00:00Z");
		expect(parseHarvestYear("heuer", now)).toBe(2026);
		expect(parseHarvestYear("letztes Jahr", now)).toBe(2025);
		expect(parseHarvestYear("2031", now)).toBeNull();
		expect(parseForm("pellets")).toBe("Pellets T90");
		expect(parseForm("T 90")).toBe("Pellets T90");
		expect(parseForm("Dolden")).toBe("Dolden");
		expect(parsePrice("9,50 Euro")).toEqual({ value: 9.5 });
		expect(parsePrice("keine")).toEqual({ skip: true });
		expect(parsePrice("viel")).toBeNull();
	});

	it("Telefonnummern", () => {
		expect(normalizePhone("0151 1234567")).toBe("+491511234567");
		expect(normalizePhone("0049 151 1234567")).toBe("+491511234567");
		expect(normalizePhone("447700900123")).toBe("+447700900123");
		expect(normalizePhone("+44 7700 900123")).toBe("+447700900123");
		expect(normalizePhone("123")).toBeNull();
	});
});

describe("WhatsApp Cloud API", () => {
	afterEach(() => vi.restoreAllMocks());

	it("sendet an Graph API mit Token und richtigem Payload", async () => {
		const spy = vi
			.spyOn(globalThis, "fetch")
			.mockResolvedValue(Response.json({ messages: [{ id: "wamid.1" }] }));
		const res = await sendWhatsApp(
			{ token: "tkn", phoneNumberId: "123", graphVersion: "v23.0" },
			"4915100000000",
			{
				kind: "buttons",
				body: "Hallo",
				buttons: [{ id: "a", title: "Ein sehr langer Buttontitel" }],
			},
		);
		expect(res).toEqual({ status: "sent", id: "wamid.1" });
		const [url, init] = spy.mock.calls[0] as [string, RequestInit];
		expect(url).toBe("https://graph.facebook.com/v23.0/123/messages");
		expect((init.headers as Record<string, string>).authorization).toBe("Bearer tkn");
		const payload = JSON.parse(init.body as string);
		expect(payload.interactive.action.buttons[0].reply.title).toHaveLength(20);
	});

	it("meldet Fehler der API", async () => {
		vi.spyOn(globalThis, "fetch").mockResolvedValue(
			Response.json({ error: { message: "Recipient not in allowed list" } }, { status: 400 }),
		);
		const res = await sendWhatsApp(
			{ token: "tkn", phoneNumberId: "123", graphVersion: "v23.0" },
			"49151",
			{ kind: "text", body: "x" },
		);
		expect(res).toEqual({ status: "failed", error: "Recipient not in allowed list" });
	});

	it("ohne Token nur dry_run", async () => {
		const spy = vi.spyOn(globalThis, "fetch");
		expect(
			await sendWhatsApp({ graphVersion: "v23.0" }, "49151", { kind: "text", body: "x" }),
		).toEqual({ status: "dry_run" });
		expect(spy).not.toHaveBeenCalled();
	});

	it("Vorlagen-Parameter ohne Zeilenumbrüche", () => {
		const p = buildPayload("49151", {
			kind: "template",
			name: "hopps_update",
			lang: "de",
			params: ["Zeile 1\nZeile 2\t  x"],
		}) as {
			template: { components: { parameters: { text: string }[] }[] };
		};
		expect(p.template.components[0].parameters[0].text).toBe("Zeile 1 · Zeile 2 x");
	});

	it("prüft die Signatur", async () => {
		const body = '{"a":1}';
		const key = await crypto.subtle.importKey(
			"raw",
			new TextEncoder().encode("geheim"),
			{ name: "HMAC", hash: "SHA-256" },
			false,
			["sign"],
		);
		const sig = [
			...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))),
		]
			.map((b) => b.toString(16).padStart(2, "0"))
			.join("");
		expect(await verifySignature("geheim", body, `sha256=${sig}`)).toBe(true);
		expect(await verifySignature("falsch", body, `sha256=${sig}`)).toBe(false);
		expect(await verifySignature("geheim", body, null)).toBe(false);
	});

	it("liest Nachrichten und Zustellstatus aus dem Webhook", () => {
		const r = parseWebhook({
			entry: [
				{
					changes: [
						{
							value: {
								contacts: [{ wa_id: "49151", profile: { name: "Sepp" } }],
								messages: [
									{ from: "49151", id: "m1", type: "text", text: { body: "Servus" } },
									{ from: "49151", id: "m2", type: "audio" },
								],
								statuses: [{ id: "out1", status: "read" }],
							},
						},
					],
				},
			],
		});
		expect(r.messages[0]).toMatchObject({ kind: "text", text: "Servus", name: "Sepp" });
		expect(r.messages[1].kind).toBe("other");
		expect(r.statuses).toEqual([{ id: "out1", status: "read", error: undefined }]);
	});
});

describe("email", () => {
	it("never sends an email, only logs it", async () => {
		const { sendMail } = await import("../src/notify.ts");
		const spy = vi.spyOn(globalThis, "fetch");
		const status = await sendMail({ to: "real@example.com", subject: "x", body: "y" });
		expect(status).toBe("dry-run");
		expect(spy).not.toHaveBeenCalled();
	});
});
