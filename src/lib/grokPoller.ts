import { POSITIONS } from "./portal";
import { isMoveType, matchRosterPlayer, MOVE_TYPES, normalizeName, type NormalizedReport } from "./quorum";
import { ACCOUNT_BY_HANDLE, isCertainty, MONITORED_ACCOUNTS, normalizeHandle, parseXStatusUrl } from "./sources";
import { SQUAD, SQUAD_BY_ID } from "./squad";

export type PollOptions = {
  apiKey: string;
  model?: string;
  fromDate: string;
  toDate?: string;
  fetchImpl?: typeof fetch;
};

export type PollResult = {
  reports: NormalizedReport[];
  modelUsed: string;
  rawOutputText: string;
  droppedCount: number;
};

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
          "isCitationEcho",
          "citedHandle",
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
          isCitationEcho: { type: "boolean" },
          citedHandle: { type: ["string", "null"] },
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

// National coverage needs evidence in the post itself, independent of Grok's chosen ID.
const UW_TEAM = /\b(?:washington(?!\s+(?:state|st|commanders)\b)|uw_football|uw)\b/i;
const TRANSFER_MOVE = /\b(?:commit(?:s|ted|ment)? to|sign(?:s|ed)? (?:with|for|to)|enroll(?:s|ed)? at|transfer(?:s|ring|red)? to|joining|joins|chose|chooses|picks)\s+(?:the\s+)?(?:university of\s+)?[@#]?/i;
const UW_DESTINATION = new RegExp(TRANSFER_MOVE.source + UW_TEAM.source, "i");

function isHuskiesReport(text: string, name: string, playerId: string | null, incoming: boolean) {
  const normalized = normalizeName(name);
  if (!normalized || !(" " + normalizeName(text) + " ").includes(" " + normalized + " ")) return false;
  if (!incoming) return Boolean(playerId && matchRosterPlayer(name) === playerId && UW_TEAM.test(text));
  return /\btransfer(?:s|ring|red)?\b/i.test(text) && UW_DESTINATION.test(text);
}

export function validateRawReports(rawReports: unknown): { reports: NormalizedReport[]; droppedCount: number } {
  if (!Array.isArray(rawReports)) return { reports: [], droppedCount: 0 };
  const reports: NormalizedReport[] = [];
  const seenIds = new Set<string>();
  let droppedCount = 0;

  for (const entry of rawReports) {
    if (!entry || typeof entry !== "object") {
      droppedCount += 1;
      continue;
    }
    const obj = entry as Record<string, unknown>;
    const rawUrl = typeof obj.url === "string" ? obj.url : "";
    const parsedUrl = parseXStatusUrl(rawUrl);
    if (!parsedUrl) {
      droppedCount += 1;
      continue;
    }
    const account = ACCOUNT_BY_HANDLE.get(parsedUrl.handle);
    if (!account) {
      droppedCount += 1;
      continue;
    }
    const claimedHandle = normalizeHandle(typeof obj.handle === "string" ? obj.handle : null);
    if (claimedHandle && claimedHandle !== parsedUrl.handle) {
      droppedCount += 1;
      continue;
    }
    const externalId = `x:${parsedUrl.tweetId}`;
    if (seenIds.has(externalId)) {
      continue;
    }
    const postedMs = typeof obj.postedAt === "string" ? Date.parse(obj.postedAt) : Number.NaN;
    if (!Number.isFinite(postedMs)) {
      droppedCount += 1;
      continue;
    }
    if (!isMoveType(obj.moveType) || !isCertainty(obj.certainty)) {
      droppedCount += 1;
      continue;
    }
    const verbatimText = typeof obj.verbatimText === "string" ? obj.verbatimText.trim().slice(0, 2000) : "";
    const rawPlayerName = typeof obj.rawPlayerName === "string" ? obj.rawPlayerName.trim().slice(0, 120) : "";
    if (!verbatimText || !rawPlayerName) {
      droppedCount += 1;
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

    if (account.handle === "hayesfawcett3" &&
        !isHuskiesReport(verbatimText, rawPlayerName, resolvedPlayerId, isTransferIn)) {
      droppedCount += 1;
      continue;
    }

    const position = POSITIONS.find((pos) => pos === obj.position) ?? null;
    const previousSchool =
      typeof obj.previousSchool === "string" && obj.previousSchool.trim()
        ? obj.previousSchool.trim().slice(0, 100)
        : null;
    const citedHandle = normalizeHandle(typeof obj.citedHandle === "string" ? obj.citedHandle : null);

    seenIds.add(externalId);
    reports.push({
      externalId,
      url: parsedUrl.normalizedUrl,
      handle: parsedUrl.handle,
      outlet: account.outlet,
      tier: account.tier,
      postedAt: new Date(postedMs).toISOString(),
      verbatimText,
      isCitationEcho: Boolean(obj.isCitationEcho),
      citedHandle,
      moveType: obj.moveType,
      certainty: obj.certainty,
      playerId: resolvedPlayerId,
      rawPlayerName,
      previousSchool,
      position,
      reasoning: typeof obj.reasoning === "string" ? obj.reasoning.trim().slice(0, 500) : "",
      rawJson: obj,
    });
  }

  return { reports, droppedCount };
}

export async function pollGrokXSearch(options: PollOptions): Promise<PollResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const modelUsed = options.model?.trim() || process.env.XAI_MODEL?.trim() || "grok-4-1-fast";
  const handles = MONITORED_ACCOUNTS.map((account) => account.handle);

  const systemPrompt = [
    "You extract structured University of Washington (Huskies) football roster and transfer portal news from X posts returned by x_search.",
    "Only return posts from the allowed X handles that directly relate to 2026->2027 UW football player returns, portal intent, portal entries, portal withdrawals, NFL Draft declarations, graduations, or incoming college transfer commitments/signings/enrollments.",
    "Read embedded graphics/screenshots (Notes app, commitment graphics, official graphics) carefully when present.",
    "For @Hayesfawcett3, a national reporter, skip unrelated stories entirely. Require the post to name the player and identify Washington Huskies football. For departures and other roster moves, match the UW directory by name. For incoming college transfers, require an explicit commitment, signing or enrollment at UW. Exclude other schools, Washington State, UW mentions as a finalist or former school, and ambiguous cases.",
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
    "Echo detection: If a post quotes, cites, or says 'per @handle' / 'according to @handle' / 'via @handle', set isCitationEcho=true and set citedHandle to the lowercase handle without @.",
    "Certainty: Use 'confirmed' ONLY for explicit announcements or confirmed completed moves. Use 'reported' for 'expected to', 'plans to', 'sources say', or unconfirmed intent.",
    "Only include exact URLs returned by x_search in the format https://x.com/<handle>/status/<id>. Never invent or guess tweet URLs or IDs.",
    "Match existing UW players to their exact ID from the roster directory below; leave playerId null for incoming transfers or unknown players.",
  ].join("\n");

  const userPrompt = [
    `Search posts from ${handles.map((h) => "@" + h).join(", ")} starting on ${options.fromDate}${options.toDate ? " through " + options.toDate : ""}.`,
    "Return JSON matching the schema with all UW football roster/portal announcements found.",
    "",
    "2026 UW Roster Directory (id | name | pos #num):",
    buildRosterContext(),
  ].join("\n");

  const response = await fetchImpl("https://api.x.ai/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${options.apiKey}`,
    },
    body: JSON.stringify({
      model: modelUsed,
      input: [
        { role: "system", content: systemPrompt },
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
    throw new Error(`xAI request failed (${response.status}): ${detail.slice(0, 300)}`);
  }

  const payload = (await response.json()) as Record<string, unknown>;
  const rawOutputText = extractOutputText(payload);
  if (!rawOutputText) {
    return { reports: [], modelUsed, rawOutputText: "", droppedCount: 0 };
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawOutputText);
  } catch {
    throw new Error("xAI returned non-JSON output for uw_portal_reports.");
  }

  const rawReports =
    parsedJson && typeof parsedJson === "object" ? (parsedJson as { reports?: unknown }).reports : [];
  const { reports, droppedCount } = validateRawReports(rawReports);
  return { reports, modelUsed, rawOutputText, droppedCount };
}
