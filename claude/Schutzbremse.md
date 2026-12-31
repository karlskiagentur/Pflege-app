# Schutzbremse gegen Bots und Dauerklicken

Frage von Karl vom 30.12.2026: Kann jemand mit einem Bot, mit Dauerklicken oder dauerndem Einloggen über Nacht das
Kontingent leeren? Bis dahin: ja. Jede erfundene Anmeldung kostete eine Airtable-Abfrage, bei fünf pro Sekunde wäre ein
Monatskontingent (100.000) in knapp sechs Stunden weg gewesen. Über die offene Fehlermeldung ließ sich außerdem das
Tageskontingent der E-Mails (100) aufbrauchen – dann käme auch „Kunde nicht angetroffen" nicht mehr im Büro an.

Bedingung von Karl: **Das normale Verhalten von Klienten und Mitarbeitern darf nicht beeinträchtigt werden.**

## Was die Bremse tut

Sie zählt nur, was es im normalen Betrieb nicht gibt, und antwortet ab der Grenze, ohne Airtable zu fragen.

| Was | Ab wann | Was dann passiert |
|---|---|---|
| Erfundene Sitzungsschlüssel | 20 in 10 Minuten je Schnittstelle | „Bitte kurz erneut versuchen". Echte Nutzer kommen weiter durch, auch wer sich gerade neu anmeldet |
| Ein Konto lädt dauernd | 400-mal in 6 Stunden je Schnittstelle (60-mal, wenn etwas angelegt wird) | Pause für dieses Konto; neu anmelden hilft nicht |
| Dauerndes Einloggen | 20-mal dieselbe Nummer in 15 Minuten | „für 15 Minuten gesperrt" |
| Fehlversuche von einem Anschluss | 40 in 15 Minuten | „für 15 Minuten gesperrt". Eine Schulung mit 38 Mitarbeitern im selben WLAN läuft durch |
| Fehlversuche insgesamt | 150 in 15 Minuten | Neue Anmeldungen kurz nicht möglich; wer angemeldet ist, merkt nichts |
| Erfundene Datensatz-IDs (Push-Auslöser, Dienstplan-Druck) | 20 in 10 Minuten je Anschluss | abgewiesen; Airtable selbst und das Büro bleiben frei |
| `/api/health` | – | höchstens eine Abfrage je Minute |
| Alarm-Mails | gleiche alle 10 Minuten, 20 am Tag je Funktion | der Rest steht im Vercel-Log. „Kunde nicht angetroffen" ist nie begrenzt |

Zum Vergleich, Dezember 2026: höchstens 88 Aufrufe am ganzen Tag von einem Internetanschluss.

## Regeln

- **Nie „abgemeldet" antworten, wenn die Bremse greift.** `401` bzw. `unauthorized` wirft die Apps aus der Sitzung.
  Richtig ist `gebremst()` (Status 429, `sendError` macht daraus 503 „Bitte kurz erneut versuchen").
- **Sitzungen prüft nur `sitzung()` in `api/_lib.js`** (über `requireAuth`, `requireMitarbeiter` oder direkt). Wer in
  einer neuen Schnittstelle selbst nach `Session_Token` sucht, umgeht die Bremse – ein Test verhindert das.
- Neue Sitzungsschlüssel tragen ein Siegel (56 statt 40 Zeichen). Daran erkennt der Server ohne Abfrage, dass er sie
  selbst ausgestellt hat. Das Siegel ist nur ein Vorrang: Ob eine Sitzung gilt, entscheidet allein der Datensatz.
  Alte Sitzungen bleiben gültig, niemand muss sich neu anmelden.
- Internetadressen werden nur als gekürzter Prüfwert im Arbeitsspeicher gezählt, nie gespeichert und nie gemailt.
- Die Zähler gelten je laufender Funktion. Das genügt gegen Dauer-Angriffe; die Sperre davor ist die Vercel-Firewall
  (Anfragen je Adresse).

## Wenn die Mail „Die Schutzbremse hat gegriffen" kommt

Einmalig: nichts tun, die Bremse hat gearbeitet. Steht eine Nummer in der Mail, braucht vielleicht jemand Hilfe mit
seiner PIN. Kommt die Mail öfter: in Vercel beim Projekt „pflege-app" unter „Firewall" den „Attack Mode" für eine
Stunde einschalten. In dieser Zeit kommen aus Airtable keine Pushs an.

## Wo steht was?

| Datei | Inhalt |
|---|---|
| `api/_bremse.js` | Grenzen (`GRENZE`), Zähler, Siegel |
| `api/_lib.js` | Anwendung: `sitzung`, `anmeldungErlaubt`, `datensatzErlaubt`, `alarmErlaubt`, `bremseMelden` |
| `tests/schutzbremse.test.mjs` | Bot, Dauerklicken, Schulung im WLAN, Angriff von vielen Anschlüssen, Mails |
