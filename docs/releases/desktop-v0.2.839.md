# ANet Desktop v0.2.839

## 本版变化 / What's new

- **应用内 AI 助手悬浮窗与外观开关（#2615）**：全端新增可拖拽贴边的应用内 AI 助手悬浮球与对话面板，支持用户配置自己的 OpenAI / Anthropic / 本地 Ollama API 自由问答 ANet 用法，并通过安全确认卡片一键处理客户端配置（0 节点亦可用内置向导）；关软件或切后台自动消失不占屏，可在「设置 → 外观」自由开关（默认开启）。
- **In-app AI Assistant floating window & Appearance toggle (#2615)**: Added a draggable in-app AI Assistant floating orb and expandable chat/config panel across all platforms, supporting self-configured OpenAI / Anthropic / local Ollama APIs, 0-node built-in ANet guide, and one-click confirmation cards for client settings; hides automatically when closed or backgrounded, with a default-on toggle in Settings → Appearance.
- **修复：紧凑宽度下 Token 排名头像与名称间距优化（#2616）**：优化桌面紧凑表格下 Token 用量排名行的头像与名称布局空间，避免窄宽表格中节点名称被过度挤压。
- **Fix: Compact Token ranking table layout beside avatars (#2616)**: Adjusted column spacing next to ranking avatars on compact desktop tables so node names remain cleanly readable.
- **修复：模型不支持思考档位时隐藏误导性入口（#2618）**：当模型明确不支持思考档位时，自动隐藏聊天输入框的思考档位入口并在弹窗内明确提示当前模型无思考档位（不再诱导「点击重新读取」）；真正读取失败或未获取到时的重试与档位恢复路径完整保留。
- **Fix: Hide misleading thinking-variant trigger when unsupported (#2618)**: Automatically hide the composer's thinking-variant entry when a model explicitly does not support variants and clarify this in the modal instead of prompting a retry, while preserving retry and recovery paths for genuine fetch failures.
