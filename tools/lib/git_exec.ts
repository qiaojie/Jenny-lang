// ============================================================================
// git_exec —— 叶子模块：在仓库里跑 git（不导入任何 tools/ 入口模块）
//
// 从 preflight.ts 拆出（T-20261126-orch-acceptance-self-commit 返工 R1）：preflight.ts 是带顶层 await 的 CLI 入口，
// 被它（含动态 import）导入的模块若反向导入 preflight.ts，会在 ESM 循环里撞上顶层 await 死锁（Node 退出码 13）。
// 需要 git 的模块都从这里导入；preflight.ts 原样再导出，旧调用方不受影响。
// ============================================================================

import { spawnSync } from "node:child_process";

export interface GitResult {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

/** 在 root 下跑 git（不经 shell）；core.quotepath=false 让中文路径原样输出 */
export function git(root: string, args: readonly string[], input?: string): GitResult {
  const r = spawnSync("git", ["-c", "core.quotepath=false", ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 1 << 29,
    ...(input === undefined ? {} : { input }),
  });
  return { code: r.status ?? -1, out: r.stdout ?? "", err: r.stderr ?? "" };
}

export function repoRootOf(cwd: string): string | null {
  const r = git(cwd, ["rev-parse", "--show-toplevel"]);
  return r.code === 0 ? r.out.trim() : null;
}

/** git show <rev>:<path>，不存在返回 null */
export function showAt(root: string, rev: string, rel: string): string | null {
  const r = git(root, ["show", `${rev}:${rel}`]);
  return r.code === 0 ? r.out : null;
}
