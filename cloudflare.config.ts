import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "uw-portal-tracker",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./cloudflare/worker.ts",
    domains: ["dawgportal.com", "www.dawgportal.com"],
    workersDev: true,
    env: {
      DB: bindings.d1({ id: "30a4c313-3282-4de6-9e86-cc6263046e40", name: "uw-portal-tracker-2027" }),
    },
  },
});
