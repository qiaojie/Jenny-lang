# 验收报告：`T-20261204-p38-1-mut-slice-core`（`P-38` 第 1 步 `P38-1`：显式 `[]T` / `mut []T`、双轨 `Origin`+`Loan`、`mut dyn`、`arena` `active_slice_muts` 与全仓迁移）

- **验收线：** `claude-acceptance`（编排批次 `B-20261204-p38-mut-slice` 第 1 单，`ACCEPTING` 首轮）
- **验收对象：** `e7eae5f1`（相对 merge-base `4e7a94e6`，改动 183 个文件）；验收 worktree 起点 `0ab4617e` = 待验提交 + 主控登记 fuzz 种子
- **基线对照：** merge-base 只读副本 `/tmp/jenny_orch_export_D5AgF5`
- **留出探针：** [`2026-12-04_p38_1_mut_slice_core_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-04_p38_1_mut_slice_core_acceptance_probes/)（`bash run.sh <仓库根>`，真实 CLI `jenny check` / `jenny run`）
- **结论：** **退回返工**——留出探针 `H61` / `H63` / `H65` 检出 **1 个本单引入的内存健全性缺陷**（`gen.ts` D371 修复的非 gc 回退分支把“含视图分量”的元组 / 可空元组误当纯视图，`own` 不移动，运行期 `DOUBLE_DROP`；基线同程序通过）。其余审阅项（双轨令牌、16 类流向、无 `FlowImpl` 保守重借、跨模块摘要、`arena` 全入口反向求交、`!ro`/`!ef` 拆除、`Q14` 计数、台账只追加）均核对通过。

---

## 1. 门禁实测（主控事实块，验收线未重跑，直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | ✅ 46/46（42 项复用 `PREFLIGHT` `be8b9ddf` 实测，`E16x` 本次实跑 3071 条 × 6 遍差异 0）；E16 `3049/3049`、E23 健全性缺陷 `0/0`、E24 `0/0`、E27 1206 组合异常 0、E29 960 组合异常 0、E41 79 例分歧 0、E42 `120/120`、`198/198`（`formal_lags=0`） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 78（+6）/ F 27 / T 9 / R 264（-8）/ W 128（+3）/ K 41 / G 11` |
| `impact_scan` | 可比 7795 个文件，预测外变化 **0** |
| 新种子 `fuzz` | 种子 `180747005`：退出码 0，健全性缺陷 `0/0`，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径，复用 `PREFLIGHT` 判定） |

**实施方数字核对（铁律 7）：** 实施日志所报 46/46、E16 `3049/3049`、E18 141、E20 185、E27/E29 0 异常、E41 79 例、E42、E45 14/14、E46 20/20 与主控事实块一致；`impact_scan` 预测外 0 一致。`Q14` 计数“9 个文件 / 12 处”经验收线对 `git diff 4e7a94e6 e7eae5f1 --diff-filter=M` 新增 `if true {` 行逐文件复核：迁移类恰为 9 个文件 12 处（`E0106-P8` 1、`P9` 3、`P10` 2、`P11` 1、`E0202-P30` 1、`P31` 1、`E0339-P59` 1、`P60` 1、`exec_tests.ts` 1）；另有 `exec_tests.ts` 2 处与 `fuzz_ops_tests.ts` 1 处属新增测试用例而非迁移，不计入，口径正确。

---

## 2. 五维留出探针（`H01`…`H66`，待验树实测）

> 运行：`bash docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_1_mut_slice_core_acceptance_probes/run.sh <仓库根>`。`expect` 为精确诊断码集合（`-` 为零诊断）；`run:` 行跑 `jenny run`（`test` 表示跑蓝图 `test` 块，断言可区分的计算值）。

### 2.1 维度 1：本地（`local/`，39 个文件，全部符合）

| 编号 | 攻击点 | 期望 | 实测 |
| :--- | :--- | :--- | :--- |
| H01 | `C-B1` 多跳：`t` 经 `r` → `r2` 两跳只读借用后 `cur = t` | `E0202` | ✅ |
| H02 | `C-B1`：`t` 先被独占重借 `t2` 后 `cur = t` | `E0106,E0202` | ✅ |
| H03 | `C-M1` 正例：`merge(l, r)`、包装函数 `return (h, t)` 后 `g(rl, r)`，断言 314 | `-` + run pass | ✅ |
| H04 / H05 | `C-M1` 反例：`g(v.as_mut_slice(), v.as_slice())`、`g(m, m)` | `E0106` | ✅ |
| H06 / H07 / H08 | 核对补充 #1：同名遮蔽版 vs 改名版（均零诊断且运行值 41），遮蔽后外层 `m` 写仍报 | `-` / `-` / `E0202` | ✅ |
| H09 / H10 | 无 `FlowImpl` 保守重借：`dyn` 方法、泛型约束 trait 方法返回视图，`r` 死后写 `m` | `E0202` | ✅ |
| H11 / H12 | 有 `FlowImpl`：返回值不借 `m` 时放行（不过度保守）；两层转发借 `m` 时报 | `-` / `E0202` | ✅ |
| H13 / H14 | `E-M1`：内层 `get_mut()?` 经只读降级逃出块；函数直接返回 `get_mut()?` | `E0203` / `E0328` | ✅ |
| H15 / H16 | 泛型实参：隐式推断 `id((m, 1))`、类型位 `Vec<mut []i64>` | `E0515` / `E0203,E0515` | ✅ |
| H17 / H18 | `enum` 载荷、`[1]mut []i64` 元素 | `E0203` | ✅ |
| H19 | `D371`：`own m`（`mut []T`）、`own` 形参传 `mut []T` / `[]T`，断言 22 | `W0203` + run pass | ✅ |
| H20 / H21 | `[]T` 形参写元素；`[]T` → `mut []T` | `E0106` / `E0345` | ✅ |
| H22 / H23 | `impl SumExt for []i64` 只读 `self` 回退到 `mut []i64`（断言 14）；`mut self` 方法不回退 | `-` / `E0339` | ✅ |
| H24 | `Q3`：已有 `mut []T` 传 `mut []T` 形参多写 `mut` | `E0106` | ✅ |
| H25 / H26 / H27 | `new mut []T`、`mut []T?`、`mut []? T ⪯ []? T` | `E0105` / `W0304` / `-` | ✅ |
| H28 / H29 | 只读 `borrow` 守卫投影 `as_slice()` 后写；`str.as_bytes()` 写 | `E0106` | ✅ |
| H30 / H31 | `new stack` 产出 `mut []T`（断言 11）；`split_at_mut` 解构两段写 + `swap`（断言 1050） | `-` + run pass | ✅ |
| H32 | `mut dyn` 经函数转发为独占重借（`D369`） | `E0202` | ✅ |
| H33 / H34 / H35 | 闭包捕获 `mut []T`；复制含独占视图元组；`mut` 出参 `dests` | `E0106` / `E0106,E0202` / `E0202` | ✅ |
| H36 / H37 / H38 / H39 | 直传 `g(t.p0, t.p1)`；`slice_mut` 存活期写源；区间下标只读；包装函数两段存活期读源 | `E0106` / `E0202` / `E0106` / `E0106` | ✅ |

### 2.2 维度 2 / 3 / 5：成员导入、模块限定、`.jni`/`.jn` 配对（`mod/`，7 个包目录，全部符合）

| 编号 | 攻击点 | 期望 | 实测 |
| :--- | :--- | :--- | :--- |
| H40 / H41 | 模块限定 `lib.first` / `lib.second`（配对 `.jni`/`.jn`，跨模块 `FlowContract`）：借 `m` 时报、不借时放行 | `E0202` / `-` | ✅ |
| H42 / H43 | 成员导入 `import lib.{head_mut}`：返回 `mut []T` 存活期读源报；内层块后恢复（断言 32） | `E0106` / `-` + run pass | ✅ |
| H44 | 模块限定泛型 `lib.id(m)` | `E0515` | ✅ |
| H45 | 依赖包 `struct S { m: mut []i64 }`：从 `case` 侧零诊断，`lib/mod.jn` 直查报 `E0203` | `-` | ✅（依赖包按包单独做所有权检查，基线对 `Vec<[]i64>` 字段同口径，非本单问题） |
| H46 | `.jni` 声明 `mut []i64`、`.jn` 实现 `[]i64` | `E0114` | ✅ |

> 维度 2 中“重命名导入”不适用：现行文法 `import a.{X}` 不支持 `as` 重命名（`import a.{x as y}` 报 `E0105`，`as` 只用于 `import c … as X`）。

### 2.3 维度 4：同名异源 / 局部遮蔽

见 H06 / H07 / H08（成对同构：遮蔽版与改名版结论一致；遮蔽反例仍报）。撤回变异 MA 证明该维度被语料 `E0106-P28` / `E0106-P12` 锁住（见 §3）。

### 2.4 `C-M2` `arena` `active_slice_muts` 运行期补充入口（`arena/`，全部符合）

| 编号 | 入口 | 期望 | 实测 |
| :--- | :--- | :--- | :--- |
| H50 | 元素对象 `p.get_mut()` / `p.get()` 撞整段 `mut []T`；部分重叠子区间 `s[1..3].get()` 撞 `s[0..2]` 的 `get_mut`、不重叠 `s.at(2).get()` 放行；反向顺序 `get()` 后 `get_mut()`；退出块后恢复 | 全部返回 `ArenaError.Borrowed` 分支值 / 恢复后正常；`test` 断言 107 / 208 / 321 / 410 / 545 | ✅ |
| H51 | `@safe` `p.x = v`、`*p`、`f(mut p.x)`、`s[i]` 读撞 `active_slice_muts`；不重叠 `s[3] = 5` 放行 | 前 4 个 `RUNTIME_BORROW_VIOLATION`，第 5 个 pass | ✅ |

### 2.5 `D371` 修复对抗（`d371/`）——**检出本单缺陷**

| 编号 | 构造（均为**非 gc 程序**，除 H66） | 期望 | 待验树实测 | 基线 `4e7a94e6` 实测 |
| :--- | :--- | :--- | :--- | :--- |
| H60 | 纯视图结构体 `V { s: []i64 }`：`val w2 = own w` 后照常用 `w` | `W0203` + pass | ✅ | ✅ |
| **H61** | 元组 `(Vec<i64>, []i64)` 经 `own` 形参 `sink(own t)` | `-` + pass | ❌ **`[DOUBLE_DROP] Vec 缓冲区被重复释放`** | ✅ pass |
| H62 | 纯视图结构体经 `own` 形参传参后照常用 | `W0203` + pass | ✅ | ✅ |
| **H63** | 元组 `(Vec<i64>, []i64)` 本地 `val t2 = own t` | `-` + pass | ❌ **`[DOUBLE_DROP]`** | ✅ pass |
| **H65** | 可空元组 `(Vec<i64>, []i64)?` 经 `own` 形参 | `-` + pass | ❌ **`[DOUBLE_DROP]`** | ✅ pass |
| H66 | 同 H63，但程序含 `new gc N {…}`（触发 gc 降级层） | `-` + pass | ✅ | — |

**根因（已定位）：** `compiler/src/backend/js/gen.ts` `isViewExprType`（约 2248–2259 行）只在 `this.gcState.lower?.predIndex` 存在时调用共享谓词 `isViewType(...) === "yes" && needsDropType(...) === "no"`；而 `gcState.lower` 只在程序含 `gc` 语法时才由 `lowerModuleGc` 填充（约 602–606 行）。**绝大多数非 gc 程序走手写回退分支**：`TypeTuple` 用 `items.some(isViewExprType)`、`TypeNullable` 直接递归，于是“含任一视图分量”的元组即被当作纯视图，`OwnExpr` 发 `rt.use` 不移交；检查器侧（`ownership_checker.ts#ownMoves`，`isViewType ∧ ¬needsDrop`）判定该元组含 `Vec` 拥有分量、`own` 是真移动并接受程序——两侧不一致，被调方 / 新绑定与原槽各析构一次，`DOUBLE_DROP`。H66 证明同一程序走共享谓词路径时正确。这正是第 0 步核对补充“【D371 触点补全】gen 判定视图须用与检查器同一个 IsView 谓词”未落实的部分：只在 gc 路径共享，非 gc 路径仍是按语法形状的平行判定。基线 `4e7a94e6` 无此分支（`OwnExpr` 一律 `rt.take`），同程序通过，**确认为本单引入**。

**为何门禁未拦：** E20 `exec_tests.ts` #185 的 `ViewGc` 用例本身含 `gc` 字段（走谓词路径）；E23/E24/新种子 fuzz 生成器不产生“拥有值 + 视图”混合元组的 `own`。

---

## 3. 撤回变异（验收线自做 6 刀，均在 `/tmp` 独立副本上只改一处，测完已删除）

| 刀 | 撤回内容 | 执行 | 结果 |
| :--- | :--- | :--- | :--- |
| **MA**（核对补充 #1 令牌身份） | `ownership_checker.ts` `bindingMatchesLoan` 去掉 `inf.seq === b.seq`（只按名字 + 代际匹配） | `spec_corpus --only=E0106,E0202,E0203,E0207` + H06–H08 | ✅ 变红：`E0106-P28 ❌ 多 E0202`、`E0106-P12 ❌ 多 E0106`（491 条中 489 通过）；H06 多报 `E0202` |
| **MB**（核对补充 #2 无 `FlowImpl` 保守重借） | `callApply` 的 `FlowContract` 分支删去 `edge.dest === "ret"` 时的 `addArgLoan` | 同上 + H09/H10/H12/H40 | ✅ 变红：`E0202-N136`、`E0202-N140` 缺 `E0202`；H09/H10 漏报。H12/H40（有 `FlowImpl` / 跨模块摘要）不受影响，符合预期 |
| **MC**（核对补充 #3 摘要 v2 失败关闭） | `flow_summary.ts` `parseSummaries` 的 `obj.version !== 2` 改为 `false` | `tests/sema/flow_summary_tests.ts` | ✅ 变红：`AssertionError: Missing expected exception` |
| **MD** / **MD2**（核对补充 #4 `arena mut []T`） | 分别、再同时撤回 `core/arena_access.ts:90` 与 `decl_check/post_inst.ts:264` 的 `!mutable` | `spec_corpus --only=E0327,E0203,E0328` | ⚠️ 仍绿（11/11、87/87）：`E0327-N9/N10` 由别处的 `ArenaStorable` 判定报出 `E0327`。拒绝结果已被语料锁住，这两处 `!mutable` 属防御性改动、无独立锁（记为告知项，不构成漏测：可观察行为已锁） |
| **ME**（`C-M2` 对象写入口反向求交） | `arena_rt.ts` `hasWriteConflictForObj` 删去 `activeSliceMuts` 一项 | E46 `fuzz_ops_tests.ts` + H50/H51 | ✅ 变红：`19 passed, 1 failed`（`clash_at_set 期望 510，实得 5`）；H50 `test` 断言失败；H51 `safe_field_write` / `safe_mut_field_arg` 由故障变 pass |

实施方自报的 7 刀（M1–M6 + M4b）与本表互补，验收线未重复。

---

## 4. 修法性质独立判定

| 修复项 | 验收线判定 | 依据 / 唯一定义处 |
| :--- | :--- | :--- |
| 双轨 `Origin`+`Loan`、规则 0 统一锁判定（`D367`、`D369`） | **根本** | 唯一入口 `frozenHit` / `exclusiveHit` + `bindingMatchesLoan`；令牌 `loan:<name>@<seq>#<gen>` 带全局唯一 `Binding.seq`（MA 证实被锁） |
| 无 `FlowImpl` 保守重借、`reborrowRet` / `reborrowDests` | **根本** | `callApply` 单一流向汇合；`flowContractEdges` 的 `in` 边并入 Loan（MB 证实被锁） |
| 跨模块摘要 v2 失败关闭 | **根本** | `flow_summary.ts` `parseSummaries` + `sigKey`（`JSON.stringify` 类型含 `mutable` 位） |
| 泛型实参 `¬IsExclusiveView`（`D370`） | **根本** | `sema/predicates.ts` `isExclusiveViewType` 单一谓词，`decl_check` 三个实参入口（推断 / 显式 / 运算符）共用 |
| `arena` `active_slice_muts` 全入口反向求交 | **根本** | `arena_rt.ts` 四个冲突函数 `has{Read,Write}ConflictFor{Obj,Slice}` + `read_field` 非对称项，全部入口收敛（ME 证实被锁） |
| `arena_elide` 将 `borrow_mut_slice` 计入 `isMut` | **根本**（最小改动） | E41 79 例分歧 0；实施方 M4b 变红 |
| `!ro` / `!ef` 拆除 | **根本** | `git grep '!ro\|!ef\|retRo\|destsRo\|retEf\|destsEf' compiler/src compiler/runtime` 仅余两行退役说明注释（`ownership_checker.ts:1794`、`:2781`）；`builtin_sync.ts` 两处 `!row` 为无关命中 |
| **`D371` `gen.ts` `OwnExpr` 视图分支** | **gc 路径根本；非 gc 回退分支为按语法形状的平行判定（补丁性质），且引入健全性缺陷** | `gen.ts` `isViewExprType`：`predIndex` 仅在 gc 降级层存在时可用，其余走手写 `TypeSlice/TypeDyn/TypeFn/str/Nullable/Tuple.some` 判定，与检查器 `isViewType ∧ ¬needsDrop` 不一致（§2.5） |

---

## 5. 退回返工清单（必改）

1. **【健全性·必改】`gen.ts` `isViewExprType` 非 gc 回退分支与检查器不一致**：删去手写回退判定，非 gc 程序也必须用与检查器同一个谓词（`sema/predicates.ts` 的 `isViewType(...) === "yes" && needsDropType(...) === "no"`）。做法由实施线择一：不论程序是否含 `gc` 语法都构建 / 取得 `PredIndex`，或改读检查器写在 Core 节点上的判定结果；**不得**再按 `TypeTuple.some` / `TypeNullable` 等语法形状特判。
2. **【回归锁】** 把留出探针 `H61`（元组经 `own` 形参）、`H63`（元组本地 `own` 绑定）、`H65`（可空元组经 `own` 形参）固化为**非 gc 程序**的运行期回归（`exec_tests.ts` 或 `mode: run` 语料，断言 0 违例与计算值），并补一条非 gc 纯视图结构体 `own` 的正例（参照 H60 / H62），确保回归在没有 `gc` 语法的程序上执行。
3. **【撤回变异】** 在任务日志补一刀：把第 1 条改回按形状判定（或让非 gc 路径恒判视图）后，第 2 条回归须变红（`DOUBLE_DROP`）。
4. 复核 `for own`（`gen.ts` 约 3541 行）与 `own` 形参实参路径同样只经该谓词（第 0 步核对补充已点名这两个触点），在日志记下证据。

---

## 6. 结论

- **结论：退回返工。** 本单健全性缺陷 **1** 个（`H61`/`H63`/`H65` 同一根因），首轮、根因清晰、修复范围局限在 `gen.ts` 一个判定函数，属本单范围内的局部修复（`local_fix`），可由编排器自动退回实施线。
- 因结论为退回返工，`D367` / `D369` / `D370` / `D371` / `AF1` 台账与 `P-38` 提案状态**不追加“已验收”**；复核轮通过后再收尾。

---

## 需留意事项（告知）

1. **本单引入健全性缺陷 1 个（退回原因）**：非 gc 程序里对“拥有值 + 视图”混合元组 / 可空元组写 `own`，检查器接受、运行期 `DOUBLE_DROP`（`H61`/`H63`/`H65`，基线通过）；根因在 `gen.ts` `isViewExprType` 非 gc 回退分支，见 §2.5、§5。未新登台账（本单引入，随返工修复）。
2. **门禁覆盖面提醒**：E20 #185 的 D371 回归只在含 `gc` 的程序上执行，覆盖不到 `gen.ts` 的非 gc 路径；fuzz 生成器不产生混合元组的 `own`。返工第 2 条补齐。
3. **防御性改动无独立锁**：`core/arena_access.ts:90`、`decl_check/post_inst.ts:264` 的 `!mutable` 撤回后 `E0327-N9/N10` 仍由 `ArenaStorable` 判定报出，可观察行为已锁，两处属纵深防御（MD/MD2）。
4. **依赖包所有权检查口径**：依赖包内 `struct` 含 `mut []T` 字段从使用方检查时不报，直查依赖包报 `E0203`（H45）；基线对 `Vec<[]i64>` 字段同口径，属按包检查的既有设计，非本单问题，未登记。
5. **维度 2 重命名导入不适用**：现行文法 `import a.{X}` 无 `as` 重命名，成员导入维度以 `import lib.{head_mut}` 代替（H42/H43）。
6. 实施期登记的 `D376`、`D377`（基线既有）与 `FM2`（归 `P38-2`）已核对存在，本轮不重复计入。

## 流程摩擦

无。
