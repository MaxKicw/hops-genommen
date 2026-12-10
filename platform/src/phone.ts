/** Bringt eine Telefonnummer in E.164 (+49...). Deutsche Nummern ohne Vorwahl bekommen +49. */
export function normalizePhone(raw: string, defaultCountryCode = "49"): string | null {
	let d = raw.trim().replace(/[^\d+]/g, "");
	if (d.startsWith("+")) d = "+" + d.slice(1).replace(/\+/g, "");
	else if (d.startsWith("00")) d = "+" + d.slice(2);
	else if (d.startsWith("0")) d = "+" + defaultCountryCode + d.slice(1);
	else d = "+" + d; // WhatsApp liefert Nummern ohne +
	return /^\+\d{8,15}$/.test(d) ? d : null;
}

/** WhatsApp erwartet die Nummer ohne +. */
export const toWaId = (e164: string) => e164.replace(/^\+/, "");
