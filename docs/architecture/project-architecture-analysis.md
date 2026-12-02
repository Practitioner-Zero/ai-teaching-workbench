# 「教时账本 · AI 教师工作台」项目深度分析与解构（v0.2.0）

> 本文档基于当前仓库 `main` 分支（`v0.2.0`）的真实代码结构与服务拓扑整理，系统拆解项目的产品边界、技术架构、数据模型、业务功能设计与核心端到端链路。

---

## 1. 产品定位与核心设计原则

**产品目标**：面向教培机构**受雇教师**的移动优先（Mobile-First PWA + Capacitor Android）个人教学与课酬工作台，围绕「**排课 → 课后确认 → 日/周/月课时统计 → 月度底薪与义务课时进度 → 超额绩效课酬核算**」形成真实日常闭环。

**四条不可突破的架构铁律**：
1. **人工与 Agent 双一等入口**：教师完全不依赖 AI 也能通过触屏 UI 完成全部排课、记课、调账与统计；AI 助手是自然语言加速器，而不是黑盒替代品。
2. **Agent 提案、后端定责（Proposal-Confirmation 模式）**：Agent 绝不直接写入业务表，只能调用后端生成**待确认候选（Candidate）**并附带实时预览，所有排课、改课、取消、课后确认、目录变更和规则保存必须由教师点击确认后，走同一套确定性后端业务规则执行。
3. **确定性计算与显式失败**：课时归属、义务课时抵扣、超额绩效分钟数和课酬金额完全由 Spring Boot 确定性规则与数据库记录计算；模型或检索组件不可用时显式报错，绝不用猜测或伪造数据掩盖异常。
4. **严格的阶段与数据边界**：第一阶段仅服务单教师个人工作区（不掺入机构多教师管理后台、家长端或独立教师课包收退费）；未成年人信息、学习记录与财务数据按敏感数据做工作区强隔离。

---

## 2. 整体技术架构与服务拓扑

系统采用 **前后端分离 + 独立 AI 编排运行时 + 本地 Python 辅助推理微服务** 的多进程分层架构，各服务职责边界清晰，可按需裁剪启用。

```mermaid
flowchart TB
    subgraph Client["客户端层 (Mobile-First PWA / Capacitor Android)"]
        UI["React 19 + TS + Vite 6\n浅青毛玻璃 UI / TanStack Query / AI SDK"]
    end

    subgraph Core["核心业务域 (Spring Boot 4 · :18080)"]
        API["WorkbenchController / AuthController\nAgent*Controller (12个)"]
        BIZ["确定性业务服务\n排课 / 课后确认 / 课酬核算 / 审批执行 / 记忆与知识库"]
        DB[("PostgreSQL 17 (:5434)\nFlyway V1~V13")]
    end

    subgraph Runtime["AI 编排运行时 (NestJS + Fastify · :18081)"]
        GW["AgentController / AgentService\nSSE 流式 / 幂等 / 并发控制"]
        ORCH["Domain Guard → Coordinator\n→ LangGraph 7类角色 Worker"]
        RET["混合 RAG 检索器\nMilvus + BM25 + RRF + Rerank"]
        Q["可选队列与协调\nRedis + BullMQ + OTel"]
    end

    subgraph LocalAI["本地推理与文档解析微服务"]
        DP["doc-parser (FastAPI · :18083)\nPDF/Word/Excel + RapidOCR"]
        OLLAMA["Ollama (:11434)\nqwen2.5vl:3b (多模态) / bge-m3 (向量)"]
        RR["reranker (FastAPI · :18082)\nBAAI/bge-reranker-v2-m3"]
        MILVUS[("Milvus (可选)\n规则语义向量索引")]
    end

    LLM["远程对话模型 API\n(OpenAI-Compatible / DeepSeek)"]

    UI -- "/api/* (Cookie + CSRF)" --> API
    UI -- "/api/agent/* (SSE / JSON)" --> GW
    API --> BIZ --> DB

    GW --> ORCH
    GW -.可选队列.-> Q
    ORCH -- "业务查询 / 候选生成\n(Cookie + Service Token)" --> API
    ORCH -- "推理 / 路由 / 审核" --> LLM
    ORCH --> RET

    RET --> MILVUS
    RET --> OLLAMA
    RET --> RR

    GW -- "/parse (PDF/Word/Excel/图)" --> DP
    DP -- "多模态读图" --> OLLAMA
```

### 各服务与技术栈总览

| 服务 / 模块 | 默认端口 | 核心技术栈 | 核心职责 |
| :--- | :--- | :--- | :--- |
| **frontend** | `5173` (dev) / `4173` (preview) | React 19、TypeScript、Vite 6、TanStack Query、Vercel AI SDK、Radix UI、Capacitor 7 | 移动优先 PWA 与 Android 壳；浅青毛玻璃视觉体系、5 大主模块、表格保表头切片器 |
| **backend** | `18080` | Java 21、Spring Boot 4、MyBatis-Plus、Flyway、PostgreSQL 17 | 认证鉴权、工作区隔离、排课冲突校验、课后确认、月度课时与课酬重算、候选审批执行、对话与知识库持久化 |
| **agent-runtime** | `18081` | Node.js 20、NestJS 11、Fastify、LangGraph、LangChain、Zod | 领域路由与安全审核、多任务角色编排、持久化检查点与断点续跑、SSE 流式输出、混合 RAG 与文件解析网关 |
| **doc-parser** | `18083` | Python 3.11、FastAPI、PyMuPDF、python-docx、openpyxl、RapidOCR (ONNX) | 解析 PDF/Word/Excel/图片，保留标题与 Markdown 表格；支持 `Qwen2.5-VL` 多模态读图 + `RapidOCR` 双引擎 |
| **reranker** | `18082` | Python 3.11、FastAPI、PyTorch、Transformers (`bge-reranker-v2-m3`) | 本地 Cross-Encoder 重排服务，对召回的知识库候选条目做精排 |
| **Milvus (可选)** | `19530` | Milvus Standalone (`infra/acceptance/compose.yaml`) | 向量数据库，仅存储派生向量与内容寻址哈希主键（`COSINE` + `Strong` 一致性），承担语义召回 |
| **LlamaIndex BM25 (可选)** | 自定义 HTTP | Python 3.11、FastAPI、`llama-index` (`BM25Retriever` / `TextNode`) | 词法检索服务，承担混合 RAG 中的 BM25 词法召回并与 Milvus 结果做 RRF 融合 |
| **Ollama** | `11434` | Ollama 本地模型服务 | 提供 `qwen2.5vl:3b`（本地多模态图表/截图理解）与 `bge-m3`（1024 维语义向量化） |
| **PostgreSQL** | `5434` | PostgreSQL 17 | 业务数据、月度台账、Agent 运行态、检查点、会话记忆与知识库的唯一权威存储 |

---

## 3. 代码仓库分层解构

```text
05-ai-teaching-workbench/
├── frontend/src/
│   ├── auth/                  # 登录/注册态管理 (AuthContext)
│   ├── workspace/             # 工作区上下文 (WorkspaceContext)
│   ├── api/                   # 统一 HTTP/SSE 客户端、错误映射、QueryKey 与类型契约
│   ├── components/            # Shell、BottomSheet、GlassArtwork、Glass3DModels、AsyncStates
│   └── features/
│       ├── dashboard/         # 今日首页 (TodayPage)
│       ├── calendar/          # 排课日历日/周/月视图 (CalendarPage)
│       ├── lessons/           # 排课、周期排课、改课、取消、单节/批量课后确认弹窗
│       ├── statistics/        # 课时与课酬月度台账、底薪确认、课时/课酬手工微调、CSV导出
│       ├── catalog/           # 学生名单、科目管理、常用班组
│       ├── compensation/      # 薪资规则版本管理
│       ├── agent/             # AI 助手会话、流式渲染、原地改写重发、澄清表单、候选卡片、教学知识库
│       └── studio/            # 文档智能切片引擎 (documentChunker.ts，支持表格保表头)
├── backend/src/main/java/com/example/teachingworkbench/
│   ├── auth/                  # 账号注册/登录/Cookie 会话与注册并发锁
│   ├── workspace/             # 工作区初始化 (bootstrap) 与主业务入口 WorkbenchController
│   ├── catalog/               # 学生、科目、常用班组目录
│   ├── compensation/          # 按自然月生效的薪资规则版本
│   ├── scheduling/            # 单次/周期排课、冲突检查、改课、取消
│   ├── statistics/            # 课后确认、月度义务/绩效课时重算投影、底薪确认、手工调整
│   ├── agent/                 # 6类候选审批、对话历史与 /rewind 回退、会话记忆、知识库 CRUD/批量导入、运行态/Worker 派发
│   └── shared/                # 全局异常、错误码、幂等与基础工具
├── agent-runtime/src/
│   ├── agent/                 # NestJS 控制器、AgentService、SSE 契约、澄清表单策略
│   ├── domain/                # 领域边界声明、路由/审核 Prompt、业务汇总转换
│   ├── orchestration/         # TeachingCoordinator、LangGraph 执行图、学生核验续接、澄清续接、工具结果提取
│   ├── context/               # 会话存储、记忆压缩 (memory-compaction)、上下文裁剪
│   ├── retrieval/             # 混合 RAG（Ollama + Milvus + BM25 + RRF + Reranker + 状态/同步/召回测试）
│   ├── infrastructure/        # 后端客户端、持久化 RunStore、Redis 并发限流、BullMQ 队列、OTel 追踪
│   └── models/                # 模型工厂、结构化输出、超时与预算治理
├── doc-parser/                # 本地多模态文档解析 + OCR 服务 (app.py)
├── reranker/                  # 本地 bge-reranker-v2-m3 重排服务 (app.py)
├── shared/                    # 跨端共享契约（如澄清表单校验）
└── infra/acceptance/          # 可选本地 Docker Compose (Redis / Milvus / OTel Collector)
```

---

## 4. 数据模型与演进脉络（Flyway V1–V13）

数据库 Schema 通过 Flyway 严格按里程碑增量演进，分为 **核心业务域** 与 **Agent 治理域** 两大块：

| 迁移版本 | 核心表 / 字段演进 | 解决的业务与工程问题 |
| :--- | :--- | :--- |
| **V1–V2** | `teacher_workspace`、`student`、`subject`、`compensation_rule`、`lesson`、`work_hour_record`、`performance_pay_record`、`monthly_salary_summary` | 搭建个人工作区、排课、课后确认与月度薪资基础闭环 |
| **V3** | `recurring_schedule` 及课程关联字段 | 支持周期排课（按周几批量生成、整批预览冲突、提前终止后续周期） |
| **V4** | 课时重算投影与审计关联 | 保证按自然月重算义务课时/超额绩效课时时的口径一致性与可追溯性 |
| **V5** | `agent_conversation_memory`、`agent_conversation_turn`、`agent_preference_memory` | 持久化跨会话摘要、近期对话轮次与教师回答风格偏好（简洁/详细） |
| **V6** | `agent_knowledge_rule` | 持久化教学知识库规则与文档切片（`MANUAL` / `AGENT` 来源、`ACTIVE` / `INACTIVE` 状态） |
| **V7–V8** | 用户认证表与注册并发锁 | 账号密码体系、Cookie 会话与工作区归属校验 |
| **V9** | `lesson_group`（常用班组） | 固定班课学生组合一键带入排课 |
| **V10–V11** | `agent_run`、`agent_command_candidate`、检查点与审批字段 | 持久化每次 AI 执行的 `RUNNING/COMPLETED/FAILED/CANCELLED` 状态、LangGraph 检查点、租约锁与 6 类待确认候选 |
| **V12** | Worker 派发短期授权 | 支持 Redis + BullMQ 跨进程异步 Worker 安全回调后端业务 API |
| **V13** | `agent_command_candidate.executed_entity_id` | 记录“新增学生候选”确认后生成的真实学生 ID，实现「新建学生 → 自动续接原排课」闭环 |

---

## 5. 业务功能设计解构

前端移动端由底部 5 个主导航 Tab 构成完整工作流：

1. **今日首页 (`/`)**：
   - **视觉主卡**：摄影镂空日期头卡 + 下一节课预览（科目、学生、时间、时长）。
   - **高频动作**：一键「排一节课」与「记一节上课」，自动聚合近 7 天已结束但待确认的课程队列。
   - **月度进度 Bento**：义务课时完成进度条、底薪确认状态、本月累计绩效课酬与今日授课汇总。
2. **排课日历 (`/calendar`)**：
   - 支持 **日 / 周 / 月** 三视图切换、学生/科目/形式/状态多维筛选、关键字搜索。
   - 支持单次排课、周期排课（冲突预检后整批生成）、改课、取消、终止后续周期课、单节确认与**多选批量记课**。
3. **课时与课酬 (`/statistics`)**：
   - 支持按日/周/月回溯；核心以**自然月**维度核算底薪状态、义务课时抵扣、超额绩效分钟数与预计绩效课酬。
   - 支持底薪确认、单节课时微调、单节课酬微调（带乐观锁版本号防并发覆盖）以及导出带 BOM 的月度 CSV 工资核对账单。
   - **规则版本隔离**：薪资规则按自然月生效，调整新月份规则不影响历史已确认课时的计费口径。
4. **教学小助手 (`/agent`)**：
   - 预设高频场景卡 + 快捷意图胶囊；SSE 流式打字机回复；新对话与历史对话切换。
   - **原地改写重发 & 重新回答**：像 Codex / Antigravity 一样直接在原提问气泡编辑并回退重算，同步截断数据库记录与记忆上下文。
   - **结构化澄清表单**：信息不全时动态下发下拉/时间/学生选择表单，避免用户重打整段话。
   - **6 类待确认候选卡片**：单次排课、周期排课、改课/取消、课后确认、学生/科目目录变更、知识库规则保存——全部由教师核对预览后点击生效。
5. **我的账本 (`/settings`) 与教学知识库 (`/settings/knowledge-rules`)**：
   - 管理薪资规则版本、学生名单、授课科目、常用班组。
   - **教学知识库（一体化移动端 RAG 模块）**：
     - 顶部状态栏展示生效备忘数、AI 记忆（向量化）进度、检索模式与一键「更新记忆」；
     - **备忘条目**：搜索、筛选、底部抽屉编辑/启停/删除，展示每条的实时索引状态；
     - **导入文档**：支持上传 **PDF / Word / Excel / 图片截图** 与 `.md/.txt/.csv`，支持切换 **「多模态读图 (Qwen2.5-VL)」 / 「极速 OCR」**，可调单段字数与段间衔接，自动对表格执行**保表头切片**并支持入库前逐段微调；
     - **问问看**：输入真实口语提问，直接走 `agent-runtime` 混合检索 + Reranker 链路查看 `TOP N` 命中结果与耗时。

---

## 6. 核心端到端功能链路

### 链路 A：排课 → 课后确认 → 月度义务与绩效课酬核算

```mermaid
sequenceDiagram
    actor Teacher as 教师 (移动端)
    participant BE as Spring Boot (:18080)
    participant DB as PostgreSQL

    Teacher->>BE: 1. 创建排课 / 周期排课 (带幂等键)
    BE->>DB: 校验学生/科目状态 + 时间冲突检测 + 写入 lesson (SCHEDULED)
    DB-->>Teacher: 返回排课结果与课表更新

    Teacher->>BE: 2. 课后确认 (实际时长 / 到课学生 / 异常状态 / expectedVersion)
    BE->>DB: 校验乐观锁版本 + 锁定工作区月度台账
    BE->>BE: 按当月生效的 CompensationRule 重算：<br/>实际授课 → 计入课时 → 优先抵扣义务课时 → 超额转绩效课时 → 按1v1/班课人数档位算绩效课酬
    BE->>DB: 事务写入 work_hour_record + performance_pay_record + monthly_salary_summary
    DB-->>Teacher: 返回最新台账与课酬预览
```

### 链路 B：AI 多角色编排 → 澄清/学生审批 → 候选确认闭环

```mermaid
sequenceDiagram
    actor Teacher as 教师
    participant AR as Agent Runtime (:18081)
    participant LLM as 对话模型 API
    participant BE as Spring Boot (:18080)

    Teacher->>AR: 发送自然语言需求 (SSE + requestId)
    AR->>BE: 校验工作区权限 + 申领 agent_run 租约 + 读取会话记忆
    AR->>LLM: 1. Domain Guard 领域路由 (拆分域内/域外子任务)
    AR->>LLM: 2. Handoff 分配任务给 7 类专职角色<br/>(schedule/records/catalog/knowledge/summary/preferences/help)

    loop 按任务顺序执行 LangGraph Worker (共享工具调用预算 ≤40)
        AR->>LLM: 推理并选择角色允许的工具
        AR->>BE: 调用只读查询或生成待确认 Candidate (幂等)
        AR->>BE: 持久化 Checkpoint (支持中断恢复)
    end

    AR->>LLM: 3. Domain Review 回复安全审核 (防越界/防泄露内部标识)
    AR->>BE: 压缩更新会话记忆 + 标记 run COMPLETED
    AR-->>Teacher: SSE 流式输出回复 + 澄清表单 / 待确认候选卡片

    opt 若涉及目录外新学生
        Teacher->>BE: 点击确认「新增学生候选」
        BE-->>Teacher: 保存学生并回填 executed_entity_id
        Teacher->>AR: 自动触发续接原排课任务 (复用 Checkpoint)
    end

    Teacher->>BE: 点击确认最终业务候选 (如排课/记课)
    BE-->>Teacher: 走确定性业务服务落库生效
```

### 链路 C：对话原地改写重发与上下文回退（`/rewind`）

```mermaid
sequenceDiagram
    actor Teacher as 教师
    participant FE as AgentConversation.tsx
    participant BE as Spring Boot (:18080)
    participant AR as Agent Runtime (:18081)

    Teacher->>FE: 点击任意历史提问的「改写重发」并修改文本
    FE->>BE: POST /agent/conversations/{cid}/rewind { requestId }
    BE->>BE: 校验无运行中任务 + 锁定工作区
    BE->>BE: 删除该 requestId 及之后的 agent_run 记录
    BE->>BE: 按剩余已完成轮次重建 agent_conversation_memory & turn
    BE-->>FE: 返回 { removed }
    FE->>FE: 截断本地消息列表并清理 history 缓存
    FE->>AR: 以新 requestId 发送改写后的提问 (仅携带截断后的干净上下文)
    AR-->>FE: 原地流式生成全新回答，历史不增冗余轮次
```

### 链路 D：多模态文档导入 → 表格保表头切片 → 混合 RAG 召回

```mermaid
flowchart LR
    A["用户上传文件\nPDF / Word / Excel / 截图"] --> B["Agent Runtime\n/api/agent/knowledge/parse-file\n(鉴权 + 15MB 校验)"]
    B --> C["doc-parser (:18083)\n按格式路由解析"]
    C --> C1["Word / Excel / 文本PDF\n标题树 + Markdown 表格"]
    C --> C2{"扫描页 / 内嵌图表 / 截图"}
    C2 -- "多模态读图 (默认)" --> VLM["本地 Ollama\nqwen2.5vl:3b\n看懂图表/流程并输出 Markdown 表+结论"]
    C2 -- "极速 OCR" --> OCR["本地 RapidOCR\nPP-OCRv4 ONNX 识别"]
    C1 --> D["前端 documentChunker.ts\n按标题与段落切分\n超大表格自动逐段补表头"]
    VLM --> D
    OCR --> D
    D --> E["教师预览/微调/勾选\n批量入库 agent_knowledge_rule"]
    E --> F["触发 /knowledge/sync\nOllama bge-m3 向量化写入 Milvus"]
    F --> G["提问时混合召回\nMilvus 语义 + LlamaIndex BM25 词法\n→ RRF 融合 → bge-reranker-v2-m3 精排\n→ 实时版本一致性校验"]
```

### 链路 E：向量数据库（Milvus）与 LlamaIndex 的深度协作设计

项目**同时使用了 Milvus（向量数据库）和 LlamaIndex（BM25 词法检索）**，并且刻意采用「**核心编排与权限归 TypeScript、向量存储归 Milvus、词法检索归 LlamaIndex、精排归本地 Reranker**」的解耦设计，而不是把整套 RAG 交给黑盒框架：

#### 1. 向量数据库：Milvus（`agent-runtime/src/retrieval/milvus-rule-index.ts`）
- **部署与接入方式**：通过 `infra/acceptance/compose.yaml` 提供本地 Milvus Standalone，由 TypeScript 适配层直接调用 Milvus **REST API v2**（`/v2/vectordb/collections/*`、`/entities/query`、`/entities/upsert`、`/entities/search`），配置环境变量 `KNOWLEDGE_RETRIEVAL_PROVIDER=milvus`、`MILVUS_BASE_URL`、`KNOWLEDGE_MIN_SCORE` 后启用。
- **只存向量，不存明文与权限**：Milvus 只保存 `{ id, workspaceId, vector }`，规则正文与工作区权限始终由 PostgreSQL / Spring Boot 唯一持有。
- **模型维度自动隔离**：Collection 名按 `teaching_rules_v1_<sha256([model, dimensions]).slice(0, 24)>` 自动生成（例如搭配 `Ollama bge-m3` 1024 维，`COSINE` 度量）；更换 Embedding 模型或维度时自动切换新 Collection，避免向量空间污染。
- **内容寻址主键（防脏读）**：每条规则的向量 ID 为 `sha256([workspaceId, rule.id, rule.updatedAt, rule.title, rule.content])`（64 位 hex `VarChar`）。规则只要被修改或停用，其哈希 ID 立即变化，旧向量自然落出过滤条件。
- **强租户隔离与强一致**：每次查询/检索强制携带 `workspaceId == "<uuid>" and id in [...]` 过滤条件与 `consistencyLevel: "Strong"`，并对返回结果做 `workspaceId`、ID 白名单和 `minScore` 阈值二次校验，异常时显式 fail-closed。
- **增量向量化**：同步或首次检索前先调用 `entities/query` 查询已存在的向量 ID，仅对缺失条目按每批 8 条调用 Ollama `bge-m3` 生成向量并 `entities/upsert`。

#### 2. LlamaIndex 的实际定位（`agent-runtime/scripts/llama_retrieval/` + `llama-retriever.ts`）
- **具体用到的组件**：Python 辅助服务 `llama_retrieval/bm25.py` 使用 **`llama_index.core.schema.TextNode`** 和 **`llama_index.retrievers.bm25.BM25Retriever`**。
- **工作流程**：
  1. TypeScript 侧先通过 `ruleTerms()` 对中文规则标题/正文与用户提问做词项提取；
  2. 通过 HTTP（`LLAMA_RETRIEVAL_URL`）将文档词项与查询词项发给 Python FastAPI 服务；
  3. 服务端使用 LlamaIndex `BM25Retriever.from_defaults(...)` 实时构建内存倒排索引并打分，**过滤掉 `score <= 0` 的零分结果**，按分数降序返回候选 ID；
  4. TypeScript 侧在 `knowledge-retrieval.ts` 中将 **Milvus 语义召回结果** 与 **LlamaIndex BM25 词法召回结果** 通过 **RRF（Reciprocal Rank Fusion）** 融合，再交给本地 `bge-reranker-v2-m3` 重排；若双路均为空，最多执行一次归一化词项恢复检索。
- **为什么没用 LlamaIndex 接管全链路？**
  - 教学规则涉及强租户隔离、实时启停一致性（`verify()` 校验）和确定性边界；仅把 LlamaIndex 聚焦在擅长的 BM25 检索与离线检索评测上，能避免框架黑盒带来的静默截断、隐式回退或权限穿透问题。

---

## 7. 工程韧性、安全与一致性设计

| 维度 | 具体实现机制 |
| :--- | :--- |
| **幂等与防重** | 前端请求带 `requestId` / `Idempotency-Key`；后端业务写入使用数据库唯一约束 + 事务；Agent 候选通过 `candidateKey(rootRequestId, kind, payload)` 保证重试不重复建单。 |
| **并发与防覆盖** | 课后确认、改课、取消、月度台账微调全部校验 `expectedVersion` 乐观锁；`agent_run` 使用工作区行锁 + 租约超时回收；可选 Redis 实现跨实例限流与会话互斥。 |
| **断点可恢复** | LangGraph 每步持久化 `ExecutionCheckpoint`（含 route、coordinator、graph、budget、preparation）；页面刷新或中断后支持安全核对状态、从上次进度继续或中止重试；非幂等工具结果未知时拒绝盲目重放。 |
| **安全与鉴权** | Cookie 会话 + `X-Requested-With: XMLHttpRequest` CSRF 校验；Agent 调用后端采用用户 Cookie + `TEACHING_AGENT_SERVICE_TOKEN` 双重校验；本地 Python 辅助服务（`18082` / `18083`）强制 `LocalOnlyMiddleware` 仅允许 `127.0.0.1` 访问。 |
| **RAG 防幻觉** | 知识库召回结果在返回前会执行 `verify()` 实时核对数据库当前版本与启停状态，防止引用已删除或过期规则；提示词明确约束规则库仅用于解释，不能覆盖后端确定性课酬计算。 |

---

## 8. 总结与演进建议

当前 `v0.2.0` 已经完成了受雇教师个人工作台的完整技术闭环：前端具备高辨识度的浅青毛玻璃体验与自然 C 端文案；后端具备严谨的课时/课酬确定性账务引擎；AI 侧覆盖了从多角色 LangGraph 编排、断点续跑、原地改写回退到本地多模态（`Qwen2.5-VL-3B`）+ 混合 RAG 的全链路工程实践。

后续若继续演进，建议优先聚焦三个方向：
1. **本地检索一键启停脚本化**：将 PostgreSQL、Spring Boot、Agent Runtime、Reranker、Doc Parser、Ollama 与前端整合为统一健康巡检脚本，降低多服务启动成本。
2. **向量库默认常驻联调**：按需开启 `infra/acceptance/compose.yaml` 中的 Milvus + Ollama `bge-m3`，让知识库默认运行在「语义 + 词法 + Rerank」满血混合模式。
3. **压测与移动端打包分发**：基于现有 Capacitor 7 Android 工程做真机弱网、长会话和离线提示专项验证。
