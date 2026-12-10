# Telnyx setup (phone team)

## Status (2026-12-10)
- **Number:** +49 89 41629441 (Telnyx ID `3099618097183589706`)
- **Assigned to:** TeXML app `3111779911665190490` of the AI Assistant
- **Assistant:** `hopps-hopfenmakler` (`assistant-36eb4dae-f256-433c-bfe9-5b6822ad47c0`), model Kimi-K2.6, voice Viktoria (de-DE)
- **Transcription:** `deepgram/flux`, language German, keyterm boost: Hallertau, Perle, Herkules, Hallertauer Tradition, Mandarina Bavaria, Zentner, Dolden, Pellets, Hopfen, Spalt, Tettnang, Hersbruck
- **Prompt (German):** asks for the name again, lets the caller spell it if needed, doesn't get stuck; 1 Zentner = 50 kg

## Open
- Recording off, or an announcement at the start (currently on, mp3)
- Create webhook tool `createOffer` in the portal (URL see backend below), call it in the prompt after confirmation
- Create webhook tool `getBids`: `POST /tools/get-bids` with `{ "farmerPhone": "<caller ID>" }`. When the caller asks "Gibt es schon Gebote?", the agent calls the tool and reads out the `text` field
- Create webhook tool `acceptBid`: `POST /tools/accept-bid` with `{ "farmerPhone": "<caller ID>", "matchId": "<bestMatchId from getBids>" }`. Before calling it, the agent names buyer and price and asks for explicit confirmation. This call is the sale
- SMS: can and may the borrowed number send SMS? Otherwise a separate SMS sender (see `platform/README.md`, secrets)

## Returning the number to Walkahead
The number is borrowed from Walkahead: do not release it, do not cancel it.
1. Set number `3099618097183589706` back to `connection_id` `3098021857421428387` (`walkahead-pstn`)
2. In Walkahead (tenant b2c) re-enable `pstnInbound` and `pstnOutbound`
3. Then delete the assistant; delete the TeXML app `3111779911665190490` separately in the portal

## Backend
- Live: https://hopps-platform.winter-cloud-bb07.workers.dev (worker `hopps-platform`, D1 `hopps-db` = `5bfc2217-d068-4435-9655-ee7dde3e1317`)
- Tool `createOffer`: `POST /offers` with JSON `farmerName, farmerPhone, region, variety, quantityKg, harvestYear, uncontracted, alphaPercent?, priceIdeaEurPerKg?` (`form` optional, default `Rohhopfen`, don't ask)
- Prompt must ask, after the quantity: „Haben Sie diese [Menge] schon jemandem zugesagt, zum Beispiel über einen Vorvertrag mit Ihrem Händler oder der HVG?“ **"Nein" → `uncontracted: true`**; "Ja" → `false` (backend answers `422` with a `text` to read out); "teils" → ask how much is not promised and use that quantity. Then optionally: „Kennen Sie den Alphawert?“ Full table in `docs/FLOW.md`
