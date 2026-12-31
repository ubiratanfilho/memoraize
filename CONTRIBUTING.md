# Contributing to Memoraize

Memoraize is a personal study tool for one learner per installation. The
maintainer reviews contributions as time permits. A small fix, a clearer
example or a reproducible bug report is welcome. For a substantial change,
open an issue first to discuss the study workflow it would improve.

## Reproduce a problem

Use a fresh local account and the 12 sample cards. Include the steps, the
expected and actual result, your browser and the revision you tested.
Describe a scheduling problem with the initial card state, rating sequence
and time zone. Use invented examples for notes and answers. Follow the
[security policy](SECURITY.md) for private reports.

## Find the code

Start at [the React entry point](src/main.tsx) for navigation or
[the FastAPI entry point](api/index.py) for route registration.
Today, Progress and Settings each fit in a single file in [`src/`](src/).

| Area | Where to look |
| --- | --- |
| Sign-in and onboarding | [Account](src/account/) |
| Decks, cards and review history | [Library](src/library/) |
| Importers and card suggestions | [Sources](src/sources/), including the [Notion picker](src/sources/notion/) |
| Review sessions, dictation and chat | [Study](src/study/) |
| Shared controls, charts and math | [Components](src/components/) |
| Source processing | [Sources API](backend/sources.py), [Notion](backend/connectors/notion/) and [web](backend/connectors/web.py) connectors |

Keep frontend tests next to the code they exercise and Python tests in
[`tests/`](tests/). The [style entry point](src/styles/index.css) sets the
cascade order, with responsive rules last.

## Make a change

1. Fork the project and create a branch from `main`.
2. Follow the [local development guide](docs/setup.md#local-development).
   Create a separate disposable database ending in `_test`. The backend
   tests truncate its tables.
3. Keep the change focused. Add a regression test for a behavior change.
   Use test doubles for providers so tests work without credentials.
4. Run the [checks](docs/setup.md#checks). For an interface change, also
   try narrow and wide screens in light and dark themes.
5. Open a pull request in English. Explain the change and list what you
   verified. Use US English for interface text, including accessible labels and errors.
   Keep study content in the learner’s chosen language.

Preserve private access and the manual review path without a provider key.
Keep paid generation explicit, let the learner approve proposals and record
a review only after a rating. Do not include real credentials, personal
study material or deployment links in examples, logs or images.

Contribute only material you can share under the [project license](LICENSE.txt).
