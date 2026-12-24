# Contrato de la API (`/api/v1`)

Los esquemas viven en `packages/shared`. Errores: `application/problem+json` (`Problem`), con `code` estable.

| Método y ruta                           | Entrada                 | Respuesta                                                        |
| --------------------------------------- | ----------------------- | ---------------------------------------------------------------- |
| `GET /agents`                           |                         | `Agent[]`                                                        |
| `POST /agents`                          | `agentCreateSchema`     | `201 Agent`                                                      |
| `GET /boards`                           |                         | `BoardSummary[]` (incluye archivados)                            |
| `POST /boards`                          | `boardCreateSchema`     | `201 Board`                                                      |
| `GET /boards/:key`                      |                         | `Board`                                                          |
| `PATCH /boards/:key`                    | `boardUpdateSchema`     | `Board`                                                          |
| `DELETE /boards/:key`                   |                         | `{ ok }`; `409 board_not_archived` si no está archivado          |
| `POST /boards/:key/statuses`            | `statusCreateSchema`    | `201 Status`                                                     |
| `PUT /boards/:key/statuses/order`       | `statusOrderSchema`     | `Status[]`                                                       |
| `PATCH /boards/:key/statuses/:id`       | `statusUpdateSchema`    | `Status`                                                         |
| `POST /boards/:key/statuses/:id/delete` | `statusDeleteSchema`    | `{ ok }`; `409 status_has_tasks` o `409 last_status_of_category` |
| `POST /boards/:key/labels`              | `labelCreateSchema`     | `201 Label`                                                      |
| `PATCH /boards/:key/labels/:id`         | `labelUpdateSchema`     | `Label`                                                          |
| `DELETE /boards/:key/labels/:id`        |                         | `{ ok }`                                                         |
| `GET /tasks`                            | query `taskQuerySchema` | `TaskPage`                                                       |
| `POST /tasks`                           | `taskCreateSchema`      | `201 Task`                                                       |
| `GET /tasks/:key`                       |                         | `Task`                                                           |
| `PATCH /tasks/:key`                     | `taskUpdateSchema`      | `Task`; `409 version_conflict`                                   |
| `DELETE /tasks/:key`                    |                         | `{ ok }`                                                         |
| `POST /tasks/:key/move`                 | `taskMoveSchema`        | `Task` (sin `before`/`after`: al final)                          |
| `GET /tasks/:key/comments`              |                         | `Comment[]` (antiguos primero)                                   |
| `POST /tasks/:key/comments`             | `commentInputSchema`    | `201 Comment`                                                    |
| `PATCH /tasks/:key/comments/:id`        | `commentInputSchema`    | `Comment`                                                        |
| `DELETE /tasks/:key/comments/:id`       |                         | `{ ok }`                                                         |
| `GET /tasks/:key/activity`              |                         | `Activity[]` (recientes primero)                                 |

Duplicados: `409 board_key_taken`, `409 name_taken`. Referencias desconocidas: `400 unknown_status`, `unknown_agent`, `unknown_task`.
