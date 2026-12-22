# News in der Klienten-App: Reiter „News" und Banner auf der Startseite

Wunsch der Geschäftsleitung vom 14.12.2026: ein Bild als Info-Banner auf der Startseite (Zusatzleistungen, Aktuelles)
und ein eigener Reiter ganz rechts, in dem z. B. ein Flyer in voller Breite steht – mit einem Knopf darunter. Ein
Tipp auf den Banner der Startseite öffnet den Reiter. Kein Bild darf abgeschnitten oder verzerrt werden. Ergänzung vom
selben Tag: je Eintrag ein zweites Bild, das unter dem ersten steht – auf der Startseite wie im Reiter. Seit dem
15.12.2026 trennt ein sichtbarer Steg die beiden Bilder (vorher nur 4 Punkte Abstand – zwei Flyer wirkten wie ein Bild).

## Was die Klienten sehen

| Ort | Inhalt |
|---|---|
| Fußleiste | Fünfter Reiter **„News"** ganz rechts – nur solange mindestens ein Eintrag läuft. Roter Punkt, bis der Reiter geöffnet wurde. Ohne laufenden Eintrag sieht die App aus wie bisher (vier Reiter). |
| Startseite | Abschnitt **„Aktuelles & Angebote"** unter den Aufgaben, über den Stammdaten: der neueste Eintrag mit seinen Bildern (bis zu zwei, untereinander mit Steg), Titel, erstem Absatz und Fußnoten. Ein Tipp öffnet den Reiter „News". |
| Reiter „News" | Alle laufenden Einträge, der neueste zuerst (höchstens 10): die Bilder in voller Breite untereinander mit Steg (bis zu zwei), Titel, ganzer Text, mit Telefonnummer der Knopf **„Anrufen"**. Der Reiter öffnet immer von oben. |

Die Mitarbeiter-App kennt keine News. Es gibt keinen Push, keine Automation und keinen Schreibzugriff.

## Was das Büro pflegt: Tabelle „News" (`tblWPPQTY8DJzieB9`)

| Spalte | Bedeutung |
|---|---|
| Titel | Überschrift unter den Bildern (darf leer bleiben). |
| Status | **Entwurf** (unsichtbar) · **Anzeigen** (läuft) · **Beendet** (unsichtbar, bleibt als Nachweis stehen). Die drei Bezeichnungen nicht umbenennen. |
| Bild | Erstes Bild für den Reiter, z. B. der Flyer. JPG oder PNG (kein PDF). |
| Bild 2 | Optional: zweites Bild für den Reiter, unter dem ersten (mit Steg). |
| Bild Startseite | Optional: eigenes erstes Bild für die Startseite, am besten im Querformat. |
| Bild Startseite 2 | Optional: zweites Bild für die Startseite, unter dem ersten (mit Steg). |
| Text | Optional. Eine Leerzeile trennt Absätze; eine Zeile, die mit `*` beginnt, wird klein als Fußnote gesetzt. |
| Telefon | Optional. Mit einer gültigen Nummer erscheint im Reiter der Knopf „Anrufen". |
| Anzeigen bis | Optional: letzter Tag. Danach verschwindet der Eintrag von selbst. |

Regeln für die Bilder je Ort (Reiter: „Bild"/„Bild 2", Startseite: „Bild Startseite"/„Bild Startseite 2"):

- Platz 1 ist die erste Bilddatei der ersten Spalte, Platz 2 die erste Bilddatei der zweiten Spalte. Ist die zweite
  Spalte leer und liegen in der ersten zwei Bilddateien, zählt die zweite Datei als zweites Bild. Mehr als zwei Bilder
  je Ort zeigt die App nie.
- Sind beide Startseiten-Spalten leer, zeigt die Startseite die Bilder des Reiters (in kleinerer Fassung). Sind
  „Bild" und „Bild 2" leer, zeigt der Reiter die Bilder der Startseite. Sobald ein Ort ein eigenes Bild hat, zeigt er
  nur seine eigenen – wer auf der Startseite genau ein Bild will, lässt „Bild Startseite 2" leer.

Eine Änderung steht spätestens nach einer Minute in der App – beim nächsten Öffnen oder wenn jemand nach mehr als
10 Minuten in die App zurückkehrt. Einträge werden nicht gelöscht, sondern auf „Beendet" gestellt.

## Bilder: nie beschnitten, nie verzerrt

- Die App zeigt jedes Bild in voller Breite der Karte; die Höhe folgt dem Bild (`NEWS_BILD_KLASSEN` in
  `src/news.ts`: `w-full h-auto`, kein `object-cover`, keine feste Höhe). Ein Querformat wird flach, ein Hochformat
  entsprechend höher – auch auf der Startseite. Zwischen zwei Bildern liegt ein sichtbarer Steg: ein beiges Band über
  die ganze Kartenbreite (16 Punkte, `NEWS_STEG_KLASSEN`), die zugewandten Bildecken gerundet wie die Karte
  (`bildKlassen`) – jedes Bild wirkt wie ein eigenes Blatt. Ein einzelnes Bild bleibt ohne Steg und ohne Rundung;
  lädt eines von zwei Bildern nicht, steht das andere allein. Die Rundung nimmt nur die äußersten Ecken, wie die
  Karte oben – kein Inhalt wird abgeschnitten.
- Der Server (`bilderAus`/`ortBilder` in `api/_news.js`) schickt je Bild das Original oder eine von Airtable
  verkleinerte Fassung. Eine Vorschau zählt nur, wenn ihre Maße zum Original passen (gleiches Seitenverhältnis, auch
  um 90° gedreht wie bei Handyfotos) – sonst bleibt es beim Original: lieber mehr Daten als ein möglicherweise
  beschnittenes Bild.
- Zielbreiten: Reiter 1000, Startseite 640 Bildpunkte (die Bilder der Startseite laden bei jedem Öffnen der App).
- Formate, die nicht jedes Handy zeigt (HEIC, TIFF, AVIF, SVG), gehen nur als Vorschau an die App. PDF und andere
  Dateien zählen nicht als Bild – der Eintrag erscheint dann ohne dieses Bild.
- Breite und Höhe gehen mit an die App: Der Platz ist reserviert, bevor das Bild geladen ist (nichts springt).

## Technik

- **Server:** `api/_news.js` liest die Tabelle über Feld-IDs (Abfrage, Formel und Antwort) – Spalten dürfen umbenannt
  werden. `api/app-data.js` liefert `news` nur zusammen mit den Mitteilungen (`?mitteilungen=1`: App-Start, Tipp auf
  einen Push, Rückkehr nach mehr als 10 Minuten), gelesen **nach** den Mitteilungen – nie mehr gleichzeitige
  Airtable-Abfragen als bisher.
- **Kosten:** höchstens ein Airtable-Aufruf je Laden mit Mitteilungen. News sind für alle Klienten gleich; eine
  Funktionsinstanz merkt sich die Liste eine Minute (`NEWS_MERKEN_MS`) – öffnen viele Klienten gleichzeitig die App,
  bleibt es bei einem Aufruf.
- **An das Gerät gehen nur Anzeige-Daten:** `id`, `key`, `titel`, `text`, `telefon`, `bilder` (Reiter), `bilderStart`
  (Startseite) – je Bild `id`, `url`, `breite`, `hoehe`; keine Dateinamen, kein Status, kein Enddatum.
- **App:** `src/news.ts` (reine Regeln), Bausteine `NewsBildAnzeige`, `NewsBilder`, `NewsBanner`, `NewsKarte` in
  `src/App.tsx`. „Angesehen" merkt sich das Gerät je Klient (`wl_pat_news_gesehen_<id>`, nur Schlüssel aus Eintrag und
  eigenen Bildern – ein neues oder zweites Bild gilt wieder als neu, eine Textkorrektur nicht).
- **Bild-Adressen von Airtable gelten rund 2 Stunden.** Sie kommen mit jeder Antwort neu und werden nirgends
  gespeichert. Jeder Reiterwechsel und jede Rückkehr in die App frischt die Daten auf (nach mehr als 10 Minuten samt
  News); ein Bild, das nicht lud, bekommt mit den frischen Daten einen neuen Versuch.

## Wenn etwas nicht geht

| Störung | Folge |
|---|---|
| Tabelle „News" nicht lesbar (gelöscht, Rechte, Airtable gestört) | Alle übrigen Startdaten kommen wie immer. Kein Reiter, kein Banner, kein Fehlerhinweis in der App. Eine Meldung an den Betreiber, höchstens einmal je Stunde. |
| Airtable lehnt die Abfrage ab (422, z. B. Spalte gelöscht) | Ein zweiter Versuch ohne Formel und Spaltenliste; gefiltert wird dann im Code. Die News bleiben sichtbar, der Betreiber bekommt eine Meldung. |
| Airtable überlastet (429) | Dieses Laden ohne News, keine Meldung – beim nächsten Laden wieder. |
| Ein Bild lädt nicht (Funkloch, Adresse abgelaufen, Datei defekt) | Dieses Bild fehlt, das andere rückt nach oben; Titel, Text und Knopf bleiben. Keine Meldung, kein Nachladen – ein Funkloch auf vielen Geräten darf weder Abfragen noch Alarm-Mails auslösen. |
| Unerwartete Daten (leere Zeile, falscher Typ, überlanger Text) | Werden übergangen oder gekürzt; die App stürzt nicht ab. |
| Das Video lässt sich nicht abspielen (Adresse abgelaufen, Funkloch, Datei defekt) | Ein Versuch mit frischen Adressen; danach ein ruhiger Hinweis mit „Erneut versuchen" in der Karte. Titel und Text bleiben. Meldung nur bei einem Problem mit der Datei, gedrosselt (siehe „Infovideo"). |
| In der Spalte „Video" liegt kein MP4 oder eine Datei über 25 MB | Der Eintrag steht ohne Video in der App; der Betreiber bekommt eine Meldung. |

## Infovideo (seit 21.12.2026)
Wunsch Karl: Kurzvideos in den News – das Video im Reiter „News", auf der Startseite nur ein kleiner Verweis.

- **Büro:** Spalte „Video" (`fldrztYuKWII5oLPb`, Anhang). Hinein kommt die App-Fassung des Videos (MP4 mit H.264,
  höchstens 25 MB) und – in dieselbe Zelle – ein Standbild (JPG/PNG). Am besten eine eigene Zeile je Video. Ohne
  Standbild nimmt die App das Vorschaubild von Airtable zum Video (falls vorhanden), sonst eine dunkle Fläche.
- **App-Fassung erzeugen** (MOV/HEVC vom iPhone spielt nicht jedes Android-Handy ab; Rohvideos sind zu groß):
  `ffmpeg -i roh.mov -c:v libx264 -preset slow -crf 22 -profile:v high -pix_fmt yuv420p -g 50 -c:a aac -b:a 96k
  -movflags +faststart -map_metadata -1 app.mp4` (größer als 720 × 1280: zusätzlich `-vf scale=720:-2`); Standbild:
  `ffmpeg -ss 1.5 -i roh.mov -frames:v 1 -q:v 3 standbild.jpg`. `+faststart` lässt das Video sofort anlaufen.
- **Reiter „News":** zuoberst in der Karte das Standbild mit großem Abspielknopf. Geladen wird erst nach dem Antippen
  (`preload="none"`, kein Autoplay) – wer das Video nicht ansieht, verbraucht dafür kein Datenvolumen. Es läuft mit Ton
  in der Karte, höchstens 70 % des Bildschirms hoch, nie beschnitten; nach dem Tipp rückt es ganz ins Bild über die
  Fußleiste. Immer nur ein Video zur selben Zeit; im Hintergrund hält es an.
- **Startseite:** für einen Eintrag mit Video nur der kleine Hinweis „Neues Infovideo" mit dem Titel (kein Bild, kein
  Abruf); ein Tipp öffnet den Reiter bei diesem Eintrag. Der große Banner zeigt den neuesten Eintrag **ohne** Video. Der
  Hinweis **bleibt stehen, solange der Eintrag läuft** – auch nachdem das Video angesehen wurde (Vorgabe Karl,
  21.12.2026 abends: „dauerhaft, bis der Chef etwas anderes will"; am ersten Abend verschwand er nach dem ersten
  Abspielen). Gibt es mehrere Einträge mit Video, gilt er dem neuesten. Weg ist er, sobald das Büro den Eintrag auf
  „Beendet" stellt oder das Video aus der Zeile nimmt. Auf dem Gerät wird dafür nichts gemerkt.
- **Typangabe:** Der Datei-Server von Airtable liefert hochgeladene Originaldateien ohne Videotyp
  (`binary/octet-stream`; Teilabrufe/206 kann er – gemessen am 21.12.2026). Die Adresse steht deshalb in einem
  `<source type="video/mp4">`: So weiß das Handy, vor allem das iPhone, was es abspielen soll.
- **Adressen von Airtable gelten rund 2 Stunden.** Scheitert das Abspielen, holt die App einmal frische Startdaten
  (neue Adresse) und spielt an derselben Stelle weiter. Erst wenn auch das scheitert, steht ein ruhiger Hinweis mit
  „Erneut versuchen" in der Karte. Gemeldet wird das nur, wenn es an der Datei liegt (Fehler 3/4 bei stehendem Netz),
  einmal je Gerät und Video; `/api/report-error` drosselt die Quelle `frontend/news-video` auf eine Mail je Stunde und
  Funktionsinstanz. Ein Funkloch meldet sich nicht.
- **Server (`api/_news.js`, `videoAus`):** an die App gehen nur Datei-ID, Adresse und Standbild. Anderes als MP4 oder
  mehr als 25 MB: Der Eintrag steht ohne Video in der App, der Betreiber bekommt eine Meldung (je Eintrag und Grund
  höchstens einmal je Stunde und Instanz). Der Schlüssel eines Eintrags ohne Video bleibt unverändert.
- **Service Worker:** Videos und Teilabrufe (Range) laufen nie über `sw.js` – iPhones brauchen Teilabrufe direkt vom
  Datei-Server (dessen Adressen enden nicht auf `.mp4`).
- **Vor der Freigabe prüfen:** In der Vercel-Preview (`VERCEL_ENV=preview`) stehen zusätzlich die Einträge mit Status
  „Entwurf", im Titel mit „[Entwurf]" gekennzeichnet. So lässt sich ein Video auf dem eigenen Handy ansehen, bevor es
  ein Klient sieht. Live sind Entwürfe nie sichtbar.
- **Verbrauch:** kein zusätzlicher Airtable-Aufruf (die Spalte kommt mit derselben Abfrage); kein Datenverkehr über
  Vercel (das Handy lädt direkt bei Airtable); Speicher: Anhang in Airtable.

## Tests

`tests/news.test.mjs`: Regeln des Servers, Bildauswahl und die Plätze der zwei Bilder je Ort, Telefonnummern, Abfrage
und Ersatzweg, Merkliste, Einbau in `/api/app-data` (ein Aufruf mehr, nie gleichzeitig mit den Mitteilungen), Regeln
und Einbau in der App.
Infovideo: Auswahl von Video und Standbild, Format und Größe, Schlüssel, Meldungen und ihre Drosselung, Entwürfe in
der Vercel-Preview, Regeln der Startseite (Banner/Hinweis), Einbau des Videos (lädt erst beim Antippen, zweiter Versuch
mit frischer Adresse, Meldung einmal je Gerät). `tests/sw.test.mjs`: Videos und Teilabrufe laufen nie über den Worker.

**Die Tests laufen auch im Build bei Vercel** (`npm run build` → `npm test`), und dort ist `VERCEL_ENV` gesetzt – in
einer Preview auf `preview`. Am 21.12.2026 hing ein Test der News an diesem Wert; die beiden Preview-Builds von PR #41
scheiterten (605 von 606), die Vorschau zum Prüfen des Videos gab es deshalb nie. Seitdem entfernen die Test-Hilfen
(`tests/_hilfen.mjs`) `VERCEL_ENV` vor jedem Test, und `tests/umgebung.test.mjs` hält das fest. Gegenprobe vor jeder
Auslieferung: `VERCEL_ENV=preview npm run build`.
