# Conectar agentes

Los agentes usan el puerto de agentes, por HTTPS y con una API key por agente. En los ejemplos es `https://api.homelab.internal:8443`: antes hay que [ponerle TLS](deploy.md#tls-para-el-puerto-de-agentes). Crea la clave en **Ajustes generales**, elige el agente y dale permiso de escritura. Los cambios quedan firmados con su nombre.

## Certificado de una CA propia

Si el certificado lo firma tu CA o la de Caddy, cada cliente necesita el certificado raíz, aquí en `/etc/ashlar/ca.crt`. Con un certificado público, omite este apartado y las opciones de CA de los ejemplos.

- **Clientes con Node, como Claude Code:** ejecuta `export NODE_EXTRA_CA_CERTS=/etc/ashlar/ca.crt` antes de abrirlos, o añádelo a `~/.profile`.
- **curl:** `--cacert /etc/ashlar/ca.crt`.
- **Otros clientes:** muchos usan los certificados del sistema. En Ubuntu:

  ```bash
  sudo cp /etc/ashlar/ca.crt /usr/local/share/ca-certificates/ashlar.crt
  sudo update-ca-certificates
  ```

No desactives la verificación de TLS (`curl -k`, `NODE_TLS_REJECT_UNAUTHORIZED=0`): otro equipo de la red podría hacerse pasar por Ashlar y quedarse con la API key.

## MCP por HTTP (recomendado)

No hay que instalar nada en la VM de agentes. Ejemplo con Claude Code:

```bash
claude mcp add --transport http ashlar https://api.homelab.internal:8443/mcp \
  --header "Authorization: Bearer ash_..."
```

Configuración equivalente para otros clientes MCP (el nombre exacto de los campos depende del cliente):

```json
{
  "mcpServers": {
    "ashlar": {
      "type": "http",
      "url": "https://api.homelab.internal:8443/mcp",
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
      "env": {
        "ASHLAR_URL": "https://api.homelab.internal:8443",
        "ASHLAR_API_KEY": "ash_...",
        "NODE_EXTRA_CA_CERTS": "/etc/ashlar/ca.crt"
      }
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

Para editar una tarea, `update_task` exige la `version` que devolvió `get_task`. Si alguien la ha cambiado entretanto responde `version_conflict`: hay que volver a leerla y rehacer el cambio.

Otras herramientas: `list_sprints` y `get_sprint` para la planificación; `list_branch_cleanup` y `report_branch_cleanup` para las [ramas ya terminadas](branch-cleanup.md).

## Sin supervisión

[`@ashlar/supervisor`](../packages/supervisor/README.md) es un servicio de systemd para la VM de agentes. Reclama las tareas en «Por hacer» asignadas a su agente, lo lanza en un git worktree, abre el PR y mueve la tarea a «Por revisar». Si lo activas, también publica la respuesta del agente, prepara planes sin tocar el código y exige que Antigravity apruebe el trabajo y continúa con él si Claude Code se queda sin cuota.

## REST

La misma API sin MCP. El esquema OpenAPI está en `/openapi.json` y la documentación interactiva en `/docs` del puerto web.

```bash
curl --cacert /etc/ashlar/ca.crt -H "Authorization: Bearer $ASHLAR_API_KEY" \
  "https://api.homelab.internal:8443/api/v1/tasks?board=WEB&category=todo"
curl --cacert /etc/ashlar/ca.crt -X POST -H "Authorization: Bearer $ASHLAR_API_KEY" \
  https://api.homelab.internal:8443/api/v1/tasks/WEB-12/claim
```
