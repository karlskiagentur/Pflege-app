// Hinweis des Büros zu einem einzelnen Einsatz (Spalte „Hinweis“ im Dienstplan). Wunsch der Geschäftsleitung
// (04.12.2026): „… noch ein Feld ‚Hinweis‘ hinzufügen, damit ich bei einzelnen Kundenterminen Infos oder
// besondere Anweisungen eintragen kann. Das soll dann in der App direkt unter den Kundendaten angezeigt werden.“
//
// - Die Mitarbeiter-App zeigt den Hinweis auf jeder Einsatzkarte direkt unter Klient und Adresse
//   (src/App.tsx, EinsatzHinweis). Er kommt mit den Einsätzen der angemeldeten Pflegekraft (/api/ma-termine).
// - Klienten bekommen den Hinweis NIE: /api/app-data entfernt die Spalte vor der Übertragung – über ihren
//   Namen und über das Muster „Hinweis“ (auch nach einer Umbenennung in Airtable, z. B. „Hinweis Pflegekraft“).
// - Pushs, PDFs und Mails bleiben unverändert: Der Hinweis steht nur in der Mitarbeiter-App.
// Wird auch von src/App.tsx genutzt (Typen: api/_hinweis.d.ts).

export const HINWEIS_FELD = 'Hinweis';
const HINWEIS_MUSTER = /hinweis/i;

const felderVon = (fields) => (fields && typeof fields === 'object' && !Array.isArray(fields) ? fields : {});

/** Feldnamen eines Einsatzes, die ein Hinweis des Büros sind (auch umbenannt mit „Hinweis“). */
export function hinweisFelder(fields) {
  return Object.keys(felderVon(fields)).filter((k) => k === HINWEIS_FELD || HINWEIS_MUSTER.test(k));
}

// Airtable liefert Langtext als Text. Liste (z. B. Nachschlagefeld) und Auswahl { name } werden toleriert;
// alles andere (Haken, Zahl, Datei) ist kein Hinweis-Text.
const text = (v) => {
  if (typeof v === 'string') return v.replace(/\r\n?/g, '\n').trim();
  if (Array.isArray(v)) return v.map(text).filter(Boolean).join('\n');
  if (v && typeof v === 'object' && typeof v.name === 'string') return v.name.trim();
  return '';
};

/**
 * Hinweis-Text eines Einsatzes (getrimmt, Zeilenumbrüche bleiben); '' = kein Hinweis.
 * Zuerst die Spalte „Hinweis“, sonst eine umbenannte Spalte mit „Hinweis“ im Namen.
 */
export function einsatzHinweis(fields) {
  const f = felderVon(fields);
  const namen = hinweisFelder(f).sort((a, b) => Number(b === HINWEIS_FELD) - Number(a === HINWEIS_FELD));
  for (const k of namen) {
    const t = text(f[k]);
    if (t) return t;
  }
  return '';
}
