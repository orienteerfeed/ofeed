import { useTranslation } from 'react-i18next';

import { Alert } from '@/components/organisms';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import type { Duplicate } from '@/lib/office/duplicates';

export interface DuplicateListProps {
  duplicates: readonly Duplicate[];
  /** Without it the findings only inform. */
  confirmation?: {
    confirmed: boolean;
    onChange: (confirmed: boolean) => void;
  };
}

/** Who already has the registration, the card or the name. */
export function DuplicateList({
  duplicates,
  confirmation,
}: DuplicateListProps) {
  const { t } = useTranslation();
  if (duplicates.length === 0) return null;
  const blocking = duplicates.some(item => item.blocking);
  return (
    <Alert severity={blocking ? 'error' : 'warning'} variant="filled">
      <ul className="space-y-1 text-ink">
        {duplicates.map(({ kind, value, person }, index) => (
          <li key={`${kind}-${index}`}>
            {t(`Pages.Office.Duplicate.${kind}`, {
              value,
              name: person.name,
              className: person.className,
              where: t(`Pages.Office.Duplicate.Where.${person.source}`),
            })}
          </li>
        ))}
      </ul>
      {confirmation && !blocking && (
        <div className="mt-2 flex items-center gap-2 text-ink">
          <Checkbox
            id="office-duplicate-confirm"
            checked={confirmation.confirmed}
            onCheckedChange={checked => confirmation.onChange(checked === true)}
          />
          <Label htmlFor="office-duplicate-confirm">
            {t('Pages.Office.Duplicate.Confirm')}
          </Label>
        </div>
      )}
    </Alert>
  );
}
