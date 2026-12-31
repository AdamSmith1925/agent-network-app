# ANet 桌面端首次注册密码展示

**待验收项为 macOS 实机操作。** 代码和浏览器测试保存在 [AdamSmith1925 的独立分支](https://github.com/AdamSmith1925/agent-network-app/tree/fix/local-account-initial-password)。本次没有发布安装包。

## 用户会看到什么

首次创建本地账号成功后，ANet 会先显示初始密码、登录账号和本机 Hub 地址。点「复制密码」后，请把密码保存到安全的位置。浏览器不允许访问剪贴板时，可手动选中密码复制。点「我已保存」或关闭弹窗后，应用继续准备本地工作区。再次登录、启动或重装并保留原有数据时，弹窗不会再出现。

本机地址只供电脑使用。手机登录时，在电脑的「设置 → 本地 Hub」中开启「允许手机远程连接本机」，生成配对码并用手机端 ANet 扫码。

![中文首次注册弹窗，使用固定测试数据](initial-password/desktop.png)

图中是 Chromium 上的合成账号和示例密码。未使用真实用户凭据。

## 代码和提交

- 基线为 [v0.2.829 · bd4e1b2b](https://github.com/AdamSmith1925/agent-network-app/commit/bd4e1b2b96ecd7ba08b4c6cde2dca9115b56f2de)。
- [b956428f](https://github.com/AdamSmith1925/agent-network-app/commit/b956428f4f1a34455c43514d29ff96f7e0be580b) 是从交接包恢复的原始提交。原提交共 7 个文件，新增 186 行，删除 8 行。
- [6f959d48](https://github.com/AdamSmith1925/agent-network-app/commit/6f959d4881ebbb7460ffd30d89ecaf83e496a0c4) 登记浏览器用例，修正保留数据库重装时的原生验收逻辑，并与系统凭据库核对首次返回的密码。
- [46ab8148](https://github.com/AdamSmith1925/agent-network-app/commit/46ab8148a1bdcafe35adb32c583b2d8395c8ff41) 调整短窗口的密码位置，补充手机连接提示和剪贴板失败、会话恢复、再次登录测试。
- [f2726115](https://github.com/AdamSmith1925/agent-network-app/commit/f27261157316be206fd72c2b98d59ab0ca2d8dc8) 仅向弹窗传入已处理的地址。完整显示本机回环地址及实际端口，其他地址沿用项目的脱敏规则。

以下统计只包含功能和测试，排除了交接说明和截图。

```text
$ git diff --stat bd4e1b2b f2726115 -- App.tsx src src-tauri/src tests
 App.tsx                               |  22 +++++++-
 src-tauri/src/local_hub.rs            |  64 +++++++++++++++++++---
 src/InitialPasswordDialog.tsx         |  65 ++++++++++++++++++++++
 src/i18n-onboarding-cloud.ts          |  11 ++++
 src/local-hub-runtime.test.ts         |  10 ++++
 src/local-hub.ts                      |   9 +++
 tests/drives.json                     |   4 ++
 tests/test-initial-password/drive.mjs | 100 ++++++++++++++++++++++++++++++++++
 8 files changed, 276 insertions(+), 9 deletions(-)
```

## PR 描述草稿

### 首次创建本地账号时一次性展示初始密码

原有桌面客户端为本地账号生成随机密码并自动登录，用户无法在创建时保存密码，后续使用手机登录时容易受阻。

本次修改让成功注册时的启动响应临时携带 `initialPassword`。客户端在准备本机服务前显示一次可复制的密码，关闭弹窗后清除临时显示状态。原有系统凭据库存储方式保持不变，会话、工作区元数据和日志不新增密码。复制操作会把密码写入系统剪贴板，关闭弹窗不会清空用户的剪贴板。

验证时先使用新的本地工作区，确认密码能用于登录，再分别检查状态查询、重复启动、恢复登录和重装。对已有账号，启动响应中应当没有 `initialPassword` 字段。

## 验证记录

| 项目 | 结果 |
| --- | --- |
| 全仓 `npm test` | Node.js 22.24.0 和 Bun 1.3.14 下通过 809/809 个测试文件。并行编译时网络重试用例触发过 40 毫秒超时，单独运行全套测试通过，未修改超时或跳过用例。 |
| Playwright + Chromium | 中英文均通过。覆盖首次创建、地址和账号、复制与拒绝授权、340 × 370 窗口、关闭、会话恢复和再次登录。桌面 IPC 使用模拟数据。 |
| Linux WebKit 26 | 使用临时 Playwright 测试程序复测通过。点击复制后实际粘贴到测试文本框，内容与示例密码一致。剪贴板拒绝授权、短窗口、恢复会话和退出后登录均通过。第三方请求由本地模拟响应处理。 |
| Hub 地址 | 地址显示检查 48/48、脱敏函数测试 64/64 通过。补充了本机端口、远端主机、用户信息、路径及伪装成本机地址的输入。 |
| 交互检查 | 浅色和深色窗口的键盘焦点、关闭按钮、Esc 键与确认按钮验证通过。 |
| Linux 原生逻辑 | 真实 CommHub 0.9.22 和隔离的 Secret Service 验证通过。覆盖新注册密码登录、状态、重复启动、重启、凭据恢复，以及首次和保留数据库的两次冒烟测试。此项使用提取自同一源码的测试程序。 |
| Rust 模块测试 | 在上述隔离程序中运行本地 Hub 和凭据模块的原有单元测试，18/18 通过。 |
| 与上游退出账号功能配合 | 在临时目录将本分支和 v0.2.834（`5e236fe0`）合并，无冲突，7 组相关回归测试通过。模拟桌面 IPC 的 Chromium 界面测试覆盖设置页退出、确认和重新进入。Linux 原生逻辑测试覆盖退出、保留数据、重启和重新进入。两条路径均未再次返回或展示密码。交付分支保留原始基线。 |
| macOS 实机 | 待验证。需在 Mac 上确认系统钥匙串、原生剪贴板和窗口表现。 |

## 复测命令

从独立分支的仓库根目录运行。使用 Node.js 22 和 Bun 1.3.14。浏览器用例可单独运行，无需连接真实账号。

```sh
set -eu
npm ci
npm run typecheck
npm test
npx expo export -p web
pw="$(mktemp -d)"
npm install --prefix "$pw" --no-save playwright@1.58.2
"$pw/node_modules/.bin/playwright" install chromium
export PLAYWRIGHT_MODULE="$pw/node_modules/playwright/index.mjs"
node scripts/run-drives.mjs --web "$PWD/dist" --out "$pw/results" --only test-initial-password
ANET_TEST_LANG=en_US.UTF-8 WEB_DIR="$PWD/dist" node tests/test-initial-password/drive.mjs
```

## macOS 验收步骤

请在独立的 macOS 测试用户或临时 Mac 上操作。测试会创建本地账号并写入系统钥匙串。临时应用目录只能隔离数据库，钥匙串依然属于当前 macOS 用户。无需清空现有账号、钥匙串或工作区。

从仓库根目录使用 Node.js 22、Bun 1.3.14、Rust 1.99.1 和 Xcode Command Line Tools 构建本地测试包。此流程不签发更新，不发布安装包。

```sh
set -eu
npm ci
npm ci --prefix local-hub-sidecar --ignore-scripts
npm run build:local-hub-sidecar
npx tauri icon assets/icon.png
npx expo export -p web
npx tauri build --bundles app --config .github/tauri.unsigned.conf.json
app=src-tauri/target/release/bundle/macos/ANet.app
test -x "$app/Contents/MacOS/agent-network-desktop"
```

### 界面验收

1. 在没有本地工作区的测试用户下打开新构建的 ANet，选择「开启我的本地私有 Hub」。
2. 确认弹窗显示本地 Hub 实际地址、用户名、完整初始密码和「密码只显示一次，请妥善保存」。窗口缩小时，密码应可读，底部确认按钮应能点击。
3. 点击「复制密码」，在测试用户下的本地临时文本框中核对内容。验证后清空剪贴板并丢弃临时文本，请勿在截图、日志或工单中保留真实密码。
4. 关闭弹窗并等待进入工作区。退出并重新打开 ANet，确认同一账号不再出现密码弹窗。在「设置 → 本地 Hub」重新启动服务，再次确认。
5. 如需验证手机连接，使用测试账号在「设置 → 本地 Hub」中开启「允许手机远程连接本机」，生成配对码并用手机端 ANet 扫码。验证后关闭测试用远程连接。电脑的 127.0.0.1 地址仅供本机使用。

### 原生冒烟测试

使用另一独立测试用户或新的临时 Mac，先退出运行中的 ANet，再对同一测试目录连续执行两次。成功时两个进程均应返回 0。首次执行验证新注册账号与系统凭据库一致，第二次验证已有数据库的登录过程。两次执行都会检查状态查询、重复启动和重启。

```sh
set -eu
binary=src-tauri/target/release/bundle/macos/ANet.app/Contents/MacOS/agent-network-desktop
smoke_root="$(mktemp -d)"
export ANET_PACKAGED_SMOKE=1 ANET_PACKAGED_SMOKE_ROOT="$smoke_root/.anet/app"
"$binary" --smoke-local-hub
"$binary" --smoke-local-hub
```
