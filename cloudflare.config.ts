import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig({
  worker: {
    name: "uw-portal-tracker",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./cloudflare/worker.ts",
    domains: ["dawgportal.com", "www.dawgportal.com"],
    workersDev: true,
    triggers: [triggers.scheduled({ schedule: "30 * * * *" })],
    observability: {
      enabled: true,
      logs: { enabled: true, invocationLogs: true },
      traces: { enabled: true },
    },
    env: {
      DB: bindings.d1({ id: "30a4c313-3282-4de6-9e86-cc6263046e40", name: "uw-portal-tracker-2027" }),
    },
  },
});
