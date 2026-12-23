import { QueryClient } from '@tanstack/react-query';

import { getAppletBaseInfoKey } from '@app/shared/lib/utils/reactQueryHelpers';

import { getAppletBaseInfoWithFallback } from '../getAppletBaseInfoWithFallback';

jest.mock('@app/shared/lib/services/loggerInstance', () => ({
  getDefaultLogger: () => ({ log: jest.fn(), warn: jest.fn() }),
}));

const APPLET_ID = 'applet-1';
const savedBaseInfo = { result: { id: APPLET_ID, version: '1.0.0' } };
const serverBaseInfo = { result: { id: APPLET_ID, version: '2.0.0' } };

const getAppletBaseInfo = jest.fn();

describe('getAppletBaseInfoWithFallback', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    queryClient = new QueryClient();
  });

  afterEach(() => {
    queryClient.clear();
  });

  // The cache holds what the refresh saved: the response with its data.
  const saveBaseInfo = () =>
    queryClient.setQueryData(getAppletBaseInfoKey(APPLET_ID), {
      data: savedBaseInfo,
    });

  // Asks for the base info with the phone online or offline.
  const getBaseInfo = (online: boolean) =>
    getAppletBaseInfoWithFallback(APPLET_ID, queryClient, {
      appletService: { getAppletBaseInfo } as never,
      isOnline: jest.fn().mockResolvedValue(online),
    });

  it("uses the server's base info when online", async () => {
    saveBaseInfo();
    getAppletBaseInfo.mockResolvedValue({ data: serverBaseInfo });

    await expect(getBaseInfo(true)).resolves.toBe(serverBaseInfo);
  });

  // A flaky connection: online, but the request still fails.
  it('uses the saved copy if the server request fails', async () => {
    saveBaseInfo();
    getAppletBaseInfo.mockRejectedValue(new Error('Network Error'));

    await expect(getBaseInfo(true)).resolves.toBe(savedBaseInfo);
  });

  it('uses the saved copy offline, without trying the server', async () => {
    saveBaseInfo();

    await expect(getBaseInfo(false)).resolves.toBe(savedBaseInfo);
    expect(getAppletBaseInfo).not.toHaveBeenCalled();
  });

  it('fails as before when nothing is saved and the request fails', async () => {
    getAppletBaseInfo.mockRejectedValue(new Error('Network Error'));

    await expect(getBaseInfo(false)).rejects.toThrow('Network Error');
  });
});
