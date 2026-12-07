// Hinweise des Büros für die Pflegekraft – zwei Arten (Wunsch der Geschäftsleitung, 04.12. und 07.12.2026):
//
//   Einsatzhinweis (einmalig)  – Spalte am einzelnen Einsatz im Dienstplan, z. B. „Fenstertücher mitnehmen“.
//                                Gilt nur für diesen Einsatz. Spalte „Einsatzhinweis (einmalig)“, bis zur
//                                Umbenennung „Hinweis“.
//   Kundenhinweis (dauerhaft)  – steht einmal beim Klienten (Reiter „Klienten“), z. B. „3. Stock, Nr. 4 im betreuten
//                                Wohnen“. Kommt als Nachschlagefeld mit JEDEM Einsatz dieses Klienten – egal, welche
//                                Pflegekraft hingeht. Kein zusätzlicher Abruf.
//
// - Die Mitarbeiter-App zeigt beide auf jeder Einsatzkarte unter Klient und Adresse (src/App.tsx, EinsatzHinweis),
//   den Kundenhinweis zusätzlich im Reiter „Adressen“. Sie kommen mit den Einsätzen der angemeldeten Pflegekraft
//   (/api/ma-termine).
// - Klienten bekommen KEINEN der beiden Hinweise: /api/app-data entfernt jede Spalte mit „Hinweis“ im Namen – aus den
//   Terminen und aus dem eigenen Datensatz des Klienten.
// - Unterschieden wird am Spaltennamen: „Hinweis“ zusammen mit „Kunde“, „Klient“ oder „Patient“ = Kundenhinweis,
//   jede andere Spalte mit „Hinweis“ = Einsatzhinweis. So übersteht die Regel eine Umbenennung in Airtable.
// - Pushs, PDFs und Mails bleiben unverändert: Die Hinweise stehen nur in der Mitarbeiter-App.
// Wird auch von src/App.tsx genutzt (Typen: api/_hinweis.d.ts).

export const HINWEIS_FELD = 'Hinweis';                              // Name der Einsatz-Spalte bis zur Umbenennung
export const EINSATZHINWEIS_FELD = 'Einsatzhinweis (einmalig)';
export const KUNDENHINWEIS_FELD = 'Kundenhinweis (dauerhaft)';
const HINWEIS_MUSTER = /hinweis/i;
const KUNDE_MUSTER = /kunde|klient|patient/i;

const felderVon = (fields) => (fields && typeof fields === 'object' && !Array.isArray(fields) ? fields : {});
const istHinweis = (k) => k === HINWEIS_FELD || HINWEIS_MUSTER.test(k);
const istKundenhinweis = (k) => istHinweis(k) && KUNDE_MUSTER.test(k);

/** Alle Feldnamen, die ein Hinweis des Büros sind – beide Arten (das entfernt /api/app-data für Klienten). */
export function hinweisFelder(fields) {
  return Object.keys(felderVon(fields)).filter(istHinweis);
}

/** Feldnamen des Kundenhinweises (dauerhaft, vom Klienten nachgeschlagen). */
export function kundenHinweisFelder(fields) {
  return Object.keys(felderVon(fields)).filter(istKundenhinweis);
}

/** Feldnamen des Einsatzhinweises (einmalig, am einzelnen Einsatz). */
export function einsatzHinweisFelder(fields) {
  return Object.keys(felderVon(fields)).filter((k) => istHinweis(k) && !istKundenhinweis(k));
}

// Airtable liefert Langtext als Text. Liste (Nachschlagefeld) und Auswahl { name } werden toleriert;
// alles andere (Haken, Zahl, Datei) ist kein Hinweis-Text.
const text = (v) => {
  if (typeof v === 'string') return v.replace(/\r\n?/g, '\n').trim();
  if (Array.isArray(v)) return [...new Set(v.map(text).filter(Boolean))].join('\n');
  if (v && typeof v === 'object' && typeof v.name === 'string') return v.name.trim();
  return '';
};

// Erster nicht leerer Text – die genannten Spaltennamen zuerst, dann jede weitere passende Spalte.
const ersterText = (f, namen, zuerst) => {
  const rang = (k) => { const i = zuerst.indexOf(k); return i < 0 ? zuerst.length : i; };
  for (const k of [...namen].sort((a, b) => rang(a) - rang(b))) {
    const t = text(f[k]);
    if (t) return t;
  }
  return '';
};

/**
 * Einsatzhinweis eines Einsatzes (getrimmt, Zeilenumbrüche bleiben); '' = keiner.
 * Zuerst „Einsatzhinweis (einmalig)“, dann „Hinweis“, sonst eine umbenannte Spalte mit „Hinweis“ im Namen.
 */
export function einsatzHinweis(fields) {
  const f = felderVon(fields);
  return ersterText(f, einsatzHinweisFelder(f), [EINSATZHINWEIS_FELD, HINWEIS_FELD]);
}

/**
 * Kundenhinweis eines Einsatzes (aus dem Nachschlagefeld; mehrere Klienten: je eine Zeile); '' = keiner.
 * Auch für den Datensatz eines Klienten selbst verwendbar.
 */
export function kundenHinweis(fields) {
  const f = felderVon(fields);
  return ersterText(f, kundenHinweisFelder(f), [KUNDENHINWEIS_FELD]);
}

/**
 * Kundenhinweis je Klient für den Reiter „Adressen“: Map Klienten-ID -> Text.
 * Nur aus Einsätzen mit genau EINEM Klienten – hängen mehrere daran, ist nicht sicher, welcher Text zu wem gehört
 * (lieber kein Hinweis als ein falscher). Ohne Hinweis fehlt der Klient im Ergebnis.
 */
export function kundenHinweiseNachKlient(einsaetze) {
  const nachKlient = new Map();
  for (const t of Array.isArray(einsaetze) ? einsaetze : []) {
    const f = felderVon(t && typeof t === 'object' && !Array.isArray(t) && t.fields !== undefined ? t.fields : t);
    // Feld „Patient“: Liste der verknüpften Klienten (Datensatz-IDs)
    const klienten = Array.isArray(f.Patient) ? f.Patient : f.Patient === undefined || f.Patient === null ? [] : [f.Patient];
    const id = klienten.length === 1 && typeof klienten[0] === 'string' ? klienten[0].trim() : '';
    if (!id || nachKlient.has(id)) continue;
    const hinweis = kundenHinweis(f);
    if (hinweis) nachKlient.set(id, hinweis);
  }
  return nachKlient;
}
