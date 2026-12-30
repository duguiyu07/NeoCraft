<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">Simplified Chinese</a></p>

<p align="center"><img src="logo_tempt.png" width="750" alt="NeoCraft — Craft a new everyday"></p>

---

[Try NeoCraft online](https://cr.salmon-isle.com) · [Changelog](CHANGELOG.md)

Guests can browse public posts, chat with Neo, plan trips, and play in Baiyi Town. Reloading clears guest progress. Sign in to save new activity, publish, comment, like, or bookmark posts.

The guest allowance defaults to 20,000 tokens per day and stays separate from account usage. On iOS, open the site in Safari and choose Share → Add to Home Screen to launch **NewCraft** from the Neo icon.

**NeoCraft** is a community for exploring cultures around the world with an AI guide.

- **Explore the globe.** Discover living traditions, local crafts, and stories from cities around the world on an interactive 3D map.
- **Share your interests.** Publish posts with photos, join discussions, or read with an AI guide that suggests related stories and can remember your interests with your permission.
- **Plan a trip with Neo.** Turn on travel mode in the current chat to check transport, accommodation, or weather. Neo automatically saves generated briefs for members. Edits update the same brief, which you can keep or delete independently of the chat.
- **Try a craft.** Visit Baiyi Town to design a Bai tie-dye pattern, solve Yuxian paper-cutting puzzles, and save your creations.

NeoCraft uses a Next.js 16 and React 19 frontend written in TypeScript, with WebGL for the globe and Phaser 4 for the interactive town. The Java 21 and Spring Boot 4 backend organizes the application by domain. Java manages access and application state, while Python handles semantic search and language model calls.

*Craft a new everyday.*

## Evaluation

The [evaluation protocol](tests/evaluation/README.md) covers isolated regression tests, entry performance and retrieval quality. The [December 17 baseline](tests/evaluation/2026-12-17/README.md) predates the trip planner and cloud history.

## Contributing

We welcome contributions made with AI coding agents. Before opening a pull request, read the [contribution guide](CONTRIBUTING.md) and ask your agent to follow it. It covers the architecture, local setup, feature development, testing, and the pull request workflow.

You can start with this prompt.

> Read CONTRIBUTING.md and follow its workflow. Define the acceptance criteria, implement and test my idea, commit the changes on a separate branch, push it, and open a pull request against the upstream repository.
>
> My idea is …

For example, you could propose a new craft for Baiyi Town or describe how you want posts to look on a phone. Choose a model suited to the task and review the changes and test results before submission. All pull requests are subject to code review.

## Technology and design

| Area | Technologies | What they do |
| --- | --- | --- |
| Backend | Java 21, Spring Boot, MySQL, Redis | Manage content, keep published versions consistent, and coordinate concurrent updates |
| Frontend | Next.js, React, TypeScript, Three.js | Render the globe and load map details as users zoom in |
| AI guide | FastAPI, RAG, BGE, ONNX Runtime | Retrieve relevant passages and answer questions across posts |
| Interactive crafts | Phaser, Tiled, React | Model craft techniques and turn them into playable challenges |

1. **Geographic discovery.** Locations connect cultural references and community posts on the same globe.
2. **Guided reading.** Retrieval-augmented generation (RAG) and reading history help the guide find posts from natural language descriptions, compare articles, and suggest what to explore next.
3. **Interactive heritage.** Tie-dye designs are saved as parameters so they can be drawn again. Paper-cutting puzzles use a state-space search to find the shortest solution from the current pattern.

## Run locally

Install Docker with Compose v2. From the repository root, run the following commands. Skip the copy step if you already have `infra/.env`.

```sh
cp -n infra/.env.example infra/.env
docker compose -f infra/compose.yml up -d --build --wait --wait-timeout 600
```

The example configuration uses a mock model and requires no API key. Open the [local site](http://localhost:5280/) to browse as a guest. Fresh installations include regions only. To load the official article fixtures, include the optional [test overlay](infra/compose.test.yml) on first startup with an empty test database. The default port is 5280. Set `SITE_PORT` to change it.

## License

The [NeoCraft Noncommercial Source License](LICENSE) prohibits commercial use. If you distribute software that includes NeoCraft code or make its functionality available over a network, you must publish the complete corresponding source code under the same license. Third-party code, characters, and assets retain their own licenses.
