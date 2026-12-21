// Dark mode and landscape view, both chosen in the menu at the top right

const DARK_KEY = 'darkMode';

// The saved choice, or the device's setting when none was made
export function loadDark() {
  try {
    const saved = localStorage.getItem(DARK_KEY);
    if (saved === 'on') return true;
    if (saved === 'off') return false;
  } catch { /* storage may be blocked */ }
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches === true;
}

export function applyDark(on, save = true) {
  document.documentElement.classList.toggle('dark', on);
  if (save) {
    try { localStorage.setItem(DARK_KEY, on ? 'on' : 'off'); } catch { /* storage may be blocked */ }
  }
}

// Landscape view: where the browser allows it (Android), full screen with the screen turned; elsewhere (iPhone)
// the app is drawn turned by 90 degrees. Returns 'native' or 'rotated'.
export async function enterLandscape() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await screen.orientation.lock('landscape');
    return 'native';
  } catch {
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    return 'rotated';
  }
}

export async function leaveLandscape(mode) {
  if (mode !== 'native') return;
  try { screen.orientation.unlock(); } catch { /* not supported */ }
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
}
