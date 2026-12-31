# ANet Desktop v0.2.840

发布日期 / Release date: 2026-12-31

## 本版变化 / What's new

- **修复：默认外观风格改回极简中性并重调暖光浅色调色板（#2619）**：新装与未显式切换外观风格的用户默认回归清爽的「极简中性（neutral）」配色（已保存其他风格的老用户完整保留原选择）；同步将「暖光氛围」浅色调色板优化为清爽浅象牙白底、降低四角暖晕强度并提升强调色与选中态对比度（WCAG AA/AAA），深色模式与其他风格不受影响。
- **Fix: Restore neutral default theme style and refine warm-glow light palette (#2619)**: Restored the clean neutral theme style as default for fresh installs and users without an explicit style preference (preserving existing selections), while refining the warm-glow light palette with cleaner ivory surfaces, softer corner glow, and WCAG AA/AAA accent contrast without affecting dark mode or other styles.
- **修复：隐藏未知思考档位入口并区分节点配置读取失败（#2620）**：当当前模型配置已读回且没有可用思考档位（含未上报能力字段）时隐藏聊天输入框的思考档位入口，弹窗按实际情况给出准确提示；节点配置真正读取失败时明确显示「读取失败」并保留点击重试路径。
- **Fix: Hide unknown thinking-level entry and distinguish config read errors (#2620)**: Automatically hide the composer thinking-level trigger when node config is loaded with no available levels (including unreported capability fields), while clearly showing a "Read failed" state with retry when loading node configuration fails.
- **优化：应用内 AI 助手悬浮窗开关改为默认关闭、可选择开启（#2621）**：新装或未显式配置时默认关闭应用内 AI 助手悬浮球，避免打扰；有需要的用户可随时在「设置 → 外观」中开启并跨窗口持久生效（已显式保存过的开关选择完整保留）。
- **Improvement: Default in-app AI Assistant floating window to OFF (#2621)**: Changed the in-app AI Assistant floating window toggle to off by default for fresh installs while preserving existing user choices; enable it anytime under Settings → Appearance.
