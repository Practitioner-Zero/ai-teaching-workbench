# 课间 KEJIAN · AI 教师工作台

**简体中文** | [English](README.en.md) · **License: Apache-2.0**

面向教培机构受雇教师的**移动优先（Mobile-First）个人教学工作台**：安排课程、确认授课、统计课时与月度底薪/义务课时/超额绩效课酬，并内置名为 **「小序」** 的 AI 教学助手。

人工可视化操作与 AI 助手均为一等入口。涉及业务写入时，**AI 只解析、澄清并生成待确认候选卡片**，经教师确认后由后端确定性业务规则执行；课时归属、义务课时进度与绩效课酬严格由规则与业务数据计算，不算糊涂账。

> 开源协议：本项目采用 **Apache-2.0** 协议开源（见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)）。支持 **Docker Compose 一键部署**、**一键体验 Demo 账号**与**自定义第三方/本地模型 API Key（BYOK）**。

从 [Docker 一键部署](#docker-一键部署推荐) 或 [本地启动](#本地启动) 快速体验，也可查看 [模型部署](#模型部署与接入)、[Agent 队列与追踪](#agent-队列与追踪) 和 [Android 试用](#android-与外部试用)。

## 主要功能

- **日常排课**：学生、科目、常用班组、单次与周期排课、一对一与班课、冲突检查、改课与取消；日历月视图支持点击日期直接查看当日课程。
- **授课记录**：确认实际授课时间、人数及异常情况，支持批量确认与 3 步新手引导。
- **课时与课酬**：按日、周、月查看记录；配置月度底薪、义务课时、一对一费率及班课人数档位，自动核算超额绩效课酬（调薪仅作用于新月份，历史记录不受影响）。
- **AI 助手「小序」**：流式回复、新建/历史/删除会话、原地改写重发与回退重算、缺失信息动态澄清表单（含跨字段校验与确定性快路径）、操作候选确认与执行结果反馈。
- **100% 离线语音输入**：浏览器采集 16kHz PCM 音频，由本地 `faster-whisper-base` 服务离线转文字，无外网语音 API 依赖。
- **自带模型密钥（BYOK）与公开演示保护**：在「我的 → 自定义模型 API」支持接入任意 OpenAI 兼容服务（DeepSeek、通义千问、硅基流动、OpenAI、本地 Ollama），密钥**仅存浏览器本地、不落库、不记日志**；服务端支持配置 `DAILY_AGENT_REQUEST_LIMIT` 限制公开演示额度，使用自有密钥不受限额影响。
- **移动端光学毛玻璃界面**：5 套可切换氛围主题（冰川雾蓝 / 冷杉青岚 / 月影星灰 / 晴野青禾 / 晴昼校园）× 5 大页面 = 25 张摄影级氛围背景 + 3D 光学玻璃微模型 + 底部手势抽屉。
- **Agent Harness**：领域路由、LangGraph 角色任务交接、工具调用、共享调用预算、取消、持久化检查点、记忆与上下文压缩。
- **教学知识库与多模态混合检索**：移动端「我的 → 教学知识库」统一管理口头约定与教务文档；支持 **PDF / Word / Excel / 图表截图** 直接上传与表格保表头智能切片，支持本地 **Qwen2.5-VL-3B 多模态读图 + RapidOCR** 双引擎解析、一键更新向量记忆与实时召回测试；支持 Ollama `bge-m3` 向量化、Milvus 向量库、LlamaIndex BM25、RRF 融合与本地 `bge-reranker-v2-m3` 精排。

预计课酬用于个人核对，不等同于机构最终工资条。当前业务重点是教师个人工作台，尚非机构管理、家长端或通用文档知识库产品。

例如，请助手给一位目录中没有的学生排课。助手会给出选择项，教师可以选择已有学生，也可以提出新增并确认。新增成功后，助手根据后端保存的学生 ID 继续准备原排课。教师再确认排课，课程才进入课表。

## 架构

```text
React 移动端页面 / Capacitor Android
  ├─ 业务请求 → Spring Boot → MyBatis-Plus → PostgreSQL
  └─ 助手请求 → NestJS + Fastify
                   ├─ 直接执行 → LangGraph → 模型与业务 API
                   └─ 队列模式 → BullMQ / Redis → 独立 Worker → LangGraph
```

LangGraph 负责 Agent 执行编排；LlamaIndex 当前承担 BM25 词法检索，向量检索仍通过 TypeScript 适配层访问 Milvus。Python 辅助服务采用 FastAPI。

Spring Boot 管理登录、工作区权限、课程、课酬计算与确认执行。PostgreSQL 保存审批、任务状态和检查点。Agent 用 `requestId` 识别重发，关键业务写入使用幂等键、事务和数据库唯一约束。Redis 可启用跨实例限流、会话互斥及取消。生产吞吐量和容量仍待压测。

| 模块 | 技术 |
| --- | --- |
| 前端 | React 19、TypeScript、Vite 6、TanStack Query、AI SDK、Radix UI |
| Android | Capacitor 7 |
| 业务后端 | Java 21、Spring Boot 4、MyBatis-Plus、Flyway、PostgreSQL |
| Agent Runtime | Node.js 20、NestJS 11、Fastify、LangGraph、LangChain |
| 可选队列与追踪 | Redis、BullMQ、OpenTelemetry OTLP |
| 可选检索组件 | Ollama、Milvus、LlamaIndex BM25、FastAPI、本地 reranker |
| 本地文档与多模态解析 | FastAPI（`doc-parser/`）、PyMuPDF、python-docx、openpyxl、Ollama `qwen2.5vl:3b`、RapidOCR |

## 目录

```text
frontend/                 页面、交互与 Android 工程
backend/                  认证、排课、授课记录、课酬与业务数据
agent-runtime/
  src/agent/              HTTP 接口与澄清表单
  src/context/            会话与上下文
  src/domain/             领域边界与用户提示
  src/infrastructure/     业务客户端、持久化、Redis 与日志
  src/models/             模型适配与调用控制
  src/orchestration/      Agent 图、角色协调与工具
  src/retrieval/          规则检索、重排与评测
  scripts/llama_retrieval/ Python BM25 服务与测试
doc-parser/               本地文档解析（PDF/Word/Excel）与 Qwen2.5-VL + RapidOCR 视觉服务
reranker/                 本地重排服务
shared/                   跨端契约
design/                   可编辑设计稿与素材
docs/                     产品、架构与用户手册
```

## Docker 一键部署（推荐）

仓库已内置 [docker-compose.yml](docker-compose.yml) 与环境变量模板 [.env.docker.example](.env.docker.example)，适合在云服务器或本机直接拉起：

```bash
cp .env.docker.example .env.docker
# 按需填写 DEEPSEEK_BASE_URL / DEEPSEEK_MODEL / DEEPSEEK_API_KEY 与 DAILY_AGENT_REQUEST_LIMIT
docker compose --env-file .env.docker up -d --build
```

启动后访问 `http://<你的服务器IP>:8080` 即可使用（登录页提供一键 Demo 体验账号）。

## 本地启动

以下示例使用 **Windows PowerShell**，相对路径均从仓库根目录开始；常驻服务各开一个终端。准备 Node.js 20、pnpm 10、JDK 21 和已初始化的 PostgreSQL 数据库。Maven 可使用仓库自带 Wrapper。

### 1. 安装 JavaScript 依赖

```powershell
pnpm --dir frontend install --frozen-lockfile
pnpm --dir agent-runtime install --frozen-lockfile
```

### 2. 数据库与业务后端

先启动 PostgreSQL 并创建本项目数据库。`DB_URL` 是数据库连接地址，`SERVER_PORT` 是后端 HTTP 端口，两者不同。在启动后端的同一终端设置：

```powershell
$env:JAVA_HOME = "C:/path/to/jdk-21"
$env:Path = "$env:JAVA_HOME/bin;$env:Path"
$env:DB_URL = "jdbc:postgresql://127.0.0.1:5434/teaching_workbench"
$env:DB_USERNAME = "your_database_user"
$env:DB_PASSWORD = "your_database_password"
$env:SERVER_PORT = "18080"
# 生成一次，并把同一个值配置到 Agent 的 .env 中。不要公开此值。
$tokenBytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($tokenBytes)
$env:TEACHING_AGENT_SERVICE_TOKEN = -join ($tokenBytes | ForEach-Object { "{0:x2}" -f $_ })
cd backend
.\mvnw.cmd spring-boot:run
```

Flyway 会在启动时迁移目标数据库，现有数据库升级前请备份并确认连接目标。V13 新增可空的 `agent_command_candidate.executed_entity_id`，供新增学生后的排课续接使用。请安全保存服务令牌，每次启动时让两个服务加载同一个值。

已有开发电脑可直接在仓库根目录执行 `.\start-db.ps1` 和 `.\start-backend.ps1`。这两个脚本绑定原开发机的数据库、JDK 和本地配置路径，克隆到其他电脑后需调整路径，且不会自动安装或初始化数据库。

### 3. Agent Runtime

复制 `agent-runtime/.env.example` 为 `agent-runtime/.env`，填写：

- `TEACHING_BACKEND_BASE_URL=http://127.0.0.1:18080`
- `TEACHING_AGENT_SERVICE_TOKEN`：与后端一致的值。
- `DEEPSEEK_BASE_URL`、`DEEPSEEK_MODEL`、`DEEPSEEK_API_KEY`：所使用模型服务的地址、模型名与密钥。当前配置沿用这些变量名。

```powershell
pnpm --dir agent-runtime dev
```

默认端口为 `18081`。基础业务无需启用向量检索；Redis 和检索配置按需开启，已配置组件不可用时会明确报错。`.env` 已被 Git 忽略。

### 4. 前端

```powershell
pnpm --dir frontend dev
```

打开 <http://localhost:5173>。开发代理将业务请求转发到 `18080`、AI 请求转发到 `18081`；修改服务端口时需同步调整 `frontend/vite.config.ts`。手机局域网访问需与电脑网络互通，并允许前端端口通过防火墙。

首次使用时注册账号，创建工作台并录入学生、科目与课酬规则。手动业务功能可在 Spring Boot 和 PostgreSQL 就绪后使用。使用助手需启动 Agent 并配置对话模型。Agent 的 `/health` 检查进程是否响应，`/ready` 检查已配置的 Redis 和队列是否就绪。

## Agent 队列与追踪

单进程开发可按上文直接启动 Agent。需要跨进程执行时，先准备 Redis，在 `agent-runtime/.env` 中配置以下变量，并在两个终端分别启动 Gateway 和 Worker。

```dotenv
REDIS_URL=redis://127.0.0.1:16379
AGENT_QUEUE_ENABLED=true
```

```powershell
pnpm --dir agent-runtime start
pnpm --dir agent-runtime start:worker
```

两个进程使用相同的 Redis、业务 API 地址和服务令牌。队列传递任务标识，Worker 通过短期授权调用业务 API，PostgreSQL 保存可恢复的运行结果。可按需启动 [验收用 Compose](infra/acceptance/compose.yaml) 中的 Redis、Milvus 或 Collector，例如 `docker compose -f infra/acceptance/compose.yaml up -d redis`。

启用追踪时，在 Gateway 和 Worker 环境中设置 `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://127.0.0.1:4318/v1/traces`，分别用 `OTEL_SERVICE_NAME` 标注进程。参见 [本地 Collector 配置](infra/acceptance/otel-collector.yaml)。

## 模型部署与接入

以下命令均从仓库根目录执行。日常排课不需要本地模型；使用 AI 助手需要对话模型，开启语义检索和重排才需要后两类模型。

| 用途 | 当前接入 | 部署位置 |
| --- | --- | --- |
| 理解需求、生成回复与工具调用 | 远程 OpenAI-compatible API，示例为 DeepSeek | 模型提供商；本机配置 API 地址与密钥 |
| 将教师规则和问题转成向量 | Ollama + BGE-M3，1024 维 | 本机 Ollama 服务 |
| 对召回的规则重新排序 | BAAI/bge-reranker-v2-m3 | 本机 Python / FastAPI，当前为 CPU 推理 |
| 图表、流程图、扫描件与截图理解 | Ollama `qwen2.5vl:3b`（多模态读图）+ RapidOCR（极速纯文字） | 本机 Ollama（`11434`）+ `doc-parser` FastAPI（`18083`） |

Milvus 是向量数据库；LlamaIndex BM25 是词法检索组件，两者都不是需要下载权重的模型。BGE-M3 不能替代对话模型。

### 1. 接入对话模型

复制 [agent-runtime/.env.example](agent-runtime/.env.example) 为 agent-runtime/.env，在本地配置文件中设置：

~~~dotenv
DEEPSEEK_BASE_URL=https://api.deepseek.com/
DEEPSEEK_MODEL=deepseek-v4-flash
DEEPSEEK_API_KEY=replace_with_your_own_api_key
~~~

模型名以服务商实际开放的列表为准。当前代码通过 LangChain ChatOpenAI 调用服务，配置项仍沿用 DEEPSEEK 前缀；换服务商时三个值要一起核对。BASE_URL 应填写 API 基础地址，部分服务需要带 /v1，不能填写聊天网页或完整的 /chat/completions 地址。

模型需支持工具调用和结构化输出。当前领域判断还会发送 thinking.type=disabled 参数，因此仅宣称“兼容 OpenAI”的服务不一定可直接使用，需先验证接口兼容性。当前有有限次数的失败重试，尚未实现多提供商自动切换。

修改后重启 Agent。在应用内先问“我本周有哪些课”，再试缺少学生或时间的排课请求，检查是否出现澄清表单。服务健康检查通过只代表服务可响应，不能证明模型密钥、额度及工具调用可用。

### 2. 部署 Ollama 向量模型

先安装 [Ollama](https://ollama.com/download)。已有 Ollama 服务时直接使用，避免重复启动导致端口冲突。手动启动示例：

~~~powershell
# 按实际位置修改；已有模型时沿用原目录，避免误以为模型丢失。
$env:OLLAMA_MODELS = 'D:/Ollama/models'
$env:OLLAMA_HOST = '127.0.0.1:11434'
ollama serve
~~~

另开一个终端查看模型，仅在缺少模型时下载：

~~~powershell
ollama list
ollama pull bge-m3
ollama show bge-m3:latest
~~~

如果命令不在 PATH 中，使用实际 ollama.exe 的完整路径。环境变量仅对当前终端及子进程生效，不能改变已运行服务的模型目录。

新部署推荐使用上述官方标签 bge-m3:latest。原开发配置中的 bge-m3-cpu:latest 是自定义标签，不能假设其他电脑可以直接下载；标签带 cpu 也不能单独证明实际推理设备。Agent 配置必须与 ollama list 返回的完整模型名一致。

用一次真实向量请求检查服务和维度：

~~~powershell
$body = @{
  model = 'bge-m3:latest'
  input = @('学生请假后如何补课')
  truncate = $false
} | ConvertTo-Json -Depth 3
$result = Invoke-RestMethod -Uri 'http://127.0.0.1:11434/api/embed' -Method Post -ContentType 'application/json; charset=utf-8' -Body ([System.Text.Encoding]::UTF8.GetBytes($body))
$result.model
$result.embeddings[0].Count
~~~

预期返回匹配的模型名与 1024 维向量。Agent 会校验模型名、向量维度及有效性；更换向量模型后应重新建立对应索引，不能混用旧向量。

### 3. 下载并启动本地重排模型

准备可用的 Python 环境，以下以 Python 3.11 为例；已有可用项目 .venv 时跳过创建步骤。首次安装依赖和下载权重需要联网：

~~~powershell
py -3.11 -m venv .venv
./.venv/Scripts/python.exe -m pip install -r reranker/requirements.txt
./.venv/Scripts/python.exe -m pip install -r agent-runtime/scripts/llama_retrieval/requirements.txt

# 建议将模型权重放在仓库外，后续启动时使用相同目录。
$env:RERANK_MODEL_PATH = 'D:/AI-models/bge-reranker-v2-m3'
./.venv/Scripts/python.exe reranker/download_model.py
./start-reranker.ps1
~~~

下载脚本使用 Hugging Face 上的 BAAI/bge-reranker-v2-m3，固定版本为 953dc6f6f85a1b2dbfca4c34a2796e7dde08d41e。依赖清单当前使用 CPU 版 PyTorch。下载完成后，启动脚本以离线模式加载本地权重，不会自动补下缺失文件。新终端启动时需重新设置相同的 RERANK_MODEL_PATH。

检查服务是否成功加载模型，并试一次排序：

~~~powershell
Invoke-RestMethod 'http://127.0.0.1:18082/health'
$body = @{
  model = 'BAAI/bge-reranker-v2-m3'
  query = '请假怎么补课'
  documents = @('请假后可以预约补课。', '班课按到课人数计费。')
  top_n = 2
} | ConvertTo-Json -Depth 3
Invoke-RestMethod -Uri 'http://127.0.0.1:18082/rerank' -Method Post -ContentType 'application/json; charset=utf-8' -Body ([System.Text.Encoding]::UTF8.GetBytes($body))
~~~

健康检查应返回 ready=true、模型与版本信息；排序结果包含候选原始 index 和 relevance_score。当前接口要求 top_n 等于候选数量，最多 20 条；分数用于相对排序，不代表答案正确率。服务当前仅接受本机回环请求，不能直接当作远程或容器间服务使用。

### 4. 资源与网络要求

首次安装需能访问模型 API、Ollama 模型仓库、Hugging Face 以及 Python / PyTorch 包源；下载失败时先区分网络问题与服务启动问题。对话模型每次调用仍需访问远程 API；本地向量化与重排在依赖和权重准备完后可离线运行。权重和依赖占用较多磁盘，CPU 推理耗时需在目标机器测量，不建议仅因慢就反复提高超时时间。

本机示例均使用 127.0.0.1。若 Agent 部署在另一台主机或容器内，这个地址指向它自身，不能直接照抄；远程部署需另行设计网络和访问控制。APK 不会包含这些模型或服务。

## 可选检索与重排

当前检索对象是工作区中已确认的教师规则，尚未提供完整的文件上传、解析与文档索引产品流程。

启用混合检索需要可用的 Ollama embedding 模型、Milvus 和 Python BM25 服务；启用重排还需要另行准备 reranker 权重。依赖分别见 `agent-runtime/scripts/llama_retrieval/requirements.txt` 与 `reranker/requirements.txt`，建议安装到项目独立 `.venv`。

本地可用 [验收用 Compose](infra/acceptance/compose.yaml) 中的 `milvus` 服务。独立部署时请选择固定版本并配置持久化和访问控制。Agent 通过 REST API 使用 Milvus 的 `19530` 端口，保持该端口在内网或本机可访问。[Milvus Standalone 指南](https://milvus.io/docs/install_standalone-docker-compose.md)

BM25 不需要下载权重，处理的是调用方提供的教师规则候选。完成上面的 Python 依赖安装后，可从仓库根目录启动：

```powershell
.\.venv\Scripts\python.exe -m uvicorn llama_retrieval.app:app --app-dir agent-runtime/scripts --host 127.0.0.1 --port 18083 --workers 1
```

Agent 的 `.env` 配置示例（模型必须已存在且维度匹配）：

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

`start-reranker.ps1` 使用项目虚拟环境和预先下载的本地权重，不会自动下载模型。阈值应通过代表性问题评测，示例值不代表生产效果保证。

确认 Ollama、Milvus、BM25 与重排服务就绪后，再启动或重启 Agent，使其读取新配置。BM25 健康检查：

~~~powershell
Invoke-RestMethod 'http://127.0.0.1:18083/health'
~~~

应返回 ready=true、engine=llama-index-bm25。它只验证 BM25 服务，完整验收还需在应用中保存并确认规则，再通过相关问题检查召回与引用。首次向量索引会消耗请求预算，不能将首次加载超时误判为模型未安装。

## 模型与检索常见问题

| 现象 | 优先检查 |
| --- | --- |
| 对话模型返回 401 / 403 | API 密钥、服务商权限、模型访问资格；不要把密钥写入反馈截图 |
| 模型返回 404 / 不支持参数 | API 基础地址、模型名、工具调用与 thinking 参数兼容性 |
| 模型返回 429 或超时 | 配额、限流、网络和推理耗时；当前重试不会自动换供应商 |
| Ollama 端口被占用 | 是否已有桌面程序或 ollama serve 正在运行 |
| 模型不存在或维度不匹配 | ollama list 完整标签、OLLAMA_MODELS 目录、1024 维配置及旧索引 |
| 重排服务缺少权重 | 下载是否完整；下载与启动时 RERANK_MODEL_PATH 是否相同；启动脚本不会下载 |
| 重排请求 422 / 503 / 504 | 分别检查输入契约、服务繁忙或失败、CPU 推理超时；查看本机服务日志 |
| BM25 正常但没有语义召回 | BM25 只做词法召回；另查 Ollama、Milvus、向量索引及规则的数据范围 |
| 健康检查正常但回答无依据 | 检查已确认规则、召回内容和阈值；健康检查不代表检索质量达标 |

## 验证

```powershell
pnpm --dir frontend typecheck
pnpm --dir agent-runtime typecheck
pnpm --dir agent-runtime test
pnpm --dir agent-runtime test:retrieval
pnpm --dir agent-runtime test:context
pnpm --dir agent-runtime test:harness
```

后端测试在 `backend/` 执行 `.\mvnw.cmd test`。真实 LlamaIndex 跨语言测试需先安装 Python 依赖，并设置 `LLAMA_EVAL_PYTHON` 为虚拟环境 Python 的绝对路径，然后执行 `pnpm --dir agent-runtime test:llama-integration`。

要复跑真实 Redis 的 Worker 恢复测试，先启动专用验收实例，然后在当前终端设定 `$env:REDIS_INTEGRATION_URL = 'redis://127.0.0.1:16379'`，运行 `pnpm --dir agent-runtime test:queue-integration`。

已有真实 LlamaIndex BM25 跨语言测试、Redis 独立 Worker 重启恢复测试，以及 DeepSeek、BullMQ、Spring Boot 和 PostgreSQL 的排课联调。排课联调验证了新增学生后的任务续接、重复提交和排课单独确认。完整的 Ollama → Milvus → 本地重排组合、Android 真机流程和生产容量仍待单独验收。

## Android 与外部试用

前端包含 Capacitor Android 工程。安装 Android Studio、SDK 并配置本机 SDK 路径后，可在 `frontend/` 执行：

```powershell
pnpm android:open
# 需要构建调试 APK 时：
pnpm android:apk:debug
```

外部试用包可通过构建时的 `CAPACITOR_SERVER_URL` 加载 HTTPS 应用入口。APK 不包含后端、数据库或模型服务，这些服务仍需持续运行。Cloudflare 临时隧道依赖本机开机联网且地址可能变化；长期使用需要稳定的 HTTPS 部署，HTTPS 环境应设置后端 `AUTH_COOKIE_SECURE=true`。

原开发机可在前端预览服务就绪后，使用仓库根目录下的 `start-tunnel.ps1` 建立临时 HTTPS 入口，再执行 `./build-apk.ps1 -ServerUrl 'https://your-trial-host.example'`，替换为实际可访问的站点根地址。带时间戳的调试 APK 输出到 `output/apk/`。

数据库、Cookie、模型密钥、签名材料和用户真实数据不应提交到 Git。当前 `.gitignore` 已排除常见本地产物；Git 仓库不替代数据库备份。用户使用说明见 [用户操作手册](docs/user/用户操作手册.md)。

## 开源协议

本项目基于 [Apache-2.0 License](LICENSE) 开源，衍生或二次分发请保留 [NOTICE](NOTICE) 中的原始版权与署名声明。
