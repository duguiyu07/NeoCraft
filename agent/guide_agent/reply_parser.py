"""Decode structured and legacy replies without exposing provider metadata."""
import json
import re

from .gateway import GatewayError


# Some providers append a second, unquoted field or put the suggestions in text.
_METADATA = re.compile(
    r'''(?:^|\[\[NEXT\]\]|\s|[,，}]|(?<=[。！？!?]))(?:\x60{3}(?:json)?\s*)?\{?\s*["']?suggest(?:ion)?s?["']?\s*(?:[:：=]|(?=\[))\s*''',
    re.I,
)
_ARRAY = re.compile(r'''(?:^|\[\[NEXT\]\]|\n)\s*(?=\[\s*["'“])''')


def split_metadata(body: str, options: list) -> tuple[str, list]:
    field = _METADATA.search(body)
    if field is None:
        field = _ARRAY.search(body)
    if field:
        tail = body[field.end():].strip()
        body = body[:field.start()].rstrip()
        if not options and tail.startswith("["):
            try:
                options, _ = json.JSONDecoder(strict=False).raw_decode(tail)
            except ValueError:
                options = []
    if not body.strip() or body.strip() in ("[]", "null", "{}"):
        raise GatewayError("empty_reply", retry_after=.25)
    return body, options


def _decode(raw: str) -> tuple[str, list]:
    cleaned = re.sub(r"^\s*\x60{3}(?:json)?\s*|\s*\x60{3}\s*$", "", raw, flags=re.I)
    cleaned = cleaned.strip()
    if cleaned.startswith("{"):
        try:
            # Models sometimes include literal newlines or append a closing fence.
            payload, _ = json.JSONDecoder(strict=False).raw_decode(cleaned)
        except ValueError as exc:
            # Salvage only an intact first text value when the suggestions were cut off.
            prefix = re.match(r'^\{\s*"text"\s*:\s*', cleaned)
            if not prefix:
                raise GatewayError("invalid_reply_json", retry_after=.25) from exc
            try:
                value, end = json.JSONDecoder(strict=False).raw_decode(cleaned, prefix.end())
                if not re.match(r'^\s*(?:,|$)', cleaned[end:]):
                    raise ValueError()
            except ValueError as error:
                raise GatewayError("invalid_reply_json", retry_after=.25) from error
            payload = {"text": value}
        body = next((payload[k] for k in ("text", "reply", "answer", "messages") if payload.get(k)), None)
        if isinstance(body, list):
            body = "[[NEXT]]".join(item for item in body if isinstance(item, str))
        if not isinstance(body, str):
            raise GatewayError("missing_reply_text", retry_after=.25)
        options = payload.get("suggestions")
        if not isinstance(options, list):
            options = []
    else:
        body, _, tail = cleaned.partition("[[REPLIES]]")
        options = tail.splitlines()
    return split_metadata(body, options)


def unpack_reply(raw: str) -> tuple[str, list[str]]:
    """Separate user-visible text and suggestions from a single completion."""
    body, options = _decode(raw)
    chunks = [s.strip() for s in body.split("[[NEXT]]") if s.strip()]
    if not chunks:
        raise GatewayError("empty_reply", retry_after=.25)
    text = "\n\n".join([*chunks[:3], "\n".join(chunks[3:])]).strip()[:3500]
    return text, _suggestions(options)


def _suggestions(options: list) -> list[str]:
    suggestions = []
    for line in options:
        if not isinstance(line, str) or len(line.splitlines()) != 1:
            continue
        value = re.sub(r"^(?:[-*•]|\d+[.)、])\s*", "", line.strip()).strip(' "“”')
        if (not value or len(value) > 32 or not value.isprintable() or value in suggestions
                or _METADATA.search(value) or _ARRAY.search(value)
                or re.search(r"\[\[|https?://|[<>]|\x60", value, re.I)):
            continue
        suggestions.append(value)
        if len(suggestions) == 3:
            break
    return suggestions
