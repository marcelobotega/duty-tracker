# Calendar sync imports feed events as on-call periods

The incident.io calendar feed stays read-only, but its future events now become **on-call periods**
automatically instead of waiting in a suggestion queue. Identity is the **feed key** stored on the
period; the last range the feed supplied lets a sync follow a rescheduled event only while the
period is untouched, and deleting an imported period records its feed key as a **dismissed
occurrence** so it is never re-imported. The badge means "came from the calendar", not "still in
sync".

## Considered Options

- **Staged suggestions** instead of automatic creation: rejected because it is a second, mostly
  empty inbox with its own accept and dismiss rules on top of the period list.
- **Matching by start and end time** instead of a feed key: rejected because it breaks when an
  event moves, and around clock changes.
- **Deleting or rewriting periods when the feed drops them**: rejected because a sync must never
  destroy or silently overwrite local work.

## Consequences

`on_call_period` gains the feed key, the last-fed range and a dismissed-occurrence record
(migration 005). The ICS parser must expose the UID and recurrence id, and drop cancelled events, so
a cancellation reads as "not in the feed" rather than "deleted". The sync runs at launch, after the
URL is saved, on manual refresh, and hourly while the app is open; the feed pane shows the last run.
