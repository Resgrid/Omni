import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector, type LegacyPanGesture } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, type SharedValue, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { Center } from './center';
import { useTranslation } from './utils/i18n';
import { VStack } from './vstack';

/** Dragged this far down, or a quarter of the sheet if that is less, the sheet closes when the finger lifts. */
export const SHEET_DISMISS_DISTANCE = 120;

/** A flick down this fast (points a second) closes it from any distance. */
export const SHEET_DISMISS_VELOCITY = 800;

/** How long the caller has to close the sheet after a drag asked for it; still open then, the sheet goes back up. */
export const SHEET_SNAP_BACK_DELAY_MS = 120;

/** The web still sends a click when a mouse lifts after a drag; within this long of one it is not a press of the handle. */
const PRESS_AFTER_DRAG_MS = 300;

/** The handle's own row is 20 tall: the finger may land this far above it or below, on the top of the content's padding. */
const HANDLE_HIT_SLOP = { top: 12, bottom: 12 };

const SNAP_BACK = { duration: 300, dampingRatio: 1, reduceMotion: ReduceMotion.System } as const;

/** Whether letting go here closes the sheet: far enough down, or a downward flick; a finger moving back up keeps it. */
export const shouldDismissSheet = (translationY: number, velocityY: number, sheetHeight: number): boolean => {
  'worklet';

  if (translationY <= 0 || velocityY < 0) return false;

  return velocityY >= SHEET_DISMISS_VELOCITY || translationY >= Math.min(SHEET_DISMISS_DISTANCE, sheetHeight / 4);
};

export interface SheetDrag {
  gesture: LegacyPanGesture;
  offset: SharedValue<number>;
  /** A press of the handle (a screen reader, a keyboard, a tap), not the end of a drag. */
  onHandlePress: () => void;
}

/**
 * Drag a sheet down by its handle to close it. The sheet follows the finger on the UI thread, then asks `onClose`, which
 * decides: a sheet that must stay (a save in progress, a no-op `onClose`) springs back, as does one let go too early.
 * Only the handle drags, so a scrolling sheet's content keeps its own gestures.
 */
export const useSheetDrag = ({ isOpen, onClose, sheetHeight }: { isOpen: boolean; onClose: () => void; sheetHeight: number }): SheetDrag => {
  const offset = useSharedValue(0);
  const lastDragAt = useRef(0);
  // Callers pass a new `onClose` on most renders; read from here, a render mid-drag does not rebuild the gesture.
  const onCloseRef = useRef(onClose);

  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const snapBackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelSnapBack = useCallback(() => {
    if (snapBackTimer.current) clearTimeout(snapBackTimer.current);

    snapBackTimer.current = null;
  }, []);

  // A close the caller accepted: the sheet slides out from where the finger left it. It opens from the bottom again.
  useEffect(() => {
    if (isOpen) offset.set(0);

    return cancelSnapBack;
  }, [cancelSnapBack, isOpen, offset]);

  const requestClose = useCallback(() => {
    cancelSnapBack();
    snapBackTimer.current = setTimeout(() => offset.set(withSpring(0, SNAP_BACK)), SHEET_SNAP_BACK_DELAY_MS);
    onCloseRef.current();
  }, [cancelSnapBack, offset]);

  const markDragged = useCallback(() => {
    lastDragAt.current = Date.now();
  }, []);

  const onHandlePress = useCallback(() => {
    if (Date.now() - lastDragAt.current >= PRESS_AFTER_DRAG_MS) onCloseRef.current();
  }, []);

  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .hitSlop(HANDLE_HIT_SLOP)
        .activeOffsetY([-8, 8])
        .onUpdate((event) => {
          offset.set(Math.max(0, event.translationY));
        })
        .onEnd((event, success) => {
          scheduleOnRN(markDragged);

          if (success && shouldDismissSheet(event.translationY, event.velocityY, sheetHeight)) {
            scheduleOnRN(requestClose);

            return;
          }

          offset.set(withSpring(0, SNAP_BACK));
        }),
    [markDragged, offset, requestClose, sheetHeight]
  );

  return { gesture, offset, onHandlePress };
};

/** Moves the sheet by the drag, outside the sheet's own open and close animation. */
export const SheetDragLayer: React.FC<{ offset: SharedValue<number>; style: ViewStyle; children: React.ReactNode }> = ({ offset, style, children }) => {
  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));

  return (
    <Animated.View style={[style, dragStyle]} pointerEvents="box-none">
      {children}
    </Animated.View>
  );
};

/**
 * The bar at the top of a sheet: dragged down it closes the sheet, and for a screen reader or a keyboard, which cannot
 * drag, it is the sheet's Close button.
 */
export const SheetHandle: React.FC<{ gesture: LegacyPanGesture; onPress?: () => void; testID?: string }> = ({ gesture, onPress, testID }) => {
  const { t } = useTranslation();

  return (
    <GestureDetector gesture={gesture}>
      <Pressable style={styles.handle} hitSlop={HANDLE_HIT_SLOP} onPress={onPress} accessibilityRole="button" accessibilityLabel={t('common.close', { defaultValue: 'Close' })} testID={testID}>
        <VStack className="w-full items-center py-2">
          <Center className="h-1 w-16 rounded-full bg-gray-400" />
        </VStack>
      </Pressable>
    </GestureDetector>
  );
};

const styles = StyleSheet.create({
  handle: { width: '100%' },
});
