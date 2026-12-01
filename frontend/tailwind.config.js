/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { ink: "#0a1020", panel: "#111a2e", line: "#1f2b45" },
      fontFamily: { sans: ["Segoe UI", "system-ui", "-apple-system", "Roboto", "sans-serif"] },
    },
  },
  plugins: [],
};
