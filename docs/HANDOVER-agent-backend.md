# Handover: agent and backend changes from the prototype review

> **Implemented 2026-12-10** on branch `feat/dashboard-handover` (on top of issue #5). Differences from this document:
> - **Phone questions:** Elias' short script (issue #5) stays. The town comes from „Wo ist Ihr Hof?“. At the end the agent offers to add details; only then it asks form, organic, origin seal and validity. Decided by Max.
> - **Alpha field** is `alphaPercent` (already live from issue #5), not `alphaAcidPct`.
> - **Organic / origin seal** are optional: not asked = not stated (not "no").
> - **Extend / withdraw / relist** are on the grower's secret link (`POST /p/:token/...`) and in the token API (`POST /offers/:id/...`), not on `/offers/:token`, because `/offers/:id` is the protected API.
> - **`source`** already existed (`phone`, `whatsapp`, `api`); `web` was added.
> - **Not done:** agent tools for extend/withdraw (optional in 2.), blending our own accepted bids into the range, the alpha table (Alphatabelle) beyond 25 €/kg alpha.

Status: 2026-12-10, decided by Vera. Price range source (Verband report PDF) and match reasons in the team dashboard are confirmed. Basis: PR #2 (`docs/FLOW.md`, `agent/TELNYX.md`, `platform/`) compared with the clickable prototype (https://claude.ai/artifact/DhHiKof6WTz2RCiM1gAZcg).

## 1. What the phone agent asks today

From `agent/TELNYX.md` and `docs/FLOW.md`:

| # | Question | Field | Notes |
|---|---|---|---|
| 1 | Name (asked again, caller may spell it) | `farmerName` | |
| – | Phone number | `farmerPhone` | from caller ID, not asked |
| 2 | Region | `region` | Hallertau, Spalt, Hersbruck, Tettnang, Elbe-Saale |
| 3 | Variety | `variety` | keyterm boost in transcription |
| 4 | Quantity | `quantityKg` | kg or Zentner, 1 Zentner = 50 kg |
| 5 | Harvest year | `harvestYear` | |
| 6 | Form | `form` | cones (Dolden), pellets T90, extract |
| 7 | Price idea per kg (optional) | `priceIdeaEurPerKg` | never shown to buyers |
| 8 | Read-back: "Stimmt das so?" | – | `createOffer` only after "yes" |

In-call tools: `getBids` (reads out the bids) and `acceptBid` (agent names buyer and price, asks for explicit confirmation; that call is the sale).

## 2. New questions for the agent

Add after the form question, in this order:

| Question (German, suggestion) | New field | Type |
|---|---|---|
| "In welchem Ort liegt Ihr Hof?" | `city` | text, required. Replaces any address question. Shown to buyers with the region |
| "Wissen Sie den Alphasäuregehalt?" | `alphaAcidPct` | number, optional ("weiß nicht" is fine) |
| "Ist der Hopfen Bio-zertifiziert?" | `organic` | yes/no |
| "Hat er ein Herkunftssiegel, z. B. Hallertau g.g.A.?" | `originSeal` | yes/no |
| "Wie lange soll das Angebot gelten? Standard sind 14 Tage." | `validDays` | integer, default 14 |

The read-back must include the new values. `createOffer` payload becomes:
`farmerName, farmerPhone, city, region, variety, quantityKg, harvestYear, form, alphaAcidPct?, organic, originSeal, priceIdeaEurPerKg?, validDays?`

Optional agent extras matching the prototype: "extend by 14 days" and "withdraw offer" as two more webhook tools (see 3.1).

## 3. Backend changes

### 3.1 Validity, extend, withdraw
- `offers.valid_until` (date), set from `validDays` (default 14).
- New statuses: `abgelaufen` (expired, set by a scheduled job) and `zurueckgezogen` (withdrawn by the farmer).
- Endpoints: `POST /offers/:token/extend` (+14 days), `POST /offers/:token/withdraw`, `POST /offers/:token/relist` (expired or withdrawn back to open, new 14 days).
- Bid links of an expired or withdrawn offer show "no longer available".

### 3.2 After acceptance: direct contact, 5 % commission
- The platform does not mediate the deal. On acceptance the winning buyer gets the farmer's name, farm, city and phone number, and contacts the farmer directly.
- Commission: **5 % of the purchase sum** (bid price × bid quantity), paid by the buyer (brewery or trader) to hops genommen. The farmer pays nothing. Show it in the award email and on the buyer's award page; the farmer's sold view only notes that the buyer pays it.
- Farmer details stay visible only to the winning buyer and the team. Losing buyers and the marketplace never see them.

### 3.3 Data fields
- Add `city`, `alpha_acid_pct`, `organic`, `origin_seal`, `valid_until` to `offers`.
- Add `source` (`phone` / `web`) to `offers`.
- Do **not** add beta acid, oil, moisture, grade or delivery terms. The prototype no longer shows them.

### 3.4 Web form for farmers
Farmers can also create an offer on the website, in addition to the phone agent. Same fields as the agent, `source = web`. City comes from the farmer's profile. The offer goes live immediately, there is **no draft step** (also not after a call).

### 3.5 Remove contract requests
Delete the "contract request" concept (a future harvest year turning the offer into a contract request): README line 41, FLOW.md lines 30 and 46, and any code for it. Harvest year stays a plain field. Note: PRODUCT.md point 4 ("uncontracted later", 2027/28) then needs rewording.

### 3.6 Team dashboard
The prototype's team view needs from the backend:
- per offer: matches with buyer, type, priority, **reason** (why this buyer was asked, e.g. "A buyer · takes all varieties · abroad, mail in English") and status (`matched/contacted/replied/accepted/declined`) plus bid. Store `matches.reason` as text when matching.
- buyer registry (`buyers`): list, change priority, set active.
- outbox (`messages`): every SMS and email sent, newest first.
- "request again": ask the next buyers in priority order who were not asked yet.

### 3.7 Price range shown to buyers
Each offer shows an estimated low–high range, never the farmer's price idea. Prototype logic:
- Base price per variety from the Verband Deutscher Hopfenpflanzer market report (Hopfenmarktbericht Nr. 3, 9.10.2025, free-hop prices €/kg): https://www.deutscher-hopfen.de/wp-content/uploads/2025/10/2025_10_09_Nr-03_HMB.pdf
- Adjustments (assumptions, to be checked with a trader): T90 +15 %, extract +40 %, organic +30 %, −20 % per year of crop age; ±10 % around a single value.
- Alpha adjustment reference: Alphatabelle Freikauf 2026: https://www.deutscher-hopfen.de/wp-content/uploads/2026/10/22.10.2026-Alphatabelle-Freikauf-2026-komplett_KORREKTUR.pdf
- Keep the base table in config so the team can update it when a new report appears. Later: blend in our own accepted bids.

## 4. Open questions
1. How is the buyer's 5 % commission invoiced and collected, given we don't see the payment between buyer and farmer?
2. Does the agent ask the city on every call, or only the first time (then from profile)?
3. Default validity 14 days: right for spot hops?
4. Can the borrowed Telnyx number send SMS (already open in TELNYX.md)?
