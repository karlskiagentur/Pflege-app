// Anmeldung in beiden Apps: verständliche Meldung je nach Antwort des Servers (Gesamtprüfung 29.11.2026).
// Vorher hieß jede Ablehnung „Das eingegebene Passwort ist falsch“ bzw. „Name oder Code nicht korrekt“ –
// auch wenn das Konto nach 5 Fehlversuchen 15 Minuten gesperrt war (wer dann die richtige PIN tippte, las
// „falsch“) oder der Server gerade nicht erreichbar war. Ob es eine Nummer gibt, verrät die Meldung weiterhin
// nicht (der Server antwortet dafür einheitlich mit „Login fehlgeschlagen“).

export type AnmeldeRolle = 'klient' | 'mitarbeiter';

export const GESPERRT_TEXT = 'Zu viele Fehlversuche: Die Anmeldung ist für 15 Minuten gesperrt. Bitte danach noch einmal versuchen.';
export const STOERUNG_TEXT = 'Die Anmeldung klappt gerade nicht. Bitte in einer Minute noch einmal versuchen.';

/** Meldung unter dem Anmeldeformular. status = HTTP-Status, meldung = „message“ aus der Antwort. */
export function anmeldeFehlerText(status: number, meldung: unknown, rolle: AnmeldeRolle): string {
  if (/gesperrt/i.test(String(meldung || ''))) return GESPERRT_TEXT;
  if (status === 429 || status >= 500) return STOERUNG_TEXT;
  return rolle === 'klient'
    ? 'Kunden-Nr. oder PIN stimmt nicht. Bitte noch einmal eingeben.'
    : 'Mitarbeiter-ID oder PIN stimmt nicht. Bitte noch einmal eingeben.';
}
