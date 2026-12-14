import re
import unicodedata

from .contracts import Action, Reply, Target

COMMAND = re.compile(
    r"^(?:俊达萌[，、,\s]*)?(?:请你|请|麻烦你|能不能|可以|帮我|我想要|我想){0,3}"
    r"(?:带我(?:去|到|看看|看)|跳转到|切换到|导航到|打开|进入|返回|回到|去)(.+)$",
    re.DOTALL,
)
QUESTION = re.compile(r"(?:在哪里|在哪儿|在哪|怎么走|怎么样|是什么|有什么|为什么|能否|的介绍)[?？。！!]*$")
SUFFIX = re.compile(r"(?:的)?(?:非遗项目|海外交流|非遗百科|非遗地图|地图|详情页|详情|页面)$")
PUNCTUATION = re.compile(r"""[\s「」"'《》,，。!！?？]+""")


def normalize(value: str) -> str:
    return PUNCTUATION.sub("", unicodedata.normalize("NFKC", value).casefold())


def navigate(message: str, catalog: list[Target]) -> Reply | None:
    message = message.strip()
    if re.fullmatch(r"(?:请|帮我)?(?:再靠近一点|拉近(?:一点)?|放大(?:地图|地球)?)", message):
        message = "打开放大地球"
    elif re.fullmatch(r"(?:请|帮我)?(?:再远一点|拉远(?:一点)?|缩小(?:地图|地球)?)", message):
        message = "打开缩小地球"
    command = COMMAND.fullmatch(message)
    if not command or QUESTION.search(message):
        return None

    target = normalize(re.sub(r"(?:[吧呀哦]|看看)[。！!？?]*$", "", command[1]))
    names = {target, SUFFIX.sub("", target)} - {""}
    kind = (
        "province" if re.search(r"省份地图|非遗地图|地图$", target)
        else None
    )
    choices = [
        Action(kind=item.kind, id=item.id, label=item.label)
        for item in catalog
        if (kind is None or item.kind in (kind, "page"))
        and any(normalize(alias) in names for alias in item.aliases)
    ][:8]
    if len(choices) == 1:
        return Reply(text=f"这就带你打开「{choices[0].label}」。", outcome="matched", action=choices[0])
    if choices:
        return Reply(text="我找到了几个匹配的地点或页面，想打开哪一个？", outcome="ambiguous", choices=choices)
    return Reply(text="我还没找到这个站内目标。可以试试省份名称、非遗项目、海外交流活动或关于页面。", outcome="unmatched")

