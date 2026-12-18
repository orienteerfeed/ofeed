import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ENDPOINTS } from '@/lib/api/endpoints';
import { useNavigate } from '@tanstack/react-router';
import { TFunction } from 'i18next';
import { AlertTriangle, Database, Trash2, Users } from 'lucide-react';
import React from 'react';
import { Button } from '../../../components/atoms';
import { ConfirmDialog } from '../../../components/molecules';
import { useConfirmDialog } from '../../../hooks';
import { useRequest } from '../../../hooks/useRequest';
import { toast } from '../../../utils';

interface DangerZoneCardProps {
  t: TFunction;
  eventId: string;
  onEventDataDeleted?: () => void;
}

interface ApiError {
  errors?: Array<{
    param: string;
    msg: string;
  }>;
  message?: string;
}

export const DangerZoneCard: React.FC<DangerZoneCardProps> = ({
  t,
  eventId,
  onEventDataDeleted,
}) => {
  const navigate = useNavigate();
  const { dialogState, showConfirm, hideConfirm, handleConfirm } =
    useConfirmDialog();

  // Use the existing useRequest hook for all operations
  const deleteCompetitorsRequest = useRequest();
  const deleteAllDataRequest = useRequest();
  const deleteEventRequest = useRequest();

  const handleDeleteCompetitors = () => {
    showConfirm(
      t('Pages.Event.DangerZone.DeleteCompetitors.ConfirmTitle'),
      t('Pages.Event.DangerZone.DeleteCompetitors.ConfirmDescription'),
      () => {
        deleteCompetitorsRequest.request(
          ENDPOINTS.deleteEventCompetitors(eventId),
          {
            method: 'DELETE',
            onSuccess: () => {
              // Success handled by useRequest toast
              toast({
                title: t('Operations.Success', { ns: 'common' }),
                description: t(
                  'Pages.Event.DangerZone.Toast.DeleteSuccessDescription'
                ),
                variant: 'default',
              });
            },
            onError: (error: string | ApiError) => {
              console.error('Failed to delete competitors:', error);
              toast({
                title: t('Pages.Event.DangerZone.Toast.DeleteFailTitle'),
                description: error.toString(),
                variant: 'error',
              });
            },
          }
        );
      },
      {
        variant: 'destructive',
        confirmText: t(
          'Pages.Event.DangerZone.DeleteCompetitors.ConfirmButton'
        ),
      }
    );
  };

  const handleDeleteAllEventData = () => {
    showConfirm(
      t('Pages.Event.DangerZone.DeleteAllEventData.ConfirmTitle'),
      t('Pages.Event.DangerZone.DeleteAllEventData.ConfirmDescription'),
      () => {
        deleteAllDataRequest.request(ENDPOINTS.deleteEventData(eventId), {
          method: 'DELETE',
          onSuccess: () => {
            // Success handled by useRequest toast
            toast({
              title: t('Operations.Success', { ns: 'common' }),
              description: t(
                'Pages.Event.DangerZone.Toast.DeleteSuccessDescription'
              ),
              variant: 'default',
            });
            if (onEventDataDeleted) {
              onEventDataDeleted();
            }
          },
          onError: (error: string | ApiError) => {
            console.error('Failed to delete event data:', error);
            toast({
              title: t('Pages.Event.DangerZone.Toast.DeleteFailTitle'),
              description: error.toString(),
              variant: 'error',
            });
          },
        });
      },
      {
        variant: 'destructive',
        confirmText: t(
          'Pages.Event.DangerZone.DeleteAllEventData.ConfirmButton'
        ),
      }
    );
  };

  const handleDeleteEvent = () => {
    showConfirm(
      t('Pages.Event.DangerZone.DeleteEvent.ConfirmTitle'),
      t('Pages.Event.DangerZone.DeleteEvent.ConfirmDescription'),
      () => {
        deleteEventRequest.request(ENDPOINTS.deleteEvent(eventId), {
          method: 'DELETE',
          onSuccess: () => {
            toast({
              title: t('Operations.Success', { ns: 'common' }),
              description: t(
                'Pages.Event.DangerZone.Toast.DeleteSuccessDescription'
              ),
              variant: 'default',
            });
            navigate({ to: '/my-events' });
          },
          onError: (error: string | ApiError) => {
            console.error('Failed to delete event:', error);
            toast({
              title: t('Pages.Event.DangerZone.Toast.DeleteFailTitle'),
              description: error.toString(),
              variant: 'error',
            });
          },
        });
      },
      {
        variant: 'destructive',
        confirmText: t('Pages.Event.DangerZone.DeleteEvent.ConfirmButton'),
      }
    );
  };

  const destructiveActions = [
    {
      title: t('Pages.Event.DangerZone.DeleteCompetitors.Title'),
      description: t('Pages.Event.DangerZone.DeleteCompetitors.Description'),
      icon: Users,
      buttonText: t('Pages.Event.DangerZone.DeleteCompetitors.Button'),
      variant: 'outline' as const,
      onClick: handleDeleteCompetitors,
      request: deleteCompetitorsRequest,
      severity: 'medium' as const,
    },
    {
      title: t('Pages.Event.DangerZone.DeleteAllEventData.Title'),
      description: t('Pages.Event.DangerZone.DeleteAllEventData.Description'),
      icon: Database,
      buttonText: t('Pages.Event.DangerZone.DeleteAllEventData.Button'),
      variant: 'outline' as const,
      onClick: handleDeleteAllEventData,
      request: deleteAllDataRequest,
      severity: 'high' as const,
    },
    {
      title: t('Pages.Event.DangerZone.DeleteEvent.Title'),
      description: t('Pages.Event.DangerZone.DeleteEvent.Description'),
      icon: Trash2,
      buttonText: t('Pages.Event.DangerZone.DeleteEvent.Button'),
      variant: 'destructive' as const,
      onClick: handleDeleteEvent,
      request: deleteEventRequest,
      severity: 'critical' as const,
    },
  ];

  // Severity is conveyed by the action icon, its title and the button
  // variant; colour only reinforces it.
  const severityStyles: Record<'medium' | 'high' | 'critical', string> = {
    medium: 'border-line bg-raised',
    high: 'border-error/30 bg-raised',
    critical: 'border-error/50 bg-live-soft',
  };

  return (
    <>
      <Card className="w-full rounded-xl border-error/40 bg-raised">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-md bg-live-soft">
              <AlertTriangle aria-hidden className="h-5 w-5 text-error" />
            </div>
            <div>
              <CardTitle className="text-lg text-error">
                {t('Pages.Event.DangerZone.Title')}
              </CardTitle>
              <CardDescription className="mt-1 text-sm">
                {t('Pages.Event.DangerZone.Description')}
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          <ul className="space-y-3">
            {destructiveActions.map(action => (
              <li
                key={action.title}
                data-severity={action.severity}
                className={`rounded-xl border p-4 transition-colors ${severityStyles[action.severity]}`}
              >
                <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <action.icon
                      aria-hidden
                      className="h-5 w-5 shrink-0 text-error"
                    />
                    <h3 className="truncate text-base font-semibold text-ink">
                      {action.title}
                    </h3>
                  </div>
                  <Button
                    variant={action.variant}
                    onClick={action.onClick}
                    disabled={action.request.isLoading}
                    className={
                      action.severity === 'critical'
                        ? 'shrink-0'
                        : 'shrink-0 border-error/50 text-error hover:bg-live-soft hover:text-error'
                    }
                    size="sm"
                  >
                    {action.request.isLoading ? (
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent"
                        />
                        <span>
                          {t('Operations.Deleting', { ns: 'common' })}
                        </span>
                      </span>
                    ) : (
                      action.buttonText
                    )}
                  </Button>
                </div>
                <p className="text-sm leading-relaxed text-ink-muted">
                  {action.description}
                </p>
              </li>
            ))}
          </ul>

          <p className="text-center text-xs italic text-ink-muted">
            {t('Pages.Event.DangerZone.Footer')}
          </p>
        </CardContent>
      </Card>

      {/* Confirm Dialog */}
      <ConfirmDialog
        open={dialogState.isOpen}
        onOpenChange={hideConfirm}
        title={dialogState.title}
        description={dialogState.description}
        confirmText={dialogState.confirmText}
        cancelText={dialogState.cancelText}
        variant={dialogState.variant}
        onConfirm={handleConfirm}
      />
    </>
  );
};
