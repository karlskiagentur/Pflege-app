# Terminanfrage beantworten: ablehnen, Text mitgeben, neuen Termin zurücksenden

Wunsch der Geschäftsleitung vom 26.12.2026: „Ich brauch aber eine Option bei Terminanfragen das ich das
ablehnen kann oder einen Text hinzufügen kann und einen neuen Termin gleich zurücksenden kann".

Betroffen sind Anfragen, die Klienten in der App stellen („Termin anfragen" oder „Termin ändern"). Sie stehen
im Büro auf der Seite **„🔔 Klienten (Terminanfragen)"**. Was danach passiert – die Pflegekraft erfährt es erst
nach der Zusage –, steht in `Terminanfrage_Bestaetigung.md`.

## So geht es im Büro

1. In der Zeile eintragen, was der Klient bekommen soll: **Text an Klient**, **Neuer Termin am / von / bis**,
   **Mitarbeiter** (nur, was gebraucht wird).
2. **Zuletzt** in der Spalte **„Antwort an Klient"** wählen, was gesendet werden soll. Damit geht es raus.
3. Nach einigen Sekunden steht dort „Gesendet" oder „Nicht gesendet"; **„Stand der Antwort"** sagt im Klartext,
   was passiert ist oder was noch fehlt. Die Spalte „Status" setzt sich von allein.

Nur den **Status** von Hand umzustellen verschickt nichts.

| Auswahl | Klient | Dienstplan und Pflegekraft | Status |
|---|---|---|---|
| **Absage senden** | Nachricht auf der Startseite seiner App + Push: Wunschtermin nicht möglich, darunter der Text des Büros (ohne Text ein Standardsatz) | nichts; ein noch offener eigener Vorschlag wird „Abgesagt" | Abgelehnt |
| **Neuen Termin senden** | Karte im Planer mit Tag, Uhrzeit, Mitarbeiter und Text, „Termin ok" / „Termin ändern" + Push; roter Punkt am Reiter „Planer", bis er antwortet | Einsatz mit Status „Anfrage"; die Pflegekraft erfährt ihn erst nach der Zusage | In Bearbeitung |
| **Nur Text senden** | Text als Nachricht auf der Startseite + Push | nichts | Neu → In Bearbeitung, sonst unverändert |

Sagt der Klient zu, bestätigt das Büro den Termin selbst im Dienstplan („Bestätigt" + „Senden", z. B. nach einem
Anruf) oder möchte der Klient wieder ändern, steht die Zeile danach auf **„Übernommen"** und nennt den Grund.

### Was leer bleiben darf

| | Neue Anfrage | Es gibt schon einen Einsatz dazu (Terminänderung, berichtigter Vorschlag) |
|---|---|---|
| Tag, Uhrzeit | wie gewünscht | wie bisher |
| Ende | immer nötig | bisherige Dauer |
| Mitarbeiter | immer nötig | wie bisher |

Den Wunsch einfach übernehmen heißt also: „bis" und Mitarbeiter eintragen, „Neuen Termin senden". Der Klient
bestätigt ihn einmal in der App. Ohne Mitarbeiter geht kein Termin raus – sonst stünde nach der Zusage ein
Einsatz ohne Personal im Plan.

### Terminänderung („Termin ändern" in der App)

- **Neuer Termin:** Der bestehende Einsatz wird verschoben, nicht verdoppelt. Kannte die Pflegekraft ihn schon,
  bekommt sie „Einsatz wird verschoben … entfällt" (sonst stünde sie zur alten Zeit vor der Tür), nach der
  Zusage „Neuer Einsatz". Übernimmt jemand anderes, ist er für die bisherige „abgesagt".
- **Absage:** Der Termin gilt wieder wie vorher. Klient: „Ihr Termin bleibt wie geplant: …", Pflegekraft:
  „Einsatz bleibt wie geplant".
- Ist der Einsatz schon vorbei oder hat er eine Ist-Zeit, bleibt er unangetastet (Zeitnachweis); der neue
  Termin wird ein eigener Einsatz.

### Hinweise, bei denen nichts gesendet wird

„Bitte noch eintragen: …" · Termin liegt in der Vergangenheit · „bis" vor „von" · derselbe Termin wie bisher ·
„Nur Text senden" ohne Text · der Klient hat schon zugesagt (dann im Dienstplan auf „Abgesagt" stellen) · der
verknüpfte Einsatz gehört einem anderen Klienten · mehr als fünf Antworten auf einmal. Diese Hinweise lösen
keinen Alarm aus; das Büro behebt sie selbst und wählt noch einmal.

Bekommt der Klient keine Benachrichtigungen aufs Handy, wird trotzdem gesendet (die Antwort steht in seiner
App), und der Stand endet mit „Achtung: … bitte zusätzlich anrufen."

## Ablauf in der Technik

`Terminanfragen` (Auswahl) → Automation **„Antwort an Klient senden"** (`wflIwGisNUWeoJYZM`) →
`POST /api/push-event` `{ type: 'terminantwort', recordId }` → `api/_terminantwort.js` → Klient.

- **Der Aufruf trägt nur die ID.** Inhalt und Empfänger liest der Server aus der Zeile; ohne gewählten Auftrag
  passiert nichts. Deshalb braucht der Aufruf keinen Schlüssel.
- **Genau einmal:** Der Server stellt die Auswahl vor dem Senden auf „Wird gesendet". Ein zweiter Aufruf findet
  keinen Auftrag mehr. Der neue Einsatz ist von Anfang an mit der Anfrage verknüpft – auch eine Wiederholung
  nach einem Netzfehler legt keinen zweiten an.
- **Rücksicht auf Airtable** (5 Anfragen je Sekunde): Antworten laufen nacheinander mit 250 ms Abstand
  (`api/_takt.js`); je Antwort 5 Anfragen.
- **Absage und Text** werden ein Eintrag in „Mitteilungen" (Status gleich „Gesendet", nur dieser Klient). Er steht
  auch auf der Büroseite „✉️ Mitteilungen" – als Nachweis, was geschrieben wurde.
- **Der Text zum Terminvorschlag** steht in „Besuche", Spalte „Text an Klient". Er geht nie an die Mitarbeiter-App
  (`ohneKlientenText`) und wird geleert, sobald das Büro denselben Einsatz aus dem Dienstplan „sendet".
- **„Termin ok" gilt für die Uhrzeit auf der Karte.** Hat das Büro den Vorschlag inzwischen verschoben, antwortet
  der Server mit 409 (`grund: 'geaendert'`), und die App zeigt den neuen Termin.
- **Offene App:** Eben getippte Antworten überbrücken nur die Zeit bis zum nächsten Abruf (`ueberholteAntworten`);
  ein neuer Vorschlag hat sofort wieder Knöpfe.

### Wenn etwas nicht geht

| Störung | Zeile | Alarm |
|---|---|---|
| Airtable gestört vor dem Senden | „Nicht gesendet (…) technisch … noch einmal wählen" | ja |
| App nicht erreichbar | Fehler-Zweig der Automation: „Der Server war gerade nicht erreichbar …" | Fehlermail von Airtable |
| Gesendet, nur der Vermerk scheitert | wird nachgeholt, zuletzt durch die Automation | nur, wenn auch das scheitert |
| Push an den Klienten oder die Pflegekraft scheitert | „Gesendet" (die Antwort steht in der App) | bei technischen Fehlern |

Alarme, Logs und Antworten enthalten keine Namen, Gründe oder Texte.

## Airtable

Tabelle **Terminanfragen** (`tblabkgCUxZmRzz6h`), alle Felder über IDs angesprochen:

| Feld | ID |
|---|---|
| Text an Klient | `fldpbu7Muhujjj4JX` |
| Neuer Termin am / von / bis | `fldnpOenWojaKuNCJ` / `fldcMuoVDhuBULIwo` / `fldhWpTkj9robTa4I` |
| Mitarbeiter (Verknüpfung zu Personal) | `fldYfUcFogWR8tkeV` |
| Antwort an Klient (Auswahl) | `flduubRuRtNvVK8bQ` |
| Stand der Antwort | `fldn0Q1y4c3HVTgnN` |

Tabelle **Besuche** (`tblXJOSz4LaJCG10M`): „Text an Klient" (`fldt0SeBY0GBblcCh`, Name im Code – nicht umbenennen).
Büroseite: `pagoWWn9O9tatJHIi`.

**Reihenfolge beim Einschalten:** 1. Code live · 2. Automation einschalten · 3. Büroseite veröffentlichen. So
gibt es keinen Moment, in dem das Büro etwas wählt und nichts passiert.
**Abschalten:** Spalten auf der Büroseite ausblenden, dann die Automation ausschalten. Der Code tut ohne sie nichts.

## Dateien

| Datei | Zweck |
|---|---|
| `api/_terminantwort.js` | Regeln, Texte und Versand; `anfragenNachfuehren` schließt die Zeile nach der Antwort des Klienten |
| `api/_takt.js` | Abstand zwischen Airtable-Anfragen, Warteschlange (auch für `api/zugangsbrief.js`) |
| `api/push-event.js` | Typ `terminantwort`; „Senden" im Dienstplan leert einen alten Text und schließt die Zeile bei „Bestätigt" |
| `api/service-submit.js` | „Termin ok" / „Termin ändern": Uhrzeit prüfen, Zeile nachführen |
| `api/_push.js` | `pushAnKlient` |
| `api/_freigabe.js`, `api/ma-termine.js` | Text an den Klienten nie an die Mitarbeiter-App |
| `src/termine.ts`, `src/App.tsx` | Text auf der Karte, roter Punkt am „Planer", Hinweis bei geänderter Uhrzeit |
| `airtable/terminantwort-senden.js` | Skript der Automation (Schritt und Fehler-Zweig, zeichengleich) |
| `tests/terminantwort.test.mjs` | ganzer Weg mit Störungen, Zeitumstellung, Skript der Automation |
