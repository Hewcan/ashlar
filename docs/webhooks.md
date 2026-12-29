# Webhooks y n8n

Los webhooks se configuran en cada tablero, pestaña **Webhooks**. Solo se puede llamar a `N8N_URL` y a los hosts de `WEBHOOK_ALLOWED_HOSTS`.

## Eventos

| Evento                            | Cuándo                                   | Contenido propio                 |
| --------------------------------- | ---------------------------------------- | -------------------------------- |
| `task.created`                    | Se crea una tarea                        |                                  |
| `task.updated`                    | Cambia cualquier campo salvo el estado   | `changes[]`                      |
| `task.status_changed`             | Cambia el estado                         | `change.from`, `change.to`       |
| `task.deleted`                    | La tarea va a la papelera                |                                  |
| `comment.added`                   | Comentario nuevo                         | `comment`                        |
| `sprint.started`, `sprint.closed` | Cambio de sprint                         | `sprint`, y el resumen al cerrar |
| `task.cleanup_due`                | Una vez al día, si hay ramas que limpiar | `cleanup`                        |
| `webhook.test`                    | Botón «Enviar prueba»                    |                                  |

Crear una tarea directamente en un estado genera `task.created`, no `task.status_changed`. Restaurarla de la papelera genera `task.updated` con el campo `deletedAt`.

También generan `task.updated`, una vez por tarea:

- Cambiar la categoría de un estado: campo `statusCategory`, en cada tarea que está en él.
- Cambiar de sprint por el traspaso semanal o por los ajustes del tablero: campo `sprint`, con el actor `system`.
- Editar o borrar un comentario: campo `comment`, con `to` igual a `edited` o `deleted`, y el comentario en `comment` (con `body` vacío si se ha borrado).

Ejemplo:

```json
{
  "id": "evt_…",
  "type": "task.status_changed",
  "occurredAt": "2026-12-24T21:00:00.000Z",
  "actor": { "type": "agent", "name": "Claude Code" },
  "board": {
    "key": "WEB",
    "agent": "claude-code",
    "repoPath": "/srv/repos/web",
    "remoteUrl": "git@example.com:demo/web.git",
    "defaultBranch": "main"
  },
  "task": {
    "key": "WEB-12",
    "branchName": "task/WEB-12-login",
    "branch": null
  },
  "links": {
    "web": "https://ashlar.example.com/b/WEB?task=WEB-12",
    "api": "http://ashlar-api:3001/api/v1/tasks/WEB-12"
  },
  "change": {
    "from": { "name": "Por hacer", "category": "todo" },
    "to": { "name": "En curso", "category": "in_progress" }
  }
}
```

`branch` es la rama registrada. `branchName` es esa misma o, si aún no hay, la que propone la plantilla del tablero.

## Entrega

- «Al menos una vez»: un mismo evento puede llegar repetido. Deduplica por `id` (cabecera `X-Ashlar-Event-Id`). El orden no está garantizado: usa `occurredAt`.
- Cualquier respuesta 2xx en menos de 10 segundos es un éxito. No se siguen redirecciones.
- Hasta 8 intentos: tras 30 s, 2 min, 8 min, 32 min, 2 h y dos veces 4 h. Después queda como fallida y se puede reenviar a mano.
- El registro se conserva 30 días.

## Comprobar la firma

Cabecera `X-Ashlar-Signature: t=<segundos>,v1=<hex>`, donde `v1` es HMAC-SHA256 de `<t>.<cuerpo>` con el secreto del webhook. En n8n, activa **Raw Body** en el nodo Webhook y añade un nodo Code. n8n debe permitir el módulo con `NODE_FUNCTION_ALLOW_BUILTIN=crypto`.

```js
const { createHmac, timingSafeEqual } = require('crypto');

const secret = 'EL_SECRETO_DEL_WEBHOOK'; // mejor desde una variable de entorno o Infisical
const raw = (await this.helpers.getBinaryDataBuffer(0, 'data')).toString('utf8');
const header = $input.first().json.headers['x-ashlar-signature'] ?? '';
const { t, v1 } = Object.fromEntries(header.split(',').map((part) => part.split('=')));

const expected = createHmac('sha256', secret).update(`${t}.${raw}`).digest();
const actual = Buffer.from(v1 ?? '', 'hex');
const valid = actual.length === expected.length && timingSafeEqual(actual, expected);
const recent = Math.abs(Date.now() / 1000 - Number(t)) < 300;
if (!valid || !recent) throw new Error('Firma no válida');

return [{ json: JSON.parse(raw) }];
```

## Evitar bucles

Si un flujo de n8n modifica tareas, puede disparar su propio webhook. En la regla, elige la API key de n8n en «Ignorar cambios de esta API key».
