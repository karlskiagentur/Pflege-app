// Geteilte Helfer für die App-Routes: Airtable-Zugriff + Token-Auth + Ownership
// + einheitliches Fehler-Handling und Sofort-Alarmierung.
// Stil wie die bestehenden /api-Funktionen (fetch gegen Airtable REST, Env AIRTABLE_*).

import { timingSafeEqual } from 'node:crypto';
import { MINUTE, STUNDE, GRENZE, zaehler, pruefwert, neuerSchluessel, selbstAusgestellt, anschluss, schnittstelle, gebremst } from './_bremse.js';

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
    const erlaubt = alarmErlaubt(`${source}|${String(message).slice(0, 200)}`);
    if (!erlaubt) return; // steht im Log
    // Kein await: Antwort nicht verzögern.
    sendAlert(`🚨 Wunschlos App-Fehler: ${source}`, text + alarmZusatz(erlaubt));
  } catch (_) { /* Alarmierung darf nie den Request stören */ }
}

// Alarm-Mails schonen das Tageskontingent (sonst käme „Kunde nicht angetroffen“ nicht mehr im Büro an): Jede Meldung
// geht sofort raus, dieselbe aber höchstens alle 10 Minuten, und je Funktion höchstens 20 am Tag. Alles Weitere steht
// im Vercel-Log. von: nur bei Meldungen aus den Apps (offen für jeden) der Anschluss, höchstens 5 je Stunde.
// Ergebnis: false = nicht mailen, true = mailen, 'letzte' = mailen und sagen, dass weitere nur noch im Log stehen.
const alarmeGleiche = zaehler(10 * MINUTE);
const alarmeAnschluss = zaehler(STUNDE);
const alarmeGesamt = zaehler(24 * STUNDE);
export function alarmErlaubt(kennung, von = '') {
  if (alarmeGleiche.plus(kennung) > 1) return false;
  if (von && alarmeAnschluss.plus(von) > GRENZE.alarmeJeAnschluss) return false;
  const anzahl = alarmeGesamt.plus('');
  if (anzahl > GRENZE.alarmeJeTag) return false;
  return anzahl === GRENZE.alarmeJeTag ? 'letzte' : true;
}
export const alarmZusatz = (erlaubt) => (erlaubt === 'letzte'
  ? `\n\nDas war die ${GRENZE.alarmeJeTag}. Alarm-Mail dieser Funktion in 24 Stunden. Weitere stehen nur noch im Vercel-Log, damit das Mail-Kontingent für den Betrieb reicht.`
  : '');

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

// --- Schutzbremse (Grenzen und Begründung: api/_bremse.js) --------------------
const unbekannteSchluessel = zaehler(10 * MINUTE); // je Schnittstelle
const kontoAufrufe = zaehler(6 * STUNDE);          // je Konto und Schnittstelle
const kontoPause = zaehler(10 * MINUTE);           // Sitzungen solcher Konten: so lange ohne Abfrage abweisen
const anmeldungen = zaehler(15 * MINUTE);          // je Nummer
const fehlversuche = zaehler(15 * MINUTE);         // je Anschluss
const fehlversucheGesamt = zaehler(15 * MINUTE);
const unbekannteIds = zaehler(10 * MINUTE);        // je Anschluss
const unbekannteIdsGesamt = zaehler(10 * MINUTE);
const bekannteAnschluesse = zaehler(STUNDE);       // Anschlüsse, von denen echte Datensatz-IDs kamen (Airtable, Büro)
const bremseGemeldet = zaehler(6 * STUNDE);        // je Ursache
const bremseMails = zaehler(24 * STUNDE);
const sitzungsListen = new Map();                  // Tabelle -> { bis, liste }

// Nur für Tests: alle Zähler auf null.
export function bremseZuruecksetzen() {
  for (const z of [alarmeGleiche, alarmeAnschluss, alarmeGesamt, unbekannteSchluessel, kontoAufrufe, kontoPause, anmeldungen,
    fehlversuche, fehlversucheGesamt, unbekannteIds, unbekannteIdsGesamt, bekannteAnschluesse, bremseGemeldet, bremseMails]) z.leeren();
  sitzungsListen.clear();
}

// E-Mail an den Betreiber, sobald eine Bremse greift; für dieselbe Ursache höchstens alle 6 Stunden und insgesamt nur
// wenige am Tag (ein Angriff auf viele Nummern füllte sonst das Postfach). Im Log steht jede Ursache.
function bremseMelden(req, ursache, was) {
  if (bremseGemeldet.plus(ursache) > 1) return;
  console.warn('[schutzbremse]', schnittstelle(req), was);
  if (bremseMails.plus('') > GRENZE.bremsMailsJeTag) return;
  sendAlert('🛡️ Wunschlos: Die Schutzbremse hat gegriffen',
    `${was}\n\n`
    + `Schnittstelle: /api/${schnittstelle(req)}\n`
    + `Zeit: ${new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin' })}\n\n`
    + 'Weitere solche Aufrufe werden abgewiesen und kosten kein Airtable-Kontingent. Die Apps laufen für alle anderen normal weiter.\n'
    + 'Einmalig ist nichts zu tun. Kommt diese Mail öfter, hilft in Vercel beim Projekt „pflege-app“ unter „Firewall“ der Notschalter „Attack Mode“ (so lange kommen aus Airtable keine Pushs an).');
}

// Neuer Sitzungsschlüssel für eine gelungene Anmeldung (mit Siegel, api/_bremse.js).
export const sitzungsSchluessel = () => neuerSchluessel(AT_TOKEN);

// Prüfwerte aller gültigen Sitzungen einer Tabelle. Wird nur geladen, solange die Bremse greift, und dann höchstens
// alle 10 Minuten (nach einem Fehler: nach 10 Sekunden wieder). Sitzungen, die danach entstehen, tragen ein Siegel.
function gueltigeSitzungen(tabelle) {
  const alt = sitzungsListen.get(tabelle);
  if (alt && Date.now() < alt.bis) return alt.liste;
  const neu = { bis: Date.now() + 10 * MINUTE };
  neu.liste = fetchAll(tabelle, `filterByFormula=${encodeURIComponent("{Session_Token} != ''")}&fields%5B%5D=Session_Token`)
    .then((liste) => new Set(liste.map((r) => pruefwert((r.fields && r.fields.Session_Token) || ''))))
    .catch((e) => { neu.bis = Date.now() + 10 * 1000; throw e; });
  sitzungsListen.set(tabelle, neu);
  return neu.liste;
}

// Vom Sitzungsschlüssel zum Datensatz – der EINE Weg für alle Schnittstellen der beiden Apps. „tabellen“ wird der
// Reihe nach durchsucht; Ergebnis { tabelle, rec } oder null (Schlüssel fehlt, hat die falsche Form oder ist unbekannt).
// Wirft gebremst(), also „Bitte kurz erneut versuchen“ und nie „abgemeldet“, wenn …
//  - gerade viele erfundene Schlüssel kommen: Dann werden nur noch Schlüssel nachgeschlagen, die der Server selbst
//    ausgestellt hat (Siegel) oder die in der Liste der gültigen Sitzungen stehen (ältere, ohne Siegel). Echte Nutzer
//    kommen also weiter durch, erfundene Schlüssel kosten keine Abfrage mehr.
//  - dasselbe Konto diese Schnittstelle schon hunderte Male aufgerufen hat (Dauerklicken, gestohlene Sitzung). Gezählt
//    wird je Konto: Neu anmelden setzt den Zähler nicht zurück.
export async function sitzung(req, token, tabellen, hoechstens = GRENZE.konto) {
  const schluessel = String(token || '');
  if (!TOKEN_RE.test(schluessel)) return null;
  const wert = pruefwert(schluessel);
  const ort = schnittstelle(req);
  if (kontoPause.stand(`${wert} ${ort}`)) throw gebremst();

  let unbekannt = false;
  try {
    // Zählt schon vor der Abfrage mit und wird unten wieder abgezogen: So bremst auch ein Schwall gleichzeitiger Aufrufe.
    if (unbekannteSchluessel.plus(ort) > GRENZE.schluessel && !selbstAusgestellt(schluessel, AT_TOKEN)) {
      const listen = await Promise.all(tabellen.map(gueltigeSitzungen));
      if (!listen.some((liste) => liste.has(wert))) {
        bremseMelden(req, `schluessel ${ort}`, `Innerhalb von 10 Minuten kamen mehr als ${GRENZE.schluessel} Aufrufe mit erfundenen oder abgelaufenen Sitzungsschlüsseln.`);
        throw gebremst();
      }
    }
    const formel = encodeURIComponent(`{Session_Token} = '${esc(schluessel)}'`);
    for (const tabelle of tabellen) {
      const data = await airtable(`${tabelle}?filterByFormula=${formel}&maxRecords=1`);
      const rec = (data.records || [])[0];
      if (!rec) continue;
      if (kontoAufrufe.plus(`${rec.id} ${ort}`) > hoechstens) {
        kontoPause.plus(`${wert} ${ort}`);
        bremseMelden(req, `konto ${rec.id} ${ort}`, `Ein angemeldetes Konto hat dieselbe Schnittstelle innerhalb von 6 Stunden mehr als ${hoechstens}-mal aufgerufen (${tabelle === TABLES.PERSONAL ? 'Mitarbeiter' : 'Klient'}, Datensatz ${rec.id}).`);
        throw gebremst();
      }
      return { tabelle, rec };
    }
    unbekannt = true;
    return null;
  } finally {
    if (!unbekannt) unbekannteSchluessel.minus(ort);
  }
}

// Liefert den eingeloggten Patienten-Record oder schickt 401 und gibt null zurück.
export async function requireAuth(req, res, hoechstens) {
  const treffer = await sitzung(req, readToken(req), [TABLES.PATIENTEN], hoechstens);
  if (treffer) return treffer.rec;
  res.status(401).json({ status: 'error', message: 'Nicht autorisiert' });
  return null;
}

// Liefert den eingeloggten Mitarbeiter-Record (Personal) oder schickt 401.
export async function requireMitarbeiter(req, res, hoechstens) {
  const treffer = await sitzung(req, readToken(req), [TABLES.PERSONAL], hoechstens);
  // Ausgeschiedene/deaktivierte Mitarbeiter verlieren SOFORT jeden Zugriff - auch mit
  // noch gültigem Session-Token (Zugangskontrolle/TOM). Leere Checkbox = Feld fehlt.
  if (treffer && treffer.rec.fields && treffer.rec.fields.Aktiv) return treffer.rec;
  res.status(401).json({ status: 'error', message: 'Nicht autorisiert' });
  return null;
}

// Anmeldung: Jeder Versuch zählt zunächst als Fehlversuch; gelingt er (oder hakt nur die Technik), streicht ihn
// versuchStreichen wieder. false = Bremse, die Antwort ist dann schon gesendet.
//  - eine Nummer (auch gelungene Anmeldungen: dauerndes Einloggen) oder ein Anschluss (Fehlversuche): „gesperrt“,
//    die App sagt dann „für 15 Minuten gesperrt“ (src/anmeldung.ts)
//  - insgesamt (Angriff von vielen Anschlüssen): „klappt gerade nicht, bitte in einer Minute noch einmal“
// Wer angemeldet ist, merkt von alldem nichts. Die Sperre je Konto (5 Fehlversuche) bleibt daneben bestehen.
export function anmeldungErlaubt(req, res, nummer) {
  const von = anschluss(req);
  const ort = schnittstelle(req);
  const sperren = (ursache, was) => {
    bremseMelden(req, `${ursache} ${ort}`, `${was} Weitere werden für den Rest dieser 15 Minuten abgewiesen.`);
    res.status(429).json({ status: 'error', message: 'Anmeldung vorübergehend gesperrt' });
    return false;
  };
  if (von && fehlversuche.stand(von) >= GRENZE.anmeldung) {
    return sperren('anmeldung', `Von einem Internetanschluss kamen innerhalb von 15 Minuten ${GRENZE.anmeldung} vergebliche Anmeldeversuche.`);
  }
  if (fehlversucheGesamt.stand(ort) >= GRENZE.anmeldungGesamt) {
    bremseMelden(req, `anmeldung gesamt ${ort}`, `Von vielen Internetanschlüssen zusammen kamen innerhalb von 15 Minuten ${GRENZE.anmeldungGesamt} vergebliche Anmeldeversuche. Neue Anmeldungen sind für den Rest dieser 15 Minuten nicht möglich; wer angemeldet ist, merkt nichts.`);
    res.status(503).json({ status: 'error', message: 'Bitte kurz erneut versuchen' });
    return false;
  }
  if (anmeldungen.plus(`${nummer} ${ort}`) > GRENZE.anmeldungNummer) {
    return sperren(`nummer ${nummer}`, `Mit der Nummer ${nummer} kamen innerhalb von 15 Minuten ${GRENZE.anmeldungNummer} Anmeldeversuche. Vielleicht braucht jemand Hilfe mit seiner PIN.`);
  }
  if (von) fehlversuche.plus(von);
  fehlversucheGesamt.plus(ort);
  return true;
}
export function versuchStreichen(req) {
  fehlversuche.minus(anschluss(req));
  fehlversucheGesamt.minus(schnittstelle(req));
}

// Aufrufe ohne Anmeldung, die nur eine Datensatz-ID mitbringen (Auslöser der Pushs aus Airtable, Dienstplan-Druck):
// Wer reihenweise unbekannte IDs schickt, wird abgewiesen. Jede echte ID hebt eine unbekannte wieder auf, und
// Anschlüsse, von denen gerade echte IDs kamen, bleiben auch bei einem breiten Angriff frei – Airtable und das Büro
// trifft es also nicht.
export function datensatzErlaubt(req) {
  const von = anschluss(req);
  const ort = schnittstelle(req);
  if (unbekannteIds.stand(von) < GRENZE.datensatz
    && (unbekannteIdsGesamt.stand(ort) < GRENZE.datensatzGesamt || bekannteAnschluesse.stand(von) > 0)) return true;
  bremseMelden(req, `datensatz ${ort}`, `Innerhalb von 10 Minuten kamen reihenweise Aufrufe mit Datensatz-IDs, die es nicht gibt.`);
  return false;
}
export function datensatzErgebnis(req, gibtEs) {
  const von = anschluss(req);
  if (gibtEs) { unbekannteIds.minus(von); bekannteAnschluesse.plus(von); return; }
  unbekannteIds.plus(von);
  unbekannteIdsGesamt.plus(schnittstelle(req));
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
