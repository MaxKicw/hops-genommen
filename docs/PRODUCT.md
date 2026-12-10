# Product: what we build in 4 hours, and why

> Working doc · Updated 2026-12-10 · Owns: market, customer, assumptions, channels, requirements, MVP scope · Update when: we talk to a grower, trader or brewery, or make a scope decision
>
> **For every Claude session in the team:** read this and [`FLOW.md`](FLOW.md) before you build. Only what is marked DEMO or MOCK in section 6 gets built.

Markers: **[n]** = source at the end, mostly trade press or associations: interested parties, but the best we have. **[Assumption]** = plausible, not yet confirmed by anyone in the field. None of us has talked to a hop grower yet.

---

## TL;DR

1. **The market is oversupplied, not undersupplied.** Trader and brewer stocks are full; spot prices in 2025 were partly around 1 €/kg, below production cost [1, 2, 6]. Finding more buyers does not create demand.
2. **2026 has almost no free hops.** The heat cut the harvest hard; the German growers' association says no spot hops are left in the Hallertau [3]. "More and more hops without a contract" is true for **2027 and 2028**, when contract coverage drops to 69 % and 51 % [3], not for this harvest.
3. **The normal case:** the grower has a forward contract with a trader or the cooperative (HVG). Anything beyond it goes as spot to the same circle of buyers [1]. We found no evidence of growers selling directly to breweries.
4. **Our angle:** not "direct to breweries" but **"one call, several bids"**. The grower reports once by phone what is unsold now or uncontracted later. We collect bids from several buyers: traders, HVG, spot marketplaces and, for niche varieties, craft breweries. We complement the normal case instead of fighting it.
5. **Voice stays the entry channel**, because hops are traded by phone today [Assumption]. **Decision 2026-12-10:** WhatsApp is the grower's follow-up channel (confirmation, bids, acceptance), SMS the fallback. Reporting by WhatsApp chat works too, but the call stays the pitch.

---

## 1. Market

| Topic | Status | Source |
|---|---|---|
| Sales channel | Mostly **forward contracts**, often multi-year. Volume above contract goes to the spot market | [1] |
| Contract coverage Hallertau | 2026: 78 % (Perle and Herkules 80 %). 2027: 69 %. 2028: 51 % | [3] |
| Expiring contracts | 20 % of Hallertau forward contracts expired end of 2025. New ones are "even harder to get", Herkules hardly at all | [2] |
| Grower behavior | Since 2015 spot paid better than contracts, many bet on spot. That flipped in 2023 | [1] |
| Prices | Quotes down to 1 €/kg (2025), about a tenth of the year before. Spot well below production cost, contract prices at the level of ten years ago | [1, 6] |
| Oversupply | About 8,600 t of alpha in stock worldwide, roughly 80 % of a year's demand. Considered structural | [2, 6] |
| Harvest 2026 | Hallertau forecast 26,500 t, about 30 % below last year. Heat, poor alpha values. Growers call it "ruinous" | [3] |
| Farms | Grubbing-up, in some villages more than one in three farms. Exits due to lack of successors | [1, 4] |
| Buyers | **HVG** (cooperative, ~1,000 members, ~99 M€ revenue, pellets and sells worldwide) [5]. **BarthHaas**, **Hopsteiner** and other trading houses. Large brewers like AB InBev partly own gardens [3] |
| Digital spot markets | Lupulin Exchange and Yakima Chief Hops announced a European launch for end of 2025. We could not confirm it is live | [7] |
| Regulation | Hops must be **certified** before marketing in the EU (Reg. 1308/2013, Impl. Reg. 2024/601) | [8] |
| Direct sales | No evidence of growers selling directly to craft breweries, apart from niches like fresh hops at harvest | [9] |

**So what:** the bottleneck is not that growers are invisible to buyers. There is too much hop. A tool that just spreads offers can push prices further down. Value comes only from:

- **(a) Price:** more bids lead to the best achievable price instead of the first one.
- **(b) Planning:** unsecured volume for 2027/28 becomes visible early, while contracts are still possible.
- **(c) Niche:** buyers who pay more for something special (aroma varieties, origin, organic, fresh hops).

## 2. Customer

| Role | Wants | Problem today | For us |
|---|---|---|---|
| **Hop grower** (family farm, often no successor [4]) | A price that covers cost, planning security | One or two traders set the price; prices only on request [6]. Unsecured volume from 2027 | **User**, talks to the voice agent |
| **Trader / HVG** | Good hops at the right price, little sourcing effort | Full stocks, storage cost on them [3] | **Main recipient** of bid requests |
| **Spot marketplace** | More German supply on the platform | Family farms don't list themselves [Assumption] | **Channel**, we list on their behalf (mocked in MVP) |
| **Craft brewery** | Special varieties, small volumes, origin story | Buys via traders, no access to single farms [Assumption] | **Niche buyer**, special varieties only |
| **Jury** | Real problem, working live demo, sensible AI use | – | Customer **today** |

**Who pays?** Most plausible: a small commission from the grower on the uplift over the first bid. Alternative: traders pay for access to bundled supply [Assumption]. Both untested.

## 3. The normal case and where we fit

**Today** [Assumption, derived from 1 and 3]: harvest is in, the contract volume is known. For the rest the grower calls the trader or HVG, asks what they'd pay, takes it or stores. For future years they wait for a contract offer, or grub up.

| Option | Idea | Strength | Weakness | Verdict |
|---|---|---|---|---|
| A. Spot broker to breweries | Sell free hops to breweries | Simple story | Hardly any free hops in 2026 [3]. Brewers don't buy tonnes of cones. Certification and pelleting missing | ❌ as core |
| **B. Collect bids** | Grower reports once, we ask 3–5 buyers, grower picks the best bid | Complements the normal case. Real price lever. Uses all existing parts | Traders must play along. In oversupply buyers hold the power | ✅ **MVP** |
| C. Contract preview 2027/28 | Growers report unsecured volume per variety and year, brewers and traders see bundled supply | Hits the biggest upcoming problem (51 % coverage in 2028) [3] | Bigger story, hard to show in 4 h | ⏩ **Pitch outlook**, same data model (`harvestYear` in the future) |

**The question the jury will ask:** *Why would a trader bid on your request if they get the hops anyway?* Possible answers, all untested: bundled, structured supply without calls; supply from growers who are not their regular suppliers; for scarce varieties (2026: poor alpha [3]) access matters more than price. Be honest: it's a bet.

## 4. The three load-bearing assumptions

| # | Assumption | Cheapest test (today) | Kill criterion |
|---|---|---|---|
| A1 | Growers usually get only one bid today and would want more | 2–3 calls to growers or the Hopfenring (guide below) | Everyone says "I have my trader, that's fine" → focus on option C |
| A2 | Hops are negotiated by phone today, so a call is the natural channel | Same call: "How did you last tell your trader what you had left?" | Mostly WhatsApp or in person → voice stays demo channel, WhatsApp becomes main channel (later) |
| A3 | Traders and HVG answer a structured bid request | Someone with a trade contact asks informally | Clear "No, we only buy from contract partners" → niche (craft, spot marketplaces) becomes main channel |

**Call guide (10 min, BizDev, in German):**
1. „Wie viel von Ihrer Ernte 2026 war unter Vertrag? Und wie sieht es für 2027 und 2028 aus?“
2. „Erzählen Sie mal vom letzten Mal, als Sie Hopfen ohne Vertrag verkauft haben. Wen haben Sie angerufen?“
3. „Bei wie vielen Abnehmern haben Sie da nach einem Preis gefragt?“
4. „Wie haben Sie das gemacht: Telefon, WhatsApp, kam jemand vorbei?“
5. „Was hat Sie daran geärgert?“
6. Last: „Wenn ein Anruf reicht und Sie bekommen drei Gebote statt einem, was wäre das wert?“ Write the answer down word for word.

## 5. Channels

**Why voice:** same channel as today [A2]; no app, login, form or English; works on any phone, also on the tractor; the agent asks until the data is complete, so buyers need no follow-up questions; a live call on stage is what the jury remembers.

| Risk | MVP counter |
|---|---|
| Varieties and numbers misheard | Agent repeats everything, SMS summary |
| Dialect | Test standard German, name dialect as a risk |
| A call leaves nothing behind | SMS with link to the grower page |
| AI negotiating | We don't. The AI records and reports, the grower decides |

| Direction | Channel | Deliberately not |
|---|---|---|
| Grower → us | **Call** (Telnyx) | App, web form, chat |
| Us → grower | **SMS**: confirmation, every bid, "Verkauft!" | AI call-back |
| Us → buyer | **Email** with bid link (German for German buyers, English abroad) | Own marketplace |
| Buyer → us | **Bid form**: price/kg, quantity, note | Login, chat, negotiation |
| Internal | **Dashboard** to watch and maintain the registry | Approving requests, roles, reports |

**Chat interface?** Only as WhatsApp, as the notification and acceptance channel (decided 2026-12-10, see FLOW.md). No own app or web chat. **WhatsApp voice messages** are the logical second entry channel, same pipeline, after test A2.

## 6. Requirements

Backend for the full flow is built and tested (`platform/`, 53 tests). Flow, data and rules: [`FLOW.md`](FLOW.md).

### Interfaces

| Who | Interface | Must do | Deliberately not |
|---|---|---|---|
| **Grower** | **Phone** (agent) | Report an offer; later "Gibt es schon Gebote?" and "Ich nehme das beste" (with explicit confirmation) | App, login, forms |
| **Grower** | **SMS** | Confirmation with link, one SMS per bid, "Verkauft!" with buyer contact | Replies by SMS (later) |
| **Grower** | **Mobile page `/p/:token`** | See offer and all bids, best first; **accept a bid** with a confirmation step | Login, negotiation |
| **Buyer** | **Email** with personal link | What it's about, one link | Attachments, account |
| **Buyer** | **Bid page `/b/:token`** | See offer (no phone, no price idea), bid price, quantity, note, change bid. After sale: "vergeben" or "Zuschlag" | Login, other bids |
| **Team** | **Dashboard** | Watch: offers, requested buyers with reason, live bids, outbox. Maintain: registry, priorities, block list, import nearby breweries, "request again" | Approving requests, roles, reports |

The price idea is hidden from buyers because otherwise everyone bids exactly that, and the grower never learns whether more was possible.

### Functional

| ID | Requirement | Prio | Status |
|---|---|---|---|
| FR-01 | Agent captures name, region, variety, quantity (kg), harvest year (future allowed), optional alpha acid and price idea (3 questions + confirmation, see FLOW.md); quantity asked as „noch ohne Abnehmer“, contracted hops → no offer; confirms, calls `createOffer`. Phone normalized to +49… | Must | Backend ✅, Telnyx tool open |
| FR-02 | Confirmation SMS with summary and link to the grower page | Must | ✅ (dry run without key) |
| FR-03 | **Buyer registry**: type, contact, city, varieties, **priority A/B/C** | Must | ✅ API, dashboard page open |
| FR-04 | **Nearby breweries** from Open Brewery DB, import as C buyer with one click | Must | ✅ API |
| FR-05 | Automatic selection of 3–5 buyers: priority, variety, distance, with reason. Blocked buyers never | Must | ✅ rules, Gemini optional |
| FR-06 | Requests go out **right after the call**, no approval. Buyers without email are reported, not contacted | Must | ✅ |
| FR-07 | Email with personal bid link. German for German buyers, else English. Demo: test addresses only | Must | ✅ (dry run without key) |
| FR-08 | Bid page without login: price, quantity, note, editable | Must | ✅ |
| FR-09 | SMS to the grower on every bid | Must | ✅ |
| FR-10 | Grower page with all bids, best first | Must | ✅ |
| FR-11 | **Acceptance** by the grower (page with confirmation, or `acceptBid` by phone). Then: award email with contact to the buyer, decline to the others, SMS to the grower, no more bids | Must | ✅ Backend, `acceptBid` tool open |
| FR-12 | Agent reads bids on the phone (`getBids` by caller ID) | Should | ✅ Backend, tool open |
| FR-13 | Outbox: every SMS and email visible, also in dry run | Should | ✅ API |
| FR-14 | Future harvest year = "Vertragsanfrage" in emails and pages | Could | ✅ |
| FR-15 | Block list via `active: false` | Could | ✅ API |
| FR-16 | Marketplace listing (Lupulin Exchange) | Mock | open |
| – | Accept by SMS reply, contracts, certificate, payment | Won't | – |

### Non-functional

| ID | Requirement |
|---|---|
| NFR-01 | Product language: German for growers and German buyers, English for buyers abroad. Docs in English |
| NFR-02 | From hang-up to requests sent in under 30 seconds |
| NFR-03 | No real emails to real companies. No secrets in the repo. Dry run instead of errors without a key |
| NFR-04 | Grower's phone and price idea never on the bid page |
| NFR-05 | Mobile pages without login and without JavaScript |
| NFR-06 | Every selection shows its reason |
| NFR-07 | No accidental sale: confirmation step on the page, explicit question on the phone, only from the grower's number |

## 7. Story map

**Situation:** a grower has 2 t of Perle beyond the contract and wants to know what it's worth.
**MVP question:** can we go live from a call to a real bid arriving by SMS, and to an accepted sale, in under 3 minutes, and does the jury get why that beats calling one trader?

| | 1. Report | 2. Request | 3. Collect | 4. Check | 5. Accept |
|---|---|---|---|---|---|
| Who | Grower | System | Buyer → grower | Grower | Grower → all |
| **DEMO** | Calls, agent asks and confirms | 3–5 buyers with reason (incl. nearby brewery), emails to test addresses, SMS | Two test buyers bid, one SMS each | Grower page shows both, best first; or the agent reads them | "Annehmen" → "Ja, verkaufen": award email, decline, "Verkauft!" |
| **MOCK** | – | Marketplace listing (fixed URL) | – | – | – |
| **LATER** | WhatsApp, dialect | Gemini selection, contract preview | Reminders | Accept by SMS reply | Certificate, fulfilment, commission |
| 💣 | A2 | – | A3 | – | A1, A3 |

## 8. Split for 6 people × 4 hours

| Who | Does | Done when |
|---|---|---|
| P1 Voice | Telnyx tools `createOffer`, `getBids`, `acceptBid`; prompt with confirmation before selling; clarify SMS sender | A call creates an offer. A second call reads bids and accepts the best after confirmation |
| P2 Backend | Migrations 0003 and 0004 live, deploy, secrets, optional token | Live URL passes the flow in `platform/README.md` |
| P3 Registry & matching | 10–15 demo buyers with own test addresses, import nearby breweries, optional Gemini reasons | "Perle, 2 t" yields 3–5 sensible buyers |
| P4 Outreach | Sharpen email texts, marketplace mock. Emails are never sent, only shown from the outbox | Email shows up in the outbox |
| P5 Dashboard | Watch: offers, requests, live bids, outbox. Maintain: registry with priorities and block list, nearby breweries | Readable on a projector, updates without reload |
| P6 BizDev | 2–3 calls with the guide, pitch, demo script | Pitch with one real quote, demo rehearsed twice |

**Timeline:** end of hour 1: full flow once on the live URL with `curl`. Hour 2: with a real call and the dashboard. Hour 3: polish. Hour 4: rehearsal and buffer only.

## 9. Not building

Login and accounts · chat interface · own marketplace · AI price recommendation · AI negotiation · contracts, payment, logistics · real emails to real companies · admin area.

New idea in the team? First question: **what do we cut for it?**

## 10. Pitch

1. **Problem:** structural oversupply, prices below cost, contract coverage falls to 51 % in 2028 [2, 3, 6]. Farms are closing [4].
2. **Normal case:** the grower calls their trader and takes what's offered. Prices only on request [6]. Marketplaces exist, family farms don't list there.
3. **Solution:** one call, several bids. We don't replace the trader, we bring several to the table.
4. **Live demo:** call → requests go out automatically → bids arrive by SMS → grower accepts the best → "Verkauft!"
5. **Honest:** we don't fix oversupply. We make sure the grower sees the best price for what is sellable. Marketplace is mocked, fulfilment stays with existing partners.
6. **What we learned:** X conversations, one real quote.
7. **Outlook:** contract preview 2027/28 (option C). Same pattern for asparagus, mountain cheese, timber.

## Sources

1. Schwäbische Zeitung, "Die meisten Hopfenbauern geraten unter Druck …", 2025-04-16: https://www.schwaebische.de/wirtschaft/hopfenbauern-geraten-unter-druck-doch-am-bodensee-ist-man-schlauer-ueberproduktion-3497672
2. Wolnzacher Woche, "Überproduktion bleibt bestehen" (on the BarthHaas report), 2026-07-27: https://wolnzacher-woche.de/2026/07/27/ueberproduktion-bleibt-bestehen/
3. Wolnzacher Woche, "Eine der schlechtesten Hopfenernten" (IGN hop day), 2026-08-24: https://wolnzacher-woche.de/2026/08/24/eine-der-schlechtesten-hopfenernten/
4. Wolnzacher Woche, "Kommentar: Der liebe Markt", 2026-08-31: https://wolnzacher-woche.de/2026/08/31/kommentar-der-liebe-markt/
5. HVG, balance sheet and P&L 2024, German Bundestag lobby register: https://www.lobbyregister.bundestag.de/media/1b/be/681016/HVG-Bil-u-GuV-24-DinA-4.pdf
6. German Hop Industry Association, market reports 2026: https://www.hopfen.de/wp-content/uploads/2026/07/26-07-27-Marktbericht-IHGC-Meeting_DEEN.pdf · Hopsteiner, decision data 12/2025: https://cdn.hopsteiner.de/assets/cdn/service/guidelines/2025/251215_HOPF_Entscheidungsdaten_Broschuere_DE_final.pdf
7. Brewers Association, Lupulin Exchange and Yakima Chief Hops launch in Europe, 09/2025: https://www.brewersassociation.org/member-news/lupulin-exchange-and-yakima-chief-hops-collaborate-to-launch-market-platform-in-europe/
8. European Commission, hops: https://agriculture.ec.europa.eu/farming/crops/hops_en · Impl. Reg. (EU) 2024/601: https://eur-lex.europa.eu/eli/reg/2024/00601/oj
9. Meininger's Craft, "Ein Hauch von Minze: Monroe": https://www.meininger.de/de/meiningers-craft/ein-hauch-von-minze-monroe

Sources 5 and 6 (Hopsteiner) were not read in full; we rely on search summaries there.
