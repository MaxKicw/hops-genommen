import type { HopOffer } from "../../shared/types.ts";

// Estimated price range shown to buyers instead of the grower's price idea (docs/HANDOVER-agent-backend.md 3.7).
// Same logic as the clickable prototype. Update BASE_PRICES when a new market report appears.

export const PRICE_SOURCE = {
	label:
		"Hopfenmarktbericht Nr. 3, Verband Deutscher Hopfenpflanzer, 9.10.2025 (Freihopfen, €/kg Rohhopfen)",
	url: "https://www.deutscher-hopfen.de/wp-content/uploads/2025/10/2025_10_09_Nr-03_HMB.pdf",
};

/** The latest harvested crop: hops are picked in September */
export const currentCrop = (now = new Date()) =>
	now.getUTCMonth() >= 8 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;

type Base =
	| { kind: "range"; lo: number; hi: number } // low–high from the report
	| { kind: "single"; eur: number } // one value from the report, ±10 %
	| { kind: "alpha"; eurPerKgAlpha: number } // priced per kg alpha acid, needs alphaPercent
	| { kind: "assumed"; eur: number }; // not in the report, our assumption, ±10 %

export const BASE_PRICES: Record<string, Base> = {
	Perle: { kind: "range", lo: 1, hi: 3 },
	"Hallertauer Tradition": { kind: "range", lo: 2, hi: 3 },
	"Hersbrucker Spät": { kind: "single", eur: 8 },
	Tettnanger: { kind: "range", lo: 14, hi: 15 },
	"Hallertauer Mittelfrüh": { kind: "single", eur: 10 },
	"Spalter Select": { kind: "single", eur: 8 },
	Saphir: { kind: "single", eur: 8 },
	Herkules: { kind: "alpha", eurPerKgAlpha: 25 },
	"Hallertauer Magnum": { kind: "alpha", eurPerKgAlpha: 25 },
	Polaris: { kind: "alpha", eurPerKgAlpha: 25 },
	Spalter: { kind: "assumed", eur: 10 },
	"Mandarina Bavaria": { kind: "assumed", eur: 6.5 },
};
const FALLBACK: Base = { kind: "assumed", eur: 5 };

// Assumptions, to be checked with a trader
const FORM_MARKUP: Record<string, number> = { "Pellets T90": 0.15, Extrakt: 0.4 };
const ORGANIC_MARKUP = 0.3;
const AGE_DISCOUNT_PER_YEAR = 0.2;

export type PriceRange = { lo: number; hi: number; assumed: boolean };

const findBase = (variety: string): Base => {
	const v = variety.trim().toLowerCase();
	const key = Object.keys(BASE_PRICES).find((k) => k.toLowerCase() === v);
	return key ? BASE_PRICES[key]! : FALLBACK;
};

/** undefined when it can't be estimated (alpha-priced variety without alpha value) */
export function estimateRange(
	o: Pick<HopOffer, "variety" | "form" | "alphaPercent" | "organic" | "harvestYear">,
	now = new Date(),
): PriceRange | undefined {
	const b = findBase(o.variety);
	let lo: number;
	let hi: number;
	if (b.kind === "range") [lo, hi] = [b.lo, b.hi];
	else if (b.kind === "alpha") {
		if (o.alphaPercent === undefined) return undefined;
		const base = (b.eurPerKgAlpha * o.alphaPercent) / 100;
		[lo, hi] = [base * 0.9, base * 1.1];
	} else [lo, hi] = [b.eur * 0.9, b.eur * 1.1];

	let factor = 1 + (FORM_MARKUP[o.form] ?? 0);
	if (o.organic) factor *= 1 + ORGANIC_MARKUP;
	const age = currentCrop(now) - o.harvestYear;
	if (age > 0) factor *= Math.max(0.1, 1 - AGE_DISCOUNT_PER_YEAR * age);

	const r = (x: number) => Math.round(x * factor * 10) / 10;
	return { lo: r(lo), hi: r(hi), assumed: b.kind === "assumed" };
}
