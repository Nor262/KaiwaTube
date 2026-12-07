/** @type {import('tailwindcss').Config} */
export default {
  content: ['./src/**/*.{js,ts,jsx,tsx,html}'],
  theme: {
    extend: {
      colors: {
        netflix: {
          bg: '#141414',
          surface: '#181818',
          card: '#202020',
          border: '#2f2f2f',
          red: '#e50914',
          redHover: '#f40612',
          gold: '#f7c873',
        },
      },
    },
  },
  plugins: [],
};
