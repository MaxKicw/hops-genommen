// WhatsApp-Chat mit dem Landwirt: Angebot anlegen, Status abfragen, Prozesse anstoßen.
import {
	type Draft,
	clearSession,
	deleteFarmerIfUnused,
	getFarmerByCode,
	getFarmerByPhone,
	getMatch,
	getOffer,
	getSession,
	insertEvent,
	listMatches,
	listOffers,
	logInbound,
	nowIso,
	saveSession,
	updateFarmer,
	updateMessageStatus,
	upsertFarmer,
} from "./db.ts";
import { reply } from "./messenger.ts";
import {
	cleanName,
	findRegion,
	findVariety,
	parseForm,
	parseHarvestYear,
	parsePrice,
	parseQuantityKg,
} from "./parse.ts";
import { normalizePhone } from "./phone.ts";
import { createOffer, offerSummary, withdrawOffer } from "./service.ts";
import type { Button, Inbound, StatusUpdate } from "./whatsapp.ts";

type Farmer = NonNullable<Awaited<ReturnType<typeof getFarmerByPhone>>>;

const MENU_BUTTONS: Button[] = [
	{ id: "new_offer", title: "Neues Angebot" },
	{ id: "status", title: "Status" },
	{ id: "help", title: "Hilfe" },
];

const HELP =
	"So geht's bei Hops genommen:\n" +
	"• ANGEBOT – Hopfen zum Verkauf einstellen\n" +
	"• STATUS – Ihre Angebote und Antworten der Brauereien\n" +
	"• ZURÜCKZIEHEN 1 – Angebot Nr. 1 aus der Statusliste zurückziehen\n" +
	"• RÜCKRUF – wir rufen Sie an\n" +
	"• ABBRECHEN – laufende Eingabe abbrechen\n" +
	"• STOP – keine Benachrichtigungen mehr (START schaltet sie wieder an)\n" +
	"Sie können auch gleich schreiben, z. B. „2 Tonnen Perle, Ernte 2026, Pellets“.";

const FORM_BUTTONS: Button[] = [
	{ id: "form:Dolden", title: "Dolden" },
	{ id: "form:Pellets T90", title: "Pellets T90" },
	{ id: "form:Extrakt", title: "Extrakt" },
];

export async function handleStatuses(statuses: StatusUpdate[]): Promise<void> {
	for (const s of statuses) await updateMessageStatus(s.id, s.status, s.error);
}

export async function handleInbound(msg: Inbound): Promise<void> {
	const phone = normalizePhone(msg.from);
	if (!phone) return;

	let farmer = await getFarmerByPhone(phone);
	const fresh = await logInbound(
		phone,
		farmer?.id ?? null,
		msg.id,
		msg.kind === "button" ? "interactive" : msg.kind,
		msg.text ?? msg.buttonId,
	);
	if (!fresh) return; // doppelt zugestellter Webhook

	const text = (msg.text ?? "").trim();
	const lower = text.toLowerCase();
	const button = msg.buttonId ?? "";

	// 1) Verbindungscode von der Seite /connect: "HOPPS ABC123"
	const code = /^hopps\s+([a-z0-9]{6})$/i.exec(text)?.[1];
	if (code) {
		farmer = await connectWithCode(code, phone, farmer, msg.name);
		if (!farmer) {
			const f = await upsertFarmer(phone, msg.name);
			await markInbound(f);
			await reply(
				f,
				"Den Code kenne ich leider nicht. Holen Sie sich auf der Anmeldeseite einen neuen oder schreiben Sie einfach ANGEBOT.",
				MENU_BUTTONS,
			);
			return;
		}
		await markInbound(farmer);
		await insertEvent({ type: "whatsapp_connected", farmerId: farmer.id, delivery: "none" });
		await reply(
			farmer,
			`Servus${farmer.name ? " " + farmer.name : ""}, Ihr WhatsApp ist jetzt mit Hops genommen verbunden. Hier bekommen Sie alle Neuigkeiten zu Ihren Angeboten.`,
			MENU_BUTTONS,
		);
		return;
	}

	// 2) Unbekannte Nummer: automatisch als Quelle verbinden
	if (!farmer) {
		farmer = await upsertFarmer(phone, msg.name);
		await markInbound(farmer);
		await insertEvent({ type: "whatsapp_connected", farmerId: farmer.id, delivery: "none" });
		if (!isOfferText(text) && !isCommand(lower, button)) {
			await reply(
				farmer,
				`Grüß Gott${farmer.name ? " " + farmer.name : ""}, hier ist der Hopfenmakler von Hops genommen. Wir verkaufen Ihren Hopfen direkt an Brauereien. Was möchten Sie tun?`,
				MENU_BUTTONS,
			);
			return;
		}
	} else {
		await markInbound(farmer);
	}

	if (msg.kind === "other") {
		await reply(
			farmer,
			"Sprach- und Bildnachrichten verstehe ich noch nicht. Schreiben Sie mir bitte kurz als Text.",
			MENU_BUTTONS,
		);
		return;
	}

	// 3) Befehle, die immer gehen
	if (button === "help" || /^(hilfe|menü|menu|\?)$/.test(lower))
		return void (await reply(farmer, HELP, MENU_BUTTONS));
	if (button === "cancel" || /^(abbrechen|abbruch)$/.test(lower)) {
		await clearSession(phone);
		return void (await reply(farmer, "Alles klar, abgebrochen.", MENU_BUTTONS));
	}
	if (/^stop$/.test(lower)) {
		await updateFarmer(farmer.id, { whatsapp_status: "stopped" });
		await insertEvent({ type: "whatsapp_stopped", farmerId: farmer.id, delivery: "none" });
		return void (await reply(
			farmer,
			"Sie bekommen keine Benachrichtigungen mehr. Mit START schalten Sie sie wieder an.",
		));
	}
	if (/^start$/.test(lower)) {
		await updateFarmer(farmer.id, { whatsapp_status: "connected" });
		await insertEvent({ type: "whatsapp_started", farmerId: farmer.id, delivery: "none" });
		return void (await reply(farmer, "Benachrichtigungen sind wieder an.", MENU_BUTTONS));
	}
	if (button === "status" || /^status$/.test(lower)) return statusReply(farmer);
	if (button.startsWith("callback:") || /^(rückruf|rueckruf|anrufen)/.test(lower))
		return callbackRequest(farmer, button);
	const withdrawNr = /^(zurückziehen|zurueckziehen|zurückzug)\s*(\d+)?$/.exec(lower);
	if (withdrawNr || button.startsWith("withdraw:"))
		return withdraw(farmer, withdrawNr?.[2], button);

	// 4) Angebot Schritt für Schritt
	const session = await getSession(phone);
	if (button === "new_offer" || /^(angebot|neu|neues angebot|verkaufen)$/.test(lower)) {
		return askNext(farmer, { name: farmer.name ?? undefined });
	}
	if (session) return continueOffer(farmer, session.state, session.draft, text, button);
	if (isOfferText(text)) return askNext(farmer, prefill({ name: farmer.name ?? undefined }, text));

	await reply(farmer, "Was möchten Sie tun?", MENU_BUTTONS);
}

async function markInbound(f: Farmer): Promise<void> {
	const status = f.whatsapp_status === "stopped" ? "stopped" : "connected";
	const ts = nowIso();
	await updateFarmer(f.id, { last_inbound_at: ts, whatsapp_status: status });
	f.last_inbound_at = ts;
	f.whatsapp_status = status;
}

async function connectWithCode(
	code: string,
	phone: string,
	existing: Farmer | null,
	profileName?: string,
): Promise<Farmer | null> {
	const byCode = await getFarmerByCode(code);
	if (!byCode) return null;
	if (byCode.phone === phone) {
		await updateFarmer(byCode.id, { connect_code: null, name: byCode.name ?? profileName ?? null });
		return { ...byCode, connect_code: null, name: byCode.name ?? profileName ?? null };
	}
	// Code wurde von einer anderen WhatsApp-Nummer gesendet: diese Nummer zählt.
	if (existing) {
		await updateFarmer(existing.id, { name: existing.name ?? byCode.name ?? profileName ?? null });
		await updateFarmer(byCode.id, { connect_code: null });
		await deleteFarmerIfUnused(byCode.id);
		return { ...existing, name: existing.name ?? byCode.name ?? profileName ?? null };
	}
	await updateFarmer(byCode.id, {
		phone,
		connect_code: null,
		name: byCode.name ?? profileName ?? null,
	});
	return { ...byCode, phone, connect_code: null, name: byCode.name ?? profileName ?? null };
}

function isCommand(lower: string, button: string): boolean {
	return (
		!!button ||
		/^(hilfe|menü|menu|\?|abbrechen|stop|start|status|angebot|neu|verkaufen|rückruf|rueckruf|zurückziehen)/.test(
			lower,
		)
	);
}

function isOfferText(text: string): boolean {
	return !!findVariety(text) && parseQuantityKg(text) !== null;
}

function prefill(d: Draft, text: string): Draft {
	return {
		...d,
		variety: d.variety ?? findVariety(text) ?? undefined,
		quantityKg: d.quantityKg ?? parseQuantityKg(text) ?? undefined,
		harvestYear: d.harvestYear ?? parseHarvestYear(text) ?? undefined,
		form: d.form ?? parseForm(text) ?? undefined,
		region: d.region ?? findRegion(text) ?? undefined,
	};
}

async function askNext(farmer: Farmer, d: Draft, hint?: string): Promise<void> {
	const p = hint ? hint + "\n" : "";
	const ask = async (state: string, q: string, buttons?: Button[]) => {
		await saveSession(farmer.phone, state, d);
		await reply(farmer, p + q, buttons);
	};
	if (!d.name) return ask("name", "Wie heißt Ihr Betrieb bzw. wie ist Ihr Name?");
	if (!d.variety)
		return ask(
			"variety",
			"Welche Sorte möchten Sie verkaufen? (z. B. Perle, Herkules, Hallertauer Tradition)",
		);
	if (!d.quantityKg)
		return ask("quantity", "Wie viel ist es? (z. B. „2 Tonnen“, „500 kg“ oder „4 Zentner“)");
	if (!d.harvestYear) return ask("year", "Aus welchem Erntejahr?");
	if (!d.form) return ask("form", "In welcher Form?", FORM_BUTTONS);
	if (!d.region)
		return ask("region", "Aus welchem Anbaugebiet? (z. B. Hallertau, Spalt, Tettnang)");
	if (!d.priceAsked)
		return ask("price", "Haben Sie eine Preisvorstellung pro Kilo? (z. B. „9,50“ oder „keine“)");
	await saveSession(farmer.phone, "confirm", d);
	await reply(
		farmer,
		`${p}Passt das so?\n${offerSummary({ variety: d.variety, quantityKg: d.quantityKg, harvestYear: d.harvestYear, form: d.form, region: d.region, priceIdeaEurPerKg: d.priceIdeaEurPerKg })}`,
		[
			{ id: "confirm_offer", title: "Ja, einstellen" },
			{ id: "cancel", title: "Abbrechen" },
		],
	);
}

async function continueOffer(
	farmer: Farmer,
	state: string,
	d: Draft,
	text: string,
	button: string,
): Promise<void> {
	switch (state) {
		case "name": {
			const name = cleanName(text);
			if (!name) return askNext(farmer, d, "Das hab ich nicht verstanden.");
			d.name = name;
			await updateFarmer(farmer.id, { name: farmer.name ?? name });
			return askNext(farmer, d);
		}
		case "variety": {
			const v = findVariety(text) ?? cleanName(text);
			if (!v) return askNext(farmer, d, "Welche Sorte genau?");
			return askNext(farmer, prefill({ ...d, variety: v }, text));
		}
		case "quantity": {
			const q = parseQuantityKg(text);
			if (!q) return askNext(farmer, d, "Bitte eine Menge mit Zahl, z. B. „2 Tonnen“.");
			return askNext(farmer, prefill({ ...d, quantityKg: q }, text));
		}
		case "year": {
			const y = parseHarvestYear(text);
			if (!y) return askNext(farmer, d, "Bitte das Jahr als Zahl, z. B. 2026.");
			return askNext(farmer, { ...d, harvestYear: y });
		}
		case "form": {
			const f = button.startsWith("form:") ? button.slice(5) : parseForm(text);
			if (!f) return askNext(farmer, d, "Bitte Dolden, Pellets T90 oder Extrakt.");
			return askNext(farmer, { ...d, form: f });
		}
		case "region": {
			const r = findRegion(text) ?? cleanName(text);
			if (!r) return askNext(farmer, d, "Welches Anbaugebiet?");
			return askNext(farmer, { ...d, region: r });
		}
		case "price": {
			const pr = parsePrice(text);
			if (!pr) return askNext(farmer, d, "Bitte eine Zahl in Euro pro Kilo oder „keine“.");
			return askNext(farmer, { ...d, priceIdeaEurPerKg: pr.value, priceAsked: true });
		}
		case "confirm": {
			if (button === "confirm_offer" || /^(ja|jo|passt|ok|okay|genau|richtig)\b/i.test(text)) {
				await clearSession(farmer.phone);
				await createOffer({
					farmerName: d.name ?? farmer.name ?? "Unbekannt",
					farmerPhone: farmer.phone,
					variety: d.variety!,
					quantityKg: d.quantityKg!,
					harvestYear: d.harvestYear!,
					form: d.form!,
					region: d.region!,
					priceIdeaEurPerKg: d.priceIdeaEurPerKg,
					source: "whatsapp",
				});
				return;
			}
			if (/^(nein|falsch|ändern)\b/i.test(text)) {
				await clearSession(farmer.phone);
				return void (await reply(farmer, "Kein Problem, dann fangen wir neu an.", MENU_BUTTONS));
			}
			return askNext(farmer, d, "Bitte mit „Ja“ bestätigen oder „Abbrechen“.");
		}
		default:
			await clearSession(farmer.phone);
			return askNext(farmer, { name: farmer.name ?? undefined });
	}
}

async function statusReply(farmer: Farmer): Promise<void> {
	const offers = await listOffers(farmer.id, 5);
	if (!offers.length)
		return void (await reply(farmer, "Sie haben noch kein Angebot eingestellt.", [
			{ id: "new_offer", title: "Neues Angebot" },
		]));
	const lines: string[] = [];
	let nr = 0;
	for (const o of offers) {
		const matches = await listMatches(o.id);
		const replied = matches.filter((m) => m.status === "replied");
		const label =
			o.status === "withdrawn"
				? "zurückgezogen"
				: `${matches.length} Brauerei(en), ${replied.length} Antwort(en)`;
		lines.push(
			`${o.status === "open" ? `${++nr})` : "–"} ${o.variety}, ${o.quantity_kg.toLocaleString("de-DE")} kg, Ernte ${o.harvest_year}: ${label}`,
		);
		for (const m of replied) lines.push(`   ↳ ${m.buyer_name} (${m.country}) hat geantwortet`);
	}
	await reply(
		farmer,
		`Ihre Angebote:\n${lines.join("\n")}\n\nZurückziehen: „ZURÜCKZIEHEN 1“. Rückruf: „RÜCKRUF“.`,
		[
			{ id: "new_offer", title: "Neues Angebot" },
			{ id: "callback:", title: "Rückruf bitte" },
		],
	);
}

async function callbackRequest(farmer: Farmer, button: string): Promise<void> {
	const matchId = Number(button.split(":")[1]) || undefined;
	const match = matchId ? await getMatch(matchId) : null;
	await insertEvent({
		type: "callback_requested",
		farmerId: farmer.id,
		offerId: match?.offer_id,
		matchId: match?.id,
		message: match ? `Rückruf zu ${match.buyer_name}` : "Rückruf gewünscht",
		delivery: "none",
	});
	await reply(
		farmer,
		`Alles klar, wir rufen Sie unter ${farmer.phone} zurück${match ? ` wegen ${match.buyer_name}` : ""}.`,
	);
}

async function withdraw(farmer: Farmer, nr: string | undefined, button: string): Promise<void> {
	let offerId = button.startsWith("withdraw:") ? button.slice(9) : undefined;
	if (!offerId) {
		const open = (await listOffers(farmer.id, 5)).filter((o) => o.status === "open");
		if (!nr)
			return void (await reply(
				farmer,
				"Welches Angebot? Schreiben Sie z. B. „ZURÜCKZIEHEN 1“. Die Nummern stehen bei STATUS.",
			));
		offerId = open[Number(nr) - 1]?.id;
	}
	const offer = offerId ? await getOffer(offerId) : null;
	if (!offer || offer.farmer_id !== farmer.id || offer.status !== "open")
		return void (await reply(
			farmer,
			"Das Angebot finde ich nicht. Schauen Sie bei STATUS nach der Nummer.",
			[{ id: "status", title: "Status" }],
		));
	await withdrawOffer(offer.id);
}
