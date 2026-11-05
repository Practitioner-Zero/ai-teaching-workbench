# ADR-001：教师工作台使用独立项目仓库

- 状态：Accepted
- 日期：2026-08-10

## Context

现有 AgentFlow 同时承载 PR 工作流、知识雷达、Learning Hub 和桌面端，存在大量未提交修改及尚未解决的工作流可靠性问题。教师工作台拥有独立的排课、学生、义务课时、绩效课酬、隐私和 AI 写入安全契约。

## Decision

在 **D:\AI study plan\projects\05-ai-teaching-workbench** 建立独立 Git 仓库。现有项目只能复用经过审查、业务语义一致的思路或局部能力，不直接复制 workflow、trigger 或 persistence 实现。

## Consequences

- 产品状态、规格、源码和验证证据可以在同一仓库形成版本对应。
- 避免现有 AgentFlow 的职责和未提交状态继续扩散。
- 未来共享模型适配或基础设施时需要明确依赖方向，可能产生少量重复工作。
- 当前仓库在核心业务规则和首个可运行切片明确后搭建脚手架，不以流程文档状态作为编码门禁。
