import { QueryClient } from '@tanstack/react-query';

import { AppletDto } from '@app/shared/api/services/IAppletService';
import { toAxiosResponse } from '@app/shared/api/utils';
import { getAppletDetailsKey } from '@app/shared/lib/utils/reactQueryHelpers';

import { RefreshAppletService } from '../RefreshAppletService';
import { RefreshOptimization } from '../RefreshOptimization';

const appletDto = { id: 'applet-1', version: '2.0.0' } as AppletDto;

const setup = (cachedVersion: string) => {
  const queryClient = new QueryClient();
  queryClient.setQueryData(
    getAppletDetailsKey(appletDto.id),
    toAxiosResponse({ result: { id: appletDto.id, version: cachedVersion } }),
  );

  const service = new RefreshAppletService(
    queryClient,
    { log: jest.fn(), warn: jest.fn(), info: jest.fn() } as never,
    {} as never,
    {} as never,
    {} as never,
  );
  const fullRefresh = jest.fn();
  const partialRefresh = jest.fn();
  //@ts-expect-error
  service.fullRefresh = fullRefresh;
  //@ts-expect-error
  service.partialRefresh = partialRefresh;

  // Applet list cache already has the new version
  const optimization = {
    shouldBeFullyUpdated: jest.fn().mockReturnValue(false),
  } as unknown as RefreshOptimization;

  return { service, optimization, fullRefresh, partialRefresh };
};

describe('RefreshAppletService.refreshApplet', () => {
  it('fully refreshes when cached details are older, e.g. after a failed refresh', async () => {
    const { service, optimization, fullRefresh, partialRefresh } =
      setup('1.0.0');

    await service.refreshApplet(
      appletDto,
      {} as never,
      {} as never,
      {} as never,
      optimization,
    );

    expect(fullRefresh).toHaveBeenCalled();
    expect(partialRefresh).not.toHaveBeenCalled();
  });

  it('partially refreshes when cached details match the version', async () => {
    const { service, optimization, fullRefresh, partialRefresh } =
      setup('2.0.0');

    await service.refreshApplet(
      appletDto,
      {} as never,
      {} as never,
      {} as never,
      optimization,
    );

    expect(partialRefresh).toHaveBeenCalled();
    expect(fullRefresh).not.toHaveBeenCalled();
  });
});
