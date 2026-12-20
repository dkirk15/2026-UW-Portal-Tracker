"use client";

import { StatusIcon } from "@/components/StatusIcon";
import { DEPARTING_STATUSES, ROSTER_STATUSES, STATUS_META } from "@/lib/statusMeta";
import type { Status } from "@/lib/types";

export function StatusPicker({
  value,
  disabled,
  variant,
  onPick,
}: {
  value: Status;
  disabled?: boolean;
  variant: "sheet" | "drawer";
  onPick: (status: Status) => void;
}) {
  const buttonClass = variant === "sheet" ? "sheet-option" : "drawer-status-btn";
  return (
    <div className={`status-picker status-picker-${variant}`}>
      <p className="status-picker-label">Roster status</p>
      <div className="status-picker-grid status-picker-grid-roster" role="group" aria-label="Roster status">
        {ROSTER_STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            className={`${buttonClass} status-${status}${value === status ? " current" : ""}`}
            aria-pressed={value === status}
            disabled={disabled}
            onClick={() => onPick(status)}
          >
            {STATUS_META[status].label}
          </button>
        ))}
      </div>
      <p className="status-picker-label">Departing</p>
      <div className="status-picker-grid" role="group" aria-label="Departing">
        {DEPARTING_STATUSES.map((status) => (
          <button
            key={status}
            type="button"
            className={`${buttonClass} status-${status}${value === status ? " current" : ""}`}
            aria-pressed={value === status}
            disabled={disabled}
            onClick={() => onPick(status)}
          >
            <StatusIcon status={status} />
            {STATUS_META[status].label}
          </button>
        ))}
      </div>
    </div>
  );
}
