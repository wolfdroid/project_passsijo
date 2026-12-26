import { Button } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { MAX_LESSONS } from '../../utils/staffResearchContract.js';
import { AREA, FIELD } from '../staff/StaffParts.jsx';
import { RESEARCH_MESSAGES } from './messages.js';

const LABEL = 'flex min-w-0 flex-col gap-1 text-label font-bold text-ink';

/**
 * The lessons of an EDUCATION version: short texts the AI assistant answers from once the version is published. Their limits are checked by the form before it sends anything and again by the server.
 * @param {{ rows: { title: string, body: string }[], onRows: (rows: object[]) => void, disabled: boolean, problems?: string[] }} props
 */
export function LessonFields({ rows, onRows, disabled, problems = [] }) {
  const t = useT(RESEARCH_MESSAGES);
  const change = (index, patch) => onRows(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-md border border-line p-4" aria-describedby={problems.length > 0 ? 'lesson-hint lesson-problems' : 'lesson-hint'}>
      <legend className="px-1 text-label font-bold text-ink">{t('lessons.legend')}</legend>
      <p id="lesson-hint" className="text-label text-ink-2">{t('lessons.hint')}</p>
      {rows.map((row, index) => (
        <div key={index} className="flex min-w-0 flex-col gap-3 rounded-md bg-bg p-3">
          <label className={LABEL}>
            {t('lessons.title', { number: index + 1 })}
            <input value={row.title} onChange={(event) => change(index, { title: event.target.value })} disabled={disabled} autoComplete="off" className={FIELD} />
          </label>
          <label className={LABEL}>
            {t('lessons.body', { number: index + 1 })}
            <textarea rows={4} value={row.body} onChange={(event) => change(index, { body: event.target.value })} disabled={disabled} autoComplete="off" className={AREA} />
          </label>
          <div><Button variant="link" onClick={() => onRows(rows.filter((_, at) => at !== index))} disabled={disabled}>{t('lessons.remove', { number: index + 1 })}</Button></div>
        </div>
      ))}
      <Button variant="secondary" onClick={() => onRows([...rows, { title: '', body: '' }])} disabled={disabled || rows.length >= MAX_LESSONS} className="sm:min-w-52 sm:self-start">{t('lessons.add')}</Button>
      {problems.length > 0 ? <ul id="lesson-problems" role="alert" className="list-disc pl-5 text-label text-loss">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul> : null}
    </fieldset>
  );
}
