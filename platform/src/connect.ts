// Anmeldeseite: Landwirt verbindet seine eigene WhatsApp-Nummer mit der Plattform.
// Bewusst ohne Styling, nur Grundgerüst.
import { getFarmerByPhone, updateFarmer, upsertFarmer } from "./db.ts";
import { env } from "./env.ts";
import { normalizePhone } from "./phone.ts";

const page = (body: string) =>
	new Response(
		`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Hops genommen – WhatsApp verbinden</title></head><body>${body}</body></html>`,
		{
			headers: { "content-type": "text/html; charset=utf-8" },
		},
	);

const esc = (s: string) =>
	s.replace(
		/[&<>"']/g,
		(c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
	);

export function connectForm(error?: string): Response {
	return page(`
<h1>WhatsApp mit Hops genommen verbinden</h1>
<p>Tragen Sie Ihren Namen und Ihre Handynummer ein. Danach schicken Sie uns eine kurze WhatsApp-Nachricht, und Ihr WhatsApp ist verbunden.</p>
${error ? `<p>${esc(error)}</p>` : ""}
<form method="post" action="/connect">
<p><label>Name oder Betrieb<br><input name="name" required maxlength="80"></label></p>
<p><label>Handynummer (WhatsApp)<br><input name="phone" required placeholder="+49 151 …"></label></p>
<p><button type="submit">Weiter</button></p>
</form>`);
}

function newCode(): string {
	const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
	const bytes = crypto.getRandomValues(new Uint8Array(6));
	return [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
}

const field = (form: FormData, key: string) => {
	const v = form.get(key);
	return typeof v === "string" ? v : "";
};

export async function connectSubmit(req: Request): Promise<Response> {
	const form = await req.formData();
	const name = field(form, "name").trim().slice(0, 80);
	const phone = normalizePhone(field(form, "phone"));
	if (!name || !phone) return connectForm("Bitte Name und eine gültige Handynummer angeben.");

	const farmer = (await getFarmerByPhone(phone)) ?? (await upsertFarmer(phone, name));
	const code = newCode();
	await updateFarmer(farmer.id, {
		connect_code: code,
		name: farmer.name ?? name,
		whatsapp_status: farmer.whatsapp_status === "connected" ? "connected" : "pending",
	});

	const text = `HOPPS ${code}`;
	const number = env.WA_BUSINESS_NUMBER.replace(/\D/g, "");
	const link = number ? `https://wa.me/${number}?text=${encodeURIComponent(text)}` : "";
	return page(`
<h1>Fast geschafft, ${esc(farmer.name ?? name)}</h1>
<p>Schicken Sie jetzt von ${esc(phone)} diese Nachricht per WhatsApp an uns:</p>
<p><strong>${text}</strong></p>
${link ? `<p><a href="${link}">WhatsApp öffnen und Nachricht senden</a></p><p>Unsere WhatsApp-Nummer: +${number}</p>` : "<p>Die WhatsApp-Nummer der Plattform ist noch nicht eingerichtet.</p>"}
<p>Danach bekommen Sie alle Neuigkeiten zu Ihren Angeboten per WhatsApp und können neue Angebote direkt im Chat einstellen.</p>`);
}
