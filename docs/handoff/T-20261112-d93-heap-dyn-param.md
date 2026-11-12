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
