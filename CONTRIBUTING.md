# Contributing to NeoCraft

[Workflow](#contribution-workflow) · [Local setup](#local-setup) · [Development environment](#development-environment) · [Modules](#modules) · [Baiyi Town](#baiyi-town) · [Testing](#testing) · [Commits and pull requests](#commits-and-pull-requests)

## Contribution workflow

Maintain one [changelog](CHANGELOG.md) for all versions. Add a short entry at the top for each version covering features, fixes, related refactoring, and any required migration. Keep reusable setup and recovery steps in this guide.

Start by describing what you want to change. If you use a coding agent, you can give it this instruction followed by your idea.

> Follow CONTRIBUTING.md to implement and verify my idea. Commit the changes on a separate branch, push it, and open a pull request against the upstream repository for maintainer review.

This workflow applies to both people and agents. If the user asks for an assessment, give recommendations. For local edits, leave the changes in the working tree. When the user requests the full workflow, proceed through opening the PR without asking for approval at each step.

1. **Define the goal.** Read the relevant code, tests, and discussions. Turn the idea into observable acceptance criteria. State reasonable assumptions and proceed. Ask for clarification when an unresolved choice would materially affect scope, data compatibility, or cost.
2. **Inspect the workspace.** Run `git status --short --branch`, `git remote -v`, and `git log -1 --oneline` from the repository root. Look for an existing branch, commits, or PR for the task. Preserve other contributors’ edits and staged changes, and keep them out of your commit.
3. **Prepare a branch.** Start new work from the latest upstream target branch. Resume existing work on its current branch. Use `type/short-description`, such as `fix/paper-hint`. See [Commits and pull requests](#commits-and-pull-requests).
4. **Implement and verify.** Reproduce bugs before fixing them. Cover new behavior with tests. Follow the module’s conventions and keep the change focused. Use the [test matrix](#test-matrix) to verify each acceptance criterion. Investigate failures and fix regressions introduced by your changes.
5. **Deliver the change.** Review the complete diff. Commit, push, and open or update a PR as requested. Report the changes, test results, remaining gaps, branch name, short commit hash, and PR link as applicable. Explain any unfinished step and how to proceed.

**Example.** A contributor wants useful hints after a wrong move in a paper-cutting puzzle. Inspect the [solver](frontend/game/core/paper.ts) and [hint interface](frontend/game/minigames/PaperCut.tsx). Check three behaviors.

- With enough moves left, the hint suggests a next move and gives the minimum number of moves needed from the current pattern.
- With too few moves left, it suggests undoing a move.
- Viewing a hint leaves the pattern and move count unchanged.

If the implementation and tests already cover the request, report the evidence. Skip empty commits and PRs.

Run commands from the repository root unless stated otherwise. Examples use PowerShell on Windows. On Linux and macOS, use `npm` and `sh mvnw` and adapt paths and environment variables to your shell.

## Local setup

Install Docker Desktop with Linux containers enabled. The example configuration uses mock chat and keyword search.

```powershell
if (!(Test-Path infra/.env)) { Copy-Item infra/.env.example infra/.env }
docker compose -f infra/compose.yml up -d --build --wait --wait-timeout 600
docker compose -f infra/compose.yml ps
curl.exe -fsS http://localhost:5280/api/healthz
curl.exe -fsS http://localhost:5280/api/healthz/guide
```

Browse the [local site](http://localhost:5280/) as a guest or register to test account features. New databases start with regional metadata only. To import the article fixtures into an isolated empty test database, start with both `-f infra/compose.yml -f infra/compose.test.yml` in the command above. Keep the test overlay off production. Nginx routes pages to Next.js and `/api/` to Spring Boot. If you change ports, update `SITE_PORT` and `SITE_ORIGIN` together. Use the same scheme, hostname, and port in your browser.

- Rebuild affected services after code changes. For example, run `docker compose -f infra/compose.yml up -d --build --wait frontend backend nginx`.
- Run `docker compose -f infra/compose.yml logs --tail 80` to inspect logs and `docker compose -f infra/compose.yml stop` to stop services.
- For multiple instances, isolate project names, ports, volumes, image tags, subnets, proxy addresses, and `GUIDE_TRUSTED_PROXY`. Back up MySQL, Redis, and the content volume before upgrades. For recovery, point `NEOCRAFT_MYSQL_VOLUME` and `NEOCRAFT_CONTENT_VOLUME` to matching volumes from the same snapshot.

### Set up the first administrator

On a fresh database, register the account you want to promote. Run `docker compose -f infra/compose.yml exec mysql mysql -ureimagine -p reimagine` and enter the database password. Run the two queries first. Replace the three `NULL` values with the verified account ID, username, and administrator group ID before running the update.

```sql
SELECT id, username, group_id FROM member_account;
SELECT id, name FROM member_group WHERE can_admin AND can_groups;

SET @uid = NULL, @username = NULL, @group_id = NULL;
UPDATE member_account SET group_id = @group_id
WHERE id = @uid AND username = @username AND @group_id IS NOT NULL;
```

Confirm that exactly one row changed. Sign in again at the [admin portal](http://localhost:5280/admin/login/). Use the group permissions page to manage editing, publishing, moderation, and model quotas.

### Guide and model settings

- **Mock chat.** Set `GUIDE_MODEL_MODE=mock`. Temporarily enable `GUIDE_DEMO_FAULTS=1` for fault tests.
- **Live chat.** Set `GUIDE_MODEL_MODE=deepseek` and supply `DEEPSEEK_API_KEY` through your local environment. Check usage costs before testing.
- **Semantic search.** Install Python dependencies as described below. From `agent`, run `.\.venv\Scripts\python.exe fetch_model.py` to download and verify the BGE model. Set `GUIDE_VECTOR_ENABLED=true` and recreate the services. Run `.\.venv\Scripts\python.exe evaluate_retrieval.py` to evaluate sample queries.
- **Interests and tours.** Configure `GUIDE_MEMORY_ENABLED` and `GUIDE_TRAVEL_ENABLED` separately. Remembering interests across sessions requires user consent.

Before deploying publicly, replace the local defaults for `MYSQL_ROOT_PASSWORD`, `MYSQL_PASSWORD`, `AGENT_INTERNAL_KEY`, and `GUIDE_HMAC_KEY`. Configure HTTPS, the site origin, the privacy controller, and contact details. Check the policy version and analytics settings.

## Development environment

To run the services directly, install Node.js 22.13 or later (24 recommended), JDK 21, Python 3.13, MySQL 8.4, Redis 7.4, and Nginx. Set `JAVA_HOME`. Create a dedicated MySQL database and user, both named `reimagine`. The examples use local MySQL on port 3306 and Redis on 6379. Override connections with `JDBC_URL`, `MYSQL_USER`, `MYSQL_PASSWORD`, and `REDIS_PORT`.

```powershell
npm.cmd --prefix frontend ci
npm.cmd --prefix tests ci
py -3.13 -m venv agent/.venv
.\agent\.venv\Scripts\python.exe -m pip install -r agent/requirements-dev.lock
```

Run each numbered section in its own terminal, starting at the repository root. Adjust the Nginx path to your local installation.

```powershell
# 1. Guide service
Set-Location agent
$env:GUIDE_MODEL_MODE = 'mock'
.\.venv\Scripts\python.exe -m uvicorn guide_agent.main:app --host 127.0.0.1 --port 8000

# 2. Backend
Set-Location backend
$env:JAVA_PORT = '48080'
$env:CONTENT_ROOT = '../.tools/local-content'
$env:GUIDE_TRUSTED_PROXY = '127.0.0.1/32'
$env:GUIDE_VECTOR_ENABLED = 'false'
.\mvnw.cmd spring-boot:run

# 3. Frontend
Set-Location frontend
$env:JAVA_API_ORIGIN = 'http://127.0.0.1:48080'
npm.cmd run dev -- --port 43000 --hostname 127.0.0.1

# 4. Same-origin proxy
$nginxDir = 'C:\tools\nginx'
Copy-Item infra/nginx-site.conf "$nginxDir\conf\site.conf"
Copy-Item infra/nginx-windows.conf "$nginxDir\conf\neocraft.conf"
Set-Location $nginxDir
.\nginx.exe -t -c conf/neocraft.conf
.\nginx.exe -c conf/neocraft.conf
```

### Guest sessions and uploads

Keep guest chats, trip drafts, and game progress in page memory. The signed, HTTP-only guest cookie identifies an anonymous quota bucket. Redis enforces the daily allowance, which defaults to 20,000 tokens and resets at midnight in Beijing. The guest cookie grants no access to member data. Each server accepts up to 30 guest chat requests per client address in five minutes per instance. Keep provider spending limits in place when enabling live requests. Guest requests must never create account history, saves, or analytics copies.

The upload API accepts JPEG, PNG (including APNG), GIF, and WebP up to 32 MiB per file. It converts still images to WebP with a 1 MiB output target. The longest edge is at most 1920 px, or 1440 px above 2 MiB. Animated images use a 1080 px limit, reduced to 720 px above 2 MiB. They are limited to 400 frames, 60 million output pixels across all frames, and 8 MiB of encoded animation. Reject an oversized animation with a clear error to preserve motion.

### Neo and travel planning

The web app uses the original Neo portrait in `frontend/public/neo.webp`. Existing checkouts may have local Cubism files under `frontend/public/guide`. Move those outside the public root before running Next.js directly. Docker excludes that directory.

`GUIDE_TRIP_ENABLED` controls real-world planning independently of `GUIDE_TRAVEL_ENABLED` for on-site reading. The mock planner produces offline drafts. In live mode the planner can query travel providers directly. A server-side `TAVILY_API_KEY` enables supplementary links when evidence is missing. Review [provider coverage and limitations](agent/TRAVEL.md) and the privacy settings before enabling live mode. Set `GUIDE_TRIP_WEATHER=false` to disable weather requests. Each agent process defaults to 100 outbound travel requests per day, including retries. Restarting a process resets its counter. Set `GUIDE_TRIP_SEARCH_DAILY_LIMIT=0` to disable new lookups and configure a shared spending cap at the provider.

Flyway V17 adds private trip runs. V18 adds conversations, exchanges, post visits and pending trip edits. Visits expire after 30 days. Conversations and saved briefs remain until the member deletes them independently. Back up the database and matching content before upgrading. Deploy the agent, backend and frontend together. To roll back the schema, restore the pre-upgrade snapshot with the previous application versions.

## Modules

| Directory | Responsibilities and conventions |
| --- | --- |
| `frontend/app`, `frontend/components/site` | Main site, map, reader, and admin UI. Consult the installed Next.js documentation in `frontend/node_modules/next/dist/docs/` before editing. Close-up terrain tiles come from `terrain-v022`. Base maps and place names come from `terrain-v023`. |
| `backend/src/main/java/cn/neocraft` | Accounts, content, community, game, guide, and quotas. Check identity and visibility on the server. Verify revisions before updating records. |
| `agent/guide_agent` | FastAPI retrieval, navigation, and model adapters. Test timeouts, cancellation, malformed responses, and usage accounting. |
| `test/content-data` | Official test articles, sources, media, and checksums for the initial import. Publish changes to existing content through the admin portal. |
| `infra`, `tests` | Deployment configuration and cross-service acceptance tests. |

Add schema changes as the next available Flyway migration in `backend/src/main/resources/db/migration/`. Leave applied migrations intact. Verify initialization on an empty database, upgrades from the previous version, and access for existing accounts.

## Baiyi Town

Open [Baiyi Town](http://localhost:5280/game/). The main site and game have separate root layouts. Load Phaser only when entering the game. Keep guest progress in memory and use the save API only for signed-in players. Keep the home and discovery pages lightweight. Keep the link back home accessible during loading, in dialogs, and on error screens.

### Scenes and interactions

Paths in this section are relative to [frontend/game](frontend/game).

- `Game.tsx` manages the session, objectives, dialogs, and write queue. `ui/Stage.tsx` mounts the scene. `engine/world.ts` controls movement, camera, and animation. Trigger interactions and queue position saves on arrival. Cancel prior callbacks when the destination changes, dispose of the previous scene on transitions, and pause the engine when a dialog opens or the tab is hidden.
- Edit `config/*.json` in Tiled. Orthogonal maps use a WebP image layer named `background` and an object layer named `game`. Define the entry point `spawn`, the clockwise convex polygon `floor`, label positions, stopping points (`.stop`), hit areas (`.hit`), and character anchors (`.actor`). Logical coordinates use a 1600 × 900 world. Movement follows straight lines. Extend pathfinding before introducing interior obstacles.
- Register maps and hotspots in `config/scenes.ts`. Connect objectives, dialogue, and exits in `core/model.ts`, `core/dialogue.ts`, and `Game.tsx`. Add new scenes to the server’s allowlist. Check automatic movement, touch dragging, landscape labels, and return positions.
- `core/gait.ts` advances animation frames by distance traveled. Front, back, and side views each use a 4 × 2 sprite sheet. Mirror the side view for leftward movement. When replacing assets, align the feet, frame dimensions, and sequence. Test reduced motion.

### Crafts and levels

**Tie-dye.** Accept the merchant’s commission, collect cloth at the stall, learn from the artisan, dye the fabric, and return to deliver it. The quest progresses through `new → accepted → supplied → taught → crafted → done`. Fabric uses a 5 × 5 grid with positions 0–24 and one to five dips. Successful crafting consumes cloth and saves the design parameters. The first delivery earns 100 XP. Players can collect more cloth for new designs. Add new patterns to the frontend schema, `minigames/TieDye.tsx`, inventory preview, and server validation.

**Paper cutting.** Players can enter the paper-cutting shop independently. [Paper.java](backend/src/main/java/cn/neocraft/game/Paper.java) defines each level’s ID, name, petal count, toggle offsets, target mask, minimum moves, and move limit. Append new levels and preserve existing IDs. Petals run clockwise from the top. Submitted moves are zero-based. In level one, tapping petals 1 and 4 submits `[0, 3]` and produces the target mask 63.

[paper.ts](frontend/game/core/paper.ts) uses XOR to update masks and breadth-first search to generate hints. Keep the petal count between 3 and 16. Verify shortest solutions with `PaperTest`. The server replays the moves and awards 20 XP times the level number on first completion. Replays retain the best move count and latest palette. For new levels or colors, check hints, palette options, level selection, and server validation.

**Adding a craft.** Keep pure rules in `core` and crafting panels in `minigames`. Define design parameters, success conditions, and what persists on exit. Then connect scenes, completion, inventory, and collection entries. Distinguish game mechanics from the traditional craft. Use `bridge/platform.ts` and `ui/Collection.tsx` to link to currently visible posts such as `bai-tie-dye` and `yuxian-paper`. Keep the local information card available if a post is withdrawn or the network fails.

### API and saves

[GameApi](backend/src/main/java/cn/neocraft/game/GameApi.java) validates the session and the origin of write requests. [GameStore](backend/src/main/java/cn/neocraft/game/GameStore.java) serializes save updates per account. The frontend sends same-origin requests through `bridge/platform.ts` and validates responses with Zod. All paths below start with `/api/game`.

| Endpoint | Purpose |
| --- | --- |
| `GET /levels` | Load the public levels for a guest session |
| `GET /bootstrap` | Load the account’s save, levels, and creations |
| `PUT /location` | Update the scene and coordinates using `location.version` |
| `POST /quests/indigo/{action}` | Accept the quest, collect cloth, learn, or deliver using `accept`, `collect`, `learn`, or `complete` |
| `POST /crafting/complete` | Submit the pattern, knot positions, and dip count |
| `GET /creations?before=42` | Fetch up to 12 designs in descending revision order. Use the last revision as the next cursor. |
| `POST /paper/complete` | Submit the level, move sequence, and palette |

Include the expected account ID in `member` on writes. Quests and creations use `revision`. Position updates have their own version. Refresh the UI from the server response. After a 409 or an uncertain write outcome, reload the save and verify the account and progress. Reward records are unique per account and reward key.

## Testing

See the [evaluation protocol and evidence](tests/evaluation/README.md) for release checks, bounded public GET sampling, and offline replay. Run registration, authenticated journeys and concurrency tests only on isolated local instances.

### Test matrix

Combine the relevant rows for changes spanning multiple modules. Run focused tests first, then check the affected user journeys.

| Change | Checks |
| --- | --- |
| Documentation only | Check relative links, heading anchors, and commands against the actual scripts. |
| Frontend | Run lint, build, and type checks. For UI changes, test desktop and mobile layouts and include screenshots with personal information removed. |
| Baiyi Town | Run the relevant frontend and backend checks plus `test:game`. Run `game.mjs` on an isolated site for changes to interactions, progress, or rewards. |
| Java services | Run Maven tests. Enable integration tests for database, Redis, or transaction changes. Check the skipped count. |
| Python guide | Run pytest. For retrieval changes, also test a real index or the sample queries. Record the model mode. |
| APIs, data, and deployment | Check callers and services together. Verify seed manifests and hashes. Test migrations on fresh and existing databases. Validate Compose with `docker compose --env-file infra/.env.example -f infra/compose.yml config -q`. |

### Test commands

```powershell
npm.cmd --prefix frontend run test:game
Push-Location frontend
node node_modules/vitest/vitest.mjs run
Pop-Location
npm.cmd --prefix frontend run lint
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend run typecheck

Push-Location backend
.\mvnw.cmd test
Pop-Location

Push-Location agent
.\.venv\Scripts\python.exe -m pytest -q
Pop-Location
```

Java integration tests require a separate empty MySQL database, Redis instance, and content directory. Set `RUN_SERVICE_IT=1`, `JDBC_URL`, `MYSQL_USER`, `MYSQL_PASSWORD`, `REDIS_HOST`, `REDIS_PORT`, and an absolute path for `IT_CONTENT_ROOT` before running Maven. The default suite skips tests that require external services.

### Browser and API acceptance tests

These scripts create accounts, publish content, and update saves. Point `TEST_BASE_URL` to an isolated instance running your changes. Use test accounts and mock chat. Keep write tests off the public demo and personal instances. Adjust the example port and browser path as needed.

```powershell
$env:TEST_BASE_URL = 'http://127.0.0.1:5284'
$env:BROWSER_EXECUTABLE = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
node tests/game.mjs
```

| Area | Scripts in `tests/` and expected checks |
| --- | --- |
| Map, reader, and publishing | `browser.mjs`. Set `TEST_ADMIN_USER` and `TEST_ADMIN_PASSWORD`. Check map navigation, browser history, previews, and publication conflicts. |
| Accounts and community | `account.mjs`, `community.mjs`, `social.mjs`. Verify visibility, comment links, and notification deduplication. Set `TEST_OFFICIAL_UID` if needed. |
| Guest access | Run `tests/guest.mjs` with the test overlay and mock planner. Check prompt-free chat, quota isolation, private endpoints, the app manifest, Discover navigation, sidebar resizing, and unsaved trips and game progress. |
| Guide | `companion.mjs`, `exploration.mjs`, `exploration-browser.mjs`, `guide-history.mjs`, `guide-retry.mjs`. Check cross-post sources, consent, history isolation, and retries. |
| Neo | `neo.mjs`, `neo-cloud.mjs`, `neo-idle.mjs`. Check planning, cross-device history, replay, deletion, and idle sessions on a mock site. |
| Permissions and quotas | `acceptance.mjs`. Configure the `_USER` and `_PASSWORD` variables for `TEST_EDITOR`, `TEST_PUBLISHER`, and `TEST_OPERATOR` as needed. Use `--quota-only` for quota tests alone. |
| Baiyi Town | `game.mjs`. Test desktop, mobile portrait, and landscape. Complete tie-dye and all five paper-cutting levels. Check recoloring, reloads, revision conflicts, duplicate rewards, and unavailable posts. Set `GAME_SHOTS` to save screenshots. |

## Commits and pull requests

### Choose the repository and branch

Identify the target repository, the base branch, and a repository you can push to. Use the upstream default branch unless the contributor specifies another target. Check it with `gh repo view OWNER/REPO --json defaultBranchRef`. Replace the example names with the actual remotes and branches.

| Situation | Fetch from | Push to | PR head |
| --- | --- | --- | --- |
| Upstream write access | Upstream `origin` | `origin` | Task branch |
| Personal fork | Upstream `upstream` | Personal `origin` | `username:task-branch` |

The example uses a personal fork, a base branch named `main`, and a new task branch. If the repository has no initial commit or remote, complete the available local work and identify the missing baseline or remote details. The repository owner coordinates initial publication.

```powershell
git fetch upstream
git switch --no-track -c fix/paper-hint upstream/main
```

### Review and commit

Keep each commit focused on one issue. Inspect changes with `git diff` and review new files separately. Stage only the files involved in the task. Use `git add -p` for files containing unrelated changes. Isolate your changes if the index already contains unrelated work. Include required lockfiles, migrations, and attribution. Exclude secrets, user data, build output, and local logs.

```powershell
git add -- frontend/game/core/paper.ts frontend/game/core/game.test.ts
git diff --cached --check
git diff --cached
git commit -m "fix(game): compute hints from the current paper-cut pattern"
git status --short --branch
git log --oneline upstream/main..HEAD
git diff --stat upstream/main...HEAD
```

Substitute the paths you actually changed. Use `type(module): summary` for commit subjects. Common types include `feat`, `fix`, `refactor`, `test`, and `docs`. Before committing, verify that every staged change belongs to the task. Before pushing, compare the full set of commits with the acceptance criteria. Resolve command failures before running dependent steps.

### Open or update a pull request

1. Follow the [PR template](.github/pull_request_template.md). Describe the goal, behavior changes, acceptance steps, and actual test results. Include upgrade and rollback instructions for data or configuration changes. Save the body in a temporary local file such as `.tools/pr-body.md`. Create its directory if needed.
2. Push the task branch. Check for an existing PR with the same target repository, base, source repository, and head branch. For an existing open PR, verify the new commits, update the description, and reuse its URL.
3. Create a PR only if none matches. If verification is blocked, describe the gaps and use `--draft` where appropriate. If the push conflicts, fetch and inspect remote changes. Do not force-push. If you lack GitHub permissions, preserve the local work and provide a ready-to-use title, body, and remaining steps.

These examples assume you are signed in to GitHub CLI. Replace `OWNER/REPO` with the upstream repository and `USER` with the owner of your personal fork. For a branch in the same repository, use only the branch name with `--head`. You can also use the GitHub website or an authorized integration.

```powershell
git push -u origin fix/paper-hint
gh pr list --repo OWNER/REPO --base main --head fix/paper-hint --state open --json url,headRepositoryOwner,headRepository
```

After ruling out a duplicate, open the PR.

```powershell
gh pr create --repo OWNER/REPO --base main --head USER:fix/paper-hint --title "fix(game): compute hints from the current paper-cut pattern" --body-file .tools/pr-body.md
```

Run `gh pr view NUMBER --repo OWNER/REPO --json url,baseRefName,headRefOid,isDraft,statusCheckRollup` to verify the URL, target branch, draft status, and checks. Confirm that `headRefOid` matches `git rev-parse HEAD`. Distinguish absent, pending, failed, and successful checks.

Address review comments on the same branch and rerun affected tests. Maintainers decide when to merge. By default, the agent’s work ends when it opens the PR.

Original contributions are subject to the [project license](LICENSE). Preserve sources, license terms, and attribution for third-party materials.

### Third-party materials

- See the [map credits](frontend/public/data/terrain-v023/credits.txt) and [Noto Sans SC license](frontend/public/fonts/OFL-Noto-Sans-SC.txt). Test posts include image sources and licensing details.
- Zundamon (ずんだもん) comes from the Tohoku Zunko and Zundamon Project. Illustration by 坂本アヒル. Modeling by Live2D Inc. See the [character guidelines](https://zunko.jp/guideline.html) for the retired character.
- See the licenses for [Cubism Core](frontend/vendor/Cubism-Core-LICENSE.txt), [Cubism Framework](frontend/vendor/cubism-framework.LICENSE.md), and [shadcn](frontend/vendor/shadcn-tailwind-4.13.0.LICENSE.md).
