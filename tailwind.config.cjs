/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./index.html", "./src/**/*.{ts,tsx,js}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Be Vietnam Pro"', 'Inter', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Fira Code"', 'Consolas', 'Monaco', 'monospace'],
      },
      colors: {
        factory: {
          bg: '#0B1220',
          panel: '#162236',
          border: '#2A3A52',
          app: '#EEF2F7',
        },
        zone: {
          1: '#38BDF8',
          2: '#F59E0B',
          3: '#FB7185',
          4: '#818CF8',
          5: '#64748B',
        },
      },
    },
  },
  plugins: [],
};
