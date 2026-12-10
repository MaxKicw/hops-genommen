# Ablauf und Logik auf einer Seite

> Reference · Stand 2026-12-10 · Owns: was wann passiert, welche Informationen es braucht, wer was sieht · Update when: eine Regel ändert sich
>
> Das **Warum** steht in [`PRODUKT.md`](PRODUKT.md), die **Endpoints** in [`platform/README.md`](../platform/README.md). Hier steht nur das **Was**.

## Der Ablauf in 5 Schritten

| # | Schritt | Wer löst aus | Was passiert automatisch |
|---|---|---|---|
| 1 | **Melden** | Pflanzer ruft an | Agent fragt ab, bestätigt, legt das Angebot an |
| 2 | **Anfragen** | automatisch nach Schritt 1 | 3–5 Abnehmer werden ausgewählt und bekommen je eine Mail mit Gebotslink. Pflanzer bekommt eine SMS |
| 3 | **Einsammeln** | Abnehmer bietet | Gebot wird gespeichert, Pflanzer bekommt eine SMS |
| 4 | **Nachschauen** | Pflanzer | Handy-Seite oder Anruf, Agent liest vor |
| 5 | **Zuschlag** | Pflanzer nimmt ein Gebot an. **Die einzige Freigabe** | Käufer bekommt den Kontakt, alle anderen eine Absage, Pflanzer eine SMS. Angebot ist geschlossen |

## Welche Informationen es pro Schritt braucht

### 1. Melden (Anruf)

| Feld | Pflicht | Beispiel | Regel |
|---|---|---|---|
| Name | ja | „Huber, Hof in Wolnzach“ | Notfalls buchstabieren lassen |
| Telefonnummer | ja | Anrufernummer | Wird auf `+49…` vereinheitlicht. Darüber findet der Agent später die Angebote |
| Region | ja | Hallertau, Spalt, Hersbruck, Tettnang, Elbe-Saale | Bestimmt die Entfernung zu den Abnehmern |
| Sorte | ja | Perle, Herkules, Hallertauer Tradition | Bestimmt, welche Abnehmer passen |
| Menge | ja | 2.000 kg | In kg speichern. 1 Zentner = 50 kg |
| Erntejahr | ja | 2026 | **Liegt es in der Zukunft, ist es eine Vertragsanfrage** statt freier Ware |
| Form | ja | Dolden, Pellets T90, Extrakt | |
| Preisidee | nein | 3,00 €/kg | **Nur für den Pflanzer sichtbar**, nie für Abnehmer |

Der Agent wiederholt am Ende alles und fragt: „Stimmt das so?“ Erst dann legt er das Angebot an.

### 2. Anfragen (automatisch)

**Wer angefragt wird**, in dieser Reihenfolge:
1. Nur aktive Abnehmer aus der Kartei. Gesperrte (`active: false`) nie.
2. Nur wer die Sorte kauft. Eine leere Sortenliste heißt: kauft alle Sorten.
3. Sortiert nach Priorität A → B → C, dann wer die Sorte ausdrücklich führt, dann die kürzere Entfernung.
4. Höchstens 5. Wer für dieses Angebot schon angefragt ist, wird nie ein zweites Mal angefragt.

**Wer nicht angeschrieben werden kann:** Abnehmer ohne E-Mail, z. B. frisch importierte Brauereien. Sie werden ausgewählt und als „übersprungen“ gemeldet, aber nicht angeschrieben.

**Die Mail an den Abnehmer enthält:** Sorte, Menge, Erntejahr, Form, Region, „Vertragsanfrage“ falls zutreffend, und den persönlichen Gebotslink. **Sie enthält nicht:** Name, Telefonnummer und Preisidee des Pflanzers. Sprache: Deutsch für deutsche Abnehmer, sonst Englisch.

**SMS an den Pflanzer:** „Danke! Wir haben [Menge Sorte, Ernte, Form]. [N] Abnehmer sind angefragt, jedes Gebot kommt per SMS. Verkauft wird erst, wenn Sie ein Gebot annehmen. Alle Gebote: [Link]“

### 3. Einsammeln (Gebot)

| Feld | Pflicht | Regel |
|---|---|---|
| Preis €/kg | ja | Größer als 0, Komma oder Punkt |
| Menge kg | nein | Standard: die ganze angebotene Menge |
| Hinweis | nein | z. B. Abholung, Analyse, Zertifikat. Höchstens 500 Zeichen |

- Ein Abnehmer kann sein Gebot ändern, solange nicht verkauft ist. Es zählt das letzte.
- Abnehmer sehen keine anderen Gebote.
- **SMS an den Pflanzer** bei jedem Gebot: „Neues Gebot für Ihre [Sorte]: [Preis] für [Menge] von [Abnehmer] ([Typ]). Alle Gebote: [Link]“

### 4. Nachschauen

- **Handy-Seite** (Link aus der SMS, kein Login): Angebot inkl. Preisidee, alle Gebote, das höchste oben. Jedes Gebot hat einen Button „Dieses Gebot annehmen“.
- **Anruf:** Der Agent erkennt den Pflanzer an der Nummer und liest vor: „Für 2.000 kg Perle gibt es 2 Gebote. Das beste: 3,40 Euro pro Kilo von …“

### 5. Zuschlag

**Bedingungen:** Das Angebot ist noch nicht verkauft, das Gebot existiert und gehört zum Angebot dieses Pflanzers.

**Schutz gegen Versehen:** Auf der Seite gibt es einen Bestätigungsschritt („Wirklich verkaufen?“). Am Telefon nennt der Agent Käufer und Preis und fragt ausdrücklich nach. Das geht nur von der Nummer des Pflanzers.

**Danach passiert automatisch:**
- **Käufer:** Mail „Zuschlag“ mit Menge, Sorte, Preis und **jetzt erst** Name und Telefonnummer des Pflanzers für die Abwicklung.
- **Andere Bieter:** Mail „Vergeben“, ohne Preis und ohne Käufer.
- **Pflanzer:** SMS „Verkauft! [Menge Sorte] an [Käufer] zu [Preis]. [Käufer] meldet sich zur Abwicklung. Kontakt: …“
- **Angebot ist geschlossen:** keine neuen Gebote, kein zweiter Zuschlag, keine neuen Anfragen.

Abwicklung, also Lieferung, Zertifikat und Zahlung, läuft direkt zwischen Pflanzer und Käufer. Daran sind wir nicht beteiligt.

## Zustände

**Angebot:** `neu` → `angefragt` (mindestens eine Mail raus) → `verkauft` (Zuschlag)

**Anfrage an einen Abnehmer (Match):**

| Status | Bedeutung | Wird gesetzt durch |
|---|---|---|
| `matched` | ausgewählt, aber nicht angeschrieben (z. B. keine E-Mail) | Auswahl |
| `contacted` | Mail mit Gebotslink ist raus | Auswahl, wenn eine E-Mail da ist |
| `replied` | hat ein Gebot abgegeben | Gebot |
| `accepted` | hat den Zuschlag | Zuschlag |
| `declined` | ist raus, weil an jemand anderen verkauft wurde | Zuschlag |

## Wer sieht was

| Information | Pflanzer | Abnehmer vor Zuschlag | Käufer nach Zuschlag | Team (Dashboard) |
|---|---|---|---|---|
| Sorte, Menge, Jahr, Form, Region | ✅ | ✅ | ✅ | ✅ |
| Name und Telefon des Pflanzers | ✅ | ❌ | ✅ | ✅ |
| Preisidee des Pflanzers | ✅ | ❌ | ❌ | ✅ |
| Alle Gebote | ✅ | nur das eigene | nur das eigene | ✅ |
| Wer sonst angefragt ist | ❌ | ❌ | ❌ | ✅ |
| Alle SMS und Mails (Postausgang) | ❌ | ❌ | ❌ | ✅ |

## Kundenkartei: was ein Abnehmer braucht

| Feld | Pflicht | Wofür |
|---|---|---|
| Name, Typ (Händler, Genossenschaft, Marktplatz, Brauerei) | ja | Anzeige, Begründung |
| E-Mail | für Anfragen ja | Ohne E-Mail keine Anfrage |
| Priorität A/B/C | ja (Standard B, importierte Brauereien C) | Reihenfolge der Auswahl |
| Sorten | nein | Leer = kauft alle Sorten |
| Ort und Koordinaten | nein | Entfernung als Kriterium |
| Aktiv | ja | `false` = Sperrliste |
| Telefon, Notizen | nein | Info für den Pflanzer beim Zuschlag |

Brauereien aus der Umgebung kommen aus der Open Brewery DB (`GET /buyers/nearby`). Sie bringen Name, Ort, Telefon und Website mit, **aber keine E-Mail**. Die muss jemand ergänzen, bevor sie angefragt werden können.

## Offene Entscheidungen fürs Team

Im Code nicht festgelegt. Bitte bewusst entscheiden, nicht zufällig:

| Frage | Vorschlag für die Demo | Warum es wichtig ist |
|---|---|---|
| **Gebotsfrist:** Wie lange können Abnehmer bieten? | Keine Frist, der Pflanzer entscheidet | Ohne Frist wartet der Pflanzer evtl. ewig. Mit Frist braucht es eine Erinnerung |
| **Teilmengen:** Darf ein Abnehmer weniger als die ganze Menge kaufen, und darf der Pflanzer an mehrere verkaufen? | Gebote auf Teilmengen ja, Zuschlag nur an einen | Mehrere Käufer machen den Zuschlag deutlich komplizierter |
| **Kein Gebot:** Was passiert nach X Tagen ohne Gebot? | Nichts automatisch, im Pitch als Later | Hier müssten weitere Abnehmer nachgefragt werden (`request-bids`) |
| **Mindestpreis:** Soll die Preisidee Gebote darunter ausfiltern? | Nein, nur anzeigen | Ein Filter würde Information verstecken, die der Pflanzer sehen will |
| **Provision:** Wann und von wem? | Nur im Pitch, nicht im Produkt | Viability-Annahme, ungetestet |
| **Rücktritt:** Was, wenn der Käufer nach dem Zuschlag abspringt? | Manuell durchs Team | Bräuchte „Zuschlag zurücknehmen“ und eine Benachrichtigung der anderen |
