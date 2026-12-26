import json

import pytest

from guide_agent.gateway import GatewayError
from guide_agent.reply_parser import unpack_reply


def test_structured_options_take_priority_over_leaked_metadata():
    raw = json.dumps({
        "messages": ["第一段", "第二段", "第三段", "第四段", "第五段", 'suggestions: ["泄漏"]'],
        "suggestions": ["1. 继续", "继续", "换\n行", "<标签>", "看看", "聊聊", "多余"],
    })
    assert unpack_reply(raw) == ("第一段\n\n第二段\n\n第三段\n\n第四段\n第五段", ["继续", "看看", "聊聊"])


@pytest.mark.parametrize(("raw", "reason"), [
    ('{"text":42}', "missing_reply_text"),
    ('{"text":"截断', "invalid_reply_json"),
    ('[[NEXT]][[NEXT]]', "empty_reply"),
])
def test_unusable_answer_retains_retry_signal(raw, reason):
    with pytest.raises(GatewayError) as caught:
        unpack_reply(raw)
    assert str(caught.value) == reason
    assert caught.value.retry_after == .25
