---
title: '2026 Agent 学习路线：框架退潮，工程上位'
description: '2026 年学 Agent 的顺序变了：先手写循环，再上上下文工程，然后 MCP 与评测。本文用一手资料梳理最新路线，以及它和 2024 年教程的五个关键差别。'
pubDate: 2026-11-22
category: 'AI 工程'
tags: ['Agent', '学习路线', 'Context Engineering', 'Evals', 'MCP']
series: 'Agent 工程 2026'
seriesOrder: 1
draft: false
---

> **Agent 工程 2026** 系列第 1 篇。本系列不重复「Agent 工程实战」里的 Loop、工具设计、StateGraph、持久化和 HITL，只讲 2026 年才成为主线、老教程普遍没覆盖的五件事：上下文工程、MCP、评测、安全与成本。

## 先说一个让人不舒服的事实

如果你现在收藏的 Agent 教程还是这个顺序：

```
LangChain → LangGraph → CrewAI → AutoGen → 多智能体协作 → 部署
```

那你学的是 2024 年的路线。它的问题不是"错了"，而是**重心错了**——先学框架 API，最后才碰评测和安全。结果就是你能做出漂亮的 Demo，但一上生产就露馅：循环失控、成本爆表、提示注入、改一处坏三处。

2026 年的主流顺序基本反过来：

```
LLM API → 手写 Agent Loop → 上下文工程 → Workflow / Agent 取舍
       → MCP → Evals → Guardrails → 上线观测
```

框架被挪到了中间，而且是**学会了底层机制之后再选**，而不是一上来就绑死。

这不是某个博主的个人偏好。连 Anthropic 自己那篇被无数教程引用的《[Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)》（2024-12-19），现在页面顶部都挂着一条更新提示：

> "Much of the tooling landscape described in this post has changed since December 2024. For our current approach, see how we built Claude Managed Agents and the Managed Agents documentation."

翻译过来就是：文中描述的很多工具生态已经变了，当前做法请看 Claude Managed Agents。一篇 2024 年的"权威指南"自己都承认过时了，而网上大量 2025 年的路线图还在逐字照抄它。

## 四阶段路线

我把 2026 年几种公开的路线（Anthropic 工程博客系列、langchain academy 课程结构、社区总结的 10/12 阶段路线）交叉比对后，归纳成四个阶段。注意这是**依赖顺序**，不是时间表——你可以边做边补。

| 阶段 | 主题 | 学完的标志 |
|------|------|-----------|
| **1. 基础与上下文** | LLM API、结构化输出、Prompt → Context engineering、token 预算、缓存 | 能说清"每次调用该给模型哪些 token"，而不是只会写 system prompt |
| **2. Agent 内核** | Tool calling、ReAct loop、State / Memory、先手写再上框架 | 能在不用框架的情况下写一个带终止条件的循环 |
| **3. 编排与协议** | Workflow vs Agent 的取舍、LangGraph 状态机、checkpoint、HITL、MCP、A2A（进阶） | 能判断一个任务该用固定流程还是自主 Agent，并给工具层做标准化 |
| **4. 生产化** | Evals、轨迹评分、Guardrails、Tracing、成本控制 | 有回归评测集、有失败轨迹可查、有成本上限 |

第 2 阶段你已经在本博客的「Agent 工程实战」系列里走完了（[为什么需要 Agent](/posts/agent-arch-01-why-agent/) → 第一个 Loop → 工具系统 → 结构化输出 → 上下文管理 → StateGraph → …）。本系列接的就是第 1 阶段后半段和第 4 阶段。

## 2026 年路线变了什么

### 1. Prompt Engineering → Context Engineering

Anthropic 在《[Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents)》（2025-09-29）里给了明确区分：

- **Prompt engineering**：怎么写和组织 LLM 指令，重点是 system prompt。
- **Context engineering**：在推理期间**筛选和维护**最优 token 集合的策略，包括系统指令、工具定义、MCP、外部数据、消息历史等一切会进入上下文的信息。

关键差异是：写 prompt 是一次性的离散任务，context engineering 是**每次调用都要重新做的迭代过程**。原文还提出了一个值得记住的现象——**context rot**：随着上下文 token 数增加，模型从上下文中准确召回信息的能力会下降。所以上下文不是越大越好，而是有限的"注意力预算"。

### 2. Evals 从"有空再做"变成独立阶段

《[Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)》（2026-01-09）把评测的术语和做法系统化了：task、trial、grader、transcript（轨迹）、outcome（环境最终状态）、eval harness、eval suite。

最值得记住的一条：**outcome 不等于 transcript 里的话**。订票 Agent 说"您的机票已订好"，这只是 transcript；数据库里有没有那条预订记录，才是 outcome。只看最终回答的评测，会漏掉 Agent 中途编造工具调用、跳过安全检查这类问题。

原文给的起步规模很务实：**20–50 个从真实失败中抽取的简单任务**就够。别一上来搞上千条 benchmark。

### 3. MCP 成了工具层的标准答案

MCP（Model Context Protocol）现在是连接 AI 应用与外部系统的开放标准，官方文档把它类比成"AI 应用的 USB-C 接口"。规范版本在 2026-07-28 仍有更新。

2024 年的教程教你给每个项目写一套自定义 tool schema；2026 年的做法是：**工具尽量做成 MCP server，Agent 侧只做 MCP client**。这样同一套工具可以被 Claude、ChatGPT、VS Code、Cursor 复用。

### 4. 状态机取代 `while true`

社区路线里有个很实在的说法：聊天循环在生产环境会崩，真实工作流需要确定性状态管理、检查点和崩溃恢复。LangGraph / Temporal 这类状态机编排的价值不在"画流程图好看"，而在于：

- 暂停后能从检查点恢复（HITL 审批可能等 3 天）
- 崩溃后不重复执行已完成步骤
- 循环和分支是显式的，不是藏在 `while True` 里

### 5. 安全与成本进主线

老教程的结尾通常是"部署上去就完事了"。2026 年的路线里，这两件事是独立阶段：

- **安全**：间接提示注入、工具投毒、最小权限、沙箱执行、PII 掩码、人类审批关卡。
- **成本**：语义缓存、模型分级路由、token 预算、成本熔断开关。Agent  workloads 的 API 账单跑起来非常快。

## 免费资源清单

这些都是一手或官方页面，我核过发布时间和免费政策：

| 资源 | 内容 | 费用 |
|------|------|------|
| [Hugging Face AI Agents Course](https://huggingface.co/learn/agents-course/unit0/introduction) | Agent Loop、smolagents、LlamaIndex、LangGraph、Evals | 免费，认证也免费 |
| [Microsoft AI Agents for Beginners](https://github.com/microsoft/ai-agents-for-beginners) | 18 课，工具、规划、记忆、Agentic RAG、安全 | 免费开源，多语言 |
| [Claude Academy](https://platform.claude.com/) | Claude API、Tool use、MCP（约 1h）、Evals（4 课） | 免费，部分有徽章 |
| [LangChain Academy — Intro to LangGraph](https://academy.langchain.com/courses/intro-to-langgraph) | 55 课 / 6h，State、Memory、HITL、部署 | 免费 |
| DeepLearning.AI — Agentic AI（Andrew Ng） | 9h55m，reflection、tool use、planning、multi-agent | 可免费旁听，证书要 Pro |
| [中文课程地图（2026-10-08）](https://blog.gitcode.com/98fd940e34dd413a642271cad64c7d54.html) | 11 门精选课 + 作品证据卡 | 免费 |

一个提醒：**别收集课程**。选一条走完，每阶段配一个小项目。社区里的共识很一致——手写三个能跑通闭环的 Agent，比看完十门课有用。

## 本系列目录

| 篇目 | 主题 | 解决什么问题 |
|------|------|-------------|
| **第 1 篇（本文）** | 2026 学习路线 | 知道该按什么顺序学，避开过时的 2024 路线 |
| 第 2 篇 | 上下文工程 | 上下文一长就失忆、变贵、变慢 |
| 第 3 篇 | MCP | 每个项目重复造工具接入层 |
| 第 4 篇 | Evals | Demo 能跑，但不知道上线会不会翻车 |
| 第 5 篇 | 安全与成本 | Agent 被注入攻击、账单失控 |

## 小结

2026 年的 Agent 学习，拼的不是"你用过几个框架"，而是四件事：能不能控制上下文、能不能标准化工具、能不能量化失败、能不能安全地花钱。框架 API 每年都在变，这四件事不会。

下一篇我们进入第一个真正的缺口：**上下文工程**——为什么把更多东西塞进上下文反而让 Agent 变笨，以及怎么给它做"注意力预算"。

---

**参考资料：**

- Anthropic, [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents), 2024-12-19（页面顶部已附更新提示）
- Anthropic, [Claude Managed Agents](https://www.anthropic.com/engineering/managed-agents) — 当前官方做法
- Anthropic, [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents), 2025-09-29
- Anthropic, [Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents), 2026-01-09
- [Model Context Protocol 官方文档](https://modelcontextprotocol.io/)
- [AI Agent Engineer Roadmap: Skills in Order](https://www.llms.blog/posts/ai-agent-engineer-roadmap-skills-in-order), 2026-11-09 — 阶段顺序与课程时长的聚合核验
