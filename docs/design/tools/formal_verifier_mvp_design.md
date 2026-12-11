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
