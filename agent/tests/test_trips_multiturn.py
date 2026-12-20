import json
import time
from datetime import date, timedelta
from uuid import uuid4

import httpx
import pytest

from guide_agent.contracts import GuideRequest
from guide_agent.model import DEEPSEEK_ENDPOINT, Settings
from guide_agent.mock_trips import parse
from guide_agent.trips import plan

MOCK_SETTINGS = Settings("mock", DEEPSEEK_ENDPOINT, "mock", "", "test-key", 1, True)
LIVE_SETTINGS = Settings("deepseek", DEEPSEEK_ENDPOINT, "model", "synthetic", "test-key", 1, True)


def make_req(messages, params=None, sources=None, previous=None):
    msgs = [
        {"role": "user", "content": m} if isinstance(m, str) else m
        for m in messages
    ]
    ctx = (
        {"purpose": "references", "sources": sources}
        if sources is not None
        else {"purpose": "references", "sources": [{"place": "浙江 · 杭州", "title": "龙井", "excerpt": "茶文化"}]}
    )
    trip = {"params": dict(params or {})}
    if previous is not None:
        trip["previous"] = previous.model_dump()
    return GuideRequest(
        requestId=uuid4(),
        traceId=uuid4(),
        deadlineAt=int((time.time() + 25) * 1000),
        expectedProviderId="test",
        messages=msgs,
        catalog=[],
        trip=trip,
        context=ctx,
    )


def llm_json(payload):
    return httpx.Response(
        200,
        json={
            "choices": [{"message": {"content": json.dumps(payload, ensure_ascii=False)}}],
            "usage": {"prompt_tokens": 120, "completion_tokens": 30},
        },
    )


# ---------------------------------------------------------------------------
# Screenshot 2: Open / Unlimited Budget (Mock + Live)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "phrase",
    [
        "预算不限",
        "不限预算",
        "无限制",
        "预算无限制",
        "没有上限",
        "不设预算",
        "无限制。",
        "都可以",
        "不限",
    ],
)
async def test_mock_screenshot2_unlimited_budget_variants(phrase):
    params = {"_interactive": "1", "city": "杭州", "origin": "上海", "days": "3", "date": "待定", "people": "2"}
    history = [
        {"role": "user", "content": "从上海出发去杭州三天，2人，日期待定"},
        {"role": "assistant", "content": "这次旅行的预算是多少？"},
        {"role": "user", "content": phrase},
    ]
    res = await plan(MOCK_SETTINGS, None, make_req(history, {**params, "lastQuestion": "这次旅行的预算是多少？"}))
    assert res.trip.status == "waiting"
    assert res.trip.params["budget"] == "不限"
    assert "basis" not in res.trip.params
    assert "strength" not in res.trip.params
    assert "预算是多少" not in res.text
    assert "预算不限" in res.text
    assert "生成旅行简报" in res.suggestions


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "llm_changes",
    [
        {"budget": None},
        {"budget": "预算不限"},
        {"budget": "不限预算"},
        {"budget": "无限制"},
        {},
    ],
)
async def test_live_screenshot2_unlimited_budget_resists_null_and_synonyms(llm_changes):
    seen_payloads = []

    def respond(req):
        seen_payloads.append(json.loads(req.content))
        return llm_json(
            {
                "action": "plan",
                "changes": llm_changes,
                "text": "预算不限，先整理三天路线。",
                "suggestions": [],
                "activities": [["西湖", "灵隐寺"], ["龙井村", "茶博馆"], ["河坊街", "运河"]],
            }
        )

    params = {
        "_interactive": "1",
        "city": "杭州",
        "origin": "上海",
        "days": "3",
        "date": "待定",
        "people": "2",
        "lastQuestion": "这次旅行的预算是多少？",
    }
    history = [
        {"role": "user", "content": "从上海出发去杭州3天，2人，日期待定"},
        {"role": "assistant", "content": "这次旅行的预算是多少？"},
        {"role": "user", "content": "预算不限"},
    ]
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        step1 = await plan(LIVE_SETTINGS, client, make_req(history, params))
        assert step1.trip.params["budget"] == "不限"
        assert step1.trip.status == "waiting"
        assert "预算是多少" not in step1.text
        assert "预算不限" in step1.text
        assert "生成旅行简报" in step1.suggestions

        history.extend([{"role": "assistant", "content": step1.text}, {"role": "user", "content": "无限制"}])
        step2 = await plan(LIVE_SETTINGS, client, make_req(history, step1.trip.params))
        assert step2.trip.params["budget"] == "不限"
        assert "预算是多少" not in step2.text
        assert "生成旅行简报" in step2.suggestions
    assert len(seen_payloads) == 2


@pytest.mark.asyncio
async def test_budget_counter_case_and_withdrawal_and_nonpositive_mock_and_live():
    # Counter-case: soft limit keeps target numeric budget (Mock)
    p = parse({"_interactive": "1", "city": "成都", "origin": "北京"}, "没有硬限制但最好控制在一万", date(2026, 12, 17))
    assert p["budget"] == "10000" and p["strength"] == "目标"

    # Non-positive budget rejected/ignored (Mock)
    p_zero = parse({}, "预算0元", date(2026, 12, 17))
    p_neg = parse({}, "预算-500元", date(2026, 12, 17))
    assert "budget" not in p_zero
    assert "budget" not in p_neg

    # Withdrawal without resurrection (Mock)
    params = {"_interactive": "1", "city": "成都", "origin": "北京", "days": "3", "date": "待定", "people": "2"}
    msgs = [
        {"role": "user", "content": "从北京出发去成都3天，2人，日期待定，预算不限"},
        {"role": "assistant", "content": "成都 · 3 天 · 灵活时间\n北京出发 · 2 人 · 预算不限"},
        {"role": "user", "content": "撤回预算"},
    ]
    withdrawn = await plan(MOCK_SETTINGS, None, make_req(msgs, {**params, "budget": "不限"}))
    assert "budget" not in withdrawn.trip.params
    assert withdrawn.trip.status == "waiting"
    assert "预算" in withdrawn.text

    # Subsequent turn mentioning days/people must NOT resurrect earlier "预算不限"
    msgs.extend([{"role": "assistant", "content": withdrawn.text}, {"role": "user", "content": "改成4天"}])
    after_edit = await plan(MOCK_SETTINGS, None, make_req(msgs, withdrawn.trip.params))
    assert after_edit.trip.params["days"] == "4"
    assert "budget" not in after_edit.trip.params
    assert "预算" in after_edit.text

    # Live mode: LLM emits budget: 0 or -500 -> never persisted as ¥0/negative cap;
    # LLM emits null for unmentioned origin -> does NOT wipe origin!
    calls = []

    def respond(req):
        calls.append(json.loads(req.content))
        return llm_json(
            {
                "action": "plan",
                "changes": {"budget": 0 if len(calls) == 1 else -500, "origin": None},
                "text": "已记录。",
                "activities": [],
            }
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        res = await plan(
            LIVE_SETTINGS,
            client,
            make_req(
                [{"role": "user", "content": "预算改成0元"}],
                {"_interactive": "1", "city": "成都", "origin": "西安", "days": "2", "date": "待定", "people": "1"},
            ),
        )
        res_neg = await plan(
            LIVE_SETTINGS,
            client,
            make_req(
                [{"role": "user", "content": "先不设金额"}],
                {"_interactive": "1", "city": "成都", "origin": "西安", "days": "2", "date": "待定", "people": "1"},
            ),
        )
    assert res.trip.params["origin"] == "西安"
    assert res.trip.params.get("budget") != "0"
    assert res.trip.status == "waiting" and "预算" in res.text
    assert res_neg.trip.params["origin"] == "西安"
    assert res_neg.trip.params.get("budget") != "-500"
    assert res_neg.trip.status == "waiting" and "预算" in res_neg.text


# ---------------------------------------------------------------------------
# Screenshot 1: Multi-City + "继续规划" + >5 turns + No Reset (Mock + Live)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_mock_screenshot1_multicity_and_continue_planning():
    # Exact Screenshot 1 flow + unseen city variant
    for flow in (
        ("从北京出发，去日本旅行", "东京、大阪、京都", "三城都去，飞机+新干线", "先规划东京", "北京", "东京"),
        ("从武汉出发，去川渝旅行", "成都、重庆", "两城都去，高铁+飞机", "先规划成都", "武汉", "成都"),
    ):
        u1, u2, u3, pick_city, origin_city, target_city = flow
        history = [{"role": "user", "content": u1}]
        r1 = await plan(MOCK_SETTINGS, None, make_req(history, {"_interactive": "1"}))
        assert r1.trip.params.get("origin") == origin_city
        assert r1.trip.status == "waiting"

        history.extend([{"role": "assistant", "content": r1.text}, {"role": "user", "content": u2}])
        r2 = await plan(MOCK_SETTINGS, None, make_req(history, r1.trip.params))
        assert r2.trip.status == "waiting"
        assert "这次想去哪里" not in r2.text
        assert target_city in r2.text or any(target_city in s for s in r2.suggestions)

        history.extend([{"role": "assistant", "content": r2.text}, {"role": "user", "content": u3}])
        r3 = await plan(MOCK_SETTINGS, None, make_req(history, r2.trip.params))
        assert r3.trip.status == "waiting"
        assert r3.trip.params.get("origin") == origin_city
        assert r3.trip.params.get("transport") == "自动"
        assert "这次想去哪里" not in r3.text
        assert f"先规划{target_city}" in r3.suggestions

        history.extend([{"role": "assistant", "content": r3.text}, {"role": "user", "content": pick_city}])
        r4 = await plan(MOCK_SETTINGS, None, make_req(history, r3.trip.params))
        assert r4.trip.params.get("city") == target_city
        assert r4.trip.params.get("origin") == origin_city
        assert "days" not in r4.trip.params  # no fabricated days!

        history.extend([{"role": "assistant", "content": r4.text}, {"role": "user", "content": "继续规划"}])
        r5 = await plan(MOCK_SETTINGS, None, make_req(history, r4.trip.params))
        assert r5.trip.status == "waiting"
        assert r5.trip.params.get("origin") == origin_city
        assert r5.trip.params.get("city") == target_city
        assert "从哪里出发" not in r5.text
        assert f"出发地还是{origin_city}" not in r5.text


@pytest.mark.asyncio
async def test_live_screenshot1_multicity_long_history_and_anti_reconfirm():
    seen_dialogues = []

    def respond(req):
        body = json.loads(req.content)
        user_payload = json.loads(body["messages"][-1]["content"])
        seen_dialogues.append(user_payload["最近对话"])
        step = len(seen_dialogues)
        if step == 1:
            # Multi-city turn: even if LLM outputs action="plan" without city, checkpoint must NOT ask "这次想去哪里？"
            return llm_json({"action": "plan", "changes": {"transport": "飞机+新干线"}, "text": "已记录三城和交通方式。", "activities": []})
        if step == 2:
            # Long dialogue (>5 messages) Turn: LLM tries to re-confirm origin="北京" -> triggers repair!
            return llm_json({"action": "ask", "changes": {}, "text": "出发地还是北京吗？", "suggestions": ["是的"]})
        # Repair attempt after anti-reconfirmation error: asks next missing slot (days)
        return llm_json({"action": "ask", "changes": {}, "text": "这次打算玩几天？", "suggestions": ["三天", "五天"]})

    # > 5 messages total (7 messages: Turn 1 origin is outside [-5:] slice!)
    history = [
        {"role": "user", "content": "从北京出发，去日本旅行"},
        {"role": "assistant", "content": "目前单次支持规划一个已收录城市，你想先规划东京吗？"},
        {"role": "user", "content": "东京、大阪、京都"},
        {"role": "assistant", "content": "这版一次安排一个目的地，想先规划哪一站？"},
        {"role": "user", "content": "三城都去，飞机+新干线"},
    ]
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        r_multi = await plan(LIVE_SETTINGS, client, make_req(history, {"_interactive": "1", "origin": "北京"}))
        assert r_multi.trip.status == "waiting"
        assert "这次想去哪里" not in r_multi.text
        assert "先规划东京" in r_multi.suggestions
        assert r_multi.trip.params["origin"] == "北京"
        assert r_multi.trip.params["transport"] == "自动"

        history.extend(
            [
                {"role": "assistant", "content": r_multi.text},
                {"role": "user", "content": "先规划东京"},
                {"role": "assistant", "content": "好的，在东京想玩几天？"},
                {"role": "user", "content": "继续规划"},
            ]
        )
        # 9 messages total -> Turn 1 ("从北京出发，去日本旅行") must still be present in 最近对话!
        r_cont = await plan(LIVE_SETTINGS, client, make_req(history, {**r_multi.trip.params, "city": "东京"}))
    assert len(seen_dialogues[1]) == 9
    assert seen_dialogues[1][0][1] == "从北京出发，去日本旅行"
    assert r_cont.trip.params["origin"] == "北京"
    assert r_cont.trip.params["city"] == "东京"
    assert "出发地还是北京" not in r_cont.text
    assert "从哪里出发" not in r_cont.text


@pytest.mark.asyncio
async def test_live_reconfirm_fallback_does_not_502_and_editing_continue():
    # If LLM re-asks confirmed slot on BOTH attempts, attempt 1 falls back to checkpoint cleanly (no GatewayError)
    attempts = []

    def stubborn_reask(_req):
        attempts.append(1)
        return llm_json({"action": "ask", "changes": {}, "text": "请问一共几人同行？", "suggestions": ["1人"]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(stubborn_reask)) as client:
        res = await plan(
            LIVE_SETTINGS,
            client,
            make_req(
                [{"role": "user", "content": "继续规划"}],
                {"_interactive": "1", "city": "苏州", "origin": "南京", "days": "2", "date": "待定", "people": "2"},
            ),
        )
    assert len(attempts) == 2
    assert res.trip.status == "waiting"
    assert "几人" not in res.text
    assert "预算" in res.text

    # Mock _editing mode: "继续规划" must NOT fall into generic "可以保留原路线，选一个时段安排附近的街区或博物馆。想调整哪一天？"
    draft_prompt = await plan(
        MOCK_SETTINGS,
        None,
        make_req(["从南京出发去苏州两天，2人，预算不限，日期待定"], {"_interactive": "1"}),
    )
    original = (await plan(MOCK_SETTINGS, None, make_req(["生成旅行简报"], draft_prompt.trip.params))).trip
    edit_body = make_req(["继续规划"], {**original.params, "_editing": "1"}, previous=original)
    cont_edit = await plan(MOCK_SETTINGS, None, edit_body)
    assert "可以保留原路线" not in cont_edit.text


# ---------------------------------------------------------------------------
# Screenshot 3: Preserve Origin + TBD Date + No Fabricated Days (Mock + Live)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "origin_city,dest_city,tbd_phrase",
    [
        ("北京", "天津", "日期待定，先安排行程"),
        ("西安", "成都", "时间待定"),
        ("南京", "苏州", "灵活时间"),
        ("武汉", "长沙", "日期还没定"),
        ("广州", "厦门", "先按待定"),
    ],
)
async def test_mock_screenshot3_preserve_origin_tbd_no_fabricated_days(origin_city, dest_city, tbd_phrase):
    msgs = [{"role": "user", "content": f"从{origin_city}出发，去{dest_city}的旅行，帮我计划一下"}]
    r1 = await plan(MOCK_SETTINGS, None, make_req(msgs, {"_interactive": "1"}))
    assert r1.trip.status == "waiting"
    assert r1.trip.params["origin"] == origin_city
    assert r1.trip.params["city"] == dest_city
    assert "days" not in r1.trip.params
    assert "三日" not in r1.text and "3天" not in r1.text and "4天" not in r1.text

    msgs.extend([{"role": "assistant", "content": r1.text}, {"role": "user", "content": tbd_phrase}])
    r2 = await plan(MOCK_SETTINGS, None, make_req(msgs, r1.trip.params))
    assert r2.trip.status == "waiting"
    assert r2.trip.params["origin"] == origin_city
    assert r2.trip.params["date"] == "待定"
    assert "从哪里出发" not in r2.text
    assert "几天" in r2.text


@pytest.mark.asyncio
async def test_live_screenshot3_blocks_fabricated_days_and_recovers_origin():
    calls = []

    def respond(req):
        calls.append(json.loads(req.content))
        if len(calls) == 1:
            # Turn 1 attempt 0: LLM hallucinates days=3 and "天津三日已经了解" while omitting origin
            return llm_json(
                {
                    "action": "ask",
                    "changes": {"city": "天津", "days": 3},
                    "text": "天津三日已经了解，请问准备哪天出发？",
                    "suggestions": ["明天", "日期待定"],
                }
            )
        if len(calls) == 2:
            # Turn 1 attempt 1: LLM corrects without fabricating days
            return llm_json(
                {
                    "action": "ask",
                    "changes": {"city": "天津", "origin": "北京"},
                    "text": "好的，从北京出发去天津，请问计划玩几天？",
                    "suggestions": ["两天", "三天"],
                }
            )
        # Turn 2: LLM forgets origin and returns date: null for "日期待定，先安排行程"
        return llm_json({"action": "plan", "changes": {"date": None}, "text": "先为您安排。", "activities": []})

    history = [{"role": "user", "content": "从北京出发，去天津的旅行，帮我计划一下"}]
    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        r1 = await plan(LIVE_SETTINGS, client, make_req(history, {"_interactive": "1"}))
        assert "days" not in r1.trip.params
        assert r1.trip.params["origin"] == "北京"
        assert r1.trip.params["city"] == "天津"
        assert "天津三日" not in r1.text

        history.extend([{"role": "assistant", "content": r1.text}, {"role": "user", "content": "日期待定，先安排行程"}])
        r2 = await plan(LIVE_SETTINGS, client, make_req(history, r1.trip.params))
    assert r2.trip.status == "waiting"
    assert r2.trip.params["origin"] == "北京"
    assert r2.trip.params["date"] == "待定"
    assert "从哪里出发" not in r2.text
    assert "几天" in r2.text


@pytest.mark.asyncio
async def test_live_option_day_phrasing_not_flagged_as_fabrication():
    # Option phrasing like "两天、三天" or "1到10天" must NOT be flagged as fabricated duration
    calls = []

    def respond(_req):
        calls.append(1)
        return llm_json(
            {
                "action": "ask",
                "changes": {"city": "泉州", "origin": "福州"},
                "text": "你想安排两天、三天还是更长时间的行程？",
                "suggestions": ["两天", "三天"],
            }
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        res = await plan(
            LIVE_SETTINGS,
            client,
            make_req([{"role": "user", "content": "从福州出发去泉州"}], {"_interactive": "1"}),
        )
    assert len(calls) == 1
    assert res.trip.status == "waiting"
    assert "days" not in res.trip.params
    assert "两天、三天" in res.text


# ---------------------------------------------------------------------------
# §6 Audited Edge Cases (Mock + Live)
# ---------------------------------------------------------------------------


def test_mock_slots_edge_cases():
    today = date(2026, 12, 17)

    # Destination clarification must NOT overwrite origin
    p = parse({"city": "杭州"}, "成都吧", today, last_question="这次想去哪里？")
    assert p["city"] == "成都" and "origin" not in p
    p2 = parse({"city": "杭州"}, "改成成都", today, last_question="想玩几天？")
    assert p2["city"] == "成都" and "origin" not in p2

    # Bare city ONLY sets origin when last_question asks about origin
    p3 = parse({"city": "杭州"}, "南京", today, last_question="从哪里出发？")
    assert p3["origin"] == "南京" and p3["city"] == "杭州"

    # Negative city correction: "不去杭州，改去成都" -> city=成都, no choices
    p4 = parse({"_interactive": "1"}, "不去杭州，改去成都", today)
    assert p4["city"] == "成都" and "choices" not in p4

    # Origin variants
    assert parse({}, "出发地上海", today)["origin"] == "上海"
    assert parse({}, "我在西安，去洛阳", today) == {"origin": "西安", "city": "洛阳"}
    assert parse({}, "本地出发，去厦门", today) == {"origin": "当地", "city": "厦门"}
    assert parse({}, "从北京市去天津市", today) == {"origin": "北京", "city": "天津"}

    # Duration edge cases
    assert parse({}, "天津三日", today)["days"] == "3"
    assert parse({"days": "5"}, "第十二天换一下", today)["days"] == "5"
    assert parse({"days": "2"}, "改成三晚", today)["days"] == "4"

    # People implicit counts
    assert parse({}, "一个人去丽江", today)["people"] == "1"
    assert parse({}, "情侣去大理", today)["people"] == "2"
    assert parse({}, "我俩去苏州", today)["people"] == "2"
    assert parse({}, "两大一小去青岛", today)["people"] == "3"

    # Self-drive
    p_drive = parse({}, "从成都自驾去大理", today)
    assert p_drive["drive"] == "是" and p_drive["transport"] == "自理"


@pytest.mark.asyncio
async def test_mock_choices_not_resurrected_across_turns():
    history = [
        {"role": "user", "content": "从北京出发，杭州和苏州"},
        {"role": "assistant", "content": "提到的目的地有杭州、苏州。这版一次安排一个目的地。想先规划哪一站？"},
        {"role": "user", "content": "去杭州"},
        {"role": "assistant", "content": "这次想玩几天？"},
        {"role": "user", "content": "3天"},
    ]
    res = await plan(MOCK_SETTINGS, None, make_req(history, {"_interactive": "1", "origin": "北京", "city": "杭州", "lastQuestion": "这次想玩几天？"}))
    assert res.trip.params["city"] == "杭州"
    assert res.trip.params["days"] == "3"
    assert "choices" not in res.trip.params


@pytest.mark.asyncio
async def test_live_past_iso_date_graceful_checkpoint_fallback_no_502():
    calls = []

    def respond(_req):
        calls.append(1)
        return llm_json(
            {
                "action": "plan",
                "changes": {"city": "厦门", "origin": "福州", "days": 2, "people": 1, "date": "2020-01-01", "budget": "不限"},
                "text": "按2020-01-01安排。",
                "activities": [],
            }
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        res = await plan(LIVE_SETTINGS, client, make_req(["2020-01-01出发"], {"_interactive": "1"}))
    assert len(calls) == 2
    assert res.trip.status == "waiting"
    assert "date" not in res.trip.params
    assert "不能早于今天" in res.text
    assert "日期待定" in res.suggestions


@pytest.mark.asyncio
async def test_trip_tools_invalid_city_and_unsupported_destinations_live_and_mock():
    # Invalid TripTools city with default button prompt -> polite unsupported prompt
    r_btn = await plan(
        MOCK_SETTINGS,
        None,
        make_req(["按这些条件规划旅行"], {"_interactive": "1", "city": "亚特兰蒂斯"}),
    )
    assert r_btn.trip.status == "waiting"
    assert "目前还没有这座城市的路线资料" in r_btn.text

    # Invalid TripTools city when user supplies valid city in q -> proceeds with valid city!
    r_valid = await plan(
        MOCK_SETTINGS,
        None,
        make_req(["从南京出发去成都两天"], {"_interactive": "1", "city": "亚特兰蒂斯"}),
    )
    assert r_valid.trip.params.get("city") == "成都"
    assert "目前还没有这座城市的路线资料" not in r_valid.text

    # City in CITIES (cities.json) but absent from DESTINATIONS (destinations.json), e.g. "东京" / "龙泉"
    future = (date.today() + timedelta(days=10)).isoformat()

    def respond_unsupported(city):
        return lambda _req: llm_json(
            {
                "action": "plan",
                "changes": {"city": city, "origin": "上海", "days": 2, "people": 1, "date": future, "budget": "不限"},
                "text": f"安排{city}行程。",
                "activities": [],
            }
        )

    for city in ("东京", "龙泉"):
        async with httpx.AsyncClient(transport=httpx.MockTransport(respond_unsupported(city))) as client:
            res = await plan(
                LIVE_SETTINGS,
                client,
                make_req(
                    [f"生成旅行简报，{future}去{city}两天"],
                    {"_interactive": "1", "_generate": "yes"},
                ),
            )
        assert res.trip.status == "waiting"
        assert "暂不支持实时交通、住宿和景点查询" in res.text
        assert "这次没有查到合适的行程" not in res.text
        assert "日期待定，先安排行程" in res.suggestions


@pytest.mark.asyncio
async def test_non_interactive_defaults_preserved_mock_and_live():
    # Mock non-interactive (no _interactive): "去杭州" -> uses defaults when enough, or asks without forcing interactive confirmation
    r_mock = await plan(MOCK_SETTINGS, None, make_req(["从北京去杭州两天，日期待定，预算不限"]))
    assert r_mock.trip.status == "draft"
    assert r_mock.trip.params["people"] == "1"

    # Live non-interactive: action="plan" fills defaults (days=2, people=1, origin=当地, date=待定, budget=不限)
    def respond(_req):
        return llm_json(
            {
                "action": "plan",
                "changes": {"city": "苏州"},
                "text": "推荐苏州两日慢游。",
                "activities": [["拙政园", "平江路"], ["留园", "山塘街"]],
            }
        )

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as client:
        r_live = await plan(LIVE_SETTINGS, client, make_req(["想去苏州逛逛"]))
    assert r_live.trip.status == "draft"
    assert r_live.trip.params["city"] == "苏州"
    assert r_live.trip.params["days"] == "2"
    assert r_live.trip.params["people"] == "1"
    assert r_live.trip.params["origin"] == "当地"
    assert r_live.trip.params["date"] == "待定"
    assert r_live.trip.params["budget"] == "不限"


@pytest.mark.asyncio
async def test_challenger_negations_origin_edits_sights_and_party_size_mock():
    base = {"_interactive": "1", "city": "杭州", "origin": "北京", "days": "3", "date": "待定"}
    for phrase in ("出发地改成上海", "起点换成上海"):
        res = await plan(MOCK_SETTINGS, None, make_req([phrase], dict(base)))
        assert res.trip.params["origin"] == "上海"
        assert res.trip.params["city"] == "杭州"

    r_neg_city = await plan(MOCK_SETTINGS, None, make_req(["杭州不去了，改去南京"], dict(base)))
    assert r_neg_city.trip.params["city"] == "南京"
    assert "choices" not in r_neg_city.trip.params

    r_neg_origin = await plan(MOCK_SETTINGS, None, make_req(["不从北京出发，从上海出发去杭州"], {"_interactive": "1"}))
    assert r_neg_origin.trip.params["origin"] == "上海"
    assert r_neg_origin.trip.params["city"] == "杭州"

    for sight_query in ("去杭州看西湖和雷峰塔", "想去杭州的西湖和灵隐寺"):
        r_sights = await plan(MOCK_SETTINGS, None, make_req([sight_query], {"_interactive": "1"}))
        assert r_sights.trip.params["city"] == "杭州"
        assert "choices" not in r_sights.trip.params
        assert "这版一次安排一个目的地" not in r_sights.text

    r_couple = await plan(MOCK_SETTINGS, None, make_req(["我们俩去杭州"], {"_interactive": "1"}))
    assert r_couple.trip.params["city"] == "杭州"
    assert r_couple.trip.params["people"] == "2"

    # Spaced ordinal + activity ("第 2 天改去博物馆") preserves days & city (does not set days=2)
    r_spaced = await plan(
        MOCK_SETTINGS,
        None,
        make_req(["第 2 天改去博物馆"], {**base, "days": "5"}),
    )
    assert r_spaced.trip.params["city"] == "杭州"
    assert r_spaced.trip.params["days"] == "5"
    assert "choices" not in r_spaced.trip.params

    prompt = await plan(
        MOCK_SETTINGS,
        None,
        make_req(["从上海出发去杭州三天，2人，预算不限，日期待定"], {"_interactive": "1"}),
    )
    original = (await plan(MOCK_SETTINGS, None, make_req(["生成旅行简报"], prompt.trip.params))).trip
    edit_res = await plan(
        MOCK_SETTINGS,
        None,
        make_req(["第 2 天改成博物馆"], {**original.params, "_editing": "1"}, previous=original),
    )
    assert edit_res.trip.params["city"] == "杭州"
    assert edit_res.trip.params["days"] == "3"
    assert "choices" not in edit_res.trip.params
    assert any(item.day == 2 and "博物馆" in item.title for item in edit_res.trip.items)


@pytest.mark.asyncio
async def test_challenger_budget_5000_target_and_withdraw_mock_and_live():
    # Mock: "预算没有硬限制，大概5000" -> "5000", NOT "不限"
    r_target = await plan(
        MOCK_SETTINGS,
        None,
        make_req(
            ["预算没有硬限制，大概5000"],
            {"_interactive": "1", "city": "杭州", "origin": "上海", "days": "2", "date": "待定", "people": "2"},
        ),
    )
    assert r_target.trip.params["budget"] == "5000"
    assert r_target.trip.params["strength"] == "目标"

    # Mock: "不要预算了" withdraws budget without resurrecting prior "5000"
    msgs = [
        {"role": "user", "content": "从上海出发去杭州两天，2人，日期待定，预算没有硬限制，大概5000"},
        {"role": "assistant", "content": "杭州 · 2 天 · 灵活时间"},
        {"role": "user", "content": "不要预算了"},
    ]
    r_withdraw = await plan(MOCK_SETTINGS, None, make_req(msgs, r_target.trip.params))
    assert "budget" not in r_withdraw.trip.params
    assert r_withdraw.trip.status == "waiting" and "预算" in r_withdraw.text

    # Live: LLM obeys/misreads soft target vs withdraw
    def respond_target(_req):
        return llm_json({"action": "plan", "changes": {"budget": "不限"}, "text": "预算不限。", "activities": [["西湖", "灵隐寺"], ["龙井", "运河"]]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond_target)) as client:
        r_live_target = await plan(
            LIVE_SETTINGS,
            client,
            make_req(
                ["预算没有硬限制，大概5000"],
                {"_interactive": "1", "city": "杭州", "origin": "上海", "days": "2", "date": "待定", "people": "2"},
            ),
        )
    assert r_live_target.trip.params["budget"] == "5000"
    assert r_live_target.trip.params["strength"] == "目标"


@pytest.mark.asyncio
async def test_challenger_live_claims_duration_and_repeated_slot_guards():
    # 1. Catches "为您规划4天天津之旅" when days is unconfirmed; repairs on attempt 1
    calls_claim = []

    def respond_claim(_req):
        calls_claim.append(1)
        if len(calls_claim) == 1:
            return llm_json({"action": "ask", "changes": {"city": "天津", "origin": "北京"}, "text": "为您规划4天天津之旅，哪天出发？", "suggestions": ["明天"]})
        return llm_json({"action": "ask", "changes": {"city": "天津", "origin": "北京"}, "text": "想去天津玩几天？", "suggestions": ["两天", "三天"]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond_claim)) as client:
        r_claim = await plan(LIVE_SETTINGS, client, make_req(["从北京去天津"], {"_interactive": "1"}))
    assert len(calls_claim) == 2
    assert "4天" not in r_claim.text
    assert "days" not in r_claim.trip.params

    # 2. Allows option phrasing "想玩两天/三天的行程呢？" in a single call
    calls_opt = []

    def respond_opt(_req):
        calls_opt.append(1)
        return llm_json({"action": "ask", "changes": {"city": "天津", "origin": "北京"}, "text": "想玩两天/三天的行程呢？", "suggestions": ["两天", "三天"]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond_opt)) as client:
        r_opt = await plan(LIVE_SETTINGS, client, make_req(["从北京去天津"], {"_interactive": "1"}))
    assert len(calls_opt) == 1
    assert r_opt.text == "想玩两天/三天的行程呢？"

    # 3. Catches repeated_slot "出发地是北京，对吗？" when origin="北京" is already confirmed
    calls_rep = []

    def respond_rep(_req):
        calls_rep.append(1)
        if len(calls_rep) == 1:
            return llm_json({"action": "ask", "changes": {}, "text": "出发地是北京，对吗？", "suggestions": ["是的"]})
        return llm_json({"action": "ask", "changes": {}, "text": "这次想玩几天？", "suggestions": ["两天", "三天"]})

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond_rep)) as client:
        r_rep = await plan(
            LIVE_SETTINGS,
            client,
            make_req(["继续规划"], {"_interactive": "1", "city": "天津", "origin": "北京"}),
        )
    assert len(calls_rep) == 2
    assert "出发地是北京" not in r_rep.text
    assert "几天" in r_rep.text
