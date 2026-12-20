export const SOURCE_TIERS = ["official", "player", "beat", "media", "baseline"] as const;
export type SourceTier = (typeof SOURCE_TIERS)[number];

export const CERTAINTIES = ["confirmed", "reported"] as const;
export type Certainty = (typeof CERTAINTIES)[number];

export const VERIFICATION_SOURCES = ["editor", "auto", "baseline"] as const;
export type VerificationSource = (typeof VERIFICATION_SOURCES)[number];

export type SourceCitation = {
  url: string;
  label?: string;
  handle?: string;
  outlet?: string;
  tier?: SourceTier;
  postedAt?: string;
  excerpt?: string;
};

export type EvidenceMeta = {
  sourceTier: SourceTier | null;
  sourceLabel: string | null;
  certainty: Certainty;
  verifiedBy: VerificationSource;
  reportedAt: string | null;
  citations: SourceCitation[];
};

export type MonitoredAccount = {
  handle: string;
  displayName: string;
  outlet: string;
  outletLabel: string;
  tier: Exclude<SourceTier, "baseline" | "player">;
  bucket: "uw_quorum";
  countsForQuorum: boolean;
};

export const MONITORED_ACCOUNTS: readonly MonitoredAccount[] = [
  {
    handle: "uw_football",
    displayName: "@UW_Football",
    outlet: "uw_athletics",
    outletLabel: "UW Football",
    tier: "official",
    bucket: "uw_quorum",
    countsForQuorum: true,
  },
  {
    handle: "christiancaple",
    displayName: "@ChristianCaple",
    outlet: "on_montlake",
    outletLabel: "On Montlake",
    tier: "beat",
    bucket: "uw_quorum",
    countsForQuorum: true,
  },
  {
    handle: "lockedonhuskies",
    displayName: "@LockedOnHuskies",
    outlet: "locked_on_huskies",
    outletLabel: "Locked On Huskies",
    tier: "beat",
    bucket: "uw_quorum",
    countsForQuorum: true,
  },
  {
    handle: "dubduphuskies",
    displayName: "@dubduphuskies",
    outlet: "dubd_up",
    outletLabel: "Dub'd Up Huskies",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
  },
  {
    handle: "anyamashita",
    displayName: "@ANYamashita",
    outlet: "seattle_times",
    outletLabel: "Seattle Times",
    tier: "beat",
    bucket: "uw_quorum",
    countsForQuorum: true,
  },
  {
    handle: "hayesfawcett3",
    displayName: "@Hayesfawcett3",
    outlet: "hayes_fawcett",
    outletLabel: "Hayes Fawcett",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
  },
] as const;

export const ACCOUNT_BY_HANDLE = new Map<string, MonitoredAccount>(
  MONITORED_ACCOUNTS.map((account) => [account.handle.toLowerCase(), account]),
);

export const OUTLET_LABELS = new Map<string, string>(
  MONITORED_ACCOUNTS.map((account) => [account.outlet, account.outletLabel]),
);

export function isSourceTier(value: unknown): value is SourceTier {
  return typeof value === "string" && (SOURCE_TIERS as readonly string[]).includes(value);
}

export function isCertainty(value: unknown): value is Certainty {
  return typeof value === "string" && (CERTAINTIES as readonly string[]).includes(value);
}

export function isVerificationSource(value: unknown): value is VerificationSource {
  return typeof value === "string" && (VERIFICATION_SOURCES as readonly string[]).includes(value);
}

export function normalizeHandle(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^@+/, "").toLowerCase();
  if (!/^[a-z0-9_]{1,30}$/.test(cleaned)) return null;
  return cleaned;
}

export type ParsedXStatusUrl = {
  handle: string;
  tweetId: string;
  normalizedUrl: string;
};

export function parseXStatusUrl(rawUrl: string): ParsedXStatusUrl | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || !URL.canParse(trimmed)) return null;
  const url = new URL(trimmed);
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^(www|mobile)\./, "");
  if (host !== "x.com" && host !== "twitter.com") return null;
  const match = /^\/([A-Za-z0-9_]{1,30})\/status\/(\d+)(?:\/.*)?$/.exec(url.pathname);
  if (!match) return null;
  const handle = match[1].toLowerCase();
  const tweetId = match[2];
  return {
    handle,
    tweetId,
    normalizedUrl: `https://x.com/${handle}/status/${tweetId}`,
  };
}

export function validateHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || !URL.canParse(trimmed)) return null;
  const url = new URL(trimmed);
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return url.href;
}

export function inferSourceFromUrl(rawUrl: string): {
  tier: SourceTier;
  label: string;
  handle?: string;
  outlet?: string;
} {
  const parsedX = parseXStatusUrl(rawUrl);
  if (parsedX) {
    const known = ACCOUNT_BY_HANDLE.get(parsedX.handle);
    if (known) {
      return {
        tier: known.tier,
        label: known.tier === "official" ? known.displayName : `${known.displayName} (${known.outletLabel})`,
        handle: known.handle,
        outlet: known.outlet,
      };
    }
    if (parsedX.handle === "softykjr") {
      return { tier: "beat", label: "@Softykjr (KJR)", handle: "softykjr", outlet: "kjr" };
    }
    return { tier: "beat", label: `@${parsedX.handle} (X)`, handle: parsedX.handle };
  }
  const safe = validateHttpsUrl(rawUrl);
  if (!safe) return { tier: "baseline", label: "Source" };
  const host = new URL(safe).hostname.toLowerCase().replace(/^www\./, "");
  if (host === "gohuskies.com" || host.endsWith(".gohuskies.com")) {
    return { tier: "official", label: "GoHuskies", outlet: "uw_athletics" };
  }
  if (host === "onmontlake.com" || host.endsWith(".onmontlake.com")) {
    return { tier: "beat", label: "On Montlake", outlet: "on_montlake" };
  }
  if (host === "seattletimes.com" || host.endsWith(".seattletimes.com")) {
    return { tier: "beat", label: "Seattle Times", outlet: "seattle_times" };
  }
  if (host === "si.com" || host.endsWith(".si.com")) {
    return { tier: "beat", label: "Sports Illustrated", outlet: "si" };
  }
  if (host === "on3.com" || host.endsWith(".on3.com")) {
    return { tier: "beat", label: "On3", outlet: "on3" };
  }
  if (host === "247sports.com" || host.endsWith(".247sports.com")) {
    return { tier: "beat", label: "247Sports", outlet: "247sports" };
  }
  if (host === "espn.com" || host.endsWith(".espn.com")) {
    return { tier: "beat", label: "ESPN", outlet: "espn" };
  }
  return { tier: "media", label: host };
}

export function normalizeCitations(raw: unknown, fallbackUrl?: string | null): SourceCitation[] {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = [];
    }
  }
  const items: SourceCitation[] = [];
  const seen = new Set<string>();
  if (Array.isArray(parsed)) {
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const obj = entry as Record<string, unknown>;
      const url = validateHttpsUrl(obj.url);
      if (!url || seen.has(url)) continue;
      seen.add(url);
      const inferred = inferSourceFromUrl(url);
      const handle = normalizeHandle(typeof obj.handle === "string" ? obj.handle : inferred.handle);
      const citation: SourceCitation = {
        url,
        label: typeof obj.label === "string" && obj.label.trim() ? obj.label.trim().slice(0, 120) : inferred.label,
        ...(handle ? { handle } : {}),
        ...(typeof obj.outlet === "string" && obj.outlet.trim()
          ? { outlet: obj.outlet.trim().slice(0, 60) }
          : inferred.outlet
            ? { outlet: inferred.outlet }
            : {}),
        tier: isSourceTier(obj.tier) ? obj.tier : inferred.tier,
      };
      if (typeof obj.postedAt === "string" && Number.isFinite(Date.parse(obj.postedAt))) {
        citation.postedAt = new Date(obj.postedAt).toISOString();
      }
      if (typeof obj.excerpt === "string" && obj.excerpt.trim()) {
        citation.excerpt = obj.excerpt.trim().slice(0, 400);
      }
      items.push(citation);
    }
  }
  if (!items.length && fallbackUrl) {
    const safe = validateHttpsUrl(fallbackUrl);
    if (safe) {
      const inferred = inferSourceFromUrl(safe);
      items.push({
        url: safe,
        label: inferred.label,
        ...(inferred.handle ? { handle: inferred.handle } : {}),
        ...(inferred.outlet ? { outlet: inferred.outlet } : {}),
        tier: inferred.tier,
      });
    }
  }
  return items;
}
