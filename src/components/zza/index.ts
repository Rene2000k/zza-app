/**
 * What every display shares — and nothing more (ADR-0009).
 *
 * A block lives here only when it owns something a design must not re-implement: a
 * mechanism (the running line, squeezing text to fit, the pictograms) or a
 * rule that belongs to the domain, such as which pictograms a halt change gets (ADR-0013). Every choice between several true renderings — whether a field
 * states "+7" or "10:57", the wording of a hint, which parts a row has and in what order —
 * belongs to the design, which builds it from the formatters here and from the domain
 * functions (`selectViaStops`, `headlineStation`, `delayMinutes`, `displayableMessages`,
 * `isSamePlatform`). Timing mechanisms — rotation and blinking — sit with the other hooks.
 *
 * The Wagenstandsanzeiger is not among them: generations draw it too differently, so each
 * design owns its own, built on the domain's rules about the train (ADR-0019).
 *
 * The blocks take their look from wherever a design places them: they inherit font and
 * colour rather than naming their own.
 */
export { FittedText } from './FittedText';
export { Marquee } from './Marquee';
export { Pictogram } from './Pictogram';
export type { PictogramId } from './Pictogram';
export { Ticker } from './Ticker';
export { formatClockTime, formatDelay } from './format';
export { haltChangePictograms } from './haltChangePictograms';
