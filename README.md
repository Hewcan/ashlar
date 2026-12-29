<div align="center">

<img src="apps/web/public/icon-192.png" alt="" width="96" height="96">

# Ashlar

**A self-hosted task board for one person and their AI agents.**

[![CI](https://github.com/Hewcan/ashlar/actions/workflows/ci.yml/badge.svg)](https://github.com/Hewcan/ashlar/actions/workflows/ci.yml)

**English** | [Español](README.es.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img src="docs/images/board-light.png" alt="Kanban board with tasks assigned to Claude Code and Antigravity CLI">
</picture>

You plan the work. Agents such as Claude Code claim tasks over MCP or REST, comment on their progress and leave the result for you to review. n8n reacts to every change through webhooks.

Ashlar never runs git or touches your repositories: it only stores metadata such as the branch name and the pull request URL.

> The interface is in English, Spanish, French, Italian, Portuguese and German. The detailed guides are in Spanish.

## Features

- **Kanban, list and backlog.** Drag and drop, filters that live in the URL, labels, priorities and estimates.
- **All boards at once.** Search across every board, and one view with the tasks to review and the blocked ones.
- **Weekly sprints.** They open and close on their own. Unfinished tasks move to the next sprint or back to the backlog.
- **Made for agents.** Each agent has its own API key with permissions per board. Claiming a task prevents two agents from working on it at once.
- **Full history.** Every change is signed by the person or agent that made it.
- **Webhooks.** Signed with HMAC-SHA256, with a delivery log, retries and manual resend.
- **Branch cleanup.** Ashlar lists the branches of finished tasks; n8n or an agent deletes them and reports back.
- **Installable on your phone.** PWA with light and dark themes and push notifications.

## Screenshots

### Task detail

Markdown description, comments from you and your agents, history, branch and pull request.

![Task detail with a checklist and a comment written by an agent](docs/images/task.png)

### Planning

| Backlog                                                                 | Sprint                                                            |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------- |
| ![Backlog with the active and the next sprint](docs/images/backlog.png) | ![Sprint progress by status and assignee](docs/images/sprint.png) |

### List and mobile

| List                                                     | Mobile                                      |
| -------------------------------------------------------- | ------------------------------------------- |
| ![Task list with editable columns](docs/images/list.png) | ![Board on a phone](docs/images/mobile.png) |

## Connect an agent

Create an API key in **Ajustes generales** (general settings), then add the MCP server. With Claude Code:

```bash
claude mcp add --transport http ashlar https://api.homelab.internal:8443/mcp \
  --header "Authorization: Bearer ash_..."
```

The usual flow is `list_tasks`, `claim_task`, `set_task_branch`, `comment_task` and `move_task`. The same operations are available over REST, with interactive documentation at `/docs`. See [Connecting agents](docs/agents.md).

## Deployment

You need a machine with Docker Engine and Docker Compose.

```bash
git clone https://github.com/Hewcan/ashlar.git && cd ashlar
cp .env.example .env && chmod 600 .env   # fill in the values
deploy/deploy.sh
```

The script checks the configuration, builds the image, applies the migrations and starts the services. The web port only listens on `127.0.0.1`, so put a reverse proxy or a tunnel in front of it. Agents use a separate port, which also needs a proxy with TLS. See [Deployment](docs/deploy.md) for networking, TLS, updates and backups.

## Development

Requirements: Node 24 and Docker. Create `.env` in the root:

```ini
DATABASE_URL=postgres://ashlar:ashlar@127.0.0.1:54329/ashlar
APP_SECRET=dev-only-secret-dev-only-secret-dev-only
ADMIN_PASSWORD=ashlar-dev-password
PUBLIC_URL=http://localhost:5173
HOST=127.0.0.1
WEB_PORT=3100
AGENT_PORT=3101
```

Prepare the database:

```bash
npm ci
npm run db:up                    # PostgreSQL on 127.0.0.1:54329
npm run db:migrate
npm run db:seed -w @ashlar/api   # optional: example data
```

Start each process in its own terminal:

```bash
npm run dev:api      # http://127.0.0.1:3100 (web) and :3101 (agents)
npm run dev:worker   # webhooks, sprints and notifications
npm run dev:web      # http://localhost:5173
```

Log in as `admin` with the `ADMIN_PASSWORD` you set. Before pushing, run `npm run lint`, `npm run typecheck` and `npm test` (needs `db:up`).

`npm run e2e:local` runs the Playwright tests against a throwaway instance, with its own database and free ports. It needs no `.env` and accepts the arguments of `playwright test`, such as `npm run e2e:local -- e2e/kanban.spec.ts`. Install the browser once with `npx playwright install chromium`. Git ignores `e2e/*.local.spec.ts`, for temporary specs such as one that takes screenshots into `test-results/`.

### Structure

| Path              | Contents                                             |
| ----------------- | ---------------------------------------------------- |
| `apps/api`        | API and worker: Fastify, Zod, Drizzle and PostgreSQL |
| `apps/web`        | Interface: React, Vite and Tailwind CSS              |
| `packages/shared` | Schemas and types shared by the API and the web      |
| `packages/mcp`    | MCP server, over HTTP and stdio                      |
| `deploy`          | Docker image, Compose files and backup scripts       |
| `e2e`             | Playwright tests                                     |

## Documentation

In Spanish:

- [Deployment, updates and backups](docs/deploy.md)
- [Connecting agents and MCP](docs/agents.md)
- [Supervisor: unattended agents](packages/supervisor/README.md)
- [Webhooks and n8n](docs/webhooks.md)
- [Branch cleanup](docs/branch-cleanup.md)
- [API contract](docs/api-contract.md)
- [Plan and design decisions](docs/PLAN.md)

## License

[Apache License 2.0](LICENSE)
