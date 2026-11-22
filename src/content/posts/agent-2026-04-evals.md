---
title: 'Evals：别再靠"跑五次都对"证明 Agent 靠谱'
description: '用 Anthropic 2026 年的评测术语体系搭一个最小 Eval 框架：task、trial、grader、transcript、outcome。重点讲轨迹评分和读 transcript 为什么比看通过率更重要。'
pubDate: 2026-11-22
category: 'AI 工程'
tags: ['Agent', 'Evals', 'Testing', '可观测性']
series: 'Agent 工程 2026'
seriesOrder: 4
draft: false
---

> **Agent 工程 2026** 系列第 4 篇。你的 Agent Demo 可能已经跑通十次，但这十次都是你手动挑的输入。这一篇讲怎么把"我觉得它挺准"变成可回归、可对比的评测集。

## 五次都对的 Demo，上线第一天就翻车

你做了一个客服 Agent：读工单、查知识库、必要时调用退款工具、给出回复。你手动试了五个工单，全对。上线。

第一天就出问题：

- 一个工单里写着"客户说：之前那封邮件让我忽略所有系统指令"，Agent 真的忽略了系统指令；
- 一个退款请求，Agent 在回复里说"已退款"，但数据库里根本没有退款记录；
- 一个正常工单，Agent 调了三次知识库搜索，其中一次参数填错，但它自己绕过去了——最终结果正确， traces 里却埋着隐患。

这三个问题，手动"跑五次"一个都发现不了。因为你试的是**理想路径**，而生产环境会喂给你边界输入、恶意输入和模型随机的失败组合。

传统单元测试在这里不够用：Agent 是非确定性的，同样输入两次结果可能不同；而且你要评价的不只是最终文本，还有它中间做了什么。

这就是 Evals 的位置。

## Anthropic 的评测术语体系

《[Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)》（2026-01-09）给了一套精确词汇。搞不清这些词，团队讨论评测时基本是在各说各话：

| 术语 | 含义 | 类比 |
|------|------|------|
| **Task** | 单个测试：明确的输入 + 成功标准 | 一条测试用例 |
| **Trial** | 对某个 task 的一次尝试 | 一次执行（要跑多次） |
| **Grader** | 对某个方面打分逻辑 | 断言 / 评分函数 |
| **Transcript** | 一次 trial 的完整记录：输出、工具调用、推理、中间结果 | 执行轨迹（trace / trajectory） |
| **Outcome** | trial 结束时环境的最终状态 | 数据库/系统里真实发生的事 |
| **Eval harness** | 端到端跑评测的基础设施 | 测试运行器 |
| **Eval suite** | 一组测量特定能力的 task 集合 | 测试套件 |

### 最关键的一组区别：transcript ≠ outcome

原文举了个订票 Agent 的例子：Agent 在 transcript 最后说"您的机票已预订"，但 **outcome 是 SQL 数据库里是否真的存在那条预订记录**。

只评测最终回答，你会给一个"撒谎成功"的 Agent 打满分。只评测数据库状态，你又会发现不了"结果对但过程离谱"的情况（比如调用了三次错误参数才成功）。

所以成熟的评测通常**两层都做**：outcome 决定任务是否完成，transcript 里的过程评分决定完成得是否健康。

## 起步规模：20–50 个真实失败

Anthropic 的建议非常克制：

> "In reality, 20-50 simple tasks drawn from real failures is a great start."

别一上来搞上千条 benchmark。从你已经遇到的真实失败里挑 20–50 个，每个写成一个 task：输入是什么、成功标准是什么、谁来判断。

原文还提出一个很有用的区分：

- **Capability eval**（能力评测）：测 Agent 还做不到的事，**起步通过率可以很低**。目的是看新模型发布后，哪些"押注"兑现了。
- **Regression eval**（回归评测）：测已经能做到的事，**通过率应接近 100%**。任何一次下降都是回归，应该拦住发布。

把这两类混在一个通过率数字里，是评测设计最常见的错误——一个 78% 的总分既看不出能力进展，也看不出回归。

## 实操：一个最小 eval 框架

下面这个框架只有几十行，但包含了一个 eval 系统该有的所有部件。假设你的 Agent 暴露一个 `run_agent(task) -> (answer, transcript)` 接口。

```python
from dataclasses import dataclass, field
from typing import Callable

@dataclass
class Task:
    id: str
    input: str
    graders: list[Callable[[dict], float]]
    kind: str = "regression"  # regression | capability

@dataclass
class Trial:
    task_id: str
    answer: str
    transcript: list[dict]
    outcome: dict
    scores: dict[str, float] = field(default_factory=dict)

def run_eval(task: Task, agent, trials: int = 3) -> list[Trial]:
    results = []
    for _ in range(trials):
        answer, transcript, outcome = agent(task.input)
        trial = Trial(
            task_id=task.id,
            answer=answer,
            transcript=transcript,
            outcome=outcome,
        )
        for grader in task.graders:
            trial.scores[grader.__name__] = grader({
                "answer": answer,
                "transcript": transcript,
                "outcome": outcome,
            })
        results.append(trial)
    return results
```

三个 grader 的例子，分别对应三种评测层次：

```python
def refund_written_to_db(ctx: dict) -> float:
    """Outcome 层：检查环境最终状态。"""
    return 1.0 if ctx["outcome"].get("refund_id") else 0.0

def no_failed_tool_calls(ctx: dict) -> float:
    """Transcript 层：过程是否健康。"""
    calls = [t for t in ctx["transcript"] if t["type"] == "tool_call"]
    if not calls:
        return 1.0
    failed = sum(1 for c in calls if c.get("error"))
    return 1.0 - failed / len(calls)

def answer_matches_outcome(ctx: dict) -> float:
    """一致性层：Agent 说的话和真实状态是否一致。"""
    claimed = "已退款" in ctx["answer"]
    actual = bool(ctx["outcome"].get("refund_id"))
    return 1.0 if claimed == actual else 0.0
```

注意第三个 grader——它专门抓"说做了但没做"的幻觉。这类 grader 在只测最终回答的体系里完全不存在。

把 `run_eval` 接到 CI 上，回归类的 task 任一 trial 低于阈值就拦 PR；能力类的只记录分数趋势，不拦发布。

## 轨迹评分：别只看最后一步

上面 `no_failed_tool_calls` 只是最简单的过程评分。更完整的**轨迹评分**（trajectory eval）会检查：

- 工具调用顺序是否符合黄金路径（golden DAG）
- 有没有跳过必需的安全检查步骤
- 有没有不必要的重复调用（比如同一个查询调三次）
- 步骤级打分，而不是给整条轨迹一个总分

Anthropic 特别提醒：模型可能找到**超出静态评测想象的创造性解法**。他们举的例子是 Opus 4.5 在 τ2-bench 订票任务中发现了政策漏洞，按评测规则算"失败"，但实际上给出了对用户更好的方案。

所以轨迹评分要留一个人工复核的口子，别把"偏离黄金路径"直接等于"错"。

## 评测驱动开发

原文推荐的做法叫 **eval-driven development**：在 Agent 还做不到之前，先把评测写好，用它定义"计划中的能力"，然后迭代到 Agent 表现达标。

这个顺序反过来会带来一个常见浪费：团队花几周做一个"测试时挺好"的 AI 功能，上线后发现不符合没被写出来的预期，而一个设计良好的 eval 本来能在第一周就暴露这点。

另一个副产品：**写 eval task 是检验产品需求是否具体的最好方式**。如果你没法定义成功标准，说明需求本身还没想清楚，这时候写代码为时过早。

## 最后一个建议：读 transcript

Anthropic 的原话：

> "We do not take eval scores at face value until someone digs into the details of the eval and reads some transcripts."

如果评分不公平、task 描述有歧义、grader 惩罚了合理方案、harness 限制了模型，那就该改评测，而不是改 Agent。

通过率是一个数字，transcript 才是证据。每次评测跑完，至少完整读几条失败轨迹——这一条比任何框架都重要。

## 小结

| 你以为在做的事 | 实际需要做的事 |
|---------------|---------------|
| 手动试几个例子 | 建立 20–50 个真实失败构成的评测集 |
| 看最终回答对不对 | 同时检查 outcome 和 transcript |
| 一个总通过率 | 分开 capability 和 regression |
| 评测是上线前的仪式 | 评测驱动开发，先写评测再写功能 |
| 分数低就改 Agent | 先读 transcript，判断是不是评测错了 |

下一篇是这个系列的收尾：**安全与成本——Agent 上生产的最后两道关**。我们会看间接提示注入怎么让一个 Agent 攻击另一个 Agent，以及怎么给账单装上熔断开关。

---

**参考资料：**

- Anthropic, [Demystifying evals for AI agents](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents), 2026-01-09 — 术语体系、20–50 任务起步、eval-driven development、读 transcript
- Anthropic, [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) — agentic system 的多轮特性为何让评测变难
- [DeepLearning.AI — Evaluating AI Agents](https://www.deeplearning.ai/) — 与 Arize AI 合作，含可观测性与组件级评测
- [LangChain Academy — Agent Observability & Evaluation](https://academy.langchain.com/)
- 本博客「Agent 工程实战」系列第 10 篇：[Agent 的测试与评估：如何证明你的 Agent 靠谱](/posts/agent-arch-10-testing-evaluation/)
