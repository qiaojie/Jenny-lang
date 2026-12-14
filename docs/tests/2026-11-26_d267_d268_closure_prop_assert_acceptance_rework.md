# T-20261126-d267-d268-closure-prop-assert 复核验收报告（返工轮）

- **验收线：** claude-acceptance（`opus-high`），2026-11-26
- **验收对象：** `orch/T-20261126-d267-d268-closure-prop-assert` @ `d4927c0d`（相对 merge-base `dc451210` 改动 33 个文件）
- **交接单：** [`T-20261126-d267-d268-closure-prop-assert.md`](../handoff/T-20261126-d267-d268-closure-prop-assert.md)；**任务日志：** [`T-20261126-d267-d268-closure-prop-assert.md`](../log/tasks/T-20261126-d267-d268-closure-prop-assert.md)
- **探针：** [`2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/README.md)
- **结论：** **退回返工**。`D267` 修复合格；`D268` 还有 1 处本单引入的检查器 / `jrt` 分派不一致（测试区 `assert` 与 `.jn` 私有 `fn assert`），其中一格构成类型健全性缺陷。`D270`（fuzz 过滤）修复合格。

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full` | 41 / 41 通过（E16 2122 条 run 2093/2093；E18 94；E19 tsc 0；E20 93；E23 / E24 健全性缺陷 0/0；E41 74 例 [对抗 52，check 过检 52 / 例外 0] 分歧 0，E-M2 抓 17 例） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | 51 / 21 / 6 / 301 / 106 / 38 / 9（与实施方报的“7 项零增长”一致） |
| `impact_scan` | 可比 4876 个；预测外变化 0 处 |
| 新种子 fuzz | 种子 `775151001`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 0 |

实施方日志里的单项数字（E18 94、E20 93、E41 对抗 52 / 例外 0、patch_census 合计行、`--catalog` 一致）与事实块逐项吻合。fuzz 种子池 `1969 → 1960`、`775151000` 0/0 为实施方自报，本轮按要求不重跑 fuzz。

## 2. 改动审阅

| 文件 | 改动 | 判断 |
| :--- | :--- | :--- |
| `verify/decl_check/check.ts:1488` | 块体闭包 `blockLits(dc, e.body, null, cenv)` | 根本：与 `visitFn` 等全部函数体调用点同一入口；非 void 闭包仍由 `checkReturnExits` 报 `E0336`（探针 `b3`、`b4` 基线 = 当前） |
| `tools/arena_elide_diff.ts` | 清空 `CHECK_EXEMPTIONS`，加 `d268_user_assert_cb_kill` | 符合交接单 |
| `core/builtin_assert.ts`（新增） | 单一判定 `isBuiltinAssertCall`：裸名 `assert`、非局部、`declKey === undefined` | 只 import `core/ast.ts`，后端未 import `verify/`；全仓 `"assert"` 名字比较只剩此处与 `resolver.ts` 的 `VALUE_BUILTINS`（`D269` 范围） |
| `backend/js/gen.ts`、`backend/js/arena_elide.ts` | 改读单一判定；删 `PURE_FREE_FNS` | 符合 |
| `verify/decl_check/call_sig.ts`、`check.ts:1179` | 改读单一判定 | 符合；见 §4 撤回 X4 无锁 |
| `resolve/stamp_package.ts` `stampInputs` | 同一物理文件的各围栏段互为 `pair` | **有缺陷，见 §3** |
| `tools/fuzz.ts:875` | 按模块茎去重 `> 1` 才跳过 | 根本（唯一过滤定义处），符合 Q2 选 A |
| `surface/02 §2` | 补“`assert` 不是保留名，测试区有用户声明可见时内建让位” | 措辞与裁定一致；与“`.jn` 中没有这个名字”的现行条文张力已由 Q1 选 A + `D269` 登记 |

## 3. 本单引入的缺陷：测试区 `assert` 的分派在检查器与 `jrt` 之间不一致（R1）

**现象（探针 `a5c`、`a5e`，入口 `case.jni`）：** 配对 `.jn` 有一个**未在 `.jni` 声明的私有** `fn assert`，`jenny_test` 区调用 `assert(...)`。

| 探针 | `.jn` 私有声明 | 测试区 | `check case.jni` 基线 → 当前 | `run case.jni` 基线 → 当前 |
| :--- | :--- | :--- | :--- | :--- |
| `a5c` | `fn assert(c: bool) -> void`（体内越界） | `assert(true)` | 零诊断 → 零诊断 | pass → **fault**（执行了私有用户函数） |
| `a5e` | `fn assert(x: i64) -> i64` | `assert(true)` | 零诊断 → 零诊断 | pass → **illtyped**（`jrt：boolean 不能定型为 i64`） |

- 检查器口径：测试区看不到 `.jn` 私有项（对照 `a5d`：测试区调私有 `helper()`，`check case.jni` 报 `E0347`），所以测试区的 `assert` 按内建处理、按 `bool` 检查实参。
- `jrt` 口径：测试区的 `assert` 带上了指向 `.jn` 私有 `fn assert` 的 `declKey`，`isBuiltinAssertCall` 判为非内建，生成器调用私有用户函数。
- 两边对同一调用点分派到不同实体。`a5e` 是**检查放行、运行期 `illtyped`** 的类型健全性缺陷；基线两格都是 pass（内建），**本单引入**。
- 按 surface/02 §2 新补条文，内建只在“用户声明的同名 `assert` **可见**”时让位；检查器认定私有项不可见，`jrt` 不应让位。

**根因（已定位）：** `resolve/stamp_package.ts` `stampInputs` 的新配对条件是对称的：无 `module` 头的 `jenny_test` 段以同文件 `jenny_decl` 段为 `pair`（这是本单要的），但反过来 `jenny_decl` 段的 `pair` 也包含了 `jenny_test` 段，同时 `jenny_decl` 段按模块键还与 `.jn` 配对。`resolveModule(jenny_decl 段, [jenny_test 段, .jn], …)` 的值键表收进了 `.jn` 私有 `fn assert`，遍历蓝图时把 `jenny_test` 段里的 `assert` 写上了这个私有声明的 `declKey`。调试输出实测：`STAMP case.jni [jenny_decl] | pair: case.jni:null:BlueprintTestBlock ; case.jn:case:assert/run`。

**修法验证（只在 `/tmp` 临时副本做，未改导出副本）：** 把同文件配对限定为单向（只有 `f.module === null` 的测试段才把同文件段拉进 `pair`）后，`a5_paired` 仍 fault（公开 `pub fn assert` 遮蔽保持），`a5c` / `a5e` 回到 pass，`a5f` 仍报 `E0345`，`E0317-P9` 2/2 pass。这只说明根因位置，全量回归由实施线做。

**健全性计数：** 本单引入 1 处（`a5e`），计入 `metrics.soundness_defects`。

## 4. 撤回变异（`/tmp/acc_mut` 临时副本，逐刀独立撤回）

| 刀 | 撤回内容 | 实测 |
| :--- | :--- | :--- |
| 基准 | 不撤回 | `spec_corpus --only` 12 条（`E0345-P85`～`P93`、`W0305-N3`、`E0317-P8`/`P9`）run 12/12 |
| X1 | `check.ts` 退回 `blockLits(dc, e.body, e.ret?.type ?? null, cenv)` | run 2/12：`E0345-P85`～`P93` 全部 `TyCoverageError`，`W0305-N3` 缺 `W0305` ✅ 转红 |
| X2 | `gen.ts` 退回 `if (c.name === "assert")` | `E0317-P8`/`P9` 转红（`illtyped jrt：条件须为 bool，得到 int`）✅ |
| X3 | `stamp_package.ts` 退回基线 | `spec_corpus` 的 `E0317-P9` 仍 pass（语料不覆盖测试区遮蔽）；`exec_tests.ts:3458`（测试区遮蔽）转红 `'illtyped' !== 'pass'` ✅ 有锁 |
| X4 | `call_sig.ts` 退回 `if (c.name === "assert")` | `spec_corpus` 4/4、`exec_tests` 93 passed，**无一转红**——这处改动没有锁 |
| X5 | `arena_elide.ts` 退回裸名白名单 | `arena_elide_diff.ts`：`❌ 分歧 d268_user_assert_cb_kill: OFF=fault(ARENA_STALE_ACCESS) vs ON=violation(UAF)` ✅ |

X4 的实际效果见探针 `c2_unloaded_import.jn`：基线对未装载外部成员 `import extpkg.m.{assert}` 后的 `assert(1)` 误套内建签名报 `E0345`，当前不再误报。这是实施方报的“顺手修”，行为正确，但没有语料或测试守住。

## 5. 五维留出探针（D268）与 D267 留出探针

全表见[探针 README](../design/archive/v0.2-acceptance-probes/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework_probes/README.md)。摘要：

- **本地**（`a1`、`a6`、`c1`）：局部闭包 / 局部非函数遮蔽，基线 = 当前，正确。
- **成员导入**（`a2`）：基线被劫持为内建（pass），当前执行用户函数（fault），修好。
- **模块限定**（`a3`）：`util.assert(...)` 基线 = 当前（fault），不受影响。
- **同名异源**（`a4`）：同一模块里裸 `assert` 走内建、`util.assert` 走用户函数，正确。
- **配对 `.jni`/`.jn`**：`jenny_decl` 公开声明遮蔽（`a5`、`a5f`）正确；`.jn` **私有**声明（`a5c`、`a5e`）分派不一致，即 §3 的 R1。
- **D267**：`impl` 方法体内闭包（`b1`）、错误经 `?` 真正传出闭包并由调用方 `catch` 处理（`b2`，反转条件对照转 fault）、测试区内闭包（`b6`）基线都是 `TyCoverageError`，当前通过；非 void 闭包块尾（`b3`、`b4`）仍报 `E0336`，基线 = 当前；`-> void` 闭包块尾丢弃非 void 调用（`b5`）基线 = 当前。

## 6. 台账核对

- `D267`、`D268`、`D270` 卡片的状态轨迹只做了追加，总览状态是“待验收”；`D269` 新登记，状态“开放”。符合只追加的规则。
- 本轮结论是退回，**不追加“已验收”**。
- **新登记 `D271`**（基线既有、根因独立、不计入本单健全性缺陷）：以 `.jn` 为入口的 `jenny check` / `jenny run` 不检查配对 `.jni` 的 `jenny_test` 区。探针 `a5g`：`check case.jn` 零诊断，`run case.jn` 报 `illtyped`，`check case.jni` 正确报 `E0345`。探针 `a5h`：测试区调 `.jn` 私有函数，`check case.jni` 报 `E0347`，`run case.jn` 照样执行。merge-base 基线副本实测相同。

## 7. 修法性质

| 项 | 修法性质 | 验收判断 |
| :--- | :--- | :--- |
| `D267` | 根本（同一定型入口） | 合格 |
| `D268` | 根本（单一判定 + `stampInputs` 配对） | 单一判定合格；`stampInputs` 配对过宽，引入 R1，需返工 |
| `D270` | 根本（唯一过滤定义处） | 合格 |

## 8. 返工条目

1. **R1（健全性，本单引入）**：`resolve/stamp_package.ts` `stampInputs` 的同文件围栏段配对改为单向，只让无 `module` 头的 `jenny_test` 段把同文件 `jenny_decl` 段当蓝图，不让 `jenny_decl` / `.jn` 段反过来把测试段当蓝图，免得用模块全量值键（含 `.jn` 私有项）给测试区标识符写 `declKey`。或者用其他办法让测试区 `declKey` 的可见范围与检查器测试区口径一致。目标：`a5c` 回到 pass（内建），`a5e` 回到 pass；`a5`、`a5f`、`E0317-P9`、`exec_tests` 中的 D268 用例保持不变。补锁：`a5e` 同构语料或 `exec_tests` 用例（`.jn` 私有 `fn assert(x: i64)`，测试区 `assert(true)`，`run case.jni` 必须 pass 或被检查器拒绝，不能 `illtyped`），撤回后要能转红。
2. **R2（测试锁）**：给 `call_sig.ts` / `check.ts:1179` 的单一判定改动补锁，例如未装载外部成员导入 `assert` 的 `c2` 同构语料。现在撤回 `call_sig.ts` 无一转红。
3. 返工后重跑 `regress`、`--catalog`、`impact_scan`，任务日志补撤回变异结果。

## 需留意事项（告知）

1. 新登记台账 **`D271`**（基线既有、根因独立）：以 `.jn` 为入口的 `check` / `run` 不检查配对 `.jni` 的 `jenny_test` 区，测试区类型错误直通 `jrt`（`illtyped`）。
2. `D270` 让 fuzz 种子池少了 9 个含异茎纯 `.jni` 兄弟模块的目录种子（实施方报 `1969 → 1960`）；长期的内存多模块包装载还没排期。
3. `D269`：`.jn` 里裸 `assert(c)` 仍按内建放行，与 surface/02 §2 “`.jn` 中没有这个名字”暂不一致，已按 Q1 选 A 登记待清。
4. 台账卷首“当前 `D` 至 `D270`”的编号提示行没有跟着改到 `D271`（验收线只许追加行 / 卡片），合入时请顺手更新。

## 流程摩擦

1. 台账回写白名单只允许“追加总览行 + 详情卡片 + 轨迹子项”，不允许改卷首的“当前 `D` 至 `Dxxx`”编号提示。本轮新登记 `D271` 后这一行没法同步，只能写进告知项，留给合入方更新。
