# Third-party notices

The [Memoraize license](LICENSE.txt) covers the project's own code.
External components retain their respective licenses.

## Browser distribution

| Component | License | Where the notice is included |
| --- | --- | --- |
| React, React DOM and Scheduler | MIT | `third-party-licenses.txt` |
| KaTeX typesetting code | MIT | `third-party-licenses.txt` |
| Mozilla PDF.js and its worker | Apache-2.0 | `third-party-licenses.txt` |
| markdown-it, linkify-it, mdurl, punycode.js and uc.micro | MIT | `third-party-licenses.txt` |
| entities | BSD-2-Clause | `third-party-licenses.txt` |
| Remend | Apache-2.0 | `third-party-licenses.txt` |
| Lucide icons, including the waveform used for the application icon | ISC, with MIT for icons derived from Feather | `third-party-licenses.txt` |
| Geist, Geist Mono and KaTeX fonts | SIL Open Font License 1.1 | [Font notices](public/font-licenses.txt) |

Vite collects the bundled JavaScript license texts at build time. Keep
`third-party-licenses.txt`, `font-licenses.txt` and the application license
with the distributed client. The [Lucide license](https://github.com/lucide-icons/lucide/blob/main/LICENSE)
also applies to the standalone SVG and PNG application icons in `public/`.
The Notion integration uses a Lucide notebook icon. Notion is a trademark
of Notion Labs, Inc.

## Server

The server installs these direct dependencies from [requirements.txt](requirements.txt).
The upstream packages contain their own license notices.

| Component | License |
| --- | --- |
| FastAPI, py-fsrs, argon2-cffi, Pydantic | MIT |
| Uvicorn, HTTPX, lxml | BSD-3-Clause |
| Psycopg and psycopg-binary | LGPL-3.0-only |
| cryptography | Apache-2.0 OR BSD-3-Clause |

The scheduling implementation uses [py-fsrs](https://github.com/open-spaced-repetition/py-fsrs).
[Anki](https://github.com/ankitects/anki) is a reference for the documented
behavioral comparison. Memoraize runs independently of an Anki installation.

## Standalone application icons

The waveform uses Lucide Audio Lines.

```text
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```
