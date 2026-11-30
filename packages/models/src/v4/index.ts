// Core v4 models by domain. Import a domain barrel (`@resgrid/models/v4/calls`) or a file directly to keep bundles small.
export * from './aiDestinations';

// Enhanced AI destination advice (AiDestinations, M0323) sits above; the domains stay alphabetical across this break.
export * from './auth';
export * from './autofills';
export * from './awaitingResources';
export * from './baseV4Request';
export * from './calendar';
export * from './callFiles';
export * from './callNotes';
export * from './callPriorities';
export * from './callProtocols';
export * from './calls';
export * from './callTypes';
export * from './callVideoFeeds';
export * from './certifications';
export * from './chat';
export * from './checkIn';
export * from './checkInTimers';
export * from './checklists';
export * from './common';
export * from './communicationTests';
export * from './configs';
export * from './contactFiles';
export * from './contacts';
export * from './costRecovery';

// Menu and tab badge counts (Counts/GetBadgeCounts); the domains stay alphabetical across this break.
export * from './counts';
export * from './customStatuses';
export * from './dataProtection';
export * from './deployments';
export * from './destinations';
export * from './device';
export * from './dispatch';

// The dispatcher desk (Core M0324); the domains stay alphabetical across this break.
export * from './dispatcherDesk';
export * from './featureToggles';

// Fire watches and impairments (Industrial ERT G3); the domains stay alphabetical across this break.
export * from './fireProtection';
export * from './forms';
export * from './geocoding';
export * from './groups';
export * from './health';
export * from './inbox';
export * from './incidentCommand';

// Enhanced AI intake screening and spam dismissal (Core M0326); the domains stay alphabetical across this break.
export * from './intakeScreening';
export * from './inventory';

// Scan labels (Industrial ERT G5 M3); the domains stay alphabetical across this break.
export * from './labels';
export * from './mapping';
export * from './messages';
export * from './notes';
export * from './operations';
export * from './passkeys';
export * from './personnel';
export * from './personnelLocation';
export * from './personnelStaffing';
export * from './personnelStatuses';

// The protocol library: versions, acknowledgments and call step-through (protocols plan P1–P3); the domains stay alphabetical across this break.
export * from './protocolLibrary';
export * from './records';

// Recurring call schedules, their calendar and alerts (Core M0319/M0320); the domains stay alphabetical across this break.
export * from './recurringCalls';

// Workforce Pro supervisor review (shifts plan §11.5, SM11); the domains stay alphabetical across this break.
export * from './reviews';
export * from './roles';
export * from './routes';
export * from './routing';
export * from './runcards';
export * from './security';

// Workforce Pro shift logs and handover (shifts plan §11.6, SM12); the domains stay alphabetical across this break.
export * from './shiftLogs';
export * from './shifts';
export * from './sso';
export * from './statuses';

// Workforce Pro Tasks (shifts plan §11.4, SM10a); the domains stay alphabetical across this break.
export * from './tasks';
export * from './templates';

// Baseline training and the LMS learner (protocols-training-knowledge plan); the domains stay alphabetical across this break.
export * from './training';
export * from './unitLocation';
export * from './unitRoles';
export * from './units';
export * from './unitStatus';
export * from './unitStatusAlerts';
export * from './userDefinedFields';
export * from './voice';
export * from './weatherAlerts';
export * from './workforce';
export * from './workOrders';
