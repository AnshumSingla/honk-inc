// Floating joystick under the thumb, plus keys for trying it on a laptop.

export interface Controls {
  x: number;
  y: number;
}

const RADIUS = 50;

export function createControls(
  area: HTMLElement,
  stick: HTMLElement,
  onGrab: () => void,
  onHonk: () => void,
  grabButton: HTMLElement,
  honkButton: HTMLElement,
): { read: () => Controls; reset: () => void } {
  const knob = stick.firstElementChild as HTMLElement;
  const thumb: Controls = { x: 0, y: 0 };
  const keys = new Set<string>();
  let pointer: number | null = null;
  let originX = 0;
  let originY = 0;

  const release = () => {
    pointer = null;
    thumb.x = thumb.y = 0;
    stick.hidden = true;
  };

  area.addEventListener('pointerdown', (e) => {
    if (pointer !== null || (e.target as HTMLElement).closest('button')) return;
    pointer = e.pointerId;
    originX = e.clientX;
    originY = e.clientY;
    stick.style.left = `${originX}px`;
    stick.style.top = `${originY}px`;
    knob.style.transform = '';
    stick.hidden = false;
    area.setPointerCapture?.(e.pointerId);
  });
  area.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointer) return;
    let dx = e.clientX - originX;
    let dy = e.clientY - originY;
    const length = Math.hypot(dx, dy);
    if (length > RADIUS) {
      dx *= RADIUS / length;
      dy *= RADIUS / length;
    }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    // A small dead zone, so a resting thumb can stand still to eat.
    thumb.x = length < 8 ? 0 : dx / RADIUS;
    thumb.y = length < 8 ? 0 : dy / RADIUS;
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    area.addEventListener(type, (e) => {
      if (e.pointerId === pointer) release();
    });
  }
  area.addEventListener('contextmenu', (e) => e.preventDefault());

  grabButton.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    onGrab();
  });
  honkButton.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    onHonk();
  });

  window.addEventListener('keydown', (e) => {
    if (area.hidden || e.repeat) return;
    if (e.code === 'Space') {
      e.preventDefault();
      onHonk();
    } else if (e.code === 'KeyE' || e.code === 'Enter') onGrab();
    else keys.add(e.code);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => {
    keys.clear();
    release();
  });

  const held = (...codes: string[]) => (codes.some((c) => keys.has(c)) ? 1 : 0);

  return {
    read() {
      const x = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
      const y = held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp');
      if (x || y) {
        const length = Math.hypot(x, y);
        return { x: x / length, y: y / length };
      }
      return thumb;
    },
    reset() {
      keys.clear();
      release();
    },
  };
}
