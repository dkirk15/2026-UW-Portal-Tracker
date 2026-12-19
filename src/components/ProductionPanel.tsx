"use client";

import { useState } from "react";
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

export function ProductionPanel({ panel }: { panel: Panel }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("offense");

  return (
    <section className="production" aria-label="Returning production">
      <div className="production-head">
        <div>
          <p className="starter-kicker">Returning production</p>
          <h2>Players currently marked Back</h2>
        </div>
        <p>
          {panel.backPlayers} unique players. Totals use each player once. Purple is Back; pink is Waiting still on the table.
        </p>
      </div>
      <div className="chip-row production-tabs" role="tablist" aria-label="Production unit">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={tab === item.id ? "chip active" : "chip"}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className={tab === "offense" ? "production-pane show" : "production-pane"}>
        <ProductionGroup title="Offense" metrics={panel.offense} />
      </div>
      <div className={tab === "defense" ? "production-pane show" : "production-pane"}>
        <ProductionGroup title="Defense" metrics={panel.defense} />
      </div>
      <div className={tab === "specialTeams" ? "production-pane show" : "production-pane"}>
        <ProductionGroup title="Special teams" metrics={panel.specialTeams} />
      </div>
    </section>
  );
}

function ProductionGroup({ title, metrics }: { title: string; metrics: ProductionMetric[] }) {
  return (
    <div className="production-group">
      <h3>{title}</h3>
      <div className="metric-grid">
        {metrics.map((metric) => {
          const backPct = Math.max(0, Math.min(100, percentOf(metric.value, metric.team)));
          const waitingPct = Math.max(0, Math.min(100 - backPct, percentOf(metric.waiting, metric.team)));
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
              {departingLine(metric.departing) ? <p className="metric-detail">{departingLine(metric.departing)}</p> : null}
              {metric.detail && metric.key !== "ol-gs" ? <p className="metric-detail">{metric.detail}</p> : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}
