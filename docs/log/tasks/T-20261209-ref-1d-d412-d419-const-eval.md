# T-20261209-ref-1d-d412-d419-const-eval：`Ref-1d` 编译期整型常量求值收敛至中立层 `sema/const_eval.ts`（关闭 `D412` + `D419`）——第 0 步结构设计卡与任务日志

- **任务 ID**：`T-20261209-ref-1d-d412-d419-const-eval`
- **批次**：`B-20261209-ref-wave0`（第 4 单，紧接 `Ref-1b` `T-20261209-ref-1b-d413-t20-agg-dyn-layout`）
- **工作分支**：`orch/T-20261209-ref-1d-d412-d419-const-eval`
- **基准 `HEAD`**：`223a193b`（对照 `develop`）
- **起草方 / 核对方**：`agy-code`（实施线第 0 步）→ `claude-acceptance`（第 0 步核对）
- **上位依据**：
  - 交接单：[`docs/handoff/T-20261209-ref-1d-d412-d419-const-eval.md`](../../handoff/T-20261209-ref-1d-d412-d419-const-eval.md)
  - 重构计划：[`docs/plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md`](../../plan/archive/2026-12-09_compiler_refactoring_and_v0_3_mine_clearing_plan.md) §4.4（`Ref-1d`）
  - 编译器台账：[`docs/ledger/compiler.md`](../../ledger/compiler.md) [`D412`](../../ledger/compiler.md#d412)、[`D419`](../../ledger/compiler.md#d419)
  - 语言规范：[`R01 §1.4`](../../design/specs/reference/01_declarations_expressions_and_control_flow.md)（`const` 声明与 `E0342`/`E0344`）、[`R02 §1–§2`](../../design/specs/reference/02_type_system.md)（`isize`/`usize` 平台字长、`[N]T` 常量长度）、[`R03 §2.2, §3`](../../design/specs/reference/03_traits_and_generics.md)（`sizeof`/`alignof`/`typeid` 与常量泛型 CTFE）、[`R15`](../../design/specs/reference/15_diagnostics_registry.md)、[`R17`](../../design/specs/reference/17_builtins_registry.md)（标量关联常量）
- **当前状态**：🔎 自检通过，待独立验收（实现提交 `6e41f35d`）

---

## 1. 基线现状实测（`HEAD` = `223a193b`）

1. **`D419` 复现探针实测**：
   - `cd compiler && node src/jenny.ts check ../docs/tests/2026-12-08_c99_p1a_lower_probes/h05e/case.jn`：
     - 退出码 `1`，报错 `case.jn:5:32 [E0344_NON_CONST_EXPR] 标识符 'K' 不是编译期常量（const 表达式禁止引用运行期变量或函数）`；
   - `cd compiler && node src/jenny.ts check ../docs/tests/2026-12-08_c99_p1a_lower_probes/h05e/a.jn`：
     - 退出码 `0`，零诊断通过；
   - `cd compiler && node src/jenny.ts run --fn main ../docs/tests/2026-12-08_c99_p1a_lower_probes/h05e/case.jn`：
     - 因前置 `check` 报 1 错拒绝执行。
2. **`D419` 根因链精确定位**（不仅在 `ctfe.ts`，根因位于 `resolver.ts` 并暴露 4 处下游裸名消费断口）：
   - **第一根因（`compiler/src/resolve/resolver.ts:954-964`）**：`walkTop` 处理 `ImplDecl` 成员时：
     - `m.kind === "FnDecl"` 走 `walkFn(inner, m)`；
     - 其余成员（含 `m.kind === "ConstDecl"`）全部落入 `walkLooseTypes(inner, m)`（`:499-508`），而 `walkLooseTypes` 第 507 行显式跳过 `k !== "body" && k !== "value"`；
     - 结果：`impl` 块内 `ConstDecl.value` **从未走 `walkExpr`**，其中的顶层 `const` 标识符（如 `h05e` 的 `K`）既未执行 `stampIdent` 写入 `declKey`，跨模块限定路径（如 `a.K`、`a.Lim.A`）也未执行 `classify` 写入 `FieldExpr.declKey` 与 `declRefs`；
     - 在单名无冲突时（如 `h05/case.jn` 把 `K` 改名为 `KK`），`activeNames` 把唯一名映射为裸名，掩盖了 `declKey === undefined`；当同包 `case.a` 与 `case` 同名声明 `const K` 时，`installNameTable` 将二者映射为 `K~case·a` 与 `K~case`，`idx.constDecls` 中不再存在裸键 `"K"`，`ctfe.ts:153` 的 `identName(e)` 因 `e.declKey === undefined` 退回裸名 `"K"` 遂误报 `E0344`；
   - **下游裸名断口 ①（`compiler/src/backend/js/gen.ts:4466` 与 `:5387`）**：
     - `gpPlain` 的 `IdentExpr` 分支（`:4466`）写死了 `this.consts.get(e.name)` 而非按 `e.declKey` 查 `unameOfKey(e.declKey)`，同名异源时 `this.consts` 仅存 `K~case·a` / `K~case`，在 `jrt` 运行 `h05e` 会抛出 `Unsupported("未定义的名字 K")`；
     - `staticPath` 的 `FieldExpr` 分支（`:5387-5398`）在 `e.declKey !== undefined` 时只查 `this.fns.get(unameOfKey(e.declKey))`，漏查 `this.consts.get(unameOfKey(e.declKey))`，导致跨模块限定 `a.K` 在 `jrt` 值位（含 `impl const` 发射体）无法执行；
   - **下游裸名断口 ②（`compiler/src/backend/c99/emit_expr.ts:1134,2084`）**：
     - 已带 `e.declKey` 时先查 `unameOfKey(e.declKey)`，但 `?? ctx.constDecls.get(e.name)` 在缺失键时会静默回退裸名并可能串台到另一模块的同名 `const`；
   - **下游裸名断口 ③（`compiler/src/verify/decl_check/decl_rules.ts:976-981`）**：
     - `settleModuleChecks` 末尾 `typeConstExpr` 为内嵌常量表达式补写 `ty` 时，`constTyOf(x.name, cps)` 按裸名 `x.name` 而非 `identName(x)` 查 `dc.in.idx.constDecls`；
   - **下游裸名断口 ④（`compiler/src/verify/decl_check/ctfe.ts:177` 与 `sema/type_id.ts:1049,1184`）**：
     - 跨模块依赖 `impl const` 若引用第三模块类型关联常量（`b.Other.X`），`dc.in.declRefs` 仅含当前入口文件映射，`ctfe.ts` 经 `hostNameOf` 对外部 `FieldExpr` 需回落读取已由 `stampPackage` 写入的 `e.target.declKey`；
     - 原 `sema/type_id.ts:1049` `buildConstIntIndex` 对同名 `const` 无条件按裸名 `item.name` 后写覆盖，且遗漏 `StructDecl` 成员 `ConstDecl` 与 `headKey` 透传。
3. **`D412` 三份（实为四处）平行实现现状**：
   - `compiler/src/verify/decl_check/ctfe.ts:28-393`（`wrapConstInt` / `fitConstInt` / `evalBuiltinConst` / `evalConstVal` 整型子集）；
   - `compiler/src/sema/type_id.ts:973-1241`（`ConstIntIndex` / `buildConstIntIndex` / `makeEvalConstInt`）及 `:143-188`（`evalConstTypeQuery` 内部基于 JS `Number` 的 `evalSigned` 迷你求值器）；
   - `compiler/src/backend/js/gen.ts:1574-1700`（手写 `evalConstExpr`，实测存在多处漂移：`~v` 未按位宽截断、`<<`/`>>` 硬编码 `64n` 且不截断、算术无溢出/除 `MIN/-1` 校验、`CastExpr` 不做目标宽度截断、`isize`/`usize` 硬编码 64 位、`f32.MIN` 误返回 `0n`）。
4. **基线守卫实测**：
   - `cd compiler && node tools/lower_import_guard.ts`：扫描 43 个文件，0 违规（白名单 2 项，命中 2 处），自检 37/37 通过；
   - `cd compiler && node tools/state_guard.ts`：src 扫描 16 项（复位 13、豁免 3），runtime 0 项，自检 27/27 通过；
   - 确认基线 `-128` 行为：`const X: i8 = -128` 在基线 `ctfe.ts:218` 因 `UnaryExpr` 将 `expResolved` 下传至操作数 `128` 报 `E0344`（`scalars.jni:547` 写作 `-9223372036854775807 - 1`）；本单严守“不改既有 `E0342`/`E0344` 语义”，原样保持该下传口径。

---

## 2. 唯一中立层设计：`compiler/src/sema/const_eval.ts`

### 2.1 分层与零循环依赖证明（`E43` + `E37`）

- **允许导入**（全部在 `core/`、`frontend/span.ts` 与 `LOWER_ALLOWED_SEMA_FILES` 内）：
  - `../core/ast.ts`（`ConstDecl`, `Expr`, `ModuleFile`, `TypeAliasDecl`, `TypeExpr`, `TypeName`, `moduleKeyOf`）
  - `import type { SourceSpan } from "../frontend/span.ts"`
  - `./builtins.ts`（`BUILTIN_CONST_MAP`）
  - `./type_names.ts`（`declKeyOfDecl`, `modKeyIn`, `nomName`, `unameOfKey`）
  - `./type_subst.ts`（`expandAliasWithMap`, `intLitValue`, `resolveImplTargetType`）
- **严禁导入**：`verify/**`、`backend/**`、`runtime/**`、`sema/check.ts`、**且不导入 `sema/type_id.ts`**（`sizeof`/`alignof`/`typeid` 经回调委托），保持严格单向 DAG：`type_id.ts → const_eval.ts`，全仓值循环数维持 2 处不增。
- **零模块级可变状态（`E37` 清洁）**：仅含显式 `Readonly<Record<string, number>>` / `ReadonlySet<string>` 只读常量表，不向 `state_reset.ts` 新增任何全局状态。
- **`E43` 双向守卫登记**（`compiler/tools/lower_import_guard.ts`）：
  - 加入 `LOWER_ALLOWED_SEMA_FILES`（允许 `backend/lower/`、`backend/c99/`、`sema/*` 导入）；
  - 加入 `NEUTRAL_SEMA_GUARDED_FILES`（反向禁止 `src/sema/const_eval.ts` 导入 `verify/`、`backend/`、`runtime/`、`sema/check.ts`）；
  - 在 `SELF_TESTS` 增补 `src/sema/const_eval.ts` 正反例（禁止 `verify/`、`backend/`、`sema/check.ts`，放行 `core/` + `LOWER_ALLOWED_SEMA_FILES`）。

### 2.2 唯一输入接口与两层 API

`compiler/src/sema/const_eval.ts` 导出无副作用、全 `BigInt`、支持 `targetPtrBytes: 4 | 8` 的两层接口：

#### 第 1 层：整型元数据、范围校验、截断与纯运算原语（供第 2 层与 `verify/decl_check/ctfe.ts` 共用）

```ts
export interface ConstIntVal {
  readonly kind: "int";
  readonly v: bigint;
  readonly ty: string | null;
}

export type ConstIntErrKind =
  | "overflow"            // v 超出 ty 的 [lo, hi]（含 MIN / -1）
  | "div_by_zero"         // `/` 右操作数为 0
  | "mod_by_zero"         // `%` 右操作数为 0
  | "mod_min_neg1"        // 有符号 MIN % -1
  | "shift_out_of_range"  // 移位量 < 0 或 >= bitWidth
  | "cycle"               // 常量声明循环依赖（附 key、declSpan）
  | "unsupported_op"      // 非整型一元/二元运算符
  | "unresolved_ident"    // 未命中顶层 const 或被非 const 类型形参遮蔽
  | "unresolved_field"    // 非内建/关联/限定整型常量
  | "non_int"             // 非整数字面量或非整型目标转换
  | "unresolved_query"    // sizeof / alignof / typeid 不可求值
  | "unsafe_cast"         // .try_as<T>() 可失败转换
  | "unsupported_expr";   // 函数调用、控制流等非常量表达式

export interface ConstIntErr {
  readonly kind: "err";
  readonly errKind: ConstIntErrKind;
  readonly span: SourceSpan;
  readonly detail?: {
    readonly v?: bigint;
    readonly ty?: string;
    readonly lo?: bigint;
    readonly hi?: bigint;
    readonly bitWidth?: bigint;
    readonly op?: string;
    readonly name?: string;
    readonly key?: string;
    readonly declSpan?: SourceSpan;
  };
}

export type ConstIntEvalResult = ConstIntVal | ConstIntErr;

export function isConstIntType(ty: string): boolean;
export function constIntBytesOf(ty: string, ptrBytes?: 4 | 8): number | undefined;
export function constIntRangeOf(ty: string, ptrBytes?: 4 | 8): readonly [bigint, bigint] | undefined;
export function wrapConstInt(v: bigint, ty: string, ptrBytes?: 4 | 8): bigint;
export function fitConstIntVal(v: bigint, ty: string | null, span: SourceSpan, ptrBytes?: 4 | 8): ConstIntEvalResult;
export function evalBuiltinIntConst(host: string, name: string, ptrBytes?: 4 | 8): ConstIntVal | null;
export function evalConstIntUnary(op: string, opnd: ConstIntVal, expTy: string | null, span: SourceSpan, ptrBytes?: 4 | 8): ConstIntEvalResult;
export function evalConstIntBinary(op: string, lv: ConstIntVal, rv: ConstIntVal, expTy: string | null, span: SourceSpan, ptrBytes?: 4 | 8): ConstIntEvalResult;
export function evalConstIntCast(v: bigint, toIntTy: string, ptrBytes?: 4 | 8): ConstIntVal;
export function constIntToSafeNumber(v: bigint): number | null;
export function resolveConstHostAlias(hostKey: string, typeAliases: ReadonlyMap<string, TypeAliasDecl>): string;
```

- **32/64 位 `isize`/`usize` 规则**：
  - `ptrBytes = 4` 时：`isize` → 4B `[-2147483648n, 2147483647n]`（位宽 32），`usize` → 4B `[0n, 4294967295n]`（位宽 32）；
  - `ptrBytes = 8` 时：`isize` → 8B `[-2^63, 2^63-1]`（位宽 64），`usize` → 8B `[0n, 2^64-1]`（位宽 64）；
  - 定宽整型 `i8`/`u8`/`i16`/`u16`/`i32`/`u32`/`i64`/`u64`/`i128`/`u128` 统一按位宽计算补码范围与截断；
  - `evalBuiltinIntConst` 覆盖 `i8..u128`/`isize`/`usize` 的 `.MIN`/`.MAX`/`.BITS`（`.BITS` 类型为 `"usize"`），以及 `f32`/`f64`/`char` 的 `.BITS`（仅当 `BUILTIN_CONST_MAP["<host>.<name>"]` 存在；`f32.MIN` 等非整型返回 `null`）；
  - 移位规则：`<<` 与 `>>` 取 `effTy = ty ?? "i64"` 的位宽 `bw = constIntBytesOf(effTy, ptrBytes) * 8`，`rv < 0 || rv >= bw` 返回 `shift_out_of_range`；`<<` 结果经 `wrapConstInt(lv << rv, effTy, ptrBytes)` 截断并保留 `ty`；`>>` 返回 `lv >> rv` 并保留 `ty`；
  - 一元运算：Core AST `UnaryExpr.op` 仅含 `"!" | "-" | "~" | "*"`（Jenny 文法无一元 `+`），`"-"` 走 `fitConstIntVal(-opnd.v, ty)`，`"~"` 取 `effTy = ty ?? "i64"` 走 `wrapConstInt(~opnd.v, effTy)`，其余返回 `unsupported_op`；
  - 括号：`core/lower.ts` 已统一剥除 `GroupExpr`，Core 树天然括号透明。

#### 第 2 层：完整递归整型常量求值器与中立层索引（供 `type_id.ts` / `c99` / `gen.ts` 直接调用）

```ts
export interface ResolvedConstDecl {
  /** 唯一防环键（须基于 DeclKey / 唯一名，绝不用裸名） */
  readonly cycleKey: string;
  readonly decl: ConstDecl;
}

export type ResolvedConstParam =
  | { readonly kind: "expr"; readonly expr: Expr }
  | { readonly kind: "shadowed" }; // 被非 const 类型形参遮蔽，禁止穿透同名顶层 const

export interface ConstIntEvalEnv {
  readonly targetPtrBytes: 4 | 8;
  /** 活动 const 泛型形参查询（如 C99 单态化 typeEnv） */
  readonly resolveConstParam?: (name: string) => ResolvedConstParam | null;
  /** 按 DeclKey 查找顶层 const（含跨模块限定 `a.K` 与本模块 `K`）；已带 declKey 时禁止回退裸名 */
  readonly lookupTopConst?: (declKey: string | undefined, bareName: string) => ResolvedConstDecl | null;
  /** 查找类型关联 const（StructDecl / ImplDecl 成员常量，调用方负责结合别名展开与 DeclKey 解析宿主） */
  readonly lookupAssocConst?: (target: Expr, memberName: string) => ResolvedConstDecl | null;
  /** 可选：展开别名后解析宿主名以命中内建标量常量（如 `type MyU8 = u8; MyU8.MAX`） */
  readonly resolveHostName?: (target: Expr) => string | null;
  /** 可选：将 CastExpr 目标类型解析为整型标量名（展开类型别名） */
  readonly resolveIntType?: (t: TypeExpr) => string | null;
  /** 委托求值 `sizeof<T>()` / `alignof<T>()` / `typeid<T>()`（打破与 type_id.ts 循环依赖） */
  readonly evalTypeQuery?: (e: Extract<Expr, { kind: "TypeQueryExpr" }>) => ConstIntVal | null;
  /** 可选：在无完整索引的 type_id.ts#evalConstTypeQuery 场景下将未命中叶子委托给 ctx.evalConstInt */
  readonly fallbackLeaf?: (e: Expr) => ConstIntVal | null;
}

export function evalConstIntExpr(
  expr: Expr,
  env: ConstIntEvalEnv,
  expTy?: string | null,
  visiting?: ReadonlySet<string>,
): ConstIntEvalResult;

export interface ConstIntIndex {
  readonly topConstsByKey: ReadonlyMap<string, ConstDecl>;
  readonly topConstsByBare: ReadonlyMap<string, ConstDecl | null>; // null 表示多模块同名歧义
  readonly assocConstsByKey: ReadonlyMap<string, ConstDecl>;
  readonly assocConstsByShort: ReadonlyMap<string, ConstDecl | null>; // null 表示多宿主短名歧义
  readonly typeAliases: ReadonlyMap<string, TypeAliasDecl>;
}

export function buildConstIntIndex(
  files: readonly ModuleFile[],
  typeAliases?: ReadonlyMap<string, TypeAliasDecl>,
  headKey?: string,
): ConstIntIndex;

export function makeEvalConstInt(
  index: ConstIntIndex,
  evalTypeQuery: (e: Extract<Expr, { kind: "TypeQueryExpr" }>) => ConstIntVal | null,
  getPtrBytes: () => 4 | 8,
  getActiveEnv?: () => ReadonlyMap<string, TypeExpr> | undefined,
): (e: Expr) => number | null;
```

- **`buildConstIntIndex` 收紧要点**：
  1. 补齐 `StructDecl` 成员 `ConstDecl`（原 `type_id.ts:1040-1069` 遗漏 `StructDecl` 成员常量）；
  2. 接收可选 `headKey` 并使用 `modKeyIn(file, effHeadKey)`，保证无 `module` 头的配对 `.jni` 与对应 `.jn` 归属同一模块键；
  3. 顶层 `const` 同时以 `declKey` 与 `unameOfKey(declKey)` 写入 `topConstsByKey`；`topConstsByBare` 若检测到来自不同 `declKey` 的同名常量则置为 `null`（歧义哨兵，防止未戳节点静默串台）；
  4. `ImplDecl` / `StructDecl` 成员 `const` 同理按 `hostKey.member` 与 `rawHostKey.member` 写入 `assocConstsByKey`，短名表 `assocConstsByShort` 发现不同宿主冲突时置 `null`；
  5. `lookupTopConst` 规则：只要 `expr.declKey !== undefined`，**仅**查 `topConstsByKey.get(declKey) ?? topConstsByKey.get(unameOfKey(declKey))`，**绝不回退 `topConstsByBare`**。

---

## 3. 三端收敛接入与 `D419` 根治方案

### 3.1 `compiler/src/sema/type_id.ts`（及 `backend/c99/context.ts`）

- **删除** `sema/type_id.ts:973-1241` 的整段重复求值器与索引（`FIXED_INT_BYTES`、`constIntBytesOf`、`constIntRangeOf`、`wrapConstIntBig`、`fitConstIntBig`、`evalBuiltinIntConst`、`ConstIntIndex`、`buildConstIntIndex`、`intScalarOfType`、`makeEvalConstInt`），**不留 `export ... from` 转发壳**；
- **`evalConstTypeQuery`（`sema/type_id.ts:143-188`）**：删除手写 `Number` 迷你求值器 `evalSigned`，改为委托 `evalConstIntExpr`：
  - 当 `typeParams.size === 0 && seen.size === 0 && ctx.evalConstInt !== undefined` 时，先经 `ctx.evalConstInt(e)` 求值并检验 `>= 0`；
  - 否则（无 `ctx.evalConstInt` 或处于 `evalLayout` 递归的 `typeParams`/`seen` 中）调用 `evalConstIntExpr(e, { targetPtrBytes: ctx.targetPtrBytes ?? 8, evalTypeQuery: (tq) => ... evalLayout(tq.targetType, ctx, typeParams, seen) ..., fallbackLeaf: ... })`，并经 `constIntToSafeNumber` 校验安全整数与 `>= 0`；
- **`compiler/src/backend/c99/context.ts`**：改为从 `../../sema/const_eval.ts` 导入 `buildConstIntIndex` 与 `makeEvalConstInt`，透传 `this.headKey` 与 `evalTypeQuery`（调用 `evalLayout(tq.targetType, this.query)`）；
- **`compiler/src/backend/c99/emit_expr.ts:1134,2084`**：当 `e.declKey !== undefined` 时仅查 `ctx.constDecls.get(unameOfKey(e.declKey))`，不再 `?? ctx.constDecls.get(e.name)`；
- **`compiler/tests/c99/p1a_lower_tests.ts`**：将 `buildConstIntIndex` / `makeEvalConstInt` 导入源改为 `../../src/sema/const_eval.ts`。

### 3.2 `compiler/src/backend/js/gen.ts`

- **删除** `:1574-1700` 的手写 `evalConstExpr` 算术/位运算/移位/内建标量常量副本；
- 替换为基于 `sema/const_eval.ts#evalConstIntExpr` 的薄适配器：
  - `lookupTopConst(declKey, bareName)`：带 `declKey` 时仅查 `this.consts.get(unameOfKey(declKey))`；无 `declKey` 时仅查 `this.consts.get(bareName)`；
  - `lookupAssocConst(target, memberName)`：经 `this.staticOwnerOf(target)` 取已展开别名的唯一宿主名 `owner`，先查 `this.consts.get("${owner}.${memberName}")`（结构体常量），再查非泛型固有 `this.implConstList`（与既有 `gen.ts:1625` 同口径）；
  - `resolveHostName(target)`：经 `this.staticOwnerOf(target)?.owner` 返回展开别名后的宿主名（命中 `evalBuiltinIntConst`，同步修复 `f32.MIN` 误返回 `0n`、`~`/`<<`/`>>` 位宽截断与 32/64 位对齐）；
  - `resolveIntType(t)`：经 `this.resolveTypeFull(t)` 解析目标整型（修复 `.as<u8>()` 未截断漂移）；
  - `evalTypeQuery(e)`：复用 `evalLayout` / `evalTypeId`（捕获 `UnresolvedConstArgError` 返回 `null`）；
  - `queryCtx().evalConstInt` 经 `constIntToSafeNumber` 转换安全整数；
- **修复 `D419` 运行期代码生成两处裸名断口**：
  - `gen.ts:4466`（`gpPlain` `IdentExpr`）：`const k = e.declKey !== undefined ? this.consts.get(unameOfKey(e.declKey)) : this.consts.get(e.name);`；
  - `gen.ts:5387`（`staticPath` `FieldExpr`）：在 `if (e.declKey !== undefined)` 内新增查 `this.consts.get(unameOfKey(e.declKey))` → 发射 `rt.copy(${k.js}())`（与 `this.fns` 并列，解锁跨模块限定 `a.K` 在 `jrt` 执行）。

### 3.3 `compiler/src/verify/decl_check/ctfe.ts`（与 `resolver.ts` / `decl_rules.ts` / `bounds.ts`）

- **`compiler/src/resolve/resolver.ts:959-962`（`D419` 根治）**：
  - 在 `walkTop` 的 `case "ImplDecl"` 循环中显式分派 `m.kind === "ConstDecl"`：
    ```ts
    if (m.kind === "FnDecl") walkFn(inner, m);
    else if (m.kind === "ConstDecl") {
      walkType(inner, m.type);
      walkExpr(inner, m.value);
    } else walkLooseTypes(inner, m);
    ```
  - 效果：与顶层 `ConstDecl`、`StructDecl` 成员 `ConstDecl` 完全对称，所有 `impl` 关联常量初值中的 `K`（本模块/成员导入）、`a.K`（模块限定）、`Lim.A` / `a.Lim.A`（关联常量链）、`const` 泛型形参 `N`（在 `inner` 绑定为 `"value"`，不被误戳 `declKey`）均由 `resolver.ts` 一次性写键与登记 `declRefs`。
- **`compiler/src/verify/decl_check/ctfe.ts`**：
  - `wrapConstInt` 直接委托 `sema/const_eval.ts#wrapConstInt`；
  - `fitConstInt` 直接委托 `sema/const_eval.ts#fitConstIntVal`，将 `errKind === "overflow"` 翻译为既有 `E0344` 文案；
  - `evalBuiltinConst` 先委托 `sema/const_eval.ts#evalBuiltinIntConst` 处理全部整型标量常量及 `f32`/`f64`/`char` 的 `.BITS`，仅保留浮点/字符非整型常量分支；
  - `evalConstVal`：
    - `UnaryExpr`（`int` 操作数）：委托 `evalConstIntUnary`，按 `ConstIntErr` 发精确 `E0344`；
    - `BinaryExpr`（`(int, int)` 算术/位运算/移位 `+ - * / % & | ^ << >>`）：委托 `evalConstIntBinary`，将 `overflow` / `div_by_zero` / `mod_by_zero` / `mod_min_neg1` / `shift_out_of_range` 翻译为既有 `E0344` 文案；
    - `CastExpr`（`int -> int`）：委托 `evalConstIntCast`；
    - `FieldExpr`（跨模块依赖 `impl const` 引用第三模块类型关联常量）：当 `hostNameOf(dc, e.target)` 因 `dc.in.declRefs` 未覆盖依赖文件返回 `null` 时，回落读取 `e.target.kind === "FieldExpr" && e.target.declKey !== undefined` 的 `unameOfKey(e.target.declKey)`，并经 `resolveConstHostAlias` 做多跳别名展开；
  - 保留 `float`/`bool`/`char`/`str`/`arr`/`abstract`（`constParams`）、比较运算、`ArrayLitExpr`/`TupleExpr`/`ConstructExpr(ArrayHead)`、`E0342` 环检与 `E0344` 诊断发射。
- **`compiler/src/verify/decl_check/decl_rules.ts:976-981`**（连带同源小修）：`typeConstExpr` 的 `constTyOf` 改为按 `identName(x)` 查 `dc.in.idx.constDecls`，不再按裸名 `x.name` 查找。
- **`compiler/src/verify/decl_check/bounds.ts:936`**（连带同源小修）：`checkConstGenericArg` 的 `TypeName` 兜底分支若 `arg.declKey !== undefined` 优先用 `unameOfKey(arg.declKey)` 查 `constDecls`。

---

## 4. 逐阶段触点扫描与清理清单（实施 SOP §4.2 #2 & #3）

### 4.1 实际检索目录与命令（供验收线在导出副本上同口径复核）

> 说明：本环境未安装 `rg`，全部命令使用 POSIX `grep -rnE` 在仓库根执行，不依赖 `.git`。

1. **检索 Q1（常量求值与辅助函数全集）**：
   ```bash
   grep -rnE "evalConstInt|evalConstExpr|evalConstVal|evalConstTypeQuery|evalArrayLen|buildConstIntIndex|makeEvalConstInt|wrapConstInt|fitConstInt|evalBuiltinConst|evalBuiltinIntConst|constIntBytesOf|constIntRangeOf" compiler/src/ compiler/tests/ compiler/tools/ | cut -d: -f1 | sort -u
   ```
   命中 15 个文件（下表全覆盖）。
2. **检索 Q2（全仓 `constDecls` / `.consts` 索引与消费点）**：
   ```bash
   grep -rnE "\.consts\b|constDecls\b" compiler/src/ | cut -d: -f1 | sort -u
   ```
   命中 16 个文件（下表全覆盖）。
3. **检索 Q3（`ConstDecl` 遍历/索引全集）**：
   ```bash
   grep -rnE 'kind *=== *"ConstDecl"|case *"ConstDecl":' compiler/src/ | cut -d: -f1 | sort -u
   ```
   命中 20 个文件（下表全覆盖）。
4. **检索 Q4（`IdentExpr`/`FieldExpr` 身份戳写入与 `walkLooseTypes`）**：
   ```bash
   grep -rnE 'stampIdentKey|stampFieldKey|walkLooseTypes' compiler/src/
   ```
   命中 2 个文件：`compiler/src/core/ast.ts`、`compiler/src/resolve/resolver.ts`（确认 `walkLooseTypes` 全仓仅 `:961` 一处调用）。
5. **检索 Q5（全仓现有 `.jn`/`.jni` 含 `impl` + `const` 语料/探针清单，排除 `docs/design/archive/`）**：
   ```bash
   grep -rlE '\bconst\b' --include='*.jn' --include='*.jni' . | grep -v 'docs/design/archive' | grep -v node_modules | xargs grep -lE '\bimpl\b' | sort
   ```
   实测逐条扫描全部 119 行 `impl` 成员 `const` 定义：除 `docs/tests/2026-12-08_c99_p1a_lower_probes/h05e/case.jn` 外，其余所有 `impl const` 初值均为合法字面量或已声明标识符/关联常量，无未声明名或潜在新 `E0347` 误伤。

### 4.2 按流水线逐阶段与逐命中文件触点矩阵

对照 [`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1 六阶段核对，**不新增任何平行状态表，不新增模块级可变状态**：

| 流水线阶段 | 命中文件（覆盖 Q1–Q4 全部命中） | 处理 | 理由 |
| :--- | :--- | :---: | :--- |
| 1. 前端与语法 | `frontend/{ast_printer,blueprint_signature,rd_parser,surface_ast,surface_terms,type_terms}.ts`、`syntax/spin_meta/index.ts`、`grammar/production_probes.ts`、`check_file.ts` | 不改 | 仅解析/打印/配对签名/收集文法探针，不执行整型常量求值，不改 AST 节点结构或浅拷贝 |
| 2. Core 与名字解析 | `core/ast.ts`、`core/safe_scope.ts`、`resolve/module_paths.ts` | 不改 | `core/ast.ts` 已有 `IdentExpr.declKey` / `FieldExpr.declKey` / `NON_CHILD_KEYS`；`safe_scope.ts` 仅扫描 `@safe`；`module_paths.ts` 已有 `ConstDecl -> "const"` |
| 2. Core 与名字解析 | **`compiler/src/resolve/resolver.ts`**（`:959-962`） | **改** | **`D419` 第一根因**：`ImplDecl` 的 `ConstDecl` 成员改为显式 `walkType(inner, m.type); walkExpr(inner, m.value)`，不再经跳过 `value` 的 `walkLooseTypes` |
| 3. 中立纯语义层 | **`compiler/src/sema/const_eval.ts`**（新增） | **改（新建）** | 全仓唯一编译期整型常量求值真值源（两层 API + `ConstIntIndex` / `buildConstIntIndex` / `makeEvalConstInt`），零 `verify/`/`backend/`/`type_id.ts` 依赖，零可变状态 |
| 3. 中立纯语义层 | **`compiler/src/sema/type_id.ts`**（`:143-188`, `:973-1241`） | **改** | 删除重复整型求值器与 `evalSigned` 迷你求值器，`evalConstTypeQuery` 委托 `sema/const_eval.ts`；零 `export ... from` 转发壳 |
| 3. 中立纯语义层 | `sema/{type_subst,type_names,bound_alias,builtin_index,builtin_sync,drop_eff,predicates}.ts` | 不改 | `type_subst.ts` 已通过 `opts.evalConstInt` 回调消费（零重复求值）；`type_names.ts` 已有 `modKeyIn`/`unameOfKey`/`identName`；其余不涉及常量求值 |
| 4. 静态验证层 | **`compiler/src/verify/decl_check/ctfe.ts`** | **改** | `wrapConstInt`/`fitConstInt`/`evalBuiltinConst`（整型及 `.BITS`）与 `evalConstVal` 整型一元/二元/截断转换全数委托 `sema/const_eval.ts`；补跨模块依赖 `FieldExpr.declKey` 宿主解析与多跳别名展开 |
| 4. 静态验证层 | **`compiler/src/verify/decl_check/decl_rules.ts`**（`:976-981`） | **改** | 连带同源小修：`typeConstExpr` 的 `constTyOf` 改为按 `identName(x)` 查 `constDecls`，消除裸名查询 |
| 4. 静态验证层 | **`compiler/src/verify/decl_check/bounds.ts`**（`:936`） | **改** | 连带同源小修：`checkConstGenericArg` 的 `TypeName` 兜底优先按 `arg.declKey` 查 `constDecls` |
| 4. 静态验证层 | `verify/decl_check/{decl_index,context,type_utils,synth,call_sig,compat,check,patterns,solver,member_access,unprovable,post_inst,impl_pat,operators,literals}.ts` | 不改 | 核对确认：`decl_index.ts` 已按 `U(f, d.name)` 建 `constDecls`、`synth.ts`/`context.ts`/`unprovable.ts` 已用 `identName(e)`；`check`/`compat`/`patterns`/`solver` 均经 `ctfe.ts` 或 `type_id.ts` 消费；`type_utils.ts` 的 `INT_RANGES`/`intBytesOf` 供 `literals.ts`/`operators.ts` 等多处消费，不必要扩散改动 |
| 4. 静态验证层 | `verify/{borrow_cfg/build,effect_inferencer,gc/gc_cycle_graph,type_wellformed}.ts` | 不改 | 仅透传/跳过 `TypeConstArg` 或收集具体类型实例，无整型常量求值 |
| 5. 共用降级层 | `backend/lower/{index,layout,mono,gc_typeinfo}.ts` | 不改 | `layout.ts`/`mono.ts` 均经 `type_id.ts#evalArrayLen`/`evalConstTypeQuery` 与 `query.evalConstInt` 消费，自动继承中立层单一真值；`lower/index.ts` 已按 `unameOfKey` 登记 `constKeys` |
| 6. 参考 JS 后端 | **`compiler/src/backend/js/gen.ts`**（`:1302`, `:1560-1700`, `:4466`, `:5387`, `:5607`） | **改** | 删除手写 `evalConstExpr` 副本并切换为调用 `sema/const_eval.ts#evalConstIntExpr`（保持 `bigint \| null` 签名，三处调用方 `:1302` `tsDictKeyOf` / `:1567` `queryCtx` / `:5607` `dictCode` 全部接入）；修复 `gpPlain:4466`（按 `declKey` 查 `this.consts`）与 `staticPath:5387`（支持跨模块限定 `a.K`） |
| 6. 参考 JS 后端 | `backend/js/run.ts` | 不改 | 不含整型常量求值 |
| 6. C99 后端 | **`compiler/src/backend/c99/context.ts`**（`:38,44,776-784`） | **改** | 导入源由 `sema/type_id.ts` 改为 `sema/const_eval.ts`，透传 `this.headKey` 与 `evalLayout` 委托回调 |
| 6. C99 后端 | **`compiler/src/backend/c99/emit_expr.ts`**（`:1134,2084`） | **改** | 已带 `e.declKey` 时仅查 `ctx.constDecls.get(unameOfKey(e.declKey))`，禁止回退裸名 `e.name` |
| 6. C99 后端 | `backend/c99/emit_domains.ts` | 不改 | 仅跳过 `TypeConstArg`，无常量求值 |
| 7. 守卫、测试与台账 | **`compiler/tools/lower_import_guard.ts`** | **改** | 将 `src/sema/const_eval.ts` 同步登记进 `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES`，补双向自测用例 |
| 7. 守卫、测试与台账 | **`compiler/tests/c99/p1a_lower_tests.ts`**、新增 `spec_corpus` 与单测、**`docs/ledger/compiler.md`** | **改** | 更新 `p1a_lower_tests.ts` 导入并增补三端/32-64 位/溢出/移位/`D419` 执行锁；新增 `E0344` 正例多模块语料；更新 `D412` + `D419` 台账状态 |
| 7. 历史工具 | `compiler/tools/decl_split_manifest.ts` | 不改 | 一次性历史拆分清单，不参与门禁 |

---

## 5. 改什么 / 不改什么

### 改什么
1. 新建中立层单一真值源 `compiler/src/sema/const_eval.ts`（第 1 层纯整型运算原语 + 第 2 层递归求值器 + `buildConstIntIndex`/`makeEvalConstInt`），登记进 `E43` 双向守卫；
2. 收敛三端（关闭 `D412`）：
   - `sema/type_id.ts` 删除重复求值器与 `evalSigned` 迷你副本，`evalConstTypeQuery` 委托 `sema/const_eval.ts`；`c99/context.ts` 与 `p1a_lower_tests.ts` 直导 `sema/const_eval.ts`（零转发壳）；
   - `backend/js/gen.ts` 删除手写 `evalConstExpr` 副本，改调 `sema/const_eval.ts#evalConstIntExpr`；
   - `verify/decl_check/ctfe.ts` 整型 `wrap`/`fit`/内建整型与 `.BITS`/一元 `-`/`~`/二元算术位运算移位/整型 `.as<T>()` 委托 `sema/const_eval.ts`；
3. 根治 `D419` 同包同名顶层 `const` 在 `impl` 关联常量初值解析及跨模块限定 `a.K` 执行链路：
   - `resolve/resolver.ts:959-962` 对 `ImplDecl` 内 `ConstDecl` 走 `walkType` + `walkExpr`；
   - `backend/js/gen.ts:4466,5387`、`backend/c99/emit_expr.ts:1134,2084`、`verify/decl_check/decl_rules.ts:976-981`、`verify/decl_check/bounds.ts:936`、`verify/decl_check/ctfe.ts:177` 统一按 `DeclKey` 查表、杜绝带键后静默回退裸名；
4. 新增多模块 `D419` 正例语料（`spec_corpus/E0344/`）与 `jrt`/C99 双后端执行锁、32/64 位 `sema/const_eval.ts` 边界单测，并同步更新 `docs/ledger/compiler.md` 的 `D412`、`D419` 状态为“已修，待独立验收”。

### 不改什么
- 不扩单至浮点、字符、字符串、布尔、数组或结构体复合 CTFE（保留在 `verify/decl_check/ctfe.ts`）；
- 不提前实现 `P-18` 枚举显式判别值或 `P-39` `InlineBuf<T, const N>` 新语法；
- 不改变任何既有的 `E0342` / `E0344` 错误码语义（含 `const X: i8 = -128` 现有操作数下传行为，保持 0 预期外 `impact_scan` 变化；`D419` 明确为误拒修复）；
- 不修改 `runtime/c99/`、`compiler/runtime/` 或全局 `docs/tests/fuzz_seeds.json`；
- 不触碰 `verify/decl_check/type_utils.ts` 的公共常量表（避免向 `literals.ts`/`operators.ts` 无关扩散）。

---

## 6. 必做失败关闭防线清单（Fail-Closed Checklist，按 AST 消费点系统清点）

| 编号 | AST 消费点 / 边界 | 失败关闭规则与精确行为 |
| :---: | :--- | :--- |
| **FC-1** | `LiteralExpr`（整型字面量，所有上下文） | 经 `intLitValue` 解析失败或超出 `expTy` 在 `targetPtrBytes` 下的 `[lo, hi]` → `const_eval.ts` 返回 `err("overflow" \| "non_int")`；`ctfe.ts` 报 `E0344`；`type_id`/`c99`/`gen` 返回 `null`（`mono`/`layout` 抛 `LowerUnsupportedError`、`typeid` 抛 `UnresolvedConstArgError`），绝不静默截断或用 JS `Number` 丢精度 |
| **FC-2** | `UnaryExpr`（`-`, `~`, `!`, `*`） | `"-"` 溢出（如 `-i8.MIN`、`-(i64.MIN)`）返回 `err("overflow")` → `ctfe.ts` 报 `E0344`，后端返回 `null`；`"~"` 统一按 `ty ?? "i64"` 在 `targetPtrBytes` 位宽下截断；非整型运算符（`"!"`, `"*"`）返回 `err("unsupported_op")` → `ctfe.ts` 报 `E0344`，后端返回 `null` |
| **FC-3** | `BinaryExpr`（`+ - * / % & \| ^ << >>` 及其他二元符） | 除零 `/` → `err("div_by_zero")`；取模除零 `%` → `err("mod_by_zero")`；有符号 `MIN / -1` → `err("overflow")`；有符号 `MIN % -1` → `err("mod_min_neg1")`；`+ - * & \| ^` 超 `[lo, hi]` → `err("overflow")`；`<<` / `>>` 移位量 `< 0` 或 `>= bitWidth(ty ?? "i64", ptrBytes)`（32 位 `isize`/`usize` 为 `32`）→ `err("shift_out_of_range")`；`<<` 严格按有效位宽截断；其余运算符（`==`、`&&` 等）在整型求值器返回 `err("unsupported_op")`（由 `ctfe.ts` 单独处理 `bool` 结果） |
| **FC-4** | `CastExpr`（`.as<T>()` / `.try_as<T>()`） | `e.checked === true`（`.try_as<T>()`）一律返回 `err("unsafe_cast")` → `ctfe.ts` 报 `E0344`，后端返回 `null`；目标类型经别名展开后非整型标量在 `const_eval.ts` 返回 `err("non_int")`；合法整型 `.as<IntTy>()` 严格按目标位宽 `wrapConstInt` 截断（修复原 `gen.ts` 透传原值不截断的漏网缺陷） |
| **FC-5** | `ConstructExpr`（`ScalarHead` / `ArrayHead` / 其余构造头） | `const_eval.ts` 仅接受整型 `ScalarHead` 单位置初始化（如 `u8 { 42 }`）并按该标量范围检查；其余构造头返回 `err("unsupported_expr")`（`ctfe.ts` 另行处理 `ArrayHead` 并对非法构造头报 `E0344`） |
| **FC-6** | `IdentExpr`（`const` 泛型形参 vs 顶层 `const` vs 遮蔽型参） | 先查 `resolveConstParam`：命中非 `const` 类型形参返回 `shadowed` → 立即返回 `err("unresolved_ident")`（禁止穿透同名顶层 `const`，如 `id_shadow<CAP>`）；再查 `lookupTopConst`：**已带 `e.declKey` 时严禁回退裸名**；无 `e.declKey` 且裸名在多模块中歧义（`topConstsByBare.get(name) === null`）时失败关闭返回 `null` / `err("unresolved_ident")` |
| **FC-7** | `FieldExpr`（跨模块 `a.K`、内建标量 `T.MIN/MAX/BITS`、类型关联 `Lim.A` / `a.Lim.A` / `Alias.A`） | ① `e.declKey !== undefined` 时仅按 `declKey`/`unameOfKey` 查顶层常量，绝不回退裸名（`ctfe.ts`、`const_eval.ts`、`gen.ts:5387`、`c99/emit_expr.ts:2084` 四处统一）；② `evalBuiltinIntConst` 仅放行 `BUILTIN_CONST_MAP` 已登记且值为整型的项（`f32.MIN` 等返回 `null`，不返回错误整型）；③ 关联常量经 `resolveConstHostAlias` 多跳展开别名后按唯一宿主键查询，短名歧义表返回 `null` 失败关闭 |
| **FC-8** | `TypeQueryExpr`（`sizeof` / `alignof` / `typeid`） | 经 `env.evalTypeQuery` 回调委托；`evalLayout` 返回 `null` 或 `evalTypeId` 抛 `UnresolvedConstArgError` 时返回 `err("unresolved_query")` → `ctfe.ts` 报 `E0344`/`E0340`、`mono`/`layout` 抛 `LowerUnsupportedError`；绝不给出兜底常量 |
| **FC-9** | 递归依赖环与安全整数边界（`ConstDecl` / `TypeArray.lenExpr` / `TypeConstArg` / `ArrayHead.len`） | 所有常量声明递归求值以唯一 `cycleKey`（基于 `DeclKey`，非裸名）维护 `visiting` 集合，命中环返回 `err("cycle")` → `ctfe.ts` 报 `E0342`（同一声明不重复刷报）、后端返回 `null`；转 JS `number`（`TypeQueryContext.evalConstInt`、`evalConstTypeQuery`）统一经 `constIntToSafeNumber` 拒绝超出 `[-2^53+1, 2^53-1]` 的值；数组长度位（`evalConstTypeQuery` / `TypeArray` / `ArrayHead`）负数一律拒绝（`E0344` / 返回 `null`） |
| **FC-10** | `ImplDecl` 成员 `ConstDecl` 名字解析（`resolver.ts:959-962`） | `ImplDecl` 的 `ConstDecl` 成员必走 `walkType(inner, m.type)` 与 `walkExpr(inner, m.value)`，确保 `m.value` 内所有顶层常量 `IdentExpr`、跨模块 `FieldExpr`、类型查询 `TypeName` 均在 `inner`（含 `Self` 与 `impl` 泛型/常量形参）作用域内完成身份戳写入与 `E0347` 未声明名拦截；`stampPackage`、`sema/check.ts` 与 `stampInputs` 共用同一 `resolveModule`，全包所有模块一致受益 |
| **FC-11** | 中立层隔离与无状态守卫（`E43` + `E37` + 零值循环） | `src/sema/const_eval.ts` 同时在 `LOWER_ALLOWED_SEMA_FILES` 与 `NEUTRAL_SEMA_GUARDED_FILES` 双向登记，禁止导入 `verify/`、`backend/`、`runtime/`、`sema/check.ts` 与 `sema/type_id.ts`；零模块级可变状态通过 `E37`；`sema/type_id.ts` 不留 `export ... from` 转发壳 |

---

## 7. 探针、测试矩阵、Fuzz 号段与撤回变异规划

1. **多模块 `D419` 正例语料与双后端执行锁**：
   - 既有探针 `docs/tests/2026-12-08_c99_p1a_lower_probes/h05e/case.jn`：`check` 零诊断通过，`jrt` 与 C99（含 ASan+UBSan+LSan）运行 `main() == 0`；
   - 新增 `compiler/tests/spec_corpus/E0344/E0344-P2/`（多模块包形态）：`case.a` 声明 `pub const K: i64 = 3`、`pub struct Lim` + `impl Lim { pub const A: i64 = K * 2 }`、`pub struct S { pub const N: i64 = K + 1 }`；根模块 `case` 声明同名 `const K: i64 = 5`、`struct Lim2` + `impl Lim2 { pub const A: i64 = K + 2; pub const B: i64 = a.K + K }`，同时验证同模块 `K`、跨模块限定 `a.K`、关联常量 `Lim.A`/`Lim2.A`/`Lim2.B`/`S.N` 用于 `[N]u8` 数组长度与 `Gn<N>` 常量泛型实参；
   - 在 `compiler/tests/c99/p1a_lower_tests.ts` 新增双后端（`jrt` + C99 64 位）执行对拍用例覆盖上述多模块同名 `const K` + `a.K` + 结构体成员 `const` + `typeid`/`sizeof` 对齐。
2. **中立层 `sema/const_eval.ts` 32/64 位与三端一致性单测**（落入 `compiler/tests/c99/p1a_lower_tests.ts` 或 `compiler/tests/sema/`）：
   - 32 位 vs 64 位 `isize`/`usize`：`.MIN`/`.MAX`/`.BITS`、溢出（`isize.MAX + 1`）、`isize.MIN / -1`、`isize.MIN % -1`、移位越界（`1 << 32` 在 32 位失败、64 位成功；`1 << 64` 均失败）；
   - `~0` 按类型位宽截断（`u8` → `255`、`i8` → `-1`）、`<<` 按类型位宽截断（`(1).as<u8>() << 7`、`u8` 左移截断）、`.as<u8>()` 截断（`(256).as<u8>() == 0`）、`f32.BITS == 32`、`f32.MIN` 返回 `null`；
   - 歧义裸名失败关闭：两模块同定义 `const K` 时，带 `declKey` 的 `IdentExpr` 精确命中对应模块，不带 `declKey` 的裸 `IdentExpr("K")` 返回 `null`（绝不串台）；带不存在 `declKey` 绝不回退裸名；
   - 常量循环依赖（直接 `A = A + 1`、间接 `A = B; B = A`、跨关联常量环）返回 `err("cycle")` 不栈溢出。
3. **`E43` 导入方向守卫自测**：
   - `cd compiler && node tools/lower_import_guard.ts --self-test` 及全量扫描 0 违规（含 `src/sema/const_eval.ts` 正反例）。
4. **新种子 `fuzz` 规划（编排模式批次号段）**：
   - 已核对 `docs/orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json`（号段 `[847416000, 847417000)`，已用 `847416000`–`847416009`）与全局 `docs/tests/fuzz_seeds.json`（无冲突）；
   - 规划在 `IMPLEMENTING` 阶段顺序领取 **`847416010`** 并追加进 `docs/orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json`（`phase: "IMPLEMENTING"`），实跑 `node tools/fuzz.ts --n 3000 --seed 847416010 --show 0`，目标值（待实测）：健全性缺陷 `0 / 0`、审计缺陷 `0`。
5. **撤回变异自证规划（`/tmp` 导出副本，3 刀）**：
   - **M1**：在 `sema/const_eval.ts#evalConstIntBinary` 破坏 `<<`（或 `*`）运算 → 分别运行 `verify`（`E9` `spec_corpus`）、`jrt`（`E10`/`E49`）、C99（`E49` `p1a_lower_tests`）确认三端同步变红，证明三端共用唯一实现；
   - **M2**：在 `resolve/resolver.ts:961` 撤回 `ImplDecl` `ConstDecl` 的 `walkExpr` 分支 → `h05e/case.jn` 与新增 `E0344-P2` 报 `E0344` 变红；
   - **M3**：在 `sema/const_eval.ts` 临时增加 `import { checkDeclRules } from "../verify/decl_check.ts"` → `node tools/lower_import_guard.ts` 报错拦截变红。

---

## 8. `impact-predict` 预测清单

仅预期既有 `D419` 误拒探针 `docs/tests/2026-12-08_c99_p1a_lower_probes/h05e/case.jn` 由 `E0344` 转为零诊断通过；其余全仓 `.jn`/`.jni` 零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [
    "docs/tests/2026-12-08_c99_p1a_lower_probes/h05e/case.jn"
  ],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无。

---

## 请验收线确认项

1. **`D419` 完整根因链与下游同源断口收口范围**：
   - 依据：交接单 §要做什么第 3 条要求 `h05e/case.jn` 及含 `a.K` 对照的多模块同包同名 `const K` 在 `check`/`jrt`/C99 三端均通过，以及 `R01 §1.4` / `R05` 跨模块声明身份规则。
   - 现状实测：`h05e/case.jn` 报 `E0344` 的第一根因位于 `compiler/src/resolve/resolver.ts:959-962`（`ImplDecl` 非函数成员走 `walkLooseTypes` 跳过了 `ConstDecl.value`），而非交接单初估的 `ctfe.ts`/`decl_index.ts`；同时 `backend/js/gen.ts:4466`（`gpPlain` 裸名查 `this.consts`）、`gen.ts:5387`（`staticPath` 有 `e.declKey` 时漏查 `this.consts`，阻塞 `a.K` 在 `jrt` 执行）、`backend/c99/emit_expr.ts:1134,2084`（带 `declKey` 后仍回退裸名）与 `verify/decl_check/decl_rules.ts:976-981`、`bounds.ts:936`、`ctfe.ts:177` 存在同源裸名消费断口。
   - 请确认上述全链路一并纳入本单收口。
2. **`sema/const_eval.ts` 与 `sema/type_id.ts` 单向 DAG 且不留转发壳**：
   - 依据：重构计划 §1.2 铁律 1（不增值循环、不留 `export ... from` 转发壳）与交接单 §要做什么第 1–2 条。
   - 做法：`sema/const_eval.ts` 通过 `evalTypeQuery` 回调委托 `sizeof`/`alignof`/`typeid` 而不导入 `sema/type_id.ts`；将原 `type_id.ts:973-1241` 的 `ConstIntIndex`/`buildConstIntIndex`/`makeEvalConstInt` 直接迁入 `sema/const_eval.ts` 并更新 `backend/c99/context.ts` 与 `tests/c99/p1a_lower_tests.ts` 两处导入（同时补齐 `StructDecl` 成员 `ConstDecl` 与 `headKey` 透传、对歧义裸名失败关闭）。
   - 请确认该模块边界与零转发壳安排。
3. **`ctfe.ts` 分层委托方案（共用第 1 层原语 + 保留非整型与诊断发射）**：
   - 依据：交接单 §要做什么第 2 条与 §完成标准第 6 条撤回变异 ①。
   - 做法：`ctfe.ts` 的整型 `wrap`/`fit`/内建整型与 `.BITS`/一元 `-`/`~`/二元算术位运算移位/整型 `.as<T>()` 全部委托给 `sema/const_eval.ts` 第 1 层原语，`type_id.ts#evalConstTypeQuery`、`makeEvalConstInt`（C99）与 `gen.ts#evalConstExpr` 直接调用第 2 层 `evalConstIntExpr`（其内部同样调用第 1 层原语），从而既保证破坏任一二元整型运算时三端同步变红，又零风险保留混合常量表达式（如 `1.5 + 2`、`(1 + 2) == 3`、`N + 1`、`('A').as<i64>() + 1`）的既有诊断行为。
   - 请确认该分层复用口径。

---

## 需留意事项（告知）

1. **`D419` 第一根因在 `resolve/resolver.ts` 且含 4 处同源裸名断口**：扫描确认 `h05e/case.jn` 误报 `E0344` 的第一根因是 `resolver.ts:959-962` 对 `ImplDecl` 成员 `ConstDecl` 误用跳过 `value` 的 `walkLooseTypes`；连带检出 `backend/js/gen.ts:4466,5387`（`IdentExpr` 裸名查 `this.consts`、`staticPath` 漏查带 `declKey` 的跨模块 `a.K`）、`backend/c99/emit_expr.ts:1134,2084`（带 `declKey` 后回退裸名）及 `verify/decl_check/decl_rules.ts:976-981`、`bounds.ts:936` 同源断口，将在实施阶段一次收口。
2. **原 `buildConstIntIndex` 遗漏 `StructDecl` 成员常量与同名歧义拦截**：原 `sema/type_id.ts:1040-1069` 仅索引顶层 `ConstDecl` 与 `ImplDecl` 成员 `ConstDecl`，遗漏 `StructDecl` 成员 `ConstDecl` 且对同名顶层常量按裸名后写覆盖；迁入 `sema/const_eval.ts` 时顺手补齐 `StructDecl` 成员常量索引、透传 `headKey` 并对同名歧义裸名失败关闭。

---

## 流程摩擦

无。

---

## 9. 实施与提交态自检记录（G2 → G3 → G4）

### 9.1 核对补充落点对照（`ec77ec21` 全部 8 条）

1. **`D419` 全链路收口**：`resolve/resolver.ts:961` + 6 处同源连带断口全部按根本解决落地，逐项覆盖点见下表 §9.2；
2. **`E43` 防 `sema/type_id.ts` 循环依赖**：在 `compiler/tools/lower_import_guard.ts:385-387` 规则 8 显式禁止 `src/sema/const_eval.ts` 导入 `src/sema/type_id.ts`，并新增自测正反例（`:750-776`，自检 `39 / 39`）；
3. **`ctfe.ts` 第 1 层原语委托**：保持 `ctfe.ts` 全部既有 `E0344` 文案一字未改（`ConstIntErr` 仅携带数据、`emitConstIntErr` 生成原文案）；`expTy` 仍按 `expScalar in INT_RANGES` 过滤、一元 `~` 默认 `i64`、`i128`/`u128` 检查器接受/拒绝结果零变化；
4. **`type_id.ts#evalConstTypeQuery`**：保持无条件优先调用 `ctx.evalConstInt`（与基线完全一致），仅在缺失或返回 `null` 时委托 `sema/const_eval.ts#evalConstIntExpr`（删除原 `evalSigned` 迷你副本）；
5. **`initCtfe` 安全整数口径**：未收紧 `ctfe.ts:804` `initCtfe`（保留 `Number(v.v)`），`makeEvalConstInt` / `evalConstTypeQuery` / `gen.ts#queryCtx` 统一经 `constIntToSafeNumber`；
6. **`gen.ts#evalConstExpr` 全调用方**：保留 `bigint | null` 签名，`:1302`（`tsDictKeyOf`）、`:1567`（`queryCtx`）、`:5607`（`dictCode`）三处外部调用方全部经薄适配器接至 `evalConstIntExpr`（触点矩阵已补齐）；
7. **新增正例语料 `E0344-P2`**：采用目录包形态（`Tapestry.toml` + `b.jn` + `a.jn` + `case.jn`），已在 `check`、`jrt`、C99 三端实测零诊断通过；
8. **批次 `fuzz` 号段与 `D412` 台账**：现场重读 `docs/orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json` 确认 `847416010` 未被占并登记追加；`docs/ledger/compiler.md` 的 `D412` 写明收敛范围（运算原语与求值器统一至中立层，`ctfe.ts` 保留非整型扩展与诊断发射遍历）。

### 9.2 改动与修法性质表（实现提交 `6e41f35d`）

| 归属项 | 文件与符号 | 修法性质 | 覆盖用例（`E0344-P2` / `p1a_lower_tests`） |
| :--- | :--- | :--- | :--- |
| **`D412` 主干（中立层单一真值源）** | 新建 `compiler/src/sema/const_eval.ts`；登记 `compiler/tools/lower_import_guard.ts:66,73,385` | **根本解决**（规则唯一定义处，零平行表/零可变状态/零循环） | `p1a_lower_tests` `Ref-1d（D412）`（32/64 位边界、移位、截断、歧义裸名、环检）+ `E43` 自测 39/39 |
| **`D412` 三端收敛（`type_id` / C99 / `gen` / `ctfe`）** | `sema/type_id.ts`（删除 316 行重复与 `evalSigned`）、`backend/c99/context.ts:777`、`backend/js/gen.ts:1575-1631`、`verify/decl_check/ctfe.ts:39-368` | **根本解决**（消除三份平行求值与 `evalSigned` 第四副本，零转发壳） | `p1a_lower_tests` 63/63 + `E0344` 7/7 + 撤回变异 M1（三端同步变红） |
| **`D419` 第一根因** | `compiler/src/resolve/resolver.ts:961-964`（`ImplDecl` 成员 `ConstDecl` 走 `walkType` + `walkExpr`） | **根本解决**（名字解析唯一入口补全） | `h05e/case.jn`、`E0344-P2`（`Lim.A`/`Lim2.A`/`Lim2.B`）、`p1a_lower_tests` `Ref-1d（D419）` + 撤回变异 M2 |
| **连带修复 ①（`jrt` `IdentExpr` 查常量表）** | `compiler/src/backend/js/gen.ts:4397`（`gpPlain` 按 `e.declKey` 查 `this.consts`） | **连带修复（根本解决）**（消除裸名查表） | `E0344-P2`（`assert(K == 5)`、`Lim.A == 6`、`Lim2.A == 7`）、`p1a_lower_tests` `Ref-1d（D419）` `jrt` 端 |
| **连带修复 ②（`jrt` 跨模块限定 `a.K`）** | `compiler/src/backend/js/gen.ts:5319-5323`（`staticPath` 有 `e.declKey` 时查 `this.consts`） | **连带修复（根本解决）**（补齐 `FieldExpr.declKey` 常量通道） | `E0344-P2`（`assert(a.K == 3)`、`Lim2.B == 8`）、`p1a_lower_tests` `Ref-1d（D419）` `jrt` 端 |
| **连带修复 ③（C99 常量查表禁回退裸名）** | `compiler/src/backend/c99/emit_expr.ts:1133,2083`（带 `e.declKey` 时不再 `?? ctx.constDecls.get(e.name)`） | **连带修复（根本解决）**（失败关闭防串台） | `p1a_lower_tests` `Ref-1d（D419）` C99 端（`K`/`a.K`/`Lim.A`/`Lim2.A`/`Lim2.B`）、`h05e/case.jn` C99 |
| **连带修复 ④（`decl_rules` 常量位补型）** | `compiler/src/verify/decl_check/decl_rules.ts:976-981`（`constTyOf` 改按 `identName(x)` 查 `constDecls`） | **连带修复（根本解决）**（消除裸名查表） | `E0344-P2`（`val arr_k: [K]u8 = [K]u8 { fill: 0 }`）、`p1a_lower_tests` `Ref-1d（D419）` |
| **连带修复 ⑤（`ctfe` 跨模块依赖宿主与多跳别名）** | `compiler/src/verify/decl_check/ctfe.ts:206-210`（依赖 `FieldExpr.declKey` 宿主回落 + `resolveConstHostAlias`） | **连带修复（根本解决）**（依赖模块 AST 不受限于入口 `declRefs`） | `E0344-P2` 与 `p1a_lower_tests` `Ref-1d（D419）`（`a.jn` 中 `Lim.C = b.Base.STEP + K`） |
| **连带修复 ⑥（`bounds` `TypeName` 兜底键）** | `compiler/src/verify/decl_check/bounds.ts:936-938`（优先 `arg.declKey` 查 `constDecls`） | **连带修复（根本解决）**（防御性兜底与 `DeclKey` 对齐；正常源码由 `resolver.ts:381` 转为 `TypeConstArg`） | `E0344-P2` / `p1a_lower_tests` 覆盖 `Gn<K>` / `Gn<a.K>` 正常路径，`bounds.ts:936` 为未改写 `TypeName` 防御分支 |
| **连带修复 ⑦（`StructDecl` 成员常量与歧义裸名）** | `compiler/src/sema/const_eval.ts:519-527,484-546`（补 `StructDecl` 成员 `ConstDecl`、`headKey` 透传、同名歧义置 `null`） | **连带修复（根本解决）**（中立层索引完整性与失败关闭） | `E0344-P2`（`Boxed.N == 4`）、`p1a_lower_tests` `Ref-1d（D412）`（`Boxed.N` + 同名 `K` 无 `declKey` 返回 `null`） |

### 9.3 必做失败关闭防线逐号落点（SOP §5 G4）

| 编号 | 落点（`文件:行号`） | 核对结论 |
| :---: | :--- | :---: |
| **FC-1** | `sema/const_eval.ts:126-142`（`fitConstIntVal`）、`:336-341`（`LiteralExpr`）；`verify/decl_check/ctfe.ts:77-87`（`fitConstInt`） | ✅ |
| **FC-2** | `sema/const_eval.ts:165-181`（`evalConstIntUnary`）、`:342-349`（`UnaryExpr`）；`verify/decl_check/ctfe.ts:249-265` | ✅ |
| **FC-3** | `sema/const_eval.ts:183-237`（`evalConstIntBinary`）、`:350-356`（`BinaryExpr`）；`verify/decl_check/ctfe.ts:290-307` | ✅ |
| **FC-4** | `sema/const_eval.ts:239-241`（`evalConstIntCast`）、`:357-364`（`CastExpr`）；`verify/decl_check/ctfe.ts:362-375` | ✅ |
| **FC-5** | `sema/const_eval.ts:365-375`（`ConstructExpr`） | ✅ |
| **FC-6** | `sema/const_eval.ts:376-399`（`IdentExpr`）、`:484-518`（`topConstsByBare` 歧义置 `null`）、`:579-589`（带 `declKey` 禁回退裸名） | ✅ |
| **FC-7** | `sema/const_eval.ts:145-163`（`evalBuiltinIntConst`）、`:260-269`（`resolveConstHostAlias`）、`:400-432`（`FieldExpr`）、`:594-605`；`backend/js/gen.ts:4397,5319-5323`；`backend/c99/emit_expr.ts:1133,2083`；`verify/decl_check/ctfe.ts:206-210` | ✅ |
| **FC-8** | `sema/const_eval.ts:433-439`（`TypeQueryExpr`）；`sema/type_id.ts:143-173`（`evalConstTypeQuery`）；`backend/c99/context.ts:778-785`；`backend/js/gen.ts:1611-1623` | ✅ |
| **FC-9** | `sema/const_eval.ts:243-246`（`constIntToSafeNumber`）、`:321-334`（`evalDecl` 唯一 `cycleKey` 防环）；`sema/type_id.ts:171-172`（`>= 0` 且安全整数） | ✅ |
| **FC-10** | `resolve/resolver.ts:961-965`（`ImplDecl` 成员 `ConstDecl` 走 `walkType` + `walkExpr`） | ✅ |
| **FC-11** | `compiler/tools/lower_import_guard.ts:66,73,385-387,750-776`（`E43` 双向与反 `sema/type_id.ts` 守卫）；`sema/const_eval.ts` 零模块级可变状态（`E37`）；TS AST 值循环维持 2 处 | ✅ |

### 9.4 提交态实测数字（`feat(compiler)` 提交 `6e41f35d`）

- **G2 先红实测**：实现前新增 `E0344-P2` 跑 `node tools/spec_corpus.ts --only E0344-P2` → `0/1` 红（`多 E0344, E0340`）；`h05e/case.jn` `jenny check` → 1 错红（`E0344_NON_CONST_EXPR`）。
- **主控自检 `node tools/orchestrator.ts verify`（`6e41f35d`，耗时 `297.9s`，已入账）**：
  - `preflight`：PASS（跳过第 2 项三件套闭环留待 `PREFLIGHT`）；
  - `impact_scan` 预测比对：**PASS，0 预测外变化**（仅预测清单内 `docs/tests/2026-12-08_c99_p1a_lower_probes/h05e/case.jn` 由 `E0344` 转为零诊断通过）；
  - `patch_census`（当前树 vs `develop`）：`S=97 F=38 T=6 R=215 W=161(-2) K=53 G=13`（净减 `W: -2`，其余各项 0 增长）；
  - `regress`：**50 / 50**；
  - `regress --catalog`：**一致**。
- **专项实测**：
  - `npm run typecheck`（`tsc -p .`）：0 错误；
  - `node tools/lower_import_guard.ts`：扫描 44 个文件，0 违规（白名单 2 项命中 2 处），规则自检 **39 / 39**；
  - `node tools/state_guard.ts`：src 16 / 16（复位 13、豁免 3），runtime 0 / 0，自检 27 / 27（0 新增全局可变状态）；
  - TS AST 值循环扫描（`compiler/src/`）：**2 处**（既有 `c99/emit_{domains,expr,stmt}` 与 `decl_check/{call_sig,synth}`，0 新增循环）；
  - `node tools/spec_corpus.ts --only E0344`：**7 / 7** 通过（含新增 `E0344-P2`）；
  - `node tests/c99/p1a_lower_tests.ts`：**63 / 63** 通过（`15421ms`，ASan+UBSan+LSan `sanitize=true`）；
  - `h05e/case.jn` 三端实测：`check` 零诊断、`jrt` `main: pass`、C99 返回 `0`；`E0344-P2/case.jn` C99 `good` 返回 `1`。
- **新种子 `fuzz`（导出副本 `/tmp`，批次表 `docs/orchestrator/batches/B-20261209-ref-wave0/fuzz_seeds.json` 领号 `847416010`）**：
  - `node tools/fuzz.ts --n 3000 --seed 847416010 --show 0`：语料种子 2808，变异体 2036（跳过 964），参考执行累计 502,264 步；接受 344（干净 243，未验证 101，**健全性缺陷 `0`（内存）/ `0`（类型）**），拒绝 1692，不可达语句变多变异体 `0`，**审计缺陷 `0`**。
- **撤回变异自证（`/tmp` 导出副本，3 刀全部变红）**：
  - **M1**：破坏 `sema/const_eval.ts#evalConstIntBinary` 的 `<<`（改为 `lv.v << (rv.v + 1n)`）→ `verify` 对 `const N: isize = 1 << 2; val a: [N]i64 = [1, 2, 3, 4]` 报 `E0345_TYPE_MISMATCH`（`[4]` 不能进入 `[8]`）、`jrt` 对 `assert(sizeof<Gn<(1 << 2)>>() == 4)` 报 `✗ main：fail assert 失败`、C99 报 `[jenny_rt FAULT] CONTRACT_VIOLATION: assertion failed` 且 `p1a_lower_tests` 跌至 `61 / 63`（`P1-B` 与 `Ref-1d (D412)` 失败）——三端同步变红；
  - **M2**：在 `resolve/resolver.ts:961` 撤回 `ImplDecl` `ConstDecl` 的 `walkExpr` 分支 → `h05e/case.jn` 恢复报 `E0344_NON_CONST_EXPR`、`spec_corpus --only E0344-P2` 变红（`0/1`，多 `E0344, E0340`）；
  - **M3**：在 `sema/const_eval.ts` 首行插入 `import { checkDeclRules } from "../verify/decl_check.ts"` → `node tools/lower_import_guard.ts` 报错拦截（`src/sema/const_eval.ts:1 -> ../verify/decl_check.ts`）。

### 9.5 没做 / 交接

- **实现提交**：`6e41f35d`（文档收口提交紧随其后，仅改任务日志与交接单完成情况汇总，不漂移代码树）；
- **声称关闭条目**：[`D412`](../../ledger/compiler.md#d412) 与 [`D419`](../../ledger/compiler.md#d419)（台账均已更新为 `→ **已修，待独立验收**`）；
- **修法性质汇总**：根本解决 2 项主干 + 7 项连带同源根本修复；补丁 0 项；临时措施 0 项；补丁指标 `W: -2` 净减；
- **已知未做（按交接单“不做什么”）**：未扩单至浮点/字符/字符串/复合结构体 CTFE；未提前实现 `P-18` 枚举判别值或 `P-39` `InlineBuf` 新语法；未改动 `const X: i8 = -128` 既有操作数下传 `E0344` 口径；`docs_audit` 与完整验收由独立验收线执行。

