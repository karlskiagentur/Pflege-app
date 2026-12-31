// News der Klienten-App: Reiter „News“ (ganz rechts) und Banner auf der Startseite.
// Wunsch der Geschäftsleitung (14.12.2026): ein Bild als Info-Banner auf der Startseite und ein eigener Reiter, in dem
// z. B. ein Flyer in voller Breite steht – mit einem Knopf zum Anrufen darunter. Vorgaben: Auf der Startseite steht
// das Querformat-Bild, ein Tipp darauf öffnet den Reiter; kein Bild wird abgeschnitten oder verzerrt. Ergänzung vom
// selben Tag: ein zweites Bild direkt unter dem ersten – auf der Startseite wie im Reiter (Spalten „Bild 2“ und
// „Bild Startseite 2“).
// Ergänzung vom 21.12.2026 (Karl): Kurzvideos – das Video steht im Reiter „News“ und lädt erst beim Antippen; auf der
// Startseite nur ein kleiner Hinweis „Neues Infovideo“. Die Datei liegt als MP4 in der Spalte „Video“.
// Geprüft wird: die Regeln auf dem Server (api/_news.js), der Einbau in /api/app-data, die Regeln der App
// (src/news.ts, mit dem TypeScript-Compiler übersetzt) und der Einbau in App.tsx. Airtable ist eine Attrappe;
// alle Daten frei erfunden. Aufruf: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { airtableAttrappe, antwort, antwortObjekt, anfrage, kurzWarten } from './_hilfen.mjs';
import appData from '../api/app-data.js';
import {
  NEWS_TABELLE, NEWS_FELD, NEWS_STATUS_AN, NEWS_HOECHSTENS, NEWS_ABFRAGE_HOECHSTENS, NEWS_BILDER_JE_ORT, BILD_BREITE_REITER, BILD_BREITE_START, NEWS_ALARM_ABSTAND_MS, NEWS_MERKEN_MS,
  bildAus, bilderAus, ortBilder, telefonNummer, newsFuerApp, newsAbfrage, newsLaden, newsSicher, newsMerkerZuruecksetzen,
  NEWS_STATUS_ENTWURF, NEWS_ENTWURF_VORSATZ, VIDEO_HOECHSTENS_BYTES, VIDEO_GRUND, videoAus, istVorschau,
} from '../api/_news.js';
import meldeFehler, { GEDROSSELT_MS, meldungErlaubt, meldungMerkerZuruecksetzen } from '../api/report-error.js';

const lies = (pfad) => readFileSync(new URL(`../${pfad}`, import.meta.url), 'utf8');
const js = ts.transpileModule(lies('src/news.ts'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const N = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const app = lies('src/App.tsx');
const sw = lies('public/sw.js');

const F = NEWS_FELD;
const HEUTE = '2026-12-14';
const T = {
  PATIENTEN: 'tbl5uUUSgC9p10BHQ', BESUCHE: 'tblXJOSz4LaJCG10M', AUFGABEN: 'tbllNVrLFPfjRltL4',
  DOKUMENTE: 'tblKoScXr5PeI8HKl', KONTAKTE: 'tbl0rLFTYlqNwDigk', MITTEILUNGEN: 'tblQYvzkhvBnDyXdv',
};

// Anhang wie von Airtable: Original + Vorschauen (Maße der Vorschauen stehen in der Antwort, nicht in der Doku).
const flyer = (id = 'attFlyerHoch00001') => ({
  id, type: 'image/png', filename: 'Flyer Musterangebot.png', size: 2116508, width: 1281, height: 1795,
  url: `https://bilder.example.invalid/${id}/original`,
  thumbnails: {
    small: { url: `https://bilder.example.invalid/${id}/small`, width: 26, height: 36 },
    large: { url: `https://bilder.example.invalid/${id}/large`, width: 365, height: 512 },
    full: { url: `https://bilder.example.invalid/${id}/full`, width: 1281, height: 1795 },
  },
});
const quer = (id = 'attBannerQuer0001') => ({
  id, type: 'image/jpeg', filename: 'Banner quer.jpg', size: 310000, width: 1281, height: 720,
  url: `https://bilder.example.invalid/${id}/original`,
  thumbnails: {
    small: { url: `https://bilder.example.invalid/${id}/small`, width: 64, height: 36 },
    large: { url: `https://bilder.example.invalid/${id}/large`, width: 911, height: 512 },
    full: { url: `https://bilder.example.invalid/${id}/full`, width: 1281, height: 720 },
  },
});
// zweites Bild (Querformat), z. B. für „Bild 2“ oder „Bild Startseite 2“
const zweites = (id = 'attZweitesBild001') => ({
  id, type: 'image/jpeg', filename: 'Zweites Bild.jpg', size: 280000, width: 1600, height: 900,
  url: `https://bilder.example.invalid/${id}/original`,
  thumbnails: {
    small: { url: `https://bilder.example.invalid/${id}/small`, width: 64, height: 36 },
    large: { url: `https://bilder.example.invalid/${id}/large`, width: 910, height: 512 },
    full: { url: `https://bilder.example.invalid/${id}/full`, width: 1600, height: 900 },
  },
});
const eintrag = (id, felder = {}, createdTime = '2026-12-10T09:00:00.000Z') => ({
  id, createdTime,
  fields: { [F.titel]: 'Musterangebot', [F.status]: 'Anzeigen', [F.bild]: [flyer()], [F.text]: 'Ein erfundener Beispieltext.', ...felder },
});
const ids = (bilder) => bilder.map((b) => b.id);
const urls = (bilder) => bilder.map((b) => b.url);

// console.error-Aufrufe der Alarmierung zählen (reportError schreibt „[ALERT]“; Mails gehen in Tests nie raus).
async function mitAlarmZaehler(fn) {
  const echt = console.error;
  const alarme = [];
  console.error = (...a) => { if (a[0] === '[ALERT]') alarme.push(a.slice(1).join(' ')); };
  try { return { wert: await fn(), alarme }; } finally { console.error = echt; }
}

// =================================================================== Server: Tabelle, Spalten, Abfrage
test('News: Tabelle und Spalten stehen als IDs im Code – zehn verschiedene Spalten, je Ort zwei Bildspalten, eine für das Video', () => {
  assert.equal(NEWS_TABELLE, 'tblWPPQTY8DJzieB9');
  assert.deepEqual(Object.keys(F), ['titel', 'status', 'bild', 'bild2', 'bildStart', 'bildStart2', 'text', 'telefon', 'bis', 'video']);
  for (const id of Object.values(F)) assert.match(id, /^fld[A-Za-z0-9]{14}$/);
  assert.equal(new Set(Object.values(F)).size, 10);
  assert.equal(F.video, 'fldrztYuKWII5oLPb');
  assert.equal(F.status, 'fld6U1WLNCYE84cAV');
  assert.equal(F.bild, 'fld9XECdBCfgCiYaO');
  assert.equal(F.bild2, 'fldiyZIFxBFevNeQU');
  assert.equal(F.bildStart, 'fldMpgtPo5IEgnIgi');
  assert.equal(F.bildStart2, 'fldb68Z6z5ZltnNrL');
  assert.throws(() => { F.status = 'x'; }, TypeError); // eingefroren
  assert.equal(NEWS_STATUS_AN, 'Anzeigen');
  assert.equal(NEWS_BILDER_JE_ORT, 2);
});

test('News: Abfrage nur der laufenden Einträge – Formel und Spalten über Feld-IDs, eine Seite, Antwort mit Feld-IDs', () => {
  const p = new URLSearchParams(newsAbfrage());
  assert.equal(p.get('filterByFormula'), "{fld6U1WLNCYE84cAV} = 'Anzeigen'");
  assert.equal(p.get('maxRecords'), String(NEWS_ABFRAGE_HOECHSTENS));
  assert.ok(NEWS_ABFRAGE_HOECHSTENS <= 100, 'mehr als 100 wären zwei Seiten = zwei Airtable-Aufrufe');
  assert.deepEqual(p.getAll('fields[]'), Object.values(F));
  assert.equal(p.get('returnFieldsByFieldId'), 'true');
  // kein Spaltenname in der Abfrage: Umbenennen im Büro bricht nichts
  for (const name of ['Titel', 'Status', 'Bild', 'Text', 'Telefon']) assert.equal(newsAbfrage().includes(name), false, name);
  // schlichte Abfrage für den Rückfall: keine Formel, keine Spaltenliste, weiter Feld-IDs in der Antwort
  assert.equal(newsAbfrage(true), 'returnFieldsByFieldId=true');
});

// =================================================================== Server: welche Einträge laufen
test('News: nur Status „Anzeigen“ läuft – Entwurf, Beendet, leer und andere Schreibweisen nicht', () => {
  const liste = newsFuerApp([
    eintrag('recNewsAn00000001'),
    eintrag('recNewsAn00000002', { [F.status]: { id: 'selBwt3ZVnTimjqXb', name: 'Anzeigen', color: 'greenLight2' } }),
    eintrag('recNewsEntwurf001', { [F.status]: 'Entwurf' }),
    eintrag('recNewsBeendet001', { [F.status]: 'Beendet' }),
    eintrag('recNewsLeer000001', { [F.status]: '' }),
    eintrag('recNewsKlein00001', { [F.status]: 'anzeigen' }),
    eintrag('recNewsOhne000001', { [F.status]: undefined }),
  ], HEUTE);
  assert.deepEqual(liste.map((n) => n.id).sort(), ['recNewsAn00000001', 'recNewsAn00000002']);
});

test('News: „Anzeigen bis“ ist der letzte Tag – danach verschwindet der Eintrag von selbst', () => {
  const ids = (heute) => newsFuerApp([
    eintrag('recNewsGestern001', { [F.bis]: '2026-12-13' }),
    eintrag('recNewsHeute00001', { [F.bis]: '2026-12-14' }),
    eintrag('recNewsMorgen0001', { [F.bis]: '2026-12-15' }),
    eintrag('recNewsOhneEnde01'),
    eintrag('recNewsUnsinn0001', { [F.bis]: 'irgendwann' }),
  ], heute).map((n) => n.id).sort();
  assert.deepEqual(ids('2026-12-14'), ['recNewsHeute00001', 'recNewsMorgen0001', 'recNewsOhneEnde01', 'recNewsUnsinn0001']);
  assert.deepEqual(ids('2026-12-15'), ['recNewsMorgen0001', 'recNewsOhneEnde01', 'recNewsUnsinn0001']);
  assert.deepEqual(ids('2026-12-16'), ['recNewsOhneEnde01', 'recNewsUnsinn0001']);
  // Jahreswechsel: Vergleich über das ganze Datum, nicht über den Tag im Monat
  assert.deepEqual(newsFuerApp([eintrag('recNewsJahr000001', { [F.bis]: '2026-12-31' })], '2027-01-01'), []);
  assert.equal(newsFuerApp([eintrag('recNewsJahr000001', { [F.bis]: '2027-01-31' })], '2026-12-31').length, 1);
  // ohne brauchbares „heute“ wird nichts versteckt (lieber zeigen als grundlos verschwinden lassen)
  assert.equal(newsFuerApp([eintrag('recNewsGestern001', { [F.bis]: '2026-12-13' })], '').length, 1);
});

test('News: neueste zuerst, höchstens zehn; leere Zeilen entfallen', () => {
  const viele = Array.from({ length: 12 }, (_, i) => eintrag(`recNewsViele${String(i).padStart(5, '0')}`, { [F.titel]: `Angebot ${i}` }, `2026-12-${String(i + 1).padStart(2, '0')}T08:00:00.000Z`));
  const liste = newsFuerApp(viele, HEUTE);
  assert.equal(NEWS_HOECHSTENS, 10);
  assert.equal(liste.length, 10);
  assert.deepEqual(liste.map((n) => n.titel), ['Angebot 11', 'Angebot 10', 'Angebot 9', 'Angebot 8', 'Angebot 7', 'Angebot 6', 'Angebot 5', 'Angebot 4', 'Angebot 3', 'Angebot 2']);
  // gleicher Zeitpunkt: feste Reihenfolge nach der ID (kein Springen zwischen zwei Abrufen)
  const gleich = newsFuerApp([eintrag('recNewsGleichB001'), eintrag('recNewsGleichA001')], HEUTE);
  assert.deepEqual(gleich.map((n) => n.id), ['recNewsGleichA001', 'recNewsGleichB001']);
  // leer = weder Titel noch Text noch Bild
  const leer = { id: 'recNewsLeerZeile1', createdTime: '2026-12-10T09:00:00.000Z', fields: { [F.status]: 'Anzeigen', [F.telefon]: '07000 123456' } };
  assert.deepEqual(newsFuerApp([leer], HEUTE), []);
  // nur Titel, nur Text oder nur ein Bild (in irgendeiner der vier Bildspalten) genügt
  assert.equal(newsFuerApp([{ id: 'recNewsNurTitel01', fields: { [F.status]: 'Anzeigen', [F.titel]: 'Frohe Weihnachten' } }], HEUTE).length, 1);
  assert.equal(newsFuerApp([{ id: 'recNewsNurText001', fields: { [F.status]: 'Anzeigen', [F.text]: 'Unser Büro ist erreichbar.' } }], HEUTE).length, 1);
  assert.equal(newsFuerApp([{ id: 'recNewsNurBild001', fields: { [F.status]: 'Anzeigen', [F.bild]: [flyer()] } }], HEUTE).length, 1);
  assert.equal(newsFuerApp([{ id: 'recNewsNurBild201', fields: { [F.status]: 'Anzeigen', [F.bild2]: [zweites()] } }], HEUTE).length, 1);
  assert.equal(newsFuerApp([{ id: 'recNewsNurStart01', fields: { [F.status]: 'Anzeigen', [F.bildStart]: [quer()] } }], HEUTE).length, 1);
  assert.equal(newsFuerApp([{ id: 'recNewsNurStart21', fields: { [F.status]: 'Anzeigen', [F.bildStart2]: [zweites()] } }], HEUTE).length, 1);
});

test('News: an die App gehen nur Anzeige-Daten – keine Dateinamen, keine weiteren Spalten', () => {
  const r = eintrag('recNewsForm000001', {
    [F.titel]: '  Muster-\n angebot   im   Advent ', [F.text]: 'Zeile eins\r\nZeile zwei\r\n\r\n* Fußnote  ', [F.telefon]: '07000 12 34 56',
    [F.bild2]: [zweites()], [F.bildStart]: [quer()], [F.bis]: '2026-12-31', fldInternNotiz0001: 'nur fürs Büro', Notiz: 'auch intern',
  });
  const [n] = newsFuerApp([r], HEUTE);
  assert.deepEqual(Object.keys(n), ['id', 'key', 'titel', 'text', 'telefon', 'bilder', 'bilderStart', 'video']);
  assert.equal(n.video, null, 'ohne Datei in der Spalte „Video“');
  assert.equal(n.id, 'recNewsForm000001');
  assert.equal(n.titel, 'Muster- angebot im Advent');
  assert.equal(n.text, 'Zeile eins\nZeile zwei\n\n* Fußnote');
  assert.equal(n.telefon, '07000123456');
  assert.equal(n.bilder.length, 2);
  assert.equal(n.bilderStart.length, 1);
  for (const b of [...n.bilder, ...n.bilderStart]) assert.deepEqual(Object.keys(b), ['id', 'url', 'breite', 'hoehe']);
  const roh = JSON.stringify(n);
  for (const verboten of ['Flyer Musterangebot', 'Banner quer', 'Zweites Bild', 'nur fürs Büro', 'auch intern', '2026-12-31', 'createdTime', '2116508', 'Anzeigen']) {
    assert.equal(roh.includes(verboten), false, verboten);
  }
  // sehr lange Angaben werden begrenzt statt die Antwort aufzublähen
  const [lang] = newsFuerApp([eintrag('recNewsLang000001', { [F.titel]: 'T'.repeat(500), [F.text]: 'x'.repeat(9000) })], HEUTE);
  assert.equal(lang.titel.length, 200);
  assert.equal(lang.text.length, 4000);
});

test('News: Schlüssel = Eintrag + eigene Bilder – ein neues oder zweites Bild gilt wieder als neu, eine Textkorrektur nicht', () => {
  const k = (felder) => newsFuerApp([eintrag('recNewsKey0000001', felder)], HEUTE)[0].key;
  const basis = k({});
  assert.equal(basis, 'recNewsKey0000001|attFlyerHoch00001|');
  assert.equal(k({ [F.text]: 'korrigierter Text', [F.titel]: 'neuer Titel', [F.telefon]: '0700 99999' }), basis);
  assert.notEqual(k({ [F.bild]: [flyer('attFlyerNeu000001')] }), basis);
  assert.equal(k({ [F.bildStart]: [quer()] }), 'recNewsKey0000001|attFlyerHoch00001|attBannerQuer0001');
  assert.equal(k({ [F.bild]: [] }), 'recNewsKey0000001||');
  assert.equal(k({ [F.bild]: [], [F.bildStart]: [quer()] }), 'recNewsKey0000001||attBannerQuer0001');
  // zweites Bild: neuer Schlüssel – auch ein zweites Bild für die Startseite
  assert.equal(k({ [F.bild2]: [zweites()] }), 'recNewsKey0000001|attFlyerHoch00001,attZweitesBild001|');
  assert.equal(k({ [F.bildStart]: [quer()], [F.bildStart2]: [zweites()] }), 'recNewsKey0000001|attFlyerHoch00001|attBannerQuer0001,attZweitesBild001');
  // zwei Dateien in „Bild“ zählen wie „Bild“ + „Bild 2“
  assert.equal(k({ [F.bild]: [flyer(), zweites()] }), 'recNewsKey0000001|attFlyerHoch00001,attZweitesBild001|');
  // die Bilder des anderen Orts (Rückgriff) stehen nicht im Schlüssel – sie stecken schon im eigenen Teil
  assert.equal(k({ [F.bild2]: [zweites()] }).split('|')[2], '');
});

test('News: je Ort zwei Plätze – Spalte 1, Spalte 2; ist Spalte 2 leer, eine zweite Datei aus Spalte 1; nie mehr als zwei', () => {
  const n = (felder) => newsFuerApp([eintrag('recNewsPlatz00001', felder)], HEUTE)[0];
  // „Bild“ + „Bild 2“: zwei Bilder im Reiter, in dieser Reihenfolge; die Startseite (ohne eigene Bilder) bekommt dieselben zwei
  const zwei = n({ [F.bild2]: [zweites()] });
  assert.deepEqual(ids(zwei.bilder), ['attFlyerHoch00001', 'attZweitesBild001']);
  assert.deepEqual(ids(zwei.bilderStart), ['attFlyerHoch00001', 'attZweitesBild001']);
  assert.deepEqual(urls(zwei.bilder), ['https://bilder.example.invalid/attFlyerHoch00001/original', 'https://bilder.example.invalid/attZweitesBild001/original'], 'Reiter: große Fassung (1600 breit: keine Vorschau reicht für 1000 … „large“ ist 910)');
  assert.deepEqual(urls(zwei.bilderStart), ['https://bilder.example.invalid/attFlyerHoch00001/original', 'https://bilder.example.invalid/attZweitesBild001/large'], 'Startseite: kleine Fassung, wo eine reicht');
  // nur „Bild 2“ gefüllt: ein Bild, und das ganz oben
  assert.deepEqual(ids(n({ [F.bild]: [], [F.bild2]: [zweites()] }).bilder), ['attZweitesBild001']);
  // zwei Dateien in „Bild“, „Bild 2“ leer: die zweite Datei ist das zweite Bild
  assert.deepEqual(ids(n({ [F.bild]: [flyer(), zweites()] }).bilder), ['attFlyerHoch00001', 'attZweitesBild001']);
  // „Bild 2“ gefüllt UND zwei Dateien in „Bild“: „Bild 2“ gewinnt, die zweite Datei in „Bild“ zählt nicht
  assert.deepEqual(ids(n({ [F.bild]: [flyer(), zweites('attDritte00000001')], [F.bild2]: [zweites()] }).bilder), ['attFlyerHoch00001', 'attZweitesBild001']);
  // drei Dateien in „Bild“: höchstens zwei
  assert.deepEqual(ids(n({ [F.bild]: [flyer(), zweites(), zweites('attDritte00000001')] }).bilder), ['attFlyerHoch00001', 'attZweitesBild001']);
  // ein PDF in „Bild“ vor den Bildern zählt nicht mit
  const pdf = { id: 'attPdf00000000009', type: 'application/pdf', url: 'https://b.example.invalid/f.pdf' };
  assert.deepEqual(ids(n({ [F.bild]: [pdf, flyer(), zweites()] }).bilder), ['attFlyerHoch00001', 'attZweitesBild001']);
  assert.deepEqual(ids(n({ [F.bild]: [pdf], [F.bild2]: [zweites()] }).bilder), ['attZweitesBild001']);
  // dieselben Regeln auf der Startseite
  assert.deepEqual(ids(n({ [F.bildStart]: [quer()], [F.bildStart2]: [zweites()] }).bilderStart), ['attBannerQuer0001', 'attZweitesBild001']);
  assert.deepEqual(ids(n({ [F.bildStart]: [quer(), zweites()] }).bilderStart), ['attBannerQuer0001', 'attZweitesBild001']);
  assert.deepEqual(ids(n({ [F.bildStart]: [], [F.bildStart2]: [zweites()] }).bilderStart), ['attZweitesBild001']);
  // ortBilder direkt: leere Plätze entfallen, Reihenfolge bleibt
  assert.deepEqual(ortBilder([flyer()], [zweites()], BILD_BREITE_REITER).map((b) => b.id), ['attFlyerHoch00001', 'attZweitesBild001']);
  assert.deepEqual(ortBilder(undefined, [zweites()], BILD_BREITE_REITER).map((b) => b.id), ['attZweitesBild001']);
  assert.deepEqual(ortBilder([flyer(), zweites()], null, BILD_BREITE_REITER).map((b) => b.id), ['attFlyerHoch00001', 'attZweitesBild001']);
  assert.deepEqual(ortBilder([flyer(), zweites()], [quer()], BILD_BREITE_REITER).map((b) => b.id), ['attFlyerHoch00001', 'attBannerQuer0001']);
  assert.deepEqual(ortBilder(null, undefined, BILD_BREITE_REITER), []);
  assert.deepEqual(ortBilder('x', 7, BILD_BREITE_REITER), []);
});

test('News: Startseite bekommt ihre eigenen Bilder – sonst die des Reiters in der kleineren Fassung; und umgekehrt', () => {
  const n = (felder) => newsFuerApp([eintrag('recNewsStart00001', felder)], HEUTE)[0];
  // eigenes Bild für die Startseite (Querformat): kleine Vorschau; der Reiter behält sein Bild
  const beide = n({ [F.bildStart]: [quer()] });
  assert.deepEqual(beide.bilderStart, [{ id: 'attBannerQuer0001', url: 'https://bilder.example.invalid/attBannerQuer0001/large', breite: 1281, hoehe: 720 }]);
  assert.deepEqual(ids(beide.bilder), ['attFlyerHoch00001']);
  // ohne eigenes Bild: dasselbe Bild wie im Reiter – ganz, in seinem Format (hier Hochformat)
  const nurBild = n({});
  assert.deepEqual(nurBild.bilderStart, [{ id: 'attFlyerHoch00001', url: 'https://bilder.example.invalid/attFlyerHoch00001/original', breite: 1281, hoehe: 1795 }]);
  // Sobald die Startseite ein eigenes Bild hat, zeigt sie NUR ihre eigenen: „Bild 2“ kommt nicht dazu (wer auf der
  // Startseite genau ein Bild will, lässt „Bild Startseite 2“ leer)
  const eigenes = n({ [F.bild2]: [zweites()], [F.bildStart]: [quer()] });
  assert.deepEqual(ids(eigenes.bilder), ['attFlyerHoch00001', 'attZweitesBild001']);
  assert.deepEqual(ids(eigenes.bilderStart), ['attBannerQuer0001']);
  // nur „Bild Startseite 2“ gefüllt: auch das ist ein eigenes Bild der Startseite
  assert.deepEqual(ids(n({ [F.bild2]: [zweites()], [F.bildStart2]: [quer()] }).bilderStart), ['attBannerQuer0001']);
  // großes Foto ohne eigenes Startbild: Reiter bekommt die große, die Startseite die kleine Fassung derselben Datei
  const foto = { id: 'attFotoGross00001', type: 'image/jpeg', width: 6000, height: 4000, url: 'https://b.example.invalid/o', thumbnails: { large: { url: 'https://b.example.invalid/l', width: 768, height: 512 }, full: { url: 'https://b.example.invalid/f', width: 3000, height: 2000 } } };
  const gross = n({ [F.bild]: [foto] });
  assert.equal(gross.bilder[0].url, 'https://b.example.invalid/f');
  assert.equal(gross.bilderStart[0].url, 'https://b.example.invalid/l');
  assert.deepEqual([gross.bilder[0].breite / gross.bilder[0].hoehe, gross.bilderStart[0].breite / gross.bilderStart[0].hoehe], [1.5, 1.5], 'gleiches Seitenverhältnis in beiden Fassungen');
  // in „Bild Startseite“ liegt nur ein PDF: zählt nicht -> Bilder des Reiters
  const pdf = { id: 'attPdfStart000001', type: 'application/pdf', url: 'https://b.example.invalid/f.pdf' };
  assert.deepEqual(ids(n({ [F.bild2]: [zweites()], [F.bildStart]: [pdf] }).bilderStart), ['attFlyerHoch00001', 'attZweitesBild001']);
  // nur die Startseiten-Spalten gefüllt: Der Reiter zeigt diese Bilder – in der großen Fassung
  const nurStart = n({ [F.bild]: [], [F.bildStart]: [quer()], [F.bildStart2]: [zweites()] });
  assert.deepEqual(ids(nurStart.bilder), ['attBannerQuer0001', 'attZweitesBild001']);
  assert.deepEqual(urls(nurStart.bilder), ['https://bilder.example.invalid/attBannerQuer0001/original', 'https://bilder.example.invalid/attZweitesBild001/original']);
  assert.deepEqual(urls(nurStart.bilderStart), ['https://bilder.example.invalid/attBannerQuer0001/large', 'https://bilder.example.invalid/attZweitesBild001/large']);
  // gar kein Bild
  assert.deepEqual([n({ [F.bild]: [] }).bilder, n({ [F.bild]: [] }).bilderStart], [[], []]);
});

test('News: unerwartete Antworten von Airtable lösen nie einen Fehler aus', () => {
  for (const roh of [undefined, null, '', 0, {}, 'records', [null], [undefined], [42], ['rec'], [{}], [{ id: 'recOhneFelder0001' }],
    [{ id: 'recFelderNull0001', fields: null }], [{ id: 17, fields: { [F.status]: 'Anzeigen', [F.titel]: 'x' } }], [{ id: '', fields: { [F.status]: 'Anzeigen', [F.titel]: 'x' } }]]) {
    assert.deepEqual(newsFuerApp(roh, HEUTE), [], JSON.stringify(roh));
  }
  const schraeg = { id: 'recNewsSchraeg001', fields: { [F.status]: ['Anzeigen'], [F.titel]: 2026, [F.text]: { name: 'Text als Objekt' }, [F.bild]: 'kein Anhang', [F.bild2]: { url: 'https://b.example.invalid/x.png' }, [F.bildStart]: [null, 7, 'x', {}], [F.bildStart2]: 0, [F.telefon]: 712345, [F.bis]: 20261231 } };
  const [n] = newsFuerApp([schraeg], HEUTE);
  assert.deepEqual(n, { id: 'recNewsSchraeg001', key: 'recNewsSchraeg001||', titel: '2026', text: 'Text als Objekt', telefon: '712345', bilder: [], bilderStart: [], video: null });
  // auch die Spalte „Video“ darf alles enthalten
  for (const video of [undefined, null, '', 0, 'x', {}, [null], [7, 'x', {}], [{ type: 'video/mp4' }], [{ type: 'video/mp4', url: 'kein-link' }], [{ type: 'video/mp4', url: 'javascript:alert(1)' }]]) {
    const [m] = newsFuerApp([{ id: 'recNewsSchraeg002', fields: { [F.status]: 'Anzeigen', [F.titel]: 'x', [F.video]: video } }], HEUTE);
    assert.equal(m.video, null, JSON.stringify(video));
    assert.equal(m.key, 'recNewsSchraeg002||');
  }
});

// =================================================================== Server: Bilder
// Handyfoto, hochkant aufgenommen: Airtable nennt die gespeicherten Maße (quer), die Vorschauen stehen schon hochkant.
const handyfoto = (id = 'attHandyfoto00001') => ({
  id, type: 'image/jpeg', filename: 'IMG_0001.jpeg', size: 4300000, width: 4032, height: 3024,
  url: `https://bilder.example.invalid/${id}/original`,
  thumbnails: {
    small: { url: `https://bilder.example.invalid/${id}/small`, width: 27, height: 36 },
    large: { url: `https://bilder.example.invalid/${id}/large`, width: 384, height: 512 },
    full: { url: `https://bilder.example.invalid/${id}/full`, width: 2250, height: 3000 },
  },
});

test('News-Bild: die kleinste passende Vorschau, die breit genug ist – sonst das Original; nie eine größere Datei als nötig', () => {
  assert.equal(BILD_BREITE_REITER, 1000);
  assert.equal(BILD_BREITE_START, 640);
  // Hochformat-Flyer (1281 breit): „large“ ist zu schmal (365), „full“ ist so groß wie das Original -> das Original
  assert.deepEqual(bildAus([flyer()]), { id: 'attFlyerHoch00001', url: 'https://bilder.example.invalid/attFlyerHoch00001/original', breite: 1281, hoehe: 1795 });
  assert.deepEqual(bildAus([flyer()], BILD_BREITE_START), { id: 'attFlyerHoch00001', url: 'https://bilder.example.invalid/attFlyerHoch00001/original', breite: 1281, hoehe: 1795 });
  // Querformat: Für die Startseite reicht „large“ (911) und spart Daten; für den Reiter (1000) bleibt es beim Original
  assert.deepEqual(bildAus([quer()], BILD_BREITE_START), { id: 'attBannerQuer0001', url: 'https://bilder.example.invalid/attBannerQuer0001/large', breite: 1281, hoehe: 720 });
  assert.equal(bildAus([quer()], BILD_BREITE_REITER).url, 'https://bilder.example.invalid/attBannerQuer0001/original');
  assert.equal(bildAus([quer()]).url, bildAus([quer()], BILD_BREITE_REITER).url, 'ohne Angabe gilt die Breite des Reiters');
  // genau an der Grenze reicht; ein Punkt darunter nicht
  const grenze = (breite) => bildAus([{ id: 'attGrenze00000001', type: 'image/jpeg', width: 2000, height: 1000, url: 'https://b.example.invalid/o', thumbnails: { large: { url: 'https://b.example.invalid/l', width: breite, height: breite / 2 } } }], 800).url;
  assert.equal(grenze(800), 'https://b.example.invalid/l');
  assert.equal(grenze(799), 'https://b.example.invalid/o');
  // zwei passende Vorschauen: die kleinere, die reicht
  const zwei = { id: 'attZwei0000000001', type: 'image/jpeg', width: 6000, height: 4000, url: 'https://b.example.invalid/o', thumbnails: { large: { url: 'https://b.example.invalid/l', width: 1024, height: 683 }, full: { url: 'https://b.example.invalid/f', width: 3000, height: 2000 } } };
  assert.equal(bildAus([zwei], 640).url, 'https://b.example.invalid/l');
  assert.equal(bildAus([zwei], 1000).url, 'https://b.example.invalid/l');
  assert.equal(bildAus([zwei], 1100).url, 'https://b.example.invalid/f');
  assert.equal(bildAus([zwei], 3500).url, 'https://b.example.invalid/o');
  // kleines Bild: keine Vorschau ist kleiner und reicht -> das Original
  const klein = { id: 'attKlein000000001', type: 'image/png', width: 600, height: 400, url: 'https://b.example.invalid/klein/o', thumbnails: { large: { url: 'https://b.example.invalid/klein/l', width: 600, height: 400 }, full: { url: 'https://b.example.invalid/klein/f', width: 600, height: 400 } } };
  assert.deepEqual(bildAus([klein]), { id: 'attKlein000000001', url: 'https://b.example.invalid/klein/o', breite: 600, hoehe: 400 });
  assert.equal(bildAus([klein], 300).url, 'https://b.example.invalid/klein/o', 'Vorschau so groß wie das Original spart nichts');
  // ohne Vorschauen: das Original
  assert.deepEqual(bildAus([{ id: 'attOhneVorschau01', type: 'image/jpeg', width: 1600, height: 900, url: 'https://b.example.invalid/o.jpg' }]), { id: 'attOhneVorschau01', url: 'https://b.example.invalid/o.jpg', breite: 1600, hoehe: 900 });
});

test('News-Bild: eine Vorschau zählt nur, wenn ihre Maße zum Original passen – sonst könnte sie beschnitten sein', () => {
  const mit = (large, full, typ = 'image/jpeg') => ({ id: 'attPruefung000001', type: typ, width: 4000, height: 2000, url: 'https://b.example.invalid/o', thumbnails: { ...(large ? { large: { url: 'https://b.example.invalid/l', ...large } } : {}), ...(full ? { full: { url: 'https://b.example.invalid/f', ...full } } : {}) } });
  // passt (2:1) -> Vorschau
  assert.equal(bildAus([mit({ width: 1024, height: 512 })]).url, 'https://b.example.invalid/l');
  // Rundung der Vorschau (1 Punkt) stört nicht
  assert.equal(bildAus([mit({ width: 1025, height: 512 })]).url, 'https://b.example.invalid/l');
  // quadratischer Kasten statt echter Maße (z. B. 3000 × 3000), anderes Verhältnis, fehlende Maße: nicht nehmen
  for (const falsch of [{ width: 3000, height: 3000 }, { width: 1024, height: 1024 }, { width: 1024, height: 600 }, { width: 1024 }, { height: 512 }, {}, { width: '1024', height: '512' }]) {
    assert.equal(bildAus([mit(falsch)]).url, 'https://b.example.invalid/o', JSON.stringify(falsch));
    assert.equal(bildAus([mit({ width: 1024, height: 512 }, falsch)]).url, 'https://b.example.invalid/l', `large passt, full nicht: ${JSON.stringify(falsch)}`);
  }
  // Vorschau größer als das Original gibt es nicht – solche Angaben zählen nicht
  assert.equal(bildAus([mit({ width: 5000, height: 2500 })]).url, 'https://b.example.invalid/o');
  // Maße des Originals unbekannt: nichts zu prüfen -> das Original, ohne Maßangabe
  assert.deepEqual(bildAus([{ id: 'attOhneMass000001', type: 'image/png', url: 'https://b.example.invalid/o', thumbnails: { large: { url: 'https://b.example.invalid/l', width: 1024, height: 512 } } }]), { id: 'attOhneMass000001', url: 'https://b.example.invalid/o', breite: 0, hoehe: 0 });
  // Das Seitenverhältnis, das an die App geht, ist immer das des Originals – nie das einer Vorschau
  const b = bildAus([mit({ width: 1025, height: 512 })]);
  assert.deepEqual([b.breite, b.hoehe], [4000, 2000]);
});

test('News-Bild: hochkant aufgenommenes Handyfoto – gedrehte Vorschau passt, das Seitenverhältnis kommt hochkant an', () => {
  // gespeichert 4032 × 3024 (quer), angezeigt hochkant: Vorschauen 384 × 512 und 2250 × 3000
  assert.deepEqual(bildAus([handyfoto()], BILD_BREITE_REITER), { id: 'attHandyfoto00001', url: 'https://bilder.example.invalid/attHandyfoto00001/full', breite: 3024, hoehe: 4032 });
  assert.deepEqual(bildAus([handyfoto()], BILD_BREITE_START), { id: 'attHandyfoto00001', url: 'https://bilder.example.invalid/attHandyfoto00001/full', breite: 3024, hoehe: 4032 });
  // auch wenn am Ende das Original geht (keine Vorschau reicht): Maße hochkant
  assert.deepEqual(bildAus([handyfoto()], 3500), { id: 'attHandyfoto00001', url: 'https://bilder.example.invalid/attHandyfoto00001/original', breite: 3024, hoehe: 4032 });
  // gedrehte Vorschau so groß wie das Original spart nichts
  const gleichGross = { ...handyfoto('attHandyfoto00002'), thumbnails: { full: { url: 'https://b.example.invalid/f', width: 3024, height: 4032 } } };
  assert.equal(bildAus([gleichGross]).url, 'https://bilder.example.invalid/attHandyfoto00002/original');
  // quer aufgenommenes Foto: nichts gedreht
  const querFoto = { id: 'attQuerfoto000001', type: 'image/jpeg', width: 4032, height: 3024, url: 'https://b.example.invalid/o', thumbnails: { large: { url: 'https://b.example.invalid/l', width: 683, height: 512 }, full: { url: 'https://b.example.invalid/f', width: 3000, height: 2250 } } };
  assert.deepEqual(bildAus([querFoto], BILD_BREITE_START), { id: 'attQuerfoto000001', url: 'https://b.example.invalid/l', breite: 4032, hoehe: 3024 });
  assert.deepEqual(bildAus([querFoto], BILD_BREITE_REITER), { id: 'attQuerfoto000001', url: 'https://b.example.invalid/f', breite: 4032, hoehe: 3024 });
});

test('News-Bild: Bilddateien in der Reihenfolge des Felds; PDF und Unbrauchbares werden übersprungen', () => {
  const pdf = { id: 'attPdf00000000001', type: 'application/pdf', filename: 'Flyer.pdf', url: 'https://b.example.invalid/f.pdf', thumbnails: { large: { url: 'https://b.example.invalid/f-l.png', width: 900, height: 1200 } } };
  assert.equal(bildAus([pdf]), null);
  assert.equal(bildAus([pdf, quer()]).id, 'attBannerQuer0001');
  assert.equal(bildAus([flyer(), quer()]).id, 'attFlyerHoch00001');
  for (const roh of [undefined, null, '', 'bild', 7, {}, [], [null], [7], ['x'], [{}], [{ type: 'image/png' }], [{ type: 'image/png', url: '' }], [{ url: 'https://b.example.invalid/ohne-typ.png' }]]) {
    assert.equal(bildAus(roh), null, JSON.stringify(roh));
    assert.deepEqual(bilderAus(roh), [], JSON.stringify(roh));
  }
  // die Liste: alle Bilddateien in Feldreihenfolge, höchstens so viele wie gewünscht (ohne Angabe: NEWS_BILDER_JE_ORT)
  assert.deepEqual(ids(bilderAus([pdf, flyer(), quer(), zweites()])), ['attFlyerHoch00001', 'attBannerQuer0001']);
  assert.deepEqual(ids(bilderAus([pdf, flyer(), quer(), zweites()], BILD_BREITE_REITER, 3)), ['attFlyerHoch00001', 'attBannerQuer0001', 'attZweitesBild001']);
  assert.deepEqual(ids(bilderAus([flyer(), quer()], BILD_BREITE_REITER, 1)), ['attFlyerHoch00001']);
  assert.deepEqual(bilderAus([flyer()], BILD_BREITE_START), [bildAus([flyer()], BILD_BREITE_START)]);
  assert.deepEqual(bilderAus([quer(), null, 'x', zweites()], BILD_BREITE_START).map((b) => b.url), ['https://bilder.example.invalid/attBannerQuer0001/large', 'https://bilder.example.invalid/attZweitesBild001/large'], 'je Bild die passende Fassung');
  assert.deepEqual(bilderAus([pdf, pdf]), []);
  // Formate, die nicht jedes Handy zeigt (HEIC, TIFF, AVIF, SVG): nie das Original, nur eine Vorschau von Airtable
  const heic = (thumbnails) => ({ id: 'attHeic0000000001', type: 'image/heic', width: 3024, height: 4032, url: 'https://b.example.invalid/foto.heic', thumbnails });
  // passende Vorschauen: die kleinste, die reicht
  assert.deepEqual(bildAus([heic({ large: { url: 'https://b.example.invalid/foto-l.jpg', width: 384, height: 512 }, full: { url: 'https://b.example.invalid/foto-f.jpg', width: 2250, height: 3000 } })]), { id: 'attHeic0000000001', url: 'https://b.example.invalid/foto-f.jpg', breite: 3024, hoehe: 4032 });
  // keine reicht: die größte passende (besser unscharf als gar kein Bild)
  assert.equal(bildAus([heic({ large: { url: 'https://b.example.invalid/foto-l.jpg', width: 384, height: 512 } })]).url, 'https://b.example.invalid/foto-l.jpg');
  assert.equal(bildAus([heic({ large: { url: 'https://b.example.invalid/foto-l.jpg', width: 384, height: 512 }, full: { url: 'https://b.example.invalid/foto-f.jpg', width: 2250, height: 3000 } })], 5000).url, 'https://b.example.invalid/foto-f.jpg');
  assert.equal(bildAus([heic({ full: { url: 'https://b.example.invalid/foto-f.jpg', width: 2250, height: 3000 }, large: { url: 'https://b.example.invalid/foto-l.jpg', width: 384, height: 512 } })], 5000).url, 'https://b.example.invalid/foto-f.jpg');
  // Vorschau so groß wie das Original: Bei diesen Formaten ist sie die einzige anzeigbare Fassung
  assert.equal(bildAus([heic({ full: { url: 'https://b.example.invalid/foto-f.jpg', width: 3024, height: 4032 } })]).url, 'https://b.example.invalid/foto-f.jpg');
  // Maße der Vorschau passen nicht / fehlen: trotzdem die Vorschau („full“ vor „large“) – dann ohne Maßangabe
  assert.deepEqual(bildAus([heic({ large: { url: 'https://b.example.invalid/foto-l.jpg' }, full: { url: 'https://b.example.invalid/foto-f.jpg', width: 3000, height: 3000 } })]), { id: 'attHeic0000000001', url: 'https://b.example.invalid/foto-f.jpg', breite: 0, hoehe: 0 });
  assert.deepEqual(bildAus([heic({ large: { url: 'https://b.example.invalid/foto-l.jpg' } })]), { id: 'attHeic0000000001', url: 'https://b.example.invalid/foto-l.jpg', breite: 0, hoehe: 0 });
  for (const typ of ['image/heic', 'image/heif', 'image/tiff', 'image/avif', 'image/svg+xml', 'image/bmp']) {
    assert.equal(bildAus([{ id: 'attOhneVorschau02', type: typ, width: 800, height: 600, url: 'https://b.example.invalid/x' }]), null, typ);
    assert.equal(bildAus([{ id: 'attOhneVorschau02', type: typ, url: 'https://b.example.invalid/x' }, quer()]).id, 'attBannerQuer0001', typ);
    assert.equal(JSON.stringify(bildAus([{ id: 'attOhneVorschau02', type: typ, width: 800, height: 600, url: 'https://b.example.invalid/x', thumbnails: { full: { url: 'https://b.example.invalid/v', width: 800, height: 600 } } }])).includes('/x"'), false, `${typ}: das Original geht nie an die App`);
  }
  for (const typ of ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp', 'IMAGE/JPEG']) {
    assert.equal(bildAus([{ id: 'attWeb00000000001', type: typ, url: 'https://b.example.invalid/x' }]).url, 'https://b.example.invalid/x', typ);
  }
});

test('News-Bild: nur Web-Adressen; fehlende Maße werden nie erfunden', () => {
  for (const url of ['javascript:alert(1)', 'data:image/png;base64,AAAA', 'ftp://b.example.invalid/x.png', '//b.example.invalid/x.png', '/x.png', 'https://b.example.invalid/x y.png', 'https://b.example.invalid/x".png', 'https://b.example.invalid/<x>.png', `https://b.example.invalid/${'a'.repeat(4100)}`]) {
    assert.equal(bildAus([{ id: 'attAdresse0000001', type: 'image/png', url }]), null, url);
  }
  // unbrauchbare Vorschau-Adresse wird übergangen, das Original bleibt
  assert.equal(bildAus([{ id: 'attAdresse0000002', type: 'image/png', width: 1000, height: 500, url: 'https://b.example.invalid/o.png', thumbnails: { large: { url: 'javascript:alert(1)', width: 900, height: 450 }, full: null } }]).url, 'https://b.example.invalid/o.png');
  // Maße des Originals fehlen -> 0/0 (das geladene Bild bestimmt die Höhe); nichts wird geschätzt
  assert.deepEqual(bildAus([{ id: 'attMass0000000001', type: 'image/png', width: 1000, height: 500, url: 'https://b.example.invalid/o.png', thumbnails: { large: { url: 'https://b.example.invalid/l.png' } } }]), { id: 'attMass0000000001', url: 'https://b.example.invalid/o.png', breite: 1000, hoehe: 500 });
  assert.deepEqual(bildAus([{ id: 'attMass0000000002', type: 'image/png', url: 'https://b.example.invalid/o.png' }]), { id: 'attMass0000000002', url: 'https://b.example.invalid/o.png', breite: 0, hoehe: 0 });
  assert.deepEqual(bildAus([{ id: 'attMass0000000003', type: 'image/png', width: 1000, url: 'https://b.example.invalid/o.png' }]), { id: 'attMass0000000003', url: 'https://b.example.invalid/o.png', breite: 0, hoehe: 0 });
  assert.deepEqual(bildAus([{ id: 'attMass0000000004', type: 'image/png', width: -5, height: 'hoch', url: 'https://b.example.invalid/o.png' }]), { id: 'attMass0000000004', url: 'https://b.example.invalid/o.png', breite: 0, hoehe: 0 });
  assert.deepEqual(bildAus([{ id: 'attMass0000000005', type: 'image/png', width: 1000.4, height: 499.6, url: 'https://b.example.invalid/o.png' }]), { id: 'attMass0000000005', url: 'https://b.example.invalid/o.png', breite: 1000, hoehe: 500 });
  // http ist erlaubt (Prüfstand); der Browser lässt es auf der echten Seite ohnehin nicht zu
  assert.equal(bildAus([{ id: 'attHttp0000000001', type: 'image/png', url: 'http://127.0.0.1:4010/bild.png' }]).url, 'http://127.0.0.1:4010/bild.png');
});

// =================================================================== Server: Telefon
test('News-Telefon: übliche Schreibweisen ergeben eine wählbare Nummer; alles andere gibt keinen Knopf', () => {
  const gut = {
    '07000 12 34 56': '07000123456', '07000/123456': '07000123456', '07000 123-456': '07000123456', '(07000) 123456': '07000123456',
    '+49 7000 123456': '+497000123456', '+49 (0) 7000 123456': '+497000123456', '+49(0)7000123456': '+497000123456', '0049 7000 123456': '00497000123456',
    'Tel. 07000 123456': '07000123456', 'Tel.: 07000 123456': '07000123456', 'Telefon: 07000 123456': '07000123456', 'Mobil 0170 0000000': '01700000000',
    '  07000 123456  ': '07000123456', '0700.123.456': '0700123456', '07000 – 123456': '07000123456', 12345: '12345', 'tel:07000123456': '07000123456',
  };
  for (const [roh, soll] of Object.entries(gut)) assert.equal(telefonNummer(roh), soll, roh);
  assert.equal(telefonNummer(7000123456), '7000123456');
  for (const roh of ['', '   ', undefined, null, {}, [], '1234', '0'.repeat(21), 'siehe Flyer', '07000 123456 (Frau Muster)', 'Mo–Fr 8–16 Uhr 07000 123456',
    '07000 123456 oder 07000 654321', 'info@example.invalid', '07000 123456; DROP', '+', '++49 7000 123456', '07000+123456', 'Fax 07000 123456']) {
    assert.equal(telefonNummer(roh), '', JSON.stringify(roh));
  }
});

// =================================================================== Server: Laden
function newsWelt(antworten) {
  let n = 0;
  return airtableAttrappe(async () => { const a = antworten[Math.min(n, antworten.length - 1)]; n += 1; return a; });
}

test('News laden: ein Airtable-Aufruf auf die Tabelle „News“; lehnt Airtable die Abfrage ab (422), einmal schlicht lesen', async () => {
  newsMerkerZuruecksetzen();
  const zeilen = [eintrag('recNewsLaden00001'), eintrag('recNewsLaden00002', { [F.status]: 'Beendet' })];
  let p = newsWelt([antwort(200, { records: zeilen })]);
  const liste = await newsLaden(HEUTE);
  assert.deepEqual(liste.map((n) => n.id), ['recNewsLaden00001']);
  assert.equal(p.aufrufe.length, 1);
  assert.equal(p.aufrufe[0].tabelle, NEWS_TABELLE);
  assert.equal(p.aufrufe[0].methode, 'GET');
  assert.equal(p.aufrufe[0].formel, "{fld6U1WLNCYE84cAV} = 'Anzeigen'");
  assert.equal(p.aufrufe[0].url.searchParams.get('returnFieldsByFieldId'), 'true');
  // „Anzeigen bis“ gilt auch hier: gestern abgelaufen fällt weg, heute läuft noch
  const mitEnde = [eintrag('recNewsLaden00003', { [F.bis]: '2026-12-13' }), eintrag('recNewsLaden00004', { [F.bis]: '2026-12-14' })];
  newsWelt([antwort(200, { records: mitEnde })]);
  assert.deepEqual((await newsLaden('2026-12-14')).map((n) => n.id), ['recNewsLaden00004']);
  newsWelt([antwort(200, { records: mitEnde })]);
  assert.deepEqual((await newsLaden('2026-12-15')).map((n) => n.id), []);
  // ohne Angabe zählt der heutige Tag (Berlin): längst abgelaufen fällt weg, weit in der Zukunft bleibt
  newsWelt([antwort(200, { records: [eintrag('recNewsLaden00005', { [F.bis]: '2020-01-01' }), eintrag('recNewsLaden00006', { [F.bis]: '2099-12-31' })] })]);
  assert.deepEqual((await newsLaden()).map((n) => n.id), ['recNewsLaden00006']);
  // 422 (z. B. Spalte gelöscht): zweiter Versuch ohne Formel und Spaltenliste, Ergebnis gleich, EINE Meldung
  p = newsWelt([antwort(422, { error: { type: 'UNKNOWN_FIELD_NAME' } }), antwort(200, { records: zeilen })]);
  let lauf = await mitAlarmZaehler(() => newsLaden(HEUTE));
  assert.deepEqual(lauf.wert.map((n) => n.id), ['recNewsLaden00001']);
  assert.equal(p.aufrufe.length, 2);
  assert.equal(p.aufrufe[1].formel, '');
  assert.deepEqual(p.aufrufe[1].url.searchParams.getAll('fields[]'), []);
  assert.equal(p.aufrufe[1].url.searchParams.get('returnFieldsByFieldId'), 'true');
  assert.equal(lauf.alarme.length, 1);
  assert.match(lauf.alarme[0], /api\/app-data News: Airtable lehnt die Abfrage ab/);
  // dieselbe Störung noch einmal: keine zweite Meldung
  p = newsWelt([antwort(422, {}), antwort(200, { records: zeilen })]);
  lauf = await mitAlarmZaehler(() => newsLaden(HEUTE));
  assert.equal(lauf.wert.length, 1);
  assert.equal(lauf.alarme.length, 0);
  // auch der schlichte Versuch scheitert, oder ein anderer Fehler: weiterreichen (newsSicher fängt ihn)
  newsWelt([antwort(422, {}), antwort(422, {})]);
  await assert.rejects(() => newsLaden(HEUTE), (e) => e.status === 422);
  for (const status of [401, 403, 404, 429, 500, 503]) {
    p = newsWelt([antwort(status, {})]);
    await assert.rejects(() => newsLaden(HEUTE), (e) => e.status === status);
    assert.equal(p.aufrufe.length, 1, `${status}: kein zweiter Versuch`);
  }
});

test('News für die Startdaten: wirft nie – Fehler ergibt null und höchstens eine Meldung je Stunde, Überlastung keine', async () => {
  newsMerkerZuruecksetzen();
  assert.equal(NEWS_ALARM_ABSTAND_MS, 60 * 60 * 1000);
  let uhr = 1_800_000_000_000;
  const jetzt = () => uhr;
  const fehler = (status) => async () => { throw Object.assign(new Error('Airtable-Fehler'), { status }); };
  let lauf = await mitAlarmZaehler(() => newsSicher({ laden: fehler(404), jetzt }));
  assert.equal(lauf.wert, null);
  assert.equal(lauf.alarme.length, 1);
  assert.match(lauf.alarme[0], /api\/app-data News nicht geladen: Airtable-Fehler/);
  uhr += NEWS_ALARM_ABSTAND_MS - 1;
  lauf = await mitAlarmZaehler(() => newsSicher({ laden: fehler(500), jetzt }));
  assert.equal(lauf.wert, null);
  assert.equal(lauf.alarme.length, 0, 'innerhalb der Stunde keine zweite Meldung');
  uhr += 1;
  lauf = await mitAlarmZaehler(() => newsSicher({ laden: fehler(500), jetzt }));
  assert.equal(lauf.alarme.length, 1, 'nach einer Stunde wieder');
  // Überlastung (429) meldet sich nie – auch nicht als erste Störung
  newsMerkerZuruecksetzen();
  lauf = await mitAlarmZaehler(() => newsSicher({ laden: fehler(429), jetzt }));
  assert.equal(lauf.wert, null);
  assert.equal(lauf.alarme.length, 0);
  // ... und verbraucht die Meldung für einen echten Fehler danach nicht
  lauf = await mitAlarmZaehler(() => newsSicher({ laden: fehler(500), jetzt }));
  assert.equal(lauf.alarme.length, 1);
  // geworfen wird auch bei einem Fehler ohne Status oder einem Text nicht
  newsMerkerZuruecksetzen();
  assert.equal((await mitAlarmZaehler(() => newsSicher({ laden: async () => { throw 'kaputt'; }, jetzt }))).wert, null); // eslint-disable-line no-throw-literal
  assert.equal((await mitAlarmZaehler(() => newsSicher({ laden: async () => { throw undefined; }, jetzt }))).wert, null); // eslint-disable-line no-throw-literal
  // ein Fehler wird nicht gemerkt: Der nächste Aufruf fragt wieder – und bekommt die Liste, sobald es geht
  newsMerkerZuruecksetzen();
  assert.equal((await mitAlarmZaehler(() => newsSicher({ laden: fehler(500), jetzt }))).wert, null);
  assert.deepEqual(await newsSicher({ laden: async () => [{ id: 'recNewsOk00000001' }], jetzt }), [{ id: 'recNewsOk00000001' }]);
  newsMerkerZuruecksetzen();
});

test('News für die Startdaten: höchstens eine Airtable-Abfrage je Minute und Funktionsinstanz – News sind für alle Klienten gleich', async () => {
  newsMerkerZuruecksetzen();
  assert.equal(NEWS_MERKEN_MS, 60 * 1000);
  let uhr = 1_800_000_000_000;
  const jetzt = () => uhr;
  let abfragen = 0;
  let stand = [{ id: 'recNewsMerk000001' }];
  const laden = async () => { abfragen += 1; return stand; };
  // erste Anfrage fragt, weitere innerhalb der Minute nicht – auch wenn das Büro inzwischen etwas geändert hat
  assert.deepEqual(await newsSicher({ laden, jetzt }), [{ id: 'recNewsMerk000001' }]);
  stand = [{ id: 'recNewsMerk000002' }];
  uhr += NEWS_MERKEN_MS - 1;
  assert.deepEqual(await newsSicher({ laden, jetzt }), [{ id: 'recNewsMerk000001' }]);
  assert.equal(abfragen, 1);
  // nach einer Minute: frische Abfrage – die Änderung ist da
  uhr += 1;
  assert.deepEqual(await newsSicher({ laden, jetzt }), [{ id: 'recNewsMerk000002' }]);
  assert.equal(abfragen, 2);
  // auch eine leere Liste wird gemerkt (kein Eintrag läuft – der häufigste Fall)
  newsMerkerZuruecksetzen();
  abfragen = 0;
  stand = [];
  assert.deepEqual(await newsSicher({ laden, jetzt }), []);
  assert.deepEqual(await newsSicher({ laden, jetzt }), []);
  assert.equal(abfragen, 1);
  // viele Klienten öffnen gleichzeitig die App: EINE Abfrage, alle bekommen dieselbe Antwort
  newsMerkerZuruecksetzen();
  abfragen = 0;
  stand = [{ id: 'recNewsMerk000003' }];
  let freigeben;
  const langsam = () => { abfragen += 1; return new Promise((r) => { freigeben = () => r(stand); }); };
  const wartende = [newsSicher({ laden: langsam, jetzt }), newsSicher({ laden: langsam, jetzt }), newsSicher({ laden: langsam, jetzt })];
  await kurzWarten(5);
  assert.equal(abfragen, 1);
  freigeben();
  assert.deepEqual(await Promise.all(wartende), [stand, stand, stand]);
  assert.equal(abfragen, 1);
  // gleichzeitige Anfragen bei einem Fehler: alle bekommen null, EINE Meldung, nichts wird gemerkt
  newsMerkerZuruecksetzen();
  abfragen = 0;
  let scheitern;
  const kaputt = () => { abfragen += 1; return new Promise((_, r) => { scheitern = () => r(Object.assign(new Error('Airtable-Fehler'), { status: 500 })); }); };
  const lauf = await mitAlarmZaehler(async () => {
    const w = [newsSicher({ laden: kaputt, jetzt }), newsSicher({ laden: kaputt, jetzt })];
    await kurzWarten(5);
    scheitern();
    return Promise.all(w);
  });
  assert.deepEqual(lauf.wert, [null, null]);
  assert.equal(abfragen, 1);
  assert.equal(lauf.alarme.length, 1);
  assert.deepEqual(await newsSicher({ laden, jetzt }), [{ id: 'recNewsMerk000003' }], 'danach wird wieder gefragt');
  // ein Fehler, der sofort kommt (ohne Wartezeit): Auch danach ist die Abfrage wieder frei – nichts bleibt hängen
  newsMerkerZuruecksetzen();
  const sofort = await mitAlarmZaehler(() => newsSicher({ laden: () => { throw new Error('sofort kaputt'); }, jetzt }));
  assert.equal(sofort.wert, null);
  assert.equal(sofort.alarme.length, 1);
  assert.deepEqual(await newsSicher({ laden, jetzt }), [{ id: 'recNewsMerk000003' }]);
  // und eine Antwort, die sofort kommt: wird gemerkt, die nächste Anfrage fragt nicht
  newsMerkerZuruecksetzen();
  abfragen = 0;
  assert.deepEqual(await newsSicher({ laden: () => { abfragen += 1; return stand; }, jetzt }), stand);
  assert.deepEqual(await newsSicher({ laden: () => { abfragen += 1; return stand; }, jetzt }), stand);
  assert.equal(abfragen, 1);
  newsMerkerZuruecksetzen();
});

// =================================================================== /api/app-data
const TOKEN = 'TestToken_news_abcdefghijklmnopqrstuvwxyz';
const PID = 'recPatNews0000001';
function appWelt({ news = [eintrag('recNewsApp0000001', { [F.bild2]: [zweites()], [F.bildStart]: [quer()], [F.telefon]: '07000 123456' })], newsStatus = 200, zuletztAktiv = new Date().toISOString() } = {}) {
  newsMerkerZuruecksetzen(); // jede Welt beginnt ohne gemerkte News-Liste (sonst bliebe die der vorigen Welt eine Minute stehen)
  const lauf = [];
  const p = airtableAttrappe(async (a) => {
    const eintragLauf = { tabelle: a.tabelle, methode: a.methode, start: Date.now(), ende: 0 };
    lauf.push(eintragLauf);
    await kurzWarten(20);
    eintragLauf.ende = Date.now();
    if (a.tabelle === T.PATIENTEN && a.methode === 'GET') return antwort(200, { records: [{ id: PID, createdTime: '2026-01-01T00:00:00.000Z', fields: { Name: 'Erika Musterfrau', Session_Token: TOKEN, ...(zuletztAktiv ? { Zuletzt_aktiv: zuletztAktiv } : {}) } }] });
    if (a.tabelle === T.PATIENTEN) return antwort(200, { id: PID });
    if (a.tabelle === NEWS_TABELLE) return antwort(newsStatus, newsStatus === 200 ? { records: news } : { error: 'x' });
    if (a.tabelle === T.MITTEILUNGEN) return antwort(200, { records: [{ id: 'recMitNews0000001', createdTime: '2026-12-13T08:00:00.000Z', fields: { Titel: 'Weihnachtszeiten', Typ: 'Broadcast', Nachricht: 'Erfundene Mitteilung.', Zielgruppe: 'Alle Patienten', Gesendet_Am: '2026-12-13T08:00:00.000Z', Gesendeter_Text: 'Erfundene Mitteilung.' } }] });
    return antwort(200, { records: [] });
  });
  return { p, lauf };
}
const abruf = async (query) => {
  const res = antwortObjekt();
  const req = anfrage({ method: 'GET', token: TOKEN });
  req.query = query;
  await appData(req, res);
  return res;
};

test('app-data: News kommen nur mit ?mitteilungen=1 – sonst keine Abfrage und kein Feld', async () => {
  newsMerkerZuruecksetzen();
  let w = appWelt();
  let res = await abruf({});
  assert.equal(res.statusCode, 200);
  assert.equal('news' in res.body.data, false);
  assert.equal(w.p.aufrufe.some((a) => a.tabelle === NEWS_TABELLE), false);
  assert.deepEqual(Object.keys(res.body.data).sort(), ['besuche', 'dokumente', 'kontakte', 'patienten_daten', 'tasks']);
  w = appWelt();
  res = await abruf({ mitteilungen: '1' });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(Object.keys(res.body.data).sort(), ['besuche', 'dokumente', 'kontakte', 'mitteilungen', 'news', 'patienten_daten', 'tasks']);
  assert.equal(w.p.aufrufe.filter((a) => a.tabelle === NEWS_TABELLE).length, 1, 'genau ein Aufruf mehr');
  assert.deepEqual(res.body.data.news, [{
    id: 'recNewsApp0000001', key: 'recNewsApp0000001|attFlyerHoch00001,attZweitesBild001|attBannerQuer0001', titel: 'Musterangebot', text: 'Ein erfundener Beispieltext.', telefon: '07000123456',
    bilder: [
      { id: 'attFlyerHoch00001', url: 'https://bilder.example.invalid/attFlyerHoch00001/original', breite: 1281, hoehe: 1795 },
      { id: 'attZweitesBild001', url: 'https://bilder.example.invalid/attZweitesBild001/original', breite: 1600, hoehe: 900 },
    ],
    bilderStart: [{ id: 'attBannerQuer0001', url: 'https://bilder.example.invalid/attBannerQuer0001/large', breite: 1281, hoehe: 720 }],
    video: null,
  }]);
  assert.equal(res.body.data.mitteilungen.length, 1);
  // zweiter Abruf innerhalb einer Minute (dieselbe Funktionsinstanz): News aus der Merkliste – kein weiterer Aufruf
  const zweiter = await abruf({ mitteilungen: '1' });
  assert.deepEqual(zweiter.body.data.news, res.body.data.news);
  assert.equal(w.p.aufrufe.filter((a) => a.tabelle === NEWS_TABELLE).length, 1, 'kein zweiter Aufruf auf „News“');
  assert.equal(w.p.aufrufe.filter((a) => a.tabelle === T.MITTEILUNGEN).length >= 2, true, 'die Mitteilungen werden weiter je Klient gelesen');
  // andere Werte des Schalters zählen nicht
  for (const wert of ['0', 'true', '', '11']) {
    w = appWelt();
    res = await abruf({ mitteilungen: wert });
    assert.equal('news' in res.body.data, false, wert);
    assert.equal(w.p.aufrufe.some((a) => a.tabelle === NEWS_TABELLE), false, wert);
  }
  // kein laufender Eintrag: leere Liste (die App räumt Reiter und Banner dann ab)
  w = appWelt({ news: [] });
  res = await abruf({ mitteilungen: '1' });
  assert.deepEqual(res.body.data.news, []);
});

test('app-data: News werden NACH den Mitteilungen gelesen – nie mehr Airtable-Abfragen gleichzeitig als bisher', async () => {
  newsMerkerZuruecksetzen();
  // „Zuletzt aktiv“ veraltet: zusätzlich läuft der Schreibzugriff – der dichteste Fall
  const w = appWelt({ zuletztAktiv: new Date(Date.now() - 60 * 60 * 1000).toISOString() });
  const res = await abruf({ mitteilungen: '1' });
  assert.equal(res.statusCode, 200);
  const news = w.lauf.find((l) => l.tabelle === NEWS_TABELLE);
  const mitteilungen = w.lauf.find((l) => l.tabelle === T.MITTEILUNGEN);
  assert.ok(news && mitteilungen);
  assert.ok(mitteilungen.ende > 0 && news.start >= mitteilungen.ende, 'News starten erst, wenn die Mitteilungen da sind');
  // bisher gleichzeitig: Schreibzugriff + Einsätze + Aufgaben + Dokumente + Kontakte + Mitteilungen = 6
  assert.equal(w.p.maxGleichzeitig, 6);
  // Aufrufe insgesamt: Anmeldung, Schreibzugriff, vier Tabellen, Mitteilungen, News
  assert.equal(w.p.aufrufe.length, 8);
});

test('app-data: scheitern die News, kommen alle anderen Daten trotzdem – ohne das Feld, mit einer Meldung', async () => {
  for (const status of [404, 500, 403]) {
    newsMerkerZuruecksetzen();
    const w = appWelt({ newsStatus: status });
    const lauf = await mitAlarmZaehler(() => abruf({ mitteilungen: '1' }));
    const res = lauf.wert;
    assert.equal(res.statusCode, 200, String(status));
    assert.deepEqual(Object.keys(res.body.data).sort(), ['besuche', 'dokumente', 'kontakte', 'mitteilungen', 'patienten_daten', 'tasks'], String(status));
    assert.equal(res.body.data.mitteilungen.length, 1);
    assert.equal(res.body.data.patienten_daten.id, PID);
    assert.equal(lauf.alarme.length, 1, String(status));
    assert.match(lauf.alarme[0], /News nicht geladen/);
    assert.equal(w.p.aufrufe.filter((a) => a.tabelle === NEWS_TABELLE).length, 1);
    // zweiter Abruf kurz danach (dieselbe Funktionsinstanz): keine zweite Meldung – gefragt wird aber wieder,
    // ein Fehler wird nicht gemerkt
    assert.equal((await mitAlarmZaehler(() => abruf({ mitteilungen: '1' }))).alarme.length, 0, String(status));
    assert.equal(w.p.aufrufe.filter((a) => a.tabelle === NEWS_TABELLE).length, 2, String(status));
  }
  // Überlastung nur bei den News: Die Startdaten kommen, keine Meldung
  newsMerkerZuruecksetzen();
  appWelt({ newsStatus: 429 });
  const lauf = await mitAlarmZaehler(() => abruf({ mitteilungen: '1' }));
  assert.equal(lauf.wert.statusCode, 200);
  assert.equal('news' in lauf.wert.body.data, false);
  assert.equal(lauf.alarme.length, 0);
  newsMerkerZuruecksetzen();
});

test('News gehen an keine andere Stelle: kein Push, nicht in der Mitarbeiter-App, kein Schreibzugriff', () => {
  for (const datei of ['api/push-event.js', 'api/ma-termine.js', 'api/_mitteilungen.js', 'api/_push.js', 'api/service-submit.js', 'public/sw.js']) {
    assert.equal(/_news|NEWS_|newsSicher/.test(lies(datei)), false, datei);
  }
  const quelle = lies('api/_news.js');
  assert.equal(/method:\s*'(POST|PATCH|PUT|DELETE)'/.test(quelle), false, 'api/_news.js liest nur');
  assert.equal(/\bairtable\(/.test(quelle.replace(/^\s*\/\/.*$/gm, '')), false, 'nur fetchAll (GET)');
  // einzige Stelle, die News lädt: /api/app-data
  assert.match(lies('api/app-data.js'), /\.then\(async \(m\) => \[m, await newsSicher\(\)\]\)/);
});

// =================================================================== App: Regeln (src/news.ts)
const BILD_F = { id: 'attFlyerHoch00001', url: 'https://bilder.example.invalid/f', breite: 1281, hoehe: 1795 };
const BILD_Z = { id: 'attZweitesBild001', url: 'https://bilder.example.invalid/z', breite: 1600, hoehe: 900 };
const BILD_Q = { id: 'attBannerQuer0001', url: 'https://bilder.example.invalid/q', breite: 911, hoehe: 512 };
const E = (felder = {}) => ({
  id: 'recNewsApp0000001', key: 'recNewsApp0000001|attFlyerHoch00001,attZweitesBild001|attBannerQuer0001', titel: 'Musterangebot', text: 'Ein erfundener Beispieltext.', telefon: '07000123456',
  bilder: [BILD_F, BILD_Z], bilderStart: [BILD_Q], video: null, ...felder,
});

test('App: Antwort des Servers wird zur sicheren Liste – nie ein Absturz bei unerwarteten Daten', () => {
  assert.deepEqual(N.newsListe([E()]), [E()]);
  for (const roh of [undefined, null, '', 0, {}, 'news', [null], [undefined], [7], ['x'], [[]], [{}], [{ id: '' }], [{ id: 7, titel: 'x' }], [{ id: 'recLeer0000000001' }],
    [{ id: 'recLeer0000000002', titel: '   ', text: '\n', bilder: null, bilderStart: {} }], [{ id: 'recLeer0000000003', bilder: [null, 'x', { url: '/x.png' }], bilderStart: 'kein Feld' }]]) {
    assert.deepEqual(N.newsListe(roh), [], JSON.stringify(roh));
  }
  // doppelte IDs: nur der erste Eintrag (doppelte Schlüssel brächten React durcheinander)
  assert.deepEqual(N.newsListe([E(), E({ titel: 'Kopie' })]).map((n) => n.titel), ['Musterangebot']);
  // unbrauchbare Teile entfallen, der Eintrag bleibt
  const [n] = N.newsListe([{ id: 'recTeil0000000001', titel: 7, text: 'Nur Text\r\nzweite Zeile', telefon: '0700 123 (Büro)', bilder: [{ url: 'javascript:alert(1)' }], bilderStart: 'kein Objekt', key: '' }]);
  assert.deepEqual(n, { id: 'recTeil0000000001', key: 'recTeil0000000001', titel: '', text: 'Nur Text\nzweite Zeile', telefon: '', bilder: [], bilderStart: [], video: null });
  // Bilderliste: Unbrauchbares entfällt, doppelte Adressen entfallen, höchstens zwei
  assert.equal(N.NEWS_BILDER_JE_ORT, 2);
  assert.deepEqual(N.newsBilder([BILD_F, BILD_Z]), [BILD_F, BILD_Z]);
  assert.deepEqual(N.newsBilder([null, BILD_F, 'x', { url: 'javascript:alert(1)' }, BILD_Z]), [BILD_F, BILD_Z]);
  assert.deepEqual(N.newsBilder([BILD_F, { ...BILD_Z, url: BILD_F.url }]), [BILD_F], 'dieselbe Adresse zweimal: einmal');
  assert.deepEqual(N.newsBilder([BILD_F, BILD_Z, BILD_Q]), [BILD_F, BILD_Z], 'höchstens zwei – das dritte entfällt');
  assert.deepEqual(N.newsBilder([BILD_F, { url: 'x' }, BILD_Z, BILD_Q]), [BILD_F, BILD_Z]);
  for (const roh of [undefined, null, 'x', 7, {}, BILD_F]) assert.deepEqual(N.newsBilder(roh), [], JSON.stringify(roh));
  assert.deepEqual(N.newsListe([E({ bilder: [BILD_F, BILD_Z, BILD_Q], bilderStart: [BILD_Q, BILD_Q] })])[0].bilder, [BILD_F, BILD_Z]);
  assert.deepEqual(N.newsListe([E({ bilder: [BILD_F, BILD_Z, BILD_Q], bilderStart: [BILD_Q, BILD_Q] })])[0].bilderStart, [BILD_Q]);
  // Telefon: nur Ziffern mit höchstens einem „+“ vorn (so kommt es vom Server)
  for (const [roh, soll] of [['07000123456', '07000123456'], ['+497000123456', '+497000123456'], ['1234', ''], ['07000 123456', ''], ['tel:07000123456', ''], ['+', ''], [7000123456, ''], ['0'.repeat(21), '']]) {
    assert.equal(N.newsListe([E({ telefon: roh })])[0].telefon, soll, String(roh));
  }
  // Bild: Maße nur, wenn beide da sind; Adresse muss eine Web-Adresse sein
  assert.deepEqual(N.newsBild({ id: 'att1', url: 'https://b.example.invalid/x.png', breite: 1000, hoehe: 0 }), { id: 'att1', url: 'https://b.example.invalid/x.png', breite: 0, hoehe: 0 });
  assert.deepEqual(N.newsBild({ id: 'att1', url: 'https://b.example.invalid/x.png', breite: 1000.4, hoehe: 499.6 }), { id: 'att1', url: 'https://b.example.invalid/x.png', breite: 1000, hoehe: 500 });
  assert.deepEqual(N.newsBild({ url: 'http://127.0.0.1:4010/x.png' }), { id: '', url: 'http://127.0.0.1:4010/x.png', breite: 0, hoehe: 0 });
  for (const url of ['', 'data:image/png;base64,AAAA', '/x.png', 'https://b.example.invalid/x y.png', 7, null]) assert.equal(N.newsBild({ url }), null, String(url));
  for (const roh of [null, undefined, 'x', 7, [], [{ url: 'https://b.example.invalid/x.png' }]]) assert.equal(N.newsBild(roh), null);
  // überlange Angaben werden begrenzt
  const [lang] = N.newsListe([E({ titel: 'T'.repeat(500), text: 'x'.repeat(9000) })]);
  assert.equal(lang.titel.length, 200);
  assert.equal(lang.text.length, 4000);
});

test('App: Startseite nimmt ihre eigenen Bilder, sonst die des Reiters – und umgekehrt; Alternativtexte; Knopf „Anrufen“ nur mit Nummer', () => {
  assert.deepEqual(N.startBilder(E()), [BILD_Q]);
  assert.deepEqual(N.startBilder(E({ bilderStart: [] })), [BILD_F, BILD_Z], 'ohne eigene Bilder: die Bilder des Reiters, unbeschnitten');
  assert.deepEqual(N.startBilder(E({ bilder: [], bilderStart: [] })), []);
  assert.deepEqual(N.reiterBilder(E()), [BILD_F, BILD_Z]);
  assert.deepEqual(N.reiterBilder(E({ bilder: [] })), [BILD_Q]);
  assert.deepEqual(N.reiterBilder(E({ bilder: [], bilderStart: [] })), []);
  // Alternativtext: das oberste Bild trägt den Titel, jedes weitere „Titel (Bild n)“; ohne Titel bleibt er leer
  assert.equal(N.bildAlt('Musterangebot', 0), 'Musterangebot');
  assert.equal(N.bildAlt('Musterangebot', 1), 'Musterangebot (Bild 2)');
  assert.equal(N.bildAlt('Musterangebot', 2), 'Musterangebot (Bild 3)');
  assert.equal(N.bildAlt('', 0), '');
  assert.equal(N.bildAlt('', 1), '');
  assert.equal(N.telLink(E()), 'tel:07000123456');
  assert.equal(N.telLink(E({ telefon: '+497000123456' })), 'tel:+497000123456');
  assert.equal(N.telLink(E({ telefon: '' })), '');
});

test('App: Text in Absätzen – Zeilen mit „*“ sind Fußnoten; die Startseite zeigt den ersten Absatz und die Fußnoten', () => {
  const text = 'Mehr Sicherheit zu Hause.\nWir beraten Sie gern.\n\nZweiter Absatz.\n* Voraussetzung: erfundene Bedingung.\n*Zweite Fußnote\nNach den Fußnoten.';
  assert.deepEqual(N.absaetze(text), [
    { text: 'Mehr Sicherheit zu Hause.\nWir beraten Sie gern.', fussnote: false },
    { text: 'Zweiter Absatz.', fussnote: false },
    { text: '* Voraussetzung: erfundene Bedingung.', fussnote: true },
    { text: '*Zweite Fußnote', fussnote: true },
    { text: 'Nach den Fußnoten.', fussnote: false },
  ]);
  assert.deepEqual(N.startAbsaetze(text), [
    { text: 'Mehr Sicherheit zu Hause.\nWir beraten Sie gern.', fussnote: false },
    { text: '* Voraussetzung: erfundene Bedingung.', fussnote: true },
    { text: '*Zweite Fußnote', fussnote: true },
  ]);
  assert.deepEqual(N.absaetze('  Eine Zeile  \r\n\r\n\r\n  noch eine '), [{ text: 'Eine Zeile', fussnote: false }, { text: 'noch eine', fussnote: false }]);
  assert.deepEqual(N.absaetze('* nur Fußnote'), [{ text: '* nur Fußnote', fussnote: true }]);
  assert.deepEqual(N.startAbsaetze('* nur Fußnote'), [{ text: '* nur Fußnote', fussnote: true }]);
  assert.deepEqual(N.absaetze('3 * 4 ist zwölf'), [{ text: '3 * 4 ist zwölf', fussnote: false }], 'Stern mitten in der Zeile ist keine Fußnote');
  for (const leer of ['', '   ', '\n\n', undefined, null]) {
    assert.deepEqual(N.absaetze(leer), []);
    assert.deepEqual(N.startAbsaetze(leer), []);
  }
});

test('App: roter Punkt – neu ist jeder Eintrag, dessen Schlüssel auf dem Gerät noch nicht gemerkt ist', () => {
  const K1 = 'recNewsApp0000001|attFlyerHoch00001,attZweitesBild001|attBannerQuer0001';
  const liste = [E(), E({ id: 'recNewsApp0000002', key: 'recNewsApp0000002||' })];
  assert.deepEqual(N.neueNews(liste, null), [K1, 'recNewsApp0000002||'], 'erste Nutzung: alles ist neu');
  assert.deepEqual(N.neueNews(liste, []), [K1, 'recNewsApp0000002||']);
  assert.deepEqual(N.neueNews(liste, ['recNewsApp0000002||']), [K1]);
  assert.deepEqual(N.neueNews(liste, ['recNewsApp0000002||', K1, 'alt']), []);
  // neues oder zweites Bild am selben Eintrag = neuer Schlüssel = wieder neu
  assert.deepEqual(N.neueNews([E({ key: 'recNewsApp0000001|attFlyerNeu000001|' })], [K1]), ['recNewsApp0000001|attFlyerNeu000001|']);
  assert.deepEqual(N.neueNews([E({ key: 'recNewsApp0000001|attFlyerHoch00001|attBannerQuer0001' })], [K1]), ['recNewsApp0000001|attFlyerHoch00001|attBannerQuer0001']);
  assert.deepEqual(N.neueNews([], null), []);
  assert.deepEqual(N.neueNews(liste, 'kaputt'), liste.map((n) => n.key), 'unlesbarer Speicher zählt wie leer');
  assert.equal(N.newsGesehenSchluessel('recPatNews0000001'), 'wl_pat_news_gesehen_recPatNews0000001');
});

test('App: Bilder nie beschnitten, nie verzerrt – volle Breite, Höhe nach dem Bild; zwischen zweien ein sichtbarer Steg', () => {
  // volle Breite, Höhe nach dem Bild; dazu nur ein heller Grund, solange das Bild lädt – kein Rand, keine andere Breite
  assert.equal(N.NEWS_BILD_KLASSEN, 'block w-full h-auto bg-[#F9F7F4]');
  for (const klasse of N.NEWS_BILD_KLASSEN.split(' ')) {
    assert.equal(/^(object-|aspect-|max-h-|min-h-|max-w-|h-(?!auto$)|w-(?!full$)|p[xylrtb]?-|m[xylrtb]?-|rounded|border)/.test(klasse), false, klasse);
  }
  const klassen = N.NEWS_BILD_KLASSEN.split(' ');
  assert.ok(klassen.includes('w-full') && klassen.includes('h-auto'));
  // ein einzelnes Bild: genau diese Klassen (wie bisher, die Karte rundet oben)
  assert.equal(N.bildKlassen(0, 1), N.NEWS_BILD_KLASSEN);
  assert.equal(N.bildKlassen(0, 0), N.NEWS_BILD_KLASSEN);
  // zwei Bilder (Wunsch Karl, 15.12.2026): sichtbar getrennt – beiger Steg über die ganze Breite, 16 Punkte hoch, die
  // zugewandten Ecken der Bilder gerundet wie die Karte (3xl = 24 Punkte); kein Rand, kein Abstand, keine andere Breite
  assert.equal(N.NEWS_STEG_HOEHE, 16);
  assert.equal(N.NEWS_STEG_KLASSEN, 'block h-4 bg-[#efe9e0]');
  assert.equal(N.bildKlassen(0, 2), `${N.NEWS_BILD_KLASSEN} rounded-b-3xl`, 'oberes Bild: unten gerundet');
  assert.equal(N.bildKlassen(1, 2), `${N.NEWS_BILD_KLASSEN} rounded-t-3xl`, 'unteres Bild: oben gerundet');
  assert.equal(N.bildKlassen(1, 3), `${N.NEWS_BILD_KLASSEN} rounded-3xl`, 'ein mittleres Bild (falls je erlaubt): beide Seiten');
  for (const klasse of [N.bildKlassen(0, 2), N.bildKlassen(1, 2)].flatMap((k) => k.split(' '))) {
    assert.equal(/^(object-|aspect-|max-h-|min-h-|max-w-|h-(?!auto$)|w-(?!full$)|p[xylrtb]?-|m[xylrtb]?-|border)/.test(klasse), false, klasse);
  }
  for (const klasse of N.NEWS_STEG_KLASSEN.split(' ')) assert.equal(/^(m[xylrtb]?-|p[xylrtb]?-|w-|rounded|border)/.test(klasse), false, klasse);
  assert.deepEqual(N.bildMasse({ id: 'a', url: 'https://b.example.invalid/x', breite: 911, hoehe: 512 }), { width: 911, height: 512 });
  assert.deepEqual(N.bildMasse({ id: 'a', url: 'https://b.example.invalid/x', breite: 0, hoehe: 0 }), {});
  assert.deepEqual(N.bildMasse({ id: 'a', url: 'https://b.example.invalid/x', breite: 911, hoehe: 0 }), {});
  assert.equal(N.NEWS_REITER, 'news');
  assert.equal(N.NEWS_REITER_NAME, 'News');
  assert.equal(N.NEWS_ABSCHNITT, 'Aktuelles & Angebote');
});

// =================================================================== App: Einbau (src/App.tsx)
test('Einbau: jedes News-Bild läuft über einen Baustein – ohne Zuschnitt, ohne feste Höhe; bis zu zwei untereinander mit Steg', () => {
  const baustein = app.slice(app.indexOf('function NewsBildAnzeige('), app.indexOf('function NewsSteg('));
  assert.match(baustein, /<img src=\{bild\.url\} alt=\{alt\} \{\.\.\.bildMasse\(bild\)\} decoding="async" className=\{klassen\} onError=\{\(\) => fehler\.melden\(bild\.url\)\} \/>/);
  // der Steg: rein optisch, ein <span> (der Banner ist als Ganzes ein Knopf – darin sind keine <div>/<hr> erlaubt)
  const steg = app.slice(app.indexOf('function NewsSteg('), app.indexOf('function NewsBilder('));
  assert.match(steg, /return <span aria-hidden="true" className=\{NEWS_STEG_KLASSEN\} \/>;/);
  // die Liste: Bilder, die nicht luden, entfallen (das nächste rückt nach oben); vor jedem weiteren Bild der Steg, die
  // Klassen nach Lage unter den sichtbaren Bildern (ein einzelnes bleibt ohne Rundung)
  const liste = app.slice(app.indexOf('function NewsBilder('), app.indexOf('function NewsAbsaetze('));
  assert.match(liste, /const sichtbar = bilder\.filter\(\(b\) => !fehler\.fehlt\[b\.url\]\);/);
  // versatz = Blätter über den Bildern (0 = keine – dann ist alles wie bisher: Steg erst vor dem zweiten Bild; 1 = ein Video)
  assert.match(liste, /function NewsBilder\(\{ bilder, alt, fehler, versatz = 0 \}/);
  assert.match(liste, /sichtbar\.map\(\(b, i\) => <React\.Fragment key=\{b\.url\}>\{i \+ versatz > 0 && <NewsSteg \/>\}<NewsBildAnzeige bild=\{b\} alt=\{bildAlt\(alt, i\)\} fehler=\{fehler\} klassen=\{bildKlassen\(i \+ versatz, sichtbar\.length \+ versatz\)\} \/><\/React\.Fragment>\)/);
  const news = app.slice(app.indexOf('// --- NEWS DER KLIENTEN-APP'), app.indexOf('export default function App() {'));
  assert.equal((news.match(/<img\b/g) || []).length, 1, 'kein zweites <img> an den Bausteinen vorbei');
  assert.equal((news.match(/<NewsBildAnzeige /g) || []).length, 1, 'einzelne Bilder nur über die Liste');
  assert.equal((news.match(/<NewsSteg \/>/g) || []).length, 1, 'der Steg nur über die Liste');
  assert.equal((news.match(/NEWS_STEG_KLASSEN/g) || []).length, 1);
  assert.equal(app.includes('NEWS_BILD_KLASSEN_DARUNTER'), false, 'der alte 4-Punkte-Steg ist weg');
  assert.equal(app.includes('NEWS_BILD_KLASSEN'), false, 'die Klassen kommen nur noch über bildKlassen');
  // (der Video-Baustein steht dazwischen und hat eigene Regeln – siehe die Video-Tests weiter unten)
  const ohneVideo = news.slice(0, news.indexOf('// --- INFOVIDEO IM REITER')) + news.slice(news.indexOf('// Text unter dem Bild'));
  assert.ok(ohneVideo.length < news.length && ohneVideo.includes('function NewsBanner(') && !ohneVideo.includes('<video'));
  assert.equal(/object-(cover|contain|fill|none|scale-down)|aspect-\[|aspect-(video|square)|style=\{\{[^}]*(height|objectFit)/.test(ohneVideo), false);
  assert.equal(/background(Image)?:/.test(news), false, 'kein Hintergrundbild (würde beschnitten)');
  // die übrige App zeigt News-Bilder nur über diese Bausteine: Banner mit den Startseiten-Bildern, Karte mit denen des Reiters
  assert.equal((app.match(/<NewsBilder /g) || []).length, 2);
  assert.ok(app.includes('<NewsBilder bilder={startBilder(eintrag)} alt="" fehler={fehler} />'), 'Banner: Bilder ohne Alternativtext (der Knopf trägt die Beschriftung)');
  assert.ok(app.includes('const bilder = reiterBilder(eintrag);') && app.includes('<NewsBilder bilder={bilder} alt={eintrag.titel} fehler={fehler} versatz={eintrag.video ? 1 : 0} />'), 'Karte: Bilder mit dem Titel als Alternativtext; unter einem Video mit Steg');
  assert.equal((app.match(/startBilder\(eintrag\)/g) || []).length, 1);
  assert.equal((app.match(/reiterBilder\(eintrag\)/g) || []).length, 1);
  // die Bilder stehen ganz oben in Banner und Karte – vor Titel und Text
  const bannerBaustein = app.slice(app.indexOf('function NewsBanner('), app.indexOf('function NewsKarte('));
  assert.ok(bannerBaustein.indexOf('<NewsBilder ') < bannerBaustein.indexOf('{eintrag.titel &&'));
  const karte = app.slice(app.indexOf('function NewsKarte('), app.indexOf('export default function App() {'));
  assert.ok(karte.indexOf('<NewsBilder ') < karte.indexOf('{eintrag.titel &&'));
});

test('Einbau: Reiter „News“ ganz rechts und nur, solange ein Eintrag läuft; Banner unter den Aufgaben; Tipp öffnet den Reiter', () => {
  // Fußleiste: News ist der letzte Eintrag der Liste
  assert.match(app, /\{ id: 'urlaub', icon: Plane, label: 'Urlaub' \},\s*\/\/[^\n]*\n\s*\.\.\.\(patNews\.length > 0 \? \[\{ id: NEWS_REITER, icon: Megaphone, label: NEWS_REITER_NAME \}\] : \[\]\) \]\.map\(\(t\) => \(/);
  assert.match(app, /\{activeTab === NEWS_REITER && renderNews\(\)\}/);
  // roter Punkt
  assert.match(app, /\{t\.id === NEWS_REITER && neueNews\(patNews, newsGesehen\)\.length > 0 && \(/);
  // Startseite: Banner zwischen „Aufgaben“ und „Stammdaten“, nur mit laufendem Eintrag, der neueste
  const start = app.slice(app.indexOf('const renderDashboard = () => ('), app.indexOf('const renderNews = () => ('));
  const aufgaben = start.indexOf('Aufgaben ({openTasksCount} offen)');
  const banner = start.indexOf('<NewsBanner eintrag={newsBannerEintrag}');
  const stammdaten = start.indexOf('>Stammdaten</h3>');
  assert.ok(aufgaben > 0 && banner > aufgaben && stammdaten > banner, 'Reihenfolge Aufgaben – Banner – Stammdaten');
  // Banner = neuester Eintrag ohne Video (ohne Videos: der neueste Eintrag, wie bisher); darüber ggf. der Video-Hinweis
  assert.match(start, /\{\(newsBannerEintrag \|\| newsVideoEintrag\) && \(\s*<NewsBanner eintrag=\{newsBannerEintrag\} video=\{newsVideoEintrag\} fehler=\{newsBildFehler\} oeffnen=\{newsOeffnen\} videoOeffnen=\{newsVideoOeffnen\} \/>\s*\)\}/);
  assert.match(app, /const newsBannerEintrag = startBanner\(patNews\);/);
  assert.match(app, /const newsVideoEintrag = startVideo\(patNews\);/);
  // Tipp auf den Banner: Reiter öffnen und Daten auffrischen wie bei jedem Reiterwechsel (dieselbe Regel wie in der Fußleiste)
  assert.match(app, /const newsOeffnen = \(\) => \{\s*setActiveTab\(NEWS_REITER\);\s*if \(Date\.now\(\) - lastFetchTimeRef\.current > 45000\) fetchData\(true\);\s*\};/);
  assert.ok(app.includes('onClick={() => { setActiveTab(t.id); if (Date.now() - lastFetchTimeRef.current > 45000) fetchData(true); }}'), 'Fußleiste unverändert');
  // der Reiter öffnet immer von oben – über den Banner wie über die Fußleiste (einzige Ausnahme: der Hinweis „Neues
  // Infovideo“ springt zu seiner Karte, wenn sie nicht ohnehin die oberste ist)
  assert.match(app, /useEffect\(\(\) => \{\s*if \(activeTab !== NEWS_REITER\) return;\s*const ziel = newsZielRef\.current;\s*newsZielRef\.current = '';\s*const karte = ziel \? document\.getElementById\(newsKartenId\(ziel\)\) : null;\s*if \(karte && karte\.previousElementSibling && karte\.previousElementSibling\.tagName === 'ARTICLE'\) karte\.scrollIntoView\(\{ block: 'start' \}\);\s*else window\.scrollTo\(0, 0\);\s*\}, \[activeTab\]\);/);
  assert.equal((app.match(/newsZielRef\.current = /g) || []).length, 2, 'das Ziel setzt nur der Video-Hinweis; der Reiterwechsel räumt es ab');
  // der Banner ist als Ganzes ein Knopf
  const bannerBaustein = app.slice(app.indexOf('function NewsBanner('), app.indexOf('function NewsKarte('));
  assert.match(bannerBaustein, /<button type="button" onClick=\{oeffnen\}/);
  assert.equal(/<a\b/.test(bannerBaustein), false, 'kein Anruf-Knopf auf der Startseite – der steht im Reiter');
  // Reiter: Knopf „Anrufen“ nur mit Nummer
  const karte = app.slice(app.indexOf('function NewsKarte('), app.indexOf('export default function App() {'));
  assert.match(karte, /\{anruf && \(\s*<a href=\{anruf\}[^>]*>\s*<Phone size=\{18\} strokeWidth=\{3\} \/> Anrufen\s*<\/a>\s*\)\}/);
  // ohne laufenden Eintrag zurück auf die Startseite
  assert.match(app, /if \(activeTab === NEWS_REITER && patNews\.length === 0\) setActiveTab\('dashboard'\);/);
  // Reiter zeigt ALLE laufenden Einträge mit dem ganzen Text; der Banner nur den ersten Absatz und die Fußnoten
  assert.ok(app.includes('{patNews.map((n) => <NewsKarte key={n.id} eintrag={n} fehler={newsBildFehler} videoDienste={newsVideoDienste} />)}'));
  assert.ok(karte.includes('<NewsAbsaetze teile={absaetze(eintrag.text)} />'));
  assert.equal(/startAbsaetze/.test(karte), false);
  assert.ok(bannerBaustein.includes('<NewsAbsaetze teile={startAbsaetze(eintrag.text)} kurz />'));
  assert.equal(/[^t]absaetze\(/.test(bannerBaustein.replace(/startAbsaetze\(/g, '')), false);
  // „angesehen“ erst, wenn der Reiter wirklich offen ist
  assert.match(app, /if \(activeTab !== NEWS_REITER \|\| patNews\.length === 0\) return;\s*const neu = neueNews\(patNews, newsGesehen\);/);
});

test('Einbau: News kommen mit den Startdaten, der „angesehen“-Stand bleibt auf dem Gerät, ein Bildfehler wird nicht gemeldet', () => {
  assert.match(app, /if \(Array\.isArray\(json\.data\.news\)\) \{\s*const liste = newsListe\(json\.data\.news\);\s*patNewsRef\.current = liste;\s*newsStandRef\.current = Date\.now\(\);\s*setPatNews\(liste\);\s*setNewsBildFehlt\(\(p\) => \(Object\.keys\(p\)\.length \? \{\} : p\)\);\s*\}/,
    'frische Liste: Bilder, die vorhin nicht luden, bekommen einen neuen Versuch');
  assert.equal((app.match(/setPatNews\(/g) || []).length, 2, 'gesetzt wird nur beim Laden und beim Wechsel des Klienten');
  assert.match(app, /setPatNews\(\[\]\);\s*patNewsRef\.current = \[\];\s*newsStandRef\.current = 0;\s*setNewsBildFehlt\(\{\}\);\s*\}, \[patientId\]\);/);
  assert.match(app, /if \(patientId\) speichereJson\(newsGesehenSchluessel\(patientId\), stand\);/);
  // Bildfehler: Bild ausblenden – sonst nichts. Kein Nachladen (ein Funkloch auf vielen Geräten würde Abfragen auslösen),
  // keine Meldung (… und Alarm-Mails). Frische Adressen kommen mit dem nächsten vollen Laden.
  const von = app.indexOf('const newsBildFehler: NewsBildFehler = {');
  const fehler = app.slice(von, app.indexOf('};', von) + 2);
  assert.equal(fehler.replace(/\s+/g, ' '), 'const newsBildFehler: NewsBildFehler = { fehlt: newsBildFehlt, melden: (url) => setNewsBildFehlt((p) => (p[url] ? p : { ...p, [url]: true })), };');
  assert.equal(/reportClientError|fetchData|fetch\(/.test(fehler), false);
  // die Mitarbeiter-Ansicht kennt keine News
  const mitarbeiter = app.slice(app.indexOf('const maTabFuerZiel'), app.indexOf('const maTabFuerZiel') + 400);
  assert.equal(/news/i.test(mitarbeiter), false);
});

// =================================================================== Infovideo (Wunsch Karl, 21.12.2026)
// Kurzvideos im Reiter „News“: Das Büro legt die App-Fassung (MP4) in die Spalte „Video“, dazu optional ein Standbild
// in dieselbe Zelle. Die App lädt das Video erst beim Antippen; auf der Startseite steht nur ein kleiner Hinweis.
const MB = 1024 * 1024;
const film = (id = 'attFilmApp0000001', felder = {}) => ({
  id, type: 'video/mp4', filename: 'Infovideo Muster App.mp4', size: 4617979,
  url: `https://bilder.example.invalid/${id}/film`, ...felder,
});
const standbild = (id = 'attStandbild00001') => ({
  id, type: 'image/jpeg', filename: 'Infovideo Muster Standbild.jpg', size: 94478, width: 576, height: 1024,
  url: `https://bilder.example.invalid/${id}/original`,
  thumbnails: {
    small: { url: `https://bilder.example.invalid/${id}/small`, width: 20, height: 36 },
    large: { url: `https://bilder.example.invalid/${id}/large`, width: 288, height: 512 },
    full: { url: `https://bilder.example.invalid/${id}/full`, width: 576, height: 1024 },
  },
});
const FILM = { id: 'attFilmApp0000001', url: 'https://bilder.example.invalid/attFilmApp0000001/film' };
const POSTER = { id: 'attStandbild00001', url: 'https://bilder.example.invalid/attStandbild00001/original', breite: 576, hoehe: 1024 };

test('Video: die erste MP4-Datei der Zelle, das Standbild aus derselben Zelle – sonst das Vorschaubild von Airtable, sonst keines', () => {
  // leere Zelle: kein Video, kein Grund zur Meldung
  for (const leer of [undefined, null, '', 0, 'x', {}, [], [null], [7, 'x']]) assert.deepEqual(videoAus(leer), { video: null, grund: '' }, JSON.stringify(leer));
  // nur das Video: ohne Standbild
  assert.deepEqual(videoAus([film()]), { video: { ...FILM, poster: null }, grund: '' });
  // Video + Standbild in einer Zelle – die Reihenfolge ist egal; das Standbild geht unbeschnitten als Original
  assert.deepEqual(videoAus([film(), standbild()]), { video: { ...FILM, poster: POSTER }, grund: '' });
  assert.deepEqual(videoAus([standbild(), film()]), { video: { ...FILM, poster: POSTER }, grund: '' });
  // zwei Bilder: das erste ist das Standbild; ein PDF zählt nicht
  assert.equal(videoAus([{ id: 'attPdf00000000001', type: 'application/pdf', url: 'https://bilder.example.invalid/x.pdf' }, film(), standbild('attStandbild00002'), standbild()]).video.poster.id, 'attStandbild00002');
  // ohne Bild in der Zelle: Vorschaubild, das Airtable zum Video erzeugt hat (falls es eines gibt) – „large“ vor „full“
  const mitVorschau = film('attFilmApp0000002', { thumbnails: { small: { url: 'https://bilder.example.invalid/v/small', width: 20, height: 36 }, large: { url: 'https://bilder.example.invalid/v/large', width: 288, height: 512 }, full: { url: 'https://bilder.example.invalid/v/full', width: 576, height: 1024 } } });
  assert.deepEqual(videoAus([mitVorschau]).video.poster, { id: 'attFilmApp0000002:large', url: 'https://bilder.example.invalid/v/large', breite: 288, hoehe: 512 });
  // Vorschau ohne Maße oder mit unbrauchbarer Adresse
  assert.deepEqual(videoAus([film('attFilmApp0000003', { thumbnails: { large: { url: 'https://bilder.example.invalid/v/large' } } })]).video.poster, { id: 'attFilmApp0000003:large', url: 'https://bilder.example.invalid/v/large', breite: 0, hoehe: 0 });
  assert.equal(videoAus([film('attFilmApp0000004', { thumbnails: { large: { url: 'javascript:alert(1)', width: 1, height: 1 }, full: 'x' } })]).video.poster, null);
  // zwei MP4: das erste zählt
  assert.equal(videoAus([film('attFilmApp0000005'), film('attFilmApp0000006')]).video.id, 'attFilmApp0000005');
  // die Adresse muss eine Web-Adresse sein
  assert.deepEqual(videoAus([film('attFilmApp0000007', { url: 'javascript:alert(1)' })]), { video: null, grund: VIDEO_GRUND.keinMp4 });
  // an die App gehen nur Datei-ID, Adresse und Standbild – kein Dateiname, keine Größe
  assert.deepEqual(Object.keys(videoAus([film(), standbild()]).video), ['id', 'url', 'poster']);
  assert.deepEqual(Object.keys(videoAus([film(), standbild()]).video.poster), ['id', 'url', 'breite', 'hoehe']);
});

test('Video: nur MP4 und höchstens 25 MB – alles andere geht nicht an die App, mit Grund für die Meldung', () => {
  assert.equal(VIDEO_HOECHSTENS_BYTES, 25 * MB);
  // MOV direkt vom iPhone (meist HEVC – spielt nicht jedes Android-Handy ab), andere Formate, Tonspur
  for (const type of ['video/quicktime', 'video/webm', 'video/x-matroska', 'video/mp4v-es', 'audio/mp4', 'application/mp4', 'application/octet-stream', '', undefined, 7]) {
    assert.deepEqual(videoAus([film('attFilmFalsch0001', { type })]), { video: null, grund: VIDEO_GRUND.keinMp4 }, String(type));
  }
  assert.equal(videoAus([film('attFilmGross00001', { type: 'VIDEO/MP4' })]).video.id, 'attFilmGross00001', 'Schreibweise des Typs egal');
  // Größe: bis einschließlich 25 MB; darüber nicht (ein Rohvideo kostete die Klienten unnötig Datenvolumen)
  assert.equal(videoAus([film('attFilmGross00002', { size: 25 * MB })]).video.id, 'attFilmGross00002');
  assert.deepEqual(videoAus([film('attFilmGross00003', { size: 25 * MB + 1 })]), { video: null, grund: VIDEO_GRUND.zuGross });
  assert.equal(videoAus([film('attFilmGross00004', { size: undefined })]).video.id, 'attFilmGross00004', 'ohne Größenangabe: durchlassen');
  // zu großes Rohvideo und daneben die App-Fassung: die App-Fassung zählt, keine Meldung
  assert.deepEqual(videoAus([film('attFilmGross00005', { size: 180 * MB }), film()]), { video: { ...FILM, poster: null }, grund: '' });
  // nur ein Standbild in der Zelle: Es fehlt das Video
  assert.deepEqual(videoAus([standbild()]), { video: null, grund: VIDEO_GRUND.keinMp4 });
  assert.deepEqual(videoAus([{}]), { video: null, grund: VIDEO_GRUND.keinMp4 });
});

test('Video im Eintrag: eigenes Feld, im Schlüssel nur wenn vorhanden – laufende Einträge ohne Video gelten nicht noch einmal als neu', () => {
  // ohne Video: Schlüssel Zeichen für Zeichen wie vor dieser Fassung
  const [ohne] = newsFuerApp([eintrag('recNewsVideo00001', { [F.bild2]: [zweites()], [F.bildStart]: [quer()] })], HEUTE);
  assert.equal(ohne.key, 'recNewsVideo00001|attFlyerHoch00001,attZweitesBild001|attBannerQuer0001');
  assert.equal(ohne.video, null);
  // mit Video: die Datei-ID hängt hinten an (ein neues Video gilt wieder als neu – roter Punkt am Reiter)
  const [mit] = newsFuerApp([eintrag('recNewsVideo00002', { [F.video]: [film(), standbild()] })], HEUTE);
  assert.equal(mit.key, 'recNewsVideo00002|attFlyerHoch00001||attFilmApp0000001');
  assert.deepEqual(mit.video, { ...FILM, poster: POSTER });
  assert.equal(ids(mit.bilder).join(), 'attFlyerHoch00001', 'die Bilder des Eintrags bleiben daneben bestehen');
  // das Standbild zählt nicht zum Schlüssel (ein getauschtes Standbild ist kein neues Video)
  assert.equal(newsFuerApp([eintrag('recNewsVideo00002', { [F.video]: [film(), standbild('attStandbild00009')] })], HEUTE)[0].key, mit.key);
  // nur ein Video, sonst nichts: Der Eintrag zählt (keine „leere Zeile“)
  const nurFilm = { id: 'recNewsVideo00003', createdTime: '2026-12-21T17:58:27.000Z', fields: { [F.status]: 'Anzeigen', [F.video]: [film()] } };
  assert.deepEqual(newsFuerApp([nurFilm], HEUTE), [{ id: 'recNewsVideo00003', key: 'recNewsVideo00003|||attFilmApp0000001', titel: '', text: '', telefon: '', bilder: [], bilderStart: [], video: { ...FILM, poster: null } }]);
  // unbrauchbare Datei: Der Eintrag steht ohne Video da; der Grund landet in den Hinweisen (für die Meldung)
  const hinweise = [];
  const liste = newsFuerApp([eintrag('recNewsVideo00004', { [F.video]: [film('attFilmFalsch0002', { type: 'video/quicktime' })] }), eintrag('recNewsVideo00005', { [F.video]: [film('attFilmGross00006', { size: 60 * MB })] }), eintrag('recNewsVideo00006', { [F.video]: [film()] }), eintrag('recNewsVideo00007')], HEUTE, { hinweise });
  assert.deepEqual(liste.map((n) => [n.id, !!n.video]), [['recNewsVideo00004', false], ['recNewsVideo00005', false], ['recNewsVideo00006', true], ['recNewsVideo00007', false]]);
  assert.deepEqual(hinweise, [{ id: 'recNewsVideo00004', grund: VIDEO_GRUND.keinMp4 }, { id: 'recNewsVideo00005', grund: VIDEO_GRUND.zuGross }]);
  // ein Video in einer beendeten oder abgelaufenen Zeile meldet sich nicht
  const still = [];
  newsFuerApp([eintrag('recNewsVideo00008', { [F.status]: 'Beendet', [F.video]: [standbild()] }), eintrag('recNewsVideo00009', { [F.bis]: '2026-12-01', [F.video]: [standbild()] })], HEUTE, { hinweise: still });
  assert.deepEqual(still, []);
});

test('Video: eine unbrauchbare Datei meldet sich dem Betreiber – je Eintrag und Grund höchstens einmal je Stunde', async () => {
  newsMerkerZuruecksetzen();
  const zeilen = [eintrag('recNewsAlarm00001', { [F.video]: [film('attFilmFalsch0003', { type: 'video/quicktime' })] }), eintrag('recNewsAlarm00002', { [F.video]: [film()] })];
  newsWelt([antwort(200, { records: zeilen })]);
  let uhr = 1_000_000;
  const jetzt = () => uhr;
  let lauf = await mitAlarmZaehler(() => newsLaden(HEUTE, { jetzt }));
  assert.deepEqual(lauf.wert.map((n) => [n.id, !!n.video]), [['recNewsAlarm00001', false], ['recNewsAlarm00002', true]], 'der Eintrag bleibt – nur ohne Video');
  assert.equal(lauf.alarme.length, 1);
  assert.match(lauf.alarme[0], /api\/app-data News: Das Video im Eintrag recNewsAlarm00001 wird in der App nicht angezeigt – kein MP4/);
  assert.equal(/Musterangebot|Infovideo Muster|bilder\.example/.test(lauf.alarme[0]), false, 'kein Titel, kein Dateiname, keine Adresse in der Meldung');
  // gleich danach und kurz vor Ablauf der Stunde: still
  uhr += 60_000;
  assert.equal((await mitAlarmZaehler(() => newsLaden(HEUTE, { jetzt }))).alarme.length, 0);
  uhr = 1_000_000 + NEWS_ALARM_ABSTAND_MS - 1;
  assert.equal((await mitAlarmZaehler(() => newsLaden(HEUTE, { jetzt }))).alarme.length, 0);
  // nach einer Stunde wieder
  uhr = 1_000_000 + NEWS_ALARM_ABSTAND_MS;
  assert.equal((await mitAlarmZaehler(() => newsLaden(HEUTE, { jetzt }))).alarme.length, 1);
  // ein anderer Eintrag oder ein anderer Grund meldet sich eigens
  newsWelt([antwort(200, { records: [...zeilen, eintrag('recNewsAlarm00003', { [F.video]: [film('attFilmGross00007', { size: 90 * MB })] })] })]);
  lauf = await mitAlarmZaehler(() => newsLaden(HEUTE, { jetzt }));
  assert.equal(lauf.alarme.length, 1);
  assert.match(lauf.alarme[0], /recNewsAlarm00003 .* größer als 25 MB/);
  // ohne Fehler in der Spalte: nie eine Meldung
  newsMerkerZuruecksetzen();
  newsWelt([antwort(200, { records: [eintrag('recNewsAlarm00004', { [F.video]: [film(), standbild()] }), eintrag('recNewsAlarm00005')] })]);
  assert.equal((await mitAlarmZaehler(() => newsLaden(HEUTE, { jetzt }))).alarme.length, 0);
  newsMerkerZuruecksetzen();
});

test('Vercel-Preview: dort stehen auch Entwürfe (im Titel gekennzeichnet) – in der Live-App nie', async () => {
  const merk = process.env.VERCEL_ENV;
  try {
    // erkannt wird die Preview allein an VERCEL_ENV
    for (const [wert, soll] of [[undefined, false], ['', false], ['production', false], ['development', false], ['Preview', false], ['preview', true]]) {
      if (wert === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = wert;
      assert.equal(istVorschau(), soll, String(wert));
    }
    assert.equal(NEWS_STATUS_ENTWURF, 'Entwurf');
    // Abfrage: live nur „Anzeigen“, in der Preview zusätzlich „Entwurf“ – beides über die Feld-ID
    assert.equal(new URLSearchParams(newsAbfrage(false, false)).get('filterByFormula'), "{fld6U1WLNCYE84cAV} = 'Anzeigen'");
    assert.equal(new URLSearchParams(newsAbfrage(false, true)).get('filterByFormula'), "OR({fld6U1WLNCYE84cAV} = 'Anzeigen', {fld6U1WLNCYE84cAV} = 'Entwurf')");
    assert.equal(newsAbfrage(true, true), newsAbfrage(true, false), 'schlicht gelesen wird immer alles – gefiltert wird im Code');
    const zeilen = [
      eintrag('recNewsEntwurf001', { [F.status]: 'Entwurf', [F.titel]: 'Musterfilm', [F.video]: [film()] }, '2026-12-21T17:58:27.000Z'),
      eintrag('recNewsEntwurf002'),
      eintrag('recNewsEntwurf003', { [F.status]: 'Beendet' }),
      eintrag('recNewsEntwurf004', { [F.status]: 'Entwurf', [F.titel]: '', [F.text]: '', [F.bild]: [] }),
      eintrag('recNewsEntwurf005', { [F.status]: 'Entwurf', [F.bis]: '2026-12-01' }),
    ];
    // Regel: ohne Schalter nie ein Entwurf; mit Schalter Entwürfe mit Kennzeichen – „Beendet“, leere und abgelaufene nie
    assert.deepEqual(newsFuerApp(zeilen, HEUTE).map((n) => n.id), ['recNewsEntwurf002']);
    assert.deepEqual(newsFuerApp(zeilen, HEUTE, {}).map((n) => n.id), ['recNewsEntwurf002']);
    const vorschau = newsFuerApp(zeilen, HEUTE, { mitEntwurf: true });
    assert.deepEqual(vorschau.map((n) => [n.id, n.titel]), [['recNewsEntwurf001', '[Entwurf] Musterfilm'], ['recNewsEntwurf002', 'Musterangebot'], ['recNewsEntwurf004', '[Entwurf]']]);
    assert.equal(NEWS_ENTWURF_VORSATZ, '[Entwurf] ');
    assert.equal(vorschau[0].video.id, 'attFilmApp0000001', 'so lässt sich ein Video prüfen, bevor es ein Klient sieht');
    // Laden: live fragt nur nach „Anzeigen“ und zeigt keinen Entwurf – auch wenn Airtable (schlicht gelesen) alle Zeilen liefert
    for (const [wert, formel, erwartet] of [
      ['production', "{fld6U1WLNCYE84cAV} = 'Anzeigen'", ['recNewsEntwurf002']],
      [undefined, "{fld6U1WLNCYE84cAV} = 'Anzeigen'", ['recNewsEntwurf002']],
      ['preview', "OR({fld6U1WLNCYE84cAV} = 'Anzeigen', {fld6U1WLNCYE84cAV} = 'Entwurf')", ['recNewsEntwurf001', 'recNewsEntwurf002', 'recNewsEntwurf004']],
    ]) {
      if (wert === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = wert;
      newsMerkerZuruecksetzen();
      const p = newsWelt([antwort(200, { records: zeilen })]);
      assert.deepEqual((await newsLaden(HEUTE)).map((n) => n.id), erwartet, String(wert));
      assert.equal(p.aufrufe.length, 1);
      assert.equal(p.aufrufe[0].formel, formel, String(wert));
    }
  } finally {
    if (merk === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = merk;
    newsMerkerZuruecksetzen();
  }
});

test('Fehlermeldungen der App: „news-video“ ist gedrosselt (eine Mail je Stunde und Instanz) – alle anderen Quellen melden jeden Fehler sofort', async () => {
  assert.deepEqual(GEDROSSELT_MS, { 'frontend/news-video': 60 * 60 * 1000 });
  assert.throws(() => { GEDROSSELT_MS['frontend/fetchData'] = 1; }, TypeError);
  meldungMerkerZuruecksetzen();
  const t = 5_000_000;
  assert.equal(meldungErlaubt('frontend/news-video', t), true);
  assert.equal(meldungErlaubt('frontend/news-video', t + 1), false);
  assert.equal(meldungErlaubt('frontend/news-video', t + 60 * 60 * 1000 - 1), false);
  assert.equal(meldungErlaubt('frontend/news-video', t + 60 * 60 * 1000), true);
  assert.equal(meldungErlaubt('frontend/news-video', t + 60 * 60 * 1000 + 5), false);
  // jede andere Quelle: immer (auch eine erfundene, auch geerbte Namen)
  for (const quelle of ['frontend/fetchData', 'frontend/video-anleitung', 'frontend/news-video ', 'news-video', '', 'toString', 'constructor', '__proto__']) {
    for (let i = 0; i < 3; i++) assert.equal(meldungErlaubt(quelle, t), true, quelle);
  }
  // am Endpunkt: zwei Meldungen kurz nacheinander -> eine Mail; die Antwort ist beide Male „ok“
  meldungMerkerZuruecksetzen();
  const echt = console.warn;
  const mails = [];
  console.warn = (...a) => { if (String(a[0]).startsWith('[alert]')) mails.push(String(a[1])); };
  try {
    const senden = async (source, message = 'News-Video lässt sich nicht abspielen (Fehler 4)') => {
      const res = antwortObjekt();
      await meldeFehler({ method: 'POST', headers: {}, body: { source, message, context: { video: 'attFilmApp0000001' } }, query: {} }, res);
      await kurzWarten(5);
      return res;
    };
    for (let i = 0; i < 3; i++) {
      const res = await senden('frontend/news-video');
      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.body, { status: 'ok' });
    }
    assert.equal(mails.length, 1, 'eine Mail für drei Meldungen');
    assert.match(mails[0], /Frontend-Fehler: frontend\/news-video/);
    // andere Quellen: jeder Fehler sofort eine Mail; exakt derselbe kurz danach nicht noch einmal (tests/schutzbremse.test.mjs)
    for (let i = 0; i < 3; i++) await senden('frontend/fetchData', `Fehler ${i}`);
    assert.equal(mails.length, 4, 'andere Quellen: jeder Fehler eine Mail');
  } finally {
    console.warn = echt;
    meldungMerkerZuruecksetzen();
  }
});

// =================================================================== App: Regeln zum Video (src/news.ts)
const E_FILM = (felder = {}) => E({ id: 'recNewsFilm000001', key: 'recNewsFilm000001|||attFilmApp0000001', titel: 'Musterfilm', bilder: [], bilderStart: [], video: { ...FILM, poster: POSTER }, ...felder });

test('App: Video aus der Antwort des Servers – nur mit Web-Adresse; ein Eintrag nur mit Video bleibt', () => {
  assert.deepEqual(N.newsVideo({ ...FILM, poster: POSTER }), { ...FILM, poster: POSTER });
  assert.deepEqual(N.newsVideo({ ...FILM, poster: null }), { ...FILM, poster: null });
  assert.deepEqual(N.newsVideo({ ...FILM }), { ...FILM, poster: null });
  assert.deepEqual(N.newsVideo({ ...FILM, poster: { url: 'javascript:alert(1)' }, dateiname: 'x.mp4', size: 7 }), { ...FILM, poster: null }, 'unbrauchbares Standbild entfällt, weitere Angaben auch');
  assert.deepEqual(N.newsVideo({ url: FILM.url }), { id: FILM.url, url: FILM.url, poster: null }, 'ohne Datei-ID gilt die Adresse als Kennung');
  for (const roh of [undefined, null, '', 0, 'x', [], {}, { id: 'attX' }, { id: 'attX', url: '' }, { id: 'attX', url: '/film.mp4' }, { id: 'attX', url: 'javascript:alert(1)' }, { id: 'attX', url: 'https://b.example.invalid/a b.mp4' }, { id: 'attX', url: 7 }]) {
    assert.equal(N.newsVideo(roh), null, JSON.stringify(roh));
  }
  assert.deepEqual(N.newsListe([E_FILM()]), [E_FILM()]);
  // nur ein Video, sonst nichts: zählt; mit unbrauchbarem Video und sonst nichts: entfällt wie jede leere Zeile
  assert.deepEqual(N.newsListe([{ id: 'recNurFilm0000001', video: { ...FILM } }]), [{ id: 'recNurFilm0000001', key: 'recNurFilm0000001', titel: '', text: '', telefon: '', bilder: [], bilderStart: [], video: { ...FILM, poster: null } }]);
  assert.deepEqual(N.newsListe([{ id: 'recNurFilm0000002', video: { id: 'attX', url: '/film.mp4' } }]), []);
  // ohne das Feld (ältere Antwort des Servers): video = null, alles andere wie bisher
  const alt = E(); delete alt.video;
  assert.deepEqual(N.newsListe([alt]), [E()]);
});

test('App, Startseite: Banner = neuester Eintrag ohne Video; Hinweis = neuestes Video – er bleibt, solange der Eintrag läuft', () => {
  const flyer1 = E({ id: 'recNewsStart00001', key: 'k1' });
  const flyer2 = E({ id: 'recNewsStart00002', key: 'k2', titel: 'Älteres Angebot' });
  const film1 = E_FILM({ id: 'recNewsStart00003', key: 'k3', video: { id: 'attFilmApp0000011', url: 'https://bilder.example.invalid/f1', poster: null } });
  const film2 = E_FILM({ id: 'recNewsStart00004', key: 'k4', titel: 'Älterer Film', video: { id: 'attFilmApp0000012', url: 'https://bilder.example.invalid/f2', poster: null } });
  // ohne Videos: wie bisher der neueste Eintrag, kein Hinweis
  assert.equal(N.startBanner([flyer1, flyer2]), flyer1);
  assert.equal(N.startVideo([flyer1, flyer2]), null);
  // neuer Eintrag mit Video ganz oben: Der Banner bleibt beim Flyer, dazu der Hinweis
  assert.equal(N.startBanner([film1, flyer1, flyer2]), flyer1);
  assert.equal(N.startVideo([film1, flyer1, flyer2]), film1);
  // steht der Eintrag mit Video weiter unten (er ist der ältere), gilt der Hinweis trotzdem ihm
  assert.equal(N.startVideo([flyer1, flyer2, film2]), film2);
  // mehrere Videos: Der Hinweis gilt dem neuesten
  assert.equal(N.startVideo([film1, film2, flyer1]), film1);
  assert.equal(N.startVideo([film2, flyer1, film1]), film2);
  // Vorgabe Karl (21.12.2026 abends): Der Hinweis bleibt dauerhaft stehen – auch wenn das Video auf dem Gerät schon
  // lief. Am ersten Abend blendete ihn eine Liste „schon gestartet“ aus; die Regel kennt sie nicht mehr: Sie nimmt nur
  // noch die Liste der Einträge, und was immer zusätzlich übergeben wird, ändert nichts.
  assert.equal(N.startVideo.length, 1);
  assert.equal(N.startVideo([film1, flyer1], ['attFilmApp0000011']), film1);
  assert.equal(N.startVideo([film1, film2, flyer1], ['attFilmApp0000011']), film1);
  assert.equal(N.startVideo([film1, film2], ['attFilmApp0000012', 'attFilmApp0000011', 'attAnderes']), film1);
  // nur Einträge mit Video: kein Banner
  assert.equal(N.startBanner([film1, film2]), null);
  // ein Eintrag mit Video UND Bildern bekommt auf der Startseite nur den Hinweis – der Banner zeigt den nächsten ohne Video
  const beides = E({ id: 'recNewsStart00005', key: 'k5', video: { id: 'attFilmApp0000014', url: 'https://bilder.example.invalid/f4', poster: null } });
  assert.equal(N.startBanner([beides, flyer2]), flyer2);
  assert.equal(N.startVideo([beides, flyer2]), beides);
  // unerwartete Eingaben
  for (const leer of [[], null, undefined]) { assert.equal(N.startBanner(leer), null); assert.equal(N.startVideo(leer), null); }
  assert.equal(N.NEWS_VIDEO_HINWEIS, 'Neues Infovideo');
});

test('App: Rundung der Blätter einer Karte – Bilder wie bisher; ein Video darüber zählt als oberstes Blatt', () => {
  const B = 'block w-full h-auto bg-[#F9F7F4]';
  // unverändert (diese Zeichenketten standen schon vor dem Video in der App)
  assert.equal(N.bildKlassen(0, 1), B);
  assert.equal(N.bildKlassen(0, 2), `${B} rounded-b-3xl`);
  assert.equal(N.bildKlassen(1, 2), `${B} rounded-t-3xl`);
  assert.equal(N.bildKlassen(1, 3), `${B} rounded-3xl`);
  // die Rundung allein (für das Video)
  assert.equal(N.eckenKlassen(0, 1), '');
  assert.equal(N.eckenKlassen(0, 0), '');
  assert.equal(N.eckenKlassen(0, 2), 'rounded-b-3xl');
  assert.equal(N.eckenKlassen(1, 3), 'rounded-3xl');
  assert.equal(N.eckenKlassen(2, 3), 'rounded-t-3xl');
  // Video + zwei Bilder = drei Blätter: Video unten rund, erstes Bild rundum, zweites oben
  assert.deepEqual([N.eckenKlassen(0, 3), N.bildKlassen(0 + 1, 2 + 1), N.bildKlassen(1 + 1, 2 + 1)], ['rounded-b-3xl', `${B} rounded-3xl`, `${B} rounded-t-3xl`]);
  // das Video füllt die Breite, wird nie höher als 70 % des Bildschirms und nie beschnitten
  assert.equal(N.NEWS_VIDEO_KLASSEN, 'block w-full h-auto max-h-[70vh] bg-black');
  assert.equal(/object-(cover|fill)/.test(N.NEWS_VIDEO_KLASSEN), false);
});

test('App: Maße, Adressen und Meldung beim Video', () => {
  const v = { ...FILM, poster: POSTER };
  // Platz im Seitenverhältnis des Standbilds; sobald das Video seine Maße kennt, diese
  assert.deepEqual(N.videoMasse(v), { width: 576, height: 1024 });
  assert.deepEqual(N.videoMasse(v, null), { width: 576, height: 1024 });
  assert.deepEqual(N.videoMasse(v, { breite: 1080, hoehe: 1920 }), { width: 1080, height: 1920 });
  assert.deepEqual(N.videoMasse(v, { breite: 0, hoehe: 1920 }), { width: 576, height: 1024 });
  assert.deepEqual(N.videoMasse({ ...FILM, poster: null }), {}, 'ohne Standbild unbekannt (die App nimmt 16:9 an)');
  assert.deepEqual(N.videoMasse({ ...FILM, poster: { ...POSTER, breite: 0, hoehe: 0 } }), {});
  assert.deepEqual(N.videoMasse({ ...FILM, poster: null }, { breite: 1280.4, hoehe: 719.6 }), { width: 1280, height: 720 });
  // frische Adresse desselben Videos aus einer neu geladenen Liste
  const liste = [E(), E_FILM(), E_FILM({ id: 'recNewsFilm000002', video: { id: 'attFilmApp0000021', url: 'https://bilder.example.invalid/neu', poster: null } })];
  assert.equal(N.videoAdresse(liste, 'attFilmApp0000001'), FILM.url);
  assert.equal(N.videoAdresse(liste, 'attFilmApp0000021'), 'https://bilder.example.invalid/neu');
  assert.equal(N.videoAdresse(liste, 'attGibtEsNicht0001'), '');
  for (const leer of [null, undefined, []]) assert.equal(N.videoAdresse(leer, 'attFilmApp0000001'), '');
  // gemeldet wird nur ein Problem mit der Datei (3 = nicht dekodierbar, 4 = Quelle nicht abspielbar) – und nur, wenn
  // unmittelbar davor frische Daten kamen und das Gerät online ist. Ein Funkloch meldet sich nie.
  for (const code of [0, 1, 2, 3, 4, 5]) {
    assert.equal(N.videoFehlerMelden(code, true, true), code === 3 || code === 4, `Fehler ${code}`);
    assert.equal(N.videoFehlerMelden(code, false, true), false, `Fehler ${code} ohne frische Daten`);
    assert.equal(N.videoFehlerMelden(code, true, false), false, `Fehler ${code} offline`);
  }
  // auf dem Gerät gemerkt wird nur über Schlüssel mit Kennungen – kein Name, kein Titel. „Schon angesehen“ merkt sich
  // die App nicht mehr (der Hinweis der Startseite bleibt stehen): Den Schlüssel dafür gibt es nicht mehr.
  assert.equal(N.videoGesehenSchluessel, undefined);
  assert.equal(N.videoFehlerSchluessel('attFilmApp0000001'), 'wl_news_video_fehler_attFilmApp0000001');
  assert.equal(N.newsKartenId('recNewsFilm000001'), 'news-recNewsFilm000001');
});

// =================================================================== Einbau des Videos in App.tsx und sw.js
test('Einbau: das Video lädt erst beim Antippen – kein automatischer Start, Standbild mit großem Knopf, nie beschnitten', () => {
  const von = app.indexOf('function NewsVideoAnzeige(');
  const baustein = app.slice(von, app.indexOf('// Startseite: kleiner Hinweis auf ein neues Infovideo'));
  assert.ok(von > 0 && baustein.length > 500);
  // genau ein <video> im News-Teil; das Erklärvideo der Upload-Seite bleibt, wie es war
  const news = app.slice(app.indexOf('// --- NEWS DER KLIENTEN-APP'), app.indexOf('export default function App() {'));
  assert.equal((news.match(/<video\b/g) || []).length, 1);
  assert.equal((app.match(/<video\b/g) || []).length, 2);
  assert.ok(app.includes('<video src="/anleitung.mp4" poster="/anleitung-poster.jpg" controls playsInline autoPlay preload="metadata"'), 'Erklärvideo unverändert');
  const video = baustein.slice(baustein.indexOf('<video'), baustein.indexOf('</video>') + 8).replace(/\s+/g, ' ');
  assert.equal(video, '<video ref={ref} poster={video.poster ? video.poster.url : undefined} {...masse} preload="none" playsInline controls={zustand === \'laedt\' || zustand === \'laeuft\'} className={`${NEWS_VIDEO_KLASSEN}${massBekannt ? \'\' : \' aspect-video\'}`} aria-label={titel ? `Video: ${titel}` : \'Video\'} onPlaying={beimSpielen} onLoadedMetadata={beiMetadaten} onEnded={beimEnde} onError={beiFehler}> <source src={quelle} type="video/mp4" onError={beiFehler} /> </video>');
  // Die Adresse steht im <source> mit Typangabe (Airtable liefert Originaldateien ohne Videotyp – das iPhone braucht
  // die Angabe); deshalb wirkt eine neue Adresse erst nach load(), und ein Ladefehler ohne Fehlercode zählt als 4
  assert.equal(/<video[^>]*\ssrc=/.test(baustein), false, 'kein src am Video selbst');
  assert.match(baustein, /useEffect\(\(\) => \{\s*const v = ref\.current;\s*if \(!v \|\| quelleGeladenRef\.current === quelle\) return;\s*quelleGeladenRef\.current = quelle;\s*try \{ v\.load\(\); \} catch \(_\) \{[^}]*\}\s*\}, \[quelle\]\);/);
  assert.match(baustein, /const code = \(v\.error && v\.error\.code\) \|\| \(v\.networkState === 3 \? 4 : 0\);/);
  // nichts, was von selbst lädt oder startet; nichts, was beschneidet
  assert.equal(/autoPlay|autoplay|preload="(auto|metadata)"|\bmuted\b|\bloop\b/.test(baustein), false);
  assert.equal(/object-(cover|fill|none)|style=\{\{/.test(baustein), false);
  // abgespielt wird nur auf einen Tipp: play() steht allein in abspielen(), und das rufen nur der Knopf (starten) und der
  // zweite Versuch nach dem Auffrischen der Adresse
  assert.equal((baustein.match(/\.play\(\)/g) || []).length, 1);
  assert.equal((baustein.match(/\babspielen\(\);/g) || []).length, 2);
  assert.match(baustein, /const starten = \(\) => \{\s*aufgefrischtRef\.current = false; frischRef\.current = false; positionRef\.current = 0;\s*abspielen\(\);\s*try \{ if \(kastenRef\.current\) kastenRef\.current\.scrollIntoView\(\{ block: 'nearest', behavior: 'smooth' \}\); \} catch \(_\) \{[^}]*\}\s*\};/,
    'erst abspielen (noch im Tipp), dann das Video ganz ins Bild holen');
  // über der Fußleiste: Der Kasten hält beim Hereinholen unten Abstand (die Leiste ist rund 105 Punkte hoch)
  assert.ok(baustein.includes('<div ref={kastenRef} className={`relative bg-black overflow-hidden scroll-mt-4 scroll-mb-32${ecken ? ` ${ecken}` : \'\'}`} data-news-video={zustand}>'));
  assert.equal((baustein.match(/onClick=\{starten\}/g) || []).length, 2, 'Abspielknopf und „Erneut versuchen“');
  assert.match(baustein, /\{zustand === 'bereit' && \(\s*<button type="button" onClick=\{starten\} aria-label=\{`Video abspielen\$\{titel \? `: \$\{titel\}` : ''\}`\}/);
  // es läuft nur ein Video; im Hintergrund hält es an
  assert.match(baustein, /if \(laufendesNewsVideo && laufendesNewsVideo !== v\) laufendesNewsVideo\.pause\(\);/);
  assert.match(baustein, /if \(document\.visibilityState === 'hidden' && ref\.current\) ref\.current\.pause\(\);/);
  // solange es lädt oder läuft, bleibt die Adresse stehen (eine neue würde das Abspielen zurücksetzen)
  assert.match(baustein, /useEffect\(\(\) => \{\s*if \(zustand === 'bereit' \|\| zustand === 'fehler'\) setQuelle\(video\.url\);\s*\}, \[video\.url, zustand\]\);/);
  // Karte: das Video steht zuoberst, vor den Bildern; ein getauschtes Video beginnt neu (key)
  const karte = app.slice(app.indexOf('function NewsKarte('), app.indexOf('export default function App() {'));
  assert.ok(karte.indexOf('<NewsVideoAnzeige ') > 0 && karte.indexOf('<NewsVideoAnzeige ') < karte.indexOf('<NewsBilder '));
  assert.ok(karte.includes('{eintrag.video && <NewsVideoAnzeige key={eintrag.video.id} video={eintrag.video} titel={eintrag.titel} eintragId={eintrag.id} dienste={videoDienste} ecken={eckenKlassen(0, 1 + sichtbareBilder)} />}'));
  assert.equal((app.match(/<NewsVideoAnzeige /g) || []).length, 1);
  assert.ok(karte.includes('<article id={newsKartenId(eintrag.id)} className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">'));
});

test('Einbau: scheitert das Abspielen, holt die App einmal frische Adressen – erst dann der Hinweis; gemeldet wird einmal je Gerät', () => {
  const baustein = app.slice(app.indexOf('function NewsVideoAnzeige('), app.indexOf('// Startseite: kleiner Hinweis auf ein neues Infovideo'));
  const fehler = baustein.slice(baustein.indexOf('const beiFehler = async () => {'), baustein.indexOf('const beimSpielen = () => {'));
  // ohne Abspielwunsch und bei „abgebrochen“ passiert nichts
  assert.match(fehler, /if \(!v \|\| !gewolltRef\.current\) return;[^\n]*\s*[^\n]*\s*const code = \(v\.error && v\.error\.code\) \|\| \(v\.networkState === 3 \? 4 : 0\);\s*if \(code === 1\) return;[^\n]*\s*if \(behandeltRef\.current === versuchRef\.current\) return;[^\n]*\s*behandeltRef\.current = versuchRef\.current;/,
    'jeder Versuch wird nur einmal behandelt (error-Ereignis und abgelehntes play() melden denselben Fehlschlag)');
  // nach einem Fehlschlag setzt ein neuer Tipp neu an (ein Player im Fehlerzustand lädt von sich aus nichts mehr)
  assert.match(baustein, /versuchRef\.current \+= 1;\s*setZustand\('laedt'\);[\s\S]{0,260}if \(v\.error \|\| v\.networkState === 3\) \{ try \{ v\.load\(\); \} catch \(_\) \{[^}]*\} \}[^\n]*\s*let p: Promise<void> \| undefined;\s*try \{ p = v\.play\(\); \}/);
  assert.match(baustein, /if \(!lebtRef\.current \|\| !e \|\| e\.name === 'AbortError'\) return;\s*if \(e\.name === 'NotAllowedError'\) \{ gewolltRef\.current = false; setZustand\('bereit'\); return; \}\s*beiFehler\(\);/);
  // erster Fehlschlag: auffrischen, Stelle merken, mit der neuen Adresse laden – ohne Meldung
  const erster = fehler.slice(fehler.indexOf('if (!aufgefrischtRef.current) {'), fehler.indexOf('// Zweiter Fehlschlag'));
  assert.match(erster, /aufgefrischtRef\.current = true;\s*positionRef\.current = v\.currentTime \|\| 0;\s*const liste = await diensteRef\.current\.auffrischen\(\);\s*if \(!lebtRef\.current \|\| !gewolltRef\.current\) return;\s*frischRef\.current = !!liste;\s*const neu = videoAdresse\(liste, video\.id\);\s*if \(neu\) setQuelle\(neu\);\s*setLadeAuftrag\(\(n\) => n \+ 1\);\s*return;/);
  assert.equal(/reportClientError|setZustand\('fehler'\)/.test(erster), false);
  // zweiter Fehlschlag: Hinweis; Meldung nur nach der Regel und nur einmal je Gerät und Video
  const zweiter = fehler.slice(fehler.indexOf('// Zweiter Fehlschlag'));
  assert.match(zweiter, /gewolltRef\.current = false;\s*setZustand\('fehler'\);\s*if \(videoFehlerMelden\(code, frischRef\.current, navigator\.onLine !== false\) && !ladeJson<boolean>\(videoFehlerSchluessel\(video\.id\), false\)\) \{\s*speichereJson\(videoFehlerSchluessel\(video\.id\), true\);\s*reportClientError\('news-video', `News-Video lässt sich nicht abspielen \(Fehler \$\{code\}\)`, \{ eintrag: eintragId, video: video\.id, meldung \}\);\s*\}/);
  assert.equal((app.match(/reportClientError\('news-video'/g) || []).length, 1);
  assert.equal(/titel|\.url/.test(zweiter), false, 'in der Meldung nur Kennungen – kein Titel, keine Adresse');
  // nach dem Auffrischen: laden und an derselben Stelle weiter
  assert.match(baustein, /useEffect\(\(\) => \{\s*if \(!ladeAuftrag\) return;\s*const v = ref\.current;\s*if \(!v \|\| !gewolltRef\.current\) return;\s*v\.load\(\);\s*abspielen\(\);\s*\}, \[ladeAuftrag\]\);/);
  assert.match(baustein, /if \(positionRef\.current > 0\) \{\s*try \{ v\.currentTime = positionRef\.current; \}/);
  // der Hinweis in der Karte: ruhiger Text und ein Knopf – kein Fehlercode für den Klienten
  assert.ok(baustein.includes('Das Video lässt sich gerade nicht abspielen. Bitte später noch einmal versuchen.'));
  assert.ok(baustein.includes('>Erneut versuchen</button>'));
  // die Dienste der App: frische News still holen (News kommen nur mit den Mitteilungen), laufende Abfrage abwarten
  const dienste = app.slice(app.indexOf('const newsVideoDienste: NewsVideoDienste = {'), app.indexOf('// Ein News-Bild lädt nicht'));
  assert.match(dienste, /auffrischen: async \(\) => \{\s*for \(let i = 0; i < 40 && isFetchingRef\.current; i\+\+\) await new Promise\(\(r\) => setTimeout\(r, 250\)\);\s*const vorher = newsStandRef\.current;\s*patMitteilungenErzwingenRef\.current = true;[^\n]*\s*try \{ await fetchDataRef\.current\(true, true, true\); \} catch \(_\) \{[^}]*\}\s*return newsStandRef\.current > vorher \? patNewsRef\.current : null;\s*\},/);
  // „Schon angesehen“ merkt sich die App nicht mehr – weder im Zustand noch auf dem Gerät: Der Hinweis der Startseite
  // bleibt stehen (Vorgabe Karl, 21.12.2026 abends). Die Dienste des Videos kennen nur noch das Auffrischen, und beim
  // Abspielen wird nichts vermerkt.
  assert.equal(/videoGesehen|VideoGesehen|wl_pat_news_video_gesehen|gestartet/.test(app), false);
  assert.match(app, /type NewsVideoDienste = \{\s*auffrischen: \(\) => Promise<NewsEintrag\[\] \| null>;[^\n]*\s*\};/);
  assert.match(dienste, /^const newsVideoDienste: NewsVideoDienste = \{\s*(?:\/\/[^\n]*\s*)*auffrischen: async \(\) => \{/);
  assert.match(baustein, /const beimSpielen = \(\) => \{\s*const v = ref\.current;\s*if \(laufendesNewsVideo && laufendesNewsVideo !== v\) laufendesNewsVideo\.pause\(\);\s*laufendesNewsVideo = v;\s*setZustand\('laeuft'\);\s*\};/);
});

test('Einbau, Startseite: nur ein kleiner Hinweis „Neues Infovideo“ – kein Bild, kein Video, nichts wird dafür geladen', () => {
  const hinweis = app.slice(app.indexOf('function NewsVideoHinweis('), app.indexOf('// Text unter dem Bild'));
  assert.ok(hinweis.length > 300);
  assert.ok(hinweis.includes("<button type=\"button\" onClick={oeffnen} aria-label={`${NEWS_VIDEO_HINWEIS}${eintrag.titel ? `: ${eintrag.titel}` : ''} – im Reiter ${NEWS_REITER_NAME} ansehen`}"), 'der Hinweis ist als Ganzes ein Knopf');
  assert.ok(hinweis.includes('{NEWS_VIDEO_HINWEIS}</span>') && hinweis.includes("{eintrag.titel || 'Jetzt ansehen'}"));
  assert.equal(/<img\b|<video\b|\.url\b|poster|NewsBilder|NewsVideoAnzeige/.test(hinweis), false);
  // der Banner-Baustein: Hinweis über dem Banner, beide nur wenn vorhanden – ohne Video bleibt der Aufbau wie bisher
  const banner = app.slice(app.indexOf('function NewsBanner('), app.indexOf('function NewsKarte(')).replace(/\s+/g, ' ');
  assert.ok(banner.includes('</div> {video && <NewsVideoHinweis eintrag={video} oeffnen={videoOeffnen} />} {eintrag && ( <button type="button" onClick={oeffnen}'));
  assert.equal((app.match(/<NewsVideoHinweis /g) || []).length, 1);
  assert.equal(/<video\b|NewsVideoAnzeige/.test(banner), false, 'auf der Startseite steht nie das Video selbst');
  // Tipp auf den Hinweis: Reiter „News“ bei diesem Eintrag
  assert.match(app, /const newsVideoOeffnen = \(\) => \{\s*newsZielRef\.current = newsVideoEintrag \? newsVideoEintrag\.id : '';\s*newsOeffnen\(\);\s*\};/);
  // die Mitarbeiter-Ansicht kennt weder News noch Video
  const mitarbeiter = app.slice(app.indexOf('const maTabFuerZiel'), app.indexOf('const maTabFuerZiel') + 400);
  assert.equal(/video/i.test(mitarbeiter), false);
});

test('Service Worker: Videos und Teilabrufe laufen nie über den Worker – auch nicht von fremden Adressen', () => {
  assert.match(sw, /if \(req\.destination === 'video' \|\| req\.destination === 'audio' \|\| req\.headers\.has\('range'\)\) \{\s*return;\s*\}/);
  // steht vor jeder Antwort des Workers
  assert.ok(sw.indexOf("req.destination === 'video'") > 0 && sw.indexOf("req.destination === 'video'") < sw.indexOf('event.respondWith('));
  // die bisherigen Ausnahmen bleiben
  assert.ok(sw.includes("if (url.pathname.startsWith('/api/') || url.hostname.includes('n8n') || url.searchParams.has('vc') || url.pathname.endsWith('.mp4')) {"));
  assert.ok(sw.includes("const CACHE = 'wunschlos-v3';"), 'kein neuer Cache-Name – die gespeicherte App-Hülle bleibt');
});
