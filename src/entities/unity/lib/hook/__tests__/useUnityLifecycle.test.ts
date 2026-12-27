import { createElement, PropsWithChildren } from 'react';
import { Platform } from 'react-native';

import RNUnityView from '@azesmway/react-native-unity';
import { renderHook, act } from '@testing-library/react-native';

import { ActivityTimerContext } from '@app/features/pass-survey/lib/contexts/ActivityTimerContext';

import {
  CONFIG_LOAD_TIMEOUT_MS,
  END_MERIT_TIMEOUT_MS,
  REMOUNT_RESET_DELAY_MS,
  REMOUNT_TRANSITION_WAIT_MS,
} from '../../constants';
import { RN2UMessage } from '../../types/unityMessage';
import { useUnityLifecycle } from '../useUnityLifecycle';

const mockLogger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
jest.mock('@app/shared/lib/services/loggerInstance', () => ({
  getDefaultLogger: () => mockLogger,
}));

const mockHandlers: Record<string, (message: unknown) => void> = {};
const mockRegisterEventHandler = (
  event: string,
  handler: (message: unknown) => void,
) => {
  mockHandlers[event] = handler;
};
const mockSendMessageToUnity = jest.fn();
jest.mock('../useRNUnityCommBridge', () => ({
  useRNUnityCommBridge: () => ({
    sendMessageToUnity: mockSendMessageToUnity,
    registerEventHandler: mockRegisterEventHandler,
    handleMessageFromUnity: jest.fn(),
  }),
}));

const mockStartHeartbeat = jest.fn();
const mockStopHeartbeat = jest.fn();
jest.mock('../useUnityHeartbeat', () => ({
  useUnityHeartbeat: () => ({
    startHeartbeat: mockStartHeartbeat,
    stopHeartbeat: mockStopHeartbeat,
  }),
}));

type TransitionEndEvent = { data: { closing: boolean } };
let mockTransitionEndListener: ((e: TransitionEndEvent) => void) | undefined;
const mockRemoveTransitionListener = jest.fn();
const mockNavigation = {
  addListener: jest.fn(
    (_event: string, listener: (e: TransitionEndEvent) => void) => {
      mockTransitionEndListener = listener;
      return mockRemoveTransitionListener;
    },
  ),
};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
}));

jest.mock('react-native-orientation-director', () => ({
  __esModule: true,
  default: { lockTo: jest.fn() },
  Orientation: { portrait: 1, landscapeLeft: 2, landscapeRight: 3 },
}));

jest.mock('@azesmway/react-native-unity', () => ({
  __esModule: true,
  default: jest.fn(),
}));

// How Unity answers LoadConfigFile in the current test.
let configResponse: 'ack' | 'hang' = 'ack';

const respondLikeUnity = (message: RN2UMessage) => {
  if (message.m_sKey === 'LoadConfigFile' && configResponse === 'hang') {
    return new Promise(() => {});
  }
  return Promise.resolve({ m_sId: message.m_sId, m_sKey: message.m_sKey });
};

const flushPromises = async () => {
  await act(async () => {
    for (let i = 0; i < 10; i++) {
      await Promise.resolve();
    }
  });
};

const advance = async (ms: number) => {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
  await flushPromises();
};

const renderLifecycle = (options?: Parameters<typeof renderHook>[1]) =>
  renderHook(
    () =>
      useUnityLifecycle({
        payloadFile: 'config.json',
        onResponse: jest.fn(),
        onError: jest.fn(),
      }),
    options,
  );

// Unity's engine state outlives the hook, so put it back to "never booted".
const resetEngine = () => {
  const { result, unmount } = renderLifecycle();
  act(() => result.current.handlePlayerUnload());
  unmount();
};

// Boot Unity, load a task, then leave the screen before the task ends, which
// is what the schedule window expiring does.
const leaveTaskMidRun = async () => {
  const { unmount } = renderLifecycle();
  act(() => {
    mockHandlers.UnityStarted({ m_sKey: 'UnityStarted' });
  });
  await flushPromises();
  unmount();
};

describe('useUnityLifecycle stale frame cover (M2-11244)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    configResponse = 'ack';
    mockSendMessageToUnity.mockImplementation(respondLikeUnity);
    // Reset before clearing mocks, since the reset render itself may use them.
    resetEngine();
    jest.clearAllMocks();
    mockTransitionEndListener = undefined;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('first open with a fresh engine is not covered and attaches immediately', () => {
    const { result } = renderLifecycle();

    expect(result.current.isStaleFrameCovered).toBe(false);
    expect(result.current.unityViewKey).not.toBeNull();
    expect(mockNavigation.addListener).not.toHaveBeenCalled();
  });

  test('reopen after a task was left mid-run is covered until the new config loads', async () => {
    await leaveTaskMidRun();
    configResponse = 'hang';

    const { result } = renderLifecycle();

    expect(result.current.isStaleFrameCovered).toBe(true);
    // Waits for the slide-in to finish before attaching.
    expect(result.current.unityViewKey).toBeNull();

    // The screen sliding away doesn't count.
    act(() => mockTransitionEndListener?.({ data: { closing: true } }));
    expect(result.current.unityViewKey).toBeNull();

    act(() => mockTransitionEndListener?.({ data: { closing: false } }));
    expect(result.current.unityViewKey).not.toBeNull();
    expect(mockRemoveTransitionListener).toHaveBeenCalled();

    // Reset is sent and acknowledged, but the config hasn't loaded yet.
    await advance(REMOUNT_RESET_DELAY_MS);
    expect(mockSendMessageToUnity).toHaveBeenCalledWith(
      expect.objectContaining({ m_sKey: 'Reset' }),
    );
    expect(result.current.isStaleFrameCovered).toBe(true);
  });

  test('cover lifts once Unity acknowledges the new config', async () => {
    await leaveTaskMidRun();

    const { result } = renderLifecycle();
    act(() => mockTransitionEndListener?.({ data: { closing: false } }));
    await advance(REMOUNT_RESET_DELAY_MS);

    expect(mockSendMessageToUnity).toHaveBeenCalledWith(
      expect.objectContaining({ m_sKey: 'LoadConfigFile' }),
    );
    expect(result.current.isStaleFrameCovered).toBe(false);
  });

  test('attaches after the wait limit when no transition ends', async () => {
    await leaveTaskMidRun();

    const { result } = renderLifecycle();
    expect(result.current.unityViewKey).toBeNull();

    await advance(REMOUNT_TRANSITION_WAIT_MS);

    expect(result.current.unityViewKey).not.toBeNull();
    expect(mockRemoveTransitionListener).toHaveBeenCalled();
  });

  test('if Unity never confirms the config, the error modal shows while the cover stays up', async () => {
    await leaveTaskMidRun();
    configResponse = 'hang';

    const { result } = renderLifecycle();
    act(() => mockTransitionEndListener?.({ data: { closing: false } }));
    await advance(REMOUNT_RESET_DELAY_MS);

    await advance(CONFIG_LOAD_TIMEOUT_MS);

    expect(result.current.showErrorModal).toBe(true);
    expect(result.current.isStaleFrameCovered).toBe(true);
  });
});

// Stands in for FlowSurvey: holds the time-is-up listeners and fires them.
const timeIsUpListeners = new Set<() => void>();
const mockSetWaiting = jest.fn<void, [boolean]>();
const activityTimer = {
  onTimeIsUp: (listener: () => void) => {
    timeIsUpListeners.add(listener);
    return () => {
      timeIsUpListeners.delete(listener);
    };
  },
  setWaiting: mockSetWaiting,
};
const fireTimeIsUp = () => {
  act(() => {
    timeIsUpListeners.forEach(listener => listener());
  });
};
// Whether the Unity screen is currently holding the activity's submit.
const isHoldingSubmit = () => mockSetWaiting.mock.calls.at(-1)?.[0] === true;
const activityTimerWrapper = ({ children }: PropsWithChildren) =>
  createElement(
    ActivityTimerContext.Provider,
    { value: activityTimer },
    children,
  );

const sentKeys = () =>
  (mockSendMessageToUnity.mock.calls as [RN2UMessage][]).map(
    ([message]) => message.m_sKey,
  );

describe('useUnityLifecycle time is up (M2-10888)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    configResponse = 'ack';
    mockSendMessageToUnity.mockImplementation(respondLikeUnity);
    resetEngine();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('sends Notification_EndMerit when time is up during a task', async () => {
    renderLifecycle({ wrapper: activityTimerWrapper });
    // Unity boots and the task config is acknowledged.
    act(() => {
      mockHandlers.UnityStarted({ m_sKey: 'UnityStarted' });
    });
    await flushPromises();

    fireTimeIsUp();

    expect(sentKeys()).toContain('Notification_EndMerit');
  });

  test('does nothing when no task has been started yet', () => {
    renderLifecycle({ wrapper: activityTimerWrapper });

    fireTimeIsUp();

    expect(sentKeys()).not.toContain('Notification_EndMerit');
  });

  test('stops listening once the Unity screen unmounts', async () => {
    const { unmount } = renderLifecycle({ wrapper: activityTimerWrapper });
    act(() => {
      mockHandlers.UnityStarted({ m_sKey: 'UnityStarted' });
    });
    await flushPromises();
    expect(timeIsUpListeners.size).toBe(1);

    unmount();

    expect(timeIsUpListeners.size).toBe(0);
  });

  test('holds the submit until MERIT sends back its results', async () => {
    renderLifecycle({ wrapper: activityTimerWrapper });
    act(() => {
      mockHandlers.UnityStarted({ m_sKey: 'UnityStarted' });
    });
    await flushPromises();

    fireTimeIsUp();
    expect(isHoldingSubmit()).toBe(true);

    act(() => {
      mockHandlers.EndUnity({ m_sKey: 'EndUnity' });
    });

    expect(isHoldingSubmit()).toBe(false);
  });

  test('wakes Unity up on Android before telling MERIT to end', async () => {
    const originalOS = Platform.OS;
    Platform.OS = 'android';
    try {
      const { result } = renderLifecycle({ wrapper: activityTimerWrapper });
      act(() => {
        mockHandlers.UnityStarted({ m_sKey: 'UnityStarted' });
      });
      await flushPromises();
      // Stands in for the native Unity view. Unity must be awake by the time
      // the message is sent.
      const wakeUpBeforeMessage = () =>
        expect(sentKeys()).not.toContain('Notification_EndMerit');
      const windowFocusChanged = jest.fn(wakeUpBeforeMessage);
      const resumeUnity = jest.fn(wakeUpBeforeMessage);
      result.current.rnUnityViewRef.current = {
        windowFocusChanged,
        resumeUnity,
      } as unknown as RNUnityView;

      fireTimeIsUp();

      expect(windowFocusChanged).toHaveBeenCalledWith(true);
      expect(resumeUnity).toHaveBeenCalledTimes(1);
      expect(sentKeys()).toContain('Notification_EndMerit');
    } finally {
      Platform.OS = originalOS;
    }
  });

  test('stops holding the submit if MERIT never sends back its results', async () => {
    mockSendMessageToUnity.mockImplementation((message: RN2UMessage) =>
      message.m_sKey === 'Notification_EndMerit'
        ? new Promise(() => {})
        : respondLikeUnity(message),
    );
    renderLifecycle({ wrapper: activityTimerWrapper });
    act(() => {
      mockHandlers.UnityStarted({ m_sKey: 'UnityStarted' });
    });
    await flushPromises();

    fireTimeIsUp();
    await advance(END_MERIT_TIMEOUT_MS - 1);
    expect(isHoldingSubmit()).toBe(true);

    await advance(1);
    expect(isHoldingSubmit()).toBe(false);
  });

  test('stops the fallback once MERIT sends back its results', async () => {
    renderLifecycle({ wrapper: activityTimerWrapper });
    act(() => {
      mockHandlers.UnityStarted({ m_sKey: 'UnityStarted' });
    });
    await flushPromises();

    fireTimeIsUp();
    act(() => {
      mockHandlers.EndUnity({ m_sKey: 'EndUnity' });
    });
    mockSetWaiting.mockClear();

    await advance(END_MERIT_TIMEOUT_MS);

    expect(mockSetWaiting).not.toHaveBeenCalled();
  });

  test('stops holding the submit if the Unity screen closes first', async () => {
    const { unmount } = renderLifecycle({ wrapper: activityTimerWrapper });
    act(() => {
      mockHandlers.UnityStarted({ m_sKey: 'UnityStarted' });
    });
    await flushPromises();

    fireTimeIsUp();
    expect(isHoldingSubmit()).toBe(true);

    unmount();

    expect(isHoldingSubmit()).toBe(false);
  });
});
