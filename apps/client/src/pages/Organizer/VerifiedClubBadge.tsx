import { Badge } from '@/components/ui/badge';
import { BadgeCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Shown for organizations verified against the ČSOS club registry. */
export function VerifiedClubBadge() {
  const { t } = useTranslation();
  return (
    <Badge variant="outline" title={t('Pages.Organizer.Club.VerifiedHint')}>
      <BadgeCheck aria-hidden className="mr-1 h-3.5 w-3.5 text-success" />
      {t('Pages.Organizer.Club.Verified')}
    </Badge>
  );
}
