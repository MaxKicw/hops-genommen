export type HopOffer = {
	id: string;
	farmerName: string;
	farmerPhone: string;
	region: "Hallertau" | "Spalt" | "Hersbruck" | "Tettnang" | "Elbe-Saale" | string;
	variety: string; // e.g. "Perle", "Hallertauer Tradition", "Mandarina Bavaria"
	quantityKg: number;
	harvestYear: number; // a future year makes it a contract request
	form: "Rohhopfen" | "Pellets T90" | "Extrakt" | string; // optional on input, default "Rohhopfen"
	alphaPercent?: number; // alpha acid in %, if the grower knows it
	priceIdeaEurPerKg?: number;
	// Input only, optional (default true): false = the quantity is under contract, no offer is created
	uncontracted?: boolean;
	status?: "neu" | "angefragt" | "verkauft"; // set by the server
	createdAt: string; // ISO
};

// Buyer in our registry
export type BuyerType = "haendler" | "genossenschaft" | "marktplatz" | "brauerei";

export type Buyer = {
	id: string;
	name: string;
	type: BuyerType;
	email?: string; // no email, no request
	phone?: string;
	city?: string;
	country: string;
	lat?: number;
	lon?: number;
	priority: 1 | 2 | 3; // 1 = A buyer, asked first
	varieties: string[]; // varieties they buy; empty = all
	notes?: string;
	source: "kartei" | "openbrewerydb";
	externalId?: string; // e.g. Open Brewery DB ID
	active: boolean; // false = block list, never asked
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
	reason: string; // why this buyer was picked (rule or AI)
	// matched = selected, contacted = request sent, replied = bid placed, accepted = won, declined = lost
	status: "matched" | "contacted" | "replied" | "accepted" | "declined";
	bidEurPerKg?: number;
	bidQuantityKg?: number;
	bidNote?: string;
	bidAt?: string;
};

// Every SMS and email lands here, also in dry run without API key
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
