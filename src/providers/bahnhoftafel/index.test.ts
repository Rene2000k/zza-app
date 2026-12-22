import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBahnhoftafelProvider } from './index';
import type { FormationRequest } from '@/providers/types';

/**
 * Through the provider's public interface: a source answer in, a Wagenreihung, none, or an error
 * out. The fixtures are real answers of the source's `/v1/formation`, unchanged, fetched on
 * 2026-12-15 for the kinds of train measured on 2026-11-26:
 *
 * - ice4-77-frankfurt: ICE 4, `direction` 100;
 * - ice3-319-koeln: ICE 3neo, `direction` 0;
 * - ice-t-1524-koeln: ICE T with a mixed-class coach;
 * - tgv-9552-frankfurt: TGV with power cars;
 * - ic2-2083-stuttgart: IC2 with a locomotive and double-deck coaches;
 * - ice2-1021-frankfurt: ICE 2, a power car at one end and a control car at the other.
 */
const fixture = (name: string): string =>
  readFileSync(
    join(process.cwd(), `src/providers/bahnhoftafel/__fixtures__/${name}.json`),
    'utf-8',
  );

const answering = (status: number, body: string, contentType = 'application/json') => {
  const fetchMock = vi.fn<typeof fetch>(() =>
    Promise.resolve(new Response(body, { status, headers: { 'Content-Type': contentType } })),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const request = (overrides: Partial<FormationRequest> = {}): FormationRequest => ({
  train: { category: 'ICE', number: '77', actualPlatform: '7' },
  plannedDeparture: new Date('2026-12-15T22:20:00+01:00'),
  station: { evaNumber: '8000105', name: 'Frankfurt(Main)Hbf' },
  route: ['Mannheim Hbf', 'Basel SBB'],
  now: new Date('2026-12-15T22:00:00+01:00'),
  ...overrides,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createBahnhoftafelProvider', () => {
  it('asks the local proxy for the train by station EVA, category, number and planned departure', async () => {
    const fetchMock = answering(200, fixture('ice4-77-frankfurt'));
    await createBahnhoftafelProvider().getFormation(request());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const asked = fetchMock.mock.calls[0]?.[0];
    expect(typeof asked).toBe('string');
    const url = new URL(typeof asked === 'string' ? asked : '', 'http://localhost');
    expect(url.pathname).toBe('/api/bahnhoftafel/formation');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      station: '8000105',
      category: 'ICE',
      number: '77',
      departure: '2026-12-15T21:20:00.000Z',
    });
  });

  it('gives a train pointing away from A in platform order, from the A end, with direction end', async () => {
    answering(200, fixture('ice4-77-frankfurt'));
    const formation = await createBahnhoftafelProvider().getFormation(request());

    expect(formation?.accuracy).toBe('actual');
    expect(formation?.directionOfTravel).toBe('end');
    expect(formation?.coaches.map(({ number, section }) => `${number}${section}`)).toEqual([
      '14A',
      '12A',
      '11A',
      '10B',
      '9B',
      '8C',
      '7C',
      '6C',
      '5D',
      '4E',
      '3E',
      '2F',
      '1F',
    ]);
  });

  it('gives a train pointing towards A in platform order with direction start', async () => {
    answering(200, fixture('ice3-319-koeln'));
    const formation = await createBahnhoftafelProvider().getFormation(request());

    expect(formation?.directionOfTravel).toBe('start');
    expect(formation?.coaches.map(({ number }) => number)).toEqual([
      '21',
      '22',
      '23',
      '24',
      '25',
      '26',
      '28',
      '29',
    ]);
  });

  it('leaves the direction out when the source does not know it', async () => {
    answering(200, fixture('ice3-319-koeln').replace('"direction": 0', '"direction": null'));
    const formation = await createBahnhoftafelProvider().getFormation(request());

    expect(formation).not.toBeNull();
    expect(formation).not.toHaveProperty('directionOfTravel');
  });

  it('tells first, second, mixed and no passenger class apart', async () => {
    answering(200, fixture('ice-t-1524-koeln'));
    const formation = await createBahnhoftafelProvider().getFormation(request());

    expect(formation?.coaches.map(({ number, travelClass }) => [number, travelClass])).toEqual([
      ['21', 'second'],
      ['22', 'second'],
      ['23', 'second'],
      ['24', 'second'],
      ['26', 'none'],
      ['27', 'mixed'],
      ['28', 'first'],
    ]);
  });

  it('derives each coach length from its share of a nominal 400 m platform', async () => {
    answering(200, fixture('ice3-319-koeln'));
    const formation = await createBahnhoftafelProvider().getFormation(request());

    // Coach 21 stands from 10.8 % to 15.8 % of the platform: 5 % of 400 m.
    expect(formation?.coaches[0]?.lengthMetres).toBeCloseTo(20, 5);
  });

  // first_class is carried by the class; comfort, infant_cabin, double_deck are not drawn yet.
  // The end cars of an ICE 4 are its control cars, which the source does not flag.
  it('carries the features the display draws and drops the others', async () => {
    answering(200, fixture('ice4-77-frankfurt'));
    const formation = await createBahnhoftafelProvider().getFormation(request());

    expect(formation?.coaches.map(({ number, features }) => [number, features])).toEqual([
      ['14', ['quietZone', 'controlCar']],
      ['12', []],
      ['11', []],
      ['10', ['dining']],
      ['9', ['familyZone', 'wheelchair']],
      ['8', []],
      ['7', []],
      ['6', []],
      ['5', []],
      ['4', []],
      ['3', ['quietZone']],
      ['2', ['quietZone']],
      ['1', ['bicycles', 'controlCar']],
    ]);
  });

  describe('control cars, which the source does not flag', () => {
    it.each([
      ['ICE 3', 'ice3-319-koeln', ['21', '29']],
      ['ICE T', 'ice-t-1524-koeln', ['21', '28']],
    ])('gives an %s a control car at both ends', async (_train, name, ends) => {
      answering(200, fixture(name));
      const formation = await createBahnhoftafelProvider().getFormation(request());

      const controlCars = formation?.coaches
        .filter(({ features }) => features.includes('controlCar'))
        .map(({ number }) => number);
      expect(controlCars).toEqual(ends);
    });

    it('gives an ICE 2 a control car at the end opposite its power car', async () => {
      answering(200, fixture('ice2-1021-frankfurt'));
      const formation = await createBahnhoftafelProvider().getFormation(request());

      expect(formation?.coaches[0]?.features).toEqual(['powerCar']);
      expect(formation?.coaches.at(-1)).toEqual(
        expect.objectContaining({ number: '21', features: ['controlCar'] }),
      );
      expect(
        formation?.coaches.filter(({ features }) => features.includes('controlCar')),
      ).toHaveLength(1);
    });

    // A loco-hauled train may or may not have one; no control car is better than a wrong one.
    it('gives none to a train whose series it does not know as a multiple unit', async () => {
      answering(200, fixture('ic2-2083-stuttgart'));
      const formation = await createBahnhoftafelProvider().getFormation(request());

      expect(formation?.coaches.some(({ features }) => features.includes('controlCar'))).toBe(
        false,
      );
    });
  });

  it('shows a bistro as the restaurant the display draws', async () => {
    answering(200, fixture('ice3-319-koeln'));
    const formation = await createBahnhoftafelProvider().getFormation(request());

    expect(formation?.coaches.find(({ number }) => number === '26')?.features).toEqual(['dining']);
  });

  it('draws the power cars of a TGV, which carry no number', async () => {
    answering(200, fixture('tgv-9552-frankfurt'));
    const formation = await createBahnhoftafelProvider().getFormation(request());
    const coaches = formation?.coaches ?? [];

    expect(coaches).toHaveLength(10);
    for (const powerCar of [coaches[0], coaches.at(-1)]) {
      expect(powerCar).toEqual(
        expect.objectContaining({ travelClass: 'none', features: ['powerCar'] }),
      );
      expect(powerCar).not.toHaveProperty('number');
    }
  });

  it('draws the locomotive of an IC2 and drops the double-deck flag', async () => {
    answering(200, fixture('ic2-2083-stuttgart'));
    const formation = await createBahnhoftafelProvider().getFormation(request());

    expect(formation?.coaches.map(({ features }) => features)).toEqual([
      ['locomotive'],
      ['quietZone'],
      ['bicycles'],
      ['bicycles'],
      ['bicycles'],
      ['wheelchair', 'bicycles'],
    ]);
  });

  describe('when there is no Wagenreihung', () => {
    it.each([
      [404, '{"code":"formation_not_found","message":"Keine Wagenreihung gefunden"}'],
      [502, '{"code":"upstream_unavailable","message":"Datenquelle nicht erreichbar"}'],
    ])('answers none on %i', async (status, body) => {
      answering(status, body);

      await expect(createBahnhoftafelProvider().getFormation(request())).resolves.toBeNull();
    });
  });

  describe('when the source cannot be used at all', () => {
    it.each([
      [
        'a missing key',
        401,
        '{"code":"unauthorized","message":"API-Key fehlt"}',
        'application/json',
      ],
      [
        'a refused key',
        403,
        '{"code":"forbidden","message":"API-Key gesperrt"}',
        'application/json',
      ],
      ['no proxy on a static host', 404, '<html>Not Found</html>', 'text/html'],
      ['an endpoint the source does not have', 404, '{"code":"not_found"}', 'application/json'],
      ['a gateway failure of the local server', 502, '<html>Bad Gateway</html>', 'text/html'],
      // The dev server answers an unknown path with the app's own index page.
      ['a page in place of JSON', 200, '<!doctype html><html></html>', 'text/html'],
    ])('reports %s as an error with the status', async (_case, status, body, contentType) => {
      answering(status, body, contentType);

      await expect(createBahnhoftafelProvider().getFormation(request())).rejects.toMatchObject({
        name: 'ProviderError',
        status,
      });
    });
  });
});
