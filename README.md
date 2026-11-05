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

## 可选检索与重排

当前检索对象是工作区中已确认的教师规则，尚未提供完整的文件上传、解析与文档索引产品流程。

启用混合检索需要可用的 Ollama embedding 模型、Milvus 和 Python BM25 服务；启用重排还需要另行准备 reranker 权重。依赖分别见 `agent-runtime/scripts/llama_retrieval/requirements.txt` 与 `reranker/requirements.txt`，建议安装到项目独立 `.venv`。

BM25 服务可从仓库根目录启动：

```powershell
.\.venv\Scripts\python.exe -m uvicorn llama_retrieval.app:app --app-dir agent-runtime/scripts --host 127.0.0.1 --port 18083 --workers 1
```

Agent 的 `.env` 配置示例（模型必须已存在且维度匹配）：

```dotenv
EMBEDDING_PROVIDER=ollama
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_EMBEDDING_MODEL=bge-m3-cpu:latest
OLLAMA_EMBEDDING_DIMENSIONS=1024
KNOWLEDGE_RETRIEVAL_PROVIDER=milvus
MILVUS_BASE_URL=http://127.0.0.1:19530
MILVUS_TIMEOUT_MS=8000
KNOWLEDGE_MIN_SCORE=0.35
LLAMA_RETRIEVAL_URL=http://127.0.0.1:18083/retrieve
RERANK_URL=http://127.0.0.1:18082/rerank
RERANK_MODEL=BAAI/bge-reranker-v2-m3
RERANK_TIMEOUT_MS=20000
```

`start-reranker.ps1` 使用项目虚拟环境和预先下载的本地权重，不会自动下载模型。阈值应通过代表性问题评测，示例值不代表生产效果保证。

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
