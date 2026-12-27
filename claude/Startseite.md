# Startseite vor der Anmeldung: „Rundum umsorgt"

Wunsch von Karl vom 26.12.2026: Beim Start der App soll vor der Anmeldung etwas Schönes, Bewegtes stehen (Anregung war
eine Bildschirmaufnahme einer anderen App). Farben, Anordnung und das Bild mit den Händen hat er am 27.12.2026 festgelegt.
Die Seite ersetzt die frühere Auswahl „Ich bin Klient / Ich bin Mitarbeiter". Das Anmeldeformular dahinter ist
unverändert – bis auf eine kleine Korrektur: Das Feld „Kunden-Nr" ragte auf jedem Handy rechts über den weißen Kasten
hinaus.

## Die Idee

Das Herz im Logo besteht aus einer Hand und einem Menschen. Beim Start finden beide zusammen – und im selben Augenblick
finden unten auf der Wolldecke zwei echte Hände zueinander. Dann gibt die Hand aus dem Logo die kleinen Dinge des Alltags
weiter: Haus, Tulpen, Putzeimer, Einkaufstüte, Wäsche, Buch, Kaffeetasse und Kochtopf legen sich wie ein Kranz rund um das
Herz. Darunter steht „Rundum ~~versorgt~~ umsorgt in Ihrem Zuhause"; die letzte Zeile wechselt (beim Einkaufen, beim
Kochen …) und das passende Ding hüpft. Unter den Händen stehen die beiden Knöpfe.

## Regeln

- **Farben: genau die Töne der bisherigen Anmeldung und des Logos, keine Abweichung.** Grund `#F9F7F4`, Schrift `#3A3A3A`,
  Knöpfe und Linien `#B5A48B`, großes Herz `#C9B99F` und `#EEDBBF` wie im Logo. Ein Test hält das fest. Bunt sind nur die
  kleinen Dinge, und auch die nur blass; Wolldecke und Ärmel liegen im Beige der App.
- **Niemand muss warten oder wischen.** Die beiden Knöpfe stehen vom ersten Augenblick an da und sind sofort bedienbar.
- Der Auftakt (rund 4 Sekunden) läuft einmal je App-Start. Wer aus dem Formular zurückkommt, sieht das fertige Bild.
- Die letzte Zeile läuft zweimal durch (rund 35 Sekunden), danach steht alles still – kein Akkuverbrauch im Leerlauf.
- Ist am Gerät „Bewegung reduzieren" eingestellt, steht sofort das fertige Bild da und nichts bewegt sich.
- Gezeigt wird nur, was der Pflegedienst auf seiner Website anbietet. **Bewusst nicht dabei:** Medikamente und
  Messgeräte (keine Behandlungspflege im Angebot), eine Klingel (sieht nach Notruf aus), eine Uhr (Minutenpflege).
- Wer angemeldet ist, sieht die Seite nicht und lädt nichts davon.
- Nichts kommt von fremden Servern; auf dem Gerät wird nichts gemerkt.

## Wo steht was?

| Datei | Inhalt |
|---|---|
| `src/startseite-regeln.ts` | Texte der wechselnden Zeile (`ZEILEN`), Gruß nach der Uhrzeit, Plätze der Dinge je Bildschirmhöhe |
| `src/Startseite.tsx` | Aufbau und Ablauf, das Herz als Vektor (aus `public/logo.png` nachgezeichnet) |
| `src/StartHaende.tsx` | die beiden Hände auf der Decke, in drei Ebenen |
| `src/startseite.css` | Gestaltung und Bewegungen (alle Klassen beginnen mit `wl-`) |
| `src/assets/start/` | 12 Bilder und 2 Schriften, zusammen rund 210 KB |
| `public/schriften-lizenz.txt` | Lizenz der Schriften Fredoka und Caveat (SIL OFL 1.1) – muss ausgeliefert werden |
| `tests/startseite.test.mjs` | Regeln, Farben, Anordnung auf allen Größen, Dateien, Einbau |

Die kleinen Dinge und die Wolldecke sind eigene 3D-Bilder. Die Hände stammen aus dem Bild, das Karl am 27.12.2026
geschickt hat (freigestellt, blasser, Ärmel im Ton der App).

**Text ändern:** in `src/startseite-regeln.ts` die Zeile in `ZEILEN` ändern und denselben Text in `tests/startseite.test.mjs`
nachziehen. Der Test hält die Beispiele fest, weil sie Leistungen des Pflegedienstes nennen. Die längste Zeile ist
„bei einer Tasse Kaffee" – länger sollte keine werden (320 Pixel breite Handys). Die Schrift enthält Buchstaben,
Ziffern und die üblichen Satzzeichen; die Handschrift der Sprechblase nur die Zeichen von „Guten Morgen!", „Guten
Tag!" und „Guten Abend!".

## Nach dem Anmelden: die Ladekarte

Bis die Daten da sind, zeigt die Klienten-App nur eine ruhige Karte mit Logo und „Ihre Daten werden geladen …" – dieselbe
Karte wie im Anmeldeformular, an derselben Stelle. Erst dann erscheint die App, auf einmal und fertig. Vorher stand beim
Laden schon eine leere App mit vier Reitern da und sprang mit den Daten um: fünf Reiter (ob es „News" gibt, steht erst mit
den Daten fest), höhere Kopfzeile mit Namen, Inhalt (Fund Karl, 27.12.2026). Dasselbe gilt beim Öffnen der App, wenn man
noch angemeldet ist.

- Regel: `src/laden.ts` · Karte: `Ladekarte` in `src/App.tsx` · Tests: `tests/laden.test.mjs`.
- Nach „Anmelden" bewegt sich nichts: Die Karte übernimmt die Höhe des Formulars, das Logo sitzt an derselben Stelle. Wer
  im Formular etwas über dem Logo ändert, zieht den Abstand in `Ladekarte` nach.
- Scheitert das Laden, erscheint die App mit „Verbindungsproblem" und „Erneut versuchen". Spätestens nach 25 Sekunden ist
  die Karte weg, auch wenn gar nichts antwortet.
- Die Mitarbeiter-App hat keine Ladekarte: Dort stehen Rahmen und Notrufnummern sofort da, die Listen zeigen „wird geladen".

## Wenn etwas ausfällt

- Ein Bild lädt nicht: Es fehlt still (bei den Händen immer das ganze Bild, nie nur eine Hälfte). Logo, Herz, Satz, Decke
  (als Fläche in Wollfarbe) und Knöpfe bleiben.
- Langsames Netz: Das Logo steht in der Mitte, die Knöpfe gehen; nach höchstens 3 Sekunden beginnt der Auftakt auch
  ohne Bilder.
- Kleine oder flache Bildschirme: weniger Dinge (8, 6, 4 oder keine), quer gehaltene Handys ohne die Hände, nie ein
  abgeschnittener Knopf.
