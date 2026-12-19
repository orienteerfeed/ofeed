import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Sheet,
  SheetOverlay,
  SheetPortal,
  SheetTrigger,
} from '@/components/ui/sheet';
import { brandSymbolLightDataUrl } from '@/lib/brandSymbol';
import { cn } from '@/lib/utils';
import { toast } from '@/utils';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { QrCode, X } from 'lucide-react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import { useId, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';

const MOBILE_QUERY = '(max-width: 639px)';

function subscribeMobile(onChange: () => void): () => void {
  const media = window.matchMedia(MOBILE_QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

/** Matches the `sm` breakpoint used by the event header (640 px). */
function useIsSmallScreen(): boolean {
  return useSyncExternalStore(
    subscribeMobile,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false
  );
}

/** Symbol in the QR centre: ~22 % of the code, modules behind it cleared. */
const QR_LOGO_SRC = brandSymbolLightDataUrl();
const QR_LOGO_SHARE = 0.22;

function qrLogo(size: number) {
  const side = Math.round(size * QR_LOGO_SHARE);
  return { src: QR_LOGO_SRC, width: side, height: side, excavate: true };
}

function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

export interface EventShareQrProps {
  /** Absolute public URL encoded in the QR code. */
  url: string;
  /** File name for the downloaded PNG, without extension. */
  fileName?: string;
  className?: string;
}

interface SharePanelProps {
  url: string;
  fileName: string;
  titleId: string;
  title: React.ReactNode;
  onClose?: () => void;
}

function SharePanel({
  url,
  fileName,
  titleId,
  title,
  onClose,
}: SharePanelProps) {
  const { t } = useTranslation();
  const canvasHost = useRef<HTMLDivElement>(null);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast({
        title: t('Operations.Success', { ns: 'common' }),
        description: t('Pages.Event.Link.Toast.CopySuccessDescription'),
      });
    } catch (error) {
      console.error('Copying the event link failed:', error);
      toast({ title: t('Pages.Event.Share.CopyError'), variant: 'error' });
    }
  };

  const downloadPng = () => {
    const canvas = canvasHost.current?.querySelector('canvas');
    try {
      if (!canvas) throw new Error('QR canvas is not available');
      const link = document.createElement('a');
      link.href = canvas.toDataURL('image/png');
      link.download = `${fileName}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      console.error('Downloading the QR code failed:', error);
      toast({ title: t('Pages.Event.Share.DownloadError'), variant: 'error' });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div id={titleId} className="text-base font-bold text-ink">
          {title}
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Close', { ns: 'common' })}
            className="inline-flex size-8 items-center justify-center rounded-md text-ink-muted hover:bg-sunk hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        )}
      </div>
      {/* QR codes stay dark-on-white in both themes so scanners read them. */}
      <div className="flex justify-center rounded-xl border border-line bg-white p-4">
        <QRCodeSVG
          value={url}
          size={200}
          level="H"
          imageSettings={qrLogo(200)}
          role="img"
          aria-label={t('Pages.Event.Share.QrAlt')}
          className="size-48 sm:size-50"
        />
      </div>
      <div ref={canvasHost} className="hidden" aria-hidden="true">
        <QRCodeCanvas
          value={url}
          size={1024}
          level="H"
          marginSize={4}
          imageSettings={qrLogo(1024)}
        />
      </div>
      <p
        className="truncate text-center text-xs text-ink-muted"
        title={url}
        data-testid="event-share-url"
      >
        {displayUrl(url)}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" size="sm" className="h-9" onClick={copyLink}>
          {t('CopyLink', { ns: 'common' })}
        </Button>
        <Button
          variant="outline"
          size="sm"
          className="h-9"
          onClick={downloadPng}
        >
          {t('Pages.Event.Share.DownloadPng')}
        </Button>
      </div>
    </div>
  );
}

/**
 * "QR" badge that shares the public event URL: a popover on desktop and a
 * bottom sheet on small screens, with copy-link and PNG download actions.
 */
export function EventShareQr({
  url,
  fileName = 'ofeed-event-qr',
  className,
}: EventShareQrProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const isSmall = useIsSmallScreen();
  const titleId = useId();
  const title = t('Pages.Event.Share.Title');

  const trigger = (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={t('Pages.Event.Share.Trigger')}
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-line-strong bg-raised px-2 text-xs font-bold text-ink transition-colors hover:bg-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
        className
      )}
    >
      <QrCode aria-hidden="true" className="size-3.5" />
      QR
    </button>
  );

  if (isSmall) {
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>{trigger}</SheetTrigger>
        <SheetPortal>
          <SheetOverlay className="bg-ink/40" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border-t border-line bg-raised px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-lg data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom"
          >
            <div
              aria-hidden="true"
              className="mx-auto mb-3 h-1 w-10 rounded-full bg-line-strong"
            />
            <SharePanel
              url={url}
              fileName={fileName}
              titleId={titleId}
              title={<DialogPrimitive.Title>{title}</DialogPrimitive.Title>}
              onClose={() => setOpen(false)}
            />
          </DialogPrimitive.Content>
        </SheetPortal>
      </Sheet>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        aria-labelledby={titleId}
        className="w-70 rounded-xl border-line bg-raised p-4 shadow-lg"
      >
        <SharePanel
          url={url}
          fileName={fileName}
          titleId={titleId}
          title={title}
          onClose={() => setOpen(false)}
        />
      </PopoverContent>
    </Popover>
  );
}
