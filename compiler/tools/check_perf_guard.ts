// ============================================================================
// check_perf_guard —— 检查耗时守卫（regress E38；台账 D107，T-20261112-s2-2-2-checker-rules；2026-12-06 改测进程自身 CPU 时间）
//
// 防的是检查耗时随表达式大小超线性增长（`D107`：`?.` 入口去糖每次进入都遍历整棵操作数子树、分类时又重新给左侧定型，
// 可空链 16 层 37 秒）。三个探针由本工具生成，各自起一个独立的 `jenny check` 进程（含启动与 TS 剥离），
// 通过 `--import` preload 在子进程退出前读取 `process.resourceUsage()`（内核 `getrusage(RUSAGE_SELF)`）的
// `userCPUTime + systemCPUTime`（含 V8 GC 与辅助线程 CPU），以**进程自身 CPU 时间**判红，不受同机负载抢占墙钟的影响：
//
//   opt16         可空链 `n?.next` 连接 16 层再接字段（指数型退化的探针）
//   add500        500 项加法（左深二元树，深度型退化）
//   meth400       400 层方法链 `s.inc().inc()…`（深度型退化）
//   lit_u8_ovf450 450 项纯字面量加法链 + 末位 300 期望 u8（D393 纯字面量深链 O(N^3) 回归锁，精确 E0313×1）
//   err_field300  300 项未窄化字段错链 `n.next.v + …`（D393 带错深链 O(N^3) 回归锁，精确 E0345×300）
//
// CPU 阈值（user + sys，兼顾无编译缓存直跑与 regress 继承编译缓存两条路径）：
//   opt16         2026-12-06 实测 ~0.4–1.7s，超线性退化 >60s  → CPU 阈值 5.0 秒
//   add500        2026-12-06 实测 ~1.0–2.6s，超线性退化 >20s  → CPU 阈值 6.0 秒
//   meth400       2026-12-06 实测 ~3.5–7.1s，超线性退化 >25s  → CPU 阈值 12.0 秒
//   lit_u8_ovf450 2026-12-10 D393 修复前 ~12s+，修复后 ~0.5–1.5s → CPU 阈值 5.0 秒
//   err_field300  2026-12-10 D393 修复前 ~18s+，修复后 ~0.6–2.0s → CPU 阈值 6.0 秒
// 超阈值先重跑一次取较小 CPU 值（防偶发缓存/GC 抖动）；墙钟时间照常打印供性能对比（如切片 C-4），但不参与判红。
// 卡死兜底：POSIX 下子进程设 `RLIMIT_CPU`（软上限 60 秒 / 硬上限 62 秒，`ulimit -c 0` 禁 core dump），不另设墙钟超时；
// 超限被内核终止（SIGXCPU / SIGKILL）时判红并报“疑似卡死”。
// 以后如果某类合法的检查本身就更慢，先查是不是又引入了超线性的重复遍历，再决定要不要改阈值（改阈值要写理由）。
//
// 运行：node tools/check_perf_guard.ts [--list]
// 退出码：任何一个探针 CPU 超阈值（或触发 CPU 卡死上限、或零诊断/精确诊断多重集与预期不符）为 1。
// ============================================================================

import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const compilerDir = join(dirname(fileURLToPath(import.meta.url)), "..");

interface Probe {
  readonly name: string;
  readonly cpuLimitSec: number;
  readonly source: string;
  /** 缺省要求零诊断退出码 0；给出时要求以 --ai-json 核对精确诊断多重集（码名 → 条数） */
  readonly expectCodes?: Readonly<Record<string, number>>;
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
  {
    name: "lit_u8_ovf450",
    cpuLimitSec: 5.0,
    source: `fn f() -> u8 { return ${Array(450).fill("1").join(" + ")} + 300 }\n${MAIN}`,
    expectCodes: { E0313_LITERAL_OUT_OF_RANGE: 1 },
  },
  {
    name: "err_field300",
    cpuLimitSec: 6.0,
    source: `struct N { next: N?, v: i64 }\nfn f(n: N) -> i64 { return ${Array(300).fill("n.next.v").join(" + ")} }\n${MAIN}`,
    expectCodes: { E0345_TYPE_MISMATCH: 300 },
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

interface AiJsonDiag {
  readonly code?: string | null;
}

interface AiJsonReport {
  readonly fenceDiagnostics?: readonly unknown[];
  readonly segments?: readonly { readonly diagnostics?: readonly AiJsonDiag[] }[];
  readonly pairedDiagnostics?: readonly AiJsonDiag[];
}

function verifyExactCodes(jsonText: string, expectCodes: Readonly<Record<string, number>>): string | null {
  let parsed: AiJsonReport;
  try {
    parsed = JSON.parse(jsonText) as AiJsonReport;
  } catch (e) {
    return `诊断 JSON 解析失败：${String((e as Error).message)}`;
  }
  const actual = new Map<string, number>();
  for (const fd of parsed.fenceDiagnostics ?? []) {
    void fd;
    actual.set("<fence>", (actual.get("<fence>") ?? 0) + 1);
  }
  for (const seg of parsed.segments ?? []) {
    for (const d of seg.diagnostics ?? []) {
      const k = d.code ?? "<null>";
      actual.set(k, (actual.get(k) ?? 0) + 1);
    }
  }
  for (const d of parsed.pairedDiagnostics ?? []) {
    const k = d.code ?? "<null>";
    actual.set(k, (actual.get(k) ?? 0) + 1);
  }
  const expEntries = Object.entries(expectCodes).sort(([a], [b]) => a.localeCompare(b));
  const actEntries = [...actual.entries()].sort(([a], [b]) => a.localeCompare(b));
  const same =
    expEntries.length === actEntries.length &&
    expEntries.every(([k, v], i) => actEntries[i]![0] === k && actEntries[i]![1] === v);
  if (!same) {
    const fmt = (xs: readonly [string, number][]) => xs.map(([k, v]) => `${k}×${v}`).join(", ") || "无";
    return `诊断多重集不符：期望 [${fmt(expEntries)}]，实得 [${fmt(actEntries)}]`;
  }
  return null;
}

function runOnce(
  file: string,
  preloadPath: string,
  rusagePath: string,
  outPath: string,
  expectCodes?: Readonly<Record<string, number>>,
): RunResult {
  rmSync(rusagePath, { force: true });
  rmSync(outPath, { force: true });
  const env = { ...process.env, E38_RUSAGE_FILE: rusagePath };
  const checkArgs = expectCodes !== undefined ? ["check", "--ai-json", file] : ["check", file];
  const nodeArgs = ["--import", pathToFileURL(preloadPath).href, join(compilerDir, "src", "jenny.ts"), ...checkArgs];
  const t0 = process.hrtime.bigint();
  let r: ReturnType<typeof spawnSync>;
  if (expectCodes !== undefined) {
    // 报错探针将 --ai-json 输出写入临时文件，避免 process.exit(1) 时大管道截断或 ENOBUFS
    const outFd = openSync(outPath, "w");
    try {
      r =
        process.platform === "win32"
          ? spawnSync(process.execPath, nodeArgs, { encoding: "utf8", cwd: compilerDir, env, stdio: ["ignore", outFd, "pipe"] })
          : spawnSync(
              "sh",
              ["-c", `ulimit -c 0; ulimit -S -t ${CPU_RLIMIT_SOFT_SEC}; ulimit -H -t ${CPU_RLIMIT_HARD_SEC}; exec "$@"`, "_", process.execPath, ...nodeArgs],
              { encoding: "utf8", cwd: compilerDir, env, stdio: ["ignore", outFd, "pipe"] },
            );
    } finally {
      closeSync(outFd);
    }
  } else {
    r =
      process.platform === "win32"
        ? spawnSync(process.execPath, nodeArgs, { encoding: "utf8", cwd: compilerDir, env })
        : spawnSync(
            "sh",
            ["-c", `ulimit -c 0; ulimit -S -t ${CPU_RLIMIT_SOFT_SEC}; ulimit -H -t ${CPU_RLIMIT_HARD_SEC}; exec "$@"`, "_", process.execPath, ...nodeArgs],
            { encoding: "utf8", cwd: compilerDir, env },
          );
  }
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
  const stderrTxt = typeof r.stderr === "string" ? r.stderr : "";
  const stdoutTxt = typeof r.stdout === "string" ? r.stdout : "";
  if (expectCodes === undefined) {
    if (r.status !== 0) {
      return {
        cpuSec: 0,
        userSec: 0,
        sysSec: 0,
        wallSec,
        ok: false,
        note: `检查未通过（退出码 ${r.status}）：${(stdoutTxt + stderrTxt).split(/\r?\n/).filter((l) => l.trim() !== "").slice(-2).join(" / ")}`,
      };
    }
  } else {
    if (r.status === 0) {
      return { cpuSec: 0, userSec: 0, sysSec: 0, wallSec, ok: false, note: "报错探针意外以退出码 0 通过（漏报诊断）" };
    }
    if (stderrTxt.includes("RangeError") || stderrTxt.includes("内部错误")) {
      return {
        cpuSec: 0,
        userSec: 0,
        sysSec: 0,
        wallSec,
        ok: false,
        note: `报错探针触发异常（退出码 ${r.status}）：${stderrTxt.split(/\r?\n/).filter((l) => l.trim() !== "").slice(0, 2).join(" / ")}`,
      };
    }
    if (!existsSync(outPath)) {
      return { cpuSec: 0, userSec: 0, sysSec: 0, wallSec, ok: false, note: "报错探针缺少 --ai-json 输出文件" };
    }
    const mismatch = verifyExactCodes(readFileSync(outPath, "utf8"), expectCodes);
    if (mismatch !== null) {
      return { cpuSec: 0, userSec: 0, sysSec: 0, wallSec, ok: false, note: mismatch };
    }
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
    for (const p of PROBES) {
      const exp =
        p.expectCodes !== undefined
          ? `（预期报错 ${Object.entries(p.expectCodes).map(([k, v]) => `${k}×${v}`).join(", ")}）`
          : "（零诊断）";
      console.log(`${p.name}\tCPU 阈值 ${p.cpuLimitSec.toFixed(1)} 秒（卡死上限 ${CPU_RLIMIT_SOFT_SEC} 秒）${exp}`);
    }
    return 0;
  }
  const dir = mkdtempSync(join(tmpdir(), "jenny-perf-"));
  const preloadPath = join(dir, "preload.mjs");
  const rusagePath = join(dir, "rusage.json");
  const outPath = join(dir, "ai_out.json");
  writeFileSync(preloadPath, PRELOAD_SRC);
  const rows: string[] = [];
  let bad = 0;
  try {
    for (const p of PROBES) {
      const file = join(dir, `${p.name}.jn`);
      writeFileSync(file, p.source);
      let r = runOnce(file, preloadPath, rusagePath, outPath, p.expectCodes);
      if (r.ok && r.cpuSec > p.cpuLimitSec) {
        const r2 = runOnce(file, preloadPath, rusagePath, outPath, p.expectCodes);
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
