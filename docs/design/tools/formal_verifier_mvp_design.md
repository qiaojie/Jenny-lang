# Jenny 形式化验证器（`P-41` Phase 1 MVP）工程架构与详细设计

- **状态（2026-12-15 实施完成）**：Phase 1 MVP 五切片（`FVM-1`～`FVM-4`）全部实施完成（`FVM-1`～`FVM-3b` 已验收，`FVM-4` 实施单 `T-20261215-fvm-4-spec-wf-d479-e51-e52-closeout` 自检通过，待独立验收）；注：§3.2 的 `GoalKind` / `VirType` 枚举由 `fv_hardening v2.1` 组件 1B 扩充（`spec_wf`，内部 `math_int`）。
- **状态**：✅ **已整案拍板定稿（`v2.1`，2026-12-12：完成两轮独立评审与定点复核，用户整案拍板 `MVP-Q1`～`Q10` 并同步修清[附录 C](#附录-c第二轮定点复核claude-acceptance2026-12-12) `MC1`～`MC5`；尚未进入实施切片，现行规范卷与编译器暂不改动）**
- **定位**：承载 [`P-41 v2.1`](../specs/proposal/user_formal_verification_proposal.md) **Phase 1 MVP（无量词核心自动验证）**的形式化验证器（`compiler/src/fv/`，统一简称 `fv/` 或“形式化验证器”，以区别于现有 L0 检查 `compiler/src/verify/` 与编排器 `verify` RPC）工程架构、验证 IR（VIR）规约、视图别名描述符、循环消解、被动化 SSA/VCGen、SMT-LIB2 编码与 Z3 驱动详细设计，作为 `v0.3` 穿插开发线 `FVM-1` / `FVM-2` / `FVM-3a` / `FVM-3b` / `FVM-4` 五切片的直接实施依据。
- **同级工具链设计**：[`formal_pipeline_integration_design.md`](./formal_pipeline_integration_design.md)（编译器元定理 `formal/` 线）、[`compiler_query_and_audit_design.md`](./compiler_query_and_audit_design.md)（`jenny query` 安全/性能审计与无 Span 缓存）、[`agent_orchestrator_design.md`](./agent_orchestrator_design.md)
- **核心规范依据**：[`R01`](../specs/reference/01_declarations_expressions_and_control_flow.md)、[`R02`](../specs/reference/02_type_system.md)、[`R04 §5.3`](../specs/reference/04_errors_and_effects.md#53-uncheck-免检围栏mask-unsafe-与朴素-boundsprover)、[`R05 §2.2`](../specs/reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证)、[`R08`](../specs/reference/08_ownership_and_borrowing.md)、[`R09`](../specs/reference/09_views_and_origin.md)、[`R14`](../specs/reference/14_grammar_reference.md)、[`R15`](../specs/reference/15_diagnostics_registry.md)、[`R16`](../specs/reference/16_attributes_registry.md)

---

## 1. Phase 1 MVP 范围边界与五条架构铁律

### 1.1 为什么先做无量词 Phase 1 MVP（且可安全穿插在 `v0.3`）

1. **高性价比切面**：标准库与业务代码 70%～80% 的高危缺陷集中在**整数算术溢出、除零与 `MIN / -1`、移位越界、切片/数组越界、循环不终止、以及可执行 `requires`/`ensures` 违约**（如 `binary_search` 的 `(lo + hi) / 2` 溢出与 `lo = mid` 死循环）。这类目标无需引入 Phase 2 通用量词：线性下标与区间代数求解迅速（具体耗时归目标值，待实测）；含两变量乘法或变量除数时进入非线性整数算术（一般不可判定，可能返回 `unknown` / 退出码 `2`，同样以 `FVM-2` 真实 Z3 实测为准）。
2. **充分利用 Jenny 内存模型红利**：现行 `R08`/`R09` 静态保证跨形参层面所有 `mut` 形参与 `mut []T` 实参彼此内存不相交（`x14` 实测确认），且结构体/枚举字段禁止存视图（`IsView` 封锁）。因此 `Tier V-Core-MVP` 免除了跨形参与堆指针别名建模及 Rust 式 Prophecy 预言变量；函数内子视图与视图重绑则通过轻量别名描述符 `(root, off, len)` 立即写穿建模（见 §3.3）。
3. **清晰的并发车道边界（闭环 `MM8`）**：
   - `FVM-1`（前端语法/属性/诊断真值源）触及 `R14`/`R15`/`R16`、`rd_parser.ts`、`surface_ast.ts`、`core/ast.ts`，**必须排入 `v0.3` 协同总计划的车道 B 串行队列**（绝不与 `S3-Spin-1`/`P-23b`/`P-06 v2` 并发修改真值源）；
   - `FVM-2` / `FVM-3a` / `FVM-3b` / `FVM-4` 主体位于全新目录 `compiler/src/fv/`，不触碰 `backend/js/`、`backend/c99/`、`runtime/`、`formal/` 与冻结的 `library/std/`（标准库验收集使用 `compiler/tests/fv/` 下的独立副本），可与 `P-39` / `std_factory` 错峰并行；`jenny_cli.ts` 对 `fv/` 采用静态字面量 `import()` 懒加载，由 `E38` 锁死 `jenny check` 零拖慢。

### 1.2 Phase 1 MVP 精确范围（做什么 vs 明确不做）

| 维度 | Phase 1 MVP 纳入范围 | 明确推迟至 Phase 2 / 3（本阶段不做） |
| :--- | :--- | :--- |
| **语言表面语法** | `@verify`（`FnDecl`/`StructDecl`；无参或 `"panic_free"` / `"contracts"` / `"full"`）、`@trusted("理由")`（`FnDecl`/`Stmt`）、循环 `invariant <Expr>`、循环与 `.jn` 递归函数 `decreases <ExprList>`、解析器层循环头/函数头换行吸收（含 `{` 另起一行） | `spec fn`、`forall`/`exists`、`==>`、`ghost`/`proof`/`assume`、`ensures_err`、`@refines`、`@verify` on `TraitDecl`、抽象数学类型 `int`/`Seq`/`Set`/`Map` |
| **可证类型与构造（`Tier V-Core-MVP`）** | 全部定宽与平台整数（`i8`..`i64`/`isize`/`u8`..`u64`/`usize`，对齐 `--target-bits=32\|64` 全量前端重检）、`bool`、`char`（注入 Unicode 标量值域）、`void`、元组、`struct`（`@verify struct` 须全字段私有）、`enum`、`T?`、`[]T`、`mut []T`（含函数内视图别名描述符与默认模式 `mut []T` 写回）、`[N]T`、透明元素泛型 `fn<T>(s: []T)`（不透明元素排序 `Elem_T`）、`if`/`match`/`guard`/短路 `&&`/`\|\|`/`??`/`?.`（不含 `??` 内控制流）/`while`/`for i in lo..hi`/`for i in lo..=hi`/无标签 `break`/`continue`/`return`、封闭 `R17` 内建建模表、模块内与跨模块纯函数/方法调用（私有非递归无契约助手支持有界内联） | `Vec<T>`、`String`/`str`（UTF-8 编码模型）、`heap T`、`SlotBuf`/`InlineBuf`、`arena`/`handle`/`gc`/`raw`、`static`/`@tls static`、带标签 `break :lbl`/`continue :lbl`、`??` 右操作数内 `return`/`break`/`continue`、`f32`/`f64` 浮点、闭包/函数值、`dyn Trait` 动态分发、`T ! E` 异常后置 |
| **验证目标（Goals）** | ① 算术溢出（`+`/`-`/`*`/一元 `-`/`MIN / -1`/`MIN % -1`）与除零、移位界限（`<<` 无值溢出）、切片/数组下标（`INDEX_OUT_OF_BOUNDS`）与切片长度（`BAD_LENGTH`）分账；② 循环 `invariant` 基例与归纳步、`decreases` 非负与严格字典序递减；③ 函数 `requires`（调用点）、`ensures`（返回点）与 `struct invariant`（构造点、`pub fn` 全出口与模块内 `pub` 调用点）；④ `uncheck_bounds` 仅作报告标签（Phase 1 不改 `E0711` 口径） | 全称量词功能规约（如 `is_sorted` / 置换守恒）、离线证明凭证 `.jenny-cache/fv/`（`P41-Q9`）、构建期 `--runtime-checks=all\|unproven\|none`（`P41-Q13`）、`--emit-test` 一键落盘、Lean 4 导出器与 `@refines` 等价证明 |
| **求解器与 CLI** | `jenny verify <target> [--level=...] [--target-bits=32\|64] [--timeout-ms=...] [--tcb-report] [--json]`；SMT-LIB2 发射 + 外部 `z3` 子进程探测（零二进制入库）+ SSA 反向反例解码 | `cvc5` 双求解器切换、交互式 IDE 增量验证协议 |

### 1.3 五条不可突破的架构铁律

1. **健全性优先、失败关闭（Soundness First, Fail-Closed）**：
   - 在 `@verify` 覆盖范围内遇到任何不在 `Tier V-Core-MVP` 的类型、表达式、语句、算符或特性，**绝不静默跳过或假定为真**，必须报错（`FV_UNSUPPORTED_CONSTRUCT`）或要求用户以 `@trusted("理由")` 显式圈定并记入 TCB 报告；
   - Z3 返回 `unknown`、超时或进程异常一律判验证未通过（非零退出码），绝不视作 `unsat`。
2. **零拖慢 `jenny check` 与零运行期开销**：
   - 日常 `jenny check` **严禁**导入 `compiler/src/fv/` 或拉起 Z3 子进程，保持毫秒级纯静态检查；
   - 循环 `invariant`、`decreases` 与 `@verify`/`@trusted` 在进入 `backend/lower/` 与 `backend/js/` 前全部透明擦除，生产字节码/C99 代码零体积、零开销变化。
3. **严格模块依赖方向（`E43`）与零全局状态（`E37`）（闭环 `MC2`）**：
   - 在 [`compiler/tools/lower_import_guard.ts`](../../../compiler/tools/lower_import_guard.ts)（`E43`，现行已含规则 1～8，其中 `C99-0` 已占规则 7～8）新增**第 9 条规则**：`compiler/src/fv/**` 仅允许单向只读导入 `src/core/**`、`src/sema/**`（中立数据与 `check.ts`）、`src/check_file.ts`、`src/frontend/span.ts` 与 Node 内置模块（与 `P-41 v2.1` §4.1 统一，不直接导入 `src/verify/**`）；**严禁** `frontend/`、`sema/`、`verify/`、`backend/`、`runtime/` 以及 **`src/check_file.ts`、`src/jenny.ts`** 反向静态导入 `src/fv/**`（防止与 `check_file.ts` 成环或拖慢常规入口）；`jenny_cli.ts` 仅允许以静态字符串字面量动态 `import()` 懒加载 `src/fv/index.ts`；
   - `compiler/src/fv/**` 内严禁任何跨编译复用的模块级可变全局状态，纳入 `E37`（[`compiler/tools/state_guard.ts`](../../../compiler/tools/state_guard.ts)，登记处 `state_reset.ts`）守卫。
4. **TCB 强制显式记账**：
   - 每个 `@trusted("理由")` 函数/语句、每次调用未标 `@verify` 的外部/同模块函数（按其 `.jni` 契约引入假设）都强制记录在验证报告 `tcb_assumptions[]` 中，默认摘要打印，并可通过 `--tcb-report` 导出完整审计清单。
5. **变异健全性预言机（Mutation Soundness Gate）**：
   - 每类验证目标（溢出、除零、截断除法、移位、下标、`uncheck`、循环基例、归纳步、`continue` 跳步、`break` 逃逸、停机、递归停机、`ensures`、`struct invariant`）都必须配套“注入 1 处缺陷的负例”，强制断言 `jenny verify` 返回精确的 `sat` 反例而绝不误判 `unsat`。

---

## 2. 前端最小扩展与现行管线衔接

### 2.1 语法与 AST 触点（对齐 `P-41` §3.1–§3.2）

1. **词法与解析器换行吸收（`R14 §1.2` / `§1.4`，闭环 `PM1`）**：
   - **0 个新全局保留字**：复用现行保留字 `invariant`；`decreases` 作为上下文关键字，仅在 `while` / `for` 循环头（完整条件/源表达式之后的子句位）与 `.jn` 函数签名契约区生效，普通变量/参数/字段仍可命名为 `decreases`；
   - **走解析器层吸收换行**：比照 [`rd_parser.ts`](../../../compiler/src/frontend/rd_parser.ts) 现行函数头 `skipSemis` 机制，循环条件/迭代源之后先 `skipSemis`，循环契约子句之间 `skipSemis`，末条子句之后、`{` 之前再次 `skipSemis`——天然支持 `{` 另起一行（闭环 `x1` / `B2`），同步补写 `R14 §1.4` 明文及 `R14 §1.4.1` `decreases` 构造表达式抑制。
2. **Surface & Core AST 扩展（`frontend/surface_ast.ts`、`core/ast.ts`、`core/lower.ts`、`frontend/ast_printer.ts`）**：
   - `WhileStmt` 与 `ForStmt` 增加可选只读字段：
     ```ts
     readonly invariants?: readonly Expr[];
     readonly decreases?: readonly Expr[];
     ```
   - `FnDecl` 增加可选只读字段 `readonly decreases?: readonly Expr[];`（仅允许写于 `.jn` 实现侧，不入 `E0114` 蓝图配对比较，写于 `.jni` 报错，闭环 `PM2`）；
   - `ast_printer.ts` 同步支持往返打印（守 `E8` 往返恒等）。
3. **属性与诊断码真值源（`R16` → `attr-sync`、`R15` → `diag-sync`）**：
   - `R16` 登记 `@verify`（Phase 1 仅附着 `FnDecl` / `StructDecl`，`TraitDecl` 留待 Phase 2；允许无参或 `"panic_free" | "contracts" | "full"`；存在 `.jni` 同键声明者按声明属性配对，仅在 `.jn` 的非 `pub` 私有函数允许直接写于 `.jn`）与 `@trusted`（实现属性，附着 `FnDecl` / `Stmt`，必填非空字符串理由，写于 `.jni` 或空串报 `E0112`；语句级 `@trusted` 跳过证明但保留写入集 `havoc` 状态效应，闭环 `PM5`）；
   - `R15 §1` 码族表新增形式化验证专用码族 **`E08xx` / `W08xx`**（登记 `jenny check` 前端静态规约语法/纯度诊断，不占 `E0715+`，合入时顺排、不预占号；*2026-12-15 由 `FVH-Q7 = b` 校准：`jenny verify` 独立求解结论与报告级提示归 `fv/types.ts` 报告层*）。
4. **静态类型与纯度检查（`verify/decl_check/` + `verify/ownership/`）**：
   - 循环 `invariant` 表达式必须在循环体内可见作用域下定型为 `bool`；
   - 循环/函数 `decreases` 列表中每个表达式必须定型为整型（有符号或无符号整数，禁止浮点/布尔/复合体）；
   - **纯度约束**：`invariant` 与 `decreases` 表达式严禁产生写副作用（禁止赋值、复合赋值、调用含 `mut`/`own` 形参或非空 `EffectSummary` 的函数），复用现有 `R05 §2.2` 契约纯度检查路径，确保擦除前后对原程序语义零影响；
   - `ty_coverage.ts` 正常覆盖 `invariants` / `decreases` 子表达式的 `ty` 标注，保证后续 `fv/` 读取的每棵表达式子树均有完备 `Ty`。
5. **前后端零渗透擦除**：
   - `backend/js/gen.ts` 与 `backend/lower/` 完全忽略 `invariants` / `decreases` / `@verify` / `@trusted` 字段，无需在运行期发射任何额外代码（Debug 构建下函数级可执行 `requires` / `ensures` / `struct invariant` 保持现行运行期断言行为不变，符合 `P41-Q8` 方案 A）。

---

## 3. 验证中间表示（VIR）与 `Tier V-Core-MVP` 降级规约

验证器位于 `compiler/src/fv/`，以 `check_file.ts#prepareCheckedCoreProgram` 产出的已类型化、已过 `L0` 所有权与效果检查的 `CoreModuleFile` 集合为唯一输入（若常规 `jenny check` 已有静态错误，直接停止并返回常规诊断，绝不在病态 AST 上跑验证）。

### 3.1 目录与模块分层（DAG 无环）

```text
compiler/src/fv/
├── index.ts           # 公共入口 verifyProgram() 与 CLI 结果汇总
├── types.ts           # 验证选项、GoalId、VerificationReport、TcbEntry JSON Schema
├── vir.ts             # VIR 不可变数据结构定义（VirType / VirExpr / VirStmt / VirFn）
├── vir_lower.ts       # Core AST -> VIR（mut 纯函数化、隐式检查目标展开、Tier 边界拦截）
├── loop_cut.ts        # 循环四步剪切（含 break / continue / early return 与 for 区间去糖）
├── vcgen.ts           # 无环 CFG 被动化 SSA（Boogie 线性 VCGen）与 GoalId 切分
├── smt_emit.ts        # VIR/Passive-SSA -> SMT-LIB2（Int + Array + ADT / BitVec 子图策略）
├── solver_proc.ts     # Z3 二进制探测、增量 push/pop 会话、rlimit 与墙钟超时控制
└── counterexample.ts  # SMT get-model 解析、SSA 反向变量表还原、可读 Jenny 反例渲染
```

依赖严格单向：`types` ← `vir` ← `vir_lower` ← `loop_cut` ← `vcgen` ← `smt_emit` ← `solver_proc` ← `counterexample` ← `index`。

### 3.2 VIR 核心数据结构（`fv/vir.ts`）

```ts
export type IntWidth = 8 | 16 | 32 | 64;

export type RootId = string; // 底层唯一序列根标识（切片形参 / [N]T 局部数组）

export interface VirRootStorage {
  readonly root: RootId;
  readonly elem: VirType;
  readonly lenVar: string;   // SMT Int，恒满足 0 <= lenVar <= ISIZE_MAX
  readonly elemsVar: string; // SMT (Array Int Elem)
}

export interface VirViewDesc {
  readonly root: RootId;     // 指向唯一底层 VirRootStorage（立即写穿，闭环 MB1 / MC3）
  readonly off: VirExpr;     // 相对 root 的起始偏移项（0 <= off <= rootLen）
  readonly len: VirExpr;     // 当前视图长度项（0 <= len && off + len <= rootLen）
}

export type VirType =
  | { readonly kind: "int"; readonly signed: boolean; readonly bits: IntWidth; readonly isPlatform?: boolean }
  | { readonly kind: "bool" }
  | { readonly kind: "char" }
  | { readonly kind: "unit" }
  | { readonly kind: "slice"; readonly elem: VirType; readonly mutable: boolean } // 运行建模为 VirViewDesc = (root, off, len)，读写落 VirRootStorage（闭环 MC3）
  | { readonly kind: "array"; readonly elem: VirType; readonly len: number }
  | { readonly kind: "tuple"; readonly items: readonly VirType[] }
  | { readonly kind: "option"; readonly inner: VirType }         // T?
  | { readonly kind: "struct"; readonly id: string; readonly fields: readonly { name: string; ty: VirType }[] }
  | { readonly kind: "enum"; readonly id: string; readonly variants: readonly { name: string; payload: readonly VirType[] }[] }
  | { readonly kind: "opaque_param"; readonly name: string };    // 透明元素泛型形参 T（仅用于 []T/mut []T 等多态值传递）

export type GoalKind =
  | "arith_overflow"
  | "div_by_zero"
  | "shift_bounds"
  | "index_bounds"
  | "slice_index_bounds"    // INDEX_OUT_OF_BOUNDS（0 <= start && start <= v.len && start + count <= v.len，以及 split_at_mut 的 0 <= mid <= v.len，对齐 R04 §6.5 与 x19，闭环 MC1）
  | "slice_bad_length"      // BAD_LENGTH（count >= 0，仅负长度报 BAD_LENGTH，对齐 R04 §6.5 与 x19，闭环 MC1）
  | "uncheck_bounds"        // Phase 1 仅作报告标签，不改变 E0711 口径
  | "builtin_precond"
  | "callee_requires"
  | "loop_inv_base"
  | "loop_inv_inductive"
  | "decreases_nonneg"
  | "decreases_strict"
  | "fn_ensures"
  | "struct_invariant";

export interface VirGoal {
  readonly id: string;             // 确定性键："<modKey>::<fnName>#G<seq>"
  readonly kind: GoalKind;
  readonly span: SourceSpan;
  readonly label: string;          // 人类可读摘要（如 "加法溢出: lo + hi" / "循环归纳步: 0 <= lo"）
  readonly expr: VirExpr;          // 待证布尔谓词
}
```

> **`char` 值域不变量（闭环 Minor 7）**：`VirType { kind: "char" }` 在入口与每次 `havoc` 时自动注入 Unicode 标量值域约束 `(0 <= c && c <= 0xD7FF) || (0xE000 <= c && c <= 0x10FFFF)`（对齐 `R02 §1.3` 第 9 条）。

### 3.3 `mut` 形参纯函数化与视图别名描述符模型（`fv/vir_lower.ts`，彻底闭环 `MB1` / `MVP-Q6`）

1. **函数签名纯函数化（含默认模式 `mut []T` 形参，`x15` 实测补正）**：
   - 凡属 `ParamMode = mut` 的形参**以及**默认传参模式但类型为 `mut []T` 的可写切片形参（如 `fn reverse<T>(s: mut []T)`，其元素修改对调用方可见，见 `x15`），均纳入纯函数化输出状态集合 `(m_1^out, ..., m_q^out)`；
   - 为每个参与修改的形参生成入前快照 `old$m_k`，供 `ensures` 中的 `old(x)` / `old(s.len())` 引用。
2. **视图别名描述符 `(root, off, len)` 与立即写穿（根本闭环 `MB1` / `x10`）**：
   - 跨形参由 `R08`/`R09` 保证互斥（`x14`），而**函数内**由 `slice` / `slice_mut` / `split_at_mut` / 视图重绑（`var rest: mut []T = s; rest = tail`）形成的子视图与父位置共享底层存储（`x10`）。因 `R08` 在独占子视图存活期禁止读写父位置，**立即写穿到根位置**与“子视图销毁时回写”语义完全等价且更精确；
   - VIR 为每个底层序列存储（切片形参、定长数组局部绑定 `[N]T`）分配唯一 `RootId`，底层状态为 `(rootLen: Int, rootElems: Array Int Elem)`；每个函数内视图绑定表示为三元组别名描述符 `ViewDesc = (root: RootId, off: VirExpr, len: VirExpr)`：
     - **读写立即落根**：`v[i]` 发射 `Goal(index_bounds, 0 <= i && i < v.len)` 后读 `select(rootElems[v.root], v.off + i)`；`v[i] = val` 发射 `index_bounds` 后直接更新 `rootElems[v.root] := store(rootElems[v.root], v.off + i, val)`（长度不变）；`v.swap(i, j)` 发射两条 `index_bounds` 后对 `v.off + i` 与 `v.off + j` 原子交换；
     - **`v.slice(start, count)` / `v.slice_mut(start, count)`（闭环 `MC1` / `x19`）**：分别发射 `Goal(slice_bad_length, 0 <= count)`（对应 `BAD_LENGTH`）与 `Goal(slice_index_bounds, 0 <= start && start <= v.len && start + count <= v.len)`（对应 `INDEX_OUT_OF_BOUNDS`，与 `R04 §6.5` 及 `x19` 实测 `v.slice(3, 2)` 完全一致），产出新描述符 **`(v.root, v.off + start, count)`**（零数组拷贝，写穿自动对父切片可见，彻底堵死 `x10` 除零假通过！）；
     - **`v.split_at_mut(mid)`**：发射 `Goal(slice_index_bounds, 0 <= mid && mid <= v.len)`，直接产出互斥双描述符 **`((v.root, v.off, mid), (v.root, v.off + mid, v.len - mid))`**（偏移与长度完全精确，无需 havoc！）；
     - **视图重绑**：`rest = tail` 直接更新 `rest` 的描述符变量 `(rest.root, rest.off, rest.len) := tail`（支持 `chunks_mut` 中 `while rest.len() > 0` 的 `decreases rest.len()` 证明）；
     - **返回视图的被调方**：按 `R09` / `R17` 的 `retView` 溯源确定根 `root`；偏移未知时引入新符号 `off'` 并约束 `0 <= off' && off' + len' <= rootLen[root]`；
     - **视图作 `mut []T` 实参传入被调方（含默认模式形参）**：调用后对 `rootElems[v.root]` 的 `[v.off, v.off + v.len)` 段做段内替换（或保守地对整根 `rootElems[v.root]` 做保长度 `havoc`，保持 `rootLen[v.root]` 不变），绝不假设元素未被修改；
     - **元组 / `T?` 穿透与失败关闭**：描述符经元组解构（`val (h, t) = ...`）与 `if opt is some((h, t))` 保持追踪；遇到任意无法静态解析唯一 `RootId` 的视图形态（如条件分支合并不同根视图），一律失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`（归 `MVP-Q6`）。
3. **透明元素泛型 `fn<T>(s: []T)` 支持（`MVP-Q4`）**：
   - 在上述别名描述符模型之上，将不透明元素类型形参 `T` 映射为 SMT 未解释类型 `(declare-sort Elem_T 0)`；若函数体内调用 `T` 的 Trait 方法（如 `Eq.eq` / `Clone.clone`），在 Phase 1 按无公理未解释函数处理（健全但不完备；对需要 `T` 自身语义的 `ensures` 不假通过）。

### 3.4 整数语义、封闭 `R17` 内建建模表与字长 `P`（闭环 `MM6` / `MM7` / Minor 5）

| Jenny 表达式 | 必须发射的隐式 `VirGoal`（对齐目标字长 `P ∈ {32, 64}`） | 数学值结果 |
| :--- | :--- | :--- |
| `a + b` / `a - b` / `a * b` | `MIN(T) <= a op_math b && a op_math b <= MAX(T)`（`arith_overflow`） | `a op_math b` |
| `-a`（有符号一元负） | `a != MIN(T)`（`arith_overflow`） | `-a` |
| `a / b` / `a % b` | ① `b != 0`（`div_by_zero`）；② 有符号时 `!(a == MIN(T) && b == -1)`（`arith_overflow`） | **向零截断 `jn_tdiv` / `jn_trem`**（见 §5.2，15,500 点实测 0 偏差） |
| `a << b` / `a >> b` | `0 <= b && b < BITS(T)`（`shift_bounds`）；**`<<` 不设值溢出目标**（移出位丢弃，`x7` 实测）；移位量类型允许与 `a` 不同（`R02 §1.4`），`BitVec` 档按位宽规则零/符号扩展后截齐至 `BITS(T)` | 精确移位结果 |
| `a.as<U>()`（整数显式转型） | **零溢出目标**（`R02` 低位截断、不故障，`x9` 实测） | 按模 $2^{\text{bits}(U)}$ 精确截断结果 |
| 封闭 `R17` 内建建模表（闭环 `MM6`） | 从 [`R17`](../specs/reference/17_builtins_registry.md) 与 `library/builtin/*.jni` 校对生成封闭表：覆盖 `as_slice`/`as_mut_slice`/`[N]T.len`/`slice`/`slice_mut`/`split_at_mut`/`swap` 与 `P-42` 原语逐项公式（如 `checked_div` 除零得 `null`、`overflowing_*` `.p1` 溢出位、`wrapping_*` 模运算、`saturating_*` 夹逼、`rotate_left(n: u32)` 按 `n % BITS`、`widening_mul` 等）；**任何未入表的内建调用一律失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`** | 逐项对齐 `R02 §1.3` / `R17` |

> **目标字长 `P` 的单源实现补正（闭环 `MM7` / `MVP-Q9`）**：经核查，现行 `compiler/src/jenny_cli.ts` 尚未提供 `--target-bits=32|64`（32 位目前仅存在于 `tools/std_test/c99_gate.ts`）。`FVM-2` 须在 `jenny_cli.ts` 统一引入 `--target-bits=32|64` 并在 32 位验证时**以 `targetPtrBytes = 4` 重跑前置类型检查**（因 `R02 §1.5` 规定 `isize` 为透明别名，64 位合法的 `val x: isize = some_i64` 在 32 位下为 `E0345` 静态错，不能只替换数值常量）。标准库模块默认支持双字长各验一次，证明结果按 `P` 分键。

### 3.5 模块化调用摘要、私有助手有界内联与 `struct invariant` 边界（闭环 `MB2` / `MM4` / `MM10`）

1. **三档验证级别与跨档组合铁律（闭环 `MM4` / `P41-Q10`）**：
   - **`"panic_free"`**：全部内建故障目标（算术/除零/移位/下标/切片/内建前置/被调方用户 `requires`）+ **循环 `invariant` 基例与归纳步**（Havoc 依赖 `assume(I)`）；
   - **`"contracts"`**（缺省）：上一档 + `fn_ensures` + `struct_invariant`；
   - **`"full"`**：上一档 + 全部循环与递归函数 `decreases`；
   - **组合铁律**：被 `assume` 的事实必须在同一次验证中已证毕或显式记入 TCB——调用方 `assume(g.ensures)` 仅当 `g` 按 ≥ `"contracts"` 证毕时免记 TCB，否则记 `unverified_ensures`；`"full"` 档下被调方停机未证（含经泛型 Trait 约束方法调用、无法解析具体目标）记 `assumes_termination` 或拒绝；互递归经解析后的调用图 SCC 识别，遇到互递归 `decreases` 失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`。
2. **私有非递归无契约助手函数的有界内联（闭环 `MM10` / `MVP-Q8`）**：
   - 对于同模块私有、非递归且未写 `requires`/`ensures` 的辅助函数（如 `std.slice.ops` 中 `rotate_left` 调用的 `reverse_halves`），默认执行**有界内联**（默认最大内联深度 `4`，并将内联展开记录写入验证报告）；超过深度上限或含递归时，要求显式补写契约或标 `@verify`。
3. **结构体不变式精确假设边界（彻底闭环 `MB2` / `x13` / `x16` / `MVP-Q10`）**：
   - 严格对齐 [`R05 §2.2`](../specs/reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证)（`invariant` 仅在“构造完成时与任何 `pub fn` 调用前后”保证成立）：
     1. **只在 `pub fn` 入口**对每个 `S` 型输入参数自动注入 `assume(S.invariant)`；
     2. **私有方法/私有函数入口绝不自动假设 `S.invariant`**（需要时显式写 `requires`，彻底根治 `x13` 中途打破不变式调用私有 `width()` 产生循环论证的 Soundness 漏洞！）；
     3. **全出口与模块内 `pub` 调用点检验**：在每个构造 `S { ... }` 位点、每个 `pub fn` 出口的**全部 `S` 型输出**（`mut self`、非接收者 `mut s: S`、返回值 `-> S`、`own self -> S`）以及模块内对 `pub fn` 的每个调用点，均发射 `Goal(struct_invariant, ...)`；
     4. **Phase 1 `@verify struct` 要求全部字段私有**：若存在 `pub` 字段（外部可直接写坏不变式，见 `x16`），Phase 1 失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`（Phase 2 放宽后由 `P41-Q13` 检查档位约束入口假设能否用于删检查）。

---

## 4. 循环消解、控制流边界与线性被动化 VCGen

### 4.1 四步循环剪切（`fv/loop_cut.ts`）与控制流健全性防线

传统教材式循环剪切极易在 **`continue`、`break`、早期 `return`** 三处引入 Soundness 漏洞。本设计将其作为一等控制流显式建模：

1. **前置：`for i in lo..hi` / `lo..=hi` 确定性去糖与 `continue` 步进铁律（闭环 `MM1` / `x12`）**：
   - 在 `loop_cut.ts` 入口将闭/半开整型区间循环去糖为等价控制流（端点 `lo_v := lo`、`hi_v := hi` 按 `jrt` 实测语义在循环入口求值一次；`FVM-2` 落地前须用 `jrt` 用例锁定单次求值语义）；
   - 半开 `lo..hi` 自动前置隐含不变式 `lo_v <= i && i <= hi_v`（若 `lo_v <= hi_v`）与自动停机度量 `hi_v - i`；闭区间 `lo..=hi` 采用独立完成标志 `done: bool`（与 `x6` `lo..=MAX` 不溢出语义 100% 一致，不为内部步进发射伪溢出目标）；
   - **`for` 循环的 `continue` 目标铁律（彻底堵死 `x12` 漏洞！）**：`for` 循环内的 `continue` **必须先跳转到步进块**（执行 `i = i + 1` 或更新 `..=` 的 `done` 标志），**然后再进入迭代收尾检验块**（检查 `invariant` 与 `decreases`），绝不跳过步进直接检查未更新的 `i`！
2. **短路求值降为 CFG 分支与控制流不支持项失败关闭（闭环 `MM2` / `MM3` / `MVP-Q7`）**：
   - VCGen 之前将全部短路算符（`&&`、`||`、`??`、`?.`，含 `&&` 左侧 `x is P(v)` 向右侧传递的绑定）显式降为无环 CFG 分支，确保 `while i < s.len() && s[i] != target` 中 `s[i]` 的下标目标自动携带左侧路径条件 `i < s.len()`；
   - **Phase 1 控制流边界（`MVP-Q7`）**：遇到带标签 `break :lbl` / `continue :lbl`（`x8`）或 `??` 右操作数内含 `return`/`break`/`continue`，Phase 1 一律失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`（留待 `FVM-2` 之后再扩展建模）。
3. **精确写入集计算 `Modifies(body)`**：
   - 静态递归遍历循环体，收集所有可能被赋值、复合赋值、字段写、切片写（含底层根 `rootElems[root]`）、`mut` / 默认模式 `mut []T` 调用实参修改的变量集合 $W$，**显式包含全部嵌套内层循环的写入集并集**；
   - 遇到未识别的修改形态立即失败关闭，绝不漏算写入集。
4. **四步剪切与 `continue` / `break` / `return` 精确语义**：
   - **① 基例（Base）**：在循环入口发射 `assert(I_1 && ... && I_m)`（每条独立 `GoalId`，`kind = "loop_inv_base"`）；
   - **② Havoc**：对 $W$ 中所有变量赋予全新符号值，注入 `assume(I_1 && ... && I_m)`（同时重注入所有局部变量的整型范围、Unicode `char` 标量范围与根切片长度非负 `0 <= rootLen <= ISIZE_MAX`）；
   - **③ 条件检验与归纳步（Inductive Step）**：
     - **循环条件 `cond` 目标只检查一次**：在 Havoc + `assume(I)` 之后、按 `cond` 分叉之前，对 `cond` 发射其全部隐式溢出/越界目标（因为基例已证入口满足 `I`，入口状态已是 Havoc 状态的特例，无需入口/末尾重复检查，闭环 `MM3`）；
     - 仅在 `assume(cond)` 分支进入循环体；若存在 `decreases D`（`"full"` 档强制要求）：入口快照 `d0 := D`，发射 `assert(all_ge_0(d0))`（`decreases_nonneg`）；
     - 转换循环体：
       - **遇到 `while` 内 `continue`**：跳转至迭代收尾检验块（发射 `assert(I)` 与 `assert(all_ge_0(D) && lex_lt(D, d0))`），然后 `assume(false)` 终止归纳路径；`for` 内 `continue` 按第 1 条先步进再走收尾检验块；
       - **遇到 `break`**：不检查循环不变式，直接携带当前路径状态跳入**循环合并出口块 `L_exit`**（不额外注入 `assume(!cond)`）；
       - **遇到 `return expr`**：直接检查函数出口 `ensures` 与 `struct invariant`，然后 `assume(false)` 终止该路径；
     - 循环体正常落到末尾：同上，走步进（若为 `for`）→ 收尾检验块 → `assume(false)`；
   - **④ 循环出口（Exit）**：
     - 正常退出边从 Havoc 状态经 `assume(!cond)` 连入 `L_exit`；
     - `L_exit` 汇合正常退出边与循环体内全部 `break` 边后，继续验证循环之后的语句。

### 4.2 无环被动化 SSA、断言后假设与线性规模 VCGen（`fv/vcgen.ts`，闭环 Minor 4）

1. **避免指数爆炸**：循环剪切与短路降级后整个函数变为**有向无环 CFG（DAG）**。按 Barnett-Leino（Boogie）算法转为 Passive SSA：
   - 每个基本块 $B$ 分配可达/正常语义谓词变量 `ok_B: Bool`；
   - 每条语句 `v := e` 变成单次赋值等式 `assume(v_{k+1} == e)`（Zero mutation，纯声明式公式）；
   - CFG 汇合点通过 Phi 等式与前驱路径布尔守卫连接，整个函数的公式体积严格为 $O(|CFG|)$ 线性规模。
2. **“断言 = 检查 + 之后假设”规则与依据（闭环 Minor 4）**：
   - 在单次路径上，某条检查目标 `assert(P)` 发射为独立验证目标 `Goal` 后，在后续语句中允许追加 `assume(P)`；
   - **Soundness 依据**：故障会立即终止当前执行路径（同步基线下故障中止；`C01` 并发下拆除隔离单元，见 `R04 §6.4`），**前提是仅对运行期始终检查的故障目标或同一次验证中已证毕的目标方可在其后假设**，绝不对未证且可能关闭的断言无条件假定成立。
3. **逐目标精准归因（Incremental `push` / `pop`，闭环 `MC5`）**：
   - 将整个函数的声明、类型公理与被动化路径约束一次性装入 Z3 增量栈顶层；
   - 对每个 `VirGoal g`（按源码行号升序）：
     1. `(push 1)`
     2. 断言“到达 `g` 所在块且其前导条件均成立，但 `g.expr` 为假”：`(assert (and reach_g (not <g.expr>)))`
     3. `(check-sat)`：
        - `unsat` → 该目标证毕；
        - `sat` → 立即执行 `(get-model)` 交给 `counterexample.ts` 还原反例，记为该 `GoalId` 的精确失败；
        - `unknown` / 超时 → 记为 `inconclusive`（验证失败）；
     4. `(pop 1)`
   - **关键工程收益**：即使一个函数里有 15 个检查点（溢出、越界、不变式、后置条件），一次运行即可精确报告**具体哪几行、哪一类目标失败**，并且同一函数内所有目标共享公共前导公理，避免重复启动 Z3 进程！

---

## 5. SMT-LIB2 编码、算术语义对齐与 Z3 驱动

### 5.1 逻辑声明与位运算整函数切换策略（`fv/smt_emit.ts`，闭环 `MM5`）

1. **默认主编码：`Int` + `Array` + `declare-datatypes`（SMT-LIB 2.6，不硬写 `QF_AUFLIA`）**：
   - 因使用了 `declare-datatypes` 且表达式可能含两变量乘法 `a * b` 或变量除数 `jn_tdiv(a, b)`（非线性整数算术），SMT 头部统一发射 `(set-logic ALL)`（或省略 `set-logic` 由 Z3 自动选引擎）；线性下标/区间代数求解极快，非线性算术可能出现 `unknown`（归退出码 `2`；具体耗时与 `unknown` 率归**目标值（待实测）**，在 `FVM-2` 验收集明确纳入变量乘除用例实测）；
   - 底层根切片存储与 `struct` / `enum` / `T?` / 元组直接映射为 SMT-LIB2 `declare-datatypes`，`match` 直接编码为 `is-Variant` 判别子与字段访问器。
2. **位运算编码策略（见待裁定项 `MVP-Q2`）**：
   - 当函数不含位运算（`&`/`|`/`^`/`~`/`<<`/`>>`）与位级内建时，采用上述 `Int` 编码；
   - 当函数含位运算时：
     - **方案 A（推荐 MVP 起步）**：按函数粒度自动切为精确 `BitVec` 编码（`BitVec` + `Array` + `declare-datatypes`），整型变量全部按真实位宽（8/16/32/64）编码，溢出检查用零/符号扩展一位判定，零 `Int <-> BitVec` 桥接坑；被调方契约以 AST 形态保留，按调用方所在函数的当前编码按需重新翻译（64 位 `BitVec` 乘除位爆破代价归**目标值（待实测）**）；
     - **方案 B**：函数内局部子图切 `BitVec`、其余保持 `Int`，经 `bv2nat`/`int2bv` 桥接（复杂且易致 Z3 `unknown`）。

### 5.2 有符号向零截断除法/取余的 Soundness 编码（高危坑点显式封堵！）

- **陷阱**：SMT-LIB2 标准中 `(div a b)` 与 `(mod a b)` 采用**欧几里得语义**（余数恒满足 `0 <= mod(a, b) < |b|`，例如 `(div -3 2) == -2`, `(mod -3 2) == 1`）；而 Jenny（对齐 C99 / Rust / `jrt`）的有符号整数 `/` 与 `%` 采用**向零截断语义**（`-3 / 2 == -1`, `-3 % 2 == -1`）！直接把 `/` 翻成 SMT `(div a b)` 会导致**严重 Soundness 错误**！
- **精确无量词编码（`Int` 模式下）**：
  - 定义内联辅助函数（SMT-LIB2 `define-fun`，零量词、100% 线性/常量除数可判定）：
    ```smt2
    (define-fun jn_tdiv ((a Int) (b Int)) Int
      (ite (>= a 0)
           (div a b)
           (ite (= (mod a b) 0)
                (div a b)
                (ite (> b 0) (+ (div a b) 1) (- (div a b) 1)))))
    (define-fun jn_trem ((a Int) (b Int)) Int
      (- a (* (jn_tdiv a b) b)))
    ```
  - 验算：`a = -3, b = 2` → `(div -3 2) = -2`, `(mod -3 2) = 1 != 0`, `b > 0` → `jn_tdiv = -1`, `jn_trem = -3 - (-2) = -1` ✅；`a = -3, b = -2` → `(div -3 -2) = 2`, `(mod -3 -2) = 1 != 0`, `b < 0` → `jn_tdiv = 1`, `jn_trem = -3 - (-2) = -1` ✅；`a = -4, b = 2` → `(mod -4 2) = 0` → `jn_tdiv = -2`, `jn_trem = 0` ✅！
  - 在 `BitVec` 模式下直接映射为 SMT 标准 `bvsdiv` / `bvsrem` / `bvudiv` / `bvurem`（天然向零截断）。

### 5.3 Z3 驱动与反例解码（`fv/solver_proc.ts` + `fv/counterexample.ts`）

1. **零入库二进制自动探测（对齐 `tools/formal_check.ts` 纪律）**：
   - 探测顺序：`--z3-bin <path>` → 环境变量 `JENNY_SMT_BIN` → `<repo>/.jenny-cache/tools/z3(.exe)` → `PATH` 中的 `z3`；
   - 未找到时**失败关闭**（退出码 `2`），打印精确跨平台安装命令，绝不静默跳过。
2. **确定性与防挂死双保险（闭环 Minor 8）**：
   - 探测到 Z3 后先运行 `z3 --version` 校验最低版本要求（如 `>= 4.12.0`）并将版本号写入 `VerificationReport`；
   - 每次会话固定参数：`z3 -in -smt2` + `(set-option :random-seed 0)` + `(set-option :timeout <perGoalMs>)`（默认 `10000` ms）+ `(set-option :rlimit <limit>)`（默认 `5_000_000`；增量栈内 `:rlimit` 精确计量方式待 `FVM-2` 装机实测验证）；
   - Node 侧再加一层墙钟看门狗（`perGoalMs + 2000` ms），防止极端情形下 Z3 子进程不响应软超时；超时立即 `kill()` 并重启干净进程，**且对同一函数剩余目标重发公共前导声明与路径约束**再继续查询。
3. **反例还原（`counterexample.ts`）**：
   - 解析 Z3 返回的 S-expression 模型（纯手写轻量 S-expr 解析器，零第三方依赖），通过 `vcgen.ts` 保存的“SSA 变量名 → 源码变量名 + 所在行/入口标记”映射表，还原出人类与 Coding Agent 一眼看懂的反例（注：诸如 `haystack.len() = 4611686018427387905` 的极大长度数学反例在 Phase 1 仅作文本展示，Phase 2 `--emit-test` 须显式识别并提示“不可直接物化为运行期数组测试”）：
     ```text
     [FV_GOAL_FALSIFIED] search.jn:14:27 — 加法溢出: lo + hi
       反例输入：
         haystack.len() = 4611686018427387905
         target = 0
       失败点状态（第 14 行）：
         lo = 4611686018427387904
         hi = 4611686018427387905
     ```

---

## 6. 与 `uncheck(seq...)`、`jenny verify` CLI 及 `v0.3` 五切片路线衔接

### 6.1 与 `BoundsProver`（`E0711`）的职责边界（闭环 `MB3` / `PB2` / `MVP-Q3`）

现行 [`compiler/src/verify/bounds_prover.ts`](../../../compiler/src/verify/bounds_prover.ts) 由 `sema/check.ts` 调用，对 `uncheck(seq...)` 运行毫秒级朴素区间证明，证不出即报 `E0711_UNPROVEN_BOUNDS_CONTAINMENT`。为避免“验证器证毕但 `jenny build` 永远报 `E0711` 无法构建”的闭环断链（`PB2` / `MB3`），采取清晰的**两阶段解耦路线**：

- **Phase 1 MVP（解耦、零构建断链）**：
  - **不改动** `bounds_prover.ts` 与 `E0711` 现行口径，不引入 `deferUncheckToFv` 悬空开关；
  - `jenny verify` 对常规受检下标（如 `val v = haystack[mid]`）正常证毕 `index_bounds` 并输出证明报告（对围栏内已通过 `BoundsProver` 的访问可附记 `uncheck_bounds` 报告标签）；所有通过 `jenny verify` 的程序在常规 `jenny check` / `jenny run` / `jenny build` 下均可 100% 正常构建运行；
- **Phase 2 V1（离线证明凭证与官方仓库签名闭环，`P41-Q9` + `P41-Q13`）**：
  - 正式定义构建可离线核验的证明凭证，支持**本地 `jenny verify` 凭证**与**官方仓库入库重验（32/64 位）数字签名随包凭证**双轨来源（无签名随包 JSON 失败关闭；键含源码哈希、规范化 VIR、被调方契约哈希、字长 `P`、`FV_VER`、求解器版本、验证档位、`relies_on_entry_requires` 与透传 `@trusted` 清单）；
  - 与 `P41-Q13` `--runtime-checks=all|unproven|none` 联动（域内存安全检查另设独立配置档位，不随 `--runtime-checks=none` 隐式关闭）：凭证缺失/过期/验签失败时回退 `all` / `E0711`；依赖入口 `requires` 的凭证在 `all` 档不放行 `uncheck` 也不删内建检查，在 `unproven` / `none` 档按凭证放行。

### 6.2 `jenny verify` CLI 与机器可读报告

```text
node compiler/src/jenny.ts verify <file-or-dir>
  [--level=panic_free|contracts|full]   # 覆盖 @verify 缺省档位（默认按声明标注）
  [--all]                               # 验证模块内全部可验证顶层函数（不要求逐一标 @verify）
  [--fn <name>]                         # 仅验证指定函数（开发调试快反馈）
  [--target-bits=32|64]                 # FVM-2 统一新增的编译器目标指针位宽（32 位会先以 4B 重跑类型检查；默认 64，std 默认建议双字长各验一次）
  [--timeout-ms=<n>]                    # 单目标 Z3 超时毫秒（默认 10000）
  [--rlimit=<n>]                        # 单目标 Z3 确定性资源步数上限（默认 5000000）
  [--z3-bin=<path>]                     # 显式指定 z3 可执行路径
  [--tcb-report]                        # 打印完整可信基（@trusted、未验证被调方与未证停机假设）审计表
  [--json]                              # stdout 仅输出唯一合法 JSON VerificationReport（含 z3 版本与字长 P）
```

退出码约定：`0` = 全部目标 `verified`；`1` = 存在目标证伪（`falsified`）、常规静态错误或命中 `FV_UNSUPPORTED_CONSTRUCT`；`2` = 求解器缺失、版本过低、超时或返回 `unknown`（环境/未决类失败，与明确反例清晰区分）。

### 6.3 穿插在 `v0.3` 的五切片落地路线（`FVM-1`～`FVM-4`，闭环 `P41-Q12` / `MM8` / `MM9` / `MM10`）

为避开与现行 `R05 §1.1` 字段可见性规则号 `FV-1`～`FV-12` 重名，本路线切片统一编号为 **`FVM-1`、`FVM-2`、`FVM-3a`、`FVM-3b`、`FVM-4`**，并将原 `FV-3` 拆为 `FVM-3a` 与 `FVM-3b` 以控制单批体量（以下行数均为**目标值（待实测）**）：

| 切片 | 目标与交付物 | 车道与前置 | 阶段验收标尺 |
| :--- | :--- | :--- | :--- |
| **`FVM-1`** | **前端语法 + 属性 + 纯度检查 + 擦除 + `E43`/`E37` 守卫**：`R14`/`R15 §1`（新增 `E08xx`/`W08xx` 码族）/`R16` 真值源同步、解析器层循环头 `skipSemis` 吸收换行、`WhileStmt`/`ForStmt`/`FnDecl` 的 `invariant`/`decreases`、`@verify`（`FnDecl`/`StructDecl` + `.jn` 私有函数）/`@trusted`、类型与纯度检查、前后端零开销擦除、`lower_import_guard` 纳入 `src/fv/**`、`jenny_cli.ts` 懒加载骨架 | **排入车道 B 串行队列**（不与 `S3-Spin-1` 等并发改真值源） | `B2`/`B3`/`x1` 转绿；`E1`/`E2`/`E3`/`E8`/`E16`/`E38`/`E43`/`E50` 全绿；`decreases` 作普通变量名零破坏 |
| **`FVM-2`** | **标量与控制流验证核 + 统一 `--target-bits=32\|64`**：`vir` + `vir_lower` + `loop_cut`（含 `for` `continue` 先步进、短路降 CFG、嵌套写入集并集、标签 `break`/`continue` 失败关闭）+ `vcgen`（线性被动化 SSA + 断言后假设）+ `smt_emit`（`set-logic ALL`、`jn_tdiv`/`jn_trem`、`BitVec` 整函数切档）+ `solver_proc` + `counterexample` + `jenny verify` CLI | 主体在 `src/fv/`，可基于 VIR 单测先行起步；**验收环境须装 Z3** | **（闭环 `MC4`，仅用本切片标量/控制流能力）** ① 证毕纯标量饱和/安全算术、循环累加与无切片版二分区间缩放（`lo`/`hi` 标量循环，含 `(lo + hi) / 2` 溢出与 `lo = mid` 死循环标量负例）；② 纳入变量乘除用例并实测记录 `unknown` 率；③ `N3`（`bad_abs`）与标量侧 `S1`、`S2`、`S3`（循环体直接赋值 + 嵌套循环变体）、`S4`、`S5`、`S6`（标量范围）、`S7`（32/64 位双字长溢出差分）、`S8`（`@verify` 内 `raw`/`static` 拒绝）、`S10`（`for` `continue` 步进）100% 产出精确 `sat` 反例或拒绝 |
| **`FVM-3a`** | **聚合体、`T?`、`struct invariant`、调用摘要与私有助手有界内联**：`struct`（全字段私有检验、`pub fn` 入口假设 + 全出口/模块内 `pub` 调用点检验、私有方法绝不假设）/ `enum` / `T?` / 元组 ADT 编码、`char` Unicode 标量值域、三档验证级别跨档组合与 `--tcb-report`、私有非递归无契约助手有界内联、SCC 互递归检测 | 主体在 `src/fv/`，依赖 `FVM-2` | **`S3` 的 `mut` 辅助函数变体**、**`S8` 的 `struct invariant` 守卫**（`x13` 私有方法不循环论证、`x16` `pub` 字段失败关闭）、`S6` 的 `char` 标量域 100% 锁定；跨档调用 `unverified_ensures` / `assumes_termination` 准确进 TCB 账本 |
| **`FVM-3b`** | **视图别名描述符、`Elem_T` 透明泛型与封闭 `R17` 内建建模表**：`(root, off, len)` 立即写穿模型（含默认模式 `mut []T` 写回、`slice`/`slice_mut`/`split_at_mut`/视图重绑/元组穿透）、`Elem_T` 未解释元素排序、从 `R17` 校对的封闭内建建模表与 `P-42` 原语逐项公式 | 主体在 `src/fv/`，依赖 `FVM-3a`；**验收用例放 `compiler/tests/fv/` 副本，不改冻结 `library/std/`** | **里程碑验收（显式函数清单，闭环 `MM10` / `MC4`）**：① 完整切片版受检 `binary_search`（含 `lo + (hi - lo) / 2` 与 `haystack[mid]`）证毕零溢出/零越界/停机，切片版 `N1`/`N2` 必出 `sat` 反例；② `std.slice.ops` 副本清单：`split_at<T>`（`Elem_T` + `slice`）、`reverse<T>`（`Elem_T` + `swap` + `decreases`）、`rotate_left<T>`（有界内联 `reverse_halves` + `split_at_mut` 描述符）、`rotate_right<T>`（先界检查防减法溢出）、`split_first_mut<T>`（返回双描述符 `T?`）；③ `S6`（切片长度非负）、`S9`（`x10` 子视图写穿除零）与 `x19` 切片故障精准归类（`slice_index_bounds` vs `slice_bad_length`）必出精确反例 |
| **`FVM-4`** | **双项常驻门禁（`E51` + `E52`）硬化与 Skill/文档收口**：`regress.ts` 显式拆分 `E51`（纯 Node `fv` 单元 + SMT-LIB2 黄金快照，恒跑）与 `E52`（真实 Z3 变异健全性套件，无 Z3 报显式 `SKIPPED(no z3)` 绝不冒充 PASS，CI/验收线强跑）；刷新 `jenny-coding` Skill 的 `@verify` 用法节 | 依赖 `FVM-3b` | 有 Z3 宿主机 `E51`+`E52` 全绿（覆盖 §7 全部 `S1`–`S10`）；无 Z3 宿主机 `E51` 绿、`E52` 显式 `SKIPPED(no z3)`，`jenny verify` 返回退出码 `2` |

---

## 7. Soundness 风险矩阵与强制变异守卫清单（`S1`–`S10`）

以下 **10 类**是工业界 SMT 验证器最常发生“假通过（Unsound）”的真实坑点，必须全部在 `FVM-2`～`FVM-4` 建成常驻负例回归锁：

| # | 高危 Soundness 陷阱 | 工程封堵措施 | 强制变异负例（必返 `sat` 或失败关闭） |
| :-: | :--- | :--- | :--- |
| **S1** | **有符号 `/`、`%` 误用 SMT 欧几里得 `div`/`mod`** | §5.2 `jn_tdiv` / `jn_trem` 精确向零截断定义（15,500 点核对 0 偏差） | 断言 `(-3) / 2 == -2` 必证伪；断言 `(-3) / 2 == -1` 必证毕 |
| **S2** | **`MIN / -1` 与 `-MIN` 有符号溢出遗漏** | §3.4 显式发射 `!(a == MIN && b == -1)` 与 `a != MIN` | `fn neg(x: i64) -> i64 { return -x }` 无 `requires x > i64.MIN` 必出反例 `x = i64.MIN` |
| **S3** | **`loop_cut` 漏算写入集 `Modifies(body)`（含嵌套循环）** | 递归收集赋值、字段写、切片写、`mut`/`mut []T` 调用实参与嵌套内层写入集 | 循环内经 `mut` 辅助函数或内层循环改变量但外层 `invariant` 假定其不变，必证伪 |
| **S4** | **`while` 中 `continue` 跳过 `invariant` 或 `decreases` 检验** | §4.1 `while` `continue` 强制走迭代收尾检验块 | 条件分支 `if c { continue }` 漏递增循环变量导致死循环，必报 `decreases_strict` 反例 |
| **S5** | **`break` 路径错误继承 `assume(!cond)`** | §4.1 `break` 绕过 `!cond` 直接汇入 `L_exit` | `while i < 10 { if i == 5 { break }; i += 1 }` 后断言 `i >= 10` 必出反例 `i = 5` |
| **S6** | **Havoc 后遗漏类型值域 / `char` 标量域 / 切片长度非负约束** | Havoc 同步重注入整型范围、Unicode `char` 标量域与 `0 <= rootLen <= ISIZE_MAX` | 既不产生假反例，也不遗漏截断与越界 |
| **S7** | **32/64 位 `isize` 硬编码为 64 位或未按 32 位重跑类型检查** | `FVM-2` 引入统一 `--target-bits=32\|64` 并以 `targetPtrBytes = 4` 重跑类型检查 | `val x: isize = 2000000000; x + x` 在 64 位通过、在 `--target-bits=32` 必报溢出反例 |
| **S8** | **未验证被调方、`@trusted` 写入效应或私有方法 `struct invariant` 漏洞** | TCB 强记账；语句级 `@trusted` 保留写入集 `havoc`；私有方法不假设 `invariant`；`@verify struct` 禁 `pub` 字段 | `x13`（私有方法不证成 `result >= 0`）、`x16`（`pub` 字段失败关闭）、`@verify` 内写 `raw`/`static` 必报错（退出码 `1`） |
| **S9** | **经 `slice_mut` 子视图写穿后读父切片（`MB1` / `x10`）** | §3.3 别名描述符 `(root, off, len)` 立即写穿 + 默认模式 `mut []T` 实参写回（`x15`） | `s[1] = 1; { val r = s.slice_mut(1, 1); r[0] = 0 }; 10 / s[1]` 必报 `div_by_zero` `sat` 反例 |
| **S10** | **`for` 循环中 `continue` 跳过步进（`MM1` / `x12`）** | §4.1 `for` `continue` 先跳步进块再进收尾检验块 | `for i in 0..10 invariant i != 5 { if i == 4 { continue } ... }` 必在 `i == 4` 步进至 `5` 处证伪 `invariant` |

---

## 8. 已拍板工程裁定清单（`MVP-Q1`～`MVP-Q10`，2026-12-12 整案拍板）

2026-12-12 用户结合两轮独立评审（[附录 A](#附录-a独立红队评审claude-acceptance2026-12-11) 与 [附录 C](#附录-c第二轮定点复核claude-acceptance2026-12-12)），将本设计 **`MVP-Q1`～`MVP-Q10` 全部按推荐方案 A 整案拍板**（同步拍板的 [`P-41 v2.1`](../specs/proposal/user_formal_verification_proposal.md) `P41-Q1`～`Q13` 见提案 §9），作为 `FVM-1`～`FVM-4` 实施依据：

| 编号 | 裁定议题 | 关联章节 | 拍板决议 |
| :-: | :--- | :---: | :--- |
| **`MVP-Q1`** | **Phase 1 仅落 MVP 语法子集并走解析器吸收换行** | §1.2、§2.1 | ✅ **已拍板（A）**：`FVM-1` 仅落 Phase 1 实际检查的语法，循环头走解析器 `skipSemis` 吸收换行支持 `{` 另起一行。 |
| **`MVP-Q2`** | **含位运算函数的 SMT 编码粒度** | §5.1 | ✅ **已拍板（A）**：含位运算的函数整函数切 `BitVec` 编码，被调方契约按调用方当前编码重译（64 位乘除代价待实测）；其余默认 `Int` 编码。 |
| **`MVP-Q3`** | **`@verify` 函数内 `uncheck(seq...)` 在 Phase 1 的处置（细化 `P41-Q5` / `MB3`）** | §6.1 | ✅ **已拍板（A）**：Phase 1 **完全不改 `uncheck` / `E0711` 口径**，`uncheck_bounds` 仅作报告标签；Phase 2 随 `P41-Q9`（本地+官方仓库签名凭证）与 `P41-Q13` 检查档位闭环。 |
| **`MVP-Q4`** | **Phase 1 纳入透明元素泛型 `fn<T>(s: []T)`（`Elem_T`）** | §3.3 | ✅ **已拍板（A）**：以 `MB1` 视图描述符为前提纳入 `Elem_T`，`T` 的 Trait 方法按无公理未解释函数处理，解锁 `std.slice.ops` 核心函数副本实证。 |
| **`MVP-Q5`** | **诊断码族与 `regress` 双项门禁（`E51` + `E52`，闭环 `PMi1` / `MM9`）** | §2.1、§6.3 | ✅ **已拍板（A）**：全部 FV 诊断统一归入新码族 `E08xx`/`W08xx`（先改 `R15 §1`）；`regress --full` 拆为 `E51`（纯 Node 恒跑）与 `E52`（Z3 实跑变异套件，无 Z3 显式报 `SKIPPED(no z3)` 绝不冒充通过，验收线须装 Z3 强跑）。 *(2026-12-15 由 [`FVH-Q7 = b`](./fv_hardening_and_contract_audit_design.md#4-已拍板工程裁定清单fvh-q1fvh-q82026-12-1415-整案拍板) 用户确认校准：`R15 §2` 的 `E08xx`/`W08xx` 专收 `jenny check` 前端静态规约诊断，`jenny verify` 求解结论与提示归 `fv/types.ts` 报告层。)* |
| **`MVP-Q6`** | **函数内视图别名模型（闭环 `MB1`）** | §3.3 | ✅ **已拍板（A）**：VIR 采用 `VirRootStorage` + `VirViewDesc = (root, off, len)` 别名描述符与立即写穿，完整覆盖 `slice_mut` / `split_at_mut` / 视图重绑 / 默认模式 `mut []T` 写回；无法追踪的形态失败关闭。 |
| **`MVP-Q7`** | **带标签 `break :lbl` / `continue :lbl` 与 `??` 内控制流（闭环 `MM2`）** | §4.1 | ✅ **已拍板（A）**：Phase 1 一律失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`，留待 `FVM-2` 之后再扩展建模。 |
| **`MVP-Q8`** | **私有非递归无契约助手函数的处理策略（闭环 `MM10`）** | §3.5 | ✅ **已拍板（A）**：对同模块私有、非递归且未写契约的助手函数（如 `reverse_halves`）执行有界内联（深度上限 4，记入报告）；超深或递归要求显式契约。 |
| **`MVP-Q9`** | **目标字长 `P` 的编译器单源入口与默认双字长验证（闭环 `MM7`）** | §3.4、§6.2 | ✅ **已拍板（A）**：`FVM-2` 在 `compiler/src/jenny_cli.ts` 新增统一 `--target-bits=32\|64`（32 位以 `targetPtrBytes = 4` 重跑类型检查）；单文件默认 64 位、`library/std` 模块默认双字长（32+64）各验一次并按 `P` 分键。 |
| **`MVP-Q10`** | **`struct invariant` 假设边界与 Phase 1 全私有字段要求（闭环 `MB2`）** | §3.5 | ✅ **已拍板（A）**：仅在 `pub fn` 入口假设 `invariant`、私有方法绝不假设；在构造点、`pub fn` 全 `S` 型出口与模块内 `pub` 调用点检验；Phase 1 `@verify struct` 要求全字段私有（`pub` 字段失败关闭）。 |


---

## 附录 A：独立红队评审（claude-acceptance，2026-12-11）

- **评审方**：`claude-acceptance`（非作者）
- **交接单**：[`T-20261211-p41-and-fv-mvp-review`](../../handoff/T-20261211-p41-and-fv-mvp-review.md)
- **基线**：`develop` @ `f1aef1080`；正文未改动，只追加本附录
- **探针**：[`docs/tests/2026-12-11_p41_fv_mvp_review_probes/`](../../tests/2026-12-11_p41_fv_mvp_review_probes/README.md)，`bash run_probes.sh <仓库根>` 实测 **22/22 符合预期**
- **姊妹附录**：语言表面、`P41-Q1`～`Q8`、B1–B4 复测与构建侧问题（Blocker PB2、Major PM6 运行期检查档位）见 [`P-41` 附录 A](../specs/proposal/user_formal_verification_proposal.md)
- **修订记录**：2026-12-12 按用户意见（内建检查是否执行交给用户在构建选项中配置，见 P-41 PM6 / `P41-Q13`），改写 MB2 问题 3 与建议 4、MB3、MM10 中原引用 P-41 PB1 的结论；严重度计数不变（MB3 因 `uncheck` 无闭环仍为 Blocker）
- **实测与推导**：本机无 z3，凡涉及求解器行为的判断均为**推导**；运行期语义全部用 `jrt` 实测

### A.0 结论

**需修订后再拍板。** Blocker 3 / Major 10 / Minor 9。

- 分层、失败关闭、逐目标 `push`/`pop` 归因、`jn_tdiv` / `jn_trem` 编码、`MIN / -1` 与移位目标，这些都核对成立。
- 三条 Blocker 都是健全性缺口：
  1. 函数内视图别名没有建模；
  2. struct `invariant` 的假设边界与 `R05` 不一致；
  3. `uncheck` 从验证到构建没有闭环（与 P-41 PB2 同源；`requires` 作前提能否用于删检查，归 P-41 PM6 的检查档位）。

### A.1 核对成立的部分

| 核对项 | 方法 | 结果 |
| :-- | :-- | :-- |
| §5.2 `jn_tdiv` / `jn_trem` 四象限、整除 / 非整除、`a == 0` | [`tdiv_semantics_check.ts`](../../tests/2026-12-11_p41_fv_mvp_review_probes/tdiv_semantics_check.ts)：按 SMT-LIB 2.6 `Ints` 定义（`b ≠ 0` 时 `a = b·q + r`，`0 ≤ r < \|b\|`）实现 `div`/`mod`，在 `[-60, 60]²` 加 `i64` / `i8` 边界值上与向零截断逐点比较 | **15,500 点 0 不一致**；同时确认 `(div -3 2) = -2`，与截断 `-1` 不同，§5.2 的陷阱描述正确 |
| `jrt` 有符号 `/` `%` 截断 | [`x3`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x3_trunc_div_rem.jn) | 6/6 截断语义 |
| `MIN / -1`、`MIN % -1`、除零 | [`x4`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x4_min_div_rem_neg1.jn) | 均按 `R02 §1.3` 第 2 条报 `INTEGER_OVERFLOW` / `DIVIDE_BY_ZERO`，与 §3.4 目标一致 |
| 移位 | [`x7`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x7_shift.jn) | 移位量 `64` / `-1` 报 `INTEGER_OVERFLOW`；`1i8 << 7 == -128`（移出位丢弃，不算溢出），与 §3.4 只设 `shift_bounds` 一致 |
| 窄化 `.as<U>()` | [`x9`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x9_narrowing_cast.jn) | 取低位截断、不故障，与 §3.4 一致 |
| 跨形参不相交前提 | [`x14`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x14_overlapping_mut_views_as_args.jn) | 同根重叠子视图 / 两次 `as_mut_slice()` 作两个实参均被 `E0106` 拒绝 |
| `lo..=MAX` 运行期 | [`x6`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x6_inclusive_range_at_max.jn) | `(i64.MAX - 2)..=i64.MAX` 迭代 3 次正常退出，不故障。§4.1 第 1 条“不为内部步进发溢出目标”的方向正确 |

`BitVec` 档的 `bvsdiv` / `bvsrem` 按 SMT-LIB `QF_BV` 定义同为向零截断、余数随被除数符号。这一点是推导，未用 z3 实跑。

### A.2 Blocker

**MB1　函数内视图别名没有建模，§3.3 的切片模型不健全（交接单 §2.1 第 3 条）**

- **§3.3 现文**：
  - `slice` / `slice_mut` 的结果建成“创建时按偏移映射的新切片值”，之后对子视图的写不回写父切片；
  - 只有 `split_at_mut` 在“`head`/`tail` 生命周期结束”时对父切片做保长度 `havoc`；
  - 纯函数化只覆盖 `ParamMode = mut` 的形参。
- **反例 1（实测 [`x10`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x10_slice_mut_write_through.jn)）**：`s[1] = 1`，然后在块内 `r = s.slice_mut(1, 1); r[0] = 0`，最后 `10 / s[1]`。
  - `jrt` 报 `DIVIDE_BY_ZERO`。
  - 按 §3.3 的值拷贝模型，验证器认为 `s[1] == 1`，会把除零证成不可能——**假通过**。
- **反例 2（实测 [`x15`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x15_default_mode_mut_slice_param_writes.jn)）**：默认模式 `s: mut []i64` 形参的写对调用方可见。如果调用方摘要只 havoc `mut` 模式实参，调用后对数组元素的推理就不健全。
- **std 中的真实形态**：
  - `chunks_mut` 的 `var rest: mut []T = s` / `rest = tail`（视图重绑）；
  - `split_first_mut` 返回 `(mut []T, mut []T)?`（返回视图）；
  - `reverse_halves` 把 `split_at_mut` 的两半传给 `reverse`（子视图作 `mut []T` 实参）。
- **“生命周期结束时 havoc”这个触发点不对**：`R08` 在视图存活期间禁止读父位置。`x10` 初版即报 `E0106`“位置 s 正被独占视图 r 借用，借用期禁只读访问”。所以**立即写穿**（写子视图即 `store` 到根的偏移处）与“结束时回写”等价，而且更简单、更精确。
- **建议（根本解决）**：
  1. VIR 中视图 = 别名描述符 `(根位置, 偏移项, 长度项)`，读写一律落到根上：`select/store(elems(root), off + i)`。
  2. `split_at_mut` 产生两个描述符，长度 / 偏移精确，不需要 havoc。
  3. 返回视图的被调方按 `R09` / `R17` 的 `retView` 溯源取根；偏移未知时引入新符号 `off`，并约束 `0 ≤ off ∧ off + len ≤ len(root)`。
  4. 视图作 `mut []T` 实参（含默认模式形参）时，调用后把根上 `[off, off + len)` 段替换为新数组，段外不变。可用 `ite` 加 `lambda` 或数组 `store` 链编码；保守做法是整根 havoc、保长度。
  5. 描述符经元组 / `T?` 解构后仍须追踪；追踪不到的视图形态一律 `FV_UNSUPPORTED_CONSTRUCT`。
  6. §7 补变异负例 S9：经子视图写后读父切片。
- 若 Phase 1 不想做描述符，最低限度是：任何创建可写子视图或视图重绑的函数整体失败关闭，同时 `MVP-Q4` 的 std 验收目标相应收缩。列为新待裁定项 `MVP-Q6`。

**MB2　struct `invariant` 的假设边界与 `R05 §2.2` 不一致，私有方法处会循环论证（交接单 §2.1 第 4 条）**

- **规则依据**：[`R05 §2.2`](../specs/reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证) 只保证 `invariant` 在“构造完成时与任何 `pub fn` 调用前后”成立。
- **问题 1**：§3.5 第 3 条“方法入口对每个 `S` 类型参数自动注入 `assume(S.invariant)`”覆盖了私有方法。
  - 实测 [`x13`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x13_struct_invariant_private_method.jn)：`pub fn shift_probe(mut self)` 先 `self.lo += 5` 暂时打破 `lo <= hi`，再调私有 `width()`，后者返回 `-4`。`jrt` 合法执行，无 `CONTRACT_VIOLATION`。
  - 按 §3.5，验证 `width()` 时会假定 `lo <= hi`，把 `result >= 0` 一类结论证成立——不健全。
- **问题 2**：出口只检查 `pub fn(mut self)`。漏了以 `mut s: S` 作非接收者形参的 `pub fn`、`own self` 返回新 `Self`、返回 `S` 的 `pub fn`。模块内 `pub` 方法在中途被调用时，调用点也没有目标。
- **问题 3**：`pub` 字段可被外部直接写坏 invariant，不经过任何 `pub fn`（实测 [`x16`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x16_pub_field_breaks_invariant.jn)：Debug 在入口报 `CONTRACT_VIOLATION: invariant 不成立`）。Release 可关闭该断言；入口假设推出的结论能否用于删除内建检查，按 P-41 PM6 的检查档位处理（`all` 档不删）。
- **建议**：
  1. 只在 `pub fn` 入口对每个 `S` 型输入假设 invariant。
  2. 在构造点、每个 `pub fn` 出口的每个 `S` 型输出（`mut` 形参 / `mut self` / 返回值 / `own` 返回）、以及模块内对 `pub fn` 的每个调用点发射 `struct_invariant` 目标。
  3. 私有函数不假设，需要时显式写 `requires`。
  4. Phase 1 的 `@verify struct` 要求全部字段私有；否则失败关闭；放宽后由 P-41 PM6 的档位决定入口假设能否用于删检查。
  5. 列为新待裁定项 `MVP-Q10`。

**MB3　`uncheck` 移交没有构建闭环（同 P-41 PB2；`requires` 前提归 P-41 PM6）**

- §6.1 选项 A 把两种做法用“或者”并列：`check` 继续报 `E0711`；或者 `verify` 传 `deferUncheckToFv`。两种都不产生可构建的程序，所以 `FV-3`“`B1` 闭环”不可达成。
- 一旦 Z3 用 `requires` 证 `uncheck_bounds`，Release 关闭用户断言后，未验证调用方违约时越界访问会落到 `get_unchecked`。是否接受这一风险，按 P-41 PM6 由用户经检查档位选择：`all` 档不放行，`unproven` / `none` 档可放行。
- **建议**：Phase 1 的 `uncheck_bounds` 只作报告标签，不改变 `E0711` 口径，`FV-3` 标尺改为“`verify` 证毕受检版二分查找”。证明凭证留给 Phase 2（`P41-Q9`）。
- 交接单问的 `deferUncheckToFv` 接线：`BoundsProver` 由 [`sema/check.ts`](../../../compiler/src/sema/check.ts) 第 386 行无条件调用。加参数只需在检查管线透传一个数据选项，不违反 `E43`。但在 PB2 定案前不建议加。

### A.3 Major

**MM1　`for` 去糖后 `continue` 必须先步进再做迭代收尾检查（§4.1 未写，照教材实现会不健全）**

- §4.1 第 3 条“遇到 `continue` 跳转至迭代收尾检验块”，配合第 1 条“`for` 去糖为 `while`”。如果步进 `i = i + 1` 放在去糖后循环体的末尾，`continue` 就会跳过步进，直接对未步进的状态检查 `I`。
- **反例**：`for i in 0..10 invariant i != 5 { if i == 4 { continue } … }`。
  - 正常路径检查 `I(i + 1)`，`i == 4` 已被排除；`continue` 路径检查 `I(4)`。两条都过，于是验证器“证明”`i` 永不为 5。
  - 实测 [`x12`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x12_continue_in_for_skips_increment.jn)：`i == 5` 这一轮在 `continue` 之后真实发生。
  - 后续 `if i == 5 { 1 / 0 }` 会被证成不可达。
- 自动停机度量 `hi_v - i` 在 `continue` 路径上会误报不递减。这个误报会诱导实现方“跳过 `continue` 路径的 `decreases`”，正是 §7 S4 要堵的洞。
- **建议**：明文规定 `for` 的 `continue` 目标 = 步进块（`..=` 用完成标志）→ 收尾检查块；§7 补 S10 负例。
- 另：`R01` 现行没有“区间端点只求值一次”的明文（grep 未命中）。§4.1 第 1 条的 `lo_v` / `hi_v` 建模前须先补规范或用 `jrt` 实测确认。

**MM2　带标签 `break` / `continue` 与表达式内控制流没有覆盖；嵌套循环写入集须明文（交接单 §2.1 第 2 条）**

- 现行文法有标签：`Label = ":" Ident`、`break :outer` / `continue :outer`（`R14` 附录 A）。实测 [`x8`](../../tests/2026-12-11_p41_fv_mvp_review_probes/x8_labeled_continue.jn) 可运行。
- `??` 的右操作数可以 `return` / `break` / `continue`（`R14 §1.5` 第 12 级），即表达式内部也有提前跳转。
- **建议**：
  - Phase 1 要么建模——`continue :outer` = 退出内层并走外层迭代收尾；`break :outer` = 汇入外层 `L_exit`——要么一律 `FV_UNSUPPORTED_CONSTRUCT`。
  - `Modifies(outer)` 明文包含所有嵌套循环体的写入集（并集），以及经调用 havoc 的实参。
  - 列为新待裁定项 `MVP-Q7`。

**MM3　短路求值与循环条件目标的位置（交接单 §2.1 第 2 条）**

- 两份文档都没提 `&&` / `||` / `??` / `?.` 的短路。`while i < s.len() && s[i] != target` 的下标目标必须以左操作数为真为路径条件，否则误报。
- `is` 绑定还会沿 `&&` 向右传递。
- **建议**：VCGen 之前把短路算符降为 CFG 分支。
- 交接单问“入口与循环体末尾两处的检查顺序”：只需在 Havoc + `assume(I)` 之后、按 `cond` 分叉之前**检查一次**条件的隐式目标。因为基例已证入口状态满足 `I`，入口状态是 Havoc 状态的一个实例。§4.1 第 3 条须写明这一点。

**MM4　档位语义、跨档组合与停机假设（与 P-41 PM3 同源）**

- 建议的档位表：
  - `panic_free` = 全部故障目标（算术 / 除零 / 移位 / 下标 / 切片 / `uncheck` / 内建前置 / 被调方用户 `requires`——Debug 下违约本身是故障）+ 循环不变式基例与归纳步（Havoc 依赖它）；
  - `contracts` = 上一档 + `fn_ensures` + `struct_invariant`；
  - `full` = 上一档 + `decreases`。
- 组合规则：
  - 调用方 `assume(g.ensures)` 只在 `g` 本次按 ≥ `contracts` 证毕时成立，否则记 TCB `unverified_ensures`；
  - `full` 档下，被调方停机性未证（含经泛型约束方法调用、无法解析目标）一律记 TCB `assumes_termination` 或拒绝。
- 互递归检测须基于解析后的调用图 SCC。经 trait 约束方法的间接递归在定义处不可见，必须落入上一条记账，不能静默算作“非递归”。

**MM5　“`QF_AUFLIA` 可判定 / 毫秒级”的说法不成立，须改为待实测**

- 两个变量相乘（`a * b` 及其溢出目标）、变量除数的 `/` `%`（`jn_tdiv` 内部的 `(div a b)`）都是非线性整数算术，一般不可判定，会出现 `unknown`（退出码 `2`）。
- `declare-datatypes` 也不在 `QF_AUFLIA` 内。
- **建议**：
  - `set-logic` 用 `ALL` 或不声明；
  - §1.1 第 1 条与 §4.2 的“毫秒级 / 100% 可判定”改为“目标值（待实测）”；
  - `FV-2` 验收集明确包含变量乘除用例，并记录 `unknown` 率。
  - `BitVec` 档下 64 位乘除的位爆破代价同样待实测。

**MM6　内建方法建模表须封闭并源自真值源**

- §3.3 / §3.4 只列了 `len` / `is_empty` / `slice` / `slice_mut` / `split_at_mut` / `swap` 和 `P-42` 的概括描述。
- 实际 MVP 程序会用到 `as_slice` / `as_mut_slice`、`[N]T.len`、`char` 方法、`encode_utf8`（带 `requires`，违约报 `INDEX_OUT_OF_BOUNDS`）、`rotate_left(n: u32)`（`n % BITS`）、`widening_mul` 等。
- **建议**：
  - 建模表从 [`R17`](../specs/reference/17_builtins_registry.md) / `library/builtin/*.jni` 生成或校对，未入表的内建调用一律 `FV_UNSUPPORTED_CONSTRUCT`；
  - `P-42` 原语逐个按 `R02 §1.3` 第 4 条落公式（如 `checked_div` 除零得 `null`、`overflowing_*` 的 `.p1` 定义）。

**MM7　`--target-bits=32|64` 在编译器里不存在**

- 实测 grep：`compiler/src/jenny.ts` / `jenny_cli.ts` 没有该选项。32 位目前只存在于 `tools/std_test/c99_gate.ts` 的 `--c99-bits32`。
- §3.4“共享编译器唯一 `--target-bits`”不成立。
- `R02 §1.5` 规定 `isize` 是透明别名：64 位下合法的 `val x: isize = some_i64`，在 32 位下是 `E0345`。所以 32 位验证必须先按 32 位重跑类型检查，不能只换常量范围。
- **建议**：
  - 先定义 `P` 的来源（新 CLI 选项及其与 `jrt` / C99 的关系）；
  - 证明结果与缓存 / 凭证按 `P` 分键；
  - `std` 同时面向 32/64 位，默认双字长各验一次。
  - 列为新待裁定项 `MVP-Q9`。

**MM8　“与 `v0.3` 并发线几乎零文件冲突”不成立**

- `FV-1` 改 `R14` / `R15` / `R16` 与 `*-sync` 生成物、`rd_parser.ts`、`surface_ast.ts`、`core/ast.ts`。
- [`v0.3` 协同实施总计划](../../plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)“车道 B：语法 / 诊断 / 属性真值源”明定**严禁双单同时修改**，队列为 `FFI-1 → S3-Spin-1 → S3-Spin-3 / P-18 v3 → P-23b → P-06 v2 → S3-Spin-4 → P-16 v2 → P-29b`。`FV-1` 必须排进这条队列。
- `FV-3` 若在 `library/std/slice/*.jn` 上加 `invariant`、`.jni` 上加 `@verify`，就与批次 S0 人工冻结 `.jni` 及 `std-bugfix-2` 撞车。
- **建议**：
  - `FV-3` 的 std 验收用 `compiler/tests/fv/` 下的副本；
  - `FV-2`～`FV-4` 主体在 `compiler/src/fv/`，可并行，但 `FV-3` 碰 `bounds_prover.ts` / `sema/check.ts` 时须错峰；
  - `jenny_cli.ts` 对 `fv/` 用静态字符串 `import()` 懒加载（`E43` 现有规则允许），满足“`check` 不导入 `fv/`”，并用 `E38` 锁耗时。
  - 另：P-41 §4.1 写 `fv/` 依赖 `verify/`，而本文 §1.3 第 3 条的拟增规则不允许直接导入 `verify/`，两文须统一。

**MM9　`regress` 门禁不能“装了 z3 才追加”**

- `MVP-Q5` A 让 `regress --full` 的覆盖面随宿主变化，“全绿”在不同机器上含义不同；未执行的套件不能算通过。现行 `regress` 共 50 项（`E1`～`E50`）。
- **建议**：
  - 拆成两项：`E51`（纯 Node 单测与 SMT-LIB2 快照，恒跑）与 `E52`（z3 实跑变异套件）。
  - 无 z3 时 `E52` 报显式 `SKIPPED(no z3)` 状态，不计入通过。
  - 独立验收必须在装有 z3 的环境实跑 `E52`。

**MM10　`std.slice.ops` 验收目标在 MVP 能力下多半达不到；私有助手函数缺策略（交接单 §2.1 第 3 条）**

- 模块化摘要下，`rotate_left → reverse_halves → split_at_mut` 中的私有 `reverse_halves` 没有契约，单独验证必报 `split_at_mut` 越界目标失败。
- `chunks_mut` 调用函数值 `f(head)`，而函数值不在 MVP 子集内，整函数失败关闭；只能对该语句标 `@trusted`，并按 P-41 PM5 havoc `head` 所指根段。
- `chunks_mut` 中 `if chunk_size <= 0 { s.slice(0, -1) }` 的分支：在 `requires chunk_size > 0` 下 `reach_g` 为假，`slice_bounds` 目标被空真证毕，交接单问的这一点**成立**。但这一结论依赖 `requires`：按 P-41 PM6，只有 `unproven` / `none` 档才可据此删除该处内建故障，`all` 档保留。
- 循环 `while rest.len() > 0` 的停机度量 `rest.len()` 依赖 `n >= 1`，也依赖 MB1 的视图描述符。
- **建议**：
  - 明定私有、非递归、无契约助手函数的处理：有界内联，或强制写契约。列为新待裁定项 `MVP-Q8`。
  - `FV-3` 标尺改为显式列出的函数清单，并标注每个函数依赖哪项能力。

### A.4 Minor

1. **切片编号冲突**：`FV-1`～`FV-4` 与 `R05 §1.1` 字段可见性规则号 `FV-1`～`FV-12` 重名，编译器 `verify/decl_check/*.ts` 也在用。建议改名（P-41 `P41-Q12`）。
2. **命名歧义**：`jenny verify` / 本文“验证器”与现有 `compiler/src/verify/`（L0 检查）及编排器 `verify` RPC 同名。文中应统一称 `fv/` 或“形式化验证器”。
3. **E37 守卫指向**：§1.3 第 3 条写“`E37`（`state_reset.ts`）守卫”。`E37` 的工具是 `tools/state_guard.ts`，`state_reset.ts` 是登记处。
4. **断言后假设**：§4.2 应明写“断言 = 检查 + 之后假设”及其依据。依据是故障终止当前执行：同步基线下可恢复故障按致命处置；`C01` 下拆除隔离单元（`R04 §6.4`）。且只有运行期始终检查的故障目标或同次已证目标才可在其后假设。
5. **移位目标细节**：须写明 `<<` 不设值溢出目标（移出位丢弃，见 `x7`），移位量类型可与被移位值不同（`R02 §1.4`“移位量除外”），`BitVec` 档需要位宽扩展规则。
6. **切片故障分类**：`slice` 的故障分两类——`start` 越界报 `INDEX_OUT_OF_BOUNDS`，`len < 0` 或溢出报 `BAD_LENGTH`（`R04 §6.5`）。`GoalKind` 应拆开，诊断才能与运行期对齐。
7. **`char` 值域**：`char` 的 havoc 须注入 Unicode 标量值域（`0..=0xD7FF ∪ 0xE000..=0x10FFFF`，`R02 §1.3` 第 9 条）。
8. **求解器会话细节**：`:rlimit` 在增量会话中的计量方式、看门狗 `kill` 后公共前导须重发，都待实测（本机无 z3）。§5.3 反例 `haystack.len() = 4611686018427387905` 这类模型无法落成 `jenny_test`，Phase 2 `--emit-test` 须处理不可实现模型。
9. **附着位置与 `static`**：`@verify` 附着 `TraitDecl` 的语义不在 Phase 1，建议 Phase 1 只登记 `FnDecl` / `StructDecl`（`R16 §3` 第 2 条允许以后放宽）。访问任何 `static`（含 `@tls static`）按不支持处理。

### A.5 待裁定项逐项意见

| 编号 | 意见 | 说明 |
| :-: | :-- | :-- |
| `MVP-Q1` | 同意 A | 并按 P-41 PM1 走解析器吸收换行 |
| `MVP-Q2` | 同意 A，附条件 | 被调方契约按调用方所在函数的编码重新翻译（契约是 AST，可在任一编码下发射）；`BitVec` 代价待实测 |
| `MVP-Q3` | **推荐另案** | Phase 1 不移交 `uncheck`，`E0711` 口径不变，`uncheck_bounds` 只报告；Phase 2 走 `P41-Q9` 证明凭证（MB3）。B 不取 |
| `MVP-Q4` | 同意 A，附条件 | 以 MB1 视图描述符为前提；`T` 的 trait 方法（`clone` / `eq`）按无公理未解释函数处理（健全但不完备） |
| `MVP-Q5` | **推荐修改后的 A** | 诊断全进新码族 `E08xx`（P-41 PMi1）；门禁按 MM9 拆 `E51` / `E52` 并显式报 SKIPPED |

补列：

| 编号 | 议题 | 建议 |
| :-: | :-- | :-- |
| `MVP-Q6` | 视图别名模型（MB1） | 推荐描述符方案；备选是 Phase 1 对可写子视图与视图重绑整体失败关闭 |
| `MVP-Q7` | 带标签 `break` / `continue` 与 `??` 内控制流（MM2） | Phase 1 推荐失败关闭，`FV-2` 后再建模 |
| `MVP-Q8` | 私有无契约助手：有界内联还是强制契约（MM10） | 推荐有界内联（非递归、深度上限），并记入报告 |
| `MVP-Q9` | 字长 `P` 的来源与默认双字长验证（MM7） | 先定 CLI 与 `jrt` / C99 一致性，再定默认 |
| `MVP-Q10` | struct `invariant` 假设边界与非私有字段（MB2） | 按 MB2 建议 |

### A.6 切片拆分意见

- **体量**：MB1 / MM1～MM3 会让 `FV-2`、`FV-3` 增量明显，现估 `FV-2` 2,000～2,600 行、`FV-3` 1,500～2,000 行偏乐观（目标值，待实测）。
- **拆分**：建议把 `FV-3` 拆成 `FV-3a`（聚合体 / `T?` / struct invariant / 调用摘要）与 `FV-3b`（切片视图描述符 / `Elem_T` / 内建建模表）。
- **排期**：`FV-1` 排入车道 B 队列；`FV-2` 可先用 VIR 单测起步，不必等 `FV-1` 合入；`FV-4` 的 z3 实跑环境须在 `FV-2` 验收前就绪。

---

## 附录 B：`v2` 修订对账表（agy-design，2026-12-12）

> **依据**：[附录 A（`claude-acceptance` 独立红队评审报告，含 2026-12-12 `MB2/MB3/MM10` 同步修订）](#附录-a独立红队评审claude-acceptance2026-12-11)（Blocker 3 / Major 10 / Minor 9 + 新增 `MVP-Q6`～`Q10`）。附录 A 原文一字未改。

| 评审编号 | 级别 | 原问题摘要 | `v2` 修订落点 |
| :-: | :-: | :--- | :--- |
| **`MB1`** | Blocker | 函数内子视图写穿（`x10`）与默认模式 `mut []T` 写回（`x15`）未建模致不健全 | §3.3、§7 `S9`、§8 `MVP-Q6`：升级为 `(root, off, len)` 视图别名描述符 + 立即写穿模型，覆盖 `slice`/`slice_mut`/`split_at_mut`/视图重绑/元组穿透与默认模式 `mut []T` 实参写回；无法追踪者失败关闭 |
| **`MB2`** | Blocker | `struct invariant` 私有方法循环论证（`x13`）、漏非接收者出口与 `pub` 字段可写坏（`x16`） | §3.5 #3、§7 `S8`、§8 `MVP-Q10`：仅 `pub fn` 入口假设，私有方法绝不假设；构造点 + `pub fn` 全 `S` 型出口 + 模块内 `pub` 调用点检验；Phase 1 `@verify struct` 强制全字段私有 |
| **`MB3`** | Blocker | `uncheck` 移交无构建闭环，`FV-3` 标尺不可达成 | §6.1、§6.3、§8 `MVP-Q3`：Phase 1 解耦不改 `uncheck`/`E0711`，删去 `deferUncheckToFv` 矛盾；Phase 2 走 `P41-Q9` 凭证 + `P41-Q13` 检查档位 |
| **`MM1`** | Major | `for` 去糖后 `continue` 跳过步进致假通过（`x12`） | §4.1 #1、§7 `S10`：明定 `for` `continue` 目标 = 步进块 → 收尾检验块，补 `S10` 负例与 `jrt` 端点单次求值锁定 |
| **`MM2`** | Major | 带标签 `break`/`continue`（`x8`）与 `??` 内控制流未覆盖；嵌套写入集未明文 | §4.1 #2/#3、§7 `S3`、§8 `MVP-Q7`：Phase 1 失败关闭带标签跳转与 `??` 内控制流；`Modifies(outer)` 明文包含嵌套循环写入集并集 |
| **`MM3`** | Major | 短路算符未降级；循环条件目标位置不明 | §4.1 #2/#4：VCGen 前将 `&&`/`||`/`??`/`?.`（含 `is` 绑定传递）降为 CFG 分支；明定循环条件目标仅在 Havoc + `assume(I)` 后检查一次 |
| **`MM4`** | Major | 三档语义、跨档组合与互递归/间接递归边界缺失 | §3.5 #1：补齐 `panic_free`/`contracts`/`full` 档位表、跨档 TCB 组合规则、SCC 互递归检测与 Trait 约束间接递归 TCB 记账 |
| **`MM5`** | Major | `QF_AUFLIA` 不可声明 `datatypes`/非线性乘除，“毫秒级/可判定”过满 | §1.1 #1、§5.1：`set-logic ALL`（或省略）；耗时、非线性 `unknown` 率与 `BitVec` 64 位乘除代价改为“目标值（待实测）”，纳入 `FVM-2` 实测 |
| **`MM6`** | Major | 内建建模表开放不全 | §3.4：明定封闭内建建模表从 `R17` / `library/builtin/*.jni` 校对生成（逐项覆盖 `P-42` 与切片/数组方法），未入表者失败关闭 |
| **`MM7`** | Major | `--target-bits=32\|64` 尚未在 `jenny_cli.ts` 存在；32 位须重跑类型检查 | §3.4、§6.2、§8 `MVP-Q9`：如实注明 `FVM-2` 统一新增 `--target-bits`，32 位以 `targetPtrBytes = 4` 重跑类型检查，`std` 默认建议双字长各验一次 |
| **`MM8`** | Major | `FV-1` 触及车道 B 真值源、`FV-3` 碰冻结 `std`、`fv/` 依赖边界与 P-41 不一致 | §1.1 #3、§1.3 #3、§6.3：`FVM-1` 排入车道 B 队列；`FVM-3b` 用 `compiler/tests/fv/` 副本验收；统一 `fv/` 仅读 `core`/`sema`/`check_file.ts`；`jenny_cli.ts` 静态字面量懒加载 |
| **`MM9`** | Major | `regress` 隐式按 Z3 切换覆盖面不严谨 | §6.3 `FVM-4`、§8 `MVP-Q5`：拆为 `E51`（纯 Node 恒跑）+ `E52`（Z3 实跑，无 Z3 显式 `SKIPPED(no z3)`，验收线必装 Z3 强跑） |
| **`MM10`** | Major | 私有无契约助手缺策略、`std.slice.ops` 验收目标过泛 | §3.5 #2、§6.3 `FVM-3b`、§8 `MVP-Q8`：引入非递归私有无契约助手有界内联（深度 4）；`FVM-3b` 标尺改为显式函数清单与能力依赖表 |
| **Minor 1–9** | Minor | 切片重名、术语歧义、`E37` 工具名、断言后假设、移位规则、切片两类故障、`char` 标量域、Z3 细节、`TraitDecl`/`static` 边界 | 全数闭环：切片改 `FVM-1`/`2`/`3a`/`3b`/`4`、统一称 `fv/`、改 `state_guard.ts`、§4.2 补断言后假设、§3.4 补移位规则、§3.2 拆 `slice_index_bounds`/`slice_bad_length` 与 `char` 标量域、§5.3 补版本/重发/反例注记、§1.2/§2.1 锁 `FnDecl`/`StructDecl` 并拒 `static` |

---

## 附录 C：第二轮定点复核（claude-acceptance，2026-12-12）

- **复核对象**：评审分支 `0fafa4492`（`agy-design` 的 `v2` 修订），只读核对本文正文与附录 B；附录 A 与 `1be9dfc83` 逐字一致（脚本比对）。
- **实测基线**：探针目录 [`2026-12-11_p41_fv_mvp_review_probes/`](../../tests/2026-12-11_p41_fv_mvp_review_probes/README.md) 新增 `x18`、`x19` 后，在 `develop` @ `0422c8b2d` 与 `f1aef1080` 上均为 **24/24 PASS**。本机仍无 z3，求解器相关判断为推导。

### C.1 结论

**附录 A 的 3 个 Blocker 与 10 个 Major 全部闭环，可以提交用户对 `MVP-Q1`～`Q10` 拍板。** 剩余 4 条 Minor 与 1 条笔误（C.3）。其中 MC1（切片故障归类）与 MC4（切片标尺越级）应在 `FVM-2` 开工前改掉，其余可在定稿时一并修。

### C.2 逐项核对

| 编号 | 核对结果 | 核对依据 |
| :-: | :-: | :--- |
| `MB1` | ✅ 闭环（残留见 MC3） | §3.3 描述符 `(root, off, len)` 立即写穿：覆盖 `slice` / `slice_mut` / `split_at_mut` / 重绑 / 返回视图 / 作实参写回；无法确定唯一根时失败关闭。推导上可封住 `x10`、`x15`；`x18` 补证跨形参的 `mut` 与只读形参也互斥 |
| `MB2` | ✅ 闭环 | §3.5 #3：仅 `pub fn` 入口假设，私有方法不假设；构造点、`pub fn` 全部 `S` 型出口、模块内 `pub` 调用点检验；Phase 1 要求全字段私有。与 `R05 §2.2` 一致，`x13` / `x16` 两条路径均已堵上 |
| `MB3` | ✅ 闭环 | §6.1 两阶段解耦，去掉 `deferUncheckToFv` |
| `MM1`～`MM3` | ✅ 闭环 | `for` 中 `continue` 先步进再进收尾检验块（`S10`）；带标签跳转与 `??` 内控制流失败关闭；短路求值降为 CFG；循环条件目标在 `havoc + assume(I)` 后只查一次（推导健全） |
| `MM4`～`MM7` | ✅ 闭环 | 三档组合与 SCC；`set-logic ALL`、耗时与 `unknown` 率改为“目标值（待实测）”；内建建模表封闭；`--target-bits` 如实写成 `FVM-2` 新增（现行仅 `tools/std_test/c99_gate.ts` 有 `targetPtrBytes`，核对属实） |
| `MM8` | ✅ 闭环（残留见 MC2） | 车道 B 排队、`compiler/tests/fv/` 副本、依赖边界与 P-41 统一 |
| `MM9`、`MM10` | ✅ 闭环 | `E51` / `E52` 拆分（`regression_catalog.md` 现最大号为 `E50`，两号目前空闲）；`FVM-3b` 函数清单与 `library/std/slice/ops.jn` 现有的 `split_at` / `split_first_mut` / `reverse` / `reverse_halves` / `rotate_left` / `rotate_right` 一一对应 |
| Minor 1～9 | ✅ 闭环（Minor 6 改错，见 MC1） | 切片改名 `FVM-*`、`state_guard.ts`、断言后假设的前提、移位、`char` 值域、Z3 细节等均已落实 |

### C.3 残留问题（Minor 4 + 笔误 1）

- **MC1　切片故障归类写错（`FVM-2` 前须改）**：§3.2 `GoalKind` 注释与 §3.3 把 `start + count > len` 归入 `slice_bad_length`（`BAD_LENGTH`）。`R04 §6.5` 写明 `[]T.slice` 的 `start` 与 `start + len` 越界报 `INDEX_OUT_OF_BOUNDS`；`x19` 实测：`v.slice(3, 2)`（长度 4）报 `INDEX_OUT_OF_BOUNDS: Slice.slice 区间 [3, 5)`，只有 `len` 为负才报 `BAD_LENGTH`。附录 A Minor 6 只写了“`len < 0` 或溢出报 `BAD_LENGTH`”，`v2` 修订时多归了一项。应改为：`slice_index_bounds` = `0 <= start && start <= v.len && start + count <= v.len`，`slice_bad_length` = `count >= 0`。不影响健全性（目标的合取不变），但影响反例标签与运行期对齐。
- **MC2　`E43` 规则编号与覆盖面**：§1.3 #3 写“新增第 7 条规则”，但 `regression_catalog.md` `E43` 行记录 `C99-0` 已加入规则 7、8（`lower_import_guard.ts` 文件头注释仍只列 6 条，属过时注释），新规则应为第 9 条。另外，禁止反向导入的名单只列了 `frontend/`、`sema/`、`verify/`、`backend/`、`runtime/`；`check_file.ts` 与 `jenny.ts` 不在这些目录，规则应明确它们同样不得静态导入 `src/fv/**`（`check_file.ts` 已被 `fv/` 导入，反向导入还会成环）。
- **MC3　VIR 数据结构没跟上 `MB1`**：§3.2 `VirType` 的 `slice` 注释仍是独立的 `(len, elems)` 存储，`vir.ts` 片段中没有 `RootId` / `ViewDesc`。描述符模型目前只写在 §3.3 正文里。建议在 §3.2 补上类型定义，避免实施方照旧模型写 `vir.ts`。
- **MC4　`FVM-2` 标尺用到后续切片的能力（`FVM-2` 前须改）**：`FVM-2` 验收含 `N1` / `N2`（二分查找需要切片形参的长度与下标），还含 `S3` 的 `mut` 辅助函数变体与 `S8`（`struct invariant`）；而调用摘要与 `struct` 在 `FVM-3a`，切片描述符在 `FVM-3b`。二选一：把这些用例移到对应切片的标尺；或在 `FVM-2` 范围中明确纳入“单根只读切片形参的长度与下标”和最小调用摘要。
- **MC5（笔误）**：§4.2 有两个“2.”编号。

### C.4 对待裁定项的影响

无。`MVP-Q1`～`Q10` 的推荐方案均可按现文拍板；MC1～MC5 由起草方在定稿时修订即可，不需要再安排一轮复核。

---

## 附录 D：整案拍板与 `MC1`～`MC5` 定稿修订记录（agy-design，2026-12-12）

- **用户拍板结论（2026-12-12）**：`MVP-Q1`～`MVP-Q10` 全部按推荐 **A** 整案拍板（`P41-Q9` 与 `P41-Q13` 补充细化同步反映于 §6.1）。
- **附录 C 残留 Minor 与笔误闭环（5/5）**：
  - `MC1`：§3.2 `GoalKind` 与 §3.3 修正 `v.slice`/`v.slice_mut` 故障归类——`slice_bad_length` 仅检 `count >= 0`（`BAD_LENGTH`），`slice_index_bounds` 检 `0 <= start && start <= v.len && start + count <= v.len`（`INDEX_OUT_OF_BOUNDS`，与 `R04 §6.5` 及 `x19` 完全对齐）；
  - `MC2`：§1.3 #3 修正 `E43` 规则编号为**第 9 条**（`C99-0` 已占 7～8），并在禁反向导入清单补齐 `src/check_file.ts` 与 `src/jenny.ts`；
  - `MC3`：§3.2 `vir.ts` 补齐 `RootId`、`VirRootStorage`、`VirViewDesc` 类型定义并更新 `VirType.slice` 注释；
  - `MC4`：§6.3 将 `FVM-2` / `FVM-3a` / `FVM-3b` 阶段验收标尺按各切片实际能力严格拆清（`FVM-2` 仅验纯标量/控制流与标量版二分循环，`FVM-3a` 补 `mut` 辅助函数 `S3` 与 `struct invariant` `S8`，`FVM-3b` 验切片版 `binary_search`、`N1`/`N2`、`S9` 与 `x19`）；
  - `MC5`：§4.2 重复编号 `2.` 修正为 `3.`。
