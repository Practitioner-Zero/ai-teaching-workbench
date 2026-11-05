# 教培教师工作台技术设计基线

> 版本：v0.1 · 日期：2026-08-12
>
> 本文只固定首个可运行纵向切片的技术边界。业务规则以 [mvp-prd.md](../product/mvp-prd.md) 为准；人工与 Agent 双入口原则以 [ADR-002](./ADR-002-human-ai-dual-entry.md) 为准。

## 1. 首个可运行切片

先完成一条能真实验收的链路：

```text
教师工作区初始化
→ 维护学生/科目
→ 人工新增单次课程
→ 查看日历与今日课程
→ 课后提交实际授课事实
→ 生成课时记录和可计算的绩效课酬
→ 查看自然月义务课时、绩效课时和课酬明细
```

周期排课、异常策略、班课费率配置、规则版本和 Agent 候选在这条链路稳定后接入；不为 Agent 单独建一套业务实现。

## 2. 总体结构

首版采用模块化单体，不拆微服务、事件总线或通用规则引擎：

```text
React + TypeScript PWA
        ↓ HTTP/JSON
Spring Boot 核心业务服务
  工作区 / 基础资料 / 排课 / 课后确认 / 薪资计算 / 统计
        ↓
关系数据库

TypeScript Agent Runtime
  解析意图 → 生成强类型候选 → 调用预览 → 教师确认后提交
```

- 前端和 Agent 都只能调用应用服务接口。
- 领域服务统一负责校验、状态、幂等、事务、审计和确定性计算。
- Agent 不直接访问 Repository、数据库或最终课酬字段。
- 服务端是业务数据唯一事实来源；PWA 缓存不能作为唯一数据源。

## 3. 后端模块边界

按业务模块组织 Spring Boot 包，先保持一个部署单元：

```text
workspace       工作区、时区、当前教师
catalog         学生、科目、常用班组
scheduling      单次/周期排课、冲突、课程场次
compensation    规则版本、课后确认、课时台账、绩效课酬、调整
statistics      日/周/月查询与自然月薪资摘要
agent           候选命令、预览、确认、执行记录
shared          ID、时间、金额、错误码、幂等和审计基础类型
```

依赖方向保持单向：Controller → Application → Domain → Persistence。Controller 不承载计算，Agent 适配层不绕过 Application。

## 4. 最小持久化模型

表名可按项目命名规范调整，但语义和关系保持稳定：

| 表 | 作用 | 关键约束 |
|---|---|---|
| `teacher_workspace` | 教师工作区、时区、每周起始日 | 一个教师一个工作区；所有业务表带 `workspace_id` |
| `student` | 学生身份与状态 | 姓名仅展示/搜索；业务引用使用稳定 ID |
| `subject` | 科目 | 工作区内名称唯一（忽略已停用冲突按实现约定） |
| `saved_group` / `saved_group_member` | 常用班组快捷选人 | 非排课前置条件 |
| `recurring_schedule` | 周期规则 | 只生成场次，不直接计课酬 |
| `lesson_session` | 日历与业务主对象 | 计划信息、授课形式、状态、乐观锁版本 |
| `lesson_participant` | 计划学生 | `(lesson_id, student_id)` 唯一 |
| `lesson_confirmation` | 教师提交的实际事实 | 同一场次最多一个当前有效确认；请求幂等键唯一 |
| `compensation_rule_version` | 版本化薪资规则 | 生效区间不可重叠；规则快照不可变 |
| `outcome_policy` | 异常结果双策略 | `(rule_version_id, outcome_code)` 唯一 |
| `group_rate_band` | 班课人数费率档位 | 人数区间不可重叠；金额为人民币分 |
| `work_hour_record` | 课时计算快照 | 计划/实际/采用分钟、义务分钟、绩效分钟、规则版本 |
| `performance_pay_entry` | 绩效课酬台账 | 可因费率缺失阻塞，但不丢失课时事实 |
| `salary_month` | 自然月底薪状态与候选 | `(workspace_id, month)` 唯一 |
| `accounting_adjustment` | 追加式调整/撤销 | 原记录不覆盖；必须有原因和前后结果 |
| `agent_command_candidate` | Agent 候选与执行审计 | 候选、确认、执行、失败、过期和幂等信息 |

课时台账和课酬台账必须分开：班课费率缺失时保留课程事实与课时记录，但阻止绩效课酬计算。统计从当前有效台账查询，不维护第二份可被静默改写的汇总事实。

金额使用整数人民币分；时长使用整数分钟；ID 使用 UUID。时间按工作区时区计算自然月，数据库统一保存带时区的时间戳。

## 5. 核心状态与计算约束

### 5.1 课程

```text
已排课 → 待确认 → 已确认
       ↘ 已取消
待确认 → 异常待处理 → 已确认
```

“已取消排课”与课后结果为“取消”不是同一状态：前者没有课后事实，后者是已发生事实，按异常策略计算。

### 5.2 确认计算顺序

1. 校验工作区、课程版本、当前状态和幂等键。
2. 校验实际结果、实际分钟、到课名单和教师确认人数。
3. 按工作区时区确定自然月，并保存 `accounting_occurred_at`：有实际开始时间取实际时间，否则取计划开始时间。
4. 按实际发生时间匹配唯一有效规则版本。
5. 选择计划/实际分钟，执行有限折算、取整和舍入，得到整数计课分钟。
6. 应用正常/异常结果策略；缺失策略进入明确待处理状态，不猜测。
7. 锁定对应 `salary_month`，按 `accounting_occurred_at, lesson_id` 稳定顺序累计有效分钟。
8. 按临界值策略分配义务分钟与绩效分钟。
9. 按人数口径确定计酬人数；1 对 1 用固定费率，班课必须唯一命中费率档位。
10. 用整数分钟和人民币分计算绩效课酬；缺失档位只阻塞课酬，不删除课时事实。
11. 同一事务写入确认事实、课时快照、课酬台账和受影响的自然月查询结果。

首版实现前必须把以下契约写进枚举/校验测试：异常“只产生绩效不计义务”如何处理、整节临界策略的定义、晚确认早发生课程的重排范围、规则生效日期限制、金额舍入和底薪是否允许为负。不能由前端或模型自行决定。

### 5.3 首版默认契约

以下规则已经确认，首版实现和测试统一采用：

- 包含底薪或义务课时目标的规则版本只能从自然月首日生效；仅调整绩效费率的版本允许月中生效。
- 异常策略配置为“不计义务、允许绩效”时，本节有效分钟全部进入绩效分钟，不填补义务课时缺口。
- 跨义务临界值默认按分钟拆分；“整节归义务”时整节有效分钟只计义务、不产生绩效；“整节归绩效”时整节有效分钟只计绩效、不填补义务缺口；“人工确认”时阻塞该节最终计算。
- 晚确认一节较早发生的课程时，执行前展示对该自然月后续课程的影响；确认后以追加调整记录重算受影响后缀，不覆盖原台账。
- 单节绩效课酬按 `绩效分钟 × 小时费率分 ÷ 60` 计算，并使用 `HALF_UP` 四舍五入到人民币分。
- 按比例或缺口扣减形成的底薪候选最低为 0，不产生负底薪。
- 达到义务课时目标时自动确认全额底薪；未达到目标时进入“底薪待确认”。
- 没有实际开始时间的课程以计划开始时间作为 `accounting_occurred_at`；同一时刻按课程稳定 ID 排序。

## 6. 人工与 Agent 共用契约

人工表单和 Agent 工具最终转换为同一组强类型命令：

```text
CreateLessonCommand
ConfirmLessonFactsCommand
ChangeCompensationRuleCommand
CreateAccountingAdjustmentCommand
```

应用服务至少提供：

```text
schedule.preview / schedule.execute
lesson-confirmation.preview / lesson-confirmation.execute
compensation-rule.preview / compensation-rule.execute
adjustment.preview / adjustment.execute
statistics.query
```

写入接口统一要求：

- `Idempotency-Key`，服务端持久化并返回同一结果。
- `expectedVersion` 或等价乐观锁字段，防止页面过期覆盖。
- 预览返回字段级差异、适用规则版本、影响范围、阻塞原因和确定性计算结果。
- 执行前重新校验候选版本与业务状态，不能直接信任旧预览。

Agent 只能解析意图、消歧、追问、生成候选和解释预览；不能自行决定学生身份、冲突处理、规则版本、人数档位、义务/绩效分钟或金额，也不能直接写数据库。

## 7. 首个后端 API 草案

接口路径仅作为实现起点，落地时以 Controller DTO 和 OpenAPI 为事实来源：

| 方法 | 路径 | 用途 |
|---|---|---|
| `POST` | `/api/workspace` | 初始化教师工作区 |
| `GET` | `/api/dashboard?range=today` | 首页摘要与待处理项 |
| `GET` | `/api/calendar?from=&to=` | 日历课程 |
| `POST` | `/api/lessons/preview` | 预览人工/Agent 排课 |
| `POST` | `/api/lessons` | 确认创建课程 |
| `POST` | `/api/lessons/{id}/confirmation/preview` | 预览课后事实与计算结果 |
| `POST` | `/api/lessons/{id}/confirmation` | 提交课后确认 |
| `GET` | `/api/salary-months/{yyyy-MM}` | 自然月摘要与状态 |
| `GET` | `/api/salary-months/{yyyy-MM}/details` | 课程、课时、课酬明细 |
| `GET/PUT` | `/api/compensation-rules/current` | 查看/提交规则候选 |
| `POST` | `/api/compensation-rules/{candidateId}/execute` | 教师确认规则版本 |
| `POST` | `/api/adjustments/preview` | 预览单次调整 |
| `POST` | `/api/adjustments` | 确认单次调整 |

统一错误结构：

```json
{
  "code": "COMPENSATION_RATE_BAND_MISSING",
  "message": "当前实际到课人数没有唯一匹配的班课费率档位",
  "details": { "lessonId": "...", "headcount": 6 },
  "traceId": "..."
}
```

错误码必须表达业务语义；前端不得通过中文文案反推状态。常见错误包括课程冲突、状态已变化、重复提交、规则缺失、费率档位重叠、异常策略缺失、候选已过期和权限越界。

## 8. 前端实现边界

React 页面只负责展示状态、收集事实、调用 API 和刷新查询，不实现课时/课酬公式。建议按页面域组织：

```text
features/
  dashboard/
  calendar/
  lessons/
  students/
  compensation/
  statistics/
  agent/
```

每个写入页面必须处理 loading、空态、错误、表单校验、重复提交、成功刷新和过期数据；视觉令牌从 Pencil 主题抽取为 CSS 变量，装饰资源放在独立 `DecorLayer`，不得影响业务点击区域。

## 9. 第一阶段验证

先实现领域计算器和不依赖 HTTP 的单元测试，再接数据库和 API：

1. 1 对 1 正常完成：义务未满，不产生绩效。
2. 自然月跨义务临界值：按分钟拆分，绩效费率正确。
3. 班课按实际到课人数命中费率档位；缺失/重叠档位阻止课酬但保留课时。
4. 异常结果无策略进入待处理；双策略确认后按版本生效。
5. 重复确认幂等；已确认记录只能追加调整，不能覆盖。
6. 人工命令和 Agent 候选执行结果一致。

验证区分：计算器单测通过不等于 API 联调通过；构建通过不等于真实业务闭环通过。

## 10. 暂不实现

- 学生课包、收款、退款、机构工资条和多教师协同。
- 任意公式、脚本化薪资规则、多 Agent 和复杂 RAG。
- 离线写入作为事实来源、自动发布和生产部署。
