/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#fff4ed',
          100: '#ffe5d3',
          400: '#ff7a36',
          500: '#fc5215',
          600: '#e03e09',
        },
        surface: {
          950: '#0b0d12',
          900: '#12151d',
          800: '#1a1f2b',
          700: '#252b3b',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
