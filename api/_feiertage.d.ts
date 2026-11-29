// Typen für die gemeinsam genutzten Feiertags- und Urlaubstage-Regeln (Server und App).
// Die Regeln selbst stehen in api/_feiertage.js.

/** Ostersonntag eines Jahres als „JJJJ-MM-TT“. */
export declare function ostersonntag(jahr: number): string;
/** Kalendertag + n Tage („JJJJ-MM-TT“). */
export declare function tagPlus(ymd: string, n: number): string;
/** Gesetzliche Feiertage in Baden-Württemberg eines Jahres: [Datum, Name], nach Datum sortiert. */
export declare function feiertageBW(jahr: number): Array<[string, string]>;
/** Name des gesetzlichen Feiertags an diesem Tag, sonst ''. */
export declare function feiertagName(ymd: unknown): string;

/** Längster Zeitraum eines Eintrags in Tagen. */
export declare const MAX_TAGE: number;

/** Alle Kalendertage von..bis; [] bei ungültigen Angaben, „Bis vor Von“ oder mehr als MAX_TAGE. */
export declare function tageImZeitraum(von: unknown, bis: unknown): string[];

export interface AbwesenheitTage {
  /** false = Zeitraum ungültig (fehlt, Bis vor Von, zu lang) */
  gueltig: boolean;
  kalendertage: number;
  /** Urlaub: Kalendertage ohne gesetzliche Feiertage; Krank: Kalendertage */
  tage: number;
  /** nur bei Urlaub: die Feiertage im Zeitraum (zählen nicht als Urlaubstag) */
  feiertage: Array<{ datum: string; name: string }>;
}

export declare function abwesenheitTage(art: unknown, von: unknown, bis: unknown): AbwesenheitTage;
