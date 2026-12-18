// ============================================================================
// backend/js/run —— M2b-1 参考执行的装载与运行（R2）
//
// 解析 → 生成 JS（gen.ts）→ 在 node:vm 沙箱中装载 → 调用函数或蓝图测试。
// 运行结果按计划 §3.1 归类：违例（V1）、泄漏（V2）、故障（F）、测试失败、不可执行、超时（T）。
// ============================================================================

import { runInNewContext } from "node:vm";
import { extractSegments } from "../../frontend/fence_extractor.ts";
import { lex } from "../../frontend/lexer.ts";
import { parseTokens } from "../../frontend/rd_parser.ts";
import {
  type Cell,
  Fault,
  isInt,
  type Loc,
  Runtime,
  type RuntimeOptions,
  StepLimit,
  TestFail,
  TypeConfusion,
  Unrunnable,
  type Value,
  Violation,
} from "../../../runtime/jrt.ts";
import type { TestProfileReport } from "../../../runtime/profiler.ts";
import {
  JN_GC_FATAL_FAULT_CODES,
  type CompositeRootHostKind,
  type JnGcCompositeRoot,
  type JnGcShadowFrame,
} from "../../../runtime/gc_rt.ts";
import type { GcGuardAuditReport, LoweredGcProgram } from "../lower/index.ts";
import { LowerUnsupportedError } from "../lower/index.ts";
import { dictTmpl, dynDictHead, fnDictHead, type GenInput, type GenOptions, generateJs, refDictHead, resDictHead } from "./gen.ts";
import type { ArenaEmitterStats } from "./arena_emit.ts";
import { existsSync, readFileSync } from "node:fs";
import { resolve as resolvePath } from "node:path";
import { loadPackage, reachableModules, type LoadedPackage } from "../../module/package.ts";
import { coreOf, lowerType } from "../../core/lower.ts";
import { moduleKeyOf } from "../../core/ast.ts";
import { declKeyOfDecl, modKeyIn, unameOfKey } from "../../sema/type_names.ts";
import { canonicalErrorSpecKey } from "../../sema/type_subst.ts";
import { pruneSpinModule } from "../../sema/spin_prune.ts";
import { resolveTargetConfig, type TargetConfig, type TargetConfigOverrides } from "../../sema/target_config.ts";
import type { EnumDecl, ErrorDecl, FnDecl, ModuleFile, StructDecl, TypeAliasDecl, TypeExpr, TypeName } from "../../frontend/surface_ast.ts";

/** 不支持的构造（生成器桩），归“不可执行”（统一定义在 runtime/jrt.ts，台账 D215） */
export { Unrunnable };

/** 生成代码使用的辅助命名空间 */
const J = {
  Fault,
  TestFail,
  TypeConfusion,
  Unrunnable,
  typeName(v: Value): string {
    return v !== null && typeof v === "object" && "k" in v && v.k === "rec" ? v.t : "?";
  },
  errType(v: Value): string | null {
    return v !== null && typeof v === "object" && "k" in v && v.k === "enum" ? v.t : null;
  },
  mapArr(rt: Runtime, v: Value, f: (x: Value) => Value, elemTy: string | null = null, elemDict?: Value): Value {
    if (v !== null && typeof v === "object" && "k" in v && v.k === "rec" && v.t === "[]") {
      const et = elemTy ?? v.elemTy ?? null;
      return rt.arr(
        Object.keys(v.f).map((k) => f(v.f[k])),
        {
          ...(et !== null ? { elemTy: et } : {}),
          ...(elemDict !== undefined ? { elemDict } : {}),
        },
      );
    }
    return v;
  },
  fillArr(rt: Runtime, n: Value, v: Value, site: string, elemTy: string | null = null, elemDict?: Value): Value {
    // 托管源值 v 到语句临时槽：copy(v) 产出 len 份独立子标签后，源值自身标签随语句末 rt.tend（或故障拆除）释放并重挂子标签，守住标签唯一持有不变量
    rt.tmp(v, site);
    const len = rt.val(n, site);
    if (!isInt(len) || len.v < 0n) throw new Fault("INDEX_OUT_OF_BOUNDS", "数组长度为负", site);
    const count = Number(len.v);
    const items: Value[] = [];
    try {
      for (let i = 0; i < count; i++) items.push(rt.copy(v, site));
    } catch (err) {
      for (const it of items) rt.discard(it, site);
      throw err;
    }
    return rt.arr(items, {
      ...(elemTy !== null ? { elemTy } : {}),
      ...(elemDict !== undefined ? { elemDict } : {}),
    });
  },
  /** for 遍历：Vec 取切片视图（元素位置随视图失效）、str/String 取 str 视图；mut []T 降级为只读冻结子视图；定长数组与只读视图原样 */
  iterView(rt: Runtime, place: Value, site: string): Value {
    const base = rt.deref(rt.val(place, site), site);
    if (base !== null && typeof base === "object" && "k" in base && base.k === "vec") return rt.asSlice(place, site);
    if (base !== null && typeof base === "object" && "k" in base && base.k === "str") return rt.asStr(place, site);
    if (base !== null && typeof base === "object" && "k" in base && base.k === "view" && base.sb === null && base.mutable === true) {
      return rt.demote(place, site, false);
    }
    return place;
  },
  /** J7：切片/数组形参的元素字典按首元素猜类型；空容器无元素可取，退化为 hint/未知字典 */
  dictOfElem(rt: Runtime, arg: Value, site: string, allowedMethods: readonly string[] | null, nameHint: string | null) {
    if (rt.len(arg, site) === 0n) return rt.dictOf(undefined, site, allowedMethods, nameHint);
    return rt.dictOf(rt.val(rt.index(arg, rt.int(0n, "isize"), site), site), site, allowedMethods, nameHint);
  },
  // ---- S2.6-3 共用降级层运行时辅助（影子槽 / 复合根 / KA 守卫 / 泛型字典 gcDesc） ----
  cellGcVal(rt: Runtime, c: Cell, site: string): Value {
    if (c.dead || c.state !== "alive") return null;
    let v = c.value;
    if (v !== null && typeof v === "object" && "k" in v && v.k === "loc") v = rt.val(v, site);
    if (v === null || v === undefined) return null;
    if (typeof v === "object" && "k" in v && (v.k === "gc" || v.k === "gc_guard")) return v;
    throw new TypeConfusion(`jrt：gc 影子槽期望 gc 引用或 null，得到 ${typeof v === "object" && "k" in v ? String((v as { k: unknown }).k) : typeof v} @${site}`);
  },
  compLink(
    rt: Runtime,
    c: Cell,
    typeIdx: number,
    hostKind: Exclude<CompositeRootHostKind, "handle_table">,
    name: string,
    site: string,
    typeDicts?: readonly Value[],
  ): void {
    if (typeIdx <= 0 || c.dead || c.state !== "alive") return;
    const v = c.value;
    if (v !== null && typeof v === "object" && "k" in v && v.k === "loc") return;
    rt.gcCompLink(c, typeIdx, hostKind, name, site, typeDicts);
  },
  compLinkRet(
    rt: Runtime,
    c: Cell,
    typeIdx: number,
    name: string,
    site: string,
    typeDicts?: readonly Value[],
  ): JnGcCompositeRoot | null {
    if (typeIdx <= 0 || c.value === null || c.value === undefined) return null;
    return rt.gcCompLink(c, typeIdx, "stack_temp", name, site, typeDicts);
  },
  compUnlink(rt: Runtime, c: Cell, site: string): void {
    if (c.gcCompRoot !== null && !c.gcCompRoot.unlinked) {
      const r = c.gcCompRoot;
      c.gcCompRoot = null;
      rt.gcCompUnlink(r, site);
    }
  },
  compUnlinkIfMoved(rt: Runtime, loc: Value, site: string): void {
    if (
      loc !== null &&
      typeof loc === "object" &&
      "k" in loc &&
      loc.k === "loc" &&
      loc.path.length === 0 &&
      loc.cell.state === "moved"
    ) {
      J.compUnlink(rt, loc.cell, site);
      rt.gcClearMovedCellRoot(loc.cell, site);
    }
  },
  takeTempDirect(rt: Runtime, loc: Loc, sf: JnGcShadowFrame, slotIdx: number, site: string): Value {
    const v = rt.take(loc, site);
    rt.gcShadowSet(sf, slotIdx, null, site);
    return v;
  },
  takeTempComp(rt: Runtime, loc: Loc, site: string): Value {
    const v = rt.take(loc, site);
    J.compUnlink(rt, loc.cell, site);
    return v;
  },
  bindKaGuard(rt: Runtime, sf: JnGcShadowFrame, slotIdx: number, c: Cell, site: string): void {
    const v = c.value;
    if (v !== null && typeof v === "object" && "k" in v && v.k === "gc_guard") {
      rt.gcShadowSet(sf, slotIdx, v.obj, site);
      rt.gcShadowBindCell(sf, slotIdx, c, site);
    }
  },
  unwrapRetGc(v: Value): Value {
    if (v !== null && typeof v === "object" && "k" in v && v.k === "res") return v.ok ? v.v : null;
    return v;
  },
  unwrapRetGcDirect(v: Value): Value {
    const inner = J.unwrapRetGc(v);
    if (inner === null || inner === undefined) return null;
    if (typeof inner === "object" && "k" in inner && (inner.k === "gc" || inner.k === "gc_guard")) return inner;
    throw new TypeConfusion(`jrt：gc 返回槽期望 gc 引用或 null，得到 ${typeof inner === "object" && "k" in inner ? String((inner as { k: unknown }).k) : typeof inner}`);
  },
  withGcDesc(td: Value, gcDesc: number): Value {
    if (td !== null && typeof td === "object" && "k" in td && td.k === "tdict") return { ...td, gcDesc };
    return td;
  },
  mkHfn(fn: (...args: Value[]) => Value, env: Cell[], envTypeIdx: number, dicts?: readonly Value[]): Value {
    return { k: "hfn", fn, env, envTypeIdx, ...(dicts !== undefined ? { dicts } : {}) };
  },
};

export interface Parsed {
  readonly inputs: GenInput[];
  readonly parseErrors: string[];
}

/** 解析源文本：.jn 整文件（自动按单源 TargetConfig 裁剪第一类 @spin if）；.jni / .md 取 jenny_decl、jenny、jenny_test 围栏 */
export function parseSource(
  text: string,
  file: string,
  target?: TargetConfig,
  pairedBpFiles?: readonly ModuleFile[],
): Parsed {
  const { segments, diagnostics } = extractSegments(text, file);
  const parseErrors = diagnostics.map((d) => `${file}:${d.line} ${d.message}`);
  const inputs: GenInput[] = [];
  const effTarget = target ?? resolveTargetConfig();
  for (const seg of segments) {
    // 补空行使行号对齐原文件（.jni 的围栏不从第 1 行开始），运行时点位才能直接定位
    const code = "\n".repeat(Math.max(0, seg.lineOffset - 1)) + seg.code;
    const lx = lex(code, file);
    const pr = parseTokens(lx.tokens, file);
    let segHasError = false;
    for (const d of [...lx.diagnostics, ...pr.diagnostics]) {
      // 解析阶段的警告（W 码，如 W0304）不阻断：与 jenny check 一致，只有错误才算“解析失败”（P-27 触点 14：免得每条新的表面警告都要改探针）
      if ((d as { code?: string }).code?.startsWith("W") === true) continue;
      segHasError = true;
      parseErrors.push(`${file}:${d.span.startLine} ${d.message}`);
    }
    let ast = pr.file;
    if (!segHasError && seg.fenceKind === "jn") {
      ast = pruneSpinModule(ast, effTarget, pairedBpFiles).file;
    }
    inputs.push({ file, ast, fenceKind: seg.fenceKind });
  }
  return { inputs, parseErrors };
}

export interface TestOutcome {
  readonly name: string;
  readonly kind: "pass" | "fail" | "violation" | "leak" | "fault" | "unrunnable" | "timeout" | "illtyped";
  readonly detail: string;
  /** `kind === "fault"` 时的故障名（core/04 §7，如 `BORROW_COUNT_OVERFLOW`）；`detail` 里是同一个名字加说明 */
  readonly fault?: string;
  /** 本次运行记录的轻微级事件条数（`HANDLE_DESTROY_WITH_LIVE_GUARD` 等，core/04 §7.2：记录、继续执行）；0 条时省略。不改变 `pass` 判定（J2） */
  readonly minor?: number;
  /**
   * 台账 D103：违例是 `READ_UNINIT`，且这次运行在违例之前调过外部函数桩（`rt.extern`，返回 `undefined`）。桩的结果不是抽象机里真实存在的值，
   * 读它报未初始化是桩的产物，不是程序的内存违例；差分工具（`corpus.ts` 的 `isBad`）据此把这次运行归入“未验证”。`kind` 仍是 `violation`
   * （`jenny run` 照旧报告）。只覆盖 `READ_UNINIT`：其他违例种类、没调过桩的运行里的 `READ_UNINIT` 都照常判违例。
   */
  readonly viaExtern?: true;
  /** JrtProfiler 切片 A1：开启 profile: true 时附带的单测级旁路抽象机计数报告 */
  readonly profile?: TestProfileReport;
}

export interface Loaded {
  readonly rt: Runtime;
  readonly fns: Record<string, (...args: Value[]) => Value>;
  readonly tests: readonly { name: string; fn: () => Value; site: string }[];
  readonly code: string;
  readonly unsupported: readonly string[];
  /** 全装载单元（含依赖模块）的类型与别名声明，供自动驱动构造跨包与别名实参 */
  readonly allDecls?: Decls;
  /** Arena 后端静态检查发射与消除统计（默认不消除时 elided 均为 0） */
  readonly arenaStats: ArenaEmitterStats;
  /** JrtProfiler 切片 A2：本次装载是否启用了 gen.ts 帧/循环/消检旁路钩子 */
  readonly emitProfileHooks: boolean;
  /** JrtProfiler 切片 A2：各输入文件（GenInput.file）经 stampInputs 后的精确模块键映射 */
  readonly fileModKeys: Readonly<Record<string, string>>;
  /** JrtProfiler 切片 A2：load 时绑定的默认目标模块键列表（可被 runOne 覆盖） */
  readonly targetModKeys?: readonly string[];
  /** S2.6-3：GC 隐式守卫静态审计报告（供 --gc-guard-audit 与 U5 门禁消费） */
  readonly gcGuardAuditReport?: GcGuardAuditReport;
  /** S2.6-3：共用 GC 降级产物（供驱动 D330 根登记与 U8 校验） */
  readonly gcLower?: LoweredGcProgram;
}

export function load(
  inputs: readonly GenInput[],
  budget = 1_000_000,
  pkg: LoadedPackage | null = null,
  opts: RuntimeOptions = {},
  genOpts: GenOptions = {},
  targetModKeys?: readonly string[],
): Loaded {
  const { code, unsupported, typeQuery, arenaStats, fileModKeys, gcGuardAuditReport, gcLower } = generateJs(inputs, pkg, genOpts);
  const allDecls = collectDecls(inputs.map((i) => i.ast));
  const install = runInNewContext(`(function () {\n${code}\n})()`, {}) as (
    rt: Runtime,
    j: typeof J,
  ) => { fns: Record<string, (...args: Value[]) => Value>; tests: { name: string; fn: () => Value; site: string }[] };
  const rt = new Runtime(budget, opts);
  // R9-B2：字典布局 / typeid 与静态 sizeof/alignof/typeid 共用同一组查询函数
  rt.setTypeQuery(typeQuery);
  rt.enter(); // 全局作用域（调用实参的临时与驱动绑定）
  const m = install(rt, J);
  // 生成代码在 vm 沙箱的 realm 中创建对象；测试表转成宿主 realm 的数组
  return {
    rt,
    fns: m.fns,
    tests: Array.from(m.tests, (t) => ({ ...t })),
    code,
    unsupported,
    allDecls,
    arenaStats,
    emitProfileHooks: genOpts.emitProfileHooks === true,
    fileModKeys,
    ...(targetModKeys !== undefined ? { targetModKeys } : {}),
    gcGuardAuditReport,
    ...(gcLower !== null && gcLower !== undefined ? { gcLower } : {}),
  };
}

/** 执行一个零参函数并归类（蓝图测试与驱动共用）；本次运行记录的轻微级事件条数附在结果里（J2） */
export function runOne(
  ld: Loaded,
  name: string,
  fn: () => Value,
  targetModKeys?: readonly string[],
): TestOutcome {
  const before = ld.rt.minorEvents.length;
  const o = runOneInner(ld, name, fn, targetModKeys);
  const minor = ld.rt.minorEvents.length - before;
  return minor > 0 ? { ...o, minor } : o;
}

function runOneInner(
  ld: Loaded,
  name: string,
  fn: () => Value,
  targetModKeys?: readonly string[],
): TestOutcome {
  const rt = ld.rt;
  const mark = rt.mark();
  const externBefore = rt.externCalls;
  const scopeDepth0 = rt.depth;
  const tempMark0 = rt.tmark();
  const stackMark0 = rt.stackMark();
  const exclMark0 = rt.exclWatermark();
  rt.beginGcDomain();
  const effTargets = targetModKeys ?? ld.targetModKeys;
  const activeTargets =
    ld.emitProfileHooks && effTargets !== undefined && effTargets.length > 0
      ? effTargets
      : undefined;
  rt.profBeginTest(name, tempMark0, activeTargets);

  let profFinalized = false;
  const finish = (outcome: TestOutcome): TestOutcome => {
    profFinalized = true;
    const profile = rt.profEndTest(outcome.kind, rt.externCalls - externBefore);
    return profile !== null ? { ...outcome, profile } : outcome;
  };

  const classifyException = (e: unknown): TestOutcome => {
    if (e instanceof Violation) {
      const viaExtern = e.kind === "READ_UNINIT" && rt.externCalls > externBefore;
      return viaExtern
        ? { name, kind: "violation", detail: e.message, viaExtern: true }
        : { name, kind: "violation", detail: e.message };
    }
    if (e instanceof Fault) return { name, kind: "fault", detail: e.message, fault: e.fault };
    if (e instanceof TestFail) return { name, kind: "fail", detail: e.message };
    if (e instanceof StepLimit) return { name, kind: "timeout", detail: e.message };
    if (e instanceof TypeConfusion) return { name, kind: "illtyped", detail: e.message };
    // JS 栈溢出：深递归或析构链（core/04 §7.5 STACK_OVERFLOW，致命级故障）。生成代码跑在 vm 上下文里，那里抛的 RangeError 来自另一 realm，
    // `instanceof RangeError` 判不出来（同下面的 ReferenceError），按名字判
    const errName = (e as { name?: unknown } | null)?.name;
    if ((e instanceof RangeError || errName === "RangeError") && /call stack/.test(String((e as { message?: unknown }).message))) {
      return { name, kind: "fault", detail: "STACK_OVERFLOW: 调用栈溢出", fault: "STACK_OVERFLOW" };
    }
    // S1.6：`val a = a` 这类自引用读到未初始化的 JS 绑定：与未声明名字同类，归不可执行，不算干净
    // 生成代码跑在 vm 上下文里，异常来自另一 realm，只能按名字判
    if ((e as { name?: unknown } | null)?.name === "ReferenceError") {
      return { name, kind: "unrunnable", detail: `未声明或未初始化的名字：${(e as { message?: unknown }).message}` };
    }
    if (e instanceof Unrunnable || (e instanceof Error && e.constructor.name === "Unrunnable")) {
      return { name, kind: "unrunnable", detail: e.message };
    }
    throw e;
  };

  try {
    let isErrRes = false;
    try {
      const r = fn();
      isErrRes = r !== null && typeof r === "object" && "k" in r && r.k === "res" && !r.ok;
      // Q1 选 A（next/03 §12 W2-1 ①）：正常返回与 ? 错误返回均先 discard 返回值，再走完整同步域结束第 2.1～7 步
      rt.discard(r, "<驱动>");
    } catch (e) {
      // Q1 选 A / FC-S272-6 / D333：仅可恢复 Fault 进入第 1 步退栈展开 + 第 2.1～7 步故障拆除；
      // Violation / TypeConfusion / StepLimit / TestFail / Unrunnable / 自身致命 Fault 绝不运行用户钩子，只关域并静默复位栈/临时水位
      if (e instanceof Fault && !JN_GC_FATAL_FAULT_CODES.has(e.fault)) {
        try {
          const afterStep1 = rt.unwindForFaultTeardown(scopeDepth0, tempMark0, e, "<fault_unwind>", stackMark0);
          if (JN_GC_FATAL_FAULT_CODES.has(afterStep1.fault)) {
            rt.closeGcDomain();
            return finish({ name, kind: "fault", detail: afterStep1.message, fault: afterStep1.fault });
          }
          const rep = rt.endGcDomain({ initialFault: afterStep1, site: "<fault_domain_end>" });
          if (rep.fatalFault !== null) {
            return finish({ name, kind: "fault", detail: rep.fatalFault.message, fault: rep.fatalFault.fault });
          }
          // 设计卡 FC-4 / T19 已退役：非致命可恢复故障完整拆除（Done）后默认强制核查 gc 隐式守卫与资源泄漏
          if (rep.terminalPhase === "Done") {
            if (rep.leakedGuards.length > 0 || rep.residualAccessCount > 0) {
              const desc = rep.leakedGuards
                .map((g) => `#${g.id}(${g.mode}@${g.site} -> ${g.obj.typeName}#${g.obj.id})`)
                .join(", ");
              return finish({
                name,
                kind: "leak",
                detail: `故障拆除后存在 ${rep.leakedGuards.length} 个未释放 gc 隐式守卫（访问侧表残留 ${rep.residualAccessCount} 项）：${desc}`,
              });
            }
            if (rep.claimedFullCleanup) {
              const leaks = rt.leaks(mark);
              if (leaks.length > 0) {
                return finish({ name, kind: "leak", detail: `故障拆除后泄漏：${leaks.map((l) => l.message).join("; ")}` });
              }
              const exclLeaks = rt.leakedExclusiveTags(exclMark0);
              if (exclLeaks > 0) {
                return finish({
                  name,
                  kind: "leak",
                  detail: `故障拆除后存在 ${exclLeaks} 个未释放独占借用标签：${rt.describeLeakedExclusiveTags(exclMark0)}`,
                });
              }
            }
          }
          return finish({ name, kind: "fault", detail: afterStep1.message, fault: afterStep1.fault });
        } catch (teardownErr) {
          rt.discardScopesAndTempsTo(scopeDepth0, tempMark0, stackMark0);
          rt.closeGcDomain();
          return finish(classifyException(teardownErr));
        }
      }
      rt.discardScopesAndTempsTo(scopeDepth0, tempMark0, stackMark0);
      rt.closeGcDomain();
      return finish(classifyException(e));
    }

    // S2.7-2（T17 已退役）：完整同步域结束第 2.1～7 步协议（next/03 §12 / §13.4–§13.5）
    let report;
    try {
      report = rt.endGcDomain();
    } catch (e) {
      rt.discardScopesAndTempsTo(scopeDepth0, tempMark0, stackMark0);
      rt.closeGcDomain();
      return finish(classifyException(e));
    }
    if (report.fatalFault !== null) {
      return finish({ name, kind: "fault", detail: report.fatalFault.message, fault: report.fatalFault.fault });
    }
    if (report.firstFault !== null) {
      return finish({ name, kind: "fault", detail: report.firstFault.message, fault: report.firstFault.fault });
    }
    if (report.leakedGuards.length > 0 || report.residualAccessCount > 0) {
      const desc = report.leakedGuards
        .map((g) => `#${g.id}(${g.mode}@${g.site} -> ${g.obj.typeName}#${g.obj.id})`)
        .join(", ");
      return finish({
        name,
        kind: "fail",
        detail: `域结束时存在 ${report.leakedGuards.length} 个未释放 gc 隐式守卫（访问侧表残留 ${report.residualAccessCount} 项）：${desc}`,
      });
    }
    // 核对补充 #5（答复 #1）：--strict-gc-cycles 在第 5 步清理完成后判测试失败，detail 以 GC_CYCLE_LEAK_DETECTED 开头
    if (rt.strictGcCycles && report.cycleLeakDetected) {
      return finish({
        name,
        kind: "fail",
        detail: "GC_CYCLE_LEAK_DETECTED: rc_only 域结束检出残余强引用环（--strict-gc-cycles）",
      });
    }
    if (isErrRes) {
      return finish({ name, kind: "fail", detail: "? 传出错误值" });
    }
    const leaks = rt.leaks(mark);
    if (leaks.length > 0) return finish({ name, kind: "leak", detail: leaks.map((l) => l.message).join("; ") });
    const exclLeaks = rt.leakedExclusiveTags(exclMark0);
    if (exclLeaks > 0) {
      return finish({
        name,
        kind: "leak",
        detail: `域结束时存在 ${exclLeaks} 个未释放独占借用标签：${rt.describeLeakedExclusiveTags(exclMark0)}`,
      });
    }
    return finish({ name, kind: "pass", detail: "" });
  } finally {
    // FC-PROF-3：未归类的内部异常经 classifyException 重抛时，确保单次兜底清栈（不重复结算）
    if (!profFinalized) {
      profFinalized = true;
      rt.profEndTest("fault", rt.externCalls - externBefore);
    }
  }
}

// ============================================================================
// R5：自动驱动——按形参类型构造实参，调用无入口的函数
// ============================================================================


/** 构造不出实参（vnext 类型、泛型、dyn 等）：该函数归“不可执行” */
export class NoDriver extends Error {}

const INT_NAMES = new Set(["i8", "i16", "i32", "i64", "u8", "u16", "u32", "u64", "isize", "usize"]);

export interface Decls {
  readonly fns: Map<string, FnDecl>;
  readonly structs: Map<string, StructDecl>;
  readonly enums: Map<string, EnumDecl | ErrorDecl>;
  readonly aliases?: Map<string, TypeAliasDecl>;
  /** `impl Trait for Concrete` 登记表（Trait 名 → 具体类型唯一名列表），供 `gc dyn Trait` 自动驱动造样本 */
  readonly traitImpls?: Map<string, string[]>;
}

/**
 * 驱动按运行期登记的名字造值：声明名在这次装载的全部类型里重复时，登记名是带模块的唯一名（`Msg~case`），
 * 类型名节点上名字解析写的身份键（装载 / 生成时已写）换成它；没有身份的（内建、泛型形参）取写法
 */
function driverTypeName(t: TypeName): string {
  const core = lowerType(t) as { declKey?: string };
  return core.declKey !== undefined ? unameOfKey(core.declKey) : (t.path[t.path.length - 1] ?? "");
}

export function collectDecls(asts: readonly ModuleFile[]): Decls {
  const d: Decls = { fns: new Map(), structs: new Map(), enums: new Map(), aliases: new Map(), traitImpls: new Map() };
  const cores = asts.map((a) => coreOf(a));
  const headKey = cores[0] !== undefined ? moduleKeyOf(cores[0]) : "<main>";
  for (const [i, ast] of asts.entries()) {
    const un = (name: string): string => unameOfKey(declKeyOfDecl(modKeyIn(cores[i]!, headKey), name));
    for (const it of ast.items) {
      // 两个模块里同名的函数都要能被驱动：后来者换个键（`名#序号`），`fns.values()` 仍是全部；按名取（`--fn`）取第一个
      if (it.kind === "FnDecl" && it.body !== null && !it.isIter) d.fns.set(d.fns.has(it.name) ? `${it.name}#${d.fns.size}` : it.name, it);
      if (it.kind === "StructDecl") d.structs.set(un(it.name), it);
      if (it.kind === "EnumDecl" || it.kind === "ErrorDecl") d.enums.set(un(it.name), it);
      if (it.kind === "TypeAliasDecl" && it.targets.length === 1) {
        d.aliases!.set(un(it.name), it);
        if (!d.aliases!.has(it.name)) d.aliases!.set(it.name, it);
      }
      if (it.kind === "ImplDecl" && it.forType !== null && it.forType.kind === "TypeName") {
        const concrete = driverTypeName(it.forType);
        const traitKeys = new Set([driverTypeName(it.target), it.target.path[it.target.path.length - 1] ?? ""]);
        for (const tk of traitKeys) {
          if (tk === "") continue;
          const list = d.traitImpls!.get(tk) ?? [];
          if (!list.includes(concrete)) list.push(concrete);
          d.traitImpls!.set(tk, list);
        }
      }
    }
  }
  return d;
}

const DS = "<自动驱动>";

/** 取值组数（R6 多组输入）：组 0 为 R5 默认值 */
export const VARIANTS = 4;

/** D330 根治（U1）：驱动查询类型对应 GC 描述符索引并同步按需登记的新条目至 rt */
function driverTypeIdx(rt: Runtime, t: TypeExpr | null, gcLower?: LoweredGcProgram): number {
  if (t === null || gcLower === undefined) return 0;
  const prevLen = gcLower.typeTable.length;
  let idx: number;
  try {
    idx = gcLower.lookupTypeIdx(lowerType(t));
  } catch (e) {
    if (e instanceof LowerUnsupportedError) throw new Unrunnable(e.message);
    throw e;
  }
  if (gcLower.typeTable.length > prevLen) {
    for (let i = prevLen; i < gcLower.typeTable.length; i++) {
      const entry = gcLower.typeTable[i]!;
      rt.defineGcType(entry.idx, entry.desc);
    }
  }
  return idx;
}

function driverHoldTmp(rt: Runtime, val: Value, typeIdx: number, name: string, typeDicts?: readonly Value[]): Loc {
  const loc = rt.tmp(val, DS);
  if (typeIdx > 0) rt.gcCompLink(loc.cell, typeIdx, "stack_temp", name, DS, typeDicts);
  return loc;
}

function driverTakeTmp(rt: Runtime, loc: Loc): Value {
  const v = rt.take(loc, DS);
  J.compUnlink(rt, loc.cell, DS);
  return v;
}

/** 按声明类型构造实例字典（R8：驱动值须携带 dicts 供运行期目标模式分派；D330 同步写入 gcDesc）。
    裸形参/未知头给 "?" 占位字典——值仍可驱动，impl 匹配把它当具体类型绑定 */
function sampleDict(rt: Runtime, t: TypeExpr, d: Decls, gcLower?: LoweredGcProgram): Value {
  const wrap = (v: Value): Value => {
    if (gcLower === undefined || gcLower.typeTable.length <= 1) return v;
    return J.withGcDesc(v, driverTypeIdx(rt, t, gcLower));
  };
  switch (t.kind) {
    case "TypeName": {
      const n = t.path.length === 1 ? driverTypeName(t) : (t.path[t.path.length - 1] ?? "?");
      const args = t.segArgs[t.segArgs.length - 1] ?? [];
      if (args.length === 0) return wrap(rt.dictOfType(n, DS));
      const decl = d.structs.get(n) ?? d.enums.get(n);
      const argDicts = args.map((a, idx) =>
        // 常量泛型实参（如 `Gn<i8.MAX>`）不是类型实参，不参与 GC 描述符查询
        decl !== undefined && "typeParams" in decl && decl.typeParams[idx]?.isConst === true
          ? sampleDict(rt, a, d, undefined)
          : sampleDict(rt, a, d, gcLower),
      );
      return wrap(rt.dictOfInst(n, argDicts, DS, null, null, dictTmpl(lowerType(t), n)));
    }
    case "TypeConstArg": {
      const e = t.expr;
      if (e.kind === "LiteralExpr") {
        try {
          return rt.int(BigInt(e.value.replaceAll("_", "")), "isize");
        } catch {
          return wrap(rt.dictOfType("?", DS));
        }
      }
      return wrap(rt.dictOfType("?", DS));
    }
    case "TypeArray": {
      const len = t.lenExpr !== undefined ? rt.int(0n, "isize") : rt.int(BigInt(t.len !== "" ? t.len : "0"), "isize");
      return wrap(rt.dictOfArr(len, sampleDict(rt, t.elem, d, gcLower) as never, DS));
    }
    case "TypeSlice": return wrap(rt.dictOfInst(t.mutable === true ? "mut []" : "[]", [sampleDict(rt, t.elem, d, gcLower)], DS, null, null, dictTmpl(lowerType(t), null)));
    case "TypeTuple": return wrap(rt.dictOfInst("tup", t.items.map((i) => sampleDict(rt, i, d, gcLower)), DS, null, null, dictTmpl(lowerType(t), null)));
    case "TypeNullable": return wrap(rt.dictOfInst("T?", [sampleDict(rt, t.inner, d, gcLower)], DS, null, null, dictTmpl(lowerType(t), null)));
    case "TypeRef": {
      const head = refDictHead(t.ctor, t.params);
      return wrap(rt.dictOfInst(head, [sampleDict(rt, t.inner, d, gcLower)], DS, null, null, dictTmpl(lowerType(t), null)));
    }
    case "TypeDyn": {
      const coreDyn = lowerType(t) as Extract<import("../../core/ast.ts").TypeExpr, { kind: "TypeDyn" }>;
      const trName = t.target.path.length === 1 ? driverTypeName(t.target) : (t.target.path[t.target.path.length - 1] ?? "?");
      const head = dynDictHead(t.mode === "mut", trName);
      const targs = t.target.segArgs[t.target.segArgs.length - 1] ?? [];
      if (targs.length > 0) {
        const argDicts = targs.map((a) => sampleDict(rt, a, d, gcLower));
        return wrap(rt.dictOfInst(head, argDicts, DS, null, null, dictTmpl(coreDyn, trName)));
      }
      return wrap(rt.dictOfType(head, DS, null, dictTmpl(coreDyn, trName)));
    }
    case "TypeResult": {
      const coreRes = lowerType(t) as Extract<import("../../core/ast.ts").TypeExpr, { kind: "TypeResult" }>;
      const errKey = canonicalErrorSpecKey(coreRes.error) ?? "AnyError";
      return wrap(rt.dictOfInst(resDictHead(errKey), [sampleDict(rt, t.ok, d, gcLower)], DS, null, null, dictTmpl(coreRes, null)));
    }
    case "TypeFn": {
      const coreFn = lowerType(t) as Extract<import("../../core/ast.ts").TypeExpr, { kind: "TypeFn" }>;
      const head = fnDictHead(coreFn.paramModes, canonicalErrorSpecKey(coreFn.ret.error));
      const argDicts = [...t.params.map((p) => sampleDict(rt, p, d, gcLower)), sampleDict(rt, t.ret.type, d, gcLower)];
      return wrap(rt.dictOfInst(head, argDicts, DS, null, null, dictTmpl(coreFn, null)));
    }
    default: return wrap(rt.dictOfType("?", DS));
  }
}

/**
 * 按类型构造一个实参值。组号改变取值以覆盖不同路径（R6）：
 * 整数 1 / 0 / 2 / -1（无符号取 3）、序列长度 2 / 0 / 3 / 1、组 1 的可空取 null、布尔交替、枚举按组轮换变体
 */
/** R8：类型形参 → 实参的浅层替换（驱动取样用）——`W<i32>` 的字段 `v: T` 取样为 i32 */
function substTy(t: TypeExpr, env: ReadonlyMap<string, TypeExpr>): TypeExpr {
  switch (t.kind) {
    case "TypeName": {
      if (t.path.length === 1 && (t.segArgs[0]?.length ?? 0) === 0) {
        const hit = env.get(t.path[0] ?? "");
        if (hit !== undefined) return hit;
      }
      if (t.segArgs.some((a) => a.length > 0)) {
        return { ...t, segArgs: t.segArgs.map((a) => a.map((x) => substTy(x, env))) };
      }
      return t;
    }
    case "TypeArray": return { ...t, elem: substTy(t.elem, env), lenExpr: t.lenExpr };
    case "TypeSlice": return { ...t, elem: substTy(t.elem, env) };
    case "TypeTuple": return { ...t, items: t.items.map((i) => substTy(i, env)) };
    case "TypeNullable": return { ...t, inner: substTy(t.inner, env) };
    case "TypeRef": return { ...t, inner: substTy(t.inner, env) };
    case "TypeFn":
      return {
        ...t,
        params: t.params.map((p) => substTy(p, env)),
        ret: t.ret !== null ? { ...t.ret, type: substTy(t.ret.type, env) } : t.ret,
      };
    default:
      return t;
  }
}

/** `handle T` / `handle(own) T` / `borrow T` / `borrow(mut) T` 的样本值（D330：传入 payloadGcTypeIdx） */
function sampleHandleLike(
  rt: Runtime,
  t: Extract<TypeExpr, { kind: "TypeRef" }>,
  d: Decls,
  depth: number,
  variant: number,
  gcLower?: LoweredGcProgram,
): Value {
  const own = t.ctor === "handle" && t.params.includes("own");
  // 组 1 的弱柄给空值（与 `T?` 的 null 组同一轮换）
  if (t.ctor === "handle" && !own && variant % VARIANTS === 1) return null;
  const inner = t.inner.kind === "TypeName" && t.inner.path.length === 1 ? driverTypeName(t.inner) : "?";
  const payloadIdx = driverTypeIdx(rt, t.inner, gcLower);
  const main = rt.newHandle(inner, sampleValue(rt, t.inner, d, depth + 1, variant, new Map(), false, undefined, false, gcLower), DS, null, payloadIdx);
  if (own) return main;
  // 主柄由驱动作用域持有（先登记、后析构：之后登记的 guard 先于它析构）
  rt.decl("<句柄主柄>", main, true, DS);
  if (t.ctor === "handle") return rt.call(main, "weak", [], DS);
  return rt.sampleGuard(main, t.params.includes("mut"), DS);
}

/** 判断一个类型别名最终是否指向 arena / BumpArena（仅在此情况下驱动才展开，避免误改变与 Arena 无关的既有 exec: driver 语料） */
function isArenaTargetType(t: TypeExpr, d: Decls, seen: ReadonlySet<string> = new Set()): boolean {
  if (t.kind === "TypeRef") return t.ctor === "arena";
  if (t.kind === "TypeName") {
    const n = driverTypeName(t);
    if (n === "BumpArena") return true;
    if (seen.has(n)) return false;
    const alias = d.aliases?.get(n);
    if (alias !== undefined && alias.targets.length === 1) {
      const next = new Set(seen);
      next.add(n);
      return isArenaTargetType(alias.targets[0]!, d, next);
    }
  }
  return false;
}

/** `arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T` 的样本值（含递归防环封口） */
function sampleArenaLike(
  rt: Runtime,
  t: Extract<TypeExpr, { kind: "TypeRef" }>,
  d: Decls,
  depth: number,
  variant: number,
  visiting: ReadonlyMap<string, number>,
  extraDecls?: Decls,
): Value {
  // 组 1 覆盖空胖指针（null）；其余组在驱动作用域新建 BumpArena 分配非空样本
  if (variant % VARIANTS === 1) return null;
  const mut = t.params.includes("mut");
  const mergedD: Decls = extraDecls === undefined
    ? d
    : {
        fns: d.fns,
        structs: new Map([...extraDecls.structs, ...d.structs]),
        enums: new Map([...extraDecls.enums, ...d.enums]),
        aliases: new Map([...(extraDecls.aliases ?? []), ...(d.aliases ?? [])]),
      };
  let inner: TypeExpr = t.inner;
  if (inner.kind === "TypeName") {
    const alias = mergedD.aliases?.get(driverTypeName(inner)) ?? mergedD.aliases?.get(inner.path[inner.path.length - 1] ?? "");
    if (alias !== undefined && alias.targets.length === 1) inner = alias.targets[0]!;
  }
  const a = rt.arenaNew(rt.int(64n, "isize"), DS);
  const aCell = rt.decl("<驱动 Arena>", a, true, DS);
  const aLoc = rt.loc(aCell, [], DS);
  if (inner.kind === "TypeName" && inner.path.length === 1 && inner.path[0] === "str") {
    return rt.call(aLoc, "alloc_str", [rt.literal("abc")], DS);
  }
  if (inner.kind === "TypeSlice" && !inner.mutable) {
    const elemName = inner.elem.kind === "TypeName" ? driverTypeName(inner.elem) : null;
    if (elemName !== null && (visiting.get(elemName) ?? 0) >= 2) {
      if (mut) return rt.call(aLoc, "empty_slice", [], DS);
      const ev = rt.vec("?", DS);
      const res = rt.call(aLoc, "alloc_slice", [rt.asSlice(ev, DS)], DS);
      rt.dropValue(ev, DS);
      return res;
    }
    const v = rt.vec("?", DS);
    const len = depth >= 1 ? 1 : Math.max([2, 1, 3, 1][variant % VARIANTS] ?? 2, 1);
    for (let i = 0; i < len; i++) {
      rt.push(v, sampleValue(rt, inner.elem, mergedD, depth + 1, variant, visiting, true, extraDecls), DS);
    }
    const res = rt.call(aLoc, mut ? "alloc_slice_mut" : "alloc_slice", [rt.asSlice(v, DS)], DS);
    rt.dropValue(v, DS);
    return res;
  }
  const innerName = inner.kind === "TypeName" ? driverTypeName(inner) : null;
  if (innerName !== null && (visiting.get(innerName) ?? 0) >= 2) {
    return null;
  }
  const elemVal = sampleValue(rt, inner, mergedD, depth + 1, variant, visiting, true, extraDecls);
  const ptr = rt.arenaAllocObj(aLoc, innerName ?? "?", elemVal, DS);
  return mut ? ptr : { ...ptr, mut: false };
}

/** 判断一个类型别名最终是否指向 gc 引用族（仅在此情况下驱动展开单目标别名，不改变非 gc/arena 既有语料） */
function isGcTargetType(t: TypeExpr, d: Decls, seen: ReadonlySet<string> = new Set()): boolean {
  if (t.kind === "TypeRef") return t.ctor === "gc";
  if (t.kind === "TypeNullable") return isGcTargetType(t.inner, d, seen);
  if (t.kind === "TypeName") {
    const n = driverTypeName(t);
    if (seen.has(n)) return false;
    const alias = d.aliases?.get(n);
    if (alias !== undefined && alias.targets.length === 1) {
      const next = new Set(seen);
      next.add(n);
      return isGcTargetType(alias.targets[0]!, d, next);
    }
  }
  return false;
}

/** 合并当前模块与依赖模块的声明表（供 arena / gc 跨模块样本构造） */
function mergeDriverDecls(d: Decls, extraDecls?: Decls): Decls {
  if (extraDecls === undefined) return d;
  const traitImpls = new Map<string, string[]>();
  for (const [k, vs] of extraDecls.traitImpls ?? []) traitImpls.set(k, [...vs]);
  for (const [k, vs] of d.traitImpls ?? []) {
    const cur = traitImpls.get(k) ?? [];
    for (const v of vs) if (!cur.includes(v)) cur.push(v);
    traitImpls.set(k, cur);
  }
  return {
    fns: d.fns,
    structs: new Map([...extraDecls.structs, ...d.structs]),
    enums: new Map([...extraDecls.enums, ...d.enums]),
    aliases: new Map([...(extraDecls.aliases ?? []), ...(d.aliases ?? [])]),
    traitImpls,
  };
}

/** `gc T` / `gc(weak) T` / `gc fn(...)` / `gc dyn Trait` 的样本值（含递归防环封口；D330 全路径根登记 + typeIdx） */
function sampleGcLike(
  rt: Runtime,
  t: Extract<TypeExpr, { kind: "TypeRef" }>,
  d: Decls,
  depth: number,
  variant: number,
  visiting: ReadonlyMap<string, number>,
  extraDecls?: Decls,
  gcLower?: LoweredGcProgram,
): Value {
  const mergedD = mergeDriverDecls(d, extraDecls);
  if (t.params.includes("weak")) {
    // 组 1 覆盖空弱引用（null）；其余组由驱动作用域持有强引用宿主并登记根，退出时宿主正常释放无强环
    if (variant % VARIANTS === 1) return null;
    const strongTy: Extract<TypeExpr, { kind: "TypeRef" }> = { ...t, params: [] };
    const host = sampleGcLike(rt, strongTy, mergedD, depth, variant, visiting, extraDecls, gcLower);
    const hostCell = rt.decl("<gc 弱引用宿主>", host, true, DS);
    const hostIdx = driverTypeIdx(rt, strongTy, gcLower);
    if (hostIdx > 0) rt.gcCompLink(hostCell, hostIdx, "stack_local", "<gc 弱引用宿主>", DS);
    return rt.gcWeakCreate(host, DS);
  }
  let inner: TypeExpr = t.inner;
  if (inner.kind === "TypeName") {
    const alias = mergedD.aliases?.get(driverTypeName(inner)) ?? mergedD.aliases?.get(inner.path[inner.path.length - 1] ?? "");
    if (alias !== undefined && alias.targets.length === 1) inner = alias.targets[0]!;
  }
  if (inner.kind === "TypeFn") {
    const f = sampleValue(rt, inner, mergedD, depth + 1, variant, visiting, false, extraDecls, true, gcLower) as (...args: Value[]) => Value;
    return rt.gcFn(f, [], DS, 0);
  }
  if (inner.kind === "TypeDyn") {
    const traitKey = driverTypeName(inner.target);
    const shortKey = inner.target.path[inner.target.path.length - 1] ?? "";
    const impls = mergedD.traitImpls?.get(traitKey) ?? mergedD.traitImpls?.get(shortKey) ?? [];
    const concrete = impls.find((nm) => mergedD.structs.has(nm) || mergedD.enums.has(nm));
    if (concrete === undefined) throw new NoDriver(`gc dyn ${shortKey} 缺少可构造的具体实现`);
    const synthTy: TypeName = { kind: "TypeName", path: [concrete], segArgs: [[]], span: inner.span };
    const concreteVal = sampleValue(rt, synthTy, mergedD, depth + 1, variant, visiting, false, extraDecls, true, gcLower);
    const concreteIdx = driverTypeIdx(rt, synthTy, gcLower);
    if (concreteIdx > 0) {
      const loc = driverHoldTmp(rt, concreteVal, concreteIdx, `<driver gc dyn ${concrete}>`);
      const g = rt.gcAllocFromLoc(concrete, loc, DS, null, concreteIdx);
      J.compUnlink(rt, loc.cell, DS);
      return g;
    }
    return rt.gcAlloc(concrete, concreteVal, DS, null, 0);
  }
  const innerName = inner.kind === "TypeName" ? driverTypeName(inner) : null;
  if (innerName !== null && (visiting.get(innerName) ?? 0) >= 2) {
    throw new NoDriver(`gc ${innerName} 递归过深`);
  }
  const elemVal = sampleValue(rt, inner, mergedD, depth + 1, variant, visiting, false, extraDecls, true, gcLower);
  const innerIdx = driverTypeIdx(rt, inner, gcLower);
  if (innerIdx > 0) {
    const loc = driverHoldTmp(rt, elemVal, innerIdx, `<driver gc ${innerName ?? "?"}>`);
    const g = rt.gcAllocFromLoc(innerName ?? "?", loc, DS, null, innerIdx);
    J.compUnlink(rt, loc.cell, DS);
    return g;
  }
  return rt.gcAlloc(innerName ?? "?", elemVal, DS, null, 0);
}

export function sampleValue(
  rt: Runtime,
  t: TypeExpr | null,
  d: Decls,
  depth = 0,
  variant = 0,
  visiting: ReadonlyMap<string, number> = new Map(),
  inArena = false,
  extraDecls?: Decls,
  inGc = false,
  gcLower?: LoweredGcProgram,
): Value {
  if (t === null) throw new NoDriver("形参无类型");
  if (depth > 8) throw new NoDriver("类型嵌套过深（可能递归）");
  const allowExtra = inArena || inGc;
  switch (t.kind) {
    case "TypeName": {
      const coreNode = lowerType(t) as { declKey?: string };
      if (t.path.length !== 1 && (!allowExtra || coreNode.declKey === undefined)) throw new NoDriver(`路径类型 ${t.path.join(".")}`);
      const n = driverTypeName(t);
      const args = t.segArgs[t.segArgs.length - 1] ?? [];
      const k = variant % VARIANTS;
      if (n === "BumpArena") return rt.arenaNew(rt.int(64n, "isize"), DS);
      if (INT_NAMES.has(n)) {
        const v = [1n, 0n, 2n, n.startsWith("u") ? 3n : -1n][k] ?? 1n;
        return rt.int(v, n as never);
      }
      if (n === "f32" || n === "f64") return [1, 0, 2, -1][k] ?? 1;
      if (n === "bool") return k % 2 === 0;
      if (n === "char") return rt.char("a");
      if (n === "String") return rt.string(["s", "", "abc", "s"][k] ?? "s", DS);
      if (n === "str") return rt.asStr(rt.literal("s"), DS);
      if (n === "literal") return rt.literal("s");
      if (n === "InlineBuf") {
        const elemArg = args[0] ?? null;
        const capArg = args[1] ?? null;
        let cap: number | null = null;
        if (capArg?.kind === "TypeConstArg" && capArg.expr.kind === "LiteralExpr" && capArg.expr.litKind === "int") {
          cap = Number(capArg.expr.value.replaceAll("_", ""));
        }
        if (cap === null || !Number.isSafeInteger(cap) || cap < 0) {
          throw new NoDriver(`InlineBuf 常量容量无法由测试驱动静态求值`);
        }
        const elemDict = elemArg !== null ? sampleDict(rt, elemArg, d, gcLower) : rt.dictOfType("i64", DS);
        const ibDicts = [elemDict, rt.int(BigInt(cap), "isize")];
        const ib = rt.inlineBuf("?", cap, DS, ibDicts);
        const ibIdx = driverTypeIdx(rt, t, gcLower);
        const ibLoc = ibIdx > 0 ? driverHoldTmp(rt, ib, ibIdx, "<driver inlinebuf>", ibDicts) : null;
        const targetLen = Math.min(cap, [2, 0, 3, 1][variant % VARIANTS] ?? 2);
        for (let i = 0; i < targetLen; i++) {
          rt.pushInlineBuf(ib, sampleValue(rt, elemArg, d, depth + 1, variant, visiting, inArena, extraDecls, inGc, gcLower), DS);
        }
        return ibLoc !== null ? driverTakeTmp(rt, ibLoc) : ib;
      }
      if (n === "Vec") {
        // 两个元素：驱动的整数默认取 1，下标 1 落在界内；D330：在逐元素构造前将 Vec 置入已挂根临时槽
        const vecDicts = args.length > 0 ? [sampleDict(rt, args[0]!, d, gcLower)] : undefined;
        const v = rt.vec("?", DS, vecDicts);
        const vecIdx = driverTypeIdx(rt, t, gcLower);
        const vLoc = vecIdx > 0 ? driverHoldTmp(rt, v, vecIdx, "<driver vec>", vecDicts) : null;
        // 句柄 / guard 元素的容器至少一个元素：空容器上 `hs[k].get()?` 之类的下标取元素只会越界，观察不到句柄通道的任何后果（S2.2-3 §8 `E0345-P61`）
        const handleElem = args[0]?.kind === "TypeRef" && (args[0].ctor === "handle" || args[0].ctor === "borrow");
        const len = Math.max([2, 0, 3, 1][variant % VARIANTS] ?? 2, handleElem ? 1 : 0);
        for (let i = 0; i < len; i++) {
          rt.push(v, sampleValue(rt, args[0] ?? null, d, depth + 1, variant, visiting, inArena, extraDecls, inGc, gcLower), DS);
        }
        return vLoc !== null ? driverTakeTmp(rt, vLoc) : v;
      }
      const alias = d.aliases?.get(n) ?? (allowExtra ? extraDecls?.aliases?.get(n) : undefined);
      if (alias !== undefined && alias.targets.length === 1 && (allowExtra || isArenaTargetType(alias.targets[0]!, d) || isGcTargetType(alias.targets[0]!, d))) {
        const env = new Map(alias.typeParams.map((tp, i) => [tp.name, args[i]] as const).filter((x): x is [string, TypeExpr] => x[1] !== undefined));
        return sampleValue(rt, substTy(alias.targets[0]!, env), d, depth + 1, variant, visiting, inArena, extraDecls, inGc, gcLower);
      }
      const st = d.structs.get(n) ?? (allowExtra ? extraDecls?.structs.get(n) : undefined);
      if (st !== undefined) {
        const nextVisiting = new Map(visiting);
        nextVisiting.set(n, (visiting.get(n) ?? 0) + 1);
        const dicts =
          st.typeParams.length > 0
            ? args.map((a, idx) => sampleDict(rt, a, d, st.typeParams[idx]?.isConst === true ? undefined : gcLower))
            : undefined;
        const env = new Map(st.typeParams.map((tp, i) => [tp.name, args[i]] as const).filter((x): x is [string, TypeExpr] => x[1] !== undefined));
        const fieldHold: { name: string; loc: Loc | null; val: Value }[] = [];
        for (const m of st.members) {
          if (m.kind !== "FieldDecl") continue;
          const ft = substTy(m.type, env);
          const fv = sampleValue(rt, ft, d, depth + 1, variant, nextVisiting, inArena, extraDecls, inGc, gcLower);
          const fIdx = driverTypeIdx(rt, ft, gcLower);
          fieldHold.push(fIdx > 0 ? { name: m.name, loc: driverHoldTmp(rt, fv, fIdx, `<driver ${n}.${m.name}>`), val: undefined } : { name: m.name, loc: null, val: fv });
        }
        const f: Record<string, Value> = {};
        for (const fh of fieldHold) f[fh.name] = fh.loc !== null ? driverTakeTmp(rt, fh.loc) : fh.val;
        return rt.rec(n, f, DS, dicts);
      }
      const en = d.enums.get(n) ?? (allowExtra ? extraDecls?.enums.get(n) : undefined);
      if (en !== undefined) {
        const v = en.variants[variant % en.variants.length];
        if (v === undefined) throw new NoDriver(`空枚举 ${n}`);
        const dicts = en.kind === "EnumDecl" && en.typeParams.length > 0 ? args.map((a) => sampleDict(rt, a, d, gcLower)) : undefined;
        const env = en.kind === "EnumDecl" ? new Map(en.typeParams.map((tp, i) => [tp.name, args[i]] as const).filter((x): x is [string, TypeExpr] => x[1] !== undefined)) : new Map<string, TypeExpr>();
        const ps = v.tuplePayload ?? v.recordPayload?.map((f) => f.type) ?? [];
        const pHold: { loc: Loc | null; val: Value }[] = [];
        for (const p of ps) {
          const pt = substTy(p, env);
          const pv = sampleValue(rt, pt, d, depth + 1, variant, visiting, inArena, extraDecls, inGc, gcLower);
          const pIdx = driverTypeIdx(rt, pt, gcLower);
          pHold.push(pIdx > 0 ? { loc: driverHoldTmp(rt, pv, pIdx, `<driver ${n}.${v.name}>`), val: undefined } : { loc: null, val: pv });
        }
        return rt.enumv(n, v.name, pHold.map((ph) => (ph.loc !== null ? driverTakeTmp(rt, ph.loc) : ph.val)), dicts);
      }
      throw new NoDriver(`未知类型 ${n}`);
    }
    case "TypeNullable": {
      if (variant % VARIANTS === 1) return null;
      // 自引用 gc? Node / arena? Node 等在已访问过同类宿主时直接封口返回 null，避免无限递归或深链
      if (t.inner.kind === "TypeRef" && t.inner.ctor === "gc" && t.inner.inner.kind === "TypeName") {
        const nm = driverTypeName(t.inner.inner);
        if ((visiting.get(nm) ?? 0) >= 1) return null;
      }
      return sampleValue(rt, t.inner, d, depth + 1, variant, visiting, inArena, extraDecls, inGc, gcLower);
    }
    case "TypeRef":
      // 句柄与 guard（next/05，S2.2-3 §2.10）：驱动在自己的作用域里建样本对象，持有主柄；弱柄传 `.weak()`，guard 取自主柄。
      // 驱动作用域退出时逆序析构（guard 先、主柄后），泄漏检查照常覆盖
      if (t.ctor === "handle" || t.ctor === "borrow") return sampleHandleLike(rt, t, d, depth, variant, gcLower);
      if (t.ctor === "arena") return sampleArenaLike(rt, t, d, depth, variant, visiting, extraDecls);
      if (t.ctor === "gc") return sampleGcLike(rt, t, d, depth, variant, visiting, extraDecls, gcLower);
      if (t.ctor !== "heap") throw new NoDriver(`${t.ctor} 类型（vnext）`);
      if (t.inner.kind === "TypeFn") {
        const f = sampleValue(rt, t.inner, d, depth + 1, variant, visiting, inArena, extraDecls, inGc, gcLower) as (...args: Value[]) => Value;
        return rt.boxFn(f, [], DS, 0);
      }
      return rt.box(
        "?",
        sampleValue(rt, t.inner, d, depth + 1, variant, visiting, inArena, extraDecls, inGc, gcLower),
        DS,
        null,
        driverTypeIdx(rt, t.inner, gcLower),
      );
    case "TypeArray": {
      const n = t.len !== "" ? Number(t.len) : 1;
      const elemIdx = driverTypeIdx(rt, t.elem, gcLower);
      const aHold: { loc: Loc | null; val: Value }[] = [];
      for (let i = 0; i < n; i++) {
        const ev = sampleValue(rt, t.elem, d, depth + 1, variant, visiting, inArena, extraDecls, inGc, gcLower);
        aHold.push(elemIdx > 0 ? { loc: driverHoldTmp(rt, ev, elemIdx, "<driver arr elem>"), val: undefined } : { loc: null, val: ev });
      }
      return rt.arr(aHold.map((ah) => (ah.loc !== null ? driverTakeTmp(rt, ah.loc) : ah.val)));
    }
    case "TypeSlice": {
      const v = rt.vec("?", DS);
      const vCell = rt.decl("<切片底层>", v, true, DS);
      const elemIdx = driverTypeIdx(rt, t.elem, gcLower);
      if (elemIdx > 0) {
        const synthVecTy: TypeName = { kind: "TypeName", path: ["Vec"], segArgs: [[t.elem]], span: t.span };
        const vIdx = driverTypeIdx(rt, synthVecTy, gcLower);
        if (vIdx > 0) rt.gcCompLink(vCell, vIdx, "stack_local", "<切片底层>", DS);
      }
      const len = [2, 0, 3, 1][variant % VARIANTS] ?? 2;
      for (let i = 0; i < len; i++) rt.push(v, sampleValue(rt, t.elem, d, depth + 1, variant, visiting, inArena, extraDecls, inGc, gcLower), DS);
      return rt.asSlice(v, DS, t.mutable === true);
    }
    case "TypeTuple": {
      const tHold: { loc: Loc | null; val: Value }[] = [];
      for (const x of t.items) {
        const xv = sampleValue(rt, x, d, depth + 1, variant, visiting, inArena, extraDecls, inGc, gcLower);
        const xIdx = driverTypeIdx(rt, x, gcLower);
        tHold.push(xIdx > 0 ? { loc: driverHoldTmp(rt, xv, xIdx, "<driver tup elem>"), val: undefined } : { loc: null, val: xv });
      }
      return rt.arr(tHold.map((th) => (th.loc !== null ? driverTakeTmp(rt, th.loc) : th.val)));
    }
    case "TypeFn": {
      const ret = t.ret.type;
      const isVoid = ret.kind === "TypeName" && ret.path.length === 1 && ret.path[0] === "void";
      return (() => (isVoid ? undefined : sampleValue(rt, ret, d, depth + 1, variant, visiting, inArena, extraDecls, inGc, gcLower))) as unknown as Value;
    }
    default:
      throw new NoDriver(`类型 ${t.kind}`);
  }
}

/**
 * 自动驱动一个自由函数：own 形参直接传值；只读与 mut 形参由驱动持有、借出位置——
 * 调用返回后驱动作用域退出，与“调用方仍是所有者”的真实执行一致
 */
export function drive(
  ld: Loaded,
  decl: FnDecl,
  d: Decls,
  variant = 0,
  targetModKeys?: readonly string[],
): TestOutcome {
  return driveEx(ld, decl, d, variant, targetModKeys).outcome;
}

/** 同 drive，另把返回值经 rt.val 压平成字符串——供矩阵 expectRet 断言返回值（R6：wrong-code 探针） */
export function driveRet(
  ld: Loaded,
  decl: FnDecl,
  d: Decls,
  variant = 0,
  targetModKeys?: readonly string[],
): { outcome: TestOutcome; value: string | undefined } {
  return driveEx(ld, decl, d, variant, targetModKeys);
}

function driveEx(
  ld: Loaded,
  decl: FnDecl,
  d: Decls,
  variant = 0,
  targetModKeys?: readonly string[],
): { outcome: TestOutcome; value: string | undefined } {
  const f = ld.fns[`@${decl.span.file}:${decl.span.startLine}:${decl.span.startCol}`] ?? ld.fns[decl.name];
  if (f === undefined) return { outcome: { name: decl.name, kind: "unrunnable", detail: "未生成" }, value: undefined };
  if (decl.typeParams.length > 0) return { outcome: { name: decl.name, kind: "unrunnable", detail: "泛型函数" }, value: undefined };
  const rt = ld.rt;
  let captured: string | undefined;
  const outcome = runOne(ld, decl.name, () => {
    rt.enter();
    const tm = rt.tmark();
    let built: { ownLoc: Loc | null; val: Value }[] = [];
    try {
      built = [];
      for (const p of decl.params) {
        const v = sampleValue(rt, p.type, d, 0, variant, new Map(), false, ld.allDecls, false, ld.gcLower);
        const pIdx = driverTypeIdx(rt, p.type, ld.gcLower);
        if (p.mode === "own") {
          built.push(
            pIdx > 0
              ? { ownLoc: driverHoldTmp(rt, v, pIdx, `<驱动 own 实参 ${p.name}>`), val: undefined }
              : { ownLoc: null, val: v },
          );
          continue;
        }
        const cell = rt.decl(`<驱动持有 ${p.name}>`, v, true, DS);
        if (pIdx > 0) rt.gcCompLink(cell, pIdx, "stack_local", `<驱动持有 ${p.name}>`, DS);
        built.push({ ownLoc: null, val: rt.loc(cell, [], DS) });
      }
    } catch (e) {
      for (const b of built) {
        if (b.ownLoc === null && b.val !== undefined) rt.releaseExclTagsInValue(b.val);
      }
      rt.tend(tm, DS);
      rt.exit(DS);
      if (e instanceof NoDriver) throw new Unrunnable(`构造不出实参：${e.message}`);
      throw e;
    }
    // D330（U1）：全部实参构造完成后再原子移出 own 实参，避免构造后续参数触发 gcAlloc 时前序 own 实参失根
    const args: Value[] = built.map((b) => (b.ownLoc !== null ? driverTakeTmp(rt, b.ownLoc) : b.val));
    rt.tend(tm, DS);
    const r = f(...args);
    // 调用方使用结果：返回值先在内层作用域观察并释放（避免返回 mut []T 挂子标签阻塞随后对 args 的观察），再观察仍由驱动持有的借出实参
    rt.enter();
    try {
      const rCell = rt.decl("<驱动返回值>", r, true, DS);
      const retTyExpr: TypeExpr | null =
        decl.ret === null
          ? null
          : decl.ret.error !== null
            ? ({ kind: "TypeResult", ok: decl.ret.type, error: decl.ret.error, span: decl.ret.span } as unknown as TypeExpr)
            : decl.ret.type;
      const rIdx = driverTypeIdx(rt, retTyExpr, ld.gcLower);
      if (rIdx > 0) J.compLink(rt, rCell, rIdx, "stack_local", "<驱动返回值>", DS);
      rt.probe(r, DS);
      const u = rt.val(r, DS);
      captured = u !== null && typeof u === "object" && "v" in u ? `${(u as { v: unknown }).v}` : `${u}`;
    } finally {
      rt.exit(DS);
    }
    decl.params.forEach((p, i) => {
      if (p.mode !== "own") rt.probe(args[i], DS);
    });
    rt.exit(DS);
    return undefined;
  }, targetModKeys);
  return { outcome, value: captured };
}

/**
 * 与 `jenny run` 同一套装载（台账 D66、D60）：以入口文件装载包，把 import 闭包可达的依赖模块（及同干配对文件）解析成额外输入，
 * 连同包图交给 `load`——工具（差分、语料执行门禁）用它跑带依赖包的单元，依赖里的函数不再是未初始化的槽。
 * `own` 是单元自己已解析的文件（不重复解析）
 */
export function dependencyInputs(
  entry: string,
  own: readonly string[],
  targetPtrBytes: 4 | 8 = 8,
  targetOverrides?: TargetConfigOverrides,
): { extra: GenInput[]; pkg: LoadedPackage } {
  const pkg = loadPackage(entry, targetPtrBytes, targetOverrides);
  const effTarget = pkg.targetConfig ?? resolveTargetConfig(targetPtrBytes, targetOverrides);
  const seen = new Set(own.map((f) => resolvePath(f)));
  const extra: GenInput[] = [];
  for (const m of reachableModules(pkg)) {
    const bpFiles = m.bpFile != null ? [m.bpFile] : undefined;
    for (const p of [m.path, m.bpPath, m.implPath]) {
      if (p == null || seen.has(resolvePath(p)) || !existsSync(p)) continue;
      seen.add(resolvePath(p));
      extra.push(...parseSource(readFileSync(p, "utf8"), p, effTarget, bpFiles).inputs);
    }
  }
  return { extra, pkg };
}
