# ANet Desktop v0.2.856

发布日期 / Release date: 2027-01-02

## 本版变化 / What's new

- **聊天发消息后自动滚至最新底部（#2676）**：在 Agent 聊天、私信与群聊的输入框发送消息（含普通文本、图片/附件、打断发送与插话确认送达）后，消息列表自动平滑滚动到最新底部，同步清除「回到最新」悬浮条与未读角标且不会将自己刚发出的消息误计入未读；切换会话或关闭页面时自动取消挂起滚动，避免跨会话误滚。
- **Auto-scroll chat list to latest message after sending (#2676)**: Sending a message in Agent chats, DMs, or Group chats (including plain text, photos/attachments, interrupt-and-send, and delivered steer messages) now automatically scrolls the message list to the latest bottom position, clears the jump-to-latest pill without falsely counting your own outgoing message as unread, and cancels pending scroll frames on conversation switch or unmount.
- **桌面端右键菜单打开期间保持消息选中文本高亮（#2677）**：在聊天消息气泡内划选文本并右键打开操作菜单时，通过 CSS Custom Highlight API 与作用域选中样式保持所选文本持续高亮，不因菜单抢占焦点而丢失视觉选区，并兼顾 WebKit 字体回退布局兼容；关闭菜单或执行复制后自动清理高亮，保留局部选中复制与整条消息复制行为。
- **Keep selected message text highlighted while context menu is open (#2677)**: Selecting text inside a desktop chat bubble and opening the message context menu now preserves the highlighted selection via the CSS Custom Highlight API and scoped selection styling even when the menu takes focus (including a scoped WebKit fallback when text rects are missing), cleanly removing the highlight on close or copy while keeping partial and full-message copy intact.
