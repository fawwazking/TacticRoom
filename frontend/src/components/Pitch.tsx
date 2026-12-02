import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Arrow, PlayerMarker } from "@/types";

// Pitch is a pure renderer of the shared relative coordinates (0–100). It is
// the single source of truth for position display: drag, X/Y input, arrow
// buttons and the viewer all feed the same `players` array, so they agree on
// every screen. No pixel coordinates are stored — only percentages.

const VB_W = 100;
const VB_H = 64;
const M = 3; // view-box padding so markers/arrows never clip at the edge

const toVb = (x: number, y: number) => ({
  cx: M + (x / 100) * VB_W,
  cy: M + (y / 100) * VB_H,
});

export interface PitchEditHandlers {
  onSelect(markerId: string): void;
  onDragChange?(markerId: string, x: number, y: number): void;
  onDragEnd?(): void;
}

export function Pitch({
  players,
  arrows,
  selectedId,
  interactive,
  editingArrow,
  onEditingArrowChange,
  onCommitArrow,
  onArrowRemove,
  handlers,
  flashId,
  transitionMs = 120,
  formationMs = 500,
}: {
  players: PlayerMarker[];
  arrows: Arrow[];
  selectedId?: string | null;
  interactive?: boolean;
  editingArrow?: boolean;
  onEditingArrowChange?: (v: boolean) => void;
  onCommitArrow?: (a: Omit<Arrow, "arrow_id">) => void;
  onArrowRemove?: (id: string) => void;
  handlers?: PitchEditHandlers;
  flashId?: string | null;
  /** motion-spec: selection transition (ms). Default 120. */
  transitionMs?: number;
  /** motion-spec: formation reflow transition (ms). Default 500. */
  formationMs?: number;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const reduced = useReducedMotion();
  // formationMs applies when the formation changes (a deliberate reflow), not on
  // every selection/drag tick. Track the formation signature and flag one render.
  const formationSig = useMemo(() => players.map((p) => p.x + "," + p.y).join("|"), [players]);
  const formationRef = useRef(formationSig);
  const [reflowing, setReflowing] = useState(false);
  useEffect(() => {
    if (formationRef.current !== formationSig) {
      formationRef.current = formationSig;
      if (!reduced) {
        setReflowing(true);
        const t = setTimeout(() => setReflowing(false), formationMs);
        return () => clearTimeout(t);
      }
    }
  }, [formationSig, reduced, formationMs]);

  // Selection transitions use transitionMs; formation reflows use formationMs.
  // Both are disabled when the user prefers reduced motion (design §motion-spec rule 3).
  const markerTransition = (id: string) => {
    if (reduced || dragging === id) return "none";
    const ms = reflowing ? formationMs : transitionMs;
    return `transform ${ms}ms ease-out`;
  };

  const toRelative = useCallback((clientX: number, clientY: number) => {
    const svg = svgRef.current!;
    const r = svg.getBoundingClientRect();
    const px = (clientX - r.left) / r.width * (VB_W + M * 2) - M;
    const py = (clientY - r.top) / r.height * (VB_H + M * 2) - M;
    const x = clamp(((px - M) / VB_W) * 100, 0, 100);
    const y = clamp(((py - M) / VB_H) * 100, 0, 100);
    // half-up to 2 decimals (canonical, matches server rounding)
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
  }, []);

  const startDrag = (e: ReactPointerEvent, markerId: string) => {
    if (!interactive || editingArrow) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setDragging(markerId);
    handlers?.onSelect(markerId);
  };
  const moveDrag = (e: ReactPointerEvent) => {
    if (editingArrow) {
      if (draft) {
        const p = toRelative(e.clientX, e.clientY);
        setDraft((d) => (d ? { ...d, ex: p.x, ey: p.y } : d));
      }
      return;
    }
    if (!dragging) return;
    const { x, y } = toRelative(e.clientX, e.clientY);
    handlers?.onDragChange?.(dragging, x, y);
  };
  const endDrag = () => {
    if (editingArrow) {
      if (draft && onCommitArrow && !(draft.sx === draft.ex && draft.sy === draft.ey)) {
        onCommitArrow({
          start_x: draft.sx,
          start_y: draft.sy,
          end_x: draft.ex,
          end_y: draft.ey,
        });
      }
      setDraft(null);
      onEditingArrowChange?.(false);
      return;
    }
    if (!dragging) return;
    setDragging(null);
    handlers?.onDragEnd?.();
  };

  // arrow editing
  const [draft, setDraft] = useState<{ sx: number; sy: number; ex: number; ey: number } | null>(
    null,
  );
  const startArrow = (e: ReactPointerEvent) => {
    if (!editingArrow || !onCommitArrow) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const p = toRelative(e.clientX, e.clientY);
    setDraft({ sx: p.x, sy: p.y, ex: p.x, ey: p.y });
  };

  useEffect(() => {
    if (!editingArrow) setDraft(null);
  }, [editingArrow]);

  const pitchBg = "#245d43";
  const line = "rgba(255,255,255,0.55)";

  return (
    <svg
      ref={svgRef}
      viewBox={`${-M} ${-M} ${VB_W + M * 2} ${VB_H + M * 2}`}
      className="h-full w-full touch-none select-none"
      role="img"
      aria-label="Lapangan taktik"
      style={{ background: pitchBg, borderRadius: 12 }}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
    >
      <defs>
        <marker id="arrowhead" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto">
          <path d="M0,0 L7,3.5 L0,7 z" fill="#d5f478" />
        </marker>
      </defs>

      {/* mowing stripes */}
      {Array.from({ length: 8 }).map((_, i) => (
        <rect
          key={i}
          x={i * (VB_W / 8)}
          y={0}
          width={VB_W / 8}
          height={VB_H}
          fill={i % 2 ? "rgba(255,255,255,0.045)" : "transparent"}
        />
      ))}

      {/* pitch lines */}
      <rect x={0} y={0} width={VB_W} height={VB_H} fill="none" stroke={line} strokeWidth={0.6} />
      <line x1={VB_W / 2} y1={0} x2={VB_W / 2} y2={VB_H} stroke={line} strokeWidth={0.6} />
      <circle cx={VB_W / 2} cy={VB_H / 2} r={6} fill="none" stroke={line} strokeWidth={0.6} />
      <circle cx={VB_W / 2} cy={VB_H / 2} r={0.8} fill={line} />
      {/* penalty boxes */}
      <rect x={0} y={VB_H / 2 - 11} width={11} height={22} fill="none" stroke={line} strokeWidth={0.5} />
      <rect x={VB_W - 11} y={VB_H / 2 - 11} width={11} height={22} fill="none" stroke={line} strokeWidth={0.5} />
      <rect x={0} y={VB_H / 2 - 5.5} width={4.5} height={11} fill="none" stroke={line} strokeWidth={0.5} />
      <rect x={VB_W - 4.5} y={VB_H / 2 - 5.5} width={4.5} height={11} fill="none" stroke={line} strokeWidth={0.5} />
      {/* goals */}
      <rect x={-1.6} y={VB_H / 2 - 3} width={1.6} height={6} fill="none" stroke={line} strokeWidth={0.4} />
      <rect x={VB_W} y={VB_H / 2 - 3} width={1.6} height={6} fill="none" stroke={line} strokeWidth={0.4} />

      {/* arrows */}
      {arrows.map((a) => {
        const s = toVb(a.start_x, a.start_y);
        const e = toVb(a.end_x, a.end_y);
        return (
          <g key={a.arrow_id}>
            <line
              x1={s.cx}
              y1={s.cy}
              x2={e.cx}
              y2={e.cy}
              stroke="#d5f478"
              strokeWidth={1.1}
              markerEnd="url(#arrowhead)"
              opacity={0.95}
            />
            {onArrowRemove && !editingArrow && (
              <g
                onPointerDown={(ev) => {
                  ev.stopPropagation();
                  onArrowRemove(a.arrow_id);
                }}
                style={{ cursor: "pointer" }}
                aria-hidden
              >
                <circle cx={(s.cx + e.cx) / 2} cy={(s.cy + e.cy) / 2} r={2.6} fill="transparent" />
                <circle
                  cx={(s.cx + e.cx) / 2}
                  cy={(s.cy + e.cy) / 2}
                  r={1.4}
                  fill="#102a20"
                  stroke="#d5f478"
                  strokeWidth={0.4}
                />
              </g>
            )}
          </g>
        );
      })}
      {editingArrow && draft && (
        <line
          x1={toVb(draft.sx, draft.sy).cx}
          y1={toVb(draft.sx, draft.sy).cy}
          x2={toVb(draft.ex, draft.ey).cx}
          y2={toVb(draft.ex, draft.ey).cy}
          stroke="#d5f478"
          strokeWidth={1.1}
          strokeDasharray="2 1.5"
          markerEnd="url(#arrowhead)"
        />
      )}

      {/* markers */}
      {players.map((p) => {
        const { cx, cy } = toVb(p.x, p.y);
        const selected = p.marker_id === selectedId;
        const flashing = p.marker_id === flashId;
        const r = 3.4;
        return (
          <g
            key={p.marker_id}
            transform={`translate(${cx},${cy})`}
            style={{
              transition: markerTransition(p.marker_id),
              cursor: interactive ? "grab" : "default",
            }}
            onPointerDown={(e) => {
              if (editingArrow) {
                // In arrow mode, any tap on the field starts a new arrow.
                startArrow(e);
              } else if (interactive) {
                startDrag(e, p.marker_id);
              }
            }}
            tabIndex={interactive ? 0 : -1}
            role={interactive ? "button" : undefined}
            aria-label={interactive ? `Pemain nomor ${p.shirt_number} ${p.label}` : undefined}
            onFocus={() => interactive && handlers?.onSelect(p.marker_id)}
            onKeyDown={(e) => {
              if (!interactive || !handlers?.onDragChange) return;
              const step = 1;
              let nx = p.x;
              let ny = p.y;
              if (e.key === "ArrowLeft") nx -= step;
              else if (e.key === "ArrowRight") nx += step;
              else if (e.key === "ArrowUp") ny -= step;
              else if (e.key === "ArrowDown") ny += step;
              else return;
              e.preventDefault();
              handlers.onSelect(p.marker_id);
              handlers.onDragChange(p.marker_id, clamp(nx, 0, 100), clamp(ny, 0, 100));
              if (e.key.startsWith("Arrow")) handlers.onDragEnd?.();
            }}
          >
            {flashing && <circle r={r + 2.6} fill="none" stroke="#d5f478" strokeWidth={0.8} opacity={0.7} />}
            {selected && (
              <circle r={r + 2.2} fill="none" stroke="#ffffff" strokeWidth={0.9} opacity={0.95} />
            )}
            <circle r={r} fill="#d5f478" stroke="#102a20" strokeWidth={0.7} />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="3.2"
              fontWeight="700"
              fill="#102a20"
              style={{ pointerEvents: "none", userSelect: "none" }}
            >
              {p.shirt_number}
            </text>
          </g>
        );
      })}

      {/* arrow-mode capture layer (click empty field to start an arrow) */}
      {editingArrow && (
        <rect
          x={-M}
          y={-M}
          width={VB_W + M * 2}
          height={VB_H + M * 2}
          fill="transparent"
          onPointerDown={(e) => startArrow(e)}
          style={{ cursor: "crosshair" }}
        />
      )}
    </svg>
  );
}

export function clamp(v: number, min: number, max: number) {
  return Math.min(Math.max(min, v), max);
}

// Live prefers-reduced-motion query (motion-spec rule 3 + design §11). SSR-safe:
// defaults to false on the server.
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      if (!mq) return () => {};
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
    () => false,
  );
}

// ---- Data-driven thumbnail: renders the actual formation, not a generic art. ----
export function TacticThumb({
  players,
  arrows = [],
  className = "h-28",
  showArrows = true,
}: {
  players: PlayerMarker[];
  arrows?: Arrow[];
  className?: string;
  showArrows?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 60 38"
      className={className}
      style={{ background: "#245d43", borderRadius: 8 }}
      aria-hidden
    >
      {Array.from({ length: 6 }).map((_, i) => (
        <rect key={i} x={(i * 60) / 6} width={60 / 6} height={38} fill={i % 2 ? "rgba(255,255,255,.05)" : "transparent"} />
      ))}
      <rect x={0} y={0} width={60} height={38} fill="none" stroke="rgba(255,255,255,.4)" strokeWidth={0.5} />
      <line x1={30} y1={0} x2={30} y2={38} stroke="rgba(255,255,255,.35)" strokeWidth={0.5} />
      <circle cx={30} cy={19} r={4} fill="none" stroke="rgba(255,255,255,.35)" strokeWidth={0.5} />
      {showArrows &&
        arrows.map((a) => (
          <line
            key={a.arrow_id}
            x1={1 + (a.start_x / 100) * 58}
            y1={1 + (a.start_y / 100) * 36}
            x2={1 + (a.end_x / 100) * 58}
            y2={1 + (a.end_y / 100) * 36}
            stroke="#d5f478"
            strokeWidth={0.8}
            markerEnd="url(#th)"
            opacity={0.85}
          />
        ))}
      <defs>
        <marker id="th" markerWidth="4" markerHeight="4" refX="3" refY="2" orient="auto">
          <path d="M0,0 L4,2 L0,4 z" fill="#d5f478" />
        </marker>
      </defs>
      {players.map((p) => {
        const cx = 1 + (p.x / 100) * 58;
        const cy = 1 + (p.y / 100) * 36;
        return (
          <g key={p.marker_id}>
            <circle cx={cx} cy={cy} r={1.9} fill="#d5f478" stroke="#102a20" strokeWidth={0.5} />
            <text x={cx} y={cy + 0.7} textAnchor="middle" fontSize={1.9} fontWeight="700" fill="#102a20">
              {p.shirt_number}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
