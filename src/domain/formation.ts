/**
 * Wagenreihung: the coach sequence the Wagenstandsanzeiger shows.
 *
 * Wagenreihungen come from a source of their own (ADR-0015). Without one the formation is
 * absent, and the display leaves the Wagenstandsanzeiger empty.
 */

export type CoachClass = 'first' | 'second' | 'mixed' | 'none';

export interface Coach {
  /** Coach number as printed on the car, e.g. "24". Absent on unnumbered units. */
  readonly number?: string;
  readonly travelClass: CoachClass;
  /**
   * Bahnsteigabschnitt the coach stops in, e.g. "C" — the only statement of where it stands;
   * the Bahnsteigabschnitte a train occupies are derived from its coaches.
   */
  readonly section?: string;
  /** Length in metres, for placing the train on a platform. */
  readonly lengthMetres: number;
  /** Features the display draws as pictograms. */
  readonly features: readonly CoachFeature[];
}

export type CoachFeature =
  | 'bicycles'
  | 'wheelchair'
  | 'dining'
  | 'bistro'
  | 'familyZone'
  | 'quietZone'
  | 'locomotive'
  /** Triebkopf: the power unit at the end of a multiple unit such as ICE 1 or TGV, with a cab. */
  | 'powerCar'
  | 'controlCar';

export interface TrainFormation {
  /** Coaches in platform order, from the end of Abschnitt A (ADR-0018). */
  readonly coaches: readonly Coach[];
  /** Whether the data describes today's train or only the timetabled formation. */
  readonly accuracy: 'actual' | 'scheduled';
  /**
   * Which end of the platform the Zugspitze points to: `start` for the end of Abschnitt A,
   * `end` for the other one. Absent when the source does not know.
   */
  readonly directionOfTravel?: 'start' | 'end';
}

/** Whether every coach has a Bahnsteigabschnitt, so the train stands against the ruler. */
export const isPlaced = (formation: TrainFormation): boolean =>
  formation.coaches.every((coach) => coach.section !== undefined);

/**
 * The length every platform is taken to have while real platform geometry is not modelled: what
 * the generic placement below places trains on, and what a source's positions in percent of the
 * platform are converted against.
 */
export const NOMINAL_PLATFORM_METRES = 400;

/**
 * The platform a train is placed on when its source gives no Bahnsteigabschnitte.
 *
 * PoC placeholder: every platform is taken as 400 m with six equal Bahnsteigabschnitte and the
 * train stopping centred. Real per-station platform geometry and stop positions would replace
 * this; until then the placement is only plausible, not right.
 */
const GENERIC_PLATFORM = { lengthMetres: NOMINAL_PLATFORM_METRES, sections: 'ABCDEF' } as const;

/**
 * Gives every coach a Bahnsteigabschnitt. A Wagenreihung whose coaches all have one is returned
 * unchanged — the source wins. Otherwise every coach is placed anew, so that one strip never
 * mixes letters of two origins: on the generic platform, centred, Zugspitze at the A end, each
 * coach in the Bahnsteigabschnitt its middle stands in.
 */
export const withSections = (formation: TrainFormation): TrainFormation => {
  if (isPlaced(formation)) return formation;

  const { lengthMetres: platformLength, sections } = GENERIC_PLATFORM;
  const trainLength = formation.coaches.reduce((sum, coach) => sum + coach.lengthMetres, 0);
  let coachStart = (platformLength - trainLength) / 2;
  const coaches = formation.coaches.map((coach) => {
    const middle = coachStart + coach.lengthMetres / 2;
    coachStart += coach.lengthMetres;
    // A train longer than the platform overhangs it; its end coaches count to the end sections.
    const index = Math.min(
      sections.length - 1,
      Math.max(0, Math.floor((middle * sections.length) / platformLength)),
    );
    return { ...coach, section: sections.charAt(index) };
  });
  return { ...formation, coaches };
};

/** One end of a coach or of the train, in the order the Wagenreihung lists its coaches. */
export type CoachEnd = 'start' | 'end';

/** A control car or power car: a vehicle with one cab. */
const hasOneCab = (coach: Coach | undefined): boolean =>
  coach?.features.includes('controlCar') === true || coach?.features.includes('powerCar') === true;

const hasCab = (coach: Coach | undefined): boolean =>
  hasOneCab(coach) || coach?.features.includes('locomotive') === true;

/**
 * The end a control car or power car has its one cab at. At either end of the train it faces
 * outwards. Inside the train it stands at a coupling — two units, as in a double ICE 3, or a
 * locomotive — and faces the one neighbour that has a cab itself. Where that does not tell, it
 * faces the end of the half of the train it stands in.
 *
 * Undefined for every other vehicle, a locomotive included: it has a cab at both ends.
 */
export const cabEnd = (coaches: readonly Coach[], position: number): CoachEnd | undefined => {
  if (!hasOneCab(coaches[position])) return undefined;
  if (position === 0) return 'start';
  if (position === coaches.length - 1) return 'end';
  const cabBefore = hasCab(coaches[position - 1]);
  const cabAfter = hasCab(coaches[position + 1]);
  if (cabBefore !== cabAfter) return cabBefore ? 'start' : 'end';
  return position < coaches.length / 2 ? 'start' : 'end';
};

/**
 * How much of a coach is first class: all of it, part of it (first and second class, or first
 * class and a restaurant), or none.
 */
const firstClassShare = (coach: Coach | undefined): 'whole' | 'part' | 'none' => {
  if (coach?.travelClass === 'mixed') return 'part';
  if (coach?.travelClass !== 'first') return 'none';
  return coach.features.includes('dining') ? 'part' : 'whole';
};

/**
 * The end a part-first-class coach has its first class at: towards the first class next to it,
 * as on the real coaches, where the first-class compartments adjoin. A wholly first-class
 * neighbour counts before a part-first-class one. Undefined where it cannot be told — no first
 * class next to it, or as much on both sides — and for every other coach.
 */
export const firstClassSide = (
  coaches: readonly Coach[],
  position: number,
): CoachEnd | undefined => {
  if (firstClassShare(coaches[position]) !== 'part') return undefined;
  const before = firstClassShare(coaches[position - 1]);
  const after = firstClassShare(coaches[position + 1]);
  for (const share of ['whole', 'part'] as const) {
    if (before === share && after !== share) return 'start';
    if (after === share && before !== share) return 'end';
    if (before === share) return undefined;
  }
  return undefined;
};

/** Consecutive coaches in the same Bahnsteigabschnitt. */
export interface SectionRun {
  /** Undefined for a run of coaches without a Bahnsteigabschnitt. */
  readonly section: string | undefined;
  /** Position of the run's first coach in the Wagenreihung. */
  readonly start: number;
  readonly count: number;
}

/** The coaches grouped into runs of the same Bahnsteigabschnitt, in the Wagenreihung's order. */
export const sectionRuns = (coaches: readonly Coach[]): readonly SectionRun[] =>
  coaches.reduce<SectionRun[]>((runs, coach, position) => {
    const last = runs.at(-1);
    if (last !== undefined && last.section === coach.section) {
      runs[runs.length - 1] = { ...last, count: last.count + 1 };
    } else {
      runs.push({ section: coach.section, start: position, count: 1 });
    }
    return runs;
  }, []);
