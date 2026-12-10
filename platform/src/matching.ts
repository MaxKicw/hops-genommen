import type { Buyer, HopOffer } from "../../shared/types.ts";

// Grobe Mittelpunkte der deutschen Anbaugebiete, für Entfernungen und die Brauereisuche im Umkreis
export const REGION_COORDS: Record<string, [lat: number, lon: number]> = {
	Hallertau: [48.63, 11.78],
	Spalt: [49.17, 10.93],
	Hersbruck: [49.51, 11.43],
	Tettnang: [47.67, 9.59],
	"Elbe-Saale": [51.5, 11.9],
};

export const regionCoords = (region: string): [number, number] =>
	REGION_COORDS[region] ?? REGION_COORDS.Hallertau;

export function distanceKm([lat1, lon1]: [number, number], [lat2, lon2]: [number, number]): number {
	const rad = Math.PI / 180;
	const dLat = (lat2 - lat1) * rad;
	const dLon = (lon2 - lon1) * rad;
	const a =
		Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
	return 6371 * 2 * Math.asin(Math.sqrt(a));
}

const TYPE_LABEL: Record<Buyer["type"], string> = {
	haendler: "Händler",
	genossenschaft: "Genossenschaft",
	marktplatz: "Marktplatz",
	brauerei: "Brauerei",
};

export const typeLabel = (t: Buyer["type"] | undefined) => (t ? TYPE_LABEL[t] : "Abnehmer");

const PRIORITY_LABEL = { 1: "A-Kunde", 2: "B-Kunde", 3: "C-Kunde" } as const;

export type RankedBuyer = { buyer: Buyer; reason: string; distanceKm?: number };

/**
 * Wählt Abnehmer aus der Kartei aus. Regeln, bewusst einfach:
 * 1. nur aktive Abnehmer, die die Sorte kaufen (leere Sortenliste = alle Sorten)
 * 2. Priorität zuerst (A vor B vor C)
 * 3. bei gleicher Priorität: wer die Sorte ausdrücklich führt, dann die kürzere Entfernung
 * Gemini kann später die Begründung schreiben oder die Reihenfolge verfeinern.
 */
export function rankBuyers(offer: HopOffer, buyers: Buyer[], limit = 5): RankedBuyer[] {
	const variety = offer.variety.trim().toLowerCase();
	const origin = regionCoords(offer.region);

	return buyers
		.filter((b) => b.active)
		.map((b) => {
			const explicit = b.varieties.some((v) => v.toLowerCase() === variety);
			const fits = explicit || b.varieties.length === 0;
			const km =
				b.lat !== undefined && b.lon !== undefined ? distanceKm(origin, [b.lat, b.lon]) : undefined;
			return { b, explicit, fits, km };
		})
		.filter((x) => x.fits)
		.sort(
			(x, y) =>
				x.b.priority - y.b.priority ||
				Number(y.explicit) - Number(x.explicit) ||
				(x.km ?? Infinity) - (y.km ?? Infinity),
		)
		.slice(0, limit)
		.map(({ b, explicit, km }) => ({
			buyer: b,
			distanceKm: km,
			reason: [
				PRIORITY_LABEL[b.priority],
				typeLabel(b.type),
				explicit ? `kauft ${offer.variety}` : "kauft alle Sorten",
				km !== undefined ? `${Math.round(km)} km entfernt` : undefined,
			]
				.filter(Boolean)
				.join(" · "),
		}));
}

// Liegt das Erntejahr in der Zukunft, fragen wir einen Vertrag an, kein Spotgeschäft
export const isContractRequest = (offer: HopOffer, now = new Date()) =>
	offer.harvestYear > now.getFullYear();
