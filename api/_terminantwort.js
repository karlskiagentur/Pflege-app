// Antwort des Büros auf eine Terminanfrage aus der Klienten-App (Tabelle „Terminanfragen“, Seite
// „🔔 Klienten (Terminanfragen)“). Wunsch der Geschäftsleitung (26.12.2026): „Ich brauch aber eine Option bei
// Terminanfragen das ich das ablehnen kann oder einen Text hinzufügen kann und einen neuen Termin gleich
// zurücksenden kann“.
//
// Das Büro trägt in der Zeile ein, was der Klient wissen soll, und wählt zuletzt in der Spalte „Antwort an Klient“:
//   Absage senden        Der Klient liest die Absage als Nachricht auf der Startseite seiner App (+ Push). Bei einer
//                        Terminänderung bleibt der bisherige Termin bestehen; eine Pflegekraft, die schon vom
//                        Änderungswunsch wusste, erfährt, dass alles bleibt. Ein noch offener Vorschlag wird abgesagt.
//   Neuen Termin senden  Der Vorschlag steht als Einsatz mit Status „Anfrage“ im Dienstplan und beim Klienten im
//                        Planer: „Passt Ihnen dieser Termin?“ mit „Termin ok“ / „Termin ändern“ (+ Push). Die
//                        Pflegekraft bekommt ihre Meldung erst nach der Zusage (Haken „MA_Meldung_offen“, Regel in
//                        api/_freigabe.js). Terminänderung: Der bestehende Einsatz wird verschoben, nicht verdoppelt.
//   Nur Text senden      Der Text erscheint als Nachricht auf der Startseite (+ Push), sonst ändert sich nichts.
// „Text an Klient“ geht jeweils mit. Leere Felder heißen „wie gewünscht“ bzw. „wie bisher“ (terminPlanen).
//
// Auslöser: Airtable-Automation „Antwort an Klient senden“ (airtable/terminantwort-senden.js) -> /api/push-event,
// Typ „terminantwort“. Inhalte kommen nur aus dem Datensatz; ohne gewählte Antwort passiert nichts. Die Spalte
// springt sofort auf „Wird gesendet“ (Sperre gegen doppeltes Auslösen) und endet auf „Gesendet“ oder
// „Nicht gesendet“; „Stand der Antwort“ sagt im Klartext, was passiert ist oder was noch fehlt.
import { airtable, sendInfoCopy, reportError, TABLES } from './_lib.js';
import { pushAnKlient, pushAnMitarbeiter, einsatzBei, einsatzZeitText, mitarbeiterEinsatzText } from './_push.js';
import { MITTEILUNGEN } from './_mitteilungen.js';
import { berlin } from './_zeitkonto.js';
import { taktgeber, warteschlange } from './_takt.js';
import {
  MELDUNG_OFFEN, TEXT_AN_KLIENT, meldungOffen, fuerMitarbeiterSichtbar, istZeitErfasst, einsatzTag, heuteBerlin,
} from './_freigabe.js';

// Spalten der Tabelle „Terminanfragen“ – gelesen und geschrieben über Feld-IDs (umbenennungsfest).
export const SPALTE = {
  betreff: 'fldOy8SFzsUVSDPcP', art: 'fldCWfu0xtPivRLFs', klient: 'fldwCHlqXBvsQdLyS', status: 'fldLqjnYD11V6sWXl',
  wunschDatum: 'fldv61rZIDdq8DToj', wunschZeit: 'flddioIombsWteOkP', termin: 'fldab7e1q50fp0e13',
  text: 'fldpbu7Muhujjj4JX', neuAm: 'fldnpOenWojaKuNCJ', neuVon: 'fldcMuoVDhuBULIwo', neuBis: 'fldhWpTkj9robTa4I',
  mitarbeiter: 'fldYfUcFogWR8tkeV', antwort: 'flduubRuRtNvVK8bQ', stand: 'fldn0Q1y4c3HVTgnN',
};
// Auswahl der Spalte „Antwort an Klient“: drei Aufträge des Büros, drei Rückmeldungen des Servers.
export const ANTWORT = {
  absage: 'Absage senden', termin: 'Neuen Termin senden', text: 'Nur Text senden',
  laeuft: 'Wird gesendet', gesendet: 'Gesendet', nichtGesendet: 'Nicht gesendet',
};
const AUFTRAEGE = [ANTWORT.absage, ANTWORT.termin, ANTWORT.text];
export const STATUS = { inBearbeitung: 'In Bearbeitung', uebernommen: 'Übernommen', abgelehnt: 'Abgelehnt' };

export const OHNE_PUSH = 'Achtung: Der Klient bekommt keine Benachrichtigung aufs Handy und sieht die Antwort erst, wenn er die App öffnet – bitte zusätzlich anrufen.';
const HOECHSTENS_TERMINE = 5;      // so viele verknüpfte Einsätze je Anfrage werden angesehen
const PUSH_FRIST_MS = 6000;        // so lange darf ein Push dauern (die Antwort steht da schon in der App)
const NACHFUEHR_FRIST_MS = 4000;   // so lange darf das Nachführen der Büro-Zeile einen anderen Vorgang höchstens aufhalten

// abstandMs: Mindestabstand zwischen zwei Anfragen an Airtable (erlaubt sind 5 je Sekunde und Base, sonst 30
// Sekunden Sperre für beide Apps). Mehrere Antworten gleichzeitig laufen nacheinander (gleiches Muster wie
// api/zugangsbrief.js); mehr als fünf auf einmal fängt schon die Automation ab.
export const einstellungen = { abstandMs: 250, nachholMs: 1500 };
const takt = taktgeber(() => einstellungen.abstandMs);
const nacheinander = warteschlange();

// --- Werte lesen (Airtable liefert mal Liste, mal Auswahl-Objekt, mal Text) -----------------------------------
const txt = (v) => {
  const x = Array.isArray(v) ? (v[0] ?? '') : (v ?? '');
  return String(x && typeof x === 'object' ? (x.name ?? '') : x);
};
const linkIds = (v) => [...new Set((Array.isArray(v) ? v : v ? [v] : []).map((x) => String((x && x.id) || x)).filter(Boolean))];
const fehlerText = (e) => String((e && e.message) || e).slice(0, 300);
const nurTag = (v) => { const m = /^\d{4}-\d{2}-\d{2}/.exec(txt(v)); return m ? m[0] : ''; };
const zwei = (n) => String(n).padStart(2, '0');
const uhr = (v) => { const m = /^\s*(\d{1,2}):(\d{2})/.exec(txt(v)); return m ? `${zwei(m[1])}:${m[2]}` : ''; };
const minuten = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const alsUhr = (min) => `${zwei(Math.floor(min / 60))}:${zwei(min % 60)}`;
// Der Dienstplan kennt Viertelstunden von 06:00 bis 22:00 Uhr (Auswahl „Von“/„Bis“). Alles andere gilt als leer.
const raster = (v) => { const u = uhr(v); return u && minuten(u) % 15 === 0 && minuten(u) >= 360 && minuten(u) <= 1320 ? u : ''; };

// --- Zeitangaben (immer deutsche Zeit) ------------------------------------------------------------------------
const WOCHENTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const datumText = (ymd) => `${ymd.slice(8, 10)}.${ymd.slice(5, 7)}.${ymd.slice(0, 4)}`;
const wochentag = (ymd) => WOCHENTAGE[new Date(`${ymd}T12:00:00Z`).getUTCDay()];
/** Für den Klienten ausgeschrieben: „Dienstag, 05.01.2027“. */
export const tagText = (ymd) => `${wochentag(ymd)}, ${datumText(ymd)}`;
/** Für das Büro kurz: „Di, 05.01.2027, 10:00–11:00 Uhr“ (ohne Ende: nur der Beginn). */
export const terminKurz = (t) => (t && t.datum ? `${wochentag(t.datum).slice(0, 2)}, ${datumText(t.datum)}${t.von ? `, ${t.von}${t.bis ? `–${t.bis}` : ''} Uhr` : ''}` : 'ohne Datum');
const terminLang = (t) => `${tagText(t.datum)}${t.von ? `, ${t.von}${t.bis ? ` bis ${t.bis}` : ''} Uhr` : ''}`;
const stempel = (jetzt) => { const b = berlin(jetzt); return `${datumText(b.datum)}, ${alsUhr(b.min)} Uhr`; };

/** Kalendertag + Uhrzeit in deutscher Zeit -> Zeitpunkt (ISO), mit der an diesem Tag gültigen Sommer-/Winterzeit. */
export function berlinZeitpunkt(datum, hhmm) {
  const [j, m, t] = datum.split('-').map(Number);
  const roh = Date.UTC(j, m - 1, t, 0, minuten(hhmm));
  const dort = berlin(roh); // Welche Uhrzeit zeigt eine deutsche Uhr zu diesem UTC-Zeitpunkt? Der Unterschied ist der Versatz.
  const [dj, dm, dt] = dort.datum.split('-').map(Number);
  return new Date(roh - (Date.UTC(dj, dm - 1, dt, 0, dort.min) - roh)).toISOString();
}

// --- Anfrage und Einsatz lesen --------------------------------------------------------------------------------
/** Die Zeile aus „Terminanfragen“ (über Feld-IDs gelesen) in einfacher Form. */
export function anfrageLesen(satz) {
  const f = (satz && satz.fields) || {};
  return {
    auftrag: txt(f[SPALTE.antwort]).trim(),
    aenderung: txt(f[SPALTE.art]).trim() === 'Terminänderung',
    status: txt(f[SPALTE.status]).trim(),
    betreff: txt(f[SPALTE.betreff]).trim(),
    klientId: linkIds(f[SPALTE.klient])[0] || '',
    text: txt(f[SPALTE.text]).replace(/\r\n?/g, '\n').trim(),
    wunsch: { datum: nurTag(f[SPALTE.wunschDatum]), uhrzeit: uhr(f[SPALTE.wunschZeit]) },
    neu: { datum: nurTag(f[SPALTE.neuAm]), von: raster(f[SPALTE.neuVon]), bis: raster(f[SPALTE.neuBis]), mitarbeiter: linkIds(f[SPALTE.mitarbeiter]) },
    terminIds: linkIds(f[SPALTE.termin]).slice(0, HOECHSTENS_TERMINE),
  };
}

/** Tag, Uhrzeit, Dauer und Mitarbeiter eines Einsatzes (Tabelle Besuche). */
export function terminVon(fields) {
  const f = fields || {};
  const beginn = Date.parse(txt(f.Uhrzeit));
  const von = uhr(f.Von) || (Number.isFinite(beginn) ? alsUhr(berlin(beginn).min) : '');
  let dauer = von && uhr(f.Bis) ? minuten(uhr(f.Bis)) - minuten(von) : 0;
  if (dauer <= 0) dauer = Math.max(0, Math.round((Number(txt(f.Dauer_Soll)) || 0) / 60));
  const bis = von && dauer && minuten(von) + dauer < 1440 ? alsUhr(minuten(von) + dauer) : '';
  return { datum: einsatzTag(f), von, bis, dauer, mitarbeiter: linkIds(f.Pfleger) };
}

const abgesagt = (f) => txt(f.Status) === 'Abgesagt' || txt(f.Hervorhebung) === 'Storniert';

/**
 * Lässt sich der Einsatz noch verschieben? Nur ein bevorstehender: Ein Einsatz, dessen Beginn vorbei ist oder für den
 * eine Ist-Zeit erfasst ist, gehört in den Zeitnachweis und bleibt, wie er ist – der neue Termin wird dann ein eigener Einsatz.
 */
export function verschiebbar(fields, jetzt) {
  const f = fields || {};
  if (abgesagt(f) || istZeitErfasst(f)) return false;
  const t = terminVon(f);
  if (!t.datum) return true;
  return t.von ? Date.parse(berlinZeitpunkt(t.datum, t.von)) > jetzt : t.datum >= heuteBerlin(jetzt);
}

const NOCHMAL = 'Danach die Antwort noch einmal wählen.';
const aufzaehlung = (liste) => liste.map((x) => `„${x}“`).join(', ').replace(/, (?=[^,]*$)/, ' und ');

/**
 * Der Termin, der an den Klienten geht. Es gilt, was das Büro eingetragen hat. Was leer ist, bleibt „wie gewünscht“
 * (neue Anfrage: Wunschtag und -uhrzeit) bzw. „wie bisher“ (es gibt schon einen Einsatz dazu: Tag, Beginn, Dauer,
 * Mitarbeiter). Ohne Mitarbeiter geht kein Termin raus – sonst stünde nach der Zusage ein Einsatz ohne Personal im Plan.
 * Ergebnis: { datum, von, bis, beginn, dauerSek, mitarbeiter } oder { hinweis } (Klartext für das Büro).
 */
export function terminPlanen(anfrage, bisher, jetzt) {
  const { neu, wunsch } = anfrage;
  const alt = bisher ? terminVon(bisher) : null;
  const datum = neu.datum || (alt ? alt.datum : wunsch.datum);
  const von = neu.von || raster(alt ? alt.von : wunsch.uhrzeit);
  const bis = neu.bis || (alt && alt.dauer && von ? raster(alsUhr(minuten(von) + alt.dauer)) : '');
  const mitarbeiter = neu.mitarbeiter.length ? neu.mitarbeiter : (alt ? alt.mitarbeiter : []);
  const fehlt = [];
  if (!datum) fehlt.push('Neuer Termin am');
  if (!von) fehlt.push('Neuer Termin von');
  if (!bis) fehlt.push('Neuer Termin bis');
  if (!mitarbeiter.length) fehlt.push('Mitarbeiter');
  if (fehlt.length) return { hinweis: `Bitte noch eintragen: ${aufzaehlung(fehlt)}. ${NOCHMAL}` };
  if (minuten(bis) <= minuten(von)) return { hinweis: `„Neuer Termin bis“ (${bis}) muss später sein als „Neuer Termin von“ (${von}). ${NOCHMAL}` };
  const beginn = berlinZeitpunkt(datum, von);
  if (Date.parse(beginn) <= jetzt) return { hinweis: `Der neue Termin (${terminKurz({ datum, von, bis })}) liegt in der Vergangenheit. Bitte einen späteren eintragen. ${NOCHMAL}` };
  return { datum, von, bis, beginn, dauerSek: (minuten(bis) - minuten(von)) * 60, mitarbeiter };
}

// --- Texte für den Klienten -----------------------------------------------------------------------------------
// Grund bzw. Tätigkeit in Klammern – der Ersatztext der App („Terminanfrage“) sagt dem Klienten nichts und bleibt weg.
const worum = (s) => { const x = String(s || '').trim(); return x && !/^terminanfrage( app)?$/i.test(x) ? ` („${x}“)` : ''; };

/** Überschrift der Nachricht: worauf sich die Antwort bezieht. */
export const nachrichtTitel = (a) => (a.aenderung ? 'Zu Ihrem Änderungswunsch' : `Zu Ihrer Terminanfrage${a.wunsch.datum ? ` für den ${datumText(a.wunsch.datum)}` : ''}`);

/**
 * Die Absage im Klartext, darunter der Text des Büros (ohne Text ein passender Standardsatz).
 * vorschlag: ein offener Vorschlag des Büros, der damit entfällt. bleibt: der Termin, der bestehen bleibt – mit offen = true
 * ein Vorschlag, den der Klient noch nicht angenommen hat.
 */
export function absageText(a, { vorschlag = null, bleibt = null } = {}) {
  let satz;
  let sonst = 'Bitte rufen Sie uns an oder schlagen Sie in der App einen anderen Termin vor.';
  if (vorschlag) satz = `Der vorgeschlagene Termin am ${terminLang(vorschlag)}${worum(vorschlag.was)} ist leider doch nicht möglich.`;
  else if (a.aenderung && bleibt && bleibt.offen) {
    satz = `Ein anderer Termin ist leider nicht möglich. Unser Vorschlag bleibt: ${terminLang(bleibt)}${worum(bleibt.was)}.`;
    sonst = 'Passt er Ihnen doch, bestätigen Sie ihn bitte in der App unter „Planer“. Sonst rufen Sie uns bitte an.';
  } else if (a.aenderung && bleibt) {
    satz = `Eine Änderung ist leider nicht möglich. Ihr Termin bleibt wie geplant: ${terminLang(bleibt)}${worum(bleibt.was)}.`;
    sonst = 'Bei Fragen rufen Sie uns bitte an.';
  } else if (a.aenderung) satz = 'Ihr Änderungswunsch ist leider nicht möglich.';
  else if (a.wunsch.datum) satz = `Ihr Wunschtermin am ${tagText(a.wunsch.datum)}${a.wunsch.uhrzeit ? ` um ${a.wunsch.uhrzeit} Uhr` : ''}${worum(a.betreff)} ist leider nicht möglich.`;
  else satz = `Ihr Wunschtermin${worum(a.betreff)} ist leider nicht möglich.`;
  return `${satz}\n\n${a.text || sonst}`;
}

// Push-Texte sind kurz (Sperrbildschirm, Größengrenze der Push-Dienste); der ganze Text steht immer in der App.
const kuerzen = (s, max) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > max ? `${x.slice(0, max - 1).trimEnd()}…` : x; };

/** Push zu einem Terminvorschlag. Der Text des Büros endet als ganzer Satz; fragt er schon selbst, fragt der Push nicht noch einmal. */
export function vorschlagPush(a, termin, was) {
  const text = kuerzen(a.text, 220);
  const satz = text && `${text}${/[.!?…]$/.test(text) ? '' : '.'} `;
  return {
    titel: a.aenderung ? 'Antwort auf Ihren Änderungswunsch' : 'Antwort auf Ihre Terminanfrage',
    text: `Terminvorschlag: ${terminLang(termin)}${worum(was)}. ${satz}${text.endsWith('?') ? '' : 'Passt Ihnen das? '}Bitte in der App antworten.`,
  };
}

// --- Texte für die Pflegekraft (sie wusste schon von dem Einsatz) ---------------------------------------------
const mitZeit = (fields) => { const wann = einsatzZeitText(fields); return `${einsatzBei(fields)}${wann ? ` ${wann}` : ''}`; };
/** Änderungswunsch abgelehnt: Nach „Das Büro klärt den neuen Termin“ erfährt sie, dass alles bleibt. */
export const bleibtText = (fields) => ({ titel: 'Einsatz bleibt wie geplant', text: `${mitZeit(fields)}: Der Termin bleibt bestehen.` });
/** Verschoben: Die alte Zeit gilt nicht mehr. Der neue Termin steht erst nach der Zusage in ihrem Plan (Meldung „Neuer Einsatz“). */
export const verschobenText = (fields) => ({ titel: 'Einsatz wird verschoben', text: `${mitZeit(fields)} entfällt. Ein neuer Termin kommt als eigene Meldung, sobald der Klient zugesagt hat.` });

// --- Airtable und Push ----------------------------------------------------------------------------------------
async function anfragen(pfad, optionen) { await takt(); return airtable(pfad, optionen); }
const schreiben = (tabelle, id, fields) => anfragen(`${tabelle}/${id}`, { method: 'PATCH', body: JSON.stringify({ fields }) });
const anlegen = (tabelle, fields) => anfragen(tabelle, { method: 'POST', body: JSON.stringify({ fields }) });

// Nicht (mehr) vorhanden -> null; echte Fehler werfen.
async function laden(tabelle, id, zusatz = '') {
  if (!id) return null;
  try {
    return await anfragen(`${tabelle}/${id}${zusatz}`);
  } catch (e) {
    if (e && e.status === 404) return null;
    throw e;
  }
}
const zeileLaden = (id) => laden(TABLES.TERMINANFRAGEN, id, '?returnFieldsByFieldId=true');

// Wartet höchstens ms auf die Arbeit; danach gilt der Ersatzwert (die Arbeit selbst läuft folgenlos aus).
async function mitFrist(arbeit, ms, ersatz) {
  let wecker;
  try {
    return await Promise.race([arbeit, new Promise((fertig) => { wecker = setTimeout(() => fertig(ersatz), ms); })]);
  } finally {
    clearTimeout(wecker);
  }
}

// Push an den Klienten. Wirft nie: Die Antwort steht dann schon in seiner App. Ergebnis: true = zugestellt.
async function klientInformieren(klient, titel, text, ziel) {
  const r = await mitFrist(pushAnKlient(klient, titel, kuerzen(text, 600), ziel), PUSH_FRIST_MS, { gesendet: false, grund: 'Zeit überschritten' });
  if (r.gesendet) await sendInfoCopy('📩 Info-Kopie: Antwort auf Terminanfrage', `Empfänger: Klient\n\n${titel}: ${text}`);
  else if (r.fehler) reportError('api/push-event', `Antwort auf eine Terminanfrage: Push an den Klienten fehlgeschlagen (die Antwort steht in der App): ${fehlerText(r.fehler)}`, {});
  return r.gesendet;
}

// Meldung an die Pflegekraft(en) des Einsatzes – nur aktive mit Push-Abo (prüft pushAnMitarbeiter). Wirft nie.
async function pflegekraftInformieren(fields, textFuer) {
  let fehler = null;
  for (const id of [...new Set([...linkIds(fields.Pfleger), ...linkIds(fields.Pfleger_Ersatz)])]) {
    try {
      const person = await laden(TABLES.PERSONAL, id);
      const m = textFuer(id);
      if (person) await mitFrist(pushAnMitarbeiter(person, m.titel, m.text, 'plan'), PUSH_FRIST_MS, null);
    } catch (e) {
      fehler = e; // die übrigen trotzdem informieren
    }
  }
  if (fehler) reportError('api/push-event', `Antwort auf eine Terminanfrage: Meldung an die Pflegekraft fehlgeschlagen: ${fehlerText(fehler)}`, { status: fehler.status });
}

// Nachricht auf der Startseite der Klienten-App: ein Eintrag in „Mitteilungen“, gleich als „Gesendet“ und nur für
// diesen Klienten. So steht im Büro auch schwarz auf weiß, was ihm geschrieben wurde.
const nachrichtAblegen = (klientId, titel, text, jetzt) => anlegen(MITTEILUNGEN, {
  Titel: titel, Nachricht: text, Gesendeter_Text: text, Gesendet_Am: new Date(jetzt).toISOString(), Status: 'Gesendet', Betroffener_Patient: [klientId],
});

// --- Vorbereiten: prüfen, was fehlt (schreibt nichts) ----------------------------------------------------------
const IM_DIENSTPLAN = 'bitte den Einsatz im Dienstplan auf „Abgesagt“ stellen';

async function vorbereiten(a, jetzt) {
  const klient = await laden(TABLES.PATIENTEN, a.klientId);
  if (!klient) return { hinweis: 'In dieser Zeile ist kein Klient eingetragen.' };
  if (a.auftrag === ANTWORT.text) {
    return a.text ? { klient } : { hinweis: `Bitte zuerst in „Text an Klient“ schreiben, was der Klient lesen soll. ${NOCHMAL}` };
  }
  const einsaetze = [];
  for (const id of a.terminIds) { const e = await laden(TABLES.BESUCHE, id); if (e) einsaetze.push(e); }
  // Schutz vor einer falschen Verknüpfung: Nie den Termin eines anderen Klienten nennen oder verschieben.
  if (einsaetze.some((e) => !linkIds((e.fields || {}).Patient).includes(a.klientId))) {
    return { hinweis: `Der verknüpfte Einsatz („Betroffener_Termin“) gehört nicht zu diesem Klienten. Bitte die Verknüpfung prüfen. ${NOCHMAL}` };
  }
  // Maßgeblich ist der erste Einsatz, der noch bevorsteht (weitere entstehen nur, wenn der vorige vorbei oder abgesagt ist).
  const aktuell = einsaetze.find((e) => verschiebbar(e.fields, jetzt)) || null;
  const letzter = einsaetze.length ? einsaetze[einsaetze.length - 1] : null;
  return a.auftrag === ANTWORT.termin
    ? terminVorbereiten(a, klient, aktuell, letzter, jetzt)
    : absageVorbereiten(a, klient, aktuell, letzter, jetzt);
}

function terminVorbereiten(a, klient, aktuell, letzter, jetzt) {
  const bisher = aktuell || letzter;
  const termin = terminPlanen(a, bisher && bisher.fields, jetzt);
  if (termin.hinweis) return termin;
  if (aktuell && txt(aktuell.fields.Status) === 'Änderungswunsch') {
    const alt = terminVon(aktuell.fields);
    const gleich = ['datum', 'von', 'bis'].every((k) => alt[k] === termin[k]) && [...alt.mitarbeiter].sort().join() === [...termin.mitarbeiter].sort().join();
    if (gleich) return { hinweis: 'Das ist derselbe Termin wie bisher. Bitte einen anderen Tag oder eine andere Uhrzeit eintragen – oder „Absage senden“ wählen, wenn alles bleiben soll.' };
  }
  const was = txt(bisher ? bisher.fields['Tätigkeit'] : a.betreff).trim();
  return { klient, termin, aktuell, letzter, was: worum(was) ? was.slice(0, 120) : 'Unterstützung' };
}

function absageVorbereiten(a, klient, aktuell, letzter, jetzt) {
  const f = aktuell && aktuell.fields;
  const status = f ? txt(f.Status) : '';
  const nennen = f && terminVon(f).datum ? { ...terminVon(f), was: txt(f['Tätigkeit']), offen: meldungOffen(f) } : null;
  if (!a.aenderung) {
    if (status === 'Bestätigt') return { hinweis: `Der Klient hat den Termin am ${terminKurz(nennen)} schon bestätigt. Zum Absagen ${IM_DIENSTPLAN}.` };
    // Ein offener Vorschlag des Büros entfällt mit der Absage (die Pflegekraft weiß davon noch nichts).
    return { klient, text: absageText(a, { vorschlag: nennen }), aendern: aktuell && { id: aktuell.id, fields: { Status: 'Abgesagt' } } };
  }
  if (!aktuell && letzter && abgesagt(letzter.fields)) return { hinweis: `Der Termin am ${terminKurz(terminVon(letzter.fields))} ist im Dienstplan schon abgesagt. Bitte „Nur Text senden“ oder „Neuen Termin senden“ wählen.` };
  if (status === 'Anfrage' && meldungOffen(f) && a.status === STATUS.inBearbeitung) {
    return { hinweis: `Der Klient hat dazu schon den Vorschlag ${terminKurz(nennen)} bekommen. Bitte „Neuen Termin senden“ mit einem anderen Termin wählen – oder, wenn er ganz entfallen soll, ${IM_DIENSTPLAN}.` };
  }
  // Der Wunsch ist abgelehnt, der Termin gilt wieder wie vorher: Der Klient kann ihn in der App bestätigen (oder noch
  // einmal ändern). Auch ein inzwischen vergangener Einsatz hängt damit nicht mehr auf „Änderungswunsch“ fest.
  const bezug = aktuell || letzter;
  const wartet = bezug && txt(bezug.fields.Status) === 'Änderungswunsch';
  return {
    klient,
    text: absageText(a, { bleibt: nennen }),
    aendern: wartet ? { id: bezug.id, fields: { Status: meldungOffen(bezug.fields) ? 'Anfrage' : 'Geplant' } } : null,
    bleibt: wartet && aktuell && fuerMitarbeiterSichtbar(f, heuteBerlin(jetzt)) ? f : null,
  };
}

// --- Ausführen ------------------------------------------------------------------------------------------------
const AUSFUEHREN = {
  async [ANTWORT.text](a, plan, jetzt) {
    const titel = nachrichtTitel(a);
    await nachrichtAblegen(a.klientId, titel, a.text, jetzt);
    return {
      push: await klientInformieren(plan.klient, titel, a.text, 'nachrichten'),
      stand: `Text gesendet am ${stempel(jetzt)}.`,
      status: !a.status || a.status === 'Neu' ? STATUS.inBearbeitung : '',
    };
  },
  async [ANTWORT.absage](a, plan, jetzt) {
    if (plan.aendern) await schreiben(TABLES.BESUCHE, plan.aendern.id, plan.aendern.fields);
    const titel = nachrichtTitel(a);
    await nachrichtAblegen(a.klientId, titel, plan.text, jetzt);
    const push = await klientInformieren(plan.klient, titel, plan.text, 'nachrichten');
    if (plan.bleibt) await pflegekraftInformieren(plan.bleibt, () => bleibtText(plan.bleibt));
    return { push, stand: `Absage gesendet am ${stempel(jetzt)}.`, status: STATUS.abgelehnt };
  },
  async [ANTWORT.termin](a, plan, jetzt, recordId) {
    const { termin, aktuell, letzter } = plan;
    const fields = {
      Datum: termin.datum, Von: termin.von, Bis: termin.bis, Uhrzeit: termin.beginn, Dauer_Soll: termin.dauerSek,
      Pfleger: termin.mitarbeiter, Status: 'Anfrage', Push_senden: 'Gesendet', [MELDUNG_OFFEN]: true,
    };
    const alt = aktuell && aktuell.fields;
    // Neuer Mitarbeiter eingetragen: Eine Vertretung für die alte Zeit gilt nicht weiter. Sonst bleibt sie dabei.
    const vertretung = a.neu.mitarbeiter.length || !alt ? [] : linkIds(alt.Pfleger_Ersatz);
    if (alt) {
      await schreiben(TABLES.BESUCHE, aktuell.id, {
        ...fields, [TEXT_AN_KLIENT]: a.text || null, ...(linkIds(alt.Pfleger_Ersatz).length && !vertretung.length ? { Pfleger_Ersatz: [] } : {}),
      });
    } else {
      // Die Verknüpfung mit der Anfrage entsteht im selben Schreibzugriff: Eine Wiederholung findet diesen Einsatz und legt keinen zweiten an.
      await anlegen(TABLES.BESUCHE, {
        ...fields, 'Tätigkeit': plan.was, Patient: [a.klientId], Terminanfragen: [recordId], ...(a.text ? { [TEXT_AN_KLIENT]: a.text } : {}),
      });
    }
    const m = vorschlagPush(a, termin, plan.was);
    const push = await klientInformieren(plan.klient, m.titel, m.text, 'termine');
    // Kannte die Pflegekraft den Einsatz schon, steht sie sonst zur alten Zeit vor der Tür. Übernimmt jemand anderes, ist er für sie abgesagt.
    if (alt && fuerMitarbeiterSichtbar(alt, heuteBerlin(jetzt))) {
      const weiter = [...termin.mitarbeiter, ...vertretung];
      await pflegekraftInformieren(alt, (id) => (weiter.includes(id) ? verschobenText(alt) : mitarbeiterEinsatzText('Abgesagt', alt)));
    }
    const alterBleibt = !aktuell && letzter && !abgesagt(letzter.fields) ? ` Der frühere Einsatz (${terminKurz(terminVon(letzter.fields))}) bleibt unverändert im Dienstplan.` : '';
    return {
      push,
      stand: `Neuer Termin gesendet am ${stempel(jetzt)}: ${terminKurz(termin)}. Wartet auf die Antwort des Klienten.${alterBleibt}`,
      status: STATUS.inBearbeitung,
    };
  },
};

const uebersprungen = (grund) => ({ status: 'skipped', grund });

async function verarbeiten(recordId, jetzt) {
  const satz = await zeileLaden(recordId);
  if (!satz) return uebersprungen('Anfrage nicht gefunden');
  const a = anfrageLesen(satz);
  if (!AUFTRAEGE.includes(a.auftrag)) return uebersprungen('Keine Antwort zum Senden gewählt');
  const merken = (fields) => schreiben(TABLES.TERMINANFRAGEN, recordId, fields);
  let ergebnis;
  try {
    const plan = await vorbereiten(a, jetzt);
    if (plan.hinweis) { // vom Büro behebbar: Klartext in die Zeile, kein Alarm
      await merken({ [SPALTE.antwort]: ANTWORT.nichtGesendet, [SPALTE.stand]: `Nicht gesendet: ${plan.hinweis}` });
      return uebersprungen('Angaben fehlen');
    }
    await merken({ [SPALTE.antwort]: ANTWORT.laeuft }); // Sperre: Ab hier löst ein weiterer Aufruf nichts mehr aus
    ergebnis = await AUSFUEHREN[a.auftrag](a, plan, jetzt, recordId);
  } catch (e) {
    try {
      await merken({ [SPALTE.antwort]: ANTWORT.nichtGesendet, [SPALTE.stand]: `Nicht gesendet (${stempel(jetzt)}): Das hat technisch gerade nicht geklappt. Bitte in einer Minute noch einmal wählen. Der Betreiber ist informiert.` });
    } catch (_) { /* dann meldet es die Automation in der Zeile */ }
    throw e; // Alarm und 500 in api/push-event.js
  }
  // Die Antwort ist beim Klienten. Scheitert jetzt nur noch der Vermerk, gilt sie trotzdem als gesendet: einmal
  // nachholen, sonst trägt ihn die Automation nach (sie sieht die Zeile auf „Wird gesendet“).
  const vermerk = {
    [SPALTE.antwort]: ANTWORT.gesendet,
    [SPALTE.stand]: `${ergebnis.stand}${ergebnis.push ? '' : ` ${OHNE_PUSH}`}`,
    ...(ergebnis.status ? { [SPALTE.status]: ergebnis.status } : {}),
  };
  try {
    await merken(vermerk);
  } catch (_) {
    await new Promise((fertig) => { setTimeout(fertig, einstellungen.nachholMs); });
    try {
      await merken(vermerk);
    } catch (e) {
      reportError('api/push-event', `Antwort auf eine Terminanfrage ist gesendet, der Vermerk in der Zeile fehlt: ${fehlerText(e)}`, { status: e && e.status });
    }
  }
  return { status: 'ok', push: ergebnis.push };
}

/** /api/push-event, Typ „terminantwort“: die in der Zeile gewählte Antwort an den Klienten senden (genau einmal). */
export const terminantwortSenden = (recordId, jetzt = Date.now()) => nacheinander(() => verarbeiten(recordId, jetzt));

// --- Der Vorschlag ist beantwortet: Zeile des Büros nachführen --------------------------------------------------
// zugesagt    Der Klient hat in der App auf „Termin ok“ getippt (/api/service-submit)
// aendern     Der Klient möchte einen anderen Termin; dazu gibt es eine neue Zeile „Terminänderung“ (/api/service-submit)
// bestaetigt  Das Büro hat den Termin nach einem Anruf selbst im Dienstplan bestätigt und „Senden“ gedrückt (/api/push-event)
const NACHGEFUEHRT = {
  zugesagt: (wann, termin) => `Klient hat zugesagt am ${wann}: ${termin}.`,
  aendern: (wann) => `Klient möchte einen anderen Termin (${wann}) – weiter in der neuen Zeile „Terminänderung“.`,
  bestaetigt: (wann, termin) => `Vom Büro im Dienstplan bestätigt am ${wann}: ${termin}.`,
};
async function zeilenAbschliessen(ids, stand) {
  let geaendert = 0;
  for (const id of ids) {
    const satz = await zeileLaden(id);
    if (!satz) continue;
    const a = anfrageLesen(satz);
    // Nur Zeilen, die das Büro auf diesem Weg beantwortet hat und die noch offen sind – alles andere pflegt das Büro selbst.
    if (a.auftrag !== ANTWORT.gesendet || a.status !== STATUS.inBearbeitung) continue;
    await schreiben(TABLES.TERMINANFRAGEN, id, { [SPALTE.status]: STATUS.uebernommen, [SPALTE.stand]: stand });
    geaendert += 1;
  }
  return geaendert;
}

/**
 * Ein Terminvorschlag ist beantwortet (NACHGEFUEHRT): Die Zeile des Büros steht danach auf „Übernommen“ und sagt im Klartext,
 * wie. besuch: der Einsatz, wie er gerade geladen wurde. Stört den eigentlichen Vorgang nie: wirft nicht, wartet höchstens
 * fristMs. Ergebnis: Zahl der geänderten Zeilen.
 */
export async function anfragenNachfuehren(besuch, wie, { jetzt = Date.now(), fristMs = NACHFUEHR_FRIST_MS } = {}) {
  try {
    const f = (besuch && besuch.fields) || {};
    const ids = linkIds(f.Terminanfragen).slice(0, HOECHSTENS_TERMINE);
    if (!ids.length) return 0;
    const r = await mitFrist(zeilenAbschliessen(ids, NACHGEFUEHRT[wie](stempel(jetzt), terminKurz(terminVon(f)))), fristMs, null);
    if (r === null) reportError('api/_terminantwort', `Termin ist beantwortet, aber die Zeile in „Terminanfragen“ war nach ${fristMs} ms noch nicht nachgeführt`, { wie });
    return r || 0;
  } catch (e) {
    try { reportError('api/_terminantwort', `Termin ist beantwortet, aber die Zeile in „Terminanfragen“ ließ sich nicht nachführen: ${fehlerText(e)}`, { wie, status: e && e.status }); } catch (_) { /* nie stören */ }
    return 0;
  }
}
