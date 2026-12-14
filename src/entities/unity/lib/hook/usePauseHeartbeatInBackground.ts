import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { getDefaultLogger } from '@app/shared/lib/services/loggerInstance';

type HeartbeatControls = {
  startHeartbeat: () => void;
  stopHeartbeat: () => void;
  isHeartbeatRunning: () => boolean;
};

// Unity freezes while the app isn't in the foreground (e.g. the phone is
// locked), so it can't answer heartbeat Echoes. JS can still run then, so
// without this the missed Echoes add up and show "Unity Build Failed".
// Stops the heartbeat when the app leaves the foreground and starts it again,
// with a clean count, when the app comes back (M2-10888).
export const usePauseHeartbeatInBackground = ({
  startHeartbeat,
  stopHeartbeat,
  isHeartbeatRunning,
}: HeartbeatControls) => {
  // Whether the heartbeat was running when the app left the foreground, so
  // only a heartbeat this hook paused gets restarted.
  const pausedRef = useRef(false);

  // Keep the latest controls without re-subscribing on every render.
  const controlsRef = useRef({
    startHeartbeat,
    stopHeartbeat,
    isHeartbeatRunning,
  });
  controlsRef.current = { startHeartbeat, stopHeartbeat, isHeartbeatRunning };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', status => {
      const controls = controlsRef.current;

      if (status !== 'active' && controls.isHeartbeatRunning()) {
        getDefaultLogger().log(`[Heartbeat] Paused: app is ${status}`);
        pausedRef.current = true;
        controls.stopHeartbeat();
      } else if (status === 'active' && pausedRef.current) {
        getDefaultLogger().log('[Heartbeat] Resumed: app is active');
        pausedRef.current = false;
        controls.startHeartbeat();
      }
    });

    return () => subscription.remove();
  }, []);
};
