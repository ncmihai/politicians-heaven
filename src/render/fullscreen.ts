type LockableKeyboard = { lock(keys: string[]): Promise<void>; unlock(): void };

/**
 * The Keyboard Lock API (Chrome, Edge) only answers the top page; the site's frame around the game has the same origin.
 * Missing in Firefox and Safari, and out of reach from a frame on another origin.
 */
function keyboard(): LockableKeyboard | undefined {
  try {
    return ((window.top ?? window).navigator as Navigator & { keyboard?: LockableKeyboard }).keyboard;
  } catch {
    return undefined;
  }
}

/** Full screen in which a short press of Esc stays with the game (the pause menu); holding it still leaves. */
export async function enterFullscreen(): Promise<void> {
  // Firefox and Safari take the lock as an option of this call. Chrome ignores it and has keyboard.lock() instead.
  await document.documentElement.requestFullscreen({ keyboardLock: "browser" } as FullscreenOptions);
  await keyboard()?.lock(["Escape"]);
}

/** Turns a button into a fullscreen toggle. Hidden where the browser has no Fullscreen API (iPhone). */
export function bindFullscreenButton(btn: HTMLButtonElement): void {
  if (!document.fullscreenEnabled) {
    btn.style.display = "none";
    return;
  }
  const label = () => {
    btn.textContent = document.fullscreenElement ? "⛶ Ieși din ecran complet" : "⛶ Ecran complet";
  };
  label();
  document.addEventListener("fullscreenchange", () => {
    label();
    if (!document.fullscreenElement) keyboard()?.unlock();
  });
  btn.addEventListener("click", () => {
    const change = document.fullscreenElement ? document.exitFullscreen() : enterFullscreen();
    change.catch(() => {}); // the browser may refuse; the label stays as it was
  });
}
