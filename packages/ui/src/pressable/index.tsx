'use client';

import { createPressable } from '@gluestack-ui/core/pressable/creator';
import type { VariantProps } from '@gluestack-ui/utils/nativewind-utils';
import { tva, withStyleContext } from '@gluestack-ui/utils/nativewind-utils';
import React from 'react';
import { Pressable as RNPressable } from 'react-native';

import { type AriaPressedProps, ariaStateProps } from '../utils/aria-state';

const UIPressable = createPressable({
  Root: withStyleContext(RNPressable),
});

const pressableStyle = tva({
  base: 'data-[focus-visible=true]:outline-none data-[focus-visible=true]:ring-indicator-info data-[focus-visible=true]:ring-2 data-[disabled=true]:opacity-40',
});

/** Press feedback, for a pressable that does something: one without an action, or a disabled one, never reacts to a touch. */
const PRESSED_CLASS = 'data-[active=true]:opacity-70';

type IPressableProps = Omit<React.ComponentProps<typeof UIPressable>, 'context'> & VariantProps<typeof pressableStyle> & AriaPressedProps;

/** Passes `accessibilityState` on as the aria props React Native Web reads (`ariaStateProps`). */
const Pressable = React.forwardRef<React.ComponentRef<typeof UIPressable>, IPressableProps>(function Pressable({ className, ...props }, ref) {
  const isInteractive = props.disabled !== true && (Boolean(props.onPress) || Boolean(props.onLongPress));

  return (
    <UIPressable
      {...props}
      {...ariaStateProps(props)}
      ref={ref}
      className={pressableStyle({
        // The caller's classes come last, so a pressable can choose its own feedback (`data-[active=true]:opacity-100`).
        class: isInteractive ? `${PRESSED_CLASS} ${className ?? ''}` : className,
      })}
    />
  );
});

Pressable.displayName = 'Pressable';

export { Pressable };
