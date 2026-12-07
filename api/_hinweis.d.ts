// Typen zu api/_hinweis.js (wird auch von src/App.tsx genutzt). Bei jeder neuen Funktion dort hier
// ergänzen – tests/hinweis.test.mjs prüft, dass alle Exporte deklariert sind.

/** Spalte des Einsatzhinweises im Dienstplan bis zur Umbenennung. */
export declare const HINWEIS_FELD: string;
/** Spalte „Einsatzhinweis (einmalig)“: Hinweis des Büros zu genau diesem Einsatz. */
export declare const EINSATZHINWEIS_FELD: string;
/** Spalte „Kundenhinweis (dauerhaft)“: steht beim Klienten und kommt mit jedem seiner Einsätze. */
export declare const KUNDENHINWEIS_FELD: string;
/** Alle Feldnamen, die ein Hinweis des Büros sind – beide Arten (auch umbenannt mit „Hinweis“). */
export declare function hinweisFelder(fields: unknown): string[];
/** Feldnamen des Kundenhinweises („Hinweis“ zusammen mit „Kunde“, „Klient“ oder „Patient“). */
export declare function kundenHinweisFelder(fields: unknown): string[];
/** Feldnamen des Einsatzhinweises (jede andere Spalte mit „Hinweis“). */
export declare function einsatzHinweisFelder(fields: unknown): string[];
/** Einsatzhinweis eines Einsatzes (getrimmt, Zeilenumbrüche bleiben); '' = keiner. */
export declare function einsatzHinweis(fields: unknown): string;
/** Kundenhinweis eines Einsatzes oder Klienten-Datensatzes; '' = keiner. */
export declare function kundenHinweis(fields: unknown): string;
/** Kundenhinweis je Klient (Klienten-ID -> Text) aus Einsätzen mit genau einem Klienten. */
export declare function kundenHinweiseNachKlient(einsaetze: unknown): Map<string, string>;
