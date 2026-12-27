// Startseite vor der Anmeldung: „Rundum umsorgt“ (Wunsch Karl, 26.12.2026; Farben, Anordnung und Hände nach seiner
// Rückmeldung vom 27.12.2026). Regeln und Anordnung: src/startseite-regeln.ts, die Hände auf der Decke: src/StartHaende.tsx.
// Ablauf (rund 4 Sekunden): Logo in der Mitte -> es rückt nach oben, das Herz aus dem Logo steigt hinter der Decke auf.
// Im selben Augenblick finden oben Hand und Mensch zusammen und unten die beiden Hände -> die Hand gibt die kleinen Dinge
// des Alltags weiter, der Satz erscheint Wort für Wort -> die letzte Zeile wechselt, das passende Ding hüpft.
// Wichtig:
//   - Die zwei Knöpfe stehen vom ersten Augenblick an da und sind sofort bedienbar. Der Auftakt hält niemanden auf.
//   - Das große Herz ist aus dem Logo nachgezeichnet (Vektor) und trägt genau dessen Farben: #c9b99f und #eedbbf.
//   - Alles Bewegte ist Zierde (aria-hidden). Bilder, die nicht laden, fehlen still – Logo, Satz und Knöpfe bleiben.
//   - Wer am Gerät „Bewegung reduzieren“ eingestellt hat, sieht das fertige Bild ohne Bewegung (startseite.css).
//   - Bewegt werden nur Lage und Deckkraft (transform/opacity): Das schafft auch ein älteres Handy ruckelfrei.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { FileCheck, User } from 'lucide-react';
import { anordnung, gruss, naechsteZeile, zeileRuht, zeileZu, ZEILE_MS, ZEILEN, ZEILEN_START, type Ding, type Platz, type ZeilenStand } from './startseite-regeln';
import StartHaende from './StartHaende';
import './startseite.css';
import decke from './assets/start/decke.webp?url';
import einkauf from './assets/start/einkauf.webp?url';
import topf from './assets/start/topf.webp?url';
import eimer from './assets/start/eimer.webp?url';
import tasse from './assets/start/tasse.webp?url';
import haus from './assets/start/haus.webp?url';
import tulpen from './assets/start/tulpen.webp?url';
import waesche from './assets/start/waesche.webp?url';
import buch from './assets/start/buch.webp?url';

const BILD: Record<Ding, string> = { einkauf, topf, eimer, tasse, haus, tulpen, waesche, buch };
// Hand und Mensch aus public/logo.png, als Vektor nachgezeichnet
const HERZ_RAHMEN = '1.2 17 176 176';
const HERZ_HAND = 'M88.4 187.9C88.2 187.7 87.8 186.3 87.4 184.7C84.9 174.6 80.7 169.4 63.9 155.6C32.2 129.7 18.4 114.4 12.3 98.0C10.9 94.5 10.8 94.2 10.3 92.1C7.9 83.3 8.8 73.2 12.6 65.8C15.3 60.5 16.4 62.5 16.7 73.4C17 81.9 17.4 84.4 19.6 89.3C23.5 98.3 39.6 113.4 54.4 121.8C59.7 124.8 60 124.2 56.9 117.8C53.8 111.2 52.8 107.1 53.6 103.3C54.9 96.6 60 95.4 60.8 101.6C61.4 106.5 65.3 111.4 80.1 126.1C92.6 138.5 95.1 141.6 97.2 147.2C99.8 154 99.9 163.1 97.4 171.0C95.3 177.8 91.1 187.1 89.7 188.1C89.2 188.3 88.8 188.3 88.4 187.9ZM25.6 95.6C18.4 84.8 17.5 79.3 21.9 72.7C24.9 68.3 28.3 67.6 27.2 71.5C25.5 77.1 25.6 88.3 27.3 94.4C28.3 98.2 27.6 98.6 25.6 95.6ZM29 93.5C28.9 93.3 28.8 92.8 28.8 92.5C28.8 92.2 28.5 91 28.3 89.9C27.2 85.4 27.4 81.2 28.7 79.4C29.9 77.6 32 76.8 32.8 77.7C33.5 78.5 33.4 79.7 31.8 85.8C31.4 87.3 30.9 89.6 30.6 90.9C30.1 93.9 29.6 94.6 29 93.5Z';
const HERZ_MENSCH = 'M114.5 173.9C114.5 173.5 114.8 173.1 119.6 167.7C130.5 155.2 139.8 140.8 145.6 127.2C146.1 126.1 146.6 124.9 146.8 124.6C148.1 121.7 150.4 114.9 151.4 111.1C154.9 97.6 153.4 88.1 146.5 79.8C140.3 72.4 127.1 70.5 110.1 74.5C104 76 94.2 79.7 91.9 81.5C91.7 81.6 90.4 82.3 89 83.1C85.9 84.7 85.9 84.7 84.1 82.2C77 72.1 70.5 66.7 55.9 59.1C50 56.1 48.6 55.1 49.5 54.5C49.7 54.4 50.1 54.3 50.4 54.4C50.6 54.4 51.9 54.6 53.1 54.7C56.7 55.2 62.8 56.5 69.5 58.4C72.5 59.2 76.9 60.7 78.1 61.2C80.3 62.3 85.2 64 85.8 64.0C86.5 64 87.1 63.8 93.2 61.4C97.2 59.8 97.7 59.6 102.5 58.0C105.7 57 107.1 56.5 111 55.5C111.5 55.4 112.1 55 112.4 54.8C112.9 54.2 113.1 54.6 109 48.7C107.1 45.9 106.6 44.4 106.7 41.0C106.8 27.9 112.2 22.2 124.9 21.8C130.1 21.6 132.2 22.4 136.2 26.1C140.6 30.2 142.4 34.2 142.2 39.5C142.1 42.9 141.5 44.7 139.1 49.4C138 51.6 137.3 53.2 137.4 53.5C137.6 54.1 138.6 54.6 143.9 56.4C156.9 60.9 165.6 70.9 168.8 85.2C169.7 89.4 169.6 99.7 168.7 104.4C167.7 108.8 166 114.5 164.9 117.1C164.7 117.5 164.2 118.6 163.9 119.5C157.5 135 144 151.8 127.4 165.1C118.3 172.4 114.5 175 114.5 173.9Z';
// Der Auftakt läuft einmal je App-Start: Wer aus dem Anmeldeformular zurückkommt, sieht gleich das fertige Bild.
let schonGezeigt = false;
const RUHE_MS = 650;       // so lange steht das Logo mindestens allein in der Mitte
const WARTE_MS = 3000;     // so lange wird höchstens auf die Bilder gewartet (die Knöpfe gehen währenddessen schon)
const ERSTE_ZEILE_MS = 5600;      // die erste Zeile steht länger: Sie gehört zum Auftakt
const ERSTER_HUEPFER_MS = 3200;   // erst hüpfen, wenn alles an seinem Platz ist
const SCHRIFTEN = ['600 30px "WL Rund"', '700 14px "WL Hand"'];   // eigene Schriften aus startseite.css

const wenigBewegung = (): boolean => {
  try { return !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; }
};

// Ein Ding (oder eine Sprechblase): außen der Platz, darin Flug, Schweben und Hüpfer – jede Bewegung auf eigener Ebene.
function Schwebend({ platz, herz, nr, vorn, blase, antippen, children }: {
  platz: Platz; herz: { x: number; y: number }; nr: number; vorn?: boolean; blase?: boolean; antippen?: () => void; children: ReactNode;
}) {
  const stil = {
    left: platz.x, top: platz.y, '--g': `${platz.g}px`, '--dx': `${herz.x - platz.x}px`, '--dy': `${herz.y - platz.y}px`,
    '--dreh': `${platz.dreh}deg`, '--warte': `${platz.wurf * 520 + (nr % 4) * 85}ms`, '--takt': `${5.2 + (nr * 1.7) % 3}s`, '--phase': `${-(nr * 1.3) % 5}s`,
  } as CSSProperties;
  return (
    <span className={`wl-ding${vorn ? ' wl-vorn' : ''}${blase ? ' wl-blase' : ''}`} style={stil} onPointerDown={antippen}>
      <span className="wl-flug-x"><span className="wl-flug-y"><span className="wl-schweb"><span className="wl-huepf">{children}</span></span></span></span>
    </span>
  );
}

// Handgezeichnete Sprechblase; der Zipfel zeigt nach unten zum Kopf des Menschen im Herzen
function Blase({ text }: { text: string }) {
  return (
    <span className="wl-blase-kasten">
      <svg viewBox="0 0 120 64" preserveAspectRatio="none" aria-hidden="true">
        <path d="M60 4C27 3 5 13 5 27c0 13 19 22 46 23 2 6 6 10 13 13-1-5-1-9 1-13 29-1 50-10 50-24S93 5 60 4Z" />
      </svg>
      <span className="wl-blase-text">{text}</span>
    </span>
  );
}

export default function Startseite({ onKlient, onMitarbeiter }: { onKlient: () => void; onMitarbeiter: () => void }) {
  const [fertigBild] = useState<boolean>(() => schonGezeigt || wenigBewegung());
  const [los, setLos] = useState<boolean>(fertigBild);
  const [mass, setMass] = useState<{ b: number; h: number; logo: number } | null>(null);
  const [stand, setStand] = useState<ZeilenStand>(ZEILEN_START);   // dritte Zeile des Satzes
  const [aktiv, setAktiv] = useState<Ding | null>(null);
  const [fehlt, setFehlt] = useState<Record<string, true>>({});
  const wurzelRef = useRef<HTMLDivElement>(null);
  const buehneRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLDivElement>(null);
  const deckeRef = useRef<HTMLDivElement>(null);
  const [begruessung] = useState(() => gruss(new Date().getHours()));

  // Bühne vermessen: Die Anordnung richtet sich nach dem Platz, den Logo, Satz und Knöpfe übrig lassen.
  useLayoutEffect(() => {
    const messen = () => {
      const s = buehneRef.current; const l = logoRef.current; const d = deckeRef.current;
      if (!s || !l || !d) return;
      const b = s.clientWidth; const h = s.clientHeight;
      // Weg des Logos aus der Mitte der freien Fläche über der Decke an seinen Platz oben
      const mitte = Math.max(0, d.offsetTop * 0.5 - (l.offsetTop + l.offsetHeight / 2));
      setMass((alt) => (alt && alt.b === b && alt.h === h && alt.logo === mitte ? alt : { b, h, logo: mitte }));
    };
    messen();
    let beobachter: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function' && buehneRef.current) { beobachter = new ResizeObserver(messen); beobachter.observe(buehneRef.current); }
    window.addEventListener('resize', messen);
    return () => { if (beobachter) beobachter.disconnect(); window.removeEventListener('resize', messen); };
  }, []);

  const buehne = useMemo(() => (mass ? anordnung(mass.b, mass.h) : null), [mass]);

  // Auftakt: kurz Ruhe, dann los – sobald Bilder und Schriften da sind, spätestens nach WARTE_MS (langsames Netz). Erst
  // nach dem Vermessen stehen alle Bilder auf der Seite; vorher gäbe es nichts, worauf zu warten wäre.
  const vermessen = !!mass;
  useEffect(() => {
    if (los) { schonGezeigt = true; return; }
    if (!vermessen) return;
    let lebt = true;
    const start = () => { if (lebt) setLos(true); };
    const bilder = Array.from(wurzelRef.current?.querySelectorAll('img') || []).map((i) => (typeof i.decode === 'function' ? i.decode().catch(() => {}) : Promise.resolve()));
    const schriften = SCHRIFTEN.map((s) => (document.fonts && typeof document.fonts.load === 'function' ? document.fonts.load(s).catch(() => {}) : Promise.resolve()));
    const ruhe = new Promise((r) => setTimeout(r, RUHE_MS));
    const notfalls = setTimeout(start, WARTE_MS);
    Promise.all([ruhe, ...bilder, ...schriften]).then(start, start);
    return () => { lebt = false; clearTimeout(notfalls); };
  }, [los, vermessen]);

  // Dritte Zeile von selbst wechseln, bis Ruhe ist (zeileRuht). Bei „Bewegung reduzieren“ bleibt die erste stehen.
  const auftakt = !fertigBild && stand === ZEILEN_START;   // die allererste Zeile gehört noch zum Auftakt
  useEffect(() => {
    if (!los || wenigBewegung() || zeileRuht(stand)) return;
    const t = setTimeout(() => setStand(naechsteZeile), auftakt ? ERSTE_ZEILE_MS : ZEILE_MS);
    return () => clearTimeout(t);
  }, [los, stand, auftakt]);

  // Mit jeder Zeile hüpft das passende Ding; beim Auftakt erst, wenn alles an seinem Platz ist.
  const zeile = ZEILEN[stand.i];
  useEffect(() => {
    if (!los) return;
    const t = setTimeout(() => setAktiv(zeile.ding), auftakt ? ERSTER_HUEPFER_MS : 60);
    return () => clearTimeout(t);
  }, [los, zeile, auftakt]);

  // Antippen: Das Ding hüpft, und wenn es eine Zeile dazu gibt, steht sie da.
  const antippen = (ding: Ding) => {
    setAktiv(null);
    requestAnimationFrame(() => setAktiv(ding));
    setStand((s) => zeileZu(s, ding));
  };
  const bildFehlt = (id: string) => setFehlt((f) => (f[id] ? f : { ...f, [id]: true }));
  const herz = buehne?.herz || null;

  return (
    <div className="wl-start">
      <div ref={wurzelRef} className={`wl-karte${los ? ' wl-los' : ''}${fertigBild ? ' wl-fertig' : ''}${zeileRuht(stand) ? ' wl-ruhe' : ''}`} style={{ '--logo-weg': `${mass ? mass.logo : 0}px` } as CSSProperties}>
        <div ref={logoRef} className="wl-logo"><img src="/logo.png" alt="Wunschlos Pflege" width={842} height={212} /></div>

        <div ref={buehneRef} className="wl-buehne" aria-hidden="true">
          {buehne && herz && (
            <>
              <span className="wl-herz" style={{ left: herz.x, top: herz.y, '--g': `${herz.g}px` } as CSSProperties}>
                <span className="wl-ring" />
                <span className="wl-mensch"><svg viewBox={HERZ_RAHMEN}><path d={HERZ_MENSCH} /></svg></span>
              </span>
              {buehne.dinge.map((p, i) => (fehlt[p.id] ? null : (
                <Schwebend key={p.id} platz={p} herz={herz} nr={i} vorn={aktiv === p.id} antippen={() => antippen(p.id as Ding)}>
                  <img src={BILD[p.id as Ding]} alt="" draggable={false} onError={() => bildFehlt(p.id)} />
                </Schwebend>
              )))}
              {buehne.blasen.map((p, i) => (
                <Schwebend key={p.id} platz={p} herz={herz} nr={i + 3} blase>
                  <Blase text={`${begruessung}!`} />
                </Schwebend>
              ))}
              <span className="wl-herz" style={{ left: herz.x, top: herz.y, '--g': `${herz.g}px` } as CSSProperties}>
                <span className="wl-hand"><svg viewBox={HERZ_RAHMEN}><path d={HERZ_HAND} /></svg></span>
              </span>
            </>
          )}
        </div>

        <h1 className="wl-satz" aria-label="Rundum umsorgt in Ihrem Zuhause">
          <span aria-hidden="true">
            <span className="wl-wort" style={{ '--w': 0 } as CSSProperties}>Rundum</span><br />
            <s className="wl-wort" style={{ '--w': 1 } as CSSProperties}>versorgt</s>{' '}<span className="wl-wort" style={{ '--w': 2 } as CSSProperties}>umsorgt</span><br />
            <span className={`wl-zeile${auftakt ? '' : ' wl-zeile-neu'}`}>{zeile.text.split(' ').map((w, i) => <span key={`${stand.i}-${stand.n}-${i}`} className="wl-wort" style={{ '--w': (auftakt ? 4 : 0) + i } as CSSProperties}>{w}{' '}</span>)}</span>
          </span>
        </h1>

        <div ref={deckeRef} className="wl-decke">
          {!fehlt.decke && <img className="wl-decke-bild" src={decke} alt="" onError={() => bildFehlt('decke')} />}
          <StartHaende />
          <p className="wl-etikett">Wer möchte sich anmelden?</p>
          <button type="button" className="wl-knopf wl-knopf-klient" onClick={onKlient}><User size={22} aria-hidden="true" /> Ich bin Klient</button>
          <button type="button" className="wl-knopf wl-knopf-ma" onClick={onMitarbeiter}><FileCheck size={20} aria-hidden="true" /> Ich bin Mitarbeiter</button>
        </div>
      </div>
    </div>
  );
}
