"""Read-only access to selected Notion material through OAuth or an integration."""

from fastapi import APIRouter

from . import browsing, connection, webhooks

router = APIRouter(prefix="/api/notion")
router.include_router(connection.router)
router.include_router(browsing.router)
router.include_router(webhooks.router)
