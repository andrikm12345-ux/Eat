const TEXTUAL =
  'input:not([readonly]):is(:not([type]), [type=text], [type=search], [type=email], [type=password], [type=tel], [type=url], [type=number]), textarea:not([readonly]), [contenteditable=""], [contenteditable="true"]';

export function startKeyboardWatcher(root: HTMLElement = document.documentElement): () => void {
  const viewport = window.visualViewport;
  let width = window.innerWidth;
  let restingHeight = window.innerHeight;
  const sync = () => {
    const layoutHeight = window.innerHeight;
    if (Math.abs(width - window.innerWidth) > 50) {
      width = window.innerWidth;
      restingHeight = layoutHeight;
    }
    restingHeight = Math.max(restingHeight, layoutHeight);
    const height = viewport?.height ?? layoutHeight;
    const editable = document.activeElement?.matches(TEXTUAL);
    // Soft keyboards resize the visual viewport or, in some WebViews, the layout viewport.
    const open =
      editable &&
      Math.abs((viewport?.scale ?? 1) - 1) < 0.05 &&
      restingHeight - height > Math.max(110, restingHeight * 0.16);
    if (open) {
      root.dataset.kbd = '1';
      const bottom = height + (viewport?.offsetTop ?? 0);
      root.style.setProperty('--keyboard-inset', `${Math.max(0, layoutHeight - bottom)}px`);
    } else {
      delete root.dataset.kbd;
      root.style.removeProperty('--keyboard-inset');
    }
  };
  let timer = 0;
  const afterFocus = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(sync, 100);
  };
  document.addEventListener('focusin', sync);
  document.addEventListener('focusout', afterFocus);
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pageshow', sync);
  window.addEventListener('resize', sync);
  viewport?.addEventListener('resize', sync);
  viewport?.addEventListener('scroll', sync);
  sync();
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('focusin', sync);
    document.removeEventListener('focusout', afterFocus);
    document.removeEventListener('visibilitychange', sync);
    window.removeEventListener('pageshow', sync);
    window.removeEventListener('resize', sync);
    viewport?.removeEventListener('resize', sync);
    viewport?.removeEventListener('scroll', sync);
    delete root.dataset.kbd;
    root.style.removeProperty('--keyboard-inset');
  };
}
