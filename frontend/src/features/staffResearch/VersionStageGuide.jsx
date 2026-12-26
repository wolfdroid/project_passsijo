import { STAGE_STATE_WORDS } from './staffResearchModel.js';

const MARK = Object.freeze({ done: 'bg-gain text-panel', now: 'bg-ink text-panel', wait: 'bg-warning-soft text-ink', blocked: 'bg-loss-soft text-loss', next: 'bg-bg text-ink-2' });

/**
 * "Tahap versi ini" (FigCraft Riset): where one version stands, in five stages, and what comes next, who can do it, what it needs and what follows. The state is said in WORDS as well as colour. It is a guide drawn from the server's data
 * (see stageGuideOf): it sends nothing, and it never says that submitting is approving or that approving is publishing.
 * @param {{ guide: ReturnType<import('./staffResearchModel.js').stageGuideOf> }} props
 */
export function VersionStageGuide({ guide }) {
  if (guide === null) return null;
  return (
    <div className="flex min-w-0 flex-col gap-4" data-stage-guide>
      <ol aria-label="Lima tahap versi" className="flex flex-col gap-2">
        {guide.stages.map((stage, index) => (
          <li key={stage.key} className={`flex min-w-0 items-center gap-3 rounded-md border p-2 ${stage.state === 'now' ? 'border-2 border-ink bg-bg' : 'border-line bg-panel'}`} aria-current={stage.state === 'now' ? 'step' : undefined}>
            <span aria-hidden="true" className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-caption font-bold ${MARK[stage.state]}`}>{index + 1}</span>
            <span className="min-w-0 flex-1 break-words text-label font-bold text-ink">{stage.label}</span>
            <span className="shrink-0 text-caption font-bold text-ink-2">{STAGE_STATE_WORDS[stage.state]}</span>
          </li>
        ))}
      </ol>
      <dl className="grid gap-3 sm:grid-cols-2">
        {[['Sekarang', guide.now], ['Berikutnya', guide.next], ['Siapa', guide.who], ['Yang diperlukan', guide.needs], ['Setelah itu', guide.after]].map(([label, text]) => (
          <div key={label} className="flex min-w-0 flex-col gap-0.5">
            <dt className="text-caption text-ink-2">{label}</dt>
            <dd className="min-w-0 break-words text-label text-ink">{text}</dd>
          </div>
        ))}
      </dl>
      <p className="text-caption text-ink-2">Ini penunjuk posisi versi, bukan urutan wajib: perubahan yang diminta mengembalikan versi ke Draf, dan tarik publikasi berlaku bagi versi yang terbit.</p>
    </div>
  );
}
