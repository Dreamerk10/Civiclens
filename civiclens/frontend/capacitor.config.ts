import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "app.civiclens.mobile",
  appName: "CivicLens",
  webDir: "dist",
  backgroundColor: "#0b1110",
  server: {
    // The WebView is served over https://localhost; the API URL comes from VITE_API_URL at build time.
    androidScheme: "https",
    // Needed while the demo backend is plain http on your LAN. Remove once the API has TLS.
    cleartext: true,
  },
  plugins: {
    StatusBar: { style: "DEFAULT", overlaysWebView: false },
  },
};

export default config;
