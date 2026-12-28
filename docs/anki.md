# Reviewing with Anki

Suppose you recall the right formula after a long pause. Choose **Hard**.
If you remembered the wrong denominator and only recognized the right one
after seeing the answer, choose **Again**. Both experiences may feel difficult,
but only the first counts as successful recall.

## What the learner chooses

Anki calculates the estimated next interval for each choice from the current
card state. The learner rates recall. Scheduling a card for an arbitrary date
is a separate action.

| Key | Rating | Use it when |
| --- | --- | --- |
| 1 | Again | You forgot the answer or missed an essential point. |
| 2 | Hard | You recalled it correctly without help, with considerable effort. |
| 3 | Good | You recalled it correctly with normal effort. |
| 4 | Easy | You recalled it correctly and effortlessly. |

FSRS counts **Hard** as a successful review. If you needed a hint to retrieve
an essential point, Memoraize should suggest **Again**. If the microphone
failed, the question was ambiguous or a call interrupted you, retry or skip
without recording a rating.

## Observed intervals

On December 25, 2026, we ran the [headless Anki 26.11 package](https://pypi.org/project/anki/26.11/)
on temporary collections with synthetic cards. We also tested
[ts-fsrs 6.0.1](https://github.com/open-spaced-repetition/ts-fsrs/releases/tag/v6.0.1) on Node.js 26.7.
These checks used no personal profiles or AI services.

We enabled FSRS explicitly in Anki. In the TypeScript library we selected
`FSRS-6` explicitly because version 6.0.1 of the package defaults to FSRS-7.
The package and the memory model have independent version numbers.

The reference profile used 90% desired retention, learning steps of 1 and
10 minutes, and a 10-minute relearning step. The TypeScript run used
`enableShortTerm: true`, `allowModelOverride: false` and `enableFuzz: false`.
We compared nominal scheduled delays in seconds before display rounding.

| State before answering | Rating preview | Anki 26.11 | ts-fsrs 6.0.1 |
| --- | --- | ---: | ---: |
| New | Again | 60 s | 60 s |
| New | Hard | 330 s | 330 s |
| New | Good | 600 s | 600 s |
| Second learning step, after Good | Hard | **600 s** | **330 s** |

Each sequence ran on ten independent cards per engine. The last row differed
in all ten runs. After the first learning step, Anki repeats the current step
on **Hard**. The [upstream tests](https://github.com/ankitects/anki/blob/26.11/rslib/src/scheduler/states/steps.rs#L107-L123)
cover this behavior.

This result motivates separate checks for Memoraize’s queue and FSRS model. It
identifies a difference in short learning steps and says nothing about which
implementation improves retention. The queue can bring a card forward, and
longer intervals can vary because of scheduling randomness.

## Study queue

The memory model estimates how well a card is remembered. Anki also decides
which eligible card appears next. We tested that decision in ten temporary
collections using one deck per collection, default ordering and a 20-minute
learn-ahead window.

Each deck contained 15 independent cards. Four were new, six reviews were
due today or overdue, one review was due tomorrow, one learning card had
crossed the day boundary and three were in same-day learning. The last three
were due 90 seconds ago, in 7 minutes 30 seconds and in 45 minutes.

All ten queues had the same properties.

1. The overdue same-day learning card came first.
2. New cards and the interday learning card appeared among reviews. The six
   reviews kept their relative order from oldest due date to today's date.
3. The card due in 7 minutes 30 seconds came last. The card due in 45 minutes
   and tomorrow's review were absent, leaving 13 cards in the queue.

In a separate deck with 23 new cards, the default daily limit admitted 20.
After one **Good** rating, 19 new cards and one learning card remained. The
newly studied card followed the remaining new cards in the returned queue.

## Review integrity

In ten fresh collections we previewed all four ratings, applied **Good**,
replayed the same answer and applied **Hard** at the next step. Previewing
made no review entry. Anki rejected the stale replay, leaving one entry.
The next rating created a second entry. Undo restored the previous step
and one entry. Redo restored both entries.

## Shipped scheduler

The web app uses py-fsrs 6.3.4 with fuzzing disabled. With a fresh card and
90% target retention, its four measured intervals were 60, 330, 600 and
691,200 seconds. The last value is eight days. At the second learning step
after **Good**, **Hard** returned 600 seconds. A lapse on the first
scheduled review of an easy card returned a 600-second relearning delay.
[Regression tests](../tests/test_study.py) check these cases and a new-card
budget reset at midnight in São Paulo.

Memoraize prioritizes due learning and relearning cards, then due reviews
in chronological order, then new cards within a shared daily budget.
It waits for the scheduled time of each learning card. Anki's learn-ahead
window, sibling burying, nested decks and profile optimization are outside
this comparison. See the [release checks](verification.md) for the observed
behavior across two sessions and simultaneous rating inputs.

## References

- [Rating buttons, estimates and scheduling randomness](https://docs.ankiweb.net/manual/studying)
- [Learning steps, daily limits, ordering and FSRS](https://docs.ankiweb.net/manual/deck-options)
- [Queue order in Anki 26.11](https://github.com/ankitects/anki/blob/26.11/rslib/src/scheduler/queue/mod.rs#L141-L148)
- [Queue interleaving in Anki 26.11](https://github.com/ankitects/anki/blob/26.11/rslib/src/scheduler/queue/builder/mod.rs#L184-L256)
