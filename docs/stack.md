# Stack

A rating on the phone and the next question on the laptop must refer to
the same account, queue and card history. The browser can disappear between
those two operations. Postgres owns that state.

| Layer | Choice | Reason |
| --- | --- | --- |
| Client | React, TypeScript, Vite, responsive PWA | A single interface supports touch, keyboard, dictation and installation on the home screen. |
| Hosting | Docker Compose locally or Vercel over HTTPS | Serve the built client and [FastAPI](https://vercel.com/docs/frameworks/backend/fastapi) on one origin. |
| API | Python 3.13, FastAPI, psycopg | Apply study rules, authorize access and serialize changes inside database transactions. |
| Scheduling | [py-fsrs](https://github.com/open-spaced-repetition/py-fsrs), 90% desired retention initially | Predict the next interval from a rating and the card state. Memoraize chooses eligible cards, enforces limits, and keeps the review log. |
| Storage | PostgreSQL 17 in Docker or [Neon PostgreSQL](https://neon.com/docs/connect/connection-pooling) on Vercel | Persist user data and integration credentials across requests. |
| Content | Pasted text, PDF.js, HTTPX and lxml for web pages, Obsidian Markdown and Notion | Read local files in the browser and keep source retrieval separate from draft generation. |
| Generation | [OpenAI Responses API](https://developers.openai.com/api/docs/models/gpt-6.1-terra), `gpt-6.1-terra` with high reasoning effort | One confirmed request per source. Include selected text, related cards and optional Notion images. Validate proposals before review. |
| Charts | Pydantic specifications and responsive React SVG | Derive the exercise and solution from the same numbers. No externally supplied markup or scripts. |
| Evaluation | OpenAI Responses API, `gpt-6-luna` by default with low reasoning effort | Check an answer against the current example and rubric. Only the learner records a rating. |
| Review chat | `gpt-6.1-terra` with high reasoning effort, markdown-it, Remend and KaTeX | Stream explanations with formatted text and equations in the same review. |
| Dictation | MediaRecorder and OpenAI GPT-Transcribe | Fill an editable draft from one recording. Each transcription uses the API. |
| Quality | Pytest, isolated PostgreSQL, TypeScript checks and browser tests | Exercise the actual persistence path and inspect the phone and desktop experiences. |

## Scheduling boundary

The [Anki experiments](anki.md) remain a reference for expected behavior.
The web app uses an independent scheduler so a review can commit atomically
with its history. Exact Anki queue order and short steps may differ. AnkiWeb
sync, a desktop profile, and a persistent server disk are unnecessary.

Keep all credentials outside Git. The server uses the same OpenAI API
in local development and production. The interface uses US English. The study
language controls card generation, grading and chat replies. Dates and times
use the learner’s time zone.
