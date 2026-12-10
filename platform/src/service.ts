// Geschäftslogik, die von API, Telefon-Agent und WhatsApp-Chat gemeinsam genutzt wird.
import type { BuyerMatch, HopOffer, OfferSource } from "../../shared/types.ts";
import {
	getMatch,
	getOffer,
	insertMatch,
	insertOffer,
	setOfferStatus,
	toMatch,
	toOffer,
	updateFarmer,
	updateMatch,
	upsertFarmer,
} from "./db.ts";
import { notify } from "./messenger.ts";
import { formatEur, formatKg } from "./parse.ts";
import { normalizePhone } from "./phone.ts";

export function offerSummary(
	o: Pick<
		HopOffer,
		"variety" | "quantityKg" | "harvestYear" | "form" | "region" | "priceIdeaEurPerKg"
	>,
): string {
	const parts = [o.variety, formatKg(o.quantityKg), `Ernte ${o.harvestYear}`, o.form, o.region];
	if (o.priceIdeaEurPerKg !== undefined)
		parts.push(`Preisidee ${formatEur(o.priceIdeaEurPerKg)}/kg`);
	return parts.join(", ");
}

export type OfferInput = {
	farmerName: string;
	farmerPhone: string;
	region: string;
	variety: string;
	quantityKg: number;
	harvestYear: number;
	form: string;
	priceIdeaEurPerKg?: number;
	source: OfferSource;
	whatsappOptIn?: boolean; // am Telefon zugestimmt, die Bestätigung per WhatsApp zu bekommen
};

export class InputError extends Error {}

export async function createOffer(input: OfferInput): Promise<HopOffer> {
	const phone = normalizePhone(input.farmerPhone);
	if (!phone) throw new InputError("farmerPhone ist keine gültige Telefonnummer");
	const farmer = await upsertFarmer(phone, input.farmerName);
	if (
		input.whatsappOptIn &&
		(farmer.whatsapp_status === "none" || farmer.whatsapp_status === "pending")
	) {
		await updateFarmer(farmer.id, { whatsapp_status: "opted_in" });
	}

	const offer: HopOffer = {
		id: crypto.randomUUID(),
		farmerName: input.farmerName,
		farmerPhone: phone,
		region: input.region,
		variety: input.variety,
		quantityKg: input.quantityKg,
		harvestYear: input.harvestYear,
		form: input.form,
		priceIdeaEurPerKg: input.priceIdeaEurPerKg,
		createdAt: new Date().toISOString(),
		source: input.source,
		farmerId: farmer.id,
		status: "open",
	};
	await insertOffer(offer);

	const summary = offerSummary(offer);
	const body =
		input.source === "phone"
			? `Grüß Gott ${offer.farmerName}, danke für Ihren Anruf bei Hops genommen! Ihr Angebot: ${summary}. Wir suchen jetzt passende Brauereien und melden uns hier. Antworten Sie mit STATUS für den Stand oder STOP, wenn Sie keine Nachrichten mehr möchten.`
			: input.source === "whatsapp"
				? `Passt, Ihr Angebot ist eingestellt: ${summary}. Wir suchen jetzt passende Brauereien und melden uns hier.`
				: `Ihr Angebot bei Hops genommen ist eingegangen: ${summary}. Wir suchen jetzt passende Brauereien und melden uns hier.`;
	await notify(farmer.id, "offer_created", body, { offerId: offer.id });
	return offer;
}

export type MatchInput = Omit<
	BuyerMatch,
	"id" | "offerId" | "status" | "createdAt" | "updatedAt"
> & { status?: BuyerMatch["status"] };

export async function addMatches(
	offerId: string,
	items: MatchInput[],
): Promise<BuyerMatch[] | null> {
	const offer = await getOffer(offerId);
	if (!offer) return null;
	const created = [];
	for (const m of items) {
		if (
			!m.buyerName ||
			!m.country ||
			!m.reason ||
			(m.channel !== "email" && m.channel !== "marketplace")
		)
			throw new InputError(
				"jeder Match braucht buyerName, country, reason und channel (email | marketplace)",
			);
		created.push(await insertMatch({ ...m, offerId, status: m.status ?? "matched" }));
	}
	if (created.length) {
		const names = created.map((m) => `${m.buyer_name} (${m.country})`).join(", ");
		const n = created.length;
		await notify(
			offer.farmer_id,
			"matches_found",
			`Für Ihr Angebot ${offer.variety} (${formatKg(offer.quantity_kg)}) haben wir ${n === 1 ? "eine passende Brauerei" : `${n} passende Brauereien`} gefunden: ${names}. Wir schreiben sie jetzt an.`,
			{ offerId },
		);
	}
	return created.map(toMatch);
}

const STATUSES: BuyerMatch["status"][] = ["matched", "contacted", "replied", "declined"];

export async function changeMatch(
	id: number,
	patch: { status?: string; contact?: string },
): Promise<boolean> {
	const match = await getMatch(id);
	if (!match) return false;
	if (patch.status !== undefined && !STATUSES.includes(patch.status as BuyerMatch["status"]))
		throw new InputError(`status muss einer von ${STATUSES.join(", ")} sein`);
	const status = patch.status as BuyerMatch["status"] | undefined;
	await updateMatch(id, { status, contact: patch.contact });
	if (!status || status === match.status) return true;

	const offer = await getOffer(match.offer_id);
	if (!offer) return true;
	const buyer = `${match.buyer_name} (${match.country})`;
	const refs = { offerId: offer.id, matchId: id };
	if (status === "contacted")
		await notify(
			offer.farmer_id,
			"match_contacted",
			`Wir haben ${buyer} wegen Ihrer ${offer.variety} angeschrieben.`,
			refs,
		);
	else if (status === "replied")
		await notify(
			offer.farmer_id,
			"match_replied",
			`${buyer} hat auf Ihr Angebot ${offer.variety} geantwortet! Sollen wir Sie zurückrufen?`,
			{
				...refs,
				buttons: [
					{ id: `callback:${id}`, title: "Rückruf bitte" },
					{ id: "status", title: "Status" },
				],
			},
		);
	else if (status === "declined")
		await notify(
			offer.farmer_id,
			"match_declined",
			`${buyer} hat für Ihre ${offer.variety} diesmal abgesagt. Wir suchen weiter.`,
			refs,
		);
	return true;
}

export async function withdrawOffer(offerId: string): Promise<HopOffer | null> {
	const offer = await getOffer(offerId);
	if (!offer) return null;
	await setOfferStatus(offerId, "withdrawn");
	const o = toOffer({ ...offer, status: "withdrawn" });
	await notify(
		offer.farmer_id,
		"offer_withdrawn",
		`Ihr Angebot ist zurückgezogen: ${offerSummary(o)}.`,
		{ offerId },
	);
	return o;
}
