import { authenticate, canEditRoster } from "@/lib/editor";
import {
  buildCitationsFromCandidate,
  findLiveArrivalIdForCandidate,
  listCandidates,
  listIngestionRuns,
  transaction,
} from "@/lib/ingest";
import { parseArrival, SEASON, type Arrival } from "@/lib/portal";
import { normalizeName } from "@/lib/quorum";
import { isCertainty, MONITORED_ACCOUNTS } from "@/lib/sources";
import { commitInTransaction, getTracker, markVerified, Problem, snapshot } from "@/lib/store";
import { isStatus } from "@/lib/types";
import { isPortalIntent } from "@/lib/squad";

export const dynamic = "force-dynamic";

async function metaResponse(tracker?: Awaited<ReturnType<typeof getTracker>>) {
  const [candidates, runs] = await Promise.all([listCandidates(), listIngestionRuns()]);
  return {
    ...(tracker ? { tracker } : {}),
    candidates,
    runs,
    autoPublishEnabled: process.env.AUTO_PUBLISH_ENABLED === "true",
    grokConfigured: Boolean(process.env.XAI_API_KEY?.trim()),
    monitoredAccounts: MONITORED_ACCOUNTS,
  };
}

export async function GET(request: Request) {
  const editor = authenticate(request);
  if (!canEditRoster(editor)) return Response.json({ error: "Invalid editor key." }, { status: 403 });
  try {
    return Response.json(await metaResponse(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("candidates read failed", error);
    return Response.json({ error: "Could not load review queue." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const editor = authenticate(request);
  if (!canEditRoster(editor)) return Response.json({ error: "Invalid editor key." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return Response.json({ error: "Expected a candidate action." }, { status: 400 });
  }
  const { action, candidateId, version, override } = body;
  if (action !== "approve" && action !== "verify" && action !== "dismiss" && action !== "undo") {
    return Response.json({ error: "Unknown action." }, { status: 400 });
  }
  if (!Number.isSafeInteger(candidateId)) {
    return Response.json({ error: "Missing candidateId." }, { status: 400 });
  }
  if (action === "undo" && !editor.owner) {
    return Response.json({ error: "Only the owner can undo an auto-published change." }, { status: 403 });
  }

  try {
    const updatedTracker = await transaction(async (query) => {
      const candidates = await listCandidates(query);
      const candidate = candidates.find((item) => item.id === candidateId);
      if (!candidate) throw new Problem("Candidate not found or already resolved.", 404);
      if (body.updatedAt && body.updatedAt !== candidate.updatedAt) throw new Problem("Refresh the review queue.", 409);

      if (action === "dismiss") {
        await query(
          `update portal_candidates
           set state = 'dismissed', reviewed_by = $2, reviewed_at = now(), updated_at = now()
           where id = $1`,
          [candidate.id, editor.name],
        );
        return (await snapshot(query, false)).payload;
      }

      if ((action === "verify" || action === "undo") && isPortalIntent(candidate)) {
        if (candidate.state !== "auto_published" || !candidate.playerId || !Number.isSafeInteger(version)) {
          throw new Problem("Refresh the review queue.", 409);
        }
        const current = (await snapshot(query, true)).payload;
        if (current.revision !== version) throw new Problem("Refresh the review queue.", 409);
        const legacy = current.portalPlans[candidate.playerId];
        const source = legacy ?? current.sources[candidate.playerId];
        if (!source || !candidate.reports.some(r => r.url === source)) throw new Problem("Refresh the review queue.", 409);
        const committed = action === "verify" && !legacy
          ? await markVerified(query, editor.name, { kind: "roster_status", playerId: candidate.playerId })
          : await commitInTransaction(query, editor.name, "portal_intent",
              { playerId: candidate.playerId, source, review: action, before: candidate.publishedRevision }, version as number);
        const changed = await query(
          `update portal_candidates set state=$2, reviewed_by=$3, reviewed_at=now(), updated_at=now()
           where id=$1 and state='auto_published' returning id`,
          [candidate.id, action === "undo" ? "reverted" : "approved", editor.name],
        );
        if (!changed.length) throw new Problem("Refresh the review queue.", 409);
        return committed.payload;
      }

      if (action === "verify") {
        if (candidate.state !== "auto_published") {
          throw new Problem("Only auto-published items can be verified.", 409);
        }
        let verifiedPayload;
        if (candidate.kind === "roster_status") {
          if (!candidate.playerId) throw new Problem("Candidate is missing a player ID.", 400);
          verifiedPayload = (
            await markVerified(query, editor.name, { kind: "roster_status", playerId: candidate.playerId })
          ).payload;
        } else {
          const arrivalId = await findLiveArrivalIdForCandidate(query, candidate.arrivalPayload);
          if (!arrivalId) throw new Problem("Live transfer record not found.", 404);
          verifiedPayload = (await markVerified(query, editor.name, { kind: "arrival", arrivalId })).payload;
        }
        await query(
          `update portal_candidates
           set state = 'approved', reviewed_by = $2, reviewed_at = now(), updated_at = now()
           where id = $1`,
          [candidate.id, editor.name],
        );
        return verifiedPayload;
      }

      if (action === "undo") {
        if (candidate.state !== "auto_published" || !candidate.publishedRevision) {
          throw new Problem("Candidate has no auto-published revision to undo.", 409);
        }
        const expectedVersion = Number.isSafeInteger(version) ? (version as number) : undefined;
        const restored = await commitInTransaction(
          query,
          editor.name,
          "restore",
          { before: candidate.publishedRevision },
          expectedVersion,
        );
        await query(
          `update portal_candidates
           set state = 'reverted', reviewed_by = $2, reviewed_at = now(), updated_at = now()
           where id = $1`,
          [candidate.id, editor.name],
        );
        return restored.payload;
      }

      // action === "approve"
      if (candidate.state !== "pending") {
        throw new Problem("Only pending candidates can be approved.", 409);
      }
      const expectedVersion = Number.isSafeInteger(version) ? (version as number) : undefined;
      const overrideObj = override && typeof override === "object" ? (override as Record<string, unknown>) : {};
      const citations = buildCitationsFromCandidate(candidate);
      const primaryReport =
        candidate.reports.find((r) => r.tier === "official") ?? candidate.reports[candidate.reports.length - 1];
      const primaryCitation = citations.find((c) => c.url === primaryReport?.url) ?? citations[0];

      if (isPortalIntent(candidate)) {
        if (expectedVersion === undefined) throw new Problem("Missing tracker version.");
        const committed = await commitInTransaction(query, editor.name, "portal_intent",
          { playerId: candidate.playerId, source: primaryReport?.url, reportedAt: primaryReport?.postedAt, citations }, expectedVersion);
        const changed = await query(
          `update portal_candidates set state='approved', proposed_status='portal', certainty='reported', published_revision=$2, reviewed_by=$3,
            reviewed_at=now(), updated_at=now() where id=$1 and state='pending' returning id`,
          [candidate.id, committed.revision, editor.name],
        );
        if (!changed.length) throw new Problem("Refresh the review queue.", 409);
        return committed.payload;
      }

      if (candidate.kind === "roster_status") {
        const playerId = typeof overrideObj.playerId === "string" ? overrideObj.playerId.trim() : candidate.playerId;
        const status = isStatus(overrideObj.status) ? overrideObj.status : candidate.proposedStatus;
        if (!playerId || !status) {
          throw new Problem("Choose a roster player and status before approving.", 400);
        }
        const source =
          typeof overrideObj.source === "string" && overrideObj.source.trim()
            ? overrideObj.source.trim()
            : primaryReport?.url;
        if (!source) throw new Problem("Candidate is missing a source link.", 400);
        const certainty = isCertainty(overrideObj.certainty) ? overrideObj.certainty : candidate.certainty;
        const committed = await commitInTransaction(
          query,
          editor.name,
          "status",
          {
            playerId,
            status,
            source,
            sourceTier: primaryReport?.tier,
            sourceLabel:
              typeof overrideObj.sourceLabel === "string" && overrideObj.sourceLabel.trim()
                ? overrideObj.sourceLabel.trim()
                : primaryCitation?.label,
            certainty,
            verifiedBy: "editor",
            reportedAt: primaryReport?.postedAt,
            citations,
          },
          expectedVersion,
        );
        await query(
          `update portal_candidates
           set state = 'approved', player_id = $2, proposed_status = $3, certainty = $4,
               published_revision = $5, reviewed_by = $6, reviewed_at = now(), updated_at = now()
           where id = $1`,
          [candidate.id, playerId, status, certainty, committed.revision, editor.name],
        );
        return committed.payload;
      }

      const rawArrival = { ...(candidate.arrivalPayload ?? {}), ...overrideObj };
      const parsedArrival = parseArrival(rawArrival);
      if (!parsedArrival) {
        throw new Problem("Complete the transfer player, school, position, stage, date, and HTTPS source.", 400);
      }
      const existingArrivals = await query<Pick<Arrival, "id" | "revision" | "name" | "school">>(
        "select id, revision, name, school from portal_arrivals where season = $1",
        [SEASON],
      );
      const match = existingArrivals.find(
        (row) =>
          normalizeName(row.name) === normalizeName(parsedArrival.name) &&
          normalizeName(row.school) === normalizeName(parsedArrival.school),
      );
      const certainty = isCertainty(overrideObj.certainty) ? overrideObj.certainty : candidate.certainty;
      const committed = await commitInTransaction(
        query,
        editor.name,
        "arrivals",
        {
          action: match ? "edit" : "add",
          ...(match ? { id: match.id, revision: match.revision } : {}),
          ...parsedArrival,
          certainty,
          verifiedBy: "editor",
          citations,
        },
        expectedVersion,
      );
      await query(
        `update portal_candidates
         set state = 'approved', certainty = $2, arrival_payload = $3::jsonb,
             published_revision = $4, reviewed_by = $5, reviewed_at = now(), updated_at = now()
         where id = $1`,
        [candidate.id, certainty, JSON.stringify(parsedArrival), committed.revision, editor.name],
      );
      return committed.payload;
    });

    return Response.json(await metaResponse(updatedTracker), { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    if (cause instanceof Problem) return Response.json({ error: cause.message }, { status: cause.status });
    console.error("candidate action failed", action, cause);
    return Response.json({ error: "Could not apply candidate action." }, { status: 500 });
  }
}

