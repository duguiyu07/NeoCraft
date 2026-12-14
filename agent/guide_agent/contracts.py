from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Kind = Literal["province", "post", "page"]
ShortText = Annotated[str, StringConstraints(min_length=1, max_length=200)]
MessageText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3500)]


class Message(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["user", "assistant"]
    content: MessageText


class Target(BaseModel):
    kind: Kind
    id: Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9-]{0,95}$")]
    label: ShortText
    aliases: list[ShortText] = Field(max_length=32)


class Action(BaseModel):
    kind: Kind
    id: str
    label: str


class Reading(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(max_length=500)
    excerpt: str = Field(max_length=8000)
    focus: str = Field(max_length=1000)


class Evidence(BaseModel):
    title: str = Field(max_length=500)
    excerpt: str = Field(max_length=3600)
    place: str = Field(max_length=500)


class Context(BaseModel):
    purpose: Literal["recommend", "compare", "detail"]
    sources: list[Evidence] = Field(min_length=1, max_length=3)


class GuideRequest(BaseModel):
    context: Context | None = None
    model_config = ConfigDict(extra="forbid")
    request_id: UUID = Field(alias="requestId")
    trace_id: UUID = Field(alias="traceId")
    deadline_at: int = Field(alias="deadlineAt", gt=0)
    expected_provider_id: str = Field(alias="expectedProviderId", min_length=1, max_length=120)
    messages: list[Message] = Field(min_length=1, max_length=13)
    reading: Reading | None = None
    budget: int = Field(default=20000, ge=1, le=100_000_000)
    catalog: list[Target] = Field(max_length=5000)

    @model_validator(mode="after")
    def check_latest_message(self):
        if self.messages[-1].role != "user" or len(self.messages[-1].content) > 1000:
            raise ValueError("The latest message must be a user message of at most 1000 characters")
        return self


class Usage(BaseModel):
    input_tokens: int = Field(alias="inputTokens", ge=0)
    output_tokens: int = Field(alias="outputTokens", ge=0)


class Reply(BaseModel):
    text: MessageText
    outcome: Literal["matched", "ambiguous", "unmatched", "conversation"]
    action: Action | None = None
    choices: list[Action] | None = None
    usage: Usage | None = None
    suggestions: list[Annotated[str, StringConstraints(min_length=1, max_length=32)]] = Field(default_factory=list, max_length=3)

