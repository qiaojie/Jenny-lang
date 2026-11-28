# S2.5 `gc` 隐式守卫 KA / KB 验收报告（`T-20261128-s2-5-gc-ka-kb-guards`）

- **验收线：** `claude-acceptance`（2026-11-29，编排批次 `B-20261128-s2-5-gc-ka-kb-guards`，`ACCEPTING` 首轮）
- **验收对象：** `86569582`（实现提交 `7be2dd26`；相对 merge-base `9ce9e9a1`，改动 15 个文件）
- **交接单：** [`T-20261128-s2-5-gc-ka-kb-guards.md`](../handoff/T-20261128-s2-5-gc-ka-kb-guards.md)；**任务日志：** [`T-20261128-s2-5-gc-ka-kb-guards.md`](../log/tasks/T-20261128-s2-5-gc-ka-kb-guards.md)
- **留出探针：** [`2026-11-28_s2_5_gc_ka_kb_guards_probes/`](./2026-11-28_s2_5_gc_ka_kb_guards_probes/README.md)
- **结论：** **退回返工**（本单引入 1 项健全性缺陷 + 1 项守卫出口漏释放 + 1 项漏测，根因清晰，均属本单范围内的局部修复）

## 1. 门禁事实（主控在导出副本上实测，验收线直接采用，未重跑）

| 项目 | 实测 |
| :-- | :-- |
| `regress --full --with-cli` | 通过 42/42（`E18` 107 passed、`E20` 121 passed、`E23` 健全性缺陷 0 / 0、`E24` 0 / 0、`E16x` 2780 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `S 57（+3）/ F 23（+1）/ T 7 / R 282 / W 114（+1）/ K 39 / G 9` |
| `impact_scan` | 可比 6606 个文件，预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `343377001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 0 |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径，复用 `PREFLIGHT` 同提交 `f2d7ce2c` 判定） |

**实施方数字核对（铁律 7）**：任务日志 §9.3 所报 `regress` 42/42、`E18` 107、`E20` 121、`E23` 0/0、`--catalog` 一致，§9.5 所报 `patch_census`（`S 54→57`、`F 22→23`、`W 113→114`，其余不变），`impact_scan` 0 变化，均与主控事实块一致。实施方 fuzz 种子 `343377000` 已登记进批次 `fuzz_seeds.json`。

## 2. 撤回变异（`/tmp` 下 `git archive 86569582` 导出副本，每刀只动一处，测完已删）

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| A-1 | `gc_rt.ts` `gcEnterGuard` 删去 `KA`（`gcRetain`） | **变红**：`exec_tests` `test_gc_fn_and_dyn` 报 `UAF`（`Btn#1` 已析构）；`jrt_tests` `T05#5 (Retain) 故障名不符` |
| A-2 | `jrt.ts` `gcAssignWrite` 删去 `gcWriteCheck` | **变红**：`exec_tests` `probe_t16_alias_clear` 期望 `fault(RUNTIME_BORROW_VIOLATION)`，实得 `violation: [UAF]` |
| A-3 | `gen.ts` `guardStmt` 窄化分支删去 `<gc narrow guard>` 登记（只动 `guard … else` 一处） | **变红**：`exec_tests` `neg_guard_narrow_alias_write` 期望 RBV，实得 `illtyped: null 不能定型为 i64` |
| A-4 | `gen.ts` `forStmt`（gc 借用遍历）把实施方顺手修复的 `inner: lp.outer` 改回 `${lp.outer} + 1` | **全绿（漏测）**：`exec_tests` 121 passed、`jrt_tests` 107 passed。用留出探针 H06 `p_gcfor_continue` 在同一变异体上实测报 `RUNTIME_BORROW_VIOLATION`（循环后写入被残留守卫拦下），撤销变异后 pass。任务日志 §需留意事项称该修复由 `#117` / `#121` 覆盖，实测并未锁住 |

## 3. 五维留出探针（详表见探针目录 README）

运行期守卫特性的五维映射：维 1 本地直接声明（局部 `gc` 绑定、`gc dyn`）；维 2 改用类型别名 `type GH = gc Holder`（单文件 `run` 驱动不支持多模块装载，成员导入维度以类型别名代测）；维 3 模块限定以 `.jni` 声明模块 `pm` 的配对装载代测；维 4 局部遮蔽成对同构与泛型形参约束；维 5 `.jni` 蓝图 + `.jn` 实现的方法。另加出口维度（区间 / `while` / 带标号 / `?`）与两跳保活维度。

共 18 组探针，16 组符合期望，**2 组不符**：

- **H14 / H15（两跳 `for`，健全性缺陷，本单引入）**：`for x in o1.child.items { o2.child = mk_bag(); … }`，`o1`、`o2` 指向同一 `gc Owner`。
  - 复制型元素（`Vec<i64>`，H15）：基线 `9ce9e9a1` **pass**，结果 `s == 221`（第 0 轮读旧 `child` 的第 0 槽，第 1、2 轮读新 `child` 的第 1、2 槽），与 next/03 §8.4 脱糖“每次迭代重新读取 `gc_obj.items.len()` / 槽位”一致；待验 `86569582` 报 **`violation [UAF] 位置 gc NBag#1 的存储已释放`**。`jenny check` 零诊断，属检查器接受、参考执行违例。
  - `UniqueMove` 元素（`Item` 含 `heap` 字段，H14）：基线报 UAF（即 `T16` 窗口 1b 同类），待验仍报 **`violation [UAF] 位置 gc Bag#1 的存储已释放`**——本单声称退役 `T16`，此路径仍悬垂。
  - **根因**：`gen.ts` `forStmt` 新增的 gc 分支在循环**外**把 O 锚定一次（`gcForObj = rt.gcRefVal(…)`，不持 `KA`），容器位置 `view` 也只在循环外由 `emitGcSuffixFromObj` 算一次；每轮的 `<gc for guard>` 只在当轮持 `KA`，当轮结束释放后旧 `child` 归零析构，下一轮经过期的 `view` 取 `len` / 槽位即 UAF。复制型元素不登记守卫，连当轮保活都没有，所以第 1 轮就悬垂。基线的 `gplace(it)` 路径不会这样，因此复制型元素一例是回归。
- **H01（守卫出口漏释放，本单范围）**：`for i in 0..3 { guard h.opt != null else { return -1 } … if i == 0 { continue } }` 之后 `h.n = 9` 报 `RUNTIME_BORROW_VIOLATION`（残留读守卫来自第 0 轮的 `guard` 语句）。同一写法换成 `while` 循环（H02）pass。
  - **根因**：区间 `for i in a..b` 分支（以及 `@safe` arena 切片 `for` 分支）仍是 `this.loops.push({ ...lp, inner: \`${lp.outer} + 1\` })`，`continue` 只回退到 `outer + 1`，不退出本轮 `rt.enter()` 作用域，本轮作用域里 `rt.decl` 的守卫既不在 `continue` 时释放，也不在循环条件为假的 `break` 时释放，要到函数出口整体展开才释放。这与实施方在 gc 借用 `for` 分支“顺手同源修复”的是同一根因，只修了三处中的一处。交接单 §2 第 4 条要求守卫在 `break` / `continue` 等每个出口**恰好一次**释放。
  - 不写入时（H03）函数出口会把残留守卫放掉，域结束断言不报，所以现有用例看不出来；基线里这个深度问题只表现为本轮局部变量推迟到函数出口析构，没有守卫时不可观察。

其余探针要点：类型别名、泛型约束、`.jni` 配对方法、`gc dyn` 虚调用、栈闭包捕获、`&&` 复合窄化（`if` 与 `while` 两种）、下标写 × `for` 读登记、`take()` × 窄化、带标号 `break` / `continue`、`?` 穿出 gc `for`、遮蔽成对同构，全部符合期望。H09（`gc dyn` `mut self` 方法里回调按值读字段）为 pass，符合交接单 §4 末段“普通读出不在写检查点清单内”。

## 4. 修法性质独立判定

| 改动 | 实施方自报 | 验收线判定 | 依据与唯一定义处 |
| :-- | :-- | :-- | :-- |
| `gc_rt.ts` 访问侧表、守卫栈、`gcEnterGuard` / `gcUpgradeGuard` / `gcExitGuard` / `gcWriteCheck` | 根本 | **根本** | 状态全部收在 `JnGcHeapDomain`，零模块级可变状态；`KA` 先于 `KB`、失败回滚 `KA`、`LIFO` 硬断言，与 next/03 §8.6 第 1、2、5 条逐条对应 |
| `jrt.ts` 薄接线与 `gc_guard` 接入 `dropValue` / `storage` / `copy` | 根本 | **根本** | 守卫释放只走既有 RAII 通道，无平行释放表 |
| `gen.ts` 引理 W 定位（`peelLastGcEdge` 及 LValue 版）、7 类借用与写检查点织入 | 根本 | **根本（但有漏路径，见第 3 节）** | O 定位统一按类型（复用 `isStrongGc` / `isGcWeak`），未按语法点逐条手写；`peelLastGcEdge` 末尾穷尽 `switch` 失败关闭 |
| `gen.ts` `forStmt` gc 分支 O 锚定 | 根本 | **不合格（健全性缺陷 D-1）** | O 在循环外锚定一次且不持 `KA`，与 next/03 §8.4 脱糖“每轮重读”不符 |
| `gen.ts` `forStmt` `continue` 深度修复 | 根本（同源顺手修复） | **方向正确但不完整（D-2）且未锁测（A-4 全绿）** | 区间 `for` 与 arena 切片 `for` 仍是 `outer + 1` |
| `run.ts` 域结束残留守卫 / 侧表断言 | 根本 | **根本** | next/03 §12 第 1 步 |
| next/08 `BORROW_COUNT_OVERFLOW` 行补措辞 | 按用户选 A | **合规** | 只补措辞，四个 `*-check` 零漂移（`E1`～`E3`、`E26` 通过） |
| 台账 `T16` | 退役 | **格式合规（状态列只追加；用例列按交接单 §8 第 3 条改指新断言）**，但退役前提未满足（H14） | 本轮不追加“已验收” |

运行期夹具前置校验（SOP §5 第 5 条）：本单新增 `exec_tests` 正反例与 `T16` 两条探针均经 `compileChecked`（`jenny check` 零诊断）前置，合规。

## 5. 结论与返工清单

**结论：退回返工。** 本单引入健全性缺陷 1 项（`metrics.soundness_defects = 1`），另有守卫出口漏释放 1 项、漏测 1 项。三项根因清晰，都在本单范围内，可由实施线直接修复。

1. **D-1（健全性，必修）**：`gen.ts` `forStmt` 的 gc 借用遍历分支须按 next/03 §8.4 脱糖实现“每轮重读”：每轮迭代从循环稳定的根重新求经 gc 边的路径（重新锚定 O、重新取容器位置），再取 `len` 与第 `i` 槽；`UniqueMove` 元素的当轮读守卫挂在当轮重新锚定的 O 上。路径根若是非位置表达式（如调用结果），只求值一次并放进临时槽持有。修后须满足：
   - 留出探针 H15（`h05.jn` `p_two_hop_for_copy`）pass 且 `s == 221`（与基线一致）；
   - H14（`h03.jn` / `h04.jn` `p_two_hop_for`）不得 UAF；
   - 把这两例的源码版加进 `exec_tests`（内置 `jenny check` 零诊断前置），并补一刀撤回变异（把 O 锚定改回循环外一次，须变红）。
2. **D-2（出口释放，必修）**：区间 `for i in a..b` 分支与 `@safe` arena 切片 `for` 分支的 `continue` 目标深度改为 `lp.outer`（区间循环保留 `cont` 自增步），与 gc 借用 `for` 分支一致，保证本轮作用域内的守卫在 `continue` 时释放。补一条源码用例锁住：区间 `for` 内 `guard g.opt != null else …` + `continue`，循环后经 gc 路径写入须 pass（即探针 H01）。
3. **T-1（漏测，必补）**：给实施方已做的 gc 借用 `for` `continue` 深度修复补锁死用例：gc 借用 `for` 里 `continue` 后，循环结束再经 gc 路径写同一对象须 pass（即探针 H06 `p_gcfor_continue`）；撤回该修复（A-4）后须变红。
4. 修完重跑 `regress`、`--catalog`、批次号段新种子 `fuzz`，任务日志按提交态实测更新，并在“需留意事项”写明 D-1 的行为口径（经 gc 路径的 `for` 每轮按路径重读，循环体替换上游 gc 边后，后续各轮遍历新容器）。

## 需留意事项（告知）

- **本单健全性缺陷 D-1**：两跳 gc 路径 `for` 遍历（`for x in o.child.items`）在循环体经别名替换 `o.child` 后下一轮报 UAF；复制型元素一例在基线 pass（`s == 221`），属本单引入的回归；`UniqueMove` 元素一例说明 `T16` 窗口 1b 同类路径尚未真正关闭。
- **D-2 的同源基线问题**：区间 `for` / arena 切片 `for` 的 `continue` 不退出本轮作用域，是基线既有的深度问题（没有守卫时只表现为本轮局部变量推迟到函数出口析构）。它和本单守卫漏释放是同一处代码、同一修法，已并入返工清单第 2 项，不另登台账。
- **门禁覆盖面提醒**：`impact_scan` 0 变化、`E23` / `E24` / 新种子 `fuzz` 均 0 缺陷，但现有语料与 `fuzz` 生成器都没有“循环体内替换上游 gc 边”的写法（交接单已注明 `fuzz` 未加 `gc` 算子），所以 D-1 只能靠留出探针发现。
- 台账 `T16` 本轮不追加“已验收”；没有新登记台账条目。

## 流程摩擦

无。
