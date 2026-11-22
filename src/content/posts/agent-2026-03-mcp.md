---
title: 'MCP：给 Agent 装上标准化的手'
description: 'MCP 正在成为 Agent 工具层的标准接口。本文用一个能跑的 MCP server 讲清 tools / resources / prompts 三类能力，以及权限范围与动态工具发现的工程取舍。'
pubDate: 2026-11-22
category: 'AI 工程'
tags: ['Agent', 'MCP', 'Tool Calling', '协议']
series: 'Agent 工程 2026'
seriesOrder: 3
draft: false
---

> **Agent 工程 2026** 系列第 3 篇。上一篇讲了上下文工程，其中一条原则是"工具描述也是上下文"。这一篇讲怎么把工具从项目里的私有代码，变成可复用的标准能力。

## 三个项目，三套重复的工具层

假设你手上有三个 Agent 项目：

1. 一个内部知识库问答 Agent——写了 `search_kb()`、`read_doc()`；
2. 一个代码审查 Agent——写了 `grep_code()`、`read_file()`；
3. 一个运维助手——写了 `query_db()`、`check_service()`。

三个项目各自定义了 tool schema、各自处理鉴权、各自写错误格式。更糟的是，如果你想让知识库 Agent 也能查数据库，得把 `query_db()` 的实现复制一遍，或者抽成一个内部包——然后维护三个版本。

这就是 MCP 要解决的问题。官方文档把它类比成**AI 应用的 USB-C 接口**：工具提供方按标准暴露能力，Agent 侧按标准连接，双方不需要为每个组合写适配代码。

MCP（Model Context Protocol）是开放标准，2026-07-28 仍有规范更新。目前 Claude、ChatGPT、VS Code、Cursor 都支持。

## 架构：谁是谁

```
AI 应用（Host）
    │
    ├── MCP Client ──── JSON-RPC ──── MCP Server A（文件系统）
    ├── MCP Client ──── JSON-RPC ──── MCP Server B（Postgres）
    └── MCP Client ──── JSON-RPC ──── MCP Server C（GitHub）
```

- **Host**：你的 Agent 应用，负责编排和上下文。
- **Client**：Host 内部的协议客户端，与 server 建立连接。
- **Server**：暴露能力的一方，可以提供三类东西：
  - **Tools**：可执行的函数（模型可以决定调用）。
  - **Resources**：可读的数据（由应用按需拉取）。
  - **Prompts**：可复用的提示词模板。

大多数教程只讲 tools，但 resources 和 prompts 同样重要——前者让你把"数据"和"动作"分开，后者让领域专家能在不改代码的情况下调整 Agent 行为。

## 实操：写一个 MCP server

用 Python SDK 的 FastMCP，几十行就能做一个真正可用的 server。先装依赖：

```bash
pip install mcp pydantic
```

`server.py`：

```python
from mcp.server.fastmcp import FastMCP
from pydantic import BaseModel, Field
import sqlite3

mcp = FastMCP("notes")

class SearchArgs(BaseModel):
    query: str = Field(min_length=1, max_length=100)
    limit: int = Field(default=5, ge=1, le=20)

@mcp.tool()
def search_notes(args: SearchArgs) -> str:
    """搜索本地笔记库。当你需要查找历史记录、技术决策或待办时调用。"""
    conn = sqlite3.connect("notes.db")
    rows = conn.execute(
        "SELECT title, body FROM notes WHERE body LIKE ? LIMIT ?",
        (f"%{args.query}%", args.limit),
    ).fetchall()
    conn.close()
    if not rows:
        return "未找到匹配笔记。可以尝试更短的关键词。"
    return "\n\n".join(f"## {title}\n{body}" for title, body in rows)

@mcp.resource("notes://recent")
def recent_notes() -> str:
    """最近 10 条笔记的标题与更新时间，供应用按需读取。"""
    conn = sqlite3.connect("notes.db")
    rows = conn.execute(
        "SELECT title, updated_at FROM notes ORDER BY updated_at DESC LIMIT 10"
    ).fetchall()
    conn.close()
    return "\n".join(f"- {title} ({ts})" for title, ts in rows)

@mcp.prompt()
def summarize_notes(topic: str) -> str:
    """把某个主题的笔记整理成结构化摘要。"""
    return f"""请阅读提供的笔记，按以下结构输出关于「{topic}」的摘要：
1. 已确认的事实
2. 不同意见或争议点
3. 待办事项
只使用笔记中的内容，不要补充外部知识。"""

if __name__ == "__main__":
    mcp.run()
```

几个细节值得说：

1. **Pydantic 约束不是摆设**。`min_length`、`ge`/`le` 会变成 JSON Schema 的一部分，模型看到的是带约束的参数定义，能显著减少乱填参数。
2. **docstring 就是工具描述**。这是模型判断"何时调用这个工具"的主要依据。参考上一篇的 just-in-time context 原则——描述里要写清使用时机，不只是"做什么"。
3. **空结果也要给有意义的提示**。"未找到匹配笔记。可以尝试更短的关键词"比空字符串强得多，它引导模型调整策略而不是卡住。

## 客户端：连上它

`client.py`：

```python
import asyncio
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

async def main():
    params = StdioServerParameters(
        command="python",
        args=["server.py"],
    )
    async with stdio_client(params) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()

            # 动态工具发现：不写死工具列表
            tools = await session.list_tools()
            print("可用工具:", [t.name for t in tools.tools])

            result = await session.call_tool(
                "search_notes",
                {"query": "MCP", "limit": 3},
            )
            print(result.content)

asyncio.run(main())
```

这里最关键的是 `list_tools()`——**动态工具发现**。Agent 不需要在代码里硬编码工具清单，连接建立后自己问 server"你有什么能力"。这让工具集的演进和 Agent 的代码解耦。

如果你的 Agent 用 OpenAI Agents SDK 或 LangGraph，通常不用直接写这段客户端代码——框架已经提供了 MCP 适配层。但理解底层流程很有必要，因为权限、超时、错误处理这些最终都要落到这一层。

## 工程取舍：MCP 不是银弹

| 维度 | 自定义工具函数 | MCP server |
|------|---------------|-----------|
| 开发成本 | 单项目内最低 | 多一次协议封装 |
| 复用性 | 差，复制粘贴 | 好，跨 Agent / IDE 复用 |
| 鉴权与权限 | 自己定 | 标准传输层 + 自己实现 scope |
| 动态发现 | 需手写注册表 | 协议原生支持 |
| 调试 | 直接断点 | 需要看 JSON-RPC 报文 |
| 适用场景 | 一次性 Demo、私有逻辑 | 团队共享、多 Agent 复用、外部集成 |

我的判断标准：**工具会被第二个消费者用到，就做成 MCP server；只服务一个 Agent 的一次性逻辑，直接写函数**。别为了"标准化"给每个小项目都套一层协议。

### 权限范围是最容易漏掉的部分

MCP 让工具接入变容易了，也让"给 Agent 太多权限"变容易了。几个必须提前想清楚的问题：

- 这个 server 暴露的是只读查询，还是包含写操作？
- 写操作需要什么级别的审批？（对应系列外的 HITL 设计）
- 工具参数里有没有能让 Agent 越权的字段（比如任意 SQL、任意文件路径）？
- server 运行在什么沙箱里，能不能访问外网？

社区路线里有个很实在的练习：**不用 wrapper SDK，从零写一个 MCP server 暴露本地 Postgres，自己处理鉴权和 scope**。做完一遍你就知道标准库帮你做了什么、没帮你做什么。

## 和上一篇的关系

回到上下文工程：一个 MCP server 暴露 30 个工具，意味着每次推理都要把 30 份工具描述塞进上下文。这直接吃掉注意力预算。

所以 MCP 实操里有一条经验：**按需暴露工具集，而不是把全部工具都连上**。可以按任务阶段动态连接不同的 server，或者在 client 侧做一层工具过滤，只把当前相关的 5–8 个工具给模型。这也是"动态工具发现"的另一面——发现之后还有一个"选哪些交给模型"的决策。

## 小结

MCP 在 2026 年的价值不是"新"，而是"标准"。它把工具层从每个 Agent 项目的私有代码，变成了可复用、可发现、跨客户端的基础设施。但协议标准化不等于安全标准化——权限、沙箱、审批仍然是你自己的责任，这也是本系列最后一篇的主题。

下一篇：**Evals——用评测证明你的 Agent 靠谱**。我们会用 Anthropic 2026 年的术语体系搭一个最小评测框架，重点看怎么给"轨迹"打分，而不只是看最终回答。

---

**参考资料：**

- [Model Context Protocol 官方文档](https://modelcontextprotocol.io/) — 规范、架构、SDK
- [MCP Python SDK](https://github.com/modelcontextprotocol/python-sdk) — FastMCP、ClientSession 用法
- Anthropic, [Introduction to Model Context Protocol](https://platform.claude.com/) — Claude Academy 免费课程，约 1 小时
- Anthropic, [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) — 工具描述与上下文预算的关系
- [Hugging Face MCP Course](https://huggingface.co/learn/mcp-course/unit0/introduction) — 与 Anthropic 合作制作，含实操与认证
