import type { BoardEntry } from '@/domain/boardEntry';
import type { StationDetails } from '@/domain/station';

/**
 * Scenarios for development and for the design playground.
 *
 * Times are relative to a reference instant so a fixture stays usable whatever the
 * clock says. Each scenario exists to make one hard case visible: a train that ends
 * here, a platform change, a cancellation, a name too long for the field.
 */

export const mockStations: StationDetails[] = [
  {
    evaNumber: '8000105',
    name: 'Frankfurt(Main)Hbf',
    ds100: 'FF',
    platforms: [
      '1',
      '1a',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '13',
      '14',
      '15',
      '16',
      '17',
      '18',
      '19',
      '20',
      '21',
      '22',
      '23',
      '24',
    ],
  },
  {
    evaNumber: '8000207',
    name: 'Köln Hbf',
    ds100: 'KK',
    platforms: ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'],
  },
  { evaNumber: '8000760', name: 'Bad Vilbel', ds100: 'FVL', platforms: ['1', '2', '3'] },
];

const minutes = (n: number) => n * 60_000;

/**
 * Builds the standard scenario set for one reference instant.
 *
 * Deliberately not random: the same input always produces the same board, so a
 * screenshot comparison in a later phase means something.
 */
export const mockEntries = (reference: Date): BoardEntry[] => {
  const at = (offsetMinutes: number, delayMinutes = 0) => {
    const planned = new Date(reference.getTime() + minutes(offsetMinutes));
    return { planned, expected: new Date(planned.getTime() + minutes(delayMinutes)) };
  };

  return [
    {
      kind: 'departure',
      id: 'mock-ice-571',
      train: { category: 'ICE', number: '571', operator: '80' },
      platform: { planned: '9', actual: '9', changed: false },
      time: at(4),
      status: 'onTime',
      messages: [],
      destination: { evaNumber: '8000096', name: 'Stuttgart Hbf' },
      via: [
        { evaNumber: '8000150', name: 'Frankfurt(M) Flughafen Fernbf' },
        { evaNumber: '8000244', name: 'Mannheim Hbf' },
      ],
      routeChanges: [],
      origin: { evaNumber: '8002549', name: 'Hamburg-Altona' },
    },
    {
      // Delay with a resolved cause: material for the scrolling line.
      kind: 'departure',
      id: 'mock-re-4168',
      train: { category: 'RE', number: '4168', line: 'RE60', operator: '80' },
      platform: { planned: '12', actual: '12', changed: false },
      time: at(9, 12),
      status: 'delayed',
      messages: [
        {
          kind: 'delayCause',
          code: '43',
          text: 'Verspätung eines vorausfahrenden Zuges',
          priority: 2,
        },
      ],
      destination: { evaNumber: '8000236', name: 'Frankfurt(Main)Hbf tief' },
      via: [{ evaNumber: '8000244', name: 'Mannheim Hbf' }],
      routeChanges: [],
    },
    {
      // Platform change: the display has to mark it, and a platform filter must react.
      kind: 'departure',
      id: 'mock-ic-2310',
      train: { category: 'IC', number: '2310', operator: '80' },
      platform: { planned: '7', actual: '9', changed: true },
      time: at(14, 5),
      status: 'delayed',
      messages: [{ kind: 'info', code: '900', text: 'Gleiswechsel' }],
      destination: { evaNumber: '8000152', name: 'Hannover Hbf' },
      via: [
        { evaNumber: '8000149', name: 'Fulda' },
        { evaNumber: '8000191', name: 'Kassel-Wilhelmshöhe' },
      ],
      routeChanges: [],
    },
    {
      // Left platform 9 for platform 4 (ADR-0006): the platform-9 board must still show
      // it, marked as changed, not drop it as if it never existed. The view model moves it
      // to the top of the following trains, ahead of the earlier trains that stay on 9.
      kind: 'departure',
      id: 'mock-re-4271',
      train: { category: 'RE', number: '4271', line: 'RE59', operator: '80' },
      platform: { planned: '9', actual: '4', changed: true },
      time: at(19, 3),
      status: 'delayed',
      messages: [{ kind: 'info', code: '900', text: 'Gleiswechsel' }],
      destination: { evaNumber: '8000068', name: 'Gießen' },
      via: [{ evaNumber: '8000760', name: 'Bad Vilbel' }],
      routeChanges: [],
    },
    {
      // Ends here (ADR-0003): origin instead of destination, no via stops.
      kind: 'terminatingArrival',
      id: 'mock-rb-15645',
      train: { category: 'RB', number: '15645', line: 'RB61', operator: '80' },
      platform: { planned: '9', actual: '9', changed: false },
      time: at(17, 2),
      status: 'delayed',
      messages: [],
      origin: { evaNumber: '8000770', name: 'Dieburg' },
    },
    {
      // Cancelled: still listed, marked as not running, and moved to the top of the following
      // trains by the view model like a train that changed away.
      kind: 'departure',
      id: 'mock-rb-15702',
      train: { category: 'RB', number: '15702', line: 'RB58', operator: '80' },
      platform: { planned: '9', actual: '9', changed: false },
      time: at(22),
      status: 'cancelled',
      messages: [{ kind: 'cancellation', code: '80', text: 'Zug fällt aus' }],
      destination: { evaNumber: '8000031', name: 'Bamberg' },
      via: [],
      routeChanges: [],
    },
    {
      // Coupled trains that are split ahead (ADR-0014), after HLB 15012/15112 on 2026-09-25:
      // two numbers leave as one and part in Gießen. The display shows both parts.
      kind: 'departure',
      id: 'mock-hlb-15012',
      train: { category: 'HLB', number: '15012', line: 'RE99', operator: 'K4RE' },
      platform: { planned: '15', actual: '15', changed: false },
      time: at(6),
      status: 'onTime',
      messages: [],
      destination: { evaNumber: '8000193', name: 'Kassel Hbf' },
      via: [{ name: 'Friedberg(Hess)' }, { name: 'Gießen' }, { name: 'Marburg(Lahn)' }],
      routeChanges: [],
      coupledWith: ['mock-hlb-15112'],
    },
    {
      kind: 'departure',
      id: 'mock-hlb-15112',
      train: { category: 'HLB', number: '15112', line: 'RE99', operator: 'K4RE' },
      platform: { planned: '15', actual: '15', changed: false },
      time: at(6),
      status: 'onTime',
      messages: [],
      destination: { evaNumber: '8000046', name: 'Siegen Hbf' },
      via: [{ name: 'Friedberg(Hess)' }, { name: 'Gießen' }, { name: 'Wetzlar' }],
      routeChanges: [],
      coupledWith: ['mock-hlb-15012'],
    },
    {
      // Coupled trains that stay together to the end: one train as far as this platform is
      // concerned, so ICE 847 is not listed beside ICE 857.
      kind: 'departure',
      id: 'mock-ice-857',
      train: { category: 'ICE', number: '857', operator: '80' },
      platform: { planned: '15', actual: '15', changed: false },
      time: at(24),
      status: 'onTime',
      messages: [],
      destination: { evaNumber: '8011160', name: 'Berlin Südkreuz' },
      via: [{ name: 'Wolfsburg Hbf' }, { name: 'Berlin Hbf' }],
      routeChanges: [],
      coupledWith: ['mock-ice-847'],
    },
    {
      kind: 'departure',
      id: 'mock-ice-847',
      train: { category: 'ICE', number: '847', operator: '80' },
      platform: { planned: '15', actual: '15', changed: false },
      time: at(24),
      status: 'onTime',
      messages: [],
      destination: { evaNumber: '8011160', name: 'Berlin Südkreuz' },
      via: [{ name: 'Wolfsburg Hbf' }, { name: 'Berlin Hbf' }],
      routeChanges: [],
      coupledWith: ['mock-ice-857'],
    },
    {
      // Long name plus an unresolved cause code: tests truncation and the rule that an
      // unknown code renders as nothing rather than as a number.
      kind: 'departure',
      id: 'mock-ice-1006',
      train: { category: 'ICE', number: '1006', operator: '80' },
      platform: { planned: '9', actual: '9', changed: false },
      time: at(28, 3),
      status: 'delayed',
      messages: [{ kind: 'delayCause', code: '9999', priority: 3 }],
      destination: { evaNumber: '8010085', name: 'Berlin Gesundbrunnen' },
      via: [
        { evaNumber: '8000191', name: 'Kassel-Wilhelmshöhe' },
        { evaNumber: '8000036', name: 'Braunschweig Hbf' },
        { evaNumber: '8010224', name: 'Berlin Südkreuz' },
      ],
      routeChanges: [],
    },
  ];
};
