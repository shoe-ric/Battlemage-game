import type { Vec } from '../logic/geometry';
import type { PlayerInput } from '../logic/world';
import type { Button, Layout } from './layout';

export const JOYSTICK_RADIUS = 52;
const DEAD_ZONE = 0.15;
const BUTTON_SLOP = 1.3; // thumbs miss, so buttons catch a bit outside their edge

const KEYS: Record<string, string> = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'strike', KeyJ: 'strike',
  KeyE: 'wall', KeyK: 'wall',
};

interface Touch {
  role: 'move' | 'strike' | 'wall';
  start: Vec;
  now: Vec;
}

/** Turns touches and keys into a PlayerInput. Knows nothing about Phaser. */
export class Controls {
  touchMode = window.matchMedia('(pointer: coarse)').matches;
  private touches = new Map<number, Touch>();
  private keys = new Set<string>();
  /** Taps shorter than one frame still count. */
  private tapped = new Set<string>();

  constructor(private layout: () => Layout) {
    window.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => {
      const touch = this.touches.get(e.pointerId);
      if (touch) touch.now = { x: e.clientX, y: e.clientY };
    });
    const release = (e: PointerEvent) => this.touches.delete(e.pointerId);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('keydown', (e) => {
      const action = KEYS[e.code];
      if (!action || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (!e.repeat) this.tapped.add(action);
      this.keys.add(action);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(KEYS[e.code]));
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => this.clear());
  }

  clear() {
    this.touches.clear();
    this.keys.clear();
    this.tapped.clear();
  }

  /** Reads the current input. Taps are handed out once. */
  read(): PlayerInput {
    const input = {
      move: this.movement(),
      strike: this.tapped.has('strike') || this.isHeld('strike'),
      wall: this.tapped.has('wall'),
    };
    this.tapped.clear();
    return input;
  }

  isHeld(role: 'strike' | 'wall') {
    return this.keys.has(role) || [...this.touches.values()].some((t) => t.role === role);
  }

  /** The joystick to draw, if a thumb is down. */
  joystick(): { base: Vec; knob: Vec } | undefined {
    const touch = [...this.touches.values()].find((t) => t.role === 'move');
    if (!touch) return undefined;
    const dx = touch.now.x - touch.start.x;
    const dy = touch.now.y - touch.start.y;
    const k = Math.min(1, JOYSTICK_RADIUS / (Math.hypot(dx, dy) || 1));
    return {
      base: touch.start,
      knob: { x: touch.start.x + dx * k, y: touch.start.y + dy * k },
    };
  }

  private movement(): Vec {
    const stick = this.joystick();
    if (stick) {
      const x = (stick.knob.x - stick.base.x) / JOYSTICK_RADIUS;
      const y = (stick.knob.y - stick.base.y) / JOYSTICK_RADIUS;
      return Math.hypot(x, y) < DEAD_ZONE ? { x: 0, y: 0 } : { x, y };
    }
    const axis = (minus: string, plus: string) =>
      Number(this.keys.has(plus)) - Number(this.keys.has(minus));
    return { x: axis('left', 'right'), y: axis('up', 'down') };
  }

  private down(e: PointerEvent) {
    if (e.pointerType === 'mouse') return;
    this.touchMode = true;
    const at = { x: e.clientX, y: e.clientY };
    const { width, strike, wall } = this.layout();
    let role: Touch['role'];
    if (at.x < width / 2) {
      if (this.joystick()) return;
      role = 'move';
    } else {
      // How far out from the button's centre, where 1 is its edge.
      const reach = (b: Button) => Math.hypot(at.x - b.x, at.y - b.y) / b.radius;
      role = reach(strike) <= reach(wall) ? 'strike' : 'wall';
      if (reach(role === 'strike' ? strike : wall) > BUTTON_SLOP) return;
      this.tapped.add(role);
    }
    this.touches.set(e.pointerId, { role, start: at, now: at });
  }
}
