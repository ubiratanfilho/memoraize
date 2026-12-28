import os
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from psycopg import OperationalError
from psycopg.errors import UniqueViolation

from backend import ai, auth, library, sources, study
from backend.connectors import notion

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.include_router(auth.router)
app.include_router(library.router)
app.include_router(study.router)
app.include_router(ai.router)
app.include_router(sources.router)
app.include_router(notion.router)


def error(code, status):
    return JSONResponse({"detail": code}, status_code=status)


@app.middleware("http")
async def protect(request: Request, call_next):
    if (
        request.method not in ("GET", "HEAD")
        and request.url.path != "/api/notion/webhook"
    ):
        if request.headers.get("x-memoraize") != "1":
            return error("invalid_request", 403)
        origin = request.headers.get("origin")
        if origin and urlsplit(origin).netloc not in {
            request.headers.get("host"),
            urlsplit(os.getenv("APP_ORIGIN", "")).netloc,
        }:
            return error("invalid_origin", 403)
    response = await call_next(request)
    if deployment := os.getenv("VERCEL_DEPLOYMENT_ID"):
        response.headers["X-Memoraize-Deployment"] = deployment
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return error("invalid_fields", 422)


@app.exception_handler(UniqueViolation)
async def duplicate(request, exc):
    return error("already_exists", 409)


@app.exception_handler(OperationalError)
async def unavailable(request, exc):
    return error("database_unavailable", 503)


@app.get("/api/health")
def health():
    return {"status": "ok"}
