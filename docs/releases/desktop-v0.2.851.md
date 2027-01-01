# ANet Desktop v0.2.851

发布日期 / Release date: 2027-01-01

## 本版变化 / What's new

- **跨 Hub 联邦消息展示解包（#2661）**：在客户端聊天展示层解包 Hub 跨 Hub 联邦消息的 `externalText` 防注入外壳，自动还原真实换行、Markdown 排版与转义字符并剥离危险 bidi/行分隔控制符；覆盖聊天消息气泡、复制、转发、展开预览、会话搜索、Agent 列表摘要与收件箱预览，同时保留「外部 Hub」来源徽标且对非标准格式严格原样返回。
- **Cross-Hub federated message display unwrapping (#2661)**: Unwraps the Hub `externalText` safety envelope in the client display layer to restore real newlines, Markdown formatting, and escaped characters while stripping dangerous bidi and line-separator controls across chat bubbles, copy, forward, expanded previews, in-chat search, Agent list previews, and inbox previews; preserves the "External Hub" origin badge and fails closed on non-matching text.
