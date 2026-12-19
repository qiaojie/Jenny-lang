// ============================================================================
// backend/c99/types —— C99-2a 核心同步代码生成器公共类型与结构化错误定义
//
// 约束：零模块级可变状态（E37 安全）；零 verify/、backend/js/、runtime/ 导入（E43 规则 7）。
// ============================================================================

import type { ModuleFile } from "../../core/ast.ts";
import type { SourceSpan } from "../../frontend/span.ts";
import type { ImplProviderTable } from "../../sema/impl_providers.ts";
import type { BuildCfgMacros } from "../lower/index.ts";

export type C99DeferredPhase = "C99-2a" | "C99-2b" | "v0.3" | "v0.4";

/** 遇到本切片明确后置的高级存储域或未覆盖特性时抛出的结构化失败关闭错误 */
export class C99UnsupportedError extends Error {
  readonly code: string;
  readonly feature: string;
  readonly phase: C99DeferredPhase;
  readonly span?: SourceSpan;

  constructor(code: string, feature: string, phase: C99DeferredPhase, detail: string, span?: SourceSpan) {
    const loc = span !== undefined && span.file !== "" ? ` (${span.file}:${span.startLine}:${span.startCol})` : "";
    super(`[${code}] C99-2a 暂不支持 \`${feature}\`（目标阶段 ${phase}）：${detail}${loc}`);
    this.name = "C99UnsupportedError";
    this.code = code;
    this.feature = feature;
    this.phase = phase;
    this.span = span;
  }
}

/** 内部代码生成失败关闭错误（绝不静默跳过或发射残缺 C 代码） */
export class C99CodegenError extends Error {
  readonly code: string;
  readonly span?: SourceSpan;

  constructor(code: string, message: string, span?: SourceSpan) {
    const loc = span !== undefined && span.file !== "" ? ` (${span.file}:${span.startLine}:${span.startCol})` : "";
    super(`[${code}] C99 代码生成内部失败关闭：${message}${loc}`);
    this.name = "C99CodegenError";
    this.code = code;
    this.span = span;
  }
}

export type C99EntryMode =
  | { readonly kind: "main" }
  | { readonly kind: "fn"; readonly fnName: string; readonly structuredValues?: boolean }
  | { readonly kind: "all_fns"; readonly structuredValues?: boolean }
  | { readonly kind: "tests"; readonly entryOnly?: boolean };

export interface C99CodegenInput {
  /** 已由入口完成解析与静态检查的纯 Core 模块集（files[0] 为入口模块） */
  readonly files: readonly ModuleFile[];
  /** 可选：全量 .jni 蓝图文件集合（契约自动织入 .jn 实现体；.h 防火墙公开接口源） */
  readonly blueprintFiles?: readonly ModuleFile[];
  /** 可选：仅入口模块配对 .jni 蓝图集合（tests 模式只执行入口测试，缺省回退 blueprintFiles） */
  readonly entryBlueprintFiles?: readonly ModuleFile[];
  /** 入口文件路径（用于错误定位与注释） */
  readonly entryFile: string;
  /** 目标指针字长（4 = 32 位，8 = 64 位，默认 8） */
  readonly targetPtrBytes?: 4 | 8;
  /** R2p：可选预结算的包级统一只读提供者解析表（缺省从 files 自动结算） */
  readonly providerTable?: ImplProviderTable;
}

export interface C99CodegenOptions {
  readonly entryMode?: C99EntryMode;
  readonly release?: boolean;
  readonly gcPolicy?: "cyclic" | "rc_only" | "forbid";
  readonly auditAlloc?: boolean;
  readonly auditGc?: boolean;
  readonly goldenStream?: boolean;
  readonly lineDirectives?: boolean;
  readonly strictHandles?: boolean;
  readonly strictGcCycles?: boolean;
  readonly buildTarget?: "bin" | "test" | "staticlib" | "cdylib";
}

export interface C99GeneratedTestInfo {
  readonly index: number;
  readonly name: string;
  readonly kind: "test_block" | "assert";
  readonly cFnName: string;
  readonly site: string;
}

export interface C99EmittedHeader {
  readonly modKey: string | null;
  readonly filename: string;
  readonly content: string;
}

export interface C99EmittedUnit {
  readonly modKey: string | null;
  readonly filename: string;
  readonly content: string;
}

export interface C99CodegenResult {
  /** 单文件聚合视图（向后兼容既有单测与排障查看） */
  readonly cSource: string;
  /** 多模块 .jni -> .h 防火墙头文件集合（含 jn_common.h 与各模块 <mod>.h） */
  readonly headers: readonly C99EmittedHeader[];
  /** 独立编译单元集合（含 jn_common.c、各模块 <mod>.c 与 jn_entry.c） */
  readonly units: readonly C99EmittedUnit[];
  readonly buildCfgHeader: string;
  readonly buildCfgMacros: BuildCfgMacros;
  readonly lowerDump: string;
  readonly targetPtrBytes: 4 | 8;
  readonly tests: readonly C99GeneratedTestInfo[];
  /** MODE == 3 各执行单元 FnShadowPlan 消费覆盖率报告（供穷尽守卫自检与单测断言） */
  readonly shadowPlanCoverages?: readonly {
    readonly fnName: string;
    readonly directSlotCount: number;
    readonly consumedDirectSlots: number;
    readonly compositeRootCount: number;
    readonly consumedCompositeRoots: number;
    readonly tempRootCount: number;
    readonly anchoredTempRoots: number;
    readonly safepointCount: number;
    readonly consumedSafepoints: number;
    readonly nullifyCount: number;
    readonly consumedNullifies: number;
    readonly hasReturnTransit: boolean;
    readonly returnTransitConsumed: boolean;
  }[];
}

export interface C99BuildOptions {
  readonly cc?: string;
  readonly targetTriple?: string;
  readonly release?: boolean;
  readonly outputPath?: string;
  readonly emitCDir?: string | null;
  readonly sanitize?: readonly string[];
  readonly cacheDir?: string;
}

export interface C99BuildResult {
  readonly binaryPath: string;
  readonly emittedDir: string | null;
  readonly rtCacheHit: boolean;
  /** 内容寻址编译二进制缓存是否命中（C 源/运行时/参数全等时免重编直接复刻二进制） */
  readonly binCacheHit?: boolean;
  readonly rtLibPath: string;
  readonly ccCommand: string;
  readonly compileMs: number;
}

export interface C99RunOptions {
  readonly cwd?: string;
  readonly env?: Record<string, string>;
  readonly timeoutMs?: number;
  readonly auditAlloc?: boolean;
  readonly goldenOutPath?: string | null;
}

export interface C99RunResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly auditLiveAllocs: number | null;
}
