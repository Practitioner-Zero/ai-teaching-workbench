# AI Teaching Workbench

[简体中文](README.md) | **English**

A mobile-first workspace for teachers employed by tutoring institutions: schedule lessons, confirm teaching records, track teaching hours and estimated compensation, and use an AI assistant for the same workflows.

Manual controls and the AI assistant are both primary interfaces. The assistant prepares proposed changes for user confirmation; the backend applies deterministic rules for hours, money and permissions.

> This project is under active development and available for trials. An Android project and component tests are included; this does not imply validation on every device, deployment or model combination.

Start with [local development](#local-development), or jump to [model setup](#model-deployment-and-integration), [Agent queues and tracing](#agent-queues-and-tracing), or [Android trials](#android-and-external-trials).

## Features

- **Scheduling:** students, subjects, saved groups, one-off and recurring lessons, individual and group classes, conflict checks, rescheduling and cancellation.
- **Teaching records:** confirm actual duration, attendance and exceptions, including batch confirmation.
- **Compensation:** daily, weekly and monthly records; configurable base salary, included teaching hours, individual rates and group-size rate tiers.
- **AI interaction:** streaming responses, new and historical conversations, in-place prompt editing with conversation/memory rewind and regeneration, clarification forms, proposed changes and execution feedback.
- **Mobile interface:** frosted-glass visual system (semi-transparent photographic ambience, lightweight 3D glass models and three switchable themes), scheduling calendar, date pickers and bottom sheets.
- **Agent harness:** domain routing, LangGraph role-based handoffs and tool execution, shared call budgets, cancellation, durable checkpoints, memory and context management.
- **Teaching knowledge base & multimodal retrieval:** integrated into the mobile Settings view for managing agreements and institutional handouts; supports direct upload of **PDF / Word / Excel / screenshots**, table-header-preserving chunking, local **Qwen2.5-VL-3B multimodal understanding + RapidOCR** dual-engine parsing, one-click index sync and live recall testing; optional Ollama embeddings, Milvus, LlamaIndex BM25, RRF fusion and local reranking.

Compensation estimates support personal reconciliation and are not official payslips. The current scope is an individual employed teacher’s workspace, rather than an institution management suite, parent portal or general document knowledge base.

For example, ask the assistant to schedule a lesson for a student missing from the directory. The teacher can select an existing student or request and approve a new entry. Once the backend saves the student ID, the assistant resumes the original scheduling request. A separate confirmation adds the lesson to the calendar.

## Architecture

```text
React mobile UI / Capacitor Android
  ├─ Business requests  → Spring Boot → MyBatis-Plus → PostgreSQL
  └─ Assistant requests → NestJS + Fastify
                           ├─ Direct mode → LangGraph → Models and business API
                           └─ Queue mode  → BullMQ / Redis → Worker → LangGraph
```

LangGraph orchestrates agent execution. LlamaIndex currently provides BM25 lexical retrieval; a TypeScript adapter still accesses Milvus for vector retrieval. Python helper services use FastAPI.

Spring Boot handles authentication, workspace permissions, lessons, compensation and confirmed writes. PostgreSQL stores approvals, run state and checkpoints. The agent identifies replays by `requestId`, and key business writes use idempotency keys, transactions and database uniqueness constraints. Redis optionally coordinates rate limits, session concurrency and cancellation across instances. Production throughput and capacity still require load testing.

| Component | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript, Vite 6, TanStack Query, AI SDK, Radix UI |
| Android | Capacitor 7 |
| Business backend | Java 21, Spring Boot 4, MyBatis-Plus, Flyway, PostgreSQL |
| Agent runtime | Node.js 20, NestJS 11, Fastify, LangGraph, LangChain |
| Optional queue and tracing | Redis, BullMQ, OpenTelemetry OTLP |
| Optional retrieval | Ollama, Milvus, LlamaIndex BM25, FastAPI, local reranker |
| Local document & multimodal parser | FastAPI (`doc-parser/`), PyMuPDF, python-docx, openpyxl, Ollama `qwen2.5vl:3b`, RapidOCR |

## Repository layout

```text
frontend/                 UI, interactions and Android project
backend/                  Authentication, scheduling, records, compensation and business data
agent-runtime/
  src/agent/              HTTP endpoints and clarification forms
  src/context/            Sessions and context
  src/domain/             Domain boundaries and user-facing messages
  src/infrastructure/     Business client, persistence, Redis and logging
  src/models/             Model adapters and invocation controls
  src/orchestration/      Agent graphs, role coordination and tools
  src/retrieval/          Rule retrieval, reranking and evaluations
  scripts/llama_retrieval/ Python BM25 service and tests
doc-parser/               Local document parser (PDF/Word/Excel) & Qwen2.5-VL + RapidOCR vision service
reranker/                 Local reranking service
shared/                   Shared contracts
design/                   Editable designs and assets
docs/                     Product, architecture and user documentation
```

## Local development

Examples use **Windows PowerShell**. Relative paths start at the repository root; run persistent services in separate terminals. Install Node.js 20, pnpm 10 and JDK 21, and provision a PostgreSQL database. The backend includes Maven Wrapper.

### 1. Install JavaScript dependencies

```powershell
pnpm --dir frontend install --frozen-lockfile
pnpm --dir agent-runtime install --frozen-lockfile
```

### 2. Database and business backend

Start PostgreSQL and create a dedicated project database first. `DB_URL` identifies the database connection; `SERVER_PORT` is the backend HTTP port. Set these variables in the terminal that starts the backend:

```powershell
$env:JAVA_HOME = "C:/path/to/jdk-21"
$env:Path = "$env:JAVA_HOME/bin;$env:Path"
$env:DB_URL = "jdbc:postgresql://127.0.0.1:5434/teaching_workbench"
$env:DB_USERNAME = "your_database_user"
$env:DB_PASSWORD = "your_database_password"
$env:SERVER_PORT = "18080"
# Generate once and put the SAME value in the agent .env. Keep it private.
$tokenBytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($tokenBytes)
$env:TEACHING_AGENT_SERVICE_TOKEN = -join ($tokenBytes | ForEach-Object { "{0:x2}" -f $_ })
cd backend
.\mvnw.cmd spring-boot:run
```

Flyway migrates the target database at startup. Back up existing databases and verify the connection before upgrading. V13 adds the nullable `agent_command_candidate.executed_entity_id` column so scheduling can resume with the newly created student. Store the service token securely and load the same value into both services on subsequent starts.

On the original development machine, `.\start-db.ps1` and `.\start-backend.ps1` provide shortcuts from the repository root. They contain machine-specific database, JDK and local configuration paths. Adjust these paths on other machines; the scripts do not install or initialize PostgreSQL.

### 3. Agent runtime

Copy `agent-runtime/.env.example` to `agent-runtime/.env`, then configure:

- `TEACHING_BACKEND_BASE_URL=http://127.0.0.1:18080`
- `TEACHING_AGENT_SERVICE_TOKEN`: the same value used by the backend.
- `DEEPSEEK_BASE_URL`, `DEEPSEEK_MODEL`, `DEEPSEEK_API_KEY`: your model service endpoint, model name and API key. These are the current configuration variable names.

```powershell
pnpm --dir agent-runtime dev
```

The default port is `18081`. Core business workflows do not require vector retrieval. Enable Redis and retrieval components as needed; unavailable configured dependencies return explicit failures. Git ignores `.env`.

### 4. Frontend

```powershell
pnpm --dir frontend dev
```

Open <http://localhost:5173>. The development proxy forwards business requests to `18080` and AI requests to `18081`. If service ports change, update `frontend/vite.config.ts` too. LAN access from a phone requires network connectivity to the computer and a firewall rule allowing the frontend port.

On first use, register an account, create a workspace and enter students, subjects and compensation rules. Manual workflows are available once Spring Boot and PostgreSQL are ready. The assistant also needs the Agent runtime and a configured chat model. The Agent's `/health` endpoint checks process availability and `/ready` reports the state of configured Redis and queue dependencies.

## Agent queues and tracing

Use the Agent startup above for single-process development. For queued execution, start Redis, set the following values in `agent-runtime/.env`, then run the Gateway and Worker in separate terminals.

```dotenv
REDIS_URL=redis://127.0.0.1:16379
AGENT_QUEUE_ENABLED=true
```

```powershell
pnpm --dir agent-runtime start
pnpm --dir agent-runtime start:worker
```

Both processes use the same Redis instance, business API URL and service token. Queue jobs carry task identifiers, Workers call the business API with short-lived grants, and PostgreSQL stores recoverable run results. Start Redis, Milvus or the Collector as needed from the [acceptance Compose file](infra/acceptance/compose.yaml), for example with `docker compose -f infra/acceptance/compose.yaml up -d redis`.

To enable tracing, set `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://127.0.0.1:4318/v1/traces` in the Gateway and Worker environments and give each process its own `OTEL_SERVICE_NAME`. See the [local Collector configuration](infra/acceptance/otel-collector.yaml).

## Model deployment and integration

Run the following commands from the repository root. Manual scheduling does not require a local model. The AI assistant requires a chat model; semantic retrieval and reranking require the additional models below.

| Purpose | Current integration | Location |
| --- | --- | --- |
| Interpret requests, generate replies and call tools | Remote OpenAI-compatible API; DeepSeek example | Model provider; configure its API URL and key locally |
| Embed teacher rules and queries | Ollama + BGE-M3, 1024 dimensions | Local Ollama service |
| Reorder retrieved rules | BAAI/bge-reranker-v2-m3 | Local Python / FastAPI service, currently CPU inference |
| Understand charts, diagrams, scans and screenshots | Ollama `qwen2.5vl:3b` (multimodal VLM) + RapidOCR (fast text OCR) | Local Ollama (`11434`) + `doc-parser` FastAPI (`18083`) |

Milvus is a vector database. LlamaIndex BM25 is a lexical retrieval component. Neither requires model weights. BGE-M3 cannot replace the chat model.

### 1. Connect a chat model

Copy [agent-runtime/.env.example](agent-runtime/.env.example) to agent-runtime/.env and configure:

~~~dotenv
DEEPSEEK_BASE_URL=https://api.deepseek.com/
DEEPSEEK_MODEL=deepseek-v4-flash
DEEPSEEK_API_KEY=replace_with_your_own_api_key
~~~

Use a model name actually offered by your provider. The code uses LangChain ChatOpenAI; configuration variables currently retain the DEEPSEEK prefix. Check all three values when switching providers. BASE_URL is the API base address, which may include /v1 for some providers; it is not a chat website or a full /chat/completions endpoint.

The model must support tool calling and structured output. The domain guard also sends thinking.type=disabled, so an OpenAI-compatible label alone does not establish compatibility. Verify the chosen provider first. Limited retries are implemented; automatic failover between providers is not.

Restart the agent after changes. In the app, ask for this week's lessons, then request a lesson without specifying a student or time and check the clarification form. A successful service health check does not verify model credentials, quota or tool calling.

### 2. Deploy the Ollama embedding model

Install [Ollama](https://ollama.com/download). Reuse an existing Ollama server rather than starting a second instance on the same port. To start it manually:

~~~powershell
# Use your actual directory; keep the existing location if models are already installed.
$env:OLLAMA_MODELS = 'D:/Ollama/models'
$env:OLLAMA_HOST = '127.0.0.1:11434'
ollama serve
~~~

In another terminal, inspect installed models and download only if missing:

~~~powershell
ollama list
ollama pull bge-m3
ollama show bge-m3:latest
~~~

If Ollama is not on PATH, use the actual full path to ollama.exe. Environment variables affect only the current terminal and child processes, not an already running server.

For new installations, use the official bge-m3:latest tag above. The original development configuration uses a custom bge-m3-cpu:latest tag, which is not assumed to be publicly downloadable. A cpu suffix does not establish the inference device. Configure the exact complete name returned by ollama list.

Verify the service with a real embedding request:

~~~powershell
$body = @{
  model = 'bge-m3:latest'
  input = @('How should a missed lesson be made up?')
  truncate = $false
} | ConvertTo-Json -Depth 3
$result = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/embed' -Method Post -ContentType 'application/json; charset=utf-8' -Body ([System.Text.Encoding]::UTF8.GetBytes($body))
$result.model
$result.embeddings[0].Count
~~~

Expect the matching model name and 1024 dimensions. The agent validates the model name, dimensions and vector values. Changing embedding models requires a corresponding index rebuild; do not mix old and new vectors.

### 3. Download and start the local reranker

Prepare a Python environment; this example uses Python 3.11. Skip environment creation if a working project .venv already exists. Initial dependency installation and weight downloads require internet access:

~~~powershell
py -3.11 -m venv .venv
./.venv/Scripts/python.exe -m pip install -r reranker/requirements.txt
./.venv/Scripts/python.exe -m pip install -r agent-runtime/scripts/llama_retrieval/requirements.txt

# Keep weights outside the repository and use the same path on subsequent starts.
$env:RERANK_MODEL_PATH = 'D:/AI-models/bge-reranker-v2-m3'
./.venv/Scripts/python.exe reranker/download_model.py
./start-reranker.ps1
~~~

The download script fetches BAAI/bge-reranker-v2-m3 from Hugging Face at revision 953dc6f6f85a1b2dbfca4c34a2796e7dde08d41e. The requirements currently select CPU PyTorch. After downloading, the startup script loads local weights in offline mode and will not download missing files. Set the same RERANK_MODEL_PATH again when using a new terminal.

Check model readiness and try a ranking request:

~~~powershell
Invoke-RestMethod 'http://127.0.0.1:18082/health'
$body = @{
  model = 'BAAI/bge-reranker-v2-m3'
  query = 'How do I make up a missed lesson?'
  documents = @('Book a makeup lesson after an absence.', 'Group lesson rates depend on attendance.')
  top_n = 2
} | ConvertTo-Json -Depth 3
Invoke-RestMethod -Uri 'http://127.0.0.1:18082/rerank' -Method Post -ContentType 'application/json; charset=utf-8' -Body ([System.Text.Encoding]::UTF8.GetBytes($body))
~~~

Health should report ready=true and model/revision details. Ranking results contain the original candidate index and relevance_score. The current API requires top_n to equal the candidate count, with at most 20 candidates. Scores are ranking signals, not answer-correctness probabilities. The service currently accepts only loopback clients and cannot be used directly as a remote or inter-container service.

### 4. Resources and networking

Initial setup requires access to the model API, Ollama model registry, Hugging Face and Python / PyTorch package sources. Distinguish download connectivity issues from service startup failures. Chat calls still require the remote API; local embedding and reranking can run offline once dependencies and weights are available. Allow disk space for weights and dependencies, and measure CPU latency on the target machine instead of repeatedly increasing timeouts.

The examples use 127.0.0.1. In a container or on another host, that address refers to the agent's own environment; remote deployment requires separate networking and access-control configuration. The APK contains none of these models or services.

## Optional retrieval and reranking

Retrieval currently operates on confirmed teacher rules within a workspace. A complete file upload, parsing and document indexing product workflow is not provided yet.

Hybrid retrieval requires a working Ollama embedding model, Milvus and the Python BM25 service. Reranking additionally requires locally available reranker weights. Python dependencies are listed in `agent-runtime/scripts/llama_retrieval/requirements.txt` and `reranker/requirements.txt`; use an isolated project `.venv`.

For local acceptance, use the `milvus` service in the [acceptance Compose file](infra/acceptance/compose.yaml). For a separate deployment, pin a version and configure persistence and access controls. The agent uses the Milvus REST API on port `19530`. Keep this port accessible only on the host or a private network. [Milvus Standalone guide](https://milvus.io/docs/install_standalone-docker-compose.md)

BM25 requires no model weights and searches teacher-rule candidates supplied by its caller. After installing the Python dependencies above, start it from the repository root:

```powershell
.\.venv\Scripts\python.exe -m uvicorn llama_retrieval.app:app --app-dir agent-runtime/scripts --host 127.0.0.1 --port 18083 --workers 1
```

Example agent `.env` settings (the embedding model must exist and its dimensions must match):

```dotenv
EMBEDDING_PROVIDER=ollama
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_EMBEDDING_MODEL=bge-m3:latest
OLLAMA_EMBEDDING_DIMENSIONS=1024
OLLAMA_EMBEDDING_TIMEOUT_MS=120000
KNOWLEDGE_RETRIEVAL_PROVIDER=milvus
MILVUS_BASE_URL=http://127.0.0.1:19530
MILVUS_TIMEOUT_MS=8000
KNOWLEDGE_MIN_SCORE=0.35
LLAMA_RETRIEVAL_URL=http://127.0.0.1:18083/retrieve
LLAMA_RETRIEVAL_TIMEOUT_MS=5000
RERANK_URL=http://127.0.0.1:18082/rerank
RERANK_MODEL=BAAI/bge-reranker-v2-m3
RERANK_TIMEOUT_MS=20000
```

`start-reranker.ps1` uses the project virtual environment and previously downloaded local weights; it does not download a model automatically. Evaluate thresholds on representative questions. Example settings do not guarantee production retrieval quality.

Once Ollama, Milvus, BM25 and the reranker are ready, start or restart the agent to load its configuration. Check BM25 readiness with:

~~~powershell
Invoke-RestMethod 'http://127.0.0.1:18083/health'
~~~

Expect ready=true and engine=llama-index-bm25. This checks only BM25. For an end-to-end check, save and confirm rules in the app, then ask related questions and inspect retrieval and citations. Initial vector indexing consumes the request budget; a first-load timeout does not necessarily mean a model is missing.

## Model and retrieval troubleshooting

| Symptom | Check first |
| --- | --- |
| Chat model returns 401 / 403 | API key, provider permissions and model access; keep keys out of screenshots |
| Model returns 404 / unsupported parameter | API base URL, model name, tool calling and thinking parameter compatibility |
| Model returns 429 or times out | Quota, rate limits, connectivity and inference latency; retries do not switch providers |
| Ollama port is occupied | An existing desktop server or ollama serve process |
| Missing model or dimension mismatch | Full ollama list tag, OLLAMA_MODELS directory, 1024-dimension setting and old indexes |
| Reranker weights are missing | Download completeness and matching RERANK_MODEL_PATH at download/startup; startup does not download |
| Reranker returns 422 / 503 / 504 | Input contract, service busy/failure, or CPU inference timeout respectively; inspect local logs |
| BM25 works but no semantic matches | BM25 is lexical only; check Ollama, Milvus, vector indexing and rule data scope separately |
| Healthy services but unsupported answers | Confirmed rules, retrieved content and thresholds; health checks do not establish retrieval quality |

## Verification

```powershell
pnpm --dir frontend typecheck
pnpm --dir agent-runtime typecheck
pnpm --dir agent-runtime test
pnpm --dir agent-runtime test:retrieval
pnpm --dir agent-runtime test:context
pnpm --dir agent-runtime test:harness
```

Run `.\mvnw.cmd test` inside `backend/` for backend tests. For the real LlamaIndex cross-language test, install the Python dependencies, set `LLAMA_EVAL_PYTHON` to the absolute path of the virtual environment Python executable, then run `pnpm --dir agent-runtime test:llama-integration`.

To run the Worker restart test with real Redis, start the dedicated acceptance instance, set `$env:REDIS_INTEGRATION_URL = 'redis://127.0.0.1:16379'`, then run `pnpm --dir agent-runtime test:queue-integration`.

Completed checks include cross-language tests with real LlamaIndex BM25, independent Worker restart recovery on Redis, and a scheduling integration test using DeepSeek, BullMQ, Spring Boot and PostgreSQL. The scheduling test covered continuation after student creation, duplicate submissions and separate approval for the lesson. The full Ollama → Milvus → local reranker combination, Android device flows and production capacity still require separate acceptance tests.

## Android and external trials

The frontend includes a Capacitor Android project. After installing Android Studio and its SDK and configuring the local SDK path, run inside `frontend/`:

```powershell
pnpm android:open
# To build a debug APK:
pnpm android:apk:debug
```

A trial build can load an HTTPS application endpoint using the build-time `CAPACITOR_SERVER_URL`. The APK does not include backend, database or model services; these must remain available. Cloudflare temporary tunnels require the host computer to stay online and may change their addresses. Long-term use requires stable HTTPS hosting; set backend `AUTH_COOKIE_SECURE=true` for HTTPS access.

On the original development machine, start the frontend preview, use the root `start-tunnel.ps1` script to obtain a temporary HTTPS endpoint, and run `./build-apk.ps1 -ServerUrl 'https://your-trial-host.example'` with the actual reachable site URL. The script writes a timestamped debug APK to `output/apk/`.

Do not commit databases, cookies, API keys, signing material or real user data. `.gitignore` excludes common local artifacts; Git is not a database backup. See the [user guide in Chinese](docs/user/用户操作手册.md) for product instructions.
