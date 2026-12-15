import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FormationDisplay } from './FormationDisplay';
import type { Coach, TrainFormation } from '@/domain/formation';

const coach = (number: string, section: string, extra: Partial<Coach> = {}): Coach => ({
  number,
  travelClass: 'second',
  section,
  lengthMetres: 26.4,
  features: [],
  ...extra,
});

const formation: TrainFormation = {
  coaches: [
    coach('11', 'B', { travelClass: 'first', features: ['controlCar'] }),
    coach('12', 'B', { travelClass: 'none', features: ['dining'] }),
    coach('13', 'C', { features: ['bicycles', 'wheelchair'] }),
    coach('14', 'D'),
    coach('15', 'D', { features: ['controlCar'] }),
  ],
  accuracy: 'scheduled',
};

const show = (coaches: readonly Coach[]) =>
  render(<FormationDisplay formation={{ coaches, accuracy: 'scheduled' }} />).container;

const boxes = (container: HTMLElement) => [...container.querySelectorAll('[data-coach]')];

describe('V4 FormationDisplay', () => {
  it('shows the occupied Bahnsteigabschnitte in order, and only those', () => {
    render(<FormationDisplay formation={formation} />);
    const letters = screen.getAllByText(/^[A-F]$/).map((element) => element.textContent);
    expect(letters).toEqual(['B', 'C', 'D']);
  });

  it('stands each letter over the coaches of its Bahnsteigabschnitt', () => {
    render(<FormationDisplay formation={formation} />);
    const span = (letter: string) => screen.getByText(letter).style.gridColumn;
    expect([span('B'), span('C'), span('D')]).toEqual(['span 2', 'span 1', 'span 2']);
  });

  it('gives every coach one box, in platform order, with its Bahnsteigabschnitt', () => {
    const container = show(formation.coaches);
    expect(
      boxes(container).map((element) => [
        element.getAttribute('data-coach'),
        element.getAttribute('data-section'),
      ]),
    ).toEqual([
      ['11', 'B'],
      ['12', 'B'],
      ['13', 'C'],
      ['14', 'D'],
      ['15', 'D'],
    ]);
  });

  it('does not mark a planmäßige Wagenreihung, as the real display does not', () => {
    const scheduled = render(<FormationDisplay formation={formation} />).container;
    const actual = render(
      <FormationDisplay formation={{ ...formation, accuracy: 'actual' }} />,
    ).container;
    expect(scheduled.innerHTML).toBe(actual.innerHTML);
  });

  it('labels each coach with its number', () => {
    const container = show(formation.coaches);
    expect(boxes(container).map((element) => element.textContent)).toEqual([
      '11',
      '',
      '13',
      '14',
      '15',
    ]);
  });

  it('shows knife and fork on a restaurant coach instead of its number', () => {
    const restaurant = show(formation.coaches).querySelector('[data-coach="12"]');
    expect(restaurant?.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
      'Restaurant',
    );
    expect(restaurant?.textContent).toBe('');
  });

  it('cuts a control car at the end its cab faces, with one slanted edge', () => {
    const container = show(formation.coaches);
    expect(boxes(container).map((element) => element.getAttribute('data-shape'))).toEqual([
      'cab-start',
      null,
      null,
      null,
      'cab-end',
    ]);
    expect(
      boxes(container).map((element) => element.querySelectorAll('[data-edge]').length),
    ).toEqual([1, 0, 0, 0, 1]);
  });

  it('slants a locomotive towards the middle at both ends, without a label', () => {
    const [locomotive] = boxes(
      show([
        { travelClass: 'none', section: 'A', lengthMetres: 26.4, features: ['locomotive'] },
        coach('1', 'A'),
      ]),
    );
    expect(locomotive?.getAttribute('data-shape')).toBe('locomotive');
    expect(
      [...(locomotive?.querySelectorAll('[data-edge]') ?? [])].map((edge) =>
        edge.getAttribute('data-edge'),
      ),
    ).toEqual(['nose-start', 'nose-end']);
    expect(locomotive?.textContent).toBe(' ');
  });

  it('draws a power car like a control car, without a label even where it has a number', () => {
    const powerCar = coach('9', 'A', { travelClass: 'none', features: ['powerCar'] });
    const strip = boxes(
      show([powerCar, coach('1', 'A'), coach('2', 'B'), { ...powerCar, number: '8' }]),
    );
    expect(strip.map((element) => element.getAttribute('data-shape'))).toEqual([
      'cab-start',
      null,
      null,
      'cab-end',
    ]);
    expect(strip.map((element) => element.textContent)).toEqual([' ', '1', '2', ' ']);
  });

  it('marks each coach’s class and features for the stylesheet', () => {
    const container = show(formation.coaches);
    expect(boxes(container).map((element) => element.getAttribute('data-class'))).toEqual([
      'first',
      'none',
      'second',
      'second',
      'second',
    ]);
    expect(container.querySelector('[data-features="bicycles wheelchair"]')).not.toBeNull();
  });

  it('marks the end a part-first-class coach has its first class at, where it can be told', () => {
    const container = show([
      coach('1', 'A', { travelClass: 'first' }),
      coach('2', 'A', { travelClass: 'mixed' }),
      coach('3', 'B'),
      coach('4', 'B', { travelClass: 'mixed' }),
    ]);
    expect(
      boxes(container).map((element) => element.getAttribute('data-first-class-side')),
    ).toEqual([null, 'start', null, null]);
  });

  it('puts an arrow for the direction of travel beside the leading coach', () => {
    const arrowOf = (directionOfTravel: 'start' | 'end') => {
      const { container } = render(
        <FormationDisplay formation={{ ...formation, directionOfTravel }} />,
      );
      const arrow = container.querySelector('[data-direction]');
      return [
        arrow?.getAttribute('data-direction'),
        arrow?.querySelector('[role="img"]')?.getAttribute('aria-label'),
      ];
    };
    expect(arrowOf('start')).toEqual(['start', 'Fahrtrichtung links']);
    expect(arrowOf('end')).toEqual(['end', 'Fahrtrichtung rechts']);
  });

  it('draws no arrow where the direction of travel is not known', () => {
    expect(show(formation.coaches).querySelector('[data-direction]')).toBeNull();
  });

  it('draws a train whose Zugspitze points away from A as it comes, A first', () => {
    const container = render(
      <FormationDisplay
        formation={{
          coaches: [
            coach('15', 'A', { features: ['controlCar'] }),
            coach('14', 'A'),
            coach('13', 'B', { travelClass: 'mixed' }),
            coach('12', 'B', { travelClass: 'first' }),
            coach('11', 'C', { travelClass: 'first', features: ['controlCar'] }),
          ],
          accuracy: 'actual',
          directionOfTravel: 'end',
        }}
      />,
    ).container;
    const attr = (name: string) => boxes(container).map((element) => element.getAttribute(name));

    expect(attr('data-section')).toEqual(['A', 'A', 'B', 'B', 'C']);
    expect(attr('data-shape')).toEqual(['cab-start', null, null, null, 'cab-end']);
    expect(attr('data-first-class-side')).toEqual([null, null, 'end', null, null]);
  });

  it('draws coaches without a Bahnsteigabschnitt without the letters', () => {
    const container = show([
      { number: '1', travelClass: 'second', lengthMetres: 26.4, features: [] },
      { number: '2', travelClass: 'second', lengthMetres: 26.4, features: [] },
    ]);
    expect(screen.queryByText(/^[A-F]$/)).toBeNull();
    expect(boxes(container)).toHaveLength(2);
  });
});
