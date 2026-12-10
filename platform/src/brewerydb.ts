import type { Buyer } from "../../shared/types.ts";

// Open Brewery DB: öffentlich, kostenlos, ohne Key. Deutschland ist mit rund 1.400 Brauereien drin,
// davon knapp 600 in Bayern. E-Mail-Adressen gibt es dort nicht, nur Telefon und Website.

const API = "https://api.openbrewerydb.org/v1/breweries";

type ObdbBrewery = {
	id: string;
	name: string;
	brewery_type: string;
	city: string | null;
	country: string | null;
	latitude: number | string | null;
	longitude: number | string | null;
	phone: string | null;
	website_url: string | null;
};

const num = (v: number | string | null) => (v === null || v === "" ? undefined : Number(v));

export type NearbyBrewery = {
	openBreweryId: string;
	name: string;
	breweryType: string;
	city?: string;
	country: string;
	lat?: number;
	lon?: number;
	phone?: string;
	website?: string;
};

const toNearby = (b: ObdbBrewery): NearbyBrewery => ({
	openBreweryId: b.id,
	name: b.name,
	breweryType: b.brewery_type,
	city: b.city ?? undefined,
	country: b.country ?? "Germany",
	lat: num(b.latitude),
	lon: num(b.longitude),
	phone: b.phone ?? undefined,
	website: b.website_url ?? undefined,
});

/** Brauereien nach Entfernung zu einem Punkt, geschlossene Betriebe ausgefiltert */
export async function breweriesNear(
	[lat, lon]: [number, number],
	limit = 20,
): Promise<NearbyBrewery[]> {
	const res = await fetch(`${API}?by_dist=${lat},${lon}&per_page=${Math.min(limit + 10, 50)}`);
	if (!res.ok) throw new Error(`Open Brewery DB ${res.status}`);
	const list = (await res.json()) as ObdbBrewery[];
	return list
		.filter((b) => b.brewery_type !== "closed")
		.slice(0, limit)
		.map(toNearby);
}

export async function breweryById(id: string): Promise<NearbyBrewery | undefined> {
	const res = await fetch(`${API}/${encodeURIComponent(id)}`);
	if (res.status === 404) return undefined;
	if (!res.ok) throw new Error(`Open Brewery DB ${res.status}`);
	return toNearby((await res.json()) as ObdbBrewery);
}

/** Vorbelegung für die Kartei: Brauereien starten als C-Kunde, bis jemand eine E-Mail einträgt */
export const breweryAsBuyer = (b: NearbyBrewery): Omit<Buyer, "id" | "createdAt"> => ({
	name: b.name,
	type: "brauerei",
	phone: b.phone,
	city: b.city,
	country: b.country,
	lat: b.lat,
	lon: b.lon,
	priority: 3,
	varieties: [],
	notes: b.website,
	source: "openbrewerydb",
	externalId: b.openBreweryId,
	active: true,
});
