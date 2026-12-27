// Startseite vor der Anmeldung („Rundum umsorgt“) – Regeln ohne Oberfläche (Wunsch Karl, 26.12.2026).
// Idee: Das Herz aus dem Logo besteht aus einer Hand und einem Menschen. Beim Start gibt die Hand die kleinen Dinge
// des Alltags weiter – Einkauf, Kochtopf, Kaffee –, und die legen sich wie ein Kranz rund um das Herz. Darunter der Satz
// „Rundum umsorgt in Ihrem Zuhause“ (das Wort „versorgt“ steht durchgestrichen davor); seine letzte Zeile wechselt, dazu
// hüpft das passende Ding. Unten, auf einer Wolldecke, halten sich zwei Hände (src/StartHaende.tsx); darunter stehen vom
// ersten Augenblick an die beiden Knöpfe zur Anmeldung: Niemand muss wischen oder warten.
// Farben (Rückmeldung Karl, 27.12.2026): Logo, Herz, Knöpfe und Flächen tragen genau die Töne der bisherigen Anmeldung.
// Nur die kleinen Dinge sind bunt, und auch die nur blass.
// Gezeigt wird nur, was der Pflegedienst auf seiner Website anbietet (Haushalt, Kochen, Einkaufen, Begleitung,
// Gesellschaft) – bewusst nichts Medizinisches und nichts, was wie ein Notruf aussieht.

/** Alles, was aus dem Herzen kommt. Die Bilder dazu liegen in src/assets/start/<id>.webp. */
export const DINGE = ['einkauf', 'topf', 'eimer', 'tasse', 'haus', 'tulpen', 'waesche', 'buch'] as const;
export type Ding = (typeof DINGE)[number];

/** Dritte Zeile des Satzes „Rundum umsorgt …“ und das Ding, das dazu nach vorn kommt. Die erste ist die Ruhezeile. */
export const ZEILEN: readonly { text: string; ding: Ding }[] = [
  { text: 'in Ihrem Zuhause', ding: 'haus' },
  { text: 'beim Einkaufen', ding: 'einkauf' },
  { text: 'beim Kochen', ding: 'topf' },
  { text: 'im Haushalt', ding: 'eimer' },
  { text: 'bei einer Tasse Kaffee', ding: 'tasse' },
];
/** So oft läuft die dritte Zeile durch, dann bleibt sie bei der ersten stehen (Ruhe für Auge und Akku). */
export const RUNDEN = 2;
export const ZEILE_MS = 3200;

/** Gruß nach der Uhr des Geräts: bis 10:59 Uhr Morgen, bis 17:59 Uhr Tag, sonst Abend (nachts ab 4 Uhr Morgen). */
export function gruss(stunde: number): 'Guten Morgen' | 'Guten Tag' | 'Guten Abend' {
  if (stunde >= 4 && stunde < 11) return 'Guten Morgen';
  if (stunde >= 11 && stunde < 18) return 'Guten Tag';
  return 'Guten Abend';
}

/** Stand der dritten Zeile: i = welche steht, n = wie oft sie schon von selbst gewechselt hat. */
export interface ZeilenStand { i: number; n: number }
export const ZEILEN_START: ZeilenStand = { i: 0, n: 0 };
export const naechsteZeile = (s: ZeilenStand): ZeilenStand => ({ i: (s.i + 1) % ZEILEN.length, n: s.n + 1 });
/** Ruhe nach RUNDEN Durchgängen, sobald wieder die erste Zeile steht – auch wenn zwischendurch ein Ding angetippt wurde. */
export const zeileRuht = (s: ZeilenStand): boolean => s.n >= RUNDEN * ZEILEN.length && s.i === 0;
/** Ein Ding wurde angetippt: Gibt es dazu eine Zeile, steht sie sofort da; sonst bleibt alles, wie es ist. */
export function zeileZu(s: ZeilenStand, ding: string): ZeilenStand {
  const i = ZEILEN.findIndex((z) => z.ding === ding);
  return i < 0 || i === s.i ? s : { i, n: s.n };
}

export interface Platz {
  id: string;
  x: number;       // Mitte, in Pixeln von links
  y: number;       // Mitte, in Pixeln von oben
  g: number;       // Kantenlänge
  dreh: number;    // Grad
  wurf: number;    // 0, 1, 2: mit welchem Schwung der Hand es kommt
}
export interface Buehne { herz: { x: number; y: number; g: number } | null; dinge: Platz[]; blasen: Platz[] }

// Plätze im Kranz um das Herz: u = −1 (linker Rand) … 1 (rechter Rand), v = 0 (oben) … 1 (unten), g = Größe im Verhältnis.
// Links und rechts liegen gleich viele Dinge; oben in der Mitte bleibt Platz für den Gruß, unten für den Satz.
type Vorlage = readonly (readonly [string, number, number, number, number, number])[]; // id, u, v, g, Drehung, Wurf
const KRANZ: Vorlage = [
  ['tasse', -0.95, 0.66, 1.06, -6, 0], ['einkauf', 0.94, 0.66, 1.16, 6, 0], ['haus', -0.52, 0.04, 1.18, -4, 0],
  ['topf', -0.98, 0.27, 1.04, -5, 1], ['tulpen', 0.54, 0.04, 1.12, 7, 1], ['eimer', 0.98, 0.27, 1.02, 6, 1],
  ['waesche', 0.68, 0.98, 0.98, -4, 2], ['buch', -0.70, 0.98, 0.98, 6, 2],
];
const GRUSS: readonly [number, number, number, number] = [0.07, 0.205, 1.62, 3];   // u, v (Anteil der Höhe), Breite, Drehung
const HALBKRANZ: Vorlage = [
  ['tasse', -0.93, 0.80, 1.04, -6, 0], ['einkauf', 0.92, 0.78, 1.16, 6, 0], ['haus', -0.42, 0.06, 1.12, -4, 0],
  ['topf', -0.88, 0.16, 1.02, -5, 1], ['tulpen', 0.44, 0.06, 1.08, 7, 1], ['eimer', 0.90, 0.16, 1.00, 6, 1],
];
const REIHE: Vorlage = [
  ['tasse', -0.52, 0.62, 1.0, -6, 0], ['einkauf', 0.52, 0.56, 1.14, 6, 0], ['topf', -0.98, 0.40, 1.0, -5, 1], ['eimer', 0.98, 0.42, 1.0, 6, 1],
];

/**
 * Anordnung für eine Bühne von b × h Pixeln. Je flacher die Bühne (kleine Handys, Browserleiste), desto kleiner und
 * weniger werden die Dinge – nie überlappen sie den Satz darunter oder ragen seitlich hinaus. Unter 70 Pixeln Höhe bleibt
 * nur der Satz.
 */
export function anordnung(b: number, h: number): Buehne {
  if (!(b > 0) || !(h >= 70)) return { herz: null, dinge: [], blasen: [] };
  const art = h >= 186 ? 'kranz' : h >= 126 ? 'halb' : 'reihe';
  const mass = Math.min(b, 440) / 390;
  const g = art === 'kranz' ? Math.min(62 * mass, h * 0.232) : art === 'halb' ? Math.min(54 * mass, h * 0.32) : Math.min(50 * mass, h * 0.46);
  const herzG = art === 'kranz' ? Math.min(112 * mass, h * 0.42) : art === 'halb' ? Math.min(92 * mass, h * 0.58) : Math.min(80 * mass, h * 0.78);
  const herz = { x: b / 2, y: art === 'kranz' ? h * 0.60 : h - herzG * 0.56, g: herzG };
  const platz = ([id, u, v, f, dreh, wurf]: Vorlage[number]): Platz => {
    const gr = g * f; const rand = gr / 2 + 5;
    return { id, x: b / 2 + u * (b / 2 - rand), y: rand + v * (h - 2 * rand), g: gr, dreh, wurf };
  };
  const vorlage = art === 'kranz' ? KRANZ : art === 'halb' ? HALBKRANZ : h >= 88 ? REIHE : [];
  // Die Sprechblase ist breit und flach (Höhe = 0,46 × Breite); sie gehört dem Menschen im Herzen und steht über ihm.
  const blasen: Platz[] = art === 'kranz' && h >= 230 ? [{ id: 'gruss', x: b / 2 + GRUSS[0] * (b / 2), y: GRUSS[1] * h, g: g * GRUSS[2], dreh: GRUSS[3], wurf: 1 }] : [];
  return { herz, dinge: vorlage.map(platz), blasen };
}
