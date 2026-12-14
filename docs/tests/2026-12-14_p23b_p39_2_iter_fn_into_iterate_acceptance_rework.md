# 返工复核报告（第 3 轮）：`T-20261214-p23b-p39-2-iter-fn-into-iterate`（`P-23b v1.2` + `P39-2`）

- **验收线**：`claude-acceptance`（编排模式 `ACCEPTING`，复核返工轮 3，2026-12-14）
- **验收对象**：`570c252d`（merge-base `8cf01e03`）。返工代码提交是 `636ac3b67`，只改了 `compiler/src/backend/js/gen.ts` 和 `compiler/tests/c99/p23b_p39_2_iter_fn_tests.ts`。验收 worktree 起点 `30729d0d` 只比待验提交多了主控登记 fuzz 种子的那一笔
- **前序报告**：[首轮](./2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance.md)、[复核轮 1](./2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_rework.md)、[复核轮 2](./2026-12-13_p23b_p39_2_iter_fn_into_iterate_acceptance_rework2.md)
- **本轮依据**：用户决策 Q1 = A（第 3 轮返工，也是总上限内的最后一轮，要求改为“边界收拢”而不是单点修补），决策单 `docs/orchestrator/batches/B-20261214-p23b-p39-2/decisions/T-20261214-p23b-p39-2-iter-fn-into-iterate_Q1.md`
- **基线对照**：只读副本 `/tmp/jenny_orch_export_Y9ypjD`（merge-base，本轮没有读写它）。复测与变异都在 `/tmp` 下另行导出的副本里做，用完已删除
- **结论**：**已验收**。F5 已按用户要求的“边界收拢”方式根本修复。所有独立函数边界都改走同一个快照函数，iter fn 体和直联调用方体这两个展开边界也同步收拢。撤回变异 3 刀全部被新增的 `T20_12` 击杀，也全部被留出探针击杀。67 个留出探针全绿（含本轮新增 6 个）。本单健全性缺陷为 0。

---

## 1. 门禁事实（主控实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | ✅ 50/50（`E16x --full` 通过；E31 22 项通过；E50 85 项） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | `S=108(+6) F=45(+2) T=7(+2) R=214 W=171(+5) K=39(+6) G=13`。比上轮只多了 `K` +2，原因见 §2.3 |
| `impact_scan` | 预测外变化 0 处 |
| 新种子 fuzz `372486008` / `--gc-fault` `372486009` | 健全性缺陷 0、GC 审计缺陷 0、R5b 0 |
| `formal_check` | 未跑（未触及 `formal/`） |

实施方返工汇总里报的数字（61/61 探针、`c99_diff --full` failed=0、T20 12/12、`verify` 50/50）与主控事实、本次复测都对得上。

## 2. F5 复核：边界收拢

### 2.1 修法

`gen.ts` 新增一对函数 `pushFreshFnBoundary()` / `popFnBoundary()`（约 686～718 行）。进入函数边界时，一次性保存并清空这 6 项状态：`scopes`、`loops`、`fn`、`iterExpandStack`、`hoistedYBodyStack`、`iterInlineDepth`；离开时原样还原。以前闭包只保存前 3 项，F5 就出在这里。

全部 7 个独立函数边界都改用这对函数，并且都放在 `try … finally` 里还原：

| 边界 | 位置（约） |
| :--- | :--- |
| `emitImplConst`（impl 常量） | 1892 |
| `emitConst`（常量缓存函数） | 1927 |
| 关联类型绑定 `AssocTypeBinding` | 2225 |
| 顶层函数 / 方法 `emitFn` | 2336 |
| 闭包 `closure()` | 2812 |
| 蓝图断言 | 3077 |
| 结构体 invariant 辅助函数 | 6543 |

在 iter 展开内部，另外收拢了两个展开边界：

- **进入 iter fn 体时**，把 `hoistedYBodyStack` 置空（4477 行）。这样外层调用方的外提体不会劫持 iter fn 自身 `while` / `for` 的 `break` / `continue`。
- **m=1 直联发射调用方循环体时**，切回调用方的外提栈（4573 行），发射完再换回 iter fn 一侧（4614 行）。`finally` 里统一还原（4632 行）。

### 2.2 有没有漏掉的边界

- 用 grep 查了 `gen.ts` 里所有发射函数体的位置：`this.open(\`function …\`)` 共 6 处，加上 `closure()` 生成的 `$fn` 函数，一共 7 处，都已改用新函数。
- 剩下的 `(() => { … })()` 都是编译器自己生成的 `throw J.Unrunnable` 或类型字典辅助代码，里面不含用户代码。
- 已经没有直接写 `this.fn = null`、`scopes.splice(0)`、`loops.splice(0)` 的旧式写法。
- 展开内部剩下的 `this.fn` / `scopes` / `loops` 切换（4475～4631 行）是展开自身的作用域切换，属于设计如此。

**性质：根本。** 一个函数边界只对应一个快照入口，不再按语法形状逐处修补。今后新增展开上下文状态时，只要写进快照函数，所有边界就自动隔离。

**C99 侧**：展开上下文挂在每个函数自己的 `ActiveFnState` 上，外提体（`yBodyState`）和闭包体都新建 `ActiveFnState`，结构上天然隔离。本轮新增的探针在 C99 上全部正确，ASan 干净，这也印证了这一点。

### 2.3 `patch_census` 的 `K` +2

`K` 统计类上的可变成员字段。这次 +2 是因为 `iterExpandStack`、`hoistedYBodyStack` 从 `readonly` 改成了可变字段，快照函数要整体替换它们，所以计数器才把它们算进去。这不是新增的旁路传信状态，两者现在都由统一快照管理，可以接受。

### 2.4 实施方的边界矩阵测试 `T20_12`

用例组织为 {闭包、嵌套 iter、外提体、直联体} × {`return`、`raise` / `?`、`break`、`continue`}，在 jrt 和 C99 两端对拍，C99 开 ASan/UBSan，期望值 2177。

我逐行手算核对了注释里的分项：`row_closure` 129、`row_nested_ret` 1113、`row_hoisted` 621、`row_direct` 314，与总值一致。矩阵还覆盖了：

- iter fn 体内闭包；
- 外提体内的 f64 闭包和可失败闭包；
- 直联体内闭包；
- 外提体内嵌套“自带 `while` `break` / `continue` 的单 yield iter fn”；
- 外层多 yield、内层单 yield 时，内层调用方体执行 `continue :outer` / `break :outer` / `return` / `raise` / `?`。

覆盖面符合 Q1 决策的要求。

## 3. 撤回变异（`/tmp` 导出副本，用完删除）

| 编号 | 变异 | `T20_12` | 留出探针 |
| :--- | :--- | :--- | :--- |
| MJ | `closure()` 退回只隔离 scopes / loops / fn，`iterExpandStack`、`hoistedYBodyStack`、`iterInlineDepth` 继承外层（即 F5 原状） | ✅ 击杀（`SyntaxError: Undefined label 'L_iter_41'`） | ✅ 7 个击杀：`h22`、`h23`（jrt 得 4）、`h25`、`h27`、`h28`、`m09`、`m11` |
| MK | 删掉“进入 iter fn 体时置空 `hoistedYBodyStack`” | ✅ 击杀（jrt 返回 2002，期望 2177） | ✅ `h26` 击杀（jrt 返回 303，期望 2007） |
| ML | 删掉“m=1 直联发射调用方体时切回调用方外提栈” | ✅ 击杀（`Undefined label 'L_iter_714'`） | ✅ `h29` 击杀（`Undefined label 'L_iter_13'`）。注：本轮最初 66 个探针都没击杀 ML，于是补了 `h29` |
| ME（首轮，回归核对） | D476：`ensureOwnDrainHelper` 剩余元素析构下界从 `p->cur` 改成 `p->len` | ✅ 仍被 `T20_3`（ASan 退出码 99）、`T20_4`（`LIVE_ALLOCS=2`）击杀 | — |

实施方自报的 3 刀（M5a、M5b、M5c）与 MJ、MK 大致对应。ML 是本轮独立补的一刀，同样被击杀。

## 4. 留出探针（与前几轮同目录）

本轮新增 `h25`～`h29`、`m11`，合计 **67 个，全部通过**。前三轮的 61 个全部通过，其中复核轮 2 失败的 `h22` 双端得 6，`h23` 双端得 25，`m09` 双端得 576。新增探针的期望值都是手算的。

| 探针 | 内容 | 结果 |
| :--- | :--- | :--- |
| `h25` | 多 yield 外提体内定义闭包，闭包体自身有两层多 yield 外提循环，带 `continue :lp` / `break :lp` | ✅ 双端 73 |
| `h26` | 自带 `while` `break` / `continue` 的多 yield iter fn 嵌在外层多 yield 外提体内，调用方体执行 `continue` 与 `break :outer` | ✅ 双端 2007 |
| `h27` | iter fn 体内闭包含 `while` `continue` 和 `raise` / `?`，该 iter fn（多 yield）在外层多 yield 外提体内被调用 | ✅ 双端 33 |
| `h28` | 直联体内闭包含外提循环并从中 `return`；外提体内闭包含直联循环并从中 `return` | ✅ 双端 703 |
| `h29` | 多 yield 外提体内嵌单 yield 直联循环，直联调用方体执行 `continue :outer` / `break :outer` / `return` | ✅ 双端 512121426 |
| `m11` | 跨模块：`a.twice`（多 yield，体内闭包含 `while` `break` / `continue`，调 `a` 的私有 fn）在 main 的多 yield 外提体内展开，外提体内另有闭包再展开 `a.twice`，带 `break :outer` | ✅ 双端 915 |

正例全部是 jrt 与 C99 结果一致，C99 开 ASan/UBSan/LSan，`auditAlloc` 零活块。

## 5. 修复性质与铁律 5 收口

| 项 | 性质 | 依据 |
| :--- | :--- | :--- |
| F1（首轮） | 根本 | 复核轮 1 已核；本轮并入统一快照后，探针 `h19`～`h21` 仍然全绿，同一区域的撤回变异 ML 被 `T20_12` 和 `h29` 击杀 |
| F2 / F3（首轮） | 根本 | 复核轮 1 已核，本轮回归无变化 |
| F4（复核轮 1） | 根本 | 复核轮 2 已核；本轮 `m08`、`m09`、`m11` 的 C99 多 TU 仍然正确 |
| F5（复核轮 2） | **根本** | 见 §2：用统一函数边界快照取代逐处修补 |
| D476 | **根本** | 首轮已在基线上复现并核实修法；`ensureOwnDrainHelper` 自首轮以来没有改动，ME 本轮仍被击杀 |

三轮返工暴露的同类问题（展开上下文在嵌套边界上的记账）已在 jrt 侧收拢到一个入口，C99 侧本来就是按函数挂载的。本轮没有发现新的同类问题，铁律 5 的复发链就此终止。本单没有临时补丁，也没有新增 `TEMP` 标注。

## 6. 台账与提案回写（本轮执行）

- `docs/ledger/compiler.md` D476：在状态轨迹末尾追加“已验收（根本）”，总览行状态改为“已验收”。
- `P-23b` 提案文件最新状态行追加“已验收”。**提案总表 README 的 `P-23b` 一行没能回写**：验收线写入守卫 `tools/orchestrator/accept_rules.ts` 的 `proposalStatusOnlyViolation` 只认 `| **P-数字** |` 形式的行，正则是 `P-\d+`，带字母后缀的 `P-23b` 不在其中，pre-commit 钩子因此拒绝。验收线不能改 `tools/`，也不应绕过钩子，所以把这一格留给收口的人补写（见“流程摩擦”）。
- `P-39` 提案文件最新状态行和总表行都追加“本单部分已验收”。本单只落地 `P39-2`；`P39-1`、`P39-3` 之前已经验收。
- `docs/plan/todo.md` 里没有本单专属的 `- [ ]` 行（第 36 行是整条 Wave 2B 主线），所以不勾选。

## 需留意事项（告知）

1. **F5 已用边界收拢的方式根本修复**：7 个函数边界共用一个快照入口，撤回变异 3 刀全部被测试和留出探针双重击杀。
2. **`patch_census` 的 `K` +2 只是计数口径变化**：两个展开栈从 `readonly` 改成了可变字段，不是新增的旁路状态。
3. **留出探针的盲区教训**：撤回 m=1 切回调用方外提栈（ML）这一刀，最初 66 个留出探针都没有击杀，只有实施方的 `T20_12` 能击杀。本轮补了 `h29`。这说明“直联体嵌在外提体内再跳转到外层”这种组合以前没有覆盖，今后写同类探针时要把它列进边界矩阵。
4. 首轮报告“需留意事项”第 2～6 条仍然有效：
   - String 字段双 `yield own` 合乎规范；
   - `MAX_ITER_INLINE_DEPTH` 的计数口径建议在规范里补一句；
   - 提案总表 P-39 行此前被整体改写过；
   - `c99_diff --full` 不在 `regress --full` 里；
   - 32 位只核对了代码生成。

## 流程摩擦

1. **验收线写入守卫不认带字母后缀的提案编号**：`tools/orchestrator/accept_rules.ts` 第 137 行 `proposalStatusOnlyViolation` 判断 README 提案行用的是 `/^\|\s*\*\*P-\d+\*\*\s*\|/`，`P-23b`、`P-29b` 这类带字母后缀的编号行会被当成越界。结果是验收线按交接规则回写 `P-23b` 总表状态时，被 pre-commit 钩子拒绝。本轮只回写了提案文件里的状态行，总表 `P-23b` 一行需要合入时由主控或用户补上 `→ **已验收（报告 2026-12-14_p23b_p39_2_iter_fn_into_iterate_acceptance_rework.md）**`。建议把正则放宽为 `P-\d+[a-z]?`。
