import { Button } from '@/components/ui/button';
import { toast } from '@/utils/toast';
import { gql } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { Loader2, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { ConnectionField } from './ConnectionField';
import { DATA_SOURCE_I18N } from './EventDataSourceExplanation';
import { connectionUrls } from './connection-urls';

const K = `${DATA_SOURCE_I18N}.Connection`;

const CREATE_MEOS_BINDING = gql`
  mutation CreateMeosEventBinding($eventId: String!) {
    createMeosEventBinding(eventId: $eventId) {
      id
    }
  }
`;

const DELETE_MEOS_BINDING = gql`
  mutation DeleteMeosEventBinding($id: Int!) {
    deleteMeosEventBinding(id: $id)
  }
`;

export interface MeosConnectionPanelProps {
  eventId: string;
  password: string | null;
  bindings: readonly { id: number }[];
  /** Owner/admin may create or remove the MeOS competition id. */
  canManage: boolean;
  onChanged: () => Promise<unknown> | void;
}

/** MeOS Online Results (MOP) connection: competition id, password and URLs. */
export function MeosConnectionPanel({
  eventId,
  password,
  bindings,
  canManage,
  onChanged,
}: MeosConnectionPanelProps) {
  const { t } = useTranslation();
  const urls = connectionUrls();
  const notify = {
    onCompleted: () => void onChanged(),
    onError: (error: Error) =>
      toast({
        title: t('Operations.Error', { ns: 'common' }),
        description: error.message,
        variant: 'error',
      }),
  };
  const [create, { loading: creating }] = useMutation(
    CREATE_MEOS_BINDING,
    notify
  );
  const [remove, { loading: removing }] = useMutation(
    DELETE_MEOS_BINDING,
    notify
  );
  const binding = bindings[0];

  return (
    <div className="space-y-3">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-muted">
        <li>{t(`${K}.MEOS.Step1`)}</li>
        <li>{t(`${K}.MEOS.Step2`)}</li>
        <li>{t(`${K}.MEOS.Step3`)}</li>
      </ol>
      <ConnectionField
        label={t('Pages.Event.Integration.Card.Tabs.MeOS.MopUrl')}
        value={urls.meosMop}
      />
      <ConnectionField
        label={t('Pages.Event.Integration.Card.Tabs.MeOS.MipUrl')}
        value={urls.meosMip}
      />
      {binding ? (
        <div className="flex items-end gap-1">
          <div className="min-w-0 flex-1">
            <ConnectionField
              label={t('Pages.Event.Integration.Card.Tabs.MeOS.CompetitionId')}
              value={String(binding.id)}
            />
          </div>
          {canManage ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-9 shrink-0 text-destructive"
              disabled={removing}
              aria-label={t(
                'Pages.Event.Integration.Card.Tabs.MeOS.DeleteBinding'
              )}
              onClick={() => void remove({ variables: { id: binding.id } })}
            >
              {removing ? (
                <Loader2 aria-hidden className="size-4 animate-spin" />
              ) : (
                <Trash2 aria-hidden className="size-4" />
              )}
            </Button>
          ) : null}
        </div>
      ) : canManage ? (
        <Button
          type="button"
          variant="outline"
          disabled={creating}
          onClick={() => void create({ variables: { eventId } })}
        >
          {creating ? (
            <Loader2 aria-hidden className="size-4 animate-spin" />
          ) : null}
          {t('Pages.Event.Integration.Card.Tabs.MeOS.CreateBindingButton')}
        </Button>
      ) : (
        <p className="text-sm text-ink-muted">
          {t('Pages.Event.Integration.Card.Tabs.MeOS.NoBinding')}
        </p>
      )}
      {password ? (
        <ConnectionField
          label={t('Pages.Event.Integration.Card.EventPassword')}
          value={password}
          secret
        />
      ) : null}
    </div>
  );
}
