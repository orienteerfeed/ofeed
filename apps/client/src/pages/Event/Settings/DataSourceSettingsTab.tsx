import { Card, CardContent } from '@/components/ui/card';
import type { EventAccessState } from '@/hooks/useEventAccess';
import type { EventDataSourceValue } from '@repo/shared';
import type { TFunction } from 'i18next';

import type { Event } from '../../../types';
import { EventDataSourceCard } from './EventDataSourceCard';
import { EventIofExportCard } from './EventIofExportCard';
import { EventPasswordForm } from './EventPasswordForm';
import { EventDataSourceInstructions } from './data-source/EventDataSourceInstructions';
import { EventSourceConnectionStatus } from './data-source/EventSourceConnectionStatus';

export interface DataSourceSettingsTabProps {
  t: TFunction;
  eventId: string;
  event: Event;
  access: EventAccessState;
  /** Owner or admin; the server returns the password only to them. */
  canSeePassword: boolean;
  password: string;
  expiresAt: string | undefined;
  onPasswordUpdate: (value: string) => void;
  refetch: () => Promise<unknown>;
}

/**
 * Settings → Data source: the choice, what it means, how the chosen system
 * connects and what OFeed has received from it. Exports stay here too
 * (exports are not imports).
 */
export function DataSourceSettingsTab({
  t,
  eventId,
  event,
  access,
  canSeePassword,
  password,
  expiresAt,
  onPasswordUpdate,
  refetch,
}: DataSourceSettingsTabProps) {
  const source: EventDataSourceValue | null = event.dataSource ?? null;
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[3fr_2fr]">
      <EventDataSourceCard
        eventId={eventId}
        canUpdate={access.can('event.integrations.manage')}
        onChanged={() => refetch()}
      />
      <div className="space-y-6">
        {source ? (
          <Card>
            <CardContent className="space-y-6 pt-6">
              <EventDataSourceInstructions
                eventId={eventId}
                source={source}
                canSeePassword={canSeePassword}
                password={canSeePassword ? password : null}
                passwordExpiresAt={expiresAt}
                meosBindings={event.meosEventBindings ?? []}
                onChanged={() => refetch()}
                {...(canSeePassword
                  ? {
                      passwordForm: (
                        <EventPasswordForm
                          t={t}
                          eventId={eventId}
                          password={password}
                          {...(expiresAt ? { expiresAt } : {})}
                          onPasswordUpdate={onPasswordUpdate}
                        />
                      ),
                    }
                  : {})}
              />
              <EventSourceConnectionStatus eventId={eventId} />
            </CardContent>
          </Card>
        ) : null}
        <EventIofExportCard eventId={eventId} can={access.can} />
      </div>
    </div>
  );
}
