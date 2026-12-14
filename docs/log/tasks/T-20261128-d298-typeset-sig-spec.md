# 任务日志：T-20261128-d298-typeset-sig-spec

- **任务**：类型集候选同名方法签名须一致——`next/01 §3.3` 规范回填（`D298` 方案 ①，编译器不改）
- **批次 / 分支**：`B-20261128-d298-typeset-sig-spec` / `orch/T-20261128-d298-typeset-sig-spec`（基线 `origin/develop` @ `cdf38623`）
- **执行方**：`agy-code`（实施线）
- **交接单**：[`T-20261128-d298-typeset-sig-spec.md`](../../handoff/T-20261128-d298-typeset-sig-spec.md)
- **主体提交**：`996d55e5`（首轮：规范回填、9 条语料、回测清单与台账）；`8b3e2c4a`（返工：补隔离锁反例 `E0345-N423` 与回测清单同步；不改编译器）
- **状态**：🔎 自检通过，待独立验收

---

## 1. 做了什么

### 1.1 规范回填与生成物同步

1. **[`docs/design/specs/next/01_traits_and_generics.md`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §3.3 第 3 条**：在“候选集规范化与定义处一致性”之后补写“**候选同名方法 / 关联函数签名一致**（2026-11-28 用户裁定，台账 `D298`）”条款，明确经 `T` 调用的实例方法 `x.m(...)` 与关联函数 `T.f(...)` 各候选提供者（用户 `impl` 与内建方法同规则）须在形参个数、形参类型（候选类型自身按 `T` 还原后比较）、形参三态、`self` 有无与模态、泛型形参声明、错误通道与返回类型上逐位一致，任一不一致在调用点报 `E0345_TYPE_MISMATCH`（字面量实参不例外），并附一正一反两段完整可解析示例。
2. **[`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) `E0345`**：规范出处列补 `next/01 §3.3`；判定列末尾补“类型集约束形参上经 `T` 调用的方法 / 关联函数，各候选签名不一致（next/01 §3.3，`D298`，2026-11-28）”。运行 `node src/jenny.ts diag-sync`（幂等无写入），四个 `*-check` 全部零漂移。
3. **新增规范示例解析实测清单**（`lessons.md` 第 9 条）：
   - 正例（`next/01` §3.3 `sum_pair<T: A | B>`）：`jenny check` 退出码 `0`（5 顶层声明，54 AST 节点，0 诊断）。
   - 反例（`next/01` §3.3 `bad_param<T: A | B>` + `bad_self<T: A | B>`）：`jenny check` 退出码 `1`（6 顶层声明，88 AST 节点，解析零诊断，语义精确报 2 条 `E0345_TYPE_MISMATCH`：第 1 个参数类型 `i64` vs `i32`、`self` 模态 `mut` vs `self`）。

### 1.2 字段口径核对（交接单 §3，只核对不补写）

- 逐卷核查 `docs/design/specs/`（`core/`、`surface/`、`next/`）与 `P-17`：
  - `surface/02 §1.1` 第 6 条（`FV-6`，L51）仅在字段可见性条款中侧面提及类型集字段投影，规定任一候选字段不可见报 `E0519`；
  - `next/01 §3.3` 第 1 条仅写裸泛型形参禁访问字段（`E0339`），第 3 条仅列算符、字面量、方法调用与关联常量，**未写明**类型集约束形参允许访问各候选共有字段（缺字段报 `E0339`）以及各候选同名字段按 `T` 还原后类型须一致（不一致报 `E0345`，对应编译器 `call_sig.ts` `resolveTypeSetField`、`member_access.ts` `checkFieldAccess`、`D296` 与既有语料 `E0345-N368.jn`）。
- 按交接单 §3，经 `node tools/ledger_seq.ts alloc G 1 --task T-20261128-d298-typeset-sig-spec` 领号登记规范缺口 **`G-46`** 至 [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)，本单不扩范围补写规范正文。

### 1.3 语料矩阵与已有 `D296` 语料对照（交接单 §4）

新增 10 个独立文件（8 反例 + 2 正例，其中 `E0345-N423.jn` 为返工补齐的泛型形参声明比较隔离锁），一例一文件，不与既有 `D296` 语料重复：

| 维度 | 格说明 | 已有 `D296` 语料 | 本单新增语料 | 实测结果 |
| :--- | :--- | :--- | :--- | :--- |
| 反例 1 | 形参类型不同 + 字面量实参（[`h07f_d296_param_lit.jn`](../../design/archive/v0.2-acceptance-probes/2026-11-26_p29_tuple_step1_acceptance_probes/h07f_d296_param_lit.jn) 同构） | — | `E0345-N416.jn` | 单报 `E0345` |
| 反例 2 | `self` 模态不同 + `mut a: T` 调用（[`h07e_d296_mut_self.jn`](../../design/archive/v0.2-acceptance-probes/2026-11-26_p29_tuple_step1_acceptance_probes/h07e_d296_mut_self.jn) 同构） | `E0345-N366.jn`（只读 `a: T`） | `E0345-N417.jn`（`mut a: T`） | 单报 `E0345` |
| 反例 3 | 形参三态不同（`mut` vs 默认只读） | `E0345-N365.jn`（只读 vs `own`） | `E0345-N418.jn`（`mut` vs 只读） | 单报 `E0345` |
| 反例 4 | 错误通道不同（`! E1` vs 无错误通道） | — | `E0345-N419.jn` | 单报 `E0345` |
| 反例 5 | 返回类型不同 | **`E0345-N367.jn`**（`i64` vs `bool`） | 不重复加 | 既有覆盖通过 |
| 反例 6 | 具体类型实参 `n: i64` 传给 `i64` / `i32` 候选 | `E0345-N362.jn`（`W<i64>` vs `borrow V`） | `E0345-N420.jn` | 单报 `E0345` |
| 反例 7 | 关联函数 `T.f(...)` 形参类型不同（内建 `T.from_le_bytes` on `i32 \| i64`：`[4]u8` vs `[8]u8`） | — | `E0345-N421.jn` | 单报 `E0345` |
| 反例 8 | 内建方法候选不一致（`i32 \| i64` 上 `n.to_le_bytes()`：`[4]u8` vs `[8]u8`） | **`E0345-N369.jn`** | 不重复加 | 既有覆盖通过 |
| 反例（附，非独立锁） | 泛型与非泛型形参对照（`A.m<U>(self, u: U)` vs `B.m(self, u: i64)`）；注：撤回泛型形参声明比较后会被第 1 个形参类型比较（`U` vs `i64`）兜住，**不是泛型形参声明比较分支的独立锁** | — | `E0345-N422.jn` | 单报 `E0345` |
| 反例（返工补，独立锁） | 仅泛型形参声明不同（与留出探针 [`h06_generic_decl_isolated.jn`](../../design/archive/v0.2-acceptance-probes/2026-11-28_d298_typeset_sig_spec_acceptance_probes/h06_generic_decl_isolated.jn) 同构：`A.m<const N: i64>(self) -> i64` vs `B.m<U>(self) -> i64`，调用 `a.m<3>()`；非 `self` 形参、返回类型、错误通道全同） | — | `E0345-N423.jn` | 单报 `E0345`（撤回变异单独变红） |
| 其他既有 | 引用修饰（`borrow` vs `borrow(mut)`）、形参个数不同、字段类型不同 | `E0345-N363.jn`、`N364.jn`、`N368.jn` | 不重复加 | 既有覆盖通过 |
| 正例 1 | 各候选签名完全一致（用户实例方法 `step(self, o: i64)` + 内建关联函数 `T.from_le_bytes` on `i32 \| u32`） | `E0345-P99.jn`（无 `assert`、无关联函数） | `E0345-P106.jn`（`good()` 含 `assert`） | 零诊断 + `jrt` `good` 通过 |
| 正例 2 | 形参是候选自身类型（`fn m(self, o: A)` / `fn m(self, o: B)` 按 `T` 还原一致） | `E0345-P99.jn`（混排无 `assert`） | `E0345-P107.jn`（`good()` 含 `assert`） | 零诊断 + `jrt` `good` 通过 |

### 1.4 台账与回测清单更新

- [`docs/ledger/compiler.md`](../../ledger/compiler.md)：
  - `D298` 总览行状态更新为“待验收”，详情卡片状态轨迹末尾追加 `→ **已回填规范与语料，待独立验收**（T-20261128-d298-typeset-sig-spec）`；
  - 新增基线既有缺陷 **`D318`**（经 `ledger_seq.ts alloc D 1` 领号）：类型集用户 `impl` 关联函数 `T.f(...)` 未接入 `call_sig.ts`。
- [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)：新增规范缺口 **`G-46`**（经 `ledger_seq.ts alloc G 1` 领号）。
- [`docs/design/specs/tests/regression_catalog.md`](../../design/specs/tests/regression_catalog.md)：同步 §1 `E2` 与 `E16` 基线摘要（首轮 `2692 → 2701` 条，`run 2679/2679`；返工 `2701 → 2702` 条，`run 2680/2680`）。

---

## 2. 验证实测

以下均为本分支提交态实测结果（含返工后最终提交态 `8b3e2c4a` 实测）：

1. **四个 `*-check` + `diag-sync`**：
   - `diag-sync`：生成物已是最新，无写入（幂等）；
   - `grammar-check`：通过（四方一致，零漂移）；
   - `diag-check`：通过（144 码 / 28 别名 / 26 panic 名，一致）；
   - `attr-check`：通过（11 属性，一致）；
   - `builtin-check`：通过（56 类 / 3 错误 / 50 常量 / 352 方法，一致）。
2. **主回归与回测清单（返工后 `8b3e2c4a` 提交态实测）**：
   - `cd compiler && node tools/regress.ts`：**42 / 42 项通过**（总耗时 142.9s），其中 `E16` 规范语料 **`2702 条：run 2680/2680、gap 18、known 4`**（126/126 码全覆盖）；`E23` / `E24` 健全性缺陷 `0 / 0`；`E34` capability 跳过 `0`（2786 单元，接受 727）；`E42` `predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`；
   - `cd compiler && node tools/regress.ts --catalog`：**309 / 309 一致**；
   - 新增正例 `jrt` 实跑：`jenny run E0345-P106.jn --fn good`、`jenny run E0345-P107.jn --fn good` 均 `1/1 pass`。
3. **返工 `/tmp` 副本撤回变异实测（锁定 `call_sig.ts` 泛型形参声明比较分支）**：
   - 位置：`/tmp` 导出副本（`git archive HEAD` + 拷入 `E0345-N423.jn`，测后已删除，本工作树 `compiler/` 零改动）；
   - 变异前：`node tools/spec_corpus.ts --strict --only=E0345` **508/508 通过**，`jenny check E0345-N423.jn` 单报 `E0345_TYPE_MISMATCH`（`类型形参 T 的候选 A 与 B 的方法 m 的泛型形参声明不一致`）；
   - 变异态：将 `compiler/src/verify/decl_check/call_sig.ts` 用户方法分支的 `if (m0.typeParams.length !== mk.typeParams.length || m0.typeParams.some((tp, j) => tp.isConst !== mk.typeParams[j]!.isConst))` 整条改为 `if (false)`，`--only=E0345` **507/508**，**`E0345-N423` 单独变红**（实际 `-`，`jenny check` 零诊断通过）；同状态下 `E0345-N422` 仍报 `E0345`（`第 1 个参数类型不一致（U vs i64）`），实证 `N422` 不是该比较分支的独立锁；
   - 恢复后：`--only=E0345` **508/508 全绿**。
4. **影响面对比（`impact_scan` vs `origin/develop`）**：
   - 首轮默认门禁与 `--allow-vnext` 两遍均 **6394/6394 相同、0 意外变化**；返工轮仅新增 `E0345-N423.jn` 与文档，未改动编译器，提交后经 `preflight` 第 6 项 `impact_scan` 核验零意外变化。
5. **文档链接与预检**：
   - `cd compiler && node tools/docs_audit.ts`：核心文档失效链接 **0 个**；
   - `node tools/preflight.ts --task T-20261128-d298-typeset-sig-spec --base origin/develop`：返工提交后复验通过（退出码 `0`）。
6. **未跑项**：本单未修改检查器与 `jrt`，按交接单与实施 SOP §5 不要求运行 `fuzz`、`--full` 或 `--with-cli`。

---

## 3. 没做 / 交接

- 按交接单“不做什么”：未改动 `compiler/src/` 与 `compiler/runtime/`，未改类型集字段规则、`D86` 字面量逐候选规则或其他 §3.3 条款。
- 类型集字段访问与跨候选字段类型一致性规范缺口已登记为 `G-46`，待用户裁定后另单回填。
- 类型集用户 `impl` 关联函数 `T.f(...)` 编译器未接入问题已登记为 `D318`，留待后续编译器切片修复。

---

## 需留意事项（告知）

1. **新登记规范缺口 `G-46`（类型集字段访问口径）**：核对现行规范确认 `surface/02 §1.1 FV-6` 仅规定类型集字段可见性（`E0519`），`next/01 §3.3` 尚未写明类型集允许字段访问（缺字段 `E0339`）与跨候选字段类型须一致（不一致 `E0345`）；已按交接单 §3 领号登记 `G-46` 于 [`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)，本单未补写规范正文。
2. **新登记基线既有缺陷 `D318`（类型集用户 `impl` 关联函数未接入 `call_sig.ts`）**：核对 §4“关联函数 `T.f(...)` 形参类型不同”时实测发现，`call_sig.ts` `typeSetAssocFuncSig` 仅查 `BUILTIN_FUNCS`（内建关联函数），未接入用户 `impl` 关联函数（尽管 `member_access.ts:56` 已查 `pickProvider` 放行 `E0339`、`gen.ts:4270` 已生成 `emitTypeSetSwitch`）：对用户 `impl` 关联函数调用 `T.mk(...)`，值位置无论签名是否一致均报 `E0348_TYPE_NOT_PROVABLE`，语句位置 `fn g<T: A | B>() -> void { T.mk(1) }` 触发 `TyCoverageError` 内部崩溃。本单不改编译器，已领号登记 `D318` 于 [`compiler.md`](../../ledger/compiler.md)；本单 §4 关联函数反例（`E0345-N421.jn`）与正例（`E0345-P106.jn`）经内建关联函数 `T.from_le_bytes` 锁定现有行为。

---

## 流程摩擦

无
