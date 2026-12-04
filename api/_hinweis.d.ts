// Typen zu api/_hinweis.js (wird auch von src/App.tsx genutzt). Bei jeder neuen Funktion dort hier
// ergänzen – tests/hinweis.test.mjs prüft, dass alle Exporte deklariert sind.

/** Spalte „Hinweis“ im Dienstplan: Hinweis des Büros für die Pflegekraft zu genau diesem Einsatz. */
export declare const HINWEIS_FELD: string;
/** Feldnamen eines Einsatzes, die ein Hinweis des Büros sind (auch umbenannt mit „Hinweis“). */
export declare function hinweisFelder(fields: unknown): string[];
/** Hinweis-Text eines Einsatzes (getrimmt, Zeilenumbrüche bleiben); '' = kein Hinweis. */
export declare function einsatzHinweis(fields: unknown): string;
