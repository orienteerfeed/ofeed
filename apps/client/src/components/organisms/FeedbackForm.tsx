import { AttachmentList } from '@/components/molecules/AttachmentList';
import { TurnstileField } from '@/components/molecules/TurnstileField';
import {
  ScreenshotEditor,
  type ScreenshotEditorHandle,
} from '@/components/organisms/ScreenshotEditor';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { config } from '@/config';
import { useAuth } from '@/hooks/useAuth';
import { useTurnstile } from '@/hooks/useTurnstile';
import {
  FeedbackSubmitError,
  submitFeedback,
  type FeedbackField,
} from '@/lib/feedback/api';
import {
  ATTACHMENT_ACCEPT,
  addAttachments,
  hasAttachmentErrors,
  isAllowedAttachmentType,
  totalAttachmentBytes,
  type AttachmentItem,
} from '@/lib/feedback/attachments';
import {
  captureScreen,
  imageFileToCanvas,
  isScreenCaptureSupported,
} from '@/lib/feedback/screenshot';
import { appVersion, collectTechnicalData } from '@/lib/feedback/technicalData';
import {
  fieldErrorParams,
  type FieldErrorKey,
  validateFeedbackField,
  type ValidatedField,
} from '@/lib/feedback/validation';
import { externalLinks } from '@/lib/paths/externalLinks';
import { PATHNAMES } from '@/lib/paths/pathnames';
import {
  FEEDBACK_LIMITS,
  FEEDBACK_TYPES,
  feedbackSubmissionSchema,
  type FeedbackScreen,
  type FeedbackType,
} from '@repo/shared';
import { useForm } from '@tanstack/react-form';
import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Camera, CircleCheck, Loader2, Paperclip, Upload } from 'lucide-react';
import { useTheme } from 'next-themes';
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';

export type FeedbackFormVariant = 'page' | 'dialog' | 'sheet';

export interface FeedbackFormProps {
  variant: FeedbackFormVariant;
  /** Static screen label the report is about. */
  route: FeedbackScreen;
  initialType?: FeedbackType | undefined;
  /** Closes the surrounding dialog/sheet. */
  onClose?: (() => void) | undefined;
}

type CaptureNotice = 'denied' | 'failed' | 'invalid' | null;

const TYPE_LABEL_KEY = {
  bug: 'Pages.Report.Type.Bug',
  feature: 'Pages.Report.Type.Feature',
  contact: 'Pages.Report.Type.Contact',
} as const satisfies Record<FeedbackType, string>;

const SERVER_ERROR_KEY = {
  validation: 'Pages.Report.Error.Validation',
  turnstile: 'Pages.Report.Error.Turnstile',
  tooLarge: 'Pages.Report.Error.TooLarge',
  unsupportedType: 'Pages.Report.Error.UnsupportedType',
  rateLimited: 'Pages.Report.Error.RateLimited',
  unavailable: 'Pages.Report.Error.Unavailable',
  network: 'Pages.Report.Error.Network',
  unknown: 'Pages.Report.Error.Unknown',
} as const satisfies Record<FeedbackSubmitError['kind'], string>;

function FieldShell({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string | null;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-[13px] font-semibold text-ink">
        {label}
      </Label>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Success screen shown after a 201. */
function SentState({
  email,
  variant,
  onClose,
  onAnother,
}: {
  email: string;
  variant: FeedbackFormVariant;
  onClose?: (() => void) | undefined;
  onAnother: () => void;
}) {
  const { t } = useTranslation();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headingRef.current?.focus(), []);
  return (
    <div
      data-testid="feedback-sent"
      className="flex flex-col items-center py-6 text-center"
    >
      <span className="mb-4 flex size-16 items-center justify-center rounded-full bg-surface text-success">
        <CircleCheck aria-hidden className="size-8" />
      </span>
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="text-2xl font-bold tracking-[-0.02em] text-ink outline-none"
      >
        {t('Pages.Report.Sent.Title')}
      </h2>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-ink-muted">
        {t('Pages.Report.Sent.Text', { email })}
      </p>
      <div className="mt-6 grid w-full max-w-sm gap-2">
        {variant !== 'page' ? (
          <Button type="button" size="lg" onClick={onClose}>
            {t('Pages.Report.Sent.Close')}
          </Button>
        ) : (
          <Button type="button" size="lg" onClick={onAnother}>
            {t('Pages.Report.Sent.Another')}
          </Button>
        )}
        <Button asChild variant="outline" size="lg">
          <Link {...PATHNAMES.roadmap()} onClick={onClose}>
            {t('Pages.Report.Sent.OpenRoadmap')}
          </Link>
        </Button>
      </div>
    </div>
  );
}

/**
 * Report form (bug, feature request, contact). Shared by the /report page,
 * the desktop dialog and the mobile sheet.
 */
export function FeedbackForm({
  variant,
  route,
  initialType = 'bug',
  onClose,
}: FeedbackFormProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const { theme } = useTheme();
  const { user } = useAuth();
  const turnstile = useTurnstile(undefined, locale);
  const compact = variant !== 'page';
  const idPrefix = `report-${variant}`;

  const [items, setItems] = useState<AttachmentItem[]>([]);
  const [screenshot, setScreenshot] = useState<HTMLCanvasElement | null>(null);
  const [captureFallback, setCaptureFallback] = useState(
    () => !isScreenCaptureSupported()
  );
  const [captureNotice, setCaptureNotice] = useState<CaptureNotice>(null);
  const [capturing, setCapturing] = useState(false);
  const [attachmentsError, setAttachmentsError] = useState<
    'blocked' | 'total' | 'count' | 'screenshotExport' | 'screenshotSize' | null
  >(null);
  const [verifyHint, setVerifyHint] = useState(false);
  const [serverError, setServerError] = useState<FeedbackSubmitError | null>(
    null
  );
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const editorRef = useRef<ScreenshotEditorHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const mutation = useMutation({ mutationFn: submitFeedback });

  const form = useForm({
    defaultValues: {
      type: initialType as FeedbackType,
      title: '',
      message: '',
      email: user?.email ?? '',
      includeTechnical: false,
      consent: false,
    },
    onSubmit: async ({ value }) => {
      setServerError(null);
      setAttachmentsError(null);
      setVerifyHint(false);

      if (hasAttachmentErrors(items)) {
        setAttachmentsError('blocked');
        return;
      }
      const technicalData = value.includeTechnical
        ? collectTechnicalData({ route, locale, theme })
        : undefined;
      const parsed = feedbackSubmissionSchema.safeParse({
        type: value.type,
        title: value.title,
        message: value.message,
        email: value.email,
        consent: value.consent,
        technicalData,
      });
      if (!parsed.success) return; // field validators already show the reasons

      let shot: File | null = null;
      if (screenshot) {
        try {
          shot = (await editorRef.current?.exportFile()) ?? null;
        } catch {
          // Treat failed canvas encoding like a null export. Keep the edits.
        }
        if (!shot?.size) {
          setAttachmentsError('screenshotExport');
          return;
        }
        if (shot.size > FEEDBACK_LIMITS.maxFileBytes) {
          setAttachmentsError('screenshotSize');
          return;
        }
      }
      const files = [...(shot ? [shot] : []), ...items.map(item => item.file)];
      if (files.length > FEEDBACK_LIMITS.maxFiles) {
        setAttachmentsError('count');
        return;
      }
      const totalBytes = totalAttachmentBytes(items) + (shot ? shot.size : 0);
      if (totalBytes > FEEDBACK_LIMITS.maxTotalBytes) {
        setAttachmentsError('total');
        return;
      }
      if (!turnstile.token) {
        setVerifyHint(true);
        return;
      }

      try {
        await mutation.mutateAsync({
          submission: parsed.data,
          files,
          turnstileToken: turnstile.token,
        });
        setSentTo(parsed.data.email);
      } catch (error) {
        setServerError(
          error instanceof FeedbackSubmitError
            ? error
            : new FeedbackSubmitError('unknown', null)
        );
        // A Turnstile token is single use, even after a failed request.
        turnstile.reset();
      }
    },
  });

  // Signed-in users get their e-mail prefilled once auth has loaded.
  const accountEmail = user?.email;
  useEffect(() => {
    if (accountEmail && form.getFieldValue('email') === '') {
      form.setFieldValue('email', accountEmail);
    }
  }, [accountEmail, form]);

  const addFiles = (files: File[]) => {
    if (files.length === 0) return;
    setAttachmentsError(null);
    setItems(current => addAttachments(current, files, screenshot ? 1 : 0));
  };

  const handleFilesChosen = (fileList: FileList | null) => {
    addFiles(Array.from(fileList ?? []));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    addFiles(Array.from(event.dataTransfer.files));
  };

  const applyImageAsScreenshot = async (file: File | undefined) => {
    if (!file) return;
    if (!isAllowedAttachmentType(file) || !file.type.startsWith('image/')) {
      setCaptureNotice('invalid');
      return;
    }
    const canvas = await imageFileToCanvas(file);
    if (!canvas) {
      setCaptureNotice('invalid');
      return;
    }
    setCaptureNotice(null);
    setScreenshot(canvas);
  };

  const handleImageChosen = async (fileList: FileList | null) => {
    await applyImageAsScreenshot(fileList?.[0]);
    if (imageInputRef.current) imageInputRef.current.value = '';
  };

  const handleScreenshotClick = async () => {
    if (captureFallback) {
      imageInputRef.current?.click();
      return;
    }
    setCapturing(true);
    setCaptureNotice(null);
    try {
      const result = await captureScreen();
      if (result.status === 'ok') {
        setScreenshot(result.canvas);
      } else {
        setCaptureFallback(true);
        setCaptureNotice(result.status === 'denied' ? 'denied' : 'failed');
      }
    } finally {
      setCapturing(false);
    }
  };

  const fieldError = (
    field: ValidatedField,
    meta: { isTouched: boolean; errors: unknown[] }
  ): string | null => {
    const serverMessage = serverError?.fieldErrors[field as FeedbackField];
    if (meta.errors.length === 0) {
      return serverMessage
        ? t('Pages.Report.Validation.Server', { field })
        : null;
    }
    const key = String(meta.errors[0]) as FieldErrorKey;
    return t(`Pages.Report.Validation.${key}`, fieldErrorParams(field));
  };

  if (sentTo !== null) {
    return (
      <SentState
        email={sentTo}
        variant={variant}
        onClose={onClose}
        onAnother={() => {
          setSentTo(null);
          form.reset();
          setItems([]);
          setScreenshot(null);
          turnstile.reset();
        }}
      />
    );
  }

  const buildMailto = (title: string, message: string): string | null => {
    if (!config.FEEDBACK_EMAIL) return null;
    const params = new URLSearchParams();
    params.set('subject', title || t('Pages.Report.Dialog.Title'));
    params.set('body', message.trim());
    // URLSearchParams encodes spaces as '+', which mailto clients show literally.
    return `mailto:${config.FEEDBACK_EMAIL}?${params.toString().replace(/\+/g, '%20')}`;
  };

  const blocked =
    mutation.isPending ||
    turnstile.status === 'unconfigured' ||
    turnstile.status === 'failed';
  const technicalSummary = t('Pages.Report.Technical.Summary', {
    route,
    version: appVersion() ?? '-',
    width: typeof window === 'undefined' ? 0 : Math.round(window.innerWidth),
    height: typeof window === 'undefined' ? 0 : Math.round(window.innerHeight),
    locale,
  });

  return (
    <form
      noValidate
      data-testid="feedback-form"
      aria-busy={mutation.isPending}
      className="space-y-5"
      onSubmit={event => {
        event.preventDefault();
        event.stopPropagation();
        if (hasAttachmentErrors(items)) setAttachmentsError('blocked');
        // Validate every field first so untouched required fields show errors
        // even when another field already has one.
        void form.validateAllFields('submit').then(() => form.handleSubmit());
      }}
    >
      <form.Field name="type">
        {field => (
          <Tabs
            value={field.state.value}
            onValueChange={value => {
              const next = FEEDBACK_TYPES.find(
                candidate => candidate === value
              );
              if (next) field.handleChange(next);
            }}
          >
            <TabsList className="grid h-11 w-full grid-cols-3">
              {FEEDBACK_TYPES.map(type => (
                <TabsTrigger key={type} value={type}>
                  {t(TYPE_LABEL_KEY[type])}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}
      </form.Field>

      <form.Subscribe selector={state => state.values.type}>
        {type => (
          <>
            <form.Field
              name="title"
              validators={{
                onChange: ({ value }) => validateFeedbackField('title', value),
                onSubmit: ({ value }) => validateFeedbackField('title', value),
              }}
            >
              {field => {
                const error = fieldError('title', field.state.meta);
                return (
                  <FieldShell
                    id={`${idPrefix}-title`}
                    label={t('Pages.Report.Title.Label')}
                    error={error}
                  >
                    <Input
                      id={`${idPrefix}-title`}
                      name="title"
                      value={field.state.value}
                      placeholder={t(`Pages.Report.Title.Placeholder.${type}`)}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={
                        error ? `${idPrefix}-title-error` : undefined
                      }
                      onBlur={field.handleBlur}
                      onChange={event => field.handleChange(event.target.value)}
                    />
                  </FieldShell>
                );
              }}
            </form.Field>

            <form.Field
              name="message"
              validators={{
                onChange: ({ value }) =>
                  validateFeedbackField('message', value),
                onSubmit: ({ value }) =>
                  validateFeedbackField('message', value),
              }}
            >
              {field => {
                const error = fieldError('message', field.state.meta);
                return (
                  <FieldShell
                    id={`${idPrefix}-message`}
                    label={t(`Pages.Report.Message.Label.${type}`)}
                    error={error}
                  >
                    <Textarea
                      id={`${idPrefix}-message`}
                      name="message"
                      rows={compact ? 4 : 6}
                      value={field.state.value}
                      placeholder={t(
                        `Pages.Report.Message.Placeholder.${type}`
                      )}
                      aria-invalid={error ? true : undefined}
                      aria-describedby={
                        error ? `${idPrefix}-message-error` : undefined
                      }
                      onBlur={field.handleBlur}
                      onChange={event => field.handleChange(event.target.value)}
                    />
                  </FieldShell>
                );
              }}
            </form.Field>
          </>
        )}
      </form.Subscribe>

      <section
        aria-labelledby={`${idPrefix}-attachments`}
        className="space-y-3"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-1">
          <h3
            id={`${idPrefix}-attachments`}
            className="text-[13px] font-semibold text-ink"
          >
            {t('Pages.Report.Attachments.Label')}
          </h3>
          <p className="text-xs text-ink-muted">
            {t('Pages.Report.Attachments.Hint', {
              count: FEEDBACK_LIMITS.maxFiles,
              size: FEEDBACK_LIMITS.maxFileBytes / (1024 * 1024),
            })}
          </p>
        </div>

        {screenshot ? (
          <div className="rounded-lg border border-line bg-raised p-3">
            <ScreenshotEditor
              ref={editorRef}
              source={screenshot}
              onRemove={() => {
                setScreenshot(null);
                setAttachmentsError(null);
              }}
            />
          </div>
        ) : null}

        <AttachmentList
          items={items}
          onRemove={id => {
            setAttachmentsError(null);
            setItems(current => current.filter(item => item.id !== id));
          }}
        />

        <div
          data-testid="attachment-dropzone"
          data-dragging={dragging ? 'true' : undefined}
          onDragOver={event => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={
            compact
              ? 'flex flex-wrap items-center gap-2'
              : 'flex flex-col items-center gap-3 rounded-lg border border-dashed border-line-strong p-5 text-center data-[dragging=true]:bg-surface'
          }
        >
          {!compact ? (
            <>
              <Upload aria-hidden className="size-5 text-ink-muted" />
              <p className="text-sm font-semibold text-ink">
                {t('Pages.Report.Attachments.Drop')}
              </p>
            </>
          ) : null}
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
            >
              <Paperclip aria-hidden />
              {t(
                compact
                  ? 'Pages.Report.Attachments.AddFile'
                  : 'Pages.Report.Attachments.Choose'
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={capturing}
              onClick={() => void handleScreenshotClick()}
            >
              {capturing ? (
                <Loader2 aria-hidden className="animate-spin" />
              ) : (
                <Camera aria-hidden />
              )}
              {t(
                captureFallback
                  ? 'Pages.Report.Screenshot.PickImage'
                  : 'Pages.Report.Screenshot.Capture'
              )}
            </Button>
          </div>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          accept={ATTACHMENT_ACCEPT}
          data-testid="attachment-input"
          onChange={event => handleFilesChosen(event.target.files)}
        />
        <input
          ref={imageInputRef}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp,image/gif"
          data-testid="screenshot-input"
          onChange={event => void handleImageChosen(event.target.files)}
        />

        {captureNotice ? (
          <p role="status" className="text-xs text-ink-muted">
            {t(`Pages.Report.Screenshot.Notice.${captureNotice}`)}
          </p>
        ) : null}
        {attachmentsError ? (
          <p role="alert" className="text-xs text-destructive">
            {t(`Pages.Report.Attachments.FormError.${attachmentsError}`, {
              count: FEEDBACK_LIMITS.maxFiles,
              size: FEEDBACK_LIMITS.maxTotalBytes / (1024 * 1024),
              fileSize: FEEDBACK_LIMITS.maxFileBytes / (1024 * 1024),
            })}
          </p>
        ) : null}
      </section>

      <form.Field name="includeTechnical">
        {field => (
          <div className="flex items-start gap-3">
            <Checkbox
              id={`${idPrefix}-technical`}
              checked={field.state.value}
              onCheckedChange={checked => field.handleChange(checked === true)}
              aria-describedby={`${idPrefix}-technical-summary`}
              className="mt-0.5"
            />
            <div>
              <Label
                htmlFor={`${idPrefix}-technical`}
                className="text-[13px] font-semibold text-ink"
              >
                {t('Pages.Report.Technical.Label')}
              </Label>
              <p
                id={`${idPrefix}-technical-summary`}
                className="text-xs text-ink-muted"
              >
                {technicalSummary}
              </p>
            </div>
          </div>
        )}
      </form.Field>

      <form.Field
        name="email"
        validators={{
          onChange: ({ value }) => validateFeedbackField('email', value),
          onSubmit: ({ value }) => validateFeedbackField('email', value),
        }}
      >
        {field => {
          const error = fieldError('email', field.state.meta);
          return (
            <FieldShell
              id={`${idPrefix}-email`}
              label={t('Pages.Report.Email.Label')}
              hint={t('Pages.Report.Email.Hint')}
              error={error}
            >
              <Input
                id={`${idPrefix}-email`}
                name="email"
                type="email"
                autoComplete="email"
                inputMode="email"
                value={field.state.value}
                placeholder={t('Pages.Report.Email.Placeholder')}
                aria-invalid={error ? true : undefined}
                aria-describedby={
                  error ? `${idPrefix}-email-error` : `${idPrefix}-email-hint`
                }
                onBlur={field.handleBlur}
                onChange={event => field.handleChange(event.target.value)}
              />
            </FieldShell>
          );
        }}
      </form.Field>

      <form.Field
        name="consent"
        validators={{
          onChange: ({ value }) => validateFeedbackField('consent', value),
          onSubmit: ({ value }) => validateFeedbackField('consent', value),
        }}
      >
        {field => {
          const error = fieldError('consent', field.state.meta);
          return (
            <div className="space-y-1.5">
              <div className="flex items-start gap-3">
                <Checkbox
                  id={`${idPrefix}-consent`}
                  checked={field.state.value}
                  onCheckedChange={checked =>
                    field.handleChange(checked === true)
                  }
                  onBlur={field.handleBlur}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={
                    error ? `${idPrefix}-consent-error` : undefined
                  }
                  className="mt-0.5"
                />
                <Label
                  htmlFor={`${idPrefix}-consent`}
                  className="text-[13px] font-normal leading-snug text-ink"
                >
                  {t('Pages.Report.Consent.Label')}
                </Label>
              </div>
              {error ? (
                <p
                  id={`${idPrefix}-consent-error`}
                  role="alert"
                  className="text-xs text-destructive"
                >
                  {error}
                </p>
              ) : null}
            </div>
          );
        }}
      </form.Field>

      <form.Subscribe selector={state => state.values}>
        {values => (
          <TurnstileField
            status={turnstile.status}
            containerRef={turnstile.containerRef}
            mailtoHref={buildMailto(values.title, values.message)}
            issuesHref={`${externalLinks.github}/issues/new/choose`}
          />
        )}
      </form.Subscribe>
      {verifyHint ? (
        <p role="alert" className="text-xs text-destructive">
          {t('Pages.Report.Validation.Verify')}
        </p>
      ) : null}

      {serverError ? (
        <div
          role="alert"
          data-testid="feedback-error"
          data-error-kind={serverError.kind}
          className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive"
        >
          <p>{t(SERVER_ERROR_KEY[serverError.kind])}</p>
          {serverError.kind !== 'rateLimited' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2"
              disabled={blocked}
              onClick={() => void form.handleSubmit()}
            >
              {t('Pages.Report.Error.Retry')}
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-end">
        {variant === 'dialog' ? (
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('Pages.Report.Actions.Cancel')}
          </Button>
        ) : null}
        <Button
          type="submit"
          size="lg"
          disabled={blocked}
          className={variant === 'sheet' ? 'w-full' : undefined}
        >
          {mutation.isPending ? (
            <>
              <Loader2 aria-hidden className="animate-spin" />
              {t('Pages.Report.Actions.Submitting')}
            </>
          ) : (
            t('Pages.Report.Actions.Submit')
          )}
        </Button>
      </div>
    </form>
  );
}
