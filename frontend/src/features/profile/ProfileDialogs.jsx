import { useState } from 'react';
import { Button, FormField, ModalFrame, RequiredMark } from '../../components/index.js';
import { REPORT_DETAIL_MAX } from '../../utils/profileContract.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { POST_MESSAGES } from './postMessages.js';
import { PROFILE_MESSAGES } from './profileMessages.js';
import { reasonWord, REPORT_REASONS } from './profileModel.js';
import { TextArea } from './TextArea.jsx';

const PAGE_TITLE = 'profil-title'; // of the profile page; another page names its own
const stay = () => {};

/** Asks before a block: it ends follows both ways, and opening the block again does not bring them back. */
export function BlockDialog({ name, pending, message, onConfirm, onClose }) {
  const t = useT(PROFILE_MESSAGES);
  return (
    <ModalFrame labelledBy="blokir-title" describedBy="blokir-text" returnFocusId={PAGE_TITLE} onClose={pending ? stay : onClose}>
      <h2 id="blokir-title" tabIndex={-1} className="break-words text-section text-ink outline-none">{t('block.title', { name })}</h2>
      <p id="blokir-text" className="text-body text-ink-2">{t('block.text')}</p>
      {message ? <p role="alert" className="text-label text-loss">{message}</p> : null}
      <div className="flex flex-wrap gap-3">
        <Button onClick={onConfirm} loading={pending} loadingLabel={t('block.pending')}>{t('block')}</Button>
        <Button variant="secondary" onClick={onClose} disabled={pending}>{t('cancel')}</Button>
      </div>
    </ModalFrame>
  );
}

/**
 * Report one post or reply. The report names the revision that was on the screen when the dialog opened, so a later edit does not change what was reported.
 *
 * @param {object} props
 * @param {{ postId: number, revisionNo: number, parentPostId: number | null }} props.post
 * @param {boolean} props.pending
 * @param {string | undefined} props.message why it failed
 * @param {(report: { postId: number, revisionNo: number, reasonCode: string, detail: string | null }) => Promise<{ ok: boolean }>} props.onReport
 * @param {() => void} props.onClose
 * @param {string} [props.returnFocusId] the heading of the page it is on
 */
export function ReportDialog({ post, pending, message, onReport, onClose, returnFocusId = PAGE_TITLE }) {
  const t = useT(POST_MESSAGES);
  const language = useLanguage();
  const kind = post.parentPostId === null ? 'post' : 'reply';
  const noun = t(`noun.${kind}`);
  const [reasonCode, setReasonCode] = useState(null);
  const [detail, setDetail] = useState('');
  const [problems, setProblems] = useState({});
  const [sent, setSent] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (pending) return;
    const text = detail.trim();
    const found = {};
    if (reasonCode === null) found.reason = t('report.pickReason');
    if (text.length > REPORT_DETAIL_MAX) found.detail = t('report.tooLong', { max: REPORT_DETAIL_MAX });
    setProblems(found);
    if (found.reason || found.detail) return;
    const result = await onReport({ postId: post.postId, revisionNo: post.revisionNo, reasonCode, detail: text || null });
    if (result.ok) setSent(true);
  };

  return (
    <ModalFrame labelledBy="lapor-title" returnFocusId={returnFocusId} onClose={pending ? stay : onClose}>
      <h2 id="lapor-title" tabIndex={-1} className="text-section text-ink outline-none">{sent ? t('report.sent') : t('reportNoun', { noun })}</h2>
      {sent ? (
        <>
          <p role="status" className="text-body text-ink-2">{t(`report.sentText.${kind}`)}</p>
          <div><Button onClick={onClose}>{t('close')}</Button></div>
        </>
      ) : (
        <form noValidate onSubmit={submit} className="flex flex-col gap-5">
          <fieldset aria-describedby={problems.reason ? 'lapor-alasan' : undefined}>
            <legend className="text-label text-ink">{t('report.reason')}<RequiredMark /></legend>
            <div className="mt-2 flex flex-col">
              {REPORT_REASONS.map((code) => (
                <label key={code} className="flex min-h-11 cursor-pointer items-center gap-3 text-body text-ink">
                  <input type="radio" name="reasonCode" value={code} checked={reasonCode === code} onChange={() => setReasonCode(code)} className="focus-ring size-5 shrink-0 rounded-pill accent-primary" />
                  {reasonWord(code, language)}
                </label>
              ))}
            </div>
            {problems.reason ? <p id="lapor-alasan" role="alert" className="mt-1 text-label text-loss">{problems.reason}</p> : null}
          </fieldset>
          <FormField label={t('report.detail')} error={problems.detail} hint={t('optional')}>
            {(control) => <TextArea {...control} name="detail" rows={3} value={detail} onChange={(event) => setDetail(event.target.value)} />}
          </FormField>
          {message ? <p role="alert" className="text-label text-loss">{message}</p> : null}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" loading={pending} loadingLabel={t('sending')}>{t('report.send')}</Button>
            <Button variant="secondary" onClick={onClose} disabled={pending}>{t('cancel')}</Button>
          </div>
        </form>
      )}
    </ModalFrame>
  );
}
