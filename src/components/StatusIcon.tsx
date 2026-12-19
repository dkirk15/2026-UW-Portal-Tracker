import type { Status } from "@/lib/types";

export function StatusIcon({ status }: { status: Status }) {
  if (status === "graduating") {
    return (
      <svg className="status-icon" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
        <path d="M6 1.2 11.2 3.6 6 6 0.8 3.6Z" fill="currentColor" />
        <path d="M3.1 5.1v2.1c0 .9 1.3 1.6 2.9 1.6s2.9-.7 2.9-1.6V5.1" fill="none" stroke="currentColor" strokeWidth="1.1" />
        <path d="M10.4 3.8v3.1" stroke="currentColor" strokeWidth="1.1" />
        <circle cx="10.4" cy="7.4" r="0.7" fill="currentColor" />
      </svg>
    );
  }
  if (status === "draft") {
    return (
      <svg className="status-icon" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
        <path
          d="M6 1.1 10.4 2.6v3.3c0 2.3-1.8 3.9-4.4 4.9C3.4 9.8 1.6 8.2 1.6 5.9V2.6Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.15"
        />
        <path d="M6 3.3 6.7 5h1.8L7.1 6.1l.5 1.8L6 6.9 4.4 7.9l.5-1.8L3.5 5h1.8Z" fill="currentColor" />
      </svg>
    );
  }
  if (status === "portal") {
    return (
      <svg className="status-icon" viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
        <path d="M2 2.2h5.1v7.6H2Z" fill="none" stroke="currentColor" strokeWidth="1.15" />
        <path d="M6.2 6h4.1M8.4 4.1 10.5 6 8.4 7.9" fill="none" stroke="currentColor" strokeWidth="1.15" />
      </svg>
    );
  }
  return null;
}
