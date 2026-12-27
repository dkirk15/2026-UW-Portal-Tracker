import { POSITIONS } from "./portal";
import {
  isEchoStance,
  isMoveType,
  looksNonTransfer,
  matchRosterPlayer,
  MOVE_TYPES,
  normalizeAmplifiers,
  normalizeName,
  type EchoStance,
  type NormalizedReport,
} from "./quorum";
import {
  ACCOUNT_BY_HANDLE,
  isCertainty,
  MONITORED_ACCOUNTS,
  normalizeHandle,
  parseXStatusUrl,
  type MonitoredAccount,
} from "./sources";
import { SQUAD, SQUAD_BY_ID } from "./squad";

export type PollOptions = {
  apiKey: string;
  model?: string;
  fromDate: string;
  toDate?: string;
  maxTurns?: number;
  fetchImpl?: typeof fetch;
};

export type DroppedReportSample = {
  handle: string | null;
  url: string;
  rawPlayerName: string;
  reason: string;
};

export type ValidateReportsOptions = {
  requireAmplifierProofUrls?: boolean;
};

export type PollResult = {
  reports: NormalizedReport[];
  modelUsed: string;
  rawOutputText: string;
  droppedCount: number;
  droppedSamples: DroppedReportSample[];
  postsFetched: number;
  batchErrors?: string[];
};

const MAX_FALLBACK_HANDLES = 10;
const MAX_DROPPED_SAMPLES = 10;

const REPORT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["reports"],
  properties: {
    reports: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "url",
          "handle",
          "postedAt",
          "verbatimText",
          "imageText",
          "isCitationEcho",
          "citedHandle",
          "amplifiedByHandles",
          "amplifyingUrls",
          "echoStance",
          "moveType",
          "certainty",
          "playerId",
          "rawPlayerName",
          "previousSchool",
          "position",
          "reasoning",
        ],
        properties: {
          url: { type: "string" },
          handle: { type: "string" },
          postedAt: { type: "string" },
          verbatimText: { type: "string" },
          imageText: { type: ["string", "null"] },
          isCitationEcho: { type: "boolean" },
          citedHandle: { type: ["string", "null"] },
          amplifiedByHandles: { type: "array", items: { type: "string" } },
          amplifyingUrls: { type: "array", items: { type: "string" } },
          echoStance: { type: "string", enum: ["endorse", "neutral", "skeptical"] },
          moveType: { type: "string", enum: [...MOVE_TYPES] },
          certainty: { type: "string", enum: ["confirmed", "reported"] },
          playerId: { type: ["string", "null"] },
          rawPlayerName: { type: "string" },
          previousSchool: { type: ["string", "null"] },
          position: { type: ["string", "null"], enum: [...POSITIONS, null] },
          reasoning: { type: "string" },
        },
      },
    },
  },
} as const;

function buildRosterContext(): string {
  return SQUAD.map((player) => {
    const alias = player.chartName && player.chartName !== player.name ? ` (aka ${player.chartName})` : "";
    const num = player.number ? ` #${player.number}` : "";
    return `${player.id} | ${player.name}${alias} | ${player.position}${num}`;
  }).join("\n");
}

function extractOutputText(payload: Record<string, unknown>): string {
  if (typeof payload.output_text === "string" && payload.output_text.trim()) {
    return payload.output_text;
  }
  const output = payload.output;
  if (!Array.isArray(output)) return "";
  const chunks: string[] = [];
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    const content = (item as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!part || typeof part !== "object") continue;
      const typed = part as { type?: unknown; text?: unknown };
      if ((typed.type === "output_text" || typed.type === "text") && typeof typed.text === "string") {
        chunks.push(typed.text);
      }
    }
  }
  return chunks.join("\n").trim();
}

function extractPostsFetched(payload: Record<string, unknown>): number {
  const usage = payload.usage;
  if (!usage || typeof usage !== "object") return 0;
  const details = (usage as { server_side_tool_usage_details?: unknown }).server_side_tool_usage_details;
  if (!details || typeof details !== "object") return 0;
  const fetched = (details as { x_posts_fetched?: unknown }).x_posts_fetched;
  return typeof fetched === "number" && Number.isFinite(fetched) && fetched >= 0 ? Math.floor(fetched) : 0;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 10) : fallback;
}

// Context-aware UW matching:
// - Never use "dawgs" (hits Georgia/Mississippi State Bulldogs).
// - Disambiguate "uw" away from UW-Madison / UW Badgers / UW Cowboys / UW-Green Bay.
// - Never blanket-ban Georgia/Wisconsin/UConn so transfers *from* those schools to Washington pass.
const UNAMBIGUOUS_UW_RE =
  /\b(?:washington(?!\s+(?:state|st|commanders|nationals|wizards|capitals|mystics|spirit|dc|d\.c\.)\b)|uw_football|montlake|gohuskies)\b/i;
const NON_UW_HUSKIES_RE = /\b(?:uconn|connecticut|northern illinois|niu|uwgb|uw[- ]green bay)\b/i;
const UW_TEAM =
  /\b(?:washington(?!\s+(?:state|st|commanders|nationals|wizards|capitals|mystics|spirit|dc|d\.c\.)\b)|uw_football|uw(?!\s*(?:[-–]\s*(?:madison|milwaukee|green bay|oshkosh|eau claire|whitewater|la crosse|stout|stevens point|parkside|river falls|platteville|superior)|badgers?|cowboys?|pokes|phoenix|panthers?|warhawks?|titans?|gb|wgb)\b)|huskies|montlake|gohuskies)\b/i;
const TRANSFER_MOVE =
  /\b(?:commit(?:s|ted|ment)?\s+(?:to|with)|sign(?:s|ed)?\s+(?:with|for|to)|enroll(?:s|ed)?\s+at|transfer(?:s|ring|red)?\s+to|joining|joins|chose|chooses|picks|headed\s+to|heading\s+to|pledg(?:es|ed)\s+to|play\s+for)\s+(?:the\s+)?(?:university of\s+)?[@#]?/i;
const UW_DESTINATION = new RegExp(TRANSFER_MOVE.source + UW_TEAM.source, "i");
const UW_ARROW_DESTINATION = new RegExp(
  String.raw`(?:->|→)\s*(?:the\s+)?(?:university of\s+)?[@#]?` + UW_TEAM.source,
  "i",
);
const UW_TEAM_FIRST = new RegExp(
  UW_TEAM.source +
    String.raw`\s+(?:has\s+|have\s+|officially\s+)?(?:land(?:s|ed)|add(?:s|ed)|sign(?:s|ed)|pick(?:s|ed)\s+up|secur(?:es|ed)|welcom(?:es|ed))\b`,
  "i",
);
const EXPLICIT_TRANSFER_WORD_RE = /\b(?:transfer(?:s|ring|red)?|portal)\b/i;
const FORMER_HS_DESC_RE =
  /^former\s+(?:consensus\s+|unanimous\s+|rated\s+|ranked\s+)?(?:[1-5][- ]star|one|two|three|four|five|prep|high school|hs|standout|all[- ]american|recruit|prospect|commit|blue[- ]chip|top[- ]\d+|no\.\s*\d+|#\d+|202\d|freshman|sophomore|junior|senior|qb|rb|wr|te|ol|ot|og|oc|dl|dt|de|edge|lb|ilb|olb|cb|s|ss|fs|db|ath|k|p|ls|pk|st|player|star)\b/i;

function hasIncomingTransferIndicator(combined: string, previousSchool?: string | null): boolean {
  if (EXPLICIT_TRANSFER_WORD_RE.test(combined)) return true;
  if (!/\bformer\b/i.test(combined)) return false;
  if (previousSchool) {
    const normSchool = normalizeName(previousSchool);
    if (normSchool && (" " + normalizeName(combined) + " ").includes(" " + normSchool + " ")) {
      return true;
    }
  }
  const matches = combined.match(/\bformer\s+[^\s,.;:!?]+(?:\s+[^\s,.;:!?]+)?/gi) ?? [];
  return matches.some((phrase) => !FORMER_HS_DESC_RE.test(phrase));
}

function playerNameMatchesText(combinedText: string, rawName: string, playerId: string | null): boolean {
  const haystack = " " + normalizeName(combinedText) + " ";
  const candidates = [rawName];
  if (playerId) {
    const player = SQUAD_BY_ID.get(playerId);
    if (player) {
      candidates.push(player.name);
      if (player.chartName) candidates.push(player.chartName);
    }
  }
  return candidates.some((candidate) => {
    const norm = normalizeName(candidate);
    return Boolean(norm && haystack.includes(" " + norm + " "));
  });
}

export function isHuskiesReport(
  text: string,
  imageText: string | null | undefined,
  name: string,
  playerId: string | null,
  incoming: boolean,
  previousSchool?: string | null,
): boolean {
  const combined = [text, imageText ?? ""].filter(Boolean).join("\n").trim();
  if (!combined) return false;
  if (!playerNameMatchesText(combined, name, playerId)) return false;
  if (NON_UW_HUSKIES_RE.test(combined) && !UNAMBIGUOUS_UW_RE.test(combined)) return false;
  if (!incoming) {
    return Boolean(playerId && matchRosterPlayer(name) === playerId && UW_TEAM.test(combined));
  }
  if (!hasIncomingTransferIndicator(combined, previousSchool)) return false;
  if (looksNonTransfer({ rawPlayerName: name, verbatimText: combined })) return false;
  // Require explicit UW destination phrasing; guard against "Washington transfer X commits to Oregon"
  // and "UW-Madison" / "UW Badgers" destinations.
  return UW_DESTINATION.test(combined) || UW_ARROW_DESTINATION.test(combined) || UW_TEAM_FIRST.test(combined);
}

function parseAmplifyingUrls(raw: unknown): { urls: string[]; handles: string[] } {
  if (!Array.isArray(raw)) return { urls: [], handles: [] };
  const urls: string[] = [];
  const handles: string[] = [];
  const seenUrls = new Set<string>();
  const seenHandles = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const parsed = parseXStatusUrl(item);
    if (!parsed) continue;
    const account = ACCOUNT_BY_HANDLE.get(parsed.handle);
    if (!account || !account.countsForQuorum) continue;
    if (!seenUrls.has(parsed.normalizedUrl)) {
      seenUrls.add(parsed.normalizedUrl);
      urls.push(parsed.normalizedUrl);
    }
    if (!seenHandles.has(parsed.handle)) {
      seenHandles.add(parsed.handle);
      handles.push(parsed.handle);
    }
  }
  return { urls, handles };
}

export function validateRawReports(
  rawReports: unknown,
  options?: ValidateReportsOptions,
): { reports: NormalizedReport[]; droppedCount: number; droppedSamples: DroppedReportSample[] } {
  if (!Array.isArray(rawReports)) return { reports: [], droppedCount: 0, droppedSamples: [] };
  const reports: NormalizedReport[] = [];
  const seenIds = new Set<string>();
  const droppedSamples: DroppedReportSample[] = [];
  let droppedCount = 0;

  const recordDrop = (handle: string | null, url: string, rawPlayerName: string, reason: string) => {
    droppedCount += 1;
    if (droppedSamples.length < MAX_DROPPED_SAMPLES) {
      droppedSamples.push({
        handle,
        url: url.slice(0, 200),
        rawPlayerName: rawPlayerName.slice(0, 80),
        reason,
      });
    }
  };

  for (const entry of rawReports) {
    if (!entry || typeof entry !== "object") {
      recordDrop(null, "", "", "invalid_entry");
      continue;
    }
    const obj = entry as Record<string, unknown>;
    const rawUrl = typeof obj.url === "string" ? obj.url : "";
    const rawPlayerName = typeof obj.rawPlayerName === "string" ? obj.rawPlayerName.trim().slice(0, 120) : "";
    const parsedUrl = parseXStatusUrl(rawUrl);
    if (!parsedUrl) {
      recordDrop(normalizeHandle(typeof obj.handle === "string" ? obj.handle : null), rawUrl, rawPlayerName, "invalid_url");
      continue;
    }
    const claimedHandle = normalizeHandle(typeof obj.handle === "string" ? obj.handle : null);
    if (claimedHandle && claimedHandle !== parsedUrl.handle) {
      recordDrop(parsedUrl.handle, parsedUrl.normalizedUrl, rawPlayerName, "handle_mismatch");
      continue;
    }
    const externalId = `x:${parsedUrl.tweetId}`;
    if (seenIds.has(externalId)) {
      continue;
    }
    const postedMs = typeof obj.postedAt === "string" ? Date.parse(obj.postedAt) : Number.NaN;
    if (!Number.isFinite(postedMs)) {
      recordDrop(parsedUrl.handle, parsedUrl.normalizedUrl, rawPlayerName, "invalid_date");
      continue;
    }
    if (!isMoveType(obj.moveType) || !isCertainty(obj.certainty)) {
      recordDrop(parsedUrl.handle, parsedUrl.normalizedUrl, rawPlayerName, "invalid_move_or_certainty");
      continue;
    }
    const verbatimText = typeof obj.verbatimText === "string" ? obj.verbatimText.trim().slice(0, 2000) : "";
    const imageText =
      typeof obj.imageText === "string" && obj.imageText.trim() ? obj.imageText.trim().slice(0, 1500) : null;
    if (!verbatimText || !rawPlayerName) {
      recordDrop(parsedUrl.handle, parsedUrl.normalizedUrl, rawPlayerName, "missing_text_or_name");
      continue;
    }

    const account = ACCOUNT_BY_HANDLE.get(parsedUrl.handle);
    const proof = parseAmplifyingUrls(obj.amplifyingUrls);
    // Server-side x_search polls must back amplifiers with verified status URLs so bare guessed handles cannot bypass quorum.
    const amplifiedByHandles = options?.requireAmplifierProofUrls
      ? proof.handles
      : normalizeAmplifiers([...proof.handles, ...(Array.isArray(obj.amplifiedByHandles) ? obj.amplifiedByHandles : [])]);
    const echoStance: EchoStance = isEchoStance(obj.echoStance) ? obj.echoStance : "neutral";

    if (!account && amplifiedByHandles.length === 0) {
      recordDrop(parsedUrl.handle, parsedUrl.normalizedUrl, rawPlayerName, "unmonitored_no_amplifier");
      continue;
    }

    const isTransferIn =
      obj.moveType === "transfer_in_commit" ||
      obj.moveType === "transfer_in_signed" ||
      obj.moveType === "transfer_in_enrolled";
    const candidateId = typeof obj.playerId === "string" ? obj.playerId.trim() : "";
    const resolvedPlayerId = isTransferIn
      ? null
      : SQUAD_BY_ID.has(candidateId)
        ? candidateId
        : matchRosterPlayer(rawPlayerName);
    const previousSchool =
      typeof obj.previousSchool === "string" && obj.previousSchool.trim()
        ? obj.previousSchool.trim().slice(0, 100)
        : null;

    const needsUwGuard = !account || account.requiresUwFilter;
    if (
      needsUwGuard &&
      !isHuskiesReport(verbatimText, imageText, rawPlayerName, resolvedPlayerId, isTransferIn, previousSchool)
    ) {
      recordDrop(parsedUrl.handle, parsedUrl.normalizedUrl, rawPlayerName, "failed_uw_filter");
      continue;
    }

    const position = POSITIONS.find((pos) => pos === obj.position) ?? null;
    const citedHandle = normalizeHandle(typeof obj.citedHandle === "string" ? obj.citedHandle : null);

    seenIds.add(externalId);
    reports.push({
      externalId,
      url: parsedUrl.normalizedUrl,
      handle: parsedUrl.handle,
      outlet: account ? account.outlet : `unmonitored:${parsedUrl.handle}`,
      tier: account ? account.tier : "player",
      postedAt: new Date(postedMs).toISOString(),
      verbatimText,
      imageText,
      isCitationEcho: Boolean(obj.isCitationEcho),
      citedHandle,
      amplifiedByHandles,
      amplifyingUrls: proof.urls,
      echoStance,
      moveType: obj.moveType,
      certainty: obj.certainty,
      playerId: resolvedPlayerId,
      rawPlayerName,
      previousSchool,
      position,
      reasoning: typeof obj.reasoning === "string" ? obj.reasoning.trim().slice(0, 500) : "",
      rawJson: {
        ...obj,
        ...(imageText ? { imageText } : {}),
        ...(amplifiedByHandles.length ? { amplifiedByHandles } : {}),
        ...(proof.urls.length ? { amplifyingUrls: proof.urls } : {}),
        echoStance,
      },
    });
  }

  return { reports, droppedCount, droppedSamples };
}

function chunkAccounts(accounts: readonly MonitoredAccount[], size: number): MonitoredAccount[][] {
  const chunks: MonitoredAccount[][] = [];
  for (let i = 0; i < accounts.length; i += size) {
    chunks.push(accounts.slice(i, i + size));
  }
  return chunks;
}

export function buildPollBatches(accounts: readonly MonitoredAccount[] = MONITORED_ACCOUNTS): MonitoredAccount[][] {
  // Keep UW-specific accounts in one focused batch and all 11 national accounts in a second batch
  // (xAI x_search supports up to 20 allowed_x_handles per call; pollGrokXSearch automatically splits to <=10 on HTTP 400).
  const uw = accounts.filter((account) => !account.requiresUwFilter);
  const national = accounts.filter((account) => account.requiresUwFilter);
  const batches: MonitoredAccount[][] = [];
  if (uw.length) batches.push(...chunkAccounts(uw, 20));
  if (national.length) batches.push(...chunkAccounts(national, 20));
  return batches;
}

function buildSystemPrompt(batch: readonly MonitoredAccount[]): string {
  const nationalAccounts = batch.filter((account) => account.requiresUwFilter);
  const nationalHandles = nationalAccounts.map((account) => account.displayName).join(", ");
  return [
    "You extract structured University of Washington (Huskies) football roster and transfer portal news from X posts returned by x_search.",
    "Only return posts from the allowed X handles (or an original UW player/reporter post directly retweeted or quote-tweeted by them) that directly relate to 2026->2027 UW football player returns, portal intent, portal entries, portal withdrawals, NFL Draft declarations, graduations, or incoming college transfer commitments/signings/enrollments.",
    "Read embedded graphics/screenshots (Notes app, commitment graphics, official graphics) carefully when present and transcribe relevant text (player name, team, school, move) into imageText. Set imageText to null when no graphic adds text.",
    ...(nationalHandles
      ? [
          `For national/regional reporters in this batch (${nationalHandles}), skip unrelated stories entirely. Require the post text or embedded graphic (imageText) to name the player and clearly identify Washington Huskies football. For departures and other roster moves, verify against the 2026 UW roster directory below. For incoming college transfers, require an explicit commitment, signing, or enrollment at UW. Ignore unrelated schools, Georgia/Mississippi State 'Dawgs', UW-Madison / UW Badgers, UW Cowboys, Washington State, UConn/NIU Huskies, UW mentions only as a finalist/visit/former school, and ambiguous cases.`,
        ]
      : []),
    "Ignore high school recruits, high school offers, official/unofficial visits, rumors with no named player, game previews, basketball, and unrelated sports.",
    "Classification rules:",
    "- 'back': player announces or outlet confirms player is returning to UW for 2027.",
    "- 'portal_intent': player plans to / expected to / reportedly intends to enter the transfer portal (NOT yet officially entered).",
    "- 'portal_entry': player has officially entered the NCAA transfer portal or announced entry.",
    "- 'portal_withdraw': player withdraws from the transfer portal.",
    "- 'draft': player declares for the NFL Draft.",
    "- 'graduating': out of eligibility / graduating.",
    "- 'transfer_in_commit' | 'transfer_in_signed' | 'transfer_in_enrolled': incoming college transfer from another school.",
    "- 'conflict': denial, walk-back, or contradictory statement disputing a recent move.",
    "- 'ignore': anything uncertain or off-topic.",
    "Echo & amplification detection:",
    "- If a post quotes, cites, or says 'per @handle' / 'according to @handle' / 'via @handle', set isCitationEcho=true and set citedHandle to the lowercase handle without @.",
    "- Populate amplifyingUrls with the exact HTTPS status URLs of monitored accounts endorsing/quoting the post (never invent URLs). List matching lowercase handles in amplifiedByHandles.",
    "- Set echoStance to 'endorse' ONLY when a quote-tweet/citation explicitly confirms or supports the move, 'neutral' for plain mentions/links/unclear tone, or 'skeptical' when it denies, disputes, or says 'not done yet' / 'pump the brakes'.",
    "Certainty: Use 'confirmed' ONLY for explicit announcements or confirmed completed moves. Use 'reported' for 'expected to', 'plans to', 'sources say', or unconfirmed intent.",
    "Only include exact URLs returned by x_search in the format https://x.com/<handle>/status/<id>. Never invent or guess tweet URLs or IDs.",
    "Match existing UW players to their exact ID from the roster directory below; leave playerId null for incoming transfers or unknown players.",
  ].join("\n");
}

function mergeDuplicateReports(existing: NormalizedReport, incoming: NormalizedReport): NormalizedReport {
  const mergedAmps = normalizeAmplifiers([
    ...(existing.amplifiedByHandles ?? []),
    ...(incoming.amplifiedByHandles ?? []),
  ]);
  const mergedUrls = Array.from(new Set([...(existing.amplifyingUrls ?? []), ...(incoming.amplifyingUrls ?? [])]));
  const stance: EchoStance =
    existing.echoStance === "skeptical" || incoming.echoStance === "skeptical"
      ? "skeptical"
      : existing.echoStance === "endorse" || incoming.echoStance === "endorse"
        ? "endorse"
        : "neutral";
  return {
    ...existing,
    imageText: existing.imageText ?? incoming.imageText ?? null,
    amplifiedByHandles: mergedAmps,
    amplifyingUrls: mergedUrls,
    echoStance: stance,
  };
}

type BatchExecution = {
  reports: NormalizedReport[];
  droppedCount: number;
  droppedSamples: DroppedReportSample[];
  rawOutputText: string;
  postsFetched: number;
};

export async function pollGrokXSearch(options: PollOptions): Promise<PollResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const modelUsed = options.model?.trim() || process.env.XAI_MODEL?.trim() || "grok-4-1-fast";
  const maxTurns = options.maxTurns ?? parsePositiveInt(process.env.XAI_MAX_TURNS, 3);
  const batches = buildPollBatches(MONITORED_ACCOUNTS);
  const rosterContext = buildRosterContext();

  const executeSingleBatch = async (batch: readonly MonitoredAccount[]): Promise<BatchExecution> => {
    const handles = batch.map((account) => account.handle);
    const hasNational = batch.some((account) => account.requiresUwFilter);
    const userPrompt = [
      `Search posts from ${batch.map((a) => a.displayName).join(", ")} starting on ${options.fromDate}${options.toDate ? " through " + options.toDate : ""}${hasNational ? " specifically about Washington Huskies football / UW transfer portal" : ""}.`,
      "Return JSON matching the schema with all UW football roster/portal announcements found.",
      "",
      "2026 UW Roster Directory (id | name | pos #num):",
      rosterContext,
    ].join("\n");

    const response = await fetchImpl("https://api.x.ai/v1/responses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${options.apiKey}`,
      },
      body: JSON.stringify({
        model: modelUsed,
        max_turns: maxTurns,
        input: [
          { role: "system", content: buildSystemPrompt(batch) },
          { role: "user", content: userPrompt },
        ],
        tools: [
          {
            type: "x_search",
            allowed_x_handles: handles,
            from_date: options.fromDate,
            ...(options.toDate ? { to_date: options.toDate } : {}),
            enable_image_understanding: true,
          },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "uw_portal_reports",
            strict: true,
            schema: REPORT_SCHEMA,
          },
        },
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      const err = new Error(`xAI request failed (${response.status}): ${detail.slice(0, 300)}`) as Error & {
        status?: number;
        detail?: string;
      };
      err.status = response.status;
      err.detail = detail;
      throw err;
    }

    const payload = (await response.json()) as Record<string, unknown>;
    const postsFetched = extractPostsFetched(payload);
    const rawOutputText = extractOutputText(payload);
    if (!rawOutputText) {
      return { reports: [], droppedCount: 0, droppedSamples: [], rawOutputText: "", postsFetched };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawOutputText);
    } catch {
      throw new Error("xAI returned non-JSON output for uw_portal_reports.");
    }

    const rawReports =
      parsedJson && typeof parsedJson === "object" ? (parsedJson as { reports?: unknown }).reports : [];
    const { reports, droppedCount, droppedSamples } = validateRawReports(rawReports, {
      requireAmplifierProofUrls: true,
    });
    return { reports, droppedCount, droppedSamples, rawOutputText, postsFetched };
  };

  const runBatchWithFallback = async (batch: readonly MonitoredAccount[]): Promise<BatchExecution[]> => {
    try {
      return [await executeSingleBatch(batch)];
    } catch (cause) {
      const typed = cause as { status?: number; detail?: string; message?: string };
      const text = `${typed.detail ?? ""} ${typed.message ?? ""}`;
      if (
        batch.length > MAX_FALLBACK_HANDLES &&
        typed.status === 400 &&
        /handle|limit|max|allowed_x_handles|10/i.test(text)
      ) {
        const subBatches = chunkAccounts(batch, MAX_FALLBACK_HANDLES);
        const subResults = await Promise.all(subBatches.map((sub) => executeSingleBatch(sub)));
        return subResults;
      }
      throw cause;
    }
  };

  const settled = await Promise.allSettled(batches.map((batch) => runBatchWithFallback(batch)));
  const merged = new Map<string, NormalizedReport>();
  const rawOutputs: string[] = [];
  const batchErrors: string[] = [];
  const droppedSamples: DroppedReportSample[] = [];
  let droppedCount = 0;
  let postsFetched = 0;
  let succeeded = 0;

  for (let i = 0; i < settled.length; i += 1) {
    const outcome = settled[i];
    if (outcome.status === "rejected") {
      const label = batches[i].map((a) => a.handle).join(",");
      const message = outcome.reason instanceof Error ? outcome.reason.message : "Batch failed";
      batchErrors.push(`batch[${label}]: ${message}`);
      continue;
    }
    succeeded += 1;
    for (const part of outcome.value) {
      droppedCount += part.droppedCount;
      postsFetched += part.postsFetched;
      if (part.rawOutputText) rawOutputs.push(part.rawOutputText);
      for (const sample of part.droppedSamples) {
        if (droppedSamples.length < MAX_DROPPED_SAMPLES) droppedSamples.push(sample);
      }
      for (const report of part.reports) {
        const existing = merged.get(report.externalId);
        merged.set(report.externalId, existing ? mergeDuplicateReports(existing, report) : report);
      }
    }
  }

  if (succeeded === 0) {
    throw new Error(batchErrors[0] ?? "All xAI polling batches failed.");
  }

  return {
    reports: [...merged.values()],
    modelUsed,
    rawOutputText: rawOutputs.join("\n"),
    droppedCount,
    droppedSamples,
    postsFetched,
    ...(batchErrors.length ? { batchErrors } : {}),
  };
}
