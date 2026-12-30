import { useState } from "react";
import type { EditorRole } from "@/lib/editor";
import type { CandidateView, IngestionRunView } from "@/lib/ingest";
import type { MonitoredAccount } from "@/lib/sources";
import type { TrackerSnapshotPayload } from "@/lib/store";
import type { TargetsPayload, TargetsSyncMeta } from "@/lib/targets";
import { canReportPlan, isPortalIntent } from "@/lib/squad";
import { STATUS_META } from "@/lib/statusMeta";
import type { StatusMap } from "@/lib/types";

export type Session = { name: string; owner: boolean; role: EditorRole; key: string };
type Entry = { revision: number; description: string; changed_at: string; editor: string };
export type Save = (action: "status" | "reset" | "restore" | "arrivals", data: object) => Promise<void>;

type QueueMeta = {
  targetedUndo?: boolean;
  candidates: CandidateView[];
  runs: IngestionRunView[];
  autoPublishEnabled: boolean;
  grokConfigured: boolean;
  monitoredAccounts: MonitoredAccount[];
};

function candidateHeadline(candidate: CandidateView): string {
  if (candidate.kind === "arrival") {
    const payload = candidate.arrivalPayload ?? {};
    const name = String(payload.name ?? candidate.reports[0]?.rawPlayerName ?? "Unknown transfer");
    const school = String(payload.school ?? candidate.reports[0]?.previousSchool ?? "Unknown school");
    const stage = String(payload.stage ?? "Committed");
    return `${name} (${school}) → ${stage}`;
  }
  const name = candidate.playerName ?? candidate.reports[0]?.rawPlayerName ?? "Unknown player";
  const target = isPortalIntent(candidate) ? "Reported portal intent" :
    candidate.proposedStatus ? STATUS_META[candidate.proposedStatus].label :
    candidate.reports[0]?.moveType.replaceAll("_", " ") ?? "update";
  return `${name} → ${target}`;
}

function reviewOptions(candidate: CandidateView, statuses: StatusMap) {
  if (candidate.kind === "arrival") return { label: "Approve & Publish" };
  if (!candidate.playerId) return { hint: "No roster match. Check the player’s identity before updating the roster manually." };
  if (isPortalIntent(candidate)) {
    if (candidate.state === "auto_published") {
      return { hint: "Counted as Portal out. Verifying the report keeps the Reported label until entry is confirmed." };
    }
    if (!canReportPlan(statuses[candidate.playerId])) {
      return { hint: "This player already has a roster decision. Check the roster before dismissing this report." };
    }
    return {
      label: "Publish reported intent",
      hint: "Mark this player Portal out with a Reported label. Transfers and Analytics will update immediately.",
    };
  }
  if (!candidate.proposedStatus) return { hint: "This report needs a manual roster decision. Check the source and update the roster if needed." };
  return { label: "Approve & Publish" };
}

export function EditorControls({
  statuses,
  session,
  change,
  save,
  revision,
  onTrackerUpdate,
  onTargetsUpdate,
  drawer = false,
}: {
  statuses: StatusMap;
  session: Session | null;
  change: (session: Session | null) => void;
  save: Save;
  revision: number;
  onTrackerUpdate?: (tracker: TrackerSnapshotPayload) => void;
  onTargetsUpdate?: (targets: TargetsPayload) => void;
  drawer?: boolean;
}) {
  const [history, setHistory] = useState<Entry[]>([]);
  const [preview, setPreview] = useState<{ label: string; reason: string }[]>([]);
  const [queue, setQueue] = useState<QueueMeta | null>(null);
  const [targetsMeta, setTargetsMeta] = useState<TargetsSyncMeta | null>(null);
  const [targetsNotice, setTargetsNotice] = useState("");
  const [targetsError, setTargetsError] = useState("");
  const [syncingTargets, setSyncingTargets] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [checking, setChecking] = useState(false);
  const [reviewError, setReviewError] = useState<{ id: number; message: string } | null>(null);
  const [workingId, setWorkingId] = useState<number | null>(null);

  async function verify(key: string) {
    if (checking) return;
    setChecking(true);
    setError("");
    setReviewError(null);
    setNotice("");
    setTargetsError("");
    setTargetsNotice("");
    try {
      const headers = { Authorization: "Bearer " + key };
      const [editorRes, targetsRes, trackerRes] = await Promise.all([
        fetch("/api/editor", { headers, cache: "no-store" }),
        fetch("/api/targets/sync", { headers, cache: "no-store" }),
        fetch("/api/tracker", { cache: "no-store" }),
      ]);
      if (!editorRes.ok) throw new Error(editorRes.status === 403 ? "Invalid editor key." : "Could not load history.");
      const data = await editorRes.json();
      const role: EditorRole = data.role ?? (data.owner ? "owner" : "editor");
      if (trackerRes.ok && onTrackerUpdate) onTrackerUpdate(await trackerRes.json());
      if (targetsRes.ok) setTargetsMeta((await targetsRes.json()) as TargetsSyncMeta);
      else setTargetsMeta(null);
      change({ name: data.name, owner: data.owner, role, key });
      setHistory(data.history ?? []);
      if (role !== "targets") {
        const queueRes = await fetch("/api/candidates", { headers, cache: "no-store" });
        if (queueRes.ok) {
          setQueue((await queueRes.json()) as QueueMeta);
        } else {
          setQueue(null);
          setError("Signed in, but the review queue could not be loaded. Try refreshing.");
        }
      } else {
        setQueue(null);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign-in failed.");
    } finally {
      setChecking(false);
    }
  }

  async function runTargetsSync(refreshPff: boolean) {
    if (!session || syncingTargets) return;
    setSyncingTargets(true);
    setTargetsError("");
    setTargetsNotice("");
    try {
      const response = await fetch("/api/targets/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + session.key,
        },
        body: JSON.stringify({ refreshPff }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Targets sync failed.");
      if (data.meta) setTargetsMeta(data.meta as TargetsSyncMeta);
      if (data.payload && onTargetsUpdate) onTargetsUpdate(data.payload as TargetsPayload);
      const report = data.meta?.pffReport;
      const pffText = report
        ? ` · ${report.matchedPlayers}/${report.totalPlayers} PFF matched${
            report.pendingTeams > 0 ? ` (${report.pendingTeams} teams pending next sync)` : ""
          }`
        : "";
      setTargetsNotice(`Synced ${data.meta?.playerCount ?? 0} targets across ${data.meta?.tabCount ?? 0} tabs${pffText}.`);
    } catch (cause) {
      setTargetsError(cause instanceof Error ? cause.message : "Targets sync failed.");
      try {
        const metaRes = await fetch("/api/targets/sync", {
          headers: { Authorization: "Bearer " + session.key },
          cache: "no-store",
        });
        if (metaRes.ok) setTargetsMeta((await metaRes.json()) as TargetsSyncMeta);
      } catch {
        // Keep previous metadata visible.
      }
    } finally {
      setSyncingTargets(false);
    }
  }

  async function actOnCandidate(action: "approve" | "verify" | "dismiss" | "undo", candidate: CandidateView) {
    if (!session || checking) return;
    const candidateId = candidate.id;
    if (
      action === "undo" &&
      !window.confirm(isPortalIntent(candidate)
        ? "Undo this reported departure and restore the player’s previous status?"
        : queue?.targetedUndo
        ? "Undo this automatic change? Other roster edits will be preserved."
        : "Restore the entire roster to before this automatic change? This also reverses later edits.")
    ) {
      return;
    }
    setChecking(true);
    setWorkingId(candidateId);
    setReviewError(null);
    setError("");
    setPreview([]);
    setNotice("");
    try {
      const response = await fetch("/api/candidates", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + session.key,
        },
        body: JSON.stringify({ action, candidateId, version: revision, updatedAt: candidate.updatedAt }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update review item.");
      if (data.tracker && onTrackerUpdate) onTrackerUpdate(data.tracker);
      const result = { approve: "Published", dismiss: "Dismissed", verify: "Verified", undo: "Undid" }[action];
      setNotice(action === "approve" && isPortalIntent(candidate)
        ? `Marked ${candidate.playerName} Portal out based on reported intent.`
        : `${result} · ${candidateHeadline(candidate)}`);
      setQueue({
        targetedUndo: data.targetedUndo,
        candidates: data.candidates,
        runs: data.runs,
        autoPublishEnabled: data.autoPublishEnabled,
        grokConfigured: data.grokConfigured,
        monitoredAccounts: data.monitoredAccounts,
      });
      try {
        const editorRes = await fetch("/api/editor", {
          headers: { Authorization: "Bearer " + session.key },
          cache: "no-store",
        });
        if (!editorRes.ok) throw new Error();
        setHistory((await editorRes.json()).history);
      } catch {
        setNotice(previous => previous + " Refresh to load the updated history.");
      }
    } catch (cause) {
      setReviewError({ id: candidateId, message: cause instanceof Error ? cause.message : "Candidate action failed." });
    } finally {
      setWorkingId(null);
      setChecking(false);
    }
  }

  async function runGrokCheck(dryRun: boolean) {
    if (!session?.owner || checking) return;
    setChecking(true);
    setError("");
    setPreview([]);
    setNotice("");
    try {
      const response = await fetch("/api/ingest", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + session.key,
        },
        body: JSON.stringify({ dryRun }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Grok check failed.");
      if (dryRun) setPreview(data.decisions ?? []);
      setNotice(
        `${dryRun ? "Dry run" : "Live check"}: ${data.reportsReceived} reports, ${data.queued} queued, ${data.autoPublished} auto-published.`,
      );
      const [editorRes, queueRes] = await Promise.all([
        fetch("/api/editor", { headers: { Authorization: "Bearer " + session.key }, cache: "no-store" }),
        fetch("/api/candidates", { headers: { Authorization: "Bearer " + session.key }, cache: "no-store" }),
      ]);
      if (editorRes.ok) setHistory((await editorRes.json()).history);
      if (queueRes.ok) setQueue((await queueRes.json()) as QueueMeta);
      if (!dryRun && data.autoPublished > 0 && onTrackerUpdate) {
        const trackerRes = await fetch("/api/tracker", { cache: "no-store" });
        if (trackerRes.ok) onTrackerUpdate(await trackerRes.json());
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Grok check failed.");
    } finally {
      setChecking(false);
    }
  }

  const reviewCount = queue?.candidates.length ?? 0;
  const content = (
    <>
      {!session ? (
        <form
          className="chip-row"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            void verify(String(new FormData(form).get("key")).trim());
            form.reset();
          }}
        >
          <input
            type="password"
            name="key"
            aria-label="Editor key"
            autoComplete="off"
            placeholder="Editor key"
            required
          />
          <button className="chip active" disabled={checking}>
            Sign in
          </button>
        </form>
      ) : (
        <>
          <div className="chip-row">
            <button className="chip" disabled={checking} onClick={() => void verify(session.key)}>
              {session.role === "targets" ? "Refresh sync status" : "Refresh queue & history"}
            </button>
            <button
              className="chip"
              disabled={checking || syncingTargets}
              onClick={() => {
                change(null);
                setHistory([]);
                setQueue(null);
                setTargetsMeta(null);
                setTargetsError("");
                setTargetsNotice("");
                setError("");
                setPreview([]);
                setNotice("");
              }}
            >
              Sign out
            </button>
          </div>

          <section className="review-queue" aria-label="Portal targets sync">
            <h3>Portal targets sync</h3>
            <p className="queue-meta">
              Source: <strong>{targetsMeta?.source === "google_sheets" ? "Google Sheet" : "Seed fallback"}</strong>
              {targetsMeta ? ` · ${targetsMeta.tabCount} tabs · ${targetsMeta.playerCount} targets` : ""}
              {targetsMeta?.syncedAt ? ` · Last synced ${new Date(targetsMeta.syncedAt).toLocaleString()}` : ""}
            </p>
            {targetsMeta?.pffReport && (
              <p className="queue-hint">
                PFF match: {targetsMeta.pffReport.matchedPlayers}/{targetsMeta.pffReport.totalPlayers} matched ·{" "}
                {targetsMeta.pffReport.cachedTeams} cached, {targetsMeta.pffReport.fetchedTeams} fetched
                {targetsMeta.pffReport.pendingTeams > 0
                  ? `, ${targetsMeta.pffReport.pendingTeams} pending next sync`
                  : ""}
              </p>
            )}
            {targetsMeta?.lastError && (
              <p role="alert" className="banner error">
                Last sync error: {targetsMeta.lastError}
              </p>
            )}
            <div className="chip-row">
              <button
                type="button"
                className="chip active"
                disabled={syncingTargets || checking || !targetsMeta?.configured}
                onClick={() => void runTargetsSync(false)}
              >
                {syncingTargets ? "Syncing..." : "Sync targets now"}
              </button>
              <button
                type="button"
                className="chip"
                disabled={syncingTargets || checking || !targetsMeta?.configured}
                onClick={() => void runTargetsSync(true)}
              >
                Sync + refresh PFF
              </button>
            </div>
            {targetsMeta && !targetsMeta.configured && (
              <p className="queue-hint">
                Configure <code>GOOGLE_SHEETS_SPREADSHEET_ID</code> and <code>GOOGLE_SHEETS_API_KEY</code> on the server to enable live syncing.
              </p>
            )}
            {targetsNotice && <p className="queue-notice" role="status">{targetsNotice}</p>}
            {targetsError && <p role="alert" className="banner error">{targetsError}</p>}
            {targetsMeta?.pffReport &&
              (targetsMeta.pffReport.unmatchedTeams.length > 0 ||
                targetsMeta.pffReport.unmatchedPlayers.length > 0) && (
                <details className="queue-hint">
                  <summary>
                    View PFF match diagnostics ({targetsMeta.pffReport.unmatchedTeams.length} unmatched teams,{" "}
                    {targetsMeta.pffReport.unmatchedPlayers.length} unmatched players)
                  </summary>
                  {targetsMeta.pffReport.unmatchedTeams.length > 0 && (
                    <p>Unmatched schools: {targetsMeta.pffReport.unmatchedTeams.join(", ")}</p>
                  )}
                  {targetsMeta.pffReport.unmatchedPlayers.length > 0 && (
                    <p>
                      Unmatched players:{" "}
                      {targetsMeta.pffReport.unmatchedPlayers
                        .slice(0, 30)
                        .map((p) => `${p.name} (${p.team}, ${p.tab})`)
                        .join(", ")}
                    </p>
                  )}
                </details>
              )}
          </section>

          {queue && session.role !== "targets" && (
            <section className="review-queue" aria-label="Quorum review queue">
              <h3>Quorum review queue ({queue.candidates.length})</h3>
              <p className="queue-meta">
                {queue.grokConfigured ? "Sources" : "Monitoring unavailable. Sources"} ({queue.monitoredAccounts.length}) · Auto-publish:{" "}
                <strong>{queue.autoPublishEnabled ? "ON" : "OFF"}</strong>
                {queue.runs[0] ? ` · Last check ${new Date(queue.runs[0].startedAt).toLocaleString()}` : ""}
              </p>
              <details className="queue-hint">
                <summary>View {queue.monitoredAccounts.length} monitored accounts</summary>
                <p>{queue.monitoredAccounts.map((a) => a.displayName).join(", ")}</p>
              </details>
              {queue.runs[0]?.error && <p role="alert">Last check failed. Review the monitoring configuration.</p>}
              {session.owner && (
                <div className="chip-row">
                  <button
                    type="button"
                    className="chip"
                    disabled={checking || !queue.grokConfigured}
                    onClick={() => void runGrokCheck(true)}
                  >
                    Dry-run Grok check
                  </button>
                  <button
                    type="button"
                    className="chip active"
                    disabled={checking || !queue.grokConfigured}
                    onClick={() => void runGrokCheck(false)}
                  >
                    Live Grok check
                  </button>
                  {!queue.grokConfigured && (
                    <span className="queue-hint">Set XAI_API_KEY on the server to enable polling.</span>
                  )}
                </div>
              )}
              {notice && <p className="queue-notice" role="status">{notice}</p>}
              {preview.length > 0 && <div>
                <strong>Dry-run preview · no changes saved</strong>
                <ul>{preview.map((d, index) => <li key={index}>{d.label} · {d.reason}</li>)}</ul>
              </div>}
              {!queue.candidates.length && (
                <p className="queue-empty">No pending or unverified auto-published items.</p>
              )}
              {queue.candidates.map((candidate) => {
                const options = reviewOptions(candidate, statuses);
                return (
                  <article key={candidate.id} className={`queue-card queue-${candidate.state}`}>
                    <div className="queue-card-head">
                      <strong>{candidateHeadline(candidate)}</strong>
                      <span className={`source-badge ${candidate.state === "auto_published" ? "auto" : "reported"}`}>
                        {candidate.state === "auto_published"
                          ? `Auto-detected${candidate.publishedRevision ? ` · #${candidate.publishedRevision}` : ""}`
                          : "Pending"}
                      </span>
                    </div>
                    {(!isPortalIntent(candidate) || candidate.state === "pending") && <p className="queue-reason">{candidate.decisionReason}</p>}
                    {options.hint && <p className="queue-hint">{options.hint}</p>}
                    <ul className="queue-reports">
                      {candidate.reports.map((report) => (
                        <li key={report.id}>
                          <a href={report.url} target="_blank" rel="noreferrer">
                            @{report.handle} ({report.outletLabel}) ↗
                          </a>
                          {report.certainty === "reported" && <span className="source-badge reported">Reported</span>}
                          {report.isCitationEcho && report.citedHandle && (
                            <span className="source-more">echo → @{report.citedHandle}</span>
                          )}
                          <blockquote>{report.verbatimText}</blockquote>
                        </li>
                      ))}
                    </ul>
                    {reviewError?.id === candidate.id && <p role="alert" className="banner error">{reviewError.message}</p>}
                    {workingId === candidate.id && <span role="status">Saving…</span>}
                    <div className="chip-row">
                      {candidate.state === "pending" ? (
                        <>
                          {options.label && <button
                            type="button"
                            className="chip active"
                            disabled={checking}
                            onClick={() => void actOnCandidate("approve", candidate)}
                          >
                            {options.label}
                          </button>}
                          <button
                            type="button"
                            className="chip"
                            disabled={checking}
                            onClick={() => void actOnCandidate("dismiss", candidate)}
                          >
                            Dismiss
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="chip active"
                            disabled={checking}
                            onClick={() => void actOnCandidate("verify", candidate)}
                          >
                            Verify
                          </button>
                          {session.owner && candidate.publishedRevision && (
                            <button
                              type="button"
                              className="reset"
                              disabled={checking}
                              onClick={() => void actOnCandidate("undo", candidate)}
                            >
                              Undo
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </section>
          )}

          {session.role !== "targets" && (
            <div className="change-log">
              {revision !== (history[0]?.revision ?? 0) && (
                <p>History changed. Refresh history to see the latest edits.</p>
              )}
              {!history.length && !revision && <p>No edits recorded yet.</p>}
              {history.map((item) => (
                <div key={item.revision}>
                  <strong>
                    #{item.revision} · {item.description}
                  </strong>
                  <p>
                    {item.editor} · {new Date(item.changed_at).toLocaleString()}
                  </p>
                  {session.owner && (
                    <button
                      className="chip"
                      disabled={checking}
                      onClick={async () => {
                        if (
                          !window.confirm(
                            "Restore ALL roster statuses and transfers to immediately before change #" +
                              item.revision +
                              "? This reverses that change and all later edits. History is retained.",
                          )
                        ) {
                          return;
                        }
                        try {
                          await save("restore", { before: item.revision });
                          await verify(session.key);
                        } catch (cause) {
                          setError((cause as Error).message);
                        }
                      }}
                    >
                      Restore before #{item.revision}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );

  if (drawer) {
    return <div className="editor-tools editor-tools-drawer">{content}</div>;
  }

  return (
    <details className="editor-tools">
      <summary>
        {session
          ? `Signed in · ${session.name}${reviewCount > 0 ? ` (${reviewCount} to review)` : ""}`
          : "Editor sign-in"}
      </summary>
      {content}
    </details>
  );
}
