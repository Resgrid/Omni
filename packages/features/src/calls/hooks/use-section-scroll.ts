import type { KeyboardAwareScrollViewRef } from '@resgrid/ui';
import { useCallback, useRef } from 'react';
import type { LayoutChangeEvent } from 'react-native';

/** Room left above a section scrolled to, so its card's edge shows. */
const ABOVE_SECTION = 8;

/** Scrolls a long form to one of its sections, each a direct child of the scrolled content named by its test id. */
export function useSectionScroll() {
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const tops = useRef(new Map<string, number>());

  const trackSection = useCallback((section: string, event: LayoutChangeEvent) => {
    tops.current.set(section, event.nativeEvent.layout.y);
  }, []);

  const scrollToSection = useCallback((section: string | null) => {
    const top = section === null ? undefined : tops.current.get(section);

    if (top !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, top - ABOVE_SECTION), animated: true });
  }, []);

  return { scrollRef, trackSection, scrollToSection };
}
