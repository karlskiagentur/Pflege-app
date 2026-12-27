// Erstes Laden nach der Anmeldung und beim Öffnen der App (Klienten- und Mitarbeiter-App).
//
// Fund Karl, 27.12.2026: Nach dem Login lud die Klienten-App und zeigte währenddessen „noch die alte Ansicht mit 4
// Reitern“; mit den Daten sprang sie um. Es waren drei Sprünge: für einen Augenblick die leere Startseite
// („Aufgaben (0 offen)“), dann vier statt fünf Reiter (ob es „News“ gibt, weiß die App erst mit den Daten), dann eine
// höhere Kopfzeile, weil der Name dazukam.
//
// Regel seitdem: Solange für das angemeldete Konto noch kein Abruf beendet ist, zeigt die App nichts, was sich gleich
// wieder ändert.
//   - Klienten-App: nur die ruhige Ladekarte (App.tsx, Ladekarte). Danach steht die App auf einmal fertig da.
//   - Mitarbeiter-App: Rahmen und Notrufnummern stehen sofort (Absicht: die braucht man auch ohne Netz), die Listen
//     zeigen „wird geladen“ statt „keine Einsätze“.
//   - Ist der erste Abruf beendet, auch mit einem Fehler, erscheint die App – bei einem Fehler wie bisher mit dem
//     Hinweis „Verbindungsproblem“ und „Erneut versuchen“.
// Reine Funktion - testbar (tests/laden.test.mjs).

// So lange bleibt die Ladekarte höchstens stehen. Ein Abruf bricht von selbst nach 20 Sekunden ab (App.tsx, fetchData);
// diese Reserve greift nur, falls gar keiner läuft: Niemand darf hinter der Ladekarte hängen bleiben.
export const LADEKARTE_HOECHSTENS_MS = 25000;

export interface Ladestand {
  daten: boolean;             // es sind schon Daten da
  laeuft: boolean;            // ein sichtbarer Abruf läuft gerade
  konto: string | null;       // Konto, für das geladen wird; null = es wird nichts geladen
  fertigFuer: string | null;  // Konto, für das zuletzt ein Abruf beendet wurde (mit Daten oder mit einem Fehler)
}

/** true = es sind noch keine Daten da, und der erste Abruf läuft oder beginnt im selben Augenblick. */
export const ersteLadung = ({ daten, laeuft, konto, fertigFuer }: Ladestand): boolean =>
  !daten && (laeuft || (!!konto && fertigFuer !== konto));
