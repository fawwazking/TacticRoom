import { describe, it, expect } from "vitest";
import { presetPlayers, newTacticPlayers } from "@/lib/preset";
import type { PlayerMarker } from "@/types";

// Logic checks for the canonical formation preset (decisions.md D05).
// These guard the invariant the editor depends on: changing formation moves
// players but preserves identity, and a new tactic gets stable slot numbers.

describe("presetPlayers", () => {
  it("returns 11 markers with canonical 4-3-3 positions for a new tactic", () => {
    const players = newTacticPlayers("4-3-3");
    expect(players).toHaveLength(11);
    expect(players[0]).toMatchObject({ x: 10, y: 50, shirt_number: 1, label: "Pemain 1" });
    expect(players[4]).toMatchObject({ x: 25, y: 82 });
    expect(players[9]).toMatchObject({ x: 78, y: 50, shirt_number: 10 });
  });

  it("keeps 4-4-2 preset distinct from 4-3-3 in the midfield/forward rows", () => {
    const p433 = newTacticPlayers("4-3-3");
    const p442 = newTacticPlayers("4-4-2");
    // slot 6 (a mid) differs between the two presets
    expect(p433[5]).not.toEqual(p442[5]);
    expect(p442[5]).toMatchObject({ x: 50, y: 17 });
  });

  it("preserves marker_id / shirt_number / label when switching formations", () => {
    const prev: PlayerMarker[] = newTacticPlayers("4-3-3").map((p, i) => ({
      ...p,
      marker_id: `m${i + 1}`,
      shirt_number: i + 1,
      label: `Pemain ${i + 1}`,
    }));
    const next = presetPlayers("4-4-2", prev);
    expect(next).toHaveLength(11);
    // Identity must survive the preset change.
    next.forEach((p, i) => {
      expect(p.marker_id).toBe(prev[i].marker_id);
      expect(p.shirt_number).toBe(prev[i].shirt_number);
      expect(p.label).toBe(prev[i].label);
    });
    // But positions follow the new preset.
    expect(next[5]).toMatchObject({ x: 50, y: 17 });
  });
});
