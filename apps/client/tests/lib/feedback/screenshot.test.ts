import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canvasToPngBlob,
  captureScreen,
  imageFileToCanvas,
  isScreenCaptureSupported,
  screenshotFileName,
} from '@/lib/feedback/screenshot';

const drawImage = vi.fn();
const originalCreate = document.createElement.bind(document);

function setMediaDevices(value: unknown) {
  Object.defineProperty(navigator, 'mediaDevices', {
    value,
    configurable: true,
  });
}

function fakeStream() {
  const stop = vi.fn();
  return { stream: { getTracks: () => [{ stop }] }, stop };
}

function fakeVideo(width: number, height: number, failMetadata = false) {
  let onloadedmetadata: (() => void) | null = null;
  let onerror: (() => void) | null = null;
  return {
    muted: false,
    playsInline: false,
    videoWidth: width,
    videoHeight: height,
    play: vi.fn().mockResolvedValue(undefined),
    set onloadedmetadata(fn: (() => void) | null) {
      onloadedmetadata = fn;
    },
    set onerror(fn: (() => void) | null) {
      onerror = fn;
    },
    set srcObject(_: unknown) {
      queueMicrotask(() => (failMetadata ? onerror?.() : onloadedmetadata?.()));
    },
  };
}

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (() => ({ drawImage })) as never
  );
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
    cb();
    return 1;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setMediaDevices(undefined);
  drawImage.mockClear();
});

function useVideo(video: ReturnType<typeof fakeVideo>) {
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) =>
    tag === 'video' ? video : originalCreate(tag)) as never);
}

describe('screen capture', () => {
  it('detects getDisplayMedia support', () => {
    setMediaDevices(undefined);
    expect(isScreenCaptureSupported()).toBe(false);
    setMediaDevices({ getDisplayMedia: vi.fn() });
    expect(isScreenCaptureSupported()).toBe(true);
  });

  it('reports unsupported without touching the camera', async () => {
    setMediaDevices(undefined);
    await expect(captureScreen()).resolves.toEqual({ status: 'unsupported' });
  });

  it('draws one frame, scales down and stops the stream', async () => {
    const { stream, stop } = fakeStream();
    setMediaDevices({ getDisplayMedia: vi.fn().mockResolvedValue(stream) });
    const video = fakeVideo(5120, 2560);
    useVideo(video);
    const result = await captureScreen();
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.canvas.width).toBe(2560);
      expect(result.canvas.height).toBe(1280);
    }
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 2560, 1280);
    expect(stop).toHaveBeenCalled();
  });

  it('maps a permission denial', async () => {
    setMediaDevices({
      getDisplayMedia: vi
        .fn()
        .mockRejectedValue(new DOMException('no', 'NotAllowedError')),
    });
    await expect(captureScreen()).resolves.toEqual({ status: 'denied' });
  });

  it('maps other failures, and still stops the stream', async () => {
    const { stream, stop } = fakeStream();
    setMediaDevices({ getDisplayMedia: vi.fn().mockResolvedValue(stream) });
    useVideo(fakeVideo(10, 10, true));
    await expect(captureScreen()).resolves.toEqual({ status: 'failed' });
    expect(stop).toHaveBeenCalled();
  });

  it('fails when no 2d context is available', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { stream } = fakeStream();
    setMediaDevices({ getDisplayMedia: vi.fn().mockResolvedValue(stream) });
    useVideo(fakeVideo(10, 10));
    await expect(captureScreen()).resolves.toEqual({ status: 'failed' });
  });
});

describe('image fallback', () => {
  it('draws a chosen image to a canvas and releases the bitmap', async () => {
    const close = vi.fn();
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockResolvedValue({ width: 30, height: 20, close })
    );
    const canvas = await imageFileToCanvas(
      new File(['x'], 'a.png', { type: 'image/png' })
    );
    expect(canvas?.width).toBe(30);
    expect(close).toHaveBeenCalled();
  });

  it('returns null for an undecodable image', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn().mockRejectedValue(new Error('x'))
    );
    await expect(
      imageFileToCanvas(new File(['x'], 'a.png', { type: 'image/png' }))
    ).resolves.toBeNull();
  });
});

describe('export helpers', () => {
  it('wraps toBlob and names the file by day', async () => {
    const blob = new Blob(['x'], { type: 'image/png' });
    const canvas = {
      toBlob: (cb: (b: Blob | null) => void) => cb(blob),
    } as unknown as HTMLCanvasElement;
    await expect(canvasToPngBlob(canvas)).resolves.toBe(blob);
    expect(screenshotFileName(new Date('2026-12-05T10:00:00Z'))).toBe(
      'screenshot-2026-12-05.png'
    );
    expect(screenshotFileName()).toMatch(/^screenshot-\d{4}-\d{2}-\d{2}\.png$/);
  });
});
