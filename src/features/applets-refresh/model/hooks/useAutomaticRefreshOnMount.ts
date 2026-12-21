import { useEffect, useState } from 'react';

import { useIsRestoring, useQueryClient } from '@tanstack/react-query';

import { useRefreshMutation } from '@app/entities/applet/model/hooks/useRefreshMutation';
import { resumeMeritOfflineDownloads } from '@app/entities/unity/lib/offline/resumeMeritOfflineDownloads';
import { useCacheHasData } from '@app/shared/lib/hooks/useCacheHasData';
import { getDefaultLogger } from '@app/shared/lib/services/loggerInstance';

export function useAutomaticRefreshOnMount(
  onSuccess: () => void | Promise<void>,
) {
  const isCacheRestoring = useIsRestoring();
  const queryClient = useQueryClient();
  const { mutateAsync: refresh } = useRefreshMutation(onSuccess);
  const { check: checkIfCacheHasData } = useCacheHasData();
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    if (isCacheRestoring) {
      return;
    }

    const cacheHasData = checkIfCacheHasData();

    if (!cacheHasData) {
      setIsRefreshing(true);
      refresh()
        // Keep the loading screen up until every MERIT task's files are on
        // the device too, so a user who goes offline right after first open
        // can still run them. The refresh starts these downloads without
        // waiting; this waits for the ones in progress and fetches any it
        // missed.
        .then(() => resumeMeritOfflineDownloads(queryClient))
        .then(() => setIsRefreshing(false))
        .catch(err => getDefaultLogger().error(err as never));
    }
  }, [checkIfCacheHasData, isCacheRestoring, queryClient, refresh]);

  return { isRefreshing };
}
