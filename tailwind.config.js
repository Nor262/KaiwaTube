/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['var(--font-sans)'],
        sans: ['var(--font-sans)'],
        jp: ['var(--font-jp)'],
        mono: ['var(--font-mono)'],
      },
    },
  },
  plugins: [],
};
