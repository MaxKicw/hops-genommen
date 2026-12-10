// WhatsApp chat with the grower (German): report hops, see bids, accept the best one, request a call back.
import {
	type Draft,
	type FarmerRow,
	clearSession,
	deleteFarmerIfUnused,
	getFarmerByCode,
	getFarmerByPhone,
	getMatch,
	getOffer,
	getSession,
	insertEvent,
	listOffers,
	logInbound,
	nowIso,
	saveSession,
	updateFarmer,
	updateMessageStatus,
	upsertFarmer,
} from "./db.ts";
import { acceptBidForPhone, bidsOverview, createOffer, farmerUrl, offerLine } from "./flow.ts";
import { reply } from "./messenger.ts";
import { eur } from "./pages.ts";
import {
	cleanName,
	findRegion,
	findVariety,
	formatEur,
	parseForm,
	parseHarvestYear,
	parsePrice,
	parseQuantityKg,
} from "./parse.ts";
import { normalizePhone } from "./phone.ts";
import type { Button, Inbound, StatusUpdate } from "./whatsapp.ts";

const MENU_BUTTONS: Button[] = [
	{ id: "new_offer", title: "Hopfen melden" },
	{ id: "bids", title: "Meine Gebote" },
	{ id: "help", title: "Hilfe" },
];

const HELP =
	"So geht's bei Hops genommen: Sie melden Ihren Hopfen einmal, wir holen Gebote von mehreren Abnehmern ein, Sie nehmen das beste an.\n" +
	"• ANGEBOT – Hopfen melden\n" +
	"• GEBOTE – alle Gebote, das beste zuerst\n" +
	"• ANNEHMEN – das beste Gebot annehmen (mit Rückfrage)\n" +
	"• RÜCKRUF – wir rufen Sie an\n" +
	"• ABBRECHEN – laufende Eingabe abbrechen\n" +
	"• STOP – keine WhatsApp mehr, dann informieren wir per SMS (START schaltet WhatsApp wieder an)\n" +
	"Sie können auch gleich schreiben, z. B. „2 Tonnen Perle, Ernte 2026, Pellets“.";

const FORM_BUTTONS: Button[] = [
	{ id: "form:Dolden", title: "Dolden" },
	{ id: "form:Pellets T90", title: "Pellets T90" },
	{ id: "form:Extrakt", title: "Extrakt" },
];

const YES = /^(ja|jo|jawohl|passt|ok|okay|genau|richtig|verkaufen)\b/;
const NO = /^(nein|ne|nee|nicht|falsch)\b/;

export async function handleStatuses(statuses: StatusUpdate[]): Promise<void> {
	for (const s of statuses) await updateMessageStatus(s.id, s.status, s.error);
}

export async function handleInbound(msg: Inbound, origin: string): Promise<void> {
	const phone = normalizePhone(msg.from);
	if (!phone) return;

	let farmer = await getFarmerByPhone(phone);
	const kind = msg.kind === "button" ? "interactive" : msg.kind;
	if (!(await logInbound(phone, farmer?.id ?? null, msg.id, kind, msg.text ?? msg.buttonId)))
		return; // delivered twice

	const text = (msg.text ?? "").trim();
	const lower = text.toLowerCase();
	const button = msg.buttonId ?? "";

	// 1) Code from the /connect page: "HOPPS ABC123"
	const code = /^hopps\s+([a-z0-9]{6})$/i.exec(text)?.[1];
	if (code) {
		const linked = await connectWithCode(code, phone, farmer, msg.name);
		if (!linked) {
			const f = await upsertFarmer(phone, msg.name);
			await markInbound(f);
			await reply(
				f,
				"Den Code kenne ich leider nicht. Holen Sie sich auf der Anmeldeseite einen neuen oder schreiben Sie einfach ANGEBOT.",
				MENU_BUTTONS,
			);
			return;
		}
		await markInbound(linked);
		await insertEvent({ type: "whatsapp_connected", farmerId: linked.id, delivery: "none" });
		await reply(
			linked,
			`Servus${linked.name ? " " + linked.name : ""}, Ihr WhatsApp ist jetzt mit Hops genommen verbunden. Hier bekommen Sie jedes Gebot und können es direkt annehmen.`,
			MENU_BUTTONS,
		);
		return;
	}

	// 2) Unknown number: connect automatically as a source
	if (!farmer) {
		farmer = await upsertFarmer(phone, msg.name);
		await markInbound(farmer);
		await insertEvent({ type: "whatsapp_connected", farmerId: farmer.id, delivery: "none" });
		if (!isOfferText(text) && !isCommand(lower, button)) {
			await reply(
				farmer,
				`Grüß Gott${farmer.name ? " " + farmer.name : ""}, hier ist der Hopfenmakler von Hops genommen. Sie melden Ihren Hopfen einmal, wir holen Gebote von mehreren Abnehmern ein, und Sie nehmen das beste an. Was möchten Sie tun?`,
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

	// 3) Commands that always work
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
			"Sie bekommen keine WhatsApp mehr, neue Gebote kommen per SMS. Mit START schalten Sie WhatsApp wieder an.",
		));
	}
	if (/^start$/.test(lower)) {
		await updateFarmer(farmer.id, { whatsapp_status: "connected" });
		await insertEvent({ type: "whatsapp_started", farmerId: farmer.id, delivery: "none" });
		return void (await reply(farmer, "WhatsApp ist wieder an.", MENU_BUTTONS));
	}
	if (button === "bids" || /^(status|gebote?|meine gebote)$/.test(lower))
		return bidsReply(farmer, origin);
	if (button === "callback" || /^(rückruf|rueckruf|anrufen)/.test(lower))
		return callbackRequest(farmer);
	if (button.startsWith("accept:"))
		return askAccept(farmer, Number(button.slice("accept:".length)));
	if (button.startsWith("confirm_accept:"))
		return confirmAccept(farmer, Number(button.slice("confirm_accept:".length)), origin);
	if (/^(annehmen|bestes annehmen)$/.test(lower)) return askAccept(farmer);

	// 4) Running dialog: accept question or offer step by step
	const session = await getSession(phone);
	if (button === "new_offer" || /^(angebot|neu|neues angebot|hopfen melden|melden)$/.test(lower))
		return askNext(farmer, { name: farmer.name ?? undefined });
	if (session?.state === "accept") {
		await clearSession(phone);
		if (YES.test(lower) && session.draft.matchId)
			return confirmAccept(farmer, session.draft.matchId, origin);
		if (NO.test(lower))
			return void (await reply(
				farmer,
				"Alles klar, nichts verkauft. Die Gebote bleiben offen.",
				MENU_BUTTONS,
			));
	} else if (session) {
		return continueOffer(farmer, session.state, session.draft, text, button, origin);
	}
	if (isOfferText(text)) return askNext(farmer, prefill({ name: farmer.name ?? undefined }, text));

	await reply(farmer, "Was möchten Sie tun?", MENU_BUTTONS);
}

async function markInbound(f: FarmerRow): Promise<void> {
	const status = f.whatsapp_status === "stopped" ? "stopped" : "connected";
	const ts = nowIso();
	await updateFarmer(f.id, { last_inbound_at: ts, whatsapp_status: status });
	f.last_inbound_at = ts;
	f.whatsapp_status = status;
}

async function connectWithCode(
	code: string,
	phone: string,
	existing: FarmerRow | null,
	profileName?: string,
): Promise<FarmerRow | null> {
	const byCode = await getFarmerByCode(code);
	if (!byCode) return null;
	const name = byCode.name ?? profileName ?? null;
	if (byCode.phone === phone) {
		await updateFarmer(byCode.id, { connect_code: null, name });
		return { ...byCode, connect_code: null, name };
	}
	// The code came from another WhatsApp number: that number counts
	if (existing) {
		await updateFarmer(existing.id, { name: existing.name ?? name });
		await updateFarmer(byCode.id, { connect_code: null });
		await deleteFarmerIfUnused(byCode.id);
		return { ...existing, name: existing.name ?? name };
	}
	await updateFarmer(byCode.id, { phone, connect_code: null, name });
	return { ...byCode, phone, connect_code: null, name };
}

function isCommand(lower: string, button: string): boolean {
	return (
		!!button ||
		/^(hilfe|menü|menu|\?|abbrechen|stop|start|status|gebote?|annehmen|angebot|neu|melden|rückruf|rueckruf)/.test(
			lower,
		)
	);
}

const isOfferText = (text: string) => !!findVariety(text) && parseQuantityKg(text) !== null;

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

// ---------- Report hops step by step ----------

async function askNext(farmer: FarmerRow, d: Draft, hint?: string): Promise<void> {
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
	if (!d.harvestYear)
		return ask(
			"year",
			"Aus welchem Erntejahr? (Ein künftiges Jahr geht auch, dann fragen wir nach einem Abnahmevertrag.)",
		);
	if (!d.form) return ask("form", "In welcher Form?", FORM_BUTTONS);
	if (!d.region)
		return ask("region", "Aus welchem Anbaugebiet? (z. B. Hallertau, Spalt, Tettnang)");
	if (!d.priceAsked)
		return ask(
			"price",
			"Haben Sie eine Preisvorstellung pro Kilo? Die sehen nur Sie, nicht die Abnehmer. (z. B. „3,20“ oder „keine“)",
		);
	await saveSession(farmer.phone, "confirm", d);
	const line = offerLine({
		variety: d.variety,
		quantityKg: d.quantityKg,
		harvestYear: d.harvestYear,
		form: d.form,
	});
	const price =
		d.priceIdeaEurPerKg !== undefined
			? `, Preisidee ${formatEur(d.priceIdeaEurPerKg)}/kg (sehen nur Sie)`
			: "";
	await reply(
		farmer,
		`${p}Stimmt das so?\n${line}, ${d.region}${price}\nWir fragen dann automatisch mehrere Abnehmer nach Geboten. Verkauft wird erst, wenn Sie ein Gebot annehmen.`,
		[
			{ id: "confirm_offer", title: "Ja, anfragen" },
			{ id: "cancel", title: "Abbrechen" },
		],
	);
}

async function continueOffer(
	farmer: FarmerRow,
	state: string,
	d: Draft,
	text: string,
	button: string,
	origin: string,
): Promise<void> {
	switch (state) {
		case "name": {
			const name = cleanName(text);
			if (!name) return askNext(farmer, d, "Das hab ich nicht verstanden.");
			await updateFarmer(farmer.id, { name: farmer.name ?? name });
			return askNext(farmer, { ...d, name });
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
			if (button === "confirm_offer" || YES.test(text.toLowerCase())) {
				await clearSession(farmer.phone);
				await createOffer(
					{
						farmerName: d.name ?? farmer.name ?? "Unbekannt",
						farmerPhone: farmer.phone,
						variety: d.variety!,
						quantityKg: d.quantityKg!,
						harvestYear: d.harvestYear!,
						form: d.form!,
						region: d.region!,
						priceIdeaEurPerKg: d.priceIdeaEurPerKg,
						source: "whatsapp",
					},
					origin,
				);
				return;
			}
			if (NO.test(text.toLowerCase())) {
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

// ---------- Check and accept bids ----------

async function bidsReply(farmer: FarmerRow, origin: string): Promise<void> {
	const offers = await listOffers({ phone: farmer.phone }, 3);
	if (!offers.length)
		return void (await reply(farmer, "Sie haben noch nichts gemeldet.", [
			{ id: "new_offer", title: "Hopfen melden" },
		]));
	const overview = await bidsOverview(offers);
	const lines: string[] = [];
	for (const o of overview) {
		lines.push(o.text);
		for (const [i, b] of o.bids.slice(0, 3).entries())
			lines.push(`   ${i + 1}. ${eur(b.bid_eur_per_kg!)} von ${b.buyer_name}`);
	}
	const open = overview.find((o) => o.best);
	const buttons: Button[] = open?.best
		? [{ id: `accept:${open.best.id}`, title: "Bestes annehmen" }]
		: [];
	buttons.push({ id: "callback", title: "Rückruf bitte" });
	await reply(
		farmer,
		`${lines.join("\n")}${open ? "\n\nMit ANNEHMEN nehmen Sie das beste Gebot an (mit Rückfrage)." : ""}\nAlle Details: ${farmerUrl(origin, overview[0]!.offer)}`,
		buttons,
		overview[0]!.offer.id,
	);
}

async function askAccept(farmer: FarmerRow, matchId?: number): Promise<void> {
	let id = matchId;
	if (!id)
		id = (await bidsOverview(await listOffers({ phone: farmer.phone }, 3))).find((o) => o.best)
			?.best?.id;
	const m = id ? await getMatch(id) : null;
	const o = m && (await getOffer(m.offer_id));
	if (
		!m ||
		!o ||
		o.farmer_phone !== farmer.phone ||
		m.status !== "replied" ||
		o.status === "verkauft"
	)
		return void (await reply(farmer, "Dazu finde ich kein offenes Gebot.", [
			{ id: "bids", title: "Meine Gebote" },
		]));
	await saveSession(farmer.phone, "accept", { matchId: m.id });
	await insertEvent({
		type: "accept_requested",
		farmerId: farmer.id,
		offerId: o.id,
		matchId: m.id,
		delivery: "none",
	});
	const qty = (m.bid_quantity_kg ?? o.quantity_kg).toLocaleString("de-DE");
	await reply(
		farmer,
		`Wirklich verkaufen?\n${qty} kg ${o.variety} an ${m.buyer_name} zu ${eur(m.bid_eur_per_kg!)}.\n${m.buyer_name} bekommt Ihren Namen und Ihre Telefonnummer und meldet sich zur Abwicklung. Alle anderen Bieter bekommen eine Absage.`,
		[
			{ id: `confirm_accept:${m.id}`, title: "Ja, verkaufen" },
			{ id: "cancel", title: "Nein" },
		],
		o.id,
	);
}

async function confirmAccept(farmer: FarmerRow, matchId: number, origin: string): Promise<void> {
	await clearSession(farmer.phone);
	const r = await acceptBidForPhone(farmer.phone, matchId, origin);
	// On success the grower gets "Verkauft!" from the flow, so only report errors here
	if (!r.ok) await reply(farmer, r.text, [{ id: "bids", title: "Meine Gebote" }]);
}

async function callbackRequest(farmer: FarmerRow): Promise<void> {
	const [latest] = await listOffers({ phone: farmer.phone }, 1);
	await insertEvent({
		type: "callback_requested",
		farmerId: farmer.id,
		offerId: latest?.id,
		message: "Rückruf gewünscht",
		delivery: "none",
	});
	await reply(farmer, `Alles klar, wir rufen Sie unter ${farmer.phone} zurück.`);
}
