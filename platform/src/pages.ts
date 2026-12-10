import type { BuyerMatch, HopOffer } from "../../shared/types.ts";
import { isContractRequest, typeLabel } from "./matching.ts";

// Zwei schlichte Seiten ohne Login, fürs Handy gebaut:
// /b/:token  Gebotsseite für den Abnehmer (Link aus der Mail)
// /p/:token  Pflanzer-Ansicht mit allen Geboten (Link aus der SMS)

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
<style>
body{font:18px/1.45 system-ui,sans-serif;margin:0;padding:20px;max-width:560px;margin-inline:auto;color:#1d2a1b;background:#f6f8f2}
h1{font-size:24px;margin:0 0 4px}.muted{color:#5b6757}.card{background:#fff;border-radius:12px;padding:16px;margin:14px 0;box-shadow:0 1px 3px #0001}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:0}dt{color:#5b6757}dd{margin:0;font-weight:600}
label{display:block;margin:12px 0 4px;font-weight:600}input,textarea{width:100%;box-sizing:border-box;font:inherit;padding:10px;border:1px solid #b9c4b2;border-radius:8px}
button{margin-top:16px;width:100%;padding:14px;font:inherit;font-weight:700;color:#fff;background:#3d7a2a;border:0;border-radius:10px}
.bid{display:flex;justify-content:space-between;gap:12px;align-items:baseline}.price{font-size:22px;font-weight:700}.best{border:2px solid #3d7a2a}
.tag{display:inline-block;background:#e4eedc;border-radius:6px;padding:1px 8px;font-size:15px}
</style></head><body>${body}</body></html>`;

// Die Preisidee des Pflanzers sehen Abnehmer nicht, sonst bieten alle genau diesen Preis
function offerFacts(o: HopOffer, lang: "de" | "en", showPriceIdea = false) {
	const t =
		lang === "de"
			? { v: "Sorte", q: "Menge", y: "Ernte", f: "Form", r: "Region", p: "Preisidee" }
			: { v: "Variety", q: "Quantity", y: "Crop year", f: "Form", r: "Region", p: "Price idea" };
	return `<dl>
<dt>${t.v}</dt><dd>${esc(o.variety)}</dd>
<dt>${t.q}</dt><dd>${kg(o.quantityKg, lang)}</dd>
<dt>${t.y}</dt><dd>${esc(o.harvestYear)}${isContractRequest(o) ? (lang === "de" ? " (Vertragsanfrage)" : " (forward contract)") : ""}</dd>
<dt>${t.f}</dt><dd>${esc(o.form)}</dd>
<dt>${t.r}</dt><dd>${esc(o.region)}</dd>
${showPriceIdea && o.priceIdeaEurPerKg !== undefined ? `<dt>${t.p}</dt><dd>${eur(o.priceIdeaEurPerKg, lang)}</dd>` : ""}
</dl>`;
}

export function bidPage(o: HopOffer, m: BuyerMatch, lang: "de" | "en", flash?: string) {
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
<div class="card">${offerFacts(o, lang)}</div>${current}
<form method="post" class="card">
<label for="p">${t.price}</label><input id="p" name="bidEurPerKg" inputmode="decimal" required placeholder="3,10">
<label for="q">${t.qty}</label><input id="q" name="bidQuantityKg" inputmode="numeric" value="${esc(m.bidQuantityKg ?? o.quantityKg)}">
<label for="n">${t.note}</label><textarea id="n" name="bidNote" rows="2">${esc(m.bidNote ?? "")}</textarea>
<button>${t.send}</button></form>`,
		lang,
	);
}

export function farmerPage(o: HopOffer, matches: BuyerMatch[], agentPhone: string) {
	const bids = matches
		.filter((m) => m.bidEurPerKg !== undefined)
		.sort((a, b) => (b.bidEurPerKg ?? 0) - (a.bidEurPerKg ?? 0));
	const asked = matches.filter((m) => m.status !== "matched").length;

	const status =
		o.status === "neu"
			? "Wir prüfen Ihr Angebot und fragen gleich passende Abnehmer an."
			: `${asked} Abnehmer angefragt, ${bids.length} ${bids.length === 1 ? "Gebot" : "Gebote"} bisher.`;

	const list = bids.length
		? bids
				.map(
					(
						m,
						i,
					) => `<div class="card${i === 0 ? " best" : ""}"><div class="bid"><span class="price">${eur(m.bidEurPerKg!)}</span>
<span class="tag">${i === 0 ? "Bestes Gebot" : typeLabel(m.buyerType)}</span></div>
<div>${esc(m.buyerName)} · ${typeLabel(m.buyerType)}</div>
<div class="muted">${kg(m.bidQuantityKg ?? o.quantityKg, "de")}${m.bidNote ? ` · ${esc(m.bidNote)}` : ""}</div></div>`,
				)
				.join("")
		: `<div class="card muted">Noch keine Gebote. Sie bekommen eine SMS, sobald eines da ist.</div>`;

	return page(
		"Ihre Gebote",
		`<h1>Ihr Hopfen, Ihre Gebote</h1><p class="muted">${esc(status)}</p>
<div class="card">${offerFacts(o, "de", true)}</div>${list}
<p class="muted">Gebot annehmen oder Fragen? Rufen Sie uns an: <a href="tel:${esc(agentPhone.replace(/\s/g, ""))}">${esc(agentPhone)}</a></p>`,
		"de",
	);
}
