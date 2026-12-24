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

## Documentación

- [Desplegar, actualizar y hacer copias](docs/deploy.md)
- [Conectar agentes y MCP](docs/agents.md)
- [Webhooks y n8n](docs/webhooks.md)
- [Limpieza de ramas](docs/branch-cleanup.md)
- [Contrato de la API](docs/api-contract.md)

## Despliegue

```bash
cp .env.example .env   # rellena los valores
deploy/deploy.sh
```

El script comprueba la configuración, construye la imagen, aplica las migraciones y arranca los servicios. Detalles en [docs/deploy.md](docs/deploy.md).
