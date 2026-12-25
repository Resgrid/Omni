import type { CameraRef } from '@resgrid/maps';
import { type RefObject, useEffect, useRef } from 'react';

import type { CameraTarget } from '../lib/map-camera';

/**
 * Frames the map's home (`target`, null while something else drives the camera) when it changes: the department's centre
 * arriving, a moving focused pin. A change that comes while the map is blurred is framed on return, and coming back to an
 * unchanged home leaves the camera where it was.
 */
export const useHomeFrame = (cameraRef: RefObject<CameraRef | null>, homeKey: string, target: CameraTarget | null, isFocused: boolean): void => {
  const framedKey = useRef('');
  const latestTarget = useRef(target);
  const canFrame = isFocused && target !== null;

  useEffect(() => {
    latestTarget.current = target;
  });

  useEffect(() => {
    if (!canFrame || !latestTarget.current || framedKey.current === homeKey) return;
    framedKey.current = homeKey;
    cameraRef.current?.setCamera({ ...latestTarget.current, animationDuration: 600 });
  }, [canFrame, cameraRef, homeKey]);
};
