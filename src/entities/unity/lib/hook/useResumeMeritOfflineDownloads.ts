/**
 * Finishes MERIT offline downloads that were cut short by the app being
 * backgrounded or killed. Runs at the same moments the answer upload queue
 * retries: app start, back to foreground and back online.
 *
 * See resumeMeritOfflineDownloads for what each run does.
 */
import { useCallback, useEffect, useRef } from 'react';

import { useIsRestoring, useQueryClient } from '@tanstack/react-query';

import { useOnForegroundDebounced } from '@app/shared/lib/hooks/useOnForegroundDebounced';
import { useOnlineEstablished } from '@app/shared/lib/hooks/useOnlineEstablished';
import { getDefaultLogger } from '@app/shared/lib/services/loggerInstance';
import { isAppOnline } from '@app/shared/lib/utils/networkHelpers';

import { resumeMeritOfflineDownloads } from '../offline/resumeMeritOfflineDownloads';

/**
 * `enabled` is false when nobody is logged in: there are no applets to
 * download for, and login runs a full refresh that downloads everything.
 */
export const useResumeMeritOfflineDownloads = (enabled: boolean) => {
  const queryClient = useQueryClient();

  // True while the saved query cache is still being loaded at app start.
  // Until then the cache has no applets, so a run would find nothing to do.
  const isRestoring = useIsRestoring();

  const resume = useCallback(() => {
    if (!enabled) {
      return;
    }

    const run = async () => {
      // Offline there's nothing to download; the next trigger will retry.
      if (!(await isAppOnline())) {
        return;
      }
      await resumeMeritOfflineDownloads(queryClient);
    };

    run().catch(error =>
      getDefaultLogger().warn(
        `[useResumeMeritOfflineDownloads] Failed: ${error}`,
      ),
    );
  }, [enabled, queryClient]);

  // App start: run once, as soon as the saved cache has loaded and someone
  // is logged in.
  const hasRunOnStartRef = useRef(false);

  useEffect(() => {
    if (isRestoring || !enabled || hasRunOnStartRef.current) {
      return;
    }
    hasRunOnStartRef.current = true;
    resume();
  }, [isRestoring, enabled, resume]);

  useOnForegroundDebounced(resume);

  useOnlineEstablished(resume);
};
