import { ConnectorIcon, OChecklistIcon } from '@/assets/icons';
import connectorIconUrl from '@/assets/icons/connector_icon.svg';
import oChecklistIconUrl from '@/assets/icons/o_checklist_icon.svg';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { config } from '@/config';
import { gql } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { TFunction } from 'i18next';
import {
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Github,
  Globe,
  Loader2,
  Printer,
  Send,
  Trash2,
} from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import type { ComponentType, RefObject } from 'react';
import { useRef, useState } from 'react';
import { Button, Testing } from '../../../components/atoms';
import { Alert } from '../../../components/organisms';
import { PRINT_FONT_FAMILY, PRINT_PALETTE } from '@/lib/print-palette';
import type { MeosEventBinding } from '../../../types/event';
import { toast } from '../../../utils';

const CREATE_MEOS_BINDING = gql`
  mutation CreateMeosEventBinding($eventId: String!) {
    createMeosEventBinding(eventId: $eventId) {
      id
    }
  }
`;

const DELETE_MEOS_BINDING = gql`
  mutation DeleteMeosEventBinding($id: Int!) {
    deleteMeosEventBinding(id: $id)
  }
`;

interface EventIntegrationsCardProps {
  t: TFunction;
  eventId: string;
  eventPassword: string;
  eventName: string;
  eventDate: string;
  apiEventsEndpoint: string;
  apiBaseUrl: string;
  meosEventBindings: MeosEventBinding[];
  onMeosBindingChanged: () => Promise<unknown>;
}

interface QrTabPanelProps {
  description: string;
  shareLabel: string;
  printLabel: string;
  copyLabel: string;
  openLabel: string;
  qrRef: RefObject<HTMLCanvasElement | null>;
  deepLink: string;
  qrCenterIconSrc?: string;
  appName: string;
  appNameLabel: string;
  icon: ComponentType<{ className?: string }>;
  onShare: (
    ref: RefObject<HTMLCanvasElement | null>,
    appName: string
  ) => Promise<void>;
  onCopy: (deepLink: string) => void;
  onPrint: (ref: RefObject<HTMLCanvasElement | null>, appName: string) => void;
  onOpen: (deepLink: string) => void;
  codeSize: number;
  errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H';
  qrBackgroundColor: string;
  projectUrl?: string;
  projectLinkLabel?: string;
  projectIcon?: ComponentType<{ className?: string }>;
}

const panelClassName = 'rounded-xl border border-line bg-raised p-6';

const ProjectLink = ({
  url,
  label,
  icon: Icon,
}: {
  url: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
}) => (
  <div className="mt-5 pt-4 border-t flex items-center justify-end">
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="group inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-ink transition-colors duration-150"
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{label}</span>
      <ExternalLink className="h-3 w-3 shrink-0 opacity-50 group-hover:opacity-100 group-hover:translate-x-px group-hover:-translate-y-px transition-all duration-150" />
    </a>
  </div>
);

const QrTabPanel = ({
  description,
  shareLabel,
  printLabel,
  copyLabel,
  openLabel,
  qrRef,
  deepLink,
  qrCenterIconSrc,
  appName,
  appNameLabel,
  icon: Icon,
  onShare,
  onCopy,
  onPrint,
  onOpen,
  codeSize,
  errorCorrectionLevel,
  qrBackgroundColor,
  projectUrl,
  projectLinkLabel,
  projectIcon,
}: QrTabPanelProps) => {
  const qrImageSettings = qrCenterIconSrc
    ? {
        src: qrCenterIconSrc,
        height: Math.round(codeSize * 0.22),
        width: Math.round(codeSize * 0.22),
        excavate: true,
      }
    : null;

  return (
    <div className={panelClassName}>
      <div className="space-y-2 mb-6">
        <p className="text-sm text-ink-muted">{description}</p>
      </div>
      <div className="flex justify-center">
        {/* White backing keeps the QR code scannable in dark mode. */}
        <div className="rounded-xl bg-white p-2">
          <QRCodeCanvas
            value={deepLink}
            size={codeSize}
            level={errorCorrectionLevel}
            ref={qrRef}
            bgColor={qrBackgroundColor}
            marginSize={1}
            {...(qrImageSettings ? { imageSettings: qrImageSettings } : {})}
          />
        </div>
      </div>
      <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button
          onClick={() => onShare(qrRef, appName)}
          variant="outline"
          className="flex-1"
        >
          <Send className="h-4 w-4 mr-2" />
          {shareLabel}
        </Button>
        <Button
          onClick={() => onPrint(qrRef, appNameLabel)}
          variant="outline"
          className="flex-1"
        >
          <Printer className="h-4 w-4 mr-2" />
          {printLabel}
        </Button>
        <Button
          type="button"
          onClick={() => onCopy(deepLink)}
          variant="outline"
          className="sm:w-10 sm:flex-none"
          title={copyLabel}
          aria-label={copyLabel}
        >
          <Copy className="h-4 w-4" />
          <span className="sr-only">{copyLabel}</span>
        </Button>
        <Button
          type="button"
          onClick={() => onOpen(deepLink)}
          variant="outline"
          className="sm:w-10 sm:flex-none"
          title={openLabel}
          aria-label={openLabel}
        >
          <Icon className="h-4 w-4" />
          <span className="sr-only">{openLabel}</span>
        </Button>
      </div>
      {projectUrl && projectLinkLabel && projectIcon && (
        <ProjectLink
          url={projectUrl}
          label={projectLinkLabel}
          icon={projectIcon}
        />
      )}
    </div>
  );
};

export const EventIntegrationsCard: React.FC<EventIntegrationsCardProps> = ({
  t,
  eventId,
  eventPassword,
  eventName,
  eventDate,
  apiEventsEndpoint,
  apiBaseUrl,
  meosEventBindings,
  onMeosBindingChanged,
}) => {
  const qrCodeOChecklistRef = useRef<HTMLCanvasElement>(null);
  const qrCodeConnectorRef = useRef<HTMLCanvasElement>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);

  const [createMeosBinding, { loading: creatingBinding }] = useMutation(
    CREATE_MEOS_BINDING,
    {
      onCompleted: () => {
        toast({
          title: t('Operations.Success', { ns: 'common' }),
          description: t(
            'Pages.Event.Integration.Card.Tabs.MeOS.CreateSuccess'
          ),
          variant: 'default',
        });
        onMeosBindingChanged();
      },
      onError: err => {
        toast({
          title: t('Operations.Error', { ns: 'common' }),
          description: err.message,
          variant: 'error',
        });
      },
    }
  );

  const [deleteMeosBinding, { loading: deletingBinding }] = useMutation(
    DELETE_MEOS_BINDING,
    {
      onCompleted: () => {
        toast({
          title: t('Operations.Success', { ns: 'common' }),
          description: t(
            'Pages.Event.Integration.Card.Tabs.MeOS.DeleteSuccess'
          ),
          variant: 'default',
        });
        onMeosBindingChanged();
      },
      onError: err => {
        toast({
          title: t('Operations.Error', { ns: 'common' }),
          description: err.message,
          variant: 'error',
        });
      },
    }
  );

  const handleCreateMeosBinding = () => {
    createMeosBinding({ variables: { eventId } });
  };

  const handleDeleteMeosBinding = (bindingId: number) => {
    deleteMeosBinding({ variables: { id: bindingId } });
  };

  const meosBaseEndpoint = `${config.BASE_API_URL.replace(/\/+$/, '')}/rest/v1/meos`;
  const meosUploadEndpoint = `${meosBaseEndpoint}/mop`;
  const meosMipEndpoint = `${meosBaseEndpoint}/mip`;

  // Format the QuickEvent credentials link
  const quickEventLinkUrl = new URL(config.PUBLIC_URL, window.location.origin);
  quickEventLinkUrl.pathname = `${quickEventLinkUrl.pathname.replace(/\/$/, '')}/link`;
  quickEventLinkUrl.search = new URLSearchParams({
    v: '1',
    app: 'quickevent',
    url: apiEventsEndpoint,
    auth: 'basic',
    id: eventId,
    pwd: eventPassword,
  }).toString();
  const ochecklistDeepLink = `https://stigning.se/ofeed?url=${encodeURIComponent(apiEventsEndpoint)}&auth=basic&id=${encodeURIComponent(eventId)}&pwd=${encodeURIComponent(eventPassword)}`;
  const connectorDeepLink = `https://stigning.se/connector?url=${encodeURIComponent(apiEventsEndpoint)}&auth=basic&id=${encodeURIComponent(eventId)}&pwd=${encodeURIComponent(eventPassword)}`;
  const quickEventCredentialsLink = quickEventLinkUrl.toString();
  const codeSize = 256;
  const errorCorrectionLevel = 'Q' as const;
  // QR codes need a white quiet zone and black modules to stay scannable
  // in both themes, so they use the print palette instead of theme tokens.
  const qrBackgroundColor = PRINT_PALETTE.paper;

  const handleShare = async (
    ref: React.RefObject<HTMLCanvasElement | null>,
    appName: string
  ) => {
    if (navigator.share && ref.current) {
      try {
        const canvas = ref.current;
        if (!canvas) return;

        const offscreenCanvas = document.createElement('canvas');
        const ctx = offscreenCanvas.getContext('2d');
        if (!ctx) return;

        const padding = 20;
        const border = 10;
        const textHeight = 50;

        offscreenCanvas.width = canvas.width + padding * 2 + border * 2;
        offscreenCanvas.height =
          canvas.height + padding * 2 + border * 2 + textHeight;

        ctx.fillStyle = PRINT_PALETTE.paper;
        ctx.fillRect(0, 0, offscreenCanvas.width, offscreenCanvas.height);

        ctx.fillStyle = PRINT_PALETTE.paper;
        ctx.fillRect(
          padding,
          padding,
          offscreenCanvas.width - padding * 2,
          offscreenCanvas.height - padding * 2 - textHeight
        );

        ctx.drawImage(canvas, padding + border, padding + border);

        ctx.fillStyle = PRINT_PALETTE.ink;
        ctx.font = `14px ${PRINT_FONT_FAMILY}`;
        ctx.textAlign = 'center';

        let truncatedEventName = eventName;
        const maxWidth = offscreenCanvas.width - padding * 2;
        if (ctx.measureText(eventName).width > maxWidth) {
          while (ctx.measureText(truncatedEventName + '...').width > maxWidth) {
            truncatedEventName = truncatedEventName.slice(0, -1);
          }
          truncatedEventName += '...';
        }

        ctx.fillText(
          truncatedEventName,
          offscreenCanvas.width / 2,
          offscreenCanvas.height - padding - 20
        );
        ctx.fillText(
          eventDate,
          offscreenCanvas.width / 2,
          offscreenCanvas.height - padding
        );

        const finalDataUrl = offscreenCanvas.toDataURL('image/png');
        const blob = dataURLToBlob(finalDataUrl);
        const file = new File([blob], `ofeed-${appName}-qr.png`, {
          type: 'image/png',
        });

        await navigator.share({
          files: [file],
          title: t('Pages.Event.Integration.Card.Navigator.Title'),
          text: t('Pages.Event.Integration.Card.Navigator.Text'),
        });
      } catch (error) {
        console.error('Error sharing QR code:', error);
      }
    } else {
      alert(t('Pages.Event.Settings.ShareUnsupported'));
    }
  };

  const handleCopyDeepLink = (deepLink: string) => {
    if (!deepLink) return;

    copyWithToast(
      deepLink,
      t('Operations.CopiedToClipboard', { ns: 'common' })
    );
  };

  const handlePrint = (
    ref: React.RefObject<HTMLCanvasElement | null>,
    appName: string
  ) => {
    const canvas = ref.current;
    if (!canvas) return;

    const dataUrl = canvas.toDataURL('image/png');
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.write(`
        <html>
          <head>
            <title>${t('Pages.Event.Integration.Card.PrintQrCode')}</title>
            <style>
              body {
                font-family: ${PRINT_FONT_FAMILY};
                margin: 20px;
                padding: 0;
                color: ${PRINT_PALETTE.ink};
                line-height: 1.6;
              }
              .container {
                text-align: center;
                margin-top: 20px;
              }
              .header {
                font-size: 24px;
                font-weight: bold;
                margin-bottom: 10px;
              }
              .subheader {
                font-size: 18px;
                margin-bottom: 20px;
                color: ${PRINT_PALETTE.inkMuted};
              }
              .qr-code {
                margin: 20px auto;
                display: block;
                width: 300px;
                height: 300px;
              }
              .details {
                margin-top: 20px;
                text-align: left;
                font-size: 16px;
                display: inline-block;
              }
              .details span {
                display: block;
                margin-bottom: 8px;
              }
              .footer {
                margin-top: 20px;
                font-size: 14px;
                color: ${PRINT_PALETTE.inkMuted};
              }
            </style>
          </head>
          <body>
            <div class="container">
              <div class="header"><h1>${t(
                'Pages.Event.Integration.PrintWindow.Header'
              )}</h1></div>
              <div class="subheader">${t(
                'Pages.Event.Integration.PrintWindow.Subheader',
                { appName }
              )}</div>
              <img src="${dataUrl}" class="qr-code" alt="${t('Pages.Event.Link.PrintWindow.EventQR')}" />
              <div class="details">
                <span><strong>${t(
                  'Pages.Event.Integration.Card.EventName'
                )}:</strong> ${eventName}</span>
                <span><strong>${t(
                  'Pages.Event.Integration.Card.EventDate'
                )}:</strong> ${eventDate}</span>
                <span><strong>${t(
                  'Pages.Event.Integration.Card.ApiBaseUrl'
                )}:</strong> ${apiBaseUrl}</span>
                <span><strong>${t(
                  'Pages.Event.Integration.Card.EventId'
                )}:</strong> ${eventId}</span>
                <span><strong>${t(
                  'Pages.Event.Integration.Card.EventPassword'
                )}:</strong> ${eventPassword}</span>
              </div>
              <div class="footer">
              ${t('Pages.Event.Integration.PrintWindow.Footer')}
              </div>
            </div>
            <script>
              window.onload = function() {
                window.print();
                window.onafterprint = function() { window.close(); };
              };
            </script>
          </body>
        </html>
      `);
      printWindow.document.close();
    }
  };

  const handleOpenDeepLink = (deepLink: string) => {
    if (!deepLink) return;

    window.location.assign(deepLink);
  };

  const dataURLToBlob = (dataUrl: string): Blob => {
    const arr = dataUrl.split(',');
    if (!arr[0]) {
      throw new Error('Invalid data URL format - missing header');
    }
    const mimeMatch = arr[0].match(/:(.*?);/);
    if (!mimeMatch || !mimeMatch[1]) {
      throw new Error('Invalid data URL format');
    }

    const mime = mimeMatch[1];
    if (!arr[1]) {
      throw new Error('Invalid data URL format - missing data');
    }
    const bstr = atob(arr[1]);
    const u8arr = new Uint8Array(bstr.length);

    for (let i = 0; i < bstr.length; i++) {
      u8arr[i] = bstr.charCodeAt(i);
    }

    return new Blob([u8arr], { type: mime });
  };

  // Toggle password visibility
  const togglePasswordVisibility = () => {
    setPasswordVisible(!passwordVisible);
  };

  const copyWithToast = (value: string, description: string) => {
    navigator.clipboard.writeText(value);
    toast({
      title: t('Operations.Success', { ns: 'common' }),
      description,
      variant: 'default',
    });
  };

  const copyPasswordToClipboard = () => {
    copyWithToast(
      eventPassword,
      t('Pages.Event.Password.Toast.CopySuccessDescription')
    );
  };

  return (
    <Card className="w-full rounded-xl border-line bg-raised">
      <CardHeader className="space-y-1">
        <CardTitle className="text-xl font-bold tracking-tight">
          {t('Pages.Event.Integration.Card.Title')}
        </CardTitle>
        <CardDescription>
          {t('Pages.Event.Integration.Card.Description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!eventPassword ? (
          <Alert
            severity="warning"
            variant="outlined"
            title={t('Pages.Event.Integration.Card.MissingPasswordTitle')}
          >
            {t('Pages.Event.Integration.Card.MissingPasswordDescription')}
          </Alert>
        ) : (
          <Tabs defaultValue="ochecklist" className="w-full">
            <div className="-mx-1 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
              <TabsList className="flex w-max min-w-full justify-start gap-1">
                <TabsTrigger value="ochecklist" className="shrink-0">
                  O Checklist
                </TabsTrigger>
                <TabsTrigger value="quickevent" className="shrink-0">
                  QuickEvent
                </TabsTrigger>
                <TabsTrigger value="connector" className="shrink-0">
                  SI Droid Connector
                </TabsTrigger>
                <TabsTrigger value="meos" className="shrink-0">
                  MeOS
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="ochecklist" className="space-y-4">
              <QrTabPanel
                description={t(
                  'Pages.Event.Integration.Card.Tabs.OChecklist.Description'
                )}
                shareLabel={t('Share', { ns: 'common' })}
                printLabel={t('Print', { ns: 'common' })}
                copyLabel={t('Pages.Event.Integration.Card.CopyCredentials')}
                openLabel={t('Pages.Event.Integration.Card.OpenApp', {
                  appName: 'O Checklist',
                })}
                qrRef={qrCodeOChecklistRef}
                deepLink={ochecklistDeepLink}
                qrCenterIconSrc={oChecklistIconUrl}
                appName="ochecklist"
                appNameLabel="O Checklist"
                icon={OChecklistIcon}
                onShare={handleShare}
                onCopy={handleCopyDeepLink}
                onPrint={handlePrint}
                onOpen={handleOpenDeepLink}
                codeSize={codeSize}
                errorCorrectionLevel={errorCorrectionLevel}
                qrBackgroundColor={qrBackgroundColor}
                projectUrl="https://stigning.se/checklist/news.html"
                projectLinkLabel={t('Pages.Event.Integration.Card.ViewProject')}
                projectIcon={Globe}
              />
            </TabsContent>

            <TabsContent value="quickevent" className="space-y-4">
              <div className={panelClassName}>
                <div className="space-y-2 mb-6">
                  <p className="text-sm text-ink-muted">
                    {t(
                      'Pages.Event.Integration.Card.Tabs.QuickEvent.Description'
                    )}
                  </p>

                  <div className="flex justify-between items-center">
                    <Label className="text-sm font-medium">
                      {t(
                        'Pages.Event.Integration.Card.Tabs.QuickEvent.ExportInterval'
                      )}
                    </Label>
                    <p className="text-sm tabular-nums text-ink-muted">60 s</p>
                  </div>

                  <div className="flex justify-between items-center gap-2">
                    <Label className="text-sm font-medium">
                      {t('Pages.Event.Integration.Card.ApiBaseUrl')}
                    </Label>
                    <div className="flex items-center gap-2">
                      <p className="text-sm text-ink-muted truncate max-w-[200px]">
                        {config.BASE_API_URL}
                      </p>
                      <Button
                        type="button"
                        onClick={() =>
                          copyWithToast(
                            config.BASE_API_URL,
                            t('Pages.Event.Integration.Toast.CopyBaseUrl')
                          )
                        }
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 shrink-0"
                      >
                        <Copy className="h-3 w-3" />
                        <span className="sr-only">
                          {t('Pages.Event.Integration.Card.CopyApiBaseUrl')}
                        </span>
                      </Button>
                    </div>
                  </div>

                  <div className="flex justify-between items-center gap-2">
                    <Label className="text-sm font-medium">
                      {t('Pages.Event.Integration.Card.EventId')}
                    </Label>
                    <div className="flex items-center gap-2">
                      <p className="text-sm tabular-nums text-ink-muted">
                        {eventId}
                      </p>
                      <Button
                        type="button"
                        onClick={() =>
                          copyWithToast(
                            eventId,
                            t('Pages.Event.Integration.Toast.CopyEventId')
                          )
                        }
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 shrink-0"
                      >
                        <Copy className="h-3 w-3" />
                        <span className="sr-only">
                          {t('Pages.Event.Integration.Card.CopyEventId')}
                        </span>
                      </Button>
                    </div>
                  </div>

                  <div className="flex justify-between items-center gap-2">
                    <Label className="text-sm font-medium">
                      {t('Pages.Event.Integration.Card.EventPassword')}
                    </Label>
                    <div className="flex items-center gap-2 flex-1 max-w-[250px]">
                      <div className="relative flex-1">
                        <Input
                          type={passwordVisible ? 'text' : 'password'}
                          value={eventPassword}
                          placeholder={t(
                            'Pages.Event.Password.Field.Placeholders.Name'
                          )}
                          autoCapitalize="off"
                          autoComplete="off"
                          autoCorrect="off"
                          readOnly
                          className="pr-10 h-8 text-sm"
                        />

                        {/* Visibility Toggle Button */}
                        <Button
                          type="button"
                          onClick={togglePasswordVisibility}
                          variant="ghost"
                          size="sm"
                          className="absolute right-1 top-1/2 -translate-y-1/2 h-6 w-6 p-0"
                        >
                          {passwordVisible ? (
                            <EyeOff className="h-3 w-3" />
                          ) : (
                            <Eye className="h-3 w-3" />
                          )}
                          <span className="sr-only">
                            {passwordVisible
                              ? t('Pages.Event.Integration.Card.HidePassword')
                              : t('Pages.Event.Integration.Card.ShowPassword')}
                          </span>
                        </Button>
                      </div>

                      {/* Copy Button */}
                      <Button
                        type="button"
                        onClick={copyPasswordToClipboard}
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 shrink-0"
                      >
                        <Copy className="h-3 w-3" />
                        <span className="sr-only">
                          {t('Pages.Event.Password.Copy')}
                        </span>
                      </Button>
                    </div>
                  </div>

                  <Button
                    type="button"
                    onClick={() =>
                      copyWithToast(
                        quickEventCredentialsLink,
                        t('Operations.CopiedToClipboard', { ns: 'common' })
                      )
                    }
                    variant="outline"
                    className="w-full mt-4"
                  >
                    <Copy className="h-4 w-4 mr-2" />
                    {t('Pages.Event.Integration.Card.Tabs.QuickEvent.CopyLink')}
                  </Button>
                </div>
                <ProjectLink
                  url="https://github.com/Quick-Box/quickevent"
                  label={t('Pages.Event.Integration.Card.ViewProject')}
                  icon={Github}
                />
              </div>
            </TabsContent>

            <TabsContent value="connector" className="space-y-4">
              <QrTabPanel
                description={t(
                  'Pages.Event.Integration.Card.Tabs.SIDroidConenctor.Description'
                )}
                shareLabel={t('Share', { ns: 'common' })}
                printLabel={t('Print', { ns: 'common' })}
                copyLabel={t('Pages.Event.Integration.Card.CopyCredentials')}
                openLabel={t('Pages.Event.Integration.Card.OpenApp', {
                  appName: 'SI-Droid Connector',
                })}
                qrRef={qrCodeConnectorRef}
                deepLink={connectorDeepLink}
                qrCenterIconSrc={connectorIconUrl}
                appName="si-droid-connector"
                appNameLabel="SI-Droid Connector"
                icon={ConnectorIcon}
                onShare={handleShare}
                onCopy={handleCopyDeepLink}
                onPrint={handlePrint}
                onOpen={handleOpenDeepLink}
                codeSize={codeSize}
                errorCorrectionLevel={errorCorrectionLevel}
                qrBackgroundColor={qrBackgroundColor}
                projectUrl="https://github.com/orienteerfeed/ofeed-sidroid-connector"
                projectLinkLabel={t('Pages.Event.Integration.Card.ViewProject')}
                projectIcon={Github}
              />
            </TabsContent>

            <TabsContent value="meos" className="space-y-4">
              <div className={panelClassName}>
                <div className="space-y-2 mb-4">
                  <Testing />
                  <p className="text-sm text-ink-muted">
                    {t('Pages.Event.Integration.Card.Tabs.MeOS.Description')}
                  </p>

                  {meosEventBindings.length > 0 && (
                    <>
                      <div className="flex justify-between items-center gap-2">
                        <Label className="text-sm font-medium shrink-0">
                          {t('Pages.Event.Integration.Card.Tabs.MeOS.MopUrl')}
                        </Label>
                        <div className="flex items-center gap-2">
                          <p className="text-sm text-ink-muted truncate max-w-[200px]">
                            {meosUploadEndpoint}
                          </p>
                          <Button
                            type="button"
                            onClick={() =>
                              copyWithToast(
                                meosUploadEndpoint,
                                t('Pages.Event.Integration.Toast.CopyBaseUrl')
                              )
                            }
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 shrink-0"
                          >
                            <Copy className="h-3 w-3" />
                            <span className="sr-only">
                              {t(
                                'Pages.Event.Integration.Card.Tabs.MeOS.MopUrl'
                              )}
                            </span>
                          </Button>
                        </div>
                      </div>

                      <div className="flex justify-between items-center gap-2">
                        <Label className="text-sm font-medium shrink-0">
                          {t('Pages.Event.Integration.Card.Tabs.MeOS.MipUrl')}
                        </Label>
                        <div className="flex items-center gap-2">
                          <p className="text-sm text-ink-muted truncate max-w-[200px]">
                            {meosMipEndpoint}
                          </p>
                          <Button
                            type="button"
                            onClick={() =>
                              copyWithToast(
                                meosMipEndpoint,
                                t('Pages.Event.Integration.Toast.CopyBaseUrl')
                              )
                            }
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 shrink-0"
                          >
                            <Copy className="h-3 w-3" />
                            <span className="sr-only">
                              {t(
                                'Pages.Event.Integration.Card.Tabs.MeOS.MipUrl'
                              )}
                            </span>
                          </Button>
                        </div>
                      </div>

                      <div className="flex justify-between items-center gap-2">
                        <Label className="text-sm font-medium shrink-0">
                          {t('Pages.Event.Integration.Card.EventPassword')}
                        </Label>
                        <div className="flex items-center gap-2 flex-1 max-w-[250px]">
                          <div className="relative flex-1">
                            <Input
                              type={passwordVisible ? 'text' : 'password'}
                              value={eventPassword}
                              autoCapitalize="off"
                              autoComplete="off"
                              autoCorrect="off"
                              readOnly
                              className="pr-10 h-8 text-sm"
                            />
                            <Button
                              type="button"
                              onClick={togglePasswordVisibility}
                              variant="ghost"
                              size="sm"
                              className="absolute right-1 top-1/2 -translate-y-1/2 h-6 w-6 p-0"
                            >
                              {passwordVisible ? (
                                <EyeOff className="h-3 w-3" />
                              ) : (
                                <Eye className="h-3 w-3" />
                              )}
                              <span className="sr-only">
                                {passwordVisible
                                  ? t(
                                      'Pages.Event.Integration.Card.HidePassword'
                                    )
                                  : t(
                                      'Pages.Event.Integration.Card.ShowPassword'
                                    )}
                              </span>
                            </Button>
                          </div>
                          <Button
                            type="button"
                            onClick={copyPasswordToClipboard}
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 shrink-0"
                          >
                            <Copy className="h-3 w-3" />
                            <span className="sr-only">
                              {t('Pages.Event.Password.Copy')}
                            </span>
                          </Button>
                        </div>
                      </div>
                    </>
                  )}
                </div>

                <div className="space-y-3">
                  {meosEventBindings.length > 0 ? (
                    <>
                      <p className="text-sm font-medium">
                        {t(
                          'Pages.Event.Integration.Card.Tabs.MeOS.ActiveBindings'
                        )}
                      </p>
                      {meosEventBindings.map(binding => (
                        <div
                          key={binding.id}
                          className="flex items-center justify-between gap-2 rounded-md border px-3 py-2"
                        >
                          <div className="flex items-center gap-2">
                            <Label className="text-sm font-medium">
                              {t(
                                'Pages.Event.Integration.Card.Tabs.MeOS.CompetitionId'
                              )}
                            </Label>
                            <span className="text-sm tabular-nums text-ink-muted">
                              {binding.id}
                            </span>
                            <Button
                              type="button"
                              onClick={() =>
                                copyWithToast(
                                  String(binding.id),
                                  t(
                                    'Pages.Event.Integration.Card.Tabs.MeOS.CompetitionId'
                                  )
                                )
                              }
                              variant="ghost"
                              size="sm"
                              className="h-6 w-6 p-0"
                            >
                              <Copy className="h-3 w-3" />
                              <span className="sr-only">
                                {t(
                                  'Pages.Event.Integration.Card.Tabs.MeOS.CompetitionId'
                                )}
                              </span>
                            </Button>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0 text-destructive hover:text-destructive"
                            disabled={deletingBinding}
                            onClick={() => handleDeleteMeosBinding(binding.id)}
                            title={t(
                              'Pages.Event.Integration.Card.Tabs.MeOS.DeleteBinding'
                            )}
                            aria-label={t(
                              'Pages.Event.Integration.Card.Tabs.MeOS.DeleteBinding'
                            )}
                          >
                            {deletingBinding ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Trash2 className="h-4 w-4" />
                            )}
                          </Button>
                        </div>
                      ))}
                    </>
                  ) : (
                    <p className="text-sm text-ink-muted italic">
                      {t('Pages.Event.Integration.Card.Tabs.MeOS.NoBinding')}
                    </p>
                  )}
                </div>

                {meosEventBindings.length === 0 && (
                  <div className="pt-3 border-t mt-3">
                    <Button
                      type="button"
                      onClick={handleCreateMeosBinding}
                      disabled={creatingBinding}
                      variant="outline"
                      className="w-full"
                    >
                      {creatingBinding ? (
                        <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      ) : null}
                      {t(
                        'Pages.Event.Integration.Card.Tabs.MeOS.CreateBindingButton'
                      )}
                    </Button>
                  </div>
                )}
                <ProjectLink
                  url="https://github.com/melinsoftware/meos/"
                  label={t('Pages.Event.Integration.Card.ViewProject')}
                  icon={Github}
                />
              </div>
            </TabsContent>
          </Tabs>
        )}
      </CardContent>
    </Card>
  );
};
