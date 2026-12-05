import { Button } from '@/components/ui/button';
import {
  drawTool,
  isMeaningfulRect,
  normalizeRect,
  toCanvasPoint,
  type EditorTool,
  type Point,
} from '@/lib/feedback/canvasTools';
import { canvasToPngBlob, screenshotFileName } from '@/lib/feedback/screenshot';
import { Circle, Square, Trash2, Undo2 } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type Ref,
} from 'react';
import { useTranslation } from 'react-i18next';

export interface ScreenshotEditorHandle {
  /** PNG of the edited pixels (covers are burned in), or null on failure. */
  exportFile: () => Promise<File | null>;
}

export interface ScreenshotEditorProps {
  source: HTMLCanvasElement;
  onRemove: () => void;
  ref?: Ref<ScreenshotEditorHandle>;
}

interface Drag {
  pointerId: number;
  start: Point;
  base: ImageData;
}

/**
 * Canvas editor for a captured screenshot. Cover paints opaque rectangles
 * directly into the pixels (so nothing underneath is recoverable from the
 * uploaded PNG); Highlight draws a red outline; Undo restores a snapshot.
 */
export function ScreenshotEditor({
  source,
  onRemove,
  ref,
}: ScreenshotEditorProps) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const history = useRef<ImageData[]>([]);
  const drag = useRef<Drag | null>(null);
  const [tool, setTool] = useState<EditorTool>('cover');
  const [canUndo, setCanUndo] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.width = source.width;
    canvas.height = source.height;
    ctx.drawImage(source, 0, 0);
    history.current = [];
    setCanUndo(false);
  }, [source]);

  useImperativeHandle(
    ref,
    () => ({
      exportFile: async () => {
        const canvas = canvasRef.current;
        if (!canvas) return null;
        const blob = await canvasToPngBlob(canvas);
        return blob
          ? new File([blob], screenshotFileName(), { type: 'image/png' })
          : null;
      },
    }),
    []
  );

  const pointAt = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    return toCanvasPoint(
      event.clientX,
      event.clientY,
      canvas.getBoundingClientRect(),
      canvas
    );
  }, []);

  const handleDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setPointerCapture?.(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      start: pointAt(event),
      base: ctx.getImageData(0, 0, canvas.width, canvas.height),
    };
  };

  const handleMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const current = drag.current;
    const canvas = event.currentTarget;
    const ctx = canvas.getContext('2d');
    if (!current || !ctx) return;
    ctx.putImageData(current.base, 0, 0);
    drawTool(
      ctx,
      tool,
      normalizeRect(current.start, pointAt(event)),
      canvas.width
    );
  };

  const finish = (
    event: ReactPointerEvent<HTMLCanvasElement>,
    commit: boolean
  ) => {
    const current = drag.current;
    const canvas = event.currentTarget;
    const ctx = canvas.getContext('2d');
    drag.current = null;
    if (!current || !ctx) return;
    const rect = normalizeRect(current.start, pointAt(event));
    ctx.putImageData(current.base, 0, 0);
    if (commit && isMeaningfulRect(rect)) {
      history.current.push(current.base);
      drawTool(ctx, tool, rect, canvas.width);
      setCanUndo(true);
    }
  };

  const undo = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    const previous = history.current.pop();
    if (ctx && previous) ctx.putImageData(previous, 0, 0);
    setCanUndo(history.current.length > 0);
  };

  const tools: ReadonlyArray<{
    id: EditorTool;
    label: string;
    icon: typeof Square;
  }> = [
    { id: 'cover', label: t('Pages.Report.Screenshot.Cover'), icon: Square },
    {
      id: 'highlight',
      label: t('Pages.Report.Screenshot.Highlight'),
      icon: Circle,
    },
  ];

  return (
    <div data-testid="screenshot-editor" className="space-y-3">
      <div>
        <p className="text-sm font-bold text-ink">
          {t('Pages.Report.Screenshot.Title')}
        </p>
        <p className="text-xs text-ink-muted">
          {t('Pages.Report.Screenshot.Hint')}
        </p>
      </div>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={t('Pages.Report.Screenshot.CanvasLabel')}
        data-testid="screenshot-canvas"
        className="mx-auto block max-h-72 max-w-full cursor-crosshair touch-none rounded-lg border border-line bg-surface"
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={event => finish(event, true)}
        onPointerCancel={event => finish(event, false)}
      />
      <div className="flex flex-wrap items-center gap-2">
        {tools.map(({ id, label, icon: Icon }) => (
          <Button
            key={id}
            type="button"
            size="sm"
            variant={tool === id ? 'default' : 'outline'}
            aria-pressed={tool === id}
            onClick={() => setTool(id)}
          >
            <Icon aria-hidden />
            {label}
          </Button>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!canUndo}
          onClick={undo}
        >
          <Undo2 aria-hidden />
          {t('Pages.Report.Screenshot.Undo')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="ml-auto"
          onClick={onRemove}
        >
          <Trash2 aria-hidden />
          {t('Pages.Report.Screenshot.Remove')}
        </Button>
      </div>
    </div>
  );
}
