import asyncio
import logging
import secrets
import time
from contextlib import asynccontextmanager
from uuid import UUID

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .contracts import GuideRequest, Reply
from .model import BudgetExceeded, GatewayError, Settings, generate, text_card
from .navigation import navigate
from .retrieval import router

log = logging.getLogger("uvicorn.error")


class CardInput(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    body: str = Field(max_length=3500)


def build_app(settings: Settings | None = None, transport=None):
    config = settings or Settings.from_environment()
    calls: dict[UUID, asyncio.Task] = {}

    @asynccontextmanager
    async def lifespan(_app):
        async with httpx.AsyncClient(
            timeout=httpx.Timeout(25, connect=5), follow_redirects=False, transport=transport
        ) as client:
            _app.state.client = client
            yield
            pending = list(calls.values())
            for call in pending:
                call.cancel()
            await asyncio.gather(*pending, return_exceptions=True)

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    def authenticated(authorization: str = Header(default="")):
        expected = ("Bearer " + config.internal_key).encode()
        if not secrets.compare_digest(authorization.encode(), expected):
            raise HTTPException(401, "Internal credentials required")

    app.include_router(router(), dependencies=[Depends(authenticated)])

    @app.get("/healthz")
    async def liveness():
        return {"ok": True}

    @app.get("/internal/guide/ready", dependencies=[Depends(authenticated)])
    async def readiness():
        return {"ready": config.ready, "providerId": config.provider_id, "provider": config.provider_label}

    @app.post("/internal/guide/text-card", dependencies=[Depends(authenticated)])
    async def card(body: CardInput, request: Request):
        if not config.ready:
            raise HTTPException(503, "Model unavailable")
        try:
            async with asyncio.timeout(10):
                return await text_card(config, request.app.state.client, body.title, body.body)
        except TimeoutError as error:
            raise HTTPException(504, "Deadline exceeded") from error
        except GatewayError as error:
            raise HTTPException(502, "Model gateway unavailable") from error

    @app.delete("/internal/guide/requests/{trace_id}", dependencies=[Depends(authenticated)], status_code=204)
    async def cancel(trace_id: UUID):
        task = calls.get(trace_id)
        if task:
            task.cancel()
        return Response(status_code=204)

    @app.post("/internal/guide/reply", dependencies=[Depends(authenticated)], response_model_exclude_none=True)
    async def reply(body: GuideRequest, request: Request) -> Reply:
        if body.expected_provider_id != config.provider_id:
            raise HTTPException(412, "Model provider changed")
        if not config.ready:
            raise HTTPException(503, "Model unavailable")
        budget = min(25.0, body.deadline_at / 1000 - time.time())
        if budget <= 0:
            raise HTTPException(504, "Deadline exceeded")
        if body.trace_id in calls:
            raise HTTPException(409, "Trace already running")

        async def run():
            action = None if body.context else navigate(body.messages[-1].content, body.catalog)
            return action or await generate(config, request.app.state.client, body.messages, body.reading, body.budget, body.context)

        started = time.monotonic()
        result = "error"
        usage = None
        task = asyncio.create_task(run())
        calls[body.trace_id] = task
        try:
            async with asyncio.timeout(budget):
                answer = await task
            result = answer.outcome
            usage = answer.usage
            return answer
        except TimeoutError as error:
            result = "timeout"
            raise HTTPException(504, "Deadline exceeded") from error
        except BudgetExceeded as error:
            result = "quota"
            raise HTTPException(429, "Insufficient token budget") from error
        except asyncio.CancelledError as error:
            result = "cancelled"
            raise HTTPException(409, "Request cancelled") from error
        except GatewayError as error:
            log.warning("guide failed trace=%s reason=%s", body.trace_id, error)
            raise HTTPException(502, "Model gateway unavailable") from error
        finally:
            calls.pop(body.trace_id, None)
            log.info(
                "guide request=%s trace=%s duration_ms=%d outcome=%s input_tokens=%d output_tokens=%d",
                body.request_id, body.trace_id, (time.monotonic() - started) * 1000, result,
                usage.input_tokens if usage else 0, usage.output_tokens if usage else 0,
            )

    return app


app = build_app()

