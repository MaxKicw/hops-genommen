# Platform: Infos fürs Team

Backend von Hops genommen: ein Cloudflare Worker (TypeScript) mit D1-Datenbank. Er nimmt die Angebote vom Telefon-Agent an und liefert die Daten fürs Dashboard.

## Was live ist

- **URL:** https://hopps-platform.winter-cloud-bb07.workers.dev
- **Worker:** `hopps-platform`
- **Datenbank:** D1 `hopps-db`, ID `5bfc2217-d068-4435-9655-ee7dde3e1317`
- **Tabellen:** `offers`, `buyers` (Kundenkartei), `matches` (Anfrage samt Gebot), `messages` (Postausgang). Siehe `migrations/`.
- ⚠️ **Migration `0002_bids_and_buyers.sql` ist noch nicht live eingespielt.** Erst live migrieren, dann deployen (siehe unten).

## Ablauf

1. **Anruf:** Der Agent ruft `createOffer` auf. Das Angebot wird gespeichert, 3–5 Abnehmer aus der Kartei werden **vorgeschlagen**, und der Pflanzer bekommt eine **SMS** mit Link zu seiner Seite `/p/:token`.
2. **Freigabe:** Im Dashboard klickt der Makler „Freigeben“ (`POST /offers/:id/release`). Jeder vorgeschlagene Abnehmer **mit E-Mail** bekommt eine Mail mit eigenem Gebotslink `/b/:token`. Der Pflanzer bekommt eine SMS.
3. **Gebot:** Der Abnehmer öffnet den Link und gibt Preis, Menge und Hinweis ein, ohne Login. Der Pflanzer bekommt eine **SMS** mit dem Gebot.
4. **Nachschauen:** Der Pflanzer öffnet `/p/:token` (bestes Gebot oben) oder ruft an, und der Agent liest per `getBids` vor.

Liegt `harvestYear` in der Zukunft, heißt die Anfrage in Mail und Seiten „Vertragsanfrage“.

**Auswahlregeln** (`src/matching.ts`): nur aktive Abnehmer, die die Sorte kaufen (leere Sortenliste = alle Sorten). Sortiert nach Priorität (1 = A-Kunde), dann ausdrücklich geführter Sorte, dann Entfernung zur Region. Höchstens 5. Wer schon angefragt ist, wird nicht doppelt angefragt.

**SMS und Mails:** Ohne API-Key läuft alles im **Trockenlauf**. Die Nachricht wird nicht verschickt, landet aber in `messages` mit `status: "dry-run"`, und das Dashboard kann sie zeigen. Für die Demo reicht das, wenn der Postausgang auf dem Beamer zu sehen ist.

## Endpoints

Alle JSON-Endpoints senden CORS-Header. Das Dashboard kann also von einer anderen Domain zugreifen.

| Methode  | Pfad                                       | Wofür                                                                                                                                                                                                           | Wer                   |
| -------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| GET      | `/`                                        | Health-Check, antwortet `hopps-platform ok`                                                                                                                                                                     | –                     |
| POST     | `/offers`                                  | Angebot anlegen, Abnehmer vorschlagen, SMS an den Pflanzer                                                                                                                                                      | Agent (`createOffer`) |
| GET      | `/offers`                                  | Alle Angebote, neueste zuerst                                                                                                                                                                                   | Dashboard             |
| GET      | `/offers/:id`                              | Angebot, Matches mit Geboten, Postausgang, Link zur Pflanzer-Seite                                                                                                                                              | Dashboard             |
| GET      | `/offers/:id/matches`                      | Nur die Matches                                                                                                                                                                                                 | Dashboard             |
| POST     | `/offers/:id/match`                        | Vorschläge neu berechnen, z. B. nach Änderung der Kartei                                                                                                                                                        | Dashboard             |
| POST     | `/offers/:id/release`                      | Freigabe: Mails an vorgeschlagene Abnehmer mit E-Mail. Antwort: `contacted`, `skipped`                                                                                                                          | Dashboard             |
| POST     | `/tools/get-bids`                          | `{ "farmerPhone": "…" }` → `{ text }` zum Vorlesen, plus Details                                                                                                                                                | Agent (`getBids`)     |
| GET/POST | `/b/:token`                                | Gebotsseite für den Abnehmer (HTML-Formular, oder JSON mit `accept: application/json`)                                                                                                                          | Abnehmer              |
| GET      | `/p/:token`                                | Pflanzer-Ansicht: Angebot und alle Gebote, fürs Handy                                                                                                                                                           | Pflanzer              |
| GET      | `/buyers`                                  | Kundenkartei, nach Priorität                                                                                                                                                                                    | Dashboard             |
| POST     | `/buyers`                                  | Abnehmer anlegen: `name`, `type` (`haendler`, `genossenschaft`, `marktplatz`, `brauerei`), optional `email`, `phone`, `city`, `country`, `lat`, `lon`, `priority` (1–3), `varieties` (Liste), `notes`, `active` | Dashboard             |
| PATCH    | `/buyers/:id`                              | Felder ändern, z. B. Priorität oder E-Mail ergänzen                                                                                                                                                             | Dashboard             |
| GET      | `/buyers/nearby?region=Hallertau&limit=20` | Brauereien im Umkreis aus der Open Brewery DB, mit `inKartei`                                                                                                                                                   | Dashboard             |
| POST     | `/buyers/import`                           | `{ "openBreweryId": "…" }` → Brauerei als C-Kunde in die Kartei übernehmen                                                                                                                                      | Dashboard             |
| GET      | `/messages?offerId=…`                      | Postausgang (SMS und Mails), neueste zuerst                                                                                                                                                                     | Dashboard             |

`POST /offers` erwartet JSON nach `HopOffer` aus `/shared/types.ts`. `id`, `status` und `createdAt` setzt der Server. Die Telefonnummer wird auf `+49…` normalisiert. Die Antwort enthält zusätzlich `farmerUrl` und `proposedBuyers`.

**Datenschutz:** Telefonnummer und Preisidee des Pflanzers erscheinen nie auf der Gebotsseite. Die Preisidee würde sonst jedes Gebot auf genau diesen Preis ziehen.

```sh
curl -X POST https://hopps-platform.winter-cloud-bb07.workers.dev/offers \
  -H 'content-type: application/json' \
  -d '{"farmerName":"Testhof","farmerPhone":"+490000000","region":"Hallertau","variety":"Perle","quantityKg":2000,"harvestYear":2026,"form":"Pellets T90"}'
```

Pflichtfelder: `farmerName`, `farmerPhone`, `region`, `variety`, `quantityKg`, `harvestYear`, `form`. Optional: `priceIdeaEurPerKg`. Fehlt ein Pflichtfeld, kommt `400` mit `missing: [...]`.

Testdaten bitte mit `farmerName: "Testhof"` anlegen, damit wir sie vor der Demo gezielt löschen können.

## Lokal entwickeln

Voraussetzung: Node 22.23 oder neuer (`engines` in `package.json`).

```sh
cd platform
npm install
npm run dev        # cf dev, lokal auf http://localhost:5173
npm test
npm run typecheck
```

Lokal hat D1 erst Tabellen, wenn die Migrationen lokal angewendet sind:

```sh
npx cf d1 migrations apply 5bfc2217-d068-4435-9655-ee7dde3e1317 --local
```

Beobachtung: Bei mir landete das in einer anderen lokalen Datenbank als der, die `cf dev` nutzt. Fehlen in `cf dev` trotzdem Tabellen, spielt das Schema bei laufendem Dev-Server über den Local Explorer ein:

```sh
for f in migrations/*.sql; do
  python3 -c 'import json,sys;print(json.dumps({"sql":open(sys.argv[1]).read()}))' "$f" |
    curl -s -X POST localhost:5173/cdn-cgi/local/explorer/api/d1/database/DB-hopps-platform/raw \
      -H 'content-type: application/json' -d @-
done
```

Die Tests (`npm test`) spielen die Migrationen selbst in eine leere Datenbank ein.

## Deploy

Wir nutzen die neue `cf` CLI (`cloudflare.config.ts`), **nicht Wrangler**. Bitte keine `wrangler.jsonc` anlegen.

```sh
npx cf auth login            # einmalig, Zugang zum Cloudflare-Account bei Max anfragen
npm run deploy               # cf deploy
```

Neue Tabelle oder Spalte:

```sh
npx cf d1 migrations create "beschreibung"     # legt Datei in migrations/ an
npx cf d1 migrations apply 5bfc2217-d068-4435-9655-ee7dde3e1317 --local   # lokal testen
npx cf d1 migrations apply 5bfc2217-d068-4435-9655-ee7dde3e1317           # live
```

Erst live migrieren, dann deployen.

## Secrets (Gemini, Resend usw.)

- In `cloudflare.config.ts` unter `env` deklarieren, zum Beispiel `GEMINI_API_KEY: bindings.secret()`.
- Wert setzen: `npx wrangler secret put GEMINI_API_KEY --name hopps-platform`. `cf` kann einzelne Secrets noch nicht setzen.
- Lokal kommen Secrets in `.dev.vars`. Die Datei ist in `.gitignore`, **nie committen**.

### Secrets für SMS und Mail

| Name             | Wofür                                                                                                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TELNYX_API_KEY` | SMS über Telnyx Messaging                                                                                                                                         |
| `SMS_FROM`       | SMS-fähiger Absender. **Offen:** Ob die geliehene Walkahead-Nummer SMS kann und darf, mit Max klären. Sonst eine eigene Nummer oder ein alphanumerischer Absender |
| `RESEND_API_KEY` | Mails über Resend                                                                                                                                                 |
| `MAIL_FROM`      | Absender, z. B. `Hops genommen <angebote@…>` (Domain muss bei Resend verifiziert sein)                                                                            |
| `AGENT_PHONE`    | Nummer, die auf der Pflanzer-Seite steht. Standard: die Telnyx-Nummer                                                                                             |

Fehlt ein Key, läuft der jeweilige Kanal im Trockenlauf (siehe Ablauf).

## Was noch fehlt (eure Aufgaben)

1. **Migration 0002 live einspielen**, dann deployen.
2. **Kundenkartei füllen:** 10–15 Demo-Abnehmer mit **eigenen Test-Adressen** über `POST /buyers` anlegen. Brauereien im Umkreis über `GET /buyers/nearby` suchen und mit `POST /buyers/import` übernehmen. Die Open Brewery DB hat keine E-Mails, die müsst ihr per `PATCH` ergänzen.
3. **Telnyx-Tools:** `createOffer` auf `POST /offers` und `getBids` auf `POST /tools/get-bids` als Webhook-Tools anlegen. Prompt ergänzen: Fragt der Anrufer nach Geboten, ruft der Agent `getBids` mit der Anrufernummer auf und liest `text` vor. Details in `agent/TELNYX.md`.
4. **Dashboard:** `GET /offers`, dann `GET /offers/:id` (Matches, Gebote, Postausgang), Button „Freigeben“ auf `POST /offers/:id/release`, eine Seite für die Kartei.
5. **Gemini (optional):** Begründungen und Mail-Texte persönlicher machen. Die Regeln in `src/matching.ts` bleiben der Fallback.
6. **Absicherung:** Die Endpoints sind offen, jeder mit der URL kann Angebote anlegen und die Kartei ändern. Für die Demo okay, danach mindestens ein gemeinsames Token im Header. Die Links `/b/:token` und `/p/:token` sind zufällige UUIDs.

## Nicht anfassen

- Die Telefonnummer und die Walkahead-App auf Telnyx. Die Nummer ist nur von Walkahead geliehen (siehe `agent/TELNYX.md`).
- Auf dem Cloudflare-Account liegen auch andere Projekte von Max. Bitte nur `hopps-platform` und `hopps-db` ändern.
