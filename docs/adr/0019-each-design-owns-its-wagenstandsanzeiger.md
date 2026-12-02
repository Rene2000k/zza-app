# ADR-0019 — Each design owns its Wagenstandsanzeiger; the rules about the train stay shared

- **Status:** accepted
- **Deciders:** maintainer
- **Date:** 2026-11-27

## Context and Problem Statement

ADR-0009 drew the line between shared display code and a design: a shared block exists only where
it owns a mechanism a design must not re-implement, and it named the coach strip — the
Wagenstandsanzeiger — as one of those mechanisms, next to the running message line and text
fitting. Accordingly there is one shared Wagenstandsanzeiger that every design places: one grid
column per coach, all of equal width, the Bahnsteigabschnitt letters spanning the columns of their
coaches, a control car's or power car's cab drawn as a slanted end, a locomotive slanted at both
ends. A design adjusts it through CSS custom properties (box width, gap, slant depth), through the
`data-*` attributes the block puts on each coach, and through one variant prop, `coachLabel`, which
chooses whether a box prints the coach's class or its number.

The block was built against the V4 generation, and it reproduces V4 faithfully. The V3 generation
does not draw a Wagenreihung that way:

- Its field is a single module wide (module 1, about 205 canvas px against V4's 880 px). For lack of
  room it does **not show every coach on its own**: coaches are grouped.
- A box prints the coach's class, not its number. The block can already do this (`coachLabel`), but
  that does not help when the boxes themselves are not one per coach.

"One box per coach" is the structure of the shared block, not a detail of its look. Making it
express V3's grouping means a second layout inside the block, selected by another variant prop —
exactly the per-generation switch ADR-0009 set out to avoid (its rejected O01), only confined to
this one block. Every further generation would widen that switch again.

At the same time, part of the block is not drawing at all but facts about the train, which any
generation's Wagenstandsanzeiger needs: which end a control car's or power car's single cab faces
(at either end of the train outwards, at a coupling towards the neighbour that has a cab), which end
a part-first-class coach has its first class at (towards the first class next to it), and which
consecutive coaches stand in the same Bahnsteigabschnitt. These must not drift between designs.

The question: where does the Wagenstandsanzeiger live, and what of it stays shared?

## Decision Drivers

| ID  | Driver                                      | Why it matters                                                                                              |
| --- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| D01 | Faithful reproduction of each generation    | V3 groups coaches; a shared one-box-per-coach structure cannot show that without being bent                 |
| D02 | Rules about the train must not drift        | Cab direction, first-class side and section runs are facts about the Wagenreihung, decided once             |
| D03 | Shared code free of per-generation switches | The principle of ADR-0009: a switch makes each design a possible cause of another design's defect           |
| D04 | Cost of a design's Wagenstandsanzeiger      | Box shapes and slanted edges took real work; a design should not pay for parts it does not need differently |
| D05 | Testable without React                      | The rules are cheaper and more precisely tested as functions than through rendered markup                   |

## Considered Options

| Option                                                                        | D01   | D02 | D03 | D04   | D05 |
| ----------------------------------------------------------------------------- | ----- | --- | --- | ----- | --- |
| **O01** — Keep the shared block, add a grouping variant                       | Undec | Pro | Con | Pro   | Con |
| **O02** — Each design owns its Wagenstandsanzeiger, rules as domain functions | Pro   | Pro | Pro | Undec | Pro |
| **O03** — Each design owns its Wagenstandsanzeiger including the rules        | Pro   | Con | Pro | Con   | Con |

## Decision Outcome

Chosen: **O02**. This supersedes the coach-strip clause of ADR-0009; the rest of ADR-0009
stands, and O02 is that ADR's own rule applied consistently — mechanism shared only where no
generation renders it differently, facts as pure functions.

- The rules about the train become pure functions of the domain model (`domain/formation.ts`):
  `cabEnd` — the end a vehicle with one cab has it at, `'start' | 'end'`; `firstClassSide` — the end
  a part-first-class coach has its first class at; `sectionRuns` — consecutive coaches in the same
  Bahnsteigabschnitt. They speak in the same `'start' | 'end'` terms as the Fahrtrichtung, not in
  drawing terms.
- The Wagenstandsanzeiger as it exists moves into the V4 design unchanged in look: its markup, its
  CSS, the slanted-edge drawing. `coachLabel` goes; V4 prints the coach number.
- V3 has no Wagenstandsanzeiger until its own is built on the same domain functions.
- The debug design, which exists to inspect data, shows the Wagenreihung as text instead.
- Shared pictograms (knife and fork for a restaurant coach) stay shared under ADR-0013.

**Trade-off accepted: D04.** A design that wants a Wagenstandsanzeiger writes its own markup and
CSS, including the slanted cab ends if it has them. That is acceptable because the expensive part —
deciding which end a cab faces, where first class sits — stays shared, and because the drawing is
exactly the part that differs between generations.

**Consequences.** Adding a generation's Wagenstandsanzeiger no longer touches any other design.
The failure mode is drift in the other direction: two designs re-deriving a fact about the train in
their markup — say, a second idea of which end a cab faces. That shows up as duplicated logic in
review, and the answer is a domain function, not a shared component. Should several generations
turn out to draw the strip identically after all, the drawing can be shared again among exactly
those designs; O01 remains the fallback only for a variation that is truly a detail, not a
structure.

## Pros and Cons of the Options

### O01 — Keep the shared block, add a grouping variant

The block stays in the shared set and gains a prop choosing between one box per coach and grouped
boxes, next to `coachLabel`.

| ID  | Driver                     | Assessment                                                                                  |
| --- | -------------------------- | ------------------------------------------------------------------------------------------- |
| D01 | Faithful reproduction      | Undec — works if V3's grouping fits a variant; the grouping rule is not yet known in detail |
| D02 | No rule drift              | Pro — everything sits in one block                                                          |
| D03 | No per-generation switches | Con — the grouping prop is a second layout inside the block, chosen per generation          |
| D04 | Cost per design            | Pro — a design passes props                                                                 |
| D05 | Testable without React     | Con — the rules stay inside the component and are only reachable through rendering          |

### O02 — Each design owns its Wagenstandsanzeiger, rules as domain functions

Designs draw the Wagenstandsanzeiger themselves; the facts about the train are pure domain
functions all of them call.

| ID  | Driver                     | Assessment                                                                                |
| --- | -------------------------- | ----------------------------------------------------------------------------------------- |
| D01 | Faithful reproduction      | Pro — a design is free to group, label and shape boxes as its generation does             |
| D02 | No rule drift              | Pro — the rules live in functions every design calls                                      |
| D03 | No per-generation switches | Pro — nothing shared knows a generation exists                                            |
| D04 | Cost per design            | Undec — markup and CSS per design, but the derivations that took the work come ready-made |
| D05 | Testable without React     | Pro — the rules are plain functions                                                       |

### O03 — Each design owns its Wagenstandsanzeiger including the rules

The whole block, rules included, moves into V4; V3 later writes its own from scratch.

| ID  | Driver                     | Assessment                                                               |
| --- | -------------------------- | ------------------------------------------------------------------------ |
| D01 | Faithful reproduction      | Pro — total freedom                                                      |
| D02 | No rule drift              | Con — cab direction and first-class side exist once per design and drift |
| D03 | No per-generation switches | Pro — trivially                                                          |
| D04 | Cost per design            | Con — each design re-derives the same facts about the train              |
| D05 | Testable without React     | Con — the rules end up inside components again, once per design          |
