# Duty Tracker

A local macOS app for tracking on-call duty and the compensation it earns.

## Language

**On-call period**:
A continuous stretch of duty, at least one hour long, ending after it starts, and never overlapping
another **on-call period**. The period in progress, or the next one, is the current period.
_Avoid_: shift, roster, rotation

**Feed event**:
One occurrence in the incident.io calendar feed, carrying a summary and a wall-clock start and end.
_Avoid_: rotation event, calendar entry

**Feed key**:
The identity of a **feed event** across syncs: its series UID together with the occurrence's
recurrence id.
_Avoid_: event id, uid

**Imported period**:
An **on-call period** created by a calendar sync from a **feed event**, marked with the incident.io
badge. It remains an imported period after it is edited locally.
_Avoid_: synced period, calendar period

**Dismissed occurrence**:
A **feed key** whose **imported period** was deleted locally; later syncs do not import it again.
_Avoid_: tombstone, ignored event

**Calendar sync**:
One pass that reads the feed, imports its future events as **imported periods**, follows events that
moved, and reports what it skipped. It never deletes or rewrites a period the user has changed.
_Avoid_: import job, pull
