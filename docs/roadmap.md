# Implementation roadmap

The six stages below describe the current single-learner release. The
[verification record](verification.md) distinguishes live checks, automated
tests and device-specific checks. See [operations](setup.md) to run the app.

The first release supports one learner on two devices. The study loop must
work without an AI subscription, a note source or microphone access. Network
access to your server is required for synchronized study.

## 1. Private account and database

- Provision a dedicated database and protect the first account from public registration.
- Version the schema. Separate account sessions, content, scheduling and provider secrets.
- Verify sign-in, sign-out, session expiry and denied access from another client.

## 2. Review engine

- Persist the independent FSRS card state. Gather due learning and review cards and admit a daily budget of new cards.
- Compute four previews at the same instant. Commit a rating once, reject stale attempts and support undo across requests.
- Exercise the day boundary, a second device and retries after a lost acknowledgment.

## 3. Study app

- Deliver a responsive home, deck library, card editor, progress view, preferences and installable shell.
- Start with sample cards or personal material. Support silent recall, typed answers, reveal, four ratings, skip, pause and undo.
- Check keyboard navigation, contrast, empty states, small screens and recovery after a refresh.

## 4. Sources and card proposals

- Import pasted text, PDF pages, public web pages, Obsidian notes and Notion pages. Track revisions and excerpts.
- Include supported Notion MCP images on demand. Generate proposals through the Responses API after confirmation with the [drafting prompt](flashcards.md). Allow editing, approval, dismissal and conflict resolution.
- Render interpretation exercises on the front and illustrations after reveal. Preserve the same data through retries, grading and undo.
- Sync changes on demand and at the selected cadence. Replaying an unchanged revision must not duplicate cards.

## 5. Evaluation and dictation

- Require confirmation for each paid generation. Keep importing notes, syncing and reviewing manually available without an API key.
- Evaluate only the current attempt. Handle transcription corrections, partial answers and abstention without changing the queue.
- Test microphone release on pause, transcript editing, explicit grading and the transition to a new question.

## 6. Delivery

- Run database, API, UI, build and provider-contract tests with synthetic content.
- Deploy the validated revision over HTTPS. Verify the real origin, session boundaries, redirects and a complete review.
- Record which checks reached live providers and which require the owner's credentials, device or consent.
