# ANet Desktop v0.2.857

发布日期 / Release date: 2027-01-02

## 本版变化 / What's new

- **任务列表归档视图、筛选计数与摘要对齐（#2683）**：任务列表默认进入「未归档」视图，桌面侧栏与手机标签页支持在「全部 / 未归档 / 已归档」间切换并与搜索区的「含已归档」保持同步；三项计数统一基于去重后的可见记录与当前筛选条件计算，支持有界游标分页、部分计数提示与失败重试，并在列表顶部展示可移除筛选芯片、结果总数与状态分布（归档行保留原状态但独立分组）。
- **Align task list archived views, filtered counts, and summaries (#2683)**: The task list now starts in Unarchived and switches cleanly between All, Unarchived, and Archived on desktop sidebar and mobile tabs while staying synced with "Include archived" (including empty searches); all three counts share visible deduplicated records and active filters with bounded paging, partial-total indicators, retry support, removable filter chips, and status breakdowns.
- **手机选图、预览与编辑确认后加入输入框待发附件，不再直接发送（#2682）**：手机相册选图确认、相册预览页确认及单图编辑器确认统一将选中/编辑后的图片加入当前聊天输入框待发附件列表并关闭浮层（同步保留「原图」压缩选项与编辑像素），Agent 聊天、私信与群聊三入口行为一致，方便补充文字后再手动发送；相册与预览页右下角主按钮文案中英文统一调整为「添加(n)」/「Add (n)」。
- **Stage picked, previewed, and edited mobile photos into the composer before sending (#2682)**: Confirming from mobile album selection, album preview, or the single-photo editor now queues selected/edited images as pending attachments in the chat composer (preserving original-quality settings and edited pixels) across Agent chats, DMs, and Group chats so you can add text before sending manually; primary confirmation labels are unified to "Add (n)" / "添加(n)".
- **账号切换入口显示当前账号真实头像（#2681）**：手机端左上角与桌面端侧栏的账号切换按钮现在展示当前登录账号的真实头像，不再退回默认占位图标。
- **Show signed-in user avatar on account switch buttons (#2681)**: Both the mobile top-left and desktop rail account switcher buttons now display the signed-in user's real avatar.
- **桌面端悬停光标规范化（#2680）**：新增零特异性全局桌面光标策略，输入框与聊天消息/文档/日志等可选文本统一显示「工」字形，超链接、可点击文件与按钮统一显示手指，空白底板、禁用控件与弹窗遮罩/面板显示箭头；同步修复桌面端聊天气泡整块误显手指光标问题，同时完整保留分栏缩放、拖拽排序与标注画笔等专用光标。
- **Normalize desktop hover cursors (#2680)**: Added a zero-specificity desktop cursor policy so inputs and readable/selectable text show an I-beam, links, clickable files, and buttons show a pointer hand, and non-interactive surfaces, disabled controls, and modal scrims/panels show a standard arrow; fixed desktop chat bubbles showing a blanket pointer cursor while preserving resize, grab, and crosshair cursors.
- **选择表情后自动恢复输入框焦点与光标（#2679）**：在 Agent 聊天、私信与群聊中选择表情插入输入框后，自动恢复输入焦点并将光标留在刚插入的表情之后，桌面端可直接按 Enter 发送。
- **Restore composer focus and caret after choosing an emoji (#2679)**: Picking an emoji in Agent chats, DMs, or Group chats now restores focus to the composer with the caret placed right after the inserted emoji, letting desktop users press Enter immediately to send.
