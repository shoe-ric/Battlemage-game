/** The Retry / More buttons shown after a win. */
export class WinMenu {
  private menu = document.getElementById('win')!;
  private more = document.getElementById('more')!;

  constructor(onRetry: () => void, onMore: () => void) {
    this.onPress(document.getElementById('retry')!, onRetry);
    this.onPress(this.more, onMore);
  }

  show(enemyCount: number) {
    if (!this.menu.hidden) return;
    this.more.textContent = `More (${enemyCount + 1} enemies)`;
    this.menu.hidden = false;
  }

  hide() {
    this.menu.hidden = true;
  }

  private onPress(button: HTMLElement, action: () => void) {
    const press = () => {
      if (!this.menu.hidden) action();
    };
    // Keep the press away from the joystick underneath.
    button.addEventListener('pointerdown', (e) => e.stopPropagation());
    // Blocking page zoom also blocks clicks from touch, so listen for both.
    button.addEventListener('pointerup', (e) => {
      if (e.pointerType !== 'mouse') press();
    });
    button.addEventListener('click', press);
  }
}
