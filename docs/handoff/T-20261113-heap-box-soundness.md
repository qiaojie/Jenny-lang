# T-20261113-heap-box-soundness：`heap T` 三项健全性缺陷修复（`D97`、`D98`、`D99`）

- **来自 / 交给：** claude-acceptance → claude-code（实施方由用户调度，可改派）
- **分支和起点：** 新分支 `D97`，从当前 `develop`（`83017241` 之后含本单的提交）拉出。与在途的 `S2.2-2` 都会改 `ownership_checker.ts`，后合入的一方处理冲突
- **必读：**
  1. [R15 台账](../tests/2026-11-06_r15_deferred_issues.md) `D97`、`D98`、`D99`
  2. [`P-28` 提案](../design/archive/v0.2-working-specs/proposals/explicit_deref_place_proposal.md) §1.4、附录 B.1、附录 E.4（只读这几节；提案本身未拍板，**不实现 `*expr`**）
  3. `core/02` §2.1、§2.3、§2.5、§3.1 第 4 条；`next/05` §4.1
  4. 探针：[`docs/design/archive/v0.2-acceptance-probes/2026-11-13_explicit_deref_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-13_explicit_deref_probes/README.md) 的 `01`～`06b`
- **结构设计卡：** 不适用

## 要做什么

### 第 1 批

1. **`D97`：`heap T` 进入非堆位置。** 验收线读代码的初步判断（请自己核实）：`decl_check.ts` 第 5782～5789 行的 `compatCo` 对 `heap T → 非引用类型` 无条件返回相容；`ownership_checker.ts` 的 `implicitStorageDeref` 只在只读与 `mut` 实参两处调用（第 2398、2410 行）。
   - 内层 `T` 与目标类型不相容（如 `heap Node → i64`）：报 `E0345`。
   - 内层相容（`heap Node → Node`）：报 `E0216`。要覆盖的位置：只读、`mut`、`own` 实参；`val` / `var` 初值；赋值右侧；`return`；结构体与枚举的字段初值；数组、元组元素。逐个位置补探针，不要只修探针命中的三处。
   - `heap dyn P → dyn P`、`heap fn → fn` 的现行擦除入口（`implicitStorageDeref` 开头的豁免）保持现状。
2. **`D98`：`heap T` 接收者的 `mut self` 不查冻结与预约。** `ownership_checker.ts` 第 2540～2544 行。让 `heap T` 接收者照常执行 `reserveConflict` 与 `checkFrozen`；`own self` 接收者在冻结期的行为一并核对（`core/02` §2.5 第 6 条）。视图冻结与窄化冻结两种表现都要报 `E0202`。
   - `placeMutable` 的豁免放在第 2 批的提交里改，便于分开做撤回变异。

### 第 2 批（`Q2` 已裁定为 A，2026-11-13，[提案附录 C](../design/archive/v0.2-working-specs/proposals/explicit_deref_place_proposal.md#附录-c拍板结论)；与第 1 批一起做，分开提交）

3. **`D99`：只读 `heap T` 绑定调 `mut self`。** 去掉 `receiverIsStar` 对 `placeMutable` 的豁免：默认只读形参与局部 `val` 上调 `mut self` 方法报 `E0106`（`heap dyn P` 接收者同判）。
   - 改 `sema/run_tests.ts` 第 156 行起与 `runtime/exec_tests.ts` 第 671 行起的两处旧断言。
   - `core/02` §2.5 第 3 条矩阵的 `heap` 列补“要求可变绑定”（B 级规范缺陷，已随 `Q2` 裁定）。
   - 影响面扫描单独列：除上述两处外，还有哪些 `.jn` / `.jni` / 内联测试串新增拒绝。

## 不做什么

- 不实现 `*expr`，不改文法，不改 `E0216` 的文案，不收紧 `if p is W.Wrap(u)` 这类被测位置（都属于 `P-28` 的 `S2.2b`）。
- 不改 `borrow` / `handle` 的规则（`S2.2-2` 的范围）。
- 第 1 批不新增诊断码。

## 需要先登记、不要自行择一的地方

- `next/08` 第 64 行 `E0216` 的触发条件写的是“传给 `: T` 形参”。本单按 `core/02` §2.3 第 2 条（“`E0216` 用一条‘存储跨越永远显式’封死全部位置”）要求绑定初值、返回位等也报 `E0216`。这是验收线的读法；如果你核对后认为这些位置该报 `E0345`，停下来登记，请用户裁定。注册表的触发条件措辞要随之更新（走 `diag-sync`）。

## 完成标准

1. 探针 `01`～`05a` 全部被 `check` 拒绝，码与上文一致；`05b`、`06b` 的现有报错不变。探针转成 `spec_corpus` 语料（先跑红再修）。
2. **影响面**：修复前后对全部 `.jn` / `.jni`（含 `library/`、`benchmarks/`、`compiler/tests/`）各跑一遍 `check`，列出新增拒绝的文件；每一个说明是真违例还是误拒。
3. 每个根因至少一刀撤回变异，门禁变红，记下变红的用例。
4. 导出副本上 `regress --full`、`--catalog` 通过；新种子 `fuzz.ts --n 3000`；补丁指标对起点的增减。
5. 每项修复标明根本解决还是临时补丁（`implementation_sop.md` §4.1）。

## 完成后

1. 建任务日志 `docs/log/tasks/T-20261113-heap-box-soundness.md`，在本文档末尾写“完成情况汇总”，都带 `Agent:`、`Task:` 标记，不推送。
2. 状态只写到“自检通过，待独立验收”，交 `claude-acceptance` 验收；通过后关闭 `D97`、`D98`、`D99`。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-11-13
- **结果：** `D97`、`D98`、`D99` 三项都做完。隐式脱壳在叶子兼容判定一处封死（内层相容 `E0216`、不相容 `E0345`，新增 `HeapUnbox` 转换标记，所有权检查器按实参位的判定退役）；`heap T` 接收者的 `mut self` 与栈值同判预约、冻结、可变绑定；`core/02` §2.5 矩阵已补；两处旧用例已改。
- **提交：** `8d9cc85f`（第 1 批）、`d722df35`（第 2 批）、`e78d096a`、`6c94a1c2`、`86762a87`（语料与收尾），文档提交在其后。
- **验证（`86762a87` 导出副本）：** `regress --full` 36 / 36，`--catalog` 一致，语料 887 → 940，交叉校验差异 0；`fuzz --n 3000 --seed 20261113` 健全性缺陷 0 / 0；补丁指标 S、F、T、R、W、K、G 全 0 增减；新增语料 53 条起点红 34 条；撤回变异 11 刀中 10 刀红、1 刀存活（M9，说明见日志 §5）；1570 个 `.jn` / `.jni` 前后对比：库、基准、`compiler/tests` 新增拒绝 0，仅 `docs/tests` 里的 6 个探针本身变红（都是真违例）。
- **没做 / 遗留：** 无缩减。新登记临时措施 `T8`（算符操作数入口，退役点暂定 `S2.2b`，待用户确认）；观察项 4 条（内建标量算符对 `heap` 操作数透明、`if p` 条件位新增 `E0216`、泛型实参误报消失、`push` 叠加两码）见日志 §7。`D100` 未动。
- **下一步：** 交 `claude-acceptance` 独立验收（盲测请包含 M9 对应的未知名位与算符站点）；通过后关闭 `D97`、`D98`、`D99`。
- **任务日志：** [`docs/log/tasks/T-20261113-heap-box-soundness.md`](../log/tasks/T-20261113-heap-box-soundness.md)

## 验收结论

- **结论：** 通过
- **Agent 和时间：** claude-acceptance，2026-11-13
- **依据：** [验收报告](../tests/2026-11-13_heap_box_soundness_acceptance.md)（基准 `d8e0d6c7`）。台账 `D97`、`D98`、`D99` 关闭；新增 `D101`、`D102`（起点已有，非本单引入）。临时措施 `T8` 的定性同意，退役点待用户确认。
