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
  document.addEventListener("fullscreenchange", label);
  btn.addEventListener("click", () => {
    const change = document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
    change.catch(() => {}); // the browser may refuse; the label stays as it was
  });
}
