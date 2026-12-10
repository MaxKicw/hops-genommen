# Flow and rules: the one page to build against

> Reference · Updated 2026-12-10 · Owns: what happens when, which data is needed, who sees what, MVP decisions · Update when: a rule changes
>
> **Why** is in [`PRODUCT.md`](PRODUCT.md), **endpoints** are in [`platform/README.md`](../platform/README.md). This page is only the **what**.
>
> Language rule: the product talks **German** to growers and German buyers, **English** to buyers abroad. All docs are in English.

## The flow in 5 steps

| # | Step | Triggered by | What happens automatically |
|---|---|---|---|
| 1 | **Report** | Grower calls | Agent asks for the offer, confirms it and creates it |
| 2 | **Request** | Automatically after step 1 | 3–5 buyers are selected and each gets an email with a personal bid link. Grower gets an SMS |
| 3 | **Collect** | Buyer bids | Bid is stored, grower gets an SMS |
| 4 | **Check** | Grower | Mobile page, or a call where the agent reads the bids out |
| 5 | **Accept** | Grower accepts one bid. **This is the only approval** | Buyer gets the grower's contact, everyone else a decline, grower an SMS. Offer is closed |

## Data needed per step

### 1. Report (call)

| Field | Required | Example | Rule |
|---|---|---|---|
| Name | yes | "Huber, farm in Wolnzach" | Ask to spell it if unclear |
| Phone | yes | Caller ID | Normalized to `+49…`. Used later to find the grower's offers |
| Region | yes | Hallertau, Spalt, Hersbruck, Tettnang, Elbe-Saale | Drives distance to buyers |
| Variety | yes | Perle, Herkules, Hallertauer Tradition | Drives which buyers fit |
| Quantity | yes | 2,000 kg | Store in kg. 1 Zentner = 50 kg |
| Harvest year | yes | 2026 | **A future year makes it a contract request** instead of spot |
| **Not yet sold** | **yes** | See "The free-quantity question" below | Only hops that are not promised to anyone. Selling contracted hops would make the grower breach the contract |
| Alpha acid % | no | 7.5 % | Most important quality value, drives the price for bitter varieties. Ask "Kennen Sie den Alphawert?", don't push |
| Form | no | Rohhopfen | **Don't ask.** Growers deliver dried raw hops, pellets/extract are made by processors. Default "Rohhopfen" [Assumption, check in BizDev calls] |
| Price idea | no | 3.00 €/kg | **Visible to the grower only**, never to buyers |

The agent repeats everything and asks "Stimmt das so?" before it creates the offer.

#### The free-quantity question

Ask about **one concrete fact**, with the quantity the grower just named. No jargon like "frei" on its own: growers may read it as "available now" or "not yet delivered".

> **„Haben Sie diese 2.000 Kilo schon jemandem zugesagt, zum Beispiel über einen Vorvertrag mit Ihrem Händler oder der HVG?“**

For a future harvest year: „Haben Sie für die Ernte 2028 schon einen Vertrag über diese Menge?“

| Grower says | Agent does | `uncontracted` |
|---|---|---|
| „Nein“, „Das ist Freihopfen“, „Das ist übrig“ | Continue | `true` |
| „Ja“, „Die gehen an die HVG“ | Explain we only collect bids for hops without a buyer, offer to call again with free hops. No offer | `false` (backend answers `422` with a text to read out) |
| „Teils“, „Die Hälfte“ | Ask: „Wie viel davon ist noch nicht zugesagt?“ Use **that** quantity | `true`, with the free quantity |
| „Weiß ich nicht genau“ | Ask once: „Steht diese Menge in einem Vertrag?“ Still unclear → no offer, ask to call back | – |

Careful: the question is phrased negatively for the grower, so **"Nein" means `uncontracted: true`**. The agent maps the meaning, never the literal yes/no.

**Not asked on purpose:** certification (legally required for marketing; the award email asks the buyer to check the certificate), organic (later). Every extra question makes the call longer and adds mishearing risk.

### 2. Request (automatic)

**Who gets asked**, in this order:
1. Active buyers from the registry only. Blocked buyers (`active: false`) never.
2. Only buyers who take the variety. An empty variety list means all varieties.
3. Sorted by priority A → B → C, then explicit variety match, then shorter distance.
4. At most 5. A buyer is never asked twice for the same offer.

**Buyers without email** (e.g. freshly imported breweries) are selected and reported as "skipped", not contacted.

**The buyer email contains** variety, quantity, harvest year, form, alpha acid if known, region, "contract request" if applicable, and the personal bid link. **It does not contain** the grower's name, phone or price idea.

**SMS to the grower** (German, as sent): "Danke! Wir haben [quantity variety, harvest, form]. [N] Abnehmer sind angefragt, jedes Gebot kommt per SMS. Verkauft wird erst, wenn Sie ein Gebot annehmen. Alle Gebote: [link]"

### 3. Collect (bid)

| Field | Required | Rule |
|---|---|---|
| Price €/kg | yes | Greater than 0, comma or dot |
| Quantity kg | no | Default: the full offered quantity |
| Note | no | e.g. pickup, analysis, certificate. Max 500 characters |

- A buyer can change their bid until the offer is sold. The latest one counts.
- Buyers never see other bids.
- **SMS to the grower** on every bid: "Neues Gebot für Ihre [variety]: [price] für [quantity] von [buyer] ([type]). Alle Gebote: [link]"

### 4. Check

- **Mobile page** (link from the SMS, no login): offer incl. price idea, all bids, highest first. Every bid has a button "Dieses Gebot annehmen".
- **Call:** the agent recognizes the grower by phone number and reads out: "Für 2.000 kg Perle gibt es 2 Gebote. Das beste: 3,40 Euro pro Kilo von …"

### 5. Accept

**Preconditions:** offer not sold yet, the bid exists and belongs to this grower's offer.

**No accidental sales:** the page has a confirmation step ("Wirklich verkaufen?"). On the phone the agent names buyer and price and asks explicitly. Phone acceptance only works from the grower's own number.

**Then, automatically:**
- **Buyer:** "Zuschlag" email with quantity, variety, price and, **only now**, the grower's name and phone for fulfilment, plus a reminder to check the hop certificate.
- **Other bidders:** "Vergeben" email, no price, no buyer name.
- **Grower:** SMS "Verkauft! [quantity variety] an [buyer] zu [price]. [buyer] meldet sich zur Abwicklung. Kontakt: …"
- **Offer is closed:** no new bids, no second acceptance, no new requests.

Delivery, certificate and payment are settled directly between grower and buyer. We are not involved.

## States

**Offer:** `neu` → `angefragt` (at least one email sent) → `verkauft` (accepted)

**Request to one buyer (match):**

| Status | Meaning | Set by |
|---|---|---|
| `matched` | Selected but not contacted (e.g. no email) | Selection |
| `contacted` | Email with bid link sent | Selection, if an email exists |
| `replied` | Placed a bid | Bid |
| `accepted` | Won | Acceptance |
| `declined` | Out, because someone else won | Acceptance |

## Who sees what

| Information | Grower | Buyer before acceptance | Winning buyer | Team (dashboard) |
|---|---|---|---|---|
| Variety, quantity, year, form, alpha, region | ✅ | ✅ | ✅ | ✅ |
| Grower's name and phone | ✅ | ❌ | ✅ | ✅ |
| Grower's price idea | ✅ | ❌ | ❌ | ✅ |
| Bids | all | own only | own only | all |
| Who else was asked | ❌ | ❌ | ❌ | ✅ |
| All SMS and emails (outbox) | ❌ | ❌ | ❌ | ✅ |

## Buyer registry: what a buyer needs

| Field | Required | Used for |
|---|---|---|
| Name, type (trader, cooperative, marketplace, brewery) | yes | Display, reasoning |
| Email | yes, to be asked | No email, no request |
| Priority A/B/C | yes (default B, imported breweries C) | Selection order |
| Varieties | no | Empty = takes all varieties |
| City and coordinates | no | Distance |
| Active | yes | `false` = block list |
| Phone, notes | no | Passed to the grower on acceptance |

Breweries nearby come from Open Brewery DB (`GET /buyers/nearby`). They bring name, city, phone and website, **but no email**. Someone has to add one before they can be asked.

## MVP decisions

Decided for the MVP. Build exactly this; change it only by updating this table.

| Question | Decision | Consequence for the build |
|---|---|---|
| **Bid deadline** | None. Bidding stays open until the grower accepts | No timers, no reminders |
| **Partial quantities** | Buyers may bid on less than the full quantity. The grower accepts **one** bid, which closes the whole offer. For the rest, the grower calls again | One winner per offer, no splitting logic |
| **No bids** | Nothing automatic. The team adds buyers and hits "request again" (`POST /offers/:id/request-bids`) | No escalation logic |
| **Minimum price** | The price idea is shown to the grower only. No filtering of bids | No hidden bids |
| **Is a bid binding?** | A bid is an offer. Acceptance is the agreement in principle; details (certificate, delivery, payment) are settled directly | Wording in emails stays "Zuschlag", no contract generation |
| **Withdraw an offer** | Not in the product. The grower calls, the team handles it | No withdraw button |
| **Buyer backs out after acceptance** | Handled manually by the team | No "undo acceptance" |
| **Commission** | Pitch only, not in the product | No pricing, no invoices |
| **Block list** | Global per buyer (`active: false`), set by the team | No per-grower block list |
