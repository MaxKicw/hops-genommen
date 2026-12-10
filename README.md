# 🍺 Hops genommen – der KI-Hopfenmakler

> Ein Anruf, mehrere Gebote: Der Hallertauer Hopfenpflanzer meldet seine Menge einmal am Telefon, wir holen Gebote bei Händlern, Genossenschaft, Marktplätzen und Brauereien ein.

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

Dazu kommt: Der Weltmarkt ist **strukturell überversorgt**. Handel und Brauer haben volle Läger, Spotpreise lagen zuletzt teils unter den Herstellungskosten.

**Was das für 2026 heißt:** Die schwache Ernte ist großteils über Verträge verkauft, freie Ware bleibt laut Pflanzerverband kaum übrig. **Das eigentliche Problem kommt danach:** Die Vertragsquote fällt auf 69 % für 2027 und 51 % für 2028, neue Verträge sind schwer zu bekommen. Immer mehr Pflanzer stehen also bald mit Ware ohne Abnehmer da.

**Der Normalfall heute:** Der Pflanzer hat einen Vorvertrag mit seinem Händler oder der Genossenschaft (HVG). Was übrig ist, bietet er per Anruf demselben Händler an und nimmt, was geboten wird. Preise gibt es nur auf Anfrage. Digitale Spotmärkte sind angekündigt (z. B. [Lupulin Exchange](https://www.brewersassociation.org/member-news/lupulin-exchange-and-yakima-chief-hops-collaborate-to-launch-market-platform-in-europe/)), aber dort muss der Pflanzer selbst Inserate pflegen.

**Wir ersetzen den Händler nicht, wir holen mehrere an den Tisch.** Details, Quellen und Annahmen: [`docs/PRODUKT.md`](docs/PRODUKT.md). **Wer was baut: zuerst [`docs/ABLAUF.md`](docs/ABLAUF.md) lesen** (Ablauf, Pflichtfelder, Regeln, wer was sieht, offene Entscheidungen auf einer Seite).

## Die Lösung

Kein Formular, keine App, ein Anruf:

1. **Anruf:** Der Pflanzer ruft an: „Ich hab noch zwei Tonnen Perle.“ Der Voice-Agent fragt Sorte, Menge, Erntejahr, Form und Preisvorstellung ab und bestätigt alles. Eine SMS mit Zusammenfassung und Link folgt.
2. **Automatische Anfrage:** Die Plattform wählt sofort 3–5 Abnehmer aus unserer **Kundenkartei**, nach Priorität (A/B/C), Sorte und Entfernung, und schickt jedem eine Mail mit eigenem Gebotslink, ohne Login. Brauereien im Umkreis kommen aus der Open Brewery DB in die Kartei. Gesperrte Abnehmer werden nie angefragt.
3. **Gebote einsammeln:** Jedes Gebot geht per SMS an den Pflanzer. Alle Gebote sieht er auf einer Handy-Seite, oder er ruft an und der Agent liest sie vor.
4. **Zuschlag:** Freigegeben wird nur der Verkauf. Der Pflanzer nimmt ein Gebot an, auf seiner Seite oder am Telefon. Der Käufer bekommt seinen Kontakt für die Abwicklung, alle anderen eine Absage.

Liegt das Erntejahr in der Zukunft, wird daraus automatisch eine **Vertragsanfrage** für 2027 oder 2028.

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
              │ Kundenkartei + │           │ Mail mit Gebots- │          │ SMS an Pflanzer  │
              │ Open Brewery DB│           │ link (Resend)    │          │ (Telnyx)         │
              └────────────────┘           └──────────────────┘          └──────────────────┘
                                                     │
                       ┌─────────────────────────────┼─────────────────────────────┐
                       ▼                             ▼                             ▼
             ┌──────────────────┐          ┌──────────────────┐          ┌──────────────────┐
             │ Dashboard        │          │ Gebotsseite      │          │ Pflanzer-Ansicht │
             │ (Makler, intern) │          │ /b/:token        │          │ /p/:token        │
             └──────────────────┘          └──────────────────┘          └──────────────────┘
```

## Backend lokal starten

```sh
cd platform
npm install
npm run dev      # cf dev
npm test
```

Alle Endpoints und der Ablauf: [`platform/README.md`](platform/README.md).

## Tech-Stack

| Baustein | Technik |
|---|---|
| Telefon | Telnyx AI Assistant mit Tool-Calls ins Backend |
| Backend | TypeScript auf Cloudflare Workers (`/platform`, `cf` CLI) |
| KI | Gemini über Vertex AI (Gesprächsauswertung, Matching, Mails) |
| Daten | Eigene Kundenkartei + [Open Brewery DB](https://www.openbrewerydb.org/) (rund 1.400 deutsche Brauereien, Suche im Umkreis) |
| Speicher | Cloudflare D1 (Angebote, Kartei, Matches mit Geboten, Postausgang) |
| Mail / SMS | Resend / Telnyx Messaging, ohne Key im Trockenlauf |
| Frontend | Kleines Dashboard in React oder Angular |

---

## 👥 Teams

### 1. Team Agent-Telefon & Plattform

Baut alles vom Anruf bis zur Datenbank.

- Telnyx AI Assistant einrichten: Begrüßung, Fragen nach Sorte, Menge, Erntejahr, Form, Preis, alles bestätigen
- Tool-Calls `createOffer` (Angebot anlegen), `getBids` (Gebote vorlesen) und `acceptBid` (Gebot annehmen) ans Backend
- SMS über Telnyx Messaging: SMS-fähigen Absender klären (siehe `platform/README.md`)
- Dashboard zum Beobachten: Angebote, angefragte Abnehmer mit Begründung, Gebote und Postausgang live, Kundenkartei mit Prioritäten und Sperrliste pflegen

**Ordner:** `/agent`, `/platform`, `/dashboard`

### 2. Team Connectoren

Baut die Brücken zu anderen Plattformen, alle hinter demselben Interface (siehe unten).

- **Kundenkartei füllen:** 10–15 Demo-Abnehmer (Händler, Genossenschaft, Marktplatz, Brauereien) mit **eigenen Test-Adressen** anlegen, Prioritäten setzen
- **Open Brewery DB:** steht schon (`GET /buyers/nearby`, `POST /buyers/import`). Offen: zu importierten Brauereien eine Kontaktadresse ergänzen
- **Matching mit Gemini:** Die Regeln in `platform/src/matching.ts` stehen. Gemini kann die Begründung schreiben oder die Auswahl verfeinern
- **Mail-Text mit Gemini:** persönlicher formulieren, Deutsch für Händler, Englisch fürs Ausland (in der Demo nur an Test-Adressen!)
- **Marktplatz-Connector:** Lupulin Exchange & Co. Es gibt keine öffentliche API, daher als Mock mit sauberem Interface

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

Alle Teams arbeiten gegen dieselben Typen in [`shared/types.ts`](shared/types.ts): `HopOffer`, `Buyer` (Kundenkartei), `BuyerMatch` (Anfrage samt Gebot), `OutboxMessage` (SMS und Mails) und das `Connector`-Interface. Wer die Typen ändert, sagt es laut.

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
