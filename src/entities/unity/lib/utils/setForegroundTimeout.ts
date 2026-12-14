import { AppState, NativeEventSubscription } from 'react-native';

// Like setTimeout, but only fires while the app is in the foreground.
//
// Unity freezes while the app isn't in the foreground (e.g. the phone is
// locked), so it can't finish loading a task then. If the time runs out while
// the app is away, wait for it to come back and start a fresh timeout instead
// of firing (M2-10888).
//
// Returns a function that cancels the timeout.
export const setForegroundTimeout = (callback: () => void, ms: number) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let subscription: NativeEventSubscription | undefined;

  const start = () => {
    timer = setTimeout(() => {
      timer = undefined;

      // Only hold off when the app is known to be away. If its state is
      // unknown, fire as usual so a real failure is never hidden.
      const isAway =
        AppState.currentState === 'background' ||
        AppState.currentState === 'inactive';
      if (!isAway) {
        callback();
        return;
      }

      subscription = AppState.addEventListener('change', status => {
        if (status === 'active') {
          subscription?.remove();
          subscription = undefined;
          start();
        }
      });
    }, ms);
  };

  start();

  return () => {
    clearTimeout(timer);
    subscription?.remove();
  };
};
