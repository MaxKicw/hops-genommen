export type HopOffer = {
	id: string;
	farmerName: string;
	farmerPhone: string;
	region: "Hallertau" | "Spalt" | "Hersbruck" | "Tettnang" | "Elbe-Saale" | string;
	variety: string; // z. B. "Perle", "Hallertauer Tradition", "Mandarina Bavaria"
	quantityKg: number;
	harvestYear: number; // liegt das Jahr in der Zukunft, ist es eine Vertragsanfrage
	form: "Dolden" | "Pellets T90" | "Extrakt" | string;
	priceIdeaEurPerKg?: number;
	status?: "neu" | "angefragt" | "verkauft"; // setzt der Server
	createdAt: string; // ISO
};

// Abnehmer in unserer Kundenkartei
export type BuyerType = "haendler" | "genossenschaft" | "marktplatz" | "brauerei";

export type Buyer = {
	id: string;
	name: string;
	type: BuyerType;
	email?: string; // ohne E-Mail wird der Abnehmer nicht angeschrieben
	phone?: string;
	city?: string;
	country: string;
	lat?: number;
	lon?: number;
	priority: 1 | 2 | 3; // 1 = A-Kunde, wird zuerst angefragt
	varieties: string[]; // Sorten, die er kauft; leer = alle
	notes?: string;
	source: "kartei" | "openbrewerydb";
	externalId?: string; // z. B. ID aus der Open Brewery DB
	active: boolean; // false = Sperrliste, wird nie angefragt
	createdAt: string;
};

export type BuyerMatch = {
	id?: string;
	offerId: string;
	buyerId?: string;
	buyerName: string;
	buyerType?: BuyerType;
	country: string;
	channel: "email" | "marketplace";
	contact?: string;
	reason: string; // Begründung für die Auswahl (Regel oder KI)
	// matched = vorgeschlagen, contacted = angefragt, replied = Gebot da, accepted = Zuschlag, declined = abgesagt
	status: "matched" | "contacted" | "replied" | "accepted" | "declined";
	bidEurPerKg?: number;
	bidQuantityKg?: number;
	bidNote?: string;
	bidAt?: string;
};

// Jede SMS und Mail landet hier, auch im Trockenlauf ohne API-Key
export type OutboxMessage = {
	id: number;
	offerId?: string;
	channel: "sms" | "email";
	to: string;
	subject?: string;
	body: string;
	status: "sent" | "dry-run" | "failed";
	error?: string;
	createdAt: string;
};

export interface Connector {
	name: string;
	findBuyers(offer: HopOffer): Promise<BuyerMatch[]>;
	publish?(offer: HopOffer): Promise<{ listingUrl?: string }>;
	contact?(match: BuyerMatch, offer: HopOffer): Promise<BuyerMatch>;
}
