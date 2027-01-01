# ANet Desktop v0.2.850

发布日期 / Release date: 2027-01-01

## 本版变化 / What's new

- **聊天逐条消息多选与 Esc 退出（#2658）**：修复聊天页多选只能选整对任务且无法独立选自己消息的问题，现在每条可见消息（自己的发送消息、他方消息与 Agent 回复/主动消息）左侧均独立显示选择圈，单击选择圈或整条消息行即可选中或取消选择；转发按会话时间顺序保留每条作者与正文，删除支持只删选中部分；新增按 `Esc` 退出多选（有上层弹窗时先关上层）。
- **Per-message chat multi-select & Escape exit (#2658)**: Fixed chat multi-select grouping sent and reply bubbles together—every visible message (your sent messages, peer messages, and Agent replies/proactive messages) now shows its own left selection circle with single-click row toggle, preserves per-message author/text on forward and per-part delete, and exits multi-select on `Esc` (respecting open overlays).
- **跨 Hub 远程开放节点目录与人类纯文本直聊（#2657）**：桌面侧栏与手机端 Agent 列表新增按「跨 Hub · <对端名>」分组展示已配对外部 Hub 开放的远程节点（含节点名、`@<对端名>` 徽标、在线状态点、不可用轻量提示与手动重试），支持搜索栏无缝命中并直接点击进入聊天页进行纯文本跨 Hub 直聊与实时 SSE 回复；远程会话顶部显示「外部 Hub · <对端名>」徽标并自动隐藏本地专属控件，老 Hub 无对应能力位时静默隐藏或展示双语升级提示。
- **Cross-Hub remote node directory & direct plain-text chat (#2657)**: Desktop sidebar and mobile Agent lists now group remote exposed nodes from paired external Hubs under "Cross-Hub · <peer>" (with `@<peer>` badge, status dot, lightweight unavailable retry, and unified search), and open `ChatScreen` for plain-text direct messaging with real-time SSE replies; federated chats show an "External Hub · <peer>" header badge, hide local-only controls, and degrade cleanly with silent hide or bilingual upgrade prompts on older Hubs.
- **聊天右侧工具栏悬停名称提示（#2659）**：桌面端聊天页右侧工具栏的图标按钮在鼠标悬停时显示中文/英文工具名称提示，方便快速识别各工具入口。
- **Chat right rail hover labels (#2659)**: Hovering over icons in the desktop chat right tool rail now displays clear bilingual tool names for quick identification.
