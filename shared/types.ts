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
};

export type BuyerMatch = {
	offerId: string;
	buyerName: string;
	country: string;
	channel: "email" | "marketplace";
	contact?: string;
	reason: string; // KI-Begründung für das Matching
	status: "matched" | "contacted" | "replied" | "declined";
};

export interface Connector {
	name: string;
	findBuyers(offer: HopOffer): Promise<BuyerMatch[]>;
	publish?(offer: HopOffer): Promise<{ listingUrl?: string }>;
	contact?(match: BuyerMatch, offer: HopOffer): Promise<BuyerMatch>;
}
