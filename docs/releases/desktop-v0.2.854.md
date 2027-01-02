# ANet Desktop v0.2.854

发布日期 / Release date: 2027-01-02

## 本版变化 / What's new

- **任务甘特图与日历未设期限自动落位与快捷排期（#2671）**：甘特图与日历视图（桌面端与手机端）默认模式改为「全部」，未设预计完成的任务按创建 / 进行 / 完成时间自动落位显示且绝不误标逾期，并可随时切换回「仅设期限」；自动排期条以虚线与来源标签区分，桌面端拖动甘特条右端或将日历条目拖至目标日期格可直接设置预计完成日期，当前月/周无任务时提供一键跳转到最近任务。
- **Gantt & Calendar auto-placement for undated tasks and quick scheduling (#2671)**: Both Gantt and Calendar views (desktop and mobile) now default to "All", automatically placing tasks without a due date by created, active, or completed time without ever marking them overdue, with a toggle to switch back to "With due"; auto-placed items use dashed bars and source badges, desktop drag on a Gantt bar's right edge or onto a Calendar day sets a due date directly, and empty periods offer a one-click jump to the nearest task.
- **桌面独立设置窗严格绑定触发窗口账号（#2670）**：修复多窗口/多账号场景下从工作区窗口点左下角设置图标打开或复用独立设置窗时误显示「本机工作区」的问题；独立设置窗现在始终跟随触发窗口的登录账号并在切换触发窗口时立即切绑，绑定工作区窗时在设置窗内切号仅同步该触发窗口而不污染主窗口。多开窗口请保持与主窗口同版本（新版主窗口会拒绝其他工作区窗发出的无目标广播，防止跨窗串号）。
- **Desktop standalone Settings window bound to triggering window account (#2670)**: Fixed an issue in multi-window / multi-account sessions where opening or focusing the standalone Settings window from a workspace window showed Local Workspace instead of that window's signed-in account; Settings now stays bound to the triggering window's account, switches immediately when opened from another window, and isolates account switches to the bound workspace window. Keep multi-opened windows on the same version as the main window (the updated main window ignores untargeted broadcasts from other workspace windows to prevent cross-window bleed).
- **组织页成员行快捷「权限」入口（#2669）**：在「组织 → 部门 → 成员」（含全部成员根视图）中为有权限编辑的成员行新增「权限」入口（自动排除当前用户、网络所有者与未知角色），桌面端复用成员权限弹窗并保持底部操作栏固定可滚、手机端复用成员权限子页，保存后自动刷新成员、部门与组织树。
- **Quick "Permissions" action on Organization member rows (#2669)**: Added a Permissions entry directly on editable member rows under Organization → Department → People (including the all-members root, excluding the current user, network owners, and unknown roles), reusing the member permissions dialog on desktop (with a pinned footer while scrolling) and member permission subpages on mobile, and refreshing membership, department, and org views after saving.
