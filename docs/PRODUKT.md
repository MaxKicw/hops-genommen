# Produkt: Hops genommen – was wir in 4 Stunden bauen und warum

> Working Doc · Stand 2026-12-10 · Owns: Markt, Kunde, Annahmen, Kanäle, Requirements, Scope des MVP · Update when: neues Gespräch mit einem Pflanzer, Händler oder einer Brauerei, oder bei einer Scope-Entscheidung
>
> **Für alle Claude-Sessions im Team:** Lies dieses Doc, bevor du etwas baust. Gebaut wird nur, was in Abschnitt 6 unter DEMO oder MOCK steht.

Markierungen: **[Quelle n]** = Beleg am Ende, meist Fachpresse oder Verband, also interessengeleitet, aber die beste Quelle, die wir haben. **[Annahme]** = plausibel, aber noch von niemandem im Feld bestätigt. Mit einem Hopfenpflanzer gesprochen hat bisher niemand von uns.

---

## TL;DR

1. **Der Markt ist überversorgt, nicht unterversorgt.** Die Läger von Handel und Brauern sind voll, Spotpreise lagen 2025 teils bei 1 €/kg und damit unter den Herstellungskosten [1, 2, 6]. Mehr Käufer zu finden erzeugt keine Nachfrage.
2. **2026 gibt es kaum freien Hopfen.** Die Ernte ist durch Hitze stark eingebrochen. Laut Verband Deutscher Hopfenpflanzer bleibt in der Hallertau kein Freihopfen übrig [3]. Die README-These „immer mehr Hopfen ohne Vertrag muss frei verkauft werden“ stimmt für **2027 und 2028**, wo die Vertragsquote auf 69 % und 51 % fällt [3], nicht für die aktuelle Ernte.
3. **Der Normalfall ist: Pflanzer hat einen Vorvertrag mit einem Händler oder der HVG.** Was darüber hinausgeht, verkauft er als Freihopfen an denselben Kreis von Abnehmern [1]. Direkt an Brauereien verkauft praktisch niemand. Wir haben dafür keinen einzigen Beleg gefunden.
4. **Unser Ansatzpunkt:** nicht „direkt an Brauereien“, sondern **„Ein Anruf, mehrere Gebote“**. Der Pflanzer meldet einmal per Telefon, was er hat oder künftig ohne Vertrag haben wird. Wir holen Gebote bei mehreren Abnehmern ein: Händler, HVG, Spot-Marktplätze, und für Nischensorten Craft-Brauereien. Wir ergänzen den Normalfall, statt gegen ihn anzutreten.
5. **Voice bleibt der Eingangskanal**, weil Hopfen heute am Telefon gehandelt wird [Annahme]. Zur Bestätigung kommt eine SMS dazu. Ein Chat-Interface bauen wir nicht.

---

## 1. Markt: was wir wissen

| Thema | Stand | Quelle |
|---|---|---|
| Verkaufsweg | Großteil über **Vorverträge**, oft mehrjährig. Was über die Vertragsmenge geerntet wird, geht als **Freihopfen** auf den Spotmarkt | [1] |
| Vertragsquote Hallertau | 2026: 78 % (Perle und Herkules 80 %). 2027: 69 %. 2028: 51 % | [3] |
| Auslaufende Verträge | Ende 2025 liefen 20 % der Hallertauer Vorverträge aus. Neue Verträge sind „noch schwieriger zu erhalten“, Herkules kaum noch | [2] |
| Verhalten der Pflanzer | Seit 2015 brachte Freihopfen mehr als ein Vertrag, viele Hallertauer haben auf freie Ware gesetzt. 2023 ist das gekippt | [1] |
| Preise | Notierungen bis 1 €/kg (2025), rund ein Zehntel des Vorjahres. Spot deutlich unter Herstellungskosten, Vertragspreise auf dem Stand von vor zehn Jahren | [1, 6] |
| Überangebot | Rund 8.600 t Alpha liegen weltweit auf Lager, etwa 80 % eines Jahresbedarfs. Die Überversorgung gilt als strukturell | [2, 6] |
| Ernte 2026 | Hallertau-Prognose 26.500 t, rund 30 % unter dem Vorjahr. Hitze, schlechte Alphawerte. Die Erzeuger nennen das Jahr „ruinös“ | [3] |
| Fläche und Betriebe | Rodungen, in manchen Gemeinden bei mehr als jedem dritten Betrieb. Aufgaben wegen fehlender Nachfolger | [1, 4] |
| Abnehmer | **HVG** (Genossenschaft, rund 1.000 Mitglieder, ca. 99 Mio. € Umsatz, pelletiert und vermarktet weltweit) [5]. **BarthHaas**, **Hopsteiner** und weitere Handelshäuser. Große Brauer wie AB InBev haben teils eigene Gärten [3] |
| Digitale Spotmärkte | Lupulin Exchange hat mit Yakima Chief Hops den Start in Europa für Ende 2025 angekündigt (kaufen, Bestände listen, Marktdaten). Ob er live ist, konnten wir nicht bestätigen | [7] |
| Recht | Hopfen muss vor der Vermarktung in der EU **zertifiziert** werden (VO 1308/2013, Durchführungs-VO 2024/601) | [8] |
| Direktvermarktung | Keine Belege für Pflanzer, die direkt an Craft-Brauereien verkaufen. Es gibt nur Nischen wie Frischhopfen zur Erntezeit oder Hofbrauereien mit eigenem Garten | [9] |

**Was das für uns heißt:** Der Engpass ist nicht, dass Pflanzer keine Käufer finden, weil sie digital nicht sichtbar sind. Der Markt hat zu viel Ware. Ein Tool, das nur Angebote streut, drückt im schlimmsten Fall den Preis weiter. Wert entsteht nur durch eines dieser drei Dinge:

- **(a) Preis:** Mehr Gebote führen zum besten erzielbaren Preis statt zum ersten.
- **(b) Planung:** Ungesicherte Mengen für 2027 und 2028 werden früh sichtbar, solange noch Verträge möglich sind.
- **(c) Nische:** Käufer, die für Besonderes mehr zahlen, etwa Aromasorten, Herkunft, Bio oder Frischhopfen.

## 2. Wer ist der Kunde?

| Rolle | Will | Problem heute | Für uns |
|---|---|---|---|
| **Hopfenpflanzer** (Familienbetrieb, oft ohne Nachfolger [4]) | Kostendeckender Preis, Planungssicherheit für die nächsten Jahre | Ein oder zwei Händler bestimmen den Preis. Preise gibt es nur auf Anfrage beim Handel [6]. Ungesicherte Mengen ab 2027 | **Nutzer**, spricht mit dem Voice-Agent |
| **Händler / HVG** | Gute Ware zum richtigen Preis, wenig Aufwand bei der Beschaffung | Läger voll, Lagerkosten trägt der Handel [3] | **Hauptabnehmer** der Gebotsanfragen. Gibt Gebote ab |
| **Spot-Marktplatz** (Lupulin Exchange u. a.) | Mehr Angebot aus Deutschland auf der Plattform | Familienbetriebe listen nicht selbst [Annahme] | **Kanal**. Wir listen stellvertretend (im MVP gemockt) |
| **Craft-Brauerei** | Besondere Sorten, kleine Mengen, Herkunftsgeschichte | Kauft über Händler, kein Zugang zum einzelnen Hof [Annahme] | **Nischen-Abnehmer**, nur für Spezialsorten |
| **Jury** | Echtes Problem, funktionierende Live-Demo, sinnvoller KI-Einsatz | – | Kunde **heute** |

**Zahlt wer?** Am plausibelsten eine kleine Provision vom Pflanzer auf den Mehrerlös gegenüber dem ersten Gebot. Alternativ zahlen Händler für Zugang zu gebündeltem Angebot [Annahme]. Beides ist ungetestet.

## 3. Der Normalfall und wo wir ansetzen

**Heute** [Annahme, aus Quelle 1 und 3 abgeleitet]: Ernte ist drin. Der Pflanzer weiß, was der Vertrag abnimmt. Für den Rest ruft er seinen Händler oder die HVG an und fragt, was es dafür gibt. Er nimmt das Gebot oder lagert. Für die kommenden Jahre wartet er, ob ihm jemand einen Vertrag anbietet, oder er rodet.

**Drei Ansatzpunkte mit dem, was wir schon haben** (Voice-Agent, Backend, Connectoren):

| Option | Idee | Stärke | Schwäche | Urteil |
|---|---|---|---|---|
| A. Freihopfen-Makler (README heute) | Freie Ware an Brauereien vermitteln | Einfache Story | 2026 kaum freie Ware [3]. Brauer kaufen keine Tonnen-Dolden. Zertifikat und Pelletierung fehlen | ❌ als Kern |
| **B. Gebote einholen** | Pflanzer meldet einmal, wir fragen 3–5 Abnehmer und melden das beste Gebot zurück | Ergänzt den Normalfall. Echter Preishebel. Nutzt alle vorhandenen Bausteine | Händler müssen mitspielen. In der Überversorgung sitzen die Käufer am längeren Hebel | ✅ **MVP** |
| C. Vertragsvorschau 2027/28 | Pflanzer meldet ungesicherte Mengen pro Sorte und Jahr. Brauer und Händler sehen ein gebündeltes Angebot für Verträge | Trifft das größte Zukunftsproblem (51 % Quote 2028) [3]. Der Verband appelliert genau dafür an die Brauer | Größere Story, schwer in 4 h zu zeigen | ⏩ **Pitch-Ausblick**, gleiches Datenmodell (`harvestYear` in der Zukunft) |

**Unsere Wahl:** B bauen, C im Pitch als nächsten Schritt zeigen. Das Datenmodell trägt beides: Ein Angebot mit `harvestYear: 2028` ist eine Vertragsanfrage.

**Kritische Gegenfrage, die die Jury stellen wird:** *Warum sollte ein Händler auf eure Anfrage bieten, wenn er die Ware sowieso bekommt?* Mögliche Antworten, alle ungetestet: Er bekommt gebündeltes, strukturiertes Angebot ohne eigene Anrufe. Er sieht Ware von Pflanzern, die nicht seine Stammlieferanten sind. Bei knappen Sorten (2026: schlechte Alphawerte [3]) zählt Zugang mehr als Preis. Ehrlich bleiben: Das ist eine Wette.

## 4. Die drei tragenden Annahmen

| # | Annahme | Billigster Test (heute) | Kill-Kriterium |
|---|---|---|---|
| A1 | Pflanzer holen heute meist nur ein Gebot ein und würden mehr Gebote wollen | 2–3 Anrufe bei Pflanzern oder dem Hopfenring (Leitfaden unten) | Alle sagen sinngemäß „ich hab meinen Händler, das passt“ → Fokus auf Option C |
| A2 | Hopfen wird heute am Telefon verhandelt, darum ist ein Anruf der natürliche Kanal | Im selben Gespräch: „Wie haben Sie zuletzt dem Händler gesagt, was Sie noch haben?“ | Überwiegend WhatsApp oder persönlich → Voice bleibt Demo-Kanal, WhatsApp wird Hauptkanal (Later) |
| A3 | Händler und HVG beantworten eine strukturierte Gebotsanfrage | Eine Person mit Kontakt zum Handel fragt informell | Klares „Nein, wir kaufen nur von Vertragspartnern“ → Nische (Craft, Spot-Marktplätze) wird Hauptkanal |

### Mini-Leitfaden für die Anrufe (10 Minuten, BizDev)

1. „Wie viel von Ihrer Ernte 2026 war unter Vertrag? Und wie sieht es für 2027 und 2028 aus?“
2. „Erzählen Sie mal vom letzten Mal, als Sie Hopfen ohne Vertrag verkauft haben. Wen haben Sie angerufen?“
3. „Bei wie vielen Abnehmern haben Sie da nach einem Preis gefragt?“
4. „Wie haben Sie das gemacht: Telefon, WhatsApp, kam jemand vorbei?“
5. „Was hat Sie daran geärgert?“
6. Erst zum Schluss: „Wenn ein Anruf reicht und Sie bekommen drei Gebote statt einem, was wäre das wert?“ Antwort wörtlich notieren.

## 5. Kanäle: warum Voice, und was dazukommt

**Warum Voice der richtige Eingang ist:**

- **Gleicher Kanal wie heute:** Der Handel läuft heute über das Telefon [Annahme, Test A2]. Wir ändern das Verhalten nicht, sondern ersetzen den Anruf beim Händler durch einen Anruf, der mehrere Händler erreicht.
- **Keine Hürde:** keine App, kein Login, kein Formular, kein Englisch. Es funktioniert auf jedem Handy, auch auf dem Traktor oder beim Trocknen.
- **Für die Zielgruppe gemacht:** ältere Betriebsleiter, wenig Zeit für digitale Plattformen [Annahme]. Plattformen wie Lupulin Exchange setzen voraus, dass der Pflanzer selbst listet. Genau daran scheitert es.
- **Strukturierte Daten aus einem Gespräch:** Der Agent fragt nach, bis Sorte, Menge, Jahrgang, Form und Preisvorstellung vollständig sind. Das spart den Händlern Rückfragen.
- **Starke Demo:** Ein echter Anruf auf der Bühne ist der Moment, an den sich die Jury erinnert.

**Grenzen von Voice und wie wir sie abfangen:**

| Risiko | Gegenmittel im MVP |
|---|---|
| Sortennamen und Zahlen falsch verstanden („Perle“, „zwei Tonnen“, „Tradition“) | Agent wiederholt alles zur Bestätigung. Zusätzlich SMS mit Zusammenfassung |
| Dialekt | Im MVP Hochdeutsch testen. Dialekt als Risiko benennen |
| Ein Anruf hinterlässt nichts | SMS mit Link zur Angebotsseite |
| Verhandlung per KI | Machen wir nicht. Die KI nimmt auf und meldet Gebote. Entscheiden tut der Pflanzer |

**Ein Kanal pro Richtung:**

| Richtung | Kanal | Bewusst nicht |
|---|---|---|
| Pflanzer → uns | **Anruf** (Telnyx) | App, Web-Formular, Chat |
| Uns → Pflanzer | **SMS**: Bestätigung, jedes Gebot, „Verkauft!“ | KI-Rückruf |
| Uns → Abnehmer | **E-Mail** mit Link zur Gebotsseite (Deutsch für deutsche Abnehmer, Englisch fürs Ausland) | Eigener Marktplatz |
| Abnehmer → uns | **Gebotsformular** auf der Angebotsseite: Preis/kg, Menge, Form | Login, Chat, Verhandlung |
| Intern | **Dashboard** zum Beobachten: Angebote, Anfragen, Gebote, Postausgang, Kartei | Freigabe von Anfragen, Rollen, Reports |

**Chat-Interface?** Nein. Es löst kein Problem, das Anruf plus SMS nicht lösen. **WhatsApp-Sprachnachricht** ist der logische zweite Eingangskanal, mit derselben Pipeline, aber erst nach Test A2.

## 6. Requirements und Minimal-Interface

Stand: Das Backend für den ganzen Ablauf ist gebaut und getestet (`platform/`, 18 Tests). Was fehlt, steht in der Spalte „Stand“ und in `platform/README.md`.

### Ablauf in einem Bild

**Anfragen und Einsammeln laufen automatisch. Freigegeben wird nur der Verkauf, und zwar vom Pflanzer selbst.**

```
Pflanzer ☎️ ── createOffer ──▶ Plattform ── wählt 3–5 Abnehmer aus der Kartei (ohne Sperrliste)
    ▲                             │          und schickt sofort Mails mit Gebotslink
    ├── SMS: „4 Abnehmer angefragt …“
    │                             ▼
    │                   Abnehmer geben Gebote ab (/b/:token)
    │                             │
    ├── SMS je Gebot: „Neues Gebot: 3,40 €/kg …“
    │
    └── Pflanzer nimmt ein Gebot an: Handy-Seite /p/:token oder Anruf (acceptBid)
                                  │
                                  ▼
            Zuschlag-Mail mit Kontakt an den Käufer · Absage an alle anderen · SMS „Verkauft!“
```

### Minimal-Interface: was jede Seite sieht

| Wer | Interface | Muss können | Bewusst nicht |
|---|---|---|---|
| **Pflanzer** | **Telefon** (Agent) | Angebot melden, alles bestätigt bekommen. Später anrufen: „Gibt es schon Gebote?“ und „Ich nehme das beste“ (mit ausdrücklicher Rückfrage) | App, Login, Formulare |
| **Pflanzer** | **SMS** | Bestätigung mit Link. Eine SMS pro Gebot mit Preis, Menge, Abnehmer. „Verkauft!“ mit Kontakt des Käufers | Antworten per SMS (Later) |
| **Pflanzer** | **Handy-Seite `/p/:token`** (Link aus der SMS) | Angebot sehen, alle Gebote sortiert, bestes oben. **Gebot annehmen** mit Bestätigungsschritt („Wirklich verkaufen?“) | Login, Verhandeln |
| **Abnehmer** | **Mail** mit eigenem Link | Worum es geht, ein Link | Anhänge, Konto |
| **Abnehmer** | **Gebotsseite `/b/:token`** | Angebot sehen (ohne Telefonnummer, ohne Preisidee), Preis, Menge und Hinweis abgeben, Gebot ändern. Nach dem Verkauf: Hinweis „vergeben“ oder „Zuschlag“ | Login, andere Gebote sehen |
| **Makler (wir)** | **Dashboard** | Zuschauen: Angebote, angefragte Abnehmer mit Begründung, Gebote live, Postausgang. Pflegen: Kartei, Prioritäten, Sperrliste, Brauereien im Umkreis übernehmen, ggf. „Erneut anfragen“ | Anfragen freigeben, Rollen, Reports |

Warum die Preisidee für Abnehmer unsichtbar ist: Sonst bietet jeder genau diesen Preis, und der Pflanzer erfährt nie, ob mehr drin gewesen wäre.

### Funktional

| ID | Requirement | Prio | Stand |
|---|---|---|---|
| FR-01 | Agent erfasst Name, Region, Sorte, Menge (kg), Erntejahr (auch künftige), Form, optional Preisidee, bestätigt mündlich, ruft `createOffer` auf. Die Nummer wird auf +49… normalisiert | Must | Backend ✅, Tool im Telnyx-Portal offen |
| FR-02 | Bestätigungs-SMS mit Zusammenfassung und Link zur Pflanzer-Seite | Must | ✅ (Trockenlauf ohne Key) |
| FR-03 | **Kundenkartei**: Abnehmer mit Typ, Kontakt, Ort, Sorten und **Priorität A/B/C** anlegen und ändern | Must | ✅ API, Dashboard-Seite offen |
| FR-04 | **Brauereien im Umkreis** der Region aus der Open Brewery DB anzeigen und mit einem Klick als C-Kunde in die Kartei übernehmen | Must | ✅ API |
| FR-05 | Automatische Auswahl von 3–5 Abnehmern: Priorität, dann Sorte, dann Entfernung, mit Begründung. Gesperrte Abnehmer nie | Must | ✅ Regeln, Gemini optional |
| FR-06 | Anfragen gehen **sofort nach dem Anruf** raus, ohne Freigabe. Abnehmer ohne E-Mail werden gemeldet, nicht angeschrieben | Must | ✅ |
| FR-07 | Mail mit eigenem Gebotslink. Deutsch für deutsche Abnehmer, sonst Englisch. In der Demo nur Test-Adressen | Must | ✅ (Trockenlauf ohne Key) |
| FR-08 | Gebotsseite ohne Login: Preis, Menge, Hinweis, Gebot änderbar | Must | ✅ |
| FR-09 | SMS an den Pflanzer bei jedem Gebot | Must | ✅ |
| FR-10 | Pflanzer-Seite mit allen Geboten, bestes oben | Must | ✅ |
| FR-11 | Agent liest Gebote am Telefon vor (`getBids` per Anrufernummer) | Should | ✅ Backend, Tool im Portal offen |
| FR-12 | Postausgang: jede SMS und Mail sichtbar, auch im Trockenlauf | Should | ✅ API |
| FR-13 | Künftiges Erntejahr = „Vertragsanfrage“ in Mail und Seiten | Could | ✅ |
| FR-14 | **Zuschlag** durch den Pflanzer (Seite mit Bestätigung oder `acceptBid` am Telefon). Danach: Zuschlag-Mail mit Kontakt an den Käufer, Absage an die anderen, SMS an den Pflanzer, keine weiteren Gebote | Must | ✅ Backend, Tool `acceptBid` im Portal offen |
| FR-15 | **Sperrliste**: Abnehmer per `active: false` ausschließen | Could | ✅ API |
| FR-16 | Marktplatz-Listing (Lupulin Exchange) | Mock | offen |
| – | Gebot annehmen per SMS-Antwort, Verträge, Zertifikat, Zahlung | Won't | – |

### Nicht-funktional

| ID | Requirement |
|---|---|
| NFR-01 | Sprache für Pflanzer und deutsche Abnehmer: Deutsch. Für Abnehmer im Ausland: Englisch |
| NFR-02 | Vom aufgelegten Anruf bis zu den versendeten Anfragen unter 30 Sekunden |
| NFR-03 | Keine echten Mails an echte Firmen. Keine Secrets im Repo. Ohne Key Trockenlauf statt Fehler |
| NFR-04 | Telefonnummer und Preisidee des Pflanzers nie auf der Gebotsseite |
| NFR-05 | Handy-Seiten ohne Login und ohne JavaScript, lesbar auf kleinen Bildschirmen |
| NFR-06 | Jede Auswahl hat eine sichtbare Begründung. Keine unsichtbare Magie |
| NFR-07 | Ein Verkauf passiert nie aus Versehen: Bestätigungsschritt auf der Seite, ausdrückliche Rückfrage am Telefon, nur mit der Nummer des Pflanzers |

### Datenmodell (umgesetzt)

`shared/types.ts`: `HopOffer` hat `status`. Neu sind `Buyer` (Kartei) und `OutboxMessage` (Postausgang). `BuyerMatch` hat jetzt `id`, `buyerId`, `buyerType` und die Gebotsfelder `bidEurPerKg`, `bidQuantityKg`, `bidNote`, `bidAt`. Status der Matches: `matched` = ausgewählt, `contacted` = angefragt, `replied` = Gebot da, `accepted` = Zuschlag, `declined` = abgesagt. Angebot: `neu`, `angefragt`, `verkauft`. Migration: `platform/migrations/0002_bids_and_buyers.sql`.

## 7. Story Map

**Situation:** Ein Pflanzer hat 2 t Perle über seine Vertragsmenge hinaus und will wissen, was er dafür bekommt.
**MVP-Frage:** Kommen wir live in unter 3 Minuten vom Anruf zu einem echten Gebot, das per SMS beim Pflanzer ankommt, und versteht die Jury, warum das besser ist als ein Anruf beim eigenen Händler?

| | 1. Melden | 2. Automatisch anfragen | 3. Gebote einsammeln | 4. Nachschauen | 5. Zuschlag |
|---|---|---|---|---|---|
| Wer | Pflanzer | System | Abnehmer → Pflanzer | Pflanzer | Pflanzer → alle |
| **DEMO** | Ruft an, Agent fragt alles ab und bestätigt | 3–5 Abnehmer aus der Kartei mit Begründung (inkl. Brauerei aus dem Umkreis), Mails an Test-Adressen, SMS an den Pflanzer | Zwei Test-Abnehmer bieten auf der Gebotsseite, je eine SMS | Pflanzer-Seite zeigt beide, bestes oben. Oder Anruf: Agent liest vor | „Annehmen“ → „Ja, verkaufen“: Zuschlag-Mail, Absage, SMS „Verkauft!“ |
| **MOCK** | – | Marktplatz-Listing (feste URL) | – | – | – |
| **LATER** | WhatsApp, Dialekt, Rückfragen | Gemini-Feinauswahl, Sperrliste pro Pflanzer, Vertragsvorschau als eigenes Produkt | Erinnerung an Abnehmer ohne Gebot | Gebote per SMS-Antwort annehmen | Zertifikat, Abwicklung, Provision |
| 💣 | A2 | – | A3 | – | A1, A3 |

## 8. Aufteilung für 6 Leute × 4 Stunden

Das Backend steht. Die Arbeit verschiebt sich auf Einrichten, Inhalte und Bühne.

| Wer | Macht | Fertig, wenn |
|---|---|---|
| P1 Voice | Telnyx-Tools `createOffer`, `getBids`, `acceptBid` anlegen, Prompt mit Rückfrage vor dem Verkauf, SMS-Absender klären | Anruf erzeugt Angebot. Zweiter Anruf liest Gebote vor und nimmt das beste nach Rückfrage an |
| P2 Backend | Migration 0002 live, Deploy, Secrets, optional Token-Schutz | Live-URL besteht den Ablauf aus `platform/README.md` |
| P3 Kartei & Matching | 10–15 Demo-Abnehmer mit eigenen Test-Adressen, Brauereien aus dem Umkreis importieren, optional Gemini-Begründung | Für „Perle, 2 t“ kommen 3–5 sinnvolle Vorschläge |
| P4 Outreach | Resend-Domain und Absender, Mail-Texte schärfen, Marktplatz-Mock | Mail kommt an einer Test-Adresse an |
| P5 Dashboard | Zum Zuschauen: Angebote, Anfragen, Gebote live, Postausgang. Zum Pflegen: Kartei mit Prioritäten und Sperrliste, „Brauereien im Umkreis“ | Auf dem Beamer lesbar, aktualisiert sich ohne Reload |
| P6 BizDev | 2–3 Anrufe nach Leitfaden, Pitch, Demo-Drehbuch | Pitch mit echtem Zitat, Demo zweimal geprobt |

**Zeitplan:** Ende Stunde 1: Ablauf auf der Live-URL mit `curl` einmal komplett durch. Ende Stunde 2: mit echtem Anruf und Dashboard. Stunde 3: polieren. Stunde 4: nur Proben und Puffer.

## 9. Was wir bewusst nicht bauen

Login und Accounts · Chat-Interface · eigener Marktplatz · Preisempfehlung durch KI · KI-Verhandlung · Annahme von Geboten, Verträge, Zahlung, Logistik · echte Mails an echte Firmen · Admin-Bereich.

Neue Idee im Team? Erst die Frage: **Was streichen wir dafür?**

## 10. Pitch-Logik

1. **Problem:** Strukturelle Überversorgung, Preise unter Herstellungskosten, Vertragsquote fällt auf 51 % in 2028 [2, 3, 6]. Betriebe geben auf [4].
2. **Normalfall:** Der Pflanzer ruft seinen Händler an und nimmt, was geboten wird. Preise gibt es nur auf Anfrage [6]. Marktplätze gibt es, aber Familienbetriebe listen dort nicht.
3. **Lösung:** Ein Anruf, mehrere Gebote. Wir ersetzen den Händler nicht, wir holen mehrere an den Tisch.
4. **Live-Demo:** Anruf → Anfragen gehen automatisch raus → Gebote kommen per SMS → Pflanzer nimmt das beste an → „Verkauft!“
5. **Ehrlich:** Überversorgung lösen wir nicht. Wir sorgen dafür, dass der Pflanzer für das, was verkäuflich ist, den besten Preis sieht. Marktplatz ist simuliert, Abwicklung läuft über die bestehenden Partner.
6. **Was wir gelernt haben:** X Gespräche, ein echtes Zitat.
7. **Ausblick:** Vertragsvorschau 2027/28 (Option C). Gleiches Muster für Spargel, Bergkäse, Holz.

## Quellen

1. Schwäbische Zeitung, „Die meisten Hopfenbauern geraten unter Druck …“, 16.04.2025: https://www.schwaebische.de/wirtschaft/hopfenbauern-geraten-unter-druck-doch-am-bodensee-ist-man-schlauer-ueberproduktion-3497672
2. Wolnzacher Woche, „Überproduktion bleibt bestehen“ (zum BarthHaas-Bericht), 27.07.2026: https://wolnzacher-woche.de/2026/07/27/ueberproduktion-bleibt-bestehen/
3. Wolnzacher Woche, „Eine der schlechtesten Hopfenernten“ (IGN-Hopfentag), 24.08.2026: https://wolnzacher-woche.de/2026/08/24/eine-der-schlechtesten-hopfenernten/
4. Wolnzacher Woche, „Kommentar: Der liebe Markt“, 31.08.2026: https://wolnzacher-woche.de/2026/08/31/kommentar-der-liebe-markt/
5. HVG, Bilanz und GuV 2024 im Lobbyregister des Bundestags: https://www.lobbyregister.bundestag.de/media/1b/be/681016/HVG-Bil-u-GuV-24-DinA-4.pdf
6. Deutscher Hopfenwirtschaftsverband, Marktberichte 2026: https://www.hopfen.de/wp-content/uploads/2026/07/26-07-27-Marktbericht-IHGC-Meeting_DEEN.pdf · Hopsteiner, Entscheidungsdaten 12/2025: https://cdn.hopsteiner.de/assets/cdn/service/guidelines/2025/251215_HOPF_Entscheidungsdaten_Broschuere_DE_final.pdf
7. Brewers Association, Lupulin Exchange und Yakima Chief Hops starten in Europa, 09/2025: https://www.brewersassociation.org/member-news/lupulin-exchange-and-yakima-chief-hops-collaborate-to-launch-market-platform-in-europe/
8. EU-Kommission, Hopfen: https://agriculture.ec.europa.eu/farming/crops/hops_de · Durchführungs-VO (EU) 2024/601: https://eur-lex.europa.eu/eli/reg/2024/00601/oj
9. Meininger's Craft, „Ein Hauch von Minze: Monroe“ (einziger Hallertauer Pflanzer der Sorte): https://www.meininger.de/de/meiningers-craft/ein-hauch-von-minze-monroe

Die Quellen 6 (Hopsteiner) und 5 sind nicht vollständig gelesen, wir stützen uns dort auf Suchzusammenfassungen. Die Unterseiten des Landkreises Kelheim und von Yakima Chief Hops waren nicht abrufbar.
