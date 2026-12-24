# Ashlar

Gestor de tareas personal para trabajar con agentes de IA y n8n. Plan y decisiones en [docs/PLAN.md](docs/PLAN.md).

## Desarrollo

Requisitos: Node 24 y Docker.

```bash
npm ci
npm run db:up        # PostgreSQL en 127.0.0.1:54329
npm run db:migrate
npm run dev:api      # http://127.0.0.1:3100 (web) y :3101 (agentes)
npm run dev:worker
npm run dev:web      # http://localhost:5173
```

En desarrollo, crea `.env` en la raíz:

```ini
DATABASE_URL=postgres://ashlar:ashlar@127.0.0.1:54329/ashlar
APP_SECRET=dev-only-secret-dev-only-secret-dev-only
ADMIN_PASSWORD=ashlar-dev-password
PUBLIC_URL=http://localhost:5173
HOST=127.0.0.1
WEB_PORT=3100
AGENT_PORT=3101
```

Comprobaciones: `npm run typecheck`, `npm run lint`, `npm test` (necesita `db:up`).

Agentes y MCP: [docs/agents.md](docs/agents.md). Webhooks y n8n: [docs/webhooks.md](docs/webhooks.md).

## Despliegue

```bash
cp .env.example .env   # rellena los valores
deploy/deploy.sh
```

El script comprueba la configuración, construye la imagen, aplica las migraciones y arranca los servicios. Para recuperar el acceso: `docker compose -f deploy/compose.yml --env-file .env exec api node dist/reset-password.js`.
