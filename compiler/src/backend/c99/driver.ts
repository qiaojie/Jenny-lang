// ============================================================================
// backend/c99/driver —— 原生 C11 编译驱动、.jenny-cache/rt 原子缓存与执行/测试封装
//
// 约束：零模块级可变状态（E37 安全）；严守 E43 规则 7（只用 node:* 与 backend/c99）。
// ============================================================================

import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  C99CodegenError,
  type C99BuildOptions,
  type C99BuildResult,
  type C99CodegenResult,
  type C99RunOptions,
  type C99RunResult,
} from "./types.ts";

const RUNTIME_C99_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../runtime/c99");
const RT_HASH_FILES = [
  "jn_rt.h",
  "rt_config.h",
  "rt_core.h",
  "rt_core.c",
  "rt_golden.h",
  "rt_golden.c",
  "rt_stack.h",
  "rt_stack.c",
  "rt_arena.h",
  "rt_arena.c",
  "rt_handle.h",
  "rt_handle.c",
  "rt_gc.h",
  "rt_gc.c",
] as const;

/** 按 jenny_build_cfg.h 物理裁剪宏选取需编入 libjenny_rt.a 的纯 C 运行时源文件（C99-2b 裁剪门禁） */
function selectRuntimeSources(buildCfgHeader: string): string[] {
  const macroInt = (name: string, fallback: number): number => {
    const m = new RegExp(`#\\s*define\\s+${name}\\s+(\\d+)`).exec(buildCfgHeader);
    return m !== null ? Number(m[1]) : fallback;
  };
  const srcs: string[] = ["rt_core.c", "rt_golden.c"];
  if (macroInt("JENNY_RT_ENABLE_FRAME_STACK", 0) >= 1) srcs.push("rt_stack.c");
  if (macroInt("JENNY_RT_ENABLE_ARENA", 0) >= 1) srcs.push("rt_arena.c");
  if (macroInt("JENNY_RT_ENABLE_HANDLE", 0) >= 1) srcs.push("rt_handle.c");
  if (macroInt("JENNY_RT_GC_MODE", 0) >= 1) srcs.push("rt_gc.c");
  return srcs;
}

export interface ToolchainInfo {
  readonly cc: string;
  readonly ar: string;
  readonly ccVersionLine: string;
}

/** 探测可用的 C11 编译器与归档器（优先用户 --cc > JENNY_CC > clang > gcc） */
export function detectC99Toolchain(ccOverride?: string): ToolchainInfo {
  const candidates: string[] = [];
  if (ccOverride !== undefined && ccOverride.trim() !== "") candidates.push(ccOverride.trim());
  if (process.env.JENNY_CC !== undefined && process.env.JENNY_CC.trim() !== "") candidates.push(process.env.JENNY_CC.trim());
  candidates.push("clang", "gcc");

  let chosenCc: string | null = null;
  let versionLine = "";
  for (const cand of candidates) {
    const res = spawnSync(cand, ["--version"], { encoding: "utf8" });
    if (res.status === 0) {
      chosenCc = cand;
      versionLine = (res.stdout || res.stderr || "").split(/\r?\n/)[0]?.trim() ?? cand;
      break;
    }
  }
  if (chosenCc === null) {
    throw new C99CodegenError("NO_C_COMPILER", `未找到可用的 C11 编译器（尝试了 ${candidates.join(", ")}），请通过 --cc 或 JENNY_CC 指定`);
  }

  const arCandidates = chosenCc.includes("clang") ? ["llvm-ar", "ar"] : ["ar", "llvm-ar"];
  let chosenAr = "ar";
  for (const cand of arCandidates) {
    const res = spawnSync(cand, ["--version"], { encoding: "utf8" });
    if (res.status === 0) {
      chosenAr = cand;
      break;
    }
  }
  return { cc: chosenCc, ar: chosenAr, ccVersionLine: versionLine };
}

/** 规范化 --sanitize 列表（去重排序，兼容 asan/address、ubsan/undefined、lsan/leak） */
export function normalizeSanitizers(list?: readonly string[]): readonly string[] {
  if (list === undefined || list.length === 0) return [];
  const out = new Set<string>();
  for (const raw of list) {
    for (const part of raw.split(",")) {
      const s = part.trim().toLowerCase();
      if (s === "") continue;
      if (s === "asan" || s === "address") out.add("address");
      else if (s === "ubsan" || s === "undefined") out.add("undefined");
      else if (s === "lsan" || s === "leak") out.add("leak");
      else throw new C99CodegenError("INVALID_SANITIZER", `不支持的 sanitizer 选项：\`${s}\`（可选 address/asan, undefined/ubsan, leak/lsan）`);
    }
  }
  return [...out].sort();
}

/** 构建目标架构标志（32/64 位与显式 target triple） */
function buildTargetFlags(targetPtrBytes: 4 | 8, targetTriple?: string): string[] {
  if (targetTriple !== undefined && targetTriple.trim() !== "") {
    return [`--target=${targetTriple.trim()}`];
  }
  if (targetPtrBytes === 4) {
    return process.platform === "win32" ? ["--target=i686-pc-windows-msvc"] : ["-m32"];
  }
  return [];
}

/** 构建公共 C11 编译标志 */
/** 工具链是否 Clang（按 --version 首行判断，覆盖 cc 软链到 clang 的情形） */
function isClangToolchain(tc: ToolchainInfo): boolean {
  return /clang/i.test(tc.ccVersionLine) || /clang/i.test(basename(tc.cc));
}

function buildCommonCFlags(opts: {
  readonly toolchain: ToolchainInfo;
  readonly targetPtrBytes: 4 | 8;
  readonly targetTriple?: string;
  readonly release: boolean;
  readonly sanitizers: readonly string[];
}): string[] {
  const flags: string[] = [
    "-std=c11",
    "-Wall",
    "-Wextra",
    "-Werror=implicit-function-declaration",
    // D436：只读指针形参与实参类型不一致（如 const void** 传给 void* const*）在 ISO C 属约束违例，GCC ≥ 14 默认报错；
    // 对 GCC 显式升级为错误（GCC 13 及更早也拦）。Clang 不加：Clang 把 D436 这类与“丢弃 const”（const T* 传给 T*）同归
    // -Wincompatible-pointer-types-discards-qualifiers 子组、无法分开，而后者在基线生成码里仍有（句柄运行时经只读接收者槽位写回，
    // 见台账 D437），升级会扩大报错面。Clang 宿主上的复发由 E49 T14 静态守卫与 E50 GCC 常驻档拦截
    ...(isClangToolchain(opts.toolchain) ? [] : ["-Werror=incompatible-pointer-types"]),
    "-Wno-unused-function",
    "-Wno-unused-parameter",
    "-Wno-unused-variable",
    ...(process.platform !== "win32" ? ["-ffunction-sections"] : []),
    opts.release ? "-O2" : "-O0",
  ];
  if (!opts.release) flags.push("-g");
  flags.push(...buildTargetFlags(opts.targetPtrBytes, opts.targetTriple));
  if (opts.sanitizers.length > 0) {
    flags.push(`-fsanitize=${opts.sanitizers.join(",")}`, "-fno-omit-frame-pointer");
  }
  return flags;
}

/** 计算 runtime/c99 静态库缓存哈希（覆盖配置头、目标位宽/三元组、release、sanitize、cc 版本与全部源码） */
export function computeRtCacheHash(params: {
  readonly buildCfgHeader: string;
  readonly targetPtrBytes: 4 | 8;
  readonly targetTriple?: string;
  readonly release: boolean;
  readonly sanitizers: readonly string[];
  readonly ccVersionLine: string;
}): string {
  const h = createHash("sha256");
  h.update(`cfg:\n${params.buildCfgHeader}\n`);
  h.update(`bits:${params.targetPtrBytes};triple:${params.targetTriple ?? ""};rel:${params.release ? 1 : 0};san:${params.sanitizers.join(",")};cc:${params.ccVersionLine}\n`);
  for (const f of RT_HASH_FILES) {
    const p = join(RUNTIME_C99_DIR, f);
    h.update(`file:${f}\n`);
    h.update(readFileSync(p));
    h.update("\n");
  }
  return h.digest("hex").slice(0, 16);
}

/** 获取或原子编译 `.jenny-cache/rt/<cfg_hash>/libjenny_rt.a` */
export function ensureRuntimeStaticLib(params: {
  readonly buildCfgHeader: string;
  readonly targetPtrBytes: 4 | 8;
  readonly targetTriple?: string;
  readonly release: boolean;
  readonly sanitizers: readonly string[];
  readonly toolchain: ToolchainInfo;
  readonly cacheRoot: string;
}): { readonly libPath: string; readonly cfgDir: string; readonly cacheHit: boolean; readonly cacheHash: string } {
  const cacheHash = computeRtCacheHash({
    buildCfgHeader: params.buildCfgHeader,
    targetPtrBytes: params.targetPtrBytes,
    targetTriple: params.targetTriple,
    release: params.release,
    sanitizers: params.sanitizers,
    ccVersionLine: params.toolchain.ccVersionLine,
  });

  const rtRoot = join(params.cacheRoot, "rt");
  const finalDir = join(rtRoot, cacheHash);
  const finalLib = join(finalDir, "libjenny_rt.a");
  const finalCfg = join(finalDir, "jenny_build_cfg.h");

  if (existsSync(finalLib) && existsSync(finalCfg) && statSync(finalLib).size > 0) {
    return { libPath: finalLib, cfgDir: finalDir, cacheHit: true, cacheHash };
  }

  mkdirSync(rtRoot, { recursive: true });
  const tmpDir = join(rtRoot, `.tmp-${cacheHash}-${process.pid}-${randomBytes(4).toString("hex")}`);
  mkdirSync(tmpDir, { recursive: true });

  try {
    writeFileSync(join(tmpDir, "jenny_build_cfg.h"), params.buildCfgHeader, "utf8");
    const cflags = buildCommonCFlags({
      toolchain: params.toolchain,
      targetPtrBytes: params.targetPtrBytes,
      targetTriple: params.targetTriple,
      release: params.release,
      sanitizers: params.sanitizers,
    });
    const objPaths: string[] = [];
    const rtSources = selectRuntimeSources(params.buildCfgHeader);
    for (const src of rtSources) {
      const srcPath = join(RUNTIME_C99_DIR, src);
      const objPath = join(tmpDir, src.replace(/\.c$/, ".o"));
      const args = [
        ...cflags,
        "-DJENNY_RT_USE_BUILD_CFG=1",
        `-I${tmpDir}`,
        `-I${RUNTIME_C99_DIR}`,
        "-c",
        srcPath,
        "-o",
        objPath,
      ];
      const res = spawnSync(params.toolchain.cc, args, { encoding: "utf8" });
      if (res.status !== 0) {
        throw new C99CodegenError(
          "RT_COMPILE_FAILED",
          `编译 runtime/c99/${src} 失败（exit=${res.status}）：\n${res.stderr || res.stdout}`,
        );
      }
      objPaths.push(objPath);
    }

    const tmpLib = join(tmpDir, "libjenny_rt.a");
    const arRes = spawnSync(params.toolchain.ar, ["rcs", tmpLib, ...objPaths], { encoding: "utf8" });
    if (arRes.status !== 0) {
      throw new C99CodegenError("RT_AR_FAILED", `打包 libjenny_rt.a 失败：\n${arRes.stderr || arRes.stdout}`);
    }

    // 原子落盘：目录级 rename；并发情况下若目标已就绪则静默复用
    try {
      renameSync(tmpDir, finalDir);
    } catch {
      if (!existsSync(finalLib)) throw new C99CodegenError("RT_CACHE_RENAME_FAILED", `无法原子写入运行时缓存 ${finalDir}`);
      rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
    return { libPath: finalLib, cfgDir: finalDir, cacheHit: false, cacheHash };
  } catch (err) {
    rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    throw err;
  }
}

/**
 * 归一化 `#line <行号> "<路径>"` 中的临时目录前缀（仅保留行号与基名），
 * 防止测试在随机 `/tmp/...` 临时目录落盘导致相同生成 C 源码错过二进制缓存。
 */
export function normalizeCForBinCacheHash(src: string): string {
  return src.replace(/^#line\s+(\d+)\s+"([^"]*)"$/gm, (_m, line: string, p: string) => {
    const base = p.replace(/.*[/\\]/, "");
    return `#line ${line} "${base}"`;
  });
}

/** 计算生成 C 单元 + 运行时哈希 + 编译/链接参数的内容寻址缓存键 */
export function computeProgramBinCacheHash(params: {
  readonly tag: "c99-bin-v1" | "c99-chk-v1";
  readonly rtCacheHash: string;
  readonly cc: string;
  readonly cflags: readonly string[];
  readonly linkFlags: readonly string[];
  readonly codegen: C99CodegenResult;
}): string {
  const h = createHash("sha256");
  h.update(`${params.tag}\n`);
  h.update(`rt:${params.rtCacheHash}\n`);
  h.update(`cc:${params.cc}\n`);
  h.update(`cflags:${params.cflags.join("\0")}\n`);
  h.update(`lflags:${params.linkFlags.join("\0")}\n`);
  h.update(`cfg:\n${params.codegen.buildCfgHeader}\n`);
  if (params.codegen.units.length > 0) {
    const sortedHdrs = [...params.codegen.headers].sort((a, b) => (a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0));
    for (const hdr of sortedHdrs) {
      h.update(`H:${hdr.filename}\n${normalizeCForBinCacheHash(hdr.content)}\n`);
    }
    const sortedUnits = [...params.codegen.units].sort((a, b) => (a.filename < b.filename ? -1 : a.filename > b.filename ? 1 : 0));
    for (const unit of sortedUnits) {
      h.update(`U:${unit.filename}\n${normalizeCForBinCacheHash(unit.content)}\n`);
    }
  } else {
    h.update(`S:\n${normalizeCForBinCacheHash(params.codegen.cSource)}\n`);
  }
  return h.digest("hex").slice(0, 24);
}

/** 将 C99 生成产物编译并链接为原生可执行文件（支持内容寻址二进制缓存，设 JENNY_NO_C99_BIN_CACHE=1 绕过） */
export function buildC99Binary(codegen: C99CodegenResult, opts: C99BuildOptions = {}): C99BuildResult {
  const t0 = Date.now();
  const toolchain = detectC99Toolchain(opts.cc);
  const sanitizers = normalizeSanitizers(opts.sanitize);
  const release = opts.release ?? false;
  const cacheRoot = resolve(opts.cacheDir ?? join(process.cwd(), ".jenny-cache"));
  const useBinCache = process.env["JENNY_NO_C99_BIN_CACHE"] !== "1";

  // 1. 获取/编译缓存的 libjenny_rt.a
  const rt = ensureRuntimeStaticLib({
    buildCfgHeader: codegen.buildCfgHeader,
    targetPtrBytes: codegen.targetPtrBytes,
    targetTriple: opts.targetTriple,
    release,
    sanitizers,
    toolchain,
    cacheRoot,
  });

  const cflags = buildCommonCFlags({
    toolchain,
    targetPtrBytes: codegen.targetPtrBytes,
    targetTriple: opts.targetTriple,
    release,
    sanitizers,
  });
  const linkFlags: string[] = [];
  if (process.platform !== "win32") linkFlags.push("-lm");
  if (process.platform === "linux") linkFlags.push("-Wl,--gc-sections");

  const exeExt = process.platform === "win32" ? ".exe" : "";
  const wantEmitC = opts.emitCDir !== undefined && opts.emitCDir !== null;
  let emittedDir: string | null = null;

  // 若显式要求 --emit-c，无论二进制缓存是否命中都完整落盘原始 .h/.c
  const emitCFilesTo = (dir: string): string[] => {
    writeFileSync(join(dir, "jenny_build_cfg.h"), codegen.buildCfgHeader, "utf8");
    const unitCPaths: string[] = [];
    if (codegen.units.length > 0) {
      for (const hdr of codegen.headers) {
        writeFileSync(join(dir, hdr.filename), hdr.content, "utf8");
      }
      for (const unit of codegen.units) {
        const p = join(dir, unit.filename);
        writeFileSync(p, unit.content, "utf8");
        unitCPaths.push(p);
      }
    } else {
      const cPath = join(dir, "program.c");
      writeFileSync(cPath, codegen.cSource, "utf8");
      unitCPaths.push(cPath);
    }
    return unitCPaths;
  };

  const binHash = useBinCache
    ? computeProgramBinCacheHash({
        tag: "c99-bin-v1",
        rtCacheHash: rt.cacheHash,
        cc: toolchain.cc,
        cflags,
        linkFlags,
        codegen,
      })
    : null;
  const binRoot = join(cacheRoot, "bin");
  const cachedBinDir = binHash !== null ? join(binRoot, binHash) : null;
  const cachedBinPath = cachedBinDir !== null ? join(cachedBinDir, `jenny_app${exeExt}`) : null;

  if (cachedBinPath !== null && existsSync(cachedBinPath) && statSync(cachedBinPath).size > 0) {
    let targetDir: string;
    if (wantEmitC) {
      targetDir = resolve(opts.emitCDir!);
      mkdirSync(targetDir, { recursive: true });
      emitCFilesTo(targetDir);
      emittedDir = targetDir;
    } else {
      targetDir = mkdtempSync(join(tmpdir(), "jenny-bin-"));
    }
    const binaryPath = opts.outputPath !== undefined
      ? resolve(opts.outputPath)
      : join(targetDir, `jenny_app${exeExt}`);
    mkdirSync(dirname(binaryPath), { recursive: true });
    copyFileSync(cachedBinPath, binaryPath);
    return {
      binaryPath,
      emittedDir,
      rtCacheHit: rt.cacheHit,
      binCacheHit: true,
      rtLibPath: rt.libPath,
      ccCommand: `(bin-cache-hit:${binHash})`,
      compileMs: Date.now() - t0,
    };
  }

  // 2. 准备 C 源码落盘目录（--emit-c 保留目录；否则使用临时目录编译后清理）
  let workDir: string;
  let shouldCleanWorkDir = false;
  if (wantEmitC) {
    workDir = resolve(opts.emitCDir!);
    mkdirSync(workDir, { recursive: true });
    emittedDir = workDir;
  } else {
    workDir = mkdtempSync(join(tmpdir(), "jenny-c99-"));
    shouldCleanWorkDir = true;
  }
  const unitCPaths = emitCFilesTo(workDir);

  // 3. 决定输出可执行文件路径
  const binaryPath = opts.outputPath !== undefined
    ? resolve(opts.outputPath)
    : join(
        shouldCleanWorkDir ? mkdtempSync(join(tmpdir(), "jenny-bin-")) : workDir,
        `jenny_app${exeExt}`,
      );
  mkdirSync(dirname(binaryPath), { recursive: true });

  // 4. 分 TU 独立编译为 .o（多模块私有 static 物理隔离），再与缓存的 libjenny_rt.a 一次链接
  const objPaths: string[] = [];
  for (const srcPath of unitCPaths) {
    const objPath = srcPath.replace(/\.c$/, ".o");
    const compileArgs = [
      ...cflags,
      "-DJENNY_RT_USE_BUILD_CFG=1",
      `-I${workDir}`,
      `-I${RUNTIME_C99_DIR}`,
      "-c",
      srcPath,
      "-o",
      objPath,
    ];
    const compRes = spawnSync(toolchain.cc, compileArgs, { encoding: "utf8" });
    if (compRes.status !== 0) {
      throw new C99CodegenError(
        "C_COMPILE_FAILED",
        `原生 C99 编译失败（exit=${compRes.status}，源保留于 ${srcPath}）：\n${compRes.stderr || compRes.stdout}`,
      );
    }
    objPaths.push(objPath);
  }

  const linkArgs = [
    ...cflags,
    ...objPaths,
    rt.libPath,
    ...linkFlags,
    "-o",
    binaryPath,
  ];

  const linkRes = spawnSync(toolchain.cc, linkArgs, { encoding: "utf8" });
  if (shouldCleanWorkDir && linkRes.status === 0) {
    rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
  if (linkRes.status !== 0) {
    throw new C99CodegenError(
      "C_COMPILE_FAILED",
      `原生 C99 链接失败（exit=${linkRes.status}，源保留于 ${workDir}）：\n${linkRes.stderr || linkRes.stdout}`,
    );
  }

  // 5. 原子写入内容寻址二进制缓存（并发写竞态时静默复用已有项）
  if (binHash !== null && cachedBinDir !== null && cachedBinPath !== null && !existsSync(cachedBinPath)) {
    mkdirSync(binRoot, { recursive: true });
    const tmpCacheDir = join(binRoot, `.tmp-${binHash}-${process.pid}-${randomBytes(4).toString("hex")}`);
    try {
      mkdirSync(tmpCacheDir, { recursive: true });
      copyFileSync(binaryPath, join(tmpCacheDir, `jenny_app${exeExt}`));
      try {
        renameSync(tmpCacheDir, cachedBinDir);
      } catch {
        rmSync(tmpCacheDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      }
    } catch {
      rmSync(tmpCacheDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  }

  return {
    binaryPath,
    emittedDir,
    rtCacheHit: rt.cacheHit,
    binCacheHit: false,
    rtLibPath: rt.libPath,
    ccCommand: [toolchain.cc, ...linkArgs].join(" "),
    compileMs: Date.now() - t0,
  };
}

/** 运行编译好的原生二进制并捕获输出与活块审计数字 */
export function runC99Binary(binaryPath: string, opts: C99RunOptions = {}): C99RunResult {
  const env: NodeJS.ProcessEnv = { ...process.env, ...(opts.env ?? {}) };
  if (opts.auditAlloc) {
    env.JENNY_RT_AUDIT_ALLOC = "1";
  }
  if (opts.goldenOutPath !== undefined && opts.goldenOutPath !== null && opts.goldenOutPath !== "") {
    env.JENNY_GOLDEN_OUT = resolve(opts.goldenOutPath);
  }
  const res = spawnSync(binaryPath, [], {
    encoding: "utf8",
    cwd: opts.cwd,
    env,
    timeout: opts.timeoutMs ?? 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.error !== undefined) {
    throw new C99CodegenError("RUN_BINARY_FAILED", `运行原生二进制失败：${res.error.message}`);
  }
  const stdout = res.stdout ?? "";
  const stderr = res.stderr ?? "";
  let auditLiveAllocs: number | null = null;
  const m = /JENNY_AUDIT_LIVE_ALLOCS\([^)]+\)=(\d+)/.exec(stderr);
  if (m !== null) {
    auditLiveAllocs = Number(m[1]);
  }
  return {
    exitCode: res.status ?? (res.signal !== null ? 128 : 1),
    stdout,
    stderr,
    auditLiveAllocs,
  };
}

/** 仅编译所有生成的 C11 单元为 .o（不链接，供 DRIVER_LIMIT 强制全 TU 编译校验复用；传入 cacheDir 时启用内容寻址校验缓存） */
export function checkC99CompileOnly(codegen: C99CodegenResult, opts: C99BuildOptions = {}): { readonly compileMs: number; readonly unitCount: number } {
  const t0 = Date.now();
  const toolchain = detectC99Toolchain(opts.cc);
  const sanitizers = normalizeSanitizers(opts.sanitize);
  const release = opts.release ?? false;
  const cflags = buildCommonCFlags({
    toolchain,
    targetPtrBytes: codegen.targetPtrBytes,
    targetTriple: opts.targetTriple,
    release,
    sanitizers,
  });
  const unitCount = codegen.units.length > 0 ? codegen.units.length : 1;
  const useBinCache = opts.cacheDir !== undefined && process.env["JENNY_NO_C99_BIN_CACHE"] !== "1";
  let chkMarkerPath: string | null = null;
  if (useBinCache) {
    const rtHash = computeRtCacheHash({
      buildCfgHeader: codegen.buildCfgHeader,
      targetPtrBytes: codegen.targetPtrBytes,
      targetTriple: opts.targetTriple,
      release,
      sanitizers,
      ccVersionLine: toolchain.ccVersionLine,
    });
    const chkHash = computeProgramBinCacheHash({
      tag: "c99-chk-v1",
      rtCacheHash: rtHash,
      cc: toolchain.cc,
      cflags,
      linkFlags: [],
      codegen,
    });
    const chkDir = join(resolve(opts.cacheDir!), "chk");
    chkMarkerPath = join(chkDir, `${chkHash}.ok`);
    if (existsSync(chkMarkerPath)) {
      return { compileMs: Date.now() - t0, unitCount };
    }
  }
  const workDir = mkdtempSync(join(tmpdir(), "jenny-c99-chk-"));
  try {
    writeFileSync(join(workDir, "jenny_build_cfg.h"), codegen.buildCfgHeader, "utf8");
    const unitCPaths: string[] = [];
    if (codegen.units.length > 0) {
      for (const hdr of codegen.headers) {
        writeFileSync(join(workDir, hdr.filename), hdr.content, "utf8");
      }
      for (const unit of codegen.units) {
        const p = join(workDir, unit.filename);
        writeFileSync(p, unit.content, "utf8");
        unitCPaths.push(p);
      }
    } else {
      const p = join(workDir, "program.c");
      writeFileSync(p, codegen.cSource, "utf8");
      unitCPaths.push(p);
    }
    for (const srcPath of unitCPaths) {
      const objPath = srcPath.replace(/\.c$/, ".o");
      const compRes = spawnSync(
        toolchain.cc,
        [...cflags, "-DJENNY_RT_USE_BUILD_CFG=1", `-I${workDir}`, `-I${RUNTIME_C99_DIR}`, "-c", srcPath, "-o", objPath],
        { encoding: "utf8" },
      );
      if (compRes.status !== 0) {
        throw new C99CodegenError(
          "C_COMPILE_FAILED",
          `原生 C99 仅编译校验失败（exit=${compRes.status}）：\n${compRes.stderr || compRes.stdout}`,
        );
      }
    }
    if (chkMarkerPath !== null) {
      try {
        mkdirSync(dirname(chkMarkerPath), { recursive: true });
        writeFileSync(chkMarkerPath, "ok\n", "utf8");
      } catch {
        // 并发写入失败不影响主流程
      }
    }
    return { compileMs: Date.now() - t0, unitCount: unitCPaths.length };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

/** 快速检查当前宿主是否支持 32 位原生编译（-m32） */
export function probeHost32BitSupport(ccOverride?: string): boolean {
  try {
    const tc = detectC99Toolchain(ccOverride);
    const dir = mkdtempSync(join(tmpdir(), "jenny-m32-"));
    try {
      const c = join(dir, "t.c");
      const o = join(dir, "t.out");
      writeFileSync(c, `#include <stdint.h>\n_Static_assert(sizeof(void*) == 4, "32");\nint main(void){return 0;}\n`, "utf8");
      execFileSync(tc.cc, ["-std=c11", ...buildTargetFlags(4), c, "-o", o], { stdio: "pipe" });
      return true;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    return false;
  }
}
