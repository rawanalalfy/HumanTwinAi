"""RQ entry point for one week plan (NFR02). A failure or a timeout ends "failed" with a plain message."""

import asyncio
import logging
import time
import uuid

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.db.models import MealPlan
from app.planner.service import make_plan

log = logging.getLogger("humantwin.planner")


async def _run(plan_id: uuid.UUID) -> str:
    engine = create_async_engine(get_settings().database_url)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    started = time.monotonic()
    try:
        try:
            async with sessions() as db:
                status = await asyncio.wait_for(make_plan(db, plan_id), get_settings().plan_timeout_s)
        except Exception as exc:
            log.error("plan failed", extra={"error": type(exc).__name__})  # no personal data in logs
            async with sessions() as db:
                p = await db.get(MealPlan, plan_id)
                if p is not None and p.status == "queued":
                    timeout = isinstance(exc, TimeoutError)
                    reason = "The plan took too long." if timeout else "Something failed while the plan was made."
                    p.status, p.message = "failed", f"{reason} No meal is planned from an unfinished check. Try again."
                    await db.commit()
            status = "failed"
        log.info(
            "plan finished",
            extra={"plan_id": str(plan_id), "status": status, "latency_ms": round(1000 * (time.monotonic() - started))},
        )
        return status
    finally:
        await engine.dispose()


def run_plan(plan_id: str) -> dict[str, str]:
    return {"status": asyncio.run(_run(uuid.UUID(plan_id)))}
