# Conectar agentes

Los agentes usan el puerto de agentes (`AGENT_BIND_IP:3001`) con una API key por agente. Créala en **Ajustes generales**, elige el agente y dale permiso de escritura. Los cambios quedan firmados con su nombre.

## MCP por HTTP (recomendado)

No hay que instalar nada en la VM de agentes. Ejemplo con Claude Code:

```bash
claude mcp add --transport http ashlar http://IP_PRIVADA:3001/mcp \
  --header "Authorization: Bearer ash_..."
```

Configuración equivalente para otros clientes MCP (el nombre exacto de los campos depende del cliente):

```json
{
  "mcpServers": {
    "ashlar": {
      "type": "http",
      "url": "http://IP_PRIVADA:3001/mcp",
      "headers": { "Authorization": "Bearer ash_..." }
    }
  }
}
```

## MCP por stdio

Para clientes sin HTTP. `npm run build -w @ashlar/mcp` genera un único archivo, `packages/mcp/dist/ashlar-mcp.js`. Cópialo a la VM de agentes (necesita Node 20 o posterior):

```json
{
  "mcpServers": {
    "ashlar": {
      "command": "node",
      "args": ["/opt/ashlar/ashlar-mcp.js"],
      "env": { "ASHLAR_URL": "http://IP_PRIVADA:3001", "ASHLAR_API_KEY": "ash_..." }
    }
  }
}
```

El mismo archivo sirve MCP por HTTP en local con `--http --port 3333`.

## Flujo de trabajo

1. `list_tasks` con el tablero y la categoría `todo`.
2. `claim_task`. Si responde `already_claimed`, otra persona o agente la tiene.
3. `set_task_branch` al crear la rama, y de nuevo con la URL del PR.
4. `comment_task` para avances y `move_task` a «Por revisar» al terminar.
5. `release_task` si no la va a acabar.

Otras herramientas: `list_sprints` y `get_sprint` para la planificación; `list_branch_cleanup` y `report_branch_cleanup` para las [ramas ya terminadas](branch-cleanup.md).

## Sin supervisión

[`@ashlar/supervisor`](../packages/supervisor/README.md) es un servicio de systemd para la VM de agentes. Reclama las tareas en «Por hacer» asignadas a su agente, lo lanza en un git worktree, abre el PR y mueve la tarea a «Por revisar». Si lo activas, también publica la respuesta del agente, prepara planes sin tocar el código y exige que Antigravity apruebe el trabajo y continúa con él si Claude Code se queda sin cuota.

## REST

La misma API sin MCP. El esquema OpenAPI está en `/openapi.json` y la documentación interactiva en `/docs` del puerto web.

```bash
curl -H "Authorization: Bearer $ASHLAR_API_KEY" "http://IP_PRIVADA:3001/api/v1/tasks?board=WEB&category=todo"
curl -X POST -H "Authorization: Bearer $ASHLAR_API_KEY" http://IP_PRIVADA:3001/api/v1/tasks/WEB-12/claim
```
