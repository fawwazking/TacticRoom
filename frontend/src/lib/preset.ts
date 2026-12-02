import type { Formation, PlayerMarker } from "@/types";

// decisions.md D05 — canonical preset table. Slot order is stable for a
// tactic's lifetime; server and FE share this exact table.
const PRESETS: Record<Formation, Array<[number, number]>> = {
  "4-3-3": [
    [10, 50],
    [25, 18],
    [25, 39],
    [25, 61],
    [25, 82],
    [47, 27],
    [43, 50],
    [47, 73],
    [72, 18],
    [78, 50],
    [72, 82],
  ],
  "4-4-2": [
    [10, 50],
    [25, 18],
    [25, 39],
    [25, 61],
    [25, 82],
    [50, 17],
    [50, 39],
    [50, 61],
    [50, 83],
    [76, 35],
    [76, 65],
  ],
};

/**
 * Build a preset marker set that preserves each slot's existing identity
 * (marker_id / shirt_number / label). Used when the owner confirms a
 * formation change. `prev` supplies stable identity by slot index.
 */
export function presetPlayers(
  formation: Formation,
  prev?: PlayerMarker[],
): PlayerMarker[] {
  return PRESETS[formation].map(([x, y], i) => {
    const old = prev?.[i];
    return {
      marker_id: old?.marker_id ?? `marker_slot_${i + 1}`,
      shirt_number: old?.shirt_number ?? i + 1,
      label: old?.label ?? `Pemain ${i + 1}`,
      x,
      y,
    };
  });
}

/** Fresh marker identity for a brand-new tactic (labels Pemain 1..11, numbers 1..11). */
export function newTacticPlayers(formation: Formation): PlayerMarker[] {
  return presetPlayers(formation);
}

export const FORMATIONS: Formation[] = ["4-3-3", "4-4-2"];
export const MAX_ARROWS = 20;
export const MAX_COMMENT = 1000;
export const MAX_INSTRUCTIONS = 5000;
export const MAX_TEAM_NAME = 60;
