// ============================================================================
// redact —— 日志与终端输出的脱敏（设计 §5.1）：Lark Webhook Token、JENNY_LARK_SECRET
// ============================================================================

/** hook/<token> 里的 token 一律替换成 ***（Lark Webhook 地址形如 .../open-apis/bot/v2/hook/<uuid>） */
const HOOK_RE = /(hook\/)[A-Za-z0-9_-]{8,}/g;
const SECRET_ASSIGN_RE = /(JENNY_LARK_SECRET\s*[=:]\s*["']?)[^\s"']+/g;

/** 脱敏文本。extraSecrets：额外要屏蔽的明文（如从环境里读到的 JENNY_LARK_SECRET 值），长度不足 6 的忽略，免得误伤 */
export function redact(text: string, extraSecrets: readonly string[] = []): string {
  let out = text.replace(HOOK_RE, "$1***").replace(SECRET_ASSIGN_RE, "$1***");
  const secrets = [...extraSecrets];
  const envSecret = process.env["JENNY_LARK_SECRET"];
  if (envSecret !== undefined && envSecret !== "") secrets.push(envSecret);
  for (const s of secrets) {
    if (s.length >= 6) out = out.split(s).join("***");
  }
  return out;
}
