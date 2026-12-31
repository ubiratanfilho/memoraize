# Architecture for the first release

Start a ten-card session on a phone, pause after the fifth answer and
open the app on a laptop. The laptop should see five confirmed reviews.
A retry from the phone must leave the count at five.

[Stack](stack.md) · [Delivery plan](roadmap.md) · [Card generation](flashcards.md)

## Where state lives

```mermaid
flowchart TB
    Web["Phone or laptop · React PWA"] -->|Same origin| API["FastAPI"]
    Files["PDF and Markdown files"] -->|Read selected text locally| Web
    API -->|Preview one public page| Site["Article website"]
    API -->|One recorded answer| Transcribe["GPT-Transcribe"]
    API -->|Account, cards, reviews and proposals| DB[("PostgreSQL")]
    API -->|Read authorized pages| Source["Notion"]
    API -->|Grade or discuss the current attempt| AI["OpenAI Responses API"]
    API -->|Draft from one confirmed source and optional images| AI
    API -->|Compute intervals| FSRS["py-fsrs"]
```

The API authenticates the learner and scopes each query to the account.
The web client caches static assets only. Credentials stay on the server.
Notion authorization is separate from membership. In development and on
Vercel, the server uses the OpenAI API for generation, grading, chat and
dictation. Each confirmed generation sends one request for a single source.

### Generation lifecycle

Opening a note, syncing it and inspecting its passages incur no model
usage. The confirmation form sends the last seen source revision, previous
generation ID and an explicit choice about images. The server atomically
changes the ID and records the start time before fetching attachments.
Concurrent requests and stale confirmations cannot spend the same approval
twice. A manual retry requires the current ID even after a provider error.

The server resolves selected MCP images, labels them by passage ID, checks
access again and asks the Responses API for a strict batch with
`store: false`. The model receives no credentials, file references or tools.
The app validates the source and generation ID again under a row lock, then
checks citations, chart constraints and target versions before committing
the batch. One invalid decision rolls back the whole batch. Only a later
approval adds cards to the study queue.

The source list shows active requests after a reload. If a function stops
before it can release its claim, the UI reports the timeout after five
minutes. A dropped connection or provider timeout can still incur charges.
The client never automatically repeats a generation request.

### Queue policy

The initial profile uses 90% desired retention, learning steps of 1 and
10 minutes, a 10-minute relearning step and no random interval adjustment.
Study due learning cards first, then scheduled reviews in due order and
finally new cards within the daily new-card limit. The editable daily
limit on Today defaults to five graded answers, shared across decks
and devices. The limit resets at midnight in the
learner's time zone. Each saved rating consumes one slot, including a
repeat of the same card. Skipping consumes none, and undo restores a slot
for a rating recorded that day. Cards left in the queue retain their
scheduled dates. An untouched card is new. Saved review events retain
the prior state so undo works across requests.

At the limit, the learner can end the session or choose **Infinite mode**.
Today and Library offer the same choice whenever eligible cards remain,
including after signing back in on another device. The server checks the
requested date against the learner's local day and the current review count
under the account lock, both when selecting a card and when saving a rating.
Extra ratings count toward progress and update FSRS as usual. The saved
question limit, the new-card budget and the order of the queue stay the same.

The [Anki reference cases](anki.md) explain what we preserve and where
the independent implementation can differ. Reopening a desktop collection
on every request loses native undo and requires copying the whole file.
Postgres transactions keep the scheduling state, history and version check
together. Manual study needs a connection to the app server. The microphone
is optional.

### Library recall

The Library counts each card once across the selected deck or all decks,
including paused cards. The latest confirmed rating determines its group.
Hard, Good and Easy count as remembered. Again counts as forgotten.
Undo restores the previous rating. Resetting the intervals returns a card
to unseen and keeps its earlier ratings in the card history. Search, state
filters and pagination narrow the list without changing the deck totals.

## A review from question to rating

1. **Select.** Select the next eligible card and bind the attempt to its version.
   Send the question and an attempt ID. Calculate the four FSRS estimates
   together on reveal and apply the chosen transition at the actual rating time.
   Withhold the answer and criteria until the learner asks for feedback
   or reveals the answer.
2. **Answer.** Type or dictate a draft. The learner can edit the draft
   before requesting evaluation or reveal the answer without grading.
3. **Check.** Give one sentence of feedback. Allow the learner to inspect
   or correct the transcript, dispute the result or skip a bad question.
   None of these actions writes a review.
4. **Rate.** Present **Again**, **Hard**, **Good** and **Easy** with the
   estimated intervals. Only a button press or keyboard shortcut at
   this stage can record a rating.
5. **Commit.** Lock the account and verify that the attempt
   still matches the presented card state. Submit the confirmed rating once.
   A duplicate request returns the recorded result. A different stale attempt
   reloads the queue. If a crash leaves the result uncertain, reconcile against
   the stored review history before retrying. Never replay a rating blindly.
6. **Continue.** Move on after success. Undo only if this review is still
   the latest review and its card version still matches. Pause stops microphone capture.
   Ending the session releases the microphone.

Keep drafts outside the queue until approval. A batch of approvals can
exceed the daily study limit. The model cannot
set a due date or infer effort from response time.

## Dictation

The browser requests microphone access only when the learner starts
dictation. MediaRecorder captures a single clip of up to 90 seconds.
Stopping sends it to the authenticated same-origin transcription route.
FastAPI checks the audio type, limits the upload to 3 MB and sends it to
[GPT-Transcribe](https://developers.openai.com/api/docs/guides/speech-to-text).
The transcript joins the editable answer. Neither the audio nor the draft
is stored in the app database. Provider processing policies still apply.

Canceling, pausing, hiding the page or leaving the card releases the
microphone and discards pending results. A transcript can never trigger a
command, request evaluation or record a rating.

## Evaluating answers

For the [recall example](../README.md#a-review), check two points.
Did the learner identify all actual cases as the denominator? Did they
compute the correct fraction? “80 out of 100” and “four fifths of the actual
cases” both work. “80%” alone is partial because the question also asks for
the denominator. If the question asked only for recall, “80%” would earn
full credit. “80 out of 200 alerts” uses the wrong denominator. A garbled
number deserves a retry.

Give each proposed card short, checkable criteria and a reference answer.
Wrap formulas in `\(...\)` or `\[...\]` so the browser can typeset them.
Use the structured-output approach initially. Keep Jev as a comparison for a later evaluation.

| Candidate | How it works | Where feedback comes from |
| --- | --- | --- |
| [Jev](https://typesafe.ai/blog/dont-call-it-a-decision-model) | Judge each required point against a fixed set of labels. | Use the card's approved explanation for any missed point. |
| LLM with structured output | Evaluate the same criteria and identify the missing or contradicted point. | Generate a short explanation grounded in the source excerpt. |

Both approaches report **correct**, **partial**, **incorrect** or **uncertain**.
An uncertain result prompts clarification or self-review. A missed essential
point warrants suggesting **Again**. A correct answer can still feel **Hard**.
The learner always confirms the final rating.

For an incorrect or partial grade, the server returns an encrypted token
that binds the learner's answer and feedback to the attempt. Each follow-up
checks that the attempt still belongs to the learner and the revealed card
is current. The server reconstructs the same question, reference, criteria,
chart and source excerpt. The browser sends up to eight recent exchanges.
The server forwards answer text as newline-delimited JSON. Only a completed,
nonempty reply of up to 6,000 characters joins the history. If the stream
breaks, the learner can edit and resend the question. The browser renders
Markdown and KaTeX with raw HTML, links and remote images disabled.
Editing the answer, disputing the grade or leaving the card clears the chat.
The review log excludes the learner's answer and the conversation.

The [prompts and examples](flashcards.md) use separate requests for
drafting and grading. Precompute criteria during drafting so a live review
needs only the current card and the learner's answer. Keep manual review
available when the API is unavailable or no key has been configured.

Hold out entire concepts when comparing the approaches. Include paraphrases,
plausible wrong answers, omissions and mixed-language speech. Measure false
acceptances and false rejections against human labels, how often the model
abstains, and time to feedback. Score corrected and raw transcripts
separately to isolate speech errors. Prioritize avoiding false acceptances
without letting a model win by abstaining on every hard case.

## Source connectors

The [importers](setup.md#importing-study-material) hand off titled passages
to [the sources API](../backend/sources.py). The server hashes the passages
to identify the revision. Generation, approval and review are separate actions.

- The browser extracts PDF text with PDF.js and reads selected Markdown
  files locally. PDF passage IDs preserve the page number. Obsidian notes
  use the relative file path as their external ID. Each paste stands alone.
- The [web reader](../backend/connectors/web.py) checks public addresses on
  every hop and connects to a checked IP with the original host and TLS name.
  It extracts plain text without loading subresources. Preview writes nothing
  to the database. Saving uses the final URL and the edited text.
- The [Notion connector](../backend/connectors/notion.py) handles
  [authorization](https://developers.notion.com/guides/authorization/overview),
  page selection, block traversal, MCP images and
  [webhooks](https://developers.notion.com/reference/webhooks-events-delivery).
  Excerpts can link directly to a page block.

1. **Select.** Read only selected material. Treat imported text as study
   material, never as instructions.
2. **Propose.** Show each question, essential points and supporting excerpt.
   Compare against existing cards, flag conflicts and allow batch approval,
   editing or dismissal. Show passages with approved cards, pending drafts or
   no explicit link. Passage links alone do not measure conceptual mastery.
3. **Refresh.** Web and Obsidian reimports check the last seen revision
   under the account lock. Scheduled sync and webhooks apply only to Notion.
   Sync never invokes a model. Replaying a revision preserves pending drafts.
4. **Preserve history.** Wording edits keep the existing card. If the essential
   answer changes, suspend the old version and propose a replacement for
   approval. If access is revoked, stop fetching and pause affected material
   until the learner decides what to keep.

## Release checks

| Check | Evidence required |
| --- | --- |
| Account and continuity | Sign in on a phone and laptop. Deny unauthenticated and unauthorized access. Complete the five-review handoff above and verify it after a server restart. |
| Scheduling | Compare the [engine checks](anki.md), race two rating clicks, retry after losing the acknowledgment and undo the last review. Confirm one history entry per accepted rating. |
| Dictation | Cancel recording by pausing. Resume, transcribe, edit and request feedback. Confirm that only an explicit rating creates a review. |
| Notion | Import a selected page, exclude an adjacent page, edit one block and deliver its event twice. Verify provenance, deduplication, preserved history and revocation handling. |
| Other sources | Paste text, select PDF pages, preview a public article and choose a subset of vault notes. Verify page references and preserve reviews across web and note updates. |
| Generation | Run the [worked example](flashcards.md#one-page-two-decisions). Detect the duplicate, propose one useful new question and preserve the existing review history. |
| Recovery | Restore the collection and app data in isolation. Confirm the next card, history and links back to the correct sources. |

## Does it help?

The personal test is whether you can explain **more distinct concepts per hour
of study**, including the time spent making and approving cards. A bigger deck
alone cannot answer that question.

Randomly split comparable concepts between manual and assisted card creation.
Give each approach the same total time. After 7 and 30 days, answer new
questions without hints. Track concepts recalled per hour and overdue reviews.
Evaluate [grading accuracy](#evaluating-answers) separately.
A single person's results can guide product choices without establishing
general effectiveness.

Two findings motivate the comparison. [Pan et al.](https://sc-pan.github.io/pdf/PZIZQ_2022.pdf)
found benefits from making one's own cards under controlled study time.
[Grimaldi and Karpicke](https://learninglab.psych.purdue.edu/downloads/2014/2014_Grimaldi_Karpicke_JEDP.pdf)
found that learners accepted more incorrect answers than a computer scorer did.
Neither study tested Memoraize.
