# ANet Desktop v0.2.843

发布日期 / Release date: 2027-01-01

## 本版变化 / What's new

- **移除顶栏冗余喇叭「下达指令」入口（#2630）**：在 Agent 列表（手机/桌面）、聊天顶栏与作战室移除冗余的喇叭「下达指令（CommandBar）」按钮，释放顶栏空间并消除内部作用域噪音。
- **Remove redundant megaphone CommandBar header entry (#2630)**: Unmounted the redundant top-bar megaphone CommandBar button across the Agents list (mobile and desktop), Chat header, and Studio controls to reclaim header space.
- **Grok 模型与思考档位热切双轴确认与不支持状态提示（#2631）**：复用现有 Grok 模型与思考深度选择器，分开展示模型与思考档位的真实执行状态（已保存 / 已受理待下回合确认 / 已生效 / 未确认 / 不支持），明确区分引擎不支持与热切未确认，并在旧版 Hub 省略新字段时平滑降级、防乱序回读倒退且按节点严格隔离。
- **Per-axis Grok hot-switch confirmation and unsupported state UI (#2631)**: Reuses the existing Grok model and reasoning-effort picker to independently display real execution status (saved, accepted for next turn, active, unconfirmed, unsupported), clearly separating runtime-unsupported from unconfirmed switches while degrading cleanly on older Hubs and isolating state per node.
- **跨 Hub 联邦一键复制配对包、15 分钟本地倒计时持久化与移动端紧凑顶栏（#2632）**：跨 Hub 联邦配对支持一键复制/粘贴组合配对包、在本地保留 15 分钟有效连接码状态，并优化移动端弹窗顶栏紧凑排版。
- **Cross-Hub Federation 1-copy pairing bundle, 15-min local TTL state, and compact mobile header (#2632)**: Added a one-click copy/paste pairing bundle, local 15-minute TTL persistence for generated connection codes, and a compact mobile header layout in the Cross-Hub Federation modal.
