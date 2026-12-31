# Running Memoraize

## Run with Docker

Use Docker with a current Compose plugin, a POSIX shell and OpenSSL.
On Windows, run the commands in WSL with Docker integration enabled.
From the repository root, run the following commands.

```sh
./start.sh
cat .env.docker/invitation
```

Open [the local app](http://127.0.0.1:8000). Paste the code into
**Invitation code**, choose a name, email and password, then select
**Try 12 sample cards**. Save the password in a password manager.
There is no email delivery or password reset service. Each database accepts
one owner. The invitation cannot create another account after registration.
You can delete `.env.docker/invitation` after creating your account.

The script creates private files in `.env.docker/` on first use. The app
connects with a dedicated PostgreSQL role. The web port only listens on
the local computer and the database has no published port. The script
builds the client, runs migrations and waits for a working database connection.
It does not read provider keys from your development `.env` into the app.
To use AI, add your own key in **Settings**.

| Task | Command |
| --- | --- |
| Check service health | `docker compose ps` |
| Stop and keep your data | `docker compose down` |
| Start again or rebuild after updating the code | `./start.sh` |
| See server errors | `docker compose logs app` |

Keep the Docker volume and `.env.docker/` together when backing up.
The volume holds your study data. The files hold the database passwords
and the key used to decrypt connected services. Do not commit or share
them, publish Compose configuration output or use `docker compose down -v`
on a collection you want to keep. Back up before upgrading because startup
applies pending migrations automatically.

The local setup runs no scheduled jobs. Use manual sync in **Sources**.
For access across devices or incoming webhooks, use a separate
[HTTPS deployment](#production-operations). Keep the app visible during
dictation. Study requires a connection to your server.

## Local development

Use Python 3.13, Node.js 24, npm and a running PostgreSQL server. From the
repository root, install dependencies and create two empty local databases.

```sh
python3.13 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements-dev.txt
npm ci
createdb memoraize
createdb memoraize_test
```

Create a local environment once. This writes a private `.env` and prints a
development invitation in your terminal. Adjust the database URLs in the
file if your PostgreSQL installation uses a different role, port or socket.

```sh
python - <<'PY'
from hashlib import sha256
from pathlib import Path
from secrets import token_urlsafe

invite = token_urlsafe(32)
settings = Path(".env.example").read_text()
settings = settings.replace("APP_SECRET=", "APP_SECRET=" + token_urlsafe(48))
settings = settings.replace("CRON_SECRET=", "CRON_SECRET=" + token_urlsafe(32))
settings = settings.replace(
    "INVITE_DIGEST=", "INVITE_DIGEST=" + sha256(invite.encode()).hexdigest()
)
with Path(".env").open("x") as target:
    Path(".env").chmod(0o600)
    target.write(settings)
print("Local invitation", invite)
PY
```

Use quoted shell values in `.env` for URLs with query parameters. In the
first terminal, load the project environment and start the API.

```sh
source .venv/bin/activate
set -a
source .env
set +a
python -m backend.migrate
python -m uvicorn api.index:app --host 127.0.0.1 --port 8000 --reload --no-access-log
```

Run `npm run dev -- --host 127.0.0.1` in another terminal and open
[the local app](http://127.0.0.1:5173/). Vite proxies `/api` to port 8000.
Use the development invitation when the first account is created.

### Checks

With the local environment loaded, run the following commands.

```sh
python -m pytest -q
python -m black --check api backend docker tests
python -m ruff check api backend docker tests
npm test
npm run build
```

The database suite truncates the tables in `TEST_DATABASE_URL`. The database
name must end in `_test`. Never use a shared database for this suite.
Unit tests use provider doubles and make no billable requests. The
[verification record](verification.md) separates them from the live checks.

## AI features

Local and deployed servers use the same paid OpenAI API. Set
`OPENAI_API_KEY` on the server or enter a personal key in Settings. The
app encrypts personal keys. To rotate a key configured in Vercel, update
the environment variable and redeploy. Without a key, you can still import
notes, read `question :: answer` pairs, edit cards and review them manually.

- Use the microphone in the answer field, then choose
  **Transcribe**. The recording goes to [GPT-Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe)
  with the configured OpenAI API key. The returned text joins the editable
  draft. The app does not store the recording, score the answer or schedule
  another review as part of dictation.
- Grading defaults to `gpt-6-luna` with low reasoning effort and strict JSON
  output. Grading and chat both use the Responses API with `store: false`.
- After an incorrect or partially correct grade, select **Ask AI** to
  discuss the card. Opening the chat is free. Each message you send makes
  one paid request to `gpt-6.1-terra` with high reasoning effort. Replies
  stream into the chat. Press Enter to send or Shift+Enter for a new line.

### Generate cards on a phone or computer

1. Check the OpenAI key status under Settings. The server can use the key
   set for this deployment or the encrypted key configured by the owner.
2. In Sources, sync older Notion pages once to discover attachments. Choose
   one source and open the AI generation dialog. Review the note title,
   model, image count and billing notice. Clear the checkbox for text only.
3. Confirm once. The server sends the selected material and up to 45
   related cards or proposals to GPT-6.1 Terra with high reasoning effort.
   This step incurs an API charge.
4. Look under My sources for progress and open the suggestions for that
   page. Edit, approve or dismiss them. Generation alone never creates
   a review event.

If the connection drops, check the source again before requesting more
suggestions. The server records a unique generation ID, the start time
and any error code. A repeat of the previous confirmation cannot submit
another paid request. A new confirmation can incur another charge.

## Importing study material

Open **Sources** and choose a destination deck when you import. Each source
can contain up to 60,000 characters and 600 nonempty passages. Importing
doesn't require an OpenAI key. For notes with one `question :: answer` per
line, choose **Read :: pairs** to review suggestions without using AI.

- **Paste text** accepts text copied from any app. Leave the title blank
  to use the first line, or open a UTF-8 `.txt` or `.md` file.
- **PDF** reads an unlocked file up to 50 MB in your browser. Pick up to
  100 pages, for example `2–4, 9`, then preview and correct the text on each
  page. Check columns and equations. Blank pages are skipped. Scans need
  OCR before import. The original PDF stays on your device. Excerpts show
  the page number. Importing the same page numbers and text again reuses
  the existing source. A different selection or edited text creates a new one.
- **Web page** previews a public HTTP or HTTPS link on its standard port.
  Your server reads up to 2 MB of HTML or plain text and keeps the final URL
  after redirects. Only use links you can share with your server. Edit the
  preview to remove unrelated text before saving. For pages that require
  sign-in or JavaScript, copy the passage and use **Paste text**.
- **Obsidian** accepts UTF-8 Markdown files or a vault folder. Filter by
  name or path and choose up to 100 notes. Folder selection starts with
  nothing checked. Each chosen note becomes a separate source. The importer
  skips hidden paths, YAML front matter, Obsidian comments and embedded files.
  It keeps wiki link labels without opening linked notes.

Use **Reimport** on a web source or choose the same Obsidian files again
to refresh them. Matching uses the final URL without the fragment or the
note's relative path. Pick the same root folder each time to preserve paths.
Individually selected files use only their filenames. A text change retires
pending suggestions and preserves the deck, approved cards and review history.
Only Notion supports scheduled sync.

## Connecting Notion

Choose **Notion** in **Sources**. The first time, select **Continue to Notion**
to authorize access. Once connected, **Notion** opens the page picker with
your workspace, sync settings and disconnect control.

The standard flow uses [hosted Notion MCP](https://developers.notion.com/guides/mcp/get-started-with-mcp),
dynamic client registration, OAuth with PKCE and a single-use state.
After you authorize the connection, the picker opens at the top level of
the private sidebar. Use the other tabs for shared, favorite or recent pages.
Expand a page to load its children in place and check the rows you want
to import. With **Include subpages** selected, the picker follows child
pages recursively. Each page with study text or MCP image blocks becomes a separate source in
the chosen deck. Pages that serve only as an index and links to other
pages do not become study material. Repeating an import updates existing
sources, preserves their deck assignments, and finds new child pages.
Native emoji appear when the Notion connector supplies
them. Search by title or paste a link to reach other pages. Expand a
database and a saved view to browse its rows.
For a database, copy the link to the saved view, including its `?v=`
parameter. The picker keeps the view's filters and order. Select individual
rows, load more if needed, choose or create a destination deck and import.
Importing pages never triggers a generation request. Choose a source and
confirm generation separately.

The MCP connector uses listing, search, saved view queries, fetch and
`notion-get-file-content` for selected attachments. Authorization can
cover more of the workspace than the imported pages. Expanding a page fetches
the information needed to find its child entries. The app returns only the
entries to the picker and stores page text and file references on import. A sync revisits
the imported pages. Import the parent again to pick up newly added child pages.
Adding a row to the view does not automatically subscribe the learner to it.

When confirming a generation, include up to 12 attached PNG, JPEG or WebP
images, at most 5 MiB each and 16 MiB combined. The connector resolves
Notion file blocks through MCP. It never follows arbitrary image links.
The server includes the bytes in that Responses API request. Only file
references, captions and derived content persist in the app. Split a
larger page or choose text only. The REST connector remains text only.

An alternative [Notion REST integration](https://developers.notion.com/guides/authorization/overview)
can use `NOTION_CLIENT_ID` and `NOTION_CLIENT_SECRET` with the callback
`https://your-domain.example/api/notion/callback`. Substitute your deployment
host and use the same HTTPS origin in `APP_ORIGIN`. For a personal
internal integration, grant read access to the selected pages and use the
token option in the connection dialog. REST uses a [cached view query](https://developers.notion.com/reference/create-view-query)
and retrieves the title of each returned page. Run the search again if
the cached query expires during pagination.

Manual sync is the default. Choose 1, 7 or 14 days in Settings to enable
automatic synchronization. A Vercel cron checks eligible sources once per day
at 09:00 UTC. Each run selects up to 12 pages, oldest check first, and
reserves time for the last fetch. Unvisited pages stay due. A change
makes the source pending until the learner starts generation. Sync never
calls a model. A generation claim expires after five minutes
if a request stops before releasing it. All new suggestions require approval.

Optional [webhooks](https://developers.notion.com/reference/webhooks) are
available for an owner-managed REST integration. In **Sources**, open
**Notion** and choose **Webhook** to generate a short-lived verification URL.
Enter it in the Notion integration's webhook settings and subscribe to page
events. Request the code in Memoraize within 15 minutes and copy it into
Notion to verify the subscription. The endpoint checks the signature over
the raw delivery body.
A verified event marks a subscribed page for refresh. With sync enabled,
the next daily check can process it before its usual cadence. With manual
sync, use the page's sync button. An existing subscription may instead
supply `NOTION_WEBHOOK_SECRET` in the hosting environment.

Disconnecting removes local credentials and stops linked cards from
entering the queue. Reconnect and sync to restore access, or remove a
source and choose whether to keep its approved cards. Revoking the upstream
authorization is a separate action in Notion.

## Production operations

For a hosted installation, create your own Vercel project and PostgreSQL
database. The client and FastAPI share one HTTPS origin. The local Docker
configuration uses HTTP and is intended for loopback only. Configure
production variables in your hosting environment. Keep preview databases,
provider credentials and invitations separate from production.

Generate a fresh high-entropy invitation and secrets using the Python example
above in a separate private directory with a copy of `.env.example`.
Transfer only the production values listed below, replacing both the
database URL and the origin. Give the raw invitation only to the owner,
who pastes it into **Invitation code** on first access.

| Secret or variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Pooled Neon URL with TLS for the application role |
| `APP_SECRET` | At least 32 random characters, stable across deployments, used to protect stored provider credentials |
| `INVITE_DIGEST` | Lowercase SHA-256 hex digest of the initial invitation |
| `CRON_SECRET` | Bearer token for the daily cron request |
| `OPENAI_API_KEY` | Hosted generation, grading, review chat and dictation, set as a sensitive production variable |
| `APP_ORIGIN` | Optional canonical HTTPS origin, defaults to Vercel's production URL |
| `OPENAI_TEXT_MODEL` | Optional Responses API model for grading |

Set `MEMORAIZE_LOCAL=1` only for local HTTP development. The deployed app
requires HTTPS cookies. Keep secrets out of Vite's public environment.

For a modified deployment, update the **Source code** link in
[`SourceLinks`](../src/components/ui.tsx) to offer the corresponding source for
the version you serve. Include the build and installation files. Keep
all instance-specific data and keys out of the source archive.

Run `python -m backend.migrate` against a direct, owner-level database URL
in a separate migration environment before deploying a schema change.
Migration `006_drop_voice.sql` removes the unused conversation voice
preference. Dictation requires no voice setting.
The app uses a separate database role with schema usage, table DML on the
application tables and sequence usage. It does not need DDL permissions.
Keep migration history under the owner role. Provision grants explicitly
when adding a new table.

Connect your repository in the Vercel project's Git settings. Set
`main` as the production branch and keep Git Fork Protection enabled.
[`vercel.json`](../vercel.json) enables automatic deployments only from
`main`. After testing locally, merge the pull request to deploy. If you
use a different production branch, update both settings.

For a manual deployment from a clean checkout of the production branch,
run the following commands.

```sh
git status --short --branch
npm run build
vercel link
vercel deploy --prod
```

Check `/api/health` and `/api/session` after a release. An anonymous
`/api/home` request must return 401. The health endpoint tests the function
and the session endpoint also reaches PostgreSQL.

For a recovery drill, restore a protected PostgreSQL backup into an isolated
database. Compare the latest review IDs, next due card, source references
and pending proposals before any cutover. Keep the same application secret
available for encrypted credentials. Changing it without re-encryption
requires reconnecting providers. Never commit backups, invitation files or
local environment files.
