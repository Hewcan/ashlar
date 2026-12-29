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
| `DELETE /tasks/:key`                    |                         | `{ ok }`; va a la papelera (`GET /tasks?deleted=true`)           |
| `POST /tasks/:key/restore`              |                         | `Task`; `404` si no está en la papelera                          |
| `POST /tasks/:key/move`                 | `taskMoveSchema`        | `Task` (sin `before`/`after`: al final)                          |
| `GET /tasks/:key/comments`              |                         | `Comment[]` (antiguos primero)                                   |
| `POST /tasks/:key/comments`             | `commentInputSchema`    | `201 Comment`                                                    |
| `PATCH /tasks/:key/comments/:id`        | `commentInputSchema`    | `Comment`                                                        |
| `DELETE /tasks/:key/comments/:id`       |                         | `{ ok }`                                                         |
| `GET /tasks/:key/activity`              |                         | `Activity[]` (recientes primero)                                 |

Categorías de estado: `backlog`, `blocked`, `todo`, `in_progress`, `review` y `done`. Los tableros nuevos tienen un estado de cada una; `blocked` y `review` son opcionales y se pueden borrar.

Duplicados: `409 board_key_taken`, `409 name_taken`. Referencias desconocidas: `400 unknown_status`, `unknown_agent`, `unknown_task`.

## API keys, auditoría y reclamar

| Método y ruta                          | Entrada              | Respuesta                                                          |
| -------------------------------------- | -------------------- | ------------------------------------------------------------------ |
| `GET /me`                              |                      | `Identity`                                                         |
| `POST /tasks/:key/claim`               |                      | `Task`; `409 already_claimed`, `not_claimable`; `400 not_an_agent` |
| `POST /tasks/:key/release`             |                      | `Task`; `409 not_holder`                                           |
| `PUT /tasks/:key/branch`               | `taskBranchSchema`   | `Task`                                                             |
| `GET /api-keys`, `POST /api-keys`      | `apiKeyCreateSchema` | `ApiKey[]`, `201 ApiKeySecret` (solo web)                          |
| `PATCH /api-keys/:id`                  | `apiKeyUpdateSchema` | `ApiKey` (solo web)                                                |
| `POST /api-keys/:id/rotate`, `/revoke` | `apiKeyRotateSchema` | `ApiKeySecret`, `ApiKey` (solo web)                                |
| `GET /audit`                           | `auditQuerySchema`   | `AuditEntry[]` (solo web)                                          |

`not_claimable`: la tarea está en un estado de categoría `blocked`, `review` o `done`.

## Webhooks (permiso de administración en el tablero)

| Método y ruta                             | Entrada                                           | Respuesta                                      |
| ----------------------------------------- | ------------------------------------------------- | ---------------------------------------------- |
| `GET /webhook-config`                     |                                                   | `WebhookConfig`                                |
| `GET /boards/:key/webhooks`               |                                                   | `Webhook[]`                                    |
| `POST /boards/:key/webhooks`              | `webhookCreateSchema`                             | `201 WebhookSecret`; `400 url_not_allowed`     |
| `PATCH /boards/:key/webhooks/:id`         | `webhookUpdateSchema` (`rules` sustituye a todas) | `Webhook`                                      |
| `DELETE /boards/:key/webhooks/:id`        |                                                   | `{ ok }`                                       |
| `POST /boards/:key/webhooks/:id/test`     |                                                   | `201 Delivery` (se envía aunque esté inactivo) |
| `GET /boards/:key/deliveries`             | `deliveryQuerySchema`                             | `Delivery[]` (recientes primero)               |
| `GET /boards/:key/deliveries/:id`         |                                                   | `DeliveryDetail`                               |
| `POST /boards/:key/deliveries/:id/resend` |                                                   | `201 Delivery`                                 |

## Sprints

| Método y ruta                   | Entrada                      | Respuesta                                                      |
| ------------------------------- | ---------------------------- | -------------------------------------------------------------- |
| `GET /boards/:key/sprints`      | query `limit`                | `Sprint[]`: activo, planificado y cerrados (recientes primero) |
| `GET /boards/:key/sprints/:ref` | `ref`: id, `active` o `next` | `SprintSummary`                                                |

- `Board` añade `sprintsEnabled`, `sprintCarryover`, `sprintStartDay` y `sprintStartTime` (editables con `PATCH /boards/:key`).
- `Task.sprint` es `{ id, name, status } | null`. `POST /tasks`, `PATCH /tasks/:key` y `POST /tasks/:key/move` aceptan `sprint`: `"active"`, `"next"`, un id abierto o `null` (backlog). `move` permite `sprint` junto a `before`/`after`.
- Con sprints activados, una tarea está en un estado de categoría backlog si y solo si no tiene sprint. Cambiar uno arrastra el otro: entrar en un sprint la pasa al primer estado «por hacer»; salir, al backlog; salir del estado backlog la mete en el sprint activo.
- Errores: `400 unknown_sprint`, `400 sprints_disabled`.

## Limpieza de ramas

| Método y ruta                     | Entrada                    | Respuesta                                 |
| --------------------------------- | -------------------------- | ----------------------------------------- |
| `GET /cleanup/due`                | query `board` opcional     | `CleanupItem[]`                           |
| `GET /cleanup/results`            | query `board`, `limit`     | `CleanupResult[]` (recientes primero)     |
| `POST /tasks/:key/cleanup-result` | `cleanupResultInputSchema` | `201 CleanupResult`; `409 branch_changed` |

`Board` añade `cleanupEnabled`, `cleanupAfterDays`, `cleanupDeleteUnmerged` y `cleanupTime`. El historial añade la acción `branch_cleaned` con los campos `localBranch`, `remoteBranch` (`to`: `deleted`, `not_found`, `skipped`, `failed`) y `cleanupReason`.

## Notificaciones (solo web)

| Método y ruta                       | Entrada                                                | Respuesta                            |
| ----------------------------------- | ------------------------------------------------------ | ------------------------------------ |
| `GET /notifications`                |                                                        | `PushConfig`                         |
| `PUT /notifications/settings`       | `notificationSettingsSchema`                           | `NotificationSettings`               |
| `POST /notifications/subscriptions` | `pushSubscriptionSchema` (`PushSubscription.toJSON()`) | `{ ok }`; `400 unknown_push_service` |
| `POST /notifications/unsubscribe`   | `{ endpoint }`                                         | `{ ok }`                             |
| `POST /notifications/test`          |                                                        | `{ ok }` (llega en unos segundos)    |

El push llega al service worker como JSON `{ title, body, url }`, con `url` relativa. Los textos van en el idioma elegido, que forma parte de la sesión (`{ username, language }`) y se cambia con `PUT /auth/language` (`{ language }`).
