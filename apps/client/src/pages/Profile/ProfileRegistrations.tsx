import { gql } from '@apollo/client';
import { useQuery } from '@apollo/client/react';
import type { RegistrationSport } from '@repo/shared';
import { ShieldCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge, Button } from '@/components/atoms';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

const CURRENT_USER_REGISTRATIONS = gql`
  query CurrentUserRegistrations {
    currentUserRegistrations {
      orisLinked
      registrations {
        sport
        registration
        year
        syncedAt
      }
    }
  }
`;

type ProfileRegistrationsData = {
  orisLinked: boolean;
  registrations: Array<{
    sport: RegistrationSport;
    registration: string;
    year: number;
    syncedAt: string;
  }>;
};

export function useProfileRegistrations(enabled: boolean) {
  return useQuery<{ currentUserRegistrations: ProfileRegistrationsData }>(
    CURRENT_USER_REGISTRATIONS,
    {
      skip: !enabled,
      fetchPolicy: 'network-only',
      pollInterval: 60_000,
      skipPollAttempt: () => document.hidden,
    }
  );
}

export function VerifiedIdentityBadge() {
  const { t } = useTranslation();
  return (
    <Badge
      variant="secondary"
      icon={<ShieldCheck aria-hidden="true" className="size-3.5" />}
      className="border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
    >
      {t('Pages.Profile.Registrations.VerifiedIdentity')}
    </Badge>
  );
}

export function ProfileRegistrations({
  data,
  loading,
  failed,
  retry,
}: {
  data: ProfileRegistrationsData | undefined;
  loading: boolean;
  failed: boolean;
  retry: () => void;
}) {
  const { t, i18n } = useTranslation();
  const dateFormat = new Intl.DateTimeFormat(i18n.resolvedLanguage, {
    dateStyle: 'medium',
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Profile.Registrations.Title')}</CardTitle>
        <CardDescription>
          {t('Pages.Profile.Registrations.Description')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {failed ? (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted-foreground">
              {t('Pages.Profile.Registrations.Error')}
            </p>
            <Button variant="outline" size="sm" onClick={retry}>
              {t('Notifications.Retry')}
            </Button>
          </div>
        ) : data?.registrations.length ? (
          <ul className="divide-y rounded-md border">
            {data.registrations.map(
              ({ sport, registration, year, syncedAt }) => (
                <li
                  key={sport}
                  className="grid items-start gap-x-4 gap-y-1 px-3 py-2.5 min-[360px]:grid-cols-[minmax(0,1fr)_auto]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {t(`Pages.Profile.Registrations.Sports.${sport}`)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('Pages.Profile.Registrations.Season', { year })}
                    </p>
                  </div>
                  <div className="min-[360px]:text-right">
                    <p className="font-mono text-sm font-semibold">
                      {registration}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('Pages.Profile.Registrations.CheckedAt', {
                        date: dateFormat.format(new Date(syncedAt)),
                      })}
                    </p>
                  </div>
                </li>
              )
            )}
          </ul>
        ) : (
          <p
            role={loading ? 'status' : undefined}
            className="text-sm text-muted-foreground"
          >
            {t(
              loading
                ? 'Pages.Profile.Registrations.Loading'
                : data?.orisLinked
                  ? 'Pages.Profile.Registrations.Empty'
                  : 'Pages.Profile.Registrations.LinkOris'
            )}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
