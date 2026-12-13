# Zugangsbrief per E-Mail an das Büro

Wählt das Büro beim Klienten oder Mitarbeiter in der Spalte **„Zugangsbrief"** die Auswahl **„Senden"**,
geht der Zugangsbrief zur App (QR-Code, Anmelde-Nummer, PIN) als PDF-Anhang an
`info@wunschlos-pflege.de`. Vorgabe Karl vom 13.12.2026: Für genau diesen Brief an das eigene Postfach
des Pflegedienstes gilt die Regel „Briefe mit PIN nur lokal erzeugen" nicht mehr. Alles andere bleibt:
keine Namen, Anschriften oder PINs in Logs, Alarmen, Antworten, Prompts oder Beispielen.

## Ablauf – eine Spalte, vier Zustände

| „Zugangsbrief" | stellt ein | was dann geschieht |
|---|---|---|
| **Senden** | Büro | Automation „Zugangsbrief erstellen (Klient/Mitarbeiter)": Skript vermerkt „Brief wird erstellt …" und ruft `POST /api/zugangsbrief` |
| **Wird gesendet** | Server | Der Brief liegt im internen Feld `Zugangsbrief_PDF`. Automation „Zugangsbrief senden (Klient/Mitarbeiter)": E-Mail mit Anhang, danach Skript |
| **Gesendet** | Skript | Feld wieder leer, „Zugangsbrief Stand" = „Gesendet am … an info@wunschlos-pflege.de" |
| **Fehler** | Server, Skript oder Fehler-Zweig | Grund und nächster Schritt stehen in „Zugangsbrief Stand"; erneut „Senden" wählen |

Der Server stellt „Wird gesendet" erst ein, **nachdem** der Brief vollständig abgelegt ist – darauf (und
nicht auf das Erscheinen der Datei) wartet die Versand-Automation. Die E-Mail verschickt Airtable selbst;
es kommt kein weiterer Dienst ins Spiel.

## Dateien

| Datei | Zweck |
|---|---|
| `api/_zugang.js` | Regeln ohne PDF und Netz: Feld-IDs, PIN, Kunden-Nr, Name, Anrede, Anschrift |
| `api/_zugangsbrief.js` | Brief als PDF (pdf-lib, Layout des bisherigen Briefs), QR-Code (Paket `qr`) |
| `api/_brieflogo.js` | Logo im Briefkopf |
| `api/zugangsbrief.js` | Endpoint (interner Hook, `X-Hook-Secret`) |
| `airtable/zugangsbrief-erstellen.js` | Skript der beiden Automationen „Zugangsbrief erstellen (…)" |
| `airtable/zugangsbrief-versand.js` | Skript der beiden Automationen „Zugangsbrief senden (…)" – Schritt 2 und Fehler-Zweig |
| `tests/zugangsbrief.test.mjs` | Regeln, Brief gegen die Vorlage, QR-Code, Endpoint, beide Skripte, Grenzen |

## Regeln

- **PIN:** Eine vorhandene PIN bleibt. Nur wer keine hat, bekommt eine neue (6 Ziffern, kryptografisch
  gewürfelt, keine schwachen Muster). Sie wird gespeichert, der Datensatz noch einmal gelesen – im Brief
  steht immer, was wirklich gespeichert ist.
- **Klient:** Kunden-Nr in der Form „L" + Ziffern. Die Suche der Anmeldung (`api/patient-login.js`) muss
  genau diesen einen Klienten finden; sonst gibt es keinen Brief (doppelte Nummer).
- **Mitarbeiter:** nur mit Haken „Aktiv"; im Brief steht der volle Name (`Name_Vollständig`).
- **Was das Büro selbst beheben kann** (Name oder Nummer fehlt, Nummer doppelt, nicht aktiv): „Fehler" mit
  Klartext in „Zugangsbrief Stand", kein Alarm.
- **Technische Fehler:** Alarm an den Betreiber, „Fehler" in der Spalte, ein schon abgelegter Brief wird
  entfernt. War der Datensatz nicht lesbar, fasst der Server ihn nicht an – dann meldet der Fehler-Zweig
  der Automation.
- **Last:** Je Tabelle höchstens fünf Briefe gleichzeitig (Skript „erstellen"; mehr werden mit Hinweis
  abgelehnt). Der Server arbeitet Briefe nacheinander ab, höchstens vier Anfragen je Sekunde an Airtable
  (Limit fünf je Sekunde und Base – sonst 30 Sekunden Sperre für beide Apps).
- **Nichts geht an ein Gerät:** `api/app-data.js` entfernt die drei Felder und alles, was nach
  Zugangsbrief aussieht; der Endpoint antwortet nur mit Status.
- **QR-Code:** `APP_URL` in `api/_zugangsbrief.js`. Wird die App unter einer anderen Adresse erreichbar,
  dort umstellen (und `SERVER` im Skript „erstellen" prüfen).

## Automationen ändern

1. Skript im Repo ändern, Tests laufen lassen (`npm run build`).
2. Text in den Skript-Schritt der Automation übernehmen. Beim Skript „erstellen" bleibt in Airtable die
   Zeile `const HOOK_SCHLUESSEL = …` mit dem echten Schlüssel stehen – er steht nie im Repo.
3. Vorsicht im Editor: „Test ausführen" am E-Mail-Schritt verschickt eine echte E-Mail.

Die Felder stehen in beiden Skripten und in `api/_zugang.js` – ein Test hält sie gleich. Die Texte der
Fehler-Zweige („Der Brief konnte gerade nicht erstellt werden …", „Der Versand ist nicht sicher gelungen …")
stehen nur in den Automationen (Schritt „Datensatz aktualisieren").
