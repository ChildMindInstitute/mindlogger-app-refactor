import { AppState, AppStateStatus } from 'react-native';

const isAway = (status: AppStateStatus | null) =>
  status === 'background' || status === 'inactive';

// Like setTimeout, but the countdown only runs while the app is in the
// foreground.
//
// Unity freezes while the app isn't in the foreground (e.g. the phone is
// locked), so it can't finish loading a task then. When the app leaves the
// foreground the countdown stops, and when it comes back a fresh one starts,
// so Unity always gets the full time after the app returns (M2-10888).
//
// Stopping on the way out matters: the phone also pauses timers in the
// background, so a countdown left running would only run out once the app was
// back, and fire straight away (M2-11369).
//
// Returns a function that cancels the timeout.
export const setForegroundTimeout = (callback: () => void, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let finished = false;

  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  const start = () => {
    stop();
    timer = setTimeout(() => {
      timer = undefined;

      // Safety net in case the app left without us hearing about it: don't
      // fire while it's away; the next return starts a fresh countdown.
      if (isAway(AppState.currentState)) {
        return;
      }

      finished = true;
      subscription.remove();
      callback();
    }, ms);
  };

  const subscription = AppState.addEventListener('change', status => {
    if (finished) {
      return;
    }

    if (isAway(status)) {
      stop();
    } else if (status === 'active' && timer === undefined) {
      start();
    }
  });

  // Start counting now unless the app is known to be away. If its state is
  // unknown, count as usual so a real failure is never hidden.
  if (!isAway(AppState.currentState)) {
    start();
  }

  return () => {
    finished = true;
    stop();
    subscription.remove();
  };
};
