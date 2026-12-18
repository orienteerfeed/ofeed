import { fitWithin } from './canvasTools';

export type CaptureResult =
  | { status: 'ok'; canvas: HTMLCanvasElement }
  | { status: 'unsupported' | 'denied' | 'failed' };

/** getDisplayMedia is missing on most mobile browsers. */
export function isScreenCaptureSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function'
  );
}

function drawToCanvas(
  source: CanvasImageSource,
  width: number,
  height: number
): HTMLCanvasElement | null {
  const size = fitWithin(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, size.width, size.height);
  return canvas;
}

function waitForVideo(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    video.onloadedmetadata = () => resolve();
    video.onerror = () => reject(new Error('Capture stream failed'));
  });
}

/**
 * Captures one frame of a surface the user picks in the browser dialog.
 * Nothing is captured silently; the stream is stopped right after the frame.
 */
export async function captureScreen(): Promise<CaptureResult> {
  if (!isScreenCaptureSupported()) return { status: 'unsupported' };
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
    });
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    const ready = waitForVideo(video);
    video.srcObject = stream;
    await ready;
    await video.play();
    // One frame must be decoded before drawImage returns real pixels.
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const canvas = drawToCanvas(video, video.videoWidth, video.videoHeight);
    return canvas ? { status: 'ok', canvas } : { status: 'failed' };
  } catch (error) {
    const name = error instanceof DOMException ? error.name : '';
    return {
      status:
        name === 'NotAllowedError' || name === 'SecurityError'
          ? 'denied'
          : 'failed',
    };
  } finally {
    stream?.getTracks().forEach(track => track.stop());
  }
}

/** Fallback: an image chosen from the file or camera picker. */
export async function imageFileToCanvas(
  file: File
): Promise<HTMLCanvasElement | null> {
  try {
    const bitmap = await createImageBitmap(file);
    try {
      return drawToCanvas(bitmap, bitmap.width, bitmap.height);
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

export function canvasToPngBlob(
  canvas: HTMLCanvasElement
): Promise<Blob | null> {
  return new Promise(resolve =>
    canvas.toBlob(blob => resolve(blob), 'image/png')
  );
}

export function screenshotFileName(now: Date = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return `screenshot-${day}.png`;
}
