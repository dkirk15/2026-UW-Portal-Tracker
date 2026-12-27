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
  requiresUwFilter: boolean;
  singleSourceReported: boolean;
};

export const MONITORED_ACCOUNTS: readonly MonitoredAccount[] = [
  // UW-specific accounts (5 — no national filter needed)
  {
    handle: "uw_football",
    displayName: "@UW_Football",
    outlet: "uw_athletics",
    outletLabel: "UW Football",
    tier: "official",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: false,
    singleSourceReported: true,
  },
  {
    handle: "christiancaple",
    displayName: "@ChristianCaple",
    outlet: "on_montlake",
    outletLabel: "On Montlake",
    tier: "beat",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: false,
    singleSourceReported: true,
  },
  {
    handle: "anyamashita",
    displayName: "@ANYamashita",
    outlet: "seattle_times",
    outletLabel: "Seattle Times",
    tier: "beat",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: false,
    singleSourceReported: true,
  },
  {
    handle: "uwfannation",
    displayName: "@UWFanNation",
    outlet: "si_huskies",
    outletLabel: "Washington Huskies on SI",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: false,
    singleSourceReported: false,
  },
  {
    handle: "uwhuskieswire",
    displayName: "@UWHuskiesWire",
    outlet: "uw_huskies_wire",
    outletLabel: "UW Huskies Wire",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: false,
    singleSourceReported: false,
  },
  // National & regional accounts (11 — strict UW-only filter required; grouped by parent network)
  {
    handle: "transferportal",
    displayName: "@TransferPortal",
    outlet: "on3",
    outletLabel: "On3 Transfer Portal",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: true,
    singleSourceReported: true,
  },
  {
    handle: "petenakos",
    displayName: "@PeteNakos",
    outlet: "on3",
    outletLabel: "On3",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: true,
    singleSourceReported: true,
  },
  {
    handle: "walexander",
    displayName: "@walexander",
    outlet: "on3",
    outletLabel: "On3",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: true,
    singleSourceReported: true,
  },
  {
    handle: "hayesfawcett3",
    displayName: "@Hayesfawcett3",
    outlet: "on3",
    outletLabel: "On3 / Hayes Fawcett",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: true,
    singleSourceReported: true,
  },
  {
    handle: "brandonhuffman",
    displayName: "@BrandonHuffman",
    outlet: "on3",
    outletLabel: "Rivals / On3",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: true,
    singleSourceReported: true,
  },
  {
    handle: "247sportsportal",
    displayName: "@247SportsPortal",
    outlet: "247_cbs",
    outletLabel: "247Sports",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: true,
    singleSourceReported: true,
  },
  {
    handle: "mzenitz",
    displayName: "@mzenitz",
    outlet: "247_cbs",
    outletLabel: "CBS Sports / 247Sports",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: true,
    singleSourceReported: true,
  },
  {
    handle: "chris_hummer",
    displayName: "@chris_hummer",
    outlet: "247_cbs",
    outletLabel: "247Sports / CBS Sports",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: true,
    singleSourceReported: true,
  },
  {
    handle: "cfbralb",
    displayName: "@CfbRalb",
    outlet: "247_cbs",
    outletLabel: "247Sports / CBS Sports",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: true,
    singleSourceReported: true,
  },
  {
    handle: "max_olson",
    displayName: "@max_olson",
    outlet: "espn",
    outletLabel: "ESPN",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: true,
    singleSourceReported: true,
  },
  {
    handle: "petethamel",
    displayName: "@PeteThamel",
    outlet: "espn",
    outletLabel: "ESPN",
    tier: "media",
    bucket: "uw_quorum",
    countsForQuorum: true,
    requiresUwFilter: true,
    singleSourceReported: true,
  },
] as const;

export const ACCOUNT_BY_HANDLE = new Map<string, MonitoredAccount>(
  MONITORED_ACCOUNTS.map((account) => [account.handle.toLowerCase(), account]),
);

const CANONICAL_OUTLET_LABELS: ReadonlyArray<readonly [string, string]> = [
  ["uw_athletics", "UW Football"],
  ["on_montlake", "On Montlake"],
  ["seattle_times", "Seattle Times"],
  ["si_huskies", "Washington Huskies on SI"],
  ["uw_huskies_wire", "UW Huskies Wire"],
  ["on3", "On3"],
  ["247_cbs", "247Sports / CBS Sports"],
  ["espn", "ESPN"],
];

export const OUTLET_LABELS = new Map<string, string>(CANONICAL_OUTLET_LABELS);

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
    return { tier: "media", label: "Washington Huskies on SI", outlet: "si_huskies" };
  }
  if (host === "huskieswire.usatoday.com" || host.endsWith(".huskieswire.usatoday.com")) {
    return { tier: "media", label: "UW Huskies Wire", outlet: "uw_huskies_wire" };
  }
  if (
    host === "on3.com" ||
    host.endsWith(".on3.com") ||
    host === "rivals.com" ||
    host.endsWith(".rivals.com")
  ) {
    return { tier: "beat", label: "On3", outlet: "on3" };
  }
  if (
    host === "247sports.com" ||
    host.endsWith(".247sports.com") ||
    host === "cbssports.com" ||
    host.endsWith(".cbssports.com")
  ) {
    return { tier: "beat", label: "247Sports / CBS Sports", outlet: "247_cbs" };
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
