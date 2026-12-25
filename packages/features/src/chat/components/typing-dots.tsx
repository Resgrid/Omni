import { HStack, useReduceMotion, useThemeColors } from '@resgrid/ui';
import React, { useEffect, useRef } from 'react';
import { Animated, Platform, StyleSheet } from 'react-native';

export interface TypingDotsProps {
  color?: string;
}

const USE_NATIVE_DRIVER = Platform.OS !== 'web';

/** Three softly pulsing dots for "someone is typing" / "the assistant is thinking" rows (Responder). */
export const TypingDots: React.FC<TypingDotsProps> = ({ color }) => {
  const colors = useThemeColors();
  // Reduced motion: three still dots (the row beside them says what is happening).
  const isStill = useReduceMotion();
  const dots = useRef([new Animated.Value(0.3), new Animated.Value(0.3), new Animated.Value(0.3)]).current;

  useEffect(() => {
    if (isStill) {
      dots.forEach((dot) => dot.setValue(1));

      return undefined;
    }

    const animations = dots.map((dot, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(index * 150),
          Animated.timing(dot, { toValue: 1, duration: 400, useNativeDriver: USE_NATIVE_DRIVER }),
          Animated.timing(dot, { toValue: 0.3, duration: 400, useNativeDriver: USE_NATIVE_DRIVER }),
        ])
      )
    );

    animations.forEach((animation) => animation.start());

    return () => animations.forEach((animation) => animation.stop());
  }, [dots, isStill]);

  const dotStyle = StyleSheet.flatten([styles.dot, { backgroundColor: color ?? colors.token('typography-500') }]);

  return (
    <HStack space="xs" className="items-center">
      {dots.map((dot, index) => (
        <Animated.View key={index} style={{ ...dotStyle, opacity: dot }} />
      ))}
    </HStack>
  );
};

const styles = StyleSheet.create({
  dot: { width: 6, height: 6, borderRadius: 3 },
});
