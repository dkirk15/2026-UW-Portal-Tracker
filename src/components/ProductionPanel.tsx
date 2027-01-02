"use client";

import { useState } from "react";
import { STATUS_META } from "@/lib/statusMeta";
import { STATUSES } from "@/lib/types";
import {
  formatPercent,
  formatStat,
  type ProductionMetric,
  type ProductionPanel as Panel,
} from "@/lib/stats";

function ProductionMeter({ metric }: { metric: ProductionMetric }) {
  const totals = { back: metric.value, waiting: metric.waiting, ...metric.departing };
  const other = metric.team - STATUSES.reduce((sum, status) => sum + totals[status], 0);
  const groups = [
    ...STATUSES.map(key => ({ key, label: STATUS_META[key].label, value: totals[key] })),
    { key: "other", label: "Other", value: other },
  ].filter(group => group.value !== 0);

  // Net rushing yards can be negative. Size the bar by positive totals and keep signed values in the key.
  return (
    <>
      <div className="meter" aria-hidden="true">
        {groups.filter(group => group.value > 0).map(group => (
          <span key={group.key} className={`meter-${group.key}`} style={{ flexGrow: group.value }} />
        ))}
      </div>
      <div className="meter-key">
        {groups.map(group => (
          <span key={group.key}>
            {group.value > 0 && <i className={`meter-${group.key}`} aria-hidden="true" />}
            {group.label} {formatStat(group.value)}
          </span>
        ))}
      </div>
      {groups.some(group => group.value < 0) && <p className="metric-detail">Bar shows positive totals only.</p>}
    </>
  );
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
          const { graduating, draft, portal } = metric.departing;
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
              <ProductionMeter metric={metric} />
              {metric.detail && metric.key !== "ol-gs" ? <p className="metric-detail">{metric.detail}</p> : null}
              {metric.departingPlayers.length > 0 && (
                <p className="metric-departing">Departing · {formatStat(graduating + draft + portal)}</p>
              )}
              {metric.departingPlayers.map(player => (
                <div className="metric-player" key={player.id}>
                  <div>
                    <button type="button" onClick={() => onStats(player.id)}>{player.name}</button>
                    <span className={`source-badge status-${player.status}`}>{STATUS_META[player.status].label}</span>
                    {reported.has(player.id) && <span className="source-badge reported">Reported</span>}
                  </div>
                  <p className="metric-detail">{player.detail}</p>
                </div>
              ))}
            </article>
          );
        })}
      </div>
    </div>
  );
}
