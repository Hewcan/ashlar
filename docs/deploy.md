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
| `AGENT_BIND_IP`  | IP privada fija de la VM. `deploy.sh` rechaza `0.0.0.0`                 |
| `SHARED_NETWORK` | Red Docker de n8n (`docker network ls`)                                 |
| `N8N_URL`        | Dirección de n8n desde Ashlar, por ejemplo `http://n8n:5678`            |

Guarda `APP_SECRET` fuera de la VM, por ejemplo en Infisical. Sin él no se pueden descifrar los secretos de los webhooks de una copia restaurada.

## Red

| Puerto                 | Escucha en               | Quién lo usa               |
| ---------------------- | ------------------------ | -------------------------- |
| Web (3000)             | `127.0.0.1`              | Proxy y Cloudflare Tunnel  |
| Agentes (3001)         | `AGENT_BIND_IP`          | VM de agentes, con API key |
| Agentes por red Docker | `http://ashlar-api:3001` | n8n                        |

- Docker abre sus puertos sin pasar por `ufw`. Limita el puerto de agentes en el cortafuegos de Proxmox.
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

## Actualizar

```bash
deploy/backup.sh && git pull && deploy/deploy.sh
```

Las migraciones se aplican solas antes de arrancar la API.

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

## Problemas frecuentes

- **`Origin not allowed: check PUBLIC_URL`:** `PUBLIC_URL` no coincide con la dirección del navegador.
- **Contraseña olvidada:** `docker compose -f deploy/compose.yml --env-file .env exec api node dist/reset-password.js`.
- **Un webhook no sale:** mira el registro de entregas. `Host not in WEBHOOK_ALLOWED_HOSTS` se corrige en `.env` y repitiendo `deploy/deploy.sh`.
- **Registros:** `docker compose -f deploy/compose.yml --env-file .env logs -f api worker`.
- **Datos de ejemplo** (solo si no hay tableros): `docker compose -f deploy/compose.yml --env-file .env exec api node dist/seed.js`.
