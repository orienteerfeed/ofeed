import type {
  EventStaffRole,
  OrganizerOrganizationKind,
  OrganizerRole,
  TimingPrecision,
} from '@repo/shared';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

/** Localized labels for organizer enums. */
export function useOrganizerLabels() {
  const { t } = useTranslation();
  return useMemo(
    () => ({
      organizationRole: (role: OrganizerRole) =>
        t(`Organizer.Roles.Organization.${role}`),
      eventRole: (role: EventStaffRole) => t(`Organizer.Roles.Event.${role}`),
      kind: (kind: OrganizerOrganizationKind) => t(`Organizer.Kinds.${kind}`),
      precision: (precision: TimingPrecision) =>
        t(`Organizer.Precision.${precision}`),
    }),
    [t]
  );
}
