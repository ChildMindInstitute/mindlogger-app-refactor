import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityProps,
  Animated,
  Easing,
  StyleSheet,
  ViewStyle,
} from 'react-native';

import { MotiView } from 'moti';
import { Circle } from 'react-native-progress';

import { palette } from '../lib/constants/palette';

type Props = AccessibilityProps & {
  size?: number;
  color?: string;
  isVisible?: boolean;
  overlayColor?: string;
  withOverlay?: boolean;
  overlayStyle?: ViewStyle;
};

// One full turn, matching react-native-progress's indeterminate spin speed.
const SPIN_DURATION_MS = 1000;

/**
 * An indeterminate spinner component
 * @param size - The size of the spinner, defaults to 36
 * @param color - The color of the spinner, defaults to primary
 * @param isVisible - Use this to control whether to show the spinner using opacity transition
 * @param withOverlay - Whether to show the spinner with a full-screen overlay, defaults to false
 * @param overlayColor - The color of the overlay, defaults to spinner_container
 * @see https://github.com/oblador/react-native-progress?tab=readme-ov-file#progresscircle
 */
export function Spinner({
  size = 36,
  color = palette.primary,
  isVisible = true,
  withOverlay = false,
  overlayColor = palette.spinner_container,
  overlayStyle: overlayStyleProp,
  ...props
}: Props) {
  const rotation = useRef(new Animated.Value(0)).current;

  // Keeps spinning through the fade-out, so a spinner that's being hidden
  // never sits still on screen (which could look like the app froze). Set
  // back to false once the fade to zero opacity has finished.
  const [isSpinning, setIsSpinning] = useState(isVisible);

  useEffect(() => {
    if (isVisible) {
      setIsSpinning(true);
    }
  }, [isVisible]);

  // react-native-progress's `indeterminate` mode spins the circle from
  // JavaScript (useNativeDriver: false), which re-lays out the whole screen
  // every frame for every spinner on it. With several spinners mounted that
  // kept the main thread so busy that iOS killed the app when it was swiped
  // away, and could crash it outright (M2-11330). Instead, draw the same arc
  // once and rotate it on the native side. The spin only runs while the
  // spinner is showing, since hidden spinners stay mounted at zero opacity.
  useEffect(() => {
    if (!isSpinning) {
      return;
    }

    rotation.setValue(0);
    const spin = Animated.loop(
      Animated.timing(rotation, {
        toValue: 1,
        duration: SPIN_DURATION_MS,
        easing: Easing.linear,
        isInteraction: false,
        useNativeDriver: true,
      }),
    );
    spin.start();

    return () => spin.stop();
  }, [isSpinning, rotation]);

  const rotate = rotation.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });

  // A static three-quarter arc: the same shape `indeterminate` mode draws.
  // The wrapper is sized to the circle so it always spins in place, even if a
  // parent would otherwise stretch it wider.
  const spinner = (
    <Animated.View
      style={{ width: size, height: size, transform: [{ rotate }] }}
    >
      <Circle
        size={size}
        color={color}
        thickness={size * (4 / 36)}
        borderWidth={0}
        progress={0.75}
        animated={false}
        pointerEvents="none"
      />
    </Animated.View>
  );

  return (
    <MotiView
      testID="loader"
      animate={{ opacity: isVisible ? 1 : 0 }}
      onDidAnimate={(styleProp, finished, _value, { attemptedValue }) => {
        if (styleProp === 'opacity' && finished && attemptedValue === 0) {
          setIsSpinning(false);
        }
      }}
      pointerEvents={isVisible ? 'auto' : 'none'}
      aria-role="progressbar"
      aria-busy={isVisible}
      aria-live={isVisible ? 'polite' : 'off'}
      style={
        withOverlay
          ? {
              backgroundColor: overlayColor,
              ...overlayStyle,
              ...overlayStyleProp,
            }
          : undefined
      }
      {...props}
    >
      {spinner}
    </MotiView>
  );
}

const overlayStyle: ViewStyle = {
  ...StyleSheet.absoluteFill,
  alignItems: 'center',
  justifyContent: 'center',
  paddingBottom: 20,
};
