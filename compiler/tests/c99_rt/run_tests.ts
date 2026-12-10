// ============================================================================
// tests/c99_rt/run_tests —— libjenny_rt v1 全同步域与双模式 GC/黄金流纯 C 单测驱动（regress E48）
//
// 依据：docs/handoff/T-20261207-c99-1a-rt-core.md、docs/handoff/T-20261207-c99-1b-rt-gc.md
// 零模块级可变状态（符合 E37 / tsconfig strict）。
// ============================================================================

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  GOLDEN_EVENT_KINDS,
  serializeGoldenStream,
  validateGoldenEvent,
  validateGoldenHeader,
  type GoldenGcPolicy,
  type GoldenStreamEvent,
  type GoldenStreamHeader,
} from "../../runtime/golden_stream.ts";

interface CmdResult {
  readonly ok: boolean;
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stdout: string;
  readonly stderr: string;
}

interface Toolchain {
  readonly cc: string;
  readonly kind: "clang" | "gcc";
  readonly isWin: boolean;
}

function runCmd(cmd: string, args: readonly string[], cwd?: string): CmdResult {
  const r = spawnSync(cmd, [...args], { cwd, encoding: "utf8", windowsHide: true });
  return {
    ok: r.error === undefined && r.status === 0,
    code: r.status,
    signal: r.signal,
    stdout: r.stdout ?? "",
    stderr: r.stderr ?? "",
  };
}

function detectCompiler(): Toolchain | null {
  const isWin = process.platform === "win32";
  const envCc = process.env["JENNY_CC"];
  const candidates: string[] = [];
  if (envCc !== undefined && envCc.trim() !== "") candidates.push(envCc.trim());
  if (isWin) {
    candidates.push("clang", "C:\\Tools\\LLVM\\bin\\clang.exe", "gcc", "C:\\msys2\\ucrt64\\bin\\gcc.exe");
  } else {
    candidates.push("clang", "gcc");
  }
  for (const cc of candidates) {
    if ((cc.includes("\\") || cc.includes("/")) && !existsSync(cc)) continue;
    const probe = runCmd(cc, ["--version"]);
    if (probe.ok) {
      const out = `${probe.stdout}\n${probe.stderr}`.toLowerCase();
      const kind: "clang" | "gcc" = out.includes("clang") ? "clang" : "gcc";
      return { cc, kind, isWin };
    }
  }
  return null;
}

function probeCapability(
  tc: Toolchain,
  tmp: string,
  name: string,
  extraFlags: readonly string[],
): { readonly supported: boolean; readonly reason: string } {
  const probeSrc = join(tmp, `${name}.c`);
  writeFileSync(
    probeSrc,
    "#include <stdint.h>\n#include <stdatomic.h>\nint main(void) { _Atomic uint32_t x = 1u; return (int)(atomic_load(&x) - 1u); }\n",
    "utf8",
  );
  const bin = join(tmp, `${name}${tc.isWin ? ".exe" : ""}`);
  const args = ["-std=c11", ...extraFlags, probeSrc, "-o", bin];
  const comp = runCmd(tc.cc, args);
  if (!comp.ok) {
    const line = `${comp.stderr}\n${comp.stdout}`.trim().split(/\r?\n/)[0] ?? "compile failed";
    return { supported: false, reason: line.slice(0, 120) };
  }
  const exec = runCmd(bin, []);
  if (!exec.ok) {
    const line = `${exec.stderr}\n${exec.stdout}`.trim().split(/\r?\n/)[0] ?? `exit ${String(exec.code)}`;
    return { supported: false, reason: line.slice(0, 120) };
  }
  return { supported: true, reason: "ok" };
}

function compileAndRunSuite(
  tc: Toolchain,
  tmp: string,
  tag: string,
  rtDir: string,
  sources: readonly string[],
  extraFlags: readonly string[],
  extraLinkFlags: readonly string[] = [],
  runArgs: readonly string[] = [],
): { readonly ok: boolean; readonly detail: string; readonly stdout: string; readonly bin: string } {
  const bin = join(tmp, `${tag}${tc.isWin ? ".exe" : ""}`);
  const args = [
    "-std=c11",
    "-Wall",
    "-Wextra",
    "-Werror=implicit-function-declaration",
    `-I${rtDir}`,
    ...extraFlags,
    ...sources,
    ...extraLinkFlags,
    "-o",
    bin,
  ];
  const comp = runCmd(tc.cc, args);
  if (!comp.ok) {
    return {
      ok: false,
      bin,
      stdout: "",
      detail: `${tag} 编译失败：\n${comp.stderr || comp.stdout}`.trim(),
    };
  }
  const exec = runCmd(bin, runArgs);
  const combined = `${exec.stderr}\n${exec.stdout}`;
  if (!exec.ok || combined.includes("runtime error:")) {
    return {
      ok: false,
      bin,
      stdout: exec.stdout,
      detail: `${tag} 运行失败（code=${String(exec.code)} sig=${String(exec.signal)}）：\n${exec.stderr || exec.stdout}`.trim(),
    };
  }
  return { ok: true, bin, stdout: exec.stdout, detail: exec.stdout.trim() };
}

function detectNmTool(): string | null {
  const candidates = process.platform === "win32"
    ? ["llvm-nm", "C:\\Tools\\LLVM\\bin\\llvm-nm.exe", "nm", "C:\\Tools\\msys2\\ucrt64\\bin\\nm.exe"]
    : ["nm", "llvm-nm"];
  for (const bin of candidates) {
    if ((bin.includes("\\") || bin.includes("/")) && !existsSync(bin)) continue;
    if (runCmd(bin, ["--version"]).ok) return bin;
  }
  return null;
}

function checkForbiddenSymbols(bin: string, forbidden: readonly string[]): { readonly ok: boolean; readonly detail: string } {
  if (process.platform === "win32") return { ok: true, detail: "win32 跳过可执行文件 nm 符号表复核" };
  const nmTool = detectNmTool();
  if (nmTool === null) return { ok: true, detail: "宿主无 nm，跳过符号表复核" };
  const nm = runCmd(nmTool, ["-g", bin]);
  if (!nm.ok) return { ok: true, detail: "nm 执行失败，跳过符号表复核" };
  const hits: string[] = [];
  for (const line of nm.stdout.split(/\r?\n/)) {
    for (const sym of forbidden) {
      if (line.includes(sym)) hits.push(line.trim());
    }
  }
  if (hits.length > 0) {
    return { ok: false, detail: `二进制存在禁止符号残留：${hits.slice(0, 5).join("; ")}` };
  }
  return { ok: true, detail: "nm -g 0 残留符号" };
}

/**
 * 单独编译为 .o 并用不带 -g 的 nm 扫描全部符号（含 static 私有函数），
 * 封死可执行文件 nm -g 看不到 static 辅助函数残留的盲区（C99-1b 验收告知项 3）。
 */
function checkObjectSymbols(
  tc: Toolchain,
  tmp: string,
  tag: string,
  rtDir: string,
  srcFile: string,
  extraFlags: readonly string[],
  opts: { readonly forbidden?: readonly string[]; readonly expectZeroDefined?: boolean },
): { readonly ok: boolean; readonly detail: string } {
  const nmTool = detectNmTool();
  if (nmTool === null) return { ok: true, detail: "宿主无 nm/llvm-nm，跳过 .o 符号表复核" };
  const obj = join(tmp, `${tag}.o`);
  const comp = runCmd(tc.cc, ["-c", "-std=c11", "-Wall", "-Wextra", `-I${rtDir}`, ...extraFlags, srcFile, "-o", obj]);
  if (!comp.ok) {
    return { ok: false, detail: `${tag}.o 编译失败：\n${comp.stderr || comp.stdout}`.trim() };
  }
  const nm = runCmd(nmTool, [obj]);
  if (!nm.ok) return { ok: true, detail: "nm 扫描 .o 不可用，跳过" };
  const lines = nm.stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== "");
  if (opts.expectZeroDefined === true) {
    // 排除 COFF/ELF 段节元数据符号（如 @feat.00 / .file / .text / .rdata）与未定义符号（U）
    const defined = lines.filter((l) => {
      if (l.startsWith("U ") || /\sU\s/.test(l)) return false;
      const name = l.split(/\s+/).pop() ?? "";
      if (name === "" || name.startsWith(".") || name.startsWith("@") || name.startsWith("$")) return false;
      return /\s[tTdDbBrR]\s/.test(` ${l} `);
    });
    if (defined.length > 0) {
      return { ok: false, detail: `${tag}.o 期望零定义符号，实得：${defined.slice(0, 5).join("; ")}` };
    }
    return { ok: true, detail: `${tag}.o 0 定义符号` };
  }
  const forbidden = opts.forbidden ?? [];
  const hits: string[] = [];
  for (const line of lines) {
    for (const sym of forbidden) {
      if (line.includes(sym)) hits.push(line);
    }
  }
  if (hits.length > 0) {
    return { ok: false, detail: `${tag}.o 存在禁止符号残留（含 static）：${hits.slice(0, 5).join("; ")}` };
  }
  return { ok: true, detail: `${tag}.o nm 0 残留符号` };
}

function verifyGoldenNdjson(
  rawNdjson: string,
  expectedPolicy: GoldenGcPolicy,
  requireAll13Kinds: boolean,
  requireCycleLeakMinor: boolean,
): { readonly ok: boolean; readonly detail: string } {
  const normalized = rawNdjson.replace(/\r\n/g, "\n");
  if (!normalized.endsWith("\n")) {
    return { ok: false, detail: "黄金事件流末尾缺少换行符" };
  }
  const lines = normalized.slice(0, -1).split("\n");
  if (lines.length < 2) {
    return { ok: false, detail: `黄金事件流至少需流头+1条事件，实得 ${lines.length} 行` };
  }
  let header: GoldenStreamHeader;
  try {
    header = validateGoldenHeader(JSON.parse(lines[0]!));
  } catch (err) {
    return { ok: false, detail: `流头校验失败：${String(err)}` };
  }
  if (header.backend !== "c99") {
    return { ok: false, detail: `流头 backend 期望 "c99"，实得 "${header.backend}"` };
  }
  if (header.gc_policy !== expectedPolicy) {
    return { ok: false, detail: `流头 gc_policy 期望 "${expectedPolicy}"，实得 "${header.gc_policy}"` };
  }
  const events: GoldenStreamEvent[] = [];
  const seenKinds = new Set<string>();
  let sawCycleLeakMinor = false;
  let sawDomainEnd = false;
  for (let i = 1; i < lines.length; i++) {
    let ev: GoldenStreamEvent;
    try {
      ev = validateGoldenEvent(JSON.parse(lines[i]!));
    } catch (err) {
      return { ok: false, detail: `第 ${i + 1} 行事件校验失败：${String(err)}（原文：${lines[i]}）` };
    }
    if (ev.seq !== i) {
      return { ok: false, detail: `第 ${i + 1} 行 seq 必须连续递增，期望 ${i}，实得 ${ev.seq}` };
    }
    events.push(ev);
    seenKinds.add(ev.kind);
    if (ev.kind === "diag_event" && ev.level === "minor" && ev.code === "GC_CYCLE_LEAK_DETECTED") {
      sawCycleLeakMinor = true;
    }
    if (ev.kind === "domain_end") {
      sawDomainEnd = true;
    }
  }
  let canonical: string;
  try {
    canonical = serializeGoldenStream(header, events);
  } catch (err) {
    return { ok: false, detail: `serializeGoldenStream 失败：${String(err)}` };
  }
  if (canonical !== normalized) {
    const cLines = canonical.split("\n");
    const rLines = normalized.split("\n");
    for (let i = 0; i < Math.max(cLines.length, rLines.length); i++) {
      if (cLines[i] !== rLines[i]) {
        return {
          ok: false,
          detail: `黄金事件流键序/序列化第 ${i + 1} 行逐字节不一致：\n  C 原始: ${rLines[i] ?? "<EOF>"}\n  标准序: ${cLines[i] ?? "<EOF>"}`,
        };
      }
    }
    return { ok: false, detail: "黄金事件流与 serializeGoldenStream 逐字节不一致" };
  }
  if (requireAll13Kinds) {
    const missing: string[] = [];
    for (const k of GOLDEN_EVENT_KINDS) {
      if (!seenKinds.has(k)) missing.push(k);
    }
    if (missing.length > 0) {
      return { ok: false, detail: `黄金事件流缺少事件类：${missing.join(", ")}` };
    }
  }
  if (requireCycleLeakMinor && (!sawCycleLeakMinor || !sawDomainEnd)) {
    return {
      ok: false,
      detail: `MODE=2 事件流缺少必含事件（sawCycleLeakMinor=${String(sawCycleLeakMinor)}, sawDomainEnd=${String(sawDomainEnd)}）`,
    };
  }
  return { ok: true, detail: `${events.length} 条事件 / ${seenKinds.size} 类 0 违例逐字节一致` };
}

function main(): number {
  const here = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(here, "..", "..", "..");
  const rtDir = join(repoRoot, "runtime", "c99");

  const tc = detectCompiler();
  if (tc === null) {
    console.error("E48 失败：未探测到可用系统 C 编译器（clang / gcc，或环境变量 JENNY_CC）。");
    return 1;
  }

  const baseRtSources = [
    join(rtDir, "rt_core.c"),
    join(rtDir, "rt_stack.c"),
    join(rtDir, "rt_arena.c"),
    join(rtDir, "rt_handle.c"),
  ];
  const gcRtSources = [...baseRtSources, join(rtDir, "rt_gc.c")];
  const gcGoldenSources = [...gcRtSources, join(rtDir, "rt_golden.c")];
  const baseSuiteFiles: readonly [string, string][] = [
    ["core", join(rtDir, "tests", "test_rt_core.c")],
    ["stack", join(rtDir, "tests", "test_rt_stack.c")],
    ["arena", join(rtDir, "tests", "test_rt_arena.c")],
    ["handle", join(rtDir, "tests", "test_rt_handle.c")],
  ];
  const gcTestFile = join(rtDir, "tests", "test_rt_gc.c");

  const tmp = mkdtempSync(join(tmpdir(), "jenny_c99_rt_"));
  try {
    let passedGroups = 0;
    let totalGroups = 0;
    const notes: string[] = [];
    const failures: string[] = [];

    const runMatrixGroup = (
      label: string,
      extraFlags: readonly string[],
      extraLinkFlags: readonly string[] = [],
      includeForcedChunked = false,
    ): void => {
      totalGroups += 1;
      let groupOk = true;
      for (const [name, testFile] of baseSuiteFiles) {
        const res = compileAndRunSuite(
          tc,
          tmp,
          `${label}_${name}`,
          rtDir,
          [...baseRtSources, testFile],
          ["-DJENNY_RT_AUDIT_ALLOC=1", "-DJENNY_RT_TEST_FATAL_TRAP=1", ...extraFlags],
          extraLinkFlags,
        );
        if (!res.ok) {
          groupOk = false;
          failures.push(`[${label}/${name}] ${res.detail}`);
        }
      }
      if (includeForcedChunked) {
        const res = compileAndRunSuite(
          tc,
          tmp,
          `${label}_stack_chunked`,
          rtDir,
          [...baseRtSources, join(rtDir, "tests", "test_rt_stack.c")],
          ["-DJENNY_RT_AUDIT_ALLOC=1", "-DJENNY_RT_TEST_FATAL_TRAP=1", "-DJENNY_RT_FORCE_CHUNKED_FRAME_STACK=1", ...extraFlags],
          extraLinkFlags,
        );
        if (!res.ok) {
          groupOk = false;
          failures.push(`[${label}/stack_chunked] ${res.detail}`);
        }
      }
      if (groupOk) {
        passedGroups += 1;
        notes.push(`${label}✅`);
      } else {
        notes.push(`${label}❌`);
      }
    };

    const runGcModeGroup = (
      label: string,
      mode: 1 | 2 | 3,
      extraFlags: readonly string[],
      checkGolden: boolean,
      forbiddenSyms: readonly string[],
    ): void => {
      totalGroups += 1;
      const flags = [
        "-DJENNY_RT_AUDIT_ALLOC=1",
        "-DJENNY_RT_TEST_FATAL_TRAP=1",
        `-DJENNY_RT_GC_MODE=${mode}`,
        ...(mode === 3 ? ["-DJENNY_RT_AUDIT_GC=1"] : []),
        ...(checkGolden ? ["-DJENNY_RT_GOLDEN_STREAM=1"] : []),
        ...extraFlags,
      ];
      const srcs = checkGolden ? gcGoldenSources : gcRtSources;
      const res = compileAndRunSuite(tc, tmp, `${label}_gc_m${mode}`, rtDir, [...srcs, gcTestFile], flags);
      let ok = res.ok;
      if (!res.ok) {
        failures.push(`[${label}] ${res.detail}`);
      }
      if (ok && forbiddenSyms.length > 0) {
        const sym = checkForbiddenSymbols(res.bin, forbiddenSyms);
        if (!sym.ok) {
          ok = false;
          failures.push(`[${label}/nm] ${sym.detail}`);
        }
        const objSym = checkObjectSymbols(tc, tmp, `${label}_rt_gc`, rtDir, join(rtDir, "rt_gc.c"), flags, {
          forbidden: forbiddenSyms,
        });
        if (!objSym.ok) {
          ok = false;
          failures.push(`[${label}/nm_obj] ${objSym.detail}`);
        }
      }
      if (ok && checkGolden) {
        const gRun = runCmd(res.bin, ["--emit-golden"]);
        if (!gRun.ok || gRun.stderr.includes("runtime error:")) {
          ok = false;
          failures.push(`[${label}/golden_run] 失败(code=${String(gRun.code)}): ${gRun.stderr || gRun.stdout}`);
        } else {
          const policy: GoldenGcPolicy = mode === 3 ? "cyclic" : "rc_only";
          const gv = verifyGoldenNdjson(gRun.stdout, policy, mode === 3, mode === 2);
          if (!gv.ok) {
            ok = false;
            failures.push(`[${label}/golden_verify] ${gv.detail}`);
          }
        }
      }
      if (ok) {
        passedGroups += 1;
        notes.push(`${label}✅`);
      } else {
        notes.push(`${label}❌`);
      }
    };

    // 1) 64 位单线程 (SINGLE_THREADED=1) + 强制分块帧栈
    runMatrixGroup("64bit_ST1", ["-DJENNY_RT_SINGLE_THREADED=1"], [], true);

    // 2) 64 位多线程原子/锁档 (SINGLE_THREADED=0)
    const mtLink = tc.isWin ? [] : ["-pthread"];
    runMatrixGroup("64bit_ST0", ["-DJENNY_RT_SINGLE_THREADED=0"], mtLink, false);

    // 3) 64 位 GC 三档（MODE=3 cyclic + 13类黄金流 + 审计；MODE=2 rc_only Debug + Tarjan + 黄金流 + 裁剪；MODE=1 rc_only Release + 裁剪）
    runGcModeGroup("gc64_m3_golden", 3, [], true, []);
    runGcModeGroup("gc64_m2_rcdbg", 2, [], true, [
      "__jn_gc_shadow_",
      "__jn_gc_comp_",
      "__jn_gc_collect_",
      "__jn_gc_safepoint_audit",
    ]);
    runGcModeGroup("gc64_m1_rcrel", 1, [], false, [
      "__jn_gc_shadow_",
      "__jn_gc_comp_",
      "__jn_gc_collect_",
      "__jn_gc_mark_",
      "__jn_gc_safepoint_audit",
      "tarjan",
      "sweep",
    ]);

    // 4) 裁剪宏置 0 + 生产零 *_for_test / __jn_gc_* / __jn_golden_* 符号残留
    totalGroups += 1;
    const prune = compileAndRunSuite(
      tc,
      tmp,
      "prune0",
      rtDir,
      [join(rtDir, "rt_core.c"), join(rtDir, "rt_gc.c"), join(rtDir, "rt_golden.c"), join(rtDir, "tests", "test_rt_prune.c")],
      [
        "-DJENNY_RT_AUDIT_ALLOC=1",
        "-DJENNY_RT_ENABLE_FRAME_STACK=0",
        "-DJENNY_RT_ENABLE_ARENA=0",
        "-DJENNY_RT_ENABLE_HANDLE=0",
        "-DJENNY_RT_GC_MODE=0",
        "-DJENNY_RT_GOLDEN_STREAM=0",
      ],
    );
    if (!prune.ok) {
      failures.push(`[prune0] ${prune.detail}`);
      notes.push("prune0❌");
    } else {
      const sym = checkForbiddenSymbols(prune.bin, [
        "__jn_stack_",
        "__jn_arena_",
        "__jn_handle_",
        "__jn_rcheck_",
        "__jn_gc_",
        "__jn_golden_",
        "_for_test",
      ]);
      const pruneFlags = [
        "-DJENNY_RT_AUDIT_ALLOC=1",
        "-DJENNY_RT_ENABLE_FRAME_STACK=0",
        "-DJENNY_RT_ENABLE_ARENA=0",
        "-DJENNY_RT_ENABLE_HANDLE=0",
        "-DJENNY_RT_GC_MODE=0",
        "-DJENNY_RT_GOLDEN_STREAM=0",
      ];
      const gcObjSym = checkObjectSymbols(tc, tmp, "prune0_rt_gc", rtDir, join(rtDir, "rt_gc.c"), pruneFlags, {
        expectZeroDefined: true,
      });
      const goldenObjSym = checkObjectSymbols(tc, tmp, "prune0_rt_golden", rtDir, join(rtDir, "rt_golden.c"), pruneFlags, {
        expectZeroDefined: true,
      });
      if (!sym.ok || !gcObjSym.ok || !goldenObjSym.ok) {
        if (!sym.ok) failures.push(`[prune0/nm] ${sym.detail}`);
        if (!gcObjSym.ok) failures.push(`[prune0/nm_gc_obj] ${gcObjSym.detail}`);
        if (!goldenObjSym.ok) failures.push(`[prune0/nm_golden_obj] ${goldenObjSym.detail}`);
        notes.push("prune0❌");
      } else {
        passedGroups += 1;
        notes.push("prune0✅");
      }
    }

    // 探测 32 位原生目标能力
    const flag32 = tc.isWin && tc.kind === "clang" ? ["--target=i686-pc-windows-msvc"] : ["-m32"];
    const cap32 = probeCapability(tc, tmp, "probe32", flag32);

    // 5) 全模块默认生产配置档（含 rt_gc.c 四档 MODE=0..3 + rt_golden.c，无 JENNY_RT_TEST_FATAL_TRAP，-Werror，零 _for_test 符号）
    totalGroups += 1;
    const prodVariants: { readonly tag: string; readonly flags: readonly string[]; readonly link: readonly string[] }[] = [
      { tag: "64_ST1_M0", flags: ["-DJENNY_RT_SINGLE_THREADED=1", "-DJENNY_RT_GC_MODE=0"], link: [] },
      { tag: "64_ST0_M0", flags: ["-DJENNY_RT_SINGLE_THREADED=0", "-DJENNY_RT_GC_MODE=0"], link: mtLink },
      { tag: "64_M1", flags: ["-DJENNY_RT_SINGLE_THREADED=1", "-DJENNY_RT_GC_MODE=1"], link: [] },
      { tag: "64_M2", flags: ["-DJENNY_RT_SINGLE_THREADED=1", "-DJENNY_RT_GC_MODE=2"], link: [] },
      { tag: "64_M3", flags: ["-DJENNY_RT_SINGLE_THREADED=1", "-DJENNY_RT_GC_MODE=3", "-DJENNY_RT_AUDIT_GC=1", "-DJENNY_RT_GOLDEN_STREAM=1"], link: [] },
      { tag: "64_PORTABLE_ARITH", flags: ["-DJENNY_RT_SINGLE_THREADED=1", "-DJENNY_RT_GC_MODE=0", "-DJN_FORCE_PORTABLE_ARITH=1"], link: [] },
    ];
    if (cap32.supported) {
      prodVariants.push(
        { tag: "32_ST1_M0", flags: [...flag32, "-DJENNY_RT_SINGLE_THREADED=1", "-DJENNY_RT_GC_MODE=0"], link: [] },
        { tag: "32_ST0_M0", flags: [...flag32, "-DJENNY_RT_SINGLE_THREADED=0", "-DJENNY_RT_GC_MODE=0"], link: mtLink },
        { tag: "32_M3", flags: [...flag32, "-DJENNY_RT_SINGLE_THREADED=1", "-DJENNY_RT_GC_MODE=3", "-DJENNY_RT_GOLDEN_STREAM=1"], link: [] },
      );
    }
    let prodAllOk = true;
    for (const pv of prodVariants) {
      const pBin = join(tmp, `prod_all_${pv.tag}${tc.isWin ? ".exe" : ""}`);
      const pComp = runCmd(tc.cc, [
        "-std=c11",
        "-Wall",
        "-Wextra",
        "-Werror",
        `-I${rtDir}`,
        ...pv.flags,
        ...gcGoldenSources,
        join(rtDir, "tests", "test_fatal_abort.c"),
        ...pv.link,
        "-o",
        pBin,
      ]);
      if (!pComp.ok) {
        prodAllOk = false;
        failures.push(`[prod_all/${pv.tag}] -Werror 编译失败：\n${pComp.stderr || pComp.stdout}`.trim());
        continue;
      }
      const pSym = checkForbiddenSymbols(pBin, ["_for_test"]);
      if (!pSym.ok) {
        prodAllOk = false;
        failures.push(`[prod_all/${pv.tag}/nm] ${pSym.detail}`);
      }
    }
    if (prodAllOk) {
      passedGroups += 1;
      notes.push("prod_all✅");
    } else {
      notes.push("prod_all❌");
    }

    // 6) 生产态真实子进程终止（fatal 与无锚点 recoverable 两条路径均须非零退出且无 0x 裸地址）
    totalGroups += 1;
    const abortBin = join(tmp, `prod_abort${tc.isWin ? ".exe" : ""}`);
    const abortComp = runCmd(tc.cc, [
      "-std=c11",
      "-Wall",
      "-Wextra",
      "-Werror=implicit-function-declaration",
      `-I${rtDir}`,
      "-DJENNY_RT_ENABLE_FRAME_STACK=0",
      "-DJENNY_RT_ENABLE_ARENA=0",
      "-DJENNY_RT_ENABLE_HANDLE=0",
      "-DJENNY_RT_GC_MODE=0",
      join(rtDir, "rt_core.c"),
      join(rtDir, "tests", "test_fatal_abort.c"),
      "-o",
      abortBin,
    ]);
    if (!abortComp.ok) {
      failures.push(`[prod_abort] 编译失败：${abortComp.stderr || abortComp.stdout}`);
      notes.push("prod_abort❌");
    } else {
      const rFatal = runCmd(abortBin, ["fatal"]);
      const rRec = runCmd(abortBin, ["recoverable"]);
      const fatalOk = !rFatal.ok && rFatal.stderr.includes("OUT_OF_MEMORY") && !rFatal.stderr.includes("0x");
      const recOk = !rRec.ok && rRec.stderr.includes("INDEX_OUT_OF_BOUNDS") && !rRec.stderr.includes("0x");
      if (fatalOk && recOk) {
        passedGroups += 1;
        notes.push("prod_abort✅");
      } else {
        failures.push(
          `[prod_abort] 异常：fatal(ok=${String(rFatal.ok)}, stderr=${rFatal.stderr.trim()}) recoverable(ok=${String(rRec.ok)}, stderr=${rRec.stderr.trim()})`,
        );
        notes.push("prod_abort❌");
      }
    }

    // 6b) P-42 便携 ISO C99 回退路径（-Werror + JN_FORCE_PORTABLE_ARITH=1，全平台常驻）
    totalGroups += 1;
    const portCore = compileAndRunSuite(
      tc,
      tmp,
      "portable_arith_core",
      rtDir,
      [...baseRtSources, join(rtDir, "tests", "test_rt_core.c")],
      ["-Werror", "-DJENNY_RT_TEST_FATAL_TRAP=1", "-DJENNY_RT_AUDIT_ALLOC=1", "-DJENNY_RT_SINGLE_THREADED=1", "-DJN_FORCE_PORTABLE_ARITH=1"],
    );
    if (portCore.ok) {
      passedGroups += 1;
      notes.push("portable_arith✅");
    } else {
      failures.push(`[portable_arith] ${portCore.detail}`);
      notes.push("portable_arith❌");
    }

    // 7) 真 32 位原生目标（Linux -m32 / Windows clang --target=i686-pc-windows-msvc）含 GC 三档
    if (cap32.supported) {
      runMatrixGroup("32bit_ST1", [...flag32, "-DJENNY_RT_SINGLE_THREADED=1"], [], false);
      runMatrixGroup("32bit_ST0", [...flag32, "-DJENNY_RT_SINGLE_THREADED=0"], mtLink, false);
      runGcModeGroup("gc32_m3", 3, flag32, true, []);
      runGcModeGroup("gc32_m2", 2, flag32, true, ["__jn_gc_shadow_", "__jn_gc_comp_", "__jn_gc_collect_"]);
      runGcModeGroup("gc32_m1", 1, flag32, false, ["__jn_gc_shadow_", "__jn_gc_comp_", "__jn_gc_collect_", "__jn_gc_mark_"]);
    } else {
      console.log(`32 位：跳过（${cap32.reason}）`);
      notes.push("32bit跳过");
    }

    // 8) ASan + UBSan 不可恢复消毒器档（Linux 可用时实跑，含 GC MODE=3 与 MODE=2）
    if (!tc.isWin) {
      const sanFlags = ["-fsanitize=address,undefined", "-fno-sanitize-recover=all", "-fno-omit-frame-pointer", "-g"];
      const capSan = probeCapability(tc, tmp, "probe_san", sanFlags);
      if (capSan.supported) {
        runMatrixGroup("64bit_ASan_UBSan", [...sanFlags, "-DJENNY_RT_SINGLE_THREADED=1"], [], true);
        runGcModeGroup("gc64_m3_ASan", 3, sanFlags, true, []);
        runGcModeGroup("gc64_m2_ASan", 2, sanFlags, true, []);
        // P-42 便携 ISO C99 回退路径（含 4 乘 u64 宽乘与无内建溢出/位计数）在 -Werror + ASan/UBSan 下全量实跑
        totalGroups += 1;
        const portSan = compileAndRunSuite(
          tc,
          tmp,
          "portable_arith_ASan_UBSan",
          rtDir,
          [...baseRtSources, join(rtDir, "tests", "test_rt_core.c")],
          ["-Werror", "-DJENNY_RT_TEST_FATAL_TRAP=1", "-DJENNY_RT_AUDIT_ALLOC=1", "-DJENNY_RT_SINGLE_THREADED=1", "-DJN_FORCE_PORTABLE_ARITH=1", ...sanFlags],
        );
        if (portSan.ok) {
          passedGroups += 1;
          notes.push("portable_arith_ASan✅");
        } else {
          failures.push(`[portable_arith_ASan] ${portSan.detail}`);
          notes.push("portable_arith_ASan❌");
        }
      } else {
        console.log(`sanitize：跳过（${capSan.reason}）`);
        notes.push("sanitize跳过");
      }
    } else {
      console.log("sanitize：跳过（Windows 宿主未启用 Linux ASan/UBSan 档）");
      notes.push("sanitize跳过");
    }

    for (const f of failures) console.error(`❌ ${f}`);
    console.log(`${passedGroups} / ${totalGroups} 通过（${tc.kind}；${notes.join(" ")}）`);
    return failures.length === 0 ? 0 : 1;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

process.exit(main());
