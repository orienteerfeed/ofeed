import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/utils/toast';
import { Copy, Eye, EyeOff } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface ConnectionFieldProps {
  label: string;
  value: string;
  /** Masks the value until the user reveals it (event password). */
  secret?: boolean;
  /** Toast text after copying. */
  copiedMessage?: string;
}

/** One value to type into the timing software, with a copy button. */
export function ConnectionField({
  label,
  value,
  secret = false,
  copiedMessage,
}: ConnectionFieldProps) {
  const { t } = useTranslation();
  const id = useId();
  const [visible, setVisible] = useState(!secret);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast({
        title:
          copiedMessage ?? t('Operations.CopiedToClipboard', { ns: 'common' }),
        variant: 'success',
      });
    } catch (error: unknown) {
      toast({
        title: t('Operations.Error', { ns: 'common' }),
        description: error instanceof Error ? error.message : String(error),
        variant: 'error',
      });
    }
  };

  return (
    <div className="grid gap-1 sm:grid-cols-[10rem_minmax(0,1fr)] sm:items-center sm:gap-3">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="flex min-w-0 items-center gap-1">
        <div className="relative min-w-0 flex-1">
          <Input
            id={id}
            readOnly
            value={value}
            type={visible ? 'text' : 'password'}
            autoComplete="off"
            spellCheck={false}
            className="h-9 font-mono text-xs"
            onFocus={event => event.currentTarget.select()}
          />
        </div>
        {secret ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-9 shrink-0"
            aria-pressed={visible}
            aria-label={
              visible
                ? t('Pages.Event.Integration.Card.HidePassword')
                : t('Pages.Event.Integration.Card.ShowPassword')
            }
            onClick={() => setVisible(value => !value)}
          >
            {visible ? (
              <EyeOff aria-hidden className="size-4" />
            ) : (
              <Eye aria-hidden className="size-4" />
            )}
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-9 shrink-0"
          aria-label={t('Pages.Event.DataSource.Connection.CopyValue', {
            label,
          })}
          onClick={() => void copy()}
        >
          <Copy aria-hidden className="size-4" />
        </Button>
      </div>
    </div>
  );
}
