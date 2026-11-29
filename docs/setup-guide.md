# Setup Guide

## Prerequisites
- Docker Desktop (with Docker Compose v2+)
- Git
- About 2 GB of free disk space for the images

## 1. Configure the environment
```bash
cp .env.example .env
```
Replace every `change-me` value with a random string (`openssl rand -hex 32`).
**Never change `N8N_ENCRYPTION_KEY` after first start.** n8n uses it to encrypt saved credentials.

If a port is already in use on your machine, change the `*_HOST_PORT` values.

## 2. Start the stack
```bash
docker compose up -d
docker compose ps        # all 4 services should show "(healthy)"
```

On the **first** start, Postgres automatically:
1. creates the roles `n8n_internal` (n8n's own data) and `ecommerce_app` (business data, SELECT/INSERT/UPDATE only),
2. creates the `n8n` and `ecommerce` databases,
3. applies `database/schema.sql` and loads the mock data via `database/seed.sql`.

| Service | URL | Notes |
|---|---|---|
| n8n | http://localhost:5679 | Workflow editor |
| Mailpit | http://localhost:8025 | Test inbox: every email the system sends lands here |
| Qdrant | http://localhost:6333/dashboard | Vector database (used from Phase 3) |
| Postgres | localhost:5433 | Optional: for a DB client such as DBeaver or pgAdmin |

## 3. First-time n8n setup (in the browser)
1. Open http://localhost:5679 and create the **owner account** (it's local only, so any email is fine).
2. Go to **Credentials → Add credential** and create the following (the names matter, because workflows refer to them):

**`Ecommerce DB`** (type: Postgres)
| Field | Value |
|---|---|
| Host | `postgres` (the Docker service name, not localhost) |
| Database | `ecommerce` |
| User | `ecommerce_app` |
| Password | `ECOMMERCE_DB_PASSWORD` from your `.env` |
| Port | `5432` (the internal port, not 5433) |
| SSL | Disable |

**`Mailpit SMTP`** (type: SMTP)
| Field | Value |
|---|---|
| Host | `mailpit` |
| Port | `1025` |
| SSL/TLS | off |
| User / Password | any value (Mailpit accepts anything) |

Click **Save**. n8n tests the connection, and you should see "Connection tested successfully".

## Everyday commands
| Task | Command |
|---|---|
| Stop (keeps data) | `docker compose down` |
| Start again | `docker compose up -d` |
| View logs | `docker compose logs -f n8n` |
| **Reset business data to the mock seed** (n8n workflows are kept) | `docker compose exec postgres bash /database/load-ecommerce.sh` |
| Open a SQL shell | `docker compose exec postgres psql -U db_admin -d ecommerce` |
| Wipe everything, including n8n workflows | `docker compose down -v` |

> **Git Bash users:** prefix `docker compose exec` commands with `MSYS_NO_PATHCONV=1`, otherwise Git Bash rewrites `/database/...` into a Windows path. PowerShell and CMD are not affected.

## Mock mode vs live mode
`APP_MODE=mock` (the default): Shopify data comes from the seeded `ecommerce` database, every simulated row is marked `is_simulated = true`, and simulated refunds get the status `simulated`, never `refunded`.
`APP_MODE=live`: a real Shopify development store (set up in a later phase).
