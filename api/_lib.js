// Geteilte Helfer für die App-Routes: Airtable-Zugriff + Token-Auth + Ownership
// + einheitliches Fehler-Handling und Sofort-Alarmierung.
// Stil wie die bestehenden /api-Funktionen (fetch gegen Airtable REST, Env AIRTABLE_*).

import { timingSafeEqual } from 'node:crypto';

const BASE = process.env.AIRTABLE_BASE_ID || 'appI0GYyx7yq85YLH';
const AT_TOKEN = process.env.AIRTABLE_TOKEN || process.env.AIRTABLE_API_KEY;

// Sofort-Alarmierung läuft BEWUSST OHNE n8n (Ziel: n8n ablösbar machen).
// E-Mail wird direkt über einen HTTP-Mail-Dienst verschickt (Resend, kostenloses
// Kontingent). Konfiguration über Env-Variablen:
//   RESEND_API_KEY  - API-Key des Mail-Dienstes (ohne ihn wird nur geloggt)
//   ALERT_EMAIL     - Zieladresse (Default: Betreiber)
//   ALERT_FROM      - Absender (Default: Resend-Testabsender; für Produktion
//                     eigene verifizierte Domain eintragen)
const ALERT_EMAIL = process.env.ALERT_EMAIL || 'denis@sprach-ki.live';
const ALERT_FROM = process.env.ALERT_FROM || 'Wunschlos Alarm <onboarding@resend.dev>';
const RESEND_API_KEY = process.env.RESEND_API_KEY;

// Verschickt eine Alarm-E-Mail (fire and forget, wirft nie).
export async function sendAlert(subject, text) {
  try {
    if (!RESEND_API_KEY) {
      console.warn('[alert] RESEND_API_KEY fehlt – Alarm nur im Log:', subject);
      return;
    }
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: ALERT_FROM, to: [ALERT_EMAIL], subject, text }),
    });
  } catch (_) { /* Alarm darf den Request nie stören */ }
}

// Interner Resend-Versand an EINE Adresse (fire and forget, wirft nie).
// Kein Key oder kein Empfänger -> nur Log, kein Versand.
async function resendTo(to, subject, text) {
  try {
    if (!RESEND_API_KEY || !to) {
      console.warn('[mail] übersprungen (kein Key/Empfänger):', subject);
      return;
    }
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: ALERT_FROM, to: [to], subject, text }),
    });
  } catch (_) { /* Mailversand darf den Request nie stören */ }
}

// Info-Kopie Richtung Pflegedienst. Ohne INFO_EMAIL passiert nichts.
export async function sendInfoCopy(subject, text) {
  await resendTo(process.env.INFO_EMAIL, subject, text);
}

// Problem-Meldung (Zeitdifferenz/Fehler/"nicht angetroffen"). Fallback: ALERT_EMAIL.
export async function sendProblem(subject, text) {
  await resendTo(process.env.PROBLEM_EMAIL || ALERT_EMAIL, subject, text);
}

export const TABLES = {
  PATIENTEN: 'tbl5uUUSgC9p10BHQ',
  PERSONAL: 'tbl3pMfhOLYPsQ5jF',
  BESUCHE: 'tblXJOSz4LaJCG10M',
  AUFGABEN: 'tbllNVrLFPfjRltL4',
  DOKUMENTE: 'tblKoScXr5PeI8HKl',
  KONTAKTE: 'tbl0rLFTYlqNwDigk',
  URLAUB: 'tblPfBhWtAg9GEhWb',
  MELDUNGEN: 'tblnl3Zc4L1OLTNkH',
  TERMINANFRAGEN: 'tblabkgCUxZmRzz6h',
};

// Anhang-Feld "Datei" der Dokumente-Tabelle (für content.airtable.com uploadAttachment)
export const DOKUMENT_DATEI_FELD = 'fld7vyNPt2Be9xAaT';

// --- CORS / Preflight -------------------------------------------------------
// Einheitliche Header. Same-Origin in Prod; offen genug für die PWA.
export function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

// true, wenn OPTIONS bereits beantwortet wurde (Aufrufer darf dann returnen).
export function handledPreflight(req, res) {
  cors(res);
  if (req.method === 'OPTIONS') { res.status(204).end(); return true; }
  return false;
}

// --- Pflicht-Env-Prüfung ----------------------------------------------------
// Fehlt eine kritische Variable, ist das ein Deploy-/Konfig-Fehler:
// klar loggen + melden, nicht still 500 werfen.
export function requireEnv(names) {
  const missing = names.filter((n) => !process.env[n]);
  if (missing.length) {
    const msg = `Fehlende Env-Variablen: ${missing.join(', ')}`;
    // Fire-and-forget Alarm; blockiert die Antwort nicht.
    reportError('env', msg, {});
    const e = new Error(msg);
    e.envMissing = missing;
    throw e;
  }
}

// --- Sofort-Alarmierung -----------------------------------------------------
// Meldet einen technischen Fehler per E-Mail an den Betreiber (ohne n8n).
// Absichtlich "fire and forget": blockiert die eigentliche Antwort nie.
export function reportError(source, message, context = {}) {
  try {
    const text =
      `Quelle: ${source}\n` +
      `Zeit: ${new Date().toISOString()}\n` +
      `Umgebung: ${process.env.VERCEL_ENV || 'unknown'}\n\n` +
      `Fehler:\n${String((message && message.stack) || message).slice(0, 1500)}\n\n` +
      `Kontext: ${JSON.stringify(context).slice(0, 1000)}`;
    console.error('[ALERT]', source, String(message).slice(0, 300));
    // Kein await: Antwort nicht verzögern.
    sendAlert(`🚨 Wunschlos App-Fehler: ${source}`, text);
  } catch (_) { /* Alarmierung darf nie den Request stören */ }
}

// --- Airtable ---------------------------------------------------------------
export async function airtable(path, opts = {}) {
  const resp = await fetch(`https://api.airtable.com/v0/${BASE}/${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${AT_TOKEN}`,
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const e = new Error('Airtable-Fehler');
    e.detail = data;
    e.status = resp.status;
    throw e;
  }
  return data;
}

// Airtable-Formelwert escapen: einfache Anführungszeichen verdoppeln.
// Schützt String-Vergleiche in filterByFormula gegen Injection.
export function esc(v) {
  return String(v).replace(/'/g, "\\'");
}

// Alle Seiten einer Tabelle holen (Airtable paginiert mit offset).
export async function fetchAll(table, params = '') {
  let records = [];
  let offset;
  let guard = 0; // Schutz gegen Endlos-Paginierung
  do {
    const q = [params, offset ? `offset=${offset}` : ''].filter(Boolean).join('&');
    const data = await airtable(`${table}${q ? `?${q}` : ''}`);
    records = records.concat(data.records || []);
    offset = data.offset;
  } while (offset && ++guard < 50);
  return records;
}

// Abfrage mit OPTIONALEN Spalten. Airtable lehnt die ganze Abfrage ab (422), wenn eine
// angeforderte Spalte nicht (mehr) existiert – z. B. nach einer Umbenennung im Büro. Dann wird
// einmal ohne die optionalen Spalten abgefragt und der Betreiber alarmiert: Das Ergebnis entsteht
// trotzdem, nur ohne die Angaben dieser Spalten. Andere Fehler (auch ein 422 der Pflichtabfrage)
// laufen wie gewohnt in den Fehlerpfad des Aufrufers.
// basis: fertiger Query-Teil ohne Felder (z. B. "filterByFormula=…"); Reihenfolge der Felder in
// der Abfrage: erst die Pflichtfelder, dann die optionalen.
export async function fetchAllOptional(table, basis, pflichtFelder, optionaleFelder, quelle = 'api') {
  const query = (felder) => [basis, ...felder.map((f) => `fields%5B%5D=${encodeURIComponent(f)}`)].filter(Boolean).join('&');
  const optional = Array.isArray(optionaleFelder) ? optionaleFelder : [];
  if (!optional.length) return fetchAll(table, query(pflichtFelder));
  try {
    return await fetchAll(table, query([...pflichtFelder, ...optional]));
  } catch (e) {
    if (!e || e.status !== 422) throw e;
    reportError(quelle, `Spalte nicht lesbar (${optional.join(', ')}) - ohne diese Angabe erzeugt. Wurde die Spalte in Airtable umbenannt oder gelöscht?`, { status: e.status });
    return fetchAll(table, query(pflichtFelder));
  }
}

// Einheitliche Fehlerantwort: Rate-Limit -> 503, sonst 500.
// Client bekommt NIE interne Airtable-Details (Info-Leak vermeiden),
// echte Details gehen in Log + Alarm.
export function sendError(res, e, source = 'api') {
  if (e && e.status === 429) {
    res.status(503).json({ status: 'error', message: 'Bitte kurz erneut versuchen' });
    return;
  }
  const detail = (e && (e.message || e.detail)) || e;
  console.error(`[${source}]`, detail, e && e.detail ? JSON.stringify(e.detail) : '');
  reportError(source, detail, { status: e && e.status });
  res.status(500).json({ status: 'error', message: 'Interner Fehler. Bitte später erneut versuchen.' });
}

// --- Cron-Schutz ------------------------------------------------------------
// Vercel-Cron schickt "Authorization: Bearer <CRON_SECRET>". Falscher oder fehlender
// Header -> 401 (fail closed). Fehlt CRON_SECRET in Vercel ganz, scheitert JEDER geplante
// Lauf - das wird gemeldet (höchstens einmal je Funktionsinstanz), statt still zu bleiben.
let cronSecretFehltGemeldet = false;
export function cronErlaubt(req, res, source) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    if (!cronSecretFehltGemeldet) {
      cronSecretFehltGemeldet = true;
      reportError(source, 'CRON_SECRET fehlt in Vercel (Settings > Environment Variables) - geplante Läufe werden abgewiesen');
    }
    res.status(500).json({ status: 'error' });
    return false;
  }
  if (String((req.headers && req.headers.authorization) || '') !== `Bearer ${secret}`) {
    res.status(401).json({ status: 'error' });
    return false;
  }
  return true;
}

// --- Hook-Schutz ------------------------------------------------------------
// Interne Hooks (Airtable-Automation -> /api/...): gemeinsamer Schlüssel im Header X-Hook-Secret
// (Env STUNDENZETTEL_SECRET, dieselbe wie bei Stundenzettel und Wochendienstplan). Zeitkonstanter
// Vergleich; fehlt die Variable oder ist sie kürzer als 16 Zeichen, wird immer abgelehnt (nie offen).
// Verglichen werden Bytes gleicher Länge – ein Header mit Sonderzeichen wird abgelehnt statt einen
// Fehler auszulösen. Regel wie hookErlaubt in api/wochenuebersicht.js.
export function hookErlaubt(req) {
  const soll = Buffer.from(String(process.env.STUNDENZETTEL_SECRET || ''));
  const kopf = (req && req.headers && (req.headers['x-hook-secret'] || req.headers['X-Hook-Secret'])) || '';
  const ist = Buffer.from(String(Array.isArray(kopf) ? kopf[0] : kopf));
  return soll.length >= 16 && ist.length === soll.length && timingSafeEqual(ist, soll);
}

// --- Auth-Helfer ------------------------------------------------------------
function bearer(req) {
  const h = (req.headers && (req.headers.authorization || req.headers.Authorization)) || '';
  const m = /^Bearer\s+(.+)$/i.exec(h);
  return m ? m[1].trim() : '';
}

const TOKEN_RE = /^[A-Za-z0-9_-]{20,}$/;

// Token aus Header ODER Body ODER Query lesen (Reihenfolge: Header bevorzugt).
export function readToken(req) {
  const b = bearer(req);
  if (b) return b;
  const body = (req.body && (req.body.token || req.body.mitarbeiterToken)) || '';
  if (body) return String(body);
  const q = (req.query && req.query.token) || '';
  return String(q || '');
}

// Patienten-Record anhand eines Session_Token (ohne 401-Antwort).
// Gibt null zurück, wenn Token fehlt/ungültig oder kein Treffer.
export async function patientByToken(token) {
  if (!token || !TOKEN_RE.test(String(token))) return null;
  const formula = encodeURIComponent(`{Session_Token} = '${esc(token)}'`);
  const data = await airtable(`${TABLES.PATIENTEN}?filterByFormula=${formula}&maxRecords=1`);
  return (data.records || [])[0] || null;
}

// Liefert den eingeloggten Patienten-Record oder schickt 401 und gibt null zurück.
export async function requireAuth(req, res) {
  const token = readToken(req);
  if (!TOKEN_RE.test(token)) {
    res.status(401).json({ status: 'error', message: 'Nicht autorisiert' });
    return null;
  }
  const formula = encodeURIComponent(`{Session_Token} = '${esc(token)}'`);
  const data = await airtable(`${TABLES.PATIENTEN}?filterByFormula=${formula}&maxRecords=1`);
  const rec = (data.records || [])[0];
  if (!rec) {
    res.status(401).json({ status: 'error', message: 'Nicht autorisiert' });
    return null;
  }
  return rec;
}

// Liefert den eingeloggten Mitarbeiter-Record (Personal) oder schickt 401.
export async function requireMitarbeiter(req, res) {
  const token = readToken(req);
  if (!TOKEN_RE.test(token)) {
    res.status(401).json({ status: 'error', message: 'Nicht autorisiert' });
    return null;
  }
  const formula = encodeURIComponent(`{Session_Token} = '${esc(token)}'`);
  const data = await airtable(`${TABLES.PERSONAL}?filterByFormula=${formula}&maxRecords=1`);
  const rec = (data.records || [])[0];
  // Ausgeschiedene/deaktivierte Mitarbeiter verlieren SOFORT jeden Zugriff - auch mit
  // noch gültigem Session-Token (Zugangskontrolle/TOM). Leere Checkbox = Feld fehlt.
  if (!rec || !(rec.fields && rec.fields.Aktiv)) {
    res.status(401).json({ status: 'error', message: 'Nicht autorisiert' });
    return null;
  }
  return rec;
}

// --- Druck-Links des Dienstplans ----------------------------------------------
// Felder mit dem Druck-Link (/api/dienstplan-pdf?...&t=<Schlüssel>) oder dem Schlüssel selbst
// sind nur für das Büro-Interface bestimmt. Sie dürfen NIE an eine App gehen - sonst könnte
// z. B. ein Klient über einen Einsatz den Wochenplan der Pflegekraft mit den Daten anderer
// Klienten abrufen. Entfernt werden Felder mit passendem Namen (auch Airtable-Lookups wie
// "… (from Pfleger)") UND jedes Feld, dessen Wert einen Druck-Link enthält.
const DRUCK_FELD_NAME = /dienstplan[ _-]?(link|drucken|schl(ü|ue)ssel)|druck[ _-]?(link|schl(ü|ue)ssel)/i;
const enthaeltDruckLink = (v) => {
  if (typeof v === 'string') return v.includes('/api/dienstplan-pdf');
  if (Array.isArray(v)) return v.some(enthaeltDruckLink);
  if (v && typeof v === 'object') return Object.values(v).some(enthaeltDruckLink);
  return false;
};
export function istDruckFeld(name, wert) {
  return DRUCK_FELD_NAME.test(String(name)) || enthaeltDruckLink(wert);
}
// Kopie des Records ohne Druck-Felder (Original bleibt unverändert).
export function ohneDruckLinks(record) {
  if (!record || !record.fields) return record;
  const fields = {};
  for (const [name, wert] of Object.entries(record.fields)) {
    if (!istDruckFeld(name, wert)) fields[name] = wert;
  }
  return { ...record, fields };
}

// Zugriffsschutz der Einsatzkarte: gemeinsamer Schlüssel (KARTE_SECRET) im Header X-Karte-Key.
// Zeitkonstanter Vergleich; bei Fehler 401 und false.
export function requireKarteKey(req, res) {
  const soll = String(process.env.KARTE_SECRET || '');
  const ist = String((req.headers && (req.headers['x-karte-key'] || req.headers['X-Karte-Key'])) || '');
  const ok = soll.length >= 16 && ist.length === soll.length
    && timingSafeEqual(Buffer.from(ist), Buffer.from(soll));
  if (!ok) {
    res.status(401).json({ status: 'error', message: 'Karten-Schlüssel ungültig' });
    return false;
  }
  return true;
}

export const NICHT_MEHR_DA = 'Nicht mehr vorhanden';

function linkedId(val) {
  return Array.isArray(val) ? val[0] : val;
}

// Lädt den Record und prüft, dass PatientID_live == eingeloggter Patient.
// Schickt sonst 403 (fremd) bzw. 404 (gelöscht) und gibt null zurück (IDOR-Schutz).
export async function ownOr403(res, table, recordId, patientRecId) {
  if (!/^rec[A-Za-z0-9]{14,}$/.test(String(recordId || ''))) {
    res.status(400).json({ status: 'error', message: 'Ungültige ID' });
    return null;
  }
  let rec;
  try {
    rec = await airtable(`${table}/${recordId}`);
  } catch (e) {
    // Inzwischen vom Büro gelöscht (z. B. Termin, Aufgabe, Dokument): kein technischer Fehler, kein Alarm -
    // die App meldet „nicht mehr vorhanden“ und lädt neu (Gesamtprüfung 29.11.2026).
    if (e && e.status === 404) { res.status(404).json({ status: 'error', message: NICHT_MEHR_DA }); return null; }
    throw e;
  }
  const owner = linkedId(rec.fields && rec.fields.PatientID_live);
  if (!owner || owner !== patientRecId) {
    res.status(403).json({ status: 'error', message: 'Kein Zugriff' });
    return null;
  }
  return rec;
}
