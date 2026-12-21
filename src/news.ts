// News der Klienten-App: Reiter „News“ (ganz rechts) und Banner auf der Startseite.
// Wunsch der Geschäftsleitung (14.12.2026): ein Bild als Info-Banner auf der Startseite und ein eigener Reiter, in
// dem z. B. ein Flyer in voller Breite steht – mit einem Knopf zum Anrufen darunter.
// Reine Funktionen - testbar (tests/news.test.mjs). Die Daten kommen von /api/app-data (api/_news.js).
//
// Regeln:
//   - Den Reiter gibt es nur, solange mindestens ein Eintrag läuft. Ohne News sieht die App aus wie bisher.
//   - Je Eintrag und Ort bis zu zwei Bilder untereinander, sichtbar getrennt durch einen beigen Steg mit gerundeten
//     Bildecken (NEWS_STEG_KLASSEN, bildKlassen – sonst wirken zwei Flyer wie ein einziges großes Bild): im Reiter
//     „Bild“ und „Bild 2“, auf der Startseite „Bild Startseite“ und „Bild Startseite 2“ – ohne eigene Bilder für die
//     Startseite deren Gegenstücke aus dem Reiter (das regelt der Server; hier nur noch die Sicherung).
//   - Die Startseite zeigt den neuesten Eintrag. Ein Tipp darauf öffnet den Reiter „News“.
//   - Kein Bild wird abgeschnitten oder verzerrt: Jedes Bild bekommt die volle Breite der Karte, die Höhe folgt dem
//     Bild (NEWS_BILD_KLASSEN). Ein Querformat wird flach, ein Hochformat entsprechend höher.
//   - Roter Punkt am Reiter, solange ein Eintrag noch nicht angesehen wurde (gemerkt auf dem Gerät, nur Schlüssel).
//   - Infovideo (Wunsch Karl, 21.12.2026): Ein Eintrag kann ein Video haben. Es steht nur im Reiter „News“ – als
//     Standbild mit großem Abspielknopf; geladen und abgespielt wird erst nach dem Antippen (kein automatischer Start,
//     das schont das Datenvolumen der Klienten). Auf der Startseite steht für einen Eintrag mit Video nur ein kleiner
//     Hinweis „Neues Infovideo“ (startVideo), nie ein großer Banner: Der Banner zeigt den neuesten Eintrag ohne Video
//     (startBanner). Der Hinweis bleibt stehen, solange der Eintrag läuft – auch wenn das Video auf dem Gerät schon
//     angesehen wurde (Vorgabe Karl, 21.12.2026 abends: „dauerhaft, bis der Chef etwas anderes will“).

export interface NewsBild {
  id: string;
  url: string;
  breite: number;   // 0 = unbekannt (dann bestimmt das geladene Bild die Höhe)
  hoehe: number;
}
export interface NewsVideo {
  id: string;                  // Datei-ID von Airtable: „dieses Video“ (z. B. für „schon gemeldet“ auf dem Gerät)
  url: string;
  poster: NewsBild | null;     // Standbild; null = keines (dunkle Fläche mit Abspielknopf)
}
export interface NewsEintrag {
  id: string;
  key: string;                 // Eintrag + Bilder (+ Video): ein neues Bild oder Video gilt wieder als neu
  titel: string;
  text: string;
  telefon: string;             // nur Ziffern, vorn höchstens „+“; '' = kein Knopf
  bilder: NewsBild[];          // Bilder für den Reiter (größere Fassung), von oben nach unten
  bilderStart: NewsBild[];     // Bilder für die Startseite (eigene, sonst die des Reiters in kleinerer Fassung)
  video: NewsVideo | null;     // Infovideo für den Reiter (lädt erst beim Antippen)
}
export interface NewsAbsatz {
  text: string;
  fussnote: boolean;           // Zeile beginnt mit „*“: klein gesetzt
}

export const NEWS_REITER = 'news';
export const NEWS_REITER_NAME = 'News';
export const NEWS_ABSCHNITT = 'Aktuelles & Angebote';
export const NEWS_BILDER_JE_ORT = 2;  // so viele Bilder je Eintrag und Ort höchstens (wie api/_news.js)
// Volle Breite, Höhe nach dem Bild: nie beschneiden (kein object-cover), nie verzerren (keine feste Höhe).
// Der helle Grund füllt den Platz, solange das Bild lädt (langsames Netz) – kein leeres weißes Feld.
export const NEWS_BILD_KLASSEN = 'block w-full h-auto bg-[#F9F7F4]';
// Zwischen zwei Bildern ein sichtbarer Steg (Wunsch Karl, 15.12.2026 – mit nur 4 Punkten Abstand wirkten zwei Flyer wie
// ein einziges großes Bild): ein beiges Band über die ganze Kartenbreite, NEWS_STEG_HOEHE Punkte hoch; die Bildecken
// am Steg sind gerundet wie die Karte (bildKlassen) – jedes Bild wirkt wie ein eigenes Blatt. Ein einzelnes Bild bleibt
// wie bisher ohne Rundung (die Karte rundet oben).
export const NEWS_STEG_HOEHE = 16;
export const NEWS_STEG_KLASSEN = 'block h-4 bg-[#efe9e0]';
/** Rundung des i-ten von n Blättern einer Karte (0 = oberstes): allein keine; am Steg die zugewandten Ecken. */
export const eckenKlassen = (i: number, n: number): string =>
  (n < 2 ? '' : i === 0 ? 'rounded-b-3xl' : i === n - 1 ? 'rounded-t-3xl' : 'rounded-3xl');
/** Klassen des i-ten von n Bildern (0 = oberstes): allein wie bisher; am Steg die zugewandten Ecken gerundet. */
export const bildKlassen = (i: number, n: number): string =>
  (n < 2 ? NEWS_BILD_KLASSEN : `${NEWS_BILD_KLASSEN} ${eckenKlassen(i, n)}`);
export const newsGesehenSchluessel = (klientId: string): string => `wl_pat_news_gesehen_${klientId}`;

// --- Infovideo ---
export const NEWS_VIDEO_HINWEIS = 'Neues Infovideo';
// Das Video füllt die Breite der Karte, wird aber nie höher als 70 % des Bildschirms: Ein Hochformat-Video (9:16)
// passt so samt Bedienleiste auf den Bildschirm; die Ränder links und rechts sind dann schwarz (nie beschnitten).
export const NEWS_VIDEO_KLASSEN = 'block w-full h-auto max-h-[70vh] bg-black';
/** Auf dem Gerät gemerkt: Für dieses Video ging von hier schon eine Fehlermeldung raus. */
export const videoFehlerSchluessel = (videoId: string): string => `wl_news_video_fehler_${videoId}`;
/** Anker der Karte im Reiter – der Hinweis der Startseite springt dorthin. */
export const newsKartenId = (eintragId: string): string => `news-${eintragId}`;

const istObjekt = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const zeichen = (v: unknown, hoechstens: number): string => (typeof v === 'string' ? v.slice(0, hoechstens) : '');
const mass = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const telefon = (v: unknown): string => (typeof v === 'string' && /^\+?\d{5,20}$/.test(v) ? v : '');

/** Bild aus der Antwort des Servers; null, wenn keine brauchbare Web-Adresse dabei ist. */
export function newsBild(roh: unknown): NewsBild | null {
  if (!istObjekt(roh)) return null;
  const url = typeof roh.url === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(roh.url) ? roh.url : '';
  if (!url) return null;
  const breite = mass(roh.breite);
  const hoehe = mass(roh.hoehe);
  const beide = breite > 0 && hoehe > 0;
  return { id: zeichen(roh.id, 100), url, breite: beide ? breite : 0, hoehe: beide ? hoehe : 0 };
}

/** Bilderliste aus der Antwort des Servers: nur brauchbare Bilder, keine doppelte Adresse, höchstens NEWS_BILDER_JE_ORT. */
export function newsBilder(roh: unknown): NewsBild[] {
  const bilder: NewsBild[] = [];
  for (const x of Array.isArray(roh) ? roh : []) {
    const b = newsBild(x);
    if (b && !bilder.some((v) => v.url === b.url)) bilder.push(b);
    if (bilder.length >= NEWS_BILDER_JE_ORT) break;
  }
  return bilder;
}

/** Video aus der Antwort des Servers; null, wenn keine brauchbare Web-Adresse dabei ist. */
export function newsVideo(roh: unknown): NewsVideo | null {
  if (!istObjekt(roh)) return null;
  const url = typeof roh.url === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(roh.url) ? roh.url : '';
  if (!url) return null;
  return { id: zeichen(roh.id, 100) || url, url, poster: newsBild(roh.poster) };
}

/**
 * Antwort des Servers -> sichere Liste. Wirft nie: Unbekannte Formen, doppelte und leere Einträge entfallen
 * (eine unerwartete Antwort darf die App nicht zum Absturz bringen).
 */
export function newsListe(roh: unknown): NewsEintrag[] {
  if (!Array.isArray(roh)) return [];
  const liste: NewsEintrag[] = [];
  const ids = new Set<string>();
  for (const x of roh) {
    if (!istObjekt(x) || typeof x.id !== 'string' || !x.id || ids.has(x.id)) continue;
    const titel = zeichen(x.titel, 200).trim();
    const text = zeichen(x.text, 4000).replace(/\r\n?/g, '\n').trim();
    const bilder = newsBilder(x.bilder);
    const bilderStart = newsBilder(x.bilderStart);
    const video = newsVideo(x.video);
    if (!titel && !text && !bilder.length && !bilderStart.length && !video) continue;
    ids.add(x.id);
    liste.push({ id: x.id, key: typeof x.key === 'string' && x.key ? x.key : x.id, titel, text, telefon: telefon(x.telefon), bilder, bilderStart, video });
  }
  return liste;
}

/** Bilder auf der Startseite: die eigenen, sonst die des Reiters (in deren Format, unbeschnitten). */
export const startBilder = (n: NewsEintrag): NewsBild[] => (n.bilderStart.length ? n.bilderStart : n.bilder);
/** Bilder im Reiter „News“: die großen, sonst die der Startseite. */
export const reiterBilder = (n: NewsEintrag): NewsBild[] => (n.bilder.length ? n.bilder : n.bilderStart);
/** Alternativtext des i-ten Bilds (0 = oberstes): der Titel, darunter „Titel (Bild 2)“; ohne Titel bleibt er leer. */
export const bildAlt = (titel: string, i: number): string => (!titel || i === 0 ? titel : `${titel} (Bild ${i + 1})`);
/** Ziel des Knopfs „Anrufen“; '' = kein Knopf. */
export const telLink = (n: NewsEintrag): string => (n.telefon ? `tel:${n.telefon}` : '');

/**
 * Text in Absätze. Aufeinanderfolgende Zeilen bilden einen Absatz, eine Leerzeile trennt. Jede Zeile, die mit „*“
 * beginnt, ist eine eigene Fußnote.
 */
export function absaetze(text: string): NewsAbsatz[] {
  const fertig: NewsAbsatz[] = [];
  let offen: string[] = [];
  const schliessen = () => { if (offen.length) { fertig.push({ text: offen.join('\n'), fussnote: false }); offen = []; } };
  for (const roh of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
    const zeile = roh.trim();
    if (!zeile) { schliessen(); continue; }
    if (zeile.startsWith('*')) { schliessen(); fertig.push({ text: zeile, fussnote: true }); continue; }
    offen.push(zeile);
  }
  schliessen();
  return fertig;
}

/** Startseite: der erste Absatz und alle Fußnoten – der ganze Text steht im Reiter. */
export function startAbsaetze(text: string): NewsAbsatz[] {
  const alle = absaetze(text);
  const erster = alle.find((a) => !a.fussnote);
  return [...(erster ? [erster] : []), ...alle.filter((a) => a.fussnote)];
}

/** Schlüssel der Einträge, die auf diesem Gerät noch nicht angesehen wurden (auch beim ersten Mal: alle). */
export function neueNews(liste: NewsEintrag[], gesehen: string[] | null): string[] {
  const bekannt = new Set(Array.isArray(gesehen) ? gesehen : []);
  return (liste || []).map((n) => n.key).filter((k) => !bekannt.has(k));
}

/** Breite und Höhe für das <img> (reserviert den Platz, bevor das Bild geladen ist); unbekannt = keine Angabe. */
export function bildMasse(b: NewsBild): { width?: number; height?: number } {
  return b.breite > 0 && b.hoehe > 0 ? { width: b.breite, height: b.hoehe } : {};
}

// --- Infovideo: Regeln der Startseite und des Abspielens ---

/**
 * Startseite, Banner: der neueste Eintrag OHNE Video (ein Eintrag mit Video bekommt dort nur den kleinen Hinweis).
 * Ohne Videos ist das wie bisher der neueste Eintrag.
 */
export function startBanner(liste: NewsEintrag[]): NewsEintrag | null {
  return (liste || []).find((n) => !n.video) || null;
}

/**
 * Startseite, Hinweis „Neues Infovideo“: der neueste Eintrag mit Video; null = kein Hinweis. Der Hinweis bleibt
 * stehen, solange der Eintrag läuft – auch wenn das Video auf dem Gerät schon angesehen wurde (Vorgabe Karl,
 * 21.12.2026 abends: „dauerhaft, bis der Chef etwas anderes will“). Weg ist er erst, wenn das Büro den Eintrag
 * beendet oder das Video aus der Zeile nimmt. Auf dem Gerät wird dafür nichts gemerkt.
 */
export function startVideo(liste: NewsEintrag[]): NewsEintrag | null {
  return (liste || []).find((n) => !!n.video) || null;
}

/**
 * Breite und Höhe für das <video>: die des Standbilds (reserviert den Platz im richtigen Seitenverhältnis), sobald
 * das Video seine eigenen Maße gemeldet hat, diese. Unbekannt = keine Angabe (die App nimmt dann 16:9 an).
 */
export function videoMasse(v: NewsVideo, geladen?: { breite: number; hoehe: number } | null): { width?: number; height?: number } {
  if (geladen && geladen.breite > 0 && geladen.hoehe > 0) return { width: Math.round(geladen.breite), height: Math.round(geladen.hoehe) };
  return v.poster ? bildMasse(v.poster) : {};
}

/**
 * Soll ein endgültig gescheitertes Abspielen an den Betreiber gemeldet werden?
 * Nur wenn die Daten unmittelbar davor frisch geladen wurden (das Netz steht also, die Adresse ist neu) und der
 * Player ein Problem mit der Datei nennt: 3 = lässt sich nicht dekodieren, 4 = Quelle nicht abspielbar. Ein Funkloch
 * (2 = Netzwerk, oder das Auffrischen scheiterte) meldet sich nicht – sonst füllten Funklöcher das Alarm-Postfach.
 */
export function videoFehlerMelden(code: number, frischGeladen: boolean, online: boolean): boolean {
  return frischGeladen && online && (code === 3 || code === 4);
}

/** Frische Adresse desselben Videos aus einer neu geladenen Liste; '' = dieses Video gibt es dort nicht mehr. */
export function videoAdresse(liste: NewsEintrag[] | null, videoId: string): string {
  for (const n of liste || []) if (n.video && n.video.id === videoId) return n.video.url;
  return '';
}
