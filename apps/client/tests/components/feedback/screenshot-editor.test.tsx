import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../utils/account-i18n';

const mocks = vi.hoisted(() => ({
  toBlob: vi.fn(),
}));
vi.mock('@/lib/feedback/screenshot', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/feedback/screenshot')>()),
  canvasToPngBlob: mocks.toBlob,
}));

const { ScreenshotEditor } =
  await import('@/components/organisms/ScreenshotEditor');
type Handle =
  import('@/components/organisms/ScreenshotEditor').ScreenshotEditorHandle;

const ctx = {
  drawImage: vi.fn(),
  getImageData: vi.fn(),
  putImageData: vi.fn(),
  fillRect: vi.fn(),
  strokeRect: vi.fn(),
  save: vi.fn(),
  restore: vi.fn(),
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 0,
  globalAlpha: 1,
};

let snapshots = 0;

beforeEach(() => {
  snapshots = 0;
  for (const key of [
    'drawImage',
    'putImageData',
    'fillRect',
    'strokeRect',
    'save',
    'restore',
  ] as const) {
    ctx[key].mockReset();
  }
  ctx.getImageData.mockReset().mockImplementation(() => ({ id: ++snapshots }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (() => ctx) as never
  );
  vi.spyOn(
    HTMLCanvasElement.prototype,
    'getBoundingClientRect'
  ).mockReturnValue({
    left: 0,
    top: 0,
    width: 200,
    height: 100,
    right: 200,
    bottom: 100,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
});
afterEach(() => vi.restoreAllMocks());

function source(width = 400, height = 200) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function drag(
  canvas: HTMLElement,
  from: [number, number],
  to: [number, number],
  end: 'up' | 'cancel' = 'up'
) {
  fireEvent.pointerDown(canvas, {
    clientX: from[0],
    clientY: from[1],
    pointerId: 1,
  });
  fireEvent.pointerMove(canvas, {
    clientX: to[0],
    clientY: to[1],
    pointerId: 1,
  });
  if (end === 'up') {
    fireEvent.pointerUp(canvas, {
      clientX: to[0],
      clientY: to[1],
      pointerId: 1,
    });
  } else {
    fireEvent.pointerCancel(canvas, { pointerId: 1 });
  }
}

describe('ScreenshotEditor', () => {
  it('copies the captured pixels to the editing canvas', () => {
    const onRemove = vi.fn();
    render(<ScreenshotEditor source={source()} onRemove={onRemove} />);
    expect(ctx.drawImage).toHaveBeenCalled();
    const canvas = screen.getByTestId('screenshot-canvas') as HTMLCanvasElement;
    expect(canvas.width).toBe(400);
    expect(canvas.height).toBe(200);
    fireEvent.click(screen.getByRole('button', { name: 'Remove screenshot' }));
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it('burns an opaque cover into the pixels, scaled to canvas space', () => {
    render(<ScreenshotEditor source={source()} onRemove={vi.fn()} />);
    const canvas = screen.getByTestId('screenshot-canvas');
    drag(canvas, [20, 10], [120, 60]);
    // 200x100 on screen -> 400x200 in pixels: the rectangle doubles.
    expect(ctx.fillRect).toHaveBeenLastCalledWith(40, 20, 200, 100);
    expect(ctx.globalAlpha).toBe(1);
    expect(ctx.strokeRect).not.toHaveBeenCalled();
  });

  it('highlights with the other tool', () => {
    render(<ScreenshotEditor source={source()} onRemove={vi.fn()} />);
    const highlight = screen.getByRole('button', { name: 'Highlight' });
    fireEvent.click(highlight);
    expect(highlight).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Cover' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    drag(screen.getByTestId('screenshot-canvas'), [10, 10], [90, 50]);
    expect(ctx.strokeRect).toHaveBeenLastCalledWith(20, 20, 160, 80);
  });

  it('ignores a click that is not a rectangle and a cancelled drag', () => {
    render(<ScreenshotEditor source={source()} onRemove={vi.fn()} />);
    const canvas = screen.getByTestId('screenshot-canvas');
    drag(canvas, [10, 10], [11, 11]);
    drag(canvas, [10, 10], [90, 90], 'cancel');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    // preview during the drag, but never committed after the tiny click
    fireEvent.pointerMove(canvas, { clientX: 5, clientY: 5 });
    fireEvent.pointerUp(canvas, { clientX: 5, clientY: 5 });
  });

  it('undo restores the snapshot taken before the edit', () => {
    render(<ScreenshotEditor source={source()} onRemove={vi.fn()} />);
    drag(screen.getByTestId('screenshot-canvas'), [10, 10], [90, 50]);
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toBeEnabled();
    ctx.putImageData.mockClear();
    fireEvent.click(undo);
    expect(ctx.putImageData).toHaveBeenCalledWith({ id: 1 }, 0, 0);
    expect(undo).toBeDisabled();
    fireEvent.click(undo); // nothing left: no throw
  });

  it('exports a PNG file of the edited canvas', async () => {
    mocks.toBlob.mockResolvedValue(new Blob(['png'], { type: 'image/png' }));
    const ref = createRef<Handle>();
    render(<ScreenshotEditor ref={ref} source={source()} onRemove={vi.fn()} />);
    const file = await ref.current?.exportFile();
    expect(file?.type).toBe('image/png');
    expect(file?.name).toMatch(/^screenshot-.*\.png$/);

    mocks.toBlob.mockResolvedValue(null);
    await expect(ref.current?.exportFile()).resolves.toBeNull();
  });

  it('does nothing without a 2d context', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    render(<ScreenshotEditor source={source()} onRemove={vi.fn()} />);
    const canvas = screen.getByTestId('screenshot-canvas');
    drag(canvas, [10, 10], [90, 50]);
    expect(ctx.fillRect).not.toHaveBeenCalled();
  });
});
