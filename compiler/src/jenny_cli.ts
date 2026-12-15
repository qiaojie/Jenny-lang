// ============================================================================
// jenny_cli —— Spinning Jenny 编译器统一 CLI 实现（零顶层副作用）
//
// `src/jenny.ts` 为薄 CLI 入口，无条件调用 `runJennyCli(process.argv.slice(2))`。
// 同步子命令（parse、check、run、type-terms、diag-*、attr-*、builtin-*、help）
// 同时通过 `runJennySync(argv)` 暴露给测试进程内复用，避免重复 Node 冷启动。
// ============================================================================

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { repoRoot, syncArtifacts, checkArtifacts } from "./grammar/ebnf_sync.ts";
import { checkRegistry, syncRegistry, REGISTRY_GEN_REL } from "./diagnostics/registry_sync.ts";
import { checkAttrRegistry, syncAttrRegistry, ATTR_GEN_REL } from "./attributes/registry_sync.ts";
import { checkBuiltins, syncBuiltins, BUILTIN_AST_GEN_REL, BUILTIN_DOC_REL, BUILTIN_GEN_REL, BUILTIN_JNI_DIR_REL, BUILTIN_JNI_FILES } from "./sema/builtin_sync.ts";
import { countNodeKinds, type ModuleFile } from "./frontend/surface_ast.ts";
import { renderSpan } from "./frontend/span.ts";
import { exportFileTerms } from "./frontend/term_export.ts";
import { collectDecls, drive, load, parseSource, runOne, type TestOutcome } from "./backend/js/run.ts";
import {
  buildC99Binary,
  C99CodegenError,
  C99UnsupportedError,
  dumpLowerSummary,
  generateC99Program,
  runC99Binary,
  runC99BlueprintTests,
  type C99EntryMode,
} from "./backend/c99/index.ts";
import { LowerUnsupportedError, type GcGuardAuditReport } from "./backend/lower/index.ts";
import type { GcAuditMode } from "../runtime/gc_rt.ts";
import type { GoldenStreamHeader } from "../runtime/golden_stream.ts";
import { isValidGcPolicy, loadPackage, reachableModules, type GcPolicy, type LoadedPackage } from "./module/package.ts";
import {
  isValidBuildProfile,
  isValidTargetArch,
  isValidTargetEndian,
  isValidTargetOs,
  parseTargetTriple,
  resolveTargetConfig,
  type BuildProfile,
  type TargetArch,
  type TargetConfigOverrides,
  type TargetEndian,
  type TargetOs,
} from "./sema/target_config.ts";
import { entryFilePathsOf } from "./resolve/stamp_package.ts";
import { resolveEffectiveGcPolicy } from "./verify/gc/gc_policy.ts";
import {
  frontendRun,
  frontendRunAll,
  prepareCheckedCoreProgram,
  siblingPath,
  toFileSpan,
  type CliDiagnostic,
  type GcPolicyOptions,
  type SpinWeaveOptions,
} from "./check_file.ts";
import type { ModuleFile as CoreModuleFile } from "./core/ast.ts";
import { parseErrorCode } from "./frontend/forbid.ts";

const USAGE = `jenny —— Spinning Jenny 编译器 CLI

用法：
  node src/jenny.ts grammar-sync    解析附录 A EBNF 真值源，重新生成
                                    语法表 / GRAMMAR_CHECKLIST / syntax 注册表（幂等）
  node src/jenny.ts grammar-check   四方一致性校验（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物）
                                    + 注册表 covers 交叉校验；漂移或缺失即非零退出
  node src/jenny.ts diag-sync       解析诊断码注册表（next/08），重新生成 registry.gen.ts（幂等）
  node src/jenny.ts diag-check      注册表自洽 + 生成物一致 + 编译器全名已登记 +
                                    规范正文的码与全名和注册表一致；问题即非零退出
  node src/jenny.ts attr-sync       解析属性登记表（next/09），重新生成 attributes/registry.gen.ts（幂等）
  node src/jenny.ts attr-check      登记表自洽 + 生成物一致 + 规范代码块中的 @名字 均已登记
  node src/jenny.ts builtin-sync    解析手改真值源 library/builtin/*.jni，生成 sema/builtins.gen.ts、sema/builtins_ast.gen.ts 并回填 next/10 汇总表
  node src/jenny.ts builtin-check   内建蓝图（library/builtin/*.jni）零错误解析 + Schema/builtin_op/drops/FaultCode 校验 + builtins.gen.ts / builtins_ast.gen.ts / next/10 一致
  node src/jenny.ts parse <file>    解析单个 .jn / .jni（jenny_decl/jenny_test 双区），
                                    打印 AST 摘要与诊断；--ai-json 输出机器可读 JSON；
                                    默认启用 deferred 门禁（E0109），--allow-vnext 旁路
  node src/jenny.ts check <file>    在 parse 之上跑直线所有权，以及 E0104/E0107/E0108。
                                    同目录同茎的 .jni 与 .jn 会配对。
                                    带 E0105 的段跳过语义，避免在残缺 AST 上误报；
                                    支持 --gc-policy=<cyclic|rc_only|forbid>、--allow-gc-self-cycles、--target-bits=<32|64>、
                                    --target=<triple>、--target-os=<linux|macos|windows|wasi|freebsd|freestanding>、
                                    --target-arch=<x86_64|x86|aarch64|arm|riscv64|wasm32>、--target-endian=<little|big>、
                                    --build-profile=<debug|release|test> 与 --release
  node src/jenny.ts build <file>    C99 原生编译（C99-2a）：先跑 check，通过后生成纯 ISO C11 并链接原生二进制；
                                    支持 -o <out>、--release、--target-bits=<32|64>、--target=<triple>、--cc=<cc>、
                                    --dump-lower、--emit-c[=<dir>]、--no-line-directives、--rt-audit=alloc、
                                    --gc-audit=stress、--golden-events、--sanitize=<asan,ubsan,lsan>、--cache-dir=<dir>
  node src/jenny.ts test <file>     运行配对 .jni 蓝图测试（默认 --backend=js 走 jrt，支持 --backend=c99 走原生 C99 编译运行）；
                                    支持与 build 相同的原生编译与审计选项，以及 --json 输出
  node src/jenny.ts run <file>      参考执行（默认 --backend=js；支持 --backend=c99 走原生 C99 编译运行）：先跑 check，有错误即拒绝执行、非零退出；
                                    支持 --gc-policy=<cyclic|rc_only|forbid> 与 --allow-gc-self-cycles（透传前置 check）。
                                    通过后生成 JS，在审计运行时上执行，判定内存违例。
                                    默认运行蓝图测试；--fn <名> 自动驱动指定自由函数；--all 驱动
                                    全部自由函数（--backend=c99 --all 逐函数隔离可恢复故障并输出汇总，
                                    任一函数故障即非零退出）；同目录同茎的 .jni 与 .jn 合并装载。任何一项不是
                                    pass（违例、泄漏、失败、故障、超时、不可执行、类型混淆），或有
                                    不可执行的声明，即非零退出；--json 输出机器可读结果，其中
                                    check 字段为 passed / failed（未执行）/ skipped（--unchecked）。
                                    --strict-handles：轻微级事件（主柄析构撞存活 guard）按可恢复级故障处置（CI 用）。
                                    --strict-gc-cycles：rc_only 域结束检出残余强环（GC_CYCLE_LEAK_DETECTED）时先清理再判测试失败（CI 用）。
                                    --gc-audit=<off|normal|stress>：覆盖运行期 GC 审计档位（默认 normal）。
                                    --gc-guard-audit：按确定性源码位置输出 GC 隐式守卫点位表（加 --json 写入严格 JSON）。
                                    --golden-events[=<out.ndjson>]：记录并导出黄金事件流 v1（写文件或标准输出）。
                                    --profile：开启 jrt 旁路抽象机操作计数（T1/T2 参考指标，加 --json 输出完整报告）。
                                    --unchecked：内部入口，跳过 check 把程序直接送进 jrt（验收、
                                    工具把反例送进运行时用），结果不代表程序合法
  node src/jenny.ts type-terms <file...>
                                    规范化类型项导出（命名统一 N1）：按段列出存储/引用
                                    构造位点的拼写无关语义项；--json 输出机器可读 JSON
  node src/jenny.ts verify <file>   独立形式化验证通道（按需懒加载 src/fv/index.ts；
                                    当前 FVM-1 占位入口返回退出码 2，求解核排期 FVM-2）
  node src/jenny.ts help            打印本说明
`;

// ---------------------------------------------------------------------------
// parse / check 子命令（检查内核在 check_file.ts——工具进程内复用同一入口）
// ---------------------------------------------------------------------------

function declSummary(ast: ModuleFile): string {
  const names = ast.items.map((d) => {
    const rec = d as unknown as Record<string, unknown>;
    const name = typeof rec.name === "string" ? ` ${rec.name}` : "";
    return `${d.kind}${name}`;
  });
  const head = ast.module ? [`ModuleDecl ${ast.module.path.join(".")}`] : [];
  return [...head, ...names].join("; ");
}

function showMessage(d: CliDiagnostic): string {
  if (d.code !== null && !d.message.includes(d.code)) return `[${d.code}] ${d.message}`;
  return d.message;
}

function printRelatedSpans(d: CliDiagnostic, spunLines?: ReadonlyMap<string, readonly string[]>): void {
  if (d.related === undefined || d.related.length === 0) return;
  for (const r of d.related) {
    console.error(`  -> ${r.label}（${r.span.file}:${r.span.startLine}:${r.span.startCol}）`);
    const lines =
      spunLines?.get(r.span.file) ??
      (existsSync(r.span.file) ? readFileSync(r.span.file, "utf8").split(/\r?\n/) : undefined);
    if (lines !== undefined && r.span.startLine >= 1 && r.span.startLine <= lines.length) {
      console.error(`     ${r.span.startLine} | ${lines[r.span.startLine - 1]}`);
    }
  }
}

/** 打印前端诊断（`check` 与 `run` 的检查前置共用）；`summary` 为真时连同各段摘要一起打印 */
function printDiagnostics(
  file: string,
  res: Pick<ReturnType<typeof frontendRun>, "current" | "paired" | "spunLines">,
  summary: boolean,
): void {
  const { current, paired, spunLines } = res;
  for (const fd of current.fenceDiags) {
    console.error(`✗ [围栏] ${fd.message}（${fd.file}:${fd.line}）`);
  }
  for (const o of current.segs) {
    if (summary) {
      const label = o.segment.fenceKind === "jn" ? file : `${file}#${o.segment.fenceKind}`;
      const kinds = countNodeKinds(o.ast);
      const nodeTotal = [...kinds.values()].reduce((a, b) => a + b, 0);
      console.log(`段 ${label}（lineOffset=${o.segment.lineOffset}）：${o.ast.items.length} 顶层声明，${nodeTotal} AST 节点，${o.diagnostics.length} 诊断`);
      console.log(`  声明：${declSummary(o.ast) || "（无）"}`);
    }
    for (const d of o.diagnostics) {
      const span = toFileSpan(d.span, o.segment);
      console.error(renderSpan(current.lines, span, showMessage(d)));
      printRelatedSpans(d, spunLines);
      if (d.fixRecipe !== null) console.error(`  = 修复建议：${d.fixRecipe}`);
    }
  }
  for (const p of paired) {
    console.error(renderSpan(p.lines, p.diag.span, showMessage(p.diag)));
    printRelatedSpans(p.diag, spunLines);
    if (p.diag.fixRecipe !== null) console.error(`  = 修复建议：${p.diag.fixRecipe}`);
  }
}

type ParsedGcCli =
  | { readonly ok: true; readonly opts: GcPolicyOptions; readonly consumed: ReadonlySet<number> }
  | { readonly ok: false; readonly error: string };

/**
 * 解析 `--gc-policy=<mode>`（兼容 `--gc-policy <mode>`）与 `--allow-gc-self-cycles`（surface/02 §4.3 第 4 条）。
 * 非法或缺失取值按现有 CLI 参数错误做法返回失败，不静默回退。
 */
function parseGcPolicyCliArgs(args: readonly string[]): ParsedGcCli {
  let gcPolicy: GcPolicy | undefined;
  let allowGcSelfCycles: boolean | undefined;
  const consumed = new Set<number>();
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (a === "--allow-gc-self-cycles") {
      allowGcSelfCycles = true;
      consumed.add(i);
      continue;
    }
    if (a === "--gc-policy") {
      const next = args[i + 1];
      if (next === undefined || next.startsWith("--")) {
        return { ok: false, error: "参数错误：--gc-policy 缺少取值（仅允许 cyclic、rc_only 或 forbid）" };
      }
      if (!isValidGcPolicy(next)) {
        return { ok: false, error: `参数错误：--gc-policy 取值 "${next}" 非法（仅允许 cyclic、rc_only 或 forbid）` };
      }
      gcPolicy = next;
      consumed.add(i);
      consumed.add(i + 1);
      i += 1;
      continue;
    }
    if (a.startsWith("--gc-policy=")) {
      const val = a.slice("--gc-policy=".length);
      if (!isValidGcPolicy(val)) {
        return { ok: false, error: `参数错误：--gc-policy 取值 "${val}" 非法（仅允许 cyclic、rc_only 或 forbid）` };
      }
      gcPolicy = val;
      consumed.add(i);
      continue;
    }
  }
  const opts: GcPolicyOptions = {
    ...(gcPolicy !== undefined ? { gcPolicy } : {}),
    ...(allowGcSelfCycles !== undefined ? { allowGcSelfCycles } : {}),
  };
  return { ok: true, opts, consumed };
}

type ParsedTargetCli =
  | {
      readonly ok: true;
      readonly targetPtrBytes: 4 | 8;
      readonly explicitPtrBytes: boolean;
      readonly targetTriple: string | undefined;
      readonly targetOs: TargetOs | undefined;
      readonly targetArch: TargetArch | undefined;
      readonly targetEndian: TargetEndian | undefined;
      readonly buildProfile: BuildProfile | undefined;
      readonly release: boolean;
      readonly overrides: TargetConfigOverrides;
      readonly consumed: ReadonlySet<number>;
    }
  | { readonly ok: false; readonly error: string };

function parseTargetCliArgs(
  args: readonly string[],
  gcOpts?: GcPolicyOptions,
  defaultProfile?: BuildProfile,
): ParsedTargetCli {
  let targetPtrBytes: 4 | 8 = 8;
  let explicitPtrBytes = false;
  let targetTriple: string | undefined;
  let targetOs: TargetOs | undefined;
  let targetArch: TargetArch | undefined;
  let targetEndian: TargetEndian | undefined;
  let buildProfile: BuildProfile | undefined;
  let release = false;
  const consumed = new Set<number>();

  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (a === "--release") {
      release = true;
      consumed.add(i);
      continue;
    }
    if (a === "--target-bits") {
      const next = args[i + 1];
      if (next !== "32" && next !== "64") {
        return { ok: false, error: `参数错误：--target-bits 仅允许 32 或 64（收到 "${next ?? ""}"）` };
      }
      targetPtrBytes = next === "32" ? 4 : 8;
      explicitPtrBytes = true;
      consumed.add(i);
      consumed.add(i + 1);
      i += 1;
      continue;
    }
    if (a.startsWith("--target-bits=")) {
      const val = a.slice("--target-bits=".length);
      if (val !== "32" && val !== "64") {
        return { ok: false, error: `参数错误：--target-bits 仅允许 32 或 64（收到 "${val}"）` };
      }
      targetPtrBytes = val === "32" ? 4 : 8;
      explicitPtrBytes = true;
      consumed.add(i);
      continue;
    }
    if (a === "--target") {
      const next = args[i + 1];
      if (next === undefined || next.startsWith("--")) {
        return { ok: false, error: "参数错误：--target 缺少目标三元组" };
      }
      targetTriple = next;
      consumed.add(i);
      consumed.add(i + 1);
      i += 1;
      continue;
    }
    if (a.startsWith("--target=")) {
      const val = a.slice("--target=".length);
      if (val === "") return { ok: false, error: "参数错误：--target= 缺少目标三元组" };
      targetTriple = val;
      consumed.add(i);
      continue;
    }
    if (a === "--target-os") {
      const next = args[i + 1];
      if (next === undefined || !isValidTargetOs(next)) {
        return { ok: false, error: `参数错误：--target-os 取值 "${next ?? ""}" 非法（仅允许 linux、macos、windows、wasi、freebsd 或 freestanding）` };
      }
      targetOs = next;
      consumed.add(i);
      consumed.add(i + 1);
      i += 1;
      continue;
    }
    if (a.startsWith("--target-os=")) {
      const val = a.slice("--target-os=".length);
      if (!isValidTargetOs(val)) {
        return { ok: false, error: `参数错误：--target-os 取值 "${val}" 非法（仅允许 linux、macos、windows、wasi、freebsd 或 freestanding）` };
      }
      targetOs = val;
      consumed.add(i);
      continue;
    }
    if (a === "--target-arch") {
      const next = args[i + 1];
      if (next === undefined || !isValidTargetArch(next)) {
        return { ok: false, error: `参数错误：--target-arch 取值 "${next ?? ""}" 非法（仅允许 x86_64、x86、aarch64、arm、wasm32 或 riscv64）` };
      }
      targetArch = next;
      consumed.add(i);
      consumed.add(i + 1);
      i += 1;
      continue;
    }
    if (a.startsWith("--target-arch=")) {
      const val = a.slice("--target-arch=".length);
      if (!isValidTargetArch(val)) {
        return { ok: false, error: `参数错误：--target-arch 取值 "${val}" 非法（仅允许 x86_64、x86、aarch64、arm、wasm32 或 riscv64）` };
      }
      targetArch = val;
      consumed.add(i);
      continue;
    }
    if (a === "--target-endian") {
      const next = args[i + 1];
      if (next === undefined || !isValidTargetEndian(next)) {
        return { ok: false, error: `参数错误：--target-endian 取值 "${next ?? ""}" 非法（仅允许 little 或 big）` };
      }
      targetEndian = next;
      consumed.add(i);
      consumed.add(i + 1);
      i += 1;
      continue;
    }
    if (a.startsWith("--target-endian=")) {
      const val = a.slice("--target-endian=".length);
      if (!isValidTargetEndian(val)) {
        return { ok: false, error: `参数错误：--target-endian 取值 "${val}" 非法（仅允许 little 或 big）` };
      }
      targetEndian = val;
      consumed.add(i);
      continue;
    }
    if (a === "--build-profile") {
      const next = args[i + 1];
      if (next === undefined || !isValidBuildProfile(next)) {
        return { ok: false, error: `参数错误：--build-profile 取值 "${next ?? ""}" 非法（仅允许 debug、release 或 test）` };
      }
      buildProfile = next;
      consumed.add(i);
      consumed.add(i + 1);
      i += 1;
      continue;
    }
    if (a.startsWith("--build-profile=")) {
      const val = a.slice("--build-profile=".length);
      if (!isValidBuildProfile(val)) {
        return { ok: false, error: `参数错误：--build-profile 取值 "${val}" 非法（仅允许 debug、release 或 test）` };
      }
      buildProfile = val;
      consumed.add(i);
      continue;
    }
  }

  if (targetTriple !== undefined && explicitPtrBytes) {
    const parsed = parseTargetTriple(targetTriple);
    if (parsed.ptrBytes !== undefined && parsed.ptrBytes !== targetPtrBytes) {
      return {
        ok: false,
        error: `参数冲突：--target=${targetTriple} 推导指针宽度为 ${parsed.ptrBytes * 8}-bit，与 --target-bits=${targetPtrBytes * 8} 矛盾`,
      };
    }
  }

  const overrides: TargetConfigOverrides = {
    ...(gcOpts ?? {}),
    ...(targetTriple !== undefined ? { targetTriple } : {}),
    ...(targetOs !== undefined ? { targetOs } : {}),
    ...(targetArch !== undefined ? { targetArch } : {}),
    ...(targetEndian !== undefined ? { targetEndian } : {}),
    ...(buildProfile !== undefined ? { buildProfile } : {}),
    ...(release ? { release: true } : {}),
    ...(defaultProfile !== undefined ? { defaultProfile } : {}),
    ...(explicitPtrBytes ? { explicitPtrBytes: true } : {}),
  };

  return {
    ok: true,
    targetPtrBytes,
    explicitPtrBytes,
    targetTriple,
    targetOs,
    targetArch,
    targetEndian,
    buildProfile,
    release,
    overrides,
    consumed,
  };
}

type ParsedC99Cli =
  | {
      readonly ok: true;
      readonly backend: "js" | "c99" | undefined;
      readonly targetPtrBytes: 4 | 8;
      readonly targetTriple: string | undefined;
      readonly targetOverrides: TargetConfigOverrides;
      readonly cc: string | undefined;
      readonly outputPath: string | undefined;
      readonly release: boolean;
      readonly dumpLower: boolean;
      readonly emitC: boolean;
      readonly emitCDir: string | null;
      readonly noLineDirectives: boolean;
      readonly rtAuditAlloc: boolean;
      readonly sanitize: readonly string[];
      readonly cacheDir: string | undefined;
      readonly emitSpun: boolean | undefined;
      readonly consumed: ReadonlySet<number>;
    }
  | { readonly ok: false; readonly error: string };

function parseC99CliArgs(
  args: readonly string[],
  gcOpts?: GcPolicyOptions,
  defaultProfile?: BuildProfile,
): ParsedC99Cli {
  const tb = parseTargetCliArgs(args, gcOpts, defaultProfile);
  if (!tb.ok) return tb;
  let backend: "js" | "c99" | undefined;
  let cc: string | undefined;
  let outputPath: string | undefined;
  let dumpLower = false;
  let emitC = false;
  let emitCDir: string | null = null;
  let noLineDirectives = false;
  let rtAuditAlloc = false;
  const sanitize: string[] = [];
  let cacheDir: string | undefined;
  let emitSpun: boolean | undefined;
  const consumed = new Set<number>(tb.consumed);

  for (let i = 0; i < args.length; i += 1) {
    if (consumed.has(i)) continue;
    const a = args[i]!;
    if (a === "--emit-spun") { emitSpun = true; consumed.add(i); continue; }
    if (a === "--no-emit-spun") { emitSpun = false; consumed.add(i); continue; }
    if (a === "--dump-lower") { dumpLower = true; consumed.add(i); continue; }
    if (a === "--no-line-directives") { noLineDirectives = true; consumed.add(i); continue; }
    if (a === "--emit-c") { emitC = true; consumed.add(i); continue; }
    if (a.startsWith("--emit-c=")) {
      const dir = a.slice("--emit-c=".length);
      if (dir === "") return { ok: false, error: "参数错误：--emit-c= 后须提供输出目录路径" };
      emitC = true;
      emitCDir = dir;
      consumed.add(i);
      continue;
    }
    if (a === "--backend") {
      const next = args[i + 1];
      if (next !== "js" && next !== "c99") return { ok: false, error: `参数错误：--backend 仅允许 js 或 c99（收到 "${next ?? ""}"）` };
      backend = next;
      consumed.add(i); consumed.add(i + 1); i += 1; continue;
    }
    if (a.startsWith("--backend=")) {
      const val = a.slice("--backend=".length);
      if (val !== "js" && val !== "c99") return { ok: false, error: `参数错误：--backend 仅允许 js 或 c99（收到 "${val}"）` };
      backend = val;
      consumed.add(i); continue;
    }
    if (a === "-o" || a === "--out") {
      const next = args[i + 1];
      if (next === undefined || next.startsWith("-")) return { ok: false, error: `参数错误：${a} 缺少输出文件路径` };
      outputPath = next;
      consumed.add(i); consumed.add(i + 1); i += 1; continue;
    }
    if (a.startsWith("--out=")) {
      const val = a.slice("--out=".length);
      if (val === "") return { ok: false, error: "参数错误：--out= 缺少输出文件路径" };
      outputPath = val;
      consumed.add(i); continue;
    }
    if (a === "--cc") {
      const next = args[i + 1];
      if (next === undefined || next.startsWith("--")) return { ok: false, error: "参数错误：--cc 缺少编译器路径" };
      cc = next;
      consumed.add(i); consumed.add(i + 1); i += 1; continue;
    }
    if (a.startsWith("--cc=")) {
      cc = a.slice("--cc=".length);
      consumed.add(i); continue;
    }
    if (a === "--rt-audit") {
      const next = args[i + 1];
      if (next !== "alloc") return { ok: false, error: `参数错误：--rt-audit 仅支持 alloc（收到 "${next ?? ""}"）` };
      rtAuditAlloc = true;
      consumed.add(i); consumed.add(i + 1); i += 1; continue;
    }
    if (a.startsWith("--rt-audit=")) {
      const val = a.slice("--rt-audit=".length);
      if (val !== "alloc") return { ok: false, error: `参数错误：--rt-audit 仅支持 alloc（收到 "${val}"）` };
      rtAuditAlloc = true;
      consumed.add(i); continue;
    }
    if (a === "--sanitize") {
      const next = args[i + 1];
      if (next === undefined || next.startsWith("--")) return { ok: false, error: "参数错误：--sanitize 缺少取值" };
      sanitize.push(next);
      consumed.add(i); consumed.add(i + 1); i += 1; continue;
    }
    if (a.startsWith("--sanitize=")) {
      sanitize.push(a.slice("--sanitize=".length));
      consumed.add(i); continue;
    }
    if (a === "--cache-dir") {
      const next = args[i + 1];
      if (next === undefined || next.startsWith("--")) return { ok: false, error: "参数错误：--cache-dir 缺少路径" };
      cacheDir = next;
      consumed.add(i); consumed.add(i + 1); i += 1; continue;
    }
    if (a.startsWith("--cache-dir=")) {
      cacheDir = a.slice("--cache-dir=".length);
      consumed.add(i); continue;
    }
  }

  return {
    ok: true,
    backend,
    targetPtrBytes: tb.targetPtrBytes,
    targetTriple: tb.targetTriple,
    targetOverrides: tb.overrides,
    cc,
    outputPath,
    release: tb.release,
    dumpLower,
    emitC,
    emitCDir,
    noLineDirectives,
    rtAuditAlloc,
    sanitize,
    cacheDir,
    emitSpun,
    consumed,
  };
}

function cmdFrontend(args: readonly string[], cmd: "parse" | "check"): number {
  const usageLine = `用法：node src/jenny.ts ${cmd} <file.jn|.jni>... [--ai-json] [--allow-vnext] [--gc-policy=<cyclic|rc_only|forbid>] [--allow-gc-self-cycles] [--target-bits=<32|64>] [--target=<triple>] [--target-os=<linux|macos|windows|wasi|freebsd|freestanding>] [--target-arch=<arch>] [--target-endian=<little|big>] [--build-profile=<debug|release|test>] [--release]`;
  const gcCli = parseGcPolicyCliArgs(args);
  if (!gcCli.ok) {
    console.error(gcCli.error);
    console.error(usageLine);
    return 1;
  }
  const tbCli = parseTargetCliArgs(args, gcCli.opts);
  if (!tbCli.ok) {
    console.error(tbCli.error);
    console.error(usageLine);
    return 1;
  }
  const files = args.filter((a, i) => !gcCli.consumed.has(i) && !tbCli.consumed.has(i) && !a.startsWith("--"));
  const aiJson = args.includes("--ai-json");
  const allowVnext = args.includes("--allow-vnext");
  const emitSpun = args.includes("--emit-spun") && !args.includes("--no-emit-spun");
  const spinWeaveOpts: SpinWeaveOptions = { emitSpunToDisk: emitSpun };
  if (files.length === 0) {
    console.error(usageLine);
    return 1;
  }
  const results = files.length === 1
    ? [frontendRun(files[0]!, cmd === "check", allowVnext, gcCli.opts, undefined, tbCli.targetPtrBytes, tbCli.overrides, spinWeaveOpts)]
    : frontendRunAll(files, cmd === "check", allowVnext, gcCli.opts, undefined, tbCli.targetPtrBytes, tbCli.overrides, spinWeaveOpts);
  const toJsonObj = (r: ReturnType<typeof frontendRun>) => ({
    file: r.file,
    fenceDiagnostics: r.current.fenceDiags,
    segments: r.current.segs.map((o) => ({
      fenceKind: o.segment.fenceKind,
      lineOffset: o.segment.lineOffset,
      topLevelDecls: o.ast.items.length,
      decls: declSummary(o.ast),
      nodeKinds: Object.fromEntries(countNodeKinds(o.ast)),
      diagnostics: o.diagnostics.map((d) => ({
        message: d.message,
        code: d.code,
        fixRecipe: d.fixRecipe,
        span: toFileSpan(d.span, o.segment),
        ...(d.related !== undefined && d.related.length > 0 ? { related: d.related } : {}),
      })),
    })),
    pairedDiagnostics: r.paired.map((p) => ({
      message: p.diag.message,
      code: p.diag.code,
      fixRecipe: p.diag.fixRecipe,
      span: p.diag.span,
      ...(p.diag.related !== undefined && p.diag.related.length > 0 ? { related: p.diag.related } : {}),
    })),
    diagnosticCount: r.totalDiags,
    errorCount: r.errors,
    warningCount: r.warnings,
  });
  const totalDiags = results.reduce((n, r) => n + r.totalDiags, 0);
  const warnings = results.reduce((n, r) => n + r.warnings, 0);
  const errors = results.reduce((n, r) => n + r.errors, 0);

  if (aiJson) {
    console.log(
      JSON.stringify(
        results.length === 1 ? toJsonObj(results[0]!) : { files: results.map(toJsonObj), diagnosticCount: totalDiags, errorCount: errors, warningCount: warnings },
        null,
        2,
      ),
    );
    return errors > 0 ? 1 : 0;
  }

  for (const r of results) printDiagnostics(r.file, { current: r.current, paired: r.paired, spunLines: r.spunLines }, true);
  if (totalDiags === 0) {
    console.log(`${cmd}：零诊断通过。`);
    return 0;
  }
  if (errors === 0) {
    console.log(`${cmd}：通过，${warnings} 条警告。`);
    return 0;
  }
  console.error(`${cmd}：共 ${totalDiags} 条诊断（${errors} 错误，${warnings} 警告）。`);
  return 1;
}

// ---------------------------------------------------------------------------
// run 子命令（M2b-1 参考执行）
// ---------------------------------------------------------------------------

/** `run` 的结果里不算通过的种类：除 `pass` 外全部（台账 D59：故障、超时、不可执行、类型混淆此前不计入，命令行把它们报成成功） */
export const RUN_NOT_PASS: readonly TestOutcome["kind"][] = ["violation", "leak", "fail", "fault", "timeout", "unrunnable", "illtyped"];

/** 收集 jenny run 要装进 VM 的全部文件（入口、配对、导入闭包内全部可达模块及其配对），供前置 check 与装载共用（台账 D324，设计卡 FC-6） */
export function collectRunFiles(
  entryFile: string,
  targetPtrBytes: 4 | 8 = 8,
  targetOverrides?: TargetConfigOverrides,
): { readonly files: string[]; readonly pkg: LoadedPackage | null } {
  const files: string[] = [];
  const seen = new Set<string>();
  const add = (p: string | null | undefined): void => {
    if (p == null) return;
    const abs = resolve(p);
    if (seen.has(abs)) return;
    seen.add(abs);
    files.push(p);
  };
  add(entryFile);
  const sib = siblingPath(entryFile);
  if (sib !== null && existsSync(sib)) add(sib);
  const pkg = existsSync(entryFile) ? loadPackage(entryFile, targetPtrBytes, targetOverrides) : null;
  if (pkg !== null) {
    for (const m of reachableModules(pkg)) {
      add(m.path);
      if (m.bpPath != null && existsSync(m.bpPath)) add(m.bpPath);
      if (m.implPath != null && existsSync(m.implPath)) add(m.implPath);
      const msib = siblingPath(m.path);
      if (msib !== null && existsSync(msib)) add(msib);
    }
  }
  return { files, pkg };
}

type ParsedGcRunCli =
  | {
      readonly ok: true;
      readonly gcAuditMode: GcAuditMode | undefined;
      readonly gcGuardAudit: boolean;
      readonly goldenEvents: boolean;
      readonly goldenEventsPath: string | null;
      readonly strictGcCycles: boolean;
      readonly consumed: ReadonlySet<number>;
    }
  | { readonly ok: false; readonly error: string };

function isValidGcAuditMode(v: string): v is GcAuditMode {
  return v === "off" || v === "normal" || v === "stress";
}

/**
 * 解析 `run` 子命令的 S2.6 / S2.7 GC 运行期选项：
 *   --gc-audit=<off|normal|stress>（兼容空格分隔）
 *   --gc-guard-audit
 *   --golden-events[=<out.ndjson>]
 *   --strict-gc-cycles
 * （FC-S272-2：Release 模拟开关绝不进 CLI）
 */
function parseGcRunCliArgs(args: readonly string[]): ParsedGcRunCli {
  let gcAuditMode: GcAuditMode | undefined;
  let gcGuardAudit = false;
  let goldenEvents = false;
  let goldenEventsPath: string | null = null;
  let strictGcCycles = false;
  const consumed = new Set<number>();
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (a === "--strict-gc-cycles") {
      strictGcCycles = true;
      consumed.add(i);
      continue;
    }
    if (a === "--gc-guard-audit") {
      gcGuardAudit = true;
      consumed.add(i);
      continue;
    }
    if (a === "--golden-events") {
      goldenEvents = true;
      consumed.add(i);
      continue;
    }
    if (a.startsWith("--golden-events=")) {
      const p = a.slice("--golden-events=".length);
      if (p === "") {
        return { ok: false, error: "--golden-events= 后须提供输出文件路径" };
      }
      goldenEvents = true;
      goldenEventsPath = p;
      consumed.add(i);
      continue;
    }
    if (a === "--gc-audit") {
      const next = args[i + 1];
      if (next === undefined || next.startsWith("--")) {
        return { ok: false, error: "--gc-audit 缺少取值（可选：off | normal | stress）" };
      }
      if (!isValidGcAuditMode(next)) {
        return { ok: false, error: `非法 --gc-audit 取值 "${next}"（可选：off | normal | stress）` };
      }
      gcAuditMode = next;
      consumed.add(i);
      consumed.add(i + 1);
      i += 1;
      continue;
    }
    if (a.startsWith("--gc-audit=")) {
      const val = a.slice("--gc-audit=".length);
      if (!isValidGcAuditMode(val)) {
        return { ok: false, error: `非法 --gc-audit 取值 "${val}"（可选：off | normal | stress）` };
      }
      gcAuditMode = val;
      consumed.add(i);
      continue;
    }
  }
  return { ok: true, gcAuditMode, gcGuardAudit, goldenEvents, goldenEventsPath, strictGcCycles, consumed };
}

function formatGcGuardAuditTable(report: GcGuardAuditReport): string {
  const lines: string[] = [];
  lines.push(
    `gc-guard-audit（共 ${report.summary.total} 处：启用 ${report.summary.active}，消除 ${report.summary.elided}）：`,
  );
  if (report.entries.length === 0) {
    lines.push("  （无 GC 隐式守卫点位）");
    return lines.join("\n");
  }
  lines.push("  site\tfn\tkind\tpath\ttarget\tcaps\telided\treason");
  for (const e of report.entries) {
    lines.push(
      `  ${e.site}\t${e.fnName}\t${e.kind}\t${e.pathText}\t${e.targetGcType}\t${e.capabilities.join(",")}\t${e.elided ? "yes" : "no"}\t${e.elideReason}`,
    );
  }
  return lines.join("\n");
}

function formatProfileSummary(outcomes: readonly TestOutcome[]): string {
  const lines: string[] = [];
  lines.push("profile（jrt 抽象机参考计数，costModelVersion=1，非原生硬件性能）：");
  for (const o of outcomes) {
    const rep = o.profile;
    if (rep === undefined) continue;
    const t1 = rep.wholeTest.t1;
    const t2 = rep.wholeTest.t2;
    const md = t2.memoryDomain;
    const sp = md.spaceEfficiency === null ? "n/a" : md.spaceEfficiency.toFixed(3);
    const loc = md.localityScore === null ? "n/a" : md.localityScore.toFixed(3);
    const flags: string[] = [];
    if (rep.aborted) flags.push("aborted");
    if (rep.hasExternStubs) flags.push(`extern=${rep.externCalls}`);
    const flagStr = flags.length > 0 ? ` [${flags.join(", ")}]` : "";
    lines.push(
      `  ${o.name}${flagStr}: T1(allocs=${t1.totalSemanticAllocs}, clones=${t1.traffic.explicitClones}, checks=${t1.safetyChecks.handleGuardAcquires + t1.safetyChecks.arenaRtChecks + t1.safetyChecks.fenceBorrows + t1.safetyChecks.gcKaGuards + t1.safetyChecks.gcKbGuards + t1.safetyChecks.boundsChecks}, topo=${t1.topology.l1WindowOrSeqHits}/${t1.topology.l2ContigRandomJumps}/${t1.topology.l3SingleHopChases}/${t1.topology.l4DoubleHopHandleChases}) T2(steps=${t2.abstractSteps}, vecRealloc=${t2.simVecReallocs}, space=${sp}, locality=${loc})`,
    );
    if (rep.targetInclusive !== null) {
      const tt1 = rep.targetInclusive.t1;
      const tt2 = rep.targetInclusive.t2;
      const tmd = tt2.memoryDomain;
      const tsp = tmd.spaceEfficiency === null ? "n/a" : tmd.spaceEfficiency.toFixed(3);
      const tloc = tmd.localityScore === null ? "n/a" : tmd.localityScore.toFixed(3);
      const tchecks =
        tt1.safetyChecks.handleGuardAcquires +
        tt1.safetyChecks.arenaRtChecks +
        tt1.safetyChecks.fenceBorrows +
        tt1.safetyChecks.gcKaGuards +
        tt1.safetyChecks.gcKbGuards +
        tt1.safetyChecks.boundsChecks;
      lines.push(
        `    target(allocs=${tt1.totalSemanticAllocs}, clones=${tt1.traffic.explicitClones}, checks=${tchecks}, elidedArena=${tt1.safetyChecks.arenaDynamicElidedHits}, steps=${tt2.abstractSteps}, calls=${tt2.totalCalls}, trips=${tt2.totalLoopTrips}, space=${tsp}, locality=${tloc})`,
      );
    }
    if (rep.topFunctions.length > 0) {
      const fnBrief = rep.topFunctions
        .slice(0, 3)
        .map((f) => `${f.fnKey}(self=${f.selfSteps},incl=${f.inclusiveSteps},calls=${f.calls})`)
        .join(", ");
      lines.push(`    topFns: ${fnBrief}`);
    }
    if (rep.topLoops.length > 0) {
      const lpBrief = rep.topLoops
        .slice(0, 3)
        .map((l) => `${l.site}(steps=${l.steps},trips=${l.trips})`)
        .join(", ");
      lines.push(`    topLoops: ${lpBrief}`);
    }
  }
  return lines.join("\n");
}

function cmdRun(args: readonly string[], defaultProfile: BuildProfile = "debug"): number {
  const runUsage =
    "用法：node src/jenny.ts run <file.jn|.jni> [--backend=<js|c99>] [--fn 名] [--all] [--json] [--profile] [--unchecked] [--strict-handles] [--strict-gc-cycles] [--elide-arena-checks] [--gc-policy=<cyclic|rc_only|forbid>] [--allow-gc-self-cycles] [--gc-audit=<off|normal|stress>] [--gc-guard-audit] [--golden-events[=<out.ndjson>]] [--target-bits=<32|64>] [--target=<triple>] [--target-os=<linux|macos|windows|wasi|freebsd|freestanding>] [--target-arch=<arch>] [--target-endian=<little|big>] [--build-profile=<debug|release|test>] [--cc=<cc>] [--release] [--dump-lower] [--emit-c[=<dir>]] [--no-line-directives] [--rt-audit=alloc] [--sanitize=<list>]";
  const gcCli = parseGcPolicyCliArgs(args);
  if (!gcCli.ok) {
    console.error(gcCli.error);
    console.error(runUsage);
    return 1;
  }
  const runCli = parseGcRunCliArgs(args);
  if (!runCli.ok) {
    console.error(runCli.error);
    console.error(runUsage);
    return 1;
  }
  const c99Cli = parseC99CliArgs(args, gcCli.opts, defaultProfile);
  if (!c99Cli.ok) {
    console.error(c99Cli.error);
    console.error(runUsage);
    return 1;
  }
  // FC-S272-2：拒绝未识别的 -- 开关（确保 Release 模拟等内部测试选项绝不进 CLI）
  const knownRunFlags = new Set(["--fn", "--all", "--json", "--profile", "--unchecked", "--strict-handles", "--elide-arena-checks"]);
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (!a.startsWith("--")) continue;
    if (gcCli.consumed.has(i) || runCli.consumed.has(i) || c99Cli.consumed.has(i) || knownRunFlags.has(a)) continue;
    console.error(`未知选项：${a}`);
    console.error(runUsage);
    return 1;
  }
  const file = args.find(
    (a, i) => !gcCli.consumed.has(i) && !runCli.consumed.has(i) && !c99Cli.consumed.has(i) && !a.startsWith("-") && args[i - 1] !== "--fn",
  );
  if (file === undefined) {
    console.error(runUsage);
    return 1;
  }
  // 默认保持 --backend=js 100% 原样行为；仅显式 --backend=c99 走原生 C99 通道
  if (c99Cli.backend === "c99") {
    return cmdRunC99(file, args, gcCli.opts, runCli, c99Cli);
  }
  const json = args.includes("--json");
  const profile = args.includes("--profile");
  const fnIdx = args.indexOf("--fn");
  const fnName = fnIdx >= 0 ? (args[fnIdx + 1] ?? null) : null;
  // 台账 D324（用户定范围 B，设计卡 FC-6）：装载清单与前置检查清单共用唯一入口 collectRunFiles(file)，
  // 覆盖入口、配对文件及导入闭包内全部可达模块及其配对文件，确保“检查过的”与“装进 VM 执行的”完全一致
  const { files, pkg } = collectRunFiles(file, c99Cli.targetPtrBytes, c99Cli.targetOverrides);
  const effTarget = pkg?.targetConfig ?? resolveTargetConfig(c99Cli.targetPtrBytes, c99Cli.targetOverrides, undefined, true);
  // 台账 D59：执行前先跑 check（与 `jenny check` 同一入口），有错误就拒绝执行。
  // `--unchecked` 是绕过检查器的内部入口：验收线和工具要把被拒的反例直接送进 jrt，看运行时能不能独立抓到
  const wovenByFileSeg = new Map<string, CoreModuleFile>();
  if (!args.includes("--unchecked")) {
    const spinWeaveOpts: SpinWeaveOptions = { emitSpunToDisk: c99Cli.emitSpun === true };
    const checks = frontendRunAll(files, true, false, gcCli.opts, file, effTarget.targetPtrBytes, c99Cli.targetOverrides, spinWeaveOpts);
    const totalErrors = checks.reduce((n, r) => n + r.errors, 0);
    if (totalErrors > 0) {
      if (json) {
        const codes = checks.flatMap((r) => [
          ...r.current.fenceDiags.map(() => parseErrorCode(r.file)),
          ...r.current.segs.flatMap((o) => o.diagnostics.map((d) => d.code)),
          ...r.paired.map((p) => p.diag.code),
        ]);
        console.log(JSON.stringify({ files, check: "failed", checkErrors: totalErrors, checkCodes: codes, unsupported: [], outcomes: [] }, null, 2));
      } else {
        for (const r of checks) {
          if (r.totalDiags > 0) printDiagnostics(r.file, r, false);
        }
        console.error(`run：check 未通过（${totalErrors} 错误），拒绝执行。`);
      }
      return 1;
    }
    for (const r of checks) {
      const absFile = resolve(r.file);
      for (let i = 0; i < r.current.segs.length; i += 1) {
        const w = r.current.segs[i]!.wovenCore;
        if (w !== undefined) wovenByFileSeg.set(`${absFile}#${i}`, w);
      }
    }
  }
  const inputs = [];
  const parseErrors: string[] = [];
  const bpByImplPath = new Map<string, readonly ModuleFile[]>();
  if (pkg !== null) {
    for (const m of pkg.modules) {
      if (m.implPath != null && m.bpFile != null) {
        bpByImplPath.set(resolve(m.implPath), [m.bpFile]);
      }
    }
  }
  for (const f of files) {
    const pairedBps = bpByImplPath.get(resolve(f));
    const p = parseSource(readFileSync(f, "utf8"), f, effTarget, pairedBps);
    const absF = resolve(f);
    for (let i = 0; i < p.inputs.length; i += 1) {
      const inp = p.inputs[i]!;
      const woven = wovenByFileSeg.get(`${absF}#${i}`);
      inputs.push(woven !== undefined ? { ...inp, coreAst: woven } : inp);
    }
    parseErrors.push(...p.parseErrors);
  }
  if (parseErrors.length > 0) {
    for (const e of parseErrors) console.error(`✗ ${e}`);
    return 1;
  }
  // 把装载的包图交给生成：各输入带自己的包身份与 `[dependencies]` 别名，多包执行不串
  // `--strict-handles`（J1）：轻微级事件（主柄析构撞存活 guard）按可恢复级故障处置，供 CI 拦下这类程序
  // `--elide-arena-checks` / `JENNY_ELIDE_ARENA_CHECKS=1`（决策 Q1 A6/B2）：默认关闭，显式开启 Arena 后端检查消除
  const elideArenaChecks = args.includes("--elide-arena-checks") || process.env.JENNY_ELIDE_ARENA_CHECKS === "1";
  // 核对补充 2（next/03 §13.2）：唯一有效策略解析入口，同时供运行期后备收集门控与黄金事件流流头使用
  const { effectivePolicy } = resolveEffectiveGcPolicy(pkg, gcCli.opts);
  const entryFiles = entryFilePathsOf(file, pkg);
  const ld = load(
    inputs,
    undefined,
    pkg,
    {
      strict: args.includes("--strict-handles"),
      gcPolicy: effectivePolicy,
      ...(runCli.strictGcCycles ? { strictGcCycles: true } : {}),
      ...(runCli.gcAuditMode !== undefined ? { gcAuditMode: runCli.gcAuditMode } : {}),
      ...(runCli.goldenEvents ? { goldenStream: true } : {}),
      ...(profile ? { profile: true } : {}),
    },
    {
      elideArenaChecks,
      ...(profile ? { emitProfileHooks: true } : {}),
      testEntryFiles: entryFiles,
      targetPtrBytes: effTarget.targetPtrBytes,
    },
  );
  // 切片 A2（核对补充 4）：使用与 inputs[].file 完全一致的入口/配对路径从 ld.fileModKeys 构造去重 targetModKeys
  let targetModKeys: string[] | undefined;
  if (profile) {
    const entryPaths = [file];
    const sib = siblingPath(file);
    if (sib !== null && existsSync(sib) && files.includes(sib)) entryPaths.push(sib);
    const modSet = new Set<string>();
    for (const ep of entryPaths) {
      const mk = ld.fileModKeys[ep];
      if (mk !== undefined) modSet.add(mk);
    }
    if (modSet.size > 0) targetModKeys = [...modSet];
  }
  const decls = collectDecls(inputs.map((i) => i.ast));
  const outcomes: TestOutcome[] = [];
  if (fnName !== null) {
    const d = decls.fns.get(fnName);
    if (d === undefined) {
      console.error(`未找到自由函数 ${fnName}`);
      return 1;
    }
    outcomes.push(drive(ld, d, decls, 0, targetModKeys));
  } else if (args.includes("--all")) {
    // 关闭 D449（设计卡 FC-7）：--all 仅枚举入口文件/入口模块自身的顶层非泛型带体自由函数，彻底排除依赖模块与 .jni jenny_test 围栏内声明
    for (const inp of inputs) {
      if (!entryFiles.has(resolve(inp.file))) continue;
      if (inp.fenceKind === "jenny_test") continue;
      for (const it of inp.ast.items) {
        if (it.kind === "FnDecl" && it.body !== null && !it.isIter && it.isSpin !== true && it.typeParams.length === 0) {
          outcomes.push(drive(ld, it, decls, 0, targetModKeys));
        }
      }
    }
  } else {
    for (const t of ld.tests) outcomes.push(runOne(ld, t.name, t.fn, targetModKeys));
  }
  const bad = outcomes.filter((o) => RUN_NOT_PASS.includes(o.kind));
  const guardReport: GcGuardAuditReport = ld.gcGuardAuditReport ?? {
    schemaVersion: 1,
    entries: [],
    summary: { total: 0, elided: 0, active: 0 },
  };
  let goldenHeader: GoldenStreamHeader | null = null;
  let goldenNdjson: string | null = null;
  if (runCli.goldenEvents) {
    goldenHeader = {
      schema_version: 1,
      kind: "stream_header",
      backend: "jrt",
      unit: basename(file),
      gc_policy: effectivePolicy,
    };
    goldenNdjson = ld.rt.serializeGoldenStream(goldenHeader);
    if (runCli.goldenEventsPath !== null) {
      const outDir = dirname(resolve(runCli.goldenEventsPath));
      if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
      writeFileSync(runCli.goldenEventsPath, goldenNdjson, "utf8");
    }
  }
  if (json) {
    const payload: Record<string, unknown> = {
      files,
      check: args.includes("--unchecked") ? "skipped" : "passed",
      unsupported: ld.unsupported,
      outcomes,
    };
    if (profile) {
      payload.costModelVersion = 1;
      payload.arenaStaticStats = ld.arenaStats;
    }
    if (runCli.gcGuardAudit) payload.gcGuardAudit = guardReport;
    if (runCli.goldenEvents && runCli.goldenEventsPath === null && goldenHeader !== null) {
      payload.goldenHeader = goldenHeader;
      payload.goldenEvents = ld.rt.getGoldenEvents();
    }
    console.log(JSON.stringify(payload, null, 2));
  } else if (runCli.goldenEvents && runCli.goldenEventsPath === null && goldenNdjson !== null) {
    // 黄金事件流直出标准输出，保证 stdout 为纯 NDJSON；若同时开启 --gc-guard-audit 则输出到 stderr
    process.stdout.write(goldenNdjson);
    if (runCli.gcGuardAudit) console.error(formatGcGuardAuditTable(guardReport));
  } else {
    for (const u of ld.unsupported) console.log(`◇ 不可执行：${u}`);
    for (const o of outcomes) console.log(`${o.kind === "pass" ? "✓" : "✗"} ${o.name}：${o.kind}${o.detail !== "" ? `  ${o.detail}` : ""}${o.minor !== undefined ? `（轻微事件 ${o.minor} 条）` : ""}`);
    const byKind = RUN_NOT_PASS.map((k) => [k, bad.filter((o) => o.kind === k).length] as const).filter(([, n]) => n > 0).map(([k, n]) => `${k} ${n}`).join("、");
    const minorTotal = outcomes.reduce((n, o) => n + (o.minor ?? 0), 0);
    console.log(
      `run：${outcomes.length} 项，通过 ${outcomes.filter((o) => o.kind === "pass").length}，未通过 ${bad.length}${byKind === "" ? "" : `（${byKind}）`}${minorTotal > 0 ? `；轻微事件 ${minorTotal} 条` : ""}` +
        `${ld.unsupported.length > 0 ? `；不可执行的声明 ${ld.unsupported.length} 个` : ""}${args.includes("--unchecked") ? "；未经 check（--unchecked）" : ""}。`,
    );
    if (runCli.gcGuardAudit) console.log(formatGcGuardAuditTable(guardReport));
    if (profile) console.log(formatProfileSummary(outcomes));
  }
  // 任何一项不是 pass，或有生成不了的声明（◇ 不可执行），都不能报成功
  return bad.length > 0 || ld.unsupported.length > 0 ? 1 : 0;
}

// ---------------------------------------------------------------------------
// build / run --backend=c99 / test 子命令（C99-2a 原生编译与执行通道）
// ---------------------------------------------------------------------------

function resolveDefaultEmitCDir(entryFile: string, emitCDir: string | null): string {
  if (emitCDir !== null) return emitCDir;
  const stem = basename(entryFile, extname(entryFile));
  return join(dirname(resolve(entryFile)), `.jenny-emit-${stem}`);
}

function resolveDefaultBinPath(entryFile: string): string {
  const stem = basename(entryFile, extname(entryFile));
  const ext = process.platform === "win32" ? ".exe" : "";
  return join(dirname(resolve(entryFile)), `${stem}${ext}`);
}

function cmdBuild(args: readonly string[]): number {
  const buildUsage =
    "用法：node src/jenny.ts build <file.jn|.jni> [-o <out>] [--release] [--target-bits=<32|64>] [--target=<triple>] [--target-os=<linux|macos|windows|wasi|freebsd|freestanding>] [--target-arch=<arch>] [--target-endian=<little|big>] [--build-profile=<debug|release|test>] [--cc=<cc>] [--dump-lower] [--emit-c[=<dir>]] [--no-line-directives] [--rt-audit=alloc] [--gc-audit=<off|normal|stress>] [--golden-events] [--sanitize=<list>] [--cache-dir=<dir>] [--gc-policy=<cyclic|rc_only|forbid>] [--allow-gc-self-cycles]";
  const gcCli = parseGcPolicyCliArgs(args);
  if (!gcCli.ok) { console.error(gcCli.error); console.error(buildUsage); return 1; }
  const runCli = parseGcRunCliArgs(args);
  if (!runCli.ok) { console.error(runCli.error); console.error(buildUsage); return 1; }
  const c99Cli = parseC99CliArgs(args, gcCli.opts, "debug");
  if (!c99Cli.ok) { console.error(c99Cli.error); console.error(buildUsage); return 1; }

  const knownBuildFlags = new Set(["--strict-handles"]);
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (!a.startsWith("-")) continue;
    if (gcCli.consumed.has(i) || runCli.consumed.has(i) || c99Cli.consumed.has(i) || knownBuildFlags.has(a)) continue;
    console.error(`未知选项：${a}`);
    console.error(buildUsage);
    return 1;
  }
  const file = args.find((a, i) => !gcCli.consumed.has(i) && !runCli.consumed.has(i) && !c99Cli.consumed.has(i) && !knownBuildFlags.has(a) && !a.startsWith("-"));
  if (file === undefined) { console.error(buildUsage); return 1; }

  const prepared = prepareCheckedCoreProgram(file, {
    gcOpts: gcCli.opts,
    targetPtrBytes: c99Cli.targetPtrBytes,
    targetOverrides: c99Cli.targetOverrides,
    spinWeaveOpts: { emitSpunToDisk: c99Cli.emitSpun ?? true },
  });
  if (prepared.totalErrors > 0) {
    for (const r of prepared.checks) if (r.totalDiags > 0) printDiagnostics(r.file, r, false);
    console.error(`build：check 未通过（${prepared.totalErrors} 错误），拒绝编译。`);
    return 1;
  }
  const { effectivePolicy } = resolveEffectiveGcPolicy(prepared.pkg, gcCli.opts);
  const codegenInput = {
    files: prepared.coreFiles,
    blueprintFiles: prepared.blueprintFiles,
    entryBlueprintFiles: prepared.entryBlueprintFiles,
    entryFile: file,
    targetPtrBytes: prepared.targetPtrBytes,
  };
  const codegenOpts = {
    entryMode: { kind: "main" as const },
    release: c99Cli.release,
    gcPolicy: effectivePolicy,
    strictHandles: args.includes("--strict-handles"),
    strictGcCycles: runCli.strictGcCycles,
    auditAlloc: c99Cli.rtAuditAlloc,
    auditGc: runCli.gcAuditMode === "stress",
    goldenStream: runCli.goldenEvents,
    lineDirectives: !c99Cli.noLineDirectives && !c99Cli.release,
  };

  try {
    if (c99Cli.dumpLower) {
      process.stdout.write(dumpLowerSummary(codegenInput, codegenOpts));
      return 0;
    }
    const gen = generateC99Program(codegenInput, codegenOpts);
    const res = buildC99Binary(gen, {
      cc: c99Cli.cc,
      targetTriple: c99Cli.targetTriple,
      release: c99Cli.release,
      outputPath: c99Cli.outputPath ?? resolveDefaultBinPath(file),
      emitCDir: c99Cli.emitC ? resolveDefaultEmitCDir(file, c99Cli.emitCDir) : null,
      sanitize: c99Cli.sanitize,
      cacheDir: c99Cli.cacheDir,
    });
    console.log(
      `build：已生成 ${res.binaryPath}（${c99Cli.targetPtrBytes * 8}-bit，${c99Cli.release ? "release" : "debug"}，rtCache=${res.rtCacheHit ? "hit" : "miss"}，${res.compileMs}ms）` +
        (res.emittedDir !== null ? `，C 源码保留于 ${res.emittedDir}` : ""),
    );
    return 0;
  } catch (err) {
    if (err instanceof C99UnsupportedError || err instanceof C99CodegenError || err instanceof LowerUnsupportedError) {
      const msg = err instanceof LowerUnsupportedError ? `[${err.code}] ${err.message}` : err.message;
      console.error(`build 失败：${msg}`);
      return 1;
    }
    throw err;
  }
}

function cmdRunC99(
  file: string,
  args: readonly string[],
  gcOpts: GcPolicyOptions,
  runCli: Extract<ParsedGcRunCli, { ok: true }>,
  c99Cli: Extract<ParsedC99Cli, { ok: true }>,
): number {
  const fnIdx = args.indexOf("--fn");
  const fnName = fnIdx >= 0 ? (args[fnIdx + 1] ?? null) : null;
  const prepared = prepareCheckedCoreProgram(file, {
    gcOpts,
    targetPtrBytes: c99Cli.targetPtrBytes,
    targetOverrides: c99Cli.targetOverrides,
    spinWeaveOpts: { emitSpunToDisk: c99Cli.emitSpun === true },
  });
  if (!args.includes("--unchecked") && prepared.totalErrors > 0) {
    for (const r of prepared.checks) if (r.totalDiags > 0) printDiagnostics(r.file, r, false);
    console.error(`run(--backend=c99)：check 未通过（${prepared.totalErrors} 错误），拒绝执行。`);
    return 1;
  }
  const hasMain = prepared.coreFiles.some((f) =>
    f.items.some((it) => it.kind === "FnDecl" && it.isSpin !== true && it.spunOrigin === undefined && it.name === "main" && it.body !== null),
  );
  const entryMode: C99EntryMode = fnName !== null
    ? { kind: "fn", fnName }
    : args.includes("--all")
      ? { kind: "all_fns" }
      : hasMain
        ? { kind: "main" }
        : { kind: "tests" };

  const { effectivePolicy } = resolveEffectiveGcPolicy(prepared.pkg, gcOpts);
  const codegenInput = {
    files: prepared.coreFiles,
    blueprintFiles: prepared.blueprintFiles,
    entryBlueprintFiles: prepared.entryBlueprintFiles,
    entryFile: file,
    targetPtrBytes: prepared.targetPtrBytes,
  };
  const codegenOpts = {
    entryMode,
    release: c99Cli.release,
    gcPolicy: effectivePolicy,
    strictHandles: args.includes("--strict-handles"),
    strictGcCycles: runCli.strictGcCycles,
    auditAlloc: c99Cli.rtAuditAlloc,
    auditGc: runCli.gcAuditMode === "stress",
    goldenStream: runCli.goldenEvents,
    lineDirectives: !c99Cli.noLineDirectives && !c99Cli.release,
  };

  try {
    if (c99Cli.dumpLower) {
      process.stdout.write(dumpLowerSummary(codegenInput, codegenOpts));
      return 0;
    }
    const gen = generateC99Program(codegenInput, codegenOpts);
    const build = buildC99Binary(gen, {
      cc: c99Cli.cc,
      targetTriple: c99Cli.targetTriple,
      release: c99Cli.release,
      outputPath: c99Cli.outputPath,
      emitCDir: c99Cli.emitC ? resolveDefaultEmitCDir(file, c99Cli.emitCDir) : null,
      sanitize: c99Cli.sanitize,
      cacheDir: c99Cli.cacheDir,
    });
    try {
      const run = runC99Binary(build.binaryPath, {
        auditAlloc: c99Cli.rtAuditAlloc,
        goldenOutPath: runCli.goldenEventsPath,
      });
      if (run.stdout.length > 0) process.stdout.write(run.stdout);
      if (run.stderr.length > 0) process.stderr.write(run.stderr);
      return run.exitCode;
    } finally {
      if (c99Cli.outputPath === undefined) {
        rmSync(dirname(build.binaryPath), { recursive: true, force: true });
      }
    }
  } catch (err) {
    if (err instanceof C99UnsupportedError || err instanceof C99CodegenError || err instanceof LowerUnsupportedError) {
      const msg = err instanceof LowerUnsupportedError ? `[${err.code}] ${err.message}` : err.message;
      console.error(`run(--backend=c99) 失败：${msg}`);
      return 1;
    }
    throw err;
  }
}

function cmdTest(args: readonly string[]): number {
  const testUsage =
    "用法：node src/jenny.ts test <file.jn|.jni> [--backend=<js|c99>] [--json] [--release] [--target-bits=<32|64>] [--target=<triple>] [--target-os=<linux|macos|windows|wasi|freebsd|freestanding>] [--target-arch=<arch>] [--target-endian=<little|big>] [--build-profile=<debug|release|test>] [--cc=<cc>] [--dump-lower] [--emit-c[=<dir>]] [--no-line-directives] [--rt-audit=alloc] [--gc-audit=<off|normal|stress>] [--golden-events] [--sanitize=<list>] [--cache-dir=<dir>] [--gc-policy=<cyclic|rc_only|forbid>] [--allow-gc-self-cycles]";
  const gcCli = parseGcPolicyCliArgs(args);
  if (!gcCli.ok) { console.error(gcCli.error); console.error(testUsage); return 1; }
  const runCli = parseGcRunCliArgs(args);
  if (!runCli.ok) { console.error(runCli.error); console.error(testUsage); return 1; }
  const c99Cli = parseC99CliArgs(args, gcCli.opts, "test");
  if (!c99Cli.ok) { console.error(c99Cli.error); console.error(testUsage); return 1; }

  const knownTestFlags = new Set(["--json", "--unchecked", "--strict-handles"]);
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]!;
    if (!a.startsWith("-")) continue;
    if (gcCli.consumed.has(i) || runCli.consumed.has(i) || c99Cli.consumed.has(i) || knownTestFlags.has(a)) continue;
    console.error(`未知选项：${a}`);
    console.error(testUsage);
    return 1;
  }
  const file = args.find((a, i) => !gcCli.consumed.has(i) && !runCli.consumed.has(i) && !c99Cli.consumed.has(i) && !knownTestFlags.has(a) && !a.startsWith("-"));
  if (file === undefined) { console.error(testUsage); return 1; }

  // 默认走 --backend=js（jrt 蓝图测试引擎，默认 spin.profile = "test"）；仅显式 --backend=c99 走原生 C99 通道
  if (c99Cli.backend !== "c99") {
    return cmdRun(args, "test");
  }

  const json = args.includes("--json");
  const prepared = prepareCheckedCoreProgram(file, {
    gcOpts: gcCli.opts,
    targetPtrBytes: c99Cli.targetPtrBytes,
    targetOverrides: c99Cli.targetOverrides,
    spinWeaveOpts: { emitSpunToDisk: c99Cli.emitSpun === true },
  });
  if (!args.includes("--unchecked") && prepared.totalErrors > 0) {
    for (const r of prepared.checks) if (r.totalDiags > 0) printDiagnostics(r.file, r, false);
    console.error(`test：check 未通过（${prepared.totalErrors} 错误），拒绝测试。`);
    return 1;
  }
  const { effectivePolicy } = resolveEffectiveGcPolicy(prepared.pkg, gcCli.opts);
  const codegenInput = {
    files: prepared.coreFiles,
    blueprintFiles: prepared.blueprintFiles,
    entryBlueprintFiles: prepared.entryBlueprintFiles,
    entryFile: file,
    targetPtrBytes: prepared.targetPtrBytes,
  };
  const auditAlloc = c99Cli.rtAuditAlloc || !c99Cli.release;
  const codegenOpts = {
    release: c99Cli.release,
    gcPolicy: effectivePolicy,
    strictHandles: args.includes("--strict-handles"),
    strictGcCycles: runCli.strictGcCycles,
    auditAlloc,
    auditGc: runCli.gcAuditMode === "stress",
    goldenStream: runCli.goldenEvents,
    lineDirectives: !c99Cli.noLineDirectives && !c99Cli.release,
  };

  try {
    if (c99Cli.dumpLower) {
      process.stdout.write(dumpLowerSummary(codegenInput, { ...codegenOpts, buildTarget: "test", entryMode: { kind: "tests" } }));
      return 0;
    }
    const suite = runC99BlueprintTests(
      codegenInput,
      codegenOpts,
      {
        cc: c99Cli.cc,
        targetTriple: c99Cli.targetTriple,
        release: c99Cli.release,
        outputPath: c99Cli.outputPath,
        emitCDir: c99Cli.emitC ? resolveDefaultEmitCDir(file, c99Cli.emitCDir) : null,
        sanitize: c99Cli.sanitize,
        cacheDir: c99Cli.cacheDir,
      },
      { auditAlloc, goldenOutPath: runCli.goldenEventsPath },
    );
    if (c99Cli.outputPath === undefined) {
      rmSync(dirname(suite.build.binaryPath), { recursive: true, force: true });
    }
    if (json) {
      console.log(
        JSON.stringify(
          {
            file,
            backend: "c99",
            targetBits: c99Cli.targetPtrBytes * 8,
            passed: suite.passed,
            failed: suite.failed,
            total: suite.total,
            rtCacheHit: suite.build.rtCacheHit,
            auditLiveAllocs: suite.run.auditLiveAllocs,
            cases: suite.cases,
          },
          null,
          2,
        ),
      );
    } else {
      for (const c of suite.cases) {
        console.log(`${c.passed ? "✓" : "✗"} ${c.name}${c.detail !== "" ? `：${c.detail}` : ""}`);
      }
      console.log(
        `test(c99)：${suite.total} 项，通过 ${suite.passed}，失败 ${suite.failed}（${c99Cli.targetPtrBytes * 8}-bit，rtCache=${suite.build.rtCacheHit ? "hit" : "miss"}）。`,
      );
    }
    return suite.failed > 0 || suite.run.exitCode !== 0 ? 1 : 0;
  } catch (err) {
    if (err instanceof C99UnsupportedError || err instanceof C99CodegenError || err instanceof LowerUnsupportedError) {
      const msg = err instanceof LowerUnsupportedError ? `[${err.code}] ${err.message}` : err.message;
      console.error(`test(c99) 失败：${msg}`);
      return 1;
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// type-terms 子命令
// ---------------------------------------------------------------------------

function cmdTypeTerms(args: readonly string[]): number {
  const files = args.filter((a) => !a.startsWith("--"));
  if (files.length === 0) {
    console.error("用法：node src/jenny.ts type-terms <file...> [--json]");
    return 1;
  }
  const exports = files.map((f) => exportFileTerms(readFileSync(f, "utf8"), f));
  if (args.includes("--json")) {
    console.log(JSON.stringify({ files: exports }, null, 2));
    return 0;
  }
  for (const fe of exports) {
    for (const seg of fe.segments) {
      console.log(`段 ${fe.file}#${seg.index}（${seg.fenceKind}，${seg.diagnostics} 诊断，${seg.sites.length} 位点）`);
      for (const s of seg.sites) console.log(`  L${s.line}  ${s.term}`);
    }
  }
  return 0;
}

// ---------------------------------------------------------------------------
// 导出入口（同步 + 异步）
// ---------------------------------------------------------------------------

/** 同步执行非 grammar-* 子命令（parse、check、run、type-terms、diag-*、attr-*、builtin-*、help） */
export function runJennySync(argv: readonly string[]): number {
  const [cmd] = argv;
  const root = repoRoot();
  switch (cmd) {
    case "grammar-sync":
    case "grammar-check":
      throw new Error(`子命令 ${cmd} 为异步命令，请调用 runJennyCli`);
    case "diag-sync": {
      const { written } = syncRegistry(root);
      console.log(written ? `diag-sync：已生成 ${REGISTRY_GEN_REL}` : "diag-sync：生成物已是最新，无写入（幂等）。");
      return 0;
    }
    case "diag-check": {
      const { ok, problems, reg } = checkRegistry(root);
      if (ok) {
        console.log(`diag-check：注册表 ${reg.diagnostics.length} 码 / ${reg.aliases.length} 别名 / ${reg.panics.length} panic 名，生成物、编译器与规范引用一致。`);
        return 0;
      }
      console.error(`diag-check：发现 ${problems.length} 处问题：`);
      for (const p of problems) console.error(`✗ ${p}`);
      return 1;
    }
    case "attr-sync": {
      const { written } = syncAttrRegistry(root);
      console.log(written ? `attr-sync：已生成 ${ATTR_GEN_REL}` : "attr-sync：生成物已是最新，无写入（幂等）。");
      return 0;
    }
    case "attr-check": {
      const { ok, problems, reg } = checkAttrRegistry(root);
      if (ok) {
        console.log(`attr-check：登记表 ${reg.attributes.length} 个属性，生成物与规范引用一致。`);
        return 0;
      }
      console.error(`attr-check：发现 ${problems.length} 处问题：`);
      for (const p of problems) console.error(`✗ ${p}`);
      return 1;
    }
    case "builtin-sync": {
      const reg = syncBuiltins(root);
      console.log(
        `builtin-sync：已从 ${BUILTIN_JNI_DIR_REL}/{${BUILTIN_JNI_FILES.join(",")}} 生成 ${BUILTIN_GEN_REL}、${BUILTIN_AST_GEN_REL} 并回填 ${BUILTIN_DOC_REL}（${reg.types.filter((t) => t.stage === 1).length} 类 / ${reg.errors.filter((e) => e.stage === 1).length} 错误 / ${reg.consts.length} 常量 / ${reg.methods.length} 方法）`,
      );
      return 0;
    }
    case "builtin-check": {
      const { problems, typeCount, errorCount, constCount, methodCount } = checkBuiltins(root);
      if (problems.length === 0) {
        console.log(
          `builtin-check：真值蓝图 ${typeCount} 类 / ${errorCount} 错误 / ${constCount} 常量 / ${methodCount} 方法，builtins.gen.ts、builtins_ast.gen.ts 与 next/10 汇总表全部一致。`,
        );
        return 0;
      }
      console.error(`builtin-check：发现 ${problems.length} 处问题：`);
      for (const p of problems) console.error(`✗ ${p}`);
      return 1;
    }
    case "parse":
      return cmdFrontend(argv.slice(1), "parse");
    case "check":
      return cmdFrontend(argv.slice(1), "check");
    case "build":
      return cmdBuild(argv.slice(1));
    case "test":
      return cmdTest(argv.slice(1));
    case "run":
      return cmdRun(argv.slice(1));
    case "type-terms":
      return cmdTypeTerms(argv.slice(1));
    case "help":
    case "--help":
    case "-h":
      console.log(USAGE);
      return 0;
    case undefined:
      console.log(USAGE);
      return 0;
    default:
      console.error(`未知子命令：${cmd}\n`);
      console.log(USAGE);
      return 1;
  }
}

/** 完整 CLI 入口（含异步 grammar-sync / grammar-check） */
export async function runJennyCli(argv: readonly string[]): Promise<number> {
  const [cmd] = argv;
  const root = repoRoot();
  if (cmd === "grammar-sync") {
    const { written } = await syncArtifacts(root);
    if (written.length === 0) {
      console.log("grammar-sync：生成物已是最新，无写入（幂等）。");
    } else {
      for (const rel of written) console.log(`grammar-sync：已生成 ${rel}`);
    }
    return 0;
  }
  if (cmd === "grammar-check") {
    const { ok, problems, notes } = await checkArtifacts(root);
    for (const note of notes) console.log(`提示：${note}`);
    if (ok) {
      console.log("grammar-check：四方一致（EBNF ↔ 关键字表 ↔ 优先级表 ↔ 生成物），注册表 covers 校验通过，零漂移。");
      return 0;
    }
    console.error(`grammar-check：发现 ${problems.length} 处问题：`);
    for (const p of problems) console.error(`\n✗ ${p}`);
    return 1;
  }
  if (cmd === "verify") {
    const { runVerifyCli } = await import("./fv/index.ts");
    return runVerifyCli(argv.slice(1));
  }
  return runJennySync(argv);
}
