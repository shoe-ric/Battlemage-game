/** Stops the page scrolling or zooming, and goes full screen where allowed. */
export function lockPage() {
  const block = (e: Event) => e.preventDefault();
  // iOS Safari ignores user-scalable=no, so block its gestures directly.
  for (const type of ['touchstart', 'touchmove', 'gesturestart', 'gesturechange', 'contextmenu']) {
    document.addEventListener(type, block, { passive: false });
  }
  document.addEventListener('dblclick', block);

  let wanted = true;
  document.addEventListener('visibilitychange', () => { wanted = true; });
  document.addEventListener('pointerup', async (e) => {
    if (!wanted || e.pointerType === 'mouse' || document.fullscreenElement) return;
    wanted = false;
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await (screen.orientation as unknown as { lock(o: string): Promise<void> }).lock('landscape');
    } catch {
      // Not supported (iPhone Safari) or refused: the game still plays in the page.
    }
  });
}

const portraitPhone = window.matchMedia('(orientation: portrait) and (pointer: coarse)');
export const needsTurning = () => portraitPhone.matches;
