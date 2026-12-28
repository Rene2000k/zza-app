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

const MINUTE_MS = 60_000;
const LONGEST_LIFETIME_MS = 15 * MINUTE_MS;
const SHORT_LIFETIME_MS = 2 * MINUTE_MS;
const CLOSE_TO_DEPARTURE_MS = 30 * MINUTE_MS;

/**
 * Tagesaktuelle Wagenreihungen from the bahnhoftafel.de developer API (ADR-0016), one request
 * per train.
 *
 * The view model asks again on every board poll, but the key's bucket holds only 30 requests
 * and refills 60 per minute. So the provider keeps each answer per request for as long as a
 * Wagenreihung can be expected to hold (see `lifetimeMs`), a missing one included: a train the
 * source does not know, such as FlixTrain, is then not asked for on every poll. Ages are judged
 * by the instant the request carries, never by the system time.
 *
 * What it keeps lives in `localStorage`, shared by every tab of the app and kept across a reload:
 * all of them draw on the same key's bucket, and a reload would otherwise ask for the whole board
 * at once. A pause after a 429 is kept there too, so it holds for every tab. What the browser
 * does not store, the provider keeps for itself in memory.
 *
 * While the source is paused, the last answer stands in for a fresh one, up to the longest
 * lifetime: a Wagenreihung on display does not vanish because the key ran out of requests.
 */
export const createBahnhoftafelProvider = (): FormationProvider => {
  const store = createStore();

  return {
    id: 'bahnhoftafel',
    name: 'bahnhoftafel.de',
    getFormation: async (request, signal) => {
      const now = request.now.getTime();
      const key = ANSWER_PREFIX + keyOf(request);
      const kept = keptAnswerIn(store, key);
      if (kept !== undefined && holds(now - kept.at, lifetimeMs(request))) {
        return formationOf(kept.answer);
      }
      const lastKnown =
        kept !== undefined && holds(now - kept.at, LONGEST_LIFETIME_MS) ? kept.answer : null;
      if (isPaused(store, now)) return formationOf(lastKnown);

      const response = await fetch(formationUrl(request), signal === undefined ? {} : { signal });
      if (response.status === 429) {
        // The limit is the key's, so the pause holds for every train, and asking on would count
        // towards the key's lockout. What was kept does not get younger by this: once the pause
        // is over, the train is asked for at the next poll.
        const pause: Pause = {
          at: now,
          until: retryInstant(response.headers.get('Retry-After'), now),
        };
        store.set(PAUSE_KEY, JSON.stringify(pause));
        return formationOf(lastKnown);
      }
      const answer = await answerOf(response);
      forgetExpired(store, now);
      const entry: KeptAnswer = { at: now, answer };
      store.set(key, JSON.stringify(entry));
      return formationOf(answer);
    },
  };
};

/** Storage key prefix; the version lets a later shape of the stored answer start afresh. */
const STORE_PREFIX = 'zza-display:bahnhoftafel:v1:';
const ANSWER_PREFIX = `${STORE_PREFIX}answer:`;
const PAUSE_KEY = `${STORE_PREFIX}pause`;

/** The little of `Storage` the provider needs. */
interface Store {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  keys(): string[];
}

/**
 * `localStorage`, with memory for whatever it does not take: the browser may refuse it altogether
 * (a privacy mode, storage disabled), or it may be full, at the start or at any later write.
 */
const createStore = (): Store => {
  const memory = new Map<string, string>();
  const removeStored = (key: string) => attempt(() => globalThis.localStorage.removeItem(key));

  return {
    get: (key) => attempt(() => globalThis.localStorage.getItem(key)) ?? memory.get(key) ?? null,
    set: (key, value) => {
      const stored = attempt(() => {
        globalThis.localStorage.setItem(key, value);
        return true;
      });
      if (stored === true) {
        memory.delete(key);
        return;
      }
      // The older value left in storage would otherwise hide the one in memory.
      removeStored(key);
      memory.set(key, value);
    },
    remove: (key) => {
      removeStored(key);
      memory.delete(key);
    },
    keys: () => [...(attempt(() => Object.keys(globalThis.localStorage)) ?? []), ...memory.keys()],
  };
};

/** The action's result, or undefined when it throws. */
const attempt = <T>(action: () => T): T | undefined => {
  try {
    return action();
  } catch {
    return undefined;
  }
};

/** What is stored as JSON, or undefined when there is nothing or it cannot be read. */
const storedJson = (store: Store, key: string): unknown =>
  attempt((): unknown => JSON.parse(store.get(key) ?? ''));

/** A kept answer, or undefined when there is none or what is stored cannot be read. */
const keptAnswerIn = (store: Store, key: string): KeptAnswer | undefined =>
  keptAnswer.safeParse(storedJson(store, key)).data;

/**
 * Whether the source is paused at this instant. A pause that began in the future does not count:
 * the clock was set back, or another tab runs on a simulated one.
 */
const isPaused = (store: Store, now: number): boolean => {
  const pause = storedPause.safeParse(storedJson(store, PAUSE_KEY)).data;
  return pause !== undefined && holds(now - pause.at, pause.until - pause.at);
};

/** Answers past every lifetime go, so a display running for days does not pile them up. */
const forgetExpired = (store: Store, now: number): void => {
  for (const key of store.keys()) {
    if (!key.startsWith(ANSWER_PREFIX)) continue;
    const kept = keptAnswerIn(store, key);
    if (kept === undefined || !holds(now - kept.at, LONGEST_LIFETIME_MS)) store.remove(key);
  }
};

/**
 * Whether an answer of this age still holds. One from the request's future does not: the display's
 * clock was set back, and the answer would otherwise hold until the clock caught up.
 */
const holds = (ageMs: number, lifetime: number): boolean => ageMs >= 0 && ageMs < lifetime;

/** How long to pause when a 429 carries no `Retry-After` in seconds. */
const DEFAULT_PAUSE_MS = MINUTE_MS;

/**
 * The instant `Retry-After` names, read against the request's instant. Only its seconds form is
 * read: its HTTP-date form is wall-clock time, which a display clock running other than the real
 * one (ADR-0004) cannot be compared with, so it gets the default pause.
 */
const retryInstant = (retryAfter: string | null, now: number): number => {
  const text = retryAfter?.trim() ?? '';
  const seconds = text === '' ? Number.NaN : Number(text);
  return Number.isFinite(seconds) && seconds >= 0 ? now + seconds * 1000 : now + DEFAULT_PAUSE_MS;
};

/**
 * Everything the source is asked by, and the platform: a platform change is a new request, so
 * it bypasses what was kept.
 */
const keyOf = ({ station, train, plannedDeparture }: FormationRequest): string =>
  [
    station.evaNumber,
    train.category,
    train.number,
    plannedDeparture.toISOString(),
    train.actualPlatform ?? '',
  ].join('|');

/**
 * About 15 minutes for an answer, and about 2 once departure is less than 30 minutes away, when
 * late changes are made. Judged at the instant of the request asking, so an answer from earlier
 * ages by the short lifetime as soon as the train comes within those 30 minutes.
 */
const lifetimeMs = ({ plannedDeparture, now }: FormationRequest): number =>
  plannedDeparture.getTime() - now.getTime() < CLOSE_TO_DEPARTURE_MS
    ? SHORT_LIFETIME_MS
    : LONGEST_LIFETIME_MS;

/** The Wagenreihung in an answer other than 429, none, or an error the diagnostics show. */
const answerOf = async (response: Response): Promise<FormationAnswer | null> => {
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
  return answer.data;
};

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

/**
 * An answer as kept in storage: the source's answer as read, or null for none, and the request's
 * instant when it came. Read back through the same schema, so whatever another tab or an older
 * version left there is checked before it is used.
 */
const keptAnswer = z.object({ at: z.number(), answer: formationAnswer.nullable() });

type KeptAnswer = z.infer<typeof keptAnswer>;

/** A pause as kept in storage: the instant of the request that was told 429, and its end. */
const storedPause = z.object({ at: z.number(), until: z.number() });

type Pause = z.infer<typeof storedPause>;

type Group = FormationAnswer['groups'][number];
type Carriage = Group['carriages'][number];

const formationOf = (answer: FormationAnswer | null): TrainFormation | null =>
  answer === null ? null : toFormation(answer);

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
