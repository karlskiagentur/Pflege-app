/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // Die Klienten-App erscheint nach der Ladekarte sanft statt mit einem Schnitt (App.tsx, src/laden.ts). Nur die
      // Deckkraft und nur der Anfang: Läuft die Bewegung nicht, ist die App einfach sofort da.
      keyframes: { einblenden: { from: { opacity: '0' } } },
      animation: { einblenden: 'einblenden 0.3s ease-out' },
    },
  },
  plugins: [],
}