/** Platform-specific instructions for the site. iPad Safari can report a desktop Mac. */
export function webDevice() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1))
    return 'ios';
  return /Android/i.test(ua) ? 'android' : 'other';
}

export function isInstalledWebApp() {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    ['standalone', 'window-controls-overlay'].some(
      (mode) => window.matchMedia?.(`(display-mode: ${mode})`).matches === true,
    )
  );
}
