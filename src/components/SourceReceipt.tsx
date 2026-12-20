"use client";

import { inferSourceFromUrl, normalizeCitations, type EvidenceMeta } from "@/lib/sources";

function formatShortDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(iso) ? "UTC" : "America/Los_Angeles",
  });
}

export function SourceReceipt({
  meta,
  fallbackUrl,
  compact = false,
}: {
  meta?: EvidenceMeta | null;
  fallbackUrl?: string | null;
  compact?: boolean;
}) {
  const citations = meta?.citations?.length
    ? meta.citations
    : fallbackUrl
      ? normalizeCitations([], fallbackUrl)
      : [];
  if (!citations.length && !fallbackUrl) return null;

  const primary = citations[0];
  const extras = citations.slice(1);
  const inferred = fallbackUrl ? inferSourceFromUrl(fallbackUrl) : null;
  const primaryLabel =
    meta?.sourceLabel || primary?.label || inferred?.label || "Source";
  const primaryUrl = primary?.url || fallbackUrl || "";
  const dateLabel = formatShortDate(meta?.reportedAt ?? primary?.postedAt);

  if (compact) {
    const account = primaryLabel.match(/^(@\w+)( \(.+\))$/);
    return (
      <span className="source-receipt-compact">
        {meta?.certainty === "confirmed" && <span className="source-badge official">Confirmed</span>}
        {meta?.certainty === "reported" && <span className="source-badge reported">Reported</span>}
        {meta?.verifiedBy === "auto" && (
          <span className="source-badge auto">
            Auto{citations.length > 1 ? ` · ${citations.length}` : ""}
          </span>
        )}
        {primaryUrl && (
          <a href={primaryUrl} target="_blank" rel="noreferrer" title={account ? primaryLabel : undefined}>
            {account ? <>{account[1]}<span className="source-outlet">{account[2]}</span></> : primaryLabel} ↗
          </a>
        )}
        {extras.length > 0 && <span className="source-more">+{extras.length}</span>}
      </span>
    );
  }

  return (
    <div className="source-receipt">
      <div className="source-receipt-badges">
        {meta?.certainty === "confirmed" && <span className="source-badge official">Confirmed</span>}
        {meta?.certainty === "reported" && <span className="source-badge reported">Reported</span>}
        {meta?.sourceTier === "official" && <span className="source-badge official">Official</span>}
        {meta?.verifiedBy === "auto" && (
          <span className="source-badge auto">
            Auto-detected{citations.length > 1 ? ` · ${citations.length} sources` : ""}
          </span>
        )}
        {dateLabel && <span className="source-date">{dateLabel}</span>}
      </div>
      <div className="source-receipt-links">
        {citations.map((citation) => (
          <a key={citation.url} href={citation.url} target="_blank" rel="noreferrer">
            {citation === primary ? primaryLabel : citation.label || inferSourceFromUrl(citation.url).label} ↗
          </a>
        ))}
      </div>
    </div>
  );
}
