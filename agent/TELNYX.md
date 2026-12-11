# Telnyx setup (phone team)

## Status (2026-12-10)
- **Number:** +49 89 41629441 (Telnyx ID `3099618097183589706`)
- **Assigned to:** TeXML app `3111779911665190490` of the AI Assistant
- **Assistant:** `hopps-hopfenmakler` (`assistant-36eb4dae-f256-433c-bfe9-5b6822ad47c0`), model Kimi-K2.6, voice Viktoria (de-DE)
- **Transcription:** `deepgram/flux`, language German, keyterm boost: Hallertau, Perle, Herkules, Hallertauer Tradition, Mandarina Bavaria, Zentner, Dolden, Pellets, Hopfen, Spalt, Tettnang, Hersbruck
- **Prompt (German):** asks for the name again, lets the caller spell it if needed, doesn't get stuck; 1 Zentner = 50 kg; German and English (switches when the caller speaks English); knows the caller ID via `{{telnyx_end_user_target}}`; **no WhatsApp question for the demo** (`whatsappOptIn = false`), tells the caller to call again and ask for bids. Prompt version "Deutsch/Englisch + Gebote, ohne WhatsApp"

Prompt and tool definitions: [`PROMPT.md`](PROMPT.md).

## Open
- Transcription is still `de`: for English callers set it to `multi` in the portal (Voice tab), then retest German
- Recording off, or an announcement at the start (currently on, mp3)
- Create webhook tool `createOffer` in the portal (URL see backend below), call it in the prompt after confirmation
- Create webhook tool `getBids`: `POST /tools/get-bids` with `{ "farmerPhone": "<caller ID>" }`. When the caller asks "Gibt es schon Gebote?", the agent calls the tool and reads out the `text` field
- Create webhook tool `acceptBid`: `POST /tools/accept-bid` with `{ "farmerPhone": "<caller ID>", "matchId": "<bestMatchId from getBids>" }`. Before calling it, the agent names buyer and price and asks for explicit confirmation. This call is the sale
- SMS is only the fallback (growers without WhatsApp consent or after STOP). The borrowed landline probably can't send SMS: separate SMS sender (`SMS_FROM`, see `platform/README.md`)

## Returning the number to Walkahead
The number is borrowed from Walkahead: do not release it, do not cancel it.
1. Set number `3099618097183589706` back to `connection_id` `3098021857421428387` (`walkahead-pstn`) ✅ done 2026-12-11; `CALL_CONNECTION_ID` in `platform/cloudflare.config.ts` emptied, so the backend no longer calls out with the number
2. In Walkahead (tenant b2c) re-enable `pstnInbound` and `pstnOutbound`
3. Then delete the assistant; delete the TeXML app `3111779911665190490` separately in the portal

## Backend
- Live: https://hopps-platform.winter-cloud-bb07.workers.dev (worker `hopps-platform`, D1 `hopps-db` = `5bfc2217-d068-4435-9655-ee7dde3e1317`)

## Webhook tools in the Telnyx portal
All tools: header `Authorization: Bearer <API_TOKEN>` (token from Max), base URL `https://hopps-platform.winter-cloud-bb07.workers.dev`.

- **createOffer** `POST /offers`. Description: "Saves the confirmed hop offer. Call after the caller confirmed the summary." Body: `farmerName` (string), `farmerPhone` (string), `region` (string), `variety` (string), `quantityKg` (number), `harvestYear` (number), `city` (string, town of the farm), `form` (string, optional, default `Rohhopfen`, only asked if the grower wants to add details), `alphaPercent` (number, optional), `priceIdeaEurPerKg` (number, optional), `organic`, `originSeal` (boolean, optional), `validDays` (number, optional, default 14), `uncontracted` (boolean, optional, default `true`), `source` (string, always `phone`), `whatsappOptIn` (boolean). Requests to buyers go out right away. With `uncontracted: false` the backend answers `422` with a `text` to read out and creates no offer.
- **getBids** `POST /tools/get-bids` with `farmerPhone`. Called at call start; returns `text` to read out and per offer `farmerName` for the greeting.
- **acceptBid** `POST /tools/accept-bid` with `farmerPhone` and `matchId` (`bestMatchId` from getBids). Only after explicit confirmation: this is the sale.

With `whatsappOptIn: true` the grower gets the summary and every bid by WhatsApp (template `hopps_update`, see `platform/README.md`), otherwise by SMS.

Prompt: ready to paste in [`PROMPT.md`](PROMPT.md), built from the call flows in `docs/FLOW.md`.
