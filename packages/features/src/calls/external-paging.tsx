import React, { createContext, useContext } from 'react';

const ExternalPagingContext = createContext(true);

/**
 * Whether the department pages external units and people about calls (config `PageExternalResources`). The app shell
 * provides it once; true without it, as on servers that predate the setting, which page everyone.
 */
export function ExternalPagingProvider({ pagesExternal, children }: { pagesExternal: boolean; children?: React.ReactNode }) {
  return <ExternalPagingContext.Provider value={pagesExternal}>{children}</ExternalPagingContext.Provider>;
}

export const usePagesExternal = (): boolean => useContext(ExternalPagingContext);
