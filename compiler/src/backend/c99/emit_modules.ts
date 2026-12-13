// ============================================================================
// backend/c99/emit_modules —— 多模块 .jni → .h 增量头文件防火墙与多 TU 组装
//
// 职责：
//   - 生成 jenny_build_cfg.h + jn_common.{h,c} + 每模块 <mod_slug>.{h,c} + jn_entry.c；
//   - 私有函数（vis !== "pub" 且非跨模块/入口必需）发射为 static，绝不进入任何 .h；
//   - 公开声明与跨模块可达单态化原型进入所属模块 <mod_slug>.h（头文件防火墙）；
//   - 同步产出向后兼容的单文件聚合视图 cSource。
//
// 约束：零模块级可变状态（E37 安全）；严守 E43 规则 7。
// ============================================================================

import { sanitizeCIdent } from "../lower/index.ts";
import { C99CodegenCtx } from "./context.ts";
import { renderRuntimePrelude } from "./emit_decl.ts";
import type { C99EmittedHeader, C99EmittedUnit } from "./types.ts";

/** 将规范模块键映射为确定性、零碰撞的安全 C 文件茎名 */
export function moduleSlugOf(ctx: C99CodegenCtx, modKey: string): string {
  const existing = ctx.modSlugByKey.get(modKey);
  if (existing !== undefined) return existing;
  const cleaned = modKey === "<main>"
    ? "main"
    : sanitizeCIdent(modKey.replace(/^<main>::/, "main_").replace(/[:./\\-]+/g, "_"));
  let candidate = `mod_${cleaned}`;
  const used = new Set(ctx.modSlugByKey.values());
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `mod_${cleaned}_${suffix++}`;
  }
  ctx.modSlugByKey.set(modKey, candidate);
  return candidate;
}

/** 构造防重包含宏名 */
function includeGuardName(filename: string): string {
  return `JN_HDR_${sanitizeCIdent(filename.toUpperCase())}_H`;
}

export interface AssembledC99Outputs {
  readonly cSource: string;
  readonly headers: readonly C99EmittedHeader[];
  readonly units: readonly C99EmittedUnit[];
}

/** 组装多模块头文件防火墙、独立 TU 源码与单文件兼容聚合视图 */
export function assembleMultiModuleOutputs(ctx: C99CodegenCtx): AssembledC99Outputs {
  const prelude = renderRuntimePrelude(ctx);

  // 1. 收集所有参与生成的用户模块键（保持稳定顺序：入口模块优先，其次其他模块按字典序）
  const modKeys: string[] = [];
  const modKeySet = new Set<string>();
  const addMod = (mk: string): void => {
    if (mk === "__entry__" || modKeySet.has(mk)) return;
    modKeySet.add(mk);
    modKeys.push(mk);
  };
  addMod(ctx.headKey);
  for (const fn of ctx.mono.fns) {
    if (fn.decl.name === "__jn_bp_test_seed__") continue;
    addMod(fn.modKey);
  }
  for (const mk of ctx.unitBuffers.keys()) {
    addMod(mk);
  }

  // 确保每个模块都分配确定性 slug
  const modInfos = modKeys.map((modKey) => {
    const slug = moduleSlugOf(ctx, modKey);
    return {
      modKey,
      slug,
      headerName: `${slug}.h`,
      sourceName: `${slug}.c`,
    };
  });

  // 2. 构建公共头文件 jn_common.h（运行时前导 + 布局 typedef + 公共辅助/串池/虚表/错误表/GC 表 extern 声明）
  const commonGuard = includeGuardName("jn_common.h");
  const commonHeaderLines: string[] = [
    `#ifndef ${commonGuard}`,
    `#define ${commonGuard}`,
    ``,
    prelude,
    `/* ==== 1. Monomorphized Layout Typedefs ==== */`,
    ...ctx.bufTypedefs,
    ``,
    `/* ==== 2. Shared Static UTF-8 String Pool (.rodata) Externs ==== */`,
    ...ctx.bufRodataExterns,
    ``,
    `/* ==== 3. Shared Derived / Container / Error / VTable / GC Table Externs ==== */`,
    ...ctx.bufCommonExterns,
    ``,
    `#endif /* ${commonGuard} */`,
    ``,
  ];

  const headers: C99EmittedHeader[] = [
    {
      modKey: null,
      filename: "jn_common.h",
      content: commonHeaderLines.join("\n"),
    },
  ];

  // 3. 为每个模块生成独立的 .jni -> .h 防火墙头文件（只含对外公开/跨模块原型，绝不含私有 static 函数）
  //    P-23b §3.5：跨模块 pub iter fn 展开引用的定义模块私有符号按需输出至 <mod_slug>.iter.internal.h，绝不污染 <mod_slug>.h
  const iterInternalHeaderByMod = new Map<string, string>();
  for (const info of modInfos) {
    const ubuf = ctx.unitBuffers.get(info.modKey);
    const guard = includeGuardName(info.headerName);
    const pubProtos = ubuf?.publicFwdDecls ?? [];
    const hLines: string[] = [
      `#ifndef ${guard}`,
      `#define ${guard}`,
      `/* Module Firewall Header for ${info.modKey} (public / cross-module prototypes only) */`,
      `#include "jn_common.h"`,
      ``,
      ...(pubProtos.length > 0 ? pubProtos : [`/* (no exported symbols from ${info.modKey}) */`]),
      ``,
      `#endif /* ${guard} */`,
      ``,
    ];
    headers.push({
      modKey: info.modKey,
      filename: info.headerName,
      content: hLines.join("\n"),
    });

    const iterProtos = ubuf?.internalIterFwdDecls ?? [];
    if (iterProtos.length > 0) {
      const iterHdrName = `${info.slug}.iter.internal.h`;
      const iterGuard = includeGuardName(iterHdrName);
      const iterLines: string[] = [
        `#ifndef ${iterGuard}`,
        `#define ${iterGuard}`,
        `/* Internal Iter-Inline Promotion Header for ${info.modKey} (P-23b §3.5: never included by public ${info.headerName}) */`,
        `#include "jn_common.h"`,
        ``,
        ...iterProtos,
        ``,
        `#endif /* ${iterGuard} */`,
        ``,
      ];
      headers.push({
        modKey: info.modKey,
        filename: iterHdrName,
        content: iterLines.join("\n"),
      });
      iterInternalHeaderByMod.set(info.modKey, iterHdrName);
    }
  }

  // 4. 构建公共实现单元 jn_common.c（串池、派生辅助、错误注册表、6 槽虚表、GC 类型表）
  const allModIncludes = modInfos.map((m) => `#include "${m.headerName}"`);
  const commonSourceLines: string[] = [
    `/* Shared Runtime Helpers, .rodata Pool, Error Registry, VTables & GC Type Table */`,
    `#include "jn_common.h"`,
    ...allModIncludes,
    ``,
    `/* ==== Static UTF-8 String Pool (.rodata) ==== */`,
    ...ctx.bufRodata,
    ``,
    `/* ==== Shared Helpers Forward Declarations ==== */`,
    ...ctx.bufFwdDecls,
    ``,
    `/* ==== Shared Derived Drop / Eq / Ord / Hash / Clone / Default / Container / GC Helpers ==== */`,
    ...ctx.bufHelpers,
    ``,
    `/* ==== Error Registry, 6-Slot VTables & GC Type Table ==== */`,
    ...ctx.bufVtables,
    ``,
  ];

  const units: C99EmittedUnit[] = [
    {
      modKey: null,
      filename: "jn_common.c",
      content: commonSourceLines.join("\n"),
    },
  ];

  // 5. 为每个模块生成独立实现单元 <mod_slug>.c（私有函数 static 隔离在本 TU 内；按需 #include 自身及跨模块依赖的 .iter.internal.h）
  for (const info of modInfos) {
    const ubuf = ctx.unitBuffers.get(info.modKey);
    const iterIncSet = new Set<string>();
    const selfIterHdr = iterInternalHeaderByMod.get(info.modKey);
    if (selfIterHdr !== undefined) iterIncSet.add(selfIterHdr);
    const crossDeps = ctx.mono.iterCrossModDeps.get(info.modKey);
    if (crossDeps !== undefined) {
      for (const depMod of crossDeps) {
        const depHdr = iterInternalHeaderByMod.get(depMod);
        if (depHdr !== undefined) iterIncSet.add(depHdr);
      }
    }
    const iterIncludes = [...iterIncSet].map((h) => `#include "${h}"`);
    const cLines: string[] = [
      `/* Module Implementation Unit for ${info.modKey} */`,
      `#include "jn_common.h"`,
      ...allModIncludes,
      ...iterIncludes,
      ``,
      `/* ==== Module-Local Frame & Closure Typedefs ==== */`,
      ...(ubuf?.typedefs ?? []),
      ``,
      `/* ==== Module-Private Forward Declarations (static) ==== */`,
      ...(ubuf?.privateFwdDecls ?? []),
      ``,
      `/* ==== Module-Local Cleanup Callbacks & Closures (static) ==== */`,
      ...(ubuf?.helpers ?? []),
      ``,
      `/* ==== Monomorphized Function & Method Definitions ==== */`,
      ...(ubuf?.defs ?? []),
      ``,
    ];
    units.push({
      modKey: info.modKey,
      filename: info.sourceName,
      content: cLines.join("\n"),
    });
  }

  // 6. 生成入口单元 jn_entry.c（int main(void) 与蓝图测试驱动）
  const entryBuf = ctx.unitBuffers.get("__entry__");
  const allIterInternalIncludes = [...iterInternalHeaderByMod.values()].map((h) => `#include "${h}"`);
  const entryLines: string[] = [
    `/* Program / Blueprint Test Entry Point */`,
    `#include "jn_common.h"`,
    ...allModIncludes,
    ...allIterInternalIncludes,
    ``,
    `/* ==== Entry-Local Frame & Closure Typedefs ==== */`,
    ...(entryBuf?.typedefs ?? []),
    ``,
    `/* ==== Entry-Local Forward Declarations (static) ==== */`,
    ...(entryBuf?.privateFwdDecls ?? []),
    ``,
    `/* ==== Entry-Local Cleanup Callbacks & Closures (static) ==== */`,
    ...(entryBuf?.helpers ?? []),
    ``,
    `/* ==== Entry-Local Test Case Definitions ==== */`,
    ...(entryBuf?.defs ?? []),
    ``,
    `/* ==== Entry Point ==== */`,
    ...ctx.bufEntry,
    ``,
  ];
  units.push({
    modKey: "__entry__",
    filename: "jn_entry.c",
    content: entryLines.join("\n"),
  });

  // 7. 同步组装向后兼容的单文件聚合视图 cSource
  const singleSections: string[] = [
    prelude,
    `/* ==== 1. Monomorphized Layout & Frame Typedefs ==== */`,
    ...ctx.bufTypedefs,
    ...modInfos.flatMap((m) => ctx.unitBuffers.get(m.modKey)?.typedefs ?? []),
    ...(entryBuf?.typedefs ?? []),
    ``,
    `/* ==== 2. Static UTF-8 String Pool (.rodata) ==== */`,
    ...ctx.bufRodata,
    ``,
    `/* ==== 3. Forward Declarations ==== */`,
    ...ctx.bufCommonExterns,
    ...ctx.bufFwdDecls,
    ...modInfos.flatMap((m) => ctx.unitBuffers.get(m.modKey)?.publicFwdDecls ?? []),
    ...modInfos.flatMap((m) => ctx.unitBuffers.get(m.modKey)?.internalIterFwdDecls ?? []),
    ...modInfos.flatMap((m) => ctx.unitBuffers.get(m.modKey)?.privateFwdDecls ?? []),
    ...(entryBuf?.privateFwdDecls ?? []),
    ``,
    `/* ==== 4. Derived Drop / Eq / Ord / Hash / Clone / Default / Container / GC Helpers ==== */`,
    ...ctx.bufHelpers,
    ...modInfos.flatMap((m) => ctx.unitBuffers.get(m.modKey)?.helpers ?? []),
    ...(entryBuf?.helpers ?? []),
    ``,
    `/* ==== 5. Error Registry, 6-Slot VTables & GC Type Table ==== */`,
    ...ctx.bufVtables,
    ``,
    `/* ==== 6. Monomorphized Function & Method Definitions ==== */`,
    ...modInfos.flatMap((m) => ctx.unitBuffers.get(m.modKey)?.defs ?? []),
    ...(entryBuf?.defs ?? []),
    ``,
    `/* ==== 7. Entry Point ==== */`,
    ...ctx.bufEntry,
    ``,
  ];

  return {
    cSource: singleSections.join("\n"),
    headers,
    units,
  };
}
