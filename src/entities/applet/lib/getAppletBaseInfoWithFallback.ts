import { QueryClient } from '@tanstack/react-query';

import { getDefaultAppletsService } from '@app/shared/api/services/appletsServiceInstance';
import {
  AppletBaseInfoResponse,
  IAppletService,
} from '@app/shared/api/services/IAppletService';
import { QueryDataUtils } from '@app/shared/api/services/QueryDataUtils';
import { getDefaultLogger } from '@app/shared/lib/services/loggerInstance';
import { isAppOnline } from '@app/shared/lib/utils/networkHelpers';

type Dependencies = {
  appletService: IAppletService;
  isOnline: () => Promise<boolean>;
};

/**
 * Gets an applet's base info, falling back to the copy the refresh saved when
 * the server can't be reached, so an activity can start offline (e.g. from a
 * reminder notification). Offline, it uses the saved copy without trying the
 * server. Throws only if there's no saved copy and the request fails.
 */
export const getAppletBaseInfoWithFallback = async (
  appletId: string,
  queryClient: QueryClient,
  dependencies: Dependencies = {
    appletService: getDefaultAppletsService(),
    isOnline: isAppOnline,
  },
): Promise<AppletBaseInfoResponse> => {
  const saved = new QueryDataUtils(queryClient).getBaseInfo(appletId);

  if (saved && !(await dependencies.isOnline())) {
    return saved;
  }

  try {
    const { data } = await dependencies.appletService.getAppletBaseInfo({
      appletId,
    });
    return data;
  } catch (error) {
    if (!saved) {
      throw error;
    }
    getDefaultLogger().warn(
      `[getAppletBaseInfoWithFallback]: Using saved base info for applet ${appletId}: ${error}`,
    );
    return saved;
  }
};
