// Everything on screen is drawn here with plain shapes. No image files.

import { GOOSE_COLORS } from '../shared/constants.ts';

type Ctx = CanvasRenderingContext2D;

const INK = '#2b3440';

export function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, fill: string, stroke?: string): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

export function box(ctx: Ctx, x: number, y: number, w: number, h: number, fill: string, stroke?: string): void {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);
  }
}

function shape(ctx: Ctx, points: number[], fill: string): void {
  ctx.beginPath();
  ctx.moveTo(points[0], points[1]);
  for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

export interface GooseLook {
  color: number;
  prop: number;
  facing: 1 | -1;
  waddle: number;
  honking: boolean;
  faded: boolean;
}

/** (x, y) is where the feet touch the floor. */
export function drawGoose(ctx: Ctx, x: number, y: number, look: GooseLook): void {
  const colour = GOOSE_COLORS[look.color % GOOSE_COLORS.length];
  ellipse(ctx, x, y + 2, 19, 7, 'rgba(0,0,0,0.18)');
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(look.waddle);
  ctx.scale(look.facing, 1);
  if (look.faded) ctx.globalAlpha = 0.45;

  box(ctx, -7, -6, 4, 7, '#f08c00');
  box(ctx, 3, -6, 4, 7, '#f08c00');
  shape(ctx, [-16, -22, -27, -28, -18, -12], '#fff');
  ellipse(ctx, -2, -16, 18, 12, '#fff', INK);
  ellipse(ctx, -6, -17, 10, 7, '#dde3ea');

  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(9, -20);
  ctx.quadraticCurveTo(17, -26, 14, -37);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 11;
  ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 8;
  ctx.stroke();

  // Collar in your colour, so you can spot yourself.
  box(ctx, 9, -28, 11, 5, colour);
  ellipse(ctx, 15, -39, 8.5, 8, '#fff', INK);
  if (look.honking) {
    shape(ctx, [22, -43, 35, -44, 22, -38], '#f08c00');
    shape(ctx, [22, -37, 33, -31, 21, -34], '#f08c00');
  } else shape(ctx, [22, -42, 33, -38, 22, -35], '#f08c00');
  ellipse(ctx, 17, -41, 2, 2, INK);

  if (look.prop === 0) shape(ctx, [13, -24, 18, -23, 20, -9, 16, -5, 12, -10], colour); // tie
  else if (look.prop === 1) {
    shape(ctx, [10, -24, 13, -24, 18, -12, 15, -12], colour); // lanyard
    box(ctx, 13, -13, 8, 10, '#fff', colour);
  } else if (look.prop === 2) {
    ctx.beginPath(); // headphones
    ctx.arc(15, -40, 10, Math.PI, Math.PI * 1.9);
    ctx.strokeStyle = colour;
    ctx.lineWidth = 3;
    ctx.stroke();
    ellipse(ctx, 8, -38, 4, 5, colour);
  } else {
    shape(ctx, [9, -46, 20, -46, 13, -62], colour); // party hat
    ellipse(ctx, 13, -62, 3, 3, '#fff', colour);
  }
  ctx.restore();
}

/** Centred on (x, y). */
export function drawItem(ctx: Ctx, kind: number, x: number, y: number): void {
  if (kind === 0) {
    box(ctx, x - 11, y - 10, 22, 16, '#f97316', INK);
    box(ctx, x - 12, y - 13, 24, 5, '#fdba74', INK);
    box(ctx, x - 3, y - 6, 6, 6, '#fff');
  } else if (kind === 1) {
    box(ctx, x - 18, y - 8, 36, 15, '#374151', INK);
    for (let row = 0; row < 2; row++) for (let col = 0; col < 7; col++) box(ctx, x - 15 + col * 4.6, y - 5 + row * 5, 3, 3, '#e5e7eb');
  } else if (kind === 2) {
    box(ctx, x - 7, y - 15, 18, 22, '#e5e7eb', INK);
    box(ctx, x - 11, y - 12, 18, 22, '#fff', INK);
    for (let i = 0; i < 4; i++) box(ctx, x - 8, y - 8 + i * 4, 12, 1.5, '#9ca3af');
    box(ctx, x - 6, y + 4, 9, 4, '#dc2626');
  } else {
    box(ctx, x - 14, y - 20, 28, 19, '#4b5563', INK);
    box(ctx, x - 11, y - 17, 22, 13, '#7dd3fc');
    shape(ctx, [x - 16, y - 1, x + 16, y - 1, x + 20, y + 7, x - 20, y + 7], '#9ca3af');
  }
}

const HUMAN_STYLE = [
  { name: 'Manager', shirt: '#1e3a8a', hair: '#6b7280' },
  { name: 'Admin', shirt: '#7e22ce', hair: '#3f2a1d' },
  { name: 'Presenter', shirt: '#0f766e', hair: '#111827' },
  { name: 'Security', shirt: '#111827', hair: '#7c2d12' },
];
export const humanName = (role: number): string => HUMAN_STYLE[role].name;

export function drawHuman(ctx: Ctx, x: number, y: number, role: number, facing: 1 | -1, step: number): void {
  const style = HUMAN_STYLE[role];
  ellipse(ctx, x, y + 2, 20, 8, 'rgba(0,0,0,0.2)');
  box(ctx, x - 10, y - 22, 8, 22 + step, '#374151');
  box(ctx, x + 2, y - 22, 8, 22 - step, '#374151');
  box(ctx, x - 14, y - 52, 28, 32, style.shirt, INK);
  if (role === 0) shape(ctx, [x - 3, y - 52, x + 3, y - 52, x + 4, y - 36, x, y - 31, x - 4, y - 36], '#dc2626');
  ellipse(ctx, x, y - 63, 12, 12, '#e0ac82', INK);
  ctx.beginPath();
  ctx.arc(x, y - 65, 12, Math.PI, Math.PI * 2);
  ctx.fillStyle = style.hair;
  ctx.fill();
  ellipse(ctx, x + facing * 2 - 3, y - 62, 1.6, 1.6, INK);
  ellipse(ctx, x + facing * 2 + 5, y - 62, 1.6, 1.6, INK);
}
