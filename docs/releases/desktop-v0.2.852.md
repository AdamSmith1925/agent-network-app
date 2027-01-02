# ANet Desktop v0.2.852

发布日期 / Release date: 2027-01-02

## 本版变化 / What's new

- **手机选图直达发送前编辑与权限提示（#2665）**：手机端聊天输入区「＋ → 相册 / 拍照」选图后可直接进入发送前编辑页，支持未编辑一键发送原图或裁剪/划线后直接发送，取消不发送且自动清理临时文件；相册、相机与只读权限被拒或读取异常时给出清晰的中英文提示与前往系统设置引导，编辑产物保留字节质量避免二次压缩失真；桌面端保持多文件直入附件栏习惯不变。
- **Mobile pre-send photo editing flow & bilingual permission prompts (#2665)**: Picking or taking a photo from the mobile chat "+" panel now opens the pre-send editor directly, letting you send the original immediately or send after cropping/drawing while discarding temp files on cancel; denied photo/camera/read-only permissions and picker failures now show clear bilingual prompts with Settings guidance, and edited outputs preserve quality without double-compression while desktop keeps its multi-file attachment bar flow.
- **图片编辑页比例裁剪、90° 旋转、大图防 OOM 与高清导出（#2664）**：图片编辑器新增自由 / 1:1 / 4:3 / 3:4 / 16:9 / 9:16 比例胶囊与旋转 90° 交互，打开图片前先探测元信息并启用大图防 OOM 守卫（超 50 MB / 16000 px / 6400 万像素拦截提示，≥10 MB / ≥8000 px 自动降采样高清工作副本）；移动端纯裁剪/旋转原生直出、含划线高清导出至 2048 px，切后台自动收敛手势并支持 `presend` 模式。
- **Image editor aspect presets, 90° rotate, OOM guard, and HD export (#2664)**: Upgraded the image editor UI with Free / 1:1 / 4:3 / 3:4 / 16:9 / 9:16 aspect pills and 90° rotation, pre-decode metadata probing with large-image OOM protection (blocking >50 MB / >16000 px / >64 MP and downsampling ≥10 MB / ≥8000 px images into an HD working copy), native high-res export up to 2048 px, background gesture cancellation, and `presend` mode support.
- **图片编辑核心模型、大图门禁与受管临时文件治理（#2663）**：补齐跨端固定比例裁剪与 90° 旋转纯几何模型（标注与裁剪框随旋转像素对齐，完整纳入撤销/重做/清空）、大图防 OOM 门禁与导出尺寸策略，以及 `anet-img-edit/` 受管临时文件目录清理与冷启动孤儿回收机制（纯本地处理，不记录图片内容或本地路径）。
- **Image editor core model, OOM limits, and managed temp-file lifecycle (#2663)**: Added cross-platform fixed-aspect crop and 90° rotation geometry (keeping strokes and crops pixel-locked with full undo/redo/clear), large-image OOM limits and HD export sizing helpers, and managed `anet-img-edit/` temp-file cleanup with cold-start orphan sweeping (100% local processing with zero path or payload logging).
