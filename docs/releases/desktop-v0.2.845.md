# ANet Desktop v0.2.845

发布日期 / Release date: 2027-01-01

## 本版变化 / What's new

- **管理员后台接入注册策略、OAuth 绑定与全站账号治理（#2636）**：仅向 Hub 管理员展示「认证与第三方登录配置」（支持开放注册 / 需管理员审批 / 关闭注册三态切换、GitHub 与飞书 / Lark 加密密钥绑定、留空保留原密文与清空原密钥，以及缺主密钥 503 清晰指引）与「全站账号治理」（按状态筛选、批准待审批账号、禁用/启用与防自禁用保护、重置密码及强制下线）；旧版 Hub 自动平滑降级隐藏。
- **Hub admin registration policy, OAuth settings, and global account governance (#2636)**: Added a Hub-admin-only section for registration policy (`open` / `approval` / `closed`), encrypted GitHub and Feishu/Lark OAuth settings (leave blank to preserve ciphertext, explicit clear, and actionable `503` vault guidance), and global account governance (status filters, approve, disable/enable with self-disable guard, password reset, and force sign-out), degrading cleanly on older Hubs.
- **登录页接入自助注册审批提示与 GitHub / 飞书 OAuth 登录（#2638）**：登录页按 Hub 返回的 `/api/auth/providers` 动态呈现 GitHub 与飞书 / Lark 第三方登录按钮（读取回调 `auth_code` 后立刻从地址栏剥离并换取令牌），并根据注册策略展示关闭注册、审批说明、待审批与已禁用友好提示；旧版 Hub 404/503 自动降级为仅密码登录，不阻塞既有登录流程。
- **Login screen self-registration approval notices and GitHub / Feishu OAuth (#2638)**: Dynamically shows GitHub and Feishu/Lark sign-in buttons from `/api/auth/providers` (stripping callback `auth_code` from the address bar immediately before token exchange), handles `open` / `approval` / `closed` registration notices as well as pending-approval and disabled-account prompts, and degrades silently to password-only login on older Hubs.
