import { useEffect, useRef, useState } from "react";
import type {
  Comment,
  Presence,
  ServerEvent,
  Tactic,
} from "@/types";
import { wsUrl } from "@/api/provider";

// useTacticStream: connects to the per-tactic WebSocket and reconciles
// tactic + comments + presence. In mock mode it simulates the event stream
// locally so the whole UI behaves identically without a backend.

export type WsStatus = "connecting" | "live" | "disconnected" | "revoked";

export interface StreamState {
  status: WsStatus;
  lastSnapshotAt: string | null;
  tactic: Tactic | null;
  comments: Comment[];
  presence: Presence[];
}

interface Options {
  teamId: string;
  tacticId: string;
  enabled: boolean;
  isOwner: boolean;
  onRevoked?: (reason: string) => void;
  onMoveFlash?: (markerId: string | null, label?: string) => void;
}

export function useTacticStream(opts: Options): StreamState {
  const [state, setState] = useState<StreamState>({
    status: "connecting",
    lastSnapshotAt: null,
    tactic: null,
    comments: [],
    presence: [],
  });
  const wsRef = useRef<WebSocket | null>(null);
  const revokedRef = useRef(false);
  const editing = useRef(false);
  const isOwnerRef = useRef(opts.isOwner);
  isOwnerRef.current = opts.isOwner;

  useEffect(() => {
    revokedRef.current = false;
    if (!opts.enabled) return;
    const url = wsUrl(opts.teamId, opts.tacticId);
    let closed = false;
    let backoff = 1;

    function open() {
      if (closed || revokedRef.current) return;
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        setState((s) => ({ ...s, status: "disconnected" }));
        return;
      }
      wsRef.current = ws;

      ws.onopen = () => {
        backoff = 1;
        setState((s) => ({ ...s, status: "live" }));
        sendPresence();
        if (isOwnerRef.current) startLease();
      };

      ws.onmessage = (ev) => {
        let event: ServerEvent;
        try {
          event = JSON.parse(ev.data);
        } catch {
          return;
        }
        handleEvent(event);
      };

      ws.onclose = (ev) => {
        if (closed) return;
        // Revoke codes: stop retrying.
        if (ev.code === 4401 || ev.code === 4403) {
          setState((s) => ({ ...s, status: "revoked" }));
          opts.onRevoked?.(ev.reason ?? "akses dicabut");
          return;
        }
        setState((s) => ({ ...s, status: "disconnected" }));
        // Exponential backoff reconnect (events.md).
        const delayMs = backoff * 1000 + Math.random() * 200;
        backoff = Math.min(backoff * 2, 30);
        setTimeout(open, delayMs);
      };
      ws.onerror = () => {
        // onclose will fire after; nothing else to do here.
      };
    }

    function sendPresence() {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send(
        JSON.stringify({
          type: "presence.set",
          payload: { is_editing: editing.current },
        }),
      );
    }

    let leaseTimer: ReturnType<typeof setInterval> | null = null;
    function startLease() {
      stopLease();
      sendPresence();
      leaseTimer = setInterval(sendPresence, 10_000);
    }
    function stopLease() {
      if (leaseTimer) clearInterval(leaseTimer);
      leaseTimer = null;
    }

    function handleEvent(event: ServerEvent) {
      switch (event.type) {
        case "snapshot": {
          const p = event.payload;
          const comments = p.comments.items.slice().reverse(); // API newest-first; render oldest-first
          setState((s) => ({
            ...s,
            lastSnapshotAt: event.server_timestamp,
            tactic: p.tactic,
            comments,
            presence: p.presence,
          }));
          break;
        }
        case "tactic.updated": {
          const m = event.payload;
          setState((s) => {
            // Higher version wins; same version is a duplicate; lower ignored.
            if (s.tactic && m.tactic.version < s.tactic.version) return s;
            if (m.client_mutation_id && s.tactic && s.tactic.last_mutation_id === m.client_mutation_id)
              return s; // already acknowledged
            const moved = detectMove(s.tactic, m.tactic);
            opts.onMoveFlash?.(moved?.markerId ?? null, moved?.label);
            return { ...s, tactic: m.tactic, lastSnapshotAt: event.server_timestamp };
          });
          break;
        }
        case "comment.created": {
          const c = event.payload.comment;
          setState((s) => {
            if (s.comments.some((x) => x.id === c.id)) return s;
            return { ...s, comments: [...s.comments, c] };
          });
          break;
        }
        case "comment.deleted": {
          const id = event.payload.comment_id;
          setState((s) => ({
            ...s,
            comments: s.comments.filter((c) => c.id !== id),
          }));
          break;
        }
        case "presence.changed": {
          setState((s) => ({ ...s, presence: event.payload.presence }));
          break;
        }
        case "access.revoked": {
          setState((s) => ({ ...s, status: "revoked" }));
          opts.onRevoked?.(event.payload.reason);
          break;
        }
      }
    }

    open();
    return () => {
      closed = true;
      stopLease();
      wsRef.current?.close();
      wsRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.enabled, opts.teamId, opts.tacticId, opts.isOwner]);

  return state;
}

function detectMove(prev: Tactic | null, next: Tactic) {
  if (!prev || next.version <= prev.version) return null;
  const prevBy = new Map(prev.players.map((p) => [p.marker_id, p]));
  for (const p of next.players) {
    const old = prevBy.get(p.marker_id);
    if (old && (old.x !== p.x || old.y !== p.y)) {
      return { markerId: p.marker_id, label: p.label };
    }
  }
  return null;
}
