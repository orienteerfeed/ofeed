import { fetchRoadmap } from '@/lib/feedback/api';
import { groupRoadmap, type RoadmapColumns } from '@repo/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

export const ROADMAP_QUERY_KEY = ['roadmap'] as const;

/** Public roadmap: GitHub milestones grouped into the three columns. */
export function useRoadmap() {
  const query = useQuery({
    queryKey: ROADMAP_QUERY_KEY,
    queryFn: ({ signal }) => fetchRoadmap(signal),
    staleTime: 5 * 60 * 1000,
    retry: 1,
  });
  const columns = useMemo<RoadmapColumns | null>(
    () => (query.data ? groupRoadmap(query.data.milestones) : null),
    [query.data]
  );
  return { ...query, columns };
}
