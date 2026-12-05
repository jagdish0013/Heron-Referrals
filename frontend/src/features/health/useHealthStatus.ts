import { useQuery } from '@tanstack/react-query';

import { fetchLiveHealth, fetchReadyHealth } from '../../api/health';

export function useHealthStatus() {
  const liveQuery = useQuery({
    queryKey: ['health', 'live'],
    queryFn: fetchLiveHealth,
    retry: false,
    refetchInterval: 15000,
  });

  const readyQuery = useQuery({
    queryKey: ['health', 'ready'],
    queryFn: fetchReadyHealth,
    retry: false,
    refetchInterval: 15000,
  });

  return { liveQuery, readyQuery };
}
