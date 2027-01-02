import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "VITE_");
  const gaMeasurementId = (process.env.VITE_GA_MEASUREMENT_ID ?? env.VITE_GA_MEASUREMENT_ID ?? "").trim();

  return {
    plugins: [cloudflare()],
    define: {
      __GA_MEASUREMENT_ID__: JSON.stringify(gaMeasurementId),
    },
    resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  };
});
