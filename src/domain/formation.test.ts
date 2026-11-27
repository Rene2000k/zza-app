import { describe, expect, it } from 'vitest';
import { cabEnd, firstClassSide, sectionRuns } from './formation';
import type { Coach } from './formation';

const coach = (extra: Partial<Coach> = {}): Coach => ({
  travelClass: 'second',
  lengthMetres: 26.4,
  features: [],
  ...extra,
});

const controlCar = coach({ features: ['controlCar'] });
const powerCar = coach({ travelClass: 'none', features: ['powerCar'] });
const locomotive = coach({ travelClass: 'none', features: ['locomotive'] });

const cabEnds = (...coaches: readonly Coach[]) =>
  coaches.map((_, position) => cabEnd(coaches, position));

describe('cabEnd', () => {
  it('turns a control car or power car at either end of the train outwards', () => {
    expect(cabEnds(controlCar, coach(), coach(), controlCar)).toEqual([
      'start',
      undefined,
      undefined,
      'end',
    ]);
    expect(cabEnds(powerCar, coach(), coach(), powerCar)).toEqual([
      'start',
      undefined,
      undefined,
      'end',
    ]);
  });

  it('turns the cabs at the coupling of a double unit towards each other', () => {
    expect(cabEnds(controlCar, coach(), controlCar, controlCar, coach(), controlCar)).toEqual([
      'start',
      undefined,
      'end',
      'start',
      undefined,
      'end',
    ]);
  });

  it('turns a power car and a control car at a coupling towards each other', () => {
    expect(cabEnds(powerCar, coach(), controlCar, powerCar, coach())).toEqual([
      'start',
      undefined,
      'end',
      'start',
      undefined,
    ]);
  });

  it('turns a control car next to a locomotive towards it, and gives the locomotive none', () => {
    expect(cabEnds(locomotive, controlCar, coach(), coach(), coach())).toEqual([
      undefined,
      'start',
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('turns a lone cab inside the train by the half of the train it stands in', () => {
    expect(cabEnds(controlCar, coach(), coach(), controlCar, coach())).toEqual([
      'start',
      undefined,
      undefined,
      'end',
      undefined,
    ]);
  });
});

describe('firstClassSide', () => {
  const first = coach({ travelClass: 'first' });
  const mixed = coach({ travelClass: 'mixed' });
  const firstAndDining = coach({ travelClass: 'first', features: ['dining'] });

  it('turns a part-first-class coach’s first class towards the adjoining first class', () => {
    const coaches = [first, mixed, coach(), mixed, firstAndDining, first, mixed, coach()];
    expect(coaches.map((_, position) => firstClassSide(coaches, position))).toEqual([
      undefined,
      'start',
      undefined,
      'end',
      'end',
      undefined,
      'start',
      undefined,
    ]);
  });

  it('states no side for a mixed coach without first class next to it', () => {
    expect(firstClassSide([coach(), mixed, coach()], 1)).toBeUndefined();
  });

  it('states no side where there is as much first class on both sides', () => {
    expect(firstClassSide([first, mixed, first], 1)).toBeUndefined();
  });
});

describe('sectionRuns', () => {
  it('groups consecutive coaches of the same Bahnsteigabschnitt', () => {
    const sections = ['B', 'B', 'C', 'D', 'D'];
    expect(sectionRuns(sections.map((section) => coach({ section })))).toEqual([
      { section: 'B', start: 0, count: 2 },
      { section: 'C', start: 2, count: 1 },
      { section: 'D', start: 3, count: 2 },
    ]);
  });

  it('keeps coaches without a Bahnsteigabschnitt as one run without one', () => {
    expect(sectionRuns([coach(), coach()])).toEqual([{ section: undefined, start: 0, count: 2 }]);
  });
});
