import { officeContactSchema, type OfficeContact } from '@repo/shared';
import { useForm, useStore } from '@tanstack/react-form';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from '@/components/molecules/ConfirmDialog';
import { Field } from '@/components/organisms';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { formatMinor } from '@/lib/office/money';
import { cartTotalMinor, type CartItem } from '@/lib/office/transaction';

import { PANEL } from './OfficeHome';

export interface OfficeCartPanelProps {
  cart: readonly CartItem[];
  currency: string;
  locale: string;
  /** Cash or QR is possible; without either only a waived fee is. */
  payable: boolean;
  canWaive: boolean;
  onRemove: (key: string) => void;
  onClear: () => void;
  /** Saves the transaction; a rejection is shown here and keeps the items. */
  onSubmit: (contact: OfficeContact, feeWaived: boolean) => Promise<void>;
  describeError: (cause: unknown) => string;
}

/** What one customer wants, with the optional contact. Mount it per customer. */
export function OfficeCartPanel({
  cart,
  currency,
  locale,
  payable,
  canWaive,
  onRemove,
  onClear,
  onSubmit,
  describeError,
}: OfficeCartPanelProps) {
  const { t } = useTranslation();
  const [failure, setFailure] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const form = useForm({
    defaultValues: { firstname: '', lastname: '', email: '', waived: false },
    onSubmit: async ({ value: { waived, ...value } }) => {
      const contact = officeContactSchema.safeParse(value);
      if (!contact.success) return;
      setFailure(null);
      try {
        await onSubmit(contact.data, waived);
      } catch (cause) {
        setFailure(describeError(cause));
      }
    },
  });
  const { waived, ...contact } = useStore(form.store, state => state.values);
  const submitting = useStore(form.store, state => state.isSubmitting);
  const estimate = cartTotalMinor(cart);
  const total = waived ? 0 : estimate;
  const invalidContact = !officeContactSchema.safeParse(contact).success;
  const unpayable = total > 0 && !payable;
  const money = (minor: number) => formatMinor(minor, currency, locale);

  return (
    <section
      aria-labelledby="office-cart"
      className={`${PANEL} lg:col-start-2 xl:sticky xl:top-20 xl:col-start-3 xl:row-start-1`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="office-cart" className="text-lg font-semibold">
          {t('Pages.Office.Cart.Title')}
        </h2>
        {cart.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            disabled={submitting}
            onClick={() => setClearing(true)}
          >
            {t('Pages.Office.Cart.Clear')}
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={clearing}
        onOpenChange={setClearing}
        title={t('Pages.Office.Cart.DiscardTitle')}
        description={t('Pages.Office.Cart.DiscardText')}
        confirmText={t('Pages.Office.Cart.Discard')}
        cancelText={t('Pages.Office.Cart.Keep')}
        variant="destructive"
        onConfirm={onClear}
      />
      {cart.length === 0 ? (
        <p className="mt-2 text-sm text-ink-muted">
          {t('Pages.Office.Cart.Empty')}
        </p>
      ) : (
        <form
          className="mt-2 space-y-4"
          noValidate
          onSubmit={event => {
            event.preventDefault();
            void form.handleSubmit();
          }}
        >
          <ul className="divide-y divide-line text-sm">
            {cart.map(item => (
              <li key={item.key} className="flex items-start gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-ink">{item.name}</p>
                  <p className="text-ink-muted">
                    {item.kind === 'entry'
                      ? t('Pages.Office.Cart.Entry', {
                          className: item.className,
                        })
                      : item.changes
                          .map(
                            change =>
                              `${t(`Pages.Office.Change.Keys.${change.key}`)}: ${change.value}`
                          )
                          .join(' · ')}
                  </p>
                </div>
                <span className="tabular-nums">{money(item.priceMinor)}</span>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="-my-1.5 size-8 shrink-0"
                  disabled={submitting}
                  aria-label={t('Pages.Office.Cart.Remove', {
                    name: item.name,
                  })}
                  onClick={() => onRemove(item.key)}
                >
                  <Trash2 aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
          <details>
            <summary className="cursor-pointer text-sm font-medium">
              {t('Pages.Office.Cart.Contact')}
            </summary>
            <div className="mt-3 grid gap-3">
              <p className="text-xs text-ink-muted">
                {t('Pages.Office.Cart.ContactHint')}
              </p>
              <Field
                form={form}
                name="lastname"
                label={t('Pages.Office.Cart.ContactLastname')}
              />
              <Field
                form={form}
                name="firstname"
                label={t('Pages.Office.Cart.ContactFirstname')}
              />
              <Field
                form={form}
                name="email"
                type="email"
                label={t('Pages.Office.Cart.ContactEmail')}
              />
            </div>
          </details>
          {invalidContact && (
            <p role="alert" className="text-sm text-destructive">
              {t('Pages.Office.Cart.ContactInvalid')}
            </p>
          )}
          {canWaive && estimate > 0 && (
            <div className="flex items-center gap-2">
              <Checkbox
                id="office-cart-waive"
                checked={waived}
                onCheckedChange={checked =>
                  form.setFieldValue('waived', checked === true)
                }
              />
              <Label htmlFor="office-cart-waive">
                {t('Pages.Office.Cart.Waive')}
              </Label>
            </div>
          )}
          <p className="flex items-baseline justify-between border-t border-line pt-3">
            <span className="font-medium">{t('Pages.Office.Cart.Total')}</span>
            <span className="text-2xl font-bold text-ink tabular-nums">
              {money(total)}
            </span>
          </p>
          {unpayable && (
            <p role="status" className="text-sm text-ink-muted">
              {t('Pages.Office.Cart.NotPayable')}
            </p>
          )}
          {failure && (
            <p role="alert" className="text-sm text-destructive">
              {failure}
            </p>
          )}
          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={submitting || invalidContact || unpayable}
          >
            {t(
              total > 0 ? 'Pages.Office.Cart.Pay' : 'Pages.Office.Cart.SaveFree'
            )}
          </Button>
        </form>
      )}
    </section>
  );
}
