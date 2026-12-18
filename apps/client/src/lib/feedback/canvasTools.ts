export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export type EditorTool = 'cover' | 'highlight';

/** Longest edge of a screenshot; larger captures are scaled down. */
export const MAX_SCREENSHOT_EDGE = 2560;
export const HIGHLIGHT_COLOR = '#e5252a';

/** Client point to canvas pixel space, clamped to the canvas. */
export function toCanvasPoint(
  clientX: number,
  clientY: number,
  bounds: { left: number; top: number; width: number; height: number },
  canvas: { width: number; height: number }
): Point {
  const scaleX = bounds.width > 0 ? canvas.width / bounds.width : 1;
  const scaleY = bounds.height > 0 ? canvas.height / bounds.height : 1;
  const clamp = (value: number, max: number) =>
    Math.min(Math.max(value, 0), max);
  return {
    x: clamp((clientX - bounds.left) * scaleX, canvas.width),
    y: clamp((clientY - bounds.top) * scaleY, canvas.height),
  };
}

export function normalizeRect(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

/** A drag shorter than this is a click, not a rectangle. */
export function isMeaningfulRect(rect: Rect, minimum = 4): boolean {
  return rect.width >= minimum && rect.height >= minimum;
}

type Ctx = Pick<
  CanvasRenderingContext2D,
  'fillRect' | 'strokeRect' | 'save' | 'restore'
> &
  Partial<
    Pick<
      CanvasRenderingContext2D,
      'fillStyle' | 'strokeStyle' | 'lineWidth' | 'globalAlpha'
    >
  >;

/**
 * Cover: an opaque rectangle burned into the pixels. Alpha is forced to 1 so
 * the covered content cannot be recovered from the exported PNG.
 */
export function drawCover(ctx: Ctx, rect: Rect): void {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#000000';
  ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
  ctx.restore();
}

/** Highlight: a red outline, thickness scaled to the image size. */
export function drawHighlight(ctx: Ctx, rect: Rect, canvasWidth: number): void {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = HIGHLIGHT_COLOR;
  ctx.lineWidth = Math.max(3, Math.round(canvasWidth / 300));
  ctx.strokeRect(rect.x, rect.y, rect.width, rect.height);
  ctx.restore();
}

export function drawTool(
  ctx: Ctx,
  tool: EditorTool,
  rect: Rect,
  canvasWidth: number
): void {
  if (tool === 'cover') drawCover(ctx, rect);
  else drawHighlight(ctx, rect, canvasWidth);
}

/** Size after scaling the longest edge down to `max` (never up). */
export function fitWithin(
  width: number,
  height: number,
  max = MAX_SCREENSHOT_EDGE
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= max) return { width, height };
  const scale = max / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
