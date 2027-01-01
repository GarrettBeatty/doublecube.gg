import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "codes.beatty.doublecube.trial",
  appName: "DoubleCube Trial",
  webDir: "dist",
  ios: { contentInset: "never", backgroundColor: "#283362" },
  android: { backgroundColor: "#283362" },
  // Light text, for a dark page
  plugins: { SystemBars: { style: "DARK" } },
};

export default config;
