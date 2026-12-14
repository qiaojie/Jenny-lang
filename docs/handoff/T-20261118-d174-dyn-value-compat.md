# T-20261118-d174-dyn-value-compat：`dyn Trait` 值进入非 `dyn` 位置，以及 `dyn` 的 `==`（D174）

- **来自 / 交给：** claude-acceptance → claude-code（用户 2026-11-18 确认）
- **分支和起点：** 排在 `D176` / `D177` 验收之后（用户 2026-11-18 定 `D175`、`D176` / `D177` 先修），从 `develop` 的最新提交拉新分支 `D174`，起点写进日志。
- **依据：**
  - 台账 [`D174`](../tests/2026-11-06_r15_deferred_issues.md)；
  - [D172 验收报告](../tests/2026-11-18_d172_acceptance.md) §2、§6，探针 [`e14_dyn_into_i64.jn`](../design/archive/v0.2-acceptance-probes/2026-11-18_d172_acceptance_probes/e14_dyn_into_i64.jn)、[`e15_dyn_eq.jn`](../design/archive/v0.2-acceptance-probes/2026-11-18_d172_acceptance_probes/e15_dyn_eq.jn)；
  - next/01 §2（`dyn` / `heap dyn` / `gc dyn` 三态胖指针、7 类擦除入口）；
  - core/01 §1.4（兼容位置）；
  - P-07 附录 B.6（指针 `==` 总原则）。

## 用户已定（2026-11-18）

- **`dyn Trait` / `mut dyn Trait` 不提供 `==`。** 它们是借用胖指针，按指针 `==` 总原则不提供内容比较。`dyn == dyn`、`dyn != dyn` 报 `E0339`，提示改为比较方法返回值。
- `gc dyn Trait` 随 `S2.4` 按总原则另行处理，本单不碰。

## 现象

`fn f(c: dyn Tr) -> i64 { val y: i64 = c; return y + 1 }`，`main` 中调用 `f(s)`（调用处擦除）。检查器零诊断，`jrt` 报 `illtyped`（rec 不能定型为 i64）。实施方日志另列了 `y = c`、`y += c` 两种写法。`c == d` 零诊断，`jrt` 能跑。

## 要做什么

1. **先查规则：**
   - 在 next/01 §2 与 core/01 §1.4 里找到 `dyn Trait` 值能流向哪些位置：只能进 `dyn` 位置，不能向下转成具体类型，也不能进标量或其他类型位置。
   - 定位 `compat` 对不带 `heap` 的 `TypeDyn` 为什么放行，例如是否被当成未知类型。
   - 写清这是**根本修复**还是临时措施。预期是在 `compat` 的唯一定义处修，属于根本修复。
2. **先写用例跑红：**
   - **反例：** `dyn Tr` 进入以下位置，报 `E0345`：
     - 局部绑定、赋值；
     - `return`；
     - 实参（形参为具体类型）；
     - 结构体字段；
     - 数组元素；
     - `T?` 位置；
     - 泛型形参 `<T: Tr>`（若规范不允许擦除态回到泛型）。
   - **`mut dyn Tr`：** 同上，各一条。
   - **`==`：** `dyn == dyn`、`dyn != dyn`、`dyn == 具体值`、`mut dyn == mut dyn`，报 `E0339`。
   - **正例：** `dyn Tr` 传给 `dyn Tr` 形参；`mut dyn` 降为只读 `dyn`（若规范允许）；具体值擦除进 `dyn` 的 7 类入口；调用 `c.t()`。
   - **`heap dyn`：** `heap dyn Tr` 进 `i64` 位置现在报 `E0216`，作守卫。
3. **修复后**，按规范的类型类别核对 `compat` 对其他“擦除态”类型有没有同类放行。至少包括 `TypeFn` / `heap fn` 与类型集的 `<opaque>`。结论写进日志，不在本单修的另行登记。
4. **影响范围：** 跑 `impact_scan`，确认 `library/`、`benchmarks/`、语料中没有新拒绝的合法程序，逐条列出新增拒绝。

## 完成标准

- 探针 `e14` 报 `E0345`，`e15` 报 `E0339`；
- `regress` 全绿，`--catalog` 一致，E23、E24 健全性缺陷 0；
- 撤回变异：`compat` 一刀、`==` 一刀，都要变红。

## 完成后

写任务日志 `docs/log/tasks/T-20261118-d174-dyn-value-compat.md`，在本文末写“完成情况汇总”；台账 `D174` 改为“已修，待独立验收”。提交带 `Agent:`、`Task:` 标记，不推送。

## 完成情况汇总（`claude-code`，2026-11-18）

**状态：自检通过，待独立验收。** 分支 `D174`，起点 `85757488`，实现提交 `d5163630`；详见[任务日志](../log/tasks/T-20261118-d174-dyn-value-compat.md)。

- **完成标准：** `e14` → `E0345`、`e15` → `E0339`；`regress` 38 / 38、`--catalog` 一致、E23 / E24 缺陷 0 / 0；撤回变异 3 刀（`compat` 一刀、`==` 一刀、字面量左操作数一刀）都变红。
- **修法性质：** 根本 2 项（`compatCo` 删去 `act` 为栈 `dyn` 的无条件放行；D144 的比较判定 `judge` 补 `TypeDyn` 类）；补丁指标增减全为 0；`impact_scan` 新增拒绝只有 `e14`、`e15`。
- **偏离交接单一处（请验收线确认）：** `heap dyn` 进 `i64` 由 `E0216` 变为 `E0345`——内层 `dyn` 与 `i64` 不相容，按 D97 判序是 `E0345`，和 `heap S → i64` 一致；守卫改为 `E0345-N291`（日志 §6）。
- **第 3 条同类扫描：** `fn` / `heap fn` / 闭包 / 类型集 `<opaque>` 没有同类放行；同类的另一半是栈 `dyn` 传给另一 trait 的 `dyn`（`D182`，规范没写，待裁定），另发现与 `dyn` 无关的 `!` 操作数不判 `bool`（`D183`）。
- **规范落字：** next/01 §1.2、core/01 §1.4、next/08 `E0339` / `E0345` 行各补一句；四个 `*-check` 通过。
- **没做：** `D182`、`D183`；`gc dyn` 随 `S2.4`。
