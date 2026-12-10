// Versteht die Antworten der Landwirte im WhatsApp-Chat.

const KNOWN_VARIETIES = [
	"Hallertauer Mittelfrüh",
	"Hallertauer Tradition",
	"Hallertauer Magnum",
	"Hallertau Blanc",
	"Mandarina Bavaria",
	"Spalter Select",
	"Northern Brewer",
	"Huell Melon",
	"Perle",
	"Herkules",
	"Magnum",
	"Tettnanger",
	"Saphir",
	"Polaris",
	"Opal",
	"Smaragd",
	"Callista",
	"Ariana",
	"Taurus",
	"Diamant",
	"Hersbrucker",
];

const KNOWN_REGIONS = ["Hallertau", "Spalt", "Hersbruck", "Tettnang", "Elbe-Saale"];

export function findVariety(text: string): string | null {
	const t = text.toLowerCase();
	return KNOWN_VARIETIES.find((v) => t.includes(v.toLowerCase())) ?? null;
}

export function findRegion(text: string): string | null {
	const t = text.toLowerCase();
	return KNOWN_REGIONS.find((r) => t.includes(r.toLowerCase())) ?? null;
}

export function cleanName(text: string): string | null {
	const t = text.trim().replace(/\s+/g, " ");
	if (t.length < 2 || t.length > 80) return null;
	return t.charAt(0).toUpperCase() + t.slice(1);
}

/** "2 t", "2,5 Tonnen", "1.500 kg", "4 Zentner", "2000" -> Kilo */
export function parseQuantityKg(text: string): number | null {
	const t = text
		.toLowerCase()
		.replace(/(\d)\.(\d{3})(?!\d)/g, "$1$2") // 1.500 -> 1500
		.replace(/\s+/g, " ");
	const m = t.match(
		/(\d+(?:,\d+|\.\d+)?)\s*(tonnen|tonne|to|t|kilogramm|kilo|kg|zentner|ztr)?(?![a-zäöü])/,
	);
	if (!m) return null;
	const n = Number(m[1].replace(",", "."));
	if (!Number.isFinite(n) || n <= 0) return null;
	const unit = m[2] ?? "";
	if (unit.startsWith("t")) return Math.round(n * 1000);
	if (unit.startsWith("z")) return Math.round(n * 50);
	return Math.round(n);
}

export function parseHarvestYear(text: string, now = new Date()): number | null {
	const t = text.toLowerCase();
	const y = now.getUTCFullYear();
	if (/\b(heuer|dieses jahr|diesjährig|aktuell)/.test(t)) return y;
	if (/\b(letztes jahr|vorjahr|letztjährig)/.test(t)) return y - 1;
	const m = t.match(/\b(20\d{2})\b/);
	if (!m) return null;
	const n = Number(m[1]);
	return n >= 2000 && n <= y + 1 ? n : null;
}

export function parseForm(text: string): string | null {
	const t = text.toLowerCase();
	if (t.includes("dolde")) return "Dolden";
	if (t.includes("pellet") || /t\s?90/.test(t)) return "Pellets T90";
	if (t.includes("extrakt")) return "Extrakt";
	return null;
}

/** Preisvorstellung in €/kg. { skip: true } wenn der Landwirt keine hat. */
export function parsePrice(text: string): { value?: number; skip?: boolean } | null {
	const t = text.toLowerCase().trim();
	if (/^(keine|kein|nein|-|egal|weiß nicht|weiss nicht|offen|k\.?\s?a\.?)\b/.test(t) || t === "-")
		return { skip: true };
	const m = t.match(/(\d+(?:[.,]\d{1,2})?)/);
	if (!m) return null;
	const n = Number(m[1].replace(",", "."));
	return Number.isFinite(n) && n > 0 && n < 1000 ? { value: n } : null;
}

export function formatKg(kg: number): string {
	return kg.toLocaleString("de-DE") + " kg";
}

export function formatEur(n: number): string {
	return n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}
