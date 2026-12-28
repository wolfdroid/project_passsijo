import { useEffect, useRef, useState } from 'react';

/**
 * The menu of a small screen that opens over the page (motion guide L03), for the customer and the staff layout. Escape closes it and gives the focus back to its button; a press or a focus outside its
 * box closes it, because it would otherwise hide what is used next; and so does another page, whichever link led there.
 *
 * @param {string} pageKey the key of the page shown (usePageEntrance)
 * @param {boolean} [held] keeps an open menu open: a sign-out that runs in it must be able to show its answer
 */
export function useOverlayMenu(pageKey, held = false) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(pageKey);
  const boxRef = useRef(null);
  const buttonRef = useRef(null);
  if (page !== pageKey) {
    setPage(pageKey);
    setOpen(false);
  }
  useEffect(() => {
    if (!open || held) return undefined;
    const onPointerDown = (event) => {
      if (event.target === document.documentElement) return; // a press while a new theme or language comes in (motion.css) lands there
      if (!boxRef.current?.contains(event.target)) setOpen(false);
    };
    const onKeyDown = (event) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, held]);
  const onBlur = (event) => {
    if (!held && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  };
  return { open, close: () => setOpen(false), toggle: () => setOpen((value) => held || !value), boxRef, buttonRef, onBlur };
}
