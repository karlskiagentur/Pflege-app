// Reiter „Abwesenheit“ der Mitarbeiter-App (Wunsch Karl 29.11.2026, vorher „Urlaub“): Urlaub beantragen
// oder krank melden. Reine Funktionen für Texte und Prüfungen – testbar (tests/abwesenheit.test.mjs).
//
// - Urlaub: Urlaubstage = Kalendertage ohne gesetzliche Feiertage (Baden-Württemberg, api/_feiertage.js);
//   die Feiertage stehen dabei, damit klar ist, warum sie fehlen.
// - Krank: jeder Kalendertag zählt.
// - Das Büro entscheidet im Interface wie bisher über „Status“: Genehmigt = steht im Dienstplan (Automation
//   „Urlaubsantrag → Dienstplan“). Bei Krank heißt das für die Pflegekraft „Eingetragen“.
import { abwesenheitTage, MAX_TAGE } from '../api/_feiertage';

export const ABWESENHEIT_ARTEN = ['Urlaub', 'Krank'] as const;
export type AbwesenheitArt = typeof ABWESENHEIT_ARTEN[number];

/** Art eines Eintrags aus der Liste: „Krank“ oder sonst „Urlaub“ (ältere Einträge haben keine Art). */
export const artVon = (v: unknown): AbwesenheitArt => (v === 'Krank' ? 'Krank' : 'Urlaub');

const kurz = (ymd: string) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.`;

/** Status, wie ihn die Pflegekraft liest: bei Krank „Gemeldet“ / „Eingetragen“ / „Nicht eingetragen“. */
export function statusText(art: unknown, status: unknown): string {
  const s = typeof status === 'string' && status.trim() ? status.trim() : 'Beantragt';
  if (artVon(art) !== 'Krank') return s;
  if (s === 'Beantragt') return 'Gemeldet';
  if (s === 'Genehmigt') return 'Eingetragen';
  if (s === 'Abgelehnt') return 'Nicht eingetragen';
  return s;
}

/** Farbe des Status-Schildes: grün = steht im Dienstplan, rot = abgelehnt, sonst offen (gelb). */
export function statusFarbe(status: unknown): 'gruen' | 'rot' | 'offen' {
  if (status === 'Genehmigt') return 'gruen';
  if (status === 'Abgelehnt') return 'rot';
  return 'offen';
}

/**
 * Tage eines Eintrags für die Liste, z. B. { haupt: '7 Urlaubstage', zusatz: 'ohne Feiertage: 25.12., 26.12.' }
 * oder { haupt: '3 Tage krank', zusatz: '' }. Ungültiger Zeitraum: haupt = ''.
 */
export function tageText(art: unknown, von: unknown, bis: unknown): { haupt: string; zusatz: string } {
  const a = artVon(art);
  const t = abwesenheitTage(a, von, bis);
  if (!t.gueltig) return { haupt: '', zusatz: '' };
  if (a === 'Krank') return { haupt: `${t.tage} ${t.tage === 1 ? 'Tag' : 'Tage'} krank`, zusatz: '' };
  const haupt = `${t.tage} ${t.tage === 1 ? 'Urlaubstag' : 'Urlaubstage'}`;
  if (t.feiertage.length === 0) return { haupt, zusatz: '' };
  const liste = t.feiertage.map((f) => kurz(f.datum)).join(', ');
  return { haupt, zusatz: `ohne ${t.feiertage.length === 1 ? 'Feiertag' : 'Feiertage'}: ${liste}` };
}

/** Hinweis unter dem Formular, solange der Zeitraum stimmt, z. B. „Das sind 7 Urlaubstage. …“; sonst ''. */
export function vorschauText(art: unknown, von: unknown, bis: unknown): string {
  const a = artVon(art);
  const t = abwesenheitTage(a, von, bis);
  if (!t.gueltig) return '';
  if (a === 'Krank') return `Krank für ${t.tage} ${t.tage === 1 ? 'Tag' : 'Tage'}. Das Büro bekommt deine Meldung sofort.`;
  const satz = `Das ${t.tage === 1 ? 'ist 1 Urlaubstag' : `sind ${t.tage} Urlaubstage`}.`;
  if (t.feiertage.length === 0) return satz;
  const namen = t.feiertage.map((f) => `${kurz(f.datum)} (${f.name})`);
  const liste = namen.length === 1 ? namen[0] : `${namen.slice(0, -1).join(', ')} und ${namen[namen.length - 1]}`;
  return `${satz} ${liste} ${namen.length === 1 ? 'ist ein Feiertag und zählt' : 'sind Feiertage und zählen'} nicht.`;
}

/** Fehler im Formular, sonst '' – dieselben Grenzen wie der Server (api/urlaub-antrag.js). */
export function eingabeFehler(von: unknown, bis: unknown): string {
  if (typeof von !== 'string' || typeof bis !== 'string' || !von || !bis) return '';
  if (bis < von) return '„Bis“ liegt vor „Von“ – bitte die Daten prüfen.';
  if (!abwesenheitTage('Krank', von, bis).gueltig) return `Bitte höchstens ${MAX_TAGE} Tage auf einmal eintragen.`;
  return '';
}

/** Heutiger Kalendertag des Geräts als „JJJJ-MM-TT“ (Vorschlag für „Krank seit“). */
export function heuteLokal(jetzt: Date = new Date()): string {
  const zwei = (n: number) => String(n).padStart(2, '0');
  return `${jetzt.getFullYear()}-${zwei(jetzt.getMonth() + 1)}-${zwei(jetzt.getDate())}`;
}
