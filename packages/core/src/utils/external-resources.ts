/**
 * External resources: units, people, groups and pins another organization owns (a neighbouring service, a national
 * emergency centre), kept in the department so run cards can propose them. Core stamps `IsExternal` on them from their
 * group (or a group above it); it never leaves them out, so each overview decides whether to show them. A row without the
 * flag (an older server, no group) is the department's own.
 */
export interface ExternalFlag {
  IsExternal?: boolean | null;
}

export const isExternal = (row: ExternalFlag): boolean => row.IsExternal === true;

/** Whether any row is external: the "show external" switches only appear for departments that have some. */
export const hasExternal = (rows: readonly ExternalFlag[]): boolean => rows.some(isExternal);

/** The rows an overview shows: all of them, or the department's own. The same array comes back when nothing is hidden. */
export const ownUnlessShown = <T extends ExternalFlag>(rows: readonly T[], showExternal: boolean): readonly T[] => (showExternal || !hasExternal(rows) ? rows : rows.filter((row) => !isExternal(row)));
