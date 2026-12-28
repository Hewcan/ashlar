# Limpieza de ramas

Ashlar nunca toca los repositorios. Indica qué ramas se pueden limpiar; n8n o un agente las borra y comunica el resultado.

1. Una tarea entra en la lista cuando lleva N días finalizada (14 por defecto, configurable por tablero) y tiene rama registrada.
2. n8n recibe el evento diario `task.cleanup_due`, o consulta `GET /api/v1/cleanup/due?board=WEB`. Por MCP: `list_branch_cleanup`.
3. Cada elemento trae una acción:

| `action`      | Cuándo                                                          | Qué hacer                            |
| ------------- | --------------------------------------------------------------- | ------------------------------------ |
| `delete`      | Consta como fusionada, o el tablero permite borrar sin fusionar | Borrar                               |
| `verify`      | No consta si está fusionada                                     | Comprobarlo y borrar solo si lo está |
| `report_only` | Sin fusionar, rama por defecto o en uso por otra tarea abierta  | No borrar                            |

Los nombres no válidos o con `refs/` guardados antes de que se validaran también salen como `report_only`.

4. El resultado se envía a `POST /api/v1/tasks/{key}/cleanup-result`. Por MCP: `report_branch_cleanup`.

Una rama sale de la lista cuando la local y la remota constan como `deleted` o `not_found`. Con `skipped` o `failed` sigue apareciendo.

## Con el supervisor

[`@ashlar/supervisor`](../packages/supervisor/README.md) borra cada noche sus worktrees y ramas `agent/` locales cuya rama remota ya no existe, y comunica el resultado. No borra ramas remotas: de eso se siguen encargando n8n, el script de ejemplo o GitHub al fusionar el PR.

## Script de ejemplo

Para ejecutar en la VM de agentes, por ejemplo desde n8n por SSH. Necesita `curl`, `jq` y `git`. Con `verify`, solo borra ramas cuyos commits están en la rama por defecto.

```bash
#!/usr/bin/env bash
set -euo pipefail
: "${ASHLAR_URL:?}" "${ASHLAR_API_KEY:?}"
api() { curl -fsS -H "Authorization: Bearer $ASHLAR_API_KEY" -H 'Content-Type: application/json' "$@"; }

report() { # task branch local remote reason merge
  jq -n --arg b "$2" --arg l "$3" --arg r "$4" --arg why "$5" --arg m "$6" \
    '{branch: $b, local: $l, remote: $r, reason: $why, mergeStatus: $m}' |
    api -X POST --data @- "$ASHLAR_URL/api/v1/tasks/$1/cleanup-result" >/dev/null
}

api "$ASHLAR_URL/api/v1/cleanup/due" | jq -c '.[] | select(.action != "report_only" and .repoPath != null)' |
while read -r item; do
  field() { jq -r --arg f "$1" '.[$f]' <<<"$item"; }
  task=$(field task) branch=$(field branch) base=$(field defaultBranch) action=$(field action)
  cd "$(field repoPath)" || continue
  git fetch --quiet --prune origin </dev/null

  ref=
  git show-ref --verify --quiet "refs/remotes/origin/$branch" && ref="refs/remotes/origin/$branch"
  git show-ref --verify --quiet "refs/heads/$branch" && ref="refs/heads/$branch"
  if [[ -z $ref ]]; then
    report "$task" "$branch" not_found not_found "" "$(field mergeStatus)"
    continue
  fi

  # Both copies must be merged: the remote one may have commits that the local one lacks.
  merged=yes
  for copy in "refs/heads/$branch" "refs/remotes/origin/$branch"; do
    git show-ref --verify --quiet "$copy" || continue
    git merge-base --is-ancestor "$copy" "refs/remotes/origin/$base" || merged=no
  done
  if [[ $merged == no && $action == verify ]]; then
    report "$task" "$branch" skipped skipped "No está fusionada en $base" unmerged
    continue
  fi

  local=not_found remote=not_found
  if git show-ref --verify --quiet "refs/heads/$branch"; then
    git branch -D -- "$branch" >/dev/null 2>&1 && local=deleted || local=failed
  fi
  if git show-ref --verify --quiet "refs/remotes/origin/$branch"; then
    git push --quiet origin --delete "$branch" </dev/null 2>/dev/null && remote=deleted || remote=failed
  fi
  state=$([[ $merged == yes ]] && echo merged || field mergeStatus)
  report "$task" "$branch" "$local" "$remote" "" "$state"
done
```

Con «squash merge», git no reconoce la rama como fusionada. En ese caso, haz que n8n marque la tarea al fusionar el PR: `PUT /api/v1/tasks/{key}/branch` con `{ "mergeStatus": "merged" }`.

## Borrar ramas sin fusionar

Solo con la opción explícita en los ajustes del tablero. Se perderán los commits que no estén en otra rama. Nunca se propone borrar la rama por defecto ni una rama que use otra tarea abierta.
