import { useContext, useEffect, useState } from 'react';

import { useQueryClient } from '@tanstack/react-query';

import { ActivityIdentityContext } from '@app/features/pass-survey/lib/contexts/ActivityIdentityContext';
import { AppletDetailsResponse } from '@app/shared/api/services/IAppletService';
import { getDefaultLogger } from '@app/shared/lib/services/loggerInstance';
import {
  getAppletDetailsKey,
  getDataFromQuery,
} from '@app/shared/lib/utils/reactQueryHelpers';

import {
  MeritOfflinePreparation,
  prepareMeritOffline,
} from '../offline/prepareMeritOffline';

type Preparation = { status: 'preparing' } | MeritOfflinePreparation;

/**
 * Makes sure a MERIT task's files are on the device before Unity opens.
 * Returns "preparing" while it checks (and downloads, if needed and online),
 * then the result of prepareMeritOffline.
 */
export const useMeritOfflinePreparation = (
  itemId: string | undefined,
  configText: string | null | undefined,
): Preparation => {
  const { appletId } = useContext(ActivityIdentityContext);
  const queryClient = useQueryClient();
  const [preparation, setPreparation] = useState<Preparation>({
    status: 'preparing',
  });

  useEffect(() => {
    let cancelled = false;

    // The applet version the last refresh saved, to tell if files are current.
    const appletVersion = getDataFromQuery<AppletDetailsResponse>(
      getAppletDetailsKey(appletId),
      queryClient,
    )?.result.version;

    prepareMeritOffline({ itemId, appletId, appletVersion, configText })
      .then(result => {
        if (!cancelled) {
          setPreparation(result);
        }
      })
      .catch((error: unknown) => {
        // Unexpected error: open Unity as before rather than blocking it.
        getDefaultLogger().error(
          `[useMeritOfflinePreparation] Failed for item ${itemId}: ${error}`,
        );
        if (!cancelled) {
          setPreparation({ status: 'skipped' });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [appletId, configText, itemId, queryClient]);

  return preparation;
};
