# Codex creation and composer correction

- Moved the attachment button out of the textarea row into the bottom row, to
  the left of the model/effort controls. Text input occupies the full width.
- Reproduced a queued first message with `Session not found`: the shared backend
  had created the thread, but the readonly SQLite index had not materialized it.
  Metadata reads now fall back to that same backend only on a native-store 404.
  The model lookup uses the same fallback.
- This backend rejects `includeTurns:true` with `list_turns is not supported yet`.
  This no longer marks a reachable thread offline. Metadata reads retry without
  turns; transcript-derived execution errors remain available.
- Already-loaded shared threads no longer go through an unnecessary resume before
  queueing. Resume is attempted only if the live thread is missing/not loaded;
  failure before queue submission is classified not-sent.
- A real Pokite HTTP create with `gpt-6-astra`, low effort and a no-tool test prompt
  returned the expected assistant marker. The test session was archived afterward.
- The previous queued user message became uncertain after the older resume path
  failed. It has not been automatically replayed or removed.
- Chromium and WebKit attachment/upload checks passed at 320, 390 and 1280 px,
  including alignment with the model row and full-width textarea. Production build
  and Node regression suite passed. No Codex Desktop restart/configuration change.
