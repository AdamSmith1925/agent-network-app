# ANet Desktop v0.2.841

发布日期 / Release date: 2026-12-31

## 本版变化 / What's new

- **节点运行日志中英文国际化（#2607）**：补齐节点详情「日志」页的筛选、加载状态、错误提示与操作文案的中英双语支持，切换英文界面不再残留中文硬编码。
- **Node runtime logs bilingual i18n (#2607)**: Completed full Chinese/English localization for the Node Detail Logs panel, including filters, status banners, error messages, and actions.
- **定时任务全量中英文国际化（#2609）**：补齐定时任务列表、创建/编辑弹窗、时间选择器、执行结果卡片与节点定时任务页的全量中英双语文案与复数/时间格式适配。
- **Full scheduled tasks bilingual i18n (#2609)**: Completed Chinese/English localization across the Scheduled Tasks screen, schedule editor, clock picker, run result cards, and node schedules section.
- **聊天窗可选实时流展示（#2623）**：在聊天窗口新增可选的「实时流」开关（默认关闭），开启后可实时查看 Agent 思考过程、工具调用步骤与流式回复内容。
- **Opt-in live-stream chat progress view (#2623)**: Added an opt-in live-stream toggle in chat (off by default) to view live agent thinking progress, tool steps, and streamed replies as they arrive.
- **任务仪表盘新增各 Agent Token 用量图表（#2624）**：在桌面端与移动端任务仪表盘新增按 Agent 拆分的 Token 用量柱状图与占比视图，直观掌握各节点消耗分布。
- **Per-agent Token usage charts in Task Dashboard (#2624)**: Added per-agent Token usage bar and share breakdowns to both desktop and mobile Task Dashboards.
- **修复：节点 Token 用量 24h / 7d 视图同步（#2625）**：修复在节点 Token 用量卡片中切换 `24h` 与 `7d` 时间窗口时，曲线、坐标轴与汇总数字不同步的问题。
- **Fix: Sync Token usage totals, trend, and axes across 24h and 7d (#2625)**: Fixed an issue where switching between 24h and 7d ranges on the Token Usage card left totals, trend lines, or axes out of sync.
