# Supervisor

Servicio de systemd para la VM de agentes. Hace una tarea cada vez:

1. Busca las tareas en «Por hacer» asignadas a su agente y reclama la más prioritaria.
2. Crea un git worktree con la rama `agent/WEB-12-titulo`.
3. Lanza el agente (Claude Code, Antigravity CLI o Hermes) sin interacción y con un tiempo máximo.
4. Sube la rama, abre un PR con `gh` y mueve la tarea a «Por revisar». Si el tablero no tiene ningún estado de categoría `review`, la deja en curso con un comentario y el enlace al PR.

El supervisor nunca fusiona un PR y solo sube ramas `agent/`, nunca `main` y nunca con `--force`.

Si algo falla, deja un comentario con el motivo y mueve la tarea a «Bloqueado», sin cambiar el agente asignado. Para reintentarla, muévela a «Por hacer»: el supervisor la reclamará de nuevo y seguirá en el mismo worktree.

- Usa el primer estado de categoría `blocked` del tablero, aunque tenga otro nombre. Si no hay ninguno, suelta la tarea: queda en «Por hacer» **sin asignar**, para no repetirla en bucle, y se reintenta al asignarla de nuevo.
- Un error que se repite no detiene las demás tareas. Si la API rechaza la petición (400, 403…) o el diff pasa de 32 MB, la tarea se bloquea al momento. Con otros errores, como un repositorio o una rama borrados, o un fallo al subir la rama o abrir el PR, se bloquea tras 5 intentos seguidos.
- Si Ashlar no responde o no acepta la API key, se reintenta sin límite y no cuenta como intento.
- Si entretanto has movido o reasignado la tarea, la deja como está.

## Requisitos

- Ubuntu con Node 20 o posterior y git.
- La CLI del agente, con la sesión iniciada por el mismo usuario que ejecutará el servicio.
- `gh` autenticado. Si los repositorios usan HTTPS, ejecuta también `gh auth setup-git`.
- Una API key de Ashlar vinculada al agente, con permiso de escritura en sus tableros.
- Cada tablero con su ruta del repositorio en la VM. El clon necesita el remoto `origin`, `user.name` y `user.email`.

## Instalación

Genera el archivo en cualquier equipo con el repositorio de Ashlar y copia los tres archivos a la VM:

```bash
npm ci && npm run build -w @ashlar/supervisor
cd packages/supervisor
scp dist/ashlar-supervisor.js .env.example systemd/ashlar-supervisor@.service VM:/tmp/
```

En la VM, sin `sudo` salvo donde se indica. `claude-code` es el slug del agente:

```bash
install -Dm644 /tmp/ashlar-supervisor.js ~/.local/lib/ashlar-supervisor/ashlar-supervisor.js
install -Dm644 /tmp/ashlar-supervisor@.service ~/.config/systemd/user/ashlar-supervisor@.service
install -dm700 ~/.config/ashlar-supervisor
install -m600 /tmp/.env.example ~/.config/ashlar-supervisor/claude-code.env
nano ~/.config/ashlar-supervisor/claude-code.env

sudo loginctl enable-linger "$USER"   # Para que funcione sin una sesión abierta
systemctl --user daemon-reload
systemctl --user enable --now ashlar-supervisor@claude-code
journalctl --user -u ashlar-supervisor@claude-code -f
```

Debe aparecer `"event":"connected"`. Para otro agente, crea su archivo `.env` y activa otra instancia, por ejemplo `ashlar-supervisor@hermes`.

Para actualizar, si la VM tiene un clon de Ashlar, usa [`bash deploy/update.sh supervisor`](../../docs/deploy.md#con-un-solo-comando): no reinicia con una tarea a medias. No actualiza la unidad de systemd: si cambia, cópiala de nuevo y ejecuta `systemctl --user daemon-reload`.

A mano, copia el nuevo `ashlar-supervisor.js` y ejecuta `systemctl --user restart ashlar-supervisor@claude-code`. Si hay una tarea en curso, se detiene y queda bloqueada.

## Configuración

Las claves van solo en `~/.config/ashlar-supervisor/<agente>.env`, con permisos `600` y fuera del repositorio. systemd no lee `~/.profile` ni `~/.bashrc`, y en este archivo no sustituye variables como `$HOME`: usa rutas absolutas.

| Variable                            | Por defecto                               | Uso                                                                                  |
| ----------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------ |
| `ASHLAR_URL`                        | Obligatoria                               | Dirección HTTPS del puerto de agentes                                                |
| `ASHLAR_API_KEY`                    | Obligatoria                               | API key del agente                                                                   |
| `SUPERVISOR_AGENT`                  | Obligatoria                               | Slug del agente. Debe ser el de la API key                                           |
| `SUPERVISOR_CLI`                    | Obligatoria                               | `claude`, `antigravity` o `hermes`                                                   |
| `NODE_EXTRA_CA_CERTS`               |                                           | Certificado de tu CA propia, en formato PEM                                          |
| `SUPERVISOR_ALLOWED_COMMANDS`       | `git` local                               | Comandos autorizados, separados por comas. Ver [Permisos](#permisos)                 |
| `SUPERVISOR_SKIP_PERMISSIONS`       | `false`                                   | Quita todos los límites. Ver [Permisos](#permisos)                                   |
| `SUPERVISOR_CLI_BIN`                | `claude`, `agy` o `hermes`                | Ruta de la CLI                                                                       |
| `SUPERVISOR_CLI_ARGS`               |                                           | Argumentos extra separados por espacios, como `--model opus`                         |
| `SUPERVISOR_REPORT`                 | `false`                                   | Comenta la respuesta del agente. Ver [Respuesta](#respuesta-del-agente)              |
| `SUPERVISOR_PLAN_LABEL`             |                                           | Etiqueta de las tareas que solo reciben un plan. Ver [Planes](#planes)               |
| `SUPERVISOR_REVIEW`                 | `false`                                   | Exige que Antigravity apruebe el trabajo. Ver [Revisión](#revisión-con-antigravity)  |
| `SUPERVISOR_REVIEW_ROUNDS`          | `2`                                       | Rondas de corrección antes de bloquear la tarea                                      |
| `SUPERVISOR_REVIEW_MAX_PARTS`       | `5`                                       | Partes en que se divide un cambio grande. Ver [Cambios grandes](#cambios-grandes)    |
| `SUPERVISOR_REVIEW_TIMEOUT_MINUTES` | `10`                                      | Tiempo máximo de cada revisión o de cada parte                                       |
| `SUPERVISOR_REVIEW_MODEL`           | El de `agy`                               | Modelo del revisor, según `agy models`                                               |
| `SUPERVISOR_ANTIGRAVITY_BIN`        | `agy`                                     | Ruta de Antigravity cuando no es el agente principal                                 |
| `SUPERVISOR_FALLBACK`               | `false`                                   | Antigravity sigue si Claude Code se queda sin cuota. Ver [Relevo](#relevo-sin-cuota) |
| `SUPERVISOR_FALLBACK_MODEL`         | El de `agy`                               | Modelo de Antigravity en el relevo                                                   |
| `SUPERVISOR_QUOTA_WAIT_MINUTES`     | `60`                                      | Primera espera. Ver [Sin cuota o sin sesión](#sin-cuota-o-sin-sesión)                |
| `SUPERVISOR_POLL_SECONDS`           | `60`                                      | Espera entre consultas                                                               |
| `SUPERVISOR_TIMEOUT_MINUTES`        | `60`                                      | Tiempo máximo del agente por tarea                                                   |
| `SUPERVISOR_CLEANUP_TIME`           | `03:30`                                   | Hora local de la limpieza                                                            |
| `SUPERVISOR_LOG_RETENTION_DAYS`     | `30`                                      | Días que se guarda la salida de los agentes                                          |
| `SUPERVISOR_DATA_DIR`               | `~/.local/state/ashlar-supervisor/<slug>` | Worktrees, registros y estado                                                        |

El servicio busca los programas en `~/.local/bin`, `/usr/local/bin`, `/usr/bin` y `/bin`. Si usas otra carpeta, por ejemplo la de nvm, añade al archivo una línea `PATH=` con la lista completa.

### CA propia

`NODE_EXTRA_CA_CERTS` debe estar en este archivo. Exportarla en `~/.profile` no sirve, porque el servicio no lo lee. Contiene el certificado raíz de la CA, no el del servidor. [Despliegue](../../docs/deploy.md#tls-para-el-puerto-de-agentes) explica cómo poner TLS al puerto y copiar ese certificado a `/etc/ashlar/ca.crt`.

```bash
curl --cacert /etc/ashlar/ca.crt https://api.homelab.internal:8443/api/v1/me   # 401 indica que TLS funciona
```

El supervisor no arranca con una dirección `http://` ni con `NODE_TLS_REJECT_UNAUTHORIZED=0`.

## Respuesta del agente

Con `SUPERVISOR_REPORT=true`, el supervisor publica en la tarea la respuesta final del agente, con el nombre de la CLI, tanto si termina bien como si falla. Si falla, va en el mismo comentario que el motivo. Si pasa de 20.000 caracteres, se recorta por el centro.

Para obtenerla, lanza Claude Code y Antigravity con `--output-format json`, así que su salida en `logs/` también es JSON. Además, da por fallida la tarea si la CLI informa de un error o si Antigravity se detiene por una acción no autorizada, aunque el código de salida sea 0. De Hermes publica toda la salida estándar.

La respuesta puede incluir fragmentos de código o de archivos: la verá cualquiera con acceso al tablero.

## Planes

Con `SUPERVISOR_PLAN_LABEL=plan`, las tareas con la etiqueta `plan` no se implementan. El agente lee el código sin poder modificarlo, publica un plan como comentario y la tarea pasa a «Bloqueado», sin rama ni PR.

- **Para implementarlo:** responde en los comentarios si quieres cambios, quita la etiqueta y mueve la tarea a «Por hacer». El agente recibe el plan y los comentarios; si se contradicen, manda lo que hayas escrito después del plan.
- **Para otra versión del plan:** comenta, deja la etiqueta y mueve la tarea a «Por hacer».

Claude Code solo dispone de `Read`, `Glob` y `Grep`, sin servidores MCP. En Antigravity se deniegan la escritura, los comandos y MCP. Si aun así cambia el worktree, el plan se descarta. Con Hermes no se puede garantizar, así que la tarea se bloquea sin lanzarlo. En solo lectura, `SUPERVISOR_SKIP_PERMISSIONS` no se aplica.

## Revisión con Antigravity

Con `SUPERVISOR_REVIEW=true`, nada se publica sin que Antigravity lo apruebe, salvo los [cambios demasiado grandes](#cambios-grandes), que llevan un aviso:

1. El agente implementa la tarea y el supervisor hace commit.
2. `agy` la revisa en una sesión nueva. Recibe la tarea, los comentarios, el diff completo y los ficheros tocados.
3. Si pide cambios, el agente los corrige en su misma sesión, si se puede continuar, y `agy` vuelve a revisar.
4. Con su aprobación, el supervisor sube la rama, abre el PR y mueve la tarea a «Por revisar».

Cada veredicto queda como comentario. La tarea pasa a «Bloqueado», con el trabajo en el worktree, si:

- se agotan las rondas de corrección: el comentario incluye los puntos pendientes;
- la revisión falla o caduca dos veces seguidas: **nunca cuenta como aprobada**.

Un «aprobado» que enumera fallos de gravedad alta o media, o algo que falta, cuenta como petición de cambios. Solo se publica el commit aprobado: si la rama cambia después, la tarea se bloquea.

`agy` trabaja en una carpeta vacía y sin ninguna herramienta de archivos, comandos, web por URL o MCP. No puede tocar el worktree ni leer tus claves, y tampoco ejecuta los tests. El código se envía al proveedor del modelo.

Si el servicio se reinicia durante una revisión o una corrección, la repite y sigue por la misma ronda. Si mueves o reasignas la tarea entre rondas, el supervisor la deja como está.

Requiere la sesión de `agy` iniciada con el usuario del servicio: `agy login`. Si el agente principal es Antigravity, no hay revisor independiente: la tarea va a «Por revisar» con el aviso «sin revisión independiente», también en el PR.

### Cambios grandes

En un mensaje al revisor caben unos 150 KB, con la tarea incluida. Los ficheros completos que no caben se omiten y se le avisa, pero el diff nunca se recorta. Si no cabe, se reparte por archivos:

1. Cada parte se revisa en una sesión nueva, con la tarea y la lista de todos los archivos cambiados.
2. Una última consulta, con el resultado de todas, decide si falta algo de lo que pide la tarea. Una parte sola no puede saberlo.
3. Se aprueba solo si no hay fallos en ninguna parte y no falta nada. Si no, el agente recibe juntos los problemas de todas.

Cada ronda usa como máximo `SUPERVISOR_REVIEW_MAX_PARTS` consultas más la última. Si una falla, no cuenta ninguna y se repiten todas.

Si el diff de un solo archivo no cabe, o harían falta más partes, el PR se publica **sin revisar**: lo avisan el PR y un comentario en la tarea, que pasa a «Por revisar». Si el PR ya estaba abierto, el aviso se añade como comentario. Con más de 32 MB de diff, la tarea se bloquea.

## Sin cuota o sin sesión

Si el agente o el revisor se quedan sin cuota, o su sesión caduca, ninguna tarea se bloquea: espera toda la cola, con o sin relevo. Se reintenta tras una hora, según `SUPERVISOR_QUOTA_WAIT_MINUTES`, y la espera se duplica cada vez, hasta 24 horas.

- **Si le pasa al agente:** la tarea vuelve a «Por hacer» con el mismo agente y un único comentario.
- **Si le pasa al revisor:** la tarea sigue en curso, con un comentario. Al acabar la espera se repite la revisión, no el trabajo.

Las esperas sobreviven a los reinicios. Para reintentar ya, por ejemplo tras iniciar la sesión, detén el servicio, borra `waits.json` de la carpeta de datos y arráncalo.

Ambos casos se reconocen por los mensajes de error de cada CLI, que pueden cambiar entre versiones. Si no se reconocen, la tarea se bloquea como con cualquier otro fallo.

## Relevo sin cuota

Con `SUPERVISOR_FALLBACK=true` y `SUPERVISOR_CLI=claude`, si Claude Code se queda sin cuota, Antigravity continúa en el mismo worktree. Recibe la tarea, los comentarios, `git status` y el diff. Funciona también durante una corrección y al preparar un plan. Si lo que falla es la sesión de Claude Code, no hay relevo: la cola espera.

- **Si termina:** no hay un revisor independiente, así que la tarea va a «Por revisar» con el aviso «sin revisión independiente», también en el PR. Los ficheros prohibidos se comprueban igual.
- **Si tampoco puede seguir:** la tarea vuelve a «Por hacer» y se reintenta con las esperas de arriba. Sin cuota o sin sesión en Antigravity, espera toda la cola; con otro fallo, solo esa tarea.
- **Si deja trabajo a medias y lo termina Claude Code:** Antigravity lo revisa, y el veredicto avisa de que la revisión no es del todo independiente.

Antigravity solo puede ejecutar los comandos de `SUPERVISOR_ALLOWED_COMMANDS`, y nunca `git push` ni `gh`. No hereda `SUPERVISOR_SKIP_PERMISSIONS` ni `SUPERVISOR_CLI_ARGS`. Si intenta otro comando se detiene, y cuenta como fallo: incluye en la lista los de tus tests.

## Permisos

Nadie puede responder si el agente pide permiso. Por eso solo hace lo que esté autorizado de antemano. Añade los comandos de tus proyectos:

```bash
SUPERVISOR_ALLOWED_COMMANDS=git status,git diff,git log,git add,git commit,npm test,npm run lint,npm run build
```

Cada elemento autoriza ese comando con cualquier argumento. No se admiten `git push`, `gh`, `git` sin subcomando ni sintaxis de shell. **La lista solo la aplica el supervisor con Claude Code:**

- **Claude Code:** puede editar archivos del worktree y ejecutar la lista. `git push` y `gh` se deniegan siempre. Se suman las reglas que tengas en `~/.claude/settings.json` y en el `.claude/settings.json` del repositorio.
- **Antigravity:** configúrala en `~/.gemini/antigravity-cli/settings.json`. Hay [informes](https://github.com/google-antigravity/antigravity-cli/issues/565) de reglas que no se respetan: haz la [comprobación](#comprobar-la-cli).

  ```json
  {
    "permissions": {
      "allow": [
        "command(git status)",
        "command(git diff)",
        "command(git log)",
        "command(git add)",
        "command(git commit)",
        "command(regex:npm run (build|lint))",
        "command(npm test)"
      ],
      "deny": ["command(git push)", "command(gh)"]
    }
  }
  ```

- **Hermes:** no tiene una lista cerrada equivalente. Sin interacción bloquea los comandos que considera peligrosos, y su documentación da a entender que ejecuta los demás sin preguntar. `command_allowlist`, en `~/.hermes/config.yaml`, solo exime de ese bloqueo. Trátalo como un agente con acceso amplio.

La lista evita errores, pero **no aísla al agente**. Si autorizas `npm test`, puede ejecutar cualquier código escribiéndolo antes en un test.

#### Playwright y servidores de desarrollo

Para que el agente pruebe la interfaz de Ashlar, autoriza `npm run e2e:local`. Levanta una instancia desechable, sin `.env` ni secretos reales, ejecuta Playwright contra ella y borra la base de datos al acabar, también si falla:

```bash
npm run e2e:local                                    # Todos los tests
npm run e2e:local -- e2e/kanban.spec.ts              # Un spec
npm run e2e:local -- e2e/captura.local.spec.ts       # Un spec temporal: git ignora *.local.spec.ts
```

- **Capturas:** el spec las guarda con `page.screenshot({ path: 'test-results/captura.png' })`. El agente las abre con su herramienta de lectura. Cada ejecución vacía `test-results/`.
- **Requisitos en la VM:** Docker accesible para el usuario del servicio y los navegadores, con `npx playwright install --with-deps chromium`.
- **Varias a la vez:** usa puertos libres y una base de datos por carpeta, así que no choca con otros worktrees ni con los servidores de desarrollo. Una segunda ejecución en la misma carpeta termina con un error.
- **PostgreSQL:** usa el de `npm run db:up`. Si no estaba en marcha, lo arranca y lo detiene al acabar, salvo que alguien más lo esté usando.
- **Si se mata el proceso con `SIGKILL`,** la base de datos `ashlar_e2e_…` queda hasta la siguiente ejecución, en cualquier carpeta, que la borra.

Igual que `npm test`, ejecuta código que el agente puede editar. No autorices `bash`, `docker`, `node` ni `npx` en general: no hacen falta y no tienen límites.

### Ficheros prohibidos

Antes de subir la rama, el supervisor revisa los cambios pendientes y **todos los commits** que no están en la base. No publica nada si alguno añade o modifica:

- `.env` y sus variantes, salvo `.env.example`;
- claves, como `id_ed25519`, `*.pem` o `*.key`;
- credenciales, como `credentials.json`, `secrets.yml`, `.npmrc` o `.netrc`;
- `.claude/` y `.mcp.json`, porque pueden ejecutar comandos.

La tarea pasa a «Bloqueado» con la lista de ficheros, sin su contenido y sin la respuesta del agente. Siempre está activo. Se guía por los nombres: no detecta una clave escrita dentro de otro archivo.

Borrar el fichero en un commit nuevo no basta, porque seguiría en el historial. Rehaz los commits de la rama en el worktree antes de reintentar la tarea. Si el cambio era legítimo, publícalo tú.

### Riesgo de `SUPERVISOR_SKIP_PERMISSIONS=true`

El agente podrá ejecutar cualquier comando como tu usuario, sin que nadie lo revise. Un error, o unas instrucciones maliciosas en una dependencia, una web o el texto de una tarea, bastan para:

- borrar o modificar archivos fuera del worktree;
- leer las claves de ese usuario, incluidas la de Ashlar y la de `gh`, y enviarlas por la red;
- subir a `main` o fusionar un PR con esas credenciales;
- alcanzar otros equipos de tu red.

Actívalo solo en una VM dedicada, sin datos ni claves que no puedas perder, con copia de seguridad y con la red limitada desde fuera de la VM.

### Credenciales de GitHub

El supervisor usa la sesión de `gh` de la VM. Al agente le retira las variables con tokens y le oculta la configuración de `gh`, los ayudantes de credenciales de git y SSH. Eso evita descuidos, pero el agente usa el mismo usuario de Linux y puede leer los archivos si se lo propone. Por el mismo motivo, el agente no puede descargar dependencias privadas por git.

Un token clásico con permiso `repo` alcanza **todos** los repositorios de tu cuenta y permite fusionar. Para reducir el daño posible:

- Protege `main` en GitHub con una regla que exija PR, sin excepciones para administradores. Impide subir directamente, pero no fusionar un PR con el token.
- Usa un token fine-grained limitado a los repositorios necesarios, con escritura en Contents y Pull requests. Si el agente debe cambiar `.github/workflows`, necesita también Workflows.

## Limpieza nocturna

Borra los worktrees y las ramas `agent/` locales cuya rama remota ya no existe, y lo comunica a Ashlar. También borra las de PR cerrados sin fusionar, si se eliminó su rama remota. Conserva y registra:

- las ramas que nunca se subieron, como las de tareas fallidas;
- las que tienen commits sin subir o cambios sin commit;
- las que Ashlar marca como `report_only`;
- las ramas con un worktree que no es de este supervisor.

Nunca borra ramas remotas. Activa **Automatically delete head branches** en GitHub para que desaparezcan al fusionar. Con la VM apagada a esa hora, la limpieza se hace al arrancar.

Para descartar el trabajo de una tarea fallida, bórralo a mano. Se pierde lo que no se haya subido:

```bash
git worktree remove --force ~/.local/state/ashlar-supervisor/claude-code/worktrees/WEB-12
git branch -D agent/WEB-12-titulo
```

## Comprobar la CLI

Hazlo en la VM antes de activar el servicio y después de actualizar la CLI. Usa un repositorio de prueba:

```bash
echo 'Crea hola.txt y haz commit' | claude -p --permission-mode acceptEdits \
  --allowedTools 'Bash(git add *)' 'Bash(git commit *)' | cat
agy -p 'Crea hola.txt y haz commit' </dev/null | cat
echo 'Crea hola.txt y haz commit' | hermes chat -Q --oneshot --query-file - | cat
git log --stat -1
```

Debe terminar solo, con el commit hecho. Hay [informes](https://github.com/google-antigravity/antigravity-cli/issues/76) de versiones de `agy` que se cuelgan o no muestran nada sin una terminal. Por eso el supervisor se guía por el código de salida y los commits, no por el texto. Con `SUPERVISOR_REPORT=true` tiene en cuenta también los errores que la CLI declara en su JSON.

## Problemas frecuentes

Los eventos van a `journalctl` y la salida de cada agente a `logs/`, en la carpeta de datos.

- **El servicio no arranca y muestra `Invalid configuration`:** corrige el archivo `.env` y reinicia el servicio. systemd no lo reintenta solo.
- **`Cannot reach Ashlar`:** comprueba la dirección y la CA con el `curl` de arriba. Se reintenta con esperas cada vez mayores, hasta 15 minutos.
- **`task_abandoned`:** Ashlar tampoco dejó bloquear la tarea y el supervisor siguió con las demás. El motivo está en el evento y el trabajo, en su worktree. Mueve la tarea a mano.
- **`ASHLAR_API_KEY belongs to…`:** la clave es de otro agente.
- **`task_skipped` con `no_repository`:** falta la ruta en los ajustes del tablero o no existe en la VM.
- **`spawn claude ENOENT`:** la CLI no está en el `PATH` del servicio. Indica `SUPERVISOR_CLI_BIN`.
- **«El agente terminó sin hacer cambios»:** suele faltar un comando en la lista. Míralo en la salida del agente.
