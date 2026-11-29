// Gesetzliche Feiertage und Urlaubstage (Wunsch Karl 29.11.2026: „wenn die Mitarbeiter Urlaub beantragen,
// dass die Feiertage nicht mit dazugezählt werden – wie jetzt zum Beispiel über Weihnachten“).
//
// Feiertage: Baden-Württemberg (Sitz des Pflegedienstes) – § 1 Feiertagsgesetz BW plus Tag der Deutschen
// Einheit (Einigungsvertrag). Keine gesetzlichen Feiertage sind: Ostersonntag und Pfingstsonntag (Sonntage),
// Gründonnerstag, Reformationsfest und Buß- und Bettag (kirchliche Feiertage), Heiligabend und Silvester.
//
// Urlaubstage: alle Kalendertage des Zeitraums (Entscheidung Karl 07.11.2026, auch Wochenenden) ohne die
// gesetzlichen Feiertage. Krank zählt jeden Kalendertag.
//
// Genutzt von der Mitarbeiter-App (Reiter „Abwesenheit“) und vom Server. Der Kern zwischen den Markierungen
// „feiertage-bw“ steht wortgleich im Skript der Airtable-Automation „Urlaubsantrag → Dienstplan“
// (airtable/urlaubsantrag-dienstplan.js) – ein Test prüft, dass beide übereinstimmen.

// <feiertage-bw>
// Ostersonntag nach der Gaußschen Osterformel (gregorianischer Kalender), als „JJJJ-MM-TT“.
function ostersonntag(jahr) {
  const a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31), tag = ((h + l - 7 * m + 114) % 31) + 1;
  return `${jahr}-${String(monat).padStart(2, '0')}-${String(tag).padStart(2, '0')}`;
}

// Kalendertag + n Tage („JJJJ-MM-TT“), in UTC gerechnet – ohne Sommerzeit-Fallen.
function tagPlus(ymd, n) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Gesetzliche Feiertage in Baden-Württemberg eines Jahres: [[„JJJJ-MM-TT“, Name], …] nach Datum.
function feiertageBW(jahr) {
  const ostern = ostersonntag(jahr);
  const j = String(jahr);
  return [
    [`${j}-01-01`, 'Neujahr'],
    [`${j}-01-06`, 'Heilige Drei Könige'],
    [tagPlus(ostern, -2), 'Karfreitag'],
    [tagPlus(ostern, 1), 'Ostermontag'],
    [`${j}-05-01`, 'Tag der Arbeit'],
    [tagPlus(ostern, 39), 'Christi Himmelfahrt'],
    [tagPlus(ostern, 50), 'Pfingstmontag'],
    [tagPlus(ostern, 60), 'Fronleichnam'],
    [`${j}-10-03`, 'Tag der Deutschen Einheit'],
    [`${j}-11-01`, 'Allerheiligen'],
    [`${j}-12-25`, '1. Weihnachtstag'],
    [`${j}-12-26`, '2. Weihnachtstag'],
  ].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
}

// Name des Feiertags an diesem Tag („JJJJ-MM-TT“), sonst ''. Fallen zwei auf einen Tag (z. B. 1. Mai und
// Christi Himmelfahrt 2008), stehen beide da.
function feiertagName(ymd) {
  const s = String(ymd || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  return feiertageBW(Number(s.slice(0, 4))).filter((f) => f[0] === s).map((f) => f[1]).join(' / ');
}
// </feiertage-bw>

export { ostersonntag, tagPlus, feiertageBW, feiertagName };

/** Längster Zeitraum eines Eintrags (wie in der Automation „Urlaubsantrag → Dienstplan“). */
export const MAX_TAGE = 62;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const gueltigerTag = (s) => ISO.test(String(s || '')) && tagPlus(String(s), 0) === String(s);

/** Alle Kalendertage von..bis (einschließlich); [] bei ungültigen Angaben, „Bis vor Von“ oder mehr als MAX_TAGE. */
export function tageImZeitraum(von, bis) {
  if (!gueltigerTag(von) || !gueltigerTag(bis) || bis < von) return [];
  const tage = [];
  for (let d = von; d <= bis; d = tagPlus(d, 1)) {
    tage.push(d);
    if (tage.length > MAX_TAGE) return [];
  }
  return tage;
}

/**
 * Tage eines Eintrags: { gueltig, kalendertage, tage, feiertage: [{ datum, name }] }.
 * Urlaub: tage = Kalendertage ohne gesetzliche Feiertage (die stehen in feiertage).
 * Krank (und jede andere Art): tage = Kalendertage, feiertage leer.
 */
export function abwesenheitTage(art, von, bis) {
  const alle = tageImZeitraum(von, bis);
  if (alle.length === 0) return { gueltig: false, kalendertage: 0, tage: 0, feiertage: [] };
  const feiertage = String(art || 'Urlaub') === 'Urlaub'
    ? alle.map((datum) => ({ datum, name: feiertagName(datum) })).filter((f) => f.name)
    : [];
  return { gueltig: true, kalendertage: alle.length, tage: alle.length - feiertage.length, feiertage };
}
