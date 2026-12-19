import type { Status } from "./types";

export type StatusMeta = {
  label: string;
  cardLabel: string;
  compactLabel: string;
  microLabel: string;
  legendDesc: string;
};

export const STATUS_META: Record<Status, StatusMeta> = {
  back: {
    label: "Back",
    cardLabel: "Back",
    compactLabel: "Back",
    microLabel: "BACK",
    legendDesc: "Returning",
  },
  waiting: {
    label: "Waiting",
    cardLabel: "Waiting",
    compactLabel: "Waiting",
    microLabel: "WAIT",
    legendDesc: "Pending",
  },
  graduating: {
    label: "Graduating",
    cardLabel: "Grad",
    compactLabel: "Grad",
    microLabel: "GRAD",
    legendDesc: "Out of eligibility",
  },
  draft: {
    label: "NFL Draft",
    cardLabel: "NFL Draft",
    compactLabel: "Draft",
    microLabel: "DRAFT",
    legendDesc: "Pro draft",
  },
  portal: {
    label: "Portal out",
    cardLabel: "Portal",
    compactLabel: "Portal out",
    microLabel: "PORTAL",
    legendDesc: "Leaving UW via the portal",
  },
  unmarked: {
    label: "Unmarked",
    cardLabel: "Unmarked",
    compactLabel: "Unmarked",
    microLabel: "—",
    legendDesc: "No report",
  },
};

export const ROSTER_STATUSES = ["back", "waiting", "unmarked"] as const;
export const DEPARTING_STATUSES = ["graduating", "draft", "portal"] as const;

export const SEEDED_GRADUATING_IDS = [
  "geirean-hatchett",
  "drew-azzopardi",
  "isaiah-ward",
  "jacob-manu",
  "hunter-green",
] as const;
