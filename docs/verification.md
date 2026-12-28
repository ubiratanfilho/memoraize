# Release verification

## Self-hosted release · December 28, 2026

- Built the app from a clean copy using Docker Compose with Node 24,
  Python 3.13 and PostgreSQL 17. The web port bound to loopback and
  PostgreSQL had no published port. The app ran as a non-root user
  and its database role had no superuser privileges.
- Verified one-owner registration, rejection of a wrong invitation,
  12 sample cards, a review, a repeated rating, undo and logout. Recreating
  the containers preserved the credentials, account and cards.
- Ran 68 backend tests on a separate disposable PostgreSQL database and
  24 frontend tests. Checked the interface in light and dark themes at
  desktop and phone sizes. Screenshots use sample content. No live Notion
  connection or paid AI request was needed for these checks.

Earlier checks below concern the original hosted installation and use
synthetic study material. They do not verify another installation.

## Hosted API generation · December 26, 2026

- Verified the outbound request using a simulated HTTP provider. One
  confirmed page with nine MCP images produced one high-effort Terra request.
  Turning images off skipped both file retrieval and image passages.
- Two authenticated browser sessions observed the same in-flight request.
  Concurrent submissions and a delayed replay produced no second model call.
  Changed notes, invalid evidence, permission errors, rate limits, incomplete
  responses and timeouts left the batch unapplied.
- In a 390-pixel browser viewport, a reload during a local simulated
  generation showed progress, then a proposal linked to the selected note.
  The proposal did not enter the study queue. The release checks did not make a
  paid request or generate proposals from private study material.

## Open tabs across deployments · December 26, 2026

- The app compares the deployed API identifier with the build loaded in the
  tab on ordinary requests. When they differ, an update notice offers an
  explicit reload. An active review defers the notice until the learner exits.
- A local browser test switched between two builds on the first review
  request. The review remained usable, the notice appeared on return to Today
  and reloading preserved the login and dismissed the notice. Automated
  checks covered existing and unknown error codes without replaying writes.

## API and database cleanup · December 26, 2026

- A simulated Notion connector delivered an inline image. Generation
  with images disabled rejected a citation to the excluded image. With
  images enabled, the approved exercise linked back to the correct block.
  The app stored no image bytes. Tests also covered size limits, revocation,
  manual edits, grading and undo.
- In an isolated PostgreSQL database with migrations 001–005, a synthetic
  account imported a note, created a proposal and recorded a review. Running
  the migration command twice removed only the obsolete voice preference.
  The account, session, decks, cards, source, proposal, attempt and review
  retained all other values. The test suite also ran on a fresh database.
- Earlier mobile checks displayed all five chart types at 390 CSS pixels.
  Explanations stayed hidden until reveal.

## Earlier release results · December 25, 2026

| Area | Check and result |
| --- | --- |
| Private release | The Vercel production domain served the React client, manifest, worker and FastAPI endpoints over HTTPS. Anonymous study and cron requests returned 401. |
| Neon | A temporary account on the hosted app created a note and approved a proposal. Two authenticated sessions agreed on five reviews. Undoing one changed both counts to four. The same rating sent twice produced one entry. |
| OpenAI text | One live generation from a short note on the median produced one grounded question and two criteria. A separately worded answer received the correct verdict. Only the subsequent rating wrote a review. |
| Notion | The live service accepted OAuth client registration. The app generated the expected HTTPS redirect and PKCE challenge and handled cancellation. Mocked tests exercised a successful code exchange, selected page import, nested blocks, access loss, verified webhooks, duplicate events and weekly reconciliation. |
| Saved views | API tests used synthetic paginated responses for MCP and REST. In the browser, a local build with a simulated Notion view kept a selection across batches. The server read only the first and third of three notes, as selected. Import produced two sources and zero proposals. |
| Browser | The browser completed local sign-up, sample onboarding, text entry, reveal, rating, undo, keyboard review, note import, batch approval, manual card creation and preference updates. Checked small phone layouts including 320 and 390 CSS pixels and a desktop layout. |
| Recovery | Restored a PostgreSQL dump of synthetic local data into another database. Card counts, the next card and version, one review, a source and two source references matched. |

The temporary hosted member was removed with a condition matching only
the test identity. The database then had zero members, sessions, cards,
reviews, proposals, sources and OAuth states. The public session endpoint
reported that the owner's initial registration was available.

## Repeatable tests

Run the [setup instructions](setup.md#checks) against a disposable
PostgreSQL database. The Python suite covers accounts, scheduling, retries,
cross-device conflicts, the daily reset, token protection, source updates,
generation concurrency, approval and provider contracts. Vitest exercises
dictation with a simulated recorder and transcription service. The review
test pauses mid-recording, resumes without reopening the microphone, edits
the returned transcript and confirms that two competing ratings submit only
one request. API tests verify audio type and size limits and confirm that
dictation leaves the review count unchanged.

## Device and workspace checks

- Actual microphone permissions, noise and interruption by phone calls
  must be tested on the owner's phone. Keep
  the app visible. Screen-lock and background capture are outside this release.
- The owner must grant Notion access and choose pages. No private workspace
  was connected for the release test. The periodic job was exercised with
  a controlled clock or timestamps and simulated Notion data.
- The FSRS implementation is independent. Queue order, learning ahead and
  rounding can differ from desktop Anki. See the [comparison](anki.md).
- The app serves one owner. It has no public registration, billing or
  offline study queue. API usage is billed by the provider.
