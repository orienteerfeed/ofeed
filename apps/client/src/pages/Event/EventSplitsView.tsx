import { Alert } from '@/components/organisms';
import { Event } from '@/types/event';
import { useUser } from '@/hooks/useAuth';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { TFunction } from 'i18next';
import React, { useEffect, useState } from 'react';
import { ClassIndividualSplit } from './ClassIndividualSplit';
import { CrossClassDuel } from './CrossClassDuel';
import {
  EMPTY_CROSS_CLASS_SELECTION,
  type CrossClassSelection,
} from './cross-class-duel.utils';

interface EventSplitsViewProps {
  t: TFunction;
  event: Event;
}

export const EventSplitsView: React.FC<EventSplitsViewProps> = ({
  t,
  event,
}) => {
  const navigate = useNavigate();
  const [selectedClass, setSelectedClass] = useState<number | null>(null);
  const user = useUser();
  const search = useSearch({ strict: false });
  const crossClassActive =
    'splitView' in search && search.splitView === 'cross-class';
  // Kept here so it survives view and category switches; a different account
  // or event starts again.
  const owner = `${event.id}:${user?.id ?? 'guest'}`;
  const [stored, setStored] = useState<{
    owner: string;
    selection: CrossClassSelection;
  }>({ owner, selection: EMPTY_CROSS_CLASS_SELECTION });
  const selection =
    stored.owner === owner ? stored.selection : EMPTY_CROSS_CLASS_SELECTION;

  const setCrossClassActive = (active: boolean) => {
    if (active === crossClassActive) return;
    const next = Object.fromEntries(
      new URLSearchParams(window.location.search)
    );
    if (active) next.splitView = 'cross-class';
    else delete next.splitView;
    navigate({ to: window.location.pathname, search: next, replace: true });
  };

  // Get current search params
  const searchParams = new URLSearchParams(window.location.search);
  const classNameFromUrl = searchParams.get('class');

  // Initialize selected class from URL using class name
  useEffect(() => {
    if (classNameFromUrl && event.classes) {
      const classItem = event.classes.find(c => c.name === classNameFromUrl);
      if (classItem) {
        setSelectedClass(classItem.id);
      }
    }
  }, [classNameFromUrl, event.classes]);

  // Update URL when selected class changes
  useEffect(() => {
    if (selectedClass !== null && event.classes) {
      const classItem = event.classes.find(c => c.id === selectedClass);
      if (classItem) {
        const newSearchParams = new URLSearchParams(window.location.search);
        if (newSearchParams.get('class') === classItem.name) return;
        newSearchParams.set('class', classItem.name);

        navigate({
          to: window.location.pathname,
          search: Object.fromEntries(newSearchParams),
          replace: true,
        });
      }
    }
  }, [selectedClass, event.classes, navigate]);

  const handleClassChange = (classId: number) => {
    setSelectedClass(classId);
  };

  if (!event.classes || event.classes.length === 0) {
    return (
      <Alert
        severity="warning"
        variant="outlined"
        title={t('Pages.Event.Alert.EventDataNotAvailableTitle')}
      >
        {t('Pages.Event.Alert.EventDataNotAvailableMessage', {
          view: t('Pages.Event.Alert.ViewSplits'),
        })}
      </Alert>
    );
  }

  const splitEvent = {
    id: event.id,
    name: event.name,
    classes: event.classes,
  };

  // Check if event is a relay
  const isRelay = event.relay;

  return (
    <div className="space-y-6">
      {isRelay ? (
        <Alert severity="info" variant="outlined">
          {t('Pages.Event.Splits.RelayComingSoon')}
        </Alert>
      ) : (
        <ClassIndividualSplit
          key={`${event.id}:${selectedClass}`}
          t={t}
          event={splitEvent}
          selectedClass={selectedClass}
          onClassChange={handleClassChange}
          crossClass={{
            active: crossClassActive,
            onActiveChange: setCrossClassActive,
            content: (
              <CrossClassDuel
                key={owner}
                eventId={event.id}
                selection={selection}
                onSelectionChange={next =>
                  setStored({ owner, selection: next })
                }
              />
            ),
          }}
        />
      )}
    </div>
  );
};
