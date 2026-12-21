// News der Klienten-App: Reiter „News“ und Banner auf der Startseite (Wunsch der Geschäftsleitung, 14.12.2026).
//
// Das Büro pflegt die Einträge in der Tabelle „News“: Titel, bis zu zwei Bilder für den Reiter („Bild“, „Bild 2“ –
// z. B. ein Flyer und ein zweites Bild direkt darunter), optional bis zu zwei eigene Bilder für die Startseite
// („Bild Startseite“, „Bild Startseite 2“), Text, Telefon, Status und „Anzeigen bis“. Ein Eintrag steht in der App,
// solange der Status „Anzeigen“ gewählt und „Anzeigen bis“ nicht überschritten ist.
//
//   - Reiter „News“: alle laufenden Einträge, der neueste zuerst (höchstens NEWS_HOECHSTENS).
//   - Je Ort (Reiter / Startseite) höchstens NEWS_BILDER_JE_ORT Bilder, direkt untereinander: Platz 1 aus der ersten
//     Spalte, Platz 2 aus der zweiten – ist die leer, zählt eine zweite Bilddatei in der ersten Spalte (ortBilder).
//   - Startseite: der neueste Eintrag mit seinen Startseiten-Bildern; sind beide Startseiten-Spalten leer, mit den
//     Bildern des Reiters (kleinere Fassung). Umgekehrt zeigt der Reiter die Startseiten-Bilder, wenn „Bild“ und
//     „Bild 2“ leer sind. Ein Tipp auf den Banner öffnet den Reiter.
//   - Bilder werden nie beschnitten: An die App geht das Original oder eine von Airtable verkleinerte Fassung mit
//     demselben Seitenverhältnis (bildAus). Die App zeigt jedes Bild ganz und unverzerrt (src/news.ts, src/App.tsx).
//   - Infovideo (Wunsch Karl, 21.12.2026): Spalte „Video“ – eine MP4-Datei, dazu optional ein Standbild in derselben
//     Zelle. Im Reiter steht das Standbild mit einem Abspielknopf; das Video lädt erst beim Antippen und kommt wie die
//     Bilder direkt vom Datei-Server von Airtable. Auf der Startseite steht dazu nur ein kleiner Hinweis „Neues
//     Infovideo“ (src/news.ts). Anderes als MP4 oder mehr als VIDEO_HOECHSTENS_BYTES geht nicht an die App – der
//     Eintrag erscheint dann ohne Video und der Betreiber bekommt eine Meldung (videoAus, videoMelden).
//   - Vercel-Preview (VERCEL_ENV=preview): Dort stehen zusätzlich die Einträge mit Status „Entwurf“, im Titel
//     gekennzeichnet – so lässt sich ein neuer Eintrag (z. B. ein Video auf dem iPhone) prüfen, bevor ihn ein Klient
//     sieht. Die Live-App zeigt Entwürfe nie.
//   - Kein Push, keine Automation, kein Schreibzugriff: Diese Datei liest nur.
//   - Eine Änderung im Büro steht spätestens nach einer Minute in der App (NEWS_MERKEN_MS).
//
// Gelesen wird über Feld-IDs (Abfrage und Antwort): Das Büro kann Spalten umbenennen, ohne dass hier etwas bricht.
// Anhang-Adressen von Airtable gelten rund 2 Stunden; sie gehen deshalb mit jeder Antwort neu an die App (höchstens
// eine Minute alt) und werden nirgends gespeichert.
// Ein Fehler hier darf die übrigen Startdaten nie verhindern (newsSicher): Dann fehlen nur die News.

import { fetchAll, reportError } from './_lib.js';
import { heuteBerlin } from './_freigabe.js';

export const NEWS_TABELLE = 'tblWPPQTY8DJzieB9';
export const NEWS_FELD = Object.freeze({
  titel: 'fldGie9hX4W60rAC6',       // „Titel“
  status: 'fld6U1WLNCYE84cAV',      // „Status“: Entwurf / Anzeigen / Beendet
  bild: 'fld9XECdBCfgCiYaO',        // „Bild“ (Reiter News, erstes Bild)
  bild2: 'fldiyZIFxBFevNeQU',       // „Bild 2“ (Reiter News, zweites Bild – direkt unter dem ersten)
  bildStart: 'fldMpgtPo5IEgnIgi',   // „Bild Startseite“ (optional, erstes Bild)
  bildStart2: 'fldb68Z6z5ZltnNrL',  // „Bild Startseite 2“ (optional, zweites Bild – direkt unter dem ersten)
  text: 'fldwDce4lape1Fnl7',        // „Text“
  telefon: 'fld0LWgUwGmO41JrD',     // „Telefon“ (optional -> Knopf „Anrufen“)
  bis: 'fldrsZypCnVmZwaww',         // „Anzeigen bis“ (optional, letzter Tag)
  video: 'fldrztYuKWII5oLPb',       // „Video“ (optional: MP4, dazu ein Standbild in derselben Zelle)
});
export const NEWS_STATUS_AN = 'Anzeigen';
export const NEWS_STATUS_ENTWURF = 'Entwurf';
export const NEWS_ENTWURF_VORSATZ = '[Entwurf] '; // steht in der Vercel-Preview vor dem Titel eines Entwurfs
// Ein Video geht nur als MP4 an die App (H.264 spielt jedes Handy ab; MOV/HEVC direkt vom iPhone nicht) und nur bis
// zu dieser Größe: Die App-Fassung eines Kurzvideos hat wenige Megabyte – alles darüber ist ein Rohvideo, das den
// Klienten unnötig Datenvolumen kostet.
export const VIDEO_HOECHSTENS_BYTES = 25 * 1024 * 1024;
export const VIDEO_GRUND = Object.freeze({
  keinMp4: 'kein MP4 (z. B. MOV direkt vom iPhone)',
  zuGross: 'größer als 25 MB',
});
// Läuft diese Funktion in einer Vercel-Preview? (Dort sind auch Entwürfe sichtbar – siehe oben.)
export const istVorschau = () => process.env.VERCEL_ENV === 'preview';
export const NEWS_HOECHSTENS = 10;        // so viele laufende Einträge gehen höchstens an die App
export const NEWS_ABFRAGE_HOECHSTENS = 50; // eine Seite = ein Airtable-Aufruf
export const NEWS_BILDER_JE_ORT = 2;      // Bilder je Ort (Reiter / Startseite): zwei Spalten, direkt untereinander
// Ab dieser Breite reicht eine von Airtable verkleinerte Fassung – die App zeigt Bilder höchstens rund 400 Punkte
// breit. Das spart Daten: Ein Flyer oder Handyfoto hat schnell mehrere Megabyte.
//   Reiter „News“: 1000 – ein Flyer mit kleiner Schrift bleibt auch auf sehr scharfen Displays lesbar.
//   Startseite:     640 – dieses Bild lädt bei jedem Öffnen der App; hier zählt das Datenvolumen der Klienten.
export const BILD_BREITE_REITER = 1000;
export const BILD_BREITE_START = 640;
// Eine Vorschau wird nur genommen, wenn ihre Maße zum Original passen (gleiches Seitenverhältnis, höchstens so viel
// Abweichung). Die Größen der Vorschauen sind bei Airtable nicht dokumentiert – passt etwas nicht, bleibt es beim
// Original: lieber mehr Daten als ein beschnittenes Bild.
const VERHAELTNIS_TOLERANZ = 0.02;
const TITEL_HOECHSTENS = 200;
const TEXT_HOECHSTENS = 4000;

// Airtable liefert Text als Text, eine Auswahl als Text oder { name }, manches als Liste.
const text = (v) => {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (Array.isArray(v)) return text(v[0]);
  if (v && typeof v === 'object' && 'name' in v) return text(v.name);
  return '';
};
const mass = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
// Nur Web-Adressen (Airtable liefert https). Alles andere wird nie zu einem Bild.
const adresseOk = (u) => typeof u === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(u) && u.length <= 4000;
const IST_BILD = /^image\//i;
const IST_MP4 = /^video\/mp4$/i;
// Diese Formate zeigt jedes Handy, auf dem die App läuft; andere (z. B. HEIC vom iPhone, TIFF, AVIF) gehen nur über
// die Vorschau von Airtable an die App – ein Bild, das auf manchen Geräten leer bliebe, wird gar nicht erst geschickt.
const WEB_BILD = /^image\/(jpe?g|pjpeg|png|gif|webp)$/i;
const TAG = /^\d{4}-\d{2}-\d{2}$/;

// Passt die Vorschau (b × h) zum Original (ob × oh)? 'gleich' = gleiches Seitenverhältnis, 'gedreht' = um 90° gedreht
// (Handyfotos: Airtable nennt die gespeicherten Maße, die Vorschau steht schon richtig herum), '' = passt nicht –
// dann ist unklar, ob die Vorschau das ganze Bild zeigt.
function lageZumOriginal(b, h, ob, oh) {
  const nah = (x, y) => Math.abs(x - y) <= y * VERHAELTNIS_TOLERANZ;
  if (nah(b / h, ob / oh)) return 'gleich';
  if (nah(b / h, oh / ob)) return 'gedreht';
  return '';
}

/**
 * Anzeigbare Fassung einer Anhang-Datei: { id, url, breite, hoehe } oder null (keine Bilddatei, nichts Anzeigbares).
 *
 * Fassungen: das Original und die Vorschauen von Airtable („large“, „full“). Eine Vorschau zählt nur, wenn ihre Maße
 * zum Original passen (lageZumOriginal) – so ist sicher, dass sie das ganze Bild zeigt. Gewählt wird die kleinste
 * passende Vorschau, die mindestens `zielbreite` breit ist; sonst das Original. Hier wird nie beschnitten.
 *
 * Formate, die nicht jedes Handy zeigt (HEIC vom iPhone, TIFF, AVIF, SVG), gehen nur als Vorschau an die App – ohne
 * Vorschau zählt die Datei nicht als Bild. breite/hoehe nennen das Seitenverhältnis für den Platzhalter in der App
 * (0/0 = unbekannt); die Anzeige selbst richtet sich immer nach dem geladenen Bild.
 */
function fassungAus(a, zielbreite) {
  if (!a || typeof a !== 'object' || !IST_BILD.test(String(a.type || ''))) return null;
  const ob = mass(a.width);
  const oh = mass(a.height);
  const geprueft = [];   // Maße passen zum Original: sicher das ganze Bild
  const ungeprueft = []; // Maße fehlen oder passen nicht
  const vorschau = a.thumbnails && typeof a.thumbnails === 'object' ? a.thumbnails : {};
  for (const name of ['large', 'full']) {
    const v = vorschau[name];
    if (!v || typeof v !== 'object' || !adresseOk(v.url)) continue;
    const b = mass(v.width);
    const h = mass(v.height);
    const lage = ob && oh && b && h ? lageZumOriginal(b, h, ob, oh) : '';
    if (lage) geprueft.push({ url: v.url, breite: b, gedreht: lage === 'gedreht' });
    else ungeprueft.push({ url: v.url });
  }
  const original = WEB_BILD.test(String(a.type)) && adresseOk(a.url) ? { url: a.url } : null;
  // Liegt das Bild gedreht vor? (alle passenden Vorschauen sagen das)
  const gedreht = geprueft.length > 0 && geprueft.every((f) => f.gedreht);
  const originalBreite = gedreht ? oh : ob;
  // Eine Vorschau lohnt nur, wenn sie reicht UND kleiner ist als das Original (sonst spart sie nichts).
  const reicht = geprueft.filter((f) => f.breite >= zielbreite && (!original || f.breite < originalBreite));
  let wahl = null;
  let massBekannt = ob > 0 && oh > 0;
  if (reicht.length) wahl = reicht.reduce((x, y) => (y.breite < x.breite ? y : x));
  else if (original) wahl = original;
  else if (geprueft.length) wahl = geprueft.reduce((x, y) => (y.breite > x.breite ? y : x)); // z. B. HEIC: größte Vorschau
  else if (ungeprueft.length) { wahl = ungeprueft[ungeprueft.length - 1]; massBekannt = false; } // „full“ vor „large“
  if (!wahl) return null; // z. B. HEIC ohne Vorschau
  return {
    id: String(a.id || ''),
    url: wahl.url,
    breite: massBekannt ? (gedreht ? oh : ob) : 0,
    hoehe: massBekannt ? (gedreht ? ob : oh) : 0,
  };
}

/**
 * Die anzeigbaren Bilder eines Anhang-Felds in der Reihenfolge des Felds, höchstens `hoechstens` Stück.
 * PDF und Unbrauchbares werden übersprungen (fassungAus).
 */
export function bilderAus(anhaenge, zielbreite = BILD_BREITE_REITER, hoechstens = NEWS_BILDER_JE_ORT) {
  const bilder = [];
  for (const a of Array.isArray(anhaenge) ? anhaenge : []) {
    if (bilder.length >= hoechstens) break;
    const b = fassungAus(a, zielbreite);
    if (b) bilder.push(b);
  }
  return bilder;
}

/** Erstes anzeigbares Bild eines Anhang-Felds: { id, url, breite, hoehe } oder null. */
export function bildAus(anhaenge, zielbreite = BILD_BREITE_REITER) {
  return bilderAus(anhaenge, zielbreite, 1)[0] || null;
}

/**
 * Die Bilder eines Orts (Reiter oder Startseite) aus seinen zwei Spalten, von oben nach unten: Platz 1 ist die erste
 * Bilddatei der ersten Spalte, Platz 2 die erste Bilddatei der zweiten Spalte – ist die leer, eine zweite Bilddatei in
 * der ersten Spalte (so zeigt die App auch zwei Dateien in einer Zelle). Mehr als NEWS_BILDER_JE_ORT gibt es nie.
 * Leere Plätze entfallen: Steht nur in der zweiten Spalte ein Bild, ist es das einzige (und oberste).
 */
export function ortBilder(erste, zweite, zielbreite) {
  const a = bilderAus(erste, zielbreite, NEWS_BILDER_JE_ORT);
  const b = bilderAus(zweite, zielbreite, 1);
  return [a[0] || null, b[0] || a[1] || null].filter(Boolean);
}

// Vorschaubild, das Airtable zu einer Datei erzeugt hat (z. B. zu einem Video): { id, url, breite, hoehe } oder null.
function vorschauAus(a) {
  const vorschau = a && a.thumbnails && typeof a.thumbnails === 'object' ? a.thumbnails : {};
  for (const name of ['large', 'full']) {
    const v = vorschau[name];
    if (!v || typeof v !== 'object' || !adresseOk(v.url)) continue;
    const b = mass(v.width);
    const h = mass(v.height);
    return { id: `${String(a.id || '')}:${name}`, url: v.url, breite: b && h ? b : 0, hoehe: b && h ? h : 0 };
  }
  return null;
}

/**
 * Das Video eines Eintrags aus der Spalte „Video“: { video, grund }.
 * video = { id, url, poster } oder null; poster = { id, url, breite, hoehe } oder null.
 *   - Video ist die erste MP4-Datei der Zelle, die höchstens VIDEO_HOECHSTENS_BYTES groß ist.
 *   - Standbild (poster) ist die erste Bilddatei derselben Zelle; fehlt sie, das Vorschaubild von Airtable zum Video
 *     (wenn es eines gibt); sonst keines – die App zeigt dann eine dunkle Fläche mit Abspielknopf.
 * grund ist nur gesetzt, wenn etwas in der Zelle liegt, aber kein Video an die App geht (VIDEO_GRUND) – für die
 * Meldung an den Betreiber. Eine leere Zelle ist kein Fehler.
 */
export function videoAus(anhaenge) {
  const liste = (Array.isArray(anhaenge) ? anhaenge : []).filter((a) => a && typeof a === 'object');
  let datei = null;
  let zuGross = false;
  for (const a of liste) {
    if (!IST_MP4.test(String(a.type || '')) || !adresseOk(a.url)) continue;
    if (typeof a.size === 'number' && a.size > VIDEO_HOECHSTENS_BYTES) { zuGross = true; continue; }
    datei = a;
    break;
  }
  if (!datei) {
    // Nur Bilder in der Zelle (ein Standbild ohne Video) zählen wie jede andere Datei: Es fehlt das MP4.
    return { video: null, grund: liste.length === 0 ? '' : zuGross ? VIDEO_GRUND.zuGross : VIDEO_GRUND.keinMp4 };
  }
  let poster = null;
  for (const a of liste) {
    if (a === datei) continue;
    poster = fassungAus(a, BILD_BREITE_REITER);
    if (poster) break;
  }
  if (!poster) poster = vorschauAus(datei);
  return { video: { id: String(datei.id || ''), url: datei.url, poster }, grund: '' };
}

/**
 * Telefonnummer für den Knopf „Anrufen“: nur Ziffern, vorn höchstens ein „+“. '' = kein Knopf.
 * Erlaubt sind die üblichen Schreibweisen („07000 12 34 56“, „+49 (0) 7000 / 12-34“, „Tel.: …“). Steht sonst noch
 * etwas im Feld (Name, Uhrzeiten), gibt es lieber keinen Knopf als eine falsch zusammengesetzte Nummer.
 */
export function telefonNummer(roh) {
  let t = text(roh).trim();
  if (!t) return '';
  t = t.replace(/^(tel(efon)?|fon|mobil|handy)\s*[.:]*\s*/i, '').replace(/\(\s*0\s*\)/g, '');
  if (!/^\+?[\d\s()\/.\-–]+$/.test(t)) return '';
  const ziffern = t.replace(/\D/g, '');
  if (ziffern.length < 5 || ziffern.length > 20) return '';
  return (t.startsWith('+') ? '+' : '') + ziffern;
}

/**
 * Laufende Einträge für die App – nur Anzeige-Daten, neueste zuerst.
 * records: Antwort von Airtable mit Feld-IDs als Schlüssel; heute: 'JJJJ-MM-TT' (Berlin).
 * bilder = Bilder des Reiters, bilderStart = Bilder der Startseite (je höchstens NEWS_BILDER_JE_ORT, von oben nach
 * unten). Ist ein Ort ohne eigene Bilder, bekommt er die des anderen Orts – in der für ihn passenden Fassung.
 * key = Eintrag + eigene Bilder (+ Video): Ein neues Bild oder Video gilt in der App wieder als neu (roter Punkt),
 * eine Textkorrektur nicht. Ohne Video bleibt der Schlüssel wie bisher – sonst gälten alle laufenden Einträge
 * mit dem Einspielen dieser Fassung noch einmal als neu.
 * video = { id, url, poster } oder null (videoAus).
 * Optionen: mitEntwurf = auch Status „Entwurf“ (nur Vercel-Preview; Titel mit NEWS_ENTWURF_VORSATZ);
 * hinweise = Liste, in die Einträge mit unbrauchbarer Video-Zelle eingetragen werden ({ id, grund }).
 */
export function newsFuerApp(records, heute, { mitEntwurf = false, hinweise = null } = {}) {
  const F = NEWS_FELD;
  const liste = [];
  for (const r of Array.isArray(records) ? records : []) {
    const f = r && r.fields && typeof r.fields === 'object' ? r.fields : null;
    if (!f || typeof r.id !== 'string' || !r.id) continue;
    const status = text(f[F.status]).trim();
    const entwurf = mitEntwurf && status === NEWS_STATUS_ENTWURF;
    if (status !== NEWS_STATUS_AN && !entwurf) continue;
    const bis = text(f[F.bis]).trim().slice(0, 10);
    if (TAG.test(bis) && TAG.test(String(heute)) && bis < heute) continue; // „Anzeigen bis“ ist der letzte Tag
    const titel = `${entwurf ? NEWS_ENTWURF_VORSATZ : ''}${text(f[F.titel]).replace(/\s+/g, ' ').trim()}`.trim().slice(0, TITEL_HOECHSTENS);
    const inhalt = text(f[F.text]).replace(/\r\n?/g, '\n').trim().slice(0, TEXT_HOECHSTENS);
    const eigeneReiter = ortBilder(f[F.bild], f[F.bild2], BILD_BREITE_REITER);
    const eigeneStart = ortBilder(f[F.bildStart], f[F.bildStart2], BILD_BREITE_START);
    // Reiter ohne eigene Bilder: die der Startseite in der großen Fassung. Startseite ohne eigene Bilder: die des
    // Reiters in der kleineren Fassung (spart Daten beim App-Start).
    const bilder = eigeneReiter.length ? eigeneReiter : ortBilder(f[F.bildStart], f[F.bildStart2], BILD_BREITE_REITER);
    const bilderStart = eigeneStart.length ? eigeneStart : ortBilder(f[F.bild], f[F.bild2], BILD_BREITE_START);
    const { video, grund } = videoAus(f[F.video]);
    if (grund && Array.isArray(hinweise)) hinweise.push({ id: r.id, grund });
    if (!titel && !inhalt && !bilder.length && !bilderStart.length && !video) continue; // leere Zeile
    const ids = (b) => b.map((x) => x.id).join(',');
    liste.push({
      erstellt: typeof r.createdTime === 'string' ? r.createdTime : '',
      eintrag: {
        id: r.id,
        key: `${r.id}|${ids(eigeneReiter)}|${ids(eigeneStart)}${video ? `|${video.id}` : ''}`,
        titel,
        text: inhalt,
        telefon: telefonNummer(f[F.telefon]),
        bilder,
        bilderStart,
        video,
      },
    });
  }
  liste.sort((a, b) => b.erstellt.localeCompare(a.erstellt) || a.eintrag.id.localeCompare(b.eintrag.id));
  return liste.slice(0, NEWS_HOECHSTENS).map((x) => x.eintrag);
}

/**
 * Abfrage-Teil. Normalfall: nur laufende Einträge (Formel über die Feld-ID), nur die zehn Spalten, eine Seite.
 * schlicht=true: ohne Formel und ohne Spaltenliste – für den Fall, dass Airtable die Abfrage ablehnt (siehe newsLaden).
 * mitEntwurf=true (nur Vercel-Preview): zusätzlich die Einträge mit Status „Entwurf“.
 * Die Antwort hat immer Feld-IDs als Schlüssel.
 */
export function newsAbfrage(schlicht = false, mitEntwurf = false) {
  if (schlicht) return 'returnFieldsByFieldId=true';
  const laeuft = `{${NEWS_FELD.status}} = '${NEWS_STATUS_AN}'`;
  const formel = mitEntwurf ? `OR(${laeuft}, {${NEWS_FELD.status}} = '${NEWS_STATUS_ENTWURF}')` : laeuft;
  return [
    `filterByFormula=${encodeURIComponent(formel)}`,
    `maxRecords=${NEWS_ABFRAGE_HOECHSTENS}`,
    ...Object.values(NEWS_FELD).map((id) => `fields%5B%5D=${id}`),
    'returnFieldsByFieldId=true',
  ].join('&');
}

/**
 * Laufende News (1 Airtable-Aufruf). Lehnt Airtable die Abfrage ab (422 – z. B. weil eine der Spalten gelöscht
 * wurde), wird einmal schlicht gelesen und hier gefiltert: Die News bleiben sichtbar, nur die Angabe der fehlenden
 * Spalte entfällt. Der Betreiber bekommt dazu eine Meldung je Funktionsinstanz.
 */
let schlichtGemeldet = false;
// Video-Zelle unbrauchbar: je Eintrag und Grund höchstens eine Meldung je Stunde und Funktionsinstanz.
const videoGemeldet = new Map(); // „Eintrag|Grund“ -> Zeitpunkt
function videoMelden(hinweise, jetzt) {
  for (const h of hinweise) {
    const schluessel = `${h.id}|${h.grund}`;
    const zuletzt = videoGemeldet.get(schluessel) || 0;
    if (zuletzt && jetzt - zuletzt < NEWS_ALARM_ABSTAND_MS) continue;
    videoGemeldet.set(schluessel, jetzt);
    reportError('api/app-data', `News: Das Video im Eintrag ${h.id} wird in der App nicht angezeigt – ${h.grund}. Bitte die App-Fassung (MP4, höchstens 25 MB) in die Spalte „Video“ legen; der Eintrag steht bis dahin ohne Video in der App.`, { eintrag: h.id });
  }
}
export async function newsLaden(heute = heuteBerlin(), { mitEntwurf = istVorschau(), jetzt = Date.now } = {}) {
  let records;
  try {
    records = await fetchAll(NEWS_TABELLE, newsAbfrage(false, mitEntwurf));
  } catch (e) {
    if (!e || e.status !== 422) throw e;
    records = await fetchAll(NEWS_TABELLE, newsAbfrage(true));
    if (!schlichtGemeldet) {
      schlichtGemeldet = true;
      reportError('api/app-data', 'News: Airtable lehnt die Abfrage ab (Spalte gelöscht?) – ohne Filter und Spaltenliste gelesen. Bitte die Tabelle „News“ prüfen.', { status: 422 });
    }
  }
  const hinweise = [];
  const liste = newsFuerApp(records, heute, { mitEntwurf, hinweise });
  videoMelden(hinweise, jetzt());
  return liste;
}

// Alarm höchstens einmal je Stunde und Funktionsinstanz: Ein Dauerfehler (z. B. Tabelle gelöscht) träfe sonst jeden
// App-Start – und das Kontingent des Alarm-Postfachs. Überlastung (429) meldet sich nicht: Das regelt sich selbst.
export const NEWS_ALARM_ABSTAND_MS = 60 * 60 * 1000;
let letzterAlarm = 0;
// News sind für alle Klienten gleich: Eine Funktionsinstanz fragt Airtable deshalb höchstens einmal je Minute.
// Öffnen viele Klienten gleichzeitig die App (z. B. nach einer Mitteilung an alle), kostet das nicht je Gerät einen
// Aufruf – das schont die Airtable-Grenze von 5 Aufrufen je Sekunde und das Monatskontingent. Folge: Eine Änderung im
// Büro steht spätestens nach einer Minute in der App. Fehler werden nicht gemerkt (der nächste Aufruf versucht es neu).
export const NEWS_MERKEN_MS = 60 * 1000;
let gemerkt = null;   // { bis, liste }
let unterwegs = null; // laufende Abfrage – gleichzeitige Aufrufe warten auf dieselbe Antwort
// Eine Abfrage: Liste merken und zurückgeben; bei einem Fehler melden (gedrosselt) und null – wirft nie.
async function newsAbfragen(laden, jetzt) {
  try {
    const liste = await laden();
    gemerkt = { bis: jetzt() + NEWS_MERKEN_MS, liste };
    return liste;
  } catch (e) {
    const status = e && e.status;
    if (status !== 429 && (!letzterAlarm || jetzt() - letzterAlarm >= NEWS_ALARM_ABSTAND_MS)) {
      letzterAlarm = jetzt();
      reportError('api/app-data', `News nicht geladen: ${(e && e.message) || e}`, { status });
    }
    return null;
  }
}
/**
 * News für die Startdaten – wirft nie. null = nicht lesbar (die App behält dann ihren bisherigen Stand).
 */
export async function newsSicher({ laden = newsLaden, jetzt = Date.now } = {}) {
  if (gemerkt && jetzt() < gemerkt.bis) return gemerkt.liste;
  // Freigegeben wird erst, wenn die Abfrage fertig ist (.finally läuft immer nach dieser Zuweisung).
  if (!unterwegs) unterwegs = newsAbfragen(laden, jetzt).finally(() => { unterwegs = null; });
  return unterwegs;
}
// Nur für Tests und den Prüfstand: Merker zurücksetzen (auch die gemerkte Liste).
export function newsMerkerZuruecksetzen() { letzterAlarm = 0; schlichtGemeldet = false; gemerkt = null; unterwegs = null; videoGemeldet.clear(); }
