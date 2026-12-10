# Platform: notes for the team

Backend of Hops genommen: a Cloudflare Worker (TypeScript) with a D1 database. It takes offers from the phone agent, sends requests, collects bids and serves the data for the dashboard. Flow and rules: [`docs/FLOW.md`](../docs/FLOW.md).

## What is live

- **URL:** https://hopps-platform.winter-cloud-bb07.workers.dev
- **Worker:** `hopps-platform`
- **Database:** D1 `hopps-db`, ID `5bfc2217-d068-4435-9655-ee7dde3e1317`
- **Tables:** `offers`, `buyers` (registry), `matches` (request incl. bid), `messages` (outbox). See `migrations/`.
- ⚠️ **Migrations `0002_bids_and_buyers.sql` and `0003_offer_quality.sql` are not applied live yet.** Migrate live first, then deploy (see below).

## Flow

1. **Call:** the agent calls `createOffer`. The offer is stored, 3–5 buyers are selected from the registry and **requested automatically**: everyone with an email gets a personal bid link `/b/:token`. The grower gets an **SMS** with confirmation and a link to their page `/p/:token`.
2. **Collect:** the buyer opens the link and enters price, quantity and note, no login. Every bid goes to the grower by **SMS**.
3. **Check:** the grower opens `/p/:token` (best bid first) or calls, and the agent reads out via `getBids`.
4. **Accept, the only approval:** nothing is sold until the grower accepts a bid, on their page ("Dieses Gebot annehmen", then "Ja, verkaufen") or by phone via `acceptBid`. Then:
   - The winner gets an award email with the grower's name and phone.
   - All other bidders get a decline.
   - The grower gets an SMS "Verkauft!" with the buyer's contact.
   - Further bids and a second acceptance are blocked.

A future `harvestYear` turns the request into a "Vertragsanfrage" in emails and pages.

**Selection rules** (`src/matching.ts`): active buyers who take the variety (empty list = all varieties). Sorted by priority (1 = A), then explicit variety, then distance to the region. Max 5. Nobody is asked twice.

**Block list:** buyers with `active: false` are never asked (`PATCH /buyers/:id` with `{ "active": false }`).

**SMS and email:** without an API key everything runs as a **dry run**. Nothing is sent, but the message lands in `messages` with `status: "dry-run"` and the dashboard can show it. Good enough for the demo if the outbox is on the projector.

## Endpoints

All JSON endpoints send CORS headers, so the dashboard can live on another domain.

| Method   | Path                                       | Purpose                                                                                                                                                                                                    | Caller                |
| -------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| GET      | `/`                                        | Health check, answers `hopps-platform ok`                                                                                                                                                                  | –                     |
| POST     | `/offers`                                  | Create offer, request buyers automatically, SMS to grower. Response includes `farmerUrl`, `contacted`, `skipped`                                                                                           | Agent (`createOffer`) |
| GET      | `/offers`                                  | All offers, newest first                                                                                                                                                                                   | Dashboard             |
| GET      | `/offers/:id`                              | Offer, matches with bids, outbox, grower page link                                                                                                                                                         | Dashboard             |
| GET      | `/offers/:id/matches`                      | Matches only                                                                                                                                                                                               | Dashboard             |
| POST     | `/offers/:id/request-bids`                 | Request again, e.g. after adding buyers. Only new buyers are asked. Response: `contacted`, `skipped`                                                                                                       | Dashboard             |
| POST     | `/tools/get-bids`                          | `{ "farmerPhone": "…" }` → `{ text }` to read out, `bestMatchId` per offer                                                                                                                                 | Agent (`getBids`)     |
| POST     | `/tools/accept-bid`                        | `{ "farmerPhone": "…", "matchId": "…" }` → acceptance. Grower's number only. Response `{ text }`                                                                                                           | Agent (`acceptBid`)   |
| GET/POST | `/b/:token`                                | Bid page for the buyer (HTML form, or JSON with `accept: application/json`)                                                                                                                                | Buyer                 |
| GET      | `/p/:token`                                | Grower page: offer and all bids, mobile, with accept button                                                                                                                                                | Grower                |
| GET/POST | `/p/:token/accept`                         | Confirmation page (`?m=<matchId>`), then acceptance via form (`matchId`)                                                                                                                                   | Grower                |
| GET      | `/buyers`                                  | Registry, by priority                                                                                                                                                                                      | Dashboard             |
| POST     | `/buyers`                                  | Create buyer: `name`, `type` (`haendler`, `genossenschaft`, `marktplatz`, `brauerei`), optional `email`, `phone`, `city`, `country`, `lat`, `lon`, `priority` (1–3), `varieties` (list), `notes`, `active` | Dashboard             |
| PATCH    | `/buyers/:id`                              | Change fields, e.g. priority or add an email                                                                                                                                                               | Dashboard             |
| GET      | `/buyers/nearby?region=Hallertau&limit=20` | Breweries nearby from Open Brewery DB, with `inKartei`                                                                                                                                                     | Dashboard             |
| POST     | `/buyers/import`                           | `{ "openBreweryId": "…" }` → brewery into the registry as C buyer                                                                                                                                          | Dashboard             |
| GET      | `/messages?offerId=…`                      | Outbox (SMS and email), newest first                                                                                                                                                                       | Dashboard             |

`POST /offers` expects JSON per `HopOffer` in `/shared/types.ts`. The server sets `id`, `status` and `createdAt` and normalizes the phone to `+49…`.

**Privacy:** the grower's phone and price idea never appear on the bid page. The price idea would pull every bid to exactly that price.

```sh
curl -X POST https://hopps-platform.winter-cloud-bb07.workers.dev/offers \
  -H 'content-type: application/json' \
  -d '{"farmerName":"Testhof","farmerPhone":"+490000000","region":"Hallertau","variety":"Perle","quantityKg":2000,"harvestYear":2026,"uncontracted":true,"alphaPercent":7.5}'
```

Required: `farmerName`, `farmerPhone`, `region`, `variety`, `quantityKg`, `harvestYear`, `uncontracted`. Optional: `alphaPercent` (0–25), `priceIdeaEurPerKg`, `form` (default `Rohhopfen`). A missing field returns `400` with `missing: [...]`.

`uncontracted` must be `true` (also accepts `"ja"`). If it is `false`/`"nein"`, no offer is created and the response is `422` with a `text` the agent reads out.

Create test data with `farmerName: "Testhof"` so we can delete it before the demo.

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

## Secrets (Gemini, Resend etc.)

- Declare them in `cloudflare.config.ts` under `env`, e.g. `GEMINI_API_KEY: bindings.secret()`.
- Set the value: `npx wrangler secret put GEMINI_API_KEY --name hopps-platform`. `cf` can't set single secrets yet.
- Locally, secrets go into `.dev.vars`. The file is in `.gitignore`, **never commit it**.

### Secrets for SMS and email

| Name             | Purpose                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TELNYX_API_KEY` | SMS via Telnyx Messaging                                                                                                                                      |
| `SMS_FROM`       | SMS-capable sender. **Open:** whether the borrowed Walkahead number can and may send SMS; clarify with Max. Otherwise an own number or an alphanumeric sender |
| `RESEND_API_KEY` | Email via Resend                                                                                                                                              |
| `MAIL_FROM`      | Sender, e.g. `Hops genommen <angebote@…>` (domain must be verified at Resend)                                                                                 |
| `AGENT_PHONE`    | Number shown on the grower page. Default: the Telnyx number                                                                                                   |

Without a key, that channel runs as a dry run.

## What's still missing (your tasks)

1. **Apply migrations 0002 and 0003 live**, then deploy.
2. **Fill the registry:** 10–15 demo buyers with **our own test addresses** via `POST /buyers`. Find nearby breweries via `GET /buyers/nearby` and import with `POST /buyers/import`. Open Brewery DB has no emails, add them via `PATCH`.
3. **Telnyx tools:** `createOffer` → `POST /offers`, `getBids` → `POST /tools/get-bids`, `acceptBid` → `POST /tools/accept-bid` as webhook tools. Prompt: when the caller asks for bids, call `getBids` with the caller ID and read `text`. To accept the best, the agent **asks explicitly** ("Wollen Sie wirklich an … zu … verkaufen?") and only then calls `acceptBid` with `bestMatchId`. Details in `agent/TELNYX.md`.
4. **Dashboard:** watch and maintain only, no approval. `GET /offers`, then `GET /offers/:id` (matches, bids, outbox). Plus a registry page with priority and block list, "nearby breweries" and optionally "request again" (`POST /offers/:id/request-bids`).
5. **Gemini (optional):** more personal reasons and email texts. The rules in `src/matching.ts` stay the fallback.
6. **Security:** endpoints are open; anyone with the URL can create offers and edit the registry. Since requests now go out automatically, a shared token in a header is mandatory before real use. Fine for the demo. `/b/:token` and `/p/:token` are random UUIDs.

## Don't touch

- The phone number and the Walkahead app on Telnyx. The number is only borrowed from Walkahead (see `agent/TELNYX.md`).
- The Cloudflare account also hosts other projects of Max. Only change `hopps-platform` and `hopps-db`.
