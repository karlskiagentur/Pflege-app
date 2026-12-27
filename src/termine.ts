// Besuchs-Planer der Klienten-App: Welche Termine stehen an, und was zeigt die Karte eines Termins?
// Reine Funktionen - testbar (tests/termine.test.mjs).
//
// Meldung der Geschäftsleitung (29.11.2026): Eine Klientin konnte eine Terminanfrage des Büros weder annehmen
// noch ablehnen - die App zeigte „Warten auf Rückmeldung“ ohne Knöpfe. Ursache: Die Klienten-App hielt jeden
// Termin mit Status „Anfrage“ für einen eigenen Wunschtermin des Klienten (so wurden Wunschtermine früher im
// Dienstplan angelegt). Im Dienstplan heißt „Anfrage“ aber: Das Büro fragt den Klienten, ob der Termin passt
// (Mitarbeiter-App „Neue Anfrage“, Dienstplan-PDF „Rückmeldung des Klienten ist noch offen“). Wunschtermine aus
// der App stehen heute in der Tabelle „Terminanfragen“, nicht im Dienstplan.
//
// Karte eines Termins:
//   - „Anfrage“ des Büros (mit Uhrzeit), „Geplant“ oder leer: Knöpfe „Termin ok“ / „Termin ändern“.
//   - „Änderungswunsch“ und alter Wunschtermin des Klienten (Status „Anfrage“ ohne Uhrzeit, Tätigkeit
//     „Terminanfrage App“ oder Notiz „Wunschtermin: …“): „Warten auf Rückmeldung“ - das Büro ist dran.
//   - „Bestätigt“: „Termin angenommen“.
//   - „Abgesagt“: „Termin abgesagt“, keine Knöpfe - „Termin ok“ hätte den abgesagten Termin wieder auf
//     „Bestätigt“ gesetzt (der Server lehnt das zusätzlich ab, api/service-submit.js).

export type TerminKarte = 'angenommen' | 'abgesagt' | 'wartet' | 'antworten';

// Airtable liefert Werte mal als Text, mal als Auswahl-Objekt { name }, mal als Liste.
const text = (v: unknown): string => {
  if (Array.isArray(v)) return text(v[0]);
  if (v && typeof v === 'object') return text((v as { name?: unknown }).name);
  return v === undefined || v === null ? '' : String(v);
};

// Feld eines Termins: direkt am Objekt (so legt die App die Termine ab) oder unter „fields“ (Airtable).
const feld = (t: unknown, name: string): string => {
  if (!t || typeof t !== 'object') return '';
  const o = t as Record<string, unknown> & { fields?: Record<string, unknown> };
  if (o[name] !== undefined) return text(o[name]).trim();
  if (o.fields && typeof o.fields === 'object' && o.fields[name] !== undefined) return text(o.fields[name]).trim();
  return '';
};

/** Alter Wunschtermin des Klienten im Dienstplan: „Anfrage“ ohne Uhrzeit, Tätigkeit „Terminanfrage App“ oder Notiz „Wunschtermin: …“. */
export function eigenerWunschtermin(t: unknown): boolean {
  if (feld(t, 'Status') !== 'Anfrage') return false;
  return !feld(t, 'Uhrzeit') || feld(t, 'Tätigkeit') === 'Terminanfrage App' || feld(t, 'Notiz_Patient').includes('Wunschtermin:');
}

/** Fragt das Büro den Klienten, ob der Termin passt? (Status „Anfrage“, kein alter Wunschtermin) */
export function anfrageVomBuero(t: unknown): boolean {
  return feld(t, 'Status') === 'Anfrage' && !eigenerWunschtermin(t);
}

// Wartet der Termin auf eine Antwort des Büros? Solche Termine stehen immer bei den anstehenden.
const wartetAufBuero = (t: unknown): boolean => feld(t, 'Status') === 'Änderungswunsch' || eigenerWunschtermin(t);

/**
 * Was die Karte eines Termins zeigt. gerade.bestaetigt / gerade.geaendert: in der App eben getippt, die
 * Daten sind noch nicht neu geladen.
 */
export function terminKarte(t: unknown, gerade: { bestaetigt?: boolean; geaendert?: boolean } = {}): TerminKarte {
  const status = feld(t, 'Status');
  if (status === 'Abgesagt') return 'abgesagt';
  if (gerade.bestaetigt || status === 'Bestätigt') return 'angenommen';
  if (gerade.geaendert || wartetAufBuero(t)) return 'wartet';
  return 'antworten';
}

/**
 * Text des Büros zu einem Terminvorschlag (Antwort auf eine Terminanfrage, api/_terminantwort.js): Er steht auf der
 * Karte, solange der Termin angeboten oder angenommen ist. Wartet der Klient auf eine neue Antwort oder ist der
 * Termin abgesagt, gehört der Text zu einem überholten Vorschlag und bleibt weg.
 */
export function textVomBuero(t: unknown, karte: TerminKarte): string {
  return karte === 'antworten' || karte === 'angenommen' ? feld(t, 'Text an Klient') : '';
}

/**
 * Eben getippte Antworten („Termin ok“, „Termin ändern“) überbrücken nur die Zeit, bis der Termin neu geladen ist. Ab dem
 * ersten Abruf, der NACH dem Speichern begonnen hat, gilt wieder allein der Stand des Servers – sonst bliebe ein neuer
 * Vorschlag des Büros in einer noch geöffneten App auf „Warten auf Rückmeldung“ stehen, ohne Knöpfe.
 * gespeichert: Einsatz-ID -> Zeitpunkt, zu dem der Server die Antwort bestätigt hat. Ergebnis: die überholten IDs.
 */
export function ueberholteAntworten(gespeichert: Record<string, number>, abrufBeginn: number): string[] {
  return Object.keys(gespeichert).filter((id) => gespeichert[id] <= abrufBeginn);
}

const zeitpunkt = (t: unknown): number => {
  const z = feld(t, 'Uhrzeit');
  return z ? new Date(z).getTime() : NaN;
};

/** Steht der Termin an (oben im Planer)? Wartende immer, sonst ab heute 0:00 Uhr (heute = Tagesbeginn). */
export function terminAnstehend(t: unknown, heute: Date): boolean {
  if (wartetAufBuero(t)) return true;
  const ms = zeitpunkt(t);
  return Number.isFinite(ms) && ms >= heute.getTime();
}

/** Vergangener Termin (unter „Vergangene Besuche“): Uhrzeit vor heute 0:00 Uhr, wartet nicht aufs Büro. */
export function terminVergangen(t: unknown, heute: Date): boolean {
  if (wartetAufBuero(t)) return false;
  const ms = zeitpunkt(t);
  return Number.isFinite(ms) && ms < heute.getTime();
}
