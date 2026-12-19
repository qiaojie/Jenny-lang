// ============================================================================
// tools/c99_diff —— 双后端（jrt ↔ C99）自动化黄金差分验证工具与常驻回归门禁 E50
//
// 依据：
//   - docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md §4.7 / §5.2–§5.3 / §6.2
//   - docs/plan/archive/2026-12-08_c99_3_remediation_plan.md §2 / §4.4
//   - docs/log/tasks/T-20261209-c99-3-diff-exit.md 第 0 步设计卡（含 Q1=A 与核对补充 1–6）
//
// 用法：
//   cd compiler && node tools/c99_diff.ts [选项]
//     --full                       全量准出档（在默认 E50 基础上覆盖全部同步 spec_corpus 正例）
//     --jobs=N                     并发任务数（默认 CPU 核数，1 = 串行）
//     --filter <子串>              仅运行组名或用例 ID 含该子串的项
//     --sanitize                   开启 Linux ASan + UBSan + LSan（与 live_allocs == 0）
//     --bits32                     强制 32 位原生编链运行（不支持 32 位宿主严格失败关闭 exit 1）
//     --fuzz-samples <N> --seed <S> 确定性生成并双后端差分 >= N 个合法同步样本
//     --json <path>                写出结构化实测 JSON 报告（含逐用例过滤/未对齐计数）
//     --cache-dir <dir>            复用 libjenny_rt.a 缓存目录
//     --help                       打印本帮助
//   默认档另跑 GCC 常驻档（D436，规则见 USAGE 末段与 runGccTier）
//
// 退出码：0 = 全通；1 = 存在差分分叉/编译失败/裁剪残留/消毒器或活块报错；2 = CLI 参数错误
// ============================================================================

import { fork, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { detectAutoConcurrency } from "./runtime_concurrency.ts";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import {
  detectC99Toolchain,
  buildC99Binary,
  checkC99CompileOnly,
  C99CodegenError,
  C99UnsupportedError,
  generateC99Program,
  probeHost32BitSupport,
  runC99Binary,
  runC99BlueprintTests,
  type C99BuildOptions,
  type C99CodegenOptions,
} from "../src/backend/c99/index.ts";
import { FAULT_CODE_MAP } from "../src/backend/c99/context.ts";
import {
  checkerVerdict,
  specCorpus,
  type Unit,
} from "../src/backend/js/corpus.ts";
import {
  collectDecls,
  dependencyInputs,
  load,
  parseSource,
  runOne,
  type Decls,
  type Loaded,
} from "../src/backend/js/run.ts";
import { prepareCheckedCoreProgram } from "../src/check_file.ts";
import { resolveTargetConfig, type TargetConfigOverrides } from "../src/sema/target_config.ts";
import { collectSystematicConstParityPrograms } from "../tests/sema/const_fn_tests.ts";
import { entryFilePathsOf } from "../src/resolve/stamp_package.ts";
import {
  lastTypeArgs,
  type EnumDecl,
  type FnDecl,
  type ModuleFile,
  type Param,
  type StructDecl,
  type TypeAliasDecl,
  type TypeExpr,
  type TypeName,
} from "../src/core/ast.ts";
import { printModule } from "../src/frontend/ast_printer.ts";
import { lex } from "../src/frontend/lexer.ts";
import { parseTokens } from "../src/frontend/rd_parser.ts";
import { nomName } from "../src/sema/type_names.ts";
import { expandAliasWithMap } from "../src/sema/type_subst.ts";
import {
  validateGoldenEvent,
  validateGoldenHeader,
  type GoldenStreamEvent,
  type GoldenStreamHeader,
} from "../runtime/golden_stream.ts";
import type { GcAuditMode, GcRuntimePolicy } from "../runtime/gc_rt.ts";
import {
  Fault,
  Runtime,
  StepLimit,
  TestFail,
  TypeConfusion,
  Unrunnable,
  Violation,
  type Value,
} from "../runtime/jrt.ts";

const __here = dirname(fileURLToPath(import.meta.url));
const COMPILER_DIR = resolve(__here, "..");
const REPO_ROOT = resolve(COMPILER_DIR, "..");

// ============================================================================
// 1. 显式常量表：13 类黄金事件流归一化表、显式白名单（零真缺陷/零幽灵）与 32 位 64-only 声明
// ============================================================================

export interface GoldenNormalizationRule {
  readonly kind: string;
  readonly classification: string;
  readonly rule: string;
  readonly rationale: string;
  readonly ledgerRef?: string;
}

/**
 * 13 类黄金事件流（含 stream_header 共 14 项）显式归一化与强比对规则表（设计卡 §3.2.3）。
 * 严禁隐式吞并分叉；每条放宽均须记录对应实测过滤/未对齐计数并随摘要与 --json 透明输出。
 */
export const GOLDEN_NORMALIZATION_RULES: readonly GoldenNormalizationRule[] = [
  {
    kind: "stream_header",
    classification: "表述差异",
    rule: "schema_version===1 与 gc_policy 精确相等；backend 为 jrt vs c99；unit 校验 C99 含入口名、jrt 为文件基名",
    rationale: "C99 按模块键+入口函数标识流头，jrt 按源文件名标识",
  },
  {
    kind: "gc_alloc",
    classification: "表述差异",
    rule: "objId 建 1:1 双射；typeName 剥模块前缀 ^.*: 后精确相等；rc===1；typeIdx 非负且同类映射恒定；site 比 (basename, line)",
    rationale: "C99 仅对可达类型按 DeclKey 建 g_jn_gc_type_table，jrt 含全模块表",
  },
  {
    kind: "gc_retain",
    classification: "表述差异 + jrt 已知漏发",
    rule: "reason!=='upgrade' 逐条比对 objId 双射、rcAfter、reason；reason==='copy' 允 C99 伪 site '<clone>'，其余比 (basename, line)；reason==='upgrade' 跨后端按 D433 排除，但 C99 侧独立校验紧邻 gc_weak(upgrade,ok=true) 且 rcAfter>=2",
    rationale: "C99 复制辅助静态发射 '<clone>'；jrt.ts:9653 调 gcWeakUpgrade 漏传 host（D433）",
    ledgerRef: "D433",
  },
  {
    kind: "gc_release",
    classification: "表述差异",
    rule: "逐条强比对 objId 双射与 rcAfter；C99 site 校验为真实 basename:line 或封闭伪 site 集 {'<drop>','<exit>'}",
    rationale: "C99 cleanup_frame 静态析构回调不含动态源码行号，顺序与 rcAfter 已精确锁定析构时点",
  },
  {
    kind: "gc_dead",
    classification: "表述差异",
    rule: "逐条强比对 objId 双射、剥前缀后 typeName、cause；cause==='sweep' 强比 (basename, line)，rc_zero 允 C99 伪 site '<drop>'",
    rationale: "sweep 阶段由触发分配安全点透传真实行号，rc_zero 经静态清理帧触发",
  },
  {
    kind: "gc_weak",
    classification: "表述 + 双侧已知差异（D433）",
    rule: "op∈{'create','invalidate'} 1:1 逐条强比对 op、objId 双射、entryIdx、gen（create 强比 (basename, line)，invalidate 允 C99 '<drop>'）；op==='upgrade' 跨后端按 D433 排除，C99 侧独立校验 ok===true⇒objId>0 且伴随 gc_retain(upgrade)、ok===false⇒objId===0",
    rationale: "双根因（D433）：① jrt.ts:9653 调 gcWeakUpgrade 漏传 this.gcHost；② C99 emit_domains.ts 先拷贝弱引用到 __gw_ 再规范化未写回原变量。待两侧修好后撤除此排除",
    ledgerRef: "D433",
  },
  {
    kind: "gc_guard",
    classification: "退出伪 site（升级已 1:1 对齐）",
    rule: "逐条强比对 op、guardId 双射、objId 双射、mode；enter/upgrade 强比 (basename, line)，exit 允 C99 '<exit>'",
    rationale: "两阶段 __jn_gc_guard_upgrade 接入后 enter/upgrade/exit 1:1 对齐",
  },
  {
    kind: "gc_shadow",
    classification: "表述差异 + 策略裁剪",
    rule: "cyclic：push/pop 序列与剥修饰 fnName 1:1 精确相等且帧栈平衡；仅当该槽当前已为 null 时滤除幂等 set(slot,null)，并滤除临时槽 temp_drop_slot，校验 pop 前全槽归 null 与安全点活根覆盖；rc_only：断言 C99 侧为 0",
    rationale: "反映 C99 表达式临时帧槽与 P-04 物理裁剪，幂等清槽严格按槽位当前状态判定（不按 site 名整批滤除）",
  },
  {
    kind: "gc_comp_root",
    classification: "表述差异 + 策略裁剪",
    rule: "cyclic：① handle_table 双方独立校验 typeIdx===-1 且 link/unlink 按 rootId 平衡（jrt 仅在 <init_domain>/<begin_domain> 出现）；② 具名非临时根（stack_local/stack_param/stack_closure_env）1:1 逐条强比对 op、rootId 双射、hostKind、hostName（link 强比 (basename, line)，unlink 允 '<exit>'）；③ stack_temp 仅各侧内部校验 rootId 1:1 link/unlink 平衡；rc_only：断言 C99 侧为 0",
    rationale: "区分语言级具名宿主与后端求值临时槽，handle_table 两侧均做结构平衡校验（非零校验）",
  },
  {
    kind: "gc_safepoint_audit",
    classification: "策略裁剪 + 安全点触发密度差异",
    rule: "cyclic + stress：① 强制双侧每一条（含各自独有安全点）4 项缺陷计数全为 0；② 域末 '<endGcDomain>' 双侧必存在且 (liveCount,markedCount,unmarkedCount) 相等；③ 中间安全点按 (basename, line) 对齐共同落点精确比对计数；rc_only：断言 C99 侧为 0",
    rationale: "守住 R13 零漏根/悬根/漏追踪/漏拆边铁律，精确比对共同安全点存活计数",
  },
  {
    kind: "gc_sweep",
    classification: "实测完全一致",
    rule: "cyclic：begin/end 的 whiteCount 与 (basename, line) 精确相等；detach 边按 (objId双射, targetId双射) 多重集精确相等；rc_only：断言 C99 侧为 0",
    rationale: "精确锁定后备清扫白集合与每条强环拆边",
  },
  {
    kind: "drop_event",
    classification: "已拍板能力缺口（原 Q1=A / D431）",
    rule: "过滤保留 what∈{'gc','handle'} 1:1 逐条强比对 what 与剥前缀后 type（允 C99 '<drop>'/'<handle>'）；非托管资源析构事件缺口记 D431",
    rationale: "按 2026-12-08 原 Q1=A 拍板，非托管资源 drop_event 留待后续单补齐（D431）",
    ledgerRef: "D431",
  },
  {
    kind: "diag_event",
    classification: "预言机单侧例外",
    rule: "过滤 code==='EXCLUSIVE_VIOLATION'（P-38 仅 jrt）；其余全部 diag_event 1:1 强比对 level、code 及真实 (basename, line)",
    rationale: "对齐 R15 §4 与 rt_core.h 14 项活跃故障表",
  },
  {
    kind: "domain_end",
    classification: "实测完全一致",
    rule: "零归一化，residualCount、leakedGuardCount、outcome 逐字段精确相等",
    rationale: "域退出终态硬门禁",
  },
];

/**
 * 显式豁免白名单（设计卡 FC-11：零真实编译器缺陷、零幽灵 ID）。
 * 启动时核验每条 ID 均真实存在于 compiler/tests/spec_corpus/，不存在即报错退出。
 */
export const EXPLICIT_EXEMPTIONS: Readonly<Record<string, { readonly category: string; readonly reason: string }>> = {
  "E0204-P1": { category: "v0.3_ffi", reason: "import c / raw 指针 FFI 留待 v0.3（P-02）" },
  "E0204-P2": { category: "v0.3_ffi", reason: "import c / raw 指针 FFI 留待 v0.3（P-02）" },
  "E0505-P1": { category: "v0.3_ffi", reason: "import c / raw 指针 FFI 留待 v0.3（P-02）" },
  "E0305-P3": { category: "v0.3_poly_rec", reason: "已拍板 REM-Q1=A（D432）：无界多态递归深度 > 64 归属 v0.3 动态字典传递" },
  "E0318-P1": { category: "external_stub_type", reason: "纯语法/检查器测试：引用磁盘不存在的外部桩类型 std.codec.Foo<i64>（storage=deferred）" },
  "E0345-P12": { category: "external_stub_type", reason: "纯检查器测试：引用磁盘不存在的外部桩模块 foo.bar.Channel（storage=deferred）" },
};

/** 仅限 64 位架构的 seed_10 基准（使用 i64 作为数组下标，32 位模式下按 E0345 规范拒检） */
const SEED10_64BIT_ONLY_E0345 = new Set(["B01_ring_buffer"]);

/** 常驻门禁 E50 精选跨诊断码代表性 spec_corpus 正例（覆盖 E01xx–E07xx / W0xxx） */
const DEFAULT_SPEC_CORPUS_SAMPLE_IDS: readonly string[] = [
  "E0104-P1",
  "E0106-P1",
  "E0108-P1",
  "E0201-P1",
  "E0202-P1",
  "E0207-P1",
  "E0211-P1",
  "E0216-P1",
  "E0226-P1",
  "E0301-P1",
  "E0305-P1",
  "E0308-P1",
  "E0312-P1",
  "E0319-P4",
  "E0322-P1",
  "E0329-P1",
  "E0334-P1",
  "E0337-P1",
  "E0339-P1",
  "E0345-P1",
  "E0348-P1",
  "E0352-P1",
  "E0515-P1",
  "E0517-P1",
  "E0520-P1",
  "E0701-P1",
  "W0301-P1",
  "W0304-P1",
];

// ============================================================================
// 2. CLI 参数严格解析（设计卡 FC-7）
// ============================================================================

interface CliOptions {
  readonly full: boolean;
  readonly jobs: number;
  readonly filter: string | null;
  readonly sanitize: boolean;
  readonly bits32: boolean;
  readonly fuzzSamples: number;
  readonly fuzzSeed: number | null;
  readonly jsonOut: string | null;
  readonly cacheDir: string;
}

const USAGE = `用法：node tools/c99_diff.ts [选项]
  --full                       全量准出档（在默认 E50 基础上覆盖全部同步 spec_corpus 正例）
  --jobs=N                     并发任务数（正整数，默认按运行时 CPU 与空闲内存自动检测）
  --filter <子串>              仅运行组名或用例 ID 含该子串的项
  --sanitize                   开启 Linux ASan + UBSan + LSan（含 live_allocs == 0）
  --bits32                     强制 32 位原生编链运行（不支持 32 位宿主严格失败关闭 exit 1）
  --fuzz-samples <N> --seed <S> 确定性生成并双后端差分 >= N 个合法同步样本
  --json <path>                输出结构化实测 JSON 报告
  --cache-dir <dir>            复用 libjenny_rt.a 缓存目录
  --help                       打印本说明

GCC 常驻档（D436）：默认档（不带 --full/--filter/--sanitize/--bits32/--fuzz-samples/--json）且未用 JENNY_CC 指定编译器、
主档编译器不是 gcc、宿主有 gcc 时，主档跑完后用 JENNY_CC=gcc 再跑一遍默认档，两档都通过才退出 0；宿主没有 gcc 时打印跳过。
设 JENNY_C99_DIFF_NO_GCC_TIER=1 可关闭（只用于本地定向调试，门禁不得设置）。`;

function usageError(msg: string): never {
  console.error(`c99_diff 参数错误：${msg}\n\n${USAGE}`);
  process.exit(2);
}

function parseCli(argv: readonly string[]): CliOptions {
  let full = false;
  const envJobs = Number(process.env.JENNY_C99_DIFF_JOBS ?? "");
  let jobs =
    Number.isInteger(envJobs) && envJobs >= 1 && envJobs <= 64
      ? envJobs
      : detectAutoConcurrency({ perWorkerMB: 480, maxCap: 16 }).jobs;
  let filter: string | null = null;
  let sanitize = false;
  let bits32 = false;
  let fuzzSamples = 0;
  let fuzzSeed: number | null = null;
  let jsonOut: string | null = null;
  // 若运行在 /tmp 等只读导出副本内，默认缓存落到系统 tmpdir 外置目录，避免污染只读基线副本
  const resolvedCompilerDir = resolve(COMPILER_DIR);
  const resolvedTmp = resolve(tmpdir());
  const inTmpTree =
    resolvedCompilerDir.startsWith(resolvedTmp + sep) ||
    resolvedCompilerDir.startsWith("/tmp/");
  let cacheDir = process.env["JENNY_C99_CACHE_DIR"]?.trim()
    ? process.env["JENNY_C99_CACHE_DIR"]!.trim()
    : inTmpTree
      ? join(tmpdir(), "jenny_c99_shared_cache")
      : join(COMPILER_DIR, ".jenny-cache", "c99_shared");

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === "--help" || a === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else if (a === "--full") {
      full = true;
    } else if (a === "--sanitize") {
      sanitize = true;
    } else if (a === "--bits32") {
      bits32 = true;
    } else if (a.startsWith("--jobs=")) {
      const n = Number(a.slice("--jobs=".length));
      if (!Number.isInteger(n) || n < 1 || n > 64) usageError(`非法 --jobs 值：${a}`);
      jobs = n;
    } else if (a === "--jobs") {
      const next = argv[++i];
      if (next === undefined) usageError("--jobs 缺少整数参数");
      const n = Number(next);
      if (!Number.isInteger(n) || n < 1 || n > 64) usageError(`非法 --jobs 值：${next}`);
      jobs = n;
    } else if (a.startsWith("--filter=")) {
      filter = a.slice("--filter=".length);
      if (filter === "") usageError("--filter 不能为空");
    } else if (a === "--filter") {
      const next = argv[++i];
      if (next === undefined || next.startsWith("-")) usageError("--filter 缺少子串参数");
      filter = next;
    } else if (a.startsWith("--fuzz-samples=")) {
      const n = Number(a.slice("--fuzz-samples=".length));
      if (!Number.isInteger(n) || n < 1) usageError(`非法 --fuzz-samples 值：${a}`);
      fuzzSamples = n;
    } else if (a === "--fuzz-samples") {
      const next = argv[++i];
      if (next === undefined) usageError("--fuzz-samples 缺少整数参数");
      const n = Number(next);
      if (!Number.isInteger(n) || n < 1) usageError(`非法 --fuzz-samples 值：${next}`);
      fuzzSamples = n;
    } else if (a.startsWith("--seed=")) {
      const s = Number(a.slice("--seed=".length));
      if (!Number.isInteger(s) || s < 0) usageError(`非法 --seed 值：${a}`);
      fuzzSeed = s;
    } else if (a === "--seed") {
      const next = argv[++i];
      if (next === undefined) usageError("--seed 缺少整数参数");
      const s = Number(next);
      if (!Number.isInteger(s) || s < 0) usageError(`非法 --seed 值：${next}`);
      fuzzSeed = s;
    } else if (a.startsWith("--json=")) {
      jsonOut = a.slice("--json=".length);
      if (jsonOut === "") usageError("--json 路径不能为空");
    } else if (a === "--json") {
      const next = argv[++i];
      if (next === undefined || next.startsWith("-")) usageError("--json 缺少输出路径");
      jsonOut = next;
    } else if (a.startsWith("--cache-dir=")) {
      cacheDir = a.slice("--cache-dir=".length);
      if (cacheDir === "") usageError("--cache-dir 路径不能为空");
    } else if (a === "--cache-dir") {
      const next = argv[++i];
      if (next === undefined || next.startsWith("-")) usageError("--cache-dir 缺少目录参数");
      cacheDir = next;
    } else {
      usageError(`未知参数：${a}`);
    }
  }

  if (fuzzSamples > 0 && fuzzSeed === null) {
    usageError("使用 --fuzz-samples 必须同时指定 --seed <整数>");
  }
  if (fuzzSeed !== null && fuzzSamples === 0) {
    usageError("指定 --seed 时必须同时指定 --fuzz-samples <N>");
  }

  return { full, jobs, filter, sanitize, bits32, fuzzSamples, fuzzSeed, jsonOut, cacheDir: resolve(cacheDir) };
}

// ============================================================================
// 3. 确定性结构化值序列化（jrt 侧，与 C99 emitStructuredValueInline 1:1 同构，零 "<value>"）
// ============================================================================

const F32_BUF = new ArrayBuffer(4);
const F32_VIEW = new DataView(F32_BUF);
const F64_BUF = new ArrayBuffer(8);
const F64_VIEW = new DataView(F64_BUF);

function formatF32Hex(n: number): string {
  const f = Math.fround(n);
  if (Number.isNaN(f)) return "f32:NaN";
  if (!Number.isFinite(f)) return f < 0 ? "f32:-Inf" : "f32:+Inf";
  const z = f === 0 ? 0 : f;
  F32_VIEW.setFloat32(0, z, false);
  return `f32:${F32_VIEW.getUint32(0, false).toString(16).padStart(8, "0")}`;
}

function formatF64Hex(n: number): string {
  if (Number.isNaN(n)) return "f64:NaN";
  if (!Number.isFinite(n)) return n < 0 ? "f64:-Inf" : "f64:+Inf";
  const z = n === 0 ? 0 : n;
  F64_VIEW.setFloat64(0, z, false);
  const hi = F64_VIEW.getUint32(0, false).toString(16).padStart(8, "0");
  const lo = F64_VIEW.getUint32(4, false).toString(16).padStart(8, "0");
  return `f64:${hi}${lo}`;
}

function formatBytesStr(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, "0");
  }
  return `str:${bytes.length}:${hex}`;
}

function stripModPrefix(name: string): string {
  const idx = name.lastIndexOf(":");
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function normalizeErrText(raw: string): string {
  // 把 `<mod>:MyErr.Code`、`builtin.HandleError.Invalid` 与 `MyErr.Code` 统一剥离模块/builtin 前缀
  return raw.replace(/[A-Za-z0-9_<>.-]+:/g, "").replace(/\bbuiltin\./g, "");
}

function resolveSimpleType(raw: TypeExpr | null, aliases: ReadonlyMap<string, TypeAliasDecl>): TypeExpr | null {
  if (raw === null) return null;
  return aliases.size > 0 ? expandAliasWithMap(raw, aliases) : raw;
}

function formatJrtErrValue(v: Value, rt: Runtime): string {
  const u = rt.val(v, "<diff>");
  if (u !== null && typeof u === "object" && "k" in u && u.k === "enum") {
    const owner = stripModPrefix(u.t);
    return `${owner}.${u.v}`;
  }
  return normalizeErrText(String(u));
}

function formatJrtStructuredValue(
  rt: Runtime,
  rawVal: Value,
  rawTy: TypeExpr | null,
  decls: Decls,
  aliases: ReadonlyMap<string, TypeAliasDecl>,
  depth = 0,
): string {
  if (depth > 4) return "depth_cap";
  const ty = resolveSimpleType(rawTy, aliases);
  const v = rt.val(rawVal, "<diff>");

  if (ty !== null && ty.kind === "TypeName" && (nomName(ty) === "void" || nomName(ty) === "never")) {
    return "void";
  }
  if (v === undefined) return "void";

  if (ty !== null && ty.kind === "TypeNullable") {
    if (v === null) return "null";
    return `some(${formatJrtStructuredValue(rt, v, ty.inner, decls, aliases, depth + 1)})`;
  }
  if (v === null) return "null";

  if (ty !== null && ty.kind === "TypeResult") {
    if (typeof v === "object" && "k" in v && v.k === "res") {
      if (v.ok) {
        return `ok(${formatJrtStructuredValue(rt, v.v, ty.ok, decls, aliases, depth + 1)})`;
      }
      return `err(${normalizeErrText(formatJrtErrValue(v.v, rt))})`;
    }
  }
  if (typeof v === "object" && "k" in v && v.k === "res") {
    if (v.ok) return `ok(${formatJrtStructuredValue(rt, v.v, null, decls, aliases, depth + 1)})`;
    return `err(${normalizeErrText(formatJrtErrValue(v.v, rt))})`;
  }

  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "bigint") {
    const isUnsigned = ty !== null && ty.kind === "TypeName" && ["u8", "u16", "u32", "u64", "usize"].includes(nomName(ty));
    return `${isUnsigned ? "uint" : "int"}:${v.toString()}`;
  }
  if (typeof v === "number") {
    if (ty !== null && ty.kind === "TypeName" && nomName(ty) === "f32") return formatF32Hex(v);
    return formatF64Hex(v);
  }

  if (typeof v === "object" && "k" in v) {
    switch (v.k) {
      case "int": {
        const w = v.w ?? (ty !== null && ty.kind === "TypeName" ? nomName(ty) : "i64");
        const isUnsigned = ["u8", "u16", "u32", "u64", "usize"].includes(w);
        return `${isUnsigned ? "uint" : "int"}:${v.v.toString()}`;
      }
      case "char":
        return `char:${v.c.codePointAt(0) ?? 0}`;
      case "str": {
        const bytes = v.sb.bytes ?? Buffer.from(v.sb.text, "utf8");
        return formatBytesStr(bytes);
      }
      case "view": {
        if (v.sb !== null) {
          const allBytes = v.sb.bytes ?? Buffer.from(v.sb.text, "utf8");
          return formatBytesStr(allBytes.subarray(v.lo, v.hi));
        }
        const elemTy = ty !== null && ty.kind === "TypeSlice" ? ty.elem : null;
        const parts: string[] = [];
        for (let i = v.lo; i < v.hi; i += 1) {
          const c = v.cells[i];
          parts.push(c !== undefined ? formatJrtStructuredValue(rt, c.value, elemTy, decls, aliases, depth + 1) : "void");
        }
        return `slice[${parts.join(",")}]`;
      }
      case "vec": {
        const elemTy = ty !== null && ty.kind === "TypeName" ? (lastTypeArgs(ty)[0] ?? null) : null;
        const parts = v.buf.cells.map((c) => formatJrtStructuredValue(rt, c.value, elemTy, decls, aliases, depth + 1));
        return `vec[${parts.join(",")}]`;
      }
      case "inlinebuf": {
        const elemTy = ty !== null && ty.kind === "TypeName" ? (lastTypeArgs(ty)[0] ?? null) : null;
        const parts = v.buf.cells.map((c) => formatJrtStructuredValue(rt, c.value, elemTy, decls, aliases, depth + 1));
        return `inlinebuf[${parts.join(",")}]`;
      }
      case "slotbuf":
        return `slotbuf(cap=${v.cap})`;
      case "arena":
        return "arena";
      case "arena_ptr":
        return "arena_ref";
      case "handle":
        return v.own ? "handle_own" : "handle_weak";
      case "guard":
        return "borrow";
      case "gc_weak":
        return "gc_weak";
      case "hfn":
        if (ty !== null && ty.kind === "TypeRef" && (ty.ctor === "heap" || ty.ctor === "gc")) {
          return `${ty.ctor}_fn`;
        }
        return "fn";
      case "box": {
        if (ty !== null && ty.kind === "TypeRef" && ty.ctor === "heap" && ty.inner.kind === "TypeDyn") {
          return "heap_dyn";
        }
        if (
          (ty !== null && ty.kind === "TypeRef" && ty.ctor === "heap" && ty.inner.kind === "TypeFn") ||
          (v.cell.value !== null && typeof v.cell.value === "object" && "k" in v.cell.value && v.cell.value.k === "hfn")
        ) {
          return "heap_fn";
        }
        const innerTy = ty !== null && ty.kind === "TypeRef" && ty.ctor === "heap" ? ty.inner : null;
        return `heap(${formatJrtStructuredValue(rt, v.cell.value, innerTy, decls, aliases, depth + 1)})`;
      }
      case "gc": {
        if (ty !== null && ty.kind === "TypeRef" && ty.ctor === "gc" && ty.inner.kind === "TypeDyn") {
          return "gc_dyn";
        }
        const innerTy = ty !== null && ty.kind === "TypeRef" && ty.ctor === "gc" ? ty.inner : null;
        return `gc(${formatJrtStructuredValue(rt, v.obj.cell.value, innerTy, decls, aliases, depth + 1)})`;
      }
      case "enum": {
        const shortT = stripModPrefix(v.t);
        if (shortT === "Ordering") {
          const tag = v.v === "Less" ? 0 : v.v === "Equal" ? 1 : 2;
          return `ord:${tag}`;
        }
        if (shortT === "FaultCode") {
          return `fault_code:${FAULT_CODE_MAP[v.v] ?? 0}`;
        }
        const enOrErr = decls.enums.get(v.t) ?? decls.enums.get(shortT);
        if (ty !== null && ty.kind === "TypeName" && (nomName(ty) === "AnyError" || enOrErr?.kind === "ErrorDecl")) {
          return `err:${normalizeErrText(formatJrtErrValue(v, rt))}`;
        }
        const enDecl = enOrErr;
        const vDecl = enDecl?.variants.find((vd) => vd.name === v.v);
        if (v.p.length === 0) return `enum:${shortT}.${v.v}`;
        if (vDecl?.recordPayload !== null && vDecl?.recordPayload !== undefined && vDecl.recordPayload.length > 0) {
          const fParts = vDecl.recordPayload.map((rf, idx) => {
            const pv = v.p[idx];
            return `${rf.name}=${formatJrtStructuredValue(rt, pv, rf.type as unknown as TypeExpr, decls, aliases, depth + 1)}`;
          });
          return `enum:${shortT}.${v.v}{${fParts.join(",")}}`;
        }
        const pParts = v.p.map((pv, idx) => {
          const pt = (vDecl?.tuplePayload?.[idx] ?? null) as unknown as TypeExpr | null;
          return formatJrtStructuredValue(rt, pv, pt, decls, aliases, depth + 1);
        });
        return `enum:${shortT}.${v.v}(${pParts.join(",")})`;
      }
      case "rec": {
        if (ty !== null && ty.kind === "TypeDyn") return "dyn";
        if (v.t === "()" || (ty !== null && ty.kind === "TypeTuple")) {
          const itemTys = ty !== null && ty.kind === "TypeTuple" ? ty.items : [];
          const keys = Object.keys(v.f).sort((a, b) => Number(a) - Number(b));
          const items = keys.map((k, idx) => formatJrtStructuredValue(rt, v.f[k], itemTys[idx] ?? null, decls, aliases, depth + 1));
          return `tuple(${items.join(",")})`;
        }
        if (v.t === "[]" || (ty !== null && ty.kind === "TypeArray")) {
          const elemTy = ty !== null && ty.kind === "TypeArray" ? ty.elem : null;
          const keys = Object.keys(v.f).sort((a, b) => Number(a) - Number(b));
          const items = keys.map((k) => formatJrtStructuredValue(rt, v.f[k], elemTy, decls, aliases, depth + 1));
          return `arr[${items.join(",")}]`;
        }
        const shortT = stripModPrefix(v.t);
        if (shortT === "Range" || shortT === "RangeInclusive") {
          const elemTy = ty !== null && ty.kind === "TypeName" ? (lastTypeArgs(ty)[0] ?? null) : null;
          return `range(${formatJrtStructuredValue(rt, v.f.start, elemTy, decls, aliases, depth + 1)},${formatJrtStructuredValue(rt, v.f.end, elemTy, decls, aliases, depth + 1)})`;
        }
        const stDecl = decls.structs.get(v.t) ?? decls.structs.get(shortT);
        if (stDecl !== undefined) {
          const fieldParts: string[] = [];
          for (const m of stDecl.members) {
            if (m.kind !== "FieldDecl") continue;
            fieldParts.push(`${m.name}=${formatJrtStructuredValue(rt, v.f[m.name], m.type as unknown as TypeExpr, decls, aliases, depth + 1)}`);
          }
          return `struct:${shortT}{${fieldParts.join(",")}}`;
        }
        const fieldParts = Object.keys(v.f).map((k) => `${k}=${formatJrtStructuredValue(rt, v.f[k], null, decls, aliases, depth + 1)}`);
        return `struct:${shortT}{${fieldParts.join(",")}}`;
      }
      default:
        throw new Error(`jrt 结构化值序列化未覆盖的值形态：k=${String((v as { k: unknown }).k)}`);
    }
  }
  if (typeof v === "function") return "fn";
  throw new Error(`jrt 结构化值序列化未覆盖的值：${typeof v}`);
}

// ============================================================================
// 4. 黄金事件流 13 类双射状态化比较器（设计卡 §3.2 + 核对补充 1、3、4、5）
// ============================================================================

export interface GoldenFilterCounts {
  readonly jrt: {
    readonly gc_safepoint_audit_unaligned: number;
    readonly gc_shadow_filtered_idempotent_null: number;
    readonly gc_comp_root_stack_temp: number;
    readonly gc_comp_root_handle_table: number;
    readonly drop_event_unmanaged_d431: number;
    readonly diag_event_exclusive_violation: number;
  };
  readonly c99: {
    readonly gc_safepoint_audit_unaligned: number;
    readonly gc_shadow_filtered_idempotent_null: number;
    readonly gc_shadow_filtered_temp_slot: number;
    readonly gc_comp_root_stack_temp: number;
    readonly gc_comp_root_handle_table: number;
    readonly gc_weak_upgrade_d433: number;
    readonly gc_retain_upgrade_d433: number;
  };
}

interface GoldenCompareResult {
  readonly ok: boolean;
  readonly detail: string;
  readonly jrtTotalEvents: number;
  readonly c99TotalEvents: number;
  readonly filterCounts: GoldenFilterCounts;
}

function parseSiteBaseLine(site: string): { readonly base: string; readonly line: number } | null {
  const m = /^(.*?):(\d+)(?::\d+)?$/.exec(site);
  if (m === null) return null;
  return { base: basename(m[1]!), line: Number(m[2]) };
}

function sameBaseLine(a: string, b: string): boolean {
  const pa = parseSiteBaseLine(a);
  const pb = parseSiteBaseLine(b);
  if (pa === null || pb === null) return a === b;
  return pa.base === pb.base && pa.line === pb.line;
}

function parseNdjsonStream(ndjsonText: string, label: string): { readonly header: GoldenStreamHeader; readonly events: readonly GoldenStreamEvent[] } {
  const lines = ndjsonText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error(`${label} 黄金事件流过短（${lines.length} 行）`);
  }
  const headerRaw = JSON.parse(lines[0]!) as unknown;
  const header = validateGoldenHeader(headerRaw);
  const events: GoldenStreamEvent[] = [];
  let prevSeq = 0;
  for (let i = 1; i < lines.length; i += 1) {
    const evRaw = JSON.parse(lines[i]!) as unknown;
    const ev = validateGoldenEvent(evRaw);
    if (ev.seq <= prevSeq) {
      throw new Error(`${label} 第 ${i + 1} 行 seq 非严格递增（${ev.seq} <= ${prevSeq}）`);
    }
    prevSeq = ev.seq;
    events.push(ev);
  }
  return { header, events };
}

function formatEventContext(events: readonly GoldenStreamEvent[], targetSeq: number | null): string {
  if (targetSeq === null) return "(无定位事件)";
  const idx = events.findIndex((e) => e.seq === targetSeq);
  if (idx < 0) return `(未找到 seq=${targetSeq})`;
  const lo = Math.max(0, idx - 2);
  const hi = Math.min(events.length - 1, idx + 2);
  const lines: string[] = [];
  for (let i = lo; i <= hi; i += 1) {
    const mark = i === idx ? ">>>" : "   ";
    lines.push(`${mark} ${JSON.stringify(events[i])}`);
  }
  return lines.join("\n");
}

function compareGoldenStreams(
  fixtureName: string,
  entryFn: string,
  policy: GcRuntimePolicy,
  jrtNdjson: string,
  c99Ndjson: string,
): GoldenCompareResult {
  const jrtStream = parseNdjsonStream(jrtNdjson, `${fixtureName}:jrt:${policy}`);
  const c99Stream = parseNdjsonStream(c99Ndjson, `${fixtureName}:c99:${policy}`);
  const jEvs = jrtStream.events;
  const cEvs = c99Stream.events;

  const fc: GoldenFilterCounts = {
    jrt: {
      gc_safepoint_audit_unaligned: 0,
      gc_shadow_filtered_idempotent_null: 0,
      gc_comp_root_stack_temp: 0,
      gc_comp_root_handle_table: 0,
      drop_event_unmanaged_d431: 0,
      diag_event_exclusive_violation: 0,
    },
    c99: {
      gc_safepoint_audit_unaligned: 0,
      gc_shadow_filtered_idempotent_null: 0,
      gc_shadow_filtered_temp_slot: 0,
      gc_comp_root_stack_temp: 0,
      gc_comp_root_handle_table: 0,
      gc_weak_upgrade_d433: 0,
      gc_retain_upgrade_d433: 0,
    },
  };
  const jrtMut = fc.jrt as { -readonly [K in keyof GoldenFilterCounts["jrt"]]: number };
  const c99Mut = fc.c99 as { -readonly [K in keyof GoldenFilterCounts["c99"]]: number };

  const fail = (
    kind: string,
    msg: string,
    jEv: GoldenStreamEvent | null,
    cEv: GoldenStreamEvent | null,
  ): GoldenCompareResult => {
    const siteOf = (ev: GoldenStreamEvent | null): string => (ev !== null && "site" in ev ? ev.site : "-");
    const seqInfo = `jrt.seq=${jEv?.seq ?? "none"} (${siteOf(jEv)}) vs c99.seq=${cEv?.seq ?? "none"} (${siteOf(cEv)})`;
    const detail = [
      `[${fixtureName}/${policy}] 首个分叉 kind=${kind} ${seqInfo}：${msg}`,
      `--- jrt 上下文 ---`,
      formatEventContext(jEvs, jEv?.seq ?? null),
      `--- c99 上下文 ---`,
      formatEventContext(cEvs, cEv?.seq ?? null),
    ].join("\n");
    return { ok: false, detail, jrtTotalEvents: jEvs.length, c99TotalEvents: cEvs.length, filterCounts: fc };
  };

  // 0. stream_header
  if (jrtStream.header.schema_version !== 1 || c99Stream.header.schema_version !== 1) {
    return fail("stream_header", "schema_version 不为 1", null, null);
  }
  if (jrtStream.header.gc_policy !== policy || c99Stream.header.gc_policy !== policy) {
    return fail("stream_header", `gc_policy 不符：jrt=${jrtStream.header.gc_policy} c99=${c99Stream.header.gc_policy} expect=${policy}`, null, null);
  }
  if (jrtStream.header.backend !== "jrt" || c99Stream.header.backend !== "c99") {
    return fail("stream_header", `backend 标签错误：jrt=${jrtStream.header.backend} c99=${c99Stream.header.backend}`, null, null);
  }
  if (!c99Stream.header.unit.includes(entryFn)) {
    return fail("stream_header", `C99 流头 unit="${c99Stream.header.unit}" 未包含入口函数名 ${entryFn}`, null, null);
  }

  // Bijection helpers
  const makeBijection = (label: string) => {
    const j2c = new Map<number, number>();
    const c2j = new Map<number, number>();
    return {
      bind(jId: number, cId: number): string | null {
        const exC = j2c.get(jId);
        const exJ = c2j.get(cId);
        if (exC !== undefined && exC !== cId) return `${label} 双射冲突：jrt=${jId} 已映 ${exC}，现得 ${cId}`;
        if (exJ !== undefined && exJ !== jId) return `${label} 双射冲突：c99=${cId} 已映 ${exJ}，现得 ${jId}`;
        j2c.set(jId, cId);
        c2j.set(cId, jId);
        return null;
      },
      check(jId: number | null, cId: number | null): string | null {
        if (jId === null && cId === null) return null;
        if (jId === 0 && cId === 0) return null;
        if (jId === null || cId === null) return `${label} 空非空不符：jrt=${jId} c99=${cId}`;
        const mapped = j2c.get(jId);
        if (mapped === undefined || mapped !== cId) return `${label} 违反双射：jrt=${jId} 期望 c99=${mapped ?? "<unbound>"}，实得 ${cId}`;
        return null;
      },
      mapJ2C(jId: number): number | undefined {
        return j2c.get(jId);
      },
    };
  };

  const objBij = makeBijection("objId");
  const frameBij = makeBijection("frameId");
  const guardBij = makeBijection("guardId");
  const rootBij = makeBijection("rootId");

  // 1. gc_alloc（建立 objId 双射与 typeIdx 一致性）
  const jAllocs = jEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_alloc" }> => e.kind === "gc_alloc");
  const cAllocs = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_alloc" }> => e.kind === "gc_alloc");
  if (jAllocs.length !== cAllocs.length) {
    return fail("gc_alloc", `数量不符：jrt=${jAllocs.length} vs c99=${cAllocs.length}`, jAllocs[Math.min(jAllocs.length, cAllocs.length)] ?? null, cAllocs[Math.min(jAllocs.length, cAllocs.length)] ?? null);
  }
  const typeIdxMap = new Map<string, number>();
  for (let i = 0; i < jAllocs.length; i += 1) {
    const je = jAllocs[i]!;
    const ce = cAllocs[i]!;
    const bErr = objBij.bind(je.objId, ce.objId);
    if (bErr !== null) return fail("gc_alloc", bErr, je, ce);
    const jTn = stripModPrefix(je.typeName);
    const cTn = stripModPrefix(ce.typeName);
    if (jTn !== cTn) return fail("gc_alloc", `typeName 不符：jrt=${jTn} vs c99=${cTn}`, je, ce);
    if (je.rc !== 1 || ce.rc !== 1) return fail("gc_alloc", `初始 rc 应为 1：jrt=${je.rc} c99=${ce.rc}`, je, ce);
    if (ce.typeIdx < 0) return fail("gc_alloc", `C99 typeIdx 为负：${ce.typeIdx}`, je, ce);
    const prevIdx = typeIdxMap.get(cTn);
    if (prevIdx !== undefined && prevIdx !== ce.typeIdx) {
      return fail("gc_alloc", `同类 ${cTn} 的 C99 typeIdx 漂移：${prevIdx} -> ${ce.typeIdx}`, je, ce);
    }
    typeIdxMap.set(cTn, ce.typeIdx);
    if (!sameBaseLine(je.site, ce.site)) {
      return fail("gc_alloc", `site 行号不符：jrt=${je.site} vs c99=${ce.site}`, je, ce);
    }
  }

  // 2. gc_retain（D433：C99 侧 upgrade 独立校验，跨后端排除）
  const jRetains = jEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_retain" }> => e.kind === "gc_retain");
  const cRetainsAll = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_retain" }> => e.kind === "gc_retain");
  const cRetainsCmp: Extract<GoldenStreamEvent, { kind: "gc_retain" }>[] = [];
  for (const ce of cRetainsAll) {
    if (ce.reason === "upgrade") {
      // D433：校验 C99 侧 upgrade retain 紧邻 gc_weak(upgrade, ok=true) 且 rcAfter >= 2
      c99Mut.gc_retain_upgrade_d433 += 1;
      if (ce.rcAfter < 2) {
        return fail("gc_retain", `C99 upgrade retain 的 rcAfter 应 >= 2，实得 ${ce.rcAfter}`, null, ce);
      }
      const nextEv = cEvs.find((x) => x.seq === ce.seq + 1);
      if (nextEv === undefined || nextEv.kind !== "gc_weak" || nextEv.op !== "upgrade" || nextEv.ok !== true) {
        return fail("gc_retain", `C99 gc_retain(upgrade) 后未紧邻 gc_weak(upgrade, ok=true)`, null, ce);
      }
      continue;
    }
    cRetainsCmp.push(ce);
  }
  const jRetainsCmp = jRetains.filter((e) => e.reason !== "upgrade");
  if (jRetainsCmp.length !== cRetainsCmp.length) {
    return fail("gc_retain", `数量不符：jrt=${jRetainsCmp.length} vs c99=${cRetainsCmp.length}`, jRetainsCmp[0] ?? null, cRetainsCmp[0] ?? null);
  }
  for (let i = 0; i < jRetainsCmp.length; i += 1) {
    const je = jRetainsCmp[i]!;
    const ce = cRetainsCmp[i]!;
    const oErr = objBij.check(je.objId, ce.objId);
    if (oErr !== null) return fail("gc_retain", oErr, je, ce);
    if (je.reason !== ce.reason) return fail("gc_retain", `reason 不符：jrt=${je.reason} vs c99=${ce.reason}`, je, ce);
    // rcAfter 在含 upgrade 弱引用场景可能短时差 +1（若 jrt 未发 upgrade retain），但在 D433 下若同事件无活跃 upgrade 应精确一致
    if (c99Mut.gc_retain_upgrade_d433 === 0 && je.rcAfter !== ce.rcAfter) {
      return fail("gc_retain", `rcAfter 不符：jrt=${je.rcAfter} vs c99=${ce.rcAfter}`, je, ce);
    }
    if (ce.reason === "copy") {
      if (ce.site !== "<clone>" && ce.site !== "<copy>" && !sameBaseLine(je.site, ce.site)) {
        return fail("gc_retain", `copy retain site 异常：jrt=${je.site} vs c99=${ce.site}`, je, ce);
      }
    } else if (!sameBaseLine(je.site, ce.site)) {
      return fail("gc_retain", `site 行号不符：jrt=${je.site} vs c99=${ce.site}`, je, ce);
    }
  }

  // 3. gc_release
  const jReleases = jEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_release" }> => e.kind === "gc_release");
  const cReleases = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_release" }> => e.kind === "gc_release");
  if (jReleases.length !== cReleases.length) {
    return fail("gc_release", `数量不符：jrt=${jReleases.length} vs c99=${cReleases.length}`, jReleases[Math.min(jReleases.length, cReleases.length)] ?? null, cReleases[Math.min(jReleases.length, cReleases.length)] ?? null);
  }
  const VALID_RELEASE_PSEUDO = new Set(["<drop>", "<exit>"]);
  for (let i = 0; i < jReleases.length; i += 1) {
    const je = jReleases[i]!;
    const ce = cReleases[i]!;
    const oErr = objBij.check(je.objId, ce.objId);
    if (oErr !== null) return fail("gc_release", oErr, je, ce);
    if (je.rcAfter !== ce.rcAfter) return fail("gc_release", `rcAfter 不符：jrt=${je.rcAfter} vs c99=${ce.rcAfter}`, je, ce);
    if (!VALID_RELEASE_PSEUDO.has(ce.site) && parseSiteBaseLine(ce.site) === null) {
      return fail("gc_release", `C99 site 非合法位置或封闭伪 site：${ce.site}`, je, ce);
    }
  }

  // 4. gc_dead
  const jDeads = jEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_dead" }> => e.kind === "gc_dead");
  const cDeads = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_dead" }> => e.kind === "gc_dead");
  if (jDeads.length !== cDeads.length) {
    return fail("gc_dead", `数量不符：jrt=${jDeads.length} vs c99=${cDeads.length}`, jDeads[0] ?? null, cDeads[0] ?? null);
  }
  for (let i = 0; i < jDeads.length; i += 1) {
    const je = jDeads[i]!;
    const ce = cDeads[i]!;
    const oErr = objBij.check(je.objId, ce.objId);
    if (oErr !== null) return fail("gc_dead", oErr, je, ce);
    if (stripModPrefix(je.typeName) !== stripModPrefix(ce.typeName)) {
      return fail("gc_dead", `typeName 不符：jrt=${je.typeName} vs c99=${ce.typeName}`, je, ce);
    }
    if (je.cause !== ce.cause) return fail("gc_dead", `cause 不符：jrt=${je.cause} vs c99=${ce.cause}`, je, ce);
    if (je.cause === "sweep") {
      if (!sameBaseLine(je.site, ce.site)) return fail("gc_dead", `sweep site 行号不符：jrt=${je.site} vs c99=${ce.site}`, je, ce);
    } else if (ce.site !== "<drop>" && parseSiteBaseLine(ce.site) === null) {
      return fail("gc_dead", `rc_zero C99 site 非法：${ce.site}`, je, ce);
    }
  }

  // 5. gc_weak（create/invalidate 1:1 强比对；upgrade 按 D433 独立校验与跨后端排除）
  const jWeaksAll = jEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_weak" }> => e.kind === "gc_weak");
  const cWeaksAll = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_weak" }> => e.kind === "gc_weak");
  const jWeaksCmp = jWeaksAll.filter((e) => e.op !== "upgrade");
  const cWeaksCmp: Extract<GoldenStreamEvent, { kind: "gc_weak" }>[] = [];
  for (const ce of cWeaksAll) {
    if (ce.op === "upgrade") {
      c99Mut.gc_weak_upgrade_d433 += 1;
      if (ce.ok === true && ce.objId <= 0) {
        return fail("gc_weak", `C99 upgrade(ok=true) 的 objId 应 > 0，实得 ${ce.objId}`, null, ce);
      }
      if (ce.ok === false && ce.objId !== 0) {
        return fail("gc_weak", `C99 upgrade(ok=false) 的 objId 应为 0，实得 ${ce.objId}`, null, ce);
      }
      continue;
    }
    cWeaksCmp.push(ce);
  }
  if (jWeaksCmp.length !== cWeaksCmp.length) {
    return fail("gc_weak", `create/invalidate 数量不符：jrt=${jWeaksCmp.length} vs c99=${cWeaksCmp.length}`, jWeaksCmp[0] ?? null, cWeaksCmp[0] ?? null);
  }
  for (let i = 0; i < jWeaksCmp.length; i += 1) {
    const je = jWeaksCmp[i]!;
    const ce = cWeaksCmp[i]!;
    if (je.op !== ce.op) return fail("gc_weak", `op 不符：jrt=${je.op} vs c99=${ce.op}`, je, ce);
    const oErr = objBij.check(je.objId, ce.objId);
    if (oErr !== null) return fail("gc_weak", oErr, je, ce);
    if (je.entryIdx !== ce.entryIdx || je.gen !== ce.gen) {
      return fail("gc_weak", `entryIdx/gen 不符：jrt=(${je.entryIdx},${je.gen}) vs c99=(${ce.entryIdx},${ce.gen})`, je, ce);
    }
    if (je.op === "create" && !sameBaseLine(je.site, ce.site)) {
      return fail("gc_weak", `create site 行号不符：jrt=${je.site} vs c99=${ce.site}`, je, ce);
    }
    if (je.op === "invalidate" && ce.site !== "<drop>" && !sameBaseLine(je.site, ce.site)) {
      return fail("gc_weak", `invalidate site 异常：jrt=${je.site} vs c99=${ce.site}`, je, ce);
    }
  }

  // 6. gc_guard（1:1 逐条强比对，含两阶段 upgrade）
  const jGuards = jEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_guard" }> => e.kind === "gc_guard");
  const cGuards = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_guard" }> => e.kind === "gc_guard");
  if (jGuards.length !== cGuards.length) {
    return fail("gc_guard", `数量不符：jrt=${jGuards.length} vs c99=${cGuards.length}`, jGuards[Math.min(jGuards.length, cGuards.length)] ?? null, cGuards[Math.min(jGuards.length, cGuards.length)] ?? null);
  }
  for (let i = 0; i < jGuards.length; i += 1) {
    const je = jGuards[i]!;
    const ce = cGuards[i]!;
    if (je.op !== ce.op) return fail("gc_guard", `op 不符：jrt=${je.op} vs c99=${ce.op}`, je, ce);
    if (je.op === "enter") {
      const gErr = guardBij.bind(je.guardId, ce.guardId);
      if (gErr !== null) return fail("gc_guard", gErr, je, ce);
    } else {
      const gErr = guardBij.check(je.guardId, ce.guardId);
      if (gErr !== null) return fail("gc_guard", gErr, je, ce);
    }
    const oErr = objBij.check(je.objId, ce.objId);
    if (oErr !== null) return fail("gc_guard", oErr, je, ce);
    if (je.mode !== ce.mode) return fail("gc_guard", `mode 不符：jrt=${je.mode} vs c99=${ce.mode}`, je, ce);
    if (je.op === "enter" || je.op === "upgrade") {
      if (!sameBaseLine(je.site, ce.site)) {
        return fail("gc_guard", `${je.op} site 行号不符：jrt=${je.site} vs c99=${ce.site}`, je, ce);
      }
    } else if (ce.site !== "<exit>" && parseSiteBaseLine(ce.site) === null) {
      return fail("gc_guard", `exit C99 site 非法：${ce.site}`, je, ce);
    }
  }

  // 7. gc_shadow（rc_only 断言 C99=0；cyclic 强校 push/pop 双射、严格按槽当前状态过滤幂等清槽、安全点活根覆盖）
  const jShadows = jEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_shadow" }> => e.kind === "gc_shadow");
  const cShadows = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_shadow" }> => e.kind === "gc_shadow");
  if (policy === "rc_only") {
    if (cShadows.length !== 0) {
      return fail("gc_shadow", `rc_only 策略下 C99 须物理裁除 gc_shadow（期望 0，实得 ${cShadows.length}）`, null, cShadows[0] ?? null);
    }
  } else {
    const jPushPop = jShadows.filter((e) => e.op === "push" || e.op === "pop");
    const cPushPop = cShadows.filter((e) => e.op === "push" || e.op === "pop");
    if (jPushPop.length !== cPushPop.length) {
      return fail("gc_shadow", `push/pop 数量不符：jrt=${jPushPop.length} vs c99=${cPushPop.length}`, jPushPop[0] ?? null, cPushPop[0] ?? null);
    }
    for (let i = 0; i < jPushPop.length; i += 1) {
      const je = jPushPop[i]!;
      const ce = cPushPop[i]!;
      if (je.op !== ce.op) return fail("gc_shadow", `push/pop 序不符：jrt=${je.op} vs c99=${ce.op}`, je, ce);
      if (je.op === "push") {
        const fErr = frameBij.bind(je.frameId, ce.frameId);
        if (fErr !== null) return fail("gc_shadow", fErr, je, ce);
      } else {
        const fErr = frameBij.check(je.frameId, ce.frameId);
        if (fErr !== null) return fail("gc_shadow", fErr, je, ce);
      }
      const jFn = stripModPrefix(je.fnName ?? "");
      const cFn = stripModPrefix(ce.fnName ?? "");
      if (jFn !== cFn) return fail("gc_shadow", `fnName 不符：jrt=${jFn} vs c99=${cFn}`, je, ce);
    }
    // 严格状态化模拟每帧槽位（核对补充 5：幂等清槽仅当槽当前已为 null 才过滤，不按 site 整批滤除；pop 时允许形参槽由 __jn_gc_shadow_pop 整帧回收）
    const checkShadowSide = (
      evs: readonly Extract<GoldenStreamEvent, { kind: "gc_shadow" }>[],
      isC99: boolean,
    ): string | null => {
      const activeFrames = new Map<number, { readonly slots: Map<number, number | null>; readonly paramSlots: Set<number>; readonly entryLine: number | null }>();
      for (const ev of evs) {
        if (ev.op === "push") {
          activeFrames.set(ev.frameId, {
            slots: new Map(),
            paramSlots: new Set(),
            entryLine: parseSiteBaseLine(ev.site)?.line ?? null,
          });
        } else if (ev.op === "set") {
          const fr = activeFrames.get(ev.frameId);
          if (fr === undefined) return `${isC99 ? "c99" : "jrt"} set 引用未压栈 frameId=${ev.frameId}`;
          const idx = ev.slotIdx ?? -1;
          const prev = fr.slots.get(idx) ?? null;
          const next = ev.objId ?? null;
          if (next === null && prev === null) {
            if (isC99) c99Mut.gc_shadow_filtered_idempotent_null += 1;
            else jrtMut.gc_shadow_filtered_idempotent_null += 1;
            continue;
          }
          if (isC99 && ev.site === "temp_drop_slot") {
            c99Mut.gc_shadow_filtered_temp_slot += 1;
          }
          // C99 函数入口只读/借用形参槽（在函数首条 set 且 site 列号为 1，如 `fn:24:1`）在返回时由 __jn_gc_shadow_pop 整帧弹栈清空
          if (isC99 && next !== null && !fr.slots.has(idx) && /:1$/.test(ev.site)) {
            fr.paramSlots.add(idx);
          }
          fr.slots.set(idx, next);
        } else if (ev.op === "pop") {
          const fr = activeFrames.get(ev.frameId);
          if (fr === undefined) return `${isC99 ? "c99" : "jrt"} pop 引用未压栈 frameId=${ev.frameId}`;
          for (const [sIdx, val] of fr.slots) {
            if (val !== null && !fr.paramSlots.has(sIdx)) {
              return `${isC99 ? "c99" : "jrt"} pop(frameId=${ev.frameId}) 时非形参槽 ${sIdx} 仍残留非空 objId=${val}`;
            }
          }
          activeFrames.delete(ev.frameId);
        }
      }
      if (activeFrames.size !== 0) {
        return `${isC99 ? "c99" : "jrt"} 流结束仍有 ${activeFrames.size} 个未弹栈影子帧`;
      }
      return null;
    };
    const jShErr = checkShadowSide(jShadows, false);
    if (jShErr !== null) return fail("gc_shadow", jShErr, jShadows[0] ?? null, null);
    const cShErr = checkShadowSide(cShadows, true);
    if (cShErr !== null) return fail("gc_shadow", cShErr, null, cShadows[0] ?? null);

    // 跨后端逐帧非空 gc_shadow set 多重集覆盖（经 frameBij / objBij 映射：jrt 每条非空 set 必被 C99 同帧同 objId 覆盖）
    const jNonNullByFrameObj = new Map<string, Extract<GoldenStreamEvent, { kind: "gc_shadow" }>[]>();
    for (const je of jShadows) {
      if (je.op !== "set" || je.objId === null || je.objId === undefined) continue;
      const cFid = frameBij.mapJ2C(je.frameId);
      const cObj = objBij.mapJ2C(je.objId);
      if (cFid === undefined || cObj === undefined) {
        return fail("gc_shadow", `jrt 非空 set 无法映射双射：frameId=${je.frameId}->${cFid} objId=${je.objId}->${cObj}`, je, null);
      }
      const k = `${cFid}:${cObj}`;
      const arr = jNonNullByFrameObj.get(k) ?? [];
      arr.push(je);
      jNonNullByFrameObj.set(k, arr);
    }
    const cNonNullCount = new Map<string, number>();
    for (const ce of cShadows) {
      if (ce.op !== "set" || ce.objId === null || ce.objId === undefined) continue;
      const k = `${ce.frameId}:${ce.objId}`;
      cNonNullCount.set(k, (cNonNullCount.get(k) ?? 0) + 1);
    }
    for (const [k, jList] of jNonNullByFrameObj) {
      const cCnt = cNonNullCount.get(k) ?? 0;
      if (cCnt < jList.length) {
        const missing = jList[cCnt]!;
        return fail(
          "gc_shadow",
          `C99 缺失非空 gc_shadow set 覆盖（frame:obj=${k}）：jrt=${jList.length} vs c99=${cCnt}`,
          missing,
          null,
        );
      }
      if (cCnt > jList.length) {
        // C99 额外临时表达式槽对同一活对象的多写计入透明过滤计数（排除已按 temp_drop_slot 记过的条数）
        const extra = cCnt - jList.length;
        c99Mut.gc_shadow_filtered_temp_slot = Math.max(c99Mut.gc_shadow_filtered_temp_slot, extra);
      }
    }
  }

  // 8. gc_comp_root（核对补充 3：handle_table 两侧独立结构平衡校验；具名非临时根 1:1 强比对；stack_temp 各侧内部平衡）
  const jComps = jEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_comp_root" }> => e.kind === "gc_comp_root");
  const cComps = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_comp_root" }> => e.kind === "gc_comp_root");
  if (policy === "rc_only") {
    if (cComps.length !== 0) {
      return fail("gc_comp_root", `rc_only 策略下 C99 须物理裁除 gc_comp_root（期望 0，实得 ${cComps.length}）`, null, cComps[0] ?? null);
    }
  } else {
    const checkHandleTable = (
      evs: readonly Extract<GoldenStreamEvent, { kind: "gc_comp_root" }>[],
      isC99: boolean,
    ): { readonly err: string | null; readonly badEv: GoldenStreamEvent | null } => {
      const htEvs = evs.filter((e) => e.hostKind === "handle_table");
      if (isC99) c99Mut.gc_comp_root_handle_table += htEvs.length;
      else jrtMut.gc_comp_root_handle_table += htEvs.length;
      const liveIds = new Set<number>();
      for (const e of htEvs) {
        if (e.typeIdx !== -1) {
          return { err: `${isC99 ? "c99" : "jrt"} handle_table 复合根 typeIdx 应为 -1，实得 ${e.typeIdx}`, badEv: e };
        }
        if (!isC99 && e.site !== "<init_domain>" && e.site !== "<begin_domain>" && e.site !== "<end_domain>" && !e.site.includes("domain")) {
          return { err: `jrt handle_table 复合根 site 异常：${e.site}`, badEv: e };
        }
        if (isC99) {
          if (e.op === "link") liveIds.add(e.rootId);
          else if (!liveIds.delete(e.rootId)) {
            return { err: `C99 handle_table unlink 未配对 rootId=${e.rootId}`, badEv: e };
          }
        }
      }
      if (isC99 && liveIds.size > 0) {
        return { err: `C99 handle_table 仍有 ${liveIds.size} 条未摘链 rootId`, badEv: htEvs[htEvs.length - 1] ?? null };
      }
      return { err: null, badEv: null };
    };
    const jHt = checkHandleTable(jComps, false);
    if (jHt.err !== null) return fail("gc_comp_root", jHt.err, jHt.badEv, null);
    const cHt = checkHandleTable(cComps, true);
    if (cHt.err !== null) return fail("gc_comp_root", cHt.err, null, cHt.badEv);

    const checkStackTempBalance = (
      evs: readonly Extract<GoldenStreamEvent, { kind: "gc_comp_root" }>[],
      isC99: boolean,
    ): { readonly err: string | null; readonly badEv: GoldenStreamEvent | null } => {
      const temps = evs.filter((e) => e.hostKind === "stack_temp");
      if (isC99) c99Mut.gc_comp_root_stack_temp += temps.length;
      else jrtMut.gc_comp_root_stack_temp += temps.length;
      const live = new Set<number>();
      for (const e of temps) {
        if (e.op === "link") live.add(e.rootId);
        else if (!live.delete(e.rootId)) {
          return { err: `${isC99 ? "c99" : "jrt"} stack_temp unlink 未配对 rootId=${e.rootId}`, badEv: e };
        }
      }
      if (live.size > 0) {
        return { err: `${isC99 ? "c99" : "jrt"} stack_temp 仍有 ${live.size} 条未摘链`, badEv: temps[temps.length - 1] ?? null };
      }
      return { err: null, badEv: null };
    };
    const jTmp = checkStackTempBalance(jComps, false);
    if (jTmp.err !== null) return fail("gc_comp_root", jTmp.err, jTmp.badEv, null);
    const cTmp = checkStackTempBalance(cComps, true);
    if (cTmp.err !== null) return fail("gc_comp_root", cTmp.err, null, cTmp.badEv);

    const NAMED_HOSTS = new Set(["stack_local", "stack_param", "stack_closure_env"]);
    const jNamed = jComps.filter((e) => NAMED_HOSTS.has(e.hostKind));
    const cNamed = cComps.filter((e) => NAMED_HOSTS.has(e.hostKind));
    if (jNamed.length !== cNamed.length) {
      return fail("gc_comp_root", `具名复合根数量不符：jrt=${jNamed.length} vs c99=${cNamed.length}`, jNamed[0] ?? null, cNamed[0] ?? null);
    }
    for (let i = 0; i < jNamed.length; i += 1) {
      const je = jNamed[i]!;
      const ce = cNamed[i]!;
      if (je.op !== ce.op) return fail("gc_comp_root", `具名复合根 op 不符：jrt=${je.op} vs c99=${ce.op}`, je, ce);
      if (je.op === "link") {
        const rErr = rootBij.bind(je.rootId, ce.rootId);
        if (rErr !== null) return fail("gc_comp_root", rErr, je, ce);
        if (!sameBaseLine(je.site, ce.site)) return fail("gc_comp_root", `具名 link site 行号不符：jrt=${je.site} vs c99=${ce.site}`, je, ce);
      } else {
        const rErr = rootBij.check(je.rootId, ce.rootId);
        if (rErr !== null) return fail("gc_comp_root", rErr, je, ce);
        if (ce.site !== "<exit>" && parseSiteBaseLine(ce.site) === null) {
          return fail("gc_comp_root", `具名 unlink C99 site 非法：${ce.site}`, je, ce);
        }
      }
      if (je.hostKind !== ce.hostKind || je.hostName !== ce.hostName) {
        return fail("gc_comp_root", `具名宿主不符：jrt=(${je.hostKind},${je.hostName}) vs c99=(${ce.hostKind},${ce.hostName})`, je, ce);
      }
    }
  }

  // 9. gc_safepoint_audit（核对补充 5：双侧每一条含独有安全点全校 4 项缺陷为 0；域末精确对齐；中间共同落点对齐并报未对齐条数）
  const jAudits = jEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_safepoint_audit" }> => e.kind === "gc_safepoint_audit");
  const cAudits = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_safepoint_audit" }> => e.kind === "gc_safepoint_audit");
  if (policy === "rc_only") {
    if (cAudits.length !== 0) {
      return fail("gc_safepoint_audit", `rc_only 策略下 C99 须物理裁除 gc_safepoint_audit（期望 0，实得 ${cAudits.length}）`, null, cAudits[0] ?? null);
    }
  } else {
    for (const je of jAudits) {
      if (je.missedRoots !== 0 || je.danglingRoots !== 0 || je.missedTraces !== 0 || je.missedDetaches !== 0) {
        return fail("gc_safepoint_audit", `jrt 安全点审计存在非零缺陷`, je, null);
      }
    }
    for (const ce of cAudits) {
      if (ce.missedRoots !== 0 || ce.danglingRoots !== 0 || ce.missedTraces !== 0 || ce.missedDetaches !== 0) {
        return fail("gc_safepoint_audit", `C99 安全点审计存在非零缺陷`, null, ce);
      }
    }
    const jEnd = jAudits.find((e) => e.site === "<endGcDomain>");
    const cEnd = cAudits.find((e) => e.site === "<endGcDomain>");
    if (jEnd === undefined || cEnd === undefined) {
      return fail("gc_safepoint_audit", `缺少 <endGcDomain> 安全点审计：jrt=${jEnd !== undefined} c99=${cEnd !== undefined}`, jEnd ?? null, cEnd ?? null);
    }
    if (jEnd.liveCount !== cEnd.liveCount || jEnd.markedCount !== cEnd.markedCount || jEnd.unmarkedCount !== cEnd.unmarkedCount) {
      return fail(
        "gc_safepoint_audit",
        `<endGcDomain> 计数不符：jrt=(${jEnd.liveCount},${jEnd.markedCount},${jEnd.unmarkedCount}) vs c99=(${cEnd.liveCount},${cEnd.markedCount},${cEnd.unmarkedCount})`,
        jEnd,
        cEnd,
      );
    }
    const keyOfAudit = (site: string): string => {
      const p = parseSiteBaseLine(site);
      return p !== null ? `${p.base}:${p.line}` : site;
    };
    const jByKey = new Map<string, Extract<GoldenStreamEvent, { kind: "gc_safepoint_audit" }>[]>();
    const cByKey = new Map<string, Extract<GoldenStreamEvent, { kind: "gc_safepoint_audit" }>[]>();
    for (const e of jAudits) {
      if (e.site === "<endGcDomain>") continue;
      const k = keyOfAudit(e.site);
      const arr = jByKey.get(k) ?? [];
      arr.push(e);
      jByKey.set(k, arr);
    }
    for (const e of cAudits) {
      if (e.site === "<endGcDomain>") continue;
      const k = keyOfAudit(e.site);
      const arr = cByKey.get(k) ?? [];
      arr.push(e);
      cByKey.set(k, arr);
    }
    // 计算每条 gc_safepoint_audit 时刻活跃影子帧上的非空活根 objId 集合（供共同安全点跨后端子集覆盖校验）
    const collectShadowLiveAtAudit = (evs: readonly GoldenStreamEvent[]): Map<number, Set<number>> => {
      const frames = new Map<number, Map<number, number | null>>();
      const snap = new Map<number, Set<number>>();
      for (const ev of evs) {
        if (ev.kind === "gc_shadow") {
          if (ev.op === "push") frames.set(ev.frameId, new Map());
          else if (ev.op === "set") {
            const fr = frames.get(ev.frameId);
            if (fr !== undefined) fr.set(ev.slotIdx ?? -1, ev.objId ?? null);
          } else if (ev.op === "pop") {
            frames.delete(ev.frameId);
          }
        } else if (ev.kind === "gc_safepoint_audit") {
          const live = new Set<number>();
          for (const fr of frames.values()) {
            for (const v of fr.values()) {
              if (v !== null) live.add(v);
            }
          }
          snap.set(ev.seq, live);
        }
      }
      return snap;
    };
    const jAuditLive = collectShadowLiveAtAudit(jEvs);
    const cAuditLive = collectShadowLiveAtAudit(cEvs);

    for (const [k, jList] of jByKey) {
      const cList = cByKey.get(k);
      if (cList === undefined) {
        jrtMut.gc_safepoint_audit_unaligned += jList.length;
        continue;
      }
      const nCommon = Math.min(jList.length, cList.length);
      jrtMut.gc_safepoint_audit_unaligned += jList.length - nCommon;
      c99Mut.gc_safepoint_audit_unaligned += cList.length - nCommon;
      // 尾部对齐（C99 若在同源码行含前置 live=0 分配前检查点，取共同后缀或逐对核验）
      const jOff = jList.length - nCommon;
      const cOff = cList.length - nCommon;
      for (let i = 0; i < nCommon; i += 1) {
        const je = jList[jOff + i]!;
        const ce = cList[cOff + i]!;
        if (je.liveCount !== ce.liveCount || je.markedCount !== ce.markedCount || je.unmarkedCount !== ce.unmarkedCount) {
          return fail(
            "gc_safepoint_audit",
            `共同安全点 ${k} 计数不符：jrt=(${je.liveCount},${je.markedCount},${je.unmarkedCount}) vs c99=(${ce.liveCount},${ce.markedCount},${ce.unmarkedCount})`,
            je,
            ce,
          );
        }
        const jLive = jAuditLive.get(je.seq) ?? new Set<number>();
        const cLive = cAuditLive.get(ce.seq) ?? new Set<number>();
        for (const jObj of jLive) {
          const cObj = objBij.mapJ2C(jObj);
          if (cObj === undefined || !cLive.has(cObj)) {
            return fail(
              "gc_shadow",
              `共同安全点 ${k} C99 影子栈缺失活根覆盖：jrt objId=${jObj}(->${cObj ?? "?"}) 不在 C99 活根集 {${[...cLive].join(",")}}`,
              je,
              ce,
            );
          }
        }
      }
    }
    for (const [k, cList] of cByKey) {
      if (!jByKey.has(k)) c99Mut.gc_safepoint_audit_unaligned += cList.length;
    }
  }

  // 10. gc_sweep
  const jSweeps = jEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_sweep" }> => e.kind === "gc_sweep");
  const cSweeps = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "gc_sweep" }> => e.kind === "gc_sweep");
  if (policy === "rc_only") {
    if (cSweeps.length !== 0) {
      return fail("gc_sweep", `rc_only 策略下 C99 须物理裁除 gc_sweep（期望 0，实得 ${cSweeps.length}）`, null, cSweeps[0] ?? null);
    }
  } else {
    if (jSweeps.length !== cSweeps.length) {
      return fail("gc_sweep", `数量不符：jrt=${jSweeps.length} vs c99=${cSweeps.length}`, jSweeps[0] ?? null, cSweeps[0] ?? null);
    }
    const jBegEnd = jSweeps.filter((e) => e.phase === "begin" || e.phase === "end");
    const cBegEnd = cSweeps.filter((e) => e.phase === "begin" || e.phase === "end");
    if (jBegEnd.length !== cBegEnd.length) {
      return fail("gc_sweep", `begin/end 数量不符`, jBegEnd[0] ?? null, cBegEnd[0] ?? null);
    }
    for (let i = 0; i < jBegEnd.length; i += 1) {
      const je = jBegEnd[i]!;
      const ce = cBegEnd[i]!;
      if (je.phase !== ce.phase || je.whiteCount !== ce.whiteCount || !sameBaseLine(je.site, ce.site)) {
        return fail("gc_sweep", `begin/end 不符：jrt=(${je.phase},${je.whiteCount},${je.site}) vs c99=(${ce.phase},${ce.whiteCount},${ce.site})`, je, ce);
      }
    }
    const jDetachEdges = jSweeps
      .filter((e) => e.phase === "detach")
      .map((e) => `${objBij.mapJ2C(e.objId ?? 0) ?? -1}->${objBij.mapJ2C(e.targetId ?? 0) ?? -1}`)
      .sort();
    const cDetachEdges = cSweeps
      .filter((e) => e.phase === "detach")
      .map((e) => `${e.objId ?? 0}->${e.targetId ?? 0}`)
      .sort();
    if (jDetachEdges.join(",") !== cDetachEdges.join(",")) {
      return fail("gc_sweep", `detach 边多重集不符：jrt=[${jDetachEdges.join(",")}] vs c99=[${cDetachEdges.join(",")}]`, jSweeps[0] ?? null, cSweeps[0] ?? null);
    }
  }

  // 11. drop_event（原 Q1=A / D431：仅比 gc 与 handle，非托管资源计入 D431 透明计数）
  const jDropsAll = jEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "drop_event" }> => e.kind === "drop_event");
  const cDropsAll = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "drop_event" }> => e.kind === "drop_event");
  const jDrops = jDropsAll.filter((e) => {
    if (e.what === "gc" || e.what === "handle") return true;
    jrtMut.drop_event_unmanaged_d431 += 1;
    return false;
  });
  const cDrops = cDropsAll.filter((e) => e.what === "gc" || e.what === "handle");
  if (jDrops.length !== cDrops.length) {
    return fail("drop_event", `gc/handle drop_event 数量不符：jrt=${jDrops.length} vs c99=${cDrops.length}`, jDrops[0] ?? null, cDrops[0] ?? null);
  }
  for (let i = 0; i < jDrops.length; i += 1) {
    const je = jDrops[i]!;
    const ce = cDrops[i]!;
    if (je.what !== ce.what || stripModPrefix(je.type) !== stripModPrefix(ce.type)) {
      return fail("drop_event", `drop_event 不符：jrt=(${je.what},${je.type}) vs c99=(${ce.what},${ce.type})`, je, ce);
    }
  }

  // 12. diag_event（过滤 EXCLUSIVE_VIOLATION，其余 1:1 强比对）
  const jDiags = jEvs
    .filter((e): e is Extract<GoldenStreamEvent, { kind: "diag_event" }> => e.kind === "diag_event")
    .filter((e) => {
      if (e.code === "EXCLUSIVE_VIOLATION") {
        jrtMut.diag_event_exclusive_violation += 1;
        return false;
      }
      return true;
    });
  const cDiags = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "diag_event" }> => e.kind === "diag_event");
  if (jDiags.length !== cDiags.length) {
    return fail("diag_event", `数量不符：jrt=${jDiags.length} vs c99=${cDiags.length}`, jDiags[0] ?? null, cDiags[0] ?? null);
  }
  for (let i = 0; i < jDiags.length; i += 1) {
    const je = jDiags[i]!;
    const ce = cDiags[i]!;
    if (je.level !== ce.level || je.code !== ce.code) {
      return fail("diag_event", `diag_event 不符：jrt=(${je.level},${je.code}) vs c99=(${ce.level},${ce.code})`, je, ce);
    }
  }

  // 13. domain_end（零归一化）
  const jEnds = jEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "domain_end" }> => e.kind === "domain_end");
  const cEnds = cEvs.filter((e): e is Extract<GoldenStreamEvent, { kind: "domain_end" }> => e.kind === "domain_end");
  if (jEnds.length !== cEnds.length) {
    return fail("domain_end", `数量不符：jrt=${jEnds.length} vs c99=${cEnds.length}`, jEnds[0] ?? null, cEnds[0] ?? null);
  }
  for (let i = 0; i < jEnds.length; i += 1) {
    const je = jEnds[i]!;
    const ce = cEnds[i]!;
    if (je.residualCount !== ce.residualCount || je.leakedGuardCount !== ce.leakedGuardCount || je.outcome !== ce.outcome) {
      return fail(
        "domain_end",
        `domain_end 不符：jrt=${JSON.stringify(je)} vs c99=${JSON.stringify(ce)}`,
        je,
        ce,
      );
    }
  }

  return { ok: true, detail: "ok", jrtTotalEvents: jEvs.length, c99TotalEvents: cEvs.length, filterCounts: fc };
}

// ============================================================================
// 5. 同源双后端运行辅助（0 参函数 + 带参同源包装 + 蓝图测试）
// ============================================================================

interface FnDiffOutcome {
  readonly fnName: string;
  readonly status: "ok" | "fault" | "unrunnable" | "timeout";
  readonly value: string;
}

function runJrtStructuredAllFns(
  entryFile: string,
  fnNames: readonly string[],
  opts: {
    readonly gcPolicy?: GcRuntimePolicy;
    readonly gcAuditMode?: GcAuditMode;
    readonly gcRcMax?: number;
    readonly goldenOutPath?: string;
    readonly targetPtrBytes?: 4 | 8;
    readonly targetOverrides?: TargetConfigOverrides;
  } = {},
): Map<string, FnDiffOutcome> {
  const ptrBytes: 4 | 8 = opts.targetPtrBytes ?? 8;
  const overrides: TargetConfigOverrides = {
    ...(opts.targetOverrides ?? {}),
    ...(opts.gcPolicy !== undefined ? { gcPolicy: opts.gcPolicy } : {}),
  };
  const pairedJni = entryFile.endsWith(".jn") ? entryFile.replace(/\.jn$/, ".jni") : null;
  const ownFiles = pairedJni !== null && existsSync(pairedJni) ? [entryFile, pairedJni] : [entryFile];
  const deps = dependencyInputs(entryFile, ownFiles, ptrBytes, overrides);
  const effTarget = deps.pkg.targetConfig ?? resolveTargetConfig(ptrBytes, overrides, undefined, true);
  const ownInputs = [];
  for (const f of ownFiles) {
    const p = parseSource(readFileSync(f, "utf8"), f, effTarget);
    if (p.parseErrors.length > 0) {
      throw new Error(`jrt 解析失败 ${f}：${p.parseErrors.join("; ")}`);
    }
    ownInputs.push(...p.inputs);
  }
  const allInputs = [...ownInputs, ...deps.extra];
  const ld = load(
    allInputs,
    500_000,
    deps.pkg,
    {
      gcPolicy: opts.gcPolicy ?? "cyclic",
      gcAuditMode: opts.gcAuditMode ?? "normal",
      ...(opts.gcRcMax !== undefined ? { gcRcMax: opts.gcRcMax } : {}),
    },
    { targetPtrBytes: effTarget.targetPtrBytes },
  );
  const decls = collectDecls(allInputs.map((i) => i.ast));
  const aliases = new Map<string, TypeAliasDecl>();
  for (const inp of allInputs) {
    for (const it of inp.ast.items) {
      if (it.kind === "TypeAliasDecl") aliases.set(it.name, it as unknown as TypeAliasDecl);
    }
  }

  const results = new Map<string, FnDiffOutcome>();
  for (const fnName of fnNames) {
    const fnDecl = decls.fns.get(fnName);
    const fn = ld.fns[fnName];
    if (fnDecl === undefined || fn === undefined) {
      results.set(fnName, { fnName, status: "unrunnable", value: "missing" });
      continue;
    }
    const retTy: TypeExpr | null =
      fnDecl.ret === null
        ? null
        : fnDecl.ret.error !== null
          ? ({ kind: "TypeResult", ok: fnDecl.ret.type, error: fnDecl.ret.error, span: fnDecl.ret.span } as unknown as TypeExpr)
          : (fnDecl.ret.type as unknown as TypeExpr);

    let encoded = "";
    const out = runOne(ld, fnName, () => {
      const rt = ld.rt;
      rt.enter();
      const r = fn();
      rt.enter();
      try {
        rt.decl("<diff_ret>", r, true, "<diff>");
        rt.probe(r, "<diff>");
        encoded = formatJrtStructuredValue(rt, r, retTy, decls, aliases, 0);
      } finally {
        rt.exit("<diff>");
      }
      rt.exit("<diff>");
      return undefined;
    });

    if (out.kind === "pass") {
      results.set(fnName, { fnName, status: "ok", value: encoded });
    } else if (out.kind === "fault") {
      results.set(fnName, { fnName, status: "fault", value: out.fault ?? "UNKNOWN_FAULT" });
    } else if (out.kind === "timeout") {
      results.set(fnName, { fnName, status: "timeout", value: "TIMEOUT" });
    } else if (out.kind === "unrunnable") {
      results.set(fnName, { fnName, status: "unrunnable", value: out.detail });
    } else {
      throw new Error(`jrt 运行 ${entryFile}::${fnName} 异常状态 kind=${out.kind}: ${out.detail}`);
    }
  }
  return results;
}

function parseC99StructuredAllFnsStdout(stdout: string): Map<string, FnDiffOutcome> {
  const map = new Map<string, FnDiffOutcome>();
  for (const line of stdout.split(/\r?\n/)) {
    const m = /^@@DIFF_FN\s+(\S+)\s+=>\s+(ok|fault)\s+(.*)$/.exec(line);
    if (m === null) continue;
    map.set(m[1]!, {
      fnName: m[1]!,
      status: m[2] as "ok" | "fault",
      value: m[3]!,
    });
  }
  return map;
}

function checkSanitizerOutput(stderr: string): string | null {
  if (stderr.includes("AddressSanitizer")) return "AddressSanitizer 报错";
  if (stderr.includes("LeakSanitizer")) return "LeakSanitizer 报错";
  if (stderr.includes("runtime error:")) return "UBSan runtime error";
  return null;
}

/** 合成简单类型的合法 Jenny 源码字面量表达式，用于为带参非泛型函数生成同源 0 参包装（双后端跑同一份源码） */
function synthesizeArgExpr(
  rawTy: TypeExpr,
  structs: ReadonlyMap<string, StructDecl>,
  enums: ReadonlyMap<string, EnumDecl>,
  aliases: ReadonlyMap<string, TypeAliasDecl>,
  depth = 0,
): { readonly expr: string; readonly needsVar?: boolean } | null {
  if (depth > 3) return null;
  const ty = aliases.size > 0 ? expandAliasWithMap(rawTy, aliases) : rawTy;

  if (ty.kind === "TypeName") {
    const n = nomName(ty);
    const shortN = ty.path[ty.path.length - 1] ?? n;
    if (shortN === "bool") return { expr: "true" };
    if (shortN === "char") return { expr: "'a'" };
    if (["i8", "i16", "i32", "i64", "isize"].includes(shortN)) return { expr: "1" };
    if (["u8", "u16", "u32", "u64", "usize"].includes(shortN)) return { expr: "1" };
    if (shortN === "f32" || shortN === "f64") return { expr: "1.5" };
    if (shortN === "str" || shortN === "literal") return { expr: '"hi"' };
    if (shortN === "String") return { expr: 'String.from_str("hi")' };
    if (shortN === "Ordering") return { expr: "Ordering.Equal" };
    if (shortN === "BumpArena") return { expr: "BumpArena.new(256)" };
    if (shortN === "Vec" && lastTypeArgs(ty).length === 1) {
      return { expr: "Vec.new()" };
    }
    const st = structs.get(n) ?? structs.get(shortN);
    if (st !== undefined && st.typeParams.length === 0) {
      // 若结构体含 invariant 约束，避免盲合违反不变式的字段值
      if (st.members.some((m) => m.kind === "InvariantClause" || m.kind === "InvariantBlock")) return null;
      const fields: string[] = [];
      for (const m of st.members) {
        if (m.kind !== "FieldDecl") continue;
        if (m.vis !== "pub" && st.span.file !== "") {
          // 同模块私有字段可构造
        }
        const fSyn = synthesizeArgExpr(m.type, structs, enums, aliases, depth + 1);
        if (fSyn === null) return null;
        fields.push(`${m.name}: ${fSyn.expr}`);
      }
      return { expr: `${shortN} { ${fields.join(", ")} }` };
    }
    const en = enums.get(n) ?? enums.get(shortN);
    if (en !== undefined && en.typeParams.length === 0) {
      const unitV = en.variants.find((v) => v.tuplePayload === null && v.recordPayload === null);
      if (unitV !== undefined) return { expr: `${shortN}.${unitV.name}` };
      const tupV = en.variants.find((v) => v.tuplePayload !== null);
      if (tupV !== undefined && tupV.tuplePayload !== null) {
        const args: string[] = [];
        for (const pt of tupV.tuplePayload) {
          const s = synthesizeArgExpr(pt, structs, enums, aliases, depth + 1);
          if (s === null) return null;
          args.push(s.expr);
        }
        return { expr: `${shortN}.${tupV.name}(${args.join(", ")})` };
      }
    }
    return null;
  }

  if (ty.kind === "TypeNullable") {
    return { expr: "null" };
  }
  if (ty.kind === "TypeTuple") {
    const items: string[] = [];
    for (const it of ty.items) {
      const s = synthesizeArgExpr(it, structs, enums, aliases, depth + 1);
      if (s === null) return null;
      items.push(s.expr);
    }
    return { expr: `(${items.join(", ")})` };
  }
  if (ty.kind === "TypeArray") {
    if (ty.lenExpr !== undefined && ty.lenExpr.kind === "LiteralExpr" && ty.lenExpr.litKind === "int") {
      const s = synthesizeArgExpr(ty.elem, structs, enums, aliases, depth + 1);
      if (s !== null) {
        const elemSrc = typeExprToSimpleSrc(ty.elem);
        if (elemSrc !== null) {
          return { expr: `[${ty.lenExpr.value}]${elemSrc} { fill: ${s.expr} }` };
        }
      }
    }
    return null;
  }
  if (ty.kind === "TypeRef") {
    if (ty.ctor === "heap" || (ty.ctor === "gc" && !ty.params.includes("weak")) || (ty.ctor === "handle" && ty.params.includes("own"))) {
      const inner = synthesizeArgExpr(ty.inner, structs, enums, aliases, depth + 1);
      if (inner === null) return null;
      const kw = ty.ctor === "handle" ? "new handle" : `new ${ty.ctor}`;
      return { expr: `${kw} ${inner.expr}` };
    }
    if (ty.ctor === "gc" && ty.params.includes("weak")) return { expr: "null" };
    if (ty.ctor === "handle" && !ty.params.includes("own")) return { expr: "null" };
    return null;
  }
  return null;
}

function typeExprToSimpleSrc(t: TypeExpr): string | null {
  switch (t.kind) {
    case "TypeName": {
      const base = t.path.join(".");
      const args = lastTypeArgs(t);
      if (args.length === 0) return base;
      const sArgs = args.map(typeExprToSimpleSrc);
      if (sArgs.some((x) => x === null)) return null;
      return `${base}<${sArgs.join(", ")}>`;
    }
    case "TypeNullable": {
      const inner = typeExprToSimpleSrc(t.inner);
      return inner !== null ? `${inner}?` : null;
    }
    case "TypeSlice": {
      const elem = typeExprToSimpleSrc(t.elem);
      return elem !== null ? `${t.mutable ? "mut " : ""}[]${elem}` : null;
    }
    case "TypeTuple": {
      const items = t.items.map(typeExprToSimpleSrc);
      if (items.some((x) => x === null)) return null;
      return `(${items.join(", ")})`;
    }
    case "TypeArray": {
      const elem = typeExprToSimpleSrc(t.elem);
      if (elem === null || t.lenExpr === undefined || t.lenExpr.kind !== "LiteralExpr" || t.lenExpr.litKind !== "int") return null;
      return `[${t.lenExpr.value}]${elem}`;
    }
    case "TypeRef": {
      const inner = typeExprToSimpleSrc(t.inner);
      if (inner === null) return null;
      const p = t.params.length > 0 ? `(${t.params.join(", ")})` : "";
      return `${t.ctor}${p} ${inner}`;
    }
    default:
      return null;
  }
}

/** 尝试为源文件中的带参非泛型自由函数追加同源 0 参包装（仅对无前置 requires 的函数） */
function buildWrappedParamFnSource(
  rawSource: string,
  ast: ModuleFile,
): { readonly wrappedSource: string; readonly entryFnNames: readonly string[] } {
  const structs = new Map<string, StructDecl>();
  const enums = new Map<string, EnumDecl>();
  const aliases = new Map<string, TypeAliasDecl>();
  const zeroArgFns: string[] = [];
  const paramFns: FnDecl[] = [];

  for (const it of ast.items) {
    if (it.kind === "StructDecl") structs.set(it.name, it);
    if (it.kind === "EnumDecl") enums.set(it.name, it);
    if (it.kind === "TypeAliasDecl") aliases.set(it.name, it);
    if (it.kind === "FnDecl" && it.body !== null && !it.isIter && it.typeParams.length === 0) {
      if (it.params.length === 0) zeroArgFns.push(it.name);
      else if (!it.contracts.some((c) => c.kind === "RequiresClause")) paramFns.push(it);
    }
  }

  const wrapperLines: string[] = [];
  const wrappedNames: string[] = [...zeroArgFns];

  for (const fn of paramFns) {
    const setupLines: string[] = [];
    const callArgs: string[] = [];
    let ok = true;
    for (let i = 0; i < fn.params.length; i += 1) {
      const p: Param = fn.params[i]!;
      if (p.type === null) { ok = false; break; }
      const pTySrc = typeExprToSimpleSrc(p.type);
      // 支持 []T / mut []T 通过局部定长数组派生成切片实参
      const resolvedP = aliases.size > 0 ? expandAliasWithMap(p.type, aliases) : p.type;
      if (resolvedP.kind === "TypeSlice") {
        const elemSyn = synthesizeArgExpr(resolvedP.elem, structs, enums, aliases, 1);
        const elemSrc = typeExprToSimpleSrc(resolvedP.elem);
        if (elemSyn === null || elemSrc === null) { ok = false; break; }
        setupLines.push(`  var __arr_${i}: [2]${elemSrc} = [2]${elemSrc} { fill: ${elemSyn.expr} }`);
        callArgs.push(resolvedP.mutable ? `__arr_${i}.as_mut_slice()` : `__arr_${i}.as_slice()`);
        continue;
      }
      const syn = synthesizeArgExpr(p.type, structs, enums, aliases, 0);
      if (syn === null || pTySrc === null) { ok = false; break; }
      const declKw = p.mode === "mut" ? "var" : "val";
      setupLines.push(`  ${declKw} __a_${i}: ${pTySrc} = ${syn.expr}`);
      if (p.mode === "mut") callArgs.push(`mut __a_${i}`);
      else if (p.mode === "own") callArgs.push(`own __a_${i}`);
      else callArgs.push(`__a_${i}`);
    }
    if (!ok) continue;

    // 决定包装函数返回类型（若原函数返回类型无法直接拼写源码或含借用视图则投影为 void/i64 仍真实执行）
    const wName = `__c99_diff_wrap_${fn.name}`;
    const retOkSrc = fn.ret !== null ? typeExprToSimpleSrc(fn.ret.type) : "void";
    const hasErr = fn.ret !== null && fn.ret.error !== null;
    const retIsView =
      fn.ret !== null &&
      (fn.ret.type.kind === "TypeSlice" ||
        (fn.ret.type.kind === "TypeName" && nomName(fn.ret.type) === "str") ||
        (fn.ret.type.kind === "TypeRef" && (fn.ret.type.ctor === "borrow" || fn.ret.type.ctor === "arena")));

    if (fn.ret === null || (fn.ret.type.kind === "TypeName" && nomName(fn.ret.type) === "void" && !hasErr)) {
      wrapperLines.push(`fn ${wName}() -> void {`, ...setupLines, `  ${fn.name}(${callArgs.join(", ")})`, `}`);
      wrappedNames.push(wName);
    } else if (!hasErr && retOkSrc !== null && !retIsView) {
      wrapperLines.push(`fn ${wName}() -> ${retOkSrc} {`, ...setupLines, `  return ${fn.name}(${callArgs.join(", ")})`, `}`);
      wrappedNames.push(wName);
    } else if (!hasErr && fn.ret.type.kind === "TypeName" && nomName(fn.ret.type) === "str") {
      wrapperLines.push(`fn ${wName}() -> String {`, ...setupLines, `  return String.from_str(${fn.name}(${callArgs.join(", ")}))`, `}`);
      wrappedNames.push(wName);
    } else if (!hasErr && fn.ret.type.kind === "TypeSlice") {
      wrapperLines.push(`fn ${wName}() -> isize {`, ...setupLines, `  val __s = ${fn.name}(${callArgs.join(", ")})`, `  return __s.len()`, `}`);
      wrappedNames.push(wName);
    } else if (hasErr && retOkSrc !== null && !retIsView) {
      wrapperLines.push(
        `fn ${wName}() -> ${retOkSrc} ! {`,
        ...setupLines,
        `  return ${fn.name}(${callArgs.join(", ")})`,
        `}`,
      );
      wrappedNames.push(wName);
    }
  }

  if (wrapperLines.length === 0) {
    return { wrappedSource: rawSource, entryFnNames: zeroArgFns };
  }
  return {
    wrappedSource: `${rawSource.trimEnd()}\n\n// --- c99_diff 同源带参包装 ---\n${wrapperLines.join("\n")}\n`,
    entryFnNames: wrappedNames,
  };
}

// ============================================================================
// 6. 并发执行器与报告结构
// ============================================================================

interface CaseResult {
  readonly group: string;
  readonly id: string;
  readonly status: "pass" | "fail" | "compile_only_driver_limit" | "exempt";
  readonly detail: string;
  readonly elapsedMs: number;
  readonly extra?: Record<string, unknown>;
}

type DiffTask =
  | {
      readonly kind: "immediate";
      readonly result: CaseResult;
    }
  | {
      readonly kind: "blueprint";
      readonly group: string;
      readonly id: string;
      readonly jniPath: string;
      readonly check32Bit: { readonly mode: "native" | "codegen_only" | "off"; readonly expectE0345Only?: boolean };
    }
  | {
      readonly kind: "single_file";
      readonly group: string;
      readonly id: string;
      readonly filePath: string;
      readonly fnFilter?: readonly string[];
      readonly alsoBits32Native?: boolean;
    }
  | {
      readonly kind: "g3_unharnessed";
      readonly id: string;
      readonly exId: string;
      readonly fullSrc: string;
      readonly fPath: string;
      readonly tmpRoot: string;
    }
  | {
      readonly kind: "g4_sub";
      readonly id: string;
      readonly subKind: "cyclic" | "rc_only_debug" | "rc_only_release" | "forbid_reject" | "forbid_clean" | "k7";
      readonly fx?: { readonly id: string; readonly file: string; readonly entryFn: string; readonly expectVal: string };
      readonly tmpRoot: string;
    }
  | {
      readonly kind: "g5_corpus";
      readonly caseId: string;
      readonly sc: { readonly id: string; readonly path: string; readonly rawText: string };
      readonly tmpRoot: string;
    }
  | {
      readonly kind: "g6_prune";
      readonly id: string;
      readonly source: string;
      readonly codegen: C99CodegenOptions;
      readonly release: boolean;
      readonly forbiddenPrefixes: readonly string[];
      readonly scanRtArchive: boolean;
      readonly tmpRoot: string;
    }
  | {
      readonly kind: "g8_spin";
      readonly id: string;
      readonly subKind:
        | "top_stmt_expr"
        | "ptr_width_64_vs_32"
        | "gc_policy_modes"
        | "generic_pred_matrix"
        | "generic_own_join_and_gc"
        | "const_fn_and_primitives"
        | "const_fn_cross_module_pkg"
        | "const_fn_systematic_parity";
      readonly tmpRoot: string;
      readonly has32: boolean;
    };

interface DiffTaskOut {
  readonly result: CaseResult;
  readonly g4FilterKey?: string;
  readonly g4FilterVal?: unknown;
  readonly g5ExpectE0109Id?: string;
}

type WorkerReq =
  | { readonly type: "init"; readonly opts: CliOptions }
  | { readonly type: "run"; readonly idx: number; readonly task: DiffTask }
  | { readonly type: "stop" };

type WorkerResp = { readonly type: "done"; readonly idx: number; readonly out: DiffTaskOut };

function rmTempSafe(p: string): void {
  rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

function getCompileCacheEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    NODE_COMPILE_CACHE: process.env.NODE_COMPILE_CACHE ?? join(COMPILER_DIR, ".jenny-cache", "node-compile"),
  };
}

/** 真实多进程工作池（fork + IPC 动态抢占队列；jobs===1 时零开销直跑，保持结果按输入序完全确定） */
async function runTasksParallel(tasks: readonly DiffTask[], opts: CliOptions): Promise<DiffTaskOut[]> {
  if (tasks.length === 0) return [];
  if (opts.jobs <= 1 || tasks.length <= 1) {
    const nmCache = { val: null as string | null };
    return tasks.map((t) => executeDiffTask(t, opts, nmCache));
  }

  const workerCount = Math.min(opts.jobs, tasks.length);
  const outs: DiffTaskOut[] = new Array(tasks.length);
  let nextIdx = 0;
  let completed = 0;
  const selfPath = fileURLToPath(import.meta.url);
  const workerEnv: NodeJS.ProcessEnv = {
    ...getCompileCacheEnv(),
    JENNY_C99_DIFF_WORKER: "1",
  };

  await new Promise<void>((resolveAll) => {
    let settled = false;
    const finishIfDone = (): void => {
      if (!settled && completed >= tasks.length) {
        settled = true;
        resolveAll();
      }
    };

    const spawnOneWorker = (): void => {
      const child = fork(selfPath, [], {
        cwd: COMPILER_DIR,
        env: workerEnv,
        stdio: ["ignore", "inherit", "inherit", "ipc"],
      });
      let activeIdx: number | null = null;

      const dispatchNext = (): void => {
        if (nextIdx >= tasks.length) {
          activeIdx = null;
          try {
            child.send({ type: "stop" } satisfies WorkerReq);
          } catch {
            // worker already closing
          }
          return;
        }
        const k = nextIdx++;
        activeIdx = k;
        child.send({ type: "run", idx: k, task: tasks[k]! } satisfies WorkerReq);
      };

      child.on("message", (msg: WorkerResp) => {
        if (msg?.type !== "done") return;
        outs[msg.idx] = msg.out;
        activeIdx = null;
        completed += 1;
        finishIfDone();
        if (!settled) dispatchNext();
      });

      const handleWorkerFail = (reason: string): void => {
        if (activeIdx !== null && outs[activeIdx] === undefined) {
          const t = tasks[activeIdx]!;
          const grp = t.kind === "immediate" ? t.result.group : t.kind === "g3_unharnessed" ? "G3" : t.kind === "g4_sub" ? "G4" : t.kind === "g5_corpus" ? "G5" : t.kind === "g6_prune" ? "G6" : t.kind === "g8_spin" ? "G8" : t.group;
          const id = t.kind === "immediate" ? t.result.id : t.kind === "g5_corpus" ? t.caseId : t.id;
          outs[activeIdx] = {
            result: { group: grp, id, status: "fail", detail: reason, elapsedMs: 0 },
          };
          activeIdx = null;
          completed += 1;
          finishIfDone();
        }
        if (!settled && nextIdx < tasks.length) {
          spawnOneWorker();
        }
      };

      child.on("error", (err) => handleWorkerFail(`并发 worker 异常：${err.message}`));
      child.on("exit", (code, signal) => {
        if (activeIdx !== null) {
          handleWorkerFail(`并发 worker 意外退出（code=${code ?? "null"} signal=${signal ?? "null"}）`);
        }
      });

      child.send({ type: "init", opts } satisfies WorkerReq);
      dispatchNext();
    };

    for (let w = 0; w < workerCount; w += 1) {
      spawnOneWorker();
    }
  });

  return outs;
}

// ============================================================================
// 7. 各组验证实现（G1–G7）
// ============================================================================

function findNmTool(): string {
  for (const cand of ["nm", "llvm-nm"]) {
    const r = spawnSync(cand, ["--version"], { encoding: "utf8" });
    if (r.status === 0) return cand;
  }
  throw new Error("物理裁剪符号门禁失败关闭：找不到 nm 或 llvm-nm");
}

function listAllSymbols(nmTool: string, path: string): string {
  const r = spawnSync(nmTool, [path], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0) {
    throw new Error(`${nmTool} 扫描 ${path} 失败（exit=${r.status}）：${r.stderr}`);
  }
  return r.stdout;
}

function diffSingleFileAllFns(
  group: string,
  id: string,
  filePath: string,
  opts: CliOptions,
  extraCodegen: Partial<C99CodegenOptions> = {},
  fnFilter?: readonly string[],
  jrtExtraOpts: {
    readonly gcPolicy?: GcRuntimePolicy;
    readonly gcAuditMode?: GcAuditMode;
    readonly gcRcMax?: number;
    readonly targetOverrides?: TargetConfigOverrides;
  } = {},
  alsoBits32Native = false,
): CaseResult {
  const t0 = Date.now();
  try {
    const gcOpts = jrtExtraOpts.gcPolicy !== undefined ? { gcPolicy: jrtExtraOpts.gcPolicy } : undefined;
    const prep = prepareCheckedCoreProgram(filePath, {
      targetPtrBytes: 8,
      gcOpts,
      targetOverrides: jrtExtraOpts.targetOverrides,
    });
    if (prep.totalErrors > 0) {
      return { group, id, status: "fail", detail: `前端 check 失败（${prep.totalErrors} 错误）`, elapsedMs: Date.now() - t0 };
    }
    const zeroFns = prep.coreFiles[0]!.items
      .filter((it): it is FnDecl => it.kind === "FnDecl" && it.body !== null && !it.isIter && it.typeParams.length === 0 && it.params.length === 0)
      .map((f) => f.name);
    const targetFns = fnFilter !== undefined ? zeroFns.filter((n) => fnFilter.includes(n)) : zeroFns;
    if (targetFns.length === 0) {
      return { group, id, status: "fail", detail: `无可执行 0 参入口函数`, elapsedMs: Date.now() - t0 };
    }

    const jrtRes64 = runJrtStructuredAllFns(filePath, targetFns, { ...jrtExtraOpts, targetPtrBytes: 8 });
    const runAndCompare = (targetPtrBytes: 4 | 8, sanitizers: readonly string[]): string | null => {
      const p =
        targetPtrBytes === 8
          ? prep
          : prepareCheckedCoreProgram(filePath, {
              targetPtrBytes: 4,
              gcOpts,
              targetOverrides: jrtExtraOpts.targetOverrides,
            });
      if (p.totalErrors > 0) return `32 位前端 check 失败（${p.totalErrors} 错误）`;
      const jrtRes = targetPtrBytes === 8 ? jrtRes64 : runJrtStructuredAllFns(filePath, targetFns, { ...jrtExtraOpts, targetPtrBytes: 4 });
      const cg = generateC99Program(
        { files: p.coreFiles, blueprintFiles: p.blueprintFiles, entryBlueprintFiles: p.entryBlueprintFiles, entryFile: filePath, targetPtrBytes },
        {
          entryMode: { kind: "all_fns", structuredValues: true },
          gcPolicy: jrtExtraOpts.gcPolicy ?? "cyclic",
          auditAlloc: true,
          ...extraCodegen,
        },
      );
      const build = buildC99Binary(cg, { cacheDir: opts.cacheDir, sanitize: sanitizers });
      try {
        const run = runC99Binary(build.binaryPath, { auditAlloc: true });
        const sanErr = checkSanitizerOutput(run.stderr);
        if (sanErr !== null) return `触发 ${sanErr}：\n${run.stderr.slice(0, 600)}`;
        if (run.auditLiveAllocs !== 0) {
          return `C99 ${targetPtrBytes * 8} 位活块审计未清零：live_allocs=${run.auditLiveAllocs}\n${run.stderr.slice(0, 400)}`;
        }
        const c99Res = parseC99StructuredAllFnsStdout(run.stdout);
        for (const fnName of targetFns) {
          const j = jrtRes.get(fnName);
          const c = c99Res.get(fnName);
          if (j === undefined || c === undefined) {
            return `函数 ${fnName} 缺少结果（${targetPtrBytes * 8} 位）：jrt=${j !== undefined} c99=${c !== undefined}`;
          }
          if (j.status === "unrunnable" || j.status === "timeout") {
            return `jrt ${fnName} 不可比对状态：${j.status} (${j.value})`;
          }
          const normC = c.status === "ok" ? normalizeErrText(c.value) : c.value;
          const normJ = j.status === "ok" ? normalizeErrText(j.value) : j.value;
          if (j.status !== c.status || normJ !== normC) {
            return `首个分叉 ${fnName}（${targetPtrBytes * 8} 位）：jrt=(${j.status} ${j.value}) vs c99=(${c.status} ${c.value})`;
          }
        }
        return null;
      } finally {
        rmTempSafe(dirname(build.binaryPath));
      }
    };

    const sanitizers = opts.sanitize && process.platform === "linux" ? ["address", "undefined", "leak"] : [];
    const err64 = runAndCompare(8, sanitizers);
    if (err64 !== null) return { group, id, status: "fail", detail: err64, elapsedMs: Date.now() - t0 };
    if (alsoBits32Native) {
      const err32 = runAndCompare(4, []);
      if (err32 !== null) return { group, id, status: "fail", detail: err32, elapsedMs: Date.now() - t0 };
    }
    return { group, id, status: "pass", detail: `${targetFns.length} fns 1:1${alsoBits32Native ? ", 32b=native_ok" : ""}`, elapsedMs: Date.now() - t0 };
  } catch (err) {
    return {
      group,
      id,
      status: "fail",
      detail: err instanceof Error ? err.message : String(err),
      elapsedMs: Date.now() - t0,
    };
  }
}

/** 蓝图测试（.jni + .jn）双后端对拍（G1 seed_10 与 G2 library/std 共用） */
function diffBlueprintModule(
  group: string,
  id: string,
  jniPath: string,
  opts: CliOptions,
  check32Bit: { readonly mode: "native" | "codegen_only" | "off"; readonly expectE0345Only?: boolean },
): CaseResult {
  const t0 = Date.now();
  try {
    // 1. jrt 侧跑全部蓝图测试（同时加载配对 .jn 与包依赖闭包，与 jenny_cli.ts cmdRun 同口径）
    const pairedJn = jniPath.endsWith(".jni") ? jniPath.replace(/\.jni$/, ".jn") : null;
    const ownFiles = pairedJn !== null && existsSync(pairedJn) ? [jniPath, pairedJn] : [jniPath];
    const deps = dependencyInputs(jniPath, ownFiles, 8);
    const effTarget64 = deps.pkg.targetConfig ?? resolveTargetConfig(8);
    const ownInputs = [];
    for (const f of ownFiles) {
      const p = parseSource(readFileSync(f, "utf8"), f, effTarget64);
      if (p.parseErrors.length > 0) {
        return { group, id, status: "fail", detail: `jrt 解析 ${f} 失败：${p.parseErrors.join("; ")}`, elapsedMs: Date.now() - t0 };
      }
      ownInputs.push(...p.inputs);
    }
    const ld = load(
      [...ownInputs, ...deps.extra],
      2_000_000,
      deps.pkg,
      { gcPolicy: "cyclic" },
      { testEntryFiles: entryFilePathsOf(jniPath, deps.pkg) },
    );
    let jrtPass = 0;
    for (const tc of ld.tests) {
      const o = runOne(ld, tc.name, tc.fn);
      if (o.kind !== "pass") {
        return { group, id, status: "fail", detail: `jrt 测试 ${tc.name} 失败：${o.kind} ${o.detail}`, elapsedMs: Date.now() - t0 };
      }
      jrtPass += 1;
    }

    // 2. C99 64 位（开启 --sanitize 时加 ASan+UBSan+LSan）
    const prep64 = prepareCheckedCoreProgram(jniPath, { targetPtrBytes: 8 });
    if (prep64.totalErrors > 0) {
      return { group, id, status: "fail", detail: `64 位 check 失败（${prep64.totalErrors} 错误）`, elapsedMs: Date.now() - t0 };
    }
    const sanitizers = opts.sanitize && process.platform === "linux" ? ["address", "undefined", "leak"] : [];
    const c99Res = runC99BlueprintTests(
      { files: prep64.coreFiles, blueprintFiles: prep64.blueprintFiles, entryBlueprintFiles: prep64.entryBlueprintFiles, entryFile: jniPath, targetPtrBytes: 8 },
      { auditAlloc: true },
      { cacheDir: opts.cacheDir, sanitize: sanitizers },
      { auditAlloc: true },
    );
    const sanErr = checkSanitizerOutput(c99Res.run.stderr);
    if (sanErr !== null) {
      return { group, id, status: "fail", detail: `触发 ${sanErr}：\n${c99Res.run.stderr.slice(0, 600)}`, elapsedMs: Date.now() - t0 };
    }
    if (c99Res.failed > 0 || c99Res.passed === 0) {
      const firstFail = c99Res.cases.find((c) => !c.passed);
      return { group, id, status: "fail", detail: `C99 64 位蓝图测试失败（${c99Res.passed}/${c99Res.total}）：${firstFail?.name ?? ""} ${firstFail?.detail ?? c99Res.run.stderr}`, elapsedMs: Date.now() - t0 };
    }
    if (c99Res.passed !== jrtPass) {
      return { group, id, status: "fail", detail: `蓝图测试数不符：jrt=${jrtPass} vs c99=${c99Res.passed}`, elapsedMs: Date.now() - t0 };
    }
    if (c99Res.run.auditLiveAllocs !== 0) {
      return { group, id, status: "fail", detail: `C99 64 位活块审计未清零：live_allocs=${c99Res.run.auditLiveAllocs}`, elapsedMs: Date.now() - t0 };
    }

    // 3. 32 位校验（严格 fail-closed，绝不静默 continue）
    let b32Note = "";
    if (check32Bit.mode !== "off") {
      const prep32 = prepareCheckedCoreProgram(jniPath, { targetPtrBytes: 4 });
      if (check32Bit.expectE0345Only === true) {
        const codes = [...new Set(prep32.checks.flatMap((c) => [
          ...c.current.segs.flatMap((s) => s.diagnostics.filter((d) => !d.code?.startsWith("W")).map((d) => d.code ?? "PARSE")),
          ...c.paired.filter((p) => !p.diag.code?.startsWith("W")).map((p) => p.diag.code ?? "PARSE"),
        ]))];
        if (prep32.totalErrors === 0 || !codes.every((c) => c === "E0345_TYPE_MISMATCH")) {
          return { group, id, status: "fail", detail: `预期 64-only 基准在 32 位仅报 E0345，实得 errors=${prep32.totalErrors} codes=[${codes.join(",")}]`, elapsedMs: Date.now() - t0 };
        }
        b32Note = ", 32b=64only(E0345)";
      } else {
        if (prep32.totalErrors > 0) {
          return { group, id, status: "fail", detail: `32 位前端 check 失败关闭（prep32.totalErrors=${prep32.totalErrors}）`, elapsedMs: Date.now() - t0 };
        }
        if (check32Bit.mode === "native") {
          const r32 = runC99BlueprintTests(
            { files: prep32.coreFiles, blueprintFiles: prep32.blueprintFiles, entryBlueprintFiles: prep32.entryBlueprintFiles, entryFile: jniPath, targetPtrBytes: 4 },
            { auditAlloc: true },
            { cacheDir: opts.cacheDir },
            { auditAlloc: true },
          );
          if (r32.failed > 0 || r32.passed !== jrtPass || r32.run.auditLiveAllocs !== 0) {
            return { group, id, status: "fail", detail: `C99 32 位原生运行失败（pass=${r32.passed}/${jrtPass} fail=${r32.failed} live=${r32.run.auditLiveAllocs}）`, elapsedMs: Date.now() - t0 };
          }
          b32Note = ", 32b=native_ok";
        } else {
          // aarch64 Q1=A：强制 32 位前端 + 32 位 C99 布局与代码生成校验
          const cg32 = generateC99Program(
            { files: prep32.coreFiles, blueprintFiles: prep32.blueprintFiles, entryBlueprintFiles: prep32.entryBlueprintFiles, entryFile: jniPath, targetPtrBytes: 4 },
            { auditAlloc: true, entryMode: { kind: "tests" } },
          );
          if (cg32.targetPtrBytes !== 4 || cg32.units.length === 0) {
            return { group, id, status: "fail", detail: `32 位 C99 代码生成异常`, elapsedMs: Date.now() - t0 };
          }
          b32Note = ", 32b=codegen32_ok";
        }
      }
    }

    return {
      group,
      id,
      status: "pass",
      detail: `tests=${c99Res.passed}/${jrtPass} live=0${b32Note}`,
      elapsedMs: Date.now() - t0,
    };
  } catch (err) {
    return { group, id, status: "fail", detail: err instanceof Error ? err.message : String(err), elapsedMs: Date.now() - t0 };
  }
}

/** G1：benchmarks/seed_10 全部 10 项（任务收集） */
function collectGroupG1Tasks(opts: CliOptions, has32: boolean): DiffTask[] {
  const seedRoot = join(REPO_ROOT, "benchmarks", "seed_10");
  const dirs = readdirSync(seedRoot).filter((d) => /^B\d\d_/.test(d)).sort();
  const out: DiffTask[] = [];
  for (const d of dirs) {
    const id = `G1:${d}`;
    if (opts.filter !== null && !id.includes(opts.filter)) continue;
    const jni = readdirSync(join(seedRoot, d)).find((f) => f.endsWith(".jni"));
    if (jni === undefined) {
      out.push({ kind: "immediate", result: { group: "G1", id, status: "fail", detail: "缺少 .jni 文件", elapsedMs: 0 } });
      continue;
    }
    const mode = has32 ? "native" : "codegen_only";
    out.push({
      kind: "blueprint",
      group: "G1",
      id,
      jniPath: join(seedRoot, d, jni),
      check32Bit: { mode, expectE0345Only: SEED10_64BIT_ONLY_E0345.has(d) },
    });
  }
  return out;
}

/** G2：library/std 纯安全模块（std.math / std.math.int / std.mem / std.cmp，任务收集） */
function collectGroupG2Tasks(opts: CliOptions, has32: boolean): DiffTask[] {
  const stdMods = [
    { id: "G2:std.math", rel: "library/std/math/mod.jni" },
    { id: "G2:std.math.int", rel: "library/std/math/int.jni" },
    { id: "G2:std.mem", rel: "library/std/mem/mod.jni" },
    { id: "G2:std.cmp", rel: "library/std/cmp/mod.jni" },
  ];
  const out: DiffTask[] = [];
  for (const m of stdMods) {
    if (opts.filter !== null && !m.id.includes(opts.filter)) continue;
    out.push({
      kind: "blueprint",
      group: "G2",
      id: m.id,
      jniPath: join(REPO_ROOT, m.rel),
      check32Bit: { mode: has32 ? "native" : "codegen_only" },
    });
  }
  return out;
}

/** G3：35_k0_axiom_examples.md 同步公理正例（含 HARNESS）与 A13-R 8 条域退出故障注入场景（任务收集） */
function collectGroupG3Tasks(opts: CliOptions, tmpRoot: string, has32: boolean): DiffTask[] {
  const out: DiffTask[] = [];
  const docPath = join(REPO_ROOT, "docs/design/specs/tests/35_k0_axiom_examples.md");
  const text = readFileSync(docPath, "utf8");
  const lines = text.split(/\r?\n/);

  const k0Harnesses: Record<string, { readonly src: string; readonly fns: readonly string[] }> = {
    "A9-P1": {
      src: `
fn __rt_a9_released() -> i64 {
  val owner: handle(own) Session = new handle Session { user_id: 7 }
  val w: handle Session = owner.weak()
  val r: i64 = read_id(w) catch e { return -1 }
  val m: borrow(mut) Session = owner.get_mut() catch e { return -2 }
  return r
}
fn __rt_a9_held() -> i64 {
  val owner: handle(own) Session = new handle Session { user_id: 7 }
  val w: handle Session = owner.weak()
  val g: borrow Session = w.get() catch e { return -1 }
  val m: borrow(mut) Session = owner.get_mut() catch e {
    match e {
      HandleError.Borrowed -> { return 2 }
      HandleError.Invalid -> { return 3 }
    }
  }
  return g.user_id
}
`,
      fns: ["__rt_a9_released", "__rt_a9_held"],
    },
    "A10-P1": {
      src: `
fn __rt_a10_flag_true() -> i64 {
  val owner: handle(own) Session = new handle Session { user_id: 7, quota: 9 }
  val w: handle Session = owner.weak()
  val r: i64 = all_exits(w, true) catch e { return -1 }
  val m: borrow(mut) Session = owner.get_mut() catch e { return -2 }
  return r
}
fn __rt_a10_flag_false() -> i64 {
  val owner: handle(own) Session = new handle Session { user_id: 7, quota: 9 }
  val w: handle Session = owner.weak()
  val r: i64 = all_exits(w, false) catch e { return -1 }
  val m: borrow(mut) Session = owner.get_mut() catch e { return -2 }
  return r
}
fn __rt_a10_state(o: handle(own) Session) -> i64 {
  val g: borrow Session = o.get() catch e { return 1 }
  return 0
}
fn __rt_a10_catch() -> i64 {
  val owner: handle(own) Session = new handle Session { user_id: 5, quota: 6 }
  val w: handle Session = owner.weak()
  val m: borrow(mut) Session = owner.get_mut() catch e { return -2 }
  val r: i64 = all_exits(w, true) catch e { return -1 }
  val held: i64 = __rt_a10_state(owner)
  drop m
  val free: i64 = __rt_a10_state(owner)
  return r * 100 + held * 10 + free
}
`,
      fns: ["__rt_a10_flag_true", "__rt_a10_flag_false", "__rt_a10_catch"],
    },
    "A11-P1": {
      src: `
fn __rt_a11_p1_live() -> i64 {
  var a: BumpArena = BumpArena.new(256)
  val tail: arena Node = new arena(a) Node { kind: 42, next: null }
  val head: arena Node = new arena(a) Node { kind: 7, next: tail }
  val solo: arena Node = new arena(a) Node { kind: 7, next: null }
  val r1: i64 = title_of(head) catch e { return -1 }
  val r2: i64 = title_of(solo) catch e { return -2 }
  return r1 * 10 + r2
}
fn __rt_a11_p1_stale() -> i64 {
  var a: BumpArena = BumpArena.new(256)
  val n: arena Node = new arena(a) Node { kind: 9, next: null }
  drop a
  val r: i64 = title_of(n) catch e {
    match e {
      ArenaError.Invalid -> { return 1 }
      ArenaError.Borrowed -> { return 2 }
    }
  }
  return r
}
`,
      fns: ["__rt_a11_p1_live", "__rt_a11_p1_stale"],
    },
    "A11-N2": {
      src: `
fn __rt_a11_invalid() -> i64 {
  val r: i64 = stale() catch e {
    match e {
      HandleError.Invalid -> { return 1 }
      HandleError.Borrowed -> { return 2 }
    }
  }
  return r
}
`,
      fns: ["__rt_a11_invalid"],
    },
    "A15-P1": {
      src: `
fn __rt_a15_in_range() -> i64 {
  var v: Vec<Session> = Vec.new()
  v.push(Session { user_id: 3 })
  coherence(v, 0)
  v.clear()
  return 1
}
`,
      fns: ["__rt_a15_in_range"],
    },
    "A16-P1": {
      src: `
fn __rt_a16_p1() -> i64 {
  return build_and_drop_dom()
}
`,
      fns: ["__rt_a16_p1"],
    },
  };

  for (let i = 0; i < lines.length; i += 1) {
    const m = /^```jenny k0 (\S+)(.*)$/.exec(lines[i] ?? "");
    if (m === null) continue;
    const exId = m[1]!;
    const attrs = new Map<string, string>();
    for (const kv of (m[2] ?? "").trim().split(/\s+/)) {
      const eq = kv.indexOf("=");
      if (eq > 0) attrs.set(kv.slice(0, eq), kv.slice(eq + 1));
    }
    const body: string[] = [];
    let j = i + 1;
    for (; j < lines.length && !(lines[j] ?? "").startsWith("```"); j += 1) body.push(lines[j]!);
    i = j;

    if (attrs.get("mode") !== "run") continue;
    const rawExpect = attrs.get("expect") ?? "-";
    const expectItems = rawExpect === "-" ? [] : rawExpect.split(",");
    const hasDiagExpect = expectItems.some((c) => /^[EW]\d{4}$/.test(c));
    if (hasDiagExpect) continue; // 静态反例不参与运行差分

    const rtKey = attrs.get("rt") ?? null;
    if (rtKey === "A16-N1") continue; // 需要 jrt 注入 gcRcMax=8 人工溢出测试（已在 E48 C 单测覆盖）

    const caseId = `G3:${exId}`;
    if (opts.filter !== null && !caseId.includes(opts.filter)) continue;

    const code = body.join("\n") + "\n";
    const h = rtKey !== null ? k0Harnesses[rtKey] : undefined;
    const fullSrc = h !== undefined ? `${code}\n${h.src}\n` : code;
    const fPath = join(tmpRoot, `g3_${exId.replace(/[^A-Za-z0-9_]/g, "_")}.jn`);
    writeFileSync(fPath, fullSrc, "utf8");

    if (h !== undefined) {
      out.push({ kind: "single_file", group: "G3", id: caseId, filePath: fPath, fnFilter: h.fns });
    } else {
      out.push({ kind: "g3_unharnessed", id: caseId, exId, fullSrc, fPath, tmpRoot });
    }
  }

  // A13-R 8 条域退出故障注入场景（双后端同构验证：正常拆域 / drop 钩子故障续做 / 多字段故障隔离 / 强环拆边 / 句柄延迟析构 / strict-handles / rc_only 析构 / 弱柄失效）
  const a13Id = "G3:A13-R_8_scenarios";
  if (opts.filter === null || a13Id.includes(opts.filter)) {
    const a13Path = join(tmpRoot, "g3_a13_r_scenarios.jn");
    writeFileSync(
      a13Path,
      [
        "struct Leaf { pub v: i64 }",
        "struct CycleNode { pub v: i64, pub next: gc? CycleNode }",
        "struct GcWrap { pub g: gc Leaf }",
        "struct Boom { pub flag: bool }",
        "impl Boom {",
        "  fn drop(own self) -> void {",
        "    if self.flag {",
        "      val z: i64 = 0",
        "      val _q: i64 = 1 / z",
        "    }",
        "  }",
        "}",
        "struct PairBoom { pub a: Boom, pub b: Boom }",
        "// R1: 正常域退出（句柄 + GC 混合，零残余）",
        "fn a13_r1_clean_teardown() -> i64 {",
        "  val h: handle(own) Leaf = new handle Leaf { v: 11 }",
        "  val g: gc Leaf = new gc Leaf { v: 22 }",
        "  val b: borrow Leaf = h.get() catch { return -1 }",
        "  return b.v + g.v",
        "}",
        "// R2: 局部析构钩子触发除零故障（故障传播，域退出清理零泄漏）",
        "fn a13_r2_drop_hook_panic() -> i64 {",
        "  val _b: Boom = Boom { flag: true }",
        "  return 1",
        "}",
        "// R3: 强环对象在域退出前通过回退清扫或域退出全清（零泄漏）",
        "fn a13_r3_cycle_teardown() -> i64 {",
        "  val a: gc CycleNode = new gc CycleNode { v: 1, next: null }",
        "  val b: gc CycleNode = new gc CycleNode { v: 2, next: a }",
        "  a.next = b",
        "  return a.v + b.v",
        "}",
        "// R4: 主柄释放后弱柄失效返回 HandleError.Invalid",
        "fn a13_r4_handle_stale() -> i64 {",
        "  var w: handle Leaf = null",
        "  if true {",
        "    val o: handle(own) Leaf = new handle Leaf { v: 9 }",
        "    w = o.weak()",
        "  }",
        "  val _b: borrow Leaf = w.get() catch e {",
        "    match e { HandleError.Invalid -> { return 41 } HandleError.Borrowed -> { return 42 } }",
        "  }",
        "  return 0",
        "}",
        "// R5: 句柄持有 GC 对象跨表析构顺序",
        "fn a13_r5_handle_holding_gc() -> i64 {",
        "  val g: gc Leaf = new gc Leaf { v: 55 }",
        "  val h: handle(own) GcWrap = new handle GcWrap { g: g }",
        "  val b: borrow GcWrap = h.get() catch { return -1 }",
        "  return b.g.v",
        "}",
        "// R6: GC 对象析构钩子触发故障拆栈",
        "fn a13_r6_gc_drop_panic() -> i64 {",
        "  val _g: gc Boom = new gc Boom { flag: true }",
        "  return 6",
        "}",
        "// R7: 多字段逆序析构中首字段触发故障（故障隔离与零泄漏）",
        "fn a13_r7_pair_boom_panic() -> i64 {",
        "  val _p: PairBoom = PairBoom { a: Boom { flag: false }, b: Boom { flag: true } }",
        "  return 7",
        "}",
        "// R8: BumpArena 与 GC 混用退出零泄漏",
        "fn a13_r8_arena_and_gc_teardown() -> i64 {",
        "  val a: BumpArena = BumpArena.new(128)",
        "  val p: arena Leaf = new arena(a) Leaf { v: 80 }",
        "  val g: gc Leaf = new gc Leaf { v: 8 }",
        "  val v: Leaf = p.get() catch { return -1 }",
        "  return v.v + g.v",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    out.push({
      kind: "single_file",
      group: "G3",
      id: a13Id,
      filePath: a13Path,
      fnFilter: [
        "a13_r1_clean_teardown",
        "a13_r2_drop_hook_panic",
        "a13_r3_cycle_teardown",
        "a13_r4_handle_stale",
        "a13_r5_handle_holding_gc",
        "a13_r6_gc_drop_panic",
        "a13_r7_pair_boom_panic",
        "a13_r8_arena_and_gc_teardown",
      ],
      alsoBits32Native: has32,
    });
  }

  return out;
}

/** G4：黄金事件流 01..04（四策略全覆盖 + 透明过滤计数）与 B3 K7 形式化向量核验（任务收集） */
function collectGroupG4Tasks(opts: CliOptions, tmpRoot: string): DiffTask[] {
  const tasks: DiffTask[] = [];
  const goldenDir = join(COMPILER_DIR, "tests", "golden_events", "gc");
  const fixtures = [
    { id: "01", file: "01_lifecycle_shadow_weak.jn", entryFn: "lifecycle_weak", expectVal: "21" },
    { id: "02", file: "02_composite_drop_hook.jn", entryFn: "composite_drop", expectVal: "16" },
    { id: "03", file: "03_guard_ka_kb.jn", entryFn: "guard_flow", expectVal: "31" },
    { id: "04", file: "04_fallback_sweep_cycle.jn", entryFn: "sweep_cycle_flow", expectVal: "64" },
  ] as const;

  for (const fx of fixtures) {
    const fxPath = join(goldenDir, fx.file);
    const srcText = readFileSync(fxPath, "utf8");
    // 静态核对 test 块确以 assert(<entryFn>() == <expectVal>) 调用该入口（设计卡 §3.3 #2）
    if (!srcText.includes(`assert(${fx.entryFn}() == ${fx.expectVal})`)) {
      tasks.push({
        kind: "immediate",
        result: {
          group: "G4",
          id: `G4:${fx.id}_entry_check`,
          status: "fail",
          detail: `夹具 ${fx.file} 缺少预期入口断言 assert(${fx.entryFn}() == ${fx.expectVal})`,
          elapsedMs: 0,
        },
      });
      continue;
    }

    const subs: readonly { readonly id: string; readonly subKind: "cyclic" | "rc_only_debug" | "rc_only_release" | "forbid_reject" }[] = [
      { id: `G4:${fx.id}_cyclic_stress`, subKind: "cyclic" },
      { id: `G4:${fx.id}_rc_only_debug`, subKind: "rc_only_debug" },
      { id: `G4:${fx.id}_rc_only_release`, subKind: "rc_only_release" },
      { id: `G4:${fx.id}_forbid_reject`, subKind: "forbid_reject" },
    ];
    for (const sub of subs) {
      if (opts.filter === null || sub.id.includes(opts.filter)) {
        tasks.push({ kind: "g4_sub", id: sub.id, subKind: sub.subKind, fx, tmpRoot });
      }
    }
  }

  const forbidCleanId = "G4:forbid_pure_sync_zero_gc";
  if (opts.filter === null || forbidCleanId.includes(opts.filter)) {
    tasks.push({ kind: "g4_sub", id: forbidCleanId, subKind: "forbid_clean", tmpRoot });
  }
  const k7Id = "G4:B3_k7_formal_vectors";
  if (opts.filter === null || k7Id.includes(opts.filter)) {
    tasks.push({ kind: "g4_sub", id: k7Id, subKind: "k7", tmpRoot });
  }
  return tasks;
}

function executeG4SubTask(task: Extract<DiffTask, { kind: "g4_sub" }>, opts: CliOptions): DiffTaskOut {
  const goldenDir = join(COMPILER_DIR, "tests", "golden_events", "gc");
  const runCliSub = (args: readonly string[]): { readonly code: number; readonly stdout: string; readonly stderr: string } => {
    const r = spawnSync(process.execPath, [join(COMPILER_DIR, "src", "jenny.ts"), ...args], {
      cwd: COMPILER_DIR,
      env: getCompileCacheEnv(),
      encoding: "utf8",
      timeout: 60_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    return { code: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  };

  const t0 = Date.now();
  if (task.subKind === "k7") {
    try {
      const vecPath = join(REPO_ROOT, "formal", "vectors", "gc_teardown_k7_vectors.json");
      const raw = JSON.parse(readFileSync(vecPath, "utf8")) as {
        schemaVersion: number;
        smallWorld: { policies: string[] };
        vectors: { id: string; policy: string; a13r: string[]; steps: unknown[] }[];
      };
      const policiesSeen = new Set(raw.vectors.map((v) => v.policy));
      const a13rSeen = new Set(raw.vectors.flatMap((v) => v.a13r));
      const missingPol = ["cyclic", "rc_only_debug", "rc_only_release"].filter((p) => !policiesSeen.has(p));
      if (raw.schemaVersion !== 1 || raw.vectors.length === 0 || missingPol.length > 0) {
        return { result: { group: "G4", id: task.id, status: "fail", detail: `K7 向量校验失败：count=${raw.vectors.length} missingPolicies=[${missingPol.join(",")}]`, elapsedMs: Date.now() - t0 } };
      }
      return {
        result: {
          group: "G4",
          id: task.id,
          status: "pass",
          detail: `vectors=${raw.vectors.length} policies=[${[...policiesSeen].join(",")}] a13r_tags=${a13rSeen.size}`,
          elapsedMs: Date.now() - t0,
        },
      };
    } catch (err) {
      return { result: { group: "G4", id: task.id, status: "fail", detail: err instanceof Error ? err.message : String(err), elapsedMs: Date.now() - t0 } };
    }
  }

  if (task.subKind === "forbid_clean") {
    const fPath = join(task.tmpRoot, "g4_forbid_clean.jn");
    writeFileSync(fPath, `fn pure_sync() -> i64 {\n  val s: String = String.from_str("hello")\n  return s.len() + 37\n}\n`, "utf8");
    const jOut = join(task.tmpRoot, "g4_forbid_clean_jrt.ndjson");
    const cOut = join(task.tmpRoot, "g4_forbid_clean_c99.ndjson");
    const rJ = runCliSub(["run", fPath, "--backend=js", "--fn", "pure_sync", "--gc-policy=forbid", `--golden-events=${jOut}`]);
    const rC = runCliSub(["run", fPath, "--backend=c99", "--fn", "pure_sync", "--gc-policy=forbid", `--cache-dir=${opts.cacheDir}`, `--golden-events=${cOut}`]);
    if (rJ.code !== 0 || rC.code !== 0 || rC.stdout.trim() !== "42") {
      return { result: { group: "G4", id: task.id, status: "fail", detail: `forbid 纯同步夹具运行失败：jrt=${rJ.code} c99=${rC.code} out=${rC.stdout.trim()}`, elapsedMs: Date.now() - t0 } };
    }
    const cStream = parseNdjsonStream(readFileSync(cOut, "utf8"), "forbid_clean:c99");
    const gcEvs = cStream.events.filter((e) => e.kind.startsWith("gc_"));
    if (gcEvs.length !== 0) {
      return { result: { group: "G4", id: task.id, status: "fail", detail: `forbid 纯同步夹具不应产生 gc_* 事件，实得 ${gcEvs.length}`, elapsedMs: Date.now() - t0 } };
    }
    return { result: { group: "G4", id: task.id, status: "pass", detail: "val=42, gc_* events=0", elapsedMs: Date.now() - t0 } };
  }

  const fx = task.fx!;
  const fxPath = join(goldenDir, fx.file);
  if (task.subKind === "cyclic") {
    const jOut = join(task.tmpRoot, `g4_${fx.id}_cyc_jrt.ndjson`);
    const cOut = join(task.tmpRoot, `g4_${fx.id}_cyc_c99.ndjson`);
    const rJ = runCliSub(["run", fxPath, "--backend=js", "--fn", fx.entryFn, "--gc-policy=cyclic", "--gc-audit=stress", `--golden-events=${jOut}`]);
    const rC = runCliSub([
      "run",
      fxPath,
      "--backend=c99",
      "--fn",
      fx.entryFn,
      "--gc-policy=cyclic",
      "--gc-audit=stress",
      "--rt-audit=alloc",
      `--cache-dir=${opts.cacheDir}`,
      `--golden-events=${cOut}`,
    ]);
    if (rJ.code !== 0 || rC.code !== 0) {
      return {
        result: {
          group: "G4",
          id: task.id,
          status: "fail",
          detail: `cyclic 运行失败：jrt(rc=${rJ.code})=${rJ.stderr.slice(0, 200)} | c99(rc=${rC.code})=${rC.stderr.slice(0, 200)}`,
          elapsedMs: Date.now() - t0,
        },
      };
    }
    if (rC.stdout.trim() !== fx.expectVal) {
      return {
        result: {
          group: "G4",
          id: task.id,
          status: "fail",
          detail: `返回值不符：C99 输出 "${rC.stdout.trim()}"，期望 "${fx.expectVal}"`,
          elapsedMs: Date.now() - t0,
        },
      };
    }
    const cmp = compareGoldenStreams(fx.id, fx.entryFn, "cyclic", readFileSync(jOut, "utf8"), readFileSync(cOut, "utf8"));
    return {
      g4FilterKey: `${fx.id}_cyclic`,
      g4FilterVal: {
        jrtTotalEvents: cmp.jrtTotalEvents,
        c99TotalEvents: cmp.c99TotalEvents,
        filterCounts: cmp.filterCounts,
      },
      result: {
        group: "G4",
        id: task.id,
        status: cmp.ok ? "pass" : "fail",
        detail: cmp.ok
          ? `jrt=${cmp.jrtTotalEvents} c99=${cmp.c99TotalEvents} unaligned_audit=(${cmp.filterCounts.jrt.gc_safepoint_audit_unaligned},${cmp.filterCounts.c99.gc_safepoint_audit_unaligned}) shadow_idem=(${cmp.filterCounts.jrt.gc_shadow_filtered_idempotent_null},${cmp.filterCounts.c99.gc_shadow_filtered_idempotent_null}) comp_tmp=(${cmp.filterCounts.jrt.gc_comp_root_stack_temp},${cmp.filterCounts.c99.gc_comp_root_stack_temp})`
          : cmp.detail,
        elapsedMs: Date.now() - t0,
        extra: { filterCounts: cmp.filterCounts },
      },
    };
  }

  if (task.subKind === "rc_only_debug") {
    const jOut = join(task.tmpRoot, `g4_${fx.id}_rc_jrt.ndjson`);
    const cOut = join(task.tmpRoot, `g4_${fx.id}_rc_c99.ndjson`);
    const rJ = runCliSub(["run", fxPath, "--backend=js", "--fn", fx.entryFn, "--gc-policy=rc_only", `--golden-events=${jOut}`]);
    const rC = runCliSub([
      "run",
      fxPath,
      "--backend=c99",
      "--fn",
      fx.entryFn,
      "--gc-policy=rc_only",
      `--cache-dir=${opts.cacheDir}`,
      `--golden-events=${cOut}`,
    ]);
    const jText = `${rJ.stdout}\n${rJ.stderr}`;
    const cText = `${rC.stdout}\n${rC.stderr}`;
    const expectFail04 = fx.id === "04";
    if ((rJ.code !== 0) !== expectFail04 || (rC.code !== 0) !== expectFail04) {
      return {
        result: {
          group: "G4",
          id: task.id,
          status: "fail",
          detail: `rc_only Debug 退出码不符：jrt=${rJ.code} c99=${rC.code} expectFail=${expectFail04}`,
          elapsedMs: Date.now() - t0,
        },
      };
    }
    if (
      expectFail04 &&
      (!((jText.includes("assert 失败") || jText.includes("CONTRACT_VIOLATION")) && jText.includes(":41:3")) ||
        !(cText.includes("CONTRACT_VIOLATION") && cText.includes(":41:3")))
    ) {
      return {
        result: {
          group: "G4",
          id: task.id,
          status: "fail",
          detail: `04 rc_only 期望双侧均在 41:3 报断言违例：jrt=${jText.slice(0, 120)} | c99=${cText.slice(0, 120)}`,
          elapsedMs: Date.now() - t0,
        },
      };
    }
    const cmp = compareGoldenStreams(fx.id, fx.entryFn, "rc_only", readFileSync(jOut, "utf8"), readFileSync(cOut, "utf8"));
    return {
      g4FilterKey: `${fx.id}_rc_only_debug`,
      g4FilterVal: {
        jrtTotalEvents: cmp.jrtTotalEvents,
        c99TotalEvents: cmp.c99TotalEvents,
        filterCounts: cmp.filterCounts,
      },
      result: {
        group: "G4",
        id: task.id,
        status: cmp.ok ? "pass" : "fail",
        detail: cmp.ok ? `jrt=${cmp.jrtTotalEvents} c99=${cmp.c99TotalEvents} (4 pruned kinds = 0)` : cmp.detail,
        elapsedMs: Date.now() - t0,
        extra: { filterCounts: cmp.filterCounts },
      },
    };
  }

  if (task.subKind === "rc_only_release") {
    const rC = runCliSub([
      "run",
      fxPath,
      "--backend=c99",
      "--fn",
      fx.entryFn,
      "--gc-policy=rc_only",
      "--release",
      `--cache-dir=${opts.cacheDir}`,
    ]);
    const expectFail04 = fx.id === "04";
    if ((rC.code !== 0) !== expectFail04) {
      return { result: { group: "G4", id: task.id, status: "fail", detail: `rc_only Release 退出码不符：rc=${rC.code} expectFail=${expectFail04}`, elapsedMs: Date.now() - t0 } };
    }
    if (!expectFail04 && rC.stdout.trim() !== fx.expectVal) {
      return { result: { group: "G4", id: task.id, status: "fail", detail: `rc_only Release 返回值不符：${rC.stdout.trim()} vs ${fx.expectVal}`, elapsedMs: Date.now() - t0 } };
    }
    return { result: { group: "G4", id: task.id, status: "pass", detail: expectFail04 ? "CONTRACT_VIOLATION (A10 cycle)" : `val=${fx.expectVal}`, elapsedMs: Date.now() - t0 } };
  }

  // forbid_reject
  const rJ = runCliSub(["run", fxPath, "--backend=js", "--fn", fx.entryFn, "--gc-policy=forbid"]);
  const rC = runCliSub(["run", fxPath, "--backend=c99", "--fn", fx.entryFn, "--gc-policy=forbid", `--cache-dir=${opts.cacheDir}`]);
  const jHas = `${rJ.stdout}\n${rJ.stderr}`.includes("E0520_GC_FORBIDDEN_BY_POLICY");
  const cHas = `${rC.stdout}\n${rC.stderr}`.includes("E0520_GC_FORBIDDEN_BY_POLICY");
  if (rJ.code === 0 || rC.code === 0 || !jHas || !cHas) {
    return { result: { group: "G4", id: task.id, status: "fail", detail: `forbid 应双侧编译拒检 E0520：jrt=(rc=${rJ.code},E0520=${jHas}) c99=(rc=${rC.code},E0520=${cHas})`, elapsedMs: Date.now() - t0 } };
  }
  return { result: { group: "G4", id: task.id, status: "pass", detail: "both rejected E0520_GC_FORBIDDEN_BY_POLICY", elapsedMs: Date.now() - t0 } };
}

/** G5：五存储域 + P-40 32 位哈希逐位一致 + spec_corpus（默认精选 / --full 全量，任务收集） */
function collectGroupG5Tasks(opts: CliOptions, tmpRoot: string, has32: boolean): DiffTask[] {
  const tasks: DiffTask[] = [];

  // 1. 五存储域 + P-40 32 位哈希逐位一致（覆盖标量/String/str/struct/enum/tuple/数组/切片，排除 gc 地址哈希）
  const p40Id = "G5:five_domains_and_p40_hash32";
  if (opts.filter === null || p40Id.includes(opts.filter)) {
    const p40Path = join(tmpRoot, "g5_five_domains_p40.jn");
    writeFileSync(
      p40Path,
      [
        "struct Pt { pub x: i64, pub y: u32, pub tag: String }",
        "struct ArenaPt { pub x: i64, pub y: u32 }",
        "enum Tok { Num(i32), Text(String), End }",
        "fn domain_stack() -> i64 {",
        "  val s: mut []i64 = new stack [4]i64 { fill: 3 }",
        "  s[1] = 10",
        "  return s[0] + s[1] + s[2] + s[3]",
        "}",
        "fn domain_heap() -> i64 {",
        "  val h: heap Pt = new heap Pt { x: 7, y: 8, tag: String.from_str(\"hp\") }",
        "  return h.x + h.y.as<i64>() + h.tag.len()",
        "}",
        "fn domain_arena() -> i64 {",
        "  val a: BumpArena = BumpArena.new(256)",
        "  val p: arena ArenaPt = new arena(a) ArenaPt { x: 10, y: 20 }",
        "  val v: ArenaPt = p.get() catch { return -1 }",
        "  return v.x + v.y.as<i64>()",
        "}",
        "fn domain_handle() -> i64 {",
        "  val o: handle(own) Pt = new handle Pt { x: 30, y: 40, tag: String.from_str(\"hd\") }",
        "  val w: handle Pt = o.weak()",
        "  val b: borrow Pt = w.get() catch { return -1 }",
        "  return b.x + b.y.as<i64>() + b.tag.len()",
        "}",
        "fn domain_gc() -> i64 {",
        "  val g: gc Pt = new gc Pt { x: 50, y: 60, tag: String.from_str(\"gc\") }",
        "  val w: gc(weak) Pt = g.weak()",
        "  val up: gc? Pt = w.upgrade()",
        "  if up != null { return up.x + up.y.as<i64>() + up.tag.len() }",
        "  return -1",
        "}",
        "fn p40_hash_scalars() -> (u32, u32, u32, u32, u32, u32) {",
        "  val a: i64 = -123456789",
        "  val b: u64 = 9876543210",
        "  val c: bool = true",
        "  val d: char = 'Z'",
        "  val e: String = String.from_str(\"jenny-p40-hash\")",
        "  val f: str = e.as_str()",
        "  return (a.hash(), b.hash(), c.hash(), d.hash(), e.hash(), f.hash())",
        "}",
        "fn p40_hash_composites() -> (u32, u32, u32, u32, u32) {",
        "  val pt: Pt = Pt { x: 42, y: 99, tag: String.from_str(\"ok\") }",
        "  val t1: Tok = Tok.Num(-7)",
        "  val t2: Tok = Tok.Text(String.from_str(\"tok\"))",
        "  val arr: [3]i64 = [3]i64 { 1, 2, 3 }",
        "  val tup: (i64, bool, String) = (17, false, String.from_str(\"t\"))",
        "  return (pt.hash(), t1.hash(), t2.hash(), arr.hash(), tup.hash())",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    tasks.push({ kind: "single_file", group: "G5", id: p40Id, filePath: p40Path, alsoBits32Native: has32 });
  }

  // 1b. P-42 v1.1 硬件内建真化 + 4 组 76 原语全矩阵对拍（含 -ffp-contract 对照探针与 i8/i16 负数右移）
  const p42Id = "G5:p42_hw_intrinsics_and_scalar_arith";
  if (opts.filter === null || p42Id.includes(opts.filter)) {
    const p42Path = join(tmpRoot, "g5_p42_hw_intrinsics.jn");
    writeFileSync(
      p42Path,
      [
        "fn p42_bitops_zero_all1() -> (isize, isize, isize, isize, u64, u8) {",
        "  val z8: u8 = 0",
        "  val f8: u8 = 255",
        "  val z64: u64 = 0",
        "  val f64u: u64 = 0xFFFFFFFFFFFFFFFF",
        "  val c1: isize = z8.leading_zeros() + z8.trailing_zeros() + z8.count_zeros() + z8.count_ones()",
        "  val c2: isize = f8.leading_ones() + f8.trailing_ones() + f8.count_ones() + f8.count_zeros()",
        "  val c3: isize = z64.leading_zeros() + z64.trailing_zeros() + f64u.leading_ones() + f64u.trailing_ones()",
        "  val ni64: i64 = -1",
        "  val c4: isize = ni64.leading_ones() + ni64.trailing_ones() + ni64.count_ones()",
        "  val x64: u64 = 0x0123456789ABCDEF",
        "  val r64: u64 = x64.swap_bytes().reverse_bits().rotate_left(13).rotate_right(13)",
        "  val x8: u8 = 0xB1",
        "  val r8: u8 = x8.reverse_bits().rotate_left(3).rotate_right(3)",
        "  return (c1, c2, c3, c4, r64, r8)",
        "}",
        "fn p42_float_fma_and_ties_even() -> (u64, u64, u64, u64, u32, u32, u64, u64) {",
        "  val a: f64 = f64.from_bits(0x3FF0000000000001)",
        "  val b: f64 = f64.from_bits(0x3FEFFFFFFFFFFFFE)",
        "  val fma_bits: u64 = a.mul_add(b, -1.0).to_bits()",
        "  val plain_bits: u64 = ((a * b) + (-1.0)).to_bits()",
        "  val cancel_bits: u64 = f64.MAX.mul_add(2.0, -f64.MAX).to_bits()",
        "  val neg0: f64 = f64.from_bits(0x8000000000000000)",
        "  val neg0_fma: u64 = neg0.mul_add(0.0, neg0).to_bits()",
        "  val a32: f32 = f32.from_bits(0x3F800001)",
        "  val b32: f32 = f32.from_bits(0x3F7FFFFE)",
        "  val fma32_bits: u32 = a32.mul_add(b32, -1.0).to_bits()",
        "  val plain32_bits: u32 = ((a32 * b32) + (-1.0)).to_bits()",
        "  val te1: u64 = (2.5).round_ties_even().to_bits() ^ (3.5).round_ties_even().to_bits()",
        "  val te2: u64 = (-0.5).round_ties_even().to_bits() ^ (-2.5).round_ties_even().to_bits()",
        "  return (fma_bits, plain_bits, cancel_bits, neg0_fma, fma32_bits, plain32_bits, te1, te2)",
        "}",
        "fn p42_multiword_and_overflowing() -> (u64, u64, u64, bool, i8, bool, u8, bool) {",
        "  val (lo, hi): (u64, u64) = u64.MAX.widening_mul(u64.MAX)",
        "  val (s, c): (u64, bool) = u64.MAX.carrying_add(u64.MAX, true)",
        "  val z64: u64 = 0",
        "  val (d, br): (u64, bool) = z64.borrowing_sub(u64.MAX, c)",
        "  val (i8v, i8ov): (i8, bool) = i8.MIN.overflowing_abs()",
        "  val o8: u8 = 1",
        "  val (u8v, u8ov): (u8, bool) = o8.overflowing_neg()",
        "  return (lo, hi, s ^ d, br, i8v, i8ov, u8v, u8ov)",
        "}",
        "fn p42_narrow_signed_shr() -> (i8, i8, i8, i16, i16, i16, bool) {",
        "  val a8: i8 = -128",
        "  val a16: i16 = -32768",
        "  val w8: i8 = a8.wrapping_shr(1)",
        "  val c8: i8 = a8.checked_shr(1) ?? 0",
        "  val (o8, ov8): (i8, bool) = a8.overflowing_shr(9)",
        "  val w16: i16 = a16.wrapping_shr(1)",
        "  val c16: i16 = a16.checked_shr(1) ?? 0",
        "  val (o16, ov16): (i16, bool) = a16.overflowing_shr(17)",
        "  return (w8, c8, o8, w16, c16, o16, ov8 && ov16)",
        "}",
        "fn gen_wide<T: UnsignedInt>(a: T, b: T) -> (T, T) { return a.widening_mul(b) }",
        "fn gen_ovf<T: SignedInt>(x: T) -> (T, bool) { return x.overflowing_abs() }",
        "fn gen_flt<T: Float>(a: T, b: T, c: T) -> T { return a.mul_add(b, c).round_ties_even() }",
        "fn p42_typeset_generics() -> (u64, u64, i64, bool, u64) {",
        "  val (lo, hi): (u64, u64) = gen_wide<u64>(0x123456789ABCDEF0, 0xFEDCBA9876543210)",
        "  val (av, ao): (i64, bool) = gen_ovf<i64>(i64.MIN)",
        "  val fv: u64 = gen_flt<f64>(1.5, 2.0, -0.5).to_bits()",
        "  return (lo, hi, av, ao, fv)",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    tasks.push({ kind: "single_file", group: "G5", id: p42Id, filePath: p42Path, alsoBits32Native: has32 });
  }

  // P-06 v2.2 P06-1 + D251 专项全栈双后端对账：单/多行反引号免转义字面量、闭合缩进剥离、const / const fn / @spin if / match / 属性位 / 哈希与 D251 字符/字符串转义全集
  const p06Id = "G5:p06_1_backtick_raw_multiline_string";
  if (opts.filter === null || p06Id.includes(opts.filter)) {
    const p06Path = join(tmpRoot, "g5_p06_1_backtick_raw_multiline_string.jn");
    writeFileSync(
      p06Path,
      [
        "@spin if `linux` == \"linux\" {",
        "  const SPIN_TAG: i64 = 11",
        "} else {",
        "  const SPIN_TAG: i64 = 99",
        "}",
        "const C_PATH: literal = `C:\\Users\\Jenny\\\"ok\"\\``tick```",
        "const C_SQL: literal = `",
        "  SELECT id, \"name\"",
        "",
        "    ",
        "  FROM users",
        "`",
        "const fn ct_raw_match() -> i64 {",
        "  val s: literal = `a``b\\c`",
        "  return match s {",
        "    `a``b\\c` -> 100",
        "    _ -> 0",
        "  }",
        "}",
        "struct Acc {",
        "  pub v: i64,",
        "}",
        "impl Acc {",
        "  @operator(`+`)",
        "  pub fn add(self, rhs: Acc) -> Acc {",
        "    return Acc { v: self.v + rhs.v }",
        "  }",
        "}",
        "fn classify_raw(s: str) -> i64 {",
        "  return match s {",
        "    `C:\\bin` -> 1",
        "    `a``b` -> 2",
        "    `",
        "      m1",
        "      m2",
        "    ` -> 3",
        "    _ -> 0",
        "  }",
        "}",
        "pub fn p06_1_raw_and_d251_all() -> (i64, u32, u32, i64) {",
        "  val empty: literal = ``",
        "  val one_tick: literal = ````",
        "  val raw_sql: literal = `",
        "    SELECT id, \"name\"",
        "",
        "      ",
        "    FROM users",
        "  `",
        "  val head_keep: literal = `first",
        "      second",
        "    `",
        "  val zero_k: literal = `",
        "  a",
        "b",
        "`",
        "  val utf8_raw: literal = `中文\\路径\"引\"``反引号```",
        "  val utf8_std: literal = \"中文\\\\路径\\\"引\\\"`反引号`\"",
        "  val s_view: str = raw_sql",
        "  val s_own: String = raw_sql",
        "  val arr_fill: [2]String = [2]String { fill: `ok\\1` }",
        "  var score: i64 = 0",
        "  if empty == \"\" && empty.len() == 0 { score = score + 1 }",
        "  if one_tick == \"`\" && one_tick.byte_at(0) == 96 { score = score + 2 }",
        "  if C_PATH == \"C:\\\\Users\\\\Jenny\\\\\\\"ok\\\"\\\\`tick`\" { score = score + 4 }",
        "  if raw_sql == C_SQL && s_view == C_SQL && s_own == C_SQL { score = score + 8 }",
        "  if head_keep == \"first\\n  second\" { score = score + 16 }",
        "  if zero_k == \"  a\\nb\" { score = score + 32 }",
        "  if utf8_raw == utf8_std && utf8_raw.len() == utf8_std.len() { score = score + 64 }",
        "  if arr_fill[0] == \"ok\\\\1\" && arr_fill[1] == \"ok\\\\1\" { score = score + 128 }",
        "  val ct: i64 = const { ct_raw_match() }",
        "  val msum: i64 = classify_raw(\"C:\\\\bin\") + classify_raw(\"a`b\") * 10 + classify_raw(\"m1\\nm2\") * 100",
        "  val op_v: Acc = Acc { v: 20 } + Acc { v: 22 }",
        "  // D251 字符与字符串转义全集回归：\\u{10FFFF} / \\u{5A} / \\0 / '\"' / '\\'' / '\\\"' / 含 \\0 \\u{...} \\' 的字符串",
        "  val c_max: char = '\\u{10FFFF}'",
        "  val c_z: char = '\\u{5A}'",
        "  val c_nul: char = '\\0'",
        "  val c_dq: char = '\"'",
        "  val c_dq_esc: char = '\\\"'",
        "  val c_sq: char = '\\''",
        "  val s_esc: literal = \"A\\0\\u{5A}\\'B\"",
        "  var d251: i64 = 0",
        "  if c_max.as<u32>() == 0x10FFFF { d251 = d251 + 1 }",
        "  if c_z == 'Z' { d251 = d251 + 2 }",
        "  if c_nul.as<u32>() == 0 { d251 = d251 + 4 }",
        "  if c_dq == c_dq_esc && c_dq.as<u32>() == 34 { d251 = d251 + 8 }",
        "  if c_sq.as<u32>() == 39 { d251 = d251 + 16 }",
        "  if s_esc.len() == 5 && s_esc.byte_at(1) == 0 && s_esc.byte_at(2) == 90 && s_esc.byte_at(3) == 39 { d251 = d251 + 32 }",
        "  return (score + SPIN_TAG + ct + msum + op_v.v, utf8_raw.hash(), utf8_std.hash(), d251)",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    tasks.push({ kind: "single_file", group: "G5", id: p06Id, filePath: p06Path, alsoBits32Native: has32 });
  }

  // P39-1 + D394 + D395 专项全栈双端对账（InlineBuf 全方法 + SmallVec + N==0 + ZST + GC 活前缀 + D394 ensures 观察 + D395 常量泛型 impl）
  const p39Id = "G5:P39-1-InlineBuf-D394-D395";
  if (opts.filter === null || p39Id.includes(opts.filter)) {
    const p39Path = join(tmpRoot, "g5_p39_inline_buf_d394_d395.jn");
    writeFileSync(
      p39Path,
      [
        "const IB_CAP: isize = 4",
        "struct EmptyZst {}",
        "struct Lim {}",
        "impl Lim {",
        "  pub const SZ: isize = 4",
        "}",
        "struct GNode {",
        "  v: i64",
        "  next: gc? GNode",
        "}",
        "struct SmallVec<T: NonView, const N: isize> {",
        "  buf: InlineBuf<T, N>",
        "}",
        "impl<T: NonView, const N: isize> SmallVec<T, N> {",
        "  pub fn new() -> SmallVec<T, N> {",
        "    val b: InlineBuf<T, N> = InlineBuf.new()",
        "    return SmallVec { buf: own b }",
        "  }",
        "  pub fn push(mut self, own x: T) {",
        "    self.buf.push(own x)",
        "  }",
        "  pub fn len(self) -> isize {",
        "    return self.buf.len()",
        "  }",
        "  pub fn cap(self) -> isize {",
        "    return self.buf.cap()",
        "  }",
        "}",
        "struct CB<T: NonView, const N: isize> {",
        "  v: Vec<T>",
        "}",
        "impl<T: NonView> CB<T, 4> {",
        "  pub fn tag(self) -> i64 {",
        "    return 41",
        "  }",
        "}",
        "struct HostVec {",
        "  v: Vec<i64>",
        "}",
        "impl HostVec {",
        "  pub fn ms(mut self) -> mut []i64",
        "    ensures result.len() == self.v.len()",
        "  {",
        "    return self.v.as_mut_slice()",
        "  }",
        "}",
        "fn free_ms(mut v: Vec<i64>) -> mut []i64",
        "  ensures result.len() == v.len()",
        "{",
        "  return v.as_mut_slice()",
        "}",
        "fn first_half(s: mut []i64) -> mut []i64",
        "  ensures result.len() <= s.len()",
        "{",
        "  val (a, _b) = s.split_at_mut(1)",
        "  return a",
        "}",
        "fn bump_slice(s: mut []i64) {",
        "  s[0] = s[0] + 1",
        "}",
        "fn check_ib_slices(b: InlineBuf<i64, 4>) -> i64 {",
        "  val s1: []i64 = b[1..3]",
        "  val s2: []i64 = b[1..=2]",
        "  val s3: []i64 = b.as_slice()",
        "  return s1[0] + s2[1] + s3.len().as<i64>()",
        "}",
        "fn p39_inline_buf_ops() -> (i64, i64, i64, i64, InlineBuf<i64, 4>) {",
        "  var b: InlineBuf<i64, 4> = InlineBuf.new()",
        "  b.push(10)",
        "  b.push(20)",
        "  b.insert(1, 15)",
        "  b[1] = 16",
        "  b.swap(0, 2)",
        "  val r1: SlotPut<i64> = b.try_push(30)",
        "  val placed: i64 = match r1 {",
        "    SlotPut.Placed(i) -> i.as<i64>()",
        "    SlotPut.Full(_) -> -1",
        "  }",
        "  val r2: SlotPut<i64> = b.try_push(99)",
        "  val full1: i64 = match r2 {",
        "    SlotPut.Placed(_) -> 0",
        "    SlotPut.Full(x) -> x",
        "  }",
        "  val r3: SlotPut<i64> = b.try_insert(1, 88)",
        "  val full2: i64 = match r3 {",
        "    SlotPut.Placed(_) -> 0",
        "    SlotPut.Full(x) -> x",
        "  }",
        "  val sl_sum: i64 = check_ib_slices(b)",
        "  bump_slice(b.as_mut_slice())",
        "  var c: InlineBuf<i64, 4> = b.clone()",
        "  val rem: i64 = b.remove(1)",
        "  val p: i64 = b.pop() ?? 0",
        "  b.truncate(10)",
        "  b.truncate(1)",
        "  b.clear()",
        "  val d: InlineBuf<i64, IB_CAP> = InlineBuf.default()",
        "  var z0: InlineBuf<i64, 0> = InlineBuf.new()",
        "  var zst: InlineBuf<EmptyZst, 3> = InlineBuf.new()",
        "  zst.push(EmptyZst {})",
        "  zst.push(EmptyZst {})",
        "  val _zp: EmptyZst? = zst.pop()",
        "  var sv: SmallVec<i64, 3> = SmallVec.new()",
        "  sv.push(1)",
        "  sv.push(2)",
        "  return (placed + sl_sum + d.cap().as<i64>() + z0.cap().as<i64>() + zst.len().as<i64>() + sv.len().as<i64>(), full1 + full2, rem + p, b.len().as<i64>(), own c)",
        "}",
        "fn p39_inline_buf_gc_and_d394_d395() -> i64 {",
        "  var gbuf: InlineBuf<gc GNode, 4> = InlineBuf.new()",
        "  val n1: gc GNode = new gc GNode { v: 11, next: null }",
        "  val n2: gc GNode = new gc GNode { v: 22, next: n1 }",
        "  gbuf.push(own n1)",
        "  gbuf.push(own n2)",
        "  val gp: gc? GNode = gbuf.pop()",
        "  val gv: i64 = match gp {",
        "    null -> 0",
        "    some(x) -> x.v",
        "  }",
        "  gbuf.truncate(0)",
        "  var hv: HostVec = HostVec { v: Vec.new() }",
        "  hv.v.push(4)",
        "  val sm: mut []i64 = hv.ms()",
        "  val d394a: i64 = sm[0]",
        "  var fv: Vec<i64> = Vec.new()",
        "  fv.push(6)",
        "  val sm2: mut []i64 = free_ms(mut fv)",
        "  val d394b: i64 = sm2[0]",
        "  var dv3: Vec<i64> = Vec.new()",
        "  dv3.push(1)",
        "  dv3.push(2)",
        "  val fh: mut []i64 = first_half(dv3.as_mut_slice())",
        "  fh[0] = 5",
        "  val d394c: i64 = fh[0]",
        "  val c1: CB<i64, IB_CAP> = CB { v: Vec.new() }",
        "  val c2: CB<i64, (2 + 2)> = CB { v: Vec.new() }",
        "  val c3: CB<i64, Lim.SZ> = CB { v: Vec.new() }",
        "  val c4: CB<i64, (sizeof<i32>().as<isize>())> = CB { v: Vec.new() }",
        "  return gv + d394a + d394b + d394c + c1.tag() + c2.tag() + c3.tag() + c4.tag()",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    tasks.push({ kind: "single_file", group: "G5", id: p39Id, filePath: p39Path, alsoBits32Native: has32 });
  }

  // D487：isize/usize 宿主头键按 ptrBytes 规范化双端对账（扩展 Trait 实例方法/默认方法/静态关联函数/dyn 虚表/双向别名/混合去重）
  const d487Id = "G5:D487-isize-usize-headkey";
  if (opts.filter === null || d487Id.includes(opts.filter)) {
    const d487Path = join(tmpRoot, "g5_d487_isize_usize_headkey.jn");
    writeFileSync(
      d487Path,
      [
        "trait SignedExt: NonView {",
        "  fn is_pow2(self) -> bool",
        "  fn next_pow2(self) -> Self?",
        "  fn step(self) -> Self",
        "  fn twice(self) -> Self { return self.step().step() }",
        "}",
        "impl SignedExt for i32 {",
        "  pub fn is_pow2(self) -> bool { return self > 0 && (self & (self - 1)) == 0 }",
        "  pub fn next_pow2(self) -> Self? {",
        "    if self <= 0 { return null }",
        "    var p: i32 = 1",
        "    while p < self { p = p + p }",
        "    return p",
        "  }",
        "  pub fn step(self) -> Self { return self + 2 }",
        "}",
        "impl SignedExt for i64 {",
        "  pub fn is_pow2(self) -> bool { return self > 0 && (self & (self - 1)) == 0 }",
        "  pub fn next_pow2(self) -> Self? {",
        "    if self <= 0 { return null }",
        "    var p: i64 = 1",
        "    while p < self { p = p + p }",
        "    return p",
        "  }",
        "  pub fn step(self) -> Self { return self + 3 }",
        "}",
        "trait UnsignedExt {",
        "  fn is_u_pow2(self) -> bool",
        "  fn next_u_pow2(self) -> Self?",
        "}",
        "impl UnsignedExt for u32 {",
        "  pub fn is_u_pow2(self) -> bool { return self > 0 && (self & (self - 1)) == 0 }",
        "  pub fn next_u_pow2(self) -> Self? {",
        "    if self == 0 { return null }",
        "    var p: u32 = 1",
        "    while p < self { p = p + p }",
        "    return p",
        "  }",
        "}",
        "impl UnsignedExt for u64 {",
        "  pub fn is_u_pow2(self) -> bool { return self > 0 && (self & (self - 1)) == 0 }",
        "  pub fn next_u_pow2(self) -> Self? {",
        "    if self == 0 { return null }",
        "    var p: u64 = 1",
        "    while p < self { p = p + p }",
        "    return p",
        "  }",
        "}",
        "trait Mk { fn mk(v: Self) -> Self }",
        "impl Mk for i32 { pub fn mk(v: Self) -> Self { return v + 11 } }",
        "impl Mk for i64 { pub fn mk(v: Self) -> Self { return v + 22 } }",
        "impl Mk for u32 { pub fn mk(v: Self) -> Self { return v + 33 } }",
        "impl Mk for u64 { pub fn mk(v: Self) -> Self { return v + 44 } }",
        "trait DynScore { fn score(self) -> i64 }",
        "impl DynScore for i32 { pub fn score(self) -> i64 { return self.as<i64>() + 32 } }",
        "impl DynScore for i64 { pub fn score(self) -> i64 { return self + 64 } }",
        "impl DynScore for u32 { pub fn score(self) -> i64 { return self.as<i64>() + 132 } }",
        "impl DynScore for u64 { pub fn score(self) -> i64 { return self.as<i64>() + 164 } }",
        "trait RevS { fn rev_s(self) -> isize }",
        "impl RevS for isize { pub fn rev_s(self) -> isize { return self + isize { 5 } } }",
        "fn call_dyn(d: dyn DynScore) -> i64 { return d.score() }",
        "fn main() -> i64 {",
        "  val s1: isize = isize { 16 }",
        "  val s2: isize = isize { 17 }",
        "  val u1: usize = usize { 8 }",
        "  val u2: usize = usize { 9 }",
        "  var acc: i64 = 0",
        "  if s1.is_pow2() { acc = acc + 100 }",
        "  if !s2.is_pow2() { acc = acc + 10 }",
        "  val np: isize = s2.next_pow2() ?? isize { 0 }",
        "  val tw: isize = s1.twice()",
        "  val mix_i64: i64 = 10",
        "  val tw_fixed: i64 = mix_i64.twice()",
        "  if u1.is_u_pow2() { acc = acc + 1000 }",
        "  val unp: usize = u2.next_u_pow2() ?? usize { 0 }",
        "  val m1: isize = isize.mk(isize { 10 })",
        "  val m2: usize = usize.mk(usize { 20 })",
        "  val dx: dyn DynScore = s1",
        "  val dy: dyn DynScore = u1",
        "  val r1: isize = s1.rev_s()",
        "  return acc + np.as<i64>() + tw.as<i64>() + tw_fixed + unp.as<i64>() + m1.as<i64>() + m2.as<i64>() + call_dyn(dx) + call_dyn(dy) + r1.as<i64>()",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    // TEMP(T25): 32 位 jrt 尚未按目标字长建模 isize/usize（开放台账 D488），x86_64 宿主跑 32 位双端必报 illtyped；待 D488 修复后恢复为 has32
    tasks.push({ kind: "single_file", group: "G5", id: d487Id, filePath: d487Path, alsoBits32Native: false });
  }

  // D491：C99 常量与无载变体值接收者方法分派、实参单次求值与结构体/元组常量字段访问双端对账
  const d491Id = "G5:D491-const-recv-method";
  if (opts.filter === null || d491Id.includes(opts.filter)) {
    const d491Path = join(tmpRoot, "g5_d491_const_recv_method.jn");
    writeFileSync(
      d491Path,
      [
        "const PI: f64 = 3.141592653589793",
        "const NEG_PI: f64 = -3.141592653589793",
        "struct Pt { x: i64, y: i64 }",
        "impl Pt {",
        "  pub const ORIGIN: Pt = Pt { x: 3, y: 4 }",
        "  pub const Pt: Pt = Pt { x: 8, y: 9 }",
        "  pub fn sum(self) -> i64 { return self.x + self.y }",
        "}",
        "const P0: Pt = Pt { x: 1, y: 2 }",
        "const PAIR: (i64, i64) = (10, 20)",
        "struct Counter { n: i64 }",
        "impl Counter {",
        "  fn bump(mut self, v: f64) -> f64 {",
        "    self.n = self.n + 1",
        "    return v",
        "  }",
        "}",
        "trait FloatMathExt {",
        "  fn to_degrees(self) -> f64",
        "  fn approx_eq(self, other: f64, eps: f64) -> bool",
        "  fn is_huge(self) -> bool",
        "}",
        "impl FloatMathExt for f64 {",
        "  pub fn to_degrees(self) -> f64 { return self * (180.0 / PI) }",
        "  pub fn approx_eq(self, other: f64, eps: f64) -> bool { return (self - other).abs() <= eps }",
        "  pub fn is_huge(self) -> bool { return self > 1e100 }",
        "}",
        "trait OrdExt { fn rank(self) -> i64 }",
        "impl OrdExt for Ordering {",
        "  pub fn rank(self) -> i64 {",
        "    return match self {",
        "      Ordering.Less -> 1",
        "      Ordering.Equal -> 2",
        "      Ordering.Greater -> 3",
        "    }",
        "  }",
        "}",
        "struct Fast { v: i64 }",
        "enum Mode { Fast, Safe }",
        "impl Mode {",
        "  pub fn code(self) -> i64 {",
        "    return match self {",
        "      Mode.Fast -> 10",
        "      Mode.Safe -> 20",
        "    }",
        "  }",
        "}",
        "error MyErr { NotFound, Code(i64) }",
        "trait Mk { fn mk(v: Self) -> Self }",
        "impl Mk for i64 { pub fn mk(v: Self) -> Self { return v + 1 } }",
        "impl Mk for i32 { pub fn mk(v: Self) -> Self { return v + 1 } }",
        "fn def_i64<T: Default>() -> T { return T.default() }",
        "fn main() -> i64 {",
        "  var acc: i64 = 0",
        "  if PI.to_degrees().approx_eq(180.0, 1e-12) { acc = acc + 100 }",
        "  if NEG_PI.abs().approx_eq(PI, 1e-12) { acc = acc + 20 }",
        "  if f64.MAX.is_huge() { acc = acc + 300 }",
        "  acc = acc + Ordering.Less.rank() + Mode.Fast.code()",
        "  if MyErr.NotFound.message().len() > 0 { acc = acc + 40 }",
        "  val ae: AnyError = MyErr.NotFound.to_any_error()",
        "  if ae.message().len() > 0 { acc = acc + 50 }",
        "  var ctr: Counter = Counter { n: 0 }",
        "  val cl: f64 = PI.clamp(ctr.bump(0.0), ctr.bump(2.5))",
        "  if cl.approx_eq(2.5, 1e-12) { acc = acc + 60 }",
        "  acc = acc + ctr.n",
        "  acc = acc + P0.x + P0.sum() + Pt.ORIGIN.x + Pt.ORIGIN.sum() + Pt.Pt.x + PAIR.p0 + PAIR.p1",
        "  val k: i64 = i64.mk(5) + isize.mk(isize { 6 }).as<i64>() + def_i64()",
        "  return acc + k",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    // TEMP(T25): 32 位 jrt 尚未按目标字长建模 isize/usize（开放台账 D488），x86_64 宿主跑 32 位双端必报 illtyped；待 D488 修复后恢复为 has32（Q1 拍板纳入 T25）
    tasks.push({ kind: "single_file", group: "G5", id: d491Id, filePath: d491Path, alsoBits32Native: false });
  }

  // D494（含同根 D454）：指向已实例化泛型的别名作类型头保留类型实参（两不相交 impl + 泛型 impl 常量/静态函数 + 嵌套/泛型别名实例化，jrt ↔ C99 双端黄金对拍）
  const d494Id = "G5:D494-alias-head-args";
  if (opts.filter === null || d494Id.includes(opts.filter)) {
    const d494Path = join(tmpRoot, "g5_d494_alias_head_args.jn");
    writeFileSync(
      d494Path,
      [
        "struct Bx<T> {",
        "  pub v: T,",
        "}",
        "",
        "impl Bx<i64> {",
        "  pub const C: i64 = 77",
        "  pub fn tg() -> i64 { return 1 }",
        "  pub const fn cf() -> isize { return 3 }",
        "  pub const fn m(self) -> i64 { return 22 }",
        "}",
        "",
        "impl Bx<bool> {",
        "  pub const C: i64 = 88",
        "  pub fn tg() -> i64 { return 2 }",
        "  pub const fn cf() -> isize { return 2 }",
        "  pub const fn m(self) -> i64 { return 11 }",
        "}",
        "",
        "struct Pair<A, B> {",
        "  pub a: A,",
        "  pub b: B,",
        "}",
        "",
        "impl Pair<bool, bool> {",
        "  pub const PC: i64 = 22",
        "}",
        "",
        "impl Pair<i64, bool> {",
        "  pub const PC: i64 = 11",
        "}",
        "",
        "type IntPair<T> = Pair<i64, T>",
        "",
        "struct Gx<T> {",
        "  pub v: i64,",
        "}",
        "",
        "impl<T> Gx<T> {",
        "  pub const GC: i64 = 33",
        "  pub fn make() -> Gx<T> { return Gx<T> { v: 9 } }",
        "  pub fn make_self() -> Self { return Gx<T> { v: 11 } }",
        "}",
        "",
        "trait Tag {",
        "  fn tag() -> i64",
        "}",
        "",
        "impl Tag for Bx<i64> {",
        "  pub fn tag() -> i64 { return 101 }",
        "}",
        "",
        "impl Tag for Bx<bool> {",
        "  pub fn tag() -> i64 { return 202 }",
        "}",
        "",
        "type MyBx<U> = Bx<U>",
        "type BI = MyBx<i64>",
        "type BB = Bx<bool>",
        "type BB2 = BB",
        "type GI = Gx<i64>",
        "type GB = Gx<bool>",
        "",
        "const FOLD: i64 = BI.C + BB2.C",
        "const CF_SUM: isize = BB.cf() * 10 + BI.cf()",
        "const INST_SUM: i64 = Bx<bool> { v: true }.m() + Bx<i64> { v: 7 }.m()",
        "",
        "fn main() -> i64 {",
        "  val a: [BB.cf()]i64 = [1, 2]",
        "  val b: [BI.cf()]i64 = [3, 4, 5]",
        "  val g1: i64 = GI.make().v",
        "  val g2: i64 = GB.make_self().v",
        "  return BI.C + BB2.C + BI.tg() + BB2.tg() + BI.tag() + BB2.tag() + GI.GC + GB.GC + g1 + g2 + FOLD + CF_SUM.as<i64>() + INST_SUM + IntPair.PC + a[1] + b[2]",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    tasks.push({ kind: "single_file", group: "G5", id: d494Id, filePath: d494Path, alsoBits32Native: has32 });
  }

  const d495Id = "G5:D495-fn-type-impl-overlap";
  if (opts.filter === null || d495Id.includes(opts.filter)) {
    const d495Path = join(tmpRoot, "g5_d495_fn_type_impl_overlap.jn");
    writeFileSync(
      d495Path,
      [
        "error E1 { A }",
        "error E2 { B }",
        "",
        "struct W<T> {",
        "  pub v: i64,",
        "}",
        "",
        "impl W<fn(i64) -> i64> {",
        "  pub fn tag(self) -> i64 { return 10 + self.v }",
        "}",
        "",
        "impl W<fn(mut i64) -> i64> {",
        "  pub fn tag(self) -> i64 { return 20 + self.v }",
        "}",
        "",
        "impl W<fn(own i64) -> i64> {",
        "  pub fn tag(self) -> i64 { return 30 + self.v }",
        "}",
        "",
        "impl W<fn(i64) -> i64 ! E1> {",
        "  pub fn tag(self) -> i64 { return 40 + self.v }",
        "}",
        "",
        "impl W<fn(i64) -> i64 ! E2> {",
        "  pub fn tag(self) -> i64 { return 50 + self.v }",
        "}",
        "",
        "impl W<fn(i64) -> i64 ! (E1 | E2)> {",
        "  pub fn tag(self) -> i64 { return 60 + self.v }",
        "}",
        "",
        "impl W<fn(i64) -> i64!> {",
        "  pub fn tag(self) -> i64 { return 70 + self.v }",
        "}",
        "",
        "fn main() -> i64 {",
        "  val a: W<fn(i64) -> i64> = W<fn(i64) -> i64> { v: 1 }",
        "  val b: W<fn(mut i64) -> i64> = W<fn(mut i64) -> i64> { v: 2 }",
        "  val c: W<fn(own i64) -> i64> = W<fn(own i64) -> i64> { v: 3 }",
        "  val d: W<fn(i64) -> i64 ! E1> = W<fn(i64) -> i64 ! E1> { v: 4 }",
        "  val e: W<fn(i64) -> i64 ! E2> = W<fn(i64) -> i64 ! E2> { v: 5 }",
        "  val f: W<fn(i64) -> i64 ! (E2 | E1)> = W<fn(i64) -> i64 ! (E2 | E1)> { v: 6 }",
        "  val g: W<fn(i64) -> i64 ! AnyError> = W<fn(i64) -> i64 ! AnyError> { v: 7 }",
        "  return a.tag() + b.tag() + c.tag() + d.tag() + e.tag() + f.tag() + g.tag()",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    tasks.push({ kind: "single_file", group: "G5", id: d495Id, filePath: d495Path, alsoBits32Native: has32 });
  }

  const d496Id = "G5:D496-trait-const-param-rebind";
  if (opts.filter === null || d496Id.includes(opts.filter)) {
    const d496Path = join(tmpRoot, "g5_d496_trait_const_param_rebind.jn");
    writeFileSync(
      d496Path,
      [
        "error RebindErr {",
        "  TooSmall { v: isize },",
        "}",
        "",
        "fn mk_small(v: isize) -> RebindErr {",
        "  return RebindErr.TooSmall { v: v }",
        "}",
        "",
        "const FLOOR_K: isize = 5",
        "",
        "trait SingleConst {",
        "  fn f<const A: isize>(self) -> isize",
        "    requires A > 5",
        "    ensures result >= A",
        "}",
        "",
        "trait SwapConst {",
        "  fn diff<const A: isize, const B: isize>(self) -> isize ! RebindErr",
        "    requires A > B else mk_small(A * 10 + B)",
        "    ensures result == A - B",
        "}",
        "",
        "struct Holder {",
        "  N: isize,",
        "}",
        "",
        "trait TraitFloor<const N: isize> {",
        "  fn check_min(self, h: Holder, x: isize) -> isize",
        "    requires x > N && x < N + 20 && h.N < x",
        "    ensures result >= N",
        "}",
        "",
        "trait CapAvoid {",
        "  fn guard_val<const A: isize>(self, o: isize?) -> isize",
        "    requires (if true { val B: isize = 100; A < B } else { false }) && match o {",
        "      some(B) -> A < B",
        "      none -> false",
        "    }",
        "}",
        "",
        "impl SingleConst for Holder {",
        "  fn f<const B: isize>(self) -> isize { return B + self.N }",
        "}",
        "",
        "impl SwapConst for Holder {",
        "  fn diff<const B: isize, const A: isize>(self) -> isize ! RebindErr { return B - A }",
        "}",
        "",
        "impl TraitFloor<FLOOR_K> for Holder {",
        "  fn check_min(self, box_h: Holder, y: isize) -> isize { return y + box_h.N - self.N }",
        "}",
        "",
        "impl CapAvoid for Holder {",
        "  fn guard_val<const B: isize>(self, o: isize?) -> isize { val _: isize? = o; return B }",
        "}",
        "",
        "fn main() -> isize {",
        "  val h: Holder = Holder { N: 2 }",
        "  val r1: isize = h.f<9>()",
        "  val r2: isize = h.diff<9, 3>() catch _ { -1 }",
        "  val r3: isize = h.diff<2, 7>() catch e {",
        "    match e {",
        "      RebindErr.TooSmall { v } -> v",
        "    }",
        "  }",
        "  val r4: isize = h.check_min(h, 8)",
        "  val r5: isize = h.guard_val<9>(100)",
        "  // 11 + 6 + 27 + 8 + 9 = 61",
        "  return r1 + r2 + r3 + r4 + r5",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    tasks.push({ kind: "single_file", group: "G5", id: d496Id, filePath: d496Path, alsoBits32Native: false });
  }

  // 2. 启动校验：经 specCorpus() 递归扫描全量同步正例 + EXPLICIT_EXEMPTIONS 零幽灵 ID（设计卡 FC-11）
  const allPosCases: { readonly id: string; readonly path: string; readonly rawText: string }[] = [];
  for (const unit of specCorpus()) {
    const mainFile = unit.files.find((f) => f.name === "case.jn") ?? unit.files[0];
    if (mainFile === undefined || unit.src === undefined) continue;
    const rawText = mainFile.text;
    const caseMatch = /^\/\/\s*case:\s*(\S+)/m.exec(rawText);
    if (caseMatch === null) continue;
    const cid = caseMatch[1]!;
    if (!cid.includes("-P")) continue;
    const mode = /^\/\/\s*mode:\s*(\S+)/m.exec(rawText)?.[1] ?? "";
    if (mode !== "run") continue;
    if (/^\/\/\s*exec:\s*skip\b/m.test(rawText)) continue;
    const entryPath = unit.src.endsWith(".jn") ? unit.src : join(unit.src, mainFile.name);
    allPosCases.push({ id: cid, path: entryPath, rawText });
  }
  const allDiskIds = new Set(allPosCases.map((c) => c.id));
  for (const exId of Object.keys(EXPLICIT_EXEMPTIONS)) {
    if (!allDiskIds.has(exId)) {
      tasks.push({
        kind: "immediate",
        result: {
          group: "G5",
          id: `G5:exemption_ghost_${exId}`,
          status: "fail",
          detail: `EXPLICIT_EXEMPTIONS 含磁盘不存在的幽灵 ID：${exId}`,
          elapsedMs: 0,
        },
      });
    }
  }

  const selectedCases = opts.full
    ? allPosCases
    : allPosCases.filter((c) => DEFAULT_SPEC_CORPUS_SAMPLE_IDS.includes(c.id));

  for (const sc of selectedCases) {
    const caseId = `G5:corpus:${sc.id}`;
    if (opts.filter !== null && !caseId.includes(opts.filter)) continue;
    tasks.push({ kind: "g5_corpus", caseId, sc, tmpRoot });
  }

  return tasks;
}

function executeG5CorpusTask(task: Extract<DiffTask, { kind: "g5_corpus" }>, opts: CliOptions): DiffTaskOut {
  const { sc, caseId, tmpRoot } = task;
  const t0 = Date.now();

  const ex = EXPLICIT_EXEMPTIONS[sc.id];
  if (ex !== undefined) {
    return { result: { group: "G5", id: caseId, status: "exempt", detail: `${ex.category}: ${ex.reason}`, elapsedMs: 0 } };
  }

  // 前端 check：仅对用例头 `// expect:` 明文含 E0109 的门禁正例自动豁免，其余一切错误（含未预期 E0109）一律失败关闭
  const prep = prepareCheckedCoreProgram(sc.path, { targetPtrBytes: 8 });
  if (prep.totalErrors > 0) {
    const codes = prep.checks.flatMap((c) => [
      ...c.current.segs.flatMap((s) => s.diagnostics.map((d) => d.code ?? "")),
      ...c.paired.map((p) => p.diag.code ?? ""),
    ]);
    const headerExpectsE0109 = /^\/\/\s*expect:.*\bE0109\b/m.test(sc.rawText);
    if (headerExpectsE0109 && codes.some((c) => c.startsWith("E0109"))) {
      return {
        g5ExpectE0109Id: sc.id,
        result: { group: "G5", id: caseId, status: "exempt", detail: `expect_e0109 (${codes.filter(Boolean).join(",")})`, elapsedMs: Date.now() - t0 },
      };
    }
    return { result: { group: "G5", id: caseId, status: "fail", detail: `正例 check 报错（${prep.totalErrors}）：${codes.filter(Boolean).join(",")}`, elapsedMs: Date.now() - t0 } };
  }

  // 1. 优先尝试直接运行 0 参入口，或同源带参包装（双后端跑同一份包装源码）
  const entryAst = prep.coreFiles[0]!;
  const hasExtern = entryAst.items.some((it) => it.kind === "FnDecl" && it.body === null);
  const hasBlueprintTests = prep.entryBlueprintFiles.some((bp) => bp.items.some((it) => it.kind === "BlueprintAssert" || it.kind === "BlueprintTestBlock"));

  // 蓝图测试型正例（配对 .jni）
  if (hasBlueprintTests && existsSync(sc.path.replace(/\.jn$/, ".jni"))) {
    return { result: diffBlueprintModule("G5", caseId, sc.path.replace(/\.jn$/, ".jni"), opts, { mode: "off" }) };
  }

  const wrapped = !hasExtern ? buildWrappedParamFnSource(sc.rawText, entryAst) : { wrappedSource: sc.rawText, entryFnNames: [] };
  if (wrapped.entryFnNames.length > 0) {
    const isSingleFile = prep.coreFiles.length === 1 && prep.blueprintFiles.length === 0 && prep.pkg?.entry?.bpPath == null;
    const runFile =
      wrapped.wrappedSource === sc.rawText
        ? sc.path
        : isSingleFile
          ? (() => {
              const wp = join(tmpRoot, `g5_${sc.id.replace(/[^A-Za-z0-9_]/g, "_")}_w.jn`);
              writeFileSync(wp, wrapped.wrappedSource, "utf8");
              return wp;
            })()
          : sc.path;
    const targetNames = runFile === sc.path
      ? entryAst.items
          .filter((it): it is FnDecl => it.kind === "FnDecl" && it.body !== null && !it.isIter && it.typeParams.length === 0 && it.params.length === 0)
          .map((f) => f.name)
      : wrapped.entryFnNames;

    if (targetNames.length > 0) {
      const wPrep = runFile === sc.path ? prep : prepareCheckedCoreProgram(runFile, { targetPtrBytes: 8 });
      if (wPrep.totalErrors === 0) {
        // 若 jrt 侧所有入口都 unrunnable（例如调用了依赖外部桩），转 DRIVER_LIMIT 编译校验
        const jTry = runJrtStructuredAllFns(runFile, targetNames);
        const runnableNames = targetNames.filter((n) => {
          const st = jTry.get(n)?.status;
          return st === "ok" || st === "fault";
        });
        if (runnableNames.length > 0) {
          return { result: diffSingleFileAllFns("G5", caseId, runFile, opts, {}, runnableNames) };
        }
      }
    }
  }

  // 2. DRIVER_LIMIT：强制对全部非泛型函数执行 generateC99Program + clang -std=c11 -c 编译校验（设计卡 FC-9）
  try {
    const cg = generateC99Program(
      { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: sc.path, targetPtrBytes: 8 },
      { entryMode: { kind: "all_fns" }, gcPolicy: "cyclic" },
    );
    checkC99CompileOnly(cg, { cacheDir: opts.cacheDir });
    return {
      result: {
        group: "G5",
        id: caseId,
        status: "compile_only_driver_limit",
        detail: `DRIVER_LIMIT compile-only ok (${cg.units.length} TU)`,
        elapsedMs: Date.now() - t0,
      },
    };
  } catch (err) {
    // 失败关闭：只有已登记在 EXPLICIT_EXEMPTIONS 里的用例 ID 才允许豁免，未登记用例命中 C99UnsupportedError(v0.3/v0.4) 一律判 fail
    return {
      result: {
        group: "G5",
        id: caseId,
        status: "fail",
        detail: err instanceof Error ? err.message : String(err),
        elapsedMs: Date.now() - t0,
      },
    };
  }
}

/** G6：物理裁剪符号门禁（P1–P5，对 .o 与最终二进制扫描，设计卡 §3.5 / FC-13，任务收集） */
function collectGroupG6Tasks(opts: CliOptions, tmpRoot: string): DiffTask[] {
  const tasks: DiffTask[] = [];

  const specs: {
    readonly id: string;
    readonly source: string;
    readonly codegen: C99CodegenOptions;
    readonly release: boolean;
    readonly forbiddenPrefixes: readonly string[];
    readonly scanRtArchive: boolean;
  }[] = [
    {
      id: "G6:P1_no_gc_forbid",
      source: `fn main() -> i64 {\n  val s: String = String.from_str("no-gc")\n  return s.len() - 5\n}\n`,
      codegen: { gcPolicy: "forbid", release: true, entryMode: { kind: "main" } },
      release: true,
      forbiddenPrefixes: ["__jn_gc_"],
      scanRtArchive: true,
    },
    {
      id: "G6:P2_rc_only_release_mode1",
      source: `struct N { pub v: i64 }\nfn main() -> i64 {\n  val g: gc N = new gc N { v: 1 }\n  return g.v - 1\n}\n`,
      codegen: { gcPolicy: "rc_only", release: true, entryMode: { kind: "main" } },
      release: true,
      forbiddenPrefixes: [
        "__jn_gc_shadow_",
        "__jn_gc_comp_",
        "__jn_gc_collect_cycles",
        "__jn_gc_mark_",
        "__jn_gc_safepoint_audit",
        "__jn_gc_sweep_",
      ],
      scanRtArchive: true,
    },
    {
      id: "G6:P3_no_arena",
      source: `fn main() -> i64 { return 0 }\n`,
      codegen: { gcPolicy: "forbid", release: true, entryMode: { kind: "main" } },
      release: true,
      forbiddenPrefixes: ["__jn_arena_"],
      scanRtArchive: true,
    },
    {
      id: "G6:P4_no_handle_rcheck",
      source: `fn main() -> i64 { return 0 }\n`,
      codegen: { gcPolicy: "forbid", release: true, entryMode: { kind: "main" } },
      release: true,
      forbiddenPrefixes: ["__jn_handle_", "__jn_rcheck_", "__jn_borrow_guard_"],
      scanRtArchive: true,
    },
    {
      id: "G6:P5_no_frame_stack",
      source: `fn main() -> i64 { return 0 }\n`,
      codegen: { gcPolicy: "forbid", release: true, entryMode: { kind: "main" } },
      release: true,
      forbiddenPrefixes: ["__jn_stack_"],
      scanRtArchive: true,
    },
  ];

  for (const sp of specs) {
    if (opts.filter !== null && !sp.id.includes(opts.filter)) continue;
    tasks.push({
      kind: "g6_prune",
      id: sp.id,
      source: sp.source,
      codegen: sp.codegen,
      release: sp.release,
      forbiddenPrefixes: sp.forbiddenPrefixes,
      scanRtArchive: sp.scanRtArchive,
      tmpRoot,
    });
  }
  return tasks;
}

function executeG6PruneTask(task: Extract<DiffTask, { kind: "g6_prune" }>, opts: CliOptions, nmCache: { val: string | null }): DiffTaskOut {
  const t0 = Date.now();
  try {
    if (nmCache.val === null) nmCache.val = findNmTool();
    const nmTool = nmCache.val;
    const fPath = join(task.tmpRoot, `${task.id.replace(/[^A-Za-z0-9_]/g, "_")}.jn`);
    writeFileSync(fPath, task.source, "utf8");
    const prep = prepareCheckedCoreProgram(fPath, { targetPtrBytes: 8 });
    if (prep.totalErrors > 0) {
      return { result: { group: "G6", id: task.id, status: "fail", detail: `check 失败（${prep.totalErrors}）`, elapsedMs: Date.now() - t0 } };
    }
    const cg = generateC99Program(
      { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: fPath, targetPtrBytes: 8 },
      task.codegen,
    );
    const build = buildC99Binary(cg, { cacheDir: opts.cacheDir, release: task.release });
    try {
      const run = runC99Binary(build.binaryPath);
      if (run.exitCode !== 0) {
        return { result: { group: "G6", id: task.id, status: "fail", detail: `运行失败 exit=${run.exitCode}: ${run.stderr}`, elapsedMs: Date.now() - t0 } };
      }
      const targets: { label: string; path: string }[] = [{ label: "binary", path: build.binaryPath }];
      if (task.scanRtArchive && existsSync(build.rtLibPath)) {
        targets.push({ label: "libjenny_rt.a", path: build.rtLibPath });
      }
      const hits: string[] = [];
      for (const tgt of targets) {
        const syms = listAllSymbols(nmTool, tgt.path);
        for (const line of syms.split(/\r?\n/)) {
          for (const pfx of task.forbiddenPrefixes) {
            if (line.includes(pfx)) {
              hits.push(`${tgt.label}:${line.trim()}`);
              break;
            }
          }
        }
      }
      if (hits.length > 0) {
        return {
          result: {
            group: "G6",
            id: task.id,
            status: "fail",
            detail: `物理裁剪符号门禁命中禁止前缀（${hits.length} 条）：${hits.slice(0, 5).join(" | ")}`,
            elapsedMs: Date.now() - t0,
          },
        };
      }
      return {
        result: {
          group: "G6",
          id: task.id,
          status: "pass",
          detail: `0 forbidden symbols across binary + libjenny_rt.a (${task.forbiddenPrefixes.length} prefixes)`,
          elapsedMs: Date.now() - t0,
        },
      };
    } finally {
      rmTempSafe(dirname(build.binaryPath));
    }
  } catch (err) {
    return { result: { group: "G6", id: task.id, status: "fail", detail: err instanceof Error ? err.message : String(err), elapsedMs: Date.now() - t0 } };
  }
}

/** G7：确定性模糊差分抽样（--fuzz-samples N --seed S，任务收集） */
function collectGroupG7Tasks(opts: CliOptions, tmpRoot: string): DiffTask[] {
  if (opts.fuzzSamples <= 0 || opts.fuzzSeed === null) return [];
  const tasks: DiffTask[] = [];
  let state = opts.fuzzSeed >>> 0;
  const rng = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randInt = (lo: number, hi: number): number => lo + Math.floor(rng() * (hi - lo + 1));
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)]!;

  // 确定性生成覆盖标量算术、分支、循环、结构体、枚举、可空窄化、String、Vec、定长数组、new heap、new gc、new handle、new arena、闭包、错误处理与故障路径的合法同步程序
  const genSample = (idx: number): string => {
    const template = idx % 8;
    const a = randInt(-50, 50);
    const b = randInt(1, 30);
    const c = randInt(0, 15);
    const op = pick(["+", "-", "*"]);

    switch (template) {
      case 0: // 结构体 + 方法 + 分支 + 循环 + 数组
        return [
          `struct Acc { pub sum: i64, pub cnt: i64 }`,
          `impl Acc {`,
          `  fn step(mut self, x: i64) -> i64 {`,
          `    self.sum = self.sum + x`,
          `    self.cnt = self.cnt + 1`,
          `    return self.sum`,
          `  }`,
          `}`,
          `fn fuzz_entry_${idx}() -> (i64, i64) {`,
          `  var acc: Acc = Acc { sum: ${a}, cnt: 0 }`,
          `  val arr: [4]i64 = [4]i64 { ${a}, ${b}, ${c}, ${a} ${op} ${b} }`,
          `  for v in arr {`,
          `    if v % 2 == 0 { val _r: i64 = acc.step(v) } else { val _r: i64 = acc.step(v + 1) }`,
          `  }`,
          `  return (acc.sum, acc.cnt)`,
          `}`,
        ].join("\n");
      case 1: // 枚举 + match + 可空窄化 + String
        return [
          `enum Msg { Num(i64), Pair(i64, i64), Empty }`,
          `fn eval_msg(m: Msg) -> i64 {`,
          `  return match m {`,
          `    Msg.Num(x) -> x * 2`,
          `    Msg.Pair(x, y) -> x ${op} y`,
          `    Msg.Empty -> ${c}`,
          `  }`,
          `}`,
          `fn fuzz_entry_${idx}() -> (i64, String) {`,
          `  val m1: Msg = ${pick([`Msg.Num(${a})`, `Msg.Pair(${a}, ${b})`, `Msg.Empty`])}`,
          `  val opt: i64? = ${idx % 2 === 0 ? `${b}` : `null`}`,
          `  var bonus: i64 = 0`,
          `  if opt != null { bonus = opt + ${c} }`,
          `  val s: String = String.from_str("f_${idx}_${b}")`,
          `  return (eval_msg(m1) + bonus + s.len(), s)`,
          `}`,
        ].join("\n");
      case 2: // Vec + 切片 + 闭包捕获
        return [
          `fn fuzz_entry_${idx}() -> Vec<i64> {`,
          `  var v: Vec<i64> = Vec.new()`,
          `  var i: i64 = 0`,
          `  val bias: i64 = ${a}`,
          `  val f: fn(i64) -> i64 = fn[bias](x: i64) -> i64 { return x ${op} ${b} + bias }`,
          `  while i < ${randInt(2, 6)} {`,
          `    v.push(f(i))`,
          `    i = i + 1`,
          `  }`,
          `  return v`,
          `}`,
        ].join("\n");
      case 3: // gc + 弱引用 + 升级 + KA/KB 守卫
        return [
          `struct Node { pub v: i64 }`,
          `impl Node {`,
          `  fn bump(mut self, d: i64) -> i64 { self.v = self.v + d; return self.v }`,
          `}`,
          `fn fuzz_entry_${idx}() -> i64 {`,
          `  var g: gc? Node = new gc Node { v: ${a} }`,
          `  var w: gc(weak) Node = null`,
          `  if g != null { w = g.weak() }`,
          `  var out: i64 = 0`,
          `  val u1: gc? Node = w.upgrade()`,
          `  if u1 != null { out = out + u1.v }`,
          `  val g2: gc Node = new gc Node { v: ${b} }`,
          `  out = out + g2.bump(${c})`,
          `  g = null`,
          `  val u2: gc? Node = w.upgrade()`,
          `  if u2 == null { out = out + 1 }`,
          `  return out`,
          `}`,
        ].join("\n");
      case 4: // handle + borrow + 错误传播 ! / catch
        return [
          `error FuzzErr { Bad(i64), Zero }`,
          `struct Item { pub k: i64 }`,
          `fn compute(x: i64) -> i64 ! FuzzErr {`,
          `  if x == 0 { raise FuzzErr.Zero }`,
          `  if x < -40 { raise FuzzErr.Bad(x) }`,
          `  return x * 3 + ${b}`,
          `}`,
          `fn fuzz_entry_${idx}() -> i64 ! {`,
          `  val h: handle(own) Item = new handle Item { k: ${a} }`,
          `  val g: borrow Item = h.get() catch { return -99 }`,
          `  val r: i64 = compute(g.k) catch e {`,
          `    match e { FuzzErr.Zero -> 100 FuzzErr.Bad(v) -> -v }`,
          `  }`,
          `  return r + ${c}`,
          `}`,
        ].join("\n");
      case 5: // BumpArena + arena 安全轨
        return [
          `struct Entry { pub a: i64, pub b: i64 }`,
          `fn fuzz_entry_${idx}() -> i64 {`,
          `  val ar: BumpArena = BumpArena.new(512)`,
          `  val p1: arena Entry = new arena(ar) Entry { a: ${a}, b: ${b} }`,
          `  val p2: arena(mut) Entry = new arena(ar) Entry { a: ${c}, b: ${b} }`,
          `  @safe("fuzz arena write")`,
          `  p2.a = p2.a + ${b}`,
          `  val e1: Entry = p1.get() catch { return -1 }`,
          `  val e2: Entry = p2.get() catch { return -2 }`,
          `  return e1.a + e1.b + e2.a + e2.b`,
          `}`,
        ].join("\n");
      case 6: // new stack + 动态切片 + P-40 哈希
        return [
          `struct Key { pub k: i64, pub s: String }`,
          `fn fuzz_entry_${idx}() -> (i64, u32) {`,
          `  val n: isize = ${randInt(2, 8)}`,
          `  val buf: mut []i64 = new stack [n]i64 { fill: ${b} }`,
          `  buf[0] = ${a}`,
          `  var sum: i64 = 0`,
          `  for x in buf { sum = sum + x }`,
          `  val key: Key = Key { k: sum, s: String.from_str("k_${idx}") }`,
          `  return (sum, key.hash())`,
          `}`,
        ].join("\n");
      default: // heap + 泛型函数 + Result + 元组
        return [
          `fn pick_pair<T: TrivialCopy>(x: T, y: T, flag: bool) -> (T, T) {`,
          `  if flag { return (x, y) }`,
          `  return (y, x)`,
          `}`,
          `fn fuzz_entry_${idx}() -> (i64, i64) {`,
          `  val h: heap i64 = new heap ${a}`,
          `  return pick_pair<i64>(*h, ${b} + ${c}, ${idx % 2 === 0 ? "true" : "false"})`,
          `}`,
        ].join("\n");
    }
  };

  for (let i = 0; i < opts.fuzzSamples; i += 1) {
    const id = `G7:fuzz_${String(i).padStart(3, "0")}`;
    const sample = genSample(i);
    if (opts.filter !== null && !id.includes(opts.filter)) continue;
    const fPath = join(tmpRoot, `g7_fuzz_${i}.jn`);
    writeFileSync(fPath, `${sample}\n`, "utf8");
    tasks.push({ kind: "single_file", group: "G7", id, filePath: fPath });
  }
  return tasks;
}

function executeDiffTask(task: DiffTask, opts: CliOptions, nmCache: { val: string | null }): DiffTaskOut {
  switch (task.kind) {
    case "immediate":
      return { result: task.result };
    case "blueprint":
      return { result: diffBlueprintModule(task.group, task.id, task.jniPath, opts, task.check32Bit) };
    case "single_file":
      return { result: diffSingleFileAllFns(task.group, task.id, task.filePath, opts, {}, task.fnFilter, {}, task.alsoBits32Native === true) };
    case "g3_unharnessed": {
      const prep = prepareCheckedCoreProgram(task.fPath, { targetPtrBytes: 8 });
      if (prep.totalErrors > 0) {
        return { result: { group: "G3", id: task.id, status: "fail", detail: `check 失败（${prep.totalErrors} 错误）`, elapsedMs: 0 } };
      }
      const wrapped = buildWrappedParamFnSource(task.fullSrc, prep.coreFiles[0]!);
      if (wrapped.entryFnNames.length > 0) {
        const wPath = join(task.tmpRoot, `g3_${task.exId.replace(/[^A-Za-z0-9_]/g, "_")}_w.jn`);
        writeFileSync(wPath, wrapped.wrappedSource, "utf8");
        const wPrep = prepareCheckedCoreProgram(wPath, { targetPtrBytes: 8 });
        if (wPrep.totalErrors === 0) {
          return { result: diffSingleFileAllFns("G3", task.id, wPath, opts, {}, wrapped.entryFnNames) };
        }
      }
      const t0 = Date.now();
      try {
        const cg = generateC99Program(
          { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: task.fPath, targetPtrBytes: 8 },
          { entryMode: { kind: "all_fns" }, gcPolicy: "cyclic" },
        );
        checkC99CompileOnly(cg, { cacheDir: opts.cacheDir });
        return { result: { group: "G3", id: task.id, status: "compile_only_driver_limit", detail: "DRIVER_LIMIT compile-only ok", elapsedMs: Date.now() - t0 } };
      } catch (err) {
        return { result: { group: "G3", id: task.id, status: "fail", detail: err instanceof Error ? err.message : String(err), elapsedMs: Date.now() - t0 } };
      }
    }
    case "g4_sub":
      return executeG4SubTask(task, opts);
    case "g5_corpus":
      return executeG5CorpusTask(task, opts);
    case "g6_prune":
      return executeG6PruneTask(task, opts, nmCache);
    case "g8_spin":
      return executeG8SpinTask(task, opts);
  }
}

function collectGroupG8SpinTasks(opts: CliOptions, tmpRoot: string, has32: boolean): DiffTask[] {
  const specs: readonly (readonly [
    | "top_stmt_expr"
    | "ptr_width_64_vs_32"
    | "gc_policy_modes"
    | "generic_pred_matrix"
    | "generic_own_join_and_gc"
    | "const_fn_and_primitives"
    | "const_fn_cross_module_pkg"
    | "const_fn_systematic_parity",
    string,
  ])[] = [
    ["top_stmt_expr", "G8:spin_if:top_stmt_expr"],
    ["ptr_width_64_vs_32", "G8:spin_if:ptr_width_64_vs_32"],
    ["gc_policy_modes", "G8:spin_if:gc_policy_modes"],
    ["generic_pred_matrix", "G8:spin_if:generic_pred_matrix"],
    ["generic_own_join_and_gc", "G8:spin_if:generic_own_join_and_gc"],
    ["const_fn_and_primitives", "G8:const_fn:const_fn_and_primitives"],
    ["const_fn_cross_module_pkg", "G8:const_fn:const_fn_cross_module_pkg"],
    ["const_fn_systematic_parity", "G8:const_fn:const_fn_systematic_parity"],
  ];
  const tasks: DiffTask[] = [];
  for (const [subKind, id] of specs) {
    if (opts.filter !== null && !id.includes(opts.filter)) continue;
    tasks.push({ kind: "g8_spin", id, subKind, tmpRoot, has32 });
  }
  return tasks;
}

function executeG8SpinTask(
  task: Extract<DiffTask, { kind: "g8_spin" }>,
  opts: CliOptions,
): DiffTaskOut {
  const t0 = Date.now();
  const dir = join(task.tmpRoot, `g8_${task.subKind}`);
  mkdirSync(dir, { recursive: true });

  if (task.subKind === "top_stmt_expr") {
    const fPath = join(dir, "top_stmt_expr.jn");
    writeFileSync(
      fPath,
      `@spin if spin.target_os == "linux" && spin.target_arch == "x86_64" {
    const PLAT_BASE: i64 = 100
    fn plat_bonus() -> i64 { return 23 }
} else @spin if spin.target_os == "macos" {
    const PLAT_BASE: i64 = 200
    fn plat_bonus() -> i64 { return 45 }
} else {
    const PLAT_BASE: i64 = 300
    fn plat_bonus() -> i64 { return 67 }
}

pub fn spin_eval() -> i64 {
    var acc: i64 = PLAT_BASE
    @spin if spin.profile == "release" {
        val step: i64 = 50
        acc = acc + step
    }
    @spin if spin.profile == "debug" {
        val step: i64 = 999
        acc = acc + step
    }
    val delta: i64 = @spin if spin.target_endian == "little" {
        val local_v: i64 = 7
        local_v + plat_bonus()
    } else {
        0
    }
    return acc + delta
}
`,
      "utf8",
    );
    const overrides: TargetConfigOverrides = {
      targetOs: "linux",
      targetArch: "x86_64",
      targetEndian: "little",
      buildProfile: "release",
    };
    const res = diffSingleFileAllFns("G8", task.id, fPath, opts, {}, ["spin_eval"], { targetOverrides: overrides }, false);
    return { result: res };
  }

  if (task.subKind === "ptr_width_64_vs_32") {
    const fPath = join(dir, "ptr_width.jn");
    writeFileSync(
      fPath,
      `@spin if spin.target_pointer_width == 64 {
    const W_TAG: i64 = 640
} else {
    const W_TAG: i64 = 320
}

pub fn width_code() -> i64 {
    val sz: i64 = sizeof<usize>().as<i64>()
    val b: i64 = @spin if spin.target_pointer_width == 64 { 8 } else { 4 }
    return W_TAG + sz + b
}
`,
      "utf8",
    );
    const overrides: TargetConfigOverrides = { targetOs: "linux", targetArch: "x86_64", targetEndian: "little" };
    // 64 位 jrt ↔ C99 结构化实测对拍（同时校验 32 位原生若宿主支持）
    const r64 = diffSingleFileAllFns("G8", task.id, fPath, opts, {}, ["width_code"], { targetOverrides: overrides }, task.has32);
    if (r64.status !== "pass") return { result: r64 };
    // 32 位端到端单源一致性校验（无论宿主是否支持 32 位原生编链，均校验 32 位前端 check + 32 位 jrt 求值 + 32 位 C99 代码生成）
    const prep32 = prepareCheckedCoreProgram(fPath, { targetPtrBytes: 4, targetOverrides: overrides });
    if (prep32.totalErrors > 0) {
      return { result: { group: "G8", id: task.id, status: "fail", detail: `32 位 check 失败（${prep32.totalErrors} 错）`, elapsedMs: Date.now() - t0 } };
    }
    const jrt32 = runJrtStructuredAllFns(fPath, ["width_code"], { targetPtrBytes: 4, targetOverrides: overrides });
    const w32 = jrt32.get("width_code");
    if (w32 === undefined || w32.status !== "ok" || w32.value !== "int:328") {
      return { result: { group: "G8", id: task.id, status: "fail", detail: `32 位 jrt 期望 int:328，实得 ${w32?.status} ${w32?.value}`, elapsedMs: Date.now() - t0 } };
    }
    const cg32 = generateC99Program(
      { files: prep32.coreFiles, blueprintFiles: prep32.blueprintFiles, entryBlueprintFiles: prep32.entryBlueprintFiles, entryFile: fPath, targetPtrBytes: 4 },
      { entryMode: { kind: "all_fns", structuredValues: true }, gcPolicy: "cyclic", auditAlloc: true },
    );
    if (!cg32.cSource.includes("320")) {
      return { result: { group: "G8", id: task.id, status: "fail", detail: "32 位 C99 生成源码未命中 32-bit 常量分支 320", elapsedMs: Date.now() - t0 } };
    }
    return { result: { group: "G8", id: task.id, status: "pass", detail: `64-bit=656 & 32-bit=328 ok`, elapsedMs: Date.now() - t0 } };
  }

  if (task.subKind === "generic_pred_matrix") {
    // S3-Spin-2（P-30 切片 2）：10 项闭合内建谓词 × 13 类具体类型双后端等价矩阵 + C99 死分支零生成校验
    const fPath = join(dir, "generic_pred_matrix.jn");
    writeFileSync(
      fPath,
      `pub trait Tag {
    fn tag(self) -> i64
}

pub struct Boxed {
    pub v: i64,
}

impl Tag for Boxed {
    pub fn tag(self) -> i64 { return self.v }
}

pub fn pred_mask_of<T>() -> i64 {
    var m: i64 = 0
    @spin if T is TrivialCopy { m = m + 1 }
    @spin if T is UniqueMove { m = m + 2 }
    @spin if T is SharedValue { m = m + 4 }
    @spin if T is NeedsDrop { m = m + 8 }
    @spin if T is GcTrace { m = m + 16 }
    @spin if T is Send { m = m + 32 }
    @spin if T is Sync { m = m + 64 }
    @spin if T is ArenaStorable { m = m + 128 }
    @spin if T is TreeOnly { m = m + 256 }
    @spin if T is DomainBound { m = m + 512 }
    return m
}

pub fn only_live_branch<T>() -> i64 {
    @spin if T is TrivialCopy {
        return 777111
    } else {
        return 888222
    }
}

pub fn m_i64() -> i64 { return pred_mask_of<i64>() }
pub fn m_str_owned() -> i64 { return pred_mask_of<String>() }
pub fn m_heap() -> i64 { return pred_mask_of<heap i64>() }
pub fn m_gc() -> i64 { return pred_mask_of<gc Boxed>() }
pub fn m_arena() -> i64 { return pred_mask_of<arena i64>() }
pub fn m_handle_own() -> i64 { return pred_mask_of<handle(own) i64>() }
pub fn m_vec() -> i64 { return pred_mask_of<Vec<i64>>() }
pub fn m_inline_buf() -> i64 { return pred_mask_of<InlineBuf<i64, 4>>() }
pub fn m_raw() -> i64 { return pred_mask_of<raw i64>() }
pub fn m_phantom() -> i64 { return pred_mask_of<Phantom<i64>>() }
pub fn m_slice() -> i64 { return pred_mask_of<[]i64>() }
pub fn m_dyn() -> i64 { return pred_mask_of<dyn Tag>() }
pub fn m_fn() -> i64 { return pred_mask_of<fn(i64) -> i64>() }
pub fn m_dead_elim() -> i64 { return only_live_branch<i64>() }
`,
      "utf8",
    );
    const fns = [
      "m_i64",
      "m_str_owned",
      "m_heap",
      "m_gc",
      "m_arena",
      "m_handle_own",
      "m_vec",
      "m_inline_buf",
      "m_raw",
      "m_phantom",
      "m_slice",
      "m_dyn",
      "m_fn",
      "m_dead_elim",
    ];
    const r = diffSingleFileAllFns("G8", task.id, fPath, opts, {}, fns, {}, task.has32);
    if (r.status !== "pass") return { result: r };
    // 核验 C99 单态化确实消除了未命中死分支（777111 存在、888222 零生成）
    const prep = prepareCheckedCoreProgram(fPath, { targetPtrBytes: 8 });
    if (prep.totalErrors > 0) {
      return { result: { group: "G8", id: task.id, status: "fail", detail: `check 失败（${prep.totalErrors} 错）`, elapsedMs: Date.now() - t0 } };
    }
    const cg = generateC99Program(
      { files: prep.coreFiles, blueprintFiles: prep.blueprintFiles, entryBlueprintFiles: prep.entryBlueprintFiles, entryFile: fPath, targetPtrBytes: 8 },
      { entryMode: { kind: "all_fns", structuredValues: true }, gcPolicy: "cyclic", auditAlloc: true },
    );
    if (!cg.cSource.includes("777111") || cg.cSource.includes("888222")) {
      return {
        result: {
          group: "G8",
          id: task.id,
          status: "fail",
          detail: "C99 单态化未消除 @spin if 死分支（期望含 777111 且不含 888222）",
          elapsedMs: Date.now() - t0,
        },
      };
    }
    return { result: { group: "G8", id: task.id, status: "pass", detail: "10 predicates × 13 types diff + C99 dead-branch elim ok", elapsedMs: Date.now() - t0 } };
  }

  if (task.subKind === "generic_own_join_and_gc") {
    // S3-Spin-2（step0_notes #6/#7/#11）：双向非对称 own 分支汇合（i64/String/heap/自定义 drop）+ GC 活根冒烟 + 闭包/impl/trait 默认体/函数值
    const fPath = join(dir, "generic_own_join_and_gc.jn");
    writeFileSync(
      fPath,
      `pub struct GcNode {
    pub v: i64,
}

pub struct DropRec {
    pub tag: i64,
}

impl DropRec {
    pub fn drop(own self) -> void {
        val k: i64 = self.tag
    }
}

pub fn own_in_else<T>(own x: T) -> T {
    @spin if T is TrivialCopy {
        val a: T = x
        val b: T = x
        return a
    } else @spin if T is SharedValue {
        val a: T = x
        val b: T = x
        return a
    } else {
        return own x
    }
}

pub fn own_in_then<T>(own x: T) -> T {
    @spin if !(T is TrivialCopy) {
        return own x
    } else {
        val a: T = x
        val b: T = x
        return a
    }
}

pub fn asym_stmt_then_owns<T>(own x: T) -> i64 {
    var r: i64 = 0
    @spin if !(T is TrivialCopy) {
        val moved: T = own x
        r = 10
    } else {
        val a: T = x
        val b: T = x
        r = 20
    }
    return r
}

pub fn asym_stmt_else_owns<T>(own x: T) -> i64 {
    var r: i64 = 0
    @spin if T is TrivialCopy {
        val a: T = x
        val b: T = x
        r = 30
    } else {
        val moved: T = own x
        r = 40
    }
    return r
}

pub fn gc_spin_smoke<T>(x: T) -> i64 {
    val g: gc GcNode = new gc GcNode { v: 10 }
    @spin if T is GcTrace {
        val h: gc GcNode = new gc GcNode { v: g.v + 5 }
        return h.v
    } else {
        val h: gc GcNode = new gc GcNode { v: g.v + 1 }
        return h.v
    }
}

pub fn closure_and_fnval<T>(x: T) -> i64 {
    val f = fn[]() -> i64 {
        @spin if T is TrivialCopy { return 11 } else { return 22 }
    }
    return f()
}

pub struct Wrap<T> {
    pub v: T,
}

impl<T> Wrap<T> {
    pub fn kind_code(self) -> i64 {
        @spin if T is TrivialCopy { return 100 } else @spin if T is SharedValue { return 200 } else { return 300 }
    }
}

pub trait Measurable {
    fn score<U>(self, u: U) -> i64 {
        @spin if U is TrivialCopy { return 7 } else { return 8 }
    }
}

pub struct Unit {
    pub k: i64,
}

impl Measurable for Unit {}

pub fn run_own_join() -> i64 {
    val a: i64 = own_in_else<i64>(5) + own_in_then<i64>(6)
    val s1: String = "ab"
    val s2: String = own_in_else<String>(own s1)
    val s3: String = own_in_then<String>(own s2)
    val h1: heap i64 = new heap 9
    val h2: heap i64 = own_in_else<heap i64>(own h1)
    val h3: heap i64 = own_in_then<heap i64>(own h2)
    val d1: DropRec = DropRec { tag: 3 }
    val d2: DropRec = own_in_else<DropRec>(own d1)
    val d3: DropRec = own_in_then<DropRec>(own d2)
    val st1: i64 = asym_stmt_then_owns<i64>(1) + asym_stmt_then_owns<String>("x") + asym_stmt_then_owns<heap i64>(new heap 2)
    val st2: i64 = asym_stmt_else_owns<i64>(1) + asym_stmt_else_owns<String>("y") + asym_stmt_else_owns<heap i64>(new heap 3)
    return a + s3.len().as<i64>() + *h3 + d3.tag + st1 + st2
}

pub fn run_gc_and_hosts() -> i64 {
    val n: gc GcNode = new gc GcNode { v: 1 }
    val g1: i64 = gc_spin_smoke<gc GcNode>(n)
    val g2: i64 = gc_spin_smoke<i64>(4)
    val c1: i64 = closure_and_fnval<i64>(1)
    val c2: i64 = closure_and_fnval<String>("z")
    val fp: fn(i64) -> i64 = closure_and_fnval
    val c3: i64 = fp(2)
    val w1: Wrap<i64> = Wrap<i64> { v: 1 }
    val w2: Wrap<String> = Wrap<String> { v: "s" }
    val w3: Wrap<heap i64> = Wrap<heap i64> { v: new heap 1 }
    val u: Unit = Unit { k: 0 }
    return g1 + g2 + c1 + c2 + c3 + w1.kind_code() + w2.kind_code() + w3.kind_code() + u.score<i64>(1) + u.score<String>("s")
}
`,
      "utf8",
    );
    const r = diffSingleFileAllFns("G8", task.id, fPath, opts, {}, ["run_own_join", "run_gc_and_hosts"], {}, task.has32);
    return { result: r };
  }

  if (task.subKind === "const_fn_and_primitives") {
    const fPath = join(dir, "const_fn_and_primitives.jn");
    writeFileSync(
      fPath,
      `pub struct Duration {
    pub secs: i64
    pub nanos: u32
    invariant self.nanos < 1_000_000_000
}

impl Duration {
    pub const fn from_millis(ms: i64) -> Duration {
        val s: i64 = ms / 1000
        val ns: u32 = ((ms % 1000) * 1_000_000).as<u32>()
        return Duration { secs: s, nanos: ns }
    }
    const fn add_secs(mut self, delta: i64) -> void {
        self.secs = self.secs + delta
    }
}

pub enum Shape {
    Unit,
    Pair(i32, i32),
    Rect { w: i32, h: i32 },
}

const fn shape_area(s: Shape) -> i32 {
    return match s {
        Shape.Unit -> 1
        Shape.Pair(a, b) -> a + b
        Shape.Rect { w, h } -> w * h
    }
}

const fn fib(n: i32) -> i32 {
    if n <= 1 { return n }
    return fib(n - 1) + fib(n - 2)
}

const fn ilog2<T: UnsignedInt>(n: T) -> isize {
    return (sizeof<T>().as<isize>() * 8) - 1 - n.leading_zeros()
}

const fn swap_halves(s: mut []i64) -> void {
    val (left, right) = s.split_at_mut(2)
    left.swap(0, 1)
    right.swap(0, 1)
}

const fn slice_sort_sum() -> i64 {
    var arr: [4]i64 = [40, 10, 30, 20]
    swap_halves(arr.as_mut_slice())
    var total: i64 = 0
    for x in arr.as_slice() {
        total = total + x
    }
    val sub: []i64 = arr.as_slice().slice(1, 3)
    val opt_v: i64 = sub.get_opt(0) ?? -1
    val opt_oob: i64 = sub.get_opt(99) ?? 7
    return total * 100 + arr[0] + opt_v + opt_oob
}

const fn int_primitives_digest() -> u64 {
    val a: i32 = i32.MAX
    val wa: i32 = a.wrapping_add(1)
    val sa: i32 = a.saturating_add(10)
    val ca: i32 = a.checked_add(1) ?? -7
    val (oa, oflag) = a.overflowing_add(1)
    val u: u32 = 0x1234_5678
    val (wlo, whi) = u.widening_mul(0x0001_0001)
    val (cadd, cflag) = u32.MAX.carrying_add(5, true)
    val (bsub, bflag) = u32 { 2 }.borrowing_sub(5, false)
    val bs: [4]u8 = u.to_le_bytes()
    val u_rt: u32 = u32.from_le_bytes(bs)
    val be: [4]u8 = u.to_be_bytes()
    val u_be: u32 = u32.from_be_bytes(be)
    val rl: u32 = u.rotate_left(8)
    val rr: u32 = rl.rotate_right(8)
    val rb: u32 = u.reverse_bits().reverse_bits()
    val sb: u32 = u.swap_bytes().swap_bytes()
    val ua: u32 = i32.MIN.unsigned_abs()
    val cl: i32 = i32 { -50 }.wrapping_abs()
    val pop: isize = u.count_ones() + u.count_zeros() + u.leading_zeros() + u.trailing_zeros() + u.leading_ones() + u.trailing_ones()
    var acc: u64 = 0
    acc = acc.wrapping_add(wa.as<u64>())
    acc = acc.wrapping_add(sa.as<u64>())
    acc = acc.wrapping_add(ca.as<u64>())
    acc = acc.wrapping_add(oa.as<u64>())
    if oflag { acc = acc.wrapping_add(1) }
    acc = acc.wrapping_add(wlo.as<u64>()).wrapping_add(whi.as<u64>())
    acc = acc.wrapping_add(cadd.as<u64>())
    if cflag { acc = acc.wrapping_add(2) }
    acc = acc.wrapping_add(bsub.as<u64>())
    if bflag { acc = acc.wrapping_add(4) }
    acc = acc.wrapping_add(u_rt.as<u64>()).wrapping_add(u_be.as<u64>())
    acc = acc.wrapping_add(rr.as<u64>()).wrapping_add(rb.as<u64>()).wrapping_add(sb.as<u64>())
    acc = acc.wrapping_add(ua.as<u64>()).wrapping_add(cl.as<u64>()).wrapping_add(pop.as<u64>())
    return acc
}

const fn fma_f64_case() -> u64 {
    val one_plus_eps: f64 = f64.from_bits(0x3ff0_0000_0000_0001)
    val r: f64 = one_plus_eps.mul_add(one_plus_eps, -1.0)
    return r.to_bits()
}

const fn fma_f32_case() -> u32 {
    val one_plus_eps: f32 = f32.from_bits(0x3f80_0001)
    val r: f32 = one_plus_eps.mul_add(one_plus_eps, -1.0)
    return r.to_bits()
}

const fn float_non_nan_bits() -> (u64, u64, u64, u64, u32, u32) {
    val neg0: f64 = f64.from_bits(0x8000_0000_0000_0000)
    val subn: f64 = f64.from_bits(1)
    val r1: u64 = neg0.copysign(1.0).to_bits()
    val r2: u64 = f64 { 2.5 }.round().to_bits() ^ f64 { 2.5 }.round_ties_even().to_bits() ^ f64 { 3.5 }.round_ties_even().to_bits()
    val r3: u64 = f64 { -3.75 }.floor().to_bits() ^ f64 { -3.75 }.ceil().to_bits() ^ f64 { -3.75 }.trunc().to_bits() ^ f64 { -3.75 }.fract().to_bits()
    val r4: u64 = f64 { 2.0 }.sqrt().to_bits() ^ f64 { 5.0 }.clamp(1.0, 3.0).to_bits() ^ f64.INFINITY.min(subn).to_bits() ^ neg0.max(0.0).to_bits()
    val f32_sub: f32 = f32.from_bits(1)
    val f32_bs: [4]u8 = f32_sub.to_le_bytes()
    val r5: u32 = f32.from_le_bytes(f32_bs).to_bits() ^ f32 { -2.5 }.round().to_bits() ^ f32 { -2.5 }.round_ties_even().to_bits()
    val r6: u32 = f32 { 2.0 }.sqrt().to_bits() ^ f32 { -0.0 }.abs().to_bits()
    return (r1, r2, r3, r4, r5, r6)
}

const fn float_nan_f64() -> f64 {
    return f64.INFINITY - f64.INFINITY
}

const fn float_nan_f32() -> f32 {
    return f32.INFINITY - f32.INFINITY
}

const fn char_primitives_digest() -> i64 {
    val c1: char = char.from_u32(0x41) ?? 'X'
    val c2: char = char.from_u32(0xD800) ?? 'Z'
    val c3: char = '中'
    val vt: char = char.from_u32(0x0B) ?? '!'
    var n: i64 = c1.len_utf8().as<i64>() + c2.len_utf8().as<i64>() + c3.len_utf8().as<i64>()
    if c1.is_ascii() && c1.is_ascii_alphabetic() { n = n + 10 }
    if '7'.is_ascii_digit() { n = n + 20 }
    if ' '.is_ascii_whitespace() && !vt.is_ascii_whitespace() { n = n + 40 }
    return n
}

const fn dur_mut_test() -> Duration {
    var d: Duration = Duration.from_millis(1250)
    d.add_secs(3)
    return d
}

pub struct Wr<T> {
    pub v: T
}

impl<T> Wr<T> {
    pub const fn get(self) -> T {
        return self.v
    }
    pub const fn elem_bytes(self) -> usize {
        return sizeof<T>()
    }
}

const fn tuple_proj_and_min(d: u32) -> i64 {
    var tp: (i64, bool) = (5, true)
    tp.p0 += 2
    val ov_mul: (u32, bool) = d.overflowing_mul(d)
    val ov_add: (i32, bool) = i32.MAX.overflowing_add(1)
    val wm: (u32, u32) = u32 { 0x8000_0000 }.widening_mul(u32 { 4 })
    val ca: (u8, bool) = u8 { 250 }.carrying_add(u8 { 10 }, carry: true)
    val n8: i8 = -128
    val n64: i64 = -9_223_372_036_854_775_808
    var acc: i64 = tp.p0 + ov_mul.p0.as<i64>() + wm.p1.as<i64>() + ca.p0.as<i64>() + n8.as<i64>()
    if ov_mul.p1 { acc = acc + 1 }
    if ov_add.p1 { acc = acc + 2 }
    if ca.p1 { acc = acc + 4 }
    if n64 == i64.MIN { acc = acc + 8 }
    return acc
}

const MIN_DIRECT_I8: i8 = -128
const BUF_N: isize = fib(6).as<isize>()

pub fn run_const_eq_runtime() -> i64 {
    val arr: [BUF_N]u8 = [8]u8 { fill: 3 }
    val ct_fib: i32 = const { fib(10) }
    val rt_fib: i32 = fib(10)
    val ct_slice: i64 = const { slice_sort_sum() }
    val rt_slice: i64 = slice_sort_sum()
    val ct_int: u64 = const { int_primitives_digest() }
    val rt_int: u64 = int_primitives_digest()
    val ct_fma64: u64 = const { fma_f64_case() }
    val rt_fma64: u64 = fma_f64_case()
    val ct_fma32: u32 = const { fma_f32_case() }
    val rt_fma32: u32 = fma_f32_case()
    val (cf0, cf1, cf2, cf3, cf4, cf5) = const { float_non_nan_bits() }
    val (rf0, rf1, rf2, rf3, rf4, rf5) = float_non_nan_bits()
    val ct_nan64: f64 = const { float_nan_f64() }
    val rt_nan64: f64 = float_nan_f64()
    val ct_nan32: f32 = const { float_nan_f32() }
    val rt_nan32: f32 = float_nan_f32()
    val ct_ch: i64 = const { char_primitives_digest() }
    val rt_ch: i64 = char_primitives_digest()
    val ct_dur: Duration = const { dur_mut_test() }
    val rt_dur: Duration = dur_mut_test()
    val ct_sh: i32 = const { shape_area(Shape.Unit) + shape_area(Shape.Pair(3, 4)) + shape_area(Shape.Rect { w: 5, h: 6 }) }
    val rt_sh: i32 = shape_area(Shape.Unit) + shape_area(Shape.Pair(3, 4)) + shape_area(Shape.Rect { w: 5, h: 6 })
    val ct_lg: isize = const { ilog2(u64 { 1024 }) + ilog2(u32 { 64 }) }
    val rt_lg: isize = ilog2(u64 { 1024 }) + ilog2(u32 { 64 })
    val ct_tup: i64 = const { tuple_proj_and_min(3) }
    val rt_tup: i64 = tuple_proj_and_min(3)
    val ct_wr: i64 = const { Wr<i64> { v: 41 }.get() } + const { Wr<i32> { v: 1 }.elem_bytes() }.as<i64>()
    val rt_wr: i64 = Wr<i64> { v: 41 }.get() + Wr<i32> { v: 1 }.elem_bytes().as<i64>()
    val ct_n8: i8 = const { -128 }

    var ok: i64 = 0
    var fail_mask: i64 = 0
    if ct_fib == rt_fib { ok = ok + 1 } else { fail_mask = fail_mask | 1 }
    if ct_slice == rt_slice { ok = ok + 1 } else { fail_mask = fail_mask | 2 }
    if ct_int == rt_int { ok = ok + 1 } else { fail_mask = fail_mask | 4 }
    if ct_fma64 == rt_fma64 { ok = ok + 1 } else { fail_mask = fail_mask | 8 }
    if ct_fma32 == rt_fma32 { ok = ok + 1 } else { fail_mask = fail_mask | 16 }
    if cf0 == rf0 && cf1 == rf1 && cf2 == rf2 && cf3 == rf3 && cf4 == rf4 && cf5 == rf5 { ok = ok + 1 } else { fail_mask = fail_mask | 32 }
    if ct_nan64.is_nan() && rt_nan64.is_nan() && ct_nan64.to_bits() == 0x7ff8_0000_0000_0000 { ok = ok + 1 } else { fail_mask = fail_mask | 64 }
    if ct_nan32.is_nan() && rt_nan32.is_nan() && ct_nan32.to_bits() == 0x7fc0_0000 { ok = ok + 1 } else { fail_mask = fail_mask | 128 }
    if ct_ch == rt_ch { ok = ok + 1 } else { fail_mask = fail_mask | 256 }
    if ct_dur.secs == rt_dur.secs && ct_dur.nanos == rt_dur.nanos { ok = ok + 1 } else { fail_mask = fail_mask | 512 }
    if ct_sh == rt_sh { ok = ok + 1 } else { fail_mask = fail_mask | 1024 }
    if ct_lg == rt_lg { ok = ok + 1 } else { fail_mask = fail_mask | 2048 }
    if arr.len() == 8 && arr[7] == 3 { ok = ok + 1 } else { fail_mask = fail_mask | 4096 }
    if ct_tup == rt_tup && ct_wr == rt_wr && ct_wr == 45 && ct_n8 == MIN_DIRECT_I8 { ok = ok + 1 } else { fail_mask = fail_mask | 8192 }
    if fail_mask != 0 { return -fail_mask }
    return ok * 1000 + ct_fib.as<i64>() + ct_sh.as<i64>() + ct_dur.secs
}
`,
      "utf8",
    );
    const r = diffSingleFileAllFns("G8", task.id, fPath, opts, {}, ["run_const_eq_runtime"], {}, task.has32);
    return { result: r };
  }

  if (task.subKind === "const_fn_cross_module_pkg") {
    const pkgDir = join(dir, "const_pkg");
    mkdirSync(pkgDir, { recursive: true });
    writeFileSync(
      join(pkgDir, "Tapestry.toml"),
      `[package]\nname = "const_pkg"\nversion = "0.1.0"\n`,
      "utf8",
    );
    writeFileSync(
      join(pkgDir, "lib.jni"),
      `\`\`\`jenny_decl\nmodule lib\n\npub const fn calc(x: i64) -> i64\npub const PRECOMPUTED: i64 = calc(7)\n\`\`\`\n`,
      "utf8",
    );
    writeFileSync(
      join(pkgDir, "lib.jn"),
      `module lib\n\nconst SECRET: i64 = 10\n\nconst fn helper(y: i64) -> i64 {\n    return y * y + SECRET\n}\n\npub const fn calc(x: i64) -> i64 {\n    return helper(x)\n}\n`,
      "utf8",
    );
    const mainPath = join(pkgDir, "main.jn");
    writeFileSync(
      mainPath,
      `module main\nimport lib\n\nfn run_cross() -> i64 {\n    val ct: i64 = const { lib.calc(3) }\n    val rt: i64 = lib.calc(7)\n    if lib.PRECOMPUTED == rt {\n        return lib.PRECOMPUTED + ct\n    }\n    return -1\n}\n`,
      "utf8",
    );
    const r = diffSingleFileAllFns("G8", task.id, mainPath, opts, {}, ["run_cross"], {}, task.has32);
    return { result: r };
  }

  if (task.subKind === "const_fn_systematic_parity") {
    const progs = collectSystematicConstParityPrograms();
    let totalChecks = 0;
    for (const p of progs) {
      const fPath = join(dir, `${p.id}.jn`);
      writeFileSync(fPath, p.src, "utf8");
      const r = diffSingleFileAllFns(
        "G8",
        `${task.id}:${p.id}`,
        fPath,
        opts,
        {},
        ["__const_parity_entry"],
        {},
        task.has32,
      );
      if (r.status !== "pass") return { result: { ...r, id: `${task.id}:${p.id}` } };
      totalChecks += p.checkedCount;
    }
    return {
      result: {
        group: "G8",
        id: task.id,
        status: "pass",
        detail: `${progs.length} 个程序 / ${totalChecks} 条 const { f(...) } == f(...) 在 jrt 与 C99 64/32 对拍通过`,
        elapsedMs: Date.now() - t0,
      },
    };
  }

  // gc_policy_modes：同一源码分别以 forbid（裁剪 gc T 零 E0520）、rc_only、cyclic 跑双端对拍
  const fPath = join(dir, "gc_policy_spin.jn");
  writeFileSync(
    fPath,
    `struct Payload { pub v: i64 }

pub fn gc_mode_val() -> i64 {
    @spin if spin.gc_policy == "forbid" {
        val h: heap Payload = new heap Payload { v: 101 }
        return h.v
    } else @spin if spin.gc_policy == "rc_only" {
        val g: gc Payload = new gc Payload { v: 202 }
        return g.v
    } else {
        val g: gc Payload = new gc Payload { v: 303 }
        return g.v
    }
}
`,
    "utf8",
  );
  const overrides: TargetConfigOverrides = { targetOs: "linux", targetArch: "x86_64", targetEndian: "little" };
  for (const policy of ["forbid", "rc_only", "cyclic"] as const) {
    const r = diffSingleFileAllFns(
      "G8",
      `${task.id}:${policy}`,
      fPath,
      opts,
      {},
      ["gc_mode_val"],
      { gcPolicy: policy, targetOverrides: overrides },
      false,
    );
    if (r.status !== "pass") return { result: { ...r, id: task.id } };
  }
  return { result: { group: "G8", id: task.id, status: "pass", detail: "forbid/rc_only/cyclic 三档双端对拍通过", elapsedMs: Date.now() - t0 } };
}

async function runWorkerMain(): Promise<void> {
  let opts: CliOptions | null = null;
  const nmCache = { val: null as string | null };
  await new Promise<void>((resolveDone) => {
    process.on("message", (msg: WorkerReq) => {
      if (msg.type === "init") {
        opts = msg.opts;
      } else if (msg.type === "run") {
        const out = executeDiffTask(msg.task, opts!, nmCache);
        process.send!({ type: "done", idx: msg.idx, out } satisfies WorkerResp);
      } else if (msg.type === "stop") {
        resolveDone();
      }
    });
  });
  process.exit(0);
}

// ============================================================================
// 8. 主流程与报告输出
// ============================================================================

async function main(): Promise<void> {
  if (process.env.JENNY_C99_DIFF_WORKER === "1") {
    await runWorkerMain();
    return;
  }

  const tStart = Date.now();
  const opts = parseCli(process.argv.slice(2));
  const has32 = probeHost32BitSupport();

  // FC-10（Q1=A）：显式 --bits32 在不支持 32 位宿主上严格失败关闭（exit 1），杜绝静默跳过
  if (opts.bits32 && !has32) {
    console.error(
      `c99_diff 失败关闭：显式指定了 --bits32，但当前宿主（${process.platform}/${process.arch}）不支持 32 位原生编链（probeHost32BitSupport() === false）。`,
    );
    process.exit(1);
  }

  mkdirSync(opts.cacheDir, { recursive: true });
  const tmpRoot = mkdtempSync(join(tmpdir(), "jenny-c99-diff-"));
  const allResults: CaseResult[] = [];
  const filterReportByFixture: Record<string, unknown> = {};
  const expectE0109Ids = new Set<string>();
  let g5RuntimeDiffPassed = 0;
  let g5CompileOnlyDriverLimitPassed = 0;
  let g5ExemptCount = 0;

  try {
    const allTasks: DiffTask[] = [
      ...collectGroupG1Tasks(opts, has32),
      ...collectGroupG2Tasks(opts, has32),
      ...collectGroupG3Tasks(opts, tmpRoot, has32),
      ...collectGroupG4Tasks(opts, tmpRoot),
      ...collectGroupG5Tasks(opts, tmpRoot, has32),
      ...collectGroupG6Tasks(opts, tmpRoot),
      ...collectGroupG7Tasks(opts, tmpRoot),
      ...collectGroupG8SpinTasks(opts, tmpRoot, has32),
    ];

    const outs = await runTasksParallel(allTasks, opts);
    for (const o of outs) {
      allResults.push(o.result);
      if (o.g4FilterKey !== undefined) {
        filterReportByFixture[o.g4FilterKey] = o.g4FilterVal;
      }
      if (o.g5ExpectE0109Id !== undefined) {
        expectE0109Ids.add(o.g5ExpectE0109Id);
      }
      if (o.result.group === "G5") {
        if (o.result.status === "pass") g5RuntimeDiffPassed += 1;
        else if (o.result.status === "compile_only_driver_limit") g5CompileOnlyDriverLimitPassed += 1;
        else if (o.result.status === "exempt") g5ExemptCount += 1;
      }
    }

    // 汇总不变量断言：实际 exempt 集合 ⊆ EXPLICIT_EXEMPTIONS ∪ expectE0109Ids，否则失败关闭
    for (const r of [...allResults]) {
      if (r.group !== "G5" || r.status !== "exempt") continue;
      const shortId = r.id.startsWith("G5:corpus:") ? r.id.slice("G5:corpus:".length) : r.id;
      if (EXPLICIT_EXEMPTIONS[shortId] === undefined && !expectE0109Ids.has(shortId)) {
        allResults.push({
          group: "G5",
          id: `G5:exempt_invariant_violation:${shortId}`,
          status: "fail",
          detail: `未授权豁免项 ${shortId}：既不在 EXPLICIT_EXEMPTIONS 中也非 // expect: E0109 用例`,
          elapsedMs: 0,
        });
      }
    }
  } finally {
    rmTempSafe(tmpRoot);
  }

  const g4Meta: Record<string, unknown> = {
    frozenBaselineNote: "固化 01..04.ndjson 逐字节锁由 E20（tests/runtime/exec_tests.ts）守护；本门禁执行 jrt ↔ C99 四策略实时双后端对拍",
    normalizationRuleCount: GOLDEN_NORMALIZATION_RULES.length,
    perFixtureFilterCounts: filterReportByFixture,
  };

  const totalElapsedMs = Date.now() - tStart;
  const passed = allResults.filter((r) => r.status === "pass").length;
  const compileOnly = allResults.filter((r) => r.status === "compile_only_driver_limit").length;
  const exempt = allResults.filter((r) => r.status === "exempt").length;
  const failed = allResults.filter((r) => r.status === "fail");
  const bits32Status = has32 ? "NATIVE_OK" : `SKIP(${process.arch}, codegen32_ok)`;

  const byGroup = new Map<string, { pass: number; compileOnly: number; exempt: number; fail: number }>();
  for (const r of allResults) {
    const s = byGroup.get(r.group) ?? { pass: 0, compileOnly: 0, exempt: 0, fail: 0 };
    if (r.status === "pass") s.pass += 1;
    else if (r.status === "compile_only_driver_limit") s.compileOnly += 1;
    else if (r.status === "exempt") s.exempt += 1;
    else s.fail += 1;
    byGroup.set(r.group, s);
  }

  console.log(`=== C99-3 双后端黄金差分（${opts.full ? "FULL" : "E50"}，jobs=${opts.jobs}，sanitize=${opts.sanitize}，bits32_native=${bits32Status}）===`);
  for (const [grp, s] of byGroup) {
    console.log(`  ${grp}: runtime_pass=${s.pass} compile_only_driver_limit=${s.compileOnly} exempt=${s.exempt} fail=${s.fail}`);
  }
  console.log(
    `总计：runtimeDiffPassed=${passed}，compileOnlyDriverLimitPassed=${compileOnly}，exempt=${exempt}，failed=${failed.length}，耗时 ${(totalElapsedMs / 1000).toFixed(2)}s`,
  );
  console.log(`说明：固化 01..04.ndjson 逐字节锁由 E20 守护；G5 spec_corpus runtimeDiffPassed=${g5RuntimeDiffPassed}，compileOnlyDriverLimitPassed=${g5CompileOnlyDriverLimitPassed}，exempt=${g5ExemptCount}`);

  // 透明打印 G4 逐用例过滤/未对齐计数（核对补充 5）
  const perFx = (g4Meta.perFixtureFilterCounts ?? {}) as Record<string, { jrtTotalEvents: number; c99TotalEvents: number; filterCounts: GoldenFilterCounts }>;
  if (Object.keys(perFx).length > 0) {
    console.log("G4 放宽规则过滤/未对齐明细：");
    for (const [k, v] of Object.entries(perFx)) {
      console.log(
        `  ${k}: jrt_total=${v.jrtTotalEvents} c99_total=${v.c99TotalEvents}` +
          ` | audit_unaligned(jrt=${v.filterCounts.jrt.gc_safepoint_audit_unaligned},c99=${v.filterCounts.c99.gc_safepoint_audit_unaligned})` +
          ` | shadow_idem_null(jrt=${v.filterCounts.jrt.gc_shadow_filtered_idempotent_null},c99=${v.filterCounts.c99.gc_shadow_filtered_idempotent_null})` +
          ` shadow_temp(c99=${v.filterCounts.c99.gc_shadow_filtered_temp_slot})` +
          ` | comp_temp(jrt=${v.filterCounts.jrt.gc_comp_root_stack_temp},c99=${v.filterCounts.c99.gc_comp_root_stack_temp})` +
          ` comp_ht(jrt=${v.filterCounts.jrt.gc_comp_root_handle_table},c99=${v.filterCounts.c99.gc_comp_root_handle_table})` +
          ` | d433_upgrade(weak=${v.filterCounts.c99.gc_weak_upgrade_d433},retain=${v.filterCounts.c99.gc_retain_upgrade_d433})` +
          ` | d431_drop_unmanaged(jrt=${v.filterCounts.jrt.drop_event_unmanaged_d431})`,
      );
    }
  }

  if (failed.length > 0) {
    console.error(`\n❌ 失败明细（共 ${failed.length} 项）：`);
    for (const f of failed.slice(0, 30)) {
      console.error(`  FAIL [${f.id}] ${f.detail}`);
    }
    if (failed.length > 30) {
      console.error(`  ... 其余 ${failed.length - 30} 项省略（可加 --json 查看全量）`);
    }
  }

  if (opts.jsonOut !== null) {
    const outPath = resolve(opts.jsonOut);
    mkdirSync(dirname(outPath), { recursive: true });
    const payload = {
      schema_version: 1,
      mode: opts.full ? "full" : "e50",
      host: { platform: process.platform, arch: process.arch, has32BitNative: has32, bits32Status },
      options: {
        full: opts.full,
        jobs: opts.jobs,
        filter: opts.filter,
        sanitize: opts.sanitize,
        bits32: opts.bits32,
        fuzzSamples: opts.fuzzSamples,
        fuzzSeed: opts.fuzzSeed,
      },
      summary: {
        runtimeDiffPassed: passed,
        compileOnlyDriverLimitPassed: compileOnly,
        exemptCount: exempt,
        failedCount: failed.length,
        elapsedMs: totalElapsedMs,
        g5: {
          runtimeDiffPassed: g5RuntimeDiffPassed,
          compileOnlyDriverLimitPassed: g5CompileOnlyDriverLimitPassed,
          exemptCount: g5ExemptCount,
        },
        byGroup: Object.fromEntries(byGroup),
      },
      golden: g4Meta,
      explicitExemptions: EXPLICIT_EXEMPTIONS,
      failures: failed,
      cases: allResults,
    };
    writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n", "utf8");
    console.log(`JSON 报告已写入：${outPath}`);
  }

  const gccTierRc = runGccTier(opts, `runtimeDiffPassed=${passed}，compileOnlyDriverLimitPassed=${compileOnly}，exempt=${exempt}，failed=${failed.length}`);
  process.exit(failed.length > 0 || gccTierRc !== 0 ? 1 : 0);
}

/**
 * GCC 常驻档（D436 关闭条件）：Clang 默认只把不兼容指针当警告，GCC ≥ 14 当错误；只跑一个编译器时另一个的拒绝面漏测。
 * 只在默认档（regress E50 的调用方式）触发，以子进程 JENNY_CC=gcc 重跑同一默认档；返回子进程退出码（跳过时为 0）。
 */
function runGccTier(opts: CliOptions, primaryTotals: string): number {
  if (process.env.JENNY_C99_DIFF_GCC_TIER === "1") return 0; // 本身就是 GCC 档子进程
  if (process.env.JENNY_C99_DIFF_NO_GCC_TIER === "1") {
    console.log("GCC 常驻档：已由 JENNY_C99_DIFF_NO_GCC_TIER=1 关闭");
    return 0;
  }
  const defaultTier = !opts.full && opts.filter === null && !opts.sanitize && !opts.bits32 && opts.fuzzSamples === 0 && opts.jsonOut === null;
  const envCc = (process.env.JENNY_CC ?? "").trim();
  if (!defaultTier || envCc !== "") return 0;
  let primaryCc = "";
  try {
    primaryCc = detectC99Toolchain().cc;
  } catch {
    return 0; // 主档已因无编译器失败关闭
  }
  if (primaryCc === "gcc") return 0;
  const probe = spawnSync("gcc", ["--version"], { encoding: "utf8" });
  if (probe.status !== 0) {
    console.log(`E50 主档 ${primaryCc}：${primaryTotals}；GCC 常驻档：跳过（宿主未探测到 gcc）`);
    return 0;
  }
  console.log(`\n=== GCC 常驻档（D436）：JENNY_CC=gcc 重跑默认档（${(probe.stdout || "").split(/\r?\n/)[0]?.trim() ?? "gcc"}）===`);
  const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...getCompileCacheEnv(), JENNY_CC: "gcc", JENNY_C99_DIFF_GCC_TIER: "1" },
  });
  const rc = child.status ?? 1;
  // 末行供 regress 摘要列读取：同时给出主档实测与 GCC 档结论
  console.log(`E50 主档 ${primaryCc}：${primaryTotals}；GCC 常驻档：${rc === 0 ? "通过" : `失败（退出码 ${rc}）`}`);
  return rc;
}

main().catch((err) => {
  console.error(`c99_diff 未捕获异常：${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exit(1);
});
