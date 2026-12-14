# 验收报告：`T-20261204-p38-2-jrt-oracle-and-formal`（`P-38` 第 2 步收官 `P38-2`）

- **验收线：** `claude-acceptance`（独立验收，编排批次 `B-20261204-p38-mut-slice` 第 2 单）
- **日期：** 2026-12-04
- **验收对象提交：** `e64da1ea`（实施提交 `b802a788`；相对 merge-base `9fc3d58f` 改动 88 个文件），验收 worktree 起点 `e5f97fbd`
- **基线对照副本：** `/tmp/jenny_orch_export_ZOAHQR`（merge-base，只读）
- **交接单：** [`docs/handoff/T-20261204-p38-2-jrt-oracle-and-formal.md`](../handoff/T-20261204-p38-2-jrt-oracle-and-formal.md)
- **留出探针：** [`2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/)（`bash run.sh <仓库根>`）
- **结论：** **退回返工**

## 一句话结论

`jrt` 独占标签树的**检出侧**扎实（15 个绕检反例全部报 `EXCLUSIVE_VIOLATION`），形式化 16 槽、`E42`、诊断/内建登记、四微矩阵语料与知识包也都到位；但**误报侧不合格**：检查器零诊断、基线 `jrt` 正常 `pass` 的合法程序，在本单 `jrt` 上报 `EXCLUSIVE_VIOLATION`，共 12 个探针（含知识包亲自推荐的“行内临时传参”写法和 `if f(v.as_mut_slice()) > 0 { v.push(1) }` 这类常见写法）。按 `corpus.ts#isBad` 的口径，这类结果属于最高优先的内存健全性缺陷（`bad`），违反交接单“零误报”的要求，所以退回返工。

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 46/46（42 项复用 PREFLIGHT `f3350d9b` 实测，`E16x` 本次实跑：3105 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `78 / 27 / 9 / 264 / 128 / 45（+3） / 11` |
| `impact_scan` | 可比文件 7968 个，预测清单之外的变化 0 处 |
| 新种子 `fuzz` | 种子 `180747012`，退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check`（X1–X5） | 复用 PREFLIGHT 同提交 `f3350d9b`：全部 ✅ |
| `E42` | `predicate 133/133, matrix 238/238 (compiler_lags=16, formal_lags=0)` |
| `E18` / `E20` / `E46` | 142 passed / 188 passed / 21 passed |

**核对实施方数字：** 日志 §3.1 的 46/46、E14 79 条、E16 3105 条（run 3083/3083）、E18 142、E20 188、E23/E24 健全性缺陷 0/0、E42 133/238、E46 21 与事实块逐项一致；`jrt_tests` 142、`exec_tests` 188 我在 `/tmp` 导出副本上复跑一致（`exec_tests` 耗时 47.1 s）。

**门禁覆盖面提醒：** 上述门禁全绿，但没有一个覆盖到本报告发现的误报形态——`E23` / `E24` / `fuzz` 的生成器很少产出“同一表达式里先把视图/`mut dyn` 作为临时值或实参借出、再访问宿主”的程序，`E16` 的 `spec_corpus` 正例也没有这类组合。

---

## 2. 五维留出探针

探针目录：`2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/`。`ok/` 是五维合法正例（断言可区分的计算值），`fp/` 是验收发现的误报最小复现，`byp/` 是 `--unchecked` 绕检反例。每个探针都在本单树和 merge-base 基线副本上各跑了一遍。

### 2.1 合法正例（期望：check 零诊断，`run` 结果 `pass`）

| 编号 | 维度 | 构造 | 本单 | 基线 |
| :--- | :--- | :--- | :--- | :--- |
| K01 | 本地 | 行内临时传参、`slice_mut`、提前 `return` / `break` / `continue` 时持有独占视图、`?` 传播后宿主 `push` | ✅ pass | ✅ pass |
| K02 | 本地·`mut dyn` | 具体宿主与 `mut []i64` 各自擦除为 `mut dyn`，传参后同一表达式继续经 `e.peek()` 读 | ❌ **`EXCLUSIVE_VIOLATION`** | ✅ pass |
| K03 | 成员导入 + `type` 别名 | `import case.a.{keep, fill, Cnt, poke}`、`type MS = mut []i64`，重借在内层块结束后宿主可写 | ✅ pass | ✅ pass |
| K04 | 模块限定 | `a.fill(m, 5)`、`a.keep(m)[0] + m[1]`、`a.poke(mut c) + c.x` | ❌ **`EXCLUSIVE_VIOLATION`**（`a.poke(mut c) + c.x`） | ✅ pass |
| K05 | 同名异源 | 相继的兄弟块复用同名 `m` 指向不同宿主，形参也叫 `m`；与改名版成对比较，结论一致（`E0316` 禁止遮蔽，所以改测相继复用） | ✅ pass | ✅ pass |
| K06 | `.jni`/`.jn` 配对 | 蓝图声明的 `impl Acc` 方法与自由函数接 `mut []T`，方法内 `split_at_mut` 并转调 | ✅ pass | ✅ pass |
| K07 | 本地·可空/数组/合流 | `mut []? T` 窄化、`[4]i64` 视图 `split_at_mut`、`if` 合流产出 `mut []T`、`for` 中途 `break` 后写 | ✅ pass | ✅ pass |
| K08 | 本地·arena/闭包/错误 | `arena(mut) []T.get_mut()?` 视图拆分写、`ArenaError` 经 `catch` / `?` 提前退出时持有独占视图、栈闭包 `fn[m]` 调两次 | ✅ pass | ✅ pass |

### 2.2 误报最小复现（期望 `pass`；本单全部误报 `EXCLUSIVE_VIOLATION`，基线全部 `pass`）

| 编号 | 写法 | 本单 `jrt` 报错要点 |
| :--- | :--- | :--- |
| F01 | `once(e) + e.bump(1)`（`e: mut dyn`，`once(d: mut dyn Bump)`） | 父标签 #1 在实参子标签 #2（创建于实参 `e` 处）存活期被读 |
| F02 | `once(e) + once(e)` | 同上，第二次传参时触发 |
| F03 | `c.x = once(mut c) + 10` | 宿主 `cell` 在实参独占标签存活期被读 |
| F04 | `once(mut c) + c.x` | 同上 |
| F05 | `m[0] = show(m) + 1`（`show(d: dyn Show)`，`m: mut []i64` 只读擦除） | 父标签在只读降级子标签存活期被写 |
| F06 | `keep(m)[0] + m[0]`（`keep` 返回重借） | 返回重借的临时视图在取下标后仍冻结 `m` |
| F07 | `v.as_mut_slice()[0] + v[0]` | 临时根独占视图在取下标后仍锁住宿主 `buf` |
| F08 | `first(v.as_mut_slice()) + v[0]` | 行内临时传参（知识包推荐写法）调用返回后仍锁住宿主 |
| F09 | `if first(v.as_mut_slice()) > 0 { v.push(1) }` | 条件里的临时标签一直活过整个 `if` 块体 |
| F10 | `if v.as_mut_slice().len() > 1 { v.push(1) }` | 同上 |

对照：`get(m) + m[0]`、`get(m) + get(m)`（`mut []T` 形参，在被调方入槽时重借，出口释放）、`sum(m)` 只读切片形参、`val a = once(e)` 单独一行后再用 `e`、`while first(v.as_mut_slice()) < 8 { v.push(1) }` 在本单都是 `pass`。

**共同根因（验收线判断）：** 存放在**语句级临时值**（`rt.tmp` / `temps`，到 `tend` 才释放）里的独占标签或只读降级标签，寿命被拉长到“整条语句结束”；而检查器（以及知识包写的“exclusive lock ends immediately after call”）认为借用在调用返回或最后一次使用时就结束了。具体有三处：

1. `gen.ts` 的实参降级：栈 `dyn` / `mut dyn` 实参（约 `gen.ts:5860`、`5983`–`5986`，本单新加的 `rt.tmp(...)` 包装）把实参重借标签挂在语句临时上，而不是挂在被调方形参槽上（`mut []T` 形参是在被调方入槽时重借、出口释放，所以不受影响）；
2. 右值视图（`v.as_mut_slice()`、返回重借 `keep(m)`）作为实参、接收者或下标基底被消费后，它的根标签或重借标签仍留在语句临时里；
3. `if` 条件（以及同类“语句包住块体”的位置）里的临时值要到整个 `if` 语句结束才释放，所以块体里访问宿主就撞上了。

同形的 `while first(v.as_mut_slice()) < 8 { v.push(1) }` 实测 `pass`（`while` 条件临时值的释放时机与 `if` 不同），这也说明问题出在临时值寿命与标签的绑定方式，而不在区间判定本身。

### 2.3 绕检反例（`--unchecked`，期望 `EXCLUSIVE_VIOLATION`）

`B01`（14 个函数）+ `B02`（1 个函数）共 15 个，本单 **15/15 全部报 `EXCLUSIVE_VIOLATION`**：`Q01d` 双独占写、宿主 `push`、宿主读、只读降级存活期写父、`split_at_mut` 后写父、同源两次 `as_mut_slice`、`[N]T` 宿主直访、`mut dyn` 宿主读、返回重借存活期写父、`for x in m` 体内写、`new stack` 重借后写父、栈闭包存活期外层读、`slice_mut` 兄弟区间重叠、宿主重赋值、经只读降级视图写元素。

---

## 3. 撤回变异（`/tmp/p382mut` 导出副本，每刀只改一处，测完已删除）

| 刀 | 撤回内容 | 结果 |
| :--- | :--- | :--- |
| V1 | `jrt.ts:1934` 只读降级标签禁写分支改为恒假 | **仍全绿**：`jrt_tests` 142 passed、`exec_tests` 188 passed；留出探针 `B02 b_ro_view_write` 由 `EXCLUSIVE_VIOLATION` 变成 `pass` → **漏测** |
| V2 | `jrt.ts:1945` 写访问也跳过只读子标签 | 变红：`jrt_tests` `Missing expected exception: 只读降级存活期间写父 m1 应抛 EXCLUSIVE_VIOLATION`（`exec_tests` 仍 188 passed） |
| V3 | `jrt.ts:4547` `exit()` 不再释放槽内标签 | 变红：`jrt_tests` 抛 `Fault EXCLUSIVE_VIOLATION: 宿主载体（cell）在活跃独占标签 #1 … 存活期发生冲突读访问` |
| V4 | `corpus.ts:212` `isBad` 不再判 `EXCLUSIVE_VIOLATION` | 变红：`fuzz_ops_tests` `20 passed, 1 failed` |
| V5 | `formal_diff.ts:516` `isExclusiveView` 槽恒为 false | 变红：`formal_diff` 报 `predicate 0/133` 失配 |

补充：把 `discardScopesAndTempsTo` 里的两处释放（`jrt.ts:4666`、`4693`）撤掉后 `jrt_tests` / `exec_tests` 仍全绿。这两处是 `exit()` 之后的兜底，正常故障拆除已经由 `exit()` 释放，所以不单独算漏测，仅在这里记录。

实施方报的 M1–M4 我没有逐刀复做；V2–V5 与它们是同一批靶标的不同切法，结果吻合。

---

## 4. 修法性质独立判定

| 项 | 判定 | 唯一定义处 / 说明 |
| :--- | :--- | :--- |
| `EXCLUSIVE_VIOLATION` 登记（`next/08` §4、`core/04` 16→17、`marker.jni` `FaultCode.ExclusiveViolation`、`builtin_sync.ts` 映射） | 根本 | 真值源加生成物，四项 `*-check` 零漂移 |
| `jrt` 标签树数据结构、`checkExclAccess`、`splitAtMut`、`releaseExclTag` 重挂 | 根本（结构对路） | `jrt.ts` `Runtime` 实例状态，零模块级状态（`E37` 一致） |
| 标签与语句临时值的寿命绑定（实参 `rt.tmp`、右值视图消费、`if` 条件） | **缺陷（本单引入）** | 见 §2.2，需要返工 |
| `corpus.ts#isBad`、`ref_exec` 捕获表 | 根本 | 与第 0 步确认项 3 一致 |
| Lean `STy.mutSlice` / `mutDyn`、第 16 槽 `isExclusiveView`、`formal_diff` 16 槽 | 根本 | 0 `sorry` / 自定义公理（`grep` 只命中注释），`E42` 1:1 |
| 知识包刷新 | 根本 | 旧写法 `mut s: []T` 写元素、`var s = v.as_slice(); s[0] = 1` 已清零（`SKILL.md:90` 只作为反例出现）；但 `SKILL.md` 写的“`fill_inc(v.as_mut_slice())` exclusive lock ends immediately after call”与当前 `jrt` 行为不符（F08），返工修好 `jrt` 后自然一致 |
| 既有单测改写（`jrt_tests` `D336` 段、`exec_tests` `new stack` 标注） | 合理 | 均按 `P-38` §4.2 与“`[]T` 恒只读”调整，没有放宽断言 |

台账核对：`D378`、`G-54`、`FM2` 只追加，`FM2` 总览短状态更新为“已修，待独立验收”属卡片式台账允许的写法。本轮结论为退回，所以**不追加“已验收”**，不改提案状态，也不勾 `todo.md`。

---

## 5. 健全性判定与返工清单

- **本单健全性缺陷：1 类（根因 1 个，12 个探针实例）**——合法程序在本单 `jrt` 上触发 `EXCLUSIVE_VIOLATION`，`corpus.ts#isBad` 会把它判为 `bad`（内存健全性缺陷），基线副本全部 `pass`，确认是本单引入。
- 首轮发现，根因清晰、在本单范围内（`jrt` / `gen.ts` 标签寿命），按 SOP §5 第 4 条给 `REWORK`。

**返工条目：**

1. **【根因修复】让临时值上的标签寿命对齐检查器的借用区间**：
   - 栈 `dyn` / `mut dyn` 实参的重借标签，在调用返回时释放（返回值不携带该借用时），或者像 `mut []T` 形参那样改成在被调方形参槽建子标签、出口释放；不能挂在语句级 `rt.tmp` 上活到语句结束（F01–F05、K02、K04）；
   - 右值视图（`v.as_mut_slice()`、返回重借的调用结果）作为实参、接收者或下标基底被消费后，在该操作结束时释放它的标签；返回值确实携带重借（`FlowContract` `reborrowRet`）时，标签随结果值转移，不要提前释放（F06–F08）；
   - `if` 条件（以及其他“语句包住块体”的位置，如 `match` 的被匹配表达式、`if … is` 的被测表达式，请一并自查）里的临时标签在进入块体之前释放（F09、F10）；
   - 修法写进任务日志并标明根本 / 临时；不要按探针语法形状逐个特判。
2. **【锁死回归】** 把 `fp/F01`–`F10` 与 `ok/K02`、`K04` 作为合法正例加入 `exec_tests.ts`（或可执行的 `spec_corpus` 正例），断言计算值、`pass`，以及 `leakedExclusiveTags(0) === 0`；同时补“同一表达式先借出、后访问宿主”的变体（`match` 被匹配表达式、`if … is`、方法接收者 `.len()`）。
3. **【补测】** 为 `jrt.ts:1934`“经只读降级标签写入”分支补一条直接单测（可照搬 `byp/B02_ro_write.jn`），确保撤回该分支会变红（V1 当前漏测）。
4. **【复核】** 返工后在导出副本跑本报告的探针 `bash docs/design/archive/v0.2-acceptance-probes/2026-12-04_p38_2_jrt_oracle_and_formal_acceptance_probes/run.sh <仓库根>`，要求全部 OK，再跑全量 `regress` 与 `--catalog`。

---

## 需留意事项（告知）

1. **门禁覆盖面**：`E23` / `E24` / `fuzz`（含本轮种子 `180747012`）与 `E16` 全绿，但都没有覆盖“同一表达式或条件里先把独占视图/`mut dyn` 作为临时值借出、再访问宿主”的形态；这类误报只能靠留出探针发现。建议返工时考虑让差分生成器产出这类组合（非强制）。
2. **知识包与运行时一致性**：`SKILL.md` 的 `fill_inc(v.as_mut_slice())` 示例注释承诺“调用结束独占锁即解除”。按检查器语义这句话是对的，当前 `jrt` 不符（F08），返工修好 `jrt` 后无需改知识包。
3. 本轮没有发现基线既有的范围外缺陷，没有新登记台账。

## 流程摩擦

无。
