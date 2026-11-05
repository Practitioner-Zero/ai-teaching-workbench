# 教时账本 · AI 教师工作台

**简体中文** | [English](README.en.md)

面向教培机构受雇教师的移动优先工作台：安排课程、确认授课、统计课时与预计课酬，也可以让 AI 协助处理这些工作。

人工操作与 AI 助手都是完整入口。涉及业务写入时，AI 先整理待确认事项，由用户确认后交给后端执行；课时、金额和权限由确定性业务规则处理。

> 当前为持续开发中的试用项目。已有 Android 工程与多项组件测试，不代表所有设备、部署环境和模型组合均已验证。

## 主要功能

- **日常排课**：学生、科目、常用班组、单次与周期排课、一对一与班课、冲突检查、改课与取消。
- **授课记录**：确认实际授课时间、人数及异常情况，支持批量确认。
- **课时与课酬**：按日、周、月查看记录；配置月度底薪、义务课时、一对一费率及班课人数档位，核对预计绩效课酬。
- **AI 交互**：流式回复、新建与历史会话、缺失信息动态表单、操作候选确认与执行结果反馈。
- **Agent Harness**：领域路由、角色任务交接、工具调用图、共享调用预算、取消、运行状态持久化与恢复、记忆与上下文管理。
- **规则检索**：保存教师口述并确认的规则；可配置 Ollama 向量化、Milvus、LlamaIndex BM25、RRF 融合与本地重排。

预计课酬用于个人核对，不等同于机构最终工资条。当前业务重点是教师个人工作台，尚非机构管理、家长端或通用文档知识库产品。

## 架构

```text
React 移动端页面 / Capacitor Android
  ├─ /api        → Spring Boot → MyBatis-Plus → PostgreSQL
  └─ /api/agent  → NestJS + Fastify → LangGraph → 模型与业务工具
                      ├─ 业务 API：权限、记忆、任务状态与确认执行
                      ├─ Redis：可选的跨实例协调与取消
                      └─ 规则检索：Ollama + Milvus + LlamaIndex BM25
                                                   → RRF → 本地重排
```

LangGraph 负责 Agent 执行编排；LlamaIndex 当前承担 BM25 词法检索，向量检索仍通过 TypeScript 适配层访问 Milvus。Python 辅助服务采用 FastAPI。

| 模块 | 技术 |
| --- | --- |
| 前端 | React 19、TypeScript、Vite 6、TanStack Query、AI SDK、Radix UI |
| Android | Capacitor 7 |
| 业务后端 | Java 21、Spring Boot 4、MyBatis-Plus、Flyway、PostgreSQL |
| Agent Runtime | Node.js 20、NestJS 11、Fastify、LangGraph、LangChain |
| 可选检索组件 | Ollama、Milvus、LlamaIndex BM25、FastAPI、本地 reranker |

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
reranker/                 本地重排服务
shared/                   跨端契约
design/                   可编辑设计稿与素材
docs/                     产品、架构与用户手册
```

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

启动时 Flyway 会更新所连接数据库的表结构，请先核对连接目标。密钥应安全保存，每次启动时让两个服务加载同一个值。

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

## 模型部署与接入

以下命令均从仓库根目录执行。日常排课不需要本地模型；使用 AI 助手需要对话模型，开启语义检索和重排才需要后两类模型。

| 用途 | 当前接入 | 部署位置 |
| --- | --- | --- |
| 理解需求、生成回复与工具调用 | 远程 OpenAI-compatible API，示例为 DeepSeek | 模型提供商；本机配置 API 地址与密钥 |
| 将教师规则和问题转成向量 | Ollama + BGE-M3，1024 维 | 本机 Ollama 服务 |
| 对召回的规则重新排序 | BAAI/bge-reranker-v2-m3 | 本机 Python / FastAPI，当前为 CPU 推理 |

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

Milvus 请按[官方 Standalone Docker Compose 指南](https://milvus.io/docs/install_standalone-docker-compose.md)单独部署，选择固定版本并配置持久化和访问控制。当前仓库没有提供 Milvus 一键部署文件；Agent 使用其 19530 端口的 REST API，不应将其开放到公网。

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
```

后端测试在 `backend/` 执行 `.\mvnw.cmd test`。真实 LlamaIndex 跨语言测试需先安装 Python 依赖，并设置 `LLAMA_EVAL_PYTHON` 为虚拟环境 Python 的绝对路径，然后执行 `pnpm --dir agent-runtime test:llama-integration`。

已完成的验证包括真实 LlamaIndex BM25 与跨语言组件测试；**完整的 Ollama → Milvus → 本地重排实机链路仍待联调**。测试替身覆盖的失败恢复不等同于真实检索质量或生产可靠性。

## Android 与外部试用

前端包含 Capacitor Android 工程。安装 Android Studio、SDK 并配置本机 SDK 路径后，可在 `frontend/` 执行：

```powershell
pnpm android:open
# 需要构建调试 APK 时：
pnpm android:apk:debug
```

外部试用包可通过构建时的 `CAPACITOR_SERVER_URL` 加载 HTTPS 应用入口。APK 不包含后端、数据库或模型服务，这些服务仍需持续运行。Cloudflare 临时隧道依赖本机开机联网且地址可能变化；长期使用需要稳定的 HTTPS 部署，HTTPS 环境应设置后端 `AUTH_COOKIE_SECURE=true`。

数据库、Cookie、模型密钥、签名材料和用户真实数据不应提交到 Git。当前 `.gitignore` 已排除常见本地产物；Git 仓库不替代数据库备份。用户使用说明见 [用户操作手册](docs/user/用户操作手册.md)。
