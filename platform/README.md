# Platform: Infos fürs Team

Backend von Hops genommen: ein Cloudflare Worker (TypeScript) mit D1-Datenbank. Er nimmt Angebote vom Telefon-Agent und aus WhatsApp an, benachrichtigt die Landwirte per WhatsApp und liefert die Daten fürs Dashboard.

## Was live ist

- **URL:** https://hopps-platform.winter-cloud-bb07.workers.dev
- **Worker:** `hopps-platform`
- **Datenbank:** D1 `hopps-db`, ID `5bfc2217-d068-4435-9655-ee7dde3e1317`
- **Tabellen:** `offers`, `matches`, `farmers`, `events`, `wa_messages`, `wa_sessions` (siehe `migrations/`)

## So hängt alles zusammen

```
Anruf (Telnyx) ──createOffer──▶ POST /offers ─┐
WhatsApp-Chat ──Webhook──▶ /whatsapp/webhook ─┼─▶ Angebot + Landwirt (farmers) ─▶ events ─▶ WhatsApp an den Landwirt
Connectoren ──▶ POST /offers/:id/matches ─────┤
            ──▶ PATCH /matches/:id ───────────┘
Anmeldeseite /connect ─▶ Code ─▶ Landwirt schickt „HOPPS CODE“ per WhatsApp ─▶ Nummer verbunden
```

- Jede Telefonnummer ist **ein Landwirt** (`farmers`). Telefon und WhatsApp teilen sich den Eintrag.
- Alles, was passiert, landet in **`events`**: Angebot erstellt, Matches gefunden, Brauerei angeschrieben, Antwort, Rückruf gewünscht, zurückgezogen. Jedes Ereignis hat ein `delivery` (`whatsapp`, `dry_run`, `skipped`, `failed`, `none`).
- Jede WhatsApp-Nachricht rein und raus steht in **`wa_messages`**, inklusive Zustellstatus von Meta (sent, delivered, read).

## API

Alle Endpoints außer `/`, `/connect` und `/whatsapp/webhook` brauchen das Token:
`Authorization: Bearer <API_TOKEN>` (oder Header `x-api-key`). Das Token bekommt ihr von Max.

| Methode  | Pfad                         | Wofür                                                                                |
| -------- | ---------------------------- | ------------------------------------------------------------------------------------ |
| GET      | `/`                          | Health-Check                                                                         |
| POST     | `/offers`                    | Angebot anlegen (Telnyx-Tool `createOffer`, Dashboard), schickt WhatsApp-Bestätigung |
| GET      | `/offers?farmerId=`          | Angebote, neueste zuerst                                                             |
| GET      | `/offers/:id`                | Ein Angebot                                                                          |
| POST     | `/offers/:id/withdraw`       | Angebot zurückziehen, benachrichtigt den Landwirt                                    |
| GET      | `/offers/:id/matches`        | Matches zu einem Angebot                                                             |
| POST     | `/offers/:id/matches`        | Matches anlegen (ein Objekt oder Array), benachrichtigt den Landwirt                 |
| PATCH    | `/matches/:id`               | `status` (`matched`, `contacted`, `replied`, `declined`) oder `contact` ändern       |
| GET      | `/events?offerId=&farmerId=` | Ereignisse fürs Dashboard (neueste zuerst)                                           |
| GET      | `/farmers`, `/farmers/:id`   | Landwirte mit WhatsApp-Status                                                        |
| GET      | `/farmers/:id/messages`      | WhatsApp-Verlauf eines Landwirts                                                     |
| POST     | `/notify`                    | Eigene Nachricht an einen Landwirt: `{ farmerId, text, type?, offerId? }`            |
| GET/POST | `/connect`                   | Anmeldeseite: eigene WhatsApp-Nummer verbinden                                       |
| GET/POST | `/whatsapp/webhook`          | Webhook für Meta (Verifizierung und eingehende Nachrichten)                          |

### `POST /offers`

```sh
curl -X POST https://hopps-platform.winter-cloud-bb07.workers.dev/offers \
  -H "authorization: Bearer $API_TOKEN" -H 'content-type: application/json' \
  -d '{"farmerName":"Testhof","farmerPhone":"+4915100000000","region":"Hallertau","variety":"Perle","quantityKg":2000,"harvestYear":2026,"form":"Pellets T90","source":"phone","whatsappOptIn":true}'
```

- Pflicht: `farmerName`, `farmerPhone`, `region`, `variety`, `quantityKg`, `harvestYear`, `form`.
- Optional:
  - `priceIdeaEurPerKg`
  - `source` (`phone`, `whatsapp`, `api`; Standard `api`)
  - `whatsappOptIn`: Der Landwirt hat am Telefon zugestimmt, WhatsApp-Nachrichten zu bekommen.
- `farmerPhone` wird nach E.164 normalisiert: `0151…` wird zu `+49151…`.
- Testdaten bitte mit `farmerName: "Testhof"` anlegen.

### `POST /offers/:id/matches` (für die Connectoren)

```json
[
	{
		"buyerName": "Tokyo Craft",
		"country": "JP",
		"channel": "email",
		"contact": "x@y.jp",
		"reason": "braut IPAs mit Herkules"
	}
]
```

Danach den Fortschritt mit `PATCH /matches/:id` und `{"status":"contacted"}` beziehungsweise `"replied"` oder `"declined"` melden. Der Landwirt bekommt bei jedem Schritt eine WhatsApp. Bei `replied` hat die Nachricht einen Button „Rückruf bitte“. Tippt er ihn, entsteht das Ereignis `callback_requested`.

## WhatsApp

### Was der Landwirt im Chat kann

| Eingabe                                                 | Was passiert                                                                       |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| irgendwas, erste Nachricht                              | Nummer wird automatisch als Quelle verbunden, Begrüßung mit Menü                   |
| `ANGEBOT` oder Button                                   | Angebot Schritt für Schritt (Sorte, Menge, Jahr, Form, Gebiet, Preis, Bestätigung) |
| „2 Tonnen Perle, Ernte 2026, Pellets aus der Hallertau“ | erkennt alles in einem Satz und fragt nur, was fehlt                               |
| `STATUS`                                                | eigene Angebote mit Brauereien und Antworten                                       |
| `ZURÜCKZIEHEN 1`                                        | Angebot Nr. 1 aus der Statusliste zurückziehen                                     |
| `RÜCKRUF` oder Button                                   | Ereignis `callback_requested`                                                      |
| `ABBRECHEN`, `HILFE`, `STOP`, `START`                   | wie erwartet; nach STOP keine Benachrichtigungen mehr                              |
| `HOPPS ABC123`                                          | Code von der Anmeldeseite, verbindet die Nummer                                    |

### Eigene Nummer verbinden

`https://hopps-platform.winter-cloud-bb07.workers.dev/connect`:

1. Der Landwirt gibt Name und Handynummer ein und bekommt einen Code samt wa.me-Link.
2. Er schickt `HOPPS <CODE>` per WhatsApp.
3. Damit ist die Nummer verbunden. Ist der Code von einer anderen Nummer gekommen, zählt diese.

Wer uns einfach direkt schreibt, wird ebenfalls automatisch verbunden.

### Wann Nachrichten rausgehen

- **24-h-Fenster:** Hat uns der Landwirt in den letzten 24 Stunden geschrieben, geht eine normale Nachricht raus, mit Buttons.
- **Sonst:** Die Nachricht geht über die Vorlage `hopps_update`. Meta erlaubt außerhalb des Fensters nur freigegebene Vorlagen. Das betrifft vor allem die Bestätigung nach einem Anruf.
- **Nur mit Zustimmung:** Verschickt wird nur, wenn der Landwirt am Telefon zugestimmt hat (`whatsappOptIn`) oder uns geschrieben hat. Nach `STOP` geht nichts mehr raus.
- **Ohne `WA_ACCESS_TOKEN`:** Nichts wird verschickt (`dry_run`), alles wird aber protokolliert. So läuft es gerade.

### Einrichtung bei Meta (einmalig, macht Max)

1. **App anlegen:** Auf developers.facebook.com eine App vom Typ Business anlegen und das Produkt **WhatsApp** hinzufügen. Meta stellt eine Testnummer bereit.
2. **Testempfänger:** Unter API Setup die Handynummern eintragen, die die Testnummer anschreiben darf (maximal 5).
3. **Werte notieren:**
   - **Phone number ID**: steht unter API Setup.
   - **Access Token**: Das temporäre Token läuft nach 24 Stunden ab. Für Dauerbetrieb im Business Manager einen System User mit `whatsapp_business_messaging` anlegen.
   - **App Secret**: unter App settings → Basic.
4. **Webhook:** Unter WhatsApp → Configuration eintragen:
   - Callback URL `https://hopps-platform.winter-cloud-bb07.workers.dev/whatsapp/webhook`
   - Verify token `WA_VERIFY_TOKEN` aus der Secrets-Datei
   - Feld `messages` abonnieren.
5. **Vorlage anlegen:** Name `hopps_update`, Kategorie Utility, Sprache Deutsch, Text `Neues von Hops genommen: {{1}}`.
6. **Secrets eintragen:** `WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID` und `WA_APP_SECRET` in die Secrets-Datei (JSON) eintragen.
7. **Nummer eintragen:** In `cloudflare.config.ts` `WA_BUSINESS_NUMBER` auf die WhatsApp-Nummer setzen, nur Ziffern. Die braucht die Anmeldeseite für den wa.me-Link.
8. **Deployen:** `npx cf deploy --secrets-file <pfad-zur-secrets.json>`

## Secrets

| Name                                    | Wofür                                                                    | Pflicht      |
| --------------------------------------- | ------------------------------------------------------------------------ | ------------ |
| `API_TOKEN`                             | schützt die API                                                          | ja (gesetzt) |
| `WA_VERIFY_TOKEN`                       | Webhook-Verifizierung bei Meta                                           | ja (gesetzt) |
| `WA_APP_SECRET`                         | prüft die Signatur eingehender Webhooks; ohne lehnt der Webhook alles ab | für WhatsApp |
| `WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID` | Versand über die Cloud API; ohne läuft alles im `dry_run`                | für WhatsApp |

- **Setzen:** Secrets werden mit `npx cf deploy --secrets-file secrets.json` hochgeladen (JSON mit den Werten). Ein normales `npm run deploy` behält die gesetzten Secrets.
- **Nie committen:** Die Secrets-Datei gehört nicht ins Repo, auch `.dev.vars` nicht.

## Lokal entwickeln

Voraussetzung: Node 22.23 oder neuer.

```sh
cd platform
npm install
npm test           # 31 Tests: API, WhatsApp-Chat, Benachrichtigungen, Anmeldung, Signatur
npm run check      # Typen, Lint, Format
npm run dev        # cf dev, http://localhost:5173
npx cf d1 migrations apply 5bfc2217-d068-4435-9655-ee7dde3e1317 --local   # Tabellen lokal
```

Die Tests simulieren eingehende WhatsApp-Webhooks und prüfen die ausgehenden Nachrichten in `wa_messages`. Es wird nichts verschickt.

## Deploy

Wir nutzen die `cf` CLI (`cloudflare.config.ts`), **nicht Wrangler**.

```sh
npx cf auth login      # einmalig, Zugang zum Cloudflare-Account bei Max anfragen
npx cf d1 migrations apply 5bfc2217-d068-4435-9655-ee7dde3e1317   # erst migrieren …
npm run deploy                                                     # … dann deployen
```

Neue Tabelle oder Spalte: `npx cf d1 migrations create "beschreibung"`. Danach `shared/types.ts` mit anpassen.

## Was noch fehlt

1. **Orchestrierung:** Nach `POST /offers` die Connectoren aufrufen (`findBuyers` → `contact`). Die Ergebnisse über `POST /offers/:id/matches` und `PATCH /matches/:id` melden, die Benachrichtigungen laufen dann automatisch.
2. **Mail-Outreach-Felder:** siehe Issue #3.
3. **Telnyx-Tool `createOffer`:** im Portal anlegen, siehe `agent/TELNYX.md`.
4. **Dashboard:** liest `GET /offers`, `GET /offers/:id/matches` und `GET /events`.
5. **Rückrufe:** Ereignisse `callback_requested` abarbeiten, zum Beispiel im Dashboard anzeigen.
6. **Sprachnachrichten in WhatsApp:** Werden noch nicht verstanden. Der Agent antwortet dann mit der Bitte um Text.

## Nicht anfassen

- **Telnyx:** Die Telefonnummer und die Walkahead-App nicht ändern. Die Nummer ist nur geliehen (siehe `agent/TELNYX.md`). Die Nummer auch **nicht** bei WhatsApp registrieren.
- **Cloudflare:** Auf dem Account liegen auch andere Projekte von Max. Bitte nur `hopps-platform` und `hopps-db` ändern.
