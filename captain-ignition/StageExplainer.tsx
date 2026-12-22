import { useMemo, useState } from 'react';
import type { StageExplainerCopy } from './stageExplainers';

export function StageExplainer({
  copy,
  repeat,
}: {
  copy: StageExplainerCopy;
  repeat: boolean;
}) {
  const [open, setOpen] = useState(!repeat);
  const body = useMemo(
    () => (
      <div className="mt-2 space-y-2 text-sm font-semibold leading-relaxed text-[var(--muted)]">
        <p><span className="font-extrabold text-[var(--ink)]">What this stage does. </span>{copy.does}</p>
        <p><span className="font-extrabold text-[var(--ink)]">Why it matters. </span>{copy.why}</p>
        <p><span className="font-extrabold text-[var(--ink)]">Gate. </span>{copy.gate}</p>
        <p><span className="font-extrabold text-[var(--ink)]">Next. </span>{copy.next}</p>
      </div>
    ),
    [copy],
  );

  return (
    <div
      className="rise ml-0 max-w-2xl rounded-3xl border border-[var(--gold)]/40 bg-[var(--navy)] p-5 sm:ml-12"
      data-testid="captain-stage-explainer"
      data-stage={copy.stage}
      data-repeat={repeat ? '1' : '0'}
    >
      <p className="text-[11px] font-black tracking-widest text-[var(--gold)]">STAGE EXPLAINER</p>
      <p className="mt-1 text-sm font-black text-[var(--ink)]">{copy.title}</p>
      {repeat ? (
        <>
          <p className="mt-2 text-sm font-semibold text-[var(--muted)]" data-testid="captain-stage-recap">{copy.recap}</p>
          <button
            type="button"
            data-testid="captain-why-stage"
            className="mt-3 rounded-full border border-[var(--gold)] px-3.5 py-1.5 text-xs font-extrabold text-[var(--gold)]"
            onClick={() => setOpen((v) => !v)}
          >
            Why this stage?
          </button>
          {open ? body : null}
        </>
      ) : (
        body
      )}
    </div>
  );
}

export function seenStageKey(journeyId: string | null, stage: string) {
  return `tradeflow_stage_seen:${journeyId || 'none'}:${stage}`;
}
