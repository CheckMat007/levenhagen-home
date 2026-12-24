import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        ios: {
          background: "#F2F2F7",
          blue: "#007AFF",
          green: "#34C759",
          orange: "#FF9500",
          red: "#FF3B30",
        },
      },
      boxShadow: {
        card: "0 2px 12px rgba(28, 28, 30, 0.06)",
      },
    },
  },
  plugins: [],
};

export default config;
