import { clamp, turnBetween, type Vec } from '../logic/geometry';
import type { Aim, PlayerInput, Swipe } from '../logic/world';
import type { Button, Layout } from './layout';

export const JOYSTICK_RADIUS = 52;
const DEAD_ZONE = 0.15;
const AIM_DISTANCE = 16; // a shorter drag, in CSS pixels, counts as a tap
const BUTTON_SLOP = 1.3; // thumbs miss, so buttons catch a bit outside their edge

export type Action = 'strike' | 'wall' | 'dodge' | 'rocks';
const ACTIONS: Action[] = ['strike', 'wall', 'dodge', 'rocks'];

const KEYS: Record<string, string> = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'strike', KeyJ: 'strike',
  KeyE: 'wall', KeyK: 'wall',
  KeyQ: 'rocks', KeyI: 'rocks',
  ShiftLeft: 'dodge', ShiftRight: 'dodge', KeyL: 'dodge',
};

interface Touch {
  role: 'move' | Action;
  start: Vec;
  now: Vec;
  /** The path round the button: where the drag began and how far it has turned. */
  swipe?: Swipe;
}

/** Turns touches and keys into a PlayerInput. Knows nothing about Phaser. */
export class Controls {
  touchMode = window.matchMedia('(pointer: coarse)').matches;
  private touches = new Map<number, Touch>();
  private keys = new Set<string>();
  /** Actions let go of since the last read. */
  private released: Omit<PlayerInput, 'move'> = {};

  constructor(private layout: () => Layout) {
    window.addEventListener('pointerdown', (e) => this.down(e));
    window.addEventListener('pointermove', (e) => this.follow(e));
    window.addEventListener('pointerup', (e) => {
      const touch = this.follow(e);
      if (touch?.role === 'dodge') this.released.dodge = aimOf(touch);
      else if (touch?.role === 'rocks') this.released.rocks = pathEnd(touch);
      else if (touch && touch.role !== 'move') this.released[touch.role] = touch.swipe ?? 'auto';
      this.touches.delete(e.pointerId);
    });
    window.addEventListener('pointercancel', (e) => this.touches.delete(e.pointerId));
    window.addEventListener('keydown', (e) => {
      const key = KEYS[e.code];
      if (!key || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      const action = ACTIONS.find((a) => a === key);
      if (action && !e.repeat) this.released[action] = 'auto';
      this.keys.add(key);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(KEYS[e.code]));
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => this.clear());
  }

  clear() {
    this.touches.clear();
    this.keys.clear();
    this.released = {};
  }

  /** Reads the current input. Each action is handed out once. */
  read(): PlayerInput {
    // Rocks appear during the drag, so they are sent before the thumb lifts.
    const dragging = this.find('rocks');
    const rocks = dragging?.swipe && pathEnd(dragging);
    const input = { move: this.movement(), rocks, ...this.released };
    this.released = {};
    return input;
  }

  /** How far the thumb has dragged a held button, and where it aims. */
  held(action: Action): { drag: Vec; aim: Aim } | undefined {
    const touch = this.find(action);
    return touch && { drag: dragOf(touch), aim: aimOf(touch) };
  }

  /** The path drawn so far round a held button. */
  heldSwipe(action: Action): Swipe | 'auto' | undefined {
    const touch = this.find(action);
    return touch && (touch.swipe ?? 'auto');
  }

  /** The joystick to draw, if a thumb is down. */
  joystick(): { base: Vec; knob: Vec } | undefined {
    const touch = this.find('move');
    if (!touch) return undefined;
    const drag = dragOf(touch);
    return {
      base: touch.start,
      knob: { x: touch.start.x + drag.x, y: touch.start.y + drag.y },
    };
  }

  private find(role: Touch['role']) {
    return [...this.touches.values()].find((t) => t.role === role);
  }

  private follow(e: PointerEvent) {
    const touch = this.touches.get(e.pointerId);
    if (!touch) return undefined;
    // Browsers bundle fast movement; every step matters when circling.
    const steps = e.getCoalescedEvents?.() ?? [];
    for (const { clientX, clientY } of [...steps, e]) {
      touch.now = { x: clientX, y: clientY };
      trackSwipe(touch);
    }
    return touch;
  }

  private movement(): Vec {
    const touch = this.find('move');
    if (touch) {
      const drag = dragOf(touch);
      const move = { x: drag.x / JOYSTICK_RADIUS, y: drag.y / JOYSTICK_RADIUS };
      return Math.hypot(move.x, move.y) < DEAD_ZONE ? { x: 0, y: 0 } : move;
    }
    const axis = (minus: string, plus: string) =>
      Number(this.keys.has(plus)) - Number(this.keys.has(minus));
    return { x: axis('left', 'right'), y: axis('up', 'down') };
  }

  private down(e: PointerEvent) {
    if (e.pointerType === 'mouse') return;
    this.touchMode = true;
    const at = { x: e.clientX, y: e.clientY };
    const layout = this.layout();
    let role: Touch['role'] = 'move';
    if (at.x >= layout.width / 2) {
      // How far out from the button's centre, where 1 is its edge.
      const reach = (b: Button) => Math.hypot(at.x - b.x, at.y - b.y) / b.radius;
      const nearest = ACTIONS.reduce((a, b) => (reach(layout[b]) < reach(layout[a]) ? b : a));
      if (reach(layout[nearest]) > BUTTON_SLOP) return;
      role = nearest;
    }
    if (this.find(role)) return;
    this.touches.set(e.pointerId, { role, start: at, now: at });
  }
}

/** Thumb movement since touching down, limited to the joystick's radius. */
function dragOf({ start, now }: Touch): Vec {
  const x = now.x - start.x;
  const y = now.y - start.y;
  const k = Math.min(1, JOYSTICK_RADIUS / (Math.hypot(x, y) || 1));
  return { x: x * k, y: y * k };
}

/** Follows the thumb round the button, so sliding back undoes it. */
function trackSwipe(touch: Touch) {
  const angle = aimOf(touch);
  if (angle === 'auto') return;
  if (!touch.swipe) touch.swipe = { start: angle, sweep: 0 };
  const { start, sweep } = touch.swipe;
  const turned = sweep + turnBetween(start + sweep, angle);
  touch.swipe = { start, sweep: clamp(turned, -2 * Math.PI, 2 * Math.PI) };
}

/** Like aimOf, but remembers the last direction if the thumb crosses the middle. */
function pathEnd(touch: Touch): Aim {
  const aim = aimOf(touch);
  return aim === 'auto' && touch.swipe ? touch.swipe.start + touch.swipe.sweep : aim;
}

function aimOf(touch: Touch): Aim {
  const { x, y } = dragOf(touch);
  return Math.hypot(x, y) < AIM_DISTANCE ? 'auto' : Math.atan2(y, x);
}
