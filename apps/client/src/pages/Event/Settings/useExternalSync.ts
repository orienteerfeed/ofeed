import type { SyncMode, SyncPlan } from '@repo/event-core';
import type { ExternalSyncResolution } from '@repo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useApi } from '@/hooks/useApi';
import { ENDPOINTS } from '@/lib/api/endpoints';

/** Mirrors the server `ExternalSyncPreview` (ADR 0021). */
export interface ExternalSyncPreview {
  provider: 'ORIS';
  mode: SyncMode;
  planHash: string;
  /** Event details; localId is the OFeed event id. */
  eventPlan: SyncPlan<string>;
  /** Classes are created and updated from ORIS, never archived. */
  classPlan: SyncPlan<number>;
  classes: {
    externalId: string;
    name: string;
    classId: number | null;
    matchedBy: 'LINK' | 'EXTERNAL_ID' | 'NAME' | null;
  }[];
  plan: SyncPlan<number>;
  /** ORIS entries linked to competitors already in OFeed instead of created. */
  matched: {
    externalId: string;
    competitorId: number;
    matchedBy: 'REGISTRATION' | 'NAME';
  }[];
  blocked: (
    | { externalId: string; reason: 'CLASS_NOT_FOUND'; classExternalId: string }
    | { externalId: string; reason: 'AMBIGUOUS_MATCH'; candidates: number }
  )[];
  labels: Record<string, { name: string; registration: string }>;
  /** Club names by abbreviation. */
  clubs: Record<string, string>;
}

export interface ExternalSyncApplyResult {
  runId: string;
  summary: SyncPlan<number>['summary'] & {
    blocked: number;
    eventUpdated: number;
    classCreate: number;
    classUpdate: number;
    classConflict: number;
  };
  touchedCompetitorIds: number[];
}

export interface ExternalSyncRun {
  id: string;
  provider: string;
  mode: string;
  status: string;
  summary: Partial<ExternalSyncApplyResult['summary']>;
  requestedById: number;
  startedAt: string;
  finishedAt: string | null;
}

export interface ExternalSyncRequest {
  mode: SyncMode;
  resolutions: ExternalSyncResolution[];
}

export const externalSyncRunsKey = (eventId: string) =>
  ['external-sync-runs', eventId] as const;

/** Dry run against ORIS; writes nothing on the server. */
export function useExternalSyncPreview(eventId: string) {
  const { post } = useApi();
  return useMutation({
    mutationFn: async (request: ExternalSyncRequest) =>
      (
        await post<{ data: ExternalSyncPreview }>(
          ENDPOINTS.externalSyncPreview(eventId),
          { provider: 'ORIS', ...request }
        )
      ).data,
  });
}

/** Applies the confirmed preview; the server refuses a changed plan. */
export function useExternalSyncApply(eventId: string) {
  const { post } = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (request: ExternalSyncRequest & { planHash: string }) =>
      (
        await post<{ data: ExternalSyncApplyResult }>(
          ENDPOINTS.externalSyncApply(eventId),
          { provider: 'ORIS', ...request }
        )
      ).data,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: externalSyncRunsKey(eventId) }),
  });
}

export function useExternalSyncRuns(eventId: string) {
  const { get } = useApi();
  return useQuery({
    queryKey: externalSyncRunsKey(eventId),
    queryFn: async () =>
      (
        await get<{ data: ExternalSyncRun[] }>(
          ENDPOINTS.externalSyncRuns(eventId)
        )
      ).data,
    retry: false,
  });
}
