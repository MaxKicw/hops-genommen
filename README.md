# 🍺 Hops genommen – der KI-Hopfenmakler

> Ein Anruf genügt, und der Hallertauer Hopfenbauer verkauft direkt an Brauereien in aller Welt.

**Cloud Community Days 2026 · Track 2: Enable Bavarian Companies to do AI**

---

## Das Problem

Die Hallertau ist das größte Hopfenanbaugebiet der Welt und steckt in der schwersten Krise seit Jahrzehnten:

| Zahl | Bedeutung |
|---|---|
| **−22 %** | Ernte 2026 gegenüber dem Vorjahr (rund 33.800 t) |
| **62** | Betriebe haben 2026 aufgegeben, bundesweit bleiben 904 |
| **80–100 Mio €** | fehlen den deutschen Hopfenpflanzern 2026 |
| **78 % → 34 %** | Anteil der Ernte mit Abnahmevertrag, 2026 bis 2029 |

Immer mehr Hopfen steht also **ohne Vertrag** da und muss frei verkauft werden. Digitale Marktplätze gibt es schon (z. B. [Lupulin Exchange](https://www.brewersassociation.org/member-news/lupulin-exchange-and-yakima-chief-hops-collaborate-to-launch-market-platform-in-europe/)), aber der Familienbetrieb im Feld pflegt keine Inserate auf einer englischsprachigen Plattform.

**Die Marktplätze gibt es schon, nur der Bauer kommt nicht hin. Wir sind die Brücke.**

## Die Lösung

Kein Formular, keine App, ein Anruf:

1. **Anruf:** Der Bauer ruft an: „Ich hab noch zwei Tonnen Perle.“ Ein Voice-Agent fragt Sorte, Menge, Erntejahr und Preisvorstellung ab.
2. **Matching:** Die KI sucht passende Käufer, also Craft-Brauereien aus der Open Brewery DB und Marktplätze.
3. **Vermarktung:** Connectoren stellen das Angebot auf Plattformen ein und schreiben Brauereien persönlich auf Englisch an.
4. **Rückmeldung:** Im Dashboard sieht man live, wer angeschrieben wurde und wer antwortet. Der Bauer bekommt die Zusammenfassung und jede Neuigkeit per WhatsApp und kann dort auch selbst Angebote einstellen, den Status abfragen oder einen Rückruf anfordern.

## Architektur

```
 Bauer ☎️
    │
    ▼
┌──────────────────────┐   Tool-Calls   ┌──────────────────────────┐
│  Voice-Agent         │ ─────────────▶ │  Plattform / Backend     │
│  (Telnyx AI Asst.)   │                │  TypeScript, CF Workers  │
└──────────────────────┘                │  D1 · Gemini             │
                                        └────────────┬─────────────┘
                                                     │ Connector-Interface
                       ┌─────────────────────────────┼─────────────────────────────┐
                       ▼                             ▼                             ▼
              ┌────────────────┐           ┌──────────────────┐          ┌──────────────────┐
              │ Open Brewery DB│           │ Mail-Outreach    │          │ Marktplätze      │
              │ (Brauereisuche)│           │ (Resend, EN)     │          │ (LEx u. a., Mock)│
              └────────────────┘           └──────────────────┘          └──────────────────┘
                                                     │
                                                     ▼
                                           ┌──────────────────┐
                                           │ Dashboard (Demo) │
                                           └──────────────────┘
```

## Backend lokal starten

```sh
cd platform
npm install
npm run dev      # cf dev
npm test
```

Endpoints, WhatsApp-Anbindung und Einrichtung: siehe [`platform/README.md`](platform/README.md).

## Tech-Stack

| Baustein | Technik |
|---|---|
| Telefon | Telnyx AI Assistant mit Tool-Calls ins Backend |
| Backend | TypeScript auf Cloudflare Workers (`/platform`, `cf` CLI) |
| KI | Gemini über Vertex AI (Gesprächsauswertung, Matching, Mails) |
| Daten | [Open Brewery DB](https://www.openbrewerydb.org/), öffentlich und kostenlos |
| Speicher | Cloudflare D1 (Angebote, Matches, Outreach) |
| Mail | Resend |
| WhatsApp | WhatsApp Cloud API (Meta), Webhook im Worker |
| Frontend | Kleines Dashboard in React oder Angular |

---

## 👥 Teams

### 1. Team Agent-Telefon & Plattform

Baut alles vom Anruf bis zur Datenbank.

- Telnyx AI Assistant einrichten: Begrüßung, Fragen nach Sorte, Menge, Erntejahr, Preis, Rückrufnummer
- Tool-Call `createOffer` ans Backend
- Backend auf Cloudflare Workers: Endpoints, D1-Schema, Orchestrierung der Connectoren
- Dashboard: Angebote, Matches und Outreach-Status live anzeigen
- Rückmeldung an den Bauern (SMS oder Rückruf)

**Ordner:** `/agent`, `/platform`, `/dashboard`

### 2. Team Connectoren

Baut die Brücken zu anderen Plattformen, alle hinter demselben Interface (siehe unten).

- **Open Brewery DB:** Brauereien suchen und nach Typ und Land filtern (z. B. `micro`, `brewpub`)
- **Matching:** Gemini wählt passende Brauereien zur Sorte aus und begründet die Wahl
- **Mail-Outreach:** Persönliche englische Anfrage generieren und über Resend versenden (in der Demo nur an eigene Test-Adressen!)
- **Marktplatz-Connector:** Lupulin Exchange & Co. Es gibt keine öffentliche API, daher als Mock mit sauberem Interface, gern als MCP-Server
- Optional: weitere Kanäle (HVG, Händlerportale, LinkedIn-Outreach)

**Ordner:** `/connectors`

### 3. Team Business Development

Sorgt dafür, dass wir gewinnen.

- Pitch und Präsentation finalisieren (Problem → Lücke → Lösung → Demo → Business)
- Geschäftsmodell: Provision pro Deal? Abo für Genossenschaften? Partnerschaft mit Marktplätzen?
- Partner und Markt: HVG, Hopfenring, Verband Deutscher Hopfenpflanzer, Lupulin Exchange, Craft-Brauereien
- Übertragbarkeit zeigen: gleiches Muster für Spargel, Bergkäse, Holz
- Demo-Drehbuch schreiben und proben: Wer ruft an, was sieht die Jury wann?

**Ordner:** `/business`

---

## 🔌 Gemeinsame Schnittstellen

Damit alle Teams parallel arbeiten können, gelten diese Typen von Anfang an (`/shared/types.ts`):

```ts
export type HopOffer = {
  id: string;
  farmerName: string;
  farmerPhone: string;
  region: "Hallertau" | "Spalt" | "Hersbruck" | "Tettnang" | "Elbe-Saale" | string;
  variety: string;          // z. B. "Perle", "Hallertauer Tradition", "Mandarina Bavaria"
  quantityKg: number;
  harvestYear: number;
  form: "Dolden" | "Pellets T90" | "Extrakt" | string;
  priceIdeaEurPerKg?: number;
  createdAt: string;        // ISO
};

export type BuyerMatch = {
  offerId: string;
  buyerName: string;
  country: string;
  channel: "email" | "marketplace";
  contact?: string;
  reason: string;           // KI-Begründung für das Matching
  status: "matched" | "contacted" | "replied" | "declined";
};

export interface Connector {
  name: string;
  findBuyers(offer: HopOffer): Promise<BuyerMatch[]>;
  publish?(offer: HopOffer): Promise<{ listingUrl?: string }>;
  contact?(match: BuyerMatch, offer: HopOffer): Promise<BuyerMatch>;
}
```

## 📁 Repo-Struktur

```
/agent        Telnyx-Assistant: Prompt, Tool-Definitionen
/platform     Backend (Cloudflare Worker, TypeScript), D1, Orchestrierung
/dashboard    Demo-Dashboard
/connectors   Open Brewery DB, Mail-Outreach, Marktplatz-Mocks
/shared       Gemeinsame Typen
/business     Pitch, Geschäftsmodell, Demo-Drehbuch
```

## ⏱️ Zeitplan (4 Stunden)

| Stunde | Agent & Plattform | Connectoren | Business Development |
|---|---|---|---|
| 1 | Telnyx-Assistant steht, `createOffer`-Endpoint | Open Brewery DB angebunden | Pitch-Story, Geschäftsmodell |
| 2 | D1 + Orchestrierung | Gemini-Matching | Partner & Markt recherchieren |
| 3 | Dashboard live | Mail-Outreach + Marktplatz-Mock | Demo-Drehbuch |
| 4 | **Gemeinsam:** Ende-zu-Ende-Test, Demo proben, Puffer | | |

## ⚠️ Spielregeln für die Demo

- Mails gehen nur an eigene Test-Adressen, nie an echte Brauereien.
- Marktplatz-Connectoren sind simuliert. Das sagen wir im Pitch offen.
- Keine Secrets ins Repo, API-Keys gehören in `.env` (steht in `.gitignore`).

## Quellen

- Verband Deutscher Hopfenpflanzer, Pressestatements Hopfenrundfahrt August 2026
- Deutscher Hopfenwirtschaftsverband, IHGC-Marktbericht Juli 2026
- [Lupulin Exchange & Yakima Chief Hops – Marktplatz für Europa](https://www.brewersassociation.org/member-news/lupulin-exchange-and-yakima-chief-hops-collaborate-to-launch-market-platform-in-europe/)
- [Open Brewery DB](https://www.openbrewerydb.org/)
