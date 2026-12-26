import { useId, useRef } from 'react';
import { Icon, IconButton, Spinner } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { IMAGE_TYPES } from '../../utils/postContract.js';
import { BlobImage } from '../profile/BlobImage.jsx';
import { COMMUNITY_MESSAGES } from './messages.js';

/** A small control of the picture (change, upload again, undo): a pill whose face answers a press. */
const SMALL = 'mo-control mo-tint focus-ring inline-flex min-h-11 items-center rounded-pill border border-ink-3 bg-panel px-4 text-label font-bold text-ink hover:bg-bg disabled:cursor-not-allowed disabled:border-line disabled:text-ink-3';

/**
 * The one picture of a post in its form: add one, see it while it is uploaded, change or take it away. The file picker itself is hidden; the visible button opens it and carries the name `attachments`,
 * so a problem of the picture puts the focus there (useDraft).
 *
 * @param {object} props
 * @param {ReturnType<import('./usePicture.js').usePicture>} props.picture
 * @param {string | undefined} props.error what the server said about the picture of the post, or why the post waits for it
 * @param {boolean} props.saving
 */
export function PictureField({ picture, error, saving }) {
  const t = useT(COMMUNITY_MESSAGES);
  const input = useRef(null);
  const hintId = useId();
  const statusId = useId();
  const { choice, current, problem } = picture;
  const open = () => input.current?.click();
  const uploading = choice.kind === 'new' && choice.status === 'uploading';

  let body;
  if (choice.kind === 'new') {
    body = (
      <div className="mo-enter flex min-w-0 flex-wrap items-center gap-3 rounded-lg border border-line bg-panel p-2 pr-1">
        <BlobImage blob={choice.file} alt={t('pic.chosenAlt')} className="size-16 shrink-0 rounded-md bg-bg object-cover" />
        <div className="min-w-40 flex-1">
          <p className="truncate text-label font-bold text-ink">{choice.file.name}</p>
          <p id={statusId} role="status" className="flex items-center gap-2 text-caption text-ink-2">
            {choice.status === 'uploading' ? <><Spinner size="sm" decorative /> {t('pic.uploading')}</> : null}
            {choice.status === 'ready' ? <span className="text-gain">{t('pic.ready')}</span> : null}
            {choice.status === 'failed' ? <span className="text-loss">{t('pic.failed')}</span> : null}
          </p>
        </div>
        {choice.status === 'failed' ? <button type="button" onClick={picture.retry} disabled={saving} className={SMALL}><span className="mo-face">{t('pic.retry')}</span></button> : null}
        <button type="button" name="attachments" onClick={open} disabled={saving || uploading} aria-describedby={statusId} className={SMALL}><span className="mo-face">{t('pic.change')}</span></button>
        <IconButton icon="close" size={20} label={t('pic.remove')} onClick={picture.remove} disabled={saving} />
      </div>
    );
  } else if (choice.kind === 'removed') {
    body = (
      <div className="flex flex-wrap items-center gap-3 rounded-lg bg-bg px-4 py-2">
        <p className="min-w-0 flex-1 text-label text-ink-2">{t('pic.willRemove')}</p>
        <button type="button" name="attachments" onClick={picture.reset} disabled={saving} className={SMALL}><span className="mo-face">{t('pic.undo')}</span></button>
      </div>
    );
  } else if (current) {
    body = (
      <div className="flex flex-wrap items-center gap-3 rounded-lg bg-bg px-4 py-2">
        <Icon name="image" size={20} className="text-ink-2" />
        <p className="min-w-0 flex-1 text-label text-ink-2">{t('pic.kept')}</p>
        <button type="button" name="attachments" onClick={open} disabled={saving} className={SMALL}><span className="mo-face">{t('pic.replace')}</span></button>
        <button type="button" onClick={picture.remove} disabled={saving} className={SMALL}><span className="mo-face">{t('pic.remove')}</span></button>
      </div>
    );
  } else {
    body = (
      <button
        type="button"
        name="attachments"
        onClick={open}
        disabled={saving}
        aria-describedby={hintId}
        className="mo-control mo-tint focus-ring inline-flex min-h-11 items-center rounded-pill border border-dashed border-ink-3 bg-panel px-4 text-label font-bold text-ink hover:border-primary hover:bg-primary-soft disabled:cursor-not-allowed disabled:text-ink-3"
      >
        <span className="mo-face"><span className="mo-icon"><Icon name="add-photo-alternate" size={20} /></span>{t('pic.add')}</span>
      </button>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-label text-ink">{t('pic.label')} <span className="text-ink-2">{t('pic.optional')}</span></p>
      {body}
      <p id={hintId} className="text-caption text-ink-2">{t('pic.hint')}</p>
      {problem ? <p role="alert" className="text-label text-loss">{problem}</p> : null}
      {error && error !== problem ? <p role="alert" className="text-label text-loss">{error}</p> : null}
      <input
        ref={input}
        type="file"
        accept={IMAGE_TYPES.join(',')}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(event) => {
          picture.choose(event.target.files?.[0]);
          event.target.value = ''; // the same file can be chosen again
        }}
      />
    </div>
  );
}
