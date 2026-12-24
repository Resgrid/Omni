/** Asks before a page with unsaved work is left; `leave` is the held navigation, to run once the user agrees. */
export type AskToLeave = (leave: () => void) => void;

let current: AskToLeave | null = null;

/** Set by the page on screen while it holds unsaved work (`useLeaveGuard`). Returns its removal. */
export const setLeaveGuard = (ask: AskToLeave): (() => void) => {
  current = ask;

  return () => {
    if (current === ask) current = null;
  };
};

/** Runs a navigation away from the page on screen, or has that page ask first. */
export const leaveThrough = (leave: () => void): void => {
  if (current) current(leave);
  else leave();
};
