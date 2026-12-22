import { getDataApiContext, hasDataApiContext } from '@resgrid/data';
import { useDepartmentConfig } from '@resgrid/features/department-config';
import { MapProvider, useMapProviderContext } from '@resgrid/maps';
import { useColorScheme } from 'nativewind';
import React, { type ReactNode } from 'react';

/**
 * Uses the app's MapProvider when the shell mounts one; until then the board provides its own from the department
 * config, so its maps (the map widget, the call alert route) work either way (MapLibre via @resgrid/maps; styles and
 * routes come from the Resgrid server).
 */
export const DashboardMapProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const { hasProvider } = useMapProviderContext();
  const config = useDepartmentConfig();
  const scheme = useColorScheme().colorScheme === 'dark' ? 'dark' : 'light';

  if (hasProvider) return <>{children}</>;

  return (
    <MapProvider config={config} colorScheme={scheme} apiContext={hasDataApiContext() ? getDataApiContext() : null}>
      {children}
    </MapProvider>
  );
};
