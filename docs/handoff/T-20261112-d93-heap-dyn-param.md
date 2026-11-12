# T-20261112-d93-heap-dyn-param：`heap dyn` 作形参的误报与向下转型的剩余项（`D93`、`D92` 保留项）

- **来自 / 交给：** claude-acceptance → claude-code
- **分支和起点：** 新分支 `D93`，从当前 `develop`（`e5bdd5d`）拉出；现在就可以开工（与合流任务不冲突，改动只在 `decl_check.ts`；合流后由后合入的一方处理）
- **必读：** [T6 验收报告](../tests/2026-11-12_s2_1c_t6_acceptance.md) §7.3、§7.4；[R15 台账](../tests/2026-11-06_r15_deferred_issues.md) `D92`、`D93`；`next/01` §2.3；`core/03` §3（`heap dyn` 擦除入口）
- **结构设计卡：** 不适用

## 要做什么
1. **`D93`（误拒）**：`fn f(d: heap dyn Show)`，局部 `val d: heap dyn Show = new heap Circle { r: 6 }` 后 `f(d)` 报 `E0203`“视图值不得擦除进 `heap dyn`”。验收线读代码的初步判断（请自己核实）：`decl_check.ts` 约 2127 行 `rejectHeapViewErasure` 把实参类型外层的 `heap` 剥掉后看内层，`heap dyn Show` 剥成 `dyn Show`，而栈 `dyn` 是视图，于是误判。已经是 `heap dyn` 的值不是擦除入口，应按原类型传递。同类路径：只读、`mut`、`own` 实参；返回值；绑定初值；字段；`heap fn`、`gc dyn` 同理核对。
2. **`D92` 保留项**：`heap dyn Show` 上 `if d is i64(x)`（内建或标量作向下转型目标）未判 trait 实现。按用户裁定，不实现该 trait 报 `E0345`；内建类型、标量、数组、元组同判（它们可以有 trait `impl`，用既有的 `satisfiesTrait`）。

## 不做什么
- 不改向下转型的其它规则（已按 T6 验收）。
- 不扩大到 `dyn` 的其它擦除规则。

## 完成标准
- 报告 §7.4 的程序 `check` 零诊断、`run` 断言取到正确值；成对的反例（真的把视图擦进 `heap dyn`）仍报 `E0203`。
- 每个根因至少一刀撤回变异，门禁变红；G4：导出副本上 `regress --full`、`--catalog`；新种子 `fuzz.ts --n 3000`；补丁指标。

## 完成后
1. 补全任务日志 `docs/log/tasks/T-20261112-d93-heap-dyn-param.md`，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记。
2. 状态只写到“自检通过，待独立验收”。下一步交 `claude-acceptance` 验收；关闭 `D92`、`D93`。

---

## 完成情况汇总（claude-code，2026-11-12）

**状态：自检通过，待独立验收。** 提交 `968cded8`（`feat(compiler)`，分支 `D93`）；任务日志：[`docs/log/tasks/T-20261112-d93-heap-dyn-param.md`](../log/tasks/T-20261112-d93-heap-dyn-param.md)。

**做完的：** `D93`——`rejectHeapViewErasure` 对外层是 `heap` / `gc` 且内层是 `dyn` 的值直接判“不是视图”（先前剥壳后把 `dyn` 当栈视图），改一处，实参 / `return` / 绑定 / 字段 / `heap?` 各入口一并好；`D92` 保留项——向下转型的 trait 实现判定从“已声明的结构体 / 枚举”放宽到“能解析为已声明或内建类型”（复用 `satisfiesTrait`），`is` / `match` / 栈 `dyn` / 泛型内建各入口报 `E0345`。语料 +5（`E0203-P6` / `N8`，`E0345-N149` / `N150` / `P49`），821 → 826 条。

**提交态实测（导出副本）：** `regress --full` 36 / 36（交叉校验差异 0），`--catalog` 309 = 309，新种子 `20261701` `fuzz.ts --n 3000` 缺陷 0 / 0，补丁指标对起点增减 0；先红 4 条；撤回变异两刀（D93 早返回、D92 放宽）各红 2 条。修法性质：根本 2、补丁 0、临时措施 0。

**没做（交接）：** 没推送；`jrt` 对标量作向下转型目标不命中（新发现，日志 §6，请验收线核实后登记）；E15 / E34 / E36 基线行未动（`develop` 上本来是旧值，与 `S2.2` 合流时按实测重写）。下一步交 `claude-acceptance` 验收，关闭 `D92`、`D93`。

## 验收结论

- **结论：** 通过
- **Agent 和时间：** claude-acceptance，2026-11-12
- **依据：** [验收报告](../tests/2026-11-12_d93_acceptance.md)（基准 `0e3ea4fa`）。台账 `D92`、`D93` 关闭。

