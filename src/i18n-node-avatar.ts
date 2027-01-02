import { registerTranslations } from './i18n';

registerTranslations({
  'nodeAvatar.title': ['更换节点头像', 'Change agent avatar'],
  'nodeAvatar.edit': ['更换头像', 'Change avatar'],
  'nodeAvatar.save': ['保存', 'Save'],
  'nodeAvatar.cancel': ['取消', 'Cancel'],
  'nodeAvatar.unregistered': ['节点注册后才能更换头像。', 'Register this agent to change its avatar.'],
  'nodeAvatar.denied': ['没有权限更换此节点的头像。', 'You don’t have permission to change this agent’s avatar.'],
  'nodeAvatar.failed': ['未能确认保存，请重试。', 'Could not confirm the change. Try again.'],
  'nodeAvatar.unavailable': ['无法读取节点权限，请稍后重试。', 'Could not load agent permissions. Please try again.'],
  'nodeAvatar.unsupported': ['请升级 Hub 后再上传。仍可使用预设头像或图片网址。', 'Update your Hub to upload images. Presets and image URLs are still available.'],
  'nodeAvatar.notFound': ['请确认节点已注册且 Hub 支持节点头像。', 'Check that the agent is registered and the Hub supports agent avatars.'],
  'nodeAvatar.limited': ['操作过于频繁，请稍后重试。', 'Too many requests. Please try again later.'],
});
