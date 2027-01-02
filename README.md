# Memoraize

Turn your notes into flashcards, answer in your own words and decide how
hard it was to remember. [FSRS](docs/anki.md#shipped-scheduler) schedules the
next review. Each installation has one learner and its own PostgreSQL database.

[Bring your own material](docs/setup.md#importing-study-material) by pasting text,
selecting PDF pages, entering a public URL or choosing notes from Obsidian or Notion.

[Try a card](#a-review) · [Run locally](#quick-start) · [How it works](docs/architecture.md) · [Contribute](CONTRIBUTING.md) · [AGPLv3](LICENSE.txt)

The interface is in English. In **Settings**, choose **Portuguese (Brazil)**
or **English (US)** as your **Study language** for card generation, grading
and chat replies.

![Memoraize in dark mode. One review completed, four cards left today and three starter decks.](docs/screenshots/overview.jpg)

## A review

Try this card from the Machine Learning deck before looking at the answer.

> A model caught 80 of 100 actual fraud cases and raised 200 alerts.
> What was its recall? Which total did you divide by?

<details>
<summary><strong>Reveal the answer and see the next review times</strong></summary>

**80%.** Divide the 80 cases caught by all 100 actual cases.
Dividing by the 200 alerts gives 40% precision.

<p align="center">
  <img src="docs/screenshots/recall.jpg" width="39%" alt="A learner types 80% and identifies the 100 actual fraud cases as the denominator.">
  <img src="docs/screenshots/recall-answer.jpg" width="39%" alt="The reference answer confirms 80% recall. The next review is in 1 minute for Again, 5 minutes and 30 seconds for Hard, 10 minutes for Good or 8 days for Easy.">
</p>

Suppose you got it right after a long pause. **Hard** would bring
this new card back in 5 minutes and 30 seconds. If you needed the answer to
remember the denominator, choose **Again**. In this example that
means 1 minute. Only your rating changes the schedule.

If you answered “40%” and used **Grade with AI**, choose **Ask AI** to ask
“Why divide by 100?” The chat already has the card, your answer and the
feedback. Replies stream into the review with formatted text and equations.
You can follow up until you leave the card or edit your answer.

Once the reference answer appears, choose **Delete card** to permanently
delete the card and its review history. Confirm to continue with the next
card without recording a rating. To keep the history, use **Remove** in
the Library instead.

</details>

## Quick start

Use Docker with the Compose plugin, a POSIX shell and OpenSSL. No Notion
account or OpenAI key is needed to try all 12 sample cards.

```sh
git clone https://github.com/ubiratanfilho/memoraize.git
cd memoraize
./start.sh
cat .env.docker/invitation
```

1. Open [127.0.0.1:8000](http://127.0.0.1:8000). Paste the private code
   into **Invitation code** and create the owner account.
2. Choose **Try 12 sample cards**, then **Start review**.
3. Type an answer or recall it silently. Choose **Show answer** and
   rate your recall with the buttons or keys **1–4**.
4. The review stops after five ratings by default. Choose **Infinite mode**
   to keep going now or return to **Today** later that day. It ends when
   you run out of due reviews and new cards allowed by **Settings**.
   Use **Edit limit** on Today to change the daily limit.

Run `docker compose down` to stop. Run `./start.sh` again to resume.
Keep the data volume and `.env.docker/` private and backed up.

[Setup and backups](docs/setup.md) · [Develop without Docker](docs/setup.md#local-development) · [Host over HTTPS](docs/setup.md#production-operations)

## What leaves your server?

| When you… | What happens |
| --- | --- |
| Write cards, paste text, import `question :: answer` pairs or review manually | The app uses your own server and database. |
| Select PDF pages or Obsidian notes | Your browser reads the files locally. Your server saves the selected text, title, page numbers or relative note paths. |
| Preview a web page | Your server requests the public URL without your browser cookies. You can edit the extracted text before saving it with the final link. |
| Connect Notion | You authorize access and choose pages to import. Sync refreshes selected sources. |
| Generate cards with AI | After confirmation, the server sends the selected material, optional images and related cards to OpenAI. You can edit or reject suggestions before they enter your deck. |
| Dictate or ask for feedback | OpenAI receives the recording for transcription or the card context and your answer for grading. The app does not save recordings. |
| Send a follow-up after grading | OpenAI receives the card context, your answer, the grade and feedback, your question and up to eight previous exchanges. Memoraize keeps the chat in memory only. |

AI features use your own paid API key. Importing notes and scheduling
reviews never trigger a model call. Read the [provider setup](docs/setup.md#ai-features)
and [data flow](docs/architecture.md) before connecting personal material.

## Inside the project

- [Review engine](backend/study.py) and [Anki comparisons](docs/anki.md) cover
  daily limits, scheduling, undo and simultaneous reviews on two devices.
- [Prompts and examples](docs/flashcards.md) show how the app handles source
  excerpts, duplicate proposals, chart exercises and partial answers.
- [Study design](docs/architecture.md#does-it-help) describes how to compare
  manual and assisted card creation under the same time budget.
- [Stack](docs/stack.md), [roadmap](docs/roadmap.md) and [verification notes](docs/verification.md)
  document the implementation and what has been tested.

This is a personal project maintained as time permits. Contributions are
welcome. There is no hosted sign-up or support commitment.
See [how to contribute](CONTRIBUTING.md) or [report a security issue privately](SECURITY.md).

## License

Copyright © 2026 Ubiratan da Motta and contributors.
Memoraize is licensed under the [GNU Affero General Public License, version 3 only](LICENSE.txt).
See [third-party notices](THIRD_PARTY.md) for dependencies, fonts and icons.
