// ============================================================================
// fv/index —— `jenny verify` 独立形式化验证子命令懒加载入口（FVM-1 最小骨架）
//
// 仅由 `src/jenny_cli.ts` 在命中 `verify` 子命令时以静态字面量动态 `import("./fv/index.ts")`
// 懒加载；常规 `check` / `run` / `build` / `test` 路径零加载开销（E38 / E43 第 9 条）。
// 零模块级可变状态（E37 合规）。
// ============================================================================

import type { VerifyCliPlaceholderResult, VerifyLevel, VerifyOptions } from "./types.ts";

export type { VerifyCliPlaceholderResult, VerifyLevel, VerifyOptions };

const VALID_LEVELS: ReadonlySet<string> = new Set(["panic_free", "contracts", "full"]);

/** 解析 `jenny verify` 命令行参数（FVM-1 占位解析器，保持无状态纯函数） */
export function parseVerifyArgs(args: readonly string[]): VerifyOptions {
  let target: string | null = null;
  let level: VerifyLevel | undefined;
  let all = false;
  let fn: string | undefined;
  let targetBits: 32 | 64 | undefined;
  let timeoutMs: number | undefined;
  let rlimit: number | undefined;
  let z3Bin: string | undefined;
  let tcbReport = false;
  let json = false;

  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--all") {
      all = true;
    } else if (a === "--tcb-report") {
      tcbReport = true;
    } else if (a === "--json") {
      json = true;
    } else if (a === "--fn" && i + 1 < args.length) {
      fn = args[++i];
    } else if (a.startsWith("--fn=")) {
      fn = a.slice("--fn=".length);
    } else if (a === "--level" && i + 1 < args.length) {
      const v = args[++i]!;
      if (VALID_LEVELS.has(v)) level = v as VerifyLevel;
    } else if (a.startsWith("--level=")) {
      const v = a.slice("--level=".length);
      if (VALID_LEVELS.has(v)) level = v as VerifyLevel;
    } else if (a.startsWith("--target-bits=")) {
      const v = a.slice("--target-bits=".length);
      if (v === "32" || v === "64") targetBits = Number(v) as 32 | 64;
    } else if (a.startsWith("--timeout-ms=")) {
      const n = Number(a.slice("--timeout-ms=".length));
      if (Number.isFinite(n) && n > 0) timeoutMs = n;
    } else if (a.startsWith("--rlimit=")) {
      const n = Number(a.slice("--rlimit=".length));
      if (Number.isFinite(n) && n > 0) rlimit = n;
    } else if (a.startsWith("--z3-bin=")) {
      z3Bin = a.slice("--z3-bin=".length);
    } else if (!a.startsWith("-") && target === null) {
      target = a;
    }
  }

  return {
    target,
    ...(level !== undefined ? { level } : {}),
    ...(all ? { all } : {}),
    ...(fn !== undefined ? { fn } : {}),
    ...(targetBits !== undefined ? { targetBits } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(rlimit !== undefined ? { rlimit } : {}),
    ...(z3Bin !== undefined ? { z3Bin } : {}),
    ...(tcbReport ? { tcbReport } : {}),
    ...(json ? { json } : {}),
  };
}

/**
 * `jenny verify` CLI 入口（FVM-1 占位实现）。
 * 形式化验证求解核（VIR / VCGen / SMT-LIB2 / Z3）排期 FVM-2 落地；当前返回退出码 2。
 */
export async function runVerifyCli(args: readonly string[]): Promise<number> {
  const opts = parseVerifyArgs(args);
  const message =
    "jenny verify：形式化验证求解核（VIR / VCGen / SMT-LIB2 / Z3）尚未落地（当前为 FVM-1 前端与架构骨架占位，求解核排期 FVM-2）。";
  if (opts.json) {
    const out: VerifyCliPlaceholderResult = {
      status: "unimplemented",
      phase: "FVM-1",
      plannedPhase: "FVM-2",
      target: opts.target,
      message,
    };
    console.log(JSON.stringify(out, null, 2));
  } else {
    console.error(message);
  }
  return 2;
}
