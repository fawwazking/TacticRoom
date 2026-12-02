import { TacticThumb } from "@/components/Pitch";
import { StatusBadge } from "@/components/ui";
import type { Tactic } from "@/types";

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.round(diff / 60000);
  if (min < 1) return "baru saja";
  if (min < 60) return `${min} menit lalu`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} jam lalu`;
  return `${Math.round(hr / 24)} hari lalu`;
}

export function TacticCard({
  tactic,
  onOpen,
}: {
  tactic: Tactic;
  onOpen: () => void;
}) {
  return (
    <button
      onClick={onOpen}
      className="card group flex flex-col overflow-hidden text-left transition-colors hover:bg-canvas"
    >
      <div className="w-full bg-[#3E7A4F]">
        <TacticThumb players={tactic.players} arrows={tactic.arrows} className="aspect-[16/9] w-full" />
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="min-w-0 truncate text-[15px] font-semibold text-text">{tactic.title}</h3>
          <StatusBadge status={tactic.status} />
        </div>
        <div className="mt-auto flex items-center justify-between pt-3">
          <span className="text-[12px] text-muted">{timeAgo(tactic.updated_at)}</span>
          <span className="text-[12px] font-medium text-muted">{tactic.formation}</span>
        </div>
      </div>
    </button>
  );
}
