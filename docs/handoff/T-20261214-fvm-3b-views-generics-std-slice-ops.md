# 任务交接单：`T-20261214-fvm-3b-views-generics-std-slice-ops`（`FVM-3b`）

- **任务 ID**：`T-20261214-fvm-3b-views-generics-std-slice-ops`
- **所属批次**：`B-20261214-fvm-3b`（形式化验证 MVP 线第 4 刀；与 `B-20261214-p06-1` 物理 0 文件重叠并行）
- **优先级**：P1（Phase 1 MVP 里程碑切片，完成后直接进入 `FVM-4` `E51`/`E52` 常驻门禁收官）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **权威上位依据**：
  - [`docs/design/tools/formal_verifier_mvp_design.md`](../design/tools/formal_verifier_mvp_design.md)（`v2.1`，§3.2、§3.3、§3.4、§6.3 `FVM-3b`、§7 `S6`/`S9`、§8 `MVP-Q4`/`MVP-Q6` 整案拍板）
  - [`docs/design/tools/fv_hardening_and_contract_audit_design.md`](../design/tools/fv_hardening_and_contract_audit_design.md)（§1.1 F1 停机采样修复与 §1.3 / §2.1 组件 1C F3 视图路径门控铁律；注意：待裁定项 F2/F4 不在本单范围）
  - [`docs/design/specs/proposal/user_formal_verification_proposal.md`](../design/specs/proposal/user_formal_verification_proposal.md)（`P-41 v2.1` 整案拍板）
  - 前序复核报告：[`docs/tests/2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md`](../tests/2026-12-14_fvm_3a_aggregates_invariant_calls_acceptance_rework.md)
  - 待实证参考源（只读对照，严禁修改原文件）：[`library/std/slice/ops.jn`](../../library/std/slice/ops.jn)
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 任务目标与物理边界红线

在 `FVM-3a` 已验收合入的聚合体/`struct invariant`/调用摘要/有界内联验证核之上，按 `formal_verifier_mvp_design.md v2.1` §3.3、§3.4 与 §6.3 落地 **`FVM-3b`**：打通**视图别名描述符 `(root, off, len)` 与立即写穿模型**、**`Elem_T` 透明元素泛型**、**封闭 `R17` 内建与 `P-42` 原语建模表**，并在 `compiler/tests/fv/` 副本上完成完整切片版 `binary_search` 与 `std.slice.ops` 核心函数清单的真实 Z3 里程碑实证。

### 严格文件边界红线（与并行批 `B-20261214-p06-1` 物理 0 重叠）
- **仅允许新增/修改**：
  - `compiler/src/fv/**`（验证核内部模块；严守 `E43` 第 9 条无环 DAG 与 `E37` 零模块级可变状态，建议按职责独立拆出如 `views.ts` / `builtins_model.ts` 等清晰子模块，避免继续膨胀 `vir_lower.ts`）；
  - `compiler/tests/fv/**`（双层测试套件与 `std.slice.ops` / `binary_search` 副本实证套件）。
- **严禁触碰**：
  - `library/std/**`（已冻结标准库绝不修改；全部 `std.slice.ops` 验证用例放在 `compiler/tests/fv/` 副本中，带所需的 `requires`/`invariant`/`decreases`）；
  - `compiler/src/frontend/**`、`compiler/src/syntax/**`、`compiler/src/verify/**`、`compiler/src/sema/**`、`compiler/src/backend/**`、`compiler/src/jenny_cli.ts`；
  - `compiler/tools/regress.ts`（`E51`/`E52` 接入留待 `FVM-4`）；
  - `docs/design/specs/**`、`library/builtin/**`、`runtime/**`、`formal/**`。
- **继续保留 `D474` 防线**：`jrt`/C99 尚未改动，本单继续保留 `vir_lower.ts` 中返回点形参被遮蔽时的 `FV_UNSUPPORTED_CONSTRUCT` 失败关闭防线，绝不提前放宽。

---

## 2. 本单必须交付的核心内容

### 2.1 视图别名描述符 `(root, off, len)`、立即写穿与默认模式 `mut []T` 写回（闭环 `MB1` / `MVP-Q6` / `S9`）

严格遵循 `formal_verifier_mvp_design.md v2.1` §3.3：
1. **底层根存储 `VirRootStorage` 与默认模式 `mut []T` 纯函数化（`x15`）**：
   - 每个底层序列存储（切片形参 `[]T` / `mut []T`、局部定长数组 `[N]T`）分配唯一 `RootId`，底层状态建模为 `(rootLen: Int, rootElems: Array Int Elem)`（其中切片约束 `0 <= rootLen && rootLen <= ISIZE_MAX`，定长数组 `[N]T` 精确约束 `rootLen == N`）；
   - **默认传参模式但类型为 `mut []T` 的形参**（如 `fn reverse<T>(s: mut []T)`）与 `ParamMode = mut` 形参同等纳入纯函数化输出状态集合并保留入前快照 `old$m_k`（供 `ensures` 引用 `old(s.len())` / `old(s[i])`）。
2. **别名描述符 `ViewDesc = (root, off, len)` 与立即写穿（根治 `x10` / `S9`）**：
   - **下标读写**：
     - `v[i]` 发射 `Goal(kind: "index_bounds", 0 <= i && i < v.len)` 后读 `select(rootElems[v.root], v.off + i)`；当元素类型为整型或 `char` 时同步注入元素类型值域约束（`S6`）；
     - `v[i] = val` 发射 `index_bounds` 后立即写穿 `rootElems[v.root] := store(rootElems[v.root], v.off + i, val)`（`rootLen` 保持不变）；
     - `v.swap(i, j)` 发射两条 `index_bounds` 后对 `v.off + i` 与 `v.off + j` 在 `rootElems[v.root]` 上原子交换；
   - **子视图切分与故障精确分类（闭环 `MC1` / `x19`）**：
     - `v.slice(start, count)` / `v.slice_mut(start, count)` 分别发射 `Goal(kind: "slice_bad_length", 0 <= count)`（对应 `BAD_LENGTH`）与 `Goal(kind: "slice_index_bounds", 0 <= start && start <= v.len && start + count <= v.len)`（对应 `INDEX_OUT_OF_BOUNDS`），返回新描述符 `(v.root, v.off + start, count)`；
     - `v.split_at_mut(mid)` 发射 `Goal(kind: "slice_index_bounds", 0 <= mid && mid <= v.len)`，返回互斥双描述符 `((v.root, v.off, mid), (v.root, v.off + mid, v.len - mid))`；
     - `[N]T` 的 `as_slice()` / `as_mut_slice()` 返回描述符 `(arrRoot, 0, N)`，`[N]T.len()` / `v.len()` / `v.is_empty()` 精确展开；
   - **视图重绑、元组与 `T?` 穿透及失败关闭**：
     - 支持 `var rest: mut []T = s; rest = tail` 视图重绑（更新描述符 `(rest.root, rest.off, rest.len)`，并在 `loop_cut.ts` 中纳入 `Modifies(body)` 且 Havoc 后重注入合法区间不变式 `0 <= rest.off && 0 <= rest.len && rest.off + rest.len <= rootLen[rest.root]`）；
     - 支持经元组（`val (head, tail) = s.split_at_mut(mid)`、`return (head, tail)`）与可空 `T?`（`split_first_mut` 返回 `(mut []T, mut []T)?`、`if opt is some((h, t))`）无损传递别名描述符；
     - 凡遇无法静态解析唯一 `RootId` 的视图形态（例如 `if`/`match` 两分支合并来自不同 `RootId` 的视图、切片元素嵌套视图等），一律失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`；
   - **路径局部视图符号门控铁律（闭环 F3）**：
     - 仅函数入参根存储 `rootLen` 的静态类型边界 `0 <= rootLen <= ISIZE_MAX` 允许作为入口/Havoc 值域约束；
     - 任何在基本块内由子调用返回视图、切片切分或条件解构产生的新偏移/长度关系（如 `0 <= off' && off' + len' <= rootLen`），**一律发射为 `VirStmt { kind: "assume", expr }` 走 `vcgen.ts` 的 `curReach` 路径链**，严禁挂入顶层无条件公理或 `enforceRange`，防止分支内约束向分支外泄漏；
   - **顺带根治 `loop_cut.ts` `while` 条件副作用 `decreases` 采样切面缺陷（闭环 F1）**：
     - 在 `compiler/src/fv/loop_cut.ts#cutLoop` 中，将停机度量快照 `d0_i := dec.expr` 的采样从 `bodyBlock` 入口前移至 **Step 2 `Havoc + assume(I)` 之后、Step 3a `cutStmts(spec.condStmts, ctx)` 之前**（仍仅在进入 `bodyBlock` 时发射 `assert(0 <= d0_i)`，避免 `cond == false` 直接退出时误报），根治 `while bump(mut x) decreases x { x = x - 1 }` 将死循环误判证毕的 Soundness 缺陷；
   - **调用摘要、有界内联与 `@trusted` 视图效应（闭环 `S3` / `MM10`）**：
     - 视图作为 `mut []T` 实参传入被调方（含默认模式形参）时：
       - 若走模块化调用摘要：检查被调方 `requires`（将描述符 `(v.root, v.off, v.len)` 绑定至形参），对 `rootElems[v.root]` 执行保长度更新/havoc（不丢 `rootLen`，绝不假设被调方未修改元素），且循环内该调用将 `rootElems[v.root]` 纳入 `Modifies(body)`；
       - 若走私有非递归无契约助手有界内联（如 `rotate_left` 内联 `reverse_halves`）：直接透传别名描述符，使内联体内的 `split_at_mut` / `reverse` 在同一根存储上保持精确偏移与长度；
       - 若调用语句标 `@trusted`（如 `chunks_mut` 内 `@trusted("...") f(head)`）：按 `P-41` 对 `head` 所指根存储 `rootElems[head.root]` 执行保长度 havoc（保留 `rootLen` 与 `rest` 长度关系）。

### 2.2 `Elem_T` 透明元素泛型（闭环 `MVP-Q4`）

1. 对泛型函数 `fn<T>(...)` 中的不透明元素类型形参 `T`，在 SMT-LIB2 发射 `(declare-sort Elem_T 0)`（多类型形参按名区分，支持 `[]T`、`mut []T`、`[N]T`、`T?`、元组与非递归聚合体）；
2. 允许在泛型函数体内对 `T` 值进行多态读取、写入、`swap`、返回及跨私有助手内联/调用传递；
3. 若函数体内调用 `T` 的 Trait 约束方法（如 `Eq.eq` / `Clone.clone`），按设计 §3.3 #3 以无公理未解释函数处理（或按 `"full"` 档未证停机记入 TCB / 失败关闭——第 0 步须明确边界，绝不对依赖 `T` 具体语义的 `ensures` 产生假通过）。

### 2.3 封闭 `R17` 内建与 `P-42` 原语建模表（闭环 `MM6`）

1. 在 `compiler/src/fv/` 内建立单一封闭的内建建模表（如 `builtins_model.ts`），从 `library/builtin/*.jni` / `R17`（`builtins.gen.ts`）校对覆盖：
   - **序列/视图原语**：`len`、`is_empty`、`slice`、`slice_mut`、`split_at_mut`、`swap`、`as_slice`、`as_mut_slice`；
   - **`P-42` 整数算术原语**（按 `R02 §1.3` 与 `R17` 逐项精确落公式，支持 `Int` 与 `BitVec` 对应档位）：
     - `checked_add`/`checked_sub`/`checked_mul`/`checked_div`/`checked_rem`/`checked_neg`/`checked_shl`/`checked_shr`（溢出/除零/移位越界返回 `None`，否则返回 `Some(res)`，无故障目标）；
     - `wrapping_add`/`wrapping_sub`/`wrapping_mul`/`wrapping_neg`/`wrapping_shl`/`wrapping_shr`（按位宽模运算，无溢出故障）；
     - `saturating_add`/`saturating_sub`/`saturating_mul`/`saturating_neg`（夹逼至 `[MIN(T), MAX(T)]`，无溢出故障）；
     - `overflowing_add`/`overflowing_sub`/`overflowing_mul`/`overflowing_neg`/`overflowing_shl`/`overflowing_shr`（精确定义返回元组 `.p0` 环绕结果与 `.p1: bool` 溢出标志）；
     - `rotate_left(n: u32)` / `rotate_right(n: u32)`（按 `n % BITS(T)`，自动切 `BitVec` 档）、`widening_mul`（精确宽乘高低位元组）、以及按需补齐 `leading_zeros`/`trailing_zeros`/`count_ones`（若实现须精确 `BitVec` 建模，未入表者严格失败关闭）；
2. **严格封闭失败关闭**：任何未登记在建模表中的内建方法/函数调用，一律失败关闭报 `FV_UNSUPPORTED_CONSTRUCT`；单测须反向核验建模表中每个键均真实存在于现行内建真值源（防止手写拼错名）。

---

## 3. 第 0 步触点扫描与设计卡要求（强制）

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md` 并回答以下具体问题：
1. **现状盘点与子模块拆分方案**：核查现有 `compiler/src/fv/` 15 个文件（`vir.ts` 已预留 `RootId`/`VirRootStorage`/`VirViewDesc`、`vir_lower.ts` 已达 80 KB），给出 `FVM-3b` 新模块切分（建议拆出 `views.ts` / `builtins_model.ts`）并确认 100% 满足 `E43` 第 9 条无环 DAG 与 `E37` 零模块状态；
2. **视图描述符状态机、循环 Havoc 与 SMT `Array` 编码设计**：说明 `ViewDesc` 在变量环境、元组、`T?`、`if`/`match` 汇合、循环 `Modifies` 与 `loop_cut.ts` Havoc、私有助手有界内联与模块化摘要调用中的完整流转规则，以及 `Int` 档与 `BitVec` 档下 `Array Int Elem` 的精确声明与元素值域公理（确保读数组元素不丢失整型/`char` 范围，闭环 `S6`）；
3. **`std.slice.ops` 副本实证清单逐函数推演**：对照 `library/std/slice/ops.jn` 逐一审视目标清单——`binary_search`、`split_at<T>`、`reverse<T>`、`rotate_left<T>`（内联 `reverse_halves<T>`）、`rotate_right<T>`、`split_first_mut<T>`（及 `chunks_mut` 视图重绑 + `@trusted` 片段）——列出每个函数在副本中需附带的最小 `requires`/`invariant`/`decreases`、触及的内建原语、以及在 64 位与 32 位下的预期验证目标；
4. **封闭 `R17` 内建表与 `P-42` `Int`/`BitVec` 分档边界**：逐项列出入表原语、各自进入 `Int` 档还是触发 `BitVec` 档、以及对 `BitVec` 档 64 位乘除/数组混合场景的 Z3 求解耗时实测预判。

---

## 4. 验收标准与门禁要求

1. **定向回归与守卫（本单仅改 `compiler/src/fv/**` 与 `compiler/tests/fv/**`，按批次 `regress_only` 定向验证；若误改其外文件自动失败关闭回退全量）**：
   - `node compiler/tools/regress.ts --only E8,E19,E37,E38,E43` 全绿；
   - `node compiler/tools/regress.ts --catalog` 一致；
   - `node compiler/tools/docs_audit.ts` 退出码 `0`。
2. **`compiler/tests/fv/` 双层测试套件全绿（严格对齐 `MC4` `FVM-3b` 里程碑标尺）**：
   - **纯 Node 单元与 SMT-LIB2 快照测试**（无 Z3 亦可恒跑）：覆盖 `VirViewDesc` `(root, off, len)` 编码、`Array Int Elem_T` 快照、`slice_bad_length` vs `slice_index_bounds` 双目标拆分、封闭内建表与 `builtins.gen.ts` 一致性核验、跨根分支合并视图失败关闭、未入表内建调用失败关闭；
   - **真实 Z3 实跑健全性套件**（本单实施与验收须在有 Z3 环境实跑全绿）：
     - **里程碑正例证毕（64 位 + `--target-bits=32` 关键双字长验证）**：
       1. 完整切片版受检 `binary_search`（含 `lo + (hi - lo) / 2` 与 `haystack[mid]`）：在 `full` 档证毕零溢出/零越界/停机；
       2. `std.slice.ops` 副本清单全部证毕：`split_at<T>`、`reverse<T>`（`Elem_T` + `swap` + `decreases`）、`rotate_left<T>`（有界内联 `reverse_halves<T>` + `split_at_mut` 描述符）、`rotate_right<T>`（先 `slice(0, k)` 检界防减法溢出）、`split_first_mut<T>`（返回双描述符 `(mut []T, mut []T)?`）；
       3. `chunks_mut` 风格的视图重绑循环（`var rest: mut []T = s; while rest.len() > 0 { ...; rest = tail }`，`decreases rest.len()`）与 `@trusted` 调用段 havoc；
       4. `[N]T` 定长数组 `as_slice()` / `as_mut_slice()` 下标读写与 `P-42` 代表原语（`checked_*`/`wrapping_*`/`saturating_*`/`overflowing_*`/`rotate_left`/`widening_mul`）；
     - **强制变异负例 `sat` / 拒绝锁**：
       1. 切片版 `N1`（`(lo + hi) / 2` 溢出）与 `N2`（`lo = mid` 死循环）必出精确 `sat` 反例；
       2. **`S9`（`x10` 子视图写穿除零）**：`s[1] = 1; { val r = s.slice_mut(1, 1); r[0] = 0 }; 10 / s[1]` 必报 `div_by_zero` `sat` 反例；
       3. **`x15` 默认模式 `mut []T` 写回**：调用方在调用修改元素的 `fn zero_first(s: mut []T)` 后不得假定 `s[0]` 未变（含循环内调用触发 `S3` `Modifies`）；
       4. **`x19` 故障精准归类**：`v.slice(3, 2)`（长度 4）必报 `slice_index_bounds` 而非 `slice_bad_length`；`v.slice(0, -1)` 必报 `slice_bad_length`；
       5. **`S6` 切片长度非负与元素值域**：验证 `s.len() >= 0` 不产假反例，且读出 `i8` / `char` 元素经循环 Havoc 后保持合法范围且不漏算术溢出；
       6. **F1 & F3 健全性锁**：`cs03` `while bump(mut x) decreases x { x = x - 1 }` 在 `full` 档必报 `decreases_strict` `sat` 反例；分支内引入视图切分/返回子视图偏移约束后离开分支不得向分支外泄漏前提；
       7. **失败关闭锁**：不同根视图经 `if` 合并、未入表内建调用、以及既有全部 `FVM-2`/`FVM-3a` 锁（含 `D474` 遮蔽失败关闭）全部保持通过；
     - **撤回变异自证**：至少执行 6 刀撤回变异（① 撤回 `slice_mut` 立即写穿落根、② 撤回默认模式 `mut []T` 进纯函数化输出/havoc、③ 撤回 `slice_bad_length` 独立目标、④ 撤回循环 Havoc 后视图区间约束重注入、⑤ 撤回跨根视图合并失败关闭、⑥ 撤回 F1 `d0` 移至 `condStmts` 前采样），均须被套件立刻击杀！
   - *(本批 fuzz 种子区间见 `docs/orchestrator/batches/B-20261214-fvm-3b/fuzz_seeds.json`：`[1049648000, 1049649000]`。)*
3. **文档闭环**：
   - 任务日志 `docs/log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md` 逐项标明“根本解决 / 临时补丁”，如实记录 Z3 版本、双层套件数、各 `std.slice.ops` 函数求解耗时及 5 刀撤回变异结果；
   - 同步 `docs/design/specs/proposal/user_formal_verification_proposal.md` 卷首状态行与 `docs/design/specs/proposal/README.md` 对应行（标注 `FVM-3b` 实施自检通过、待独立验收）；
   - 完成后在本文末追加“## 完成情况汇总”（实施方只写到“🔎 自检通过，待独立验收”）。

## 第 0 步核对补充（claude-acceptance，2026-12-14）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1 答复：放行】封闭内建表以 sema/builtins.gen.ts#BUILTIN_METHODS_RAW 为唯一真值源，收口为 373 键，不收 saturating_neg。验收线已实测键数与各宿主方法清单一致。单测反向校对时按“宿主.方法”去重（RAW 中 [N]T.swap 重复登记了一次），并加一条反向断言：交接单 §2.3 列名中真值源没有的键（如 saturating_neg）不得出现在表中。wrapping_shl/shr、overflowing_shl/shr 的移位量按 rhs & (BITS-1) 掩码，与 jrt.ts:10721 及 const_eval_builtins.ts:591 实现一致，rotate_* 按 n % BITS。
- 【确认项 2 答复：放行】TypeFn 只能作函数的不透明形参（MM10）。在任何非 @trusted 位置使用 fn 值（调用、赋值、返回、比较、作实参传给其他函数）一律报 FV_UNSUPPORTED_CONSTRUCT。保留缺陷 B，只放行顶层 ExprStmt(CallExpr)。havoc 只作用于 mut / mut []T 实参所指根的 elemsVar：不改 rootLen，不改任何视图变量（如 rest）的 off/len。每条语句精确记 1 条 trusted_stmt。单测补两把锁：“非 @trusted 位置调用 f(head) 失败关闭”和“@trusted 右侧为赋值时失败关闭”。
- 【确认项 3 答复：放行】T 上的 Eq/Clone/Ord/Hash 按零公理未解释函数处理，full 档记 assumes_termination，符合设计 §3.3 #3 与 §3.5 #1。a != b 严格脱糖为 !(a == b)（R03 §1.2）。<、<=、>、>= 归约到 uf_cmp 与 Ordering 变体，调用方按具体 T 实例化时须走同一套 R03 脱糖。泛型 binary_search<T: Ord> 如果 ensures 与函数体所用的 UF 运算不同而证不出来，属预期结果：可把它改为“必须不证毕”的锁，或让 ensures 与函数体用同一运算，严禁补 Eq/Ord 公理。
- 【确认项 4 / 交接单内部矛盾裁定】交接单 §1 明令禁止触碰 docs/design/specs/**，且 batch.json 把该路径列入 regress_affecting_paths；acceptance_sop §1 又规定提案卷首状态行与提案总表由验收线在“已验收”时追加，FVM-2/FVM-3a 先例相同。因此裁定：实施方不改 user_formal_verification_proposal.md 与 proposal/README.md，“🔎 自检通过，待独立验收”只写进任务日志和交接单的完成情况汇总，状态行由验收线收口。另外，§4 #3 写“5 刀撤回变异”与 §4 #2 列举的 6 刀矛盾，以 §4 #2 为准：6 刀全做并逐刀记录。
- 【补充 FC：元素带不变式的切片/数组】设计 §3.5 #3 要求 pub fn 的全部 S 型输出都发 struct_invariant 目标，Phase 1 无量词，表达不了“每个元素都满足不变式”。因此：pub fn 的形参或返回类型中出现 []S、mut []S、[N]S（S 递归含 @verify struct 不变式），以及经下标路径写入这类元素字段（如 s[i].f = v），都必须按架构铁律 1 报 FV_UNSUPPORTED_CONSTRUCT，不得静默当作“无 S 输出”。call_graph.ts#pubOutputsS 现在只看 p.mode === "mut"，漏掉了默认模式的 mut []S。补单测锁。
- 【补充 FC：定长数组值与根的边界】设计卡只为形参和局部绑定的 [N]T 分配 RootId。[N]T 出现在 struct 字段、元组分量、T? 载荷、返回类型、嵌套数组元素（[M][N]T）中时，要明确二选一：要么作为 SMT 数组值、绑定时拷入新根；要么失败关闭。在非根位置上做 as_slice/as_mut_slice、下标写或 swap（如 st.arr[i] = v、t.p0.as_mut_slice()）一律报 FV_UNSUPPORTED_CONSTRUCT，在 FC-1/FC-2/FC-8 中落明文并补单测锁。
- 【探针工程提醒】chunks_mut 副本的循环不变式 rest.len() <= s.len()，在 var rest = s 之后引用 s；如果前端借用检查拒绝，就删掉这一条，decreases rest.len() 的非负性靠 F3 的 Havoc 重注入区间即可，不得为此放宽前端。chunks_mut 和 reverse 副本相对 ops.jn 原文的改动（新增 requires、@trusted、decreases 改为 s.len() - i）要在副本注释和任务日志中逐条注明。
- 【撤回变异建议加刀（不改准出口径）】在交接单 6 刀之外，建议各加 1 刀做自证：⑦ 把“返回视图/切分区间约束”从路径局部 assume 改挂到顶层 enforceRange 或顶层公理，应被 f3_no_branch_leak 击杀；⑧ 撤回 select 后的元素值域 assume，应被 S6 的 i8/char 正例击杀。

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **执行方与分支**：`agy-code`（实施线） / `orch/T-20261214-fvm-3b-views-generics-std-slice-ops`
- **关键提交**：`05e56f78a`（第 0 步设计卡）、`3b7da2296`（`FVM-3b` 核心实现与双层测试）、`de66b380a`（循环视图重绑 Havoc 区间重注入锁）及本次文档收尾提交
- **任务日志**：[`docs/log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md`](../log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md)
- **核心交付（全部 7 项均为根本解决，0 临时补丁）**：
  1. 新增无环模块 `compiler/src/fv/views.ts` 与 `compiler/src/fv/builtins_model.ts`，定向扩展 `vir`/`adt`/`call_graph`/`vir_ctx`/`vir_pat`/`vir_call`/`vir_lower`/`loop_cut`/`vcgen`/`smt_emit`/`counterexample`，完整落地视图别名描述符 `(root, off, len)`、立即写穿（`S9`/`x10`）、默认模式 `mut []T` 纯函数化写回与循环 Havoc（`x15`/`S3`）、`slice_bad_length` vs `slice_index_bounds` 双目标故障分账（`MC1`/`x19`）、F3 路径局部视图门控与循环 Havoc 区间重注入、F1 `loop_cut` `d0` 采样修复（`cs03`）、`Elem_T` 透明泛型与零公理协议 Trait UF（`Eq`/`Clone`/`Ord`/`Hash`，`full` 档记 `assumes_termination` TCB）、373 键封闭 `R17`/`P-42` 内建建模表（剔除真值源不存在的 `saturating_neg`）以及语句级 `@trusted` 顶层回调调用（保留缺陷 B 与 `D474` 遮蔽防线）；
  2. 全面落实第 0 步核对补充的 4 项确认与 2 项补充 FC（元素含不变式结构体的切片/数组与 `call_graph` 默认模式 `mut []S` 覆盖、非根 `[N]T` 与 `s[i].f = v` 混合左值失败关闭）。
- **提交态实测结果（`de66b380a`，Z3 `5.4.1`）**：
  - `cd compiler && npm run typecheck`：**0 错误**；
  - `cd compiler && node tests/fv/run_tests.ts`：纯 Node 单元 **19 / 19 通过**，真实 Z3 健全性套件 **57 / 57 通过**（含 `binary_search` 与 `std.slice.ops` 副本全 6 公开函数 + 内联 `reverse_halves` 在 64 位与 `--target-bits=32` 均 100% 证毕；64 位 9–70ms/函数，32 位 16–79ms/函数，无超时与 unknown）；
  - 隔离导出副本撤回变异：**10 / 10 全部击杀**（覆盖交接单全部 6 刀必做 + 核对线建议 2 刀 + 2 刀额外自证）；
  - `node tools/orchestrator.ts verify`（`de66b380a`，耗时 46.0s，已入账）：`preflight` 通过、`impact_scan` 0 预期外变化、`patch_census` 通过（`S=108 F=45 T=7 R=214 W=171 K=39 G=13`）、`regress` **5 / 5**（`--only E8,E19,E37,E38,E43`）、`regress --catalog` **一致**；`docs_audit.ts` 退出码 `0`。
- **台账与未做交接**：无需更新台账；按第 0 步核对补充确认项 4 裁定，实施期未触碰 `docs/design/specs/**`，提案状态行由独立验收收口回填；`E51`/`E52` 接入 `regress.ts` 留待 `FVM-4`。

## 验收结论

- **结论：** 退回返工
- **验收方**：`claude-acceptance`（2026-12-14，验收对象 `d5dc1c65`）
- **报告**：[`docs/tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance.md`](../tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance.md)；探针与脚本：[`2026-12-14_fvm_3b_views_generics_std_slice_ops_probes/`](../tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_probes/README.md)
- **实测摘要**：`run_tests.ts` 19/19 + 57/57（Z3 `5.4.1`）；留出探针 40/40 符合预期；`P-42` 差分 64/32 位共 10064/10064 一致；`docs_audit` 退出码 0；主控事实块 `regress --only` 5/5、`--catalog` 一致、`impact_scan` 预测外 0、fuzz 种子 `1049648000` 缺陷 0。
- **退回原因（漏测，不计健全性缺陷）**：实现经核对正确，但 `compiler/tests/fv/` 套件所有写穿 / 读 / `swap` / `split_at_mut` 用例的父视图偏移都是 0，BitVec 档切片也没有强制 `start + count` 溢出。撤回以下 5 处后套件仍 19/19 + 57/57 全绿，其中 4 处会造成假证毕：V1 `lowerViewSliceOp` 父偏移累加、V4 `start + count` 的 `mathOnly`、V7 `lowerIndexExpr` 读偏移、V8 `lowerViewSplitAtMut` 尾偏移、V9 `lowerViewSwap` 偏移。
- **返工清单**（只补测试，不改 `compiler/src/fv/**` 逻辑）：
  1. 在 `compiler/tests/fv/z3_soundness_tests.ts` 补非零父偏移成对锁（正确落点证毕、错误落点宣称证伪）：子视图的子视图 `slice_mut` 写（参考 `H02`）、子视图读下标与模块化调用对子视图实参的 `ensures` 平移（参考 `H20`）、子视图 `swap`（参考 `H21`）、非零偏移子视图上 `split_at_mut` 尾视图写（参考 `H32`）；
  2. 补 BitVec 档 `start + count` 数学求和锁：函数含位运算，64 位与 `--target-bits=32` 下以 `cnt > ISIZE_MAX - st` 强制数学溢出，必须报 `slice_index_bounds`（参考 `H24`/`H25`）；
  3. 在导出副本上实测 V1/V4/V7/V8/V9 五刀（`mutate.py`）全部被 `node tests/fv/run_tests.ts` 击杀，记入任务日志；完成后在本文末追加 `## 完成情况汇总（返工）`。

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **执行方与分支**：`agy-code`（实施线，返工） / `orch/T-20261214-fvm-3b-views-generics-std-slice-ops`
- **返工提交**：`b2c2ac286`（补齐非零父偏移成对锁与 `BitVec` 切片数学溢出锁，仅改动 `compiler/tests/fv/z3_soundness_tests.ts`，未改动 `compiler/src/fv/**`）及本次文档收尾提交
- **任务日志**：[`docs/log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md`](../log/tasks/T-20261214-fvm-3b-views-generics-std-slice-ops.md)（§9 返工轮记录）
- **返工清单逐项闭环（全部根本解决，0 临时补丁）**：
  1. 在 `compiler/tests/fv/z3_soundness_tests.ts` 补齐 64/32 双位宽非零父偏移成对锁：嵌套子切片 `slice_mut` 写穿（参考 `H02`）、非零偏移子视图直接下标读与模块化调用对子视图实参 `ensures` 平移及返回视图未知偏移保护（参考 `H20`）、非零偏移子视图 `swap` 与内联助手子视图写（参考 `H21`）、非零偏移子视图 `split_at_mut` 尾视图写穿（参考 `H32`）；
  2. 补齐 `BitVec` 档 `slice`/`slice_mut` `start + count` 数学求和溢出锁（64 位与 `--target-bits=32` 双位宽，强制 `cnt > ISIZE_MAX - st` 且断言 `encoding === "bitvec"` 与 `slice_index_bounds` 证伪，参考 `H24`/`H25`）；
  3. 在 `/tmp` 隔离导出副本上使用验收脚本 `mutate.py` 实测 `V1`/`V4`/`V7`/`V8`/`V9` 五刀撤回变异，**5 / 5 全部被 `node tests/fv/run_tests.ts` 击杀**。
- **提交态实测数字（`b2c2ac286`，Z3 `5.4.1`）**：
  - `cd compiler && npm run typecheck`：**0 错误**；
  - `cd compiler && node tests/fv/run_tests.ts`：纯 Node 单元 **19 / 19 通过**，真实 Z3 健全性套件 **59 / 59 通过**；
  - `node tools/orchestrator.ts verify`（`b2c2ac286`，耗时 128.7s，已入账）：`preflight` 通过、`impact_scan` 0 预期外变化、`patch_census` 通过（`S=108 F=45 T=7 R=214 W=171 K=39 G=13`）、`regress` **5 / 5**（`--only E8,E19,E37,E38,E43`）、`regress --catalog` **一致**；`docs_audit.ts` 退出码 `0`。
- **台账说明**：无需更新台账；仍严守边界红线未触碰 `docs/design/specs/**`。

## 复核结论

- **结论：** 已验收
- **复核方**：`claude-acceptance`（2026-12-14，复核对象 `c507d6f0`）
- **报告**：[`docs/tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance_rework.md`](../tests/2026-12-14_fvm_3b_views_generics_std_slice_ops_acceptance_rework.md)
- **实测摘要**：返工只补测试，`compiler/src/fv/**` 相对首轮零改动；`run_tests.ts` 19/19 + 59/59（Z3 `5.4.1`）；首轮漏测的 V1/V4/V7/V8/V9 五刀撤回变异全部被新锁击杀，V2/V5/V6 复测仍被击杀；留出探针 40/40；主控事实块 `regress --only` 5/5、`--catalog` 一致、`impact_scan` 预测外 0、fuzz 种子 `1049648001` 缺陷 0。
- **修法性质**：7 项交付均为根本解决，无临时措施。
- **收尾**：本单不开、不关台账；`P-41` 提案状态行与提案总表追加“本单部分已验收”；`todo.md` 无本单待办行。
