import type { TextareaInput } from '@resgrid/ui';
import type React from 'react';

/** Native: a multi-line field already takes the height of its text. Web and Electron measure it (`use-text-height.web.ts`). */
export function useTextHeight(_text: string): React.RefCallback<React.ComponentRef<typeof TextareaInput>> | undefined {
  return undefined;
}
