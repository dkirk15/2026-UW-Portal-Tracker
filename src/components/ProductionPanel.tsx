"use client";

import { useState } from "react";
import { STATUS_META } from "@/lib/statusMeta";
import {
  formatPercent,
  formatStat,
  percentOf,
  type DepartingProduction,
  type ProductionMetric,
  type ProductionPanel as Panel,
} from "@/lib/stats";

function departingLine(departing: DepartingProduction | undefined): string | null {
  if (!departing) return null;
  const parts = [
    departing.graduating > 0 ? `${formatStat(departing.graduating)} Grad` : "",
    departing.draft > 0 ? `${formatStat(departing.draft)} Draft` : "",
    departing.portal > 0 ? `${formatStat(departing.portal)} Portal` : "",
  ].filter(Boolean);
  if (parts.length === 0) return null;
  const total = departing.graduating + departing.draft + departing.portal;
  return `Departing: ${formatStat(total)} (${parts.join(", ")})`;
}

const TABS = [
  { id: "offense", label: "Offense" },
  { id: "defense", label: "Defense" },
  { id: "specialTeams", label: "Special teams" },
] as const;

export type ProductionTab = (typeof TABS)[number]["id"];

type PlayerDetails = { reported: ReadonlySet<string>; onStats: (id: string) => void };

export function ProductionPanel({
  panel,
  reported,
  onStats,
  activeTab,
  onTabChange,
  hideTabs = false,
}: {
  panel: Panel;
  activeTab?: ProductionTab;
  onTabChange?: (tab: ProductionTab) => void;
  hideTabs?: boolean;
} & PlayerDetails) {
  const [internalTab, setInternalTab] = useState<ProductionTab>("offense");
  const tab = activeTab ?? internalTab;
  const selectTab = (next: ProductionTab) => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  return (
    <section className="production" aria-label="Returning production">
      {!hideTabs && (
        <div className="segmented production-tabs" role="tablist" aria-label="Production unit">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => selectTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
      {TABS.map(({ id, label }) => (
        <div key={id} className={tab === id ? "production-pane show" : "production-pane"}>
          <ProductionGroup title={label} metrics={panel[id]} reported={reported} onStats={onStats} />
        </div>
      ))}
    </section>
  );
}

function ProductionGroup({ title, metrics, reported, onStats }: { title: string; metrics: ProductionMetric[] } & PlayerDetails) {
  return (
    <div className="production-group">
      <h3>{title}</h3>
      <div className="metric-grid">
        {metrics.map((metric) => {
          const backPct = Math.max(0, Math.min(100, percentOf(metric.value, metric.team)));
          const waitingPct = Math.max(0, Math.min(100 - backPct, percentOf(metric.waiting, metric.team)));
          const departures = metric.departingReceivers?.length === 1 ? null : departingLine(metric.departing);
          return (
            <article key={metric.key} className={`metric-card${metric.key === "ol-gs" || metric.key === "off-snaps" || metric.key === "def-snaps" ? " wide" : ""}`}>
              <p className="metric-label">{metric.label}</p>
              <p className="metric-value">{formatStat(metric.value)}</p>
              <p className="metric-share">
                {metric.key === "ol-gs"
                  ? metric.detail
                  : metric.key === "off-snaps" || metric.key === "def-snaps"
                    ? `${formatPercent(metric.value, metric.team)} of listed players' PFF snaps (${formatStat(metric.team)})`
                    : `${formatPercent(metric.value, metric.team)} of 2026 UW total (${formatStat(metric.team)})`}
              </p>
              <div className="meter" aria-hidden="true">
                <span className="meter-back" style={{ width: `${backPct}%` }} />
                <span className="meter-waiting" style={{ width: `${waitingPct}%` }} />
              </div>
              {metric.waiting > 0 ? (
                <p className="metric-detail">{formatStat(metric.waiting)} more if Waiting players return</p>
              ) : null}
              {metric.detail && metric.key !== "ol-gs" ? <p className="metric-detail">{metric.detail}</p> : null}
              {departures && <p className="metric-detail">{departures}</p>}
              {metric.departingReceivers?.map(player => (
                <div className="receiver-departure" key={player.id}>
                  <div>
                    <button type="button" onClick={() => onStats(player.id)}>{player.name}</button>
                    <span className={`source-badge status-${player.status}`}>{STATUS_META[player.status].label}</span>
                    {reported.has(player.id) && <span className="source-badge reported">Reported</span>}
                  </div>
                  <p className="metric-detail">{player.receptions} rec · {formatStat(player.yards)} yards · {player.tds} TD</p>
                </div>
              ))}
            </article>
          );
        })}
      </div>
    </div>
  );
}
