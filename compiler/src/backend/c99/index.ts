// ============================================================================
// backend/c99/index —— C99-2a 核心同步代码生成器与原生驱动公共入口
//
// 约束：零模块级可变状态（E37 安全）；严守 E43 规则 7。
// ============================================================================

import { C99CodegenCtx } from "./context.ts";
import {
  buildC99Binary,
  computeRtCacheHash,
  detectC99Toolchain,
  ensureRuntimeStaticLib,
  normalizeSanitizers,
  probeHost32BitSupport,
  runC99Binary,
} from "./driver.ts";
import {
  emitAllTypeDefs,
  emitAllVTables,
  emitErrorRegistryAndHelpers,
  emitMonoFnFwdDecls,
  emitStaticStringPool,
  renderRuntimePrelude,
} from "./emit_decl.ts";
import { emitAllMonoFnDefs, emitEntryPoint } from "./emit_stmt.ts";
import type {
  C99BuildOptions,
  C99BuildResult,
  C99CodegenInput,
  C99CodegenOptions,
  C99CodegenResult,
  C99RunOptions,
  C99RunResult,
} from "./types.ts";

export {
  C99CodegenError,
  C99UnsupportedError,
  type C99BuildOptions,
  type C99BuildResult,
  type C99CodegenInput,
  type C99CodegenOptions,
  type C99CodegenResult,
  type C99EntryMode,
  type C99GeneratedTestInfo,
  type C99RunOptions,
  type C99RunResult,
} from "./types.ts";
export {
  buildC99Binary,
  computeRtCacheHash,
  detectC99Toolchain,
  ensureRuntimeStaticLib,
  normalizeSanitizers,
  probeHost32BitSupport,
  runC99Binary,
};

/** 仅运行前端降级并输出 --dump-lower 诊断摘要（不触发 C 编译器） */
export function dumpLowerSummary(input: C99CodegenInput, opts: C99CodegenOptions = {}): string {
  const ctx = new C99CodegenCtx(input, opts);
  return ctx.renderLowerDump();
}

/**
 * 将类型检查通过的 Core AST 完整生成为纯 ISO C11 源码与 `jenny_build_cfg.h`。
 *
 * 关键顺序：
 * 1. 先发射所有单态化函数/闭包/入口/测试体（期间延迟注册全部局部布局、字符串字面量、清理帧与辅助函数）
 * 2. 再发射全部拓扑排序 typedef、.rodata 静态字符串池、错误注册表与 6 槽虚表
 * 3. 按严格无环前向顺序拼装：
 *    prelude → typedefs → rodata → fwdDecls → helpers → vtables → defs → entry
 */
export function generateC99Program(input: C99CodegenInput, opts: C99CodegenOptions = {}): C99CodegenResult {
  const ctx = new C99CodegenCtx(input, opts);

  // 1. 发射前向声明、单态化函数体与入口/测试驱动（会触发延迟布局、辅助函数与静态串池注册）
  emitMonoFnFwdDecls(ctx);
  emitAllMonoFnDefs(ctx);
  emitEntryPoint(ctx);

  // 2. 发射全部拓扑排序 typedef、.rodata 静态串池、错误注册表与 6 槽虚表
  emitErrorRegistryAndHelpers(ctx);
  emitAllVTables(ctx);
  emitAllTypeDefs(ctx);
  emitStaticStringPool(ctx);

  // 3. 渲染前导与 C11 源码（确保 typedefs 中的结构体早于 helpers/vtables/defs）
  const prelude = renderRuntimePrelude(ctx);
  const sections: string[] = [
    prelude,
    `/* ==== 1. Monomorphized Layout & Frame Typedefs ==== */`,
    ...ctx.bufTypedefs,
    ``,
    `/* ==== 2. Static UTF-8 String Pool (.rodata) ==== */`,
    ...ctx.bufRodata,
    ``,
    `/* ==== 3. Forward Declarations ==== */`,
    ...ctx.bufFwdDecls,
    ``,
    `/* ==== 4. Derived Drop / Eq / Ord / Hash / Clone / Default / Container Helpers ==== */`,
    ...ctx.bufHelpers,
    ``,
    `/* ==== 5. Error Registry & 6-Slot VTables ==== */`,
    ...ctx.bufVtables,
    ``,
    `/* ==== 6. Monomorphized Function & Closure Definitions ==== */`,
    ...ctx.bufDefs,
    ``,
    `/* ==== 7. Entry Point ==== */`,
    ...ctx.bufEntry,
    ``,
  ];

  return {
    cSource: sections.join("\n"),
    buildCfgHeader: ctx.buildCfgHeader,
    buildCfgMacros: ctx.buildCfgMacros,
    lowerDump: ctx.renderLowerDump(),
    targetPtrBytes: ctx.ptrBytes,
    tests: [...ctx.generatedTests],
  };
}

/** 一站式编译并运行 `.jni` 蓝图测试（供 `jenny test --backend=c99` 与回归套件复用） */
export interface C99TestCaseOutcome {
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

export interface C99TestSuiteResult {
  readonly passed: number;
  readonly failed: number;
  readonly total: number;
  readonly cases: readonly C99TestCaseOutcome[];
  readonly build: C99BuildResult;
  readonly run: C99RunResult;
}

export function runC99BlueprintTests(
  input: C99CodegenInput,
  codegenOpts: Omit<C99CodegenOptions, "entryMode"> = {},
  buildOpts: C99BuildOptions = {},
  runOpts: C99RunOptions = {},
): C99TestSuiteResult {
  const gen = generateC99Program(input, {
    ...codegenOpts,
    buildTarget: "test",
    entryMode: { kind: "tests" },
  });
  const build = buildC99Binary(gen, buildOpts);
  const run = runC99Binary(build.binaryPath, {
    ...runOpts,
    auditAlloc: runOpts.auditAlloc ?? codegenOpts.auditAlloc,
  });

  const cases: C99TestCaseOutcome[] = [];
  for (const line of run.stdout.split(/\r?\n/)) {
    if (line.startsWith("PASS ")) {
      cases.push({ name: line.slice(5).trim(), passed: true, detail: "" });
    } else if (line.startsWith("FAIL ")) {
      const rest = line.slice(5);
      // 匹配对应测试名
      const matchedTest = gen.tests.find((t) => rest.startsWith(`${t.name} `) || rest === t.name);
      if (matchedTest !== undefined) {
        cases.push({ name: matchedTest.name, passed: false, detail: rest.slice(matchedTest.name.length).trim() });
      } else {
        const sp = rest.indexOf(" ");
        cases.push({
          name: sp < 0 ? rest : rest.slice(0, sp),
          passed: false,
          detail: sp < 0 ? "" : rest.slice(sp + 1).trim(),
        });
      }
    }
  }
  const passed = cases.filter((c) => c.passed).length;
  const failed = cases.filter((c) => !c.passed).length;
  return { passed, failed, total: cases.length, cases, build, run };
}
