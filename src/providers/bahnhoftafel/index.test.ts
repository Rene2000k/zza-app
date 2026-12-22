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

/** An instant on the evening of the default request, `HH:MM` or `HH:MM:SS`, local time. */
const at = (time: string): Date => new Date(`2026-12-15T${time}+01:00`);

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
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

  describe('asking only as often as a Wagenreihung can change', () => {
    // Departure at 22:20; at 20:00 it is well over 30 minutes away.

    it('keeps an answer for about 15 minutes, judged by the instant of the request', async () => {
      const fetchMock = answering(200, fixture('ice4-77-frankfurt'));
      const provider = createBahnhoftafelProvider();

      const first = await provider.getFormation(request({ now: at('20:00') }));
      const kept = await provider.getFormation(request({ now: at('20:14') }));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(kept).toEqual(first);

      await provider.getFormation(request({ now: at('20:16') }));
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('keeps an answer only about 2 minutes once departure is less than 30 minutes away', async () => {
      const fetchMock = answering(200, fixture('ice4-77-frankfurt'));
      const provider = createBahnhoftafelProvider();

      await provider.getFormation(request({ now: at('21:55') }));
      await provider.getFormation(request({ now: at('21:56') }));
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await provider.getFormation(request({ now: at('21:58') }));
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    // An answer from before the 30 minutes ages by the short lifetime once inside them.
    it('asks again soon after departure comes within 30 minutes', async () => {
      const fetchMock = answering(200, fixture('ice4-77-frankfurt'));
      const provider = createBahnhoftafelProvider();

      await provider.getFormation(request({ now: at('21:45') }));
      await provider.getFormation(request({ now: at('21:51') }));
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    // A train the source does not know, such as FlixTrain, is not asked for on every poll.
    it('keeps an answer without a Wagenreihung just as long', async () => {
      const fetchMock = answering(502, '{"code":"upstream_unavailable","message":"…"}');
      const provider = createBahnhoftafelProvider();

      await provider.getFormation(request({ now: at('20:00') }));
      await expect(provider.getFormation(request({ now: at('20:14') }))).resolves.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('asks afresh when the train changes platform', async () => {
      const fetchMock = answering(200, fixture('ice4-77-frankfurt'));
      const provider = createBahnhoftafelProvider();

      await provider.getFormation(request({ now: at('20:00') }));
      await provider.getFormation(
        request({
          train: { category: 'ICE', number: '77', actualPlatform: '9' },
          now: at('20:01'),
        }),
      );
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    // An error is not an answer: the next poll asks again, so the diagnostics keep seeing it.
    it('does not keep an error', async () => {
      const fetchMock = answering(401, '{"code":"unauthorized","message":"API-Key fehlt"}');
      const provider = createBahnhoftafelProvider();

      await expect(provider.getFormation(request({ now: at('20:00') }))).rejects.toThrow();
      await expect(provider.getFormation(request({ now: at('20:01') }))).rejects.toThrow();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    // A demo clock may be set back; an answer from its future must not hold until it catches up.
    it('asks afresh when the display clock was set back', async () => {
      const fetchMock = answering(200, fixture('ice4-77-frankfurt'));
      const provider = createBahnhoftafelProvider();

      await provider.getFormation(request({ now: at('20:00') }));
      await provider.getFormation(request({ now: at('19:50') }));
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    // A second provider over the same storage is another tab, or the same one after a reload.
    it('shares what it keeps with other tabs and across a reload', async () => {
      const fetchMock = answering(200, fixture('ice4-77-frankfurt'));

      const first = await createBahnhoftafelProvider().getFormation(request({ now: at('20:00') }));
      const kept = await createBahnhoftafelProvider().getFormation(request({ now: at('20:05') }));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(kept).toEqual(first);
    });

    it('keeps answers for itself when the browser refuses storage', async () => {
      const refusing = {
        getItem: () => {
          throw new DOMException('denied', 'SecurityError');
        },
        setItem: () => {
          throw new DOMException('full', 'QuotaExceededError');
        },
        removeItem: () => undefined,
        key: () => null,
        length: 0,
        clear: () => undefined,
      };
      vi.stubGlobal('localStorage', refusing);
      const fetchMock = answering(200, fixture('ice4-77-frankfurt'));
      const provider = createBahnhoftafelProvider();

      await provider.getFormation(request({ now: at('20:00') }));
      await expect(provider.getFormation(request({ now: at('20:05') }))).resolves.not.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('keeps answers for itself when storage fills up later', async () => {
      const fetchMock = answering(200, fixture('ice4-77-frankfurt'));
      const provider = createBahnhoftafelProvider();
      await provider.getFormation(request({ now: at('20:00') }));

      const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      try {
        await provider.getFormation(request({ now: at('20:16') }));
        await expect(provider.getFormation(request({ now: at('20:20') }))).resolves.not.toBeNull();
        expect(fetchMock).toHaveBeenCalledTimes(2);
      } finally {
        setItem.mockRestore();
      }
    });
  });

  describe('when the source has had too many requests', () => {
    const tooManyRequests = (retryAfter: string) =>
      new Response('{"code":"rate_limited","message":"Zu viele Anfragen"}', {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': retryAfter },
      });

    it('answers none without asking until Retry-After has passed, then asks again', async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(tooManyRequests('30'))
        .mockResolvedValue(new Response(fixture('ice4-77-frankfurt'), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);
      const provider = createBahnhoftafelProvider();

      await expect(provider.getFormation(request({ now: at('20:00:00') }))).resolves.toBeNull();
      // Another train, too: the limit is the key's, not the train's.
      const other = request({
        train: { category: 'IC', number: '2083', actualPlatform: '3' },
        now: at('20:00:29'),
      });
      await expect(provider.getFormation(other)).resolves.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const formation = await provider.getFormation(request({ now: at('20:00:31') }));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(formation?.accuracy).toBe('actual');
    });

    it('pauses every tab, not just the one that was told', async () => {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(tooManyRequests('30'));
      vi.stubGlobal('fetch', fetchMock);

      await createBahnhoftafelProvider().getFormation(request({ now: at('20:00:00') }));
      await expect(
        createBahnhoftafelProvider().getFormation(request({ now: at('20:00:10') })),
      ).resolves.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('keeps showing the last answer while paused, but none older than 15 minutes', async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(fixture('ice4-77-frankfurt'), { status: 200 }))
        .mockResolvedValueOnce(tooManyRequests('1200'));
      vi.stubGlobal('fetch', fetchMock);
      const provider = createBahnhoftafelProvider();

      const shown = await provider.getFormation(request({ now: at('22:00') }));
      // Told 429 at 22:03, then paused.
      expect(await provider.getFormation(request({ now: at('22:03') }))).toEqual(shown);
      expect(await provider.getFormation(request({ now: at('22:14') }))).toEqual(shown);
      expect(await provider.getFormation(request({ now: at('22:15') }))).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    // A tab on a simulated clock may be told 429 at an instant far ahead of every other tab.
    it('does not pause for a 429 from the future of the display clock', async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(tooManyRequests('30'))
        .mockResolvedValue(new Response(fixture('ice4-77-frankfurt'), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);

      await createBahnhoftafelProvider().getFormation(request({ now: at('21:00') }));
      await expect(
        createBahnhoftafelProvider().getFormation(request({ now: at('19:00') })),
      ).resolves.not.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    // A date is wall-clock time, which the display's clock need not follow (ADR-0004).
    it('pauses a minute when Retry-After is not given in seconds', async () => {
      const fetchMock = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(tooManyRequests('Wed, 16 Dec 2026 19:00:00 GMT'))
        .mockResolvedValue(new Response(fixture('ice4-77-frankfurt'), { status: 200 }));
      vi.stubGlobal('fetch', fetchMock);
      const provider = createBahnhoftafelProvider();

      await provider.getFormation(request({ now: at('20:00:00') }));
      await expect(provider.getFormation(request({ now: at('20:00:59') }))).resolves.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await provider.getFormation(request({ now: at('20:01:00') }));
      expect(fetchMock).toHaveBeenCalledTimes(2);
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
