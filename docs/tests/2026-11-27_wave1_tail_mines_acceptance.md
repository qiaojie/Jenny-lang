# T-20261127-wave1-tail-mines 独立验收报告（首轮）

- **验收线：** claude-acceptance（编排批次 `B-20261127-wave1-tail-mines`，`ACCEPTING`）
- **验收对象：** `c3989f57`（主控对齐 `origin/develop` 后的合并提交；相对 merge-base `90396617` 改动 50 个文件；实现提交 `98d24041`、`2d399b61`、`ec93e580`、`aea075bf`）
- **基线对照：** merge-base 只读副本 `/tmp/jenny_orch_export_ZueKwU`
- **留出探针：** [`2026-11-27_wave1_tail_mines_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/)（`run_probes.sh [基线根目录]` 一键复跑）
- **结论：退回返工**（`D304` 的检查器扩修引入 1 个健全性缺陷：守卫根 `var` 重赋值后清掉域锁，经函数调用派生的副本存活时 `drop` 所属 `BumpArena` 被放行，`jrt` 报 `[UAF]`；基线对同一程序报 `E0202`。`D305` + `D299`、`D306` 两组本身合格）

## 1. 门禁实测（主控在导出副本上的确定性实测，照录）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 41 / 41（E16 规范语料 2540 条，run 2511/2511；E23 / E24 健全性缺陷 0 / 0；E16x 交叉校验 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S 54（+2）`、`F 22`、`T 7`、`R 285（-2）`、`W 112`、`K 38`、`G 9` |
| `impact_scan` | 可比文件 5915 个；预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `719674001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |

**实施方自报数字核对（铁律 7）：** 任务日志报 `regress` 41/41、E16 2540 条 run 2511/2511、E2 144 码、E26 56 类 / 352 方法、E23 / E24 0 / 0，与主控事实块逐项一致；`patch_census` 自报 `S +2`（`ownership_checker.ts` 14 → 16）、`R -2`（`call_sig.ts`、`check.ts` 各 -1），与事实块合计一致；`impact_scan` 自报预测外 0，与事实块一致；实施方 fuzz 种子 `719674000` 已登记批次表，与主控种子 `719674001` 不重号。未发现把未跑项写成实测。

> 门禁覆盖面提醒：`impact_scan` 只比对仓内语料。下文 `a06`（守卫根 `var` 重赋值后 `drop a` 由拒绝变放行）是一处**新增接受**，仓内没有任何语料覆盖，所以没进预测也没被扫描出来；本轮的健全性缺陷正出在这条路径上。

## 2. 撤回变异（`/tmp` 临时副本，每刀只动一处，测完已删除）

| 编号 | 组别 | 撤回内容 | 目标 | 实测 |
| :--- | :--- | :--- | :--- | :--- |
| V1 | `D304` jrt | `Runtime.copy` 的 `case "guard"` 改为不进 Arena 分支（回到共享同一守卫） | `E0325-P3`、`H08`、留出 `a10` | **转红**：`E0325-P3` 接受但跑不通（`INDEX_OUT_OF_BOUNDS`，守卫被内层提前释放）；`H08`、`a10` 回到 `DOUBLE_DROP` |
| V2 | `D304` 检查器 | `absorbDest` 中 `bind:` 令牌的 `E0203` 分支静默 | `E0203-N47`～`N49` | **转红**：3 / 3 缺 `E0203` |
| V3 | `D305` | `resolveCalleeFnValue` 对非标识符非字段被调直接返回 `other` | `E0346-N14`～`N19`、`E0345-N391` | **转红**：6 条 `E0346` 全缺（退回 `E0348`），`N391` 内部错误 |
| V4 | `D299` | `checkRulesAt` 删去 `nullable_fn` 报码 | `E0345-N384`～`N389` | **转红**：6 / 6 缺 `E0345`（覆盖不变式内部错误） |
| V5 | `D306` | `blockLits` 对块尾不再透传 `discarded` | `E0345-P101`、`P102` | **转红**：`P102`（嵌套丢弃位正例）误报 `E0345` |
| V6 | `D304` 根因定位 | `checkAssign` 不再在重赋值时清掉 `arenaDomainLocks`（改为累加） | 留出 `b09`、`b11`、`a06` 与全量语料 | `b09`、`b11` 回到 `E0202`（UAF 消失），`a06` 回到 `E0202`；全量语料 2511 / 2511 仍通过——**说明清锁这一行既没有语料锁住，也正是 UAF 的来源** |

## 3. 五维留出探针

复跑：`bash docs/design/archive/v0.2-acceptance-probes/2026-11-27_wave1_tail_mines_acceptance_probes/run_probes.sh /tmp/jenny_orch_export_ZueKwU`（待验 = `c3989f57` 树，基线 = merge-base 副本）。

| 探针 | 期望 | 待验 check | 基线 check | 待验 run | 基线 run |
| :-- | :-- | :-- | :-- | :-- | :-- |
| A_arena/a01_ret_local_guard.jn | E0328 | E0328×1 | E0328×1 |  |  |
| A_arena/a02_match_bind_escape.jn | E0203 | E0203×1 | - |  |  |
| A_arena/a03_while_escape.jn | E0203 | E0203×1 | - |  |  |
| A_arena/a04_str_escape.jn | E0203 | E0203×1 | - |  |  |
| A_arena/a05_var_reassign_lock.jn | E0202 | E0202×1 | - |  |  |
| A_arena/a06_var_reassign_unlock.jn | -（无派生存活，重赋值后放行） | - | E0202×1 | ✓ pass |  |
| A_arena/a07_field_assign_lock.jn | E0202 | E0202×1 | - |  |  |
| A_arena/a08_branch_struct_lock.jn | E0202（实施方称已补 branch 域锁） | **-** | - | ✓ pass | ✓ pass |
| A_arena/a09_shadow_inner.jn | E0203 | E0203×1 | - |  |  |
| A_arena/a10_copy_then_outer_assign_ok.jn | -，run pass | - | - | ✓ pass | DOUBLE_DROP |
| A_arena/a11_tuple_seq_lock.jn | E0202 | E0202×1 | - |  |  |
| A_arena/a12_coalesce_lock.jn | 观察（实施方称已补 coalesce 域锁） | **-** | - | ✓ pass | ✓ pass |
| A_arena/b01_root_overwrite_view_alive.jn | E0202（覆写守卫根而派生视图存活） | **W0306 only** | W0306 only | ✓ pass（读侧表提前注销） | DOUBLE_DROP |
| A_arena/b05_overwrite_mut_guard.jn | E0202（同上，可写） | **-** | - | ✓ pass（KR 提前释放） | DOUBLE_DROP |
| A_arena/b06_arr_root_overwrite.jn | E0202（普通局部根对照） | E0202×1 | E0202×1 |  |  |
| A_arena/b09_reassign_root_call_copy_drop.jn | E0202（不得 UAF） | **-** | E0202×1 | **violation [UAF]** |  |
| A_arena/b11_call_copy_struct_drop.jn | E0202（不得 UAF） | **-** | E0202×1 | **violation [UAF]** |  |
| F_fnval/f1_local.jn | E0345×8 E0339×1(D300) E0202×2 E0211×1 | E0202×2 E0211×1 E0339×1 E0345×8 | E0202×2 E0211×1 E0339×1 E0345×3 |  |  |
| F_fnval/f4_shadow_alias.jn | E0109 E0316×2 E0345×5 | E0109×1 E0316×2 E0345×5 | E0109×1 E0316×2 E0345×1 |  |  |
| F_fnval/f2f3_pkg_neg/case.jn | E0346×5 E0345×9 | E0345×9 E0346×5 | E0345×4 E0346×1 |  |  |
| F_fnval/f2f3_pkg_ok/case.jn | -，run pass | - | E0345×2 | ✓ pass |  |
| F_fnval/f5_paired_neg/case.jn | E0345×1 E0346×2 | E0345×1 E0346×2 | E0345×1 E0346×1 |  |  |
| F_fnval/f5_paired_ok/case.jn | -，run pass | - | E0345×1 | ✓ pass |  |
| S_discard/s_pos.jn | -，run pass | - | E0345×5 | ✓ pass |  |
| S_discard/n_neg.jn | E0345×8（值位与 FC-8 复位） | E0345×8 | E0345×9 |  |  |

各维覆盖：

- **第 1 维（本地）：** `f1_local`（`h.get_n()(4)`、`mkn(1)(4)`、`h.get_f()(true)`、`(h.f)(4)`、`a[0](4)` 可空数组元素、`self.f(4)` 未窄化与窄化后放行、`??` 解包后调用、窄化后重赋值 `null` 被冻结拒绝）；`S_discard` 的 `while` / `for` 体尾、闭包 `void` 体尾、`??` 语句位、三层嵌套丢弃位正例，以及二元运算操作数、`while` 条件、实参、字段访问目标等值位反例（FC-8 复位）；`A_arena` 的 `match` 绑定、`while` 循环、`arena str`、字段赋值、元组直入等逃逸与域锁。
- **第 2 维（成员导入 / 别名）：** `f2f3_pkg_*` 经 `import lib.{mk, mkn, H, G, NF, HF}` 与本地 `type HH = H` 等别名调用；`f4_shadow_alias` 的 `type NF = heap? fn(...)` 别名形参未窄化调用。
- **第 3 维（模块限定）：** `lib.mk(1)()`、`lib.mkn(1)(4)`、`h: lib.H` 的 `h.f(4)`、`f: lib.NF`、`g: lib.G` 的 `g.f(true)`、语句位 `h.f(4)`；丢弃位 `if c { lib.ia() } else { lib.sb() }` 放行、值位仍报 `E0345`。
- **第 4 维（同名遮蔽）：** 局部绑定与顶层函数同名先报 `E0316`，且调用仍按局部类型判（可空函数报“未窄化”、`i64` 报“不可调用”），不落入顶层同名函数；`a09` 内外层同名派生链逐层追溯 `bind:` 宿主。
- **第 5 维（`.jni` / `.jn` 配对）：** `f5_paired_*` 蓝图声明 `heap? fn` 字段与方法，`.jn` `impl` 内 `self.f(4)` 未窄化报 `E0345`、`self.get_f()()` / `self.g(1, 2)` 报 `E0346`，窄化后与闭包体放行，`void` 方法体尾异型 `if` 放行并实跑通过。

## 4. 发现

### 4.1 🔴 本单引入的健全性缺陷：守卫根 `var` 重赋值清锁 → `drop` 放行 → `[UAF]`（`b09`、`b11`）

```jenny
var out: []i64 = s.get()?        // out 是守卫的宿主（来源根 Origin = {out}）
val v: []i64 = id(out)           // 经普通函数派生的副本：不带域锁
out = base.as_slice()            // 本单新增：重赋值时整段删掉 out 的 arenaDomainLocks；jrt 同时析构旧守卫、释放 KR
drop a                           // 已无任何存活绑定持锁 → 放行
return v[0]                      // jrt：violation [UAF] Arena 切片视图所属底层块 #1 已释放
```

- **基线对照：** merge-base 对 `b09`、`b11` 报 `E0202`（`out` 的域锁不随重赋值清除，保守但安全）；待验树零诊断，`jrt` 报 `[UAF]`。属**本单引入**（提交 `98d24041`，`ownership_checker.ts` `checkAssign` 里 `else delete b.arenaDomainLocks`），撤回变异 V6 精确复原。
- **根因：** 第 0 步设计卡与 Q1 选 A 把局部守卫绑定定为自己的来源根（next/04 §4.1 `Origin = {b}`），候选 (a) 让副本不拥有守卫，这要求检查器保证“派生视图不比守卫活得久”（交接单 §2 第 1 项）。现实现只在**块出口**（`blockExit`）、**跨作用域吸收**（`absorbDest`）与**同根写回**（`rejectSameRootValue`）三处认 `bind:` 令牌，**没有在“覆写守卫根而派生绑定仍存活”时冻结**——普通局部根的同构写法 `b06` 报 `E0202`（“位置 arr 被绑定 v 冻结”），守卫根的 `b01` / `b05` / `b09` / `b11` 却不报。再叠加重赋值清锁，函数调用派生的副本（`id(out)`、`W { f: id(out) }` 这类 `arenaDomainLocksOfExpr` 不追溯的形状）就失去最后一道静态防线。
- **同根的非内存后果：** `b01` / `b05` 不 `drop`，覆写守卫根后派生视图 `v` 仍在读写，但守卫已析构，KR 与 `active_slice_reads` 提前注销，next/04 §4.2 写检查点对 `v` 失效（`jrt` 静默 pass；基线为 `DOUBLE_DROP`）。

### 4.2 🟡 实施方声称已补、实测未生效的域锁传播（不计健全性缺陷）

任务日志称 `arenaDomainLocksOfExpr` “补齐 `struct` / `seq` / `branch` / `coalesce` 递归”。`struct`、`seq` 实测生效（`a11`、`E0202-N104`）；`branch`（`a08`：`val v: W = if c { W { f: s.get()? } } else { ... }; drop a`）与 `coalesce`（`a12`：`s.get_opt() ?? base.as_slice()`）**待验、基线都零诊断**。`jrt` 因守卫仍由 `v` 持有、KR 延迟释放，实跑 pass，不构成内存缺陷，但与 FC-3“同函数 `drop a` 仍报 `E0202`”及日志表述不符。

### 4.3 合格项

- **`D305` + `D299`：** 唯一入口 `resolveCalleeFnValue` 四态分类，`sigOf` / `genericArityOf` / `userCallee` / `checkRulesAt` / `leafCompat` 全部经它取被调函数类型，原 `fnTypeOfBinding` 与两处重复的“不可调用”判定删除；五维探针全部按期望报 `E0345` / `E0346`，正例实跑通过；`TypeNullable(TypeRef(heap, TypeFn))`、别名展开、`self.f` 路径窄化、模块限定与导入均覆盖。`D300`（`t.p0()` 报 `E0339`）未碰，符合交接单。
- **`D306`：** `discarded` 布尔参数自 `ExprStmt` 与 `blockLits` 下传，`where !== "表达式语句"` 比对删除，导出 `check` 签名不变；`while` / `for` 体尾、闭包 `void` 体尾、`??` 语句位、三层嵌套均放行且实跑通过；二元操作数、`while` 条件、实参、字段访问目标、`val` 值位仍报 `E0345`（FC-8 复位成立）；还顺带消除了基线 `n03` 的一条丢弃位误报（`void` 与 `i64` 臂）。
- **`D304` 运行期：** `Runtime.copy` 一处覆盖 `arena_slice_mut` / `arena_slice_read` / `arena_str` / `arena_obj` 全族，非 Arena 守卫保持原样；`a10`（循环内多次复制、入结构体与元组、外层重赋值）基线 `DOUBLE_DROP`、待验 pass。

## 5. 修法性质独立判定

| 改动 | 判定 | 依据 |
| :--- | :--- | :--- |
| `D305` + `D299`：`resolveCalleeFnValue` 唯一入口 | **根本** | 按被调表达式静态类型分类，不按 `IndexExpr` / `CallExpr` 等语法形状逐个补分支；规则唯一定义处 `compiler/src/verify/decl_check/call_sig.ts` `classifyFnType` / `resolveCalleeFnValue`，报码唯一处 `check.ts` `checkRulesAt` CallExpr |
| `D306`：`discarded` 标志下传 | **根本** | 结构性参数替换字符串比对，无平行状态；唯一定义处 `check.ts` `checkShellRules` 读 `discarded`，入口 `stmtCheck` ExprStmt 与 `blockLits` |
| `D304`：`jrt` `Runtime.copy` 候选 (a) | 方向为根本，**但前提未成立** | (a) 依赖检查器保证派生视图不比守卫长寿；4.1 证明守卫根覆写这条路径未封闭，且清锁使其变为 UAF，**未达准出** |
| `D304`：`ownership_checker` `bind:` 盖戳 + 域锁传播 | **不完整** | `bind:` 令牌只接入块出口 / 吸收 / 同根写回，未接入根覆写冻结；`branch` / `coalesce` 递归未生效 |

## 6. 必改清单（退回实施线）

1. **封闭守卫根覆写（根本修法，必做）：** 在 `ownership_checker` 中让 `bind:<name>@<seq>` 令牌参与与普通局部根同口径的冻结判定——覆写（重赋值 / 重绑定）守卫宿主 `var` 时，只要还有存活绑定的来源含该宿主的 `bind:` 令牌，报 `E0202`（依据 next/04 §4.1 `Origin = {b}` 与 core/02 / core/03 的根冻结规则，同构对照 `b06`）。修好后 `b01`、`b05`、`b09`、`b11` 应报 `E0202`，`a06`（无派生存活）仍放行。若判断这一步需要新规则而不只是把现行冻结规则接上 `bind:` 令牌，停下报 `NEED_HUMAN`；**不得**只靠“重赋值不清锁”这种保守补丁收口（那只挡 `drop`，挡不住 `b01` / `b05` 的 KR 提前释放）。
2. **语料锁死：** `b09`（经函数调用派生后重赋值再 `drop a`，`E0202`）、`b05`（覆写可写守卫根而派生视图存活，`E0202`）各一条反例；`a06` 一条正例（`mode: run`）；并补撤回变异：撤回根覆写冻结后 `b09` 同构反例回到零诊断（且 `jrt` 报 `[UAF]`）。
3. **`branch` / `coalesce` 域锁传播：** `a08`、`a12` 两种写法让声称已补的递归真正生效（`a08` 应报 `E0202`），或删除未生效的分支并改正任务日志表述；`a12` 中 `get_opt()` 结果是否持锁若规范未写明，不臆造，用 `node tools/ledger_seq.ts alloc D 1 --task T-20261127-wave1-tail-mines` 领号登记台账留后续。
4. 修后重跑 `exec_tests`、`spec_corpus`、`E41` 与本报告 `run_probes.sh`，结果写进任务日志；任务日志“修法性质”与 FC-3 一节按实际修正。

## 7. 台账与提案

- `D299`、`D304`、`D305`、`D306` 的状态改动（总览“待验收”、状态轨迹追加“已修，待独立验收”）逐条核对为只追加，未改写既有内容。
- 本轮结论为退回返工，**不追加“已验收”**；本单无落地提案。
- 本轮未新增台账条目：4.1 是本单引入、4.2 是本单声称覆盖的路径，均交实施线在返工中处理（必改第 3 条视规范情况领号登记）。

## 需留意事项（告知）

1. 本单引入 1 个健全性缺陷（4.1）：守卫根 `var` 重赋值清锁后 `drop a` 被放行，`jrt` 报 `[UAF]`（探针 `b09`、`b11`；基线报 `E0202`）。
2. 同根的非内存后果：覆写守卫根而派生视图存活时，KR 与读侧表提前注销（`b01`、`b05`）。
3. 实施方声称补齐的 `branch` / `coalesce` 域锁传播实测未生效（`a08`、`a12`，基线同样零诊断，`jrt` 因 KR 延迟释放不出错）。
4. 门禁覆盖面提醒：`impact_scan` 只扫仓内语料，`a06` 这类“重赋值后放行 `drop`”的新增接受没有语料覆盖，预测外变化 0 不能证明该路径无变化。
5. `D305` + `D299`、`D306` 两组经五维探针与撤回变异核对合格，返工不需要动这两组。

## 流程摩擦

无。
