# T-20261202-d342-shell-implicit-move 独立验收报告

- **任务**：`T-20261202-d342-shell-implicit-move`（批次 `B-20261202-d342-shell-implicit-move`）——根治 `D342`：控制流壳（`if` / `match` / `catch`）与可空短路（`??` / `coalesce`）隐式移交 `UniqueMove` 绑定
- **验收线**：`claude-acceptance`，2026-12-03
- **验收对象提交**：`4d2234a6`（实现提交 `71e9ed96`；相对 merge-base `6f7b51f4` 改动 65 个文件）
- **基线对照副本**：`/tmp/jenny_orch_export_X6XhcI`（merge-base，只读）
- **报告文件名**：按编排提示词定为 `2026-12-02_…`（实际验收日期 2026-12-03）
- **结论**：**已验收**（修法根本；另登记 1 条基线既有 🟡 Minor `D363`，不阻塞本单）

---

## 1. 门禁实测（主控事实块，验收线直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | ✅ 45/45（42 项复用 PREFLIGHT 在 `dddfcf93` 上的实测，`E16x` 本次实跑：2926 条 × 6 遍差异 0） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 69（+2）`、`F 27`、`T 9`、`R 276（-1）`、`W 125`、`K 41`、`G 10`；与实施日志自报一致 |
| `impact_scan` | 可比文件 7382 个；预测清单之外的变化 **0** 处 |
| 新种子 `fuzz` | 种子 `684224001`，退出码 0；健全性缺陷 0（内存）/ 0（类型）；GC 审计缺陷 0；R5b 不可达变多 0 |
| `formal_check` | 未跑（改动未触及 `formal/` 触发路径） |
| 关键分项 | `E16` run 2904/2904；`E21` 18 passed；`E23` / `E24` 健全性缺陷 0 / 0；`E34` capability 跳过 0；`E36` 冲突 0；`E37` 16 项一致；`E42` formal_lags=0 |

**实施方自报数字核对**：任务日志所报 `regress` 45/45、`E16` 2904/2904、`E21` 18、`E34` capability 0、`--catalog` 一致、`patch_census` `S +2 / R -1 / 其余 0`，与主控事实块逐项一致；实施方 fuzz 种子 `684224000` 已登记在批次 `fuzz_seeds.json`。验收线在导出副本上另跑 `spec_corpus --only=E0211,E0201,E0204,E0203,E0322`：397/397 通过；`node --test tests/runtime/ownership_tests.ts`：18 passed。

## 2. 改动审阅与修法性质（独立判定）

唯一编译器源码改动是 `compiler/src/verify/ownership_checker.ts`（+150 行）。

| 修复项 | 规则唯一定义处 | 独立判定 |
| :--- | :--- | :--- |
| 值位壳臂尾消费（`if` / `match` / `catch` / `spin`，含 `val`、赋值、字段、数组、只读实参、接收者、任意层嵌套块） | `BranchDest` 经 `checkBlock` / `fence` 透传到臂尾；`checkStmtBody` 的 `expr` 分支按去向分派到 `evalProducedValue` | **根本**：去向沿原有 `checkStmts(…, tailDest)` 通道下传，不加平行表 |
| `return` / `raise` 壳臂尾消费 | 从 `checkReturn` 抽出 `checkReturnConsume`，顶层与臂尾共用；`checkReturnArmTail` 只做壳内 R4 / 围栏分流 | **根本**：拥有绑定置 `moved`、非拥有绑定报 `E0211` 与顶层 `return x` 同一函数 |
| `catch` 成功边（Q1 = A） | `checkBranch` 在 `valueFromCond` 时对 `e.cond` 调 `evalProducedValue`；语句位 `catch` 升格为 `value` | **根本**，口径与用户 Q1 选 A 一致（成功边处处要 `own`，`return` 内臂尾免写） |
| `a ?? b` 真短路与 `coalesce` 左侧 | `seq("??")` 改为克隆栈 + `phiMoved`；`checkCoalesce` 左侧改走 `evalProducedValue` | **根本**（有 `core/02 §2.1` 求值顺序第 1 条依据） |
| 臂尾 `never` 调用发散判定 | 抽出 `isNeverCall`，各种去向统一生效 | **根本** |

补丁指标说明：`S +2` 中 `isLogicBin` 用 `e.src.kind === "BinaryExpr"` 加运算符区分 `&&` / `||` 的布尔短路 `branch` 与产值壳。这是按源节点判别，原因是 `borrow_cfg` IR 的 `branch` 没有区分字段，而改 `build.ts` 不在本单范围内。判别对象是语义类别（逻辑短路），不是挑语法形状特判单个探针，所以不算补丁；后续若给 `branch` 加 IR 判别字段，可以顺手替换（见告知项第 3 条）。`evalProducedValue` 和 `consumeInitBody` 的判定阶梯大部分相同，但有两处差异：`own` 走 `checkExpr` 保留 `noteTemp`；没有 R3 `*p` 检查。第二处差异对应基线既有缺口 `D363`（见 §5），不是本单引入的。

**修法性质统计**：根本 5 项，补丁 0 项，临时措施 0 项；无新增 `TEMP(`。

## 3. 撤回变异（`/tmp` 临时副本，每刀只改一处，测完恢复并删除副本）

对照集：`spec_corpus --only=E0211,E0201,E0204,E0203,E0322,E0202,E0207`（644 条）+ `tests/runtime/ownership_tests.ts`。

| 刀 | 撤回内容 | 结果 |
| :--- | :--- | :--- |
| V1 | `checkBranch` 臂下传恢复为“仅臂尾是 `branch` 才下传” | 🔴 语料 632/644：`E0211-N95`～`N101`、`N103`、`N110`、`N111` 缺 `E0211`，`E0204-P35` 多 `E0204`，`E0322-N7` 缺 `E0322`；`ownership_tests` 失败 |
| V2 | `catch` 成功边 `evalProducedValue(e.cond)` 改回只读 `checkExpr` | 🔴 `E0211-N102`、`N104`、`N105` 缺 `E0211` |
| V3 | `??` 右侧不克隆栈（取消真短路） | 🔴 `E0204-N65` 缺 `E0204`，`E0211-P24` 多 `E0201`；`ownership_tests` 失败 |
| V4 | `isLogicBin` 恒为 `false`（`&&` / `||` 不再强制丢弃） | 上述语料与 `ownership_tests` 全绿；扩大到 `regress --only=E9,E14,E16,E20,E21,E23,E24,E27,E29,E32,E33,E34`，**`E9` 变红**（`multi_left_chain`：期望 `E0202`，实得 `E0202,E0211`），其余 11 项绿 |
| V5 | `checkBlock` 不再下传 `tailDest` | 🔴 `E0211-N95`、`N97`～`N99`、`N101`、`N103`、`N110`、`N111`，`E0204-P35`，`E0322-N7`；`ownership_tests` 失败 |
| V6 | 取消顶层 `checkReturn` 对 `branch` 的 R4 去重 | 语料全绿；**`ownership_tests` 变红**（`E0322` 精确计数用例） |
| V7 | `return` / `raise` 臂尾改回只读 `checkExpr` | 🔴 `E0211-N99`、`N100`、`N101`、`N111` 缺 `E0211`，`E0204-P35` 多 `E0204`，`E0322-N7` 缺 `E0322`；`ownership_tests` 失败 |

7 刀全部变红，每一刀都有门禁锁住。V4 只由 `E9` 的一条语义单测锁住，见告知项第 3 条。

## 4. 五维留出探针（目录 [`2026-12-02_d342_shell_implicit_move_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-02_d342_shell_implicit_move_acceptance_probes/README.md)）

每个探针都在待验树与 merge-base 基线上各跑一次 `jenny check`；带 `entry` 的还跑 `run`（基线侧加 `--unchecked`）。所列结果均为实测。

| 编号 | 维度 / 形态 | 期望 | 待验树 | 基线 |
| :--- | :--- | :--- | :--- | :--- |
| H01 | 1 · 值位 `if` 内嵌 `match`，臂尾缺 `own` | E0211×2 | E0211×2 ✅ | 0（漏报） |
| H02 | 1 · 值位 `if` 臂尾接 `o1 ?? r2` | E0211×2 | E0211×2 ✅ | 0 |
| H03 | 1 · 只读接收者位 `(if c { r1 } else { r2 }).val_of()` | E0211×2 | E0211×2 ✅ | 0；基线 `--unchecked` 运行 `[READ_MOVED]` |
| H04 | 1 · 无约束泛型 `T` 值位壳 / `return` 壳 own 形参 | E0211×2 / 0 | ✅ | 0 |
| H05 | 1 · `<T: TrivialCopy>`、`i64` 值位壳 | 0 | 0 ✅ | 0 |
| H06 | 1 · `return if` 返回 `mut` 形参 | E0211×1 | ✅ | 0；基线运行 `[DOUBLE_DROP]` |
| H07 | 1 · `return` 内三层嵌套壳（含臂内局部返还）正例 | 0，run pass | ✅ pass | pass |
| H08 | 1 · 值位单边 `own r1` 后再读 `r1` | E0201 | ✅ | E0201 |
| H09 | 1 · 循环内值位壳 `own` 外层绑定 | E0201 | ✅ | E0201 |
| H10 | 1 · 赋值 / 结构体字段 / 数组元素位壳 | E0211×3 | ✅ | 0 |
| H11 | 1 · `raise match` 只读错误形参 / own 形参 | E0211×1 | ✅ | 0 |
| H12 | 1 · `(own o1) ?? (own r2)` 后读 `r2`；`(own o) ?? die()` | E0201×1 | ✅ | E0201×1 |
| H13 | 1 · `return if` 臂尾字段投影 `s.r` 与顶层 `return s.r` 对照 | 同码 E0211 | ✅ 两处同码 | 仅顶层 |
| H14 | 1 · `str` 视图 / 栈 `dyn` / `dyn` 实参经壳合流正例 | 0，run pass | ✅ pass | pass |
| H15 | 1 · 语句丢弃位 `if c { r1; } else { r2; }` 不误伤 | 0，run pass | ✅ | 同 |
| H16 | 1 · `gc` 投影 `g.a` 壳臂尾与顶层对照 | 同码 E0208 | ✅ 两处 E0208 | 仅顶层 |
| H17 | 1 · 值位 `if` 臂内先有语句再嵌 `if` | E0211×1 | ✅ | 0；基线运行 `[READ_MOVED]` |
| H18 | 5 · 闭包体 `return if` 返回只读闭包形参 | E0211×1 | ✅ | 0 |
| H19 | 1 · `return r catch _ { r2 }`（Q1 = A） | E0211×1 | ✅ | 0 |
| H20 | 1 · `return (own r) catch _ { r2 }` 正例 | 0，run pass | ✅ | pass |
| H21 | 2 · `import lib.a.{Res, mk}` + `type R = Res` 值位壳 | E0211×2 | ✅ | 0 |
| H22 | 2/3 · `type RA = lib.a.Res`，`lib.a.peek(if …)` | E0211×2 | ✅ | 0 |
| H23 | 3 · 模块限定类型只读形参 `return match` | E0211×1 | ✅ | 0 |
| H24 | 3 · 模块限定类型 `(own o1) ?? r2`、`o2 ?? return 0` | E0211×2 | ✅ | 0 |
| H25 | 2/3 · 别名与限定路径混用正例 | 0 | ✅ | 0 |
| H26～H29 | 5 · `.jni` 蓝图 + `.jn` 实现：own 形参放行；蓝图只读形参 `return if`；`impl` 方法只读 `self` 进 `return if`；值位 `match` | E0211×3 | ✅ 3 条，位置吻合 | 0 |
| H30 | 4 · 局部名与函数 / 类型同名（`mk`、`Res`、泛型形参 `Res`）vs 改名版 | 遮蔽版与改名版同为 E0211 | ✅ 一致（另有语言既定 E0316 遮蔽错误，两树相同） | 仅 E0316 |
| H31 | DropEff · 值位单边 `own r` | E0204 | ✅ | E0204 |
| H32 | DropEff · `match` 嵌 `if`，各路径均 `own r` | 0 | ✅ | 0 |
| H33 | DropEff · `return match` 嵌 `if`，各路径都返回 `r` | 0 | ✅ | **E0204（基线误报，本单消除）** |
| H34 | DropEff · `return match` 嵌 `if`，一路返回 `mk()` | E0204 | ✅ | E0204 |
| H35 | DropEff · `(own o) ?? return own r` | E0204 | ✅ | E0204 |
| H36 | 1 · deref / index / `String` / `i64?` / `str?` / `String?` 壳与顶层同形态对照 | 壳与顶层同码 | ✅ deref、index 两侧都是 E0211；`String`、可空放行两侧都是 0 | 仅顶层 |
| H37 / H37b | 1 · `return if` 臂尾内嵌 `catch`（缺 own / 补 own 正例） | E0211×1 / run pass | ✅ | 0 / pass |
| H38 / H38b | 1 · `&&` 链 `is W.One(own r)` 后值位壳（裸 `r` / `own r`） | E0211×1（与顶层 `val y = r` 同码）/ run pass | ✅ | 0 / pass |
| H39 | 1 · `void ! E` 语句位 `catch`、`i64 ! E`（`String` 载荷）值位 `catch` | 0，run pass | ✅ | 同 |
| H40 / H40b | 1 · `return o ?? return mk(0)`；左侧为壳的 `??`；正例 | E0211×3 / run pass | ✅ | 0 / pass |

正例 8 组的 `jenny run` 全部 pass（参考执行不报违例、泄漏或失败）。负例新增的拒绝全部满足两条之一：对应形态在基线 `--unchecked` 运行会出现 `[READ_MOVED]` / `[DOUBLE_DROP]`；或与顶层同形态的既有诊断同码。没有发现比顶层更严的误伤。

## 5. 发现的问题

1. **`D363`（🟡 Minor，基线既有，已领号登记）**：附录 C `R3` 规定 `*p`（`p: heap fn`）借出的栈闭包视图不得绑定存储，顶层 `val f: fn() -> i64 = *p` 会报 `E0205`。同一叶子放进壳臂尾（`val f = if c { *p } else { *q }`，或在内层作用域 `f = if c { *p } else { g }`）时，待验树与 merge-base 基线**都**零诊断。原因是 `consumeInitBody` 的 R3 检查只看初始值本身，不下探壳臂尾。参考执行没有观测到违例。这条不是本单引入，规则（R3 / `E0205`）和本单的 `E0211` 隐式移交也是两回事，根因独立，所以不计入 `soundness_defects`。探针：`baseline_gap/d363_shell_heapfn_deref_r3.jn`。
2. 本单范围内无健全性缺陷，也无误拒回归。

## 6. 台账与提案收尾

- `D342`：总览状态改为“已验收”；详情卡片状态轨迹末尾追加“→ **已验收（根本，报告 2026-12-02_d342_shell_implicit_move_acceptance.md）**”。
- 实施方登记的 `D359`～`D362`：核对为新增总览行与详情卡片，属只追加；状态保持“开放”。
- 新登记 `D363`：用 `node tools/ledger_seq.ts alloc D 1` 领到正式号，同时补了总览行与详情卡片。
- 交接单未点名提案，无提案状态需要收尾。
- 实施方台账改动核对：`D342` 总览行只改短状态，详情卡片只追加轨迹，没有删改既有条目。

## 需留意事项（告知）

1. **新登记台账 `D363`（🟡 Minor，基线既有）**：壳臂尾的 `*p`（`heap fn`）绕过附录 C `R3`，漏报 `E0205`。与本单根因独立，留后续排期。修复时可以挂到本单新增的 `evalProducedValue` 入口上。
2. **实施方第 0 步登记的 `D359`～`D362`（🔴 Major ×4，基线既有）** 仍为开放，需要另单高优排期：`PropagateExpr` 的 `o?`、`gen.ts` 丢弃块尾、`val` 解构临时、`CatchExpr` 擦除为栈 `dyn`。
3. **门禁覆盖面提醒**：`&&` / `||` 强制丢弃（`isLogicBin`）只有 `E9` 语义单测 `multi_left_chain` 一条锁住，语料与 `ownership_tests` 都锁不住；R4 去重只由 `ownership_tests` 的精确计数锁住。`isLogicBin` 用源节点 `BinaryExpr` 判别逻辑短路，以后给 `borrow_cfg` 的 `branch` 加 IR 判别字段时可以替换。
4. **口径补记（Q1 = A）**：`catch` 成功边在任何位置都要显式 `own`，包括 `return r catch …` 和语句位 `r catch _ { r2 };`；`catch` 臂尾在 `return` 位免写 `own`。`void ! E` 与 `i64 ! E` 的 `catch` 不受影响（H39 实测）。
5. **`D133` `DropEff` 精度顺带提升**：`return` 壳各路径都返回同一拥有绑定时，基线误报的 `E0204` 已消除（H33、`E0204-P35`）；单边移出仍然准确报 `E0204`（H31、H34）。

## 流程摩擦

1. 验收 SOP §3 五维探针表第 2 维要求构造 `use pkg.{Item as Alias}`，但现行文法（`next/00` 附录 `ImportDecl`）没有 `as` 重命名，`import` 写法也不是 `use`；第 4 维的“局部遮蔽”在 Jenny 里本身会报 `E0316`。验收线改用 `type` 别名承担重命名，遮蔽探针在带 `E0316` 的前提下比较遮蔽版和改名版的结论是否一致。SOP 模板的口径与现行文法不一致。

## 结论

**已验收**。D342 五类点位（值位壳、`return` / `raise` 壳、`catch` 成功边、`??`、`coalesce`）统一收口到两个消费入口，修法是根本修复；门禁 45/45，`impact_scan` 预测外变化 0，新种子 fuzz 0 缺陷；7 刀撤回变异全部变红；五维留出探针 H01～H40 全部符合期望。范围外的基线既有缺口登记为 `D363`。
