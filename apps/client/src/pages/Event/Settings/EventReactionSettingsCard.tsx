import { Select, ToggleSwitch } from '@/components/atoms';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  EVENT_REACTION_SETTINGS,
  UPDATE_EVENT_REACTION_SETTINGS,
  type EventReactionSettingsData,
  type EventReactionSettingsQueryData,
  type UpdateEventReactionSettingsData,
} from '@/pages/Event/reactions/reactions.gql';
import {
  ApiErrorAlert,
  SectionLoading,
} from '@/pages/Organizer/OrganizerParts';
import { toast } from '@/utils/toast';
import { useMutation, useQuery } from '@apollo/client/react';
import {
  reactionNegativePolicySchema,
  type ReactionNegativePolicy,
} from '@repo/shared';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

const POLICIES: readonly ReactionNegativePolicy[] =
  reactionNegativePolicySchema.options;

const POLICY_LABEL = {
  ALLOW: 'Pages.Event.Settings.Reactions.PolicyAllow',
  YOUTH_POSITIVE_ONLY: 'Pages.Event.Settings.Reactions.PolicyYouth',
  POSITIVE_ONLY: 'Pages.Event.Settings.Reactions.PolicyAll',
} as const satisfies Record<ReactionNegativePolicy, string>;

export interface EventReactionSettingsCardProps {
  eventId: string;
  canUpdate: boolean;
}

/** Per-event spectator reaction controls: on/off, negative reactions policy, sign-in requirement. */
export function EventReactionSettingsCard({
  eventId,
  canUpdate,
}: EventReactionSettingsCardProps) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<EventReactionSettingsData | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const { data, loading, error } = useQuery<EventReactionSettingsQueryData>(
    EVENT_REACTION_SETTINGS,
    { variables: { eventId } }
  );
  const [save, { loading: saving }] =
    useMutation<UpdateEventReactionSettingsData>(
      UPDATE_EVENT_REACTION_SETTINGS,
      {
        update: (cache, result) => {
          const updated = result.data?.updateEventReactionSettings;
          if (!updated) return;
          cache.writeQuery<EventReactionSettingsQueryData>({
            query: EVENT_REACTION_SETTINGS,
            variables: { eventId },
            data: { eventReactionSettings: updated },
          });
        },
      }
    );

  const saved = data?.eventReactionSettings;
  const current = draft ?? saved ?? null;
  const dirty =
    !!saved &&
    !!draft &&
    (draft.enabled !== saved.enabled ||
      draft.negativePolicy !== saved.negativePolicy ||
      draft.requireSignIn !== saved.requireSignIn);

  const submit = async () => {
    if (!draft || !dirty) return;
    setFailure(null);
    try {
      await save({
        variables: {
          eventId,
          input: {
            enabled: draft.enabled,
            negativePolicy: draft.negativePolicy,
            requireSignIn: draft.requireSignIn,
          },
        },
      });
      setDraft(null);
      toast({
        title: t('Pages.Event.Settings.Reactions.Saved'),
        variant: 'success',
      });
    } catch (saveError: unknown) {
      setFailure(saveError);
    }
  };

  const update = (patch: Partial<EventReactionSettingsData>) =>
    current && setDraft({ ...current, ...patch });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Event.Settings.Reactions.Title')}</CardTitle>
        <CardDescription>
          {t('Pages.Event.Settings.Reactions.Description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && !data ? (
          <SectionLoading label={t('Pages.Organizer.Loading')} />
        ) : error && !data ? (
          <ApiErrorAlert error={error} />
        ) : current ? (
          <form
            className="space-y-4"
            onSubmit={event => {
              event.preventDefault();
              void submit();
            }}
          >
            <fieldset className="space-y-4" disabled={!canUpdate || saving}>
              <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
                <div className="space-y-1">
                  <Label
                    htmlFor="reactions-enabled"
                    className="text-sm font-medium"
                  >
                    {t('Pages.Event.Settings.Reactions.Enabled')}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {t('Pages.Event.Settings.Reactions.EnabledHint')}
                  </p>
                </div>
                <ToggleSwitch
                  id="reactions-enabled"
                  checked={current.enabled}
                  onCheckedChange={enabled => update({ enabled })}
                />
              </div>
              <div className="space-y-2">
                <Label
                  htmlFor="reactions-negative-policy"
                  className="text-sm font-medium"
                >
                  {t('Pages.Event.Settings.Reactions.NegativePolicy')}
                </Label>
                <Select
                  id="reactions-negative-policy"
                  value={current.negativePolicy}
                  disabled={!current.enabled}
                  onValueChange={value => {
                    const policy = POLICIES.find(item => item === value);
                    if (policy) update({ negativePolicy: policy });
                  }}
                  options={POLICIES.map(policy => ({
                    value: policy,
                    label: t(POLICY_LABEL[policy]),
                  }))}
                />
                <p className="text-xs text-muted-foreground">
                  {t('Pages.Event.Settings.Reactions.NegativeHint')}
                </p>
              </div>
              <div className="flex items-center justify-between gap-4 rounded-lg border p-4">
                <div className="space-y-1">
                  <Label
                    htmlFor="reactions-require-sign-in"
                    className="text-sm font-medium"
                  >
                    {t('Pages.Event.Settings.Reactions.RequireSignIn')}
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {t('Pages.Event.Settings.Reactions.RequireSignInHint')}
                  </p>
                </div>
                <ToggleSwitch
                  id="reactions-require-sign-in"
                  checked={current.requireSignIn}
                  disabled={!current.enabled}
                  onCheckedChange={requireSignIn => update({ requireSignIn })}
                />
              </div>
            </fieldset>
            <p className="text-xs text-muted-foreground">
              {t('Pages.Event.Settings.Reactions.Retention')}
            </p>
            {failure ? <ApiErrorAlert error={failure} /> : null}
            {canUpdate ? (
              <div className="flex justify-end">
                <Button type="submit" disabled={!dirty || saving}>
                  {saving ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : null}
                  {t('Pages.Event.Settings.Reactions.Save')}
                </Button>
              </div>
            ) : null}
          </form>
        ) : null}
      </CardContent>
    </Card>
  );
}
