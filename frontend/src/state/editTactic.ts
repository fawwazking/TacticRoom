import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  useReducer,
  useCallback,
  useEffect,
  useMemo,
} from "react";
import type {
  Arrow,
  Formation,
  Phase,
  Tactic,
} from "@/types";
import type { TacticApi, TacticPatch } from "@/api/http-api";
import { ApiRequestError } from "@/api/api-error";
import { presetPlayers, MAX_ARROWS } from "@/lib/preset";

export type SaveState = "saved" | "unsaved" | "saving" | "failed";
export type Tool = "select" | "arrow";
export type EditorTab = "tactic" | "player";

export interface TacticEditState {
  baseline: Tactic | null;
  dirty: Set<string>;
  generation: number;
  inFlightId: string | null;
  saveState: SaveState;
  conflict: boolean;
  flash: string | null;
}

type Act =
  | { type: "SET_TACTIC"; tactic: Tactic }
  | { type: "MOVE"; id: string; x: number; y: number }
  | { type: "METADATA"; field: "title" | "phase" | "instructions"; value: string | Phase }
  | { type: "SET_FORMATION"; formation: Formation }
  | { type: "ADD_ARROW"; arrow: Arrow }
  | { type: "REMOVE_ARROW"; arrowId: string }
  | { type: "COMMIT_INFLIGHT"; id: string }
  | { type: "ACKNOWLEDGE"; id: string; tactic: Tactic }
  | { type: "SAVE_FAILED" }
  | { type: "CONFLICT" }
  | { type: "REBASE"; tactic: Tactic }
  | { type: "FLASH"; id: string | null };

export const EMPTY_STATE: TacticEditState = {
  baseline: null,
  dirty: new Set(),
  generation: 0,
  inFlightId: null,
  saveState: "saved",
  conflict: false,
  flash: null,
};

function reducer(s: TacticEditState, a: Act): TacticEditState {
  switch (a.type) {
    case "SET_TACTIC":
      return { ...EMPTY_STATE, baseline: a.tactic, generation: s.generation + 1 };
    case "MOVE": {
      if (!s.baseline) return s;
      const players = s.baseline.players.map((p) =>
        p.marker_id === a.id ? { ...p, x: a.x, y: a.y } : p,
      );
      const dirty = new Set(s.dirty);
      dirty.add("players");
      return {
        ...s,
        baseline: { ...s.baseline, players },
        dirty,
        generation: s.generation + 1,
        saveState: s.inFlightId ? s.saveState : "unsaved",
      };
    }
    case "METADATA": {
      if (!s.baseline) return s;
      const { field, value } = a;
      const dirty = new Set(s.dirty);
      dirty.add(field);
      const baseline =
        field === "title"
          ? { ...s.baseline, title: value as string }
          : field === "phase"
            ? { ...s.baseline, phase: value as Phase }
            : { ...s.baseline, instructions: value as string };
      return {
        ...s,
        baseline,
        dirty,
        generation: s.generation + 1,
        saveState: "unsaved",
      };
    }
    case "SET_FORMATION": {
      if (!s.baseline) return s;
      const players = presetPlayers(a.formation, s.baseline.players);
      const dirty = new Set(s.dirty);
      dirty.add("formation");
      dirty.add("players");
      return {
        ...s,
        baseline: { ...s.baseline, formation: a.formation, players },
        dirty,
        generation: s.generation + 1,
        saveState: "unsaved",
      };
    }
    case "ADD_ARROW": {
      if (!s.baseline || s.baseline.arrows.length >= MAX_ARROWS) return s;
      const arrows = [...s.baseline.arrows, a.arrow];
      const dirty = new Set(s.dirty);
      dirty.add("arrows");
      return {
        ...s,
        baseline: { ...s.baseline, arrows },
        dirty,
        generation: s.generation + 1,
        saveState: "unsaved",
      };
    }
    case "REMOVE_ARROW": {
      if (!s.baseline) return s;
      const arrows = s.baseline.arrows.filter((ar) => ar.arrow_id !== a.arrowId);
      const dirty = new Set(s.dirty);
      dirty.add("arrows");
      return {
        ...s,
        baseline: { ...s.baseline, arrows },
        dirty,
        generation: s.generation + 1,
        saveState: "unsaved",
      };
    }
    case "COMMIT_INFLIGHT":
      return { ...s, inFlightId: a.id, saveState: "saving" };
    case "ACKNOWLEDGE": {
      // Mark the dirty fields covered by this request as saved. A request
      // never clears dirty fields created after it was dequeued.
      const dirty = new Set(s.dirty);
      if (s.inFlightId === a.id) {
        dirty.delete("title");
        dirty.delete("phase");
        dirty.delete("instructions");
        dirty.delete("formation");
        dirty.delete("players");
        dirty.delete("arrows");
      }
      const hasPending = dirty.size > 0 || s.inFlightId !== null;
      return {
        ...s,
        inFlightId: null,
        dirty,
        saveState: hasPending ? "unsaved" : "saved",
        baseline: a.tactic,
      };
    }
    case "SAVE_FAILED":
      return { ...s, inFlightId: null, saveState: "failed" };
    case "CONFLICT":
      return { ...s, inFlightId: null, saveState: "failed", conflict: true };
    case "REBASE":
      return {
        ...s,
        baseline: a.tactic,
        dirty: new Set(),
        inFlightId: null,
        conflict: false,
        saveState: "saved",
        generation: s.generation + 1,
      };
    case "FLASH":
      return { ...s, flash: a.id };
    default:
      return s;
  }
}

export function useTacticEdit(tacticId: string, api: TacticApi) {
  const [state, dispatch] = useReducer(reducer, EMPTY_STATE);
  const queryClient = useQueryClient();
  const getQuery = useQuery({
    queryKey: ["tactic", tacticId],
    queryFn: () => api.getTactic(tacticId),
    retry: (_n, e) =>
      !(e instanceof ApiRequestError) ||
      (e.status !== 404 && e.status !== 403 && e.status !== 401),
    refetchOnWindowFocus: false,
  });

  // Initialize local state from the REST snapshot.
  useEffect(() => {
    if (getQuery.data) dispatch({ type: "SET_TACTIC", tactic: getQuery.data });
  }, [getQuery.data]);

  // ---- mutations (one in-flight per tactic, CAS base_version) ----
  const patchMutation = useMutation({
    mutationFn: async (p: TacticPatch) => {
      const res = await api.patchTactic(tacticId, p);
      return res;
    },
    onMutate: (p) => {
      dispatch({ type: "COMMIT_INFLIGHT", id: p.client_mutation_id });
    },
    onSuccess: (res) => {
      dispatch({ type: "ACKNOWLEDGE", id: res.client_mutation_id, tactic: res.tactic });
      queryClient.setQueryData(["tactic", tacticId], res.tactic);
    },
    onError: (e: unknown) => {
      if (e instanceof ApiRequestError && e.isConflict && e.currentTactic) {
        dispatch({ type: "CONFLICT" });
      } else {
        dispatch({ type: "SAVE_FAILED" });
      }
    },
  });

  const shareMutation = useMutation({
    mutationFn: async (p: { base_version: number; client_mutation_id: string }) =>
      api.shareTactic(tacticId, p),
    onMutate: (p) => {
      dispatch({ type: "COMMIT_INFLIGHT", id: p.client_mutation_id });
    },
    onSuccess: (res) => {
      dispatch({ type: "ACKNOWLEDGE", id: res.client_mutation_id, tactic: res.tactic });
      queryClient.setQueryData(["tactic", tacticId], res.tactic);
    },
    onError: (e: unknown) => {
      if (e instanceof ApiRequestError && e.isConflict) {
        dispatch({ type: "CONFLICT" });
      } else {
        dispatch({ type: "SAVE_FAILED" });
      }
    },
  });

  // ---- action helpers ----
  const dirtyFields = useMemo(
    () =>
      [...state.dirty]
        .filter((f) => f !== "arrowDraft")
        .map((f) =>
          f === "title"
            ? state.baseline?.title
            : f === "phase"
              ? state.baseline?.phase
              : f === "instructions"
                ? state.baseline?.instructions
                : f === "formation"
                  ? state.baseline?.formation
                  : f === "players"
                    ? state.baseline?.players
                    : f === "arrows"
                      ? state.baseline?.arrows
                      : undefined,
        )
        .filter((v) => v !== undefined),
    [state.dirty, state.baseline],
  );

  const canSave = state.dirty.size > 0 && !state.conflict;

  const doPatch = useCallback(
    (includeMetadata: boolean) => {
      const b = state.baseline;
      if (!b || state.inFlightId) return;
      const patch: TacticPatch = {
        base_version: b.version,
        client_mutation_id: crypto.randomUUID(),
      };
      if (state.dirty.has("title") && includeMetadata) patch.title = b.title;
      if (state.dirty.has("phase") && includeMetadata) patch.phase = b.phase;
      if (state.dirty.has("instructions") && includeMetadata) {
        patch.instructions = b.instructions;
      }
      if (state.dirty.has("formation")) {
        patch.formation = b.formation;
        patch.players = b.players;
      } else if (state.dirty.has("players")) {
        patch.players = b.players;
      }
      if (state.dirty.has("arrows")) patch.arrows = b.arrows;
      // no-op guard: only send if there's something
      if (
        patch.title === undefined &&
        patch.phase === undefined &&
        patch.instructions === undefined &&
        patch.formation === undefined &&
        patch.players === undefined &&
        patch.arrows === undefined
      )
        return;
      patchMutation.mutate(patch);
    },
    [state.baseline, state.dirty, state.inFlightId, patchMutation],
  );

  // Save button: flush metadata + positions (all dirty) at once.
  const save = useCallback(() => {
    if (!canSave || state.inFlightId) return;
    doPatch(true);
  }, [canSave, state.inFlightId, doPatch]);

  // Position/arrow gesture-end: flush only the positional fields.
  const flushPositions = useCallback(() => {
    if (state.inFlightId) return;
    const hasPos =
      state.dirty.has("players") ||
      state.dirty.has("arrows") ||
      state.dirty.has("formation");
    if (!hasPos) return;
    doPatch(false);
  }, [state.dirty, state.inFlightId, doPatch]);

  const share = useCallback(() => {
    if (state.inFlightId) return;
    const b = state.baseline;
    if (!b) return;
    shareMutation.mutate({
      base_version: b.version,
      client_mutation_id: crypto.randomUUID(),
    });
  }, [state.inFlightId, state.baseline, shareMutation]);

  const undo = useCallback(() => {
    // ponytail: local undo = revert to the last acknowledged baseline.
    // Not a version-restore (P1); only clears unacknowledged overlay.
    if (getQuery.data) dispatch({ type: "REBASE", tactic: getQuery.data });
  }, [getQuery.data]);

  const rebase = useCallback(() => {
    if (getQuery.data) dispatch({ type: "REBASE", tactic: getQuery.data });
  }, [getQuery.data]);

  const addArrow = useCallback(
    (coords: Omit<Arrow, "arrow_id">) => {
      const arrow: Arrow = {
        arrow_id: crypto.randomUUID(),
        start_x: coords.start_x,
        start_y: coords.start_y,
        end_x: coords.end_x,
        end_y: coords.end_y,
      };
      dispatch({ type: "ADD_ARROW", arrow });
    },
    [],
  );

  const removeArrow = useCallback(
    (id: string) => {
      dispatch({ type: "REMOVE_ARROW", arrowId: id });
    },
    [],
  );

  const movePlayer = useCallback(
    (id: string, x: number, y: number) => {
      dispatch({ type: "MOVE", id, x, y });
    },
    [],
  );
  const endMove = useCallback(() => {
    flushPositions();
  }, [flushPositions]);

  const setMetadata = useCallback(
    (field: "title" | "instructions", value: string) => {
      dispatch({ type: "METADATA", field, value });
    },
    [],
  );
  const setPhase = useCallback(
    (value: Phase) => {
      dispatch({ type: "METADATA", field: "phase", value });
    },
    [],
  );
  const setFormation = useCallback(
    (formation: Formation) => {
      dispatch({ type: "SET_FORMATION", formation });
    },
    [],
  );

  return {
    state,
    query: getQuery,
    save,
    share,
    undo,
    rebase,
    addArrow,
    removeArrow,
    movePlayer,
    endMove,
    setMetadata,
    setPhase,
    setFormation,
    canSave,
    isSaving: state.inFlightId !== null,
    conflict: state.conflict,
    saveState: state.saveState,
    baseline: state.baseline,
    dirtyFields,
    refetch: getQuery.refetch,
  };
}
