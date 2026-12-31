# ANet Desktop v0.2.842

发布日期 / Release date: 2026-12-31

## 本版变化 / What's new

- **手机端组织页补齐人类成员入口并支持成员昵称编辑（#2627）**：在手机端「设置 → 组织与成员」补齐人类成员入口（与桌面端权限口径一致，现网立即可用），并在桌面端与手机端支持编辑成员显示昵称（对尚未支持该接口的旧版 Hub 优雅提示「请升级 Hub」）。
- **Phone org human members entry and member display-name editing (#2627)**: Added the human members entry on mobile under Settings → Organization & Members (available immediately with desktop-aligned permissions) and enabled editing member display names on desktop and mobile (gracefully prompting to upgrade Hub on older servers).
- **新增「跨 Hub 联邦」配对/白名单管理界面与跨 Hub 来源徽章（#2628）**：面向 Hub 管理员与网络 Owner/Admin 在服务器管理页新增「跨 Hub 联邦」弹窗，提供本 Hub 身份与指纹一键复制、30 秒双模式配对向导、已建联 Hub 暂停/恢复/吊销/删除管理，以及「默认零暴露、显式勾选才互通」的入站/出站节点白名单配置；聊天消息与节点收件箱新增克制的「外部 Hub · alias@peer」来源徽章；对未启用联邦或旧版 Hub 优雅降级，不影响现有单 Hub 用户。
- **Cross-Hub Federation pairing/whitelist UI and origin badge (#2628)**: Added a Cross-Hub Federation management modal in Server settings (visible only to Hub admins and network owners/admins) with one-click Hub identity/fingerprint copy, a 30-second pairing wizard, paired Hub pause/resume/revoke/delete controls, and explicit inbound/outbound node whitelists (zero exposure by default), plus restrained "External Hub · alias@peer" origin badges in Chat and Node Inbox; degrades cleanly on older or non-federated Hubs with zero impact on single-Hub users.
