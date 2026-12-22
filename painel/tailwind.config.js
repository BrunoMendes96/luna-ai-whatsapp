/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      // A cor de destaque muda com a empresa (ver index.css).
      colors: {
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