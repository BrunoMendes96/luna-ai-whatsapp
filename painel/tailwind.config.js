/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // A cor de destaque muda com a empresa (ver index.css).
      // Tons quentes e neutros: o azul e o amarelo passam a castanho e areia.
      colors: {
        zinc: { 300: "#d6cec5", 400: "#b3a99e", 500: "#8a8178", 600: "#6b635b", 700: "#453d36", 800: "#342e28", 900: "#26211c" },
        blue: { 300: "rgb(var(--accent-soft) / <alpha-value>)", 400: "rgb(var(--accent-soft) / <alpha-value>)", 500: "rgb(var(--accent) / <alpha-value>)" },
        yellow: { 300: "#d6cec5", 500: "#8a8178" },
        green: { 300: "#b9c6a5", 400: "#a3b38a", 500: "#7f9166" },
        emerald: { 400: "#a3b38a" },
        purple: {
          300: "rgb(var(--accent-soft) / <alpha-value>)",
          400: "rgb(var(--accent-soft) / <alpha-value>)",
          500: "rgb(var(--accent) / <alpha-value>)"
        }
      }
    },
  },
  plugins: [],
}