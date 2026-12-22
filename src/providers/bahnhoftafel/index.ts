import { z } from 'zod';
import { NOMINAL_PLATFORM_METRES } from '@/domain/formation';
import type { Coach, CoachClass, CoachFeature, TrainFormation } from '@/domain/formation';
import { ProviderError } from '@/providers/errors';
import type { FormationProvider, FormationRequest } from '@/providers/types';

/**
 * The local path the Vite server forwards to the source, adding the key (ADR-0017). The provider
 * never talks to the source's host itself: the source sends no CORS headers, and the key must not
 * reach the browser.
 */
const PROXY_PATH = '/api/bahnhoftafel';

/**
 * Tagesaktuelle Wagenreihungen from the bahnhoftafel.de developer API (ADR-0016), one request
 * per train.
 */
export const createBahnhoftafelProvider = (): FormationProvider => ({
  id: 'bahnhoftafel',
  name: 'bahnhoftafel.de',
  getFormation: async (request, signal) => {
    const response = await fetch(formationUrl(request), signal === undefined ? {} : { signal });
    const body = await jsonOf(response);
    if (meansNoFormation(response.status, body)) return null;
    if (!response.ok) {
      throw new ProviderError(`bahnhoftafel.de answered ${response.status}`, {
        status: response.status,
      });
    }
    const answer = formationAnswer.safeParse(body);
    if (!answer.success) {
      throw new ProviderError('bahnhoftafel.de did not answer with a Wagenreihung', {
        status: response.status,
      });
    }
    return toFormation(answer.data);
  },
});

/** The body as JSON, or undefined when it is none — an HTML page from a server without the proxy. */
const jsonOf = async (response: Response): Promise<unknown> => {
  try {
    const body: unknown = await response.json();
    return body;
  } catch {
    return undefined;
  }
};

const errorAnswer = z.object({ code: z.string() });

/**
 * The answers that are the normal idle state rather than a fault: the source does not know the
 * train, or the source behind it is down for this train. Both count only with the source's own
 * code: any other 404 means the request never reached the formation endpoint (no proxy), and any
 * other 502 is the local server failing to reach the source.
 */
const meansNoFormation = (status: number, body: unknown): boolean => {
  const code = errorAnswer.safeParse(body).data?.code;
  return (
    (status === 404 && code === 'formation_not_found') ||
    (status === 502 && code === 'upstream_unavailable')
  );
};

const formationUrl = ({ station, train, plannedDeparture }: FormationRequest): string => {
  const query = new URLSearchParams({
    station: station.evaNumber,
    category: train.category,
    number: train.number,
    departure: plannedDeparture.toISOString(),
  });
  return `${PROXY_PATH}/formation?${query.toString()}`;
};

/** The part of the source's answer this provider reads. Its field names stay in this file. */
const formationAnswer = z.object({
  direction: z.union([z.literal(0), z.literal(100), z.null()]),
  groups: z.array(
    z.object({
      series: z.string().nullable(),
      carriages: z.array(
        z.object({
          number: z.string().nullable(),
          class: z.number(),
          sector: z.string().nullable(),
          position: z.object({ start: z.number(), end: z.number() }),
          features: z.array(z.string()),
        }),
      ),
    }),
  ),
});

type FormationAnswer = z.infer<typeof formationAnswer>;

type Group = FormationAnswer['groups'][number];
type Carriage = Group['carriages'][number];

/**
 * The source lists the coaches Zugspitze first; the domain wants them in platform order from the
 * end of Abschnitt A (ADR-0018). Sorting by position does that for either direction, and for any
 * number of groups.
 */
const toFormation = (answer: FormationAnswer): TrainFormation => {
  const coaches = answer.groups
    .flatMap(placedCoaches)
    .toSorted((a, b) => a.start - b.start)
    .map(({ coach }) => coach);
  return {
    coaches,
    accuracy: 'actual',
    ...(answer.direction === null
      ? {}
      : { directionOfTravel: answer.direction === 0 ? 'start' : 'end' }),
  };
};

/**
 * Multiple units whose every unit ends in a cab car at each end, apart from a power car where it
 * has one: ICE 2 (402), the ICE 3 family (403, 406, 407, 408), ICE T (411, 415) and ICE 4 (412).
 * The source does not flag control cars, so these are known by their series instead. A series
 * not listed here — a loco-hauled train, which may or may not run with a control car — gets none:
 * no control car is better than a wrong one.
 */
const MULTIPLE_UNIT_SERIES: ReadonlySet<string> = new Set([
  '402',
  '403',
  '406',
  '407',
  '408',
  '411',
  '412',
  '415',
]);

/** "412.13" → "412": the source adds the variant after a dot. */
const isMultipleUnit = (series: string | null): boolean =>
  series !== null && MULTIPLE_UNIT_SERIES.has(series.split('.')[0] ?? '');

/**
 * The coaches of one group (one trainset), with their position on the platform. In a multiple
 * unit, the vehicles at the group's ends are its control cars, unless they are power cars.
 */
const placedCoaches = (group: Group): { start: number; coach: Coach }[] => {
  const carriages = group.carriages.toSorted((a, b) => a.position.start - b.position.start);
  const ends = isMultipleUnit(group.series) ? [carriages[0], carriages.at(-1)] : [];
  return carriages.map((carriage) => {
    const coach = toCoach(carriage);
    const isControlCar =
      ends.includes(carriage) &&
      !coach.features.includes('powerCar') &&
      !coach.features.includes('locomotive');
    return {
      start: carriage.position.start,
      coach: isControlCar ? { ...coach, features: [...coach.features, 'controlCar'] } : coach,
    };
  });
};

const toCoach = (carriage: Carriage): Coach => ({
  ...(carriage.number === null ? {} : { number: carriage.number }),
  ...(carriage.sector === null ? {} : { section: carriage.sector }),
  travelClass: travelClassOf(carriage.class),
  lengthMetres: ((carriage.position.end - carriage.position.start) * NOMINAL_PLATFORM_METRES) / 100,
  features: carriage.features.flatMap((feature) => {
    const mapped = featureBySource.get(feature);
    return mapped === undefined ? [] : [mapped];
  }),
});

/**
 * The source's features the display draws. Every other one is dropped: `first_class`, which the
 * class already carries, and `comfort`, `infant_cabin`, `double_deck` and `closed`, which no
 * design draws yet.
 *
 * The source calls every on-board restaurant `bistro`, the Bordrestaurant of an ICE 4 included.
 * The display shows one restaurant pictogram for both, so it becomes `dining`: that is the one
 * the designs draw, and the one that makes a first-class coach with a restaurant part first class.
 */
const featureBySource: ReadonlyMap<string, CoachFeature> = new Map([
  ['bike', 'bicycles'],
  ['bistro', 'dining'],
  ['wheelchair', 'wheelchair'],
  ['family_zone', 'familyZone'],
  ['quiet_zone', 'quietZone'],
  ['locomotive', 'locomotive'],
  ['power_car', 'powerCar'],
]);

const travelClassOf = (sourceClass: number): CoachClass => {
  switch (sourceClass) {
    case 1:
      return 'first';
    case 2:
      return 'second';
    case 12:
      return 'mixed';
    default:
      return 'none';
  }
};
