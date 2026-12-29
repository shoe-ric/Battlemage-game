/** Where the touch controls sit, in CSS pixels. */
export interface Button {
  x: number;
  y: number;
  radius: number;
}

export interface Layout {
  width: number;
  height: number;
  /** Space kept free for the notch and rounded corners. */
  safe: { left: number; right: number; top: number; bottom: number };
  strike: Button;
  wall: Button;
  dodge: Button;
  rocks: Button;
}

export function measureLayout(): Layout {
  const css = getComputedStyle(document.documentElement);
  const inset = (side: string) => parseFloat(css.getPropertyValue(`padding-${side}`)) || 0;
  const safe = {
    left: inset('left'), right: inset('right'), top: inset('top'), bottom: inset('bottom'),
  };
  const width = window.innerWidth;
  const height = window.innerHeight;
  const right = width - safe.right;
  const bottom = height - safe.bottom;
  return {
    width,
    height,
    safe,
    strike: { x: right - 66, y: bottom - 66, radius: 46 },
    wall: { x: right - 176, y: bottom - 72, radius: 36 },
    dodge: { x: right - 54, y: bottom - 162, radius: 36 },
    rocks: { x: right - 150, y: bottom - 166, radius: 36 },
  };
}
