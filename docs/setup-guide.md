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
docker compose ps        # all 5 services should show "(healthy)" (4 + Ollama, from Phase 3)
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
| Ollama | http://localhost:11434 | Runs the embedding model `bge-m3` (Phase 3); on the GPU or CPU, see below |
| Postgres | localhost:5433 | View the data with DBeaver: host `localhost`, port `5433`, database `ecommerce`, user `ecommerce_app`, password = `ECOMMERCE_DB_PASSWORD` from `.env` |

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

**`Groq`** (type: Groq): the AI provider (free tier, no card). Sign up at console.groq.com, then go to **API Keys → Create API Key** (it starts with `gsk_`).

To switch AI off, set `AI_PROVIDER=none` in `.env` and run `docker compose up -d n8n`. If the AI call fails, or with `none`, the workflow uses a standard pre-written note, so orders are never blocked.

**`Slack Bot`** (type: Slack API → Access Token): a bot token (`xoxb-...`), created like this:
1. In your free Slack workspace, create a public channel (e.g. `#store-ops`). Click the channel name, copy the **Channel ID** (starts with `C`) from the bottom of the *About* tab, and put it in `.env` as `SLACK_CHANNEL`. Use the ID, not the name: posting by name returned `channel_not_found` in testing.
2. Go to https://api.slack.com/apps → **Create New App** → *From scratch* → pick your workspace.
3. **OAuth & Permissions** → *Bot Token Scopes* → add `chat:write`.
4. Click **Install to Workspace**, then copy the **Bot User OAuth Token**.
5. In Slack, open the channel and type `/invite @<your app name>`.

No Slack yet? Save a placeholder token. Notifications then fail and the run is logged as `partial`, but orders are still processed.

**`Support webhook secret`**, **`Recommendation webhook secret`** and **`Returns webhook secret`** (type: Header Auth): the shared secrets that Module 2b, Module 5 and Module 3a require on their webhooks.

| Credential | Header name | Value |
|---|---|---|
| Support webhook secret | `X-Support-Secret` | `SUPPORT_WEBHOOK_SECRET` from `.env` |
| Recommendation webhook secret | `X-Recommend-Secret` | `RECOMMEND_WEBHOOK_SECRET` from `.env` |
| Returns webhook secret | `X-Returns-Secret` | `RETURNS_WEBHOOK_SECRET` from `.env` |

Generate each value with `openssl rand -hex 24`. Requests without the right header are refused by n8n (403) before the workflow runs. The secret belongs to the store's **backend** only. Never put it in a web page, and pass only the email of a customer the backend has signed in.

> The credential **names** must match exactly (`Ecommerce DB`, `Mailpit SMTP`, `Groq`, `Slack Bot`). When workflows are imported, n8n links each node to the credential with that name.

## 4. Import and publish the workflows (Phase 2+)
Create the credentials above **first**, then run:
```bash
docker compose exec n8n n8n import:workflow --separate --input=/workflows/sub-workflows
docker compose exec n8n n8n import:workflow --separate --input=/workflows/modules
docker compose exec n8n n8n publish:workflow --id=MAIbciX6PaG4JlFj   # SUB · Shopify Webhook Guard
docker compose exec n8n n8n publish:workflow --id=MSAn7N1X66i3Jk9K   # SUB · Log Automation Event
docker compose exec n8n n8n publish:workflow --id=P6XQfciNsSq2ISqv   # SUB · Notify Slack
docker compose exec n8n n8n publish:workflow --id=subFinishRun0001   # SUB · Finish run (after Notify Slack and Log)
docker compose exec n8n n8n publish:workflow --id=subErrorHandler1   # SUB · Error Handler (crash alerts + the 20-minute sweep)
docker compose exec n8n n8n publish:workflow --id=BXXFRoAGW2ISqNjw   # Module 1 · Order Management
docker compose exec n8n n8n publish:workflow --id=7utvIInyxWOTKjfS   # Module 6a · Inventory Update
docker compose exec n8n n8n publish:workflow --id=8Fo5Dhrh85jF2IyT   # Module 6b · Daily Inventory Report (starts the 09:00 schedule)
docker compose exec n8n n8n publish:workflow --id=m2bSupportFlow01   # Module 2b · AI Customer Support
docker compose exec n8n n8n publish:workflow --id=m5RecommendFlw01   # Module 5 · Product Recommendations
docker compose exec n8n n8n publish:workflow --id=m3aReturnsFlow01   # Module 3a · Return requests
docker compose exec n8n n8n publish:workflow --id=m3bRefundDecide1   # Module 3b · Refund decision (the Approve/Reject page)
docker compose exec n8n n8n publish:workflow --id=m4aCartReceived1   # Module 4a · Cart received
docker compose exec n8n n8n publish:workflow --id=m4bCartRecover01   # Module 4b · Recovery check (starts the 6-hourly reminders; optional)
docker compose exec n8n n8n publish:workflow --id=m7BizReportFlow1   # Module 7 · Business Report (starts the 09:15 / Monday 09:30 schedules)
docker compose restart n8n
```
- Use the CLI rather than the editor's *Import from file*: the CLI keeps each workflow's fixed ID, and that ID is how a parent workflow finds its sub-workflows.
- Sub-workflows must be **published** first: n8n refuses to publish a workflow that calls an unpublished sub-workflow. A published parent runs the published version of each sub-workflow.
- The files in `workflows/` are exports of the workflows as built and tested in n8n: `workflows/sub-workflows/` (shared helpers) and `workflows/modules/` (one file per module). `--separate` only reads the folder it is given, so each folder is imported with its own command. See [workflows/README.md](../workflows/README.md). The scripts inside the Code and Postgres nodes are also kept as separate files in `code-nodes/`.
- Re-running the import overwrites the workflows with the versions in `workflows/`. Publish them again afterwards.
- **SUB · Error Handler** (Phase 5) is imported with the other sub-workflows. Every module's settings already name it as the error workflow, so publish it with the subs. It runs when a module's **automatic** run crashes (not for manual editor runs): one `failed` row in `automation_logs`, the crashed run's Shopify ticket released so Shopify's retry is processed, and a Slack alert. Its 20-minute schedule releases Shopify tickets stuck in `processing`, and logs/alerts only when it released something. Existing databases need `database/migrations/2026-12-10-phase-5-error-handler.sql` first (same command style as the Module 4 migration).

## 5. Send a test order (mock mode)
```bash
python tests/send_webhook.py orders/create tests/sample-payloads/shopify-orders-create.json
```
`tests/send_webhook.py` signs the payload with `SHOPIFY_WEBHOOK_SECRET` from `.env`, exactly as Shopify does. Then check:
- **Mailpit** (http://localhost:8025): the confirmation email for order #1011
- **Slack** (the channel in `SLACK_CHANNEL`): the new-order notification
- **n8n → Executions**: the run, node by node
- **Database:** `SELECT * FROM automation_logs ORDER BY id DESC LIMIT 5;`

The scenarios that were run (duplicates, invalid payload, bad signature, DB failure, retry) and their real outputs are in [tests/test-results.md](../tests/test-results.md).
After testing, reset the business data with the reset command below, so that order #1011 can be sent again as a new order.


### Send a test return request and approve it (Module 3)
On a database created before 10 Dec 2026, first run the migration once:

```bash
docker compose exec -T postgres psql -U db_admin -d ecommerce -v ON_ERROR_STOP=1 -f /database/migrations/2026-12-10-module-3.sql
```

(`/database` is the project's `database/` folder as the Postgres container sees it. This works as written in PowerShell and cmd. In **Git Bash**, put `MSYS_NO_PATHCONV=1 ` in front of the command, otherwise Git Bash rewrites `/database/...` into a Windows path and psql can't find the file. The same applies to every `-f /database/...` command in this guide.)

Optional test orders for Priya (`#T3001`–`#T3004`, marked simulated), so test refunds never touch the seeded orders. The `tests/` folder is not visible inside the container, so the file is piped in. Bash / Git Bash:

```bash
docker compose exec -T postgres psql -U db_admin -d ecommerce -v ON_ERROR_STOP=1 < tests/module-3/e2e-orders.sql
```

Windows PowerShell (it has no `<` redirect):

```powershell
Get-Content -Raw tests/module-3/e2e-orders.sql | docker compose exec -T postgres psql -U db_admin -d ecommerce -v ON_ERROR_STOP=1
```

Then send a request:

```bash
python tests/module-3/send_return.py send --order T3001 --sku FTW-RS-005 --reason "The sole arrived torn"
```

The reply comes straight back (`eligible_for_review`, `ineligible` or `needs_human_review`). Priya gets an email in Mailpit, and Slack gets the request with **✅ Approve** and **❌ Reject** links (one-time, valid for 7 days). Click one: a page opens in the browser with the customer's words, the amount and a "Simulated" banner. Type your name (and a reason when rejecting) and confirm. An approved refund is simulated (`SIM-…`), checked, saved, emailed and posted to Slack. A second click says "This link is no longer valid." The links point at `http://localhost:5679` (setting `returns.decision_base_url`), so they work only on this computer.

### Send a test abandoned cart and run the reminders (Module 4)
On a database created before 10 Dec 2026, first run the migration once (Git Bash: put `MSYS_NO_PATHCONV=1 ` in front):

```bash
docker compose exec -T postgres psql -U db_admin -d ecommerce -v ON_ERROR_STOP=1 -f /database/migrations/2026-12-10-module-4.sql
```

**4a, a cart is left.** Send a signed Shopify `checkouts/create` webhook:

```bash
python tests/send_webhook.py checkouts/create tests/module-4/payloads/e2e-cart.json
```

The reply is `200 {"status":"saved","simulated":true}`; sending it again says `duplicate`. The cart appears in `abandoned_carts` as `pending`. **No email is sent** at this point. Other test payloads in the same folder: `e2e-completed.json` (already paid → `already_completed`), `e2e-invalid.json` (→ 400). After a test, a payload can only be saved again once its row is deleted.

**4b, the reminders.** Optional test carts (checkout ids `33000091xx`, marked simulated) that are already due or should be closed. Bash / Git Bash:

```bash
docker compose exec -T postgres psql -U db_admin -d ecommerce -v ON_ERROR_STOP=1 < tests/module-4/e2e-carts.sql
```

Windows PowerShell:

```powershell
Get-Content -Raw tests/module-4/e2e-carts.sql | docker compose exec -T postgres psql -U db_admin -d ecommerce -v ON_ERROR_STOP=1
```

Then open **Module 4b · Recovery check** in n8n and click **Execute workflow** on **Run now** (or wait for the 6-hour schedule if 4b is published). Check:
- **Mailpit** (http://localhost:8025): one email per due cart, "You left something in your cart" (reminder 1) or "Your cart is still waiting" (reminder 2), with the items, ₹ prices, total and link from the cart.
- **DBeaver** → `abandoned_carts` (Data tab): `recovery_status` (`contacted`, `recovered`, `exhausted`, `cancelled`), `recovery_attempts`, `next_recovery_at`; → `abandoned_cart_messages`: one row per reminder (`sent` / `failed`, `writer` ai / template).
- **automation_logs**: one `cart-recovery` row per run (`success`, `partial` or `failed`).

A second run right away sends nothing (each reminder is claimed once). The timings live in the `abandoned_cart` row of `settings` (24 h, 24 h, 2 reminders, 3 days, 50 carts per run).

### Send a test recommendation request (Module 5)
On a database created before 9 Dec 2026, first run the migration once:

```bash
docker compose exec -T postgres psql -U db_admin -d ecommerce -v ON_ERROR_STOP=1 -f /database/migrations/2026-12-09-module-5.sql
```

Then send a request:

```bash
python tests/module-5/send_recommend.py "Road running shoes under 3000"
python tests/module-5/send_recommend.py "Running shoes" --email aditya.rao@example.com   # uses purchase history
```

The reply comes straight back (up to 3 products, with prices and stock from the database, marked `simulated`). The request is saved in `recommendation_requests`, and the ending in `automation_logs`. No Slack or email is sent, unless something breaks on our side (then a Slack alert).

### After changing a policy text (rebuild the knowledge base)
The support AI answers from the Qdrant collection `support_kb`. After editing a file in `ai/knowledge-base/`:

```bash
node scripts/build-knowledge-json.js
docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -U db_admin -d ecommerce -f /database/migrations/2026-12-04-module-2.sql
docker compose exec -T -e N8N_RUNNERS_BROKER_PORT=5691 n8n n8n execute --id=m2aKnowledgeBas1
node tests/module-2/retrieval-check.js
```

The third line runs **Module 2a · Build Knowledge Base** (you can also open it in n8n and click *Rebuild knowledge base*). The extra port setting is needed because the running n8n already uses the default internal port; without it the run stops before doing anything. 2a checks Ollama first, rebuilds the collection, and fails (with a Slack alert) if the point count doesn't match.

## Ollama: GPU or CPU (Phase 3)
Ollama turns text into vectors for the support knowledge base, using the model `bge-m3`. It can run on an
NVIDIA graphics card (fast) or on the processor (slower, but works everywhere). One line in `.env` decides:

| `.env` line | Runs on | When to use |
|---|---|---|
| `COMPOSE_PROFILES=ollama-gpu` (default) | NVIDIA GPU | You have an NVIDIA card with a current driver |
| `COMPOSE_PROFILES=ollama-cpu` | Processor | No NVIDIA card, a driver problem, or you don't want the GPU used |

**To switch**
1. `docker compose stop ollama-gpu ollama-cpu`
2. Change the `COMPOSE_PROFILES` line in `.env`
3. `docker compose up -d`

The model is stored in the `ollama_data` volume, which both modes share, so switching never downloads it again.
n8n always reaches Ollama at `http://ollama:11434`, so no workflow changes.

**First time only:** download the model: `docker compose exec ollama-gpu ollama pull bge-m3` (or `ollama-cpu`).
**Check which one is used:** `docker compose exec ollama-gpu ollama ps` shows `100% GPU` or `100% CPU` in the PROCESSOR column
(run it right after a question was embedded; an idle model is unloaded after a few minutes).

If GPU mode fails to start (for example right after an NVIDIA driver update), restart Docker Desktop or the PC;
if it still fails, switch to CPU mode.

## Langfuse tracing (Phase 3)
n8n has OpenTelemetry tracing built in. When it's on, every run is sent straight to Langfuse (EU cloud), with no
workflow changes:
- one **trace** per workflow run (`workflow.execute`), with one span per node (`node.execute`);
- a **generation** for each Groq call, with the model, input/output/total **token counts** and how long it took.

n8n itself does **not send the question and answer text** for normal AI nodes (only for its newer Agents feature).
**Module 2b adds it** (since 11 Dec 2026): after replying, its stage ⑤ sends one extra trace, `2b support answer`, with
the customer's question, the knowledge-base chunks the AI read (a `search_knowledge_base` retriever step, in ranking
order), other tool results, what the customer got, and tags `module-2b` + `answered`/`escalated`. Emails and phone
numbers are masked first; a reply draft blocked by the check is kept as `draft_not_sent`. It uses the n8n credential
**Langfuse OTLP** (Header Auth, `Authorization: Basic <LANGFUSE_OTEL_AUTH>`, id `langfuseOtlp001`) and works whether or
not `N8N_OTEL_ENABLED` is on. Both nodes are set to On Error = Continue, so a Langfuse outage never affects the reply.
To stop sending text, deactivate the node **Send to Langfuse** in 2b. Both traces carry the n8n run number
(`n8n.execution.id` / `n8n_execution_id`), so you can match them up.

**Turn it on**
1. In `.env`: `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` (Langfuse → Project settings → API keys),
   `LANGFUSE_OTEL_AUTH` (base64 of `public:secret`, command in `.env.example`) and `N8N_OTEL_ENABLED=true`.
2. `docker compose up -d n8n`, then refresh the n8n editor.

**Turn it off:** `N8N_OTEL_ENABLED=false`, then `docker compose up -d n8n`.

**Manual editor runs** are only traced with `N8N_OTEL_TRACES_PRODUCTION_ONLY=false`. With the default `true`, only real
runs (webhooks, schedules) are traced.

**Harmless warning:** at startup n8n logs `Failed to connect to OpenTelemetry OTLP endpoint during startup`. Its startup
check calls the base address, which Langfuse doesn't answer (404). Sending traces still works, so don't change anything
because of it.

**Where to look:** Langfuse → **Tracing** (traces list) → newest traces. Open one and click the Groq Chat Model generation to see the tokens. For the words of a support message, filter traces by name `2b support answer` (or tag `module-2b`).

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
`APP_MODE=live`: a real Shopify development store sends the webhooks through a demo-only tunnel. Setup and runbook: [shopify-live-setup.md](shopify-live-setup.md).

## Deploying to a server

The project runs the same way on one Linux server with Docker Compose. The changes are about reaching it safely from
the internet (Shopify must be able to call the webhooks) and keeping its data. Variable names below were checked
against the n8n docs for n8n 2.x.

1. **Copy the project and create `.env` on the server only.** Fill every value with new, long random secrets
   (`N8N_ENCRYPTION_KEY`, database passwords, `SHOPIFY_WEBHOOK_SECRET`, the three form secrets). Never copy your
   laptop's `.env`, never commit it, and keep `N8N_ENCRYPTION_KEY` safe: if it changes, saved credentials can't be read.
2. **Put HTTPS in front of n8n.** Run a reverse proxy (Caddy, which gets certificates automatically, or nginx with
   Let's Encrypt) on ports 80/443, pointing to n8n's port 5678. The proxy must pass the `X-Forwarded-For`,
   `X-Forwarded-Host` and `X-Forwarded-Proto` headers. Point a DNS name (for example `n8n.example.com`) at the server.
3. **Tell n8n its public address** in the `n8n` service's environment:
   - `N8N_HOST=n8n.example.com` (the host name only)
   - `N8N_PROTOCOL=https`
   - `N8N_WEBHOOK_URL=https://n8n.example.com/` (the public URL that n8n shows and registers for webhooks; it replaces
     `WEBHOOK_URL`, deprecated since n8n 2.35.0; `docker-compose.yml` already uses the new name with the local address)
   - `N8N_EDITOR_BASE_URL=https://n8n.example.com/`
   - `N8N_PROXY_HOPS=1` (one proxy in front; lets n8n trust the forwarded headers)
4. **Keep the other services private.** Postgres, Qdrant, Ollama and Mailpit must not be reachable from the internet:
   keep their ports bound to `127.0.0.1` as in `docker-compose.yml` (or remove the `ports:` lines), and allow only
   80/443 (and SSH) in the server firewall. Protect the n8n editor with its own login and a strong owner password.
5. **Use real email and Slack.** Replace Mailpit with a real SMTP provider in the n8n "SMTP" credential, and point the
   Slack credential at the real workspace.
6. **Back up the data volumes** regularly: `postgres_data` (business data and n8n's own database), `n8n_data`
   (encryption key file and settings) and `qdrant_data` (the knowledge base, which can also be rebuilt with Module 2a).
   For Postgres, a nightly `docker compose exec postgres pg_dumpall -U db_admin > backup.sql`, copied off the server,
   is the simplest. Test a restore once.
7. **Import and publish the workflows** as in step 4 above, then send one signed test webhook to the public URL.
8. **Going live with Shopify (`APP_MODE=live`).** Use a Shopify **development store** first: create the webhooks
   (`orders/create`, `checkouts/create`, `inventory_levels/update`) pointing to `https://n8n.example.com/webhook/shopify/...`,
   put the store's webhook signing secret in `SHOPIFY_WEBHOOK_SECRET`, and switch `APP_MODE=live`. Module 3b refuses
   live refunds (501) until a person-approved Shopify refund step is built.

Not covered yet: an alarm when n8n itself is down (a Prometheus + Grafana setup is planned). Docker restarts a stopped
container (`restart: unless-stopped`), and Shopify retries webhooks it could not deliver.
