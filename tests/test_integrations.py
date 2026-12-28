import hashlib
import hmac
import json
from uuid import uuid4

import httpx
from fastapi.testclient import TestClient
from test_sources import confirmation, create_source, inbox, resolve

from api.index import app
from backend import ai
from backend.auth import encrypt
from backend.connectors import notion
from backend.db import transaction


def install_connection(kind="mcp"):
    with transaction() as db:
        db.execute(
            """
            INSERT INTO connections(member,workspace,credentials,kind)
            VALUES (1,'Example',%s,%s)
            """,
            (encrypt({"access_token": "example-token"}), kind),
        )


def add_notion(client, uid):
    response = client.post(
        "/api/sources",
        json={
            "provider": "notion",
            "title": "Selected page",
            "external_id": uid,
            "deck_id": 1,
        },
    )
    assert response.is_success, response.text
    return response.json()["id"]


def test_passages_and_reference_counts(logged):
    src = create_source(logged, "Intro\nQuestion :: Answer\nExample :: Other")
    path = f"/api/sources/{src}"
    assert logged.post(path + "/generate?method=manual").is_success
    resolve(logged, inbox(logged)[:1])
    parsed = logged.get(path + "/passages").json()
    assert len(parsed) == 3
    assert parsed[0] == {"text": "Intro", "cards": [], "suggestions": []}
    assert parsed[1]["suggestions"] == ["Question"]
    assert parsed[2]["cards"] == ["Example"]
    assert logged.delete(path + "?keep=false").is_success
    assert logged.get(path + "/passages").status_code == 404
    assert logged.get("/api/cards").json()[0]["total"] == 12


def test_mcp_picker_fetch_and_read_scope(logged, monkeypatch):
    install_connection()
    parent = str(uuid4())
    uid = str(uuid4())
    other = str(uuid4())
    methods = []

    def request(method, url, **kwargs):
        assert method == "POST" and url == "https://mcp.notion.com/mcp"
        msg = kwargs["json"]
        headers = {"Content-Type": "text/event-stream", "mcp-session-id": "demo"}
        value = {}
        if msg["method"] == "tools/call":
            op = msg["params"]["name"]
            args = msg["params"]["arguments"]
            methods.append(op)
            if op == "notion-search":
                assert args["page_url"] == notion.link(parent)
                assert "sort" not in args
                value = {
                    "results": [
                        {"id": uid, "type": "page", "title": "Lesson"},
                        {"id": other, "type": "page", "title": "Neighbor"},
                    ]
                }
            else:
                assert op == "notion-fetch" and args == {"id": uid}
                value = {
                    "type": "page",
                    "title": "Lesson",
                    "text": """<page>
                <properties>private</properties><content>
                Topic
                What? :: Answer.
                - [ ] A task
                <page url="https://example.org">Neighbor</page>
                </content></page>""",
                }
        body = {
            "jsonrpc": "2.0",
            "id": msg.get("id"),
            "result": {"content": [{"type": "text", "text": json.dumps(value)}]},
        }
        content = "data: " + json.dumps(body) + "\n\n" if msg.get("id") else ""
        return httpx.Response(
            200, request=httpx.Request(method, url), headers=headers, content=content
        )

    monkeypatch.setattr(httpx, "request", request)
    link = (
        f"https://app.notion.com/p/workspace/{parent.replace('-','')}?source=copy_link"
    )
    result = logged.post("/api/notion/search", json={"query": link})
    assert result.is_success and any(row["id"] == uid for row in result.json()["pages"])
    src = add_notion(logged, uid)
    content = logged.get(f"/api/sources/{src}/passages").json()
    assert [row["text"] for row in content] == ["Topic", "What? :: Answer."]
    assert methods == ["notion-search", "notion-fetch"]
    assert logged.delete("/api/notion/connection").is_success
    assert logged.get(f"/api/sources/{src}/passages").status_code == 403


def test_mcp_saved_view_is_scoped_paginated_and_read_only(logged, monkeypatch):
    install_connection()
    database, view, first, second = (uuid4() for _ in range(4))
    link = f"https://app.notion.com/p/workspace/{database.hex}?v={view.hex}&source=copy_link"
    calls = []

    def tool(self, name, params):
        assert name == "notion-query-data-sources"
        args = params["data"]
        assert args["mode"] == "view"
        assert args["filter_properties"] == ["title"]
        assert args["view_url"] == f"https://www.notion.so/{database.hex}?v={view.hex}"
        cursor = args.get("start_cursor")
        calls.append(cursor)
        page = second if cursor else first
        return {
            "results": [
                {"url": f"https://app.notion.com/p/{page.hex}", "Lesson name": "Median"}
            ],
            "has_more": not cursor,
            "next_cursor": None if cursor else "second-batch",
        }

    monkeypatch.setattr(notion.Notion, "tool", tool)
    path = "/api/notion/search"
    response = logged.post(path, json={"query": link}).json()
    assert response["pages"] == [
        {
            "id": str(first),
            "title": "Median",
            "kind": "page",
            "url": notion.link(str(first)),
        }
    ]
    more = logged.post(
        path, json={"query": link, "cursor": response["next_cursor"]}
    ).json()
    assert more["pages"][0]["id"] == str(second)
    assert more["next_cursor"] is None
    assert (
        logged.post(path, json={"query": link.replace(view.hex, "bad")}).status_code
        == 422
    )
    assert logged.post(path, json={"query": "  "}).status_code == 422
    assert calls == [None, "second-batch"]
    assert logged.get("/api/sources").json()["sources"] == []
    monkeypatch.setattr(notion.Notion, "tool", lambda *args: {"text": "Notice"})
    notice = logged.post(path, json={"query": link})
    assert notice.status_code == 502 and notice.json()["detail"] == "notion_view"


def test_mcp_title_search_uses_the_default_plan_options(logged, monkeypatch):
    install_connection()
    uid = str(uuid4())

    def tool(self, name, args):
        assert name == "notion-search"
        assert args == {"query": "Mean", "page_size": 40, "max_highlight_length": 0}
        return {"results": [{"id": uid, "title": "Mean", "type": "page"}]}

    monkeypatch.setattr(notion.Notion, "tool", tool)
    response = logged.post("/api/notion/search", json={"query": " Mean "})
    assert response.json()["pages"][0]["id"] == uid
    assert response.json()["next_cursor"] is None


def test_mcp_sidebar_lists_metadata_and_opens_database_views(logged, monkeypatch):
    install_connection()
    page, database, view, legacy_view = (uuid4() for _ in range(4))
    calls = []

    def tool(self, name, args):
        calls.append((name, args))
        if name == "notion-list-pages":
            if args.get("cursor"):
                return {
                    "results": [
                        {
                            "type": "database",
                            "url": notion.link(str(database)),
                            "title": "Lessons",
                        }
                    ]
                }
            return {
                "results": [
                    {
                        "type": "page",
                        "url": notion.link(str(page)),
                        "title": "Median",
                        "icon": "📚",
                    }
                ],
                "nextCursor": "next-bookmark",
            }
        assert name == "notion-fetch"
        return {
            "title": "Statistics",
            "text": f"""<database>
<view url="view://{view}">
    {{"name":"Math & stats","type":"table","sorts":[]}}
</view>
<view name="Old &amp; saved" url="view://{legacy_view}"></view>
</database>""",
        }

    monkeypatch.setattr(notion.Notion, "tool", tool)
    first = logged.get("/api/notion/browse").json()
    assert first["next_cursor"] == "next-bookmark"
    assert first["pages"][0]["title"] == "Median"
    assert first["pages"][0]["emoji"] == "📚"
    more = logged.get(
        "/api/notion/browse",
        params={"section": "private", "cursor": first["next_cursor"]},
    ).json()
    assert more["next_cursor"] is None and more["pages"][0]["kind"] == "database"
    views = logged.post(
        "/api/notion/search", json={"query": more["pages"][0]["id"], "database": True}
    ).json()
    assert views["parent_title"] == "Statistics"
    assert views["pages"] == [
        {
            "id": str(view),
            "title": "Math & stats",
            "kind": "view",
            "url": f"{notion.link(str(database))}?v={view.hex}",
        },
        {
            "id": str(legacy_view),
            "title": "Old & saved",
            "kind": "view",
            "url": f"{notion.link(str(database))}?v={legacy_view.hex}",
        },
    ]
    assert calls == [
        ("notion-list-pages", {"source": "private", "limit": 30}),
        (
            "notion-list-pages",
            {"source": "private", "cursor": "next-bookmark", "limit": 30},
        ),
        ("notion-fetch", {"id": str(database)}),
    ]
    assert logged.get("/api/sources").json()["sources"] == []


def test_mcp_children_are_lazy_and_only_return_child_metadata(logged, monkeypatch):
    install_connection()
    root, child, grandchild, database, unrelated = (str(uuid4()) for _ in range(5))
    calls = []

    def tool(self, name, args):
        assert name == "notion-fetch"
        uid = args["id"]
        calls.append(uid)
        if uid == root:
            return {"text": f"""<page url="{notion.link(root)}" icon="🧮">
<content>
Synthetic page body
<columns>
    <column>
        <page url="{notion.link(child)}">
            Mean &amp; median
        </page>
        <database url="{notion.link(database)}" inline="false" icon="🧪">
            Examples
        </database>
    </column>
</columns>
<mention-page url="{notion.link(unrelated)}">Other</mention-page>
```markdown
<page url="{notion.link(unrelated)}">Literal example</page>
```
</content>
</page>"""}
        assert uid == child
        return {
            "icon": "📐",
            "text": f'<content>\n<page url="{notion.link(grandchild)}">Quantiles</page>\n</content>',
        }

    monkeypatch.setattr(notion.Notion, "tool", tool)
    first = logged.get(f"/api/notion/children/{root}").json()
    assert calls == [root]
    assert first == {
        "pages": [
            {
                "id": child,
                "kind": "page",
                "title": "Mean & median",
                "url": notion.link(child),
            },
            {
                "id": database,
                "kind": "database",
                "title": "Examples",
                "url": notion.link(database),
                "emoji": "🧪",
            },
        ],
        "next_cursor": None,
        "parent_emoji": "🧮",
    }
    nested = logged.get(f"/api/notion/children/{child}").json()
    assert nested["parent_emoji"] == "📐"
    assert nested["pages"][0]["id"] == grandchild
    assert calls == [root, child]
    assert logged.get("/api/sources").json()["sources"] == []


def test_branch_import_repairs_index_and_generates_from_each_note(logged, monkeypatch):
    install_connection()
    index, note, nested = (str(uuid4()) for _ in range(3))
    bodies = {
        index: "An old import mistook the index for study material.",
        note: f"""The median is the middle sorted value.
<page url="{notion.link(nested)}">
    Interquartile range
</page>""",
        nested: "The interquartile range is Q3 minus Q1.",
    }
    fetched = []

    def read_tool(self, name, args):
        assert name == "notion-fetch"
        uid = args["id"]
        fetched.append(uid)
        return {
            "title": "Statistics" if uid == index else "Study note",
            "text": "<content>\n" + bodies[uid] + "\n</content>",
        }

    monkeypatch.setattr(notion.Notion, "tool", read_tool)
    old_id = add_notion(logged, index)
    bodies[index] = f"""# Index
<page url="{notion.link(note)}">
    Median
</page>"""

    def import_page(uid):
        response = logged.post(
            "/api/sources",
            json={
                "provider": "notion",
                "title": "Selected page",
                "external_id": uid,
                "deck_id": 1,
                "include_children": True,
            },
        )
        assert response.is_success, response.text
        return response.json()

    root = import_page(index)
    assert root["id"] is None and not root["added"]
    assert [child["id"] for child in root["children"]] == [note]
    assert logged.get(f"/api/sources/{old_id}/passages").json() == []
    assert logged.get("/api/sources").json()["sources"][0]["status"] == "empty"
    assert logged.post(f"/api/sources/{old_id}/generate").json() == {"added": 0}
    assert fetched == [index, index]
    first = import_page(root["children"][0]["id"])
    second = import_page(first["children"][0]["id"])
    assert first["added"] and second["added"]
    assert import_page(note)["id"] == first["id"]
    assert len(logged.get("/api/sources").json()["sources"]) == 3
    assert second["children"] == []

    calls = []

    def generate(user, data, images, timeout):
        passages = data["passages"]
        assert len(passages) == 1
        text = passages[0]["text"]
        calls.append(text)
        return ai.Batch(
            decisions=[
                ai.Decision(
                    action="create",
                    target=None,
                    source=passages[0]["id"],
                    reason="Definition",
                    draft=ai.Generated(
                        question="Explain: " + text,
                        answer=text,
                        criteria=[],
                        illustration=None,
                    ),
                )
            ]
        )

    monkeypatch.setenv("OPENAI_API_KEY", "test-server-key")
    monkeypatch.setattr(ai, "draft_cards", generate)
    for item in (first, second):
        assert logged.post(
            f"/api/sources/{item['id']}/generate", json=confirmation(logged, item["id"])
        ).json() == {"added": 1}
    assert calls == [
        "The median is the middle sorted value.",
        "The interquartile range is Q3 minus Q1.",
    ]
    assert not import_page(note)["added"]
    sources = logged.get("/api/sources").json()["sources"]
    assert next(s for s in sources if s["id"] == first["id"])["status"] == "ready"
    proposals = inbox(logged)
    assert {p["url"] for p in proposals} == {notion.link(note), notion.link(nested)}


def test_rest_children_paginate_without_fetching_child_contents(logged, monkeypatch):
    install_connection("internal")
    root, child, database = (str(uuid4()) for _ in range(3))

    def call(self, method, path, **kwargs):
        assert method == "GET" and path == f"/blocks/{root}/children"
        assert kwargs["params"] == {"page_size": 100, "start_cursor": "rest-next"}
        return {
            "results": [
                {"id": child, "type": "child_page", "child_page": {"title": "Quiz"}},
                {
                    "id": database,
                    "type": "child_database",
                    "child_database": {"title": "Examples"},
                },
                {"id": str(uuid4()), "type": "link_to_page"},
            ],
            "next_cursor": None,
        }

    monkeypatch.setattr(notion.Notion, "call", call)
    result = logged.get(
        f"/api/notion/children/{root}", params={"cursor": "rest-next"}
    ).json()
    assert [(page["id"], page["kind"]) for page in result["pages"]] == [
        (child, "page"),
        (database, "database"),
    ]


def test_rest_browse_lists_shared_items_without_title_filter(logged, monkeypatch):
    install_connection("internal")
    uid = str(uuid4())

    def call(self, method, path, **kwargs):
        assert method == "POST" and path == "/search"
        assert kwargs["json"] == {"page_size": 30, "start_cursor": "next"}
        return {
            "results": [
                {"object": "data_source", "id": uid, "title": [{"plain_text": "Notes"}]}
            ],
            "next_cursor": None,
        }

    monkeypatch.setattr(notion.Notion, "call", call)
    result = logged.get("/api/notion/browse", params={"cursor": "next"}).json()
    assert result["pages"] == [
        {"id": uid, "kind": "data_source", "title": "Notes", "url": notion.link(uid)}
    ]


def test_rest_view_reads_only_titles_in_saved_order(logged, monkeypatch):
    install_connection("internal")
    view, query_id, first, second = (str(uuid4()) for _ in range(4))
    url = f"https://www.notion.so/{uuid4().hex}?v={view}"
    path = f"/views/{view}/queries"

    def call(self, method, endpoint, **kwargs):
        if endpoint == path:
            assert method == "POST"
            return {
                "id": query_id,
                "results": [{"id": first}],
                "has_more": True,
                "next_cursor": "next",
            }
        assert method == "GET"
        if endpoint == path + "/" + query_id:
            assert kwargs["params"]["start_cursor"] == "next"
            return {"results": [{"id": second}], "has_more": False}
        assert kwargs["params"] == {"filter_properties": "title"}
        assert endpoint in ("/pages/" + first, "/pages/" + second)
        return {
            "properties": {
                "Topic": {"type": "title", "title": [{"plain_text": "Mode"}]}
            }
        }

    monkeypatch.setattr(notion.Notion, "call", call)
    search = "/api/notion/search"
    result = logged.post(search, json={"query": url}).json()
    assert result["pages"][0]["id"] == first
    assert result["pages"][0]["title"] == "Mode"
    more = logged.post(
        search, json={"query": url, "cursor": result["next_cursor"]}
    ).json()
    assert more["pages"][0]["id"] == second
    assert more["next_cursor"] is None
    assert (
        logged.post(search, json={"query": url, "cursor": "bad:x"}).status_code == 422
    )


def test_rest_import_includes_nested_text_and_omits_tasks(logged, monkeypatch):
    install_connection("internal")
    uid = str(uuid4())
    child = str(uuid4())
    nested = str(uuid4())

    def fake_call(self, method, path, **kwargs):
        assert method == "GET"
        if path == "/pages/" + uid:
            return {
                "properties": {
                    "title": {"type": "title", "title": [{"plain_text": "Note"}]}
                }
            }
        if path == "/blocks/" + uid + "/children":
            return {
                "results": [
                    {
                        "type": "paragraph",
                        "id": child,
                        "paragraph": {"rich_text": [{"plain_text": "Header"}]},
                        "has_children": True,
                    },
                    {"type": "to_do", "has_children": True},
                    {
                        "id": str(uuid4()),
                        "type": "child_page",
                        "has_children": True,
                        "child_page": {"title": "Subpage"},
                    },
                ]
            }
        assert path == "/blocks/" + child + "/children"
        return {
            "results": [
                {
                    "type": "paragraph",
                    "id": nested,
                    "paragraph": {"rich_text": [{"plain_text": "Question? :: Answer"}]},
                }
            ]
        }

    monkeypatch.setattr(notion.Notion, "call", fake_call)
    src = add_notion(logged, uid)
    assert logged.post(f"/api/sources/{src}/generate?method=manual").json() == {
        "added": 1
    }
    resolve(logged, inbox(logged))
    expected = notion.link(uid) + "#" + nested.replace("-", "")
    assert logged.get("/api/cards?search=Question").json()[0]["source_url"] == expected


def test_opt_in_schedule_and_signed_duplicate_events(logged, monkeypatch):
    install_connection()
    monkeypatch.setenv("NOTION_WEBHOOK_SECRET", "test-signature")
    monkeypatch.setenv("OPENAI_API_KEY", "synthetic")
    uid = str(uuid4())
    content = ["Original"]

    def page(self, key):
        return notion.Page(
            "Demo", [{"id": "ref", "text": content[0]}], notion.link(key)
        )

    monkeypatch.setattr(notion.Notion, "read", page)

    def unexpected(*args, **kwargs):
        raise AssertionError("Sync may not invoke a model")

    monkeypatch.setattr(ai, "openai_post", unexpected)
    src = add_notion(logged, uid)
    event = json.dumps({"entity": {"id": uid, "type": "page"}}).encode()
    signature = (
        "sha256=" + hmac.new(b"test-signature", event, hashlib.sha256).hexdigest()
    )

    def signal():
        assert logged.post(
            "/api/notion/webhook",
            headers={"X-Notion-Signature": signature},
            content=event,
        ).is_success

    def cron():
        return logged.get(
            "/api/cron", headers={"Authorization": "Bearer local-test-cron"}
        ).json()["synced"]

    signal()
    assert cron() == 0
    with transaction() as db:
        db.execute("UPDATE members SET sync_days=7")
    assert cron() == 1
    assert cron() == 0
    signal()
    signal()
    assert cron() == 1
    content[0] = "New"
    with transaction() as db:
        db.execute(
            "UPDATE sources SET checked_at=now()-interval '8 days' WHERE id=%s", (src,)
        )
    assert cron() == 1
    assert logged.get(f"/api/sources/{src}/passages").json()[0]["text"] == "New"
    assert logged.get("/api/sources").json()["sources"][0]["status"] == "pending"
    assert logged.delete("/api/notion/connection").is_success
    assert cron() == 0


def test_notions_one_time_verification_requires_an_owner_link(logged, monkeypatch):
    monkeypatch.delenv("NOTION_WEBHOOK_SECRET", raising=False)
    install_connection("internal")
    setup = logged.post("/api/notion/webhook/setup").json()["url"]
    challenge = {"verification_token": "synthetic-code"}
    assert (
        logged.post("/api/notion/webhook?setup=wrong", json=challenge).status_code
        == 403
    )
    assert logged.post(setup, json=challenge).is_success
    assert logged.post(setup, json=challenge).status_code == 403
    with TestClient(app, headers={"x-memoraize": "1"}) as stranger:
        assert stranger.post("/api/notion/webhook/verify").status_code == 401
    assert logged.post("/api/notion/webhook/verify").json() == {
        "code": "synthetic-code"
    }
    assert logged.post("/api/notion/webhook/verify").status_code == 409
    event = json.dumps({"entity": {"id": str(uuid4()), "type": "page"}}).encode()
    signature = (
        "sha256=" + hmac.new(b"synthetic-code", event, hashlib.sha256).hexdigest()
    )
    assert logged.post(setup, content=event).status_code == 403
    assert logged.post(
        setup, headers={"X-Notion-Signature": signature}, content=event
    ).is_success
    assert "synthetic-code" not in logged.get("/api/sources").text
    with transaction() as db:
        assert (
            "synthetic-code"
            not in db.execute("SELECT credentials FROM connections").fetchone()[
                "credentials"
            ]
        )


def test_notions_integration_expired_setup_and_no_mcp_webhook(logged, monkeypatch):
    monkeypatch.delenv("NOTION_WEBHOOK_SECRET", raising=False)
    install_connection()
    assert logged.post("/api/notion/webhook/setup").status_code == 409
    logged.delete("/api/notion/connection")
    install_connection("internal")
    monkeypatch.setattr(notion, "time", lambda: 1000)
    setup = logged.post("/api/notion/webhook/setup").json()["url"]
    monkeypatch.setattr(notion, "time", lambda: 1901)
    assert logged.post(setup, json={"verification_token": "late"}).status_code == 403
