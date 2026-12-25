import { useIsAuthenticated } from '@/stores/auth';
import { toast } from '@/utils/toast';
import type { ReactionKey } from '@repo/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  useLongPress,
  type LongPressHandlers,
  type LongPressPoint,
} from '@/hooks/useLongPress';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import {
  MAX_CONCURRENT_FLIGHTS,
  ReactionFlightLayer,
  type Flight,
} from './ReactionFlightLayer';
import { ReactionPicker } from './ReactionPicker';
import {
  pickerReactions,
  summarizeReactions,
  type Burst,
  type ReactionSummaryData,
} from './reactions';
import { useEventReactions } from './useEventReactions';
import { resetReactionViewerKey } from './viewer-key';

export const HIGHLIGHT_MS = 150;

export interface RowSummary extends ReactionSummaryData {
  mine: ReactionKey | null;
  highlighted: boolean;
}

interface OpenPicker {
  competitorId: number;
  classId: number;
  anchor: LongPressPoint;
  slide: boolean;
  opener: HTMLElement | null;
}

export interface ReactionsContextValue {
  enabled: boolean;
  /** False once the reaction window closed: counts stay visible but are read-only. */
  canReact: boolean;
  summaryFor: (competitorId: number) => RowSummary;
  rowProps: (
    competitorId: number,
    classId: number
  ) => LongPressHandlers & { 'data-reaction-row': number };
  openFromElement: (
    competitorId: number,
    classId: number,
    element: HTMLElement
  ) => void;
}

const DISABLED: ReactionsContextValue = {
  enabled: false,
  canReact: false,
  summaryFor: () => ({ total: 0, top: [], mine: null, highlighted: false }),
  rowProps: () => ({}) as LongPressHandlers & { 'data-reaction-row': number },
  openFromElement: () => undefined,
};

const ReactionsContext = createContext<ReactionsContextValue>(DISABLED);

/** Outside a provider (relay, club views) reactions are simply absent. */
export const useReactions = () => useContext(ReactionsContext);

let nextFlightId = 1;

export function ReactionsProvider({
  eventId,
  children,
}: {
  eventId: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const reduced = usePrefersReducedMotion();
  const authenticated = useIsAuthenticated();
  const [flights, setFlights] = useState<Flight[]>([]);
  const [highlighted, setHighlighted] = useState<ReadonlySet<number>>(
    new Set()
  );
  const [open, setOpen] = useState<OpenPicker | null>(null);
  const longPress = useLongPress();

  const onBurst = useCallback(
    (bursts: Burst[]) => {
      if (document.visibilityState !== 'visible') return;
      if (reduced) {
        const ids = bursts.map(burst => burst.competitorId);
        setHighlighted(previous => new Set([...previous, ...ids]));
        setTimeout(
          () =>
            setHighlighted(previous => {
              const next = new Set(previous);
              for (const id of ids) next.delete(id);
              return next;
            }),
          HIGHLIGHT_MS
        );
        return;
      }
      const created: Flight[] = [];
      for (const burst of bursts) {
        const row = document.querySelector<HTMLElement>(
          `[data-reaction-row="${burst.competitorId}"]`
        );
        if (!row) continue;
        const rect = row.getBoundingClientRect();
        // Only rows currently in the viewport animate.
        if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
        created.push({
          id: nextFlightId++,
          reaction: burst.reaction,
          n: burst.n,
          x: Math.max(8, rect.left + 48),
          y: rect.top + rect.height / 2,
        });
      }
      if (!created.length) return;
      setFlights(previous =>
        [...previous, ...created].slice(-MAX_CONCURRENT_FLIGHTS)
      );
    },
    [reduced]
  );

  const { state, react } = useEventReactions(eventId, onBurst);
  const enabled = state.settings?.enabled === true;
  const canReact = enabled && state.windowOpen;

  // Signing out resets the pseudonymous device key (privacy notice: strictly necessary storage).
  const wasAuthenticated = useRef(authenticated);
  useEffect(() => {
    if (wasAuthenticated.current && !authenticated) resetReactionViewerKey();
    wasAuthenticated.current = authenticated;
  }, [authenticated]);

  const labelFor = useCallback(
    (key: ReactionKey) => t(`Pages.Event.Results.Reactions.Names.${key}`),
    [t]
  );

  // Read from a ref so focus is restored synchronously (a state updater must stay pure).
  const openRef = useRef(open);
  openRef.current = open;
  const close = useCallback(() => {
    const opener = openRef.current?.opener;
    setOpen(null);
    opener?.focus();
  }, []);

  const choose = useCallback(
    async (key: ReactionKey) => {
      if (!open) return;
      const { competitorId } = open;
      const current = state.mine.get(competitorId) ?? null;
      close();
      try {
        await react(competitorId, current === key ? null : key);
      } catch {
        toast({
          title: t('Pages.Event.Results.Reactions.Failed'),
          variant: 'error',
        });
      }
    },
    [open, state.mine, close, react, t]
  );

  const summaryFor = useCallback(
    (competitorId: number): RowSummary => ({
      ...summarizeReactions(state.counts.get(competitorId) ?? []),
      mine: state.mine.get(competitorId) ?? null,
      highlighted: highlighted.has(competitorId),
    }),
    [state.counts, state.mine, highlighted]
  );

  const rowProps = useCallback<ReactionsContextValue['rowProps']>(
    (competitorId, classId) => ({
      'data-reaction-row': competitorId,
      // Read-only after the window closed: no long-press handlers.
      ...(!canReact
        ? ({} as LongPressHandlers)
        : longPress.bind(point =>
            setOpen({
              competitorId,
              classId,
              anchor: point,
              slide: true,
              opener: null,
            })
          )),
    }),
    [longPress, canReact]
  );

  const openFromElement = useCallback<ReactionsContextValue['openFromElement']>(
    (competitorId, classId, element) => {
      if (!canReact) return;
      const rect = element.getBoundingClientRect();
      setOpen({
        competitorId,
        classId,
        anchor: { x: rect.left + rect.width / 2, y: rect.top },
        slide: false,
        opener: element,
      });
    },
    [canReact]
  );

  const value = useMemo<ReactionsContextValue>(
    () =>
      enabled
        ? { enabled, canReact, summaryFor, rowProps, openFromElement }
        : DISABLED,
    [enabled, canReact, summaryFor, rowProps, openFromElement]
  );

  const settings = state.settings;
  const options =
    open && settings
      ? pickerReactions(
          settings.negativePolicy,
          state.positiveOnlyClassIds.has(open.classId)
        )
      : [];
  const needsSignIn = !!settings?.requireSignIn && !authenticated;

  return (
    <ReactionsContext.Provider value={value}>
      {children}
      {open && settings ? (
        <ReactionPicker
          anchor={open.anchor}
          options={options}
          current={state.mine.get(open.competitorId) ?? null}
          title={t('Pages.Event.Results.Reactions.PickerLabel')}
          labelFor={labelFor}
          slide={open.slide}
          signInMessage={
            needsSignIn
              ? {
                  text: t('Pages.Event.Results.Reactions.SignInRequired'),
                  action: t('Pages.Event.Results.Reactions.SignIn'),
                }
              : undefined
          }
          onSelect={key => void choose(key)}
          onClose={close}
        />
      ) : null}
      <ReactionFlightLayer
        flights={flights}
        onDone={id =>
          setFlights(previous => previous.filter(flight => flight.id !== id))
        }
      />
    </ReactionsContext.Provider>
  );
}
