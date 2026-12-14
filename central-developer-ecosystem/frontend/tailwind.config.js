/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        gbs: {
          maroon: '#5A0C16',
          crimson: '#7A1220',
          dark: '#3D070E',
          gold: '#C9972E',
          goldBright: '#E5B84B',
          ivory: '#F8F6F1',
          sand: '#EFEAE0',
          ink: '#1C1513',
          muted: '#4A3E3A'
        }
      },
      fontFamily: {
        display: ['"Times New Roman"', 'Georgia', 'serif'],
        body: ['"Palatino Linotype"', '"Book Antiqua"', 'Palatino', 'serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace']
      }
    }
  },
  plugins: []
};
