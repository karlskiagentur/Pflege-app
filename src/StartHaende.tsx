// Das Bild auf der Wolldecke der Startseite (src/Startseite.tsx): Zwei Hände finden zueinander, darüber klopft ein Herz –
// dieselbe Idee wie im Logo, wo Hand und Mensch zusammen das Herz bilden (Auswahl Karl, 27.12.2026).
// Aufbau aus drei Ebenen: die linke Hand, davor die rechte, und ganz vorn Daumen und Fingerkuppen der linken. So greifen
// die Hände wirklich ineinander. Jede Ebene füllt den ganzen Rahmen; dadurch drehen und bewegen sich die beiden Teile der
// linken Hand immer genau gleich. Links und rechts ragen die Arme über den Bildrand hinaus.
// Reine Zierde (aria-hidden). Lädt eine Ebene nicht, fehlt das ganze Bild still; Satz und Knöpfe bleiben unberührt.
import { useState, type CSSProperties } from 'react';
import links from './assets/start/haende-links.webp?url';
import rechts from './assets/start/haende-rechts.webp?url';
import finger from './assets/start/haende-finger.webp?url';

// Lage der Bilder im Rahmen, in Prozent (die Bilder sind auf ihren Inhalt zugeschnitten)
const EBENEN: readonly { seite: string; bild: string; lage: CSSProperties }[] = [
  { seite: 'wl-h-links', bild: links, lage: { left: '-6.19%', top: '-25.38%', width: '69.82%' } },
  { seite: 'wl-h-rechts', bild: rechts, lage: { left: '34.35%', top: '-25.38%', width: '71.51%' } },
  { seite: 'wl-h-links', bild: finger, lage: { left: '42.23%', top: '26.92%', width: '16.89%' } },
];
const HERZ = 'M16 28C7 20 1 14.5 1 8.5 1 4.3 4.3 1 8.4 1c3 0 5.9 1.7 7.6 4.6C17.7 2.7 20.6 1 23.6 1 27.7 1 31 4.3 31 8.5 31 14.5 25 20 16 28Z';

export default function StartHaende() {
  const [fehlt, setFehlt] = useState(false);
  if (fehlt) return null;
  return (
    <div className="wl-haende" aria-hidden="true">
      <span className="wl-h-schatten" />
      {EBENEN.map((e) => (
        <span key={e.bild} className={`wl-h-ebene ${e.seite}`}><span className="wl-h-innen"><img src={e.bild} alt="" style={e.lage} draggable={false} onError={() => setFehlt(true)} /></span></span>
      ))}
      <span className="wl-h-herz"><svg viewBox="0 0 32 29"><path d={HERZ} /></svg></span>
    </div>
  );
}
