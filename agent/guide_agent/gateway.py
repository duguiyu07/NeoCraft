"""Provider configuration, bounded HTTP transport and usage validation."""
import json
import os
from dataclasses import dataclass
from urllib.parse import urlsplit

import httpx
from pydantic import ValidationError

from .contracts import Usage

BUPT_ENDPOINT = "https://myai.bupt.edu.cn/llm-gw/v1/chat/completions"
DEEPSEEK_ENDPOINT = "https://api.deepseek.com/chat/completions"


@dataclass(frozen=True)
class Settings:
    mode: str
    endpoint: str
    model: str
    key: str
    internal_key: str
    mock_delay_ms: int
    demo_faults: bool

    @classmethod
    def from_environment(cls):
        mode = os.getenv("GUIDE_MODEL_MODE", "deepseek")
        if mode not in {"mock", "campus", "deepseek", "off"}:
            raise ValueError("Invalid GUIDE_MODEL_MODE")
        deepseek = mode == "deepseek"
        endpoint = os.getenv("GUIDE_LLM_URL") or (DEEPSEEK_ENDPOINT if deepseek else BUPT_ENDPOINT)
        parts = urlsplit(endpoint)
        if parts.scheme != "https" or not parts.hostname or parts.username is not None or parts.fragment:
            raise ValueError("Model gateway must be an HTTPS URL without user information or fragments")
        if deepseek and parts.hostname != "api.deepseek.com":
            raise ValueError("DeepSeek mode requires the official API host")
        return cls(
            mode, endpoint, os.getenv("GUIDE_LLM_MODEL") or ("deepseek-flash" if deepseek else "deepseek-v4-flash"),
            os.getenv("DEEPSEEK_API_KEY" if deepseek else "BUPT_API_KEY", "").strip(),
            os.getenv("AGENT_INTERNAL_KEY", "local-demo-agent-change-for-use-outside-compose"),
            max(0, min(25000, int(os.getenv("GUIDE_MOCK_DELAY_MS", "120")))),
            os.getenv("GUIDE_DEMO_FAULTS", "0") == "1",
        )

    @property
    def provider_id(self):
        if self.mode in {"mock", "off"}:
            return self.mode
        parts = urlsplit(self.endpoint)
        return f"{parts.scheme}://{parts.netloc.lower()}"

    @property
    def provider_label(self):
        return {"mock": "本地模拟模型", "campus": "校园模型网关", "deepseek": "DeepSeek", "off": ""}[self.mode]

    @property
    def ready(self):
        return self.mode == "mock" or (self.mode in {"deepseek", "campus"} and bool(self.key))


class GatewayError(Exception):
    """The reason must be a fixed diagnostic name, never response or prompt data."""

    def __init__(self, reason: str, *, retry_after: float | None = None):
        super().__init__(reason)
        self.retry_after = retry_after


class BudgetExceeded(Exception):
    pass


@dataclass(frozen=True)
class Completion:
    content: object
    usage: Usage

    def text(self) -> str:
        # Parse only after the caller has accounted for this attempt.
        if not isinstance(self.content, str):
            raise GatewayError("invalid_content_type", retry_after=.25)
        return self.content.strip()


async def completion(settings: Settings, client: httpx.AsyncClient, instruction: str, messages: list[dict],
                     max_tokens: int = 768, *, structured: bool = True) -> Completion:
    payload = {
        "model": settings.model,
        "stream": False, "max_tokens": max_tokens,
        "messages": [{"role": "system", "content": instruction}, *messages],
    }
    if settings.mode == "deepseek":
        payload["thinking"] = {"type": "disabled"}
        if structured:
            payload["response_format"] = {"type": "json_object"}
    try:
        async with client.stream(
            "POST", settings.endpoint, headers={"Authorization": "Bearer " + settings.key}, json=payload
        ) as response:
            response.raise_for_status()
            data = bytearray()
            async for chunk in response.aiter_bytes():
                data.extend(chunk)
                if len(data) > 524288:
                    raise GatewayError("Model response too large")
        result = json.loads(data)
        answer = result["choices"][0]["message"]["content"]
        if answer is None:
            answer = ""
        tokens = result.get("usage")
        if not isinstance(tokens, dict):
            raise GatewayError("missing_usage")
        usage = Usage(inputTokens=tokens["prompt_tokens"], outputTokens=tokens["completion_tokens"])
        if not usage.input_tokens or (answer != "" and not usage.output_tokens):
            raise GatewayError("missing_usage")
        return Completion(answer, usage)
    except httpx.HTTPStatusError as error:
        code = error.response.status_code
        delay = None
        if code in {429, 500, 502, 503, 504}:
            header = error.response.headers.get("retry-after")
            if header is None:
                delay = 1.0 if code == 429 else .45
            elif header.isascii() and header.isdigit():
                delay = max(.25, float(header))
        raise GatewayError(f"http_{code}", retry_after=delay) from error
    except (httpx.ConnectError, httpx.ConnectTimeout, httpx.RemoteProtocolError) as error:
        raise GatewayError(type(error).__name__, retry_after=.4) from error
    except httpx.HTTPError as error:
        raise GatewayError(type(error).__name__) from error
    except (ValueError, KeyError, IndexError, TypeError, ValidationError) as error:
        raise GatewayError("invalid_gateway_response") from error
