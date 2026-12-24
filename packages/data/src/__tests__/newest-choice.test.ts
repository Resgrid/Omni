import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import * as api from '@resgrid/api';
import { defaultResetRegistry } from '@resgrid/offline';

import { useAvailabilityStore } from '../availability/availability-store';
import { useArchivedCallsStore } from '../call-queues/archived-calls-store';
import { useCommandStore } from '../incident-command/command-store';
import { useOperationsStore } from '../operations/operations-store';
import { useRecordDeploymentsStore } from '../records/record-deployments-store';
import { useRecordsStore } from '../records/records-store';
import { useRotationsStore } from '../rotations/rotations-store';
import { useShiftCoverageStore } from '../shift-coverage/shift-coverage-store';
import { useVacanciesStore } from '../vacancies/vacancies-store';
import { useWeatherAlertsStore } from '../weather-alerts/weather-alerts-store';
import { createDataTestRuntime, ok } from './helpers';

jest.mock('@resgrid/api', () => ({
  ...jest.requireActual('@resgrid/api'),
  request: jest.fn(),
  getCommandList: jest.fn(),
  getCoverageLookAhead: jest.fn(),
  acknowledgeFieldRecordAssignment: jest.fn(),
  getDeployments: jest.fn(),
  getRecordDeploymentReconciliation: jest.fn(),
  getReliefDays: jest.fn(),
  getTeamAvailability: jest.fn(),
  getVacancies: jest.fn(),
  getWeatherAlertHistory: jest.fn(),
  getWeatherAlertsNearLocation: jest.fn(),
}));

/** One row named after the choice it answers, with every id field the stores look at. */
const rowsFor = (choice: string) => [{ CallId: choice, IncidentCommandId: choice, WeatherAlertId: choice }];

type Reply = ReturnType<typeof ok<ReturnType<typeof rowsFor>>>;

/** Answers a read only when told to, so two of them can be out at once and land in the wrong order. */
const heldReads = (endpoint: jest.Mock): ((index: number, choice: string) => void) => {
  const answers: ((reply: Reply) => void)[] = [];

  endpoint.mockReset().mockImplementation(() => new Promise<Reply>((resolve) => answers.push(resolve)));

  return (index, choice) => answers[index]?.(ok(rowsFor(choice)));
};

interface Case {
  name: string;
  endpoint: (...args: never[]) => Promise<object>;
  first: () => Promise<object | null | void>;
  second: () => Promise<object | null | void>;
  /** What the store shows for the slice. */
  shown: () => object | null;
}

const week = { from: '2026-12-07', to: '2026-12-13' };
const nextWeek = { from: '2026-12-14', to: '2026-12-20' };

const CASES: Case[] = [
  {
    name: 'archived calls of another year',
    endpoint: api.request,
    first: () => useArchivedCallsStore.getState().selectYear('2026'),
    second: () => useArchivedCallsStore.getState().selectYear('2025'),
    shown: () => useArchivedCallsStore.getState().archivedCalls,
  },
  {
    name: 'incidents with the closed ones',
    endpoint: api.getCommandList,
    first: () => useCommandStore.getState().fetchIncidents(false),
    second: () => useCommandStore.getState().fetchIncidents(true),
    shown: () => useCommandStore.getState().summaries,
  },
  {
    name: 'vacancies of another status',
    endpoint: api.getVacancies,
    first: () => useVacanciesStore.getState().fetchVacancies({ status: 1 }),
    second: () => useVacanciesStore.getState().fetchVacancies({ status: null }),
    shown: () => useVacanciesStore.getState().vacancies,
  },
  {
    name: 'team availability of another week',
    endpoint: api.getTeamAvailability,
    first: () => useAvailabilityStore.getState().fetchTeam(week),
    second: () => useAvailabilityStore.getState().fetchTeam(nextWeek),
    shown: () => useAvailabilityStore.getState().teamDays,
  },
  {
    name: 'relief days of another range',
    endpoint: api.getReliefDays,
    first: () => useRotationsStore.getState().fetchReliefDays(week),
    second: () => useRotationsStore.getState().fetchReliefDays(nextWeek),
    shown: () => useRotationsStore.getState().reliefDays,
  },
  {
    name: 'coverage of another length',
    endpoint: api.getCoverageLookAhead,
    first: () => useShiftCoverageStore.getState().fetchLookAhead(14),
    second: () => useShiftCoverageStore.getState().fetchLookAhead(31),
    shown: () => useShiftCoverageStore.getState().lookAhead,
  },
  {
    name: 'weather alerts near another place',
    endpoint: api.getWeatherAlertsNearLocation,
    first: () => useWeatherAlertsStore.getState().fetchNearbyAlerts(39.1, -119.7),
    second: () => useWeatherAlertsStore.getState().fetchNearbyAlerts(40.2, -120.1),
    shown: () => useWeatherAlertsStore.getState().nearbyAlerts,
  },
  {
    name: 'weather history of other dates',
    endpoint: api.getWeatherAlertHistory,
    first: () => useWeatherAlertsStore.getState().fetchHistory(week.from, week.to),
    second: () => useWeatherAlertsStore.getState().fetchHistory(nextWeek.from, nextWeek.to),
    shown: () => useWeatherAlertsStore.getState().history,
  },
  {
    name: 'open deployments, then all of them',
    endpoint: api.getDeployments,
    first: () => useOperationsStore.getState().loadDeployments(false),
    second: () => useOperationsStore.getState().loadDeployments(true),
    shown: () => useOperationsStore.getState().deployments,
  },
  {
    name: 'the open items of another connector',
    endpoint: api.getRecordDeploymentReconciliation,
    first: () => useRecordDeploymentsStore.getState().fetchReconciliation('c1'),
    second: () => useRecordDeploymentsStore.getState().fetchReconciliation('c2'),
    shown: () => useRecordDeploymentsStore.getState().reconciliation,
  },
];

const STORES = ['archived-calls', 'incident-command', 'vacancies', 'availability', 'rotations', 'shift-coverage', 'weather-alerts', 'operations', 'record-deployments', 'records'];

beforeEach(async () => {
  await createDataTestRuntime({ variant: 'dispatch' });

  for (const name of STORES) await defaultResetRegistry.getStoreResets().get(`data.${name}`)?.('logout');
});

describe('a new choice made while the last one is loading', () => {
  it.each(CASES)('is asked for, and the earlier answer never lands over it: $name', async ({ endpoint, first, second, shown }) => {
    const reply = heldReads(jest.mocked(endpoint));
    const earlier = first();
    const later = second();

    expect(endpoint).toHaveBeenCalledTimes(2);
    reply(1, 'second');
    await later;
    reply(0, 'first');
    await earlier;

    expect(shown()).toEqual(rowsFor('second'));
  });
});

describe('two assignments acknowledged one after the other', () => {
  it('are both sent, and both answers are kept', async () => {
    const reply = heldReads(jest.mocked(api.acknowledgeFieldRecordAssignment));
    const first = useRecordsStore.getState().acknowledgeAssignment('a1', 1);
    const second = useRecordsStore.getState().acknowledgeAssignment('a2', 1);

    expect(jest.mocked(api.acknowledgeFieldRecordAssignment).mock.calls.map(([, input]) => input.AssignmentId)).toEqual(['a1', 'a2']);
    reply(0, 'a1');
    reply(1, 'a2');
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
  });
});

/**
 * Slice reads that take parameters but have no `flightKey`, as `<file>: <method>`. Reads of one slice share the request
 * that is out, so without a key a second choice gets the first one's answer. An entry needs its reason; do not add one for a
 * read whose parameter a member can change while it loads.
 */
const WITHOUT_FLIGHT_KEY = {
  'badge-counts/badge-counts-store.ts: fetchBadgeCounts': 'the parameters come from the session, not from a choice',
  'calendar/calendar-store.ts: fetchTodaysItems': 'the range is always today',
  'calendar/calendar-store.ts: fetchUpcomingItems': 'the range is always the coming days',
  'chat/chat-store.ts: fetchChannels': 'the parameter is the signed-in unit, not a choice on the screen',
  'dispatcher-desk/dispatcher-desk-store.ts: fetchCoverage': 'every caller asks for the default query',
  'mapping/custom-maps-store.ts: fetchCustomMaps': 'every caller asks for all types',
  'recurring-calls/recurring-calls-store.ts: fetchOptions': 'the parameter only forces the read',
  'routes/routes-store.ts: fetchRoutePlans': 'no screen calls it',
  'routes/routes-store.ts: fetchActiveRoute': 'the parameter is the active unit, not a choice on the screen',
  'shifts/shifts-store.ts: fetchMyShifts': 'every caller asks for the default range',
  'shifts/shifts-store.ts: fetchSignupDays': 'the parameter is today',
};

const DATA_SRC = join(__dirname, '..');

const storeFiles = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);

    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : storeFiles(path);

    return entry.name.endsWith('-store.ts') ? [path] : [];
  });

/** The text of the call whose opening bracket ends at `from`. */
const callText = (source: string, from: number): string => {
  let depth = 1;
  let end = from;

  while (depth > 0 && end < source.length) {
    if (source[end] === '(') depth += 1;
    else if (source[end] === ')') depth -= 1;
    end += 1;
  }

  return source.slice(from, end);
};

const METHOD = /\n {4,8}(\w+): (?:async )?\(([^)]*)\)[^=\n]*=>/g;

/** Methods with parameters (other than the fetch options) that run a slice read without a flight key. */
const readsWithoutFlightKey = (path: string): string[] => {
  const source = readFileSync(path, 'utf8');

  const found = [...source.matchAll(/runner\.run(?:<[^(]*>)?\(/g)].flatMap((match) => {
    if (callText(source, match.index + match[0].length).includes('flightKey')) return [];
    const [, name, parameters] = [...source.slice(0, match.index).matchAll(METHOD)].at(-1) ?? [];

    return name && parameters?.trim() && parameters.trim() !== 'options' ? [`${relative(DATA_SRC, path).split(sep).join('/')}: ${name}`] : [];
  });

  return [...new Set(found)];
};

describe('slice reads that take parameters', () => {
  it('name their request by those parameters (flightKey), except the listed ones', () => {
    expect(storeFiles(DATA_SRC).flatMap(readsWithoutFlightKey).sort()).toEqual(Object.keys(WITHOUT_FLIGHT_KEY).sort());
  });
});
