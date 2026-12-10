export type OfferSource = "phone" | "whatsapp" | "api";

export type HopOffer = {
	id: string;
	farmerName: string;
	farmerPhone: string;
	region: "Hallertau" | "Spalt" | "Hersbruck" | "Tettnang" | "Elbe-Saale" | string;
	variety: string; // z. B. "Perle", "Hallertauer Tradition", "Mandarina Bavaria"
	quantityKg: number;
	harvestYear: number;
	form: "Dolden" | "Pellets T90" | "Extrakt" | string;
	priceIdeaEurPerKg?: number;
	createdAt: string; // ISO
	source?: OfferSource;
	farmerId?: string;
	status?: "open" | "withdrawn";
};

export type BuyerMatch = {
	id?: number; // vergibt die Datenbank
	offerId: string;
	buyerName: string;
	country: string;
	channel: "email" | "marketplace";
	contact?: string;
	reason: string; // KI-Begründung für das Matching
	status: "matched" | "contacted" | "replied" | "declined";
	createdAt?: string;
	updatedAt?: string;
};

export type WhatsAppStatus = "none" | "pending" | "opted_in" | "connected" | "stopped";

export type Farmer = {
	id: string;
	name?: string;
	phone: string; // E.164
	whatsappStatus: WhatsAppStatus;
	lastInboundAt?: string;
	createdAt: string;
};

export type PlatformEvent = {
	id: number;
	type: string; // offer_created, matches_found, match_contacted, match_replied, match_declined, offer_withdrawn, callback_requested, whatsapp_connected, ...
	farmerId?: string;
	offerId?: string;
	matchId?: number;
	message?: string;
	delivery: "none" | "whatsapp" | "dry_run" | "skipped" | "failed";
	createdAt: string;
};

export interface Connector {
	name: string;
	findBuyers(offer: HopOffer): Promise<BuyerMatch[]>;
	publish?(offer: HopOffer): Promise<{ listingUrl?: string }>;
	contact?(match: BuyerMatch, offer: HopOffer): Promise<BuyerMatch>;
}
