# 复核报告：`T-20261205-slice-c-1-solver-core`（切片 C-1 返工复核）

- **验收线：** `claude-acceptance`（编排批次 `B-20261205-slice-c-solver` 第 1 / 4 单，返工第 1 轮复核）
- **验收对象提交：** `4102edc4`（返工实现 `87803a91` + 日志 `33195154` / `ab7ac37a`；相对 merge-base `1182a735` 改动 15 个文件，相对上一轮验收 `0ec626e5` 改动 11 个文件，编译器部分只有 `solver.ts`、`solver_tests.ts`）
- **上一轮报告：** [`2026-12-05_slice_c_1_solver_core_acceptance.md`](./2026-12-05_slice_c_1_solver_core_acceptance.md)（退回返工：B1 数值叶子记账漏项，B2 自引用绑定导致栈溢出，B3 单测漏锁）
- **留出探针：** [`2026-12-05_slice_c_1_solver_core_probes/solver_probes.ts`](../design/archive/v0.2-acceptance-probes/2026-12-05_slice_c_1_solver_core_probes/solver_probes.ts)（沿用首轮目录；复核轮在同一脚本追加 `H14`～`H20`）
- **结论：** **已验收**（返工修复合格，属根本修法；健全性缺陷 0）

---

## 1. 门禁事实（主控在导出副本上实测，照录不重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 47/47（42 项复用 PREFLIGHT `1058105e`；`E16x` 本次实跑：3115 条 × 6 遍，差异 0，1513.8 秒）；`E47` 39 项全部通过；`E37` 16 项一致；`E38` 3 个探针都在阈值内 |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S 78 / F 28 / T 9 / R 264 / W 128 / K 45 / G 12（+1）`，与首轮相同，返工没有新增补丁指标 |
| `impact_scan` | 可比文件 8132 个，预测外变化 0 |
| 新种子 `fuzz` | 种子 `464971001`，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（没有触及 `formal/` 触发路径） |

验收线自跑：`node compiler/tests/sema/solver_tests.ts` 39/39 通过；留出探针 20 格全部符合（下文 §3）。

### 1.1 实施方返工数字核对

| 实施方自报 | 核对 |
| :--- | :--- |
| `solver_tests` 39/39 | ✅ 验收线实跑一致；主控 `E47` 也是 39 项 |
| 留出探针 13/13 | ✅ 验收线实跑首轮 13 格全部符合 |
| `regress` 47/47、`--catalog` 314/314 | ✅ 与主控事实一致 |
| `patch_census` 仍只有 `G +1` | ✅ 与事实块一致 |
| 撤回变异 `M1-1`～`M1-4` + `V6` 全红 | ✅ 验收线在 `/tmp` 副本复现 `M1-1`、`M1-2`、`M1-3` 和 `V6`（即本报告 `R4`），都变红 |
| `solver_diff` 全 6 集 10,971 单元差异 0 | 未重跑；这次返工没有改 `solver_diff.ts`，首轮已端到端验证过它能检出差异 |

---

## 2. 返工修复逐项审阅与修法性质

| 项 | 修法 | 性质 |
| :--- | :--- | :---: |
| **B1** 数值叶子记账 | `InferVarKind` 的 `int` / `float` 带上 `numVars`。`int ⊔ int`、`int ⊔ float`、`float ⊔ float` 不再把一方链接到另一方，而是新分配一个合并根，`numVars` 取两边叶子的并集。新增 `bindNumericClassToFixed`，对等价类里的每个叶子调用 `bindNumericVarToFixed`；`applyCompat` 和 `unifyFreeWithOther` 下推具体类型时都走这个函数 | **根本**：等价类自己记录全部叶子，规则 N.1 / N.2 对每个叶子统一处理，没有按语法形状特判 |
| **B2** `InferNullable` 分支 | 分支开头先做 occurs check。为等价类的全部数值叶子新建一个独立的内层数值类，再和 `other.inner` 合一，原根置为 `solved(InferNullable(innerJ))`。各数值叶子改链到内层类，并记下 `pendingNullLiftTo`，`commitSession` 据此补挂 `NullLift` | **根本**：去掉了“用已链接到自身根的叶子作种子”这个成环根因。`pendingNullLiftTo` 是会话内 `VarNode` 字段，随会话销毁，不是跨语句旁注表，`K` / `T` 都是 +0 |
| **B3** 单测 | 交换律 / 结合律用例改为在 `commitSession` 后逐叶子比较 `ty` / `coerce`；`H01` / `H02` / `H09` / `H12` / `H13` 收进单测；补上 `applyCompat` want 侧循环约束用例 | 测试加固 |
| `V6` | `applyCompat` want 侧的 `occursIn` 移到 `isFullyConcrete` 判断之前 | 根本 |
| 项 4 | 删除死代码 `protectedNumVars`，注释说明合入 `?opt_*` 的叶子都处于 link 态 | 清理 |

首轮行号已失效，实施方在任务日志 §4 按 `87803a91` 重新回填了防线行号。抽查 `FC-1`、`FC-3`、`FC-5` 的落点，都存在。

---

## 3. 留出探针（`solver_probes.ts`，20 格：符合 20，不符 0）

| 格 | 构造（复核轮新增 `H14`～`H20`，专攻返工新增的合成合并根、内层数值类和 `NullLift` 补挂） | 实测 | 结论 |
| :-: | :--- | :--- | :-: |
| H01～H13 | 首轮 13 格（含首轮 4 格不符：H01 / H02 / H09 / H12） | 全部符合。H13 由首轮的“`E0312`，外壳 `<opaque>?`”变为“零诊断，外壳 `i64?`”（见告知第 2 条） | ✅ |
| H14 | `[300, 1, 2, null]` 的 24 种顺序进 `u8?`：合成合并根带着首个叶子的 `litExpr`，不得重复做范围校验 | 24 种顺序都只报 `E0313` ×1 | ✅ |
| H15 | `[300, 1, 2]` 的 6 种顺序进 `u8`（不含 null） | 都是 `E0313` ×1，叶子注解与顺序无关 | ✅ |
| H16 | `[1, 2.5, 3]` 的 6 种顺序进 `f32`（`int ⊔ float` 合成根） | 零诊断，3 个叶子都是 `f32`，没有 `NullLift` | ✅ |
| H17 | `[1, 2] ⊔ InferNullable(?T)` 后再进 `i64?`（两种顺序；非可空数值类走 B2 分支） | 零诊断，两个叶子都是 `i64` + `NullLift` | ✅ |
| H18 | `[1, 2.5, null] ⊔ InferNullable(?T)` 后再进 `i64?`（6 种顺序） | 都只报 `E0313` ×1，没有 `E0312`，没有崩溃 | ✅ |
| H19 | `[300, 1, null] ⊔ InferNullable(?T)` 后再进 `u8?`（6 种顺序） | 都只报 `E0313` ×1，没有崩溃 | ✅ |
| H20 | 没有外部期望时 `[1, null] ⊔ InferNullable(?T)`（两种顺序） | 都不崩溃，两种顺序结果一致：零诊断，`1` 为 `i64` + `NullLift`，`null` 为 `i64?` | ✅ |

---

## 4. 撤回变异（在 `/tmp` 副本上做，每次只改一处，测完已删除）

| 刀 | 变异内容 | 结果 |
| :-: | :--- | :--- |
| R1（B1） | `int ⊔ int` 恢复为“把 `rB` 链接到 `rA`” | ✅ 变红：单测报“结合律逐叶子注解不一致 `(int,int,i64?)`”；探针 3 格不符 |
| R2（B2） | 内层合一的种子恢复为 `mVars[0]` | ✅ 变红：单测失败，探针 5 格不符 |
| R3 | `commitSession` 不再补挂 `pendingNullLiftTo` | ✅ 变红：单测失败，探针 2 格不符 |
| R4（V6） | `applyCompat` want 侧 occurs check 改为 `if (false)` | ✅ 变红：单测“want 侧循环约束”失败（探针不涉及这条路径） |
| R5 | `InferNullable` 分支内层合一之后的第二道 occurs check 改为 `if (false)` | ⚪ 仍绿，属等价变异：分支开头已经检查过 `r` 是否出现在 `other` 里，内层类是新建的，`wrapped` 不可能再包含 `r`，第二道检查是冗余防御 |
| M1-1 / M1-2 / M1-3（复现） | 同首轮 | ✅ 都变红 |

---

## 5. 结论

**已验收（根本）。** B1、B2、B3、V6 和项 4 都已修复，修法属根本；首轮 4 格不符的探针全部转为符合，复核轮新增 7 格也全部符合。撤回变异中 R1～R4 精准变红，R5 是等价变异。主控门禁全绿，健全性缺陷 0。本单交接单没有点名台账或提案，`docs/plan/todo.md` 里没有 C-1 单独的待办行（只有批次级 C-1～C-4 条目），所以本轮不改台账、提案和待办。

---

## 需留意事项（告知）

1. 本单没有关闭也没有新登记任何台账；首轮的 B1 / B2 是本单引入的问题，本轮已修复。
2. H13 的语义发生了变化：`?opt_int` 遇 `InferNullable(?int)` 的结果，从首轮的“`E0312`，外壳 `<opaque>?`”变为“零诊断，外壳 `i64?`”。设计卡表 1 没有列出这一格，实施方在任务日志 §6 第 2 条写明了这个口径（H20 同理）。C-2 接入四壳时，需要用 `solver_diff` 和基线对照确认这个口径与现行检查器一致，不一致就登记白名单或请用户裁定。
3. `commitSession` 的写入顺序：先写 slot 的 `coerce`（含 `pendingNullLiftTo` 补挂的 `NullLift`），后写 `pendingCoerces`。如果某个叶子同时有非空的叶子级转换链（例如字面量擦除到 `dyn` 的 `ToDyn`）又走过 B2 分支，后写的 `pendingCoerces` 会盖掉补挂的 `NullLift`。目前没有构造出合法的触发程序，求解器也还没接入生产流程；建议 C-2 接入时把这两处合并成一处写入。
4. `InferNullable` 分支里第二道 occurs check 是冗余防御（R5 等价变异），保留无害。
5. 首轮告知第 2、3 条（`solver_diff` 没覆盖 `check.ts:2174` 这条路径；`fuzz.ts --emit-units` 在 `--gc-fault` 档下生成的单元序列与真实运行不同）仍然成立，留给 C-2 及以后处理。

## 流程摩擦

无。
