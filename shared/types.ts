export type OfferSource = "phone" | "whatsapp" | "web" | "api";

// neu/angefragt = open for bids. abgelaufen = valid_until passed, zurueckgezogen = withdrawn by the grower
export type OfferStatus = "neu" | "angefragt" | "verkauft" | "abgelaufen" | "zurueckgezogen";

export type HopOffer = {
	id: string;
	farmerName: string;
	farmerPhone: string;
	region: "Hallertau" | "Spalt" | "Hersbruck" | "Tettnang" | "Elbe-Saale" | string;
	city?: string; // town of the farm, shown to buyers with the region
	variety: string; // e.g. "Perle", "Hallertauer Tradition", "Mandarina Bavaria"
	quantityKg: number;
	harvestYear: number;
	form: "Rohhopfen" | "Pellets T90" | "Extrakt" | string; // optional on input, default "Rohhopfen"
	alphaPercent?: number; // alpha acid in %, if the grower knows it
	organic?: boolean; // undefined = not stated
	originSeal?: boolean; // e.g. Hallertau g.g.A.; undefined = not stated
	priceIdeaEurPerKg?: number;
	// Input only, optional (default true): false = the quantity is under contract, no offer is created
	uncontracted?: boolean;
	status?: OfferStatus; // set by the server
	validUntil?: string; // ISO; input: validDays (default 14)
	source?: OfferSource; // where the offer came from
	farmerId?: string;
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
	source: "kartei" | "openbrewerydb" | "web";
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

// Every SMS, email and WhatsApp to a grower or buyer lands here, also in dry run without API key
export type OutboxMessage = {
	id: number;
	offerId?: string;
	channel: "sms" | "email" | "whatsapp" | "call";
	to: string;
	subject?: string;
	body: string;
	status: "sent" | "dry-run" | "failed";
	error?: string;
	createdAt: string;
};

// A grower: one per phone number, shared by call and WhatsApp
export type WhatsAppStatus = "none" | "pending" | "opted_in" | "connected" | "stopped";

export type Farmer = {
	id: string;
	name?: string;
	city?: string; // town of the farm, the web form takes it from here
	phone: string; // E.164
	whatsappStatus: WhatsAppStatus;
	lastInboundAt?: string;
	createdAt: string;
};

// Everything that happens, for the dashboard and as the notification log
export type PlatformEvent = {
	id: number;
	type: string; // offer_created, bid_received, offer_sold, accept_requested, callback_requested, whatsapp_connected, ...
	farmerId?: string;
	offerId?: string;
	matchId?: number;
	message?: string;
	delivery: "none" | "whatsapp" | "sms" | "dry_run" | "skipped" | "failed";
	createdAt: string;
};

export interface Connector {
	name: string;
	findBuyers(offer: HopOffer): Promise<BuyerMatch[]>;
	publish?(offer: HopOffer): Promise<{ listingUrl?: string }>;
	contact?(match: BuyerMatch, offer: HopOffer): Promise<BuyerMatch>;
}
