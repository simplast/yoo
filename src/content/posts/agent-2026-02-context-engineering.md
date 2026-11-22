---
title: '上下文工程：Prompt 之后的真正战场'
description: '上下文不是越大越好。本文解释 context rot 和注意力预算，并用代码演示 token 预算、工具结果清理、即时检索、结构化笔记四种上下文工程手段。'
pubDate: 2026-11-22
category: 'AI 工程'
tags: ['Agent', 'Context Engineering', 'Token', 'Prompt']
series: 'Agent 工程 2026'
seriesOrder: 2
draft: false
---

> **Agent 工程 2026** 系列第 2 篇。上一篇给出了 2026 年的四阶段路线，这一篇讲其中最容易被低估的一环：决定每次调用到底给模型看什么。

## 一个熟悉的现象

你写了一个代码审查 Agent。前几轮它表现很好：读文件、查测试、给出准确的修改建议。跑到第 20 轮，它开始重复问已经问过的问题，忽略了你三条消息前明确说过的约束，最后给出的方案和用户需求完全对不上。

你的第一反应可能是"模型不行"，于是换更大的模型、换更贵的 API。结果改善有限。

真正的原因往往更简单：**上下文里塞了太多东西，模型找不到重点了。**

Anthropic 把这个现象叫 **context rot**——随着上下文 token 数增长，模型从上下文中准确召回信息的能力下降。这不是某个模型的 bug，而是架构层面的约束：transformer 里 n 个 token 之间会产生 n² 个成对关系，上下文越长，模型捕捉这些关系的能力就越被摊薄。原文的描述很准确：这是一个性能**梯度**，不是断崖——模型在长上下文下依然有能力，但检索精度和长程推理的准确度会下降。

所以上下文是**有限的注意力预算**，不是免费的白板。

## Context engineering 到底是什么

Anthropic 在 2025-09-29 的文章里给了定义，我认为值得整段记住：

> Context engineering refers to the set of strategies for curating and maintaining the optimal set of tokens (information) during LLM inference, including all the other information that may land there outside of the prompts.

对照一下两个概念：

| 维度 | Prompt engineering | Context engineering |
|------|-------------------|---------------------|
| 关注点 | 怎么写出好的指令 | 每次推理时，哪些信息该进入上下文 |
| 工作性质 | 离散任务，写一次 | 迭代过程，每次调用都重新决定 |
| 作用范围 | 主要是 system prompt | 系统指令、工具定义、MCP、外部数据、消息历史 |
| 核心问题 | "这句话怎么说更清楚" | "这些 token 值不值得占位置" |

一句话概括指导原则（原文的原话）：**找到能最大化目标达成概率的最小高信噪比 token 集合**。

听起来像废话，但落地时有几个非常具体的手段。

## 手段一：System prompt 的"正确高度"

Anthropic 观察到两个常见失败模式：

- **过高**：把复杂 brittle 的逻辑硬编码进 prompt，试图精确控制 Agent 每一步行为。结果系统脆弱、维护困难。
- **过低**：只给模糊的高层指令，缺少具体上下文，模型只能猜。

正确做法是把 system prompt 写得**极其清晰、语言简单**，但保持在合适的抽象层级——描述目标和约束，不要穷举每一种情况的处理分支。

一个实际可操作的判断方法：如果你的 system prompt 里有超过 3 层嵌套的 if/else 描述，大概率应该把它移到代码里的 workflow 判断，或者移到工具的错误信息里，而不是让模型在每次推理时重新理解这套规则。

## 手段二：清理工具结果

这是性价比最高的优化。工具在messages 历史深处返回的原始结果——比如一次搜索返回的 10KB JSON——Agent 在第 15 轮还要它做什么？

Anthropic 明确把这个叫 **low-hanging superfluous content**，并提到 Claude Developer Platform 已经把 tool result clearing 做成了平台功能。自己实现也很简单：

```python
TOOL_RESULT_BUDGET = 4000  # 单条工具结果保留的字符数上限

def compact_tool_results(messages: list[dict]) -> list[dict]:
    """把历史中过长的工具结果替换成摘要，保留最近一轮不变。"""
    last_tool_index = max(
        (i for i, m in enumerate(messages) if m.get("role") == "tool"),
        default=-1,
    )
    for i, msg in enumerate(messages):
        if msg.get("role") != "tool" or i == last_tool_index:
            continue
        content = msg["content"]
        if len(content) > TOOL_RESULT_BUDGET:
            msg["content"] = (
                content[:TOOL_RESULT_BUDGET]
                + f"\n...[已截断 {len(content) - TOOL_RESULT_BUDGET} 字符，工具调用 {msg.get('tool_call_id')}]"
            )
    return messages
```

注意我保留了**最近一条**完整结果——Agent 下一轮大概率还要用它。这是个很重要的细节：压缩要有时间局部性，不能一刀切。

## 手段三：即时检索，而非预先塞满

早期 RAG 的做法是：任务开始时把可能相关的文档全检索出来塞进上下文。Agent 场景下这种做法很浪费——大部分内容用不上，却一直占着注意力预算。

Anthropic 推荐的思路是 **just-in-time context**：让 Agent 自己决定什么时候需要什么信息。具体做法是提供轻量工具（比如 `search_docs`、`grep_code`），让模型在需要时主动取用；上下文里只保留工具定义，不保留文档全文。

这和 agent-arch 系列里讲的 RAG 不冲突，只是把"检索发生在什么时候"的决策权交给了模型。例子：

```python
TOOLS = [
    {
        "name": "search_docs",
        "description": "搜索项目文档。当你需要确认某个 API 的用法、配置项或历史决策时调用。",
        "parameters": {"query": "string"},
    },
    {
        "name": "read_file",
        "description": "读取指定文件的完整内容。仅在 search_docs 定位到具体文件后调用。",
        "parameters": {"path": "string"},
    },
]
```

工具描述里写清**什么时候该调用**，本身就是上下文工程的一部分。

## 手段四：结构化笔记

Agent 跨几十轮工具调用后，关键信息很容易丢失。一个极其简单但有效的模式：让 Agent 维护一个 `NOTES.md`（或内存中的结构化字典），定期把进展、已确认的事实、待办写进去；后续轮次只把笔记摘要注入上下文。

Claude Code 创建 to-do list 就是这个模式。Anthropic 提到更极端的例子：用 Claude 玩 Pokémon 时，Agent 在没有被提示记忆结构的情况下，自己维护了精确的计数（"过去 1234 步一直在 1 号道路练级，皮卡丘从 8 级升到 10 级"）、地图和战斗策略笔记，在上下文重置后靠读自己的笔记继续了数小时的训练流程。

一个简单的实现：

```python
from dataclasses import dataclass, field

@dataclass
class AgentNotes:
    confirmed_facts: list[str] = field(default_factory=list)
    decisions: list[str] = field(default_factory=list)
    open_questions: list[str] = field(default_factory=list)

    def to_context(self, max_chars: int = 1200) -> str:
        blocks = [
            ("已确认事实", self.confirmed_facts),
            ("已做决策", self.decisions),
            ("待解决问题", self.open_questions),
        ]
        parts = []
        for title, items in blocks:
            if items:
                parts.append(f"[{title}]\n" + "\n".join(f"- {x}" for x in items))
        text = "\n\n".join(parts)
        return text[:max_chars]

def build_context(user_input: str, messages: list, notes: AgentNotes) -> list:
    return [
        {"role": "system", "content": "工作笔记（由你维护，可能不完整）：\n" + notes.to_context()},
        *compact_tool_results(messages),
        {"role": "user", "content": user_input},
    ]
```

每轮结束后，让模型顺手更新一次 notes（可以是一个专门的 `update_notes` 工具，也可以从它的输出里解析）。这个模式在长任务上的效果，比单纯加大上下文窗口好得多。

## 手段五：子 Agent 隔离

当任务涉及大量探索（比如"在整个代码库里找出所有用到旧 API 的地方"），不要让主 Agent 把探索过程全塞进自己的上下文。做法是派一个子 Agent 去做，它可以用掉几万 token，但只返回 1000–2000 token 的浓缩结论。

Anthropic 给出的取舍建议：

| 场景 | 推荐手段 |
|------|---------|
| 需要大量来回对话的任务 | 压缩（compaction） |
| 有清晰里程碑的迭代开发 | 结构化笔记 |
| 复杂研究、并行探索收益高 | 子 Agent 架构 |

## 一个完整的上下文组装器

把上面几件事串起来，核心逻辑其实就是一个函数：

```python
def assemble_context(
    *,
    system_prompt: str,
    user_input: str,
    history: list[dict],
    notes: AgentNotes | None = None,
    max_history_chars: int = 12000,
) -> list[dict]:
    """每轮调用模型前，重新组装一次上下文。"""
    messages = compact_tool_results(list(history))

    # 从后往前保留，确保最近的对话优先
    kept: list[dict] = []
    total = 0
    for msg in reversed(messages):
        size = len(str(msg.get("content", "")))
        if total + size > max_history_chars and kept:
            break
        kept.append(msg)
        total += size
    kept.reverse()

    ctx = [{"role": "system", "content": system_prompt}]
    if notes:
        ctx.append({
            "role": "system",
            "content": "工作笔记：\n" + notes.to_context(),
        })
    ctx.extend(kept)
    ctx.append({"role": "user", "content": user_input})
    return ctx
```

这就是 context engineering 的日常形态：**不是改 prompt，是写组装上下文的代码**。

## 小结

| 手段 | 解决什么 | 代价 |
|------|---------|------|
| 清晰的 system prompt | 指令被淹没 | 需要反复调试措辞 |
| 工具结果清理 | 历史里的垃圾数据 | 可能丢掉早期重要结果 |
| 即时检索 | 预先塞满无用文档 | 多几轮工具调用 |
| 结构化笔记 | 长任务失忆 | 需要维护笔记更新逻辑 |
| 子 Agent 隔离 | 探索过程污染上下文 | 实现复杂度上升 |

还有一条贯穿所有手段的原则：**工具本身的描述也是上下文**。一个描述含糊、参数冗余的工具，会在每次调用时浪费 token。这也是下一篇要讲 MCP 时我们会重新遇到的问题。

下一篇：**MCP——给 Agent 装上标准化的手**。我们会写一个真正能跑的 MCP server，并讨论为什么"工具标准化"在 2026 年变成了必选项。

---

**参考资料：**

- Anthropic, [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents), 2025-09-29 — context rot、注意力预算、工具结果清理、结构化笔记、子 Agent 架构
- Anthropic, [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents), 2024-12-19 — "从最简单方案开始"的原则
- [Claude 上下文与记忆管理 cookbook](https://platform.claude.com/)
- 本博客「Agent 工程实战」系列第 5 篇：[Agent 的上下文管理：当对话越来越长](/posts/agent-arch-05-context-management/)
