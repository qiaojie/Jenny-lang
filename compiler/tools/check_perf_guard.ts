// ============================================================================
// check_perf_guard —— 检查耗时守卫（regress E38；台账 D107，T-20261112-s2-2-2-checker-rules；2026-12-06 改测进程自身 CPU 时间）
//
// 防的是检查耗时随表达式大小超线性增长（`D107`：`?.` 入口去糖每次进入都遍历整棵操作数子树、分类时又重新给左侧定型，
// 可空链 16 层 37 秒）。三个探针由本工具生成，各自起一个独立的 `jenny check` 进程（含启动与 TS 剥离），
// 通过 `--import` preload 在子进程退出前读取 `process.resourceUsage()`（内核 `getrusage(RUSAGE_SELF)`）的
// `userCPUTime + systemCPUTime`（含 V8 GC 与辅助线程 CPU），以**进程自身 CPU 时间**判红，不受同机负载抢占墙钟的影响：
//
//   opt16    可空链 `n?.next` 连接 16 层再接字段（指数型退化的探针）
//   add500   500 项加法（左深二元树，深度型退化）
//   meth400  400 层方法链 `s.inc().inc()…`（深度型退化）
//
// CPU 阈值（user + sys，兼顾无编译缓存直跑与 regress 继承编译缓存两条路径，2026-12-06 实测标定）：
//   opt16   当前 ~0.4–1.7s（带缓存 / 无缓存冷启），超线性退化 >60s  → CPU 阈值 5.0 秒
//   add500  当前 ~1.0–2.6s（带缓存 / 无缓存冷启），超线性退化 >20s  → CPU 阈值 6.0 秒
//   meth400 当前 ~3.5–7.1s（带缓存 / 无缓存冷启），超线性退化 >25s  → CPU 阈值 12.0 秒
// 超阈值先重跑一次取较小 CPU 值（防偶发缓存/GC 抖动）；墙钟时间照常打印供性能对比（如切片 C-4），但不参与判红。
// 卡死兜底：POSIX 下子进程设 `RLIMIT_CPU`（软上限 60 秒 / 硬上限 62 秒，`ulimit -c 0` 禁 core dump），不另设墙钟超时；
// 超限被内核终止（SIGXCPU / SIGKILL）时判红并报“疑似卡死”。
// 以后如果某类合法的检查本身就更慢，先查是不是又引入了超线性的重复遍历，再决定要不要改阈值（改阈值要写理由）。
//
// 运行：node tools/check_perf_guard.ts [--list]
// 退出码：任何一个探针 CPU 超阈值（或触发 CPU 卡死上限、或检查没有零诊断通过）为 1。
// ============================================================================

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const compilerDir = join(dirname(fileURLToPath(import.meta.url)), "..");

interface Probe {
  readonly name: string;
  readonly cpuLimitSec: number;
  readonly source: string;
}

const MAIN = "fn main() -> i64 { return 0 }\n";
const PROBES: readonly Probe[] = [
  {
    name: "opt16",
    cpuLimitSec: 5.0,
    source: `struct N { next: N?, v: i64 }\nfn f(n: N?) -> i64? { return n${"?.next".repeat(16)}?.v }\n${MAIN}`,
  },
  {
    name: "add500",
    cpuLimitSec: 6.0,
    source: `fn f(a: i64) -> i64 { return ${Array(500).fill("a").join(" + ")} }\n${MAIN}`,
  },
  {
    name: "meth400",
    cpuLimitSec: 12.0,
    source: `struct S { x: i64 }\nimpl S { fn inc(self) -> S { return S { x: self.x + 1 } } }\nfn f(s: S) -> S { return s${".inc()".repeat(400)} }\n${MAIN}`,
  },
];

/** 子进程 CPU 时间硬兜底上限（秒，POSIX RLIMIT_CPU，防退化死循环卡死回归；不设墙钟超时） */
const CPU_RLIMIT_SOFT_SEC = 60;
const CPU_RLIMIT_HARD_SEC = 62;

const PRELOAD_SRC = `import { writeFileSync } from "node:fs";
process.on("exit", () => {
  const out = process.env["E38_RUSAGE_FILE"];
  if (!out) return;
  const u = process.resourceUsage();
  writeFileSync(out, JSON.stringify({ userUs: u.userCPUTime, sysUs: u.systemCPUTime }));
});
`;

interface RunResult {
  readonly cpuSec: number;
  readonly userSec: number;
  readonly sysSec: number;
  readonly wallSec: number;
  readonly ok: boolean;
  readonly note: string;
}

function runOnce(file: string, preloadPath: string, rusagePath: string): RunResult {
  rmSync(rusagePath, { force: true });
  const env = { ...process.env, E38_RUSAGE_FILE: rusagePath };
  const nodeArgs = ["--import", pathToFileURL(preloadPath).href, join(compilerDir, "src", "jenny.ts"), "check", file];
  const t0 = process.hrtime.bigint();
  const r =
    process.platform === "win32"
      ? spawnSync(process.execPath, nodeArgs, { encoding: "utf8", cwd: compilerDir, env })
      : spawnSync(
          "sh",
          ["-c", `ulimit -c 0; ulimit -S -t ${CPU_RLIMIT_SOFT_SEC}; ulimit -H -t ${CPU_RLIMIT_HARD_SEC}; exec "$@"`, "_", process.execPath, ...nodeArgs],
          { encoding: "utf8", cwd: compilerDir, env },
        );
  const wallSec = Number(process.hrtime.bigint() - t0) / 1e9;

  // 卡死兜底识别：RLIMIT_CPU 软上限触发 SIGXCPU（128+24=152），硬上限触发 SIGKILL（128+9=137）
  const hitCpuLimit =
    r.signal === "SIGXCPU" ||
    r.status === 152 ||
    ((r.signal === "SIGKILL" || r.status === 137) && !existsSync(rusagePath));
  if (hitCpuLimit) {
    return { cpuSec: CPU_RLIMIT_SOFT_SEC, userSec: CPU_RLIMIT_SOFT_SEC, sysSec: 0, wallSec, ok: false, note: `疑似卡死（CPU 超 ${CPU_RLIMIT_SOFT_SEC} 秒上限，${r.signal ?? `exit ${r.status}`}）` };
  }
  if (r.error !== undefined) {
    return { cpuSec: 0, userSec: 0, sysSec: 0, wallSec, ok: false, note: `启动失败：${r.error.message}` };
  }
  if (r.status !== 0) {
    return {
      cpuSec: 0,
      userSec: 0,
      sysSec: 0,
      wallSec,
      ok: false,
      note: `检查未通过（退出码 ${r.status}）：${(r.stdout + r.stderr).split(/\r?\n/).filter((l) => l.trim() !== "").slice(-2).join(" / ")}`,
    };
  }
  if (!existsSync(rusagePath)) {
    return { cpuSec: 0, userSec: 0, sysSec: 0, wallSec, ok: false, note: "缺少子进程 CPU 统计文件（preload 未写入）" };
  }
  try {
    const raw = JSON.parse(readFileSync(rusagePath, "utf8")) as { userUs: number; sysUs: number };
    const userSec = raw.userUs / 1e6;
    const sysSec = raw.sysUs / 1e6;
    return { cpuSec: userSec + sysSec, userSec, sysSec, wallSec, ok: true, note: "" };
  } catch (e) {
    return { cpuSec: 0, userSec: 0, sysSec: 0, wallSec, ok: false, note: `CPU 统计解析失败：${String((e as Error).message)}` };
  }
}

function main(): number {
  if (process.argv.includes("--list")) {
    for (const p of PROBES) console.log(`${p.name}\tCPU 阈值 ${p.cpuLimitSec.toFixed(1)} 秒（卡死上限 ${CPU_RLIMIT_SOFT_SEC} 秒）`);
    return 0;
  }
  const dir = mkdtempSync(join(tmpdir(), "jenny-perf-"));
  const preloadPath = join(dir, "preload.mjs");
  const rusagePath = join(dir, "rusage.json");
  writeFileSync(preloadPath, PRELOAD_SRC);
  const rows: string[] = [];
  let bad = 0;
  try {
    for (const p of PROBES) {
      const file = join(dir, `${p.name}.jn`);
      writeFileSync(file, p.source);
      let r = runOnce(file, preloadPath, rusagePath);
      if (r.ok && r.cpuSec > p.cpuLimitSec) {
        const r2 = runOnce(file, preloadPath, rusagePath);
        if (!r2.ok || r2.cpuSec < r.cpuSec) r = r2;
      }
      const pass = r.ok && r.cpuSec <= p.cpuLimitSec;
      if (!pass) bad++;
      rows.push(
        `${pass ? "ok  " : "FAIL"} ${p.name} CPU ${r.cpuSec.toFixed(2)}s（user ${r.userSec.toFixed(2)}s + sys ${r.sysSec.toFixed(2)}s，阈值 ${p.cpuLimitSec.toFixed(1)}s；墙钟 ${r.wallSec.toFixed(2)}s）${r.note === "" ? "" : " " + r.note}`,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  for (const l of rows) console.log(l);
  console.log(bad === 0 ? `检查耗时守卫：${PROBES.length} 个探针全部在 CPU 阈值内` : `检查耗时守卫：${bad} / ${PROBES.length} 个探针超 CPU 阈值`);
  return bad === 0 ? 0 : 1;
}

process.exit(main());
