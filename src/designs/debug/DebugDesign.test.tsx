import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DebugDesign } from './DebugDesign';
import type { DepartureEntry } from '@/domain/boardEntry';
import type { Coach, TrainFormation } from '@/domain/formation';
import type { ReadyBoard } from '@/hooks/useZzaBoard';

const planned = new Date(Date.UTC(2026, 8, 11, 8, 4));

const departure = (formation: TrainFormation): DepartureEntry => ({
  kind: 'departure',
  id: 'ice-571',
  train: { category: 'ICE', number: '571' },
  platform: { planned: '9', actual: '9', changed: false },
  time: { planned, expected: planned },
  status: 'onTime',
  messages: [],
  routeChanges: [],
  destination: { name: 'Stuttgart Hbf' },
  via: [],
  formation,
});

const board = (current: DepartureEntry): ReadyBoard => ({
  state: 'ready',
  station: { evaNumber: '8000105', name: 'Frankfurt(Main)Hbf' },
  platform: '9',
  current,
  secondPart: undefined,
  following: [],
  entries: [current],
  now: new Date(Date.UTC(2026, 8, 11, 8, 0)),
  messages: [],
  dataAgeSeconds: 4,
  stale: false,
});

const coach = (number: string | undefined, section: string | undefined): Coach => ({
  ...(number === undefined ? {} : { number }),
  ...(section === undefined ? {} : { section }),
  travelClass: 'second',
  lengthMetres: 26.4,
  features: [],
});

describe('Debug design', () => {
  it('lists the Wagenreihung as text, by Bahnsteigabschnitt, with its accuracy', () => {
    render(
      <DebugDesign
        board={board(
          departure({
            coaches: [coach('11', 'B'), coach('12', 'B'), coach(undefined, 'C'), coach('14', 'D')],
            accuracy: 'actual',
          }),
        )}
      />,
    );
    expect(screen.getByText('B: 11 12 | C: · | D: 14 (IST)')).toBeDefined();
  });

  it('lists coaches without a Bahnsteigabschnitt without letters', () => {
    render(
      <DebugDesign
        board={board(
          departure({
            coaches: [coach('1', undefined), coach('2', undefined)],
            accuracy: 'scheduled',
          }),
        )}
      />,
    );
    expect(screen.getByText('1 2 (PLAN)')).toBeDefined();
  });
});
