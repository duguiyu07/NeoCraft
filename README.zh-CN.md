<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

<p align="center"><img src="logo_tempt.png" width="750" alt="NeoCraft — Craft a new everyday"></p>

---

[在线体验](https://cr.salmon-isle.com) · [版本日志](CHANGELOG.md)

访客可直接浏览公开内容，向 Neo 提问或规划行程。访客每日默认可用 20,000 tokens，登录后使用独立的账号额度。在 iPhone 上用 Safari 打开站点，轻点「分享」→「添加到主屏幕」，即可通过 Neo 小燕图标启动 **NewCraft**。

**产品简介：**NeoCraft 是一个 Agent 赋能的全球文化交流 / 互动社区项目。

- **探索世界：**用户可在三维地球上发现非遗、地方文化、全球城市故事；
- **交流兴趣：**发布图文、参与讨论，或跟随有记忆、主动性的 Agent 智能导览阅读相关资料；
- **用 Neo 规划旅行。** 每次可引用最多 10 篇贴文，在不同设备上继续调整行程。对话与私人旅行简报可分别删除。
- **互动体验：**在“百艺镇”中体验白族扎染和蔚县剪纸，制作并保存自己的作品。

**技术简介：**NeoCraft 项目采用前后端分离架构。

- 后端采用 Java 21 和 Spring Boot 4 构建，按照业务领域进行模块化设计；
- 前端采用 Next.js 16、React 19 和 TypeScript 构建，结合 WebGL 实现三维可视化；
- Agent 采用 Java 与 Python 协同的架构，将业务管理、语义计算和大语言模型调用解耦处理；
- 互动体验部分采用 Phaser 4 Web 引擎 + 网站业务结合的实现方式。

Craft a new everyday ~

## 量化评估

[评估规程与复测命令](tests/evaluation/README.md)覆盖本地回归、线上只读采样、浏览器体验和检索质量。[首次实测报告](tests/evaluation/2026-12-17/README.md)附逐条数据和低配置服务器的带宽分析。

## 贡献指南

NeoCraft 欢迎开发者使用 AI Agent 参与项目贡献。

**⚠️ 重要：AGENT 工具辅助贡献者必读**

**根目录中的 [CONTRIBUTING.md](CONTRIBUTING.md) 文件，包含了项目架构、开发环境、模块扩展、测试规范及 Pull Request 工作流程。在向本仓库提交 PR 前，请务必仔细查阅（或提醒您的 Agent / Harness 重视此文档）。**

**可以和 AI 这样说：**

> 请阅读 CONTRIBUTING.md，遵循其中的开发与贡献流程，
> 完成需求分析、代码修改、测试、Git 提交，并向上游仓库发起 PR。
>
> 我的想法是：……

**例如：**

> 我的想法是为百艺镇增加一种传统手工艺玩法，让玩家可以在行囊中回看完成的作品。

请选用适合任务的模型，并在提交前检查代码和测试结果。所有 PR 均须通过代码审查。

## 技术栈 / 技术创新

本项目在传统技术栈的基础上，实现了以下创新点：

| 模块     | 技术栈                               | 创新点                               |
| -------- | ------------------------------------ | ------------------------------------ |
| 后端     | Java 21、Spring Boot、MySQL、Redis   | 多形态内容管理、数据一致性与并发控制 |
| 前端     | Next.js、React、TypeScript、Three.js | 三维地理探索、动态资源调度与多端交互 |
| Agent    | FastAPI、RAG、BGE、ONNX Runtime      | 语义检索、上下文感知与智能导览       |
| 互动游戏 | Phaser、Tiled、React                 | 非遗工艺数字化、算法驱动的互动体验   |

1. **基于三维地理空间的文化内容探索技术**，将地理位置、文化资料与社区内容有机结合。
2. **基于 RAG 检索增强生成与上下文感知的智能导览技术**，实现从自然语言检索、跨篇阅读到个性化文化探索的连续交互。
3. **基于参数化建模与状态空间搜索的非遗数字化体验技术**，将传统工艺转化为可操作、可计算、可保存的互动体验。

四个模块与若干创新点构成了 NeoCraft 从**文化发现、知识理解、互动实践到社区交流**的完整体验。

## 本地快速部署

本项目推荐使用 Docker 进行本地安装和部署。安装 Docker Compose v2，在仓库根目录运行以下命令。

```sh
cp -n infra/.env.example infra/.env
docker compose -f infra/compose.yml up -d --build --wait --wait-timeout 600
```

**⚠️ 提示：首次启动使用示例配置，无需模型密钥。已有 `infra/.env` 时跳过复制。**

打开[本地站点](http://localhost:5280/)即可浏览（默认端口为 5280，可通过 `SITE_PORT` 修改）。

新库默认仅初始化地区资料。如需体验 118 篇官方文章，首次启动空测试库时请使用[测试配置](CONTRIBUTING.md#local-setup)。

## 使用许可

**⛔️ 本项目以 [非商业源码许可](LICENSE) 发布，禁止商业使用。**

分发含本项目代码的软件，或通过网络提供其功能时，须公开完整对应源码并沿用相同许可。第三方代码、角色和素材适用于各自的授权。
