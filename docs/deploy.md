# Despliegue

Pensado para una VM con Docker Engine y Docker Compose. Límites de memoria: base de datos 768 MB, API 512 MB y worker 384 MB.

## Primera instalación

```bash
git clone <repositorio> /opt/ashlar && cd /opt/ashlar
cp .env.example .env && chmod 600 .env
openssl rand -hex 32   # APP_SECRET
openssl rand -hex 24   # POSTGRES_PASSWORD
nano .env
deploy/deploy.sh
```

| Variable         | Valor                                                                   |
| ---------------- | ----------------------------------------------------------------------- |
| `PUBLIC_URL`     | La dirección del navegador, por ejemplo `https://ashlar.midominio.com`  |
| `ADMIN_PASSWORD` | 12 caracteres o más. Solo se usa en el primer arranque: bórrala después |
| `AGENT_BIND_IP`  | `127.0.0.1`, con [TLS delante](#tls-para-el-puerto-de-agentes)          |
| `SHARED_NETWORK` | Red Docker de n8n (`docker network ls`)                                 |
| `N8N_URL`        | Dirección de n8n desde Ashlar, por ejemplo `http://n8n:5678`            |

Guarda `APP_SECRET` fuera de la VM, por ejemplo en Infisical. Sin él no se pueden descifrar los secretos de los webhooks de una copia restaurada.

## Red

| Puerto                 | Escucha en                    | Quién lo usa               |
| ---------------------- | ----------------------------- | -------------------------- |
| Web (3000)             | `127.0.0.1`                   | Proxy y Cloudflare Tunnel  |
| Agentes (3001), HTTP   | `AGENT_BIND_IP` (`127.0.0.1`) | Proxy con TLS              |
| Agentes (8443), HTTPS  | IP privada, en el proxy       | VM de agentes, con API key |
| Agentes por red Docker | `http://ashlar-api:3001`      | n8n                        |

- Limita el 8443 a la VM de agentes en el cortafuegos de Proxmox.
- Docker abre sus puertos sin pasar por `ufw`: si `AGENT_BIND_IP` es una IP privada, el 3001 queda accesible **sin cifrar** desde la red.
- **Proxy instalado en la VM:** apunta a `127.0.0.1:3000`.
- **Proxy o cloudflared en Docker:** no alcanzan el `127.0.0.1` de la VM. Conéctalos a `SHARED_NETWORK` y apunta a `ashlar-api:3000`.
- Los demás contenedores de esa red también alcanzan el puerto web. Lo protege el login.

Ejemplo para Caddy instalado en la VM:

```
http://ashlar.midominio.com {
  bind 127.0.0.1
  reverse_proxy 127.0.0.1:3000
}
```

`TRUST_PROXY` indica qué proxies pueden informar de la IP real del visitante. El valor de ejemplo cubre el propio equipo y las redes habituales de Docker.

### TLS para el puerto de agentes

Ashlar sirve ese puerto en HTTP y la API key viaja en cada petición. Pon delante un proxy con TLS: el supervisor solo acepta `https://`. En el ejemplo, Caddy está instalado en la VM de Ashlar, `10.0.0.5` es su IP privada y `api.homelab.internal` el nombre que usarán los agentes.

1. **Cierra el acceso sin cifrar.** Pon `AGENT_BIND_IP=127.0.0.1` en `.env` y ejecuta `deploy/deploy.sh`. Los agentes que ya estuvieran conectados pierden el acceso hasta el último paso.

2. **Haz que el nombre apunte a la VM.** Crea el registro en tu DNS interno o añade `10.0.0.5 api.homelab.internal` a `/etc/hosts` en la VM de agentes.

3. **Elige el certificado** y añade el bloque a `/etc/caddy/Caddyfile`.

   Con la CA que Caddy crea por su cuenta (renueva los certificados del servidor solo):

   ```
   https://api.homelab.internal:8443 {
     bind 10.0.0.5
     tls internal
     reverse_proxy 127.0.0.1:3001
   }
   ```

   Con una CA que ya tengas, emite un certificado de servidor con `api.homelab.internal` como nombre alternativo (SAN) y sustituye `tls internal` por:

   ```
   tls /etc/caddy/ashlar.crt /etc/caddy/ashlar.key
   ```

   Si hay una CA intermedia, `ashlar.crt` contiene el certificado del servidor seguido del intermedio. La clave debe poder leerla solo el usuario `caddy` (`chown caddy:caddy` y `chmod 600`) y nunca va en el repositorio. Caddy no renueva este certificado: hazlo tú antes de que caduque.

4. **Aplica la configuración:** `sudo systemctl reload caddy`.

5. **Copia el certificado raíz de la CA a la VM de agentes.** Solo el certificado, nunca su clave (`root.key`). Con `tls internal` y Caddy instalado con el paquete de Debian o Ubuntu:

   ```bash
   sudo install -m644 /var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt /tmp/ashlar-ca.crt
   scp /tmp/ashlar-ca.crt VM_AGENTES:/tmp/
   ```

   Con tu propia CA, copia su certificado raíz en formato PEM con ese mismo nombre. Después, en la VM de agentes:

   ```bash
   sudo install -Dm644 /tmp/ashlar-ca.crt /etc/ashlar/ca.crt
   ```

6. **Comprueba desde la VM de agentes:**

   ```bash
   curl -i --cacert /etc/ashlar/ca.crt https://api.homelab.internal:8443/api/v1/me   # 401: TLS funciona
   curl -m 5 http://10.0.0.5:3001/api/v1/me   # Debe fallar: ya no hay acceso sin cifrar
   ```

7. **Configura los agentes** con la dirección nueva y la CA: [clientes MCP y REST](agents.md#certificado-de-una-ca-propia) y [supervisor](../packages/supervisor/README.md#ca-propia). Si sus API keys han viajado por `http://`, cámbialas por otras nuevas.

n8n no cambia: sigue en `http://ashlar-api:3001` por la red Docker, que no pasa por el proxy ni por `AGENT_BIND_IP`. Deja `INTERNAL_API_URL` con esa dirección.

- **Proxy en Docker:** conéctalo a `SHARED_NETWORK`, apunta a `ashlar-api:3001` y publica su puerto 8443 en la IP privada. `AGENT_BIND_IP` sigue siendo `127.0.0.1`.
- **Proxy en otra máquina:** `AGENT_BIND_IP` debe ser la IP privada, y el tramo entre el proxy y Ashlar va sin cifrar. Limita el 3001 a la IP del proxy en el cortafuegos.
- **Copias:** `deploy/backup.sh` no incluye la CA de Caddy. Si se pierde `/var/lib/caddy`, Caddy crea otra y hay que repetir los pasos 5 a 7.

## Actualizar

```bash
deploy/backup.sh && git pull && deploy/deploy.sh
```

Las migraciones se aplican solas antes de arrancar la API.

### Con un solo comando

Desde un clon del repositorio en tu equipo:

```bash
bash deploy/update.sh server       # Por SSH: copia, git pull y deploy.sh
bash deploy/update.sh supervisor   # En la máquina del supervisor: git pull, compila, instala y reinicia
bash deploy/update.sh all          # Primero el servidor y después el supervisor
```

`supervisor` y `all` se lanzan en la máquina donde corre el supervisor, con el mismo usuario, desde un clon en `main` y con Node 24 o posterior.

El destino se configura fuera del repositorio, en `~/.config/ashlar/deploy.conf`:

```bash
ASHLAR_SSH=ashlar             # Destino de ssh: usuario@equipo o un alias de ~/.ssh/config
ASHLAR_DIR=/opt/ashlar        # Ruta absoluta del repositorio en el servidor
ASHLAR_AGENT=claude-code      # Instancia del supervisor: ashlar-supervisor@claude-code
```

`server` solo necesita las dos primeras y `supervisor`, solo la última. El usuario de SSH debe poder usar Docker y `git pull` sin que se le pida una contraseña.

- Se detiene en el primer error y muestra el paso: `FAILED at step: server: backup`. Sin copia no se actualiza nada.
- El servidor termina bien solo si todos los servicios quedan sanos; el supervisor, si aparece `"event":"connected"` en unos 60 segundos.
- Si el supervisor tiene una tarea a medias, no se reinicia. Con `all`, el servidor ya queda actualizado: repite solo `bash deploy/update.sh supervisor` cuando termine.
- No vuelve a la versión anterior si algo falla.

## Copias de seguridad

`deploy/backup.sh [carpeta]` crea un archivo verificado y borra los de más de 14 días (`BACKUP_KEEP_DAYS`). Con cron:

```
30 4 * * * BACKUP_DIR=/opt/ashlar/backups /opt/ashlar/deploy/backup.sh >> /var/log/ashlar-backup.log 2>&1
```

Copia esa carpeta fuera de la VM: si se pierde el disco, se pierden también las copias.

Restaurar sustituye **todos** los datos actuales:

```bash
deploy/restore.sh backups/ashlar-AAAAMMDD-HHMMSS.dump
```

La copia se restaura y se migra en una base temporal, con la API en marcha. Solo si termina bien sustituye a la actual, con una parada breve; si falla, los datos actuales no cambian. Mientras tanto hace falta espacio en disco para las dos bases, y lo que se escriba durante la restauración se pierde con el cambio.

## Problemas frecuentes

- **`Origin not allowed: check PUBLIC_URL`:** `PUBLIC_URL` no coincide con la dirección del navegador.
- **Contraseña olvidada:** `docker compose -f deploy/compose.yml --env-file .env exec api node dist/reset-password.js`.
- **Un webhook no sale:** mira el registro de entregas. `Host not in WEBHOOK_ALLOWED_HOSTS` se corrige en `.env` y repitiendo `deploy/deploy.sh`.
- **Registros:** `docker compose -f deploy/compose.yml --env-file .env logs -f api worker`.
- **Datos de ejemplo** (solo si no hay tableros): `docker compose -f deploy/compose.yml --env-file .env exec api node dist/seed.js`.
