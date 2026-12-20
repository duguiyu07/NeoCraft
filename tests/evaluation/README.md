# NeoCraft 量化评估规程 v1

[2026-12-17 首次基线与逐条证据](2026-12-17/README.md) · [项目测试与隔离环境](../../CONTRIBUTING.md#testing) · [采样器和阈值](probe.py)

采用五个核心指标。发布负责人在采集前锁定版本、环境、用例、预算和停止条件。以下是为当前项目提出的初始目标，首轮基线后按月审查。改动预算须留下版本、理由及新旧结果，禁止用事后调阈值覆盖失败。

|指标|口径、目标与责任人|护栏|
|---|---|---|
|核心旅程完成率|测试负责人每版运行导览固定题、探索、社区和游戏四个脚本。完整通过脚本数 / 4 = 100%，游戏桌面与移动都须完成|Java 开启服务集成、pytest 和游戏单测全部通过且无跳过。构建、类型检查、lint 零错误。权限、隐私、扣费、重复发奖断言任一失败阻断|
|线上入口可靠性|运维每版逐路 20/20 成功且 P95、字节达标。成功要求 curl 正常结束、HTTP 200、响应语义均正确|429、5xx、超时、断言失败分别计数。不得混合路径或以快速错误拉低延迟|
|首次进入体验|前端每版 3 次浏览器冷访均满足登录表单可见 ≤4 s、实验室 LCP ≤3 s、传输 ≤1,250,000 B、无脚本或请求错误|5 Mbps 下把最多 2 秒预算分给纯传输，其余留给建连、依赖和渲染。单独记录 JS 字节和请求数|
|导览有效性|Agent 负责人每版检查固定 16 题混合 Hit@10 ≥15/16、查询 P95 ≤100 ms，另测六题路由和响应结构 6/6|并列报告关键词、向量、混合，以及首位命中和 MRR。真实模型质量需独立评分，不能用 mock 替代|
|交付速度|发布负责人按滚动 28 天统计生产成功版本数 / 4 周，试行 ≥1 次/周。首个成功包含提交的部署完成时间减提交时间，按提交去重计算中位数，目标 ≤7 天|生产变更中 48 h 内引发回滚、紧急修复或事故的版本数 / 部署总数 ≤10%。少于 10 次只列计数，另报严重事故、恢复时长|

## 一次完整评估

1. **准入与溯源**。记录 SHA、分支、未提交变更、产物标识、依赖版本、时区和测量点。用部署台账单独确认线上版本。记录主机规格、带宽单位、CDN、模型与数据版本。确认有隔离库、Redis、内容卷、mock 和专用测试账号。真实用户资料、Cookie、密钥、原始聊天禁止进入证据目录。
2. **本地回归**。按[贡献指南](../../CONTRIBUTING.md#test-commands)运行 Maven、pytest、Vitest、lint、typecheck、build。等待数据库就绪，开启 RUN_SERVICE_IT，使用专用 IT 数据库、内容目录和 Redis 逻辑库。核对 Flyway 和跳过数。用另一空库启动生产构建，完成导入后检查两个健康接口。保留 JUnit 用例名、耗时和状态，排除 XML 内环境属性。测量构建墙钟时间，本地冷暖缓存各自比较。
3. **先读后写**。按下方命令跑匿名、登录读取、短并发、旅程。限流触发则停止，等待合法窗口并单独记录。含写入的脚本只对隔离实例执行。导览评测用项目固定问题，记录各目标排名、HTTP 和判定。任何真实供应商调用须另有测试授权和费用预算。
4. **线上只读验收**。同一测量点、相同版本脚本先测公共端点，再测浏览器。与发布、主机监控窗口对齐。线上脚本固定到 README 的 HTTPS 域名，禁登录和写入。生产不并发压测、不注入故障。若有专用会话，另按相同路径和判据在授权的只读监控客户端验收会员功能，不把凭据写进命令、仓库或 CSV。
5. **判定与复核**。按环境、路径和轮次分组。按预期成功样本计算耗时分位数，排序后取第 ⌈p×n⌉ 项，不插值。失败计入总数，缺行、重复、非预期状态均不能通过。20 次的 P95 是第 19 项，另列最大值。P99 只在同路样本 ≥1,000 时用于长期判断。线上和本地独立判定，未经同版、同配置核验不能归因到某次提交。
6. **处置与归档**。核心数据错误、越权、重复结算或主链路中断立即阻断并通知负责人，评估回滚。性能越线先核对测量点与主机、依赖、响应体，同条件复测。记录缺陷编号、触发条件、实际值、目标、责任人、修复版本和回归证据。保留首测和重测，环境故障单列。缺证据标为未评，关键项未评不签全量放行。报告和脱敏数据按日期归档，生成 SHA-256 清单，复核后关闭临时服务。

## 接口契约与执行规则

|场景|GET 路径与语义|本地 / 公网 P95 上限 ms|响应体上限|
|---|---|---:|---:|
|health|/api/healthz，ok 为真，含内容初始化和数据库检查|150 / 600|1 KiB|
|guide|/api/healthz/guide，ok、modelReady、quotaReady 均为真|250 / 900|1 KiB|
|account|/api/account，匿名 user 为 null、backend 为假|150 / 600|1 KiB|
|home、agreement、game|/、/agreement/、/game/，完整 HTML 标签及 NeoCraft 标记|500 / 1500|128 KiB|
|globe|/api/posts/globe，含龙泉青瓷标记|300 / 1200|128 KiB|
|discover|/api/posts/discover?limit=12，1–12 条有标题且 ID 不重复|300 / 1200|128 KiB|
|read|/api/content/post/longquan-celadon，slug 正确且正文含工艺流程|300 / 1200|128 KiB|

后三项需会员。公共页面校验只覆盖 HTML 外壳。导览就绪校验不发送聊天。每轮按脚本顺序逐路各请求一次，包含第一轮，每次单独启动 curl、允许传输压缩、不跟随重定向。公网间隔 1.5 s，本地 0.15 s，单次超时 8 s。429、503、curl 超限 512 KiB 或连续两次异常（失败或 ≥3 s）停止，不自动重试。保留部分文件并以非零退出。单次脚本仅可写新文件。

CSV 的 utc 为开始时间，curl 为退出码，status 为 HTTP 状态，ok 为业务判定。dns_ms、connect_ms、tls_ms、ttfb_ms、total_ms 均从请求开始累计，不能相加。wire_body_B 为 curl 所报传输正文，decoded_B 为解压后长度。浏览器另用 Navigation/Resource Timing 的 transferSize 求和，含浏览器估计的响应头。Chrome 1440×900，禁缓存及 Service Worker，每轮新上下文，限定同源 GET。formMs 为发现用户名框可见时的页面时钟，包含自动化观察延迟。load 和表单就绪后再观察 1.5 s。公网两次访问间等 10 s，有错误或超过 4 MB 即停。

## 复测命令

在仓库根目录使用 PowerShell，Python 3.11+、curl 8.4+、Node 与 tests 依赖按贡献指南安装。把 5317 换成实际隔离端口。以下前两条只运行工具自测和离线回放。

```powershell
python -m unittest discover -s tests/evaluation -v
python tests/evaluation/probe.py --replay tests/evaluation/2026-12-17/live.csv

$out = "tests/results/eval-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory -Path $out
$port = 5317
$env:TEST_BASE_URL = "http://127.0.0.1:$port"
$env:BROWSER_EXECUTABLE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
python tests/evaluation/probe.py --local-port $port "$out/local.csv"
python tests/evaluation/probe.py --local-port $port --register-local "$out/member.csv"
python tests/evaluation/local_load.py --isolated-port $port "$out/load.csv"
node tests/evaluation/entry.mjs $port "$out/entry-local.jsonl"
Push-Location agent
.\.venv\Scripts\python.exe evaluate_retrieval.py
Pop-Location
node tests/acceptance.mjs --guide-eval
node tests/exploration.mjs
node tests/community.mjs
node tests/game.mjs
```

每条独立核对退出码。注册与短并发各创建一个合成账号，旅程还需多个账号。本项目同一地址 5 分钟内最多注册 8 次，将旅程与采样分开窗口运行。[短并发脚本](local_load.py)采用一个账号，1、2、4 个线程各持有独立连接，每线程轮换三条会员路径共 30 次，阶段间隔 1 s。无压缩，客户端从发请求至读完计时。阶段吞吐量为完成数 / stage_s，阶段时长是重复字段。每档要求全部成功且混合 P95 ≤300 ms，失败停止升档。此项只查并发回归。容量验证另在同规格隔离副本按真实读写比例，预热 2 分钟、每档持续 10 分钟、重复三轮，在资源护栏内报告最高稳定档。

```powershell
python tests/evaluation/probe.py --live "$out/live.csv"
node tests/evaluation/entry.mjs --live "$out/entry-live.jsonl"
```

## 2 核 2 GB 实例的持续观测

优先使用云主机和网关已有的 1 分钟聚合。没有监控代理时，可在已授权 Linux 宿主机运行 `python3 tests/evaluation/host.py eth0 host.csv --samples 60`，替换为真实公网出口网卡名。该[本机采样器](host.py)仅读取 /proc 和 /sys，每 5 秒一次，共约 5 分钟，按 UTC 匹配前后各一分钟与测量窗口。单独留空闲基线。容器内的网卡、宿主机和云厂商出口计费可能不同。

|监控项|口径与目标|越线处理|
|---|---|---|
|计算与内存|总 CPU busy P95 ≤70%，另列 iowait 和 steal。MemAvailable 最低 ≥300 MiB，OOM 和非计划重启 0|连续 3 点 busy ≥85%、可用 <200 MiB 或发生 OOM 即停止可控测试，查 JVM、MySQL、Next 与向量索引峰值|
|出口与依赖|出口 Δtx_bytes × 8 / 秒 / 10⁶，P95 ≤套餐 70%。连接池活跃 / 实际上限 P95 ≤80%，等待超时 0|连续 3 点出口 ≥85% 停止可控测试。对照云监控、内部 Hikari 指标、慢查询和 Redis 延迟，连接池上限取部署值|
|长期可用性|每分钟独立健康探测，按路计算滚动 30 天成功 / 有效探测 ≥99.9%，缺测单列，采集完整率 ≥99.9%。业务 5xx / 业务请求 <0.5%|分开计算站点和导览，剔除合成流量后统计业务错误。事故从发现至验证恢复，平均 ≤30 min，零事故时恢复时间未定义|
|价值与成本|每周用已同意统计的匿名聚合算地图发现后 10 分钟内打开正文的去重会话 / 有地图发现的会话。按月算主机与流量费用 / 成功阅读会话，模型另按输入输出量及账单核算|先收集四周基线，转化率下降 >5 个百分点或单位成本上涨 >15% 复盘，兼看延迟和失败率。缺事件关联或账单时不推算|

业务事件、发布台账与事故复盘由产品、运维和研发共同复核。月度补充一次匿名工具体验评分与阻塞原因，避免把环境等待算作个人绩效。零分母一律记未评。
