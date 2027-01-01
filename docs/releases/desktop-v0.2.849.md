# ANet Desktop v0.2.849

发布日期 / Release date: 2027-01-01

## 本版变化 / What's new

- **聊天信息页单节点跨 Hub 联邦白名单（#2655）**：管理员打开任意节点的「聊天信息」页即可在顶部卡片直接查看并配置该节点在各已建联外部 Hub 的「对外开放」与「允许外发」开关，保存前自动基于最新对端白名单仅增删当前节点，避免覆盖其他节点配置；老 Hub、未启用联邦或普通成员自动隐藏。
- **Per-node Cross-Hub Federation whitelist in Chat Info (#2655)**: Admins can now view and toggle a node's inbound ("Expose inbound") and outbound ("Allow outbound") permissions across paired external Hubs directly from its Chat Info card, refreshing the latest peer whitelist before each change so other nodes are never overwritten; hidden automatically on older Hubs, when federation is disabled, or for non-admins.
- **任务仪表盘 Token 消耗（#2654）**：修复部分节点在任务仪表盘 Token 消耗图表中仅显示 `node_xxx` 代号的问题，现在自动解析并显示可读节点名称；饼图各扇区同步直接显示百分比，支持深浅主题高对比度与小扇区外置引线防重叠排布。
- **Task dashboard token charts (#2654)**: Fixed nodes showing raw `node_xxx` IDs in the task dashboard token charts by resolving readable node names from the network directory and people list; pie slices now display percentage labels directly with theme-aware contrast and non-overlapping callouts for small slices.
- **桌面端 Agent 详情返回（#2653）**：从桌面端「聊天信息」抽屉进入 Agent 详情页时，左上角提供返回按钮，点击可直接回到上一级聊天信息抽屉。
- **Desktop agent details back navigation (#2653)**: Added a top-left back button when opening Agent details from the desktop Chat Info drawer so you can return directly to the previous Chat Info drawer.
