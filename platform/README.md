# Platform: notes for the team

Backend of Hops genommen: a Cloudflare Worker (TypeScript) with a D1 database. It takes offers from the phone agent and WhatsApp, sends requests, collects bids, talks to the grower on WhatsApp (SMS as fallback) and serves the data for the dashboard. Flow and rules: [`docs/FLOW.md`](../docs/FLOW.md).

## What is live

- **URL:** https://hopps-platform.winter-cloud-bb07.workers.dev
- **Worker:** `hopps-platform`
- **Database:** D1 `hopps-db`, ID `5bfc2217-d068-4435-9655-ee7dde3e1317`
- **Tables:** `offers`, `buyers` (registry), `matches` (request incl. bid), `messages` (outbox: SMS, email, WhatsApp), `farmers`, `events` (timeline), `wa_messages`, `wa_sessions`. See `migrations/`.
- **Migrations:** `0001`–`0005` applied live (2026-12-10).
- **Cron:** daily 03:00 UTC, closes offers past `valid_until`.
- **Deployed:** 2026-12-10 from branch `feat/dashboard-handover` (issue #5 call script + dashboard handover).
- **Pages:** bid page for buyers `/b/:token` (link in the request email), grower page `/p/:token` (link in the SMS/WhatsApp), web form `/p/:token/new`. Tokens are secret, see Security below.

## Flow

1. **Call:** the agent calls `createOffer`. The offer is stored, 3–5 buyers are selected from the registry and **requested automatically**: everyone with an email gets a personal bid link `/b/:token`. The grower gets a confirmation with a link to their page `/p/:token`: by **WhatsApp** if they agreed on the phone (`whatsappOptIn`) or wrote to us, otherwise by **SMS**.
2. **Collect:** the buyer opens the link and enters price, quantity and note, no login. Every bid goes to the grower, on WhatsApp with the buttons "Annehmen" and "Alle Gebote".
3. **Check:** the grower opens `/p/:token` (best bid first), types `GEBOTE` in WhatsApp, or calls, and the agent reads out via `getBids`.
4. **Accept, the only approval:** nothing is sold until the grower accepts a bid, on their page ("Dieses Gebot annehmen", then "Ja, verkaufen"), in WhatsApp ("Annehmen", then "Ja, verkaufen", only from the grower's own number) or by phone via `acceptBid`. Acceptance is atomic: two clicks at once still sell only once. Then:
   - The winner gets an award email with the grower's name and phone.
   - All other bidders get a decline.
   - The grower gets "Verkauft!" with the buyer's contact (WhatsApp or SMS).
   - Further bids and a second acceptance are blocked.

The winning buyer's email and bid page show the farm's name, town and phone, the purchase total and the 5 % commission the buyer pays (`COMMISSION_RATE` in `src/flow.ts`). Losing buyers never see the farm.

**Validity:** an offer is open until `valid_until` (default 14 days, `validDays` 1–90). After that a daily cron (03:00 UTC, `scheduled()` in `src/index.ts`) and a check on every request set it to `abgelaufen`. The grower can extend (+14 days), withdraw (`zurueckgezogen`) and relist (again 14 days, bids are kept) on their page (`POST /p/:token/extend|withdraw|relist`); the dashboard uses `POST /offers/:id/extend|withdraw|relist` (token). Bid links of closed offers show "nicht mehr verfügbar", and accepting needs an open offer.

**Web form:** `GET/POST /p/:token/new` lets a grower post another offer from their link. Name, phone, region and town come from the profile (`farmers.city`, set from the last call). Same rules as `POST /offers`, `source = web`, live right away (no draft).

**Price range for buyers:** the bid page shows an estimated low–high range from the Verband market report, never the price idea. Base table and markups (T90 +15 %, extract +40 %, organic +30 %, −20 % per year of crop age) are in `src/prices.ts`; update the table when a new report appears.

**Selection rules** (`src/matching.ts`): active buyers who take the variety (empty list = all varieties). Sorted by priority (1 = A), then explicit variety, then distance to the region. Max 5. Nobody is asked twice.

**Block list:** buyers with `active: false` are never asked (`PATCH /buyers/:id` with `{ "active": false }`).

**Emails are never sent, by design.** They always land in `messages` with `status: "dry-run"`; there is no key or switch to turn real sending on. **WhatsApp and SMS:** without an API key they also run as a **dry run**. Nothing is sent, but the message lands in `messages` with `status: "dry-run"` and the dashboard can show it. Good enough for the demo if the outbox is on the projector.

## Endpoints

All JSON endpoints send CORS headers, so the dashboard can live on another domain. **Every endpoint needs the API token** (without `API_TOKEN` set, the API refuses everything) (`Authorization: Bearer <API_TOKEN>` or `x-api-key`), except `/`, `/health`, `/public/offers`, `/connect`, `/whatsapp/webhook`, `/b/:token` and `/p/:token`.

| Method   | Path                                           | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Caller                |
| -------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| GET      | `/`                                            | Clickable prototype (`prototype/index.html`, bundled at build time, sample data only)                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Everyone              |
| GET      | `/health`                                      | Health check, answers `hopps-platform ok`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | –                     |
| GET      | `/public/offers`                               | Open offers for the start page: no name, phone, price idea or token                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | –                     |
| POST     | `/public/offers/:id/bids`                      | Bid from the start page: `name`, `email`, `type`, `bidEurPerKg`, `bidQuantityKg`, `bidNote`. Creates an unverified buyer (source `web`). Protection: emails of registry buyers or blocked buyers get 403 (they bid via their mail link); the name is cut to plain letters, max 60; the grower's SMS and the callback never contain that self-typed name; 5 bids per IP per hour, 20 per offer per day (429); first bid only (409), changes via the returned `bidUrl`. A bid below the grower's price idea is stored and shown but triggers no SMS and no call | –                     |
| POST     | `/offers`                                      | Create offer, request buyers automatically, confirmation to grower. Optional `source` (`phone`/`whatsapp`/`web`/`api`), `whatsappOptIn`, `city`, `form` (default `Rohhopfen`), `alphaPercent`, `organic`, `originSeal`, `validDays` (default 14), `uncontracted` (`false` → `422`, no offer). Response includes `farmerUrl`, `contacted`, `skipped`                                                                                                                                                                                                           | Agent (`createOffer`) |
| GET      | `/offers`                                      | All offers, newest first                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Dashboard             |
| GET      | `/offers/:id`                                  | Offer, matches with bids, outbox, events, grower page link                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Dashboard             |
| GET      | `/offers/:id/matches`                          | Matches only                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Dashboard             |
| POST     | `/offers/:id/request-bids`                     | Request again, e.g. after adding buyers. Only new buyers are asked. Response: `contacted`, `skipped`                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Dashboard             |
| POST     | `/offers/:id/extend` · `/withdraw` · `/relist` | +14 days · withdraw (no more bids) · expired/withdrawn back to open for 14 days. Response `{ text, offer }`, `409` if the status doesn't allow it                                                                                                                                                                                                                                                                                                                                                                                                             | Dashboard             |
| POST     | `/tools/get-bids`                              | `{ "farmerPhone": "…" }` → `{ text }` to read out; per offer `farmerName`, `city`, `status`, `sold`, `bestMatchId`                                                                                                                                                                                                                                                                                                                                                                                                                                            | Agent (`getBids`)     |
| POST     | `/tools/accept-bid`                            | `{ "farmerPhone": "…", "matchId": "…" }` → acceptance. Grower's number only. Response `{ text }`                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Agent (`acceptBid`)   |
| GET/POST | `/b/:token`                                    | Bid page for the buyer (HTML form, or JSON with `accept: application/json`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Buyer                 |
| GET      | `/p/:token`                                    | Grower page: offer and all bids, mobile, with accept button                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Grower                |
| GET/POST | `/p/:token/accept`                             | Confirmation page (`?m=<matchId>`), then acceptance via form (`matchId`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Grower                |
| POST     | `/p/:token/extend` · `/withdraw` · `/relist`   | Same as the dashboard actions, as buttons on the grower page                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Grower                |
| GET/POST | `/p/:token/new`                                | Web form: post another offer, name/region/town from the profile, `source = web`                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Grower                |
| GET      | `/buyers`                                      | Registry, by priority                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Dashboard             |
| POST     | `/buyers`                                      | Create buyer: `name`, `type` (`haendler`, `genossenschaft`, `marktplatz`, `brauerei`), optional `email`, `phone`, `city`, `country`, `lat`, `lon`, `priority` (1–3), `varieties` (list), `notes`, `active`                                                                                                                                                                                                                                                                                                                                                    | Dashboard             |
| PATCH    | `/buyers/:id`                                  | Change fields, e.g. priority or add an email                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Dashboard             |
| GET      | `/buyers/nearby?region=Hallertau&limit=20`     | Breweries nearby from Open Brewery DB, with `inKartei`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Dashboard             |
| POST     | `/buyers/import`                               | `{ "openBreweryId": "…" }` → brewery into the registry as C buyer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Dashboard             |
| GET      | `/messages?offerId=…`                          | Outbox (SMS and email), newest first                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Dashboard             |
| GET      | `/events?offerId=…&farmerId=…`                 | Timeline: offer_created, bid_received, accept_requested, offer_sold, callback_requested, whatsapp_connected … with `delivery`                                                                                                                                                                                                                                                                                                                                                                                                                                 | Dashboard             |
| GET      | `/farmers`, `/farmers/:id`                     | Growers with WhatsApp status                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Dashboard             |
| GET      | `/farmers/:id/messages`                        | WhatsApp chat history incl. delivery status from Meta                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Dashboard             |
| POST     | `/notify`                                      | `{ farmerId, text }` → manual message to the grower (WhatsApp, else SMS)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Dashboard             |
| GET/POST | `/connect`                                     | Page where a grower connects their WhatsApp number (code + wa.me link)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Grower                |
| GET/POST | `/whatsapp/webhook`                            | Meta webhook (verify + incoming messages, signature checked)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Meta                  |

`POST /offers` expects JSON per `HopOffer` in `/shared/types.ts`. The server sets `id`, `status` and `createdAt` and normalizes the phone to `+49…`.

**Privacy:** the grower's phone and price idea never appear on the bid page. The price idea would pull every bid to exactly that price.

```sh
curl -X POST https://hopps-platform.winter-cloud-bb07.workers.dev/offers \
  -H "authorization: Bearer $API_TOKEN" \
  -H 'content-type: application/json' \
  -d '{"farmerName":"Testhof","farmerPhone":"+490000000","region":"Hallertau","variety":"Perle","quantityKg":2000,"harvestYear":2026,"alphaPercent":7.5}'
```

Required: `farmerName`, `farmerPhone`, `region`, `variety`, `quantityKg`, `harvestYear`. Optional: `alphaPercent` (0–25), `priceIdeaEurPerKg`, `form` (default `Rohhopfen`), `uncontracted` (default `true`). A missing field returns `400` with `missing: [...]`.

If `uncontracted` is `false` (the grower said the hops are under contract), no offer is created and the response is `422` with a `text` the agent reads out.

Create test data with `farmerName: "Testhof"` so we can delete it before the demo.

## WhatsApp

WhatsApp is the grower's channel: confirmation after the call, every bid, acceptance, "Verkauft!". SMS is the fallback for growers without consent or after `STOP`.

### What the grower can do in the chat (German)

| Input                                                   | What happens                                                                                                                   |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| anything, first message                                 | number is connected automatically as a source, greeting with menu                                                              |
| `ANGEBOT` or button "Hopfen melden"                     | report hops step by step (variety, quantity, year, form, region, price idea, confirmation), then requests go out automatically |
| "2 Tonnen Perle, Ernte 2026, Pellets aus der Hallertau" | understands it in one sentence and asks only what's missing                                                                    |
| `GEBOTE` / `STATUS` / button "Meine Gebote"             | own offers with all bids, best first, plus the `/p/` link                                                                      |
| button "Annehmen" on a bid, or `ANNEHMEN` (= best bid)  | asks "Wirklich verkaufen?" first; "Ja, verkaufen" or `ja` sells. Only from the number the offer belongs to                     |
| `RÜCKRUF` or button                                     | event `callback_requested`                                                                                                     |
| `ABBRECHEN`, `HILFE`, `STOP`, `START`                   | as expected; after `STOP` messages go by SMS                                                                                   |
| `HOPPS ABC123`                                          | code from `/connect`, connects the number                                                                                      |

### When messages go out

- **Consent only:** WhatsApp only if the grower agreed on the phone (`whatsappOptIn`) or wrote to us. Otherwise SMS.
- **24 h window:** if the grower wrote in the last 24 hours, a normal message with buttons. Otherwise via the template `hopps_update` (Meta only allows approved templates outside the window).
- **Without `WA_ACCESS_TOKEN`:** nothing is sent (`dry_run`), everything is logged in `messages`, `wa_messages` and `events`.

### Meta setup (once, Max)

1. developers.facebook.com: Business app, add product **WhatsApp**. Meta provides a test number; add up to 5 test recipients under API Setup.
2. Note **Phone number ID**, **access token** (temporary token lasts 24 h; for longer a system user with `whatsapp_business_messaging`) and **App Secret** (App settings → Basic).
3. Webhook under WhatsApp → Configuration: callback URL `https://hopps-platform.winter-cloud-bb07.workers.dev/whatsapp/webhook`, verify token = `WA_VERIFY_TOKEN`, subscribe to `messages`.
4. Template `hopps_update`, category Utility, German, text `Neues von Hops genommen: {{1}}`.
5. Put `WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID`, `WA_APP_SECRET` into the secrets file, set `WA_BUSINESS_NUMBER` (digits only) in `cloudflare.config.ts`, then `npx cf deploy --secrets-file <secrets.json>`.

Don't register the borrowed Telnyx number on WhatsApp.

## Local development

Requires Node 22.23 or newer (`engines` in `package.json`).

```sh
cd platform
npm install
npm run dev        # cf dev, http://localhost:5173
npm test
npm run typecheck
```

Local D1 only has tables after the migrations are applied locally:

```sh
npx cf d1 migrations apply 5bfc2217-d068-4435-9655-ee7dde3e1317 --local
```

Observed: this landed in a different local database than the one `cf dev` uses. If `cf dev` still has no tables, apply the schema through the local explorer while the dev server runs:

```sh
for f in migrations/*.sql; do
  python3 -c 'import json,sys;print(json.dumps({"sql":open(sys.argv[1]).read()}))' "$f" |
    curl -s -X POST localhost:5173/cdn-cgi/local/explorer/api/d1/database/DB-hopps-platform/raw \
      -H 'content-type: application/json' -d @-
done
```

Tests (`npm test`) apply the migrations to an empty database themselves.

## Deploy

We use the new `cf` CLI (`cloudflare.config.ts`), **not Wrangler**. Please don't add a `wrangler.jsonc`.

```sh
npx cf auth login            # once, ask Max for access to the Cloudflare account
npm run deploy               # cf deploy
```

New table or column:

```sh
npx cf d1 migrations create "description"     # creates a file in migrations/
npx cf d1 migrations apply 5bfc2217-d068-4435-9655-ee7dde3e1317 --local   # test locally
npx cf d1 migrations apply 5bfc2217-d068-4435-9655-ee7dde3e1317           # live
```

Migrate live first, then deploy.

## Secrets

- Optional secrets are **not** declared in `cloudflare.config.ts` (a declared secret is required at deploy); they are typed in `src/env.ts`.
- Set values with `npx cf deploy --secrets-file secrets.json` (JSON with the values). A normal `npm run deploy` keeps the secrets already set.
- Locally, secrets go into `.dev.vars`. The file is in `.gitignore`, **never commit it**, and never commit the secrets file.

| Name                                    | Purpose                                                                              |
| --------------------------------------- | ------------------------------------------------------------------------------------ |
| `API_TOKEN`                             | protects the API (set live)                                                          |
| `WA_VERIFY_TOKEN`                       | webhook verification at Meta (set live)                                              |
| `WA_APP_SECRET`                         | checks the signature of incoming webhooks; without it the webhook rejects everything |
| `WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID` | sending via the Cloud API; without them `dry_run`                                    |

### Secrets for SMS and email

| Name             | Purpose                                                                                                                                                                                                                                                                                          |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `TELNYX_API_KEY` | SMS via Telnyx Messaging, and the callback about a new bid (outbound AI call over the TeXML app `CALL_CONNECTION_ID` from `cloudflare.config.ts`, 8 to 20 o'clock, at most one call per offer in 15 minutes). **Set live.** Calls to Germany are allowed in the outbound voice profile "Default" |
| `SMS_FROM`       | SMS-capable sender. **Open:** whether the borrowed Walkahead number can and may send SMS; clarify with Max. Otherwise an own number or an alphanumeric sender                                                                                                                                    |
| `AGENT_PHONE`    | Number shown on the grower page. Default: the Telnyx number                                                                                                                                                                                                                                      |

Without a key, that channel runs as a dry run.

## What's still missing (your tasks)

1. ~~Apply migrations live, then deploy~~ done 2026-12-10.
2. **Fill the registry:** 10–15 demo buyers with **our own test addresses** via `POST /buyers`. Find nearby breweries via `GET /buyers/nearby` and import with `POST /buyers/import`. Open Brewery DB has no emails, add them via `PATCH`.
3. **Telnyx update (open):** the three webhook tools exist. Still to do: paste the current prompt from [`agent/PROMPT.md`](../agent/PROMPT.md) into the assistant, save as new version, set as Main, and add the optional body parameters `city`, `organic`, `originSeal`, `validDays` to `createOffer` (`alphaPercent` and `uncontracted` are already there). Details in [`agent/TELNYX.md`](../agent/TELNYX.md).
4. **Dashboard:** watch and maintain only, no approval. `GET /offers`, then `GET /offers/:id` (matches, bids, outbox). Plus a registry page with priority and block list, "nearby breweries" and optionally "request again" (`POST /offers/:id/request-bids`).
5. **Gemini (optional):** more personal reasons and email texts. The rules in `src/matching.ts` stay the fallback.
6. **WhatsApp live:** Meta setup above (Max).
7. **Security:** the API needs the token; `/b/:token` and `/p/:token` are random UUIDs and are the only way in for buyers and growers. Don't put those links anywhere public.

## Don't touch

- The phone number and the Walkahead app on Telnyx. The number is only borrowed from Walkahead (see `agent/TELNYX.md`).
- The Cloudflare account also hosts other projects of Max. Only change `hopps-platform` and `hopps-db`.
