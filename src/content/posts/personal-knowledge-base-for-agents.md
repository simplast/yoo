---
title: '给 Agent 用的个人知识库：五个推荐与选型依据'
description: '比较腾讯 ima、语雀、思源笔记、Khoj、AnythingLLM 五个个人知识库，覆盖 agent 接入、云端可达、数据位置、成本与适用场景。'
pubDate: 2026-12-26
updatedDate: 2026-12-26
category: 'AI 工程'
tags: ['知识库', 'Agent', 'MCP', 'RAG', '选型']
draft: false
---

个人知识库指存放笔记和文档、并支持检索与问答的库。给 agent 用的时候，还要多一条要求：agent 通过接口读写库里的内容。

这类接口目前有两个来源。一个是产品自己的 HTTP API。另一个是 MCP（Model Context Protocol）。MCP 定义模型调用外部工具和数据的方式，Claude Code、Codex、Cursor 都支持。本文按 agent 接入能力、数据位置和成本，比较 5 个个人知识库产品。5 个里有 3 个开源。

旧流程是人工复制文档，粘贴到聊天窗口让模型回答。文档多起来后，复制成本高，答案也没有出处。新流程是让 agent 连接知识库，自己检索、引用、写入。这个变化让知识库的接口和数据格式比编辑器功能更重要。

还有一个维度容易被忽略：云端可达。本文的云端可达指两件事之一：数据本身存在云端；本地服务能从外网访问。Hermes 和小龙虾（OpenClaw）常跑在云主机上，读不到你笔记本里的磁盘。云端 agent 要用的知识库，需要满足下面任一条件。数据存在云端，例如 ima 和语雀。本地服务有公网地址，例如思源、Khoj、AnythingLLM 的 Docker 版。

## 五个产品对比

| 产品 | 授权与部署 | 云端可达 | Agent 接入 | 价格 | 适合 |
| --- | --- | --- | --- | --- | --- |
| 腾讯 ima | 闭源；客户端加云端 | 是，数据存在腾讯云，多端同步 | 官方 Agent 接口和 skill 包；社区 MCP server | 个人版免费 | 微信资料多、不想运维 |
| 语雀 | 闭源；云端 | 是，数据存在阿里云 | 官方 MCP server（24 个工具）；开放 API | 0 / 99 / 299 元/年 | 技术文档、团队协作 |
| 思源笔记 | AGPL-3.0；本地加可选同步 | 需自建：暴露内核端口，或同步到服务器 | 内置 MCP 服务；内核 API 和 CLI | 软件免费，同步另计 | 数据自主、本地优先 |
| Khoj | AGPL-3.0；自托管 | 看部署位置：公网服务器可直连，本机不行 | 内置 agent；支持 MCP 工具；多客户端 | 自托管免费 | 笔记源多、要跨设备问答 |
| AnythingLLM | MIT；桌面或 Docker | 桌面版仅本机；Docker 部署到服务器可直连 | 内置 agent；兼容 MCP；HTTP API | 免费 | 快速搭私有 RAG 工作区 |

3 个开源方案的部署方式不同，维护责任相同。模型、embedding、备份和升级都由用户负责。使用云端模型时，文档片段会发给模型供应商。要完全离线，需要本地模型和本地 embedding。

## 1. 腾讯 ima：微信资料的入口

ima 是腾讯的 AI 知识库产品，有网页版、桌面客户端和小程序。它的主要入口是微信：公众号文章、聊天里的文件和微信收藏，都能直接存进知识库。

ima 接入混元大模型和 DeepSeek。知识库支持 PDF、Word、PPT、图片和网页链接的问答与摘要。笔记、知识库和搜索在同一套界面里，适合边收集边提问。

Agent 接入靠官方 Agent 接口。用户在 `ima.qq.com/agent-interface` 获取 API Key，再安装官方 skill 包（`ima-skills` zip）。安装后，模型能读笔记、写笔记、检索知识库和导入内容。社区也有第三方 MCP server，例如 `amberpepper/ima-mcp`，提供 20 多个工具。这些 server 包装同一套 OpenAPI。

限制有两条。ima 闭源，数据存在腾讯云。批量导出要走 Copilot 的导出技能，开放平台申请的 Key 可能缺少导出权限。要导出知识库时，使用 ima App 里 Copilot 会话的凭证。

适合：资料主要来自微信、不想维护服务器的人。

## 2. 语雀：结构化文档加官方 MCP

语雀是阿里的文档和知识库产品。它的结构是「个人空间 → 知识库 → 文档」，文档支持表格、代码块、流程图和画板。小记用来收碎片记录。

价格分三档。普通用户 0 元，每月新建 100 篇文稿，AI 助手每天 100 次。专业会员 99 元/年，文稿不限，AI 助手不限次数，知识库上限 1500 个。超级会员 299 元/年，附件和流量上限更高。

语雀提供官方 MCP server：`yuque/yuque-mcp-server`。它提供 24 个工具，覆盖搜索、知识库、文档、目录、小记和画板。安装命令如下：

```bash
claude mcp add yuque -- npx -y yuque-mcp --token=***
```

个人 API Token 属于超级会员权益。要接 MCP，需要开通 299 元/年这一档。文档正文默认返回 Markdown，也支持 Lake 和 HTML 格式。

适合：技术文档多、要团队协作、愿意为 API 付费的人。

## 3. 思源笔记：数据在本地的开源方案

思源笔记（SiYuan）是 AGPL-3.0 开源项目，采用本地优先设计。笔记存在本机的 Markdown 文件和工作空间里，不注册账号也能离线使用。它支持块级引用、PDF 标注、嵌入块、数据库视图和闪卡。端到端加密同步是可选项。

Agent 接入有两种方式。方式一是内置 MCP 服务，从 3.7.0 版开始提供 `/mcp` 端点。官方 WorkBuddy 连接器要求 3.8.11 版以上。方式二是内核 API 和 CLI，能在不启动界面的情况下读写数据，适合脚本和定时任务。

内核服务默认监听本机 6806 端口。云端 agent 要访问本机工作空间，需要把端口暴露到公网，并配置访问密码。

Docker 部署命令（执行前设置环境变量 `AuthCode`）：

```bash
export AuthCode='换成你的强密码'
docker run -d \
  -p 6806:6806 \
  -v ~/siyuan:/workspace \
  -e PUID=1000 -e PGID=1000 \
  b3log/siyuan serve --workspace=/workspace \
  --accessAuthCode="${AuthCode:?Set AuthCode}"
```

代价在运维。同步、备份、端口和访问控制都由用户负责。AGPL-3.0 还有一个约束：修改思源代码并通过网络对外提供服务时，需要公开修改后的源码。

适合：要求数据留在自己磁盘、愿意自己维护服务的人。

## 4. Khoj：把散落的笔记接成一个问答入口

Khoj 是 AGPL-3.0 开源项目，仓库有 3.8 万 star。它把笔记、文档和网页放在同一个检索索引里，支持语义搜索和问答。

Khoj 提供多个客户端：浏览器、Obsidian、Emacs、桌面和手机。它还支持自定义 agent 和 MCP 工具，并能按计划运行研究任务、发送邮件摘要。对已有 Obsidian 笔记库的人，Khoj 能直接读笔记内容。

Khoj 官方云服务在 2026-04-15 停止，现在只能自托管。Docker 部署分 4 步：

```bash
mkdir ~/.khoj && cd ~/.khoj
wget https://raw.githubusercontent.com/khoj-ai/khoj/master/docker-compose.yml
# 编辑 docker-compose.yml，设置 KHOJ_ADMIN_PASSWORD 和模型 API Key
docker compose up
```

启动后访问 `http://localhost:42110`，在 `/server/admin` 配置模型、认证和工具。也可以用 pip 安装，但需要 Python 3.11.5 至 3.12 和带 pgvector 的 PostgreSQL。

如果 Khoj 装在本机，云端 agent 无法直接访问。把 Khoj 部署在有公网地址的服务器上，云端 agent 才能连入。

适合：已经有 Obsidian 或 Emacs 笔记库、要跨设备问答和定时任务的人。

## 5. AnythingLLM：开箱可用的私有 RAG 工作区

AnythingLLM 是 MIT 开源项目，有桌面版（Windows、macOS、Linux）和 Docker 版。一个 Workspace 就是一个知识库，文档、对话和设置按 Workspace 隔离。

它默认用 LanceDB 做向量库，默认带本地 embedding，不需要另装向量数据库。模型支持 39 家供应商，包括 Ollama、LM Studio 和各家 API。Agent 功能包括网页浏览、自定义技能、MCP 连接、无代码 Agent Flow 和定时任务。

Docker 部署命令：

```bash
export STORAGE_LOCATION=$HOME/anythingllm
mkdir -p "$STORAGE_LOCATION" && touch "$STORAGE_LOCATION/.env"
docker run -d -p 3001:3001 --cap-add SYS_ADMIN \
  -v "$STORAGE_LOCATION:/app/server/storage" \
  -v "$STORAGE_LOCATION/.env:/app/server/.env" \
  -e STORAGE_DIR=/app/server/storage \
  mintplexlabs/anythingllm
```

多用户和权限管理只在 Docker 版提供，桌面版是单用户。桌面版的知识库只在本机。云端 agent 要访问，需要用 Docker 版部署到可访问的服务器。默认分块是 1000 字符，重叠 20 字符。中文长文档按这个参数切分，检索精度会下降，需要手动调分块大小。

适合：想用 10 分钟搭起私有 RAG 知识库、并接入 agent 的个人或小团队。

## 按需求选哪一个

| 需求 | 推荐 | 理由 |
| --- | --- | --- |
| 公众号、微信收藏资料多，不想运维 | ima | 微信入口顺，个人版免费 |
| 写技术文档，要结构化与协作 | 语雀 | 编辑器成熟，官方 MCP 覆盖 24 个工具 |
| 数据必须留在本机 | 思源笔记 | 本地优先，内置 MCP，AGPL 开源 |
| 云端 agent（Hermes、小龙虾）要直接访问 | ima 或语雀 | 数据在云端，API 和 MCP 随时可达 |
| 本地存数据，又要云端 agent 访问 | 思源、Khoj、AnythingLLM（Docker） | 自建公网入口并配置鉴权 |
| 已有 Obsidian 或 Emacs 笔记，要跨设备问答 | Khoj | 多客户端，支持 agent 和定时任务 |
| 要快速搭私有 RAG 工作区 | AnythingLLM | 桌面即用，自带向量库和 MCP |

语雀和思源可以组合使用：语雀写团队文档，思源存长期资产。先跑通一个库的检索，再决定是否迁移全部资料。迁移成本最高的是图片、附件和块引用，文本本身容易导出。用云端 agent 之前先确认库的外网可达性。本地库要先解决公网入口和鉴权，再谈功能与价格。

## 怎么验证一个库能给 agent 用

选型之前，用这 4 步实测，耗时约 15 分钟：

1. 用 agent 客户端连上 MCP 或 API。
2. 让 agent 列出最近 5 篇文档。
3. 让 agent 新建一条测试笔记，再读回正文。
4. 让 agent 检索一个中文短语，核对返回的来源。

4 项全部通过，才算可用的 agent 知识库。只通过问答、不能读写的库，只适合当搜索源。最后再做一次全量导出，确认迁移路径畅通。导出受限的产品，换模型或换工具时会被锁住。

## 没进前五的常见选项

- Obsidian：本地 Markdown，插件多，个人使用免费。本体闭源。agent 接入要装 Local REST API 插件和社区 MCP server。
- Open WebUI：自托管 AI 控制台，约 16.2 万 star。知识库是它的功能之一，更适合多人共享。许可证基于 BSD-3，附品牌保留条款。
- NotebookLM：Google 的封闭产品，按来源文档问答。数据在 Google，不能自托管。
- Dify 和 RAGFlow：团队级 RAG 平台，仓库分别约 16.4 万和 9.6 万 star。部署重，个人使用偏复杂。
- Mem0 和 Basic Memory：agent 记忆层，不属于文档知识库。Basic Memory 用 Markdown 存记忆，原生走 MCP。

## 选型结论

给 agent 用的知识库有 4 条判断标准。清单包括：agent 能不能稳定读写、云端 agent 能不能访问、数据在谁手里、维护要多少时间。先按这 4 条选一个，接上自己的 agent，再补资料。
