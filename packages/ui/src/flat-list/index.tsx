'use client';

import { FlashList, type FlashListProps, type FlashListRef } from '@shopify/flash-list';
import React from 'react';

import { KeyboardAwareScrollView, type KeyboardAwareScrollViewProps, type KeyboardAwareScrollViewRef } from '../keyboard-avoiding-view';

export type { FlashListRef };

// FlashList v2 turns maintainVisibleContentPosition on by default, which keeps the first visible row anchored when data
// changes: on a searched or filtered list, clearing the filter leaves the rows that come back scrolled out of view above it.
// Off unless a screen asks for it (chat passes its own config), matching React Native's FlatList.
const MAINTAIN_POSITION_OFF = { disabled: true };

/** Scrolls the list with the keyboard-aware view. A function component: FlashList renders it, React Native's list calls it. */
const renderKeyboardAwareScroll = (props: KeyboardAwareScrollViewProps & { ref?: React.Ref<KeyboardAwareScrollViewRef> }) => <KeyboardAwareScrollView {...props} />;

const KEYBOARD_AWARE = { renderScrollComponent: renderKeyboardAwareScroll };

type FlatListProps<T> = FlashListProps<T> & {
  ref?: React.Ref<FlashListRef<T>>;
  /** For a list searched from a text field (a picker): the last rows can be scrolled above the keyboard. Not in a `CustomBottomSheet`. */
  avoidsKeyboard?: boolean;
};

export function FlatList<T>({ maintainVisibleContentPosition = MAINTAIN_POSITION_OFF, avoidsKeyboard = false, ...props }: FlatListProps<T>) {
  return <FlashList<T> {...props} {...(avoidsKeyboard ? KEYBOARD_AWARE : null)} maintainVisibleContentPosition={maintainVisibleContentPosition} />;
}
