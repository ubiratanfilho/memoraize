"""Serve the compiled client and API on one origin in the local container."""

import uvicorn
from fastapi.staticfiles import StaticFiles

from api.index import app
from backend.migrate import migrate

if __name__ == "__main__":
    migrate()
    app.mount("/", StaticFiles(directory="dist", html=True))
    uvicorn.run(app, host="0.0.0.0", port=8000, access_log=False)
