# ANet Desktop v0.2.858

发布日期 / Release date: 2027-01-02

## 本版变化 / What's new

- **Agent 栏支持单击已选中 Agent 取消选择并关闭聊天窗口（#2691）**：在桌面端与折叠屏/平板双栏的 Agent 列表中，再次单击当前已打开聊天窗口的 Agent 行即可取消选中并关闭右侧聊天窗口（切走再回到 Agent 栏也会保持关闭状态），切换其他 Agent 或从手机单栏、通知及跨页入口打开会话保持原有体验。
- **Click a selected Agent again to deselect and close the chat pane (#2691)**: In desktop and two-pane Agent lists, clicking the currently open Agent row again deselects it and closes the chat pane (staying closed when switching tabs and returning), while switching to another Agent and opening chats from single-pane phone lists, notifications, or other views works as before.
- **聊天信息合并为「额度与Token用量」统一折叠入口（#2690）**：桌面抽屉与手机端聊天信息页将额度、Token 用量与上下文详情整合为单个折叠卡片，收起时直接展示剩余额度、近期用量与上下文环摘要，展开后在同一卡片内查看各提供商详情、24h/7d 用量图表及上下文入口。
- **Group quota, token usage, and context into one "Quota & token usage" entry in Chat Info (#2690)**: Combined quota, token usage, and context details into a single collapsible card across desktop drawers and mobile Chat Info pages, showing live quota, recent usage, and context summaries when collapsed and full provider details, 24h/7d charts, and context actions when expanded.
- **全模型节点补齐 Token 用量按钮与用量展示（#2689）**：解除对 Antigravity（Gemini / Claude）节点的用量屏蔽并为所有模型节点（含 Claude、Grok、OpenCode 等）保留聊天信息与节点详情中的「Token 用量」入口；当节点存在 24h/7d 用量时，桌面聊天顶栏的「用量」按钮与浮层趋势曲线也会同步展示，暂无近期用量时展示清晰的空态提示并支持展开按需拉取。
- **Enable Token usage button and stats across all model nodes (#2689)**: Removed the Antigravity exclusivity gate so Gemini, Claude, Grok, OpenCode, and other non-GPT nodes show the Token usage entry in Chat Info and Node Details as well as the desktop chat header Usage button and 24h/7d trend charts when usage is present, with a clean empty state and on-demand loading when no recent usage exists.
- **移除「服务器 → 节点」导航图标上的在线数角标（#2688）**：去掉桌面服务器侧栏「节点」图标上容易被误认为未读消息的在线数角标，同时完整保留当前 Hub 在线/总数汇总、节点状态圆点与消息角标。
- **Remove the online count badge from the Server → Nodes navigation icon (#2688)**: Removed the redundant badge over the Nodes icon in the desktop server sidebar that looked like an unread indicator, while keeping the Hub online/total summary, node status dots, and message badges intact.
- **节点详情支持更换 Agent 头像（#2687）**：桌面端与手机端节点详情页头及概览区新增独立的「更换头像」相机入口，复用账号同款预设头像、本地图片上传与自定义 URL，并支持预览及一键恢复默认头像；只读节点信息页与旧版 Hub 保持兼容。
- **Edit Agent avatars from desktop and mobile Node Details (#2687)**: Added a dedicated camera button in desktop and mobile Node Detail headers and overview to change an Agent's avatar using shared presets, local photo uploads, or custom URLs with live preview and reset-to-default, while keeping read-only node info and older Hubs compatible.
- **优化任务筛选栏布局（#2686）**：将任务筛选栏中的「已逾期」按钮移至筛选栏末尾，并移除桌面端与手机端的「全部 / 仅看顶层」切换按钮，界面更简洁聚焦。
- **Streamline task filter toolbar layout (#2686)**: Moved the "Overdue" filter chip to the end of the task filter bar and removed the "All / Top-level only" toggle across desktop and mobile for a cleaner toolbar.
- **桌面任务页从看板等非列表视图侧栏直接进入「已归档」（#2685）**：在桌面任务侧栏的看板、甘特图、日历等非列表视图下，于「全部任务」下方直接提供「已归档」快捷入口，一键直达归档列表并保留项目、标签、搜索与优先级等既有筛选条件。
- **Open Archived directly from the desktop task sidebar in non-list views (#2685)**: Added an "Archived" shortcut right below "All tasks" in the desktop task sidebar when viewing Kanban, Gantt, Calendar, or other non-list views, jumping straight to archived tasks while preserving active project, tag, search, and priority filters.
