import { Pictogram } from '@/components/zza';
import { cabEnd, firstClassSide, isPlaced, sectionRuns } from '@/domain/formation';
import styles from './formation-display.module.css';
import type { Coach, TrainFormation } from '@/domain/formation';

export interface FormationDisplayProps {
  readonly formation: TrainFormation;
}

/**
 * V4's Wagenstandsanzeiger (ADR-0019): every coach as a box of its own, all of equal width,
 * in platform order from the end of Abschnitt A, and above them the letter of each
 * Bahnsteigabschnitt, standing over the coaches that stop in it. A box prints the coach's
 * number; a restaurant coach shows knife and fork instead, a locomotive or power car nothing.
 *
 * A control car's or power car's cab is drawn as a slanted end at the end it faces, a
 * locomotive slanted towards the middle at both ends. Which end that is, and where a
 * part-first-class coach has its first class, is the domain model's to say; this only draws
 * it. Coaches without a Bahnsteigabschnitt are drawn without the letters. Features are not drawn
 * yet; they need pictograms, not text.
 *
 * Where the direction of travel is known, an arrow stands beside the leading coach, pointing
 * away from the train: before the first coach or behind the last. It does not move the strip.
 *
 * The display shows no strip at all without a Wagenreihung, so there is no idle state here.
 */
export const FormationDisplay = ({ formation }: FormationDisplayProps) => {
  const { coaches } = formation;
  return (
    <div
      className={styles.formation}
      data-state="formation"
      style={{ gridTemplateColumns: `repeat(${coaches.length}, minmax(0, 61px))` }}
    >
      {isPlaced(formation)
        ? sectionRuns(coaches).map(({ section, start, count }) => (
            <span key={start} className={styles.section} style={{ gridColumn: `span ${count}` }}>
              {section}
            </span>
          ))
        : null}
      {coaches.map((coach, position) => (
        <span
          // A coach's place in the train is its identity here; unnumbered coaches have nothing
          // else, and a formation is replaced whole, never reordered in place.
          key={coach.number ?? `position-${position}`}
          className={styles.coach}
          data-coach={coach.number ?? ''}
          data-section={coach.section}
          data-class={coach.travelClass}
          data-features={coach.features.join(' ')}
          data-shape={shapeOf(coaches, position)}
          data-first-class-side={firstClassSide(coaches, position)}
        >
          {edgesOf(shapeOf(coaches, position)).map((edge) => (
            <Edge key={edge} edge={edge} />
          ))}
          {coachContent(coach)}
        </span>
      ))}
      {formation.directionOfTravel === undefined ? null : (
        <span className={styles.arrow} data-direction={formation.directionOfTravel}>
          <Pictogram id={formation.directionOfTravel === 'start' ? 'travelLeft' : 'travelRight'} />
        </span>
      )}
    </div>
  );
};

/** What a coach box shows: knife and fork for a restaurant, otherwise its number. */
const coachContent = (coach: Coach) => {
  if (coach.features.includes('locomotive') || coach.features.includes('powerCar')) return NO_TEXT;
  if (coach.features.includes('dining')) return <Pictogram id="dining" />;
  return coach.number ?? NO_TEXT;
};

/**
 * A box that is not a plain rectangle: a control car is cut at the end its cab faces, a
 * locomotive is slanted towards the middle at both ends.
 */
type Shape = 'cab-start' | 'cab-end' | 'locomotive';

const shapeOf = (coaches: readonly Coach[], position: number): Shape | undefined => {
  if (coaches[position]?.features.includes('locomotive') === true) return 'locomotive';
  const end = cabEnd(coaches, position);
  return end === undefined ? undefined : `cab-${end}`;
};

/** The slanted edges a shape has, each drawn as a line of its own. */
type EdgeId = 'cab-start' | 'cab-end' | 'nose-start' | 'nose-end';

const edgesOf = (shape: Shape | undefined): EdgeId[] => {
  if (shape === undefined) return [];
  return shape === 'locomotive' ? ['nose-start', 'nose-end'] : [shape];
};

/** Each edge as a line in a unit square, stretched over its part of the box. */
const edgeLines: Record<EdgeId, string> = {
  'cab-start': '0,1 1,0',
  'cab-end': '0,0 1,1',
  'nose-start': '1,0 0,0.5 1,1',
  'nose-end': '0,0 1,0.5 0,1',
};

/**
 * One slanted end: the box itself is cut there (see the CSS), and this draws the cut's edge as a
 * line. The line runs along the cut, so half of it falls outside the box and is clipped away —
 * which is why the CSS gives it twice the stroke.
 */
const Edge = ({ edge }: { readonly edge: EdgeId }) => (
  <svg
    className={styles.edge}
    data-edge={edge}
    aria-hidden="true"
    viewBox="0 0 1 1"
    preserveAspectRatio="none"
  >
    <polyline points={edgeLines[edge]} />
  </svg>
);

/** Keeps an empty box one text line tall without a size literal. */
const NO_TEXT = ' ';
