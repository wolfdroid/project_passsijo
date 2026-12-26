import { Button } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { AUTHOR_ROLES } from '../../utils/staffResearchContract.js';
import { FIELD, SHORT_AREA } from '../staff/StaffParts.jsx';
import { RESEARCH_MESSAGES } from './messages.js';

const LABEL = 'flex min-w-0 flex-col gap-1 text-label font-bold text-ink';

/**
 * The authors of a version, chosen BY ID from the list the server gave (a free-text name is never used in its place): each row is an author (only ACTIVE ones can be picked), a role and the disclosure of conflicts of interest. Each author once and
 * exactly one LEAD are checked by the form before it sends anything and again by the server. Order is the order of the rows.
 * @param {{ rows: { authorId: number | null, role: string, conflictDisclosure: string }[], onRows: (rows: object[]) => void, authors: object[], disabled: boolean, problems?: string[] }} props
 */
export function AuthorPicker({ rows, onRows, authors, disabled, problems = [] }) {
  const t = useT(RESEARCH_MESSAGES);
  const active = authors.filter((author) => author.status === 'ACTIVE');
  const change = (index, patch) => onRows(rows.map((row, at) => (at === index ? { ...row, ...patch } : row)));
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-md border border-line p-4" aria-describedby={problems.length > 0 ? 'author-picker-problems' : undefined}>
      <legend className="px-1 text-label font-bold text-ink">{t('authors.legend')}</legend>
      {rows.length === 0 ? <p className="text-label text-ink-2">{t('authors.none')}</p> : null}
      {rows.map((row, index) => (
        <div key={index} className="flex min-w-0 flex-col gap-3 rounded-md bg-bg p-3">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1.618fr)_minmax(0,1fr)]">
            <label className={LABEL}>
              {t('authors.one', { number: index + 1 })}
              <select value={row.authorId ?? ''} onChange={(event) => change(index, { authorId: event.target.value === '' ? null : Number(event.target.value) })} disabled={disabled} className={FIELD}>
                <option value="">{t('authors.choose')}</option>
                {active.map((author) => <option key={author.authorId} value={author.authorId}>{t('authors.option', { name: author.displayName, type: t(`authorType.${author.authorType}`), id: author.authorId })}</option>)}
                {row.authorId !== null && !active.some((author) => author.authorId === row.authorId) ? <option value={row.authorId}>{t('authors.inactive', { id: row.authorId })}</option> : null}
              </select>
            </label>
            <label className={LABEL}>
              {t('authors.role', { number: index + 1 })}
              <select value={row.role} onChange={(event) => change(index, { role: event.target.value })} disabled={disabled} className={FIELD}>
                {AUTHOR_ROLES.map((role) => <option key={role} value={role}>{t(`authorRole.${role}`)}</option>)}
              </select>
            </label>
          </div>
          <label className={LABEL}>
            {t('authors.disclosure', { number: index + 1 })}
            <textarea rows={2} value={row.conflictDisclosure} onChange={(event) => change(index, { conflictDisclosure: event.target.value })} disabled={disabled} autoComplete="off" className={SHORT_AREA} />
          </label>
          <div><Button variant="link" onClick={() => onRows(rows.filter((_, at) => at !== index))} disabled={disabled}>{t('authors.remove', { number: index + 1 })}</Button></div>
        </div>
      ))}
      <Button variant="secondary" onClick={() => onRows([...rows, { authorId: null, role: rows.length === 0 ? 'LEAD' : 'CO_AUTHOR', conflictDisclosure: '' }])} disabled={disabled || rows.length >= 10} className="sm:min-w-52 sm:self-start">{t('authors.add')}</Button>
      {problems.length > 0 ? <ul id="author-picker-problems" role="alert" className="list-disc pl-5 text-label text-loss">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul> : null}
    </fieldset>
  );
}
