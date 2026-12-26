import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        qnavy: "#060b14", qgraphite: "#0b1220", qaccent: "#22d3ee",
        qbuy: "#16c784", qsell: "#ea3943", qwarn: "#f0b90b",
      },
      backdropBlur: { xs: "2px" },
    },
  },
  plugins: [],
};
export default config;
