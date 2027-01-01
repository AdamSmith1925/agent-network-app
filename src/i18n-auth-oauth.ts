// #64 (Hub PR2 #4771) — Bilingual zh/en copy for LoginScreen self-registration approval & OAuth login.
import { registerTranslations } from './i18n';

registerTranslations({
  'authOauth.orContinueWith': ['或使用第三方账号登录', 'Or continue with'],
  'authOauth.githubLogin': ['使用 GitHub 登录', 'Continue with GitHub'],
  'authOauth.feishuLogin': ['使用飞书登录', 'Continue with Feishu'],
  'authOauth.larkLogin': ['使用 Lark 登录', 'Continue with Lark'],
  'authOauth.registrationClosed': ['当前 Hub 未开放自助注册，请联系管理员', 'Self-registration is closed on this Hub. Contact an administrator.'],
  'authOauth.approvalHint': ['当前 Hub 开启注册审批：提交后需管理员批准才可登录。', 'Admin approval is required on this Hub before new accounts can sign in.'],
  'authOauth.registerPendingApproval': ['注册已提交，等待管理员审批后即可登录', 'Registration submitted. You can sign in once an administrator approves your account.'],
  'authOauth.accountPendingApproval': ['该账号正在等待管理员审批，批准后即可登录', 'Your account is pending administrator approval.'],
  'authOauth.accountDisabled': ['该账号已被管理员禁用，请联系管理员处理', 'This account has been disabled by an administrator.'],
  'authOauth.exchanging': ['正在完成第三方登录验证…', 'Completing sign-in…'],
  'authOauth.errPolicyChanged': ['注册策略已变更，当前不允许新账号直接登录，请联系管理员', 'Registration policy changed. New account sign-in is not allowed right now.'],
  'authOauth.errCodeExpired': ['登录凭证已失效或过期，请重新发起第三方登录', 'Sign-in code is invalid or expired. Please try again.'],
  'authOauth.errOauthFailed': ['第三方登录未能完成，请稍后重试', 'Third-party sign-in failed. Please try again.'],
});
