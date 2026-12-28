import httpx
from fastapi.testclient import TestClient

from api.index import app


def test_dictation_forwards_only_the_audio_without_recording_a_review(
    logged, monkeypatch
):
    fake_audio = b"test-recording"
    path = "/api/transcribe"

    def post(url, *, data, files, headers, timeout):
        assert url == "https://api.openai.com/v1/audio/transcriptions"
        assert data == {"model": "gpt-transcribe"}
        assert files == {"file": ("dictation.mp4", fake_audio, "audio/mp4")}
        assert headers == {"Authorization": "Bearer test-key"}
        return httpx.Response(
            200,
            json={"text": " Uma resposta em português. "},
            request=httpx.Request("POST", url),
        )

    monkeypatch.setenv("OPENAI_API_KEY", "test-key")
    monkeypatch.setattr(httpx, "post", post)
    headers = {"Content-Type": "audio/mp4; codecs=mp4a.40.2"}
    with TestClient(app, headers={"x-memoraize": "1"}) as anonymous:
        assert (
            anonymous.post(path, content=fake_audio, headers=headers).status_code == 401
        )
    assert logged.post(path, content=b"", headers=headers).status_code == 422
    assert (
        logged.post(path, content=b"x" * 3_000_001, headers=headers).status_code == 413
    )
    assert (
        logged.post(
            path, content=fake_audio, headers={"Content-Type": "text/plain"}
        ).status_code
        == 415
    )
    assert logged.post(path, content=fake_audio, headers=headers).json() == {
        "text": "Uma resposta em português."
    }
    assert logged.get("/api/home").json()["today"] == 0
