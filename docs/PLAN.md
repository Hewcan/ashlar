# Plan de Ashlar

Gestor de tareas personal, de un solo usuario, para trabajar con agentes (Claude Code, Antigravity CLI, Hermes) y n8n. La aplicación nunca ejecuta git ni accede a repositorios: solo guarda metadatos.

## Decisiones

- **Stack:** Node 24, TypeScript, npm workspaces, Fastify 5 con Zod 4 y OpenAPI 3.1, PostgreSQL 18 con Drizzle, React 19 con Vite y Tailwind 4, MCP SDK 2.x.
- **Contenedores:** `db`, `migrate`, `api` y `worker`. `api` y `worker` comparten imagen. La API sirve la web.
- **Dos puertos:** el web (interfaz, login, sesión) solo en `127.0.0.1`; el de agentes (`/api/v1` y `/mcp`, solo API key) en la IP privada de la VM.
- **Sin cola externa:** eventos, entregas y tareas programadas viven en PostgreSQL.
- **Identidad:** el autor de cada cambio sale de la sesión o de la API key, nunca del cuerpo de la petición.
- **Ampliable:** las tareas tienen un id interno estable. Subtareas, dependencias y adjuntos podrán añadirse como tablas nuevas.

## Hitos

| #   | Contenido                                                                            |
| --- | ------------------------------------------------------------------------------------ |
| 0   | Monorepo, base de datos, login, Compose, healthchecks, identidad visual              |
| 1   | Tableros, estados, tareas, kanban, detalle, comentarios, historial, datos de ejemplo |
| 2   | API keys, reclamar tarea, límites, auditoría, `/docs`, copias                        |
| 3   | MCP                                                                                  |
| 4   | Webhooks                                                                             |
| 5   | Sprints, lista, backlog y resumen                                                    |
| 6   | Limpieza de ramas                                                                    |
| 7   | PWA, notificaciones push, prueba de restauración, revisión de seguridad              |
