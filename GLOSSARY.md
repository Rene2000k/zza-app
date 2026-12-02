# ZZA-Display

A recreation of the German railway (DB) platform departure display (Zugzielanzeiger, ZZA). These are
the domain terms the project uses. The German railway term is the canonical one in conversation and
documentation; _Code_ names the one English word that stands for it in identifiers, so each term has
exactly one name in the code.

## Coach sequence

**Wagenreihung**:
The order of the coaches of one train as they stand along the platform, from the end of
Bahnsteigabschnitt A, with each coach's number, class and features.
_Code_: `formation` (`TrainFormation`)

**Wagenstandsanzeiger**:
The part of the display that shows a train's Wagenreihung against the Bahnsteigabschnitte.
_Code_: `formationDisplay`

**Bahnsteigabschnitt** (Abschnitt):
A lettered stretch of a platform (A, B, C, …) that travellers use to find where their coach stops.
_Code_: `section`

**Zugspitze**:
The end of the train that leads in its current direction of travel.
_Code_: `front`

**Fahrtrichtung**:
The end of the platform the Zugspitze points to: the end of Bahnsteigabschnitt A, or the other one.
Where a Wagenreihung is placed without a known platform, the Zugspitze stands at the end of A.
_Code_: `directionOfTravel`

**Richtungswechsel**:
A stop where the train reverses, so that its former rear end becomes the Zugspitze.
_Code_: `reversal`

**Planmäßige Wagenreihung**:
The Wagenreihung a train is timetabled to run with over a period, not necessarily the one it runs
with today.
_Code_: `scheduled` (as the formation's accuracy)

**Tagesaktuelle Wagenreihung**:
The Wagenreihung of the train actually running today.
_Code_: `actual` (as the formation's accuracy)

## What a display says about a train

**Meldung**:
A text the data source delivers about a train, such as a delay cause, a disruption report or a
quality message about the train itself.
_Code_: `message` (`BoardMessage`)

**Qualitätsmeldung**:
A Meldung from the source about the train's own quality: its coach order, missing coaches,
bicycles, catering, accessibility, occupancy, a bus replacing it.
_Code_: `QualityMessage`

**Hinweis**:
A statement a display derives from the train's own state rather than receiving it from the source:
it is cancelled, it is a replacement, it splits at a stop, it leaves from another platform today, its
route differs from the timetable.
_Code_: `notice` (`TrainNotices`)

**Laufzeile**:
The field of a display in which Meldungen and Hinweise run as scrolling text, one after another.
The scrolling itself is the Laufschrift mechanism the field uses.
_Code_: `runningLine`
