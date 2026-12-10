# Flow and rules: the one page to build against

> Reference · Updated 2026-12-10 · Owns: what happens when, which data is needed, who sees what, MVP decisions · Update when: a rule changes
>
> **Why** is in [`PRODUCT.md`](PRODUCT.md), **endpoints** are in [`platform/README.md`](../platform/README.md). This page is only the **what**.
>
> Grower channel: **WhatsApp** if the grower agreed on the phone or wrote to us, **SMS** as fallback (no consent, or after STOP). Same texts, same links. Growers can also report hops, check bids (GEBOTE) and accept (with "Wirklich verkaufen?") in WhatsApp.
>
> Language rule: the product talks **German** to growers and German buyers, **English** to buyers abroad. All docs are in English.

## The flow in 5 steps

| # | Step | Triggered by | What happens automatically |
|---|---|---|---|
| 1 | **Report** | Grower calls | Agent asks for the offer, confirms it and creates it |
| 2 | **Request** | Automatically after step 1 | 3–5 buyers are selected and each gets an email with a personal bid link. Grower gets a confirmation (WhatsApp, else SMS) |
| 3 | **Collect** | Buyer bids | Bid is stored, grower gets a message (WhatsApp with "Annehmen" button, else SMS) |
| 4 | **Check** | Grower | Mobile page, or a call where the agent reads the bids out |
| 5 | **Accept** | Grower accepts one bid. **This is the only approval** | Buyer gets the grower's contact, everyone else a decline, grower a "Verkauft!" (WhatsApp, else SMS). Offer is closed |

## Data needed per step

### 1. Report (call)

What the offer needs. **How** the agent asks for it: [Phone agent: call flows](#phone-agent-call-flows).

| Field | Required | Source | Rule |
|---|---|---|---|
| `farmerName` | yes | Asked | Spell only if unclear |
| `farmerPhone` | yes | Caller ID | Normalized to `+49…`. Used later to find the grower's offers |
| `region` | yes | Asked as farm location | Agent maps the village to the region (Wolnzach → Hallertau) |
| `variety` | yes | Asked | One offer per variety |
| `quantityKg` | yes | Asked as quantity **without a buyer** | In kg. 1 Zentner = 50 kg |
| `harvestYear` | yes | Asked | Plain field (contract requests were dropped, see HANDOVER 3.5) |
| `alphaPercent` | no | Asked, optional | Most important quality value. Don't push |
| `priceIdeaEurPerKg` | no | Asked, optional | **Grower only**, never shown to buyers |
| `form` | no | Not asked | Default "Rohhopfen" [Assumption, check in BizDev calls] |
| `uncontracted` | no | Not asked | Default `true`. `false` only if the grower says the hops are under contract → no offer |

**Not asked on purpose:** certification (the award email asks the buyer to check the certificate), organic, form.

### 2. Request (automatic)

**Who gets asked**, in this order:
1. Active buyers from the registry only. Blocked buyers (`active: false`) never.
2. Only buyers who take the variety. An empty variety list means all varieties.
3. Sorted by priority A → B → C, then explicit variety match, then shorter distance.
4. At most 5. A buyer is never asked twice for the same offer.

**Buyers without email** (e.g. freshly imported breweries) are selected and reported as "skipped", not contacted.

**The buyer email contains** variety, quantity, harvest year, form, alpha acid if known, town and region, organic and origin seal if stated, the validity date, and the personal bid link. **It does not contain** the grower's name, phone or price idea.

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

- **Mobile page** (link from WhatsApp/SMS, no login): offer incl. price idea, all bids, highest first. Every bid has a button "Dieses Gebot annehmen".
- **WhatsApp:** `GEBOTE` lists all bids, best first, with a button "Bestes annehmen".
- **Call:** the agent recognizes the grower by phone number and reads the bids out, see [Call B](#call-b-bids-and-acceptance).

### 5. Accept

**Preconditions:** offer not sold yet, the bid exists and belongs to this grower's offer.

**No accidental sales:** the page has a confirmation step ("Wirklich verkaufen?"). On the phone the agent names buyer and price and asks explicitly. Phone acceptance only works from the grower's own number.

**Then, automatically:**
- **Buyer:** "Zuschlag" email with quantity, variety, price and, **only now**, the grower's name and phone for fulfilment, plus a reminder to check the hop certificate.
- **Other bidders:** "Vergeben" email, no price, no buyer name.
- **Grower:** SMS "Verkauft! [quantity variety] an [buyer] zu [price]. [buyer] meldet sich zur Abwicklung. Kontakt: …"
- **Offer is closed:** no new bids, no second acceptance, no new requests.

Delivery, certificate and payment are settled directly between grower and buyer. We are not involved.

## Phone agent: call flows

One question at a time, in this order. The agent may skip a question when the grower has already answered it ("Ich hab noch zwei Tonnen Perle" answers variety and quantity).

### Call start

The agent calls `getBids` with the caller ID right away.

- **No open offer under this number** → Call A.
- **Open offer exists** → „Grüß Gott, Herr/Frau [Name]. Zu Ihrer [Sorte] gibt es [N] Gebote. Möchten Sie die hören, oder haben Sie neuen Hopfen?“ → Call B or Call A.

```mermaid
flowchart TD
  S[Call comes in] --> G{getBids: open offer?}
  G -- no --> A1
  G -- yes --> Q{Hear bids or new hops?}
  Q -- bids --> B1
  Q -- new hops --> A1
  subgraph A[Call A: new offer]
    A1[Name] --> A2[Farm location] --> A3[Variety] --> A4[Quantity without a buyer]
    A4 --> C{Under contract?}
    C -- yes --> X[Explain, end call, no offer]
    C -- no / partly --> A5[Harvest year] --> A6[Alpha acid, optional] --> A7[Price idea, optional]
    A7 --> A8{Summary: correct?}
    A8 -- no --> A3
    A8 -- yes --> A9[createOffer] --> A10[Closing: what happens next]
  end
  subgraph B[Call B: bids]
    B1[Read bids, best first] --> B2{Accept the best?}
    B2 -- no --> B5[Closing]
    B2 -- yes --> B3{Explicit confirmation: buyer + price}
    B3 -- no --> B5
    B3 -- yes --> B4[acceptBid] --> B5
  end
```

### Call A: new offer

| # | Agent says (German) | Fills | If … |
|---|---|---|---|
| 1 | „Grüß Gott, hier ist Hops genommen. Wir holen für Ihren Hopfen Gebote bei mehreren Abnehmern ein. Wie ist Ihr Name?“ | `farmerName` | Unclear → let them spell it |
| 2 | „Wo ist Ihr Hof?“ | `city`, `region` | Village unknown → „In welchem Anbaugebiet liegt das?“ Town known from `getBids` → skip |
| 3 | „Welche Sorte möchten Sie anbieten?“ | `variety` | Several varieties → do 3–7 per variety, one offer each |
| 4 | „Wie viel davon haben Sie noch ohne Abnehmer?“ | `quantityKg` | Zentner → × 50 kg. „Das ist im Vertrag“ → see below. „Ein Teil“ → „Wie viel ist noch ohne Abnehmer?“ |
| 5 | „Aus welcher Ernte ist der Hopfen?“ | `harvestYear` | |
| 6 | „Kennen Sie den Alphawert?“ | `alphaPercent` | „Nein“ → fine, move on |
| 7 | „Haben Sie eine Preisvorstellung? Die sehen nur Sie, nicht die Abnehmer.“ | `priceIdeaEurPerKg` | „Nein“ → fine, move on |
| 8 | „Möchten Sie noch mehr zu Ihrem Hopfen angeben, zum Beispiel Form, Bio oder ein Herkunftssiegel? Sonst ist das Angebot vierzehn Tage online.“ | – | „Ja“ → ask form, organic, origin seal, validity, one at a time. „Nein“ → defaults (Rohhopfen, not stated, 14 days) |
| 8a–d | Form · „Ist der Hopfen Bio-zertifiziert?“ · „Hat er ein Herkunftssiegel, z. B. Hallertau g.g.A.?“ · „Wie lange soll das Angebot gelten? Standard sind vierzehn Tage.“ | `form`, `organic`, `originSeal`, `validDays` | Only after „Ja“ in step 8 |
| 9 | „Ich fasse zusammen: [Menge] [Sorte] aus der Ernte [Jahr], noch ohne Abnehmer, Hof in [Ort] (+ details if given). Stimmt das so?“ | – | Correction → fix that field, summarize again |
| 10 | *(calls `createOffer`)* | – | Error → „Da ist etwas schiefgegangen, wir melden uns.“ |
| 11 | „Danke! Wir fragen jetzt Abnehmer an. Jedes Gebot bekommen Sie per SMS. Verkauft wird erst, wenn Sie ein Gebot annehmen.“ | – | – |

**Under contract** („Die gehen an die HVG“): „Dann ist der Hopfen ja schon verkauft. Wir holen nur Gebote für Hopfen ohne Abnehmer ein. Rufen Sie gern wieder an, wenn Sie freie Ware haben.“ No `createOffer` (or `uncontracted: false`, the backend then creates nothing).

### Call B: bids and acceptance

| # | Agent says (German) | Tool | If … |
|---|---|---|---|
| 1 | Reads `text` from `getBids`: „Für 2.000 Kilo Perle gibt es 2 Gebote. Das beste: 3,40 Euro pro Kilo von …“ | `getBids` | No bids → „Noch kein Gebot. Sie bekommen eine SMS, sobald eines da ist.“ End |
| 2 | „Möchten Sie das beste Gebot annehmen?“ | – | „Nein“ / „Ich überlege noch“ → closing |
| 3 | „Nur damit es klar ist: Sie verkaufen [Menge] [Sorte] verbindlich an [Käufer] zu [Preis]. Soll ich das so machen?“ | – | Anything but a clear yes → no sale, closing |
| 4 | *(calls `acceptBid` with `bestMatchId`)*, reads the returned `text` | `acceptBid` | Error (e.g. already sold) → read the returned `text` |
| 5 | „[Käufer] meldet sich bei Ihnen zur Abwicklung. Sie bekommen alles noch per SMS.“ | – | – |

Only the **best** bid can be accepted by phone. To pick another one, the grower uses the page from the SMS.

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
