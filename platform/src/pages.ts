import type { BuyerMatch, HopOffer } from "../../shared/types.ts";
import { typeLabel } from "./matching.ts";
import { PRICE_SOURCE, estimateRange } from "./prices.ts";

// Plain mobile pages without login (UI text is German/English for buyers, German for growers):
// /b/:token  bid page for the buyer (link from the email)
// /p/:token  grower page with all bids (link from WhatsApp or SMS)

const esc = (s: unknown) =>
	(typeof s === "string" ? s : typeof s === "number" ? String(s) : "").replace(
		/[&<>"']/g,
		(c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
	);

const kg = (n: number, lang: "de" | "en") =>
	n.toLocaleString(lang === "de" ? "de-DE" : "en-US") + " kg";
export const eur = (n: number, lang: "de" | "en" = "de") =>
	n.toLocaleString(lang === "de" ? "de-DE" : "en-US", {
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	}) + (lang === "de" ? " €/kg" : " EUR/kg");

const page = (title: string, body: string, lang: "de" | "en") => `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Playfair+Display:wght@600&display=swap" rel="stylesheet">
<style>
body{font:17px/1.6 Inter,system-ui,sans-serif;margin:0;padding:20px;max-width:560px;margin-inline:auto;color:#1F1A26;background:#FAF7F0}
h1,h2,h3{font-family:"Playfair Display",Georgia,serif;font-weight:600;line-height:1.1;color:#3D2B56}
h1{font-size:30px;margin:0 0 6px}.muted{color:#5A5263}.card{background:#FFFFFF;border:1px solid #E7E1D6;border-radius:20px;padding:18px;margin:14px 0}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:0}dt{color:#5A5263}dd{margin:0;font-weight:600}
a{color:#3D2B56}
label{display:block;margin:12px 0 4px;font-weight:600}input,textarea,select{width:100%;box-sizing:border-box;font:inherit;padding:10px 14px;min-height:44px;border:1px solid #E7E1D6;border-radius:14px;background:#FFFFFF}
button{margin-top:16px;width:100%;min-height:44px;padding:16px 30px;font:inherit;font-weight:600;color:#FFFFFF;background:#3D2B56;border:0;border-radius:999px;cursor:pointer}
.bid{display:flex;justify-content:space-between;gap:12px;align-items:baseline}.price{display:inline-block;font-size:20px;font-weight:600;background:#F6E7C4;color:#6B4C0E;border-radius:999px;padding:2px 14px}.best{border:2px solid #3D2B56}
.btn{display:block;text-align:center;margin-top:12px;padding:16px 30px;border-radius:999px;background:#3D2B56;color:#FFFFFF;font-weight:600;text-decoration:none}
.tag{display:inline-block;background:#EBEFD3;color:#55621F;border-radius:999px;padding:2px 12px;font-size:14px;font-weight:600}
</style></head><body>${body}</body></html>`;

// Buyers never see the grower's price idea, otherwise everyone bids exactly that
function offerFacts(o: HopOffer, lang: "de" | "en", showPriceIdea = false) {
	const t =
		lang === "de"
			? {
					v: "Sorte",
					q: "Menge",
					y: "Ernte",
					f: "Form",
					a: "Alphasäure",
					r: "Region",
					c: "Ort",
					o: "Bio",
					s: "Herkunftssiegel",
					u: "Gültig bis",
					p: "Preisidee",
				}
			: {
					v: "Variety",
					q: "Quantity",
					y: "Crop year",
					f: "Form",
					a: "Alpha acid",
					r: "Region",
					c: "Town",
					o: "Organic",
					s: "Origin seal",
					u: "Valid until",
					p: "Price idea",
				};
	return `<dl>
<dt>${t.v}</dt><dd>${esc(o.variety)}</dd>
<dt>${t.q}</dt><dd>${kg(o.quantityKg, lang)}</dd>
<dt>${t.y}</dt><dd>${esc(o.harvestYear)}</dd>
<dt>${t.f}</dt><dd>${esc(o.form)}</dd>
${o.alphaPercent !== undefined ? `<dt>${t.a}</dt><dd>${esc(o.alphaPercent.toLocaleString(lang === "de" ? "de-DE" : "en-GB"))} %</dd>` : ""}
<dt>${t.r}</dt><dd>${esc(o.region)}</dd>
${o.city ? `<dt>${t.c}</dt><dd>${esc(o.city)}</dd>` : ""}
${o.organic ? `<dt>${t.o}</dt><dd>✓</dd>` : ""}
${o.originSeal ? `<dt>${t.s}</dt><dd>✓</dd>` : ""}
${o.validUntil ? `<dt>${t.u}</dt><dd>${esc(new Date(o.validUntil).toLocaleDateString(lang === "de" ? "de-DE" : "en-GB"))}</dd>` : ""}
${showPriceIdea && o.priceIdeaEurPerKg !== undefined ? `<dt>${t.p}</dt><dd>${eur(o.priceIdeaEurPerKg, lang)}</dd>` : ""}
</dl>`;
}

// Estimated market value for buyers, never the grower's price idea
function priceRange(o: HopOffer, lang: "de" | "en") {
	const r = estimateRange(o);
	if (!r) return "";
	const de = lang === "de";
	return `<div class="card"><b>${de ? "Geschätzter Marktwert" : "Estimated market value"}:</b> ${eur(r.lo, lang).replace(/ .*/, "")} – ${eur(r.hi, lang)}
<div class="muted">${de ? "Schätzung aus dem" : "Estimate based on the"} <a href="${esc(PRICE_SOURCE.url)}">${esc(PRICE_SOURCE.label)}</a>${r.assumed ? (de ? ", Sorte nicht im Bericht (Annahme)" : ", variety not in the report (assumption)") : ""}. ${de ? "Zuschläge für Form, Bio und Erntealter sind Annahmen." : "Markups for form, organic and crop age are assumptions."}</div></div>`;
}

export type Award = { farm: string; total: string; commission: string };

export function bidPage(
	o: HopOffer,
	m: BuyerMatch,
	lang: "de" | "en",
	flash?: string,
	closed = false,
	award?: Award,
) {
	const t =
		lang === "de"
			? {
					title: "Gebot abgeben",
					intro: `Ein Pflanzer aus der ${esc(o.region)} bietet Hopfen an. Nennen Sie Ihren Preis, wir leiten ihn weiter.`,
					price: "Ihr Preis in € pro kg",
					qty: "Menge in kg",
					note: "Hinweis (optional, z. B. Abholung, Analyse, Zertifikat)",
					send: m.bidEurPerKg !== undefined ? "Gebot ändern" : "Gebot abgeben",
					current: "Ihr aktuelles Gebot",
				}
			: {
					title: "Place a bid",
					intro: `A grower from ${esc(o.region)}, Germany, is offering hops. Name your price and we will pass it on.`,
					price: "Your price in EUR per kg",
					qty: "Quantity in kg",
					note: "Note (optional, e.g. pickup, analysis, certificate)",
					send: m.bidEurPerKg !== undefined ? "Update bid" : "Send bid",
					current: "Your current bid",
				};
	const current =
		m.bidEurPerKg !== undefined
			? `<div class="card best"><b>${t.current}:</b> ${eur(m.bidEurPerKg, lang)} · ${kg(m.bidQuantityKg ?? o.quantityKg, lang)}</div>`
			: "";
	return page(
		t.title,
		`<h1>${t.title}</h1><p class="muted">${t.intro}</p>
${flash ? `<div class="card best">${esc(flash)}</div>` : ""}
${
	award
		? `<div class="card best"><b>${lang === "de" ? "Kontakt zum Hof" : "Contact the farm"}:</b> ${esc(award.farm)}
<div>${lang === "de" ? "Kaufsumme" : "Purchase total"}: ${esc(award.total)}</div>
<div>${lang === "de" ? "Ihre Provision an hops genommen (5 %)" : "Your commission to hops genommen (5 %)"}: ${esc(award.commission)}</div>
<div class="muted">${lang === "de" ? "Lieferung, Zertifikat und Zahlung klären Sie direkt mit dem Hof. hops genommen vermittelt nur." : "Arrange delivery, certificate and payment directly with the farm. hops genommen only brokers."}</div></div>`
		: ""
}
<div class="card">${offerFacts(o, lang)}</div>${closed ? "" : priceRange(o, lang)}${current}
${
	closed
		? ""
		: `<form method="post" class="card">
<label for="p">${t.price}</label><input id="p" name="bidEurPerKg" inputmode="decimal" required placeholder="3,10">
<label for="q">${t.qty}</label><input id="q" name="bidQuantityKg" inputmode="numeric" value="${esc(m.bidQuantityKg ?? o.quantityKg)}">
<label for="n">${t.note}</label><textarea id="n" name="bidNote" rows="2">${esc(m.bidNote ?? "")}</textarea>
<button>${t.send}</button></form>`
}`,
		lang,
	);
}

export function farmerPage(
	o: HopOffer,
	matches: BuyerMatch[],
	agentPhone: string,
	token: string,
	flash?: string,
) {
	const sold = matches.find((m) => m.status === "accepted");
	const bids = matches
		.filter((m) => m.bidEurPerKg !== undefined && (sold ? m === sold : m.status === "replied"))
		.sort((a, b) => (b.bidEurPerKg ?? 0) - (a.bidEurPerKg ?? 0));
	const asked = matches.filter((m) => m.status !== "matched").length;

	const open = o.status === "neu" || o.status === "angefragt";
	const status = sold
		? `Verkauft an ${sold.buyerName} zu ${eur(sold.bidEurPerKg!)}. ${sold.buyerName} meldet sich zur Abwicklung bei Ihnen. Die Provision von 5 % zahlt der Käufer, Sie zahlen nichts.`
		: o.status === "abgelaufen"
			? "Dieses Angebot ist abgelaufen. Käufer können nicht mehr bieten. Sie können es wieder einstellen."
			: o.status === "zurueckgezogen"
				? "Sie haben dieses Angebot zurückgezogen. Käufer können nicht mehr bieten."
				: o.status === "neu"
					? "Wir suchen passende Abnehmer und melden uns per WhatsApp oder SMS."
					: `${asked} Abnehmer angefragt, ${bids.length} ${bids.length === 1 ? "Gebot" : "Gebote"} bisher. Verkauft wird erst, wenn Sie ein Gebot annehmen.`;

	const list = bids.length
		? bids
				.map(
					(
						m,
						i,
					) => `<div class="card${i === 0 ? " best" : ""}"><div class="bid"><span class="price">${eur(m.bidEurPerKg!)}</span>
<span class="tag">${sold ? "Verkauft" : i === 0 ? "Bestes Gebot" : typeLabel(m.buyerType)}</span></div>
<div>${esc(m.buyerName)} · ${typeLabel(m.buyerType)}</div>
<div class="muted">${kg(m.bidQuantityKg ?? o.quantityKg, "de")}${m.bidNote ? ` · ${esc(m.bidNote)}` : ""}</div>
${sold || !open ? "" : `<a class="btn" href="/p/${esc(token)}/accept?m=${esc(m.id)}">Dieses Gebot annehmen</a>`}</div>`,
				)
				.join("")
		: `<div class="card muted">Noch keine Gebote. Sie bekommen eine Nachricht per WhatsApp oder SMS, sobald eines da ist.</div>`;

	return page(
		"Ihre Gebote",
		`<h1>Ihr Hopfen, Ihre Gebote</h1><p class="muted">${esc(status)}</p>
${flash ? `<div class="card best">${esc(flash)}</div>` : ""}
<div class="card">${offerFacts(o, "de", true)}</div>${list}
${actions(o, token, open)}
<p><a href="/p/${esc(token)}/new">Neues Angebot einstellen</a></p>
<p class="muted">Fragen? Rufen Sie uns an: <a href="tel:${esc(agentPhone.replace(/\s/g, ""))}">${esc(agentPhone)}</a></p>`,
		"de",
	);
}

// Extra step so nobody sells by accident
export function confirmPage(o: HopOffer, m: BuyerMatch, token: string) {
	const qty = kg(m.bidQuantityKg ?? o.quantityKg, "de");
	return page(
		"Gebot annehmen",
		`<h1>Wirklich verkaufen?</h1>
<div class="card best"><div class="bid"><span class="price">${eur(m.bidEurPerKg!)}</span><span class="tag">${typeLabel(m.buyerType)}</span></div>
<div>${esc(m.buyerName)}</div><div class="muted">${qty} ${esc(o.variety)}, Ernte ${esc(o.harvestYear)}</div></div>
<p>Mit dem Klick nehmen Sie dieses Gebot verbindlich an. ${esc(m.buyerName)} bekommt Ihren Namen und Ihre Telefonnummer und meldet sich zur Abwicklung. Alle anderen Bieter bekommen eine Absage.</p>
<form method="post" action="/p/${esc(token)}/accept"><input type="hidden" name="matchId" value="${esc(m.id)}">
<button>Ja, verkaufen</button></form>
<p><a href="/p/${esc(token)}">Zurück zu allen Geboten</a></p>`,
		"de",
	);
}

// Extend, withdraw, relist: plain forms on the grower page
function actions(o: HopOffer, token: string, open: boolean) {
	const form = (action: string, label: string) =>
		`<form method="post" action="/p/${esc(token)}/${action}"><button>${label}</button></form>`;
	if (open)
		return form("extend", "Um 14 Tage verlängern") + form("withdraw", "Angebot zurückziehen");
	if (o.status === "abgelaufen" || o.status === "zurueckgezogen")
		return form("relist", "Wieder einstellen (14 Tage)");
	return "";
}

const FORMS = ["Rohhopfen", "Dolden", "Pellets T90", "Extrakt"];

/** Web form for growers: same fields as the phone agent, goes live right away (no draft) */
export function newOfferPage(
	token: string,
	profile: { name: string; region: string; city?: string },
	error?: string,
	values: Record<string, string> = {},
) {
	const v = (k: string, d = "") => esc(values[k] ?? d);
	const year = new Date().getFullYear();
	return page(
		"Neues Angebot",
		`<h1>Neues Angebot</h1><p class="muted">${esc(profile.name)} · ${esc(profile.city ? `${profile.city} (${profile.region})` : profile.region)}. Das Angebot ist sofort online, wir fragen gleich Abnehmer an.</p>
${error ? `<div class="card best">${esc(error)}</div>` : ""}
<form method="post" action="/p/${esc(token)}/new" class="card">
<label for="v">Sorte</label><input id="v" name="variety" required value="${v("variety")}" placeholder="Perle">
<label for="q">Menge in kg (noch ohne Abnehmer)</label><input id="q" name="quantityKg" inputmode="numeric" required value="${v("quantityKg")}">
<label for="y">Erntejahr</label><input id="y" name="harvestYear" inputmode="numeric" required value="${v("harvestYear", String(year))}">
<label for="f">Form</label><select id="f" name="form">${FORMS.map((f) => `<option${(values.form ?? "Rohhopfen") === f ? " selected" : ""}>${f}</option>`).join("")}</select>
<label for="a">Alphasäure in % (optional)</label><input id="a" name="alphaPercent" inputmode="decimal" value="${v("alphaPercent")}">
<label><input type="checkbox" name="organic" value="ja"${values.organic ? " checked" : ""}> Bio-zertifiziert</label>
<label><input type="checkbox" name="originSeal" value="ja"${values.originSeal ? " checked" : ""}> Herkunftssiegel (z. B. Hallertau g.g.A.)</label>
<label for="d">Gültig für (Tage)</label><input id="d" name="validDays" inputmode="numeric" value="${v("validDays", "14")}">
<label for="p">Preisvorstellung in € pro kg (optional, sehen nur Sie)</label><input id="p" name="priceIdeaEurPerKg" inputmode="decimal" value="${v("priceIdeaEurPerKg")}">
<button>Veröffentlichen</button></form>
<p><a href="/p/${esc(token)}">Zurück</a></p>`,
		"de",
	);
}
