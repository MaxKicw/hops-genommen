# Telnyx-Setup (Telefon-Team)

## Stand (10.12.2026)
- **Nummer:** +49 89 41629441 (Telnyx-ID `3099618097183589706`)
- **Zugeordnet an:** TeXML-App `3111779911665190490` des AI Assistants
- **Assistant:** `hopps-hopfenmakler` (`assistant-36eb4dae-f256-433c-bfe9-5b6822ad47c0`), Modell Kimi-K2.6, Stimme Viktoria (de-DE)
- **Transcription:** `deepgram/flux`, Sprache Deutsch, Keyterm Boost: Hallertau, Perle, Herkules, Hallertauer Tradition, Mandarina Bavaria, Zentner, Dolden, Pellets, Hopfen, Spalt, Tettnang, Hersbruck
- **Prompt:** fragt Namen nach, lässt notfalls buchstabieren, bleibt nicht hängen; 1 Zentner = 50 kg; fragt nach Zustimmung für WhatsApp; kennt die Anrufernummer über `{{telnyx_end_user_target}}`

## Offen
- Aufzeichnung aus oder Ansage am Anfang (aktuell an, mp3)
- Webhook-Tool `createOffer` im Portal anlegen (siehe unten). Der Prompt ruft es nach der Bestätigung schon auf.

## Nummer zurück an Walkahead
Die Nummer ist von Walkahead geliehen, nicht freigeben, nicht kündigen.
1. Nummer `3099618097183589706` wieder auf `connection_id` `3098021857421428387` (`walkahead-pstn`)
2. In Walkahead (Mandant b2c) `pstnInbound` und `pstnOutbound` wieder an
3. Danach Assistant löschen; die TeXML-App `3111779911665190490` separat im Portal löschen

## Backend
- Live: https://hopps-platform.winter-cloud-bb07.workers.dev (Worker `hopps-platform`, D1 `hopps-db` = `5bfc2217-d068-4435-9655-ee7dde3e1317`)

## Tool `createOffer` im Telnyx-Portal
AI Assistants → hopps-hopfenmakler → Tools → Webhook:
- Name `createOffer`, Beschreibung: „Speichert das bestätigte Hopfenangebot. Aufrufen, nachdem der Anrufer die Zusammenfassung bestätigt hat.“
- `POST https://hopps-platform.winter-cloud-bb07.workers.dev/offers`
- Header `Authorization: Bearer <API_TOKEN>` (Token bei Max)
- Body-Parameter: `farmerName` (string), `farmerPhone` (string), `region` (string), `variety` (string), `quantityKg` (number), `harvestYear` (number), `form` (string), `priceIdeaEurPerKg` (number, optional), `source` (string, immer `phone`), `whatsappOptIn` (boolean)

Mit `whatsappOptIn: true` bekommt der Anrufer die Zusammenfassung per WhatsApp (über die Vorlage `hopps_update`, siehe `platform/README.md`).
