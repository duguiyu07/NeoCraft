# CINE 匹配验收

使用独立站点和虚构账号。以下脚本会注册账号、写入护照和修改权限。不要对生产库运行，匹配专项测试要求站点没有其他已加入匹配的账号。

## 准备

按根目录 CONTRIBUTING.md 准备环境。升级前先备份数据库、内容与 Redis。后端构建会从 frontend/public/data/cine-v1.json 读取样本，前后端应同版构建。V21 将既有记录的双向匹配设置为关闭。

设置 TEST_BASE_URL 为回环站点地址，BROWSER_EXECUTABLE 指向 Edge 或 Chromium。TEST_SCREENSHOTS 可选。进入仓库根目录运行下列命令。每批开始前等待注册限额恢复，或在隔离环境重启测试 Java 进程。

- node tests/cine-matches.mjs 使用 8 个新账号，验证参与、排序、推荐理由、退出、撤销和窄屏。结束时将这些测试账号设回 L0。
- node tests/cine-relations.mjs 使用 2 个新账号，检查所有关系的两个方向。另测同一宽泛标签和不支持的主题。
- node tests/cine.mjs 验证公开样本库和下载。node tests/agent-permissions.mjs 和 node tests/passport.mjs 各使用 3 个新账号。
- node tests/cine-proposals.mjs 在 V22 或更高版本的数据库创建 3 个虚构账号，保留提案与项目以供复核。运行后可用下方只读查询检查所有项目是否有有效的双确认记录。

## 数据边界

GET /api/account/agent-permissions/matches 使用当前会话。查询参数 member、revision、passportRevision 均取自本人当前授权，作用是检查版本。授权保存时 matching 只有显式传 true 才打开。退出匹配与其他授权变更一样会使指定共享失效。修改护照后重新授权。

只使用明确加入、允许文化兴趣、护照版本有效并可登录的账号。公开资料限昵称与主页标识。结果中样本主题可能间接透露对方的兴趣。推荐不建立共享关系，也不代发消息。用户可从「我的 → 智能体授权」随时退出。

优先级 2 表示公开样本中有可区分两侧的对读关系，优先级 1 表示有共同样本。两者均为规则类别，不代表概率或个人价值。同级按账号 ID 升序，至多五项。只展示首个命中的对读或共同样本。展示列表可能因截断而不对称。

## NC-011 双智能体协商

在「我的 → 智能体授权」中，双方分别选择 L3 或 L4，至少勾选文化兴趣并保存。输入对方 UID，核对资料后分别确认共享。匹配入口与指定共享相互独立。仅加入匹配或只有 L2 权限无法发起协商。双方可在同一授权面板打开「协商或查看提案」。

两名规则智能体分别从已共享字段提出任务选择和时间约束。每人预计投入 60 分钟，建议每天最多 30 分钟，时长缺省按 15 分钟试排。没有共同语言时建议分写图注再核对，明确的同步与异步要求互斥时停止。协商不会读取心愿或调用外部模型。

GET /api/account/cine-proposal 接收 member、partner、revision。POST 同路径提交这三项以生成或取回同一授权组合的提案。POST /api/account/cine-proposal/decision 还需 proposalId 和 confirmed 布尔值。身份以会话为准，确认只记在当前用户一侧。拒绝或撤回会终止本轮。更改护照、权限或重新指定共享后，原记录保留在数据库中，但双方无法从该入口访问。已建立的项目不自动开启权限或执行任务。

以下查询预期返回 0。查询只检查创建时的确认记录，不判断当前可见性。

```sql
SELECT COUNT(*) FROM cine_projects j JOIN cine_proposals p ON p.id = j.proposal_id
WHERE p.first_accepted IS NULL OR p.second_accepted IS NULL OR p.declined_at IS NOT NULL;
```

## NC-012 合作工作空间

V23 迁移给已有项目增加成果版号与两侧验收时间。双方在已确认提案下点击「打开合作工作空间」。每人负责提案中的一项分工，开始任务后可提交说明与一张可选图片。项目版本随任务变化递增，单人验收不改变版本。修改素材或退回任务会重置验收。双方验收后成果锁定。

用 node tests/cine-workspace.mjs 在隔离站点创建三个虚构账号。脚本复用 cine-fixture.mjs 的账号和共享操作，绘制测试 PNG，验证两端预览、双标签页草稿冲突、退回再提交、并发验收、第三人访问和撤销后的项目隔离。脚本保留测试数据，包括一个已锁定但随后取消授权的项目，以及同一对用户重新建的空项目。

GET /api/account/cine-workspace/{project} 使用 member、partner、revision 三个查询参数，后者为当前用户的授权版本。POST 同路径使用 multipart/form-data，必须提供当前成果版本 edition 和 action。

- start 开始本人任务。
- submit 提交本人说明 content（1 到 1200 字）及可选图片 file。未选图时保留旧图。removePicture=true 移除配图。
- revise 退回伙伴任务，content 填写 1 到 300 字的意见。
- approve 仅本人验收当前完整版本。

GET 同路径下的 /picture 还需 owner 和 edition。图片仅通过项目权限校验后返回，未发布到社区。旧版本图片不能由旧地址重新取得。编辑期间预览会更新，草稿保留编辑时的版号。若其他页面提交了新版，请复制需保留的内容，选择「放弃草稿并重新读取」，核对后再编辑。数据库只保留每人的当前素材，不提供版本回滚。撤销使该项目不可访问，数据库记录仍保留。

## NC-013 作品生成、导出与社区发布

1. 使用 V24 或更高版本的数据库。在双方均已验收的工作空间生成对照卡。当前版本固定两人的公开昵称、原文、图片、分工、来源以及工艺地区。两人可以在签署前私下下载。生成卡片和验收项目均不代表同意公开。
2. 两人分别查看卡片，勾选同意后确认公开。作品进入首页和发现页的跨文化共创栏目，定位按钮对应工艺的代表地区。文字说明保留原语言，工艺名与贡献信息为中英双语。
3. 访问者必须是已登录并同意协议的社区成员。任一作者可以在工作空间撤回，已保存到设备的文件不能远程收回。双方的项目共享授权必须一直有效。撤回终止该次发布，不会删除工作空间素材。
4. 在无其他同名测试作品的独立站点运行 node tests/cine-publications.mjs。该脚本创建三名虚构用户，另测匿名会话。每轮会生成两件作品，第一件撤回，第二件撤销授权。TEST_SCREENSHOTS 目录会保存实际下载的 PNG、PDF 和界面截图。

GET /api/account/cine-publications/{project} 使用 member、partner、revision 参数。POST 同路径的 JSON body 提供 action、edition，签署或撤回还需要作品 id 及 confirmed=true。操作为 generate、publish、withdraw。GET /api/cine-works、/api/cine-works/{id} 和 /api/cine-works/{id}/picture/{slot} 仅向登录成员展示有效的已发布作品。列表按发布时间和作品 ID 倒序，每页 24 件。page 从 0 开始，响应头 X-Has-More 表示是否还有下一页。q 最多 160 字符，按标题、署名或工艺英文名搜索。地图展示当前页的共创标记。配图槽位从 0 开始。导出在浏览器本地生成，保存前再查询权限。PDF 为单页图像，正文不可直接选择。
