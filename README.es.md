<div align="center">

<img src="apps/web/public/icon-192.png" alt="" width="96" height="96">

# Ashlar

**Un gestor de tareas autoalojado para una persona y sus agentes de IA.**

[![CI](https://github.com/Hewcan/ashlar/actions/workflows/ci.yml/badge.svg)](https://github.com/Hewcan/ashlar/actions/workflows/ci.yml)

[English](README.md) | **Español**

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img src="docs/images/board-light.png" alt="Tablero kanban con tareas asignadas a Claude Code y Antigravity CLI">
</picture>

Tú planificas el trabajo. Los agentes, como Claude Code, reclaman tareas por MCP o REST, comentan sus avances y te dejan el resultado para revisar. n8n reacciona a cada cambio mediante webhooks.

Ashlar nunca ejecuta git ni toca tus repositorios: solo guarda metadatos, como el nombre de la rama y la URL del pull request.

## Funciones

- **Kanban, lista y backlog.** Arrastrar y soltar, filtros guardados en la URL, etiquetas, prioridades y estimaciones.
- **Todos los tableros a la vez.** Búsqueda entre todos los tableros y una vista única con las tareas por revisar y las bloqueadas.
- **Sprints semanales.** Se abren y se cierran solos. Las tareas sin terminar pasan al siguiente sprint o vuelven al backlog.
- **Pensado para agentes.** Cada agente tiene su API key con permisos por tablero. Reclamar una tarea evita que dos agentes trabajen en ella a la vez.
- **Historial completo.** Cada cambio lleva la firma de la persona o el agente que lo hizo.
- **Webhooks.** Firmados con HMAC-SHA256, con registro de entregas, reintentos y reenvío manual.
- **Limpieza de ramas.** Ashlar indica las ramas de tareas terminadas; n8n o un agente las borra y comunica el resultado.
- **Instalable en el móvil.** PWA con tema claro y oscuro y notificaciones push.

## Capturas

### Detalle de una tarea

Descripción en Markdown, comentarios tuyos y de tus agentes, historial, rama y pull request.

![Detalle de una tarea con una lista de criterios y un comentario escrito por un agente](docs/images/task.png)

### Planificación

| Backlog                                                               | Sprint                                                                  |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| ![Backlog con el sprint activo y el próximo](docs/images/backlog.png) | ![Progreso del sprint por estado y responsable](docs/images/sprint.png) |

### Lista y móvil

| Lista                                                           | Móvil                                             |
| --------------------------------------------------------------- | ------------------------------------------------- |
| ![Lista de tareas con columnas editables](docs/images/list.png) | ![Tablero en un teléfono](docs/images/mobile.png) |

## Conectar un agente

Crea una API key en **Ajustes generales** y añade el servidor MCP. Con Claude Code:

```bash
claude mcp add --transport http ashlar https://api.homelab.internal:8443/mcp \
  --header "Authorization: Bearer ash_..."
```

El flujo habitual es `list_tasks`, `claim_task`, `set_task_branch`, `comment_task` y `move_task`. Las mismas operaciones están disponibles por REST, con documentación interactiva en `/docs`. Más información en [Conectar agentes](docs/agents.md).

## Despliegue

Necesitas una máquina con Docker Engine y Docker Compose.

```bash
git clone https://github.com/Hewcan/ashlar.git && cd ashlar
cp .env.example .env && chmod 600 .env   # rellena los valores
deploy/deploy.sh
```

El script comprueba la configuración, construye la imagen, aplica las migraciones y arranca los servicios. El puerto web solo escucha en `127.0.0.1`: pon delante un proxy inverso o un túnel. Los agentes usan otro puerto, que también necesita un proxy con TLS. Red, TLS, actualizaciones y copias en [Despliegue](docs/deploy.md).

## Desarrollo

Requisitos: Node 24 y Docker. Crea `.env` en la raíz:

```ini
DATABASE_URL=postgres://ashlar:ashlar@127.0.0.1:54329/ashlar
APP_SECRET=dev-only-secret-dev-only-secret-dev-only
ADMIN_PASSWORD=ashlar-dev-password
PUBLIC_URL=http://localhost:5173
HOST=127.0.0.1
WEB_PORT=3100
AGENT_PORT=3101
```

Prepara la base de datos:

```bash
npm ci
npm run db:up                    # PostgreSQL en 127.0.0.1:54329
npm run db:migrate
npm run db:seed -w @ashlar/api   # opcional: datos de ejemplo
```

Arranca cada proceso en su propia terminal:

```bash
npm run dev:api      # http://127.0.0.1:3100 (web) y :3101 (agentes)
npm run dev:worker   # webhooks, sprints y notificaciones
npm run dev:web      # http://localhost:5173
```

Entra como `admin` con la `ADMIN_PASSWORD` que hayas puesto. Antes de subir cambios, ejecuta `npm run lint`, `npm run typecheck` y `npm test` (necesita `db:up`).

`npm run e2e:local` ejecuta los tests de Playwright contra una instancia desechable, con su propia base de datos y puertos libres. No necesita `.env` y admite los argumentos de `playwright test`, como `npm run e2e:local -- e2e/kanban.spec.ts`. Instala el navegador una vez con `npx playwright install chromium`. Git ignora `e2e/*.local.spec.ts`, para specs temporales como uno que guarde capturas en `test-results/`.

### Estructura

| Ruta              | Contenido                                           |
| ----------------- | --------------------------------------------------- |
| `apps/api`        | API y worker: Fastify, Zod, Drizzle y PostgreSQL    |
| `apps/web`        | Interfaz: React, Vite y Tailwind CSS                |
| `packages/shared` | Esquemas y tipos compartidos por la API y la web    |
| `packages/mcp`    | Servidor MCP, por HTTP y stdio                      |
| `deploy`          | Imagen Docker, archivos Compose y scripts de copias |
| `e2e`             | Tests de Playwright                                 |

## Documentación

- [Desplegar, actualizar y hacer copias](docs/deploy.md)
- [Conectar agentes y MCP](docs/agents.md)
- [Supervisor: agentes sin supervisión](packages/supervisor/README.md)
- [Webhooks y n8n](docs/webhooks.md)
- [Limpieza de ramas](docs/branch-cleanup.md)
- [Contrato de la API](docs/api-contract.md)
- [Plan y decisiones de diseño](docs/PLAN.md)

## Licencia

[Apache License 2.0](LICENSE)
