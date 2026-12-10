# Telnyx-Setup (Telefon-Team)

## Stand (10.12.2026)
- **Nummer:** +49 89 41629441 (Telnyx-ID `3099618097183589706`)
- **Zugeordnet an:** TeXML-App `3111779911665190490` des AI Assistants
- **Assistant:** `hopps-hopfenmakler` (`assistant-36eb4dae-f256-433c-bfe9-5b6822ad47c0`), Modell Kimi-K2.6, Stimme Viktoria (de-DE)

## Offen
- Transcription im Portal auf Deutsch stellen (steht auf `en`)
- Aufzeichnung aus oder Ansage am Anfang
- Webhook-Tool `createOffer` ans Backend, sobald es eine URL gibt

## Nummer zurück an Walkahead
Die Nummer ist von Walkahead geliehen, nicht freigeben, nicht kündigen.
1. Nummer `3099618097183589706` wieder auf `connection_id` `3098021857421428387` (`walkahead-pstn`)
2. In Walkahead (Mandant b2c) `pstnInbound` und `pstnOutbound` wieder an
3. Danach Assistant löschen; die TeXML-App `3111779911665190490` separat im Portal löschen

## Backend
- Live: https://hopps-platform.winter-cloud-bb07.workers.dev (Worker `hopps-platform`, D1 `hopps-db` = `5bfc2217-d068-4435-9655-ee7dde3e1317`)
- Tool `createOffer`: `POST /offers` mit JSON `farmerName, farmerPhone, region, variety, quantityKg, harvestYear, form, priceIdeaEurPerKg?`
