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
        // Em variáveis (ver index.css) para o fundo branco poder inverter as letras.
        white: "rgb(var(--ink) / <alpha-value>)",
        zinc: Object.fromEntries([300, 400, 500, 600, 700, 800, 900].map((n) => [n, `rgb(var(--z${n}) / <alpha-value>)`])),
        red: { 300: "rgb(var(--bad) / <alpha-value>)", 400: "rgb(var(--bad) / <alpha-value>)" },
        blue: { 300: "rgb(var(--accent-soft) / <alpha-value>)", 400: "rgb(var(--accent-soft) / <alpha-value>)", 500: "rgb(var(--accent) / <alpha-value>)" },
        yellow: { 300: "rgb(var(--z300) / <alpha-value>)", 500: "#8a8178" },
        green: { 300: "rgb(var(--ok) / <alpha-value>)", 400: "rgb(var(--ok) / <alpha-value>)", 500: "#7f9166" },
        emerald: { 400: "rgb(var(--ok) / <alpha-value>)" },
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