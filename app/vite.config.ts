import { defineConfig } from "vite";

// The rules come from ../server and the website's styles from ../site. Relative addresses, because the app has no server.
export default defineConfig({ base: "./", assetsInclude: ["**/*.bytes"], worker: { format: "es" }, build: { target: "es2022" }, server: { fs: { allow: [".."] } } });
