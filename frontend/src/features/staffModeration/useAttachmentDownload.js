import { useCallback, useEffect, useRef, useState } from 'react';
import { downloadBlob } from '../../services/download.js';
import { getStaffModerationApi } from '../../services/staffServices.js';
import { translate, useLanguage } from '../../i18n/index.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { MODERATION_MESSAGES } from './messages.js';
import { describeDownloadError } from './staffModerationModel.js';

const generationNow = () => useAuthStore.getState().generation;

/**
 * The download of ONE moderation attachment at a time. The moderator pressed "Unduh": the file is fetched by the two ids through the staff read transport (GET, as a Blob; the token never leaves the transport, there is no URL with a token),
 * checked by the service (one of the four types the community accepts, not empty, its SHA-256 when the browser can hash it) and only then handed to the browser as a DOWNLOAD under the app's own file name. It is never shown inside the page,
 * never opened and never rendered. One at a time (a second press is ignored); a file that arrives after the session changed or the screen went away is NOT saved; it is never tried again by itself. Nothing is kept: no storage, no cache.
 * @param {{ postRevisionId: number, reload: () => unknown }} options `reload` reads the revision again (a file that is gone or not available changes the list)
 */
export function useAttachmentDownload({ postRevisionId, reload }) {
  const language = useLanguage(); // a result is worded in the language of the moment it arrives
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const running = useRef(false);
  const mounted = useRef(true);
  const controller = useRef(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort(); // a download is a read: stopping it changes nothing on the server
    };
  }, []);

  const download = useCallback(async (attachmentId) => {
    if (running.current) return;
    running.current = true;
    const generation = generationNow();
    const abort = new AbortController();
    controller.current = abort;
    setBusy(attachmentId);
    setNotice(null);
    const current = () => mounted.current && generationNow() === generation;
    try {
      const file = await getStaffModerationApi().downloadAttachment({ postRevisionId, attachmentId, signal: abort.signal });
      if (!current()) return; // not saved: it may be the previous session's file
      const saved = downloadBlob(file.blob, { filename: file.filename });
      if (current()) setNotice({ tone: 'success', text: translate(MODERATION_MESSAGES, language, 'file.saved', { name: saved.filename }) });
    } catch (error) {
      if (!current() || error?.code === 'REQUEST_ABORTED') return;
      const words = describeDownloadError(error, language);
      setNotice({ tone: 'error', text: words.text });
      if (words.reload) reload();
    } finally {
      running.current = false;
      if (mounted.current && generationNow() === generation) setBusy(null);
    }
  }, [postRevisionId, reload, language]);

  return { busy, notice, download, clearNotice: () => setNotice(null) };
}
