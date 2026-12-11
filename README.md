# 🍺 Hops genommen – the AI hop broker

> One call, several bids: a Hallertau hop grower reports their volume once by phone, we collect bids from traders, the cooperative, marketplaces and breweries.

**Cloud Community Days 2026 · Track 2: Enable Bavarian Companies to do AI**

**🌐 Platform (live): https://hopps-platform.winter-cloud-bb07.workers.dev**

**📞 Phone agent: offline since 2026-12-11.** During the hackathon it answered on +49 89 41629441; the number was borrowed from Walkahead and is back there. To run it again, see [`agent/TELNYX.md`](agent/TELNYX.md).

**Building something? Read [`docs/FLOW.md`](docs/FLOW.md) first**: flow, required data, rules, who sees what and the MVP decisions on one page. Why we build it this way: [`docs/PRODUCT.md`](docs/PRODUCT.md).

The product speaks German to growers (phone, SMS, pages). Docs are in English.

## 🔗 Links

| What | Where |
|---|---|
| **Phone agent number** | Offline. During the hackathon: +49 89 41629441, borrowed from Walkahead and returned on 2026-12-11 (see [`agent/TELNYX.md`](agent/TELNYX.md)) |
| **Live** | https://hopps-platform.winter-cloud-bb07.workers.dev shows the real offers from calls, updating live · health check `/health` · API needs the token (ask Max) |
| Backend docs: endpoints, deploy, secrets | [`platform/README.md`](platform/README.md) |
| **Clickable prototype** (buyer, farmer, team views) | [`prototype/index.html`](prototype/index.html) (open in a browser, works offline) · [shared artifact](https://claude.ai/artifact/DhHiKof6WTz2RCiM1gAZcg) |
| Flow, required data, rules | [`docs/FLOW.md`](docs/FLOW.md) |
| Product decisions and research | [`docs/PRODUCT.md`](docs/PRODUCT.md) |
| Handover from the prototype review (validity, 5 % commission, web form, price range) | [`docs/HANDOVER-agent-backend.md`](docs/HANDOVER-agent-backend.md) |
| **Phone agent prompt and tools** | [`agent/PROMPT.md`](agent/PROMPT.md) · setup notes [`agent/TELNYX.md`](agent/TELNYX.md) |
| Phone agent in Telnyx (`hopps-hopfenmakler`) | [Telnyx portal](https://portal.telnyx.com/#/ai/assistants/edit/assistant-36eb4dae-f256-433c-bfe9-5b6822ad47c0) |
| Call script (sharper questions, free quantity, alpha) | [Issue #5](https://github.com/MaxKicw/hops-genommen/issues/5) |
| Price range source | [Hopfenmarktbericht Nr. 3, 9.10.2025](https://www.deutscher-hopfen.de/wp-content/uploads/2025/10/2025_10_09_Nr-03_HMB.pdf) · [Alphatabelle Freikauf 2026](https://www.deutscher-hopfen.de/wp-content/uploads/2026/10/22.10.2026-Alphatabelle-Freikauf-2026-komplett_KORREKTUR.pdf) |
| **Pitch (Jan, 2 min)** | **Current deck: [`business/pitch-deck.pdf`](business/pitch-deck.pdf)** ("The AI Hop Broker", 4 slides: Josef → the squeeze → the paradox → one phone call in German). Older version for reference: [shared artifact](https://claude.ai/artifact/PKydmTjEeAXE8KDgNYeMtF) and script EN/DE [`business/pitch-script.md`](business/pitch-script.md); the script still promises negotiation by Claude and Google Cloud, which are not built |
| Original pitch | [`business/Der KI-Hopfenmakler.pdf`](business/Der%20KI-Hopfenmakler.pdf) |

---

## The problem

The Hallertau is the world's largest hop region and is in its worst crisis in decades:

| Figure | Meaning |
|---|---|
| **−22 %** | Harvest 2026 vs. last year (about 33,800 t) |
| **62** | Farms quit in 2026, 904 remain in Germany |
| **80–100 M€** | Missing for German hop growers in 2026 |
| **78 % → 34 %** | Share of the harvest under contract, 2026 to 2029 |

On top, the world market is **structurally oversupplied**. Traders and brewers have full stocks, spot prices were partly below production cost.

**What this means for 2026:** the weak harvest is mostly sold under contract; according to the growers' association hardly any free hops are left. **The real problem comes next:** contract coverage drops to 69 % for 2027 and 51 % for 2028, and new contracts are hard to get. Soon many growers will have hops without a buyer.

**The normal case today:** the grower has a forward contract with their trader or the cooperative (HVG). Whatever is left they offer to the same trader by phone and take what is offered. Prices only on request. Digital spot markets are announced (e.g. [Lupulin Exchange](https://www.brewersassociation.org/member-news/lupulin-exchange-and-yakima-chief-hops-collaborate-to-launch-market-platform-in-europe/)), but there the grower has to maintain listings themselves.

**We don't replace the trader, we bring several to the table.**

> **Status 2026-12-10, demo:** WhatsApp is built and tested in the backend but **not activated** (no Meta setup, not enough time). It runs as a dry run, messages only appear in the outbox. The phone agent does not ask for WhatsApp. Emails to buyers are **never sent**, only shown in the outbox. See issue #1.

## The solution

No form, no app, one call (or one WhatsApp):

1. **Call:** "Ich hab noch zwei Tonnen Perle." The voice agent asks for variety, quantity, harvest year, form and price idea and confirms everything. If the grower agrees, a WhatsApp with summary and link follows, otherwise an SMS. Growers can also report hops directly in WhatsApp.
2. **Automatic request:** the platform immediately picks 3–5 buyers from our **buyer registry** (priority A/B/C, variety, distance) and emails each a personal bid link, no login. Nearby breweries come from Open Brewery DB. Blocked buyers are never asked.
3. **Collect bids:** every bid goes to the grower by WhatsApp (SMS as fallback) with an "Annehmen" button. They see all bids on a mobile page, type GEBOTE in WhatsApp, or call and the agent reads them out.
4. **Accept:** the only approval is the sale. The grower accepts one bid on their page, in WhatsApp (with a "Wirklich verkaufen?" step) or by phone. The buyer gets the grower's contact for fulfilment, everyone else a decline.

An offer is open for 14 days (the grower can extend, withdraw or relist it). The buyer pays hops genommen 5 % of the purchase sum; the grower pays nothing. Growers can also post offers on a web form. Decisions: [`docs/HANDOVER-agent-backend.md`](docs/HANDOVER-agent-backend.md).

## Architecture

```
 Grower ☎️
    │
    ▼
┌──────────────────────┐   Tool calls   ┌──────────────────────────┐
│  Voice agent         │ ─────────────▶ │  Platform / backend      │
│  (Telnyx AI Asst.)   │                │  TypeScript, CF Workers  │
└──────────────────────┘                │  D1 · Gemini             │
                                        └────────────┬─────────────┘
                                                     │ Connector interface
                       ┌─────────────────────────────┼─────────────────────────────┐
                       ▼                             ▼                             ▼
              ┌────────────────┐           ┌──────────────────┐          ┌──────────────────┐
              │ Buyer registry │           │ Email with bid   │          │ SMS to grower    │
              │ + Open Brewery │           │ link (dry run)   │          │ (Telnyx)         │
              └────────────────┘           └──────────────────┘          └──────────────────┘
                                                     │
                       ┌─────────────────────────────┼─────────────────────────────┐
                       ▼                             ▼                             ▼
             ┌──────────────────┐          ┌──────────────────┐          ┌──────────────────┐
             │ Dashboard        │          │ Bid page         │          │ Grower page      │
             │ (team, internal) │          │ /b/:token        │          │ /p/:token        │
             └──────────────────┘          └──────────────────┘          └──────────────────┘
```

## Run the backend locally

```sh
cd platform
npm install
npm run dev      # cf dev
npm test
```

All endpoints, WhatsApp setup and secrets: [`platform/README.md`](platform/README.md).

## Tech stack

| Part | Tech |
|---|---|
| Phone | Telnyx AI Assistant with tool calls into the backend |
| Backend | TypeScript on Cloudflare Workers (`/platform`, `cf` CLI) |
| AI | Gemini via Vertex AI (call analysis, matching, emails) |
| Data | Own buyer registry + [Open Brewery DB](https://www.openbrewerydb.org/) (~1,400 German breweries, radius search) |
| Storage | Cloudflare D1 (offers, registry, matches with bids, outbox) |
| Email / SMS | Emails are never sent (always logged as dry run) / Telnyx Messaging, dry run without key |
| WhatsApp | WhatsApp Cloud API (Meta), webhook in the worker: grower channel for bids and acceptance |
| Frontend | Small dashboard in React or Angular |

---

## 👥 Teams

### 1. Agent phone & platform

Everything from the call to the database.

- Telnyx AI Assistant: greeting, questions for variety, quantity, harvest year, form, price, confirm everything
- Tool calls `createOffer` (create offer), `getBids` (read bids) and `acceptBid` (accept a bid) into the backend
- SMS via Telnyx Messaging: clarify an SMS-capable sender (see `platform/README.md`)
- Dashboard to watch: offers, requested buyers with reason, live bids and outbox; maintain the registry with priorities and block list

**Folders:** `/agent`, `/platform`, `/dashboard`

### 2. Connectors

Bridges to other platforms, all behind the same interface (see below).

- **Fill the registry:** 10–15 demo buyers (trader, cooperative, marketplace, breweries) with **our own test addresses**, set priorities
- **Open Brewery DB:** done (`GET /buyers/nearby`, `POST /buyers/import`). Open: add an email to imported breweries
- **Matching with Gemini:** rules in `platform/src/matching.ts` are done. Gemini can write the reason or refine the pick
- **Email text with Gemini:** more personal, German for German buyers, English abroad (demo: test addresses only!)
- **Marketplace connector:** Lupulin Exchange & co. No public API, so a mock behind a clean interface

**Folder:** `/connectors`

### 3. Business development

Makes sure we win.

- Finalize pitch (problem → gap → solution → demo → business)
- Business model: commission per deal? Subscription for cooperatives? Marketplace partnership?
- Partners and market: HVG, Hopfenring, German hop growers' association, Lupulin Exchange, craft breweries
- Show transferability: same pattern for asparagus, mountain cheese, timber
- Write and rehearse the demo script: who calls, what does the jury see when?

**Folder:** `/business`

---

## 🔌 Shared interfaces

All teams work against the same types in [`shared/types.ts`](shared/types.ts): `HopOffer`, `Buyer` (registry), `BuyerMatch` (request incl. bid), `OutboxMessage` (SMS and email) and the `Connector` interface. If you change the types, say so out loud.

## 📁 Repo structure

```
/agent        Telnyx assistant: prompt (PROMPT.md), setup notes
/platform     Backend (Cloudflare Worker, TypeScript), D1, orchestration
/prototype    Clickable prototype (one HTML file, sample data)
/dashboard    Demo dashboard
/connectors   Open Brewery DB, email outreach, marketplace mocks
/shared       Shared types
/business     Pitch, business model, demo script
/docs         Product doc and flow spec
```

## ⏱️ Timeline (4 hours)

| Hour | Agent & platform | Connectors | Business development |
|---|---|---|---|
| 1 | Telnyx assistant, `createOffer` endpoint | Open Brewery DB connected | Pitch story, business model |
| 2 | D1 + orchestration | Gemini matching | Research partners & market |
| 3 | Dashboard live | Email outreach + marketplace mock | Demo script |
| 4 | **Together:** end-to-end test, rehearse demo, buffer | | |

## ⚠️ Demo rules

- Emails go only to our own test addresses, never to real breweries.
- Marketplace connectors are mocked. We say so openly in the pitch.
- No secrets in the repo; API keys go into `.env` (in `.gitignore`).

## Sources

- German hop growers' association (Verband Deutscher Hopfenpflanzer), press statements, hop tour August 2026
- German Hop Industry Association (Deutscher Hopfenwirtschaftsverband), IHGC market report July 2026
- [Lupulin Exchange & Yakima Chief Hops – marketplace for Europe](https://www.brewersassociation.org/member-news/lupulin-exchange-and-yakima-chief-hops-collaborate-to-launch-market-platform-in-europe/)
- [Open Brewery DB](https://www.openbrewerydb.org/)
