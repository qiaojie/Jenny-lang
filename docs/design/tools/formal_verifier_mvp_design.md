# Jenny 形式化验证器（`P-41` Phase 1 MVP）工程架构与详细设计

- **状态**：📋 **`v1` 设计草案（2026-12-11），与 [`P-41 v1`](../specs/proposal/user_formal_verification_proposal.md) 联合提交独立评审与用户拍板**（按 `AGENTS.md` §3 铁律 3，拍板前不修改现行规范卷、文法真值源、编译器与语料）
- **定位**：承载 [`P-41`（用户级渐进形式化验证提案）](../specs/proposal/user_formal_verification_proposal.md) **Phase 1 MVP（无量词核心自动验证）**的编译器级工程架构、验证 IR（VIR）规约、循环消解、被动化 SSA/VCGen、SMT-LIB2 编码与 Z3 驱动详细设计，并作为 `v0.3` 穿插开发线 `FV-1`～`FV-4` 四切片的直接实施依据。
- **同级工具链设计**：[`formal_pipeline_integration_design.md`](./formal_pipeline_integration_design.md)（编译器元定理 `formal/` 线）、[`compiler_query_and_audit_design.md`](./compiler_query_and_audit_design.md)（`jenny query` 安全/性能审计与无 Span 缓存）、[`agent_orchestrator_design.md`](./agent_orchestrator_design.md)
- **核心规范依据**：[`R01`](../specs/reference/01_declarations_expressions_and_control_flow.md)、[`R02`](../specs/reference/02_type_system.md)、[`R04 §5.3`](../specs/reference/04_errors_and_effects.md#53-uncheck-免检围栏mask-unsafe-与朴素-boundsprover)、[`R05 §2.2`](../specs/reference/05_modules_blueprints_and_stdlib_surface.md#22-契约语法jenny_decl-内与两阶段验证)、[`R08`](../specs/reference/08_ownership_and_borrowing.md)、[`R09`](../specs/reference/09_views_and_origin.md)、[`R14`](../specs/reference/14_grammar_reference.md)、[`R15`](../specs/reference/15_diagnostics_registry.md)、[`R16`](../specs/reference/16_attributes_registry.md)

---

## 1. Phase 1 MVP 范围边界与五条架构铁律

### 1.1 为什么先做无量词 Phase 1 MVP（且可安全穿插在 `v0.3`）

1. **高性价比切面**：标准库与业务代码 70%～80% 的高危缺陷集中在**整数算术溢出、除零与 `MIN / -1`、移位越界、切片/数组越界、循环不终止、以及可执行 `requires`/`ensures` 违约**（如 `binary_search` 的 `(lo + hi) / 2` 溢出与 `lo = mid` 死循环）。这些目标属于**无量词可判定 SMT 理论（`QF_AUFLIA` / `QF_ABV`）**，Z3 求解速度极快且高度确定，避开了 Phase 2 通用量词的 Trigger 不稳定深水区。
2. **充分利用 Jenny 内存模型红利**：现行 `R08`/`R09` 静态保证所有 `mut` 形参与 `mut []T` 切片彼此内存不相交，且结构体/枚举字段禁止存视图（`IsView` 封锁）。因此 `Tier V-Core` 纯同步函数无需分离逻辑堆模型或 Rust 式 Prophecy 预言变量，可直接纯函数化为 `(in_state) -> (out_state, outcome)`。
3. **与 `v0.3` 现有开发线几乎零文件冲突**：核心验证引擎位于全新独立目录 `compiler/src/fv/`，不改动 `backend/js/`、`backend/c99/`、`runtime/` 与 `formal/`；可安全穿插在 `v0.3` 中与 `std_factory`、`P-30`、`P-39` 错峰并行。

### 1.2 Phase 1 MVP 精确范围（做什么 vs 明确不做）

| 维度 | Phase 1 MVP 纳入范围 | 明确推迟至 Phase 2 / 3（本阶段不做） |
| :--- | :--- | :--- |
| **语言表面语法** | `@verify`（无参或 `"panic_free"` / `"contracts"` / `"full"`）、`@trusted("理由")`、循环 `invariant <Expr>`、循环与递归函数 `decreases <ExprList>`、ASI 续行补充 `invariant`/`decreases` | `spec fn`、`forall`/`exists`、`==>`、`ghost`/`proof`/`assume`、`ensures_err`、`@refines`、抽象数学类型 `int`/`Seq`/`Set`/`Map` |
| **可证类型与构造（`Tier V-Core-MVP`）** | 全部定宽与平台整数（`i8`..`i64`/`isize`/`u8`..`u64`/`usize`，对齐 `--target-bits=32\|64`）、`bool`、`char`、`void`、元组、`struct`（含 `invariant`）、`enum`、`T?`、`[]T`、`mut []T`、`[N]T`、透明元素泛型 `fn<T>(s: []T)`（不透明元素排序 `Elem_T`）、`if`/`match`/`guard`/`while`/`for i in lo..hi`/`for i in lo..=hi`/`break`/`continue`/`return`、`uncheck(seq...)`、模块内与跨模块纯函数/方法调用 | `Vec<T>`、`String`/`str`（UTF-8 编码模型）、`heap T`、`SlotBuf`/`InlineBuf`、`arena`/`handle`/`gc`/`raw`、`f32`/`f64` IEEE 精确浮点、闭包/函数值、`dyn Trait` 动态分发、`T ! E` 异常后置 |
| **验证目标（Goals）** | ① 算术溢出（`+`/`-`/`*`/一元 `-`/`MIN / -1`/`MIN % -1`）与除零、移位越界、窄化 `as<U>` 越界；② 切片/数组下标与内建切片操作（`slice`/`slice_mut`/`split_at_mut`/`swap`）与 `uncheck` 围栏界内证明；③ 循环 `invariant` 基例与归纳步、`decreases` 非负与严格字典序递减；④ 函数 `requires`（调用点）、`ensures`（返回点）与 `struct invariant`（构造与 `pub mut` 方法出口） | 全称量词功能规约（如 `is_sorted` / 置换守恒）、函数级磁盘证明缓存 `.jenny-cache/fv/`、`--emit-test` 一键落盘、Lean 4 导出器与 `@refines` 等价证明 |
| **求解器与 CLI** | `jenny verify <target> [--level=...] [--target-bits=32\|64] [--timeout-ms=...] [--tcb-report] [--json]`；SMT-LIB2 发射 + 外部 `z3` 子进程探测（零二进制入库）+ SSA 反向反例解码 | `cvc5` 双求解器切换、交互式 IDE 增量验证协议 |

### 1.3 五条不可突破的架构铁律

1. **健全性优先、失败关闭（Soundness First, Fail-Closed）**：
   - 在 `@verify` 覆盖范围内遇到任何不在 `Tier V-Core-MVP` 的类型、表达式、语句、算符或特性，**绝不静默跳过或假定为真**，必须报错（`FV_UNSUPPORTED_CONSTRUCT`）或要求用户以 `@trusted("理由")` 显式圈定并记入 TCB 报告；
   - Z3 返回 `unknown`、超时或进程异常一律判验证未通过（非零退出码），绝不视作 `unsat`。
2. **零拖慢 `jenny check` 与零运行期开销**：
   - 日常 `jenny check` **严禁**导入 `compiler/src/fv/` 或拉起 Z3 子进程，保持毫秒级纯静态检查；
   - 循环 `invariant`、`decreases` 与 `@verify`/`@trusted` 在进入 `backend/lower/` 与 `backend/js/` 前全部透明擦除，生产字节码/C99 代码零体积、零开销变化。
3. **严格模块依赖方向（`E43`）与零全局状态（`E37`）**：
   - 拟在 [`compiler/tools/lower_import_guard.ts`](../../../compiler/tools/lower_import_guard.ts)（`E43`）新增第 7 条规则：`compiler/src/fv/**` 仅允许单向只读导入 `src/core/**`、`src/sema/**`（中立数据与 `check.ts`）、`src/check_file.ts`、`src/frontend/span.ts` 与 Node 内置模块；**严禁** `frontend/`、`sema/`、`verify/`、`backend/`、`runtime/` 反向导入 `src/fv/**`；
   - `compiler/src/fv/**` 内严禁任何跨编译复用的模块级可变全局状态，纳入 `E37`（`state_reset.ts`）守卫。
4. **TCB 强制显式记账**：
   - 每个 `@trusted("理由")` 函数/语句、每次调用未标 `@verify` 的外部/同模块函数（按其 `.jni` 契约引入假设）都强制记录在验证报告 `tcb_assumptions[]` 中，默认摘要打印，并可通过 `--tcb-report` 导出完整审计清单。
5. **变异健全性预言机（Mutation Soundness Gate）**：
   - 每类验证目标（溢出、除零、截断除法、移位、下标、`uncheck`、循环基例、归纳步、`continue` 跳步、`break` 逃逸、停机、递归停机、`ensures`、`struct invariant`）都必须配套“注入 1 处缺陷的负例”，强制断言 `jenny verify` 返回精确的 `sat` 反例而绝不误判 `unsat`。

---

## 2. 前端最小扩展与现行管线衔接

### 2.1 语法与 AST 触点（对齐 `P-41` §3.1–§3.2）

1. **词法与 ASI（`R14 §1.2` / `§1.4`）**：
   - **0 个新全局保留字**：复用现行保留字 `invariant`；`decreases` 作为上下文关键字，仅在 `while` / `for` 循环头（条件/源表达式之后、`{` 之前）与函数签名的契约区（`requires` / `ensures` 之后、`{` 之前）生效，普通变量/参数/字段仍可命名为 `decreases`；
   - `R14 §1.4` 换行续行触发首词集补充 `invariant`、`decreases`（解决 `P-41` 基线探针 B2 的 `E0105` 断句问题）。
2. **Surface & Core AST 扩展（`frontend/surface_ast.ts`、`core/ast.ts`、`core/lower.ts`、`frontend/ast_printer.ts`）**：
   - `WhileStmt` 与 `ForStmt` 增加可选只读字段：
     ```ts
     readonly invariants?: readonly Expr[];
     readonly decreases?: readonly Expr[];
     ```
   - `FnDecl` 增加可选只读字段：
     ```ts
     readonly decreases?: readonly Expr[];
     ```
   - `ast_printer.ts` 同步支持往返打印（守 `E8` 往返恒等）。
3. **属性真值源（`R16` → `attr-sync`）**：
   - 登记 `@verify`（声明属性，附着于 `FnDecl` / `StructDecl` / `TraitDecl`；允许无参或单字符串字面量 `"panic_free" | "contracts" | "full"`，非法档位报 `E0112`；`.jni` 声明后 `.jn` 可省略继承，若 `.jn` 重复写须与 `.jni` 一致否则报配对错误）；
   - 登记 `@trusted`（实现属性，附着于 `FnDecl` / `Stmt`，强制 1 个非空字符串字面量理由，写于 `.jni` 或空串报 `E0112`）。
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

export type VirType =
  | { readonly kind: "int"; readonly signed: boolean; readonly bits: IntWidth; readonly isPlatform?: boolean }
  | { readonly kind: "bool" }
  | { readonly kind: "char" }
  | { readonly kind: "unit" }
  | { readonly kind: "slice"; readonly elem: VirType }           // (len: Int, elems: Array Int Elem)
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
  | "cast_overflow"
  | "index_bounds"
  | "slice_bounds"
  | "uncheck_bounds"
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

### 3.3 `mut` 形参纯函数化与切片数学模型（`fv/vir_lower.ts`）

1. **函数签名纯函数化**：
   - 输入形参列表：`params = [r_1, ..., r_p, m_1, ..., m_q]`，同时为每个 `mut` 形参生成入前只读影子变量 `old$m_k`（在函数入口由 `old$m_k := m_k` 绑定），支持 `ensures` 中的 `old(...)` 表达（Phase 1 支持 `R05 §2.2` 标量/长度投影 `old(x)` / `old(s.len())`）；
   - 函数体内对局部 `var` 或 `mut` 形参的每次赋值、字段写入（`s.f = v`）或切片元素写入（`s[i] = v`），在 VIR 中统一降为**纯值更新**：
     - 结构体字段写：`s := StructUpdate(s, "f", v)`；
     - 切片元素写：`s := SliceUpdate(s, i, v)`（先发射 `Goal(index_bounds, 0 <= i && i < len(s))`，再产生新切片 `(len(s), store(elems(s), i, v))`）；
     - `s.swap(i, j)`：先发射两条 `index_bounds` 目标（`0 <= i < len(s)`、`0 <= j < len(s)`），再顺序两次 `SliceUpdate` 交换元素值，长度不变。
2. **内建切片只读/可变操作精确公理（直接赋能 `std.slice` 验证）**：
   - `s.len()` → `SliceLen(s)`（隐含类型不变量 `0 <= SliceLen(s) <= ISIZE_MAX`）；
   - `s.is_empty()` → `SliceLen(s) == 0`；
   - `s.slice(start, count)` / `s.slice_mut(start, count)`：
     - 发射 `Goal(slice_bounds, 0 <= start && 0 <= count && start + count <= len(s))`（注意在无限精度数学整数上检查 `start + count <= len(s)`，避免自身加法溢出掩盖越界）；
     - 结果切片 `r` 满足 `len(r) == count` 且（在需要点查时）保留偏移映射 `SliceView(s, start, count)`（`elems(r)[k] = elems(s)[start + k]`，用纯 lambda/定义宏避免无控量词！）；
   - `s.split_at_mut(mid)`：
     - 发射 `Goal(slice_bounds, 0 <= mid && mid <= len(s))`；
     - 返回互斥二元组 `(head, tail)`：`len(head) == mid`、`len(tail) == len(s) - mid`；
     - 当 `head`/`tail` 生命周期结束且原始 `s` 后续仍被读时（由 `R08`/`R09` 借用规则静态限定唯一归并点），若 Phase 1 MVP 仅证 `panic_free` 或不依赖回写元素内容，直接对 `s` 做保长度 `havoc`（保持 `len(s') == len(s)`），确保 100% Sound！
3. **透明元素泛型 `fn<T>(s: []T)` 支持**：
   - 对只依赖切片长度、下标与交换（不依赖 `T` 具体数值算术）的泛型函数（如 `std.slice.ops.split_at<T>`、`reverse<T>`、`rotate_left<T>`），将类型形参 `T` 直接映射为 SMT 未解释类型 `(declare-sort Elem_T 0)`！
   - 无需任何实例化即可一次验证对**所有合法类型 `T`** 成立，天然覆盖 `UniqueMove` 泛型函数。

### 3.4 整数语义与隐式安全目标展开（关键 Soundness 细节！）

| Jenny 表达式 | 必须发射的隐式 `VirGoal`（受 `--level` 与目标字长 `--target-bits=32\|64` 控制） | 数学值结果 |
| :--- | :--- | :--- |
| `a + b` / `a - b` / `a * b` | `MIN(T) <= a op_math b && a op_math b <= MAX(T)` | `a op_math b`（精确整数结果） |
| `-a`（有符号一元负） | `a != MIN(T)` | `-a` |
| `a / b`（整数除法） | ① `b != 0`（`div_by_zero`）；② 有符号时 `!(a == MIN(T) && b == -1)`（`arith_overflow`） | **向零截断除法 `trunc_div(a, b)`**（见 §5.2，严禁直接用 SMT 欧几里得 `div`！） |
| `a % b`（整数取余） | 同 `a / b` | **向零截断取余 `trunc_rem(a, b)`**（满足 `a == trunc_div(a, b) * b + trunc_rem(a, b)`） |
| `a << b` / `a >> b` | `0 <= b && b < BITS(T)`（`shift_bounds`） | BitVec 精确移位 |
| `a.as<U>()`（整数显式转型） | 若值域不完全包含于 `[MIN(U), MAX(U)]`：按 Jenny `R02` 截断语义处理（不报溢出故障，而按模 $2^{\text{bits}(U)}$ 精确建模；仅对文档/档位要求的非丢精度转型按需扩展） | 精确目标位宽值 |
| `a.wrapping_add(b)` / `saturating_add(b)` / `checked_add(b)` 等 `P-42` 内建 | **零溢出目标**（这些原语按规范永不 panic！）；精确建模为模运算 / 夹逼 / `Option` 分支，直接支持 `std.math` 与安全算术代码验证 | 精确数学模型 |
| `s[i]` / `arr[i]` | `0 <= i && i < len(s)`（`index_bounds`；在 `uncheck(s)` 围栏内标记为 `uncheck_bounds`） | `select(elems(s), i)` |

> **关键对齐**：`isize` 与 `usize` 的 `[MIN, MAX]` 严格读取编译器唯一目标位宽参数 `--target-bits=32|64`（32 位：`[-2^31, 2^31-1]` / `[0, 2^32-1]`；64 位：`[-2^63, 2^63-1]` / `[0, 2^64-1]`），保证 32 位下的潜在溢出（如 `100000 * 100000`）在 `--target-bits=32` 验证中必然暴露反例！

### 3.5 模块化调用摘要与 `struct invariant`

1. **函数调用 `g(a_1, ..., a_k)`**：
   - 绝不内联展开 `g` 的函数体（保持验证复杂度线性于单函数规模）；
   - 步骤：① 发射 `Goal(callee_requires, g.requires[params := args])`；② 若 `g` 含 `mut` 实参，对其做 `havoc`（生成新符号变量）；③ 为返回值分配新符号变量 `ret`；④ 注入 `assume(g.ensures[params := args, old := pre_args, result := ret])`；
   - **TCB 记账**：若 `g` 未标 `@verify`（或标了 `@trusted`），向当前函数的 `tcb_assumptions` 追加一条 `{ kind: "unverified_callee" | "trusted_callee", target: g.key, span }`。
2. **直接递归与停机证明（`"full"` 档或显式写有 `decreases`）**：
   - 函数入口快照 `d_entry := fn.decreases` 并检查 `Goal(decreases_nonneg, all_ge_0(d_entry))`；
   - 每次递归自调用前，计算 `d_call := fn.decreases[params := args]` 并检查 `Goal(decreases_strict, lex_lt(d_call, d_entry) && all_ge_0(d_call))`（Phase 1 暂不支持互递归停机证明，遇到互递归 `decreases` 失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`）。
3. **结构体不变式（`@verify struct S`）**：
   - 任意构造 `S { ... }` 时发射 `Goal(struct_invariant, S.invariant[self := ctor_val])`；
   - 方法入口对每个 `S` 类型参数自动注入 `assume(S.invariant[self := param])`；`pub fn(mut self)` 返回出口发射 `Goal(struct_invariant, S.invariant[self := self_out])`。

---

## 4. 循环消解、控制流边界与线性被动化 VCGen

### 4.1 四步循环剪切（`fv/loop_cut.ts`）与控制流健全性防线

传统教材式循环剪切极易在 **`continue`、`break`、早期 `return`** 三处引入 Soundness 漏洞。本设计将其作为一等控制流显式建模：

1. **前置：`for i in lo..hi` / `lo..=hi` 确定性去糖**：
   - 在 `loop_cut.ts` 入口将闭/半开整型区间循环去糖为等价 `while`：
     - 先求值一次 `lo_v := lo`、`hi_v := hi`；
     - 半开 `lo..hi` 自动前置隐含不变式 `lo_v <= i && i <= hi_v`（若 `lo_v <= hi_v`）与自动停机度量 `hi_v - i`（用户额外手写的 `invariant` 与之合取）；
     - 闭区间 `lo..=hi` 同样处理边界（小心 `hi == MAX(T)` 时 `i + 1` 溢出边界，以独立布尔标志或无界数学计数建模防伪溢出！）。
2. **精确写入集计算 `Modifies(body)`**：
   - 静态遍历循环体，收集所有可能被赋值、复合赋值、字段写、切片写、`mut` 调用传参修改的局部变量与 `mut` 形参集合 $W$；
   - 若循环体内存在未识别的修改形态，**失败关闭**拒绝，绝不漏掉写入变量（漏写变量会导致 `havoc` 遗漏、直接破坏 Soundness！）。
3. **四步剪切与 `continue` / `break` / `return` 精确语义**：
   - **① 基例（Base）**：在循环入口发射 `assert(I_1 && ... && I_m)`（每条独立 `GoalId`，`kind = "loop_inv_base"`）；
   - **② Havoc**：对 $W$ 中所有变量赋予全新符号值，注入 `assume(I_1 && ... && I_m)`（同时重注入所有局部变量的整型范围不变量 `MIN(T) <= v <= MAX(T)` 与切片长度非负 `0 <= len(s) <= ISIZE_MAX`！）；
   - **③ 归纳步（Inductive Step）**：
     - 仅在 `assume(cond)` 分支进入循环体（需先对 `cond` 本身发射隐式溢出/越界目标！）；
     - 若存在 `decreases D`（`"full"` 档强制要求）：入口快照 `d0 := D`，发射 `assert(all_ge_0(d0))`（`decreases_nonneg`）；
     - 转换循环体：
       - **遇到 `continue`**：跳转至**迭代收尾检验块**——发射 `assert(I)`（`loop_inv_inductive`）与 `assert(all_ge_0(D) && lex_lt(D, d0))`（`decreases_strict`），然后 `assume(false)` 终止该归纳路径（**绝不跳过 `decreases` 检查！**）；
       - **遇到 `break`**：不检查循环不变式（循环已退出），直接携带当前路径状态跳入**循环合并出口块 `L_exit`**（不额外注入 `assume(!cond)`，因为 `break` 时 `cond` 仍可能为真！）；
       - **遇到 `return expr`**：直接检查函数出口 `ensures` 与 `struct invariant`，然后 `assume(false)` 终止该路径；
     - 循环体正常落到末尾：同 `continue`，发射 `assert(I)` 与 `assert(all_ge_0(D) && lex_lt(D, d0))`，随后 `assume(false)` 终止归纳分支；
   - **④ 循环出口（Exit）**：
     - 正常退出边从 Havoc 状态经 `assume(!cond)` 连入 `L_exit`；
     - `L_exit` 汇合“正常退出边（满足 `I && !cond`）”与“循环体内所有 `break` 边（各自满足 `break` 点的具体路径条件）”，再继续验证循环之后的语句！

### 4.2 无环被动化 SSA 与线性规模 VCGen（`fv/vcgen.ts`）

1. **避免指数爆炸**：循环剪切后整个函数变为**有向无环 CFG（DAG）**。按 Barnett-Leino（Boogie）算法转为 Passive SSA：
   - 每个基本块 $B$ 分配可达/正常语义谓词变量 `ok_B: Bool`；
   - 每条语句 `v := e` 变成单次赋值等式 `assume(v_{k+1} == e)`（Zero mutation，纯声明式公式）；
   - CFG 汇合点通过 Phi 等式与前驱路径布尔守卫连接，整个函数的公式体积严格为 $O(|CFG|)$ 线性规模，彻底杜绝连续 20 个 `if/else` 导致的 $2^{20}$ 指数爆炸。
2. **逐目标精准归因（Incremental `push` / `pop`）**：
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

### 5.1 逻辑分层与位运算子图策略（`fv/smt_emit.ts`）

1. **默认主理论：`QF_AUFLIA` + `declare-datatypes`（SMT-LIB 2.6）**：
   - 整数统一编码为 SMT `Int` 并伴随显式范围约束 `[MIN(T), MAX(T)]`（下标代数、长度加减、二分中点 `lo + (hi - lo) / 2` 毫秒级求解）；
   - 切片 `[]T` / `mut []T` 编码为代数记录 `(declare-datatypes ((Slice_T 0)) (((mk_Slice_T (len Int) (elems (Array Int Elem_T))))))`，入口与每次 `havoc` 自动注入 `(<= 0 (len s))` 与 `(<= (len s) ISIZE_MAX)`；
   - `struct` / `enum` / `T?` / 元组直接映射为 SMT-LIB2 `declare-datatypes`，`match` 直接编码为 `is-Variant` 判别子与字段访问器。
2. **位运算编码策略（见待裁定项 `MVP-Q2`）**：
   - 当函数不含位运算（`&`/`|`/`^`/`~`/`<<`/`>>`）与位级内建（`leading_zeros`/`rotate_*` 等）时，纯 `Int` 编码速度最快；
   - 当函数含位运算时，有两种可选方案供联合评审裁定：
     - **方案 A（推荐 MVP 起步）**：按函数粒度自动切为精确 `BitVec` 理论（`QF_ABV` + `declare-datatypes`），整型变量全部按真实位宽（8/16/32/64）编码，溢出检查用零扩展/符号扩展一位判定，零 `Int <-> BitVec` 混合转换坑；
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
2. **确定性与防挂死双保险**：
   - 每次会话固定参数：`z3 -in -smt2` + `(set-option :random-seed 0)` + `(set-option :timeout <perGoalMs>)`（默认 `10000` ms）+ `(set-option :rlimit <limit>)`（默认 `5_000_000`，确保跨不同 CPU 机器可复现）；
   - Node 侧再加一层墙钟看门狗（`perGoalMs + 2000` ms），防止极端情形下 Z3 子进程不响应软超时，超时立即 `kill()` 并重启干净进程继续后续函数。
3. **反例还原（`counterexample.ts`）**：
   - 解析 Z3 返回的 S-expression 模型（纯手写轻量 S-expr 解析器，零第三方依赖），通过 `vcgen.ts` 保存的“SSA 变量名 → 源码变量名 + 所在行/入口标记”映射表，还原出人类与 Coding Agent 一眼看懂的反例：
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

## 6. 与 `uncheck(seq...)`、`jenny verify` CLI 及 `v0.3` 穿插路线衔接

### 6.1 与 `BoundsProver`（`E0711`）的职责边界（落实 `P41-Q5` 方案 A）

现行 [`compiler/src/verify/bounds_prover.ts`](../../../compiler/src/verify/bounds_prover.ts) 在 `jenny check` 中运行毫秒级朴素区间证明，证不出即报 `E0711_UNPROVEN_BOUNDS_CONTAINMENT`。为同时守住“**`jenny check` 零 Z3 依赖**”与“**`uncheck` 绝不静默回退运行期检查**”两条底线，Phase 1 采用明确双层机制（供评审 `MVP-Q3` 确认）：

- **常规未标 `@verify` 的函数**：行为 100% 保持现行不变，仅由内置 `BoundsProver` 证明，证不出直接报 `E0711`；
- **标注 `@verify` 的函数内的 `uncheck(seq...)`**：
  - 若内置 `BoundsProver` 直接证出 → `jenny check` 零诊断直接通过；
  - 若内置 `BoundsProver` 证不出（如二分中点 `lo + (hi - lo) / 2`）：
    - **选项 A（严格双门禁，推荐）**：`jenny check` 仍报 `E0711`（附注“位于 `@verify` 函数内，请使用 `jenny verify` 验证并构建”），或者由 `jenny verify` 在调用前置静态检查时传入 `deferUncheckToFv: true` 跳过内置 `E0711` 改为生成高优先级 `Goal(uncheck_bounds)` 交 Z3 证毕；
    - **绝不**允许常规 `jenny run` / `jenny build` 在未通过 `jenny verify` 证明的情况下跳过 `E0711` 生成免检代码！

### 6.2 `jenny verify` CLI 与机器可读报告

```text
node compiler/src/jenny.ts verify <file-or-dir>
  [--level=panic_free|contracts|full]   # 覆盖 @verify 缺省档位（默认按声明标注，无标注时不验证或仅验显式目标）
  [--all]                               # 验证模块内全部可验证顶层函数（不要求逐一标 @verify）
  [--fn <name>]                         # 仅验证指定函数（开发调试快反馈）
  [--target-bits=32|64]                 # 与编译/C99 共用目标指针位宽（默认 64）
  [--timeout-ms=<n>]                    # 单目标 Z3 超时毫秒（默认 10000）
  [--rlimit=<n>]                        # 单目标 Z3 确定性资源步数上限（默认 5000000）
  [--z3-bin=<path>]                     # 显式指定 z3 可执行路径
  [--tcb-report]                        # 打印完整可信基（@trusted 与未验证被调方假设）审计表
  [--json]                              # stdout 仅输出唯一合法 JSON VerificationReport
```

退出码约定：`0` = 全部目标 `verified`；`1` = 存在目标证伪（`falsified`）、常规静态错误或命中 `FV_UNSUPPORTED_CONSTRUCT`；`2` = 求解器缺失、超时或返回 `unknown`（环境/未决类失败，与明确反例清晰区分）。

### 6.3 穿插在 `v0.3` 的四切片落地路线（`FV-1`～`FV-4`）

全部切片位于全新开发线，与 `P-39` / `P-30` / `std_factory` 文件高度隔离，可在 `P-41` 与本文档联合拍板后穿插排期：

| 切片 | 目标与交付物 | 预估体量 | 阶段验收标尺 |
| :--- | :--- | :---: | :--- |
| **`FV-1`** | **前端语法 + 属性 + 纯度检查 + 擦除 + `E43`/`E37` 守卫**：`R14`/`R16`/`R15` 真值源同步、`WhileStmt`/`ForStmt`/`FnDecl` 的 `invariant`/`decreases`、`@verify`/`@trusted`、ASI 续行、类型与纯度检查、前后端零开销擦除、`lower_import_guard` 纳入 `src/fv/**` | ~1,000–1,400 行 | `B2`/`B3` 基线探针转绿；`E1`/`E2`/`E3`/`E8`/`E16`/`E43`/`E50` 全绿；`decreases` 作普通变量名零破坏 |
| **`FV-2`** | **标量与控制流验证核（`vir` + `vir_lower` + `loop_cut` + `vcgen` + `smt_emit` + `solver_proc` + `counterexample`）**：纯标量（32/64 位）溢出/除零/向零截断除法、`if`/`match`/`guard`/`while`/`for`（含 `break`/`continue`/`return`）、`requires`/`ensures`、`decreases` 停机、`jenny verify` CLI | ~2,000–2,600 行 | 证毕 `std.math` 风格饱和/安全算术与循环累加；`N1`/`N2`/`N3` 与 10+ 项注入缺陷变异 100% 产出精确 `sat` 反例 |
| **`FV-3`** | **切片/数组、聚合体、透明泛型与 `uncheck` 联动**：`[]T`/`mut []T`/`[N]T`、`struct`（含 `invariant`）/`enum`/`T?`、透明元素泛型 `Elem_T`、模块化调用摘要与 `--tcb-report`、`BitVec` 位运算档、与 `bounds_prover.ts` `uncheck` 联动 | ~1,500–2,000 行 | **里程碑验收**：完整 `binary_search`（含 `lo + (hi - lo) / 2` + `uncheck(haystack)`）与 `std.slice.ops` 核心函数全项证毕；`B1` 闭环；32/64 位双字长溢出差分命中 |
| **`FV-4`** | **Soundness 变异门禁硬化 + `regress` 集成 + Skill/文档收口**：接入无 Z3 环境的纯 Node 契约单测（SMT-LIB2 快照 + 协议模拟）与有 Z3 环境的真实端到端变异健全性套件（覆盖 §7 全部 8 类高危陷阱）；刷新 `jenny-coding` Skill 的 `@verify` 用法节 | ~600–1,000 行 | 有 Z3 宿主机 100% 实跑全绿，无 Z3 宿主机 `regress --full` 零破坏且 `jenny verify` 优雅失败关闭报退出码 `2` |

---

## 7. Soundness 风险矩阵与强制变异守卫清单

以下 8 类是工业界 SMT 验证器最常发生“假通过（Unsound）”的真实坑点，必须全部在 `FV-2`～`FV-4` 建成常驻负例回归锁：

| # | 高危 Soundness 陷阱 | 工程封堵措施 | 强制变异负例（必返 `sat`） |
| :-: | :--- | :--- | :--- |
| **S1** | **有符号 `/`、`%` 误用 SMT 欧几里得 `div`/`mod`** | §5.2 `jn_tdiv` / `jn_trem` 精确向零截断定义 | 断言 `(-3) / 2 == -2` 必证伪；断言 `(-3) / 2 == -1` 必证毕 |
| **S2** | **`MIN / -1` 与 `-MIN` 有符号溢出遗漏** | §3.4 显式发射 `!(a == MIN && b == -1)` 与 `a != MIN` | `fn neg(x: i64) -> i64 { return -x }` 无 `requires x > i64.MIN` 必出反例 `x = i64.MIN` |
| **S3** | **`loop_cut` 漏算写入集 `Modifies(body)`** | 收集赋值、字段写、切片写、`mut` 传参，未知节点失败关闭 | 循环内通过 `mut` 辅助函数改变量但 `invariant` 假定其不变，必证伪 |
| **S4** | **`continue` 跳过 `invariant` 或 `decreases` 检验** | §4.1 `continue` 强制走迭代收尾检验块 | 条件分支 `if c { continue }` 漏递增循环变量导致死循环，必报 `decreases_strict` 反例 |
| **S5** | **`break` 路径错误继承 `assume(!cond)`** | §4.1 `break` 绕过 `!cond` 直接汇入 `L_exit` | `while i < 10 { if i == 5 { break }; i += 1 }` 后断言 `i >= 10` 必出反例 `i = 5` |
| **S6** | **Havoc 后遗漏类型值域/切片长度非负约束** | Havoc 同时重注入 `MIN(T) <= v <= MAX(T)` 与 `0 <= len(s) <= ISIZE_MAX` | 避免既不误判（`len < 0` 假反例）也不漏判（超出 `MAX` 截断溢出） |
| **S7** | **32/64 位 `isize` 范围硬编码为 64 位** | 共享编译器唯一 `--target-bits=32\|64` 配置 | `val x: isize = 2000000000; x + x` 在 64 位通过、在 `--target-bits=32` 必报溢出反例 |
| **S8** | **未验证被调方或 `@trusted` 被静默掩盖** | 强制写入 `tcb_assumptions[]`；`@verify` 体内不支持构造报 `FV_UNSUPPORTED_CONSTRUCT` | 在 `@verify` 函数内写 `raw`/未支持特性且无 `@trusted` 必报错（退出码 `1`） |

---

## 8. 联合评审待裁定补充项（`MVP-Q1`～`MVP-Q5`，衔接 `P41-Q1`～`Q8`）

本设计草案与 [`P-41 v1`](../specs/proposal/user_formal_verification_proposal.md) 合并提交独立评审；其中 `P41-Q1`～`Q4`（量词、蕴含、规约类型、浮点）主要影响 Phase 2，以下 **5 项工程细项** 直接决定 `FV-1`～`FV-4` Phase 1 MVP 落地边界，请评审并呈报用户拍板：

| 编号 | 裁定议题 | 关联章节 | 候选方案对比 | 推荐 |
| :-: | :--- | :---: | :--- | :---: |
| **`MVP-Q1`** | **Phase 1 是否先落 `P-41` 全部语法还是仅落 MVP 子集（`invariant`/`decreases`/`@verify`/`@trusted`）** | §1.2、§2.1 | **(A) 推荐（按需渐进）**：`FV-1` 仅落地 Phase 1 实际会由验证器检查的语法（循环 `invariant`/`decreases`、函数 `decreases`、`@verify`/`@trusted`），避免在无求解器验证前引入未验证的 `forall`/`spec fn`/`ghost` 导致“烂规约”；<br>**(B)** `FV-1` 一次性把 `P-41` Phase 2 语法全部接进 Parser 并擦除。 | **A** |
| **`MVP-Q2`** | **含位运算函数的 SMT 编码粒度** | §5.1 | **(A) 推荐**：含位运算的函数整函数自动切至 `QF_ABV`（精确 `BitVec` 编码，零 `Int ↔ BitVec` 桥接复杂度与不稳定风险）；不含位运算的函数默认 `QF_AUFLIA`（`Int` + 范围约束）；<br>**(B)** 同一函数内混合 `Int` 与局部 `BitVec` 子图桥接。 | **A** |
| **`MVP-Q3`** | **`@verify` 函数内 `uncheck(seq...)` 与 `jenny check` 的联动口径（细化 `P41-Q5`）** | §6.1 | **(A) 推荐（严守安全红线）**：常规 `jenny check` 对内置 `BoundsProver` 证不出的 `uncheck` 仍报 `E0711`（附 `jenny verify` 提示）；`jenny verify` 以内部标志将 `@verify` 函数内的复杂 `uncheck` 移交 Z3 证明；常规 `jenny run/build` 绝不放行未证毕 `uncheck`；<br>**(B)** 允许 `jenny check` 对 `@verify` 函数内 `uncheck` 降级为警告（存在用户只跑 `jenny build` 不跑 `jenny verify` 绕过边界检查的安全隐患）。 | **A** |
| **`MVP-Q4`** | **Phase 1 是否纳入透明元素泛型 `fn<T>(s: []T)`（未解释排序 `Elem_T`）** | §3.3 | **(A) 推荐**：纳入！仅需约 100 行代码即可把 `[]T`/`mut []T` 中不透明元素类型映射为 `(declare-sort Elem_T 0)`，立刻解锁 `std.slice.ops`（`split_at`/`reverse`/`rotate_left` 等）真实标准库函数的 MVP 实证验收；<br>**(B)** Phase 1 仅限单态具体类型函数，泛型全部推迟至 Phase 2。 | **A** |
| **`MVP-Q5`** | **Phase 1 诊断码号段与 `regress` 门禁策略（衔接 `P41-Q6`）** | §6.2、§6.3 | **(A) 推荐**：语法/纯度静态错误沿用 `E07xx` 尾段（合入 `R15` 时顺排，不预占号），`jenny verify` 求解器证伪/超时/不支持独立使用 `E08xx`/`W08xx` 码族；`regress --full` 常驻跑纯 Node 的 `fv` 单元与 SMT-LIB2 黄金快照测试（零 Z3 依赖），宿主装有 Z3 时自动追加实跑真实 Z3 变异健全性套件（CI / 验收线必装 Z3 强跑）。<br>**(B)** 强制所有开发机无条件安装 Z3 才允许跑 `regress --full`。 | **A** |
