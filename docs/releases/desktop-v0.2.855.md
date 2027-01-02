# ANet Desktop v0.2.855

发布日期 / Release date: 2027-01-02

## 本版变化 / What's new

- **设置 → 账号本地备注与 Hub 组头备注（#2674）**：在「设置 → 账号」页接入与「切换账号」共用的账号本地备注并新增 Hub 分组本地备注（显示与编辑，仅保存在本机，地址脱敏时仍清晰展示备注）；同一掩码对应的不同 Hub 现在按规范化地址独立分组，不再误合并为同一组。
- **Local account remarks & Hub group labels in Settings → Account (#2674)**: Settings → Account now displays and edits local account remarks shared with the account switcher alongside per-Hub group labels (stored strictly on this device and preserved cleanly when addresses are masked); distinct Hubs that share a masked host are now grouped by canonical URL instead of being merged together.
- **组织页「外部网络 / 联邦节点」只读分区与在线状态色统一（#2672）**：在「组织」导航树下方新增只读的「外部网络 / 联邦节点」分区，便于按对端 Hub 浏览跨 Hub 开放节点，点击节点直接进入既有联邦会话且不产生任何对端写操作；同时将联邦目录（组织页外部网络分区与 Agent 列表）中在线节点的圆点统一改为 idle 主题色，修正此前误显灰色的问题。
- **Read-only "External networks / Federated nodes" section in Organization & online dot fix (#2672)**: Added a read-only federated directory below the Organization tree so you can browse exposed nodes by paired Hub and jump straight into existing federated chats without performing any write operations on remote Hubs; unified online status dots across federated directories (Organization external networks and Agent list) to the idle theme accent, fixing nodes previously appearing gray.
