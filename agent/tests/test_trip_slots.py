from datetime import date
from types import SimpleNamespace

import pytest

from guide_agent.brief import edit_day
from guide_agent.decisions import Changes, claims_duration, merge_conditions, repeated_slot
from guide_agent.mock_trips import parse
from guide_agent.slots import extract_days, is_budget_unlimited


TODAY = date(2026, 12, 17)


def test_activity_edit_preserves_destination_and_total_duration():
    prior = {"city": "杭州", "days": "5", "_interactive": "1"}
    query = "第 2 天改去博物馆"
    assert edit_day(query) == 2
    updated = parse(prior, query, TODAY)
    assert updated["city"] == "杭州" and updated["days"] == "5" and "choices" not in updated
    body = SimpleNamespace(trip=SimpleNamespace(params=prior), messages=[SimpleNamespace(content=query)])
    assert merge_conditions(body, Changes(days=2), TODAY) == prior
    updated = parse(prior, "3天，想去博物馆和美食", TODAY)
    assert updated["city"] == "杭州" and updated["days"] == "3" and "choices" not in updated
    assert "choices" not in parse({}, "想去博物馆和美食", TODAY, "想去哪里？")


def test_sight_lists_and_destination_changes():
    for query in ("去杭州看西湖和雷峰塔", "想去杭州的西湖和灵隐寺", "去杭州逛河坊街和南宋御街"):
        assert parse({}, query, TODAY) == {"city": "杭州"}
    assert "choices" in parse({}, "去杭州和南京", TODAY)
    assert "choices" in parse({"city": "杭州"}, "改去亚特兰蒂斯", TODAY)
    for query in ("杭州不去了，改去南京", "杭州取消，改去南京"):
        assert parse({"city": "杭州"}, query, TODAY) == {"city": "南京"}


def test_origin_corrections_do_not_change_destination():
    for query in ("出发地改成上海", "起点换成上海", "不从北京出发，从上海出发去杭州", "不是从北京出发，从上海出发"):
        assert parse({"city": "杭州", "origin": "北京"}, query, TODAY) == {"city": "杭州", "origin": "上海"}


def test_approximate_days_and_colloquial_party_size():
    for query in ("两三天", "三四天", "四五天"):
        assert extract_days(query) is None
    assert extract_days("二十三天") == 23
    for query in ("我们俩", "咱们俩"):
        assert parse({}, query, TODAY)["people"] == "2"


def test_offline_transport_preferences():
    for query, preference in (("飞", "飞机"), ("坐飞机", "飞机"), ("改成高铁", "高铁")):
        assert parse({}, query, TODAY) == {"likes": preference}
    assert parse({}, "自驾", TODAY)["transport"] == "自理"


def test_budget_targets_and_withdrawal():
    for query in ("预算没有硬限制，大概5000", "预算没有硬限制，5000", "5000左右", "目标5000"):
        assert not is_budget_unlimited(query)
        p = parse({}, query, TODAY)
        assert p["budget"] == "5000" and p["strength"] == "目标"
    assert "strength" not in parse(p, "不超过3000元", TODAY)
    assert parse({}, "预算不限，2027-01-03出发", TODAY)["budget"] == "不限"
    for query in ("不要预算了", "不需要之前的预算", "删掉预算", "去掉原来的预算"):
        assert parse(p, query, TODAY) == {}


@pytest.mark.parametrize("query", ["随便", "随便安排", "你帮我选"])
def test_offline_delegation_keeps_existing_values(query):
    p = parse({"people": "2", "lastQuestion": "这次想去哪里？"}, query, TODAY)
    assert p == dict(days="2", date="待定", budget="不限", origin="当地", people="2")


def test_duration_claims_and_confirmation_tags():
    assert claims_duration("为您规划4天天津之旅")
    assert not claims_duration("想玩两天/三天的行程呢？")
    for tag in ("对吗", "是吗", "对不对", "没错吧"):
        assert repeated_slot(f"出发地是北京，{tag}？", {"origin": "北京"}, "继续规划") == "origin"
    assert repeated_slot("从北京出发，想玩几天？", {"origin": "北京"}, "继续规划") is None
