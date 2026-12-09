// Status-Karte auf der Startseite der Klienten-App: Sie zeigt die „Leistungsgruppe“ des Klienten – die Auswahl aus
// dem Reiter „Klienten“ des Büros (Pflegegrad 1–5, Verordnung §38, Privatversichert, Privatkunde).
// Reine Funktionen - testbar (tests/leistungsgruppe.test.mjs).
//
// Wunsch der Geschäftsleitung (09.12.2026): Die Spalte „Pflegegrad“ heißt künftig „Leistungsgruppe“ und hat weitere
// Auswahlen für Klienten, die anders abgerechnet werden.
//   - Umbenennung: Die App liest den neuen UND den alten Spaltennamen. So kann dieser Stand live gehen, bevor die
//     Spalte in Airtable umbenannt wird – die Karte zeigt nie „-“, nur weil die Spalte anders heißt.
//   - Lange Bezeichnungen: „Privatversichert“ ist als ein Wort in der großen Schrift breiter als die Karte auf einem
//     schmalen Handy (320 px: Der Text ragte über den Kartenrand, das Kalender-Zeichen verschwand). Eine Bezeichnung
//     mit einem langen Wort steht deshalb kleiner da; ein noch längeres Wort bricht um, statt überzulaufen.
//   - Alle bisherigen Bezeichnungen („Pflegegrad 1“ … „Pflegegrad 5“, „-“) sehen exakt aus wie vorher.

export const LEISTUNGSGRUPPE_FELD = 'Leistungsgruppe';
export const PFLEGEGRAD_FELD = 'Pflegegrad';   // Name der Spalte bis zur Umbenennung
// Auch eine später noch einmal umbenannte Spalte zählt, solange eines der beiden Wörter im Namen bleibt.
const SPALTEN_MUSTER = /leistungsgruppe|pflegegrad/i;

// Ab so vielen Zeichen gilt ein Wort als lang: „Pflegegrad“ und „Verordnung“ (10) und „Privatkunde“ (11) passen
// in der großen Schrift, „Privatversichert“ (16) nicht.
export const LANGES_WORT_AB = 12;

// Schrift und Zusätze der Karte. Die kurze Form ist die bisherige – unverändert.
export const STATUS_SCHRIFT = 'text-3xl font-black';
export const STATUS_SCHRIFT_LANG = 'text-xl font-black [overflow-wrap:anywhere]';
export const STATUS_HUELLE_LANG = 'min-w-0';
export const STATUS_ZEICHEN_LANG = 'shrink-0 ml-3';

export interface StatusKarte {
  text: string;                 // Anzeige; ohne Eintrag „-“
  lang: boolean;                // enthält ein langes Wort
  schrift: string;              // Klassen der Überschrift
  huelle: string | undefined;   // Klassen des Textblocks (kurz: keine – wie bisher)
  zeichen: string | undefined;  // Klassen des Kalender-Zeichens (kurz: keine – wie bisher)
}

// Airtable liefert eine Auswahl als Text, über manche Wege als Objekt { name } oder als Liste.
const text = (v: unknown): string => {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.map(text).find(Boolean) || '';
  if (v && typeof v === 'object') return text((v as { name?: unknown }).name);
  return '';
};

const istObjekt = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

// Erster eingetragener Wert: zuerst „Leistungsgruppe“, dann „Pflegegrad“, dann jede weitere passende Spalte.
const ausFeldern = (f: Record<string, unknown>): string => {
  const weitere = Object.keys(f).filter((k) => k !== LEISTUNGSGRUPPE_FELD && k !== PFLEGEGRAD_FELD && SPALTEN_MUSTER.test(k)).sort();
  for (const k of [LEISTUNGSGRUPPE_FELD, PFLEGEGRAD_FELD, ...weitere]) {
    const t = text(f[k]);
    if (t) return t;
  }
  return '';
};

/**
 * Leistungsgruppe eines Klienten; '' = nicht eingetragen.
 * Der Datensatz kommt wie von Airtable ({ id, fields }) oder schon ausgepackt (Felder direkt am Objekt).
 */
export function leistungsgruppe(klient: unknown): string {
  if (!istObjekt(klient)) return '';
  return ausFeldern(klient) || (istObjekt(klient.fields) ? ausFeldern(klient.fields) : '');
}

// Längstes Wort einer Bezeichnung. Umbrechen kann der Browser an Leerzeichen und hinter einem Bindestrich.
// (Bewusst ohne „Lookbehind“ im Muster: Ältere iPhones können das nicht lesen – die App bliebe dort leer.)
const laengstesWort = (s: string): number => s.replace(/[-–]/g, '$& ').split(/\s+/).reduce((n, w) => Math.max(n, w.length), 0);

/** Anzeige der Status-Karte: Text (ohne Eintrag „-“) und die Klassen für Textblock, Überschrift und Kalender-Zeichen. */
export function statusKarte(klient: unknown): StatusKarte {
  const anzeige = leistungsgruppe(klient) || '-';
  const lang = laengstesWort(anzeige) >= LANGES_WORT_AB;
  return lang
    ? { text: anzeige, lang, schrift: STATUS_SCHRIFT_LANG, huelle: STATUS_HUELLE_LANG, zeichen: STATUS_ZEICHEN_LANG }
    : { text: anzeige, lang, schrift: STATUS_SCHRIFT, huelle: undefined, zeichen: undefined };
}
