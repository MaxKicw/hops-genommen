# Platform: Infos fürs Team

Backend von Hops genommen: ein Cloudflare Worker (TypeScript) mit D1-Datenbank. Er nimmt die Angebote vom Telefon-Agent an und liefert die Daten fürs Dashboard.

## Was live ist
- **URL:** https://hopps-platform.winter-cloud-bb07.workers.dev
- **Worker:** `hopps-platform`
- **Datenbank:** D1 `hopps-db`, ID `5bfc2217-d068-4435-9655-ee7dde3e1317`
- **Tabellen:** `offers` und `matches` (siehe `migrations/0001_init.sql`)

## Endpoints

| Methode | Pfad | Wofür |
|---|---|---|
| GET | `/` | Health-Check, antwortet `hopps-platform ok` |
| POST | `/offers` | Neues Angebot speichern (Tool-Call `createOffer` vom Telefon-Agent) |
| GET | `/offers` | Alle Angebote, neueste zuerst (Dashboard) |
| GET | `/offers/:id/matches` | Matches zu einem Angebot (Dashboard) |

`POST /offers` erwartet JSON nach `HopOffer` aus `/shared/types.ts`. `id` und `createdAt` setzt der Server.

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

## Was noch fehlt (eure Aufgaben)
1. **Schreiben in `matches`:** Es gibt noch keinen Endpoint, der Matches anlegt oder ihren Status ändert. Den brauchen die Connectoren.
2. **Orchestrierung:** Nach `POST /offers` die Connectoren aufrufen (`findBuyers` → `contact`) und Matches speichern. Das Interface `Connector` steht in `/shared/types.ts`.
3. **Telnyx-Tool `createOffer`:** Im Telnyx-Portal als Webhook-Tool auf `POST /offers` anlegen. Details stehen in `agent/TELNYX.md`.
4. **Dashboard:** Liest `GET /offers` und `GET /offers/:id/matches`.
5. **Absicherung:** Die Endpoints sind offen, jeder mit der URL kann Angebote anlegen. Für die Demo okay, danach mindestens ein gemeinsames Token im Header.

## Nicht anfassen
- Die Telefonnummer und die Walkahead-App auf Telnyx. Die Nummer ist nur von Walkahead geliehen (siehe `agent/TELNYX.md`).
- Auf dem Cloudflare-Account liegen auch andere Projekte von Max. Bitte nur `hopps-platform` und `hopps-db` ändern.
