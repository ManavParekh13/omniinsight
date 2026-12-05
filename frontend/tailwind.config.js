/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#EDEDE6",
        ink: "#1B2B2B",
        indigo: "#3454D1",
        gold: "#B08D57",
        brick: "#C6453B",
      },
      fontFamily: {
        display: ["'Source Serif 4'", "serif"],
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["'IBM Plex Mono'", "monospace"],
      },
    },
  },
  plugins: [],
};
