# T-20261112-dropeff-inference：析构钩子效果 `DropEff` 计入效果推导（台账 `D133`）

- **Agent：** claude-code
- **状态：** ✅ **自检通过，待独立验收**（准出以验收线结论为准）
- **来源：** [交接单](../../handoff/T-20261112-dropeff-inference.md)；[`core/04`](../../design/specs/core/04_errors_and_effects.md) §5.4；[`S2.2-0` 任务日志](./T-20261111-s2-2-0-p20-spec-landing.md)“没做 / 交接”第 1 条
- **分支和起点：** `DropEff`，从 `develop` @ `cfec213f` 拉出；并行小单，在 worktree `/home/ubuntu/workspace/.worktrees/jenny/DropEff` 上做
- **结构设计卡：** [`docs/plan/dropeff_inference_design.md`](../../plan/dropeff_inference_design.md)（v1 → v2 并入第 0 步核对 R1～R6 → §10.10 v3 实施中修订）
- **第 0 步核对：** [`docs/tests/2026-12-02_dropeff_inference_step0_check.md`](../../tests/2026-12-02_dropeff_inference_step0_check.md)（agy-acceptance）

## 用户裁定（2026-12-02）

第 0 步核对后用户回复“已验收”。实施方据此理解为：**认可设计卡 v2 推荐项并放行编码**——

- **Q1 = A**：栈闭包字面量的 `own` 捕获值与 `heap fn` / `gc fn` 一样**在构造点计入**，闭包析构时不再重复计入；`core/04` §5.4 计入点第 6 行同批补“及栈闭包字面量”（规范改动随实现同批切换，铁律 3）。
- **Q2 = A**：`todo.md` 附带的结构体字面量尾逗号 `E0105` 提示**不随本单**，另开小单（见“没做 / 交接”）。

> 若这一理解与用户本意不符，Q1 只影响 `ownership_checker.ts` 闭包捕获两处 `noteDrop(6, "construct", …)` 与 `E0204-N25` / `N43`，规范第 6 行一句；请验收线向用户复核。

## 做了什么

### 第 1 段：设计卡（`152848fa` 之前已提交）

见设计卡 §0～§9 与基线探针 [`docs/tests/2026-12-02_dropeff_baseline_probes/`](../../tests/2026-12-02_dropeff_baseline_probes/README.md)：基准 `cfec213f` 上 8 个负例全部零诊断（应报 `E0204`）。

### 第 2 段：实现与语料

| 提交 | 内容 |
| :--- | :--- |
| `e4fc3613` | `feat(compiler)`：σ 析构点事实（检查器）+ `DropEff(T)` 分解 / `dropCalls` 实例化（推导器）+ `check.ts` 补齐遍与入口位置键；单测 `tests/sema/dropeff_tests.ts`；首批 34 条语料；规范 §5.4 落地状态与第 6 行（Q1-A）；台账 `D133` 及新登记 5 项 |
| `1cdd1621` | `test(corpus)`：补齐设计卡 §6.1 矩阵余下各类（catch 臂出口、循环回边、只读实参临时值 / `own` 形参认领、元组 / 定长数组 / 可空成员、闭包体出口与岛边界、两层泛型转发、`Vec.truncate`、清单登记未导入模块）14 条 |
| `9e9a30fd` | `test(corpus)`：回退变异中 4 个变异存活，补强见证语料与单测（见“撤回变异”） |

**编译器改动（全部根本解决，无临时补丁）：**

1. **检查器算 σ**（`verify/ownership_checker.ts`）：`Binding` 补 may-alive 分量 `mayLive`，只经 `markMoved` 一处置位；汇合按“任一路径仍持有”（`some`）；补 `?` / `T ! E` 上 `?.` 失败边、`catch` 臂、`break` / `continue`、闭包岛出口；语句级临时值登记与移交位认领；覆写（整变量 / 字段 / `placeCall` / `deref`）、`drop`、内建 `drops(T)`、构造点（`new gc` / `new shared`、`heap dyn` / `gc dyn` 擦除、闭包 `own` 捕获）、消费型模式剩余部分、`for own` 剩余元素。每处析构点记成 `DropFact`（计入点号、类别、位置、类型、路径），按 Core 函数体 `Block` 身份归到 `FnDropFacts`。
2. **推导器并入钩子**（`verify/effect_inferencer.ts`）：`DropEff(T)` 按 `declKey` 分解（钩子 + 成员并 + 泛型实参代入 + 别名 / 关联类型投影展开 + 递归类型最小不动点），析构点并成普通调用边，沿用 Gate 1 / 1b / 2、`E0506` 与不动点；泛型形参的析构记 `dropCalls`，在泛型调用边按 `tyMapping` 实例化（映射未知时按约束：含 `TrivialCopy` 为空，否则全部钩子保守展开）；`@tls static` 按声明包授予检查（计入点 7）；`E0204` 文案写明经哪个析构点、哪个钩子引入。
3. **装配**（`sema/check.ts`）：依赖模块之外，清单登记但未导入的模块也跑一遍所有权检查取 σ（补齐遍）；补齐遍包在 `skipMark` / `skipRollback` 与新加的 `withStampRollback`（`core/ast.ts`）里，不留跳过事件与身份戳副作用；入口模块因 `check_file` 另解析一份语法树，σ 按“文件:行:列”位置键对上，泛型调用边的实例化按调用式位置从已定型语法树回填（`instAt` / `backfillEntryInst`）；`CheckReport.effects` 返回推导结果供单测。
4. **其他**：`state_reset.ts` 登记 `stampJournal`（E37 16 项）；`trivialAssoc` 改经 `expandAssocTypeBounds`（E40 唯一入口）；`tests/sema/run_tests.ts` FC-10 豁免 `dropFacts` 并挂入 `dropeff_tests.ts`。

**规范与文档：** `core/04` §5.4 落地状态改写、第 6 行补“及栈闭包字面量”（Q1-A）；回测清单 §2 新增 A14 行、E16 计数；设计卡 §10.10 v3 修订；台账 `D133` 轨迹与 5 项新登记（占位号，见“没做 / 交接”）。

## 防线清单对 `文件:行号`（提交 `e4fc3613` 起编译器源码未再改动，行号适用于 `9e9a30fd`）

| 防线 | 位置 | 说明 |
| :--- | :--- | :--- |
| FC-1 | `effect_inferencer.ts:1695` | 不带 σ（`NO_SIGMA`）：每个有函数体的节点记 `capability` 跳过，不静默为空（单测 D133-6） |
| FC-2 | `effect_inferencer.ts:1697`～`1703`（抛出在 `:1703`） | 有函数体却无析构点事实：门禁内模块记带归属的跳过，否则内部错误；入口按位置键取（`:1699`），配对侧未覆盖的延到配对侧（`:1701`） |
| FC-3 | `effect_inferencer.ts:1708` | 析构点类型缺失：记跳过（`capability` / 模块状态），不当作空 |
| FC-4 | `effect_inferencer.ts:1488` | 类型分解遇到未知声明：记 gap，不当作空 |
| FC-5 | `effect_inferencer.ts:1744` | `dropCalls` 映射未知：约束含 `TrivialCopy` 才为空，否则 `any`（全部钩子） |
| FC-6 | `ownership_checker.ts:1211`、`:1227`（`settleTemps`） | 未认领临时值在语句出口一律记析构点 |
| FC-7 / FC-17 | `ownership_checker.ts:1237`、`:1243`（抛出） | 内建容器 `mut` / `own self` 方法缺 `drops` 契约标记即内部错误 |
| FC-8 | `ownership_checker.ts:1643`（`never` 穷尽开关）+ `noteDrop` / `dropFrame` / `dropAll` 单一入口 | 新语句 / 出口形态漏接即编译失败 |
| FC-9 | `ownership_checker.ts:1113`～`1115`（`bindingMayDrop`） | 钩子内 `self` 不重复计入 |
| FC-10 | `ownership_checker.ts:1290`（`phiMoved`） | 汇合按 `some` 合并 `mayLive` |
| FC-11 | `ownership_checker.ts:1099`（`dropAll` 岛下界）、`:1148`（`noteExitEdge`）、`:1570`（`checkClosureBody`） | 闭包体出口不析构外层帧（结构保证） |
| FC-12 | `effect_inferencer.ts:1525`（`cx.seen`） | 递归类型展开去重 |
| FC-13 | `effect_inferencer.ts:1397` | 钩子表从全部节点建，不漏跨包钩子 |
| FC-14 | `effect_inferencer.ts:1971` | `@tls static` 类型分解的 gap 记跳过 |
| FC-15 | `effect_inferencer.ts:1595` | 投影路径选不中成员即 gap |
| FC-16 | `effect_inferencer.ts:1453` | 别名展开深度上限 |

**计入点 `noteDrop` 站点：** 作用域 `ownership_checker.ts:1091` / `:1124`；临时值 `:1131` / `:1227`；`for own` `:1139`；出口边 `:1151` / `:1280`；擦除 `:1176`；`drops` `:1245`；覆写 `:1862`～`1864` / `:1996` / `:2018`；`drop` `:4813`；剩余部分 `:4817`；构造 `:4848` / `:4857` / `:4980`。推导器 Gate 2 文案 `effect_inferencer.ts:1899`；Gate 1b `:1956`；`@tls` `:1964`～`1976`。`check.ts`：收齐 `:141` / `:144`；补齐遍跳过 `:200`；`withStampRollback` `:217`；位置键 `:274`；实例化索引 `:286`～`298`；`sigma.entry` `:302`。

## 撤回变异（导出副本 `git archive 1cdd1621`，逐刀在副本上改一处、跑 `spec_corpus` 与 `dropeff_tests`、复原）

| 刀 | 撤回内容 | 变红 |
| :--- | :--- | :--- |
| M1 | 汇合 `mayLive` 由 `some` 改 `every` | 首轮**存活**；补强后 `E0204-N13`、单测 D133-3 |
| M2 | 去掉 `?` 失败边 `noteExitEdge` | `E0204-N22` |
| M3 | `noteTemp` 不登记 | `E0204-N12`、`N35`；D133-2 |
| M4 | `own` 实参不认领临时值 | `E0204-P23`、`P24`（多报） |
| M5 | 覆写不计 | `E0204-N14`、`N24`；D133-2 |
| M6 | `drops(T)` 不计 | 首轮**存活**；补强后 `E0204-N16`、`N41`、D133-5 |
| M7 | `dropCalls` 不实例化 | `E0204-N17`、`N40`；D133-4 |
| M8 | 结构体 / 枚举成员不下钻 | `E0204-N18`～`N20`、`N32`；D133-1 |
| M9 | `dropAll` 岛下界恒 0 | `E0204-P25`（多报） |
| M10 | 去掉补齐遍 | 24 条内部错误（FC-2），D133-1/2 等 |
| M11 | 入口不按位置键取事实 | 22 条以上 FC-2 内部错误；全部单测 |
| M12 | 不回填入口泛型调用边实例化 | `E0204-P13`（多报）；D133-4 |
| M13 | `withStampRollback` 不记账 | 首轮**存活**（语料只从 `case.jn` 入口跑）；影响面扫描在该变异上 `E0114-N14/{a,b}.jni` 丢 `E0114`、`E0317-N21/{a,b}.jni` 误报 `E0114`；补强后单测 D133-7 |
| M14 | `markMoved` 不清 `mayLive` | `E0204-P10`、`P14`、`P15`、`P17`～`P19`、`P21`～`P25`（多报）；D133-2/3 |
| M15a | `heap dyn` / `gc dyn` 擦除不计 | `E0204-N28` |
| M15b | 闭包带初值 `own` 捕获不计 | 首轮**存活**；补强后新增 `E0204-N43` |
| M15c | 闭包按名 `own` 捕获不计 | `E0204-N25` |
| M15d | `new gc` / `new shared` 构造不计 | `E0204-N31` |
| M16 | `for own` 剩余元素不计 | `E0204-N26` |
| M17 | 消费型模式剩余部分不计 | `E0204-N29` |
| M18 | 临时值出口不计 | `E0204-N12`、`N35`；D133-2 |
| M19 | `@tls static` 不检查 | `E0204-N32` |
| M20 | 出口边不计 | `E0204-N22` |
| M21 | 作用域出口不计 | 17 条 `E0204-N*`；D133-2/3 |

首轮 4 刀存活的原因与补强（`9e9a30fd`）：`N13` 原写法一侧 `return`，汇合只剩一条路径，测不到 `some` / `every`；`N16` / `N41` 容器是本地变量，块尾析构掩盖了 `drops`；带初值捕获没有语料；`E0114` 配对判定副作用只在以兄弟 `.jni` 为入口时出现。补强后在同一导出副本上复跑这 4 刀，各自变红（M13 用单测 D133-7）；未变异时 `spec_corpus` 2844 条全过。

## G4 实测

| 项 | 结果 |
| :--- | :--- |
| `regress --full`（导出 `e4fc3613`，链接 `node_modules`） | 44/44；总耗时 184.0 秒（基准 `cfec213f` 185.4 秒）；E16 9.6 秒（基准 9.1 秒） |
| `regress --full`（导出 `9e9a30fd`，最终态） | 44/44（含 `spec_corpus --cross-check`）；E16 2844 条全过。总耗时 333.3 秒、E16 26.3 秒——与 `--catalog` 及工作树任务并发跑，耗时不与上一行可比，以上一行的同机串行对比为准 |
| `regress --catalog` | 309/309 一致（`e4fc3613` 与 `9e9a30fd` 两次） |
| `fuzz.ts --n 3000 --seed 1202133` | 健全性缺陷 0 / 0，审计 0 |
| `skip_gate --census` 前后 | 完全相同：reported 144/6、gated 37/0、external 130/79、capability 125/0 |
| `patch_census`（当前 vs `cfec213f`） | 只有 S +1：`ownership_checker.ts:4978` `if (e.op === "??") this.tmps.push(…)`——`??` 透传别名登记，设计卡 §10.9 已预测；T / W / F / K 不变 |
| E34（工作树） | 2913 个单元，被接受单元 capability 跳过 0，缺归属标签 0 |
| `spec_corpus` | 2844 条：run 2822/2822、gap 18、known 4 |
| 工作树 `regress`（`9e9a30fd` 提交前） | 44/44，306.4 秒 |

**影响面扫描**（`impact_scan`，基准 `cfec213f` vs `e4fc3613`）：可比 6878 个文件，**新增拒绝 0、新增接受 0、其他变化 0**（普通与 `--allow-vnext` 两档都是）。新增 `E0204` 拒绝只出现在本单新语料上，`library/`、规范示例、既有语料无一受影响。

```json impact-predict
{"expected_new_reject": [], "expected_new_accept": [], "expected_other_change": []}
```

## 与设计卡的偏离（v3，设计卡 §10.10）

1. **入口模块按位置键对 σ**：设计卡核对项第 5 条原定“全部按 `Block` 身份”。实测 `check_file` 对被检文件另解析一份语法树，`pkg.entry` 的体与之不是同一对象，只能用 `解析后路径:行:列` 对上；非入口模块仍按身份。**需验收线复核这一偏离。**
2. **补齐遍不留身份戳**（`withStampRollback`）：首版排除入口仍会翻转兄弟 `.jni` 入口的 `E0114`，改为记账回滚。
3. **配对侧延后**：入口模块的函数若不在被检文件覆盖的条目范围内（配对 `.jni` / `.jn` 的另一侧），本次不计也不跳过，交给以另一侧为入口的检查（`effect_inferencer.ts:1701`）。边界：只以 `.jni` 为入口检查时，`.jn` 体内的析构点不在本次结论里。
4. 门禁内模块跳过文案带 `S2.4–S4.1` 归属（`skip_gate` 要求）；入口有错误时模块状态记 `reported`。
5. `placeCall` 覆写在接收者类型取不到时按绑定的 `dropSrc` 回退。

## 提交

- 设计卡与基线探针（第 1 段）；`e4fc3613`、`1cdd1621`、`9e9a30fd`；本日志与交接单汇总一次 `docs(tasks)` 提交。查询：`git log --grep='^Task: T-20261112-dropeff-inference'`。未推送。

## 没做 / 交接

1. **台账新登记 5 项已领号 `D342`～`D346`**（用户 2026-12-02 同意后经 `tools/ledger_seq.ts alloc D 5` 领取，发号器提交 `89e583d8`；先前用的占位号 `D_NEW_1`～`D_NEW_5` 已全部替换）。
2. **`D342`（🔴 Major）**：第 0 步核对发现的基线既有缺陷——控制流壳臂尾 `UniqueMove` 在 `jrt` 报 `READ_MOVED` 而检查器接受；与本单无关，未修。用户 2026-12-02 裁定另行排期、单开健全性小单，已记入[待办总表](../../plan/todo.md) §1。
3. **Q2 尾逗号 `E0105` 提示**：按裁定拆单，可并入 `D123` 一类的构造 / 字面量小单。
4. 其余新登记：`D343` 并行的“传递钩子”判断（结构债）、`D344` Gate 1b 门面重导出边、`D345` 蓝图摘要对比工具缺失、`D346` 普通 `std` 方法调用 Gate 1b 缺口。
5. 泛型钩子经约束方法调用再触及能力的组合未单独写语料（`dropCalls` 与约束方法边各自有覆盖）。
6. 配对侧延后（偏离第 3 条）的边界待验收线确认是否可接受。
