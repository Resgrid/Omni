import type { TextareaInput } from '@resgrid/ui';
import type React from 'react';
import { useCallback, useLayoutEffect, useRef } from 'react';

type TextareaInputRef = React.ComponentRef<typeof TextareaInput>;

/** The parts of a DOM node the measuring uses (an `HTMLElement` has them all). */
export interface TextHeightNode {
  readonly scrollHeight: number;
  readonly offsetHeight: number;
  readonly style: { height: string };
  readonly parentElement: TextHeightNode | null;
}

/**
 * Gives a <textarea> the height of its text. A field never reports less than its own height, so it is measured collapsed:
 * otherwise it grows with new lines and stays tall when they are deleted. Its frame keeps its height meanwhile, or the
 * conversation above would lay out taller for a moment and lose its place at the newest message.
 */
export function fitTextHeight(node: TextHeightNode): void {
  const frame = node.parentElement;

  if (frame) frame.style.height = `${frame.offsetHeight}px`;
  node.style.height = '0px';
  node.style.height = `${node.scrollHeight}px`;

  if (frame) frame.style.height = '';
}

/** Web and Electron: a <textarea> has a set height, so it follows the text here, before the browser paints. Pass the result as the field's `ref`. */
export function useTextHeight(text: string): React.RefCallback<TextareaInputRef> {
  const nodeRef = useRef<TextareaInputRef | null>(null);

  useLayoutEffect(() => {
    // react-native-web hands out the <textarea> itself as a TextInput's ref.
    if (nodeRef.current instanceof HTMLElement) fitTextHeight(nodeRef.current);
  }, [text]);

  return useCallback((node: TextareaInputRef | null) => {
    nodeRef.current = node;
  }, []);
}
