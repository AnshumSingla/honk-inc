// The tilted view of the office. The floor is drawn once and copied each frame;
// only furniture and characters in view are redrawn on top, far to near.

import { GOOSE_COLORS } from '../shared/constants.ts';
import {
  CABIN,
  HIDE_SPOTS,
  inRect,
  MEETING_ROOM,
  NESTS,
  PANTRY,
  RECEPTION,
  SOLIDS,
  WALLS,
  WORLD,
} from '../shared/map.ts';
import type { Point, Solid } from '../shared/map.ts';
import { box, drawGoose, drawHuman, drawItem, ellipse, humanName } from './sprites.ts';

/** How much the ground is squashed to look tilted. */
const TILT = 0.82;
/** Room above the back wall for tall things. */
const HEADROOM = 90;
const MAX_FLOOR_SCALE = 1.6;

export interface SceneGoose extends Point {
  id: number;
  name: string;
  color: number;
  prop: number;
  dir: number;
  moving: boolean;
  stunned: boolean;
  honking: boolean;
  away: boolean;
  immune: boolean;
  held: number;
  eat: number;
  you: boolean;
}
export interface SceneHuman extends Point {
  role: number;
  dir: number;
  mood: number;
  carrying: number;
  moving: boolean;
}
export interface SceneItem extends Point {
  kind: number;
  holder: number;
  homeX: number;
  homeY: number;
  tethered: boolean;
}
export interface Popup extends Point {
  text: string;
  age: number;
  color: string;
}
export interface Route {
  /** Waypoints from your goose to the destination, through the doors. */
  points: Point[];
  end: Point;
  radius: number;
  label: string;
  arrived: boolean;
}
export interface Scene {
  time: number;
  geese: SceneGoose[];
  humans: SceneHuman[];
  items: SceneItem[];
  popups: Popup[];
  /** Where the camera looks; null shows the whole office. */
  focus: Point | null;
  /** Places your tasks point to. */
  goals: (Point & { icon: number })[];
  route: Route | null;
  presenting: boolean;
  lite: boolean;
}

interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
  height: number;
  kind: Solid['kind'];
}

// Long walls are cut into short blocks so geese can be in front of one end and behind the other.
const BLOCKS: Block[] = SOLIDS.flatMap((s) => {
  if (s.kind !== 'wall' || s.h <= 40) return [s];
  const pieces = Math.ceil(s.h / 40);
  return Array.from({ length: pieces }, (_, i) => ({ ...s, y: s.y + (i * s.h) / pieces, h: s.h / pieces }));
});

const LOOKS: Record<Solid['kind'], [top: string, front: string]> = {
  wall: ['#f8fafc', '#aab7c4'],
  desk: ['#c8955f', '#9a6c3f'],
  table: ['#b07d4f', '#855a34'],
  counter: ['#e2e8f0', '#94a3b8'],
  fridge: ['#f1f5f9', '#cbd5e1'],
  printer: ['#d1d5db', '#6b7280'],
  sofa: ['#f87171', '#dc2626'],
  plant: ['#a16207', '#854d0e'],
  screen: ['#1f2937', '#374151'],
};

export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private floor: HTMLCanvasElement | null = null;
  private floorScale = 0;
  private dpr = 1;
  private lite = false;
  private width = 0;
  private height = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  /** Matches the canvas to the screen. Very dense screens are capped to save work. */
  private resize(lite: boolean): void {
    const dpr = Math.min(window.devicePixelRatio || 1, lite ? 1 : 1.5);
    const width = Math.round(this.canvas.clientWidth * dpr);
    const height = Math.round(this.canvas.clientHeight * dpr);
    if (width === this.width && height === this.height && dpr === this.dpr && lite === this.lite) return;
    this.dpr = dpr;
    this.lite = lite;
    this.width = this.canvas.width = width;
    this.height = this.canvas.height = height;
  }

  draw(scene: Scene): void {
    this.resize(scene.lite);
    const { ctx, width, height } = this;
    if (!width || !height) return;

    // How many screen pixels one office unit takes, and where the office starts on screen.
    let s: number;
    let ox: number;
    let oy: number;
    if (scene.focus) {
      s = Math.min(width / 440, height / 560);
      const clampAxis = (screen: number, centre: number, low: number, high: number) => {
        const span = (high - low) * s;
        if (span <= screen) return (screen - span) / 2 - low * s;
        return Math.min(-low * s, Math.max(screen - high * s, screen / 2 - centre * s));
      };
      ox = clampAxis(width, scene.focus.x, 0, WORLD.w);
      // Leave some slack under the office so the buttons never cover your goose.
      oy = clampAxis(height, scene.focus.y * TILT, -HEADROOM, WORLD.h * TILT + 150);
    } else {
      const worldH = WORLD.h * TILT + HEADROOM;
      s = Math.min(width / WORLD.w, height / worldH);
      ox = (width - WORLD.w * s) / 2;
      oy = (height - worldH * s) / 2 + HEADROOM * s;
    }
    ox = Math.round(ox);
    oy = Math.round(oy);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#5b6b7a';
    ctx.fillRect(0, 0, width, height);
    this.prepareFloor(Math.min(s, MAX_FLOOR_SCALE));
    ctx.drawImage(this.floor!, ox, oy - HEADROOM * s, WORLD.w * s, (WORLD.h * TILT + HEADROOM) * s);
    ctx.setTransform(s, 0, 0, s, ox, oy);

    const view = { left: -ox / s - 60, right: (width - ox) / s + 60, top: -oy / s - 90, bottom: (height - oy) / s + 90 };
    const visible = (x: number, y: number) => x > view.left && x < view.right && y * TILT > view.top && y * TILT < view.bottom;

    if (scene.presenting) box(ctx, 190, -62, 180, 50, '#fef9c3', '#1f2937');
    if (scene.presenting) for (let i = 0; i < 5; i++) box(ctx, 205 + i * 32, -18 - (i + 1) * 7, 20, (i + 1) * 7, '#2563eb');

    const byId = new Map(scene.geese.map((g) => [g.id, g]));
    for (const item of scene.items) {
      const holder = item.holder >= 0 ? byId.get(item.holder) : undefined;
      if (!item.tethered || !holder) continue;
      ctx.beginPath();
      ctx.moveTo(item.homeX, item.homeY * TILT - 30);
      ctx.quadraticCurveTo((item.homeX + holder.x) / 2, Math.max(item.homeY, holder.y) * TILT + 10, holder.x, holder.y * TILT - 8);
      ctx.strokeStyle = '#111827';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    const me = scene.geese.find((g) => g.you);
    if (scene.route && me) this.trail(scene.route, me, scene.time);

    const queue: [depth: number, draw: () => void][] = [];
    for (const b of BLOCKS) {
      if (b.x + b.w < view.left || b.x > view.right || (b.y + b.h) * TILT < view.top || b.y * TILT - b.height > view.bottom) continue;
      queue.push([b.y + b.h, () => this.block(b)]);
    }
    for (const item of scene.items) {
      if (item.holder >= 0 || !visible(item.x, item.y)) continue;
      // Things resting on furniture are lifted onto its top.
      const on = SOLIDS.find((solid) => inRect(item, solid));
      const lift = on ? on.height : 0;
      queue.push([on ? on.y + on.h + 1 : item.y - 12, () => drawItem(ctx, item.kind, item.x, item.y * TILT - lift - 4)]);
    }
    for (const g of scene.geese) {
      if (!visible(g.x, g.y)) continue;
      queue.push([g.y, () => this.goose(g, scene)]);
    }
    for (const h of scene.humans) {
      if (!visible(h.x, h.y)) continue;
      queue.push([
        h.y,
        () => {
          const facing = Math.cos(h.dir) < 0 ? -1 : 1;
          const step = h.moving ? Math.sin(scene.time * 12) * 3 : 0;
          drawHuman(ctx, h.x, h.y * TILT, h.role, facing, step);
          if (h.carrying >= 0) drawItem(ctx, h.carrying, h.x + facing * 18, h.y * TILT - 34);
        },
      ]);
    }
    queue.sort((a, b) => a[0] - b[0]);
    for (const [, drawIt] of queue) drawIt();

    // Labels go on last so furniture never hides who is who.
    const text = scene.focus ? 1 : Math.max(1, 13 / (12 * s));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const h of scene.humans) {
      if (!visible(h.x, h.y)) continue;
      this.label(humanName(h.role), h.x, h.y * TILT - 88, '#1f2937', text);
      if (h.mood) this.label(h.mood === 1 ? '!' : '?', h.x, h.y * TILT - 108, h.mood === 1 ? '#dc2626' : '#d97706', text * 1.5);
    }
    for (const g of scene.geese) {
      if (!visible(g.x, g.y)) continue;
      const colour = GOOSE_COLORS[g.color % GOOSE_COLORS.length];
      this.label(g.you ? `▼ ${g.name}` : g.name, g.x, g.y * TILT - 72, colour, text);
      if (g.honking) this.shout('HONK!', g.x + 34, g.y * TILT - 58, 18 * text);
      if (g.eat > 0) {
        box(ctx, g.x - 20, g.y * TILT - 90, 40, 6, '#fff', '#1f2937');
        box(ctx, g.x - 20, g.y * TILT - 90, 40 * g.eat, 6, '#16a34a');
      }
    }
    if (scene.route) {
      const { end, label } = scene.route;
      const bob = Math.sin(scene.time * 6) * 5;
      if (visible(end.x, end.y)) this.shout(`▼ ${label}`, end.x, end.y * TILT - 66 + bob, 20 * text, '#ffb347');
    }
    for (const p of scene.popups) {
      ctx.globalAlpha = Math.max(0, 1 - p.age / 1.4);
      this.shout(p.text, p.x, p.y * TILT - 90 - p.age * 34, 22 * text, p.color);
      ctx.globalAlpha = 1;
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (scene.focus) {
      this.arrows(scene, s, ox, oy);
      if (scene.route && me) this.wayArrow(scene.route, me, scene.time, s, ox, oy);
      this.minimap(scene);
    }
  }

  /** Marching dots on the floor, and a ring around the destination. */
  private trail(route: Route, from: Point, time: number): void {
    const { ctx } = this;
    const gap = 34;
    let previous = from;
    let next = 30 + ((time * 70) % gap);
    let walked = 0;
    for (const point of route.points) {
      const span = Math.hypot(point.x - previous.x, point.y - previous.y);
      while (next < walked + span) {
        const t = (next - walked) / span;
        const x = previous.x + (point.x - previous.x) * t;
        const y = previous.y + (point.y - previous.y) * t;
        ellipse(ctx, x, y * TILT, 7, 6, '#f26b1d', '#fff');
        next += gap;
      }
      walked += span;
      previous = point;
    }
    const pulse = 1 + Math.sin(time * 6) * 0.07;
    ctx.beginPath();
    ctx.ellipse(route.end.x, route.end.y * TILT, route.radius * pulse, route.radius * pulse * TILT, 0, 0, Math.PI * 2);
    ctx.strokeStyle = route.arrived ? '#16a34a' : '#f26b1d';
    ctx.lineWidth = 6;
    ctx.stroke();
  }

  /** When the destination is off screen, a named arrow says which way to set off. */
  private wayArrow(route: Route, from: Point, time: number, s: number, ox: number, oy: number): void {
    const { ctx, width, height, dpr } = this;
    const endX = route.end.x * s + ox;
    const endY = route.end.y * TILT * s + oy;
    if (endX > 0 && endX < width && endY > 0 && endY < height) return;
    // Aim a little way along the path, so the arrow agrees with the dots.
    const ahead = route.points.find((p) => Math.hypot(p.x - from.x, p.y - from.y) > 90) ?? route.end;
    const angle = Math.atan2((ahead.y - from.y) * TILT, ahead.x - from.x);
    const gx = from.x * s + ox;
    const gy = from.y * TILT * s + oy;
    const reach = 130 * dpr;
    const x = Math.max(48 * dpr, Math.min(width - 48 * dpr, gx + Math.cos(angle) * reach));
    const y = Math.max(170 * dpr, Math.min(height - 190 * dpr, gy + Math.sin(angle) * reach));
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dpr, dpr);
    ctx.save();
    ctx.rotate(angle);
    ctx.translate(Math.sin(time * 8) * 4, 0);
    ctx.beginPath();
    ctx.moveTo(30, 0);
    ctx.lineTo(4, -20);
    ctx.lineTo(4, -8);
    ctx.lineTo(-24, -8);
    ctx.lineTo(-24, 8);
    ctx.lineTo(4, 8);
    ctx.lineTo(4, 20);
    ctx.closePath();
    ctx.fillStyle = '#f26b1d';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.restore();
    this.shout(route.label, 0, 34, 16, '#fff');
    ctx.restore();
  }

  private label(text: string, x: number, y: number, colour: string, scale: number): void {
    const { ctx } = this;
    ctx.font = `700 ${12 * scale}px system-ui, sans-serif`;
    const w = ctx.measureText(text).width + 8 * scale;
    box(ctx, x - w / 2, y - 8 * scale, w, 16 * scale, colour);
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x, y + 0.5);
  }

  private shout(text: string, x: number, y: number, size: number, colour = '#fff'): void {
    const { ctx } = this;
    ctx.font = `900 ${size}px system-ui, sans-serif`;
    ctx.lineWidth = 4;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#1f2937';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = colour;
    ctx.fillText(text, x, y);
  }

  private goose(g: SceneGoose, scene: Scene): void {
    const { ctx } = this;
    const y = g.y * TILT;
    if (g.you) ellipse(ctx, g.x, y + 2, 27, 12, 'rgba(255,255,255,0.55)', GOOSE_COLORS[g.color % GOOSE_COLORS.length]);
    const blink = g.immune && !scene.lite && Math.floor(scene.time * 8) % 2 === 0;
    drawGoose(ctx, g.x, y, {
      color: g.color,
      prop: g.prop,
      facing: Math.cos((g.dir * Math.PI) / 180) < 0 ? -1 : 1,
      waddle: g.moving && !scene.lite ? Math.sin(scene.time * 16 + g.id) * 0.12 : 0,
      honking: g.honking,
      faded: g.away || blink || g.stunned,
    });
    if (g.held >= 0) drawItem(ctx, g.held, g.x + (Math.cos((g.dir * Math.PI) / 180) < 0 ? -28 : 28), y - 24);
  }

  private block(b: Block): void {
    const { ctx } = this;
    const [top, front] = LOOKS[b.kind];
    const y = b.y * TILT - b.height;
    const depth = b.h * TILT;
    const line = b.kind === 'wall' ? undefined : '#3f3a36';
    if (b.kind === 'plant') {
      box(ctx, b.x + 8, y + depth + 8, b.w - 16, b.height - 8, front, line);
      ellipse(ctx, b.x + b.w / 2, y + depth - 2, 24, 18, '#15803d', '#14532d');
      ellipse(ctx, b.x + b.w / 2 - 9, y + depth - 14, 13, 13, '#22c55e');
      ellipse(ctx, b.x + b.w / 2 + 10, y + depth - 9, 11, 11, '#16a34a');
      return;
    }
    box(ctx, b.x, y + depth, b.w, b.height, front, line);
    box(ctx, b.x, y, b.w, depth, top, line);
    if (b.kind === 'desk') {
      box(ctx, b.x + b.w / 2 - 22, y - 24, 44, 28, '#1f2937', '#111827');
      box(ctx, b.x + b.w / 2 - 18, y - 20, 36, 20, '#93c5fd');
      box(ctx, b.x + 12, y + depth / 2, 12, 12, '#fff', '#64748b');
    } else if (b.kind === 'printer') {
      box(ctx, b.x + 20, y - 8, b.w - 40, 16, '#fff', '#374151');
      box(ctx, b.x + b.w - 18, y + depth + 8, 8, 6, '#22c55e');
    } else if (b.kind === 'fridge') {
      box(ctx, b.x + 6, y + depth + 30, b.w - 12, 2, '#64748b');
      box(ctx, b.x + 8, y + depth + 10, 4, 16, '#475569');
      box(ctx, b.x + 8, y + depth + 40, 4, 22, '#475569');
    } else if (b.kind === 'sofa') {
      box(ctx, b.x, y - 14, b.w, 20, '#ef4444', '#7f1d1d');
    } else if (b.kind === 'table' && b.w > 200) {
      for (let i = 0; i < 4; i++) box(ctx, b.x + 20 + i * 62, y + 18, 24, 18, '#fff', '#64748b');
    }
  }

  private prepareFloor(scale: number): void {
    if (this.floor && Math.abs(scale - this.floorScale) < 0.001) return;
    this.floorScale = scale;
    const floor = (this.floor ??= document.createElement('canvas'));
    floor.width = Math.ceil(WORLD.w * scale);
    floor.height = Math.ceil((WORLD.h * TILT + HEADROOM) * scale);
    const ctx = floor.getContext('2d', { alpha: false })!;
    ctx.setTransform(scale, 0, 0, scale, 0, HEADROOM * scale);

    // Back wall, then carpet.
    box(ctx, 0, -HEADROOM, WORLD.w, HEADROOM, '#8ea0b0');
    for (let x = 620; x < 1080; x += 150) box(ctx, x, -70, 100, 45, '#bae6fd', '#fff');
    box(ctx, 0, 0, WORLD.w, WORLD.h * TILT, '#b9c6cf');
    for (let x = 0; x < WORLD.w; x += 80) {
      for (let y = (x / 80) % 2 ? 80 : 0; y < WORLD.h; y += 160) box(ctx, x, y * TILT, 80, 80 * TILT, '#b3c0ca');
    }
    const room = (r: { x: number; y: number; w: number; h: number }, colour: string, name: string) => {
      box(ctx, r.x, r.y * TILT, r.w, r.h * TILT, colour);
      ctx.fillStyle = 'rgba(31,41,55,0.45)';
      ctx.font = '800 24px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(name, r.x + r.w / 2, (r.y + r.h - 80) * TILT);
    };
    room(MEETING_ROOM, '#9fb4d4', 'MEETING ROOM');
    room(CABIN, '#d6b98c', "MANAGER'S CABIN");
    room(PANTRY, '#e7e2c8', 'PANTRY');
    room(RECEPTION, '#c9b8d8', 'RECEPTION');
    for (let x = PANTRY.x; x < WORLD.w; x += 60) box(ctx, x, PANTRY.y * TILT, 2, PANTRY.h * TILT, '#d4cfb0');
    for (const spot of HIDE_SPOTS) {
      ellipse(ctx, spot.x + spot.w / 2, (spot.y + spot.h / 2) * TILT, spot.w / 2 + 30, (spot.h / 2 + 30) * TILT, 'rgba(22,101,52,0.12)');
    }
    for (const nest of NESTS) {
      ellipse(ctx, nest.x, nest.y * TILT, nest.r, nest.r * TILT, '#d9a441', '#8a5a12');
      ellipse(ctx, nest.x, nest.y * TILT, nest.r * 0.68, nest.r * 0.68 * TILT, '#f1cc7a');
      ctx.fillStyle = '#6b4308';
      ctx.font = '900 26px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('NEST', nest.x, nest.y * TILT + 9);
    }
    // Low outer walls so the edge of the office is obvious.
    box(ctx, 0, 0, 8, WORLD.h * TILT, '#aab7c4');
    box(ctx, WORLD.w - 8, 0, 8, WORLD.h * TILT, '#aab7c4');
    box(ctx, 0, WORLD.h * TILT - 8, WORLD.w, 8, '#aab7c4');
  }

  /** A pointer at the edge of the screen for each task that is out of view. */
  private arrows(scene: Scene, s: number, ox: number, oy: number): void {
    const { ctx, width, height, dpr } = this;
    const margin = 30 * dpr;
    const bottom = height - 150 * dpr;
    for (const goal of scene.goals) {
      const x = goal.x * s + ox;
      const y = (goal.y * TILT - 24) * s + oy;
      if (x > 0 && x < width && y > 0 && y < height) {
        const bob = Math.sin(scene.time * 6) * 4 * dpr;
        this.pointer(x, y - 34 * dpr + bob, Math.PI / 2, goal.icon);
        continue;
      }
      const cx = width / 2;
      const cy = height / 2;
      const px = Math.max(margin, Math.min(width - margin, x));
      const top = (px > width - 120 * dpr ? 158 : 112) * dpr;
      const py = Math.max(top, Math.min(bottom, y));
      this.pointer(px, py, Math.atan2(y - cy, x - cx), goal.icon);
    }
    ctx.globalAlpha = 1;
  }

  private pointer(x: number, y: number, angle: number, icon: number): void {
    const { ctx, dpr } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(dpr, dpr);
    ellipse(ctx, 0, 0, 17, 17, '#fff', '#1f2937');
    if (icon < 4) {
      ctx.save();
      ctx.scale(0.65, 0.65);
      drawItem(ctx, icon, 0, 3);
      ctx.restore();
    } else {
      ctx.fillStyle = '#1f2937';
      ctx.font = '900 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(icon === 4 ? '♪' : '★', 0, 1);
    }
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(27, 0);
    ctx.lineTo(18, -7);
    ctx.lineTo(18, 7);
    ctx.fillStyle = '#f26b1d';
    ctx.fill();
    ctx.restore();
  }

  private minimap(scene: Scene): void {
    const { ctx, width, dpr } = this;
    const w = 96 * dpr;
    const k = w / WORLD.w;
    const h = WORLD.h * k;
    const x = width - w - 6 * dpr;
    const y = 62 * dpr;
    ctx.globalAlpha = 0.85;
    box(ctx, x, y, w, h, '#e2e8f0', '#1f2937');
    for (const wall of WALLS) box(ctx, x + wall.x * k, y + wall.y * k, Math.max(1, wall.w * k), Math.max(1, wall.h * k), '#64748b');
    for (const nest of NESTS) ellipse(ctx, x + nest.x * k, y + nest.y * k, 4 * dpr, 4 * dpr, '#d9a441');
    if (scene.route) {
      const { end } = scene.route;
      const big = (4 + Math.abs(Math.sin(scene.time * 5)) * 3) * dpr;
      ellipse(ctx, x + end.x * k, y + end.y * k, big, big, '#f26b1d', '#1f2937');
    }
    for (const human of scene.humans) box(ctx, x + human.x * k - 2 * dpr, y + human.y * k - 2 * dpr, 4 * dpr, 4 * dpr, '#1f2937');
    for (const g of scene.geese) {
      const r = (g.you ? 3.5 : 2.5) * dpr;
      ellipse(ctx, x + g.x * k, y + g.y * k, r, r, GOOSE_COLORS[g.color % GOOSE_COLORS.length], g.you ? '#fff' : undefined);
    }
    ctx.globalAlpha = 1;
  }
}
