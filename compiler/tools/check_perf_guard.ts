// ============================================================================
// check_perf_guard —— 检查耗时守卫（regress E38；台账 D107，T-20261112-s2-2-2-checker-rules 第 2 批第 0 步）
//
// 防的是检查耗时随表达式大小超线性增长（`D107`：`?.` 入口去糖每次进入都遍历整棵操作数子树、分类时又重新给左侧定型，
// 可空链 16 层 37 秒）。三个探针由本工具生成，各自起一个 `jenny check` 进程，量墙钟时间（含约 0.25 秒的进程启动）：
//
//   opt16    可空链 `n?.next` 连接 16 层再接字段（指数型退化的探针）
//   add500   500 项加法（左深二元树，深度型退化）
//   meth400  400 层方法链 `s.inc().inc()…`（深度型退化）
//
// 阈值是固定值、带余量，定在“正常实现”与“退化实现”的几何中间偏宽的位置（2 核机器、起点 8991760b / 修复后 / 退化的 `9f6d908e` 实测，写在任务日志）：
//   opt16   修复后 0.25 秒，退化 37 秒        → 阈值 3 秒
//   add500  修复后 0.45 秒，退化 4.0 秒       → 阈值 2 秒
//   meth400 修复后 1.1 秒，退化 14.9 秒       → 阈值 5 秒
// 超了阈值先重跑一次取较小值（防机器抖动）；单次运行 25 秒还没结束按超时判红，不会拖住回归。
// 以后如果某类合法的检查本身就更慢，先查是不是又引入了超线性的重复遍历，再决定要不要改阈值（改阈值要写理由）。
//
// 运行：node tools/check_perf_guard.ts [--list]
// 退出码：任何一个探针超阈值（或超时、或检查没有零诊断通过）为 1。
// ============================================================================

import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const compilerDir = join(dirname(fileURLToPath(import.meta.url)), "..");

interface Probe {
  readonly name: string;
  readonly limitSec: number;
  readonly source: string;
}

const MAIN = "fn main() -> i64 { return 0 }\n";
const PROBES: readonly Probe[] = [
  {
    name: "opt16",
    limitSec: 3,
    source: `struct N { next: N?, v: i64 }\nfn f(n: N?) -> i64? { return n${"?.next".repeat(16)}?.v }\n${MAIN}`,
  },
  {
    name: "add500",
    limitSec: 2,
    source: `fn f(a: i64) -> i64 { return ${Array(500).fill("a").join(" + ")} }\n${MAIN}`,
  },
  {
    name: "meth400",
    limitSec: 5,
    source: `struct S { x: i64 }\nimpl S { fn inc(self) -> S { return S { x: self.x + 1 } } }\nfn f(s: S) -> S { return s${".inc()".repeat(400)} }\n${MAIN}`,
  },
];

const TIMEOUT_MS = 25_000;

function runOnce(file: string): { sec: number; ok: boolean; note: string } {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(process.execPath, [join(compilerDir, "src", "jenny.ts"), "check", file], { encoding: "utf8", timeout: TIMEOUT_MS, cwd: compilerDir });
  const sec = Number(process.hrtime.bigint() - t0) / 1e9;
  if (r.error !== undefined) return { sec, ok: false, note: `超时或启动失败（${TIMEOUT_MS / 1000} 秒）` };
  if (r.status !== 0) return { sec, ok: false, note: `检查未通过（退出码 ${r.status}）：${(r.stdout + r.stderr).split("\n").filter((l) => l.trim() !== "").slice(-2).join(" / ")}` };
  return { sec, ok: true, note: "" };
}

function main(): number {
  if (process.argv.includes("--list")) {
    for (const p of PROBES) console.log(`${p.name}\t阈值 ${p.limitSec} 秒`);
    return 0;
  }
  const dir = mkdtempSync(join(tmpdir(), "jenny-perf-"));
  const rows: string[] = [];
  let bad = 0;
  try {
    for (const p of PROBES) {
      const file = join(dir, `${p.name}.jn`);
      writeFileSync(file, p.source);
      let r = runOnce(file);
      if (r.ok && r.sec > p.limitSec) {
        const r2 = runOnce(file);
        if (r2.sec < r.sec || !r2.ok) r = r2;
      }
      const pass = r.ok && r.sec <= p.limitSec;
      if (!pass) bad++;
      rows.push(`${pass ? "ok  " : "FAIL"} ${p.name} ${r.sec.toFixed(2)} 秒（阈值 ${p.limitSec} 秒）${r.note === "" ? "" : " " + r.note}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  for (const l of rows) console.log(l);
  console.log(bad === 0 ? `检查耗时守卫：${PROBES.length} 个探针全部在阈值内` : `检查耗时守卫：${bad} / ${PROBES.length} 个探针超阈值`);
  return bad === 0 ? 0 : 1;
}

process.exit(main());
