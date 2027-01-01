import { Animated } from 'react-native';

import { act, render } from '@testing-library/react-native';
import { MotiProps, MotiView } from 'moti';

import { Spinner } from '../Spinner';

// The spin must run on the native driver: a JavaScript-driven spin re-lays out
// the whole screen every frame for every spinner on it (M2-11330).
describe('Spinner', () => {
  let timingSpy: jest.SpyInstance<
    ReturnType<typeof Animated.timing>,
    Parameters<typeof Animated.timing>
  >;
  let loopSpy: jest.SpyInstance<
    ReturnType<typeof Animated.loop>,
    Parameters<typeof Animated.loop>
  >;
  const stopSpin = jest.fn();

  beforeEach(() => {
    stopSpin.mockClear();
    timingSpy = jest.spyOn(Animated, 'timing');
    loopSpy = jest.spyOn(Animated, 'loop').mockReturnValue({
      start: jest.fn(),
      stop: stopSpin,
      reset: jest.fn(),
    });
  });

  afterEach(() => {
    timingSpy.mockRestore();
    loopSpy.mockRestore();
  });

  it('spins on the native driver while visible', () => {
    render(<Spinner />);

    expect(timingSpy).toHaveBeenCalledTimes(1);
    expect(timingSpy.mock.calls[0][1]).toMatchObject({
      toValue: 1,
      useNativeDriver: true,
    });
  });

  it('does not spin while hidden', () => {
    render(<Spinner isVisible={false} />);

    expect(timingSpy).not.toHaveBeenCalled();
  });

  it('starts spinning when it becomes visible', () => {
    const { rerender } = render(<Spinner isVisible={false} />);
    expect(timingSpy).not.toHaveBeenCalled();

    rerender(<Spinner isVisible />);

    expect(timingSpy).toHaveBeenCalledTimes(1);
  });

  it('keeps spinning while it fades out, then stops', () => {
    const { rerender, UNSAFE_getByType } = render(<Spinner isVisible />);

    // Hidden, but the fade-out hasn't finished: still spinning, so it never
    // sits still on screen.
    rerender(<Spinner isVisible={false} />);
    expect(stopSpin).not.toHaveBeenCalled();

    // The fade to zero opacity finishes.
    const motiProps = UNSAFE_getByType(MotiView).props as MotiProps;
    act(() => {
      motiProps.onDidAnimate?.('opacity', true, undefined, {
        attemptedValue: 0,
      });
    });

    expect(stopSpin).toHaveBeenCalledTimes(1);
  });
});
