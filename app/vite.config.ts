import { defineConfig } from "vite";

// The rules come from ../server and the website's styles from ../site. Relative addresses, because the app has no server.
export default defineConfig({ base: "./", server: { fs: { allow: [".."] } } });
