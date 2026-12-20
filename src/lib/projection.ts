import { APPEARANCES } from "./roster";
import { POSITIONS, type Arrival } from "./portal";
import { SQUAD, SIGNEES, room, SIGNING } from "./squad";
import type { StatusMap } from "./types";

export type Candidate = {
  id: string;
  name: string;
  position: string;
  label: string;
  source?: string;
};

const slots: Record<string, string[]> = {
  QB: ["QB"], RB: ["RB"], WR: ["WR1", "WR2", "WR3"], TE: ["TE"],
  OL: ["LT", "LG", "C", "RG", "RT"], EDGE: ["EDGE1", "EDGE2"], DL: ["DT1", "DT2"],
  LB: ["LB1", "LB2"], CB: ["CB1", "CB2", "NICKEL"], S: ["S1", "S2"], ST: ["FG", "P", "LS"],
};

export function project(statuses: StatusMap, arrivals: Arrival[], waiting: boolean, picks: Record<string, string>) {
  const people: Candidate[] = [
    ...SQUAD.filter(({ id }) => {
      const status = statuses[id] ?? "waiting";
      return status === "back" || (waiting && status === "waiting");
    }).map((p) => ({ ...p, label: statuses[p.id] === "back" ? "Back" : "Waiting" })),
    ...arrivals.map((p) => ({ id: "transfer-" + p.id, name: p.name, position: p.position,
      label: p.stage + " · " + p.school, source: p.source })),
    ...SIGNEES.map((p) => ({ ...p, label: "Signed · Freshman", source: SIGNING })),
  ];
  return POSITIONS.map((position) => {
    const candidates = people.filter((p) => room(p.position) === position);
    const used = new Set<string>();
    const spots = slots[position].map((group) => {
      const choices = candidates.filter((p) => position !== "ST" || p.position === "ST" ||
        p.position === (group === "FG" ? "PK" : group));
      const selected = choices.find((p) => p.id === picks[group] && !used.has(p.id));
      if (selected) used.add(selected.id);
      return { group, choices, selected };
    });
    for (const spot of spots) {
      if (spot.selected) continue;
      const depth = APPEARANCES.filter((a) => a.group === spot.group);
      for (const a of depth) {
        const player = spot.choices.find((p) => p.id === a.playerId && !used.has(p.id));
        if (!player) continue;
        spot.selected = player;
        used.add(player.id);
        break;
      }
    }
    return { position, candidates, spots, reserves: candidates.filter((p) => !used.has(p.id)) };
  });
}
