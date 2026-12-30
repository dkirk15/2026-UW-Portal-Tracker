import seedData from "../data/portal-targets-seed.json";
import type { TargetsPayload } from "./targets";

export function buildSeedTargetsPayload(env: Record<string, unknown> = {}): TargetsPayload {
  const envAttr = typeof env.TARGETS_ATTRIBUTION === "string" && env.TARGETS_ATTRIBUTION.trim()
    ? env.TARGETS_ATTRIBUTION.trim()
    : null;
  const typed = seedData as TargetsPayload;
  return {
    source: "seed",
    attribution: envAttr ?? typed.attribution ?? null,
    syncedAt: typed.syncedAt ?? null,
    boards: typed.boards,
  };
}
