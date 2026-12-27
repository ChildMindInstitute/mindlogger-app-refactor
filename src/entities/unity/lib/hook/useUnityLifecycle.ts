import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';

import RNUnityView from '@azesmway/react-native-unity';
import { ParamListBase, useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as mime from 'react-native-mime-types';
import RNOrientationDirector, {
  Orientation,
} from 'react-native-orientation-director';
import { v4 as uuidv4 } from 'uuid';

import { ActivityIdentityContext } from '@app/features/pass-survey/lib/contexts/ActivityIdentityContext';
import { useActivityTimer } from '@app/features/pass-survey/lib/contexts/ActivityTimerContext';
import { getDefaultLogger } from '@app/shared/lib/services/loggerInstance';
import { ILogger } from '@app/shared/lib/types/logger';
import {
  UnityFailureMode,
  UnityResult,
} from '@entities/unity/lib/types/unityType.ts';
import { MediaFile } from '@shared/ui/survey/MediaItems/types.ts';

import { usePauseHeartbeatInBackground } from './usePauseHeartbeatInBackground';
import {
  useRNUnityCommBridge,
  RNUnityCommBridgeUnityEventHandler,
} from './useRNUnityCommBridge';
import { useUnityFailureHandler } from './useUnityFailureHandler';
import { useUnityHeartbeat } from './useUnityHeartbeat';
import {
  CONFIG_LOAD_TIMEOUT_MS,
  END_MERIT_TIMEOUT_MS,
  LOAD_CONFIG_RETRY_INTERVAL_MS,
  REMOUNT_HANDSHAKE_DELAY_MS,
  REMOUNT_RESET_DELAY_MS,
  REMOUNT_RESET_ACK_TIMEOUT_MS,
  REMOUNT_TRANSITION_WAIT_MS,
  STARTUP_TIMEOUT_MS,
} from '../constants';
import {
  UnityEventDataExport,
  UnityEventEndUnity,
  UnityEventSetOrientation,
  UnityEventUnityStarted,
} from '../types/unityMessage';
import { setForegroundTimeout } from '../utils/setForegroundTimeout';

// State that must survive across mounts of the Unity screen.
const unityRuntimeState = {
  // True from the time we send the task config until Unity ends the task. If
  // still true on remount, the task was left in-progress and needs to be reset
  // before proceeding with the new Unity start.
  taskInProgress: false,
  // True once the engine has booted. It stays alive for the rest of the
  // process, paused between mounts, and does not boot again on remount.
  engineAlive: false,
  // True if Unity already quit earlier in this process
  quitInProcess: false,
  // True while the Unity screen is mounted
  viewMounted: false,
};

// True while the Unity screen is mounted, i.e. the user has started a Unity
// task. Leaving Unity mid-task (e.g. tapping a notification) leaves its old
// frame on screen on Android (M2-11216, M2-11217), so callers should not
// navigate away while this is true.
export const isUnityTaskOnScreen = () => unityRuntimeState.viewMounted;

type UseUnityLifecycleOptions = {
  payloadFile: string | null | undefined;
  onResponse?: (response: UnityResult) => void;
  onError?: () => void;
};

export const useUnityLifecycle = (options: UseUnityLifecycleOptions) => {
  const { payloadFile, onResponse, onError } = options;

  const logger: ILogger = getDefaultLogger();
  const { flowId } = useContext(ActivityIdentityContext);
  const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
  const { onTimeIsUp, setWaiting } = useActivityTimer();

  const rnUnityViewRef = useRef<RNUnityView | null>(null);
  const quitObservedInThisMountRef = useRef<boolean>(false);
  const unityReadyHandled = useRef<boolean>(false);
  const restartInProgressRef = useRef<boolean>(false);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Cancel functions for the load timeouts (see setForegroundTimeout).
  const startupTimerRef = useRef<(() => void) | null>(null);
  const configLoadTimerRef = useRef<(() => void) | null>(null);
  const [unityViewKey, setUnityViewKey] = useState<string | null>(null);
  const [isUnityUnresponsive, setIsUnityUnresponsive] = useState(false);
  // Remounting onto the kept-alive engine after a task was left mid-run shows
  // that task's last frame until Unity resets and loads the new config, so
  // cover the view until then (M2-11244).
  const [isStaleFrameCovered, setIsStaleFrameCovered] = useState(
    () => unityRuntimeState.engineAlive && unityRuntimeState.taskInProgress,
  );
  const [failureMode, setFailureMode] = useState<UnityFailureMode>('quit');
  const [lockOrientation, setLockOrientation] = useState(
    () => unityRuntimeState.engineAlive && unityRuntimeState.taskInProgress,
  );
  const { sendMessageToUnity, registerEventHandler, handleMessageFromUnity } =
    useRNUnityCommBridge({ rnUnityViewRef });
  const unityPaths = useRef<Array<string>>([]);

  const triggerFailureRef = useRef<() => void>(() => {});

  const { startHeartbeat, stopHeartbeat, isHeartbeatRunning } =
    useUnityHeartbeat({
      sendMessageToUnity,
      // Unity answered again, so hide the "unresponsive" overlay.
      onRecovered: () => setIsUnityUnresponsive(false),
      onMaxFailuresReached: () => triggerFailureRef.current(),
    });

  // Unity can't answer while the app is in the background (M2-10888).
  usePauseHeartbeatInBackground({
    startHeartbeat,
    stopHeartbeat,
    isHeartbeatRunning,
  });

  const failureHandler: ReturnType<typeof useUnityFailureHandler> =
    useUnityFailureHandler({
      flowId,
      stopHeartbeat,
      onError,
    });

  const {
    showErrorModal,
    triggerFailure,
    handleErrorModalDismiss,
    resetFailureState,
    suppressErrors,
  } = failureHandler;

  // Keep the ref in sync so the heartbeat callback always calls the latest version
  useEffect(() => {
    triggerFailureRef.current = triggerFailure;
  }, [triggerFailure]);

  // Keep the ref in sync so timers always call the latest version.
  const sendMessageToUnityRef = useRef(sendMessageToUnity);
  useEffect(() => {
    sendMessageToUnityRef.current = sendMessageToUnity;
  }, [sendMessageToUnity]);

  // Token for the LoadConfigFile retry loop. Bumping it cancels any loop
  // that is still running.
  const loadConfigRunRef = useRef(0);

  // Send the task config to Unity and wait for it to be acknowledged.
  const handleUnityReady = useCallback(async () => {
    const runId = ++loadConfigRunRef.current;
    try {
      // On Android, Unity can silently drop a LoadConfigFile that arrives
      // while its scene is still reloading, so resend until acknowledged.
      // On iOS a single send is enough.
      const maxAttempts =
        Platform.OS === 'android'
          ? Math.max(
              1,
              Math.floor(
                CONFIG_LOAD_TIMEOUT_MS / LOAD_CONFIG_RETRY_INTERVAL_MS,
              ),
            )
          : 1;

      unityRuntimeState.taskInProgress = true;

      let acknowledged = false;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const sendPromise = sendMessageToUnity({
          m_sId: uuidv4(),
          m_sKey: 'LoadConfigFile',
          m_sAdditionalInfo: payloadFile ?? undefined,
        });

        const response =
          attempt === maxAttempts
            ? await sendPromise
            : await Promise.race([
                sendPromise,
                new Promise<'no-ack'>(resolve =>
                  setTimeout(
                    () => resolve('no-ack'),
                    LOAD_CONFIG_RETRY_INTERVAL_MS,
                  ),
                ),
              ]);

        if (loadConfigRunRef.current !== runId) {
          return;
        }

        if (response !== 'no-ack') {
          acknowledged = true;
          logger.log(
            `[UnityView] LoadConfigFile acknowledged (attempt ${attempt}/${maxAttempts})`,
          );
          break;
        }

        logger.warn(
          `[UnityView] LoadConfigFile not acknowledged within ${LOAD_CONFIG_RETRY_INTERVAL_MS}ms (attempt ${attempt}/${maxAttempts}) — retrying`,
        );
      }

      if (!acknowledged) {
        // The config load timeout will surface the failure.
        return;
      }

      configLoadTimerRef.current?.();
      configLoadTimerRef.current = null;
      setFailureMode('quit');
      // Unity has loaded the new task, so the old frame is gone.
      setIsStaleFrameCovered(false);
    } catch (err) {
      logger.error(`[UnityView] LoadConfigFile FAILED: ${err}`);
      if (loadConfigRunRef.current === runId) {
        triggerFailure();
      }
    }
  }, [payloadFile, logger, sendMessageToUnity, triggerFailure]);

  // Tear down the Unity view and remount it fresh.
  const handleRestartActivity = useCallback(() => {
    logger.log('[UnityView] Restarting Unity activity');
    loadConfigRunRef.current++;
    restartInProgressRef.current = true;
    stopHeartbeat();
    (resetFailureState as () => void)();
    setIsUnityUnresponsive(false);
    setFailureMode('quit');
    unityPaths.current = [];
    unityReadyHandled.current = false;
    configLoadTimerRef.current?.();
    configLoadTimerRef.current = null;

    // Remove RNUnityView from the tree.
    setUnityViewKey(null);

    // Lock to portrait again so the restarted Unity loads like a fresh start
    RNOrientationDirector.lockTo(Orientation.portrait);

    // Remount with a fresh key after the native layer has had time to
    // tear down.
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
    }
    restartTimerRef.current = setTimeout(() => {
      restartInProgressRef.current = false;
      const newKey = uuidv4();
      logger.log(`[UnityView] Restart remount triggered (key=${newKey})`);
      setUnityViewKey(newKey);
    }, 1000);
  }, [logger, resetFailureState, stopHeartbeat]);

  // Start the app side of the startup handshake: heartbeat plus LoadConfigFile.
  const beginUnityHandshake = useCallback(async () => {
    if (!unityReadyHandled.current) {
      unityReadyHandled.current = true;
      restartInProgressRef.current = false;
      startupTimerRef.current?.();
      startupTimerRef.current = null;
      setIsUnityUnresponsive(false);
      startHeartbeat();

      // Surface the error modal if the config does not load in time.
      configLoadTimerRef.current = setForegroundTimeout(() => {
        logger.warn(
          `[UnityView] Config did not load within ${CONFIG_LOAD_TIMEOUT_MS}ms — triggering failure`,
        );
        setFailureMode('quit');
        setIsUnityUnresponsive(true);
        triggerFailureRef.current();
      }, CONFIG_LOAD_TIMEOUT_MS);

      await handleUnityReady();
    }
  }, [handleUnityReady, logger, startHeartbeat]);

  // Keep the ref in sync so the timer always calls the latest version.
  const beginUnityHandshakeRef = useRef(beginUnityHandshake);
  useEffect(() => {
    beginUnityHandshakeRef.current = beginUnityHandshake;
  }, [beginUnityHandshake]);

  // Start the handshake when Unity reports it has booted.
  const handleUnityStarted =
    useCallback<RNUnityCommBridgeUnityEventHandler>(async () => {
      // The engine stays alive for the rest of the process.
      unityRuntimeState.engineAlive = true;
      await beginUnityHandshake();
    }, [beginUnityHandshake]);
  useEffect(() => {
    registerEventHandler(UnityEventUnityStarted, handleUnityStarted);
  }, [handleUnityStarted, registerEventHandler]);

  // Remounts reuse the already-running engine, which resets its own scene at
  // the end of each task and re-sends UnityStarted on resume. Drive the
  // handshake ourselves only if that does not happen in time.
  useEffect(() => {
    if (!unityViewKey || !unityRuntimeState.engineAlive) {
      return;
    }

    // If previous Unity task was left in-progress without a chance to reset,
    // e.g. tapping a notification for a different activity (M2-11203), Unity
    // needs to be reset before proceeding with the new Unity start.
    if (unityRuntimeState.taskInProgress) {
      let cancelled = false;
      let ackTimer: ReturnType<typeof setTimeout> | undefined;

      // Send Reset after short delay to allow native reattach and resume
      const resetTimer = setTimeout(() => {
        logger.log(
          '[UnityView] Keep-alive remount: previous task left mid-run, sending Reset',
        );

        // If Unity does not reply to Reset, proceed with Unity start after a
        // longer timeout. This handles cases where Unity hit a hard error and
        // the user is trying to restart.
        const ackTimeout = new Promise<'timeout'>(resolve => {
          ackTimer = setTimeout(
            () => resolve('timeout'),
            REMOUNT_RESET_ACK_TIMEOUT_MS,
          );
        });

        Promise.race([
          sendMessageToUnityRef.current({ m_sId: uuidv4(), m_sKey: 'Reset' }),
          ackTimeout,
        ])
          .then(
            response => {
              if (response === 'timeout') {
                logger.warn(
                  `[UnityView] Keep-alive remount: Reset not acknowledged within ${REMOUNT_RESET_ACK_TIMEOUT_MS}ms, driving handshake anyway`,
                );
              } else {
                unityRuntimeState.taskInProgress = false;
              }
            },
            (err: unknown) => {
              logger.error(`[UnityView] Keep-alive Reset failed: ${err}`);
            },
          )
          .finally(() => {
            clearTimeout(ackTimer);

            // Lock orientation until now to avoid restoring a previous Unity
            // task's landscape during load and disrupting layout (M2-11215)
            setLockOrientation(false);

            if (cancelled) {
              return;
            }
            beginUnityHandshakeRef.current().catch((err: unknown) => {
              logger.error(`[UnityView] Keep-alive handshake failed: ${err}`);
            });
          });
      }, REMOUNT_RESET_DELAY_MS);

      return () => {
        cancelled = true;
        clearTimeout(resetTimer);
        clearTimeout(ackTimer);
      };
    }

    const handshakeTimer = setTimeout(() => {
      logger.log(
        `[UnityView] Keep-alive remount: UnityStarted not received within ${REMOUNT_HANDSHAKE_DELAY_MS}ms, driving handshake`,
      );
      beginUnityHandshakeRef.current().catch((err: unknown) => {
        logger.error(`[UnityView] Keep-alive handshake failed: ${err}`);
      });
    }, REMOUNT_HANDSHAKE_DELAY_MS);

    return () => {
      clearTimeout(handshakeTimer);
    };
  }, [logger, unityViewKey]);

  // Lets the submit go ahead if MERIT never sends back its results after time
  // is up.
  const endMeritTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearEndMeritTimer = useCallback(() => {
    if (endMeritTimerRef.current) {
      clearTimeout(endMeritTimerRef.current);
      endMeritTimerRef.current = null;
    }
  }, []);

  // Tell MERIT to end its task when the activity's time is up, from either the
  // schedule window or the activity's own time limit (M2-10888).
  useEffect(() => {
    const unsubscribe = onTimeIsUp(() => {
      if (!unityRuntimeState.taskInProgress) {
        return;
      }
      logger.log('[UnityView] Time is up, sending Notification_EndMerit');

      // On Android, Unity pauses whenever its view loses focus and only
      // resumes when it gets focus back. The "Time's up" popup holds the
      // focus, so tell Unity it has focus and resume it, or it never ends
      // the task (M2-11369).
      if (Platform.OS === 'android') {
        logger.log('[UnityView] Waking Unity under the "Time\'s up" popup');
        rnUnityViewRef.current?.windowFocusChanged(true);
        rnUnityViewRef.current?.resumeUnity();
      }

      // Hold the activity's submit until MERIT has sent back its results, but
      // not forever.
      setWaiting(true);
      clearEndMeritTimer();
      endMeritTimerRef.current = setTimeout(() => {
        endMeritTimerRef.current = null;
        logger.warn(
          `[UnityView] MERIT did not end within ${END_MERIT_TIMEOUT_MS}ms, submitting without its results`,
        );
        setWaiting(false);
      }, END_MERIT_TIMEOUT_MS);

      sendMessageToUnityRef
        .current({ m_sId: uuidv4(), m_sKey: 'Notification_EndMerit' })
        .catch((err: unknown) => {
          logger.error(`[UnityView] Notification_EndMerit failed: ${err}`);
          clearEndMeritTimer();
          setWaiting(false);
        });
    });
    return () => {
      unsubscribe();
      clearEndMeritTimer();
      // Nothing more will come from MERIT once this screen is gone.
      setWaiting(false);
    };
  }, [onTimeIsUp, setWaiting, clearEndMeritTimer, logger]);

  // Collect and return exported files now that the Unity task is done
  // Unity resets itself before sending EndUnity, so no need to send a Reset message
  const handleEndUnity = useCallback<RNUnityCommBridgeUnityEventHandler>(() => {
    try {
      loadConfigRunRef.current++;
      unityRuntimeState.taskInProgress = false;
      stopHeartbeat();
      logger.log(
        `[UnityView] unityPaths: ${JSON.stringify(unityPaths.current)}`,
      );
      const mediaFiles: MediaFile[] = unityPaths.current.map(path => {
        const fileName = path.split('/').pop() ?? '';

        return {
          uri: `file://${path}`,
          type: mime.lookup(fileName) || '',
          fileName,
        };
      });

      logger.log(`[UnityView] mediaFiles: ${JSON.stringify(mediaFiles)}`);

      onResponse?.({
        responseType: 'unity',
        // TODO: Figure out what this should be
        startTime: 0,
        taskData: mediaFiles,
      });
    } catch (err) {
      logger.error(`[UnityView] EndUnity handler failed: ${err}`);
    } finally {
      // MERIT's results are in, so a pending time-up submit can go ahead.
      clearEndMeritTimer();
      setWaiting(false);
    }
  }, [logger, onResponse, stopHeartbeat, setWaiting, clearEndMeritTimer]);
  useEffect(() => {
    registerEventHandler(UnityEventEndUnity, handleEndUnity);
  }, [handleEndUnity, registerEventHandler]);

  // Collect the file paths Unity exports during the task.
  const handleDataExport = useCallback<RNUnityCommBridgeUnityEventHandler>(
    msg => {
      if (msg.m_sKey === UnityEventDataExport) {
        unityPaths.current = [...unityPaths.current, ...msg.m_listDataPaths];

        sendMessageToUnity({
          m_sId: uuidv4(),
          m_sKey: 'DataExportReceived',
          m_sAdditionalInfo: msg.m_sId,
        }).catch((err: unknown) => {
          logger.error(`[UnityView] DataExportReceived send failed: ${err}`);
        });
      }
    },
    [logger, sendMessageToUnity],
  );
  useEffect(() => {
    registerEventHandler(UnityEventDataExport, handleDataExport);
  }, [handleDataExport, registerEventHandler]);

  // Handle orientation change requests from Unity
  // - Keep portrait lock from app mount until Unity sends SetOrientation
  // - Lock to portrait again when Unity unmounts
  const handleSetOrientation = useCallback<RNUnityCommBridgeUnityEventHandler>(
    msg => {
      if (msg.m_sKey === UnityEventSetOrientation) {
        const orientationValue = msg.m_sAdditionalInfo;

        const orientationMap: Record<
          string,
          | Orientation.portrait
          | Orientation.landscapeLeft
          | Orientation.landscapeRight
        > = {
          Portrait: Orientation.portrait,
          LandscapeLeft: Orientation.landscapeLeft,
          LandscapeRight: Orientation.landscapeRight,
        };

        const orientation = orientationMap[orientationValue];
        if (orientation !== undefined) {
          // Lock to orientation specified by Unity in SetOrientation
          RNOrientationDirector.lockTo(orientation);
        } else {
          logger.warn(
            `[UnityView] Unknown orientation value: ${orientationValue}`,
          );
        }
      }
    },
    [logger],
  );
  useEffect(() => {
    registerEventHandler(UnityEventSetOrientation, handleSetOrientation);
    return () => {
      // Lock to portrait again when Unity unmounts
      RNOrientationDirector.lockTo(Orientation.portrait);
    };
  }, [handleSetOrientation, registerEventHandler]);

  // If Unity already quit earlier in this process (iOS), do not trust the
  // remount and start probing with heartbeats instead.
  useEffect(() => {
    if (
      unityRuntimeState.quitInProcess &&
      !quitObservedInThisMountRef.current &&
      unityViewKey
    ) {
      logger.warn(
        '[UnityView] Unity runtime previously quit in this iOS process; not remounting native Unity and starting heartbeat probe while retry is evaluated',
      );
      setIsUnityUnresponsive(true);
      startHeartbeat();
    }
  }, [logger, startHeartbeat, unityViewKey]);

  useEffect(() => {
    unityRuntimeState.viewMounted = true;
    return () => {
      unityRuntimeState.viewMounted = false;
    };
  }, []);

  // IMPORTANT: DO NOT use this effect for anything else!
  useEffect(() => {
    // Mount the Unity view with a fresh key so it fully reinitializes.
    const mountUnityView = () => {
      const key = uuidv4();
      logger.log(`[UnityView] Mounting Unity view (key=${key})`);
      setUnityViewKey(key);
    };

    // Unity draws on its own surface, which ignores the screen's slide-in fade,
    // so a kept-alive engine still holding a previous task's frame shows it
    // during the transition. Attach only once the slide-in has finished
    // (M2-11244).
    let removeTransitionListener: (() => void) | undefined;
    let transitionWaitTimer: ReturnType<typeof setTimeout> | undefined;
    if (isStaleFrameCovered) {
      const mountOnce = () => {
        removeTransitionListener?.();
        clearTimeout(transitionWaitTimer);
        mountUnityView();
      };
      removeTransitionListener = navigation.addListener('transitionEnd', e => {
        // Ignore the screen sliding away, e.g. the user backing out.
        if (!e.data.closing) {
          mountOnce();
        }
      });
      // No transition may be running, e.g. Unity is a later item in the
      // activity, so don't wait for one forever.
      transitionWaitTimer = setTimeout(mountOnce, REMOUNT_TRANSITION_WAIT_MS);
    } else {
      mountUnityView();
    }

    // Surface the error modal if Unity does not start in time.
    startupTimerRef.current = setForegroundTimeout(() => {
      if (!unityReadyHandled.current) {
        logger.warn(
          `[UnityView] Unity did not start within ${STARTUP_TIMEOUT_MS}ms — triggering failure`,
        );
        setFailureMode('quit');
        setIsUnityUnresponsive(true);
        triggerFailure();
      }
    }, STARTUP_TIMEOUT_MS);

    return () => {
      logger.log('[UnityView] Unmounting Unity view');
      removeTransitionListener?.();
      clearTimeout(transitionWaitTimer);
      loadConfigRunRef.current++;
      suppressErrors();
      stopHeartbeat();
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current);
      }
      startupTimerRef.current?.();
      configLoadTimerRef.current?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopHeartbeat, suppressErrors]);

  // The native player was unloaded, so the next mount needs a fresh boot.
  const handlePlayerUnload = useCallback(() => {
    logger.log('[UnityView] Native player unload received');
    unityRuntimeState.engineAlive = false;
    unityRuntimeState.taskInProgress = false;
    setLockOrientation(false);
    if (restartInProgressRef.current) {
      return;
    }
    setFailureMode('unloaded');
    setIsUnityUnresponsive(true);
  }, [logger]);

  // The native player quit entirely; show the spinner and let the heartbeat
  // decide whether to surface the error.
  const handlePlayerQuit = useCallback(() => {
    unityRuntimeState.quitInProcess = true;
    unityRuntimeState.engineAlive = false;
    unityRuntimeState.taskInProgress = false;
    quitObservedInThisMountRef.current = true;
    setFailureMode('quit');
    logger.warn(
      '[UnityView] Native player quit received; showing spinner immediately and waiting for heartbeat failures before surfacing the alert',
    );
    setIsUnityUnresponsive(true);
  }, [logger]);

  return {
    rnUnityViewRef,
    unityViewKey,
    lockOrientation,
    isUnityUnresponsive,
    isStaleFrameCovered,
    failureMode,
    flowId,
    showErrorModal,
    isQuitBeforeMount:
      unityRuntimeState.quitInProcess && !quitObservedInThisMountRef.current,
    handleErrorModalDismiss,
    handleRestartActivity,
    handleMessageFromUnity,
    handlePlayerUnload,
    handlePlayerQuit,
  };
};
