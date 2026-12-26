# Terminanfrage: Die Pflegekraft erfährt es erst nach der Bestätigung

Meldung der Geschäftsleitung vom 14.12.2026: „Wenn ich den Klienten eine Anfrage sende und den zuständigen
Mitarbeiter hinzufüge, bekommt der Mitarbeiter auch die Meldung mit der Anfrage. Kannst du das so einstellen
dass der Mitarbeiter nur eine Meldung bekommt wenn der Klient bestätigt hat. Sonst kommen die Mitarbeiter
durcheinander".

**Regel:** Schickt das Büro einen Einsatz mit Status **„Anfrage"** ab („Push senden" = „Senden"), wird nur
der Klient gefragt. Die eingeplante Pflegekraft bekommt keine Meldung, und ein künftiger Einsatz steht noch
nicht in ihrer App. Sobald der Termin bestätigt ist, sieht sie ihn – und bekommt **genau eine** Meldung
„Neuer Einsatz".

Fragt umgekehrt ein Klient in der App nach einem Termin, kann das Büro direkt in der Zeile antworten (ablehnen,
Text mitgeben, neuen Termin zurücksenden): siehe `Terminanfrage_Antwort.md`. Ein so gesendeter Termin folgt ab
dann den Regeln hier.

## Ablauf

| Schritt | Klient | Pflegekraft |
|---|---|---|
| Büro: Status „Anfrage", Mitarbeiter eingetragen, „Senden" | Push „Terminanfrage: … Bitte in der App bestätigen oder ändern.", Karte mit „Termin ok" / „Termin ändern" | nichts: kein Push, kein Eintrag im Plan (ab morgen) |
| Klient tippt **„Termin ok"** | „Termin angenommen" | Push **„Neuer Einsatz"** (Klient, Tag, Uhrzeit), Einsatz im Plan mit „Neu" |
| Klient tippt „Termin ändern" | „Warten auf Rückmeldung" | weiter nichts (E-Mail ans Büro wie bisher) |
| Büro stellt nach einem Anruf auf „Bestätigt" **und „Senden"** | Push „Neuer Termin" bzw. „geändert" | Push „Neuer Einsatz", Einsatz im Plan |
| Büro stellt nur auf „Bestätigt" (ohne „Senden") | – | Einsatz im Plan (mit „Neu"), kein Push – wie bei jeder Änderung ohne „Senden" |
| Büro sagt die offene Anfrage ab | „Termin abgesagt" | nichts – sie hat nie davon erfahren (auch am Einsatztag keine abgesagte Karte) |

Das Büro bekommt wie bei jedem Push eine Info-Kopie: bei der Anfrage mit dem Vermerk „zugeteilter
Mitarbeiter erst nach der Bestätigung", bei der Zusage des Klienten „Info-Kopie: Termin bestätigt".

## Der Haken `MA_Meldung_offen`

Technisches Feld in „Besuche" (Kontrollkästchen, auf keiner Seite des Büros). Bedeutung: „Die Pflegekraft
weiß von diesem Einsatz noch nichts."

- **Gesetzt** von `api/push-event.js` beim „Senden" einer Anfrage – im selben Schreibzugriff wie „Gesendet",
  also bevor ein Push rausgeht.
- **Entfernt**, sobald die Pflegekraft Bescheid weiß: beim „Termin ok" des Klienten
  (`api/service-submit.js`, im selben Schreibzugriff wie der Status), beim „Senden" mit einem anderen Status
  (`api/push-event.js`) oder wenn der vom Büro bestätigte Einsatz an ihre App ausgeliefert wird
  (`api/ma-termine.js`).
- **Wirkung** (`api/_freigabe.js`): Solange der Haken steht und der Status nicht „Bestätigt" ist, läuft die
  Anfrage (`anfrageLaeuft`): kein Push an die Pflegekraft – auch keine Absage, kein Änderungswunsch –, und
  ein künftiger Einsatz fehlt in `/api/ma-termine`.
- Der Haken geht nie an Klienten (`api/app-data.js`). Die Apps lesen ihn nicht; die Regel gilt allein auf
  dem Server.

## Was bewusst so bleibt

- **Heute steht alles im Tagesplan** – auch eine offene Anfrage für heute (ohne Push). Der Plan des Tages
  muss stehen. Sagt das Büro eine solche Anfrage am selben Tag ab, bekommt die Pflegekraft „Einsatz
  abgesagt" (sie konnte sie im Tagesplan sehen), und der Einsatz bleibt als abgesagt stehen.
- **Einzige Ausnahme vom Tagesplan:** eine Anfrage, die schon vorher abgesagt wurde, ohne dass die
  Pflegekraft davon erfuhr. Sie erscheint auch am Einsatztag nicht als abgesagte Karte (außer das Büro
  trägt daran eine Abwesenheit wie „Krank" ein – dann gehört sie zur Abwesenheit der Pflegekraft).
- **Änderung eines bekannten Einsatzes:** Status „Anfrage" + Hervorhebung „Änderung" ohne Haken heißt: Die
  Pflegekraft kennt den Einsatz, das Büro verschiebt ihn. Sie erfährt die Änderung wie bisher sofort –
  sonst stünde sie zur alten Zeit vor der Tür.
- **Anfragen von vor dem Update** haben keinen Haken: Für sie ändert sich nichts.
- **Normale Termine** („Bestätigt" oder „Geplant" + „Senden"): unverändert Klient und Pflegekraft sofort.
- **Wird ein bekannter Einsatz erneut als Anfrage verschickt** (ohne „Änderung"), verschwindet er bis zur
  Bestätigung aus dem Plan der Pflegekraft (ab morgen) – er ist dann wieder offen.
- **Kopierte Zeilen:** Die Kopie einer offenen Anfrage übernimmt den Haken und bleibt eine Anfrage.
- **Der gedruckte Wochendienstplan** zeigt Anfragen weiter mit dem Vermerk „Anfrage" (Unterlage des Büros).

## Wenn etwas nicht geht

- **Feld fehlt oder wurde umbenannt** (Airtable antwortet 422): Die Anfrage läuft wie früher – die
  Pflegekraft wird sofort informiert –, der Betreiber bekommt einen Alarm. Nichts bleibt hängen.
- **Push an die Pflegekraft scheitert nach „Termin ok":** Die Zusage des Klienten ist gespeichert und er
  bekommt „Termin angenommen"; der Betreiber bekommt einen Alarm. Die Meldung wartet höchstens sechs
  Sekunden (`MELDE_FRIST_MS`).
- Alarme, Logs und Antworten enthalten keine Namen.

## Dateien

| Datei | Zweck |
|---|---|
| `api/_freigabe.js` | Regel: `MELDUNG_OFFEN`, `meldungOffen`, `anfrageLaeuft`, `fuerMitarbeiterSichtbar`, `vorAbsageSichtbar` |
| `api/push-event.js` | „Senden": Anfrage nur an den Klienten, Haken setzen oder entfernen; Absage nur, wenn die Pflegekraft den Einsatz vorher sehen konnte |
| `api/_bestaetigung.js` | Meldung nach „Termin ok" (`nachBestaetigungMelden`), Haken abhaken (`meldungenAbhaken`) |
| `api/service-submit.js` | „Termin ok": Status und Haken speichern, dann melden |
| `api/ma-termine.js` | laufende Anfragen ausblenden, erledigte Haken entfernen |
| `api/_push.js` | Texte für die Pflegekraft (`mitarbeiterEinsatzText`, von `push-event.js` hierher verlegt) |
| `api/app-data.js` | Haken nie an Klienten |
| `tests/anfrage-bestaetigung.test.mjs` | Regel, „Senden", „Termin ok", Abruf, Störungen, ganze Abläufe |

Keine neue Automation, kein neuer Aufruf-Typ, keine Änderung an den Apps.
