# S2.3-2b 验收报告：Arena 后端检查消除开关与“开消除 vs 关消除”差分对抗测试

- **任务：** `T-20261125-s2-3-2b-arena-elide-diff`（批次 `B-20261125-s2-3-2-arena-jrt` 第 2 单）
- **验收线：** `claude-acceptance`，2026-11-25（编排模式 `ACCEPTING`，首轮）
- **验收对象：** `orch/T-20261125-s2-3-2b-arena-elide-diff` @ `8dff6eb9`；merge-base `6e0b9fd8`；相对基线改动 19 个文件
- **交接单 / 任务日志：** [`T-20261125-s2-3-2b-arena-elide-diff.md`](../handoff/T-20261125-s2-3-2b-arena-elide-diff.md)、[任务日志](../log/tasks/T-20261125-s2-3-2b-arena-elide-diff.md)
- **留出探针：** [`2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/README.md)
- **结论：** **退回返工**（实现未发现健全性缺陷；`FC2-8` 控制流防线无任何门禁锁住，撤回后全绿，按验收 SOP §4 第 3 条判漏测）

---

## 1. 门禁实测（主控在导出副本上确定性实测，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full` | 通过 41 / 41（`E18` 94 passed、`E19` tsc 0 错误、`E20` 90 passed、`E37` 15 项一致、`E40` 0 绕过、`E41` 69 例分歧 0、`E16x` 2088 条 × 5 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census`（合计行） | `51 / 21 / 6 / 301（-1）/ 106 / 38 / 9` |
| `impact_scan` | 可比文件 4777 个；预测清单之外的变化 0 处（预测三项均为空） |
| 新种子 `fuzz` | 种子 `437641000`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |
| `E41` 分项 | 69 例（对抗 47 + 语料正例 22）分歧 0；访问点 131；消除 ① 31 / ② 11；站点碰撞 0；`E-M1` 抓 7、`E-M2` 抓 16、`E-M3` 抓 13；CLI 开关通过 |

### 1.1 实施方数字核对（铁律 7）

| 实施方所报 | 核对 |
| :-- | :-- |
| `E41` 69 例 / 分歧 0 / ① 31（23.7%）/ ② 11（8.4%）/ 碰撞 0 / `E-M1` 7、`E-M2` 16、`E-M3` 13 | 与主控 `E41` 分项一致 |
| `E18` 94 passed、`E20` 90 passed、tsc 0 错误、`regress` 41 / 41、`--catalog` 一致 | 与主控一致 |
| `patch_census` 仅 `R -1`（`gen.ts` 55 → 54 处），其余 `+0` | 与主控合计行一致（R 列 301（-1）） |
| 新种子 `fuzz --seed 20290101` 接受 374、缺陷 0 / 0 | 未复跑（编排模式由主控用新种子 `437641000` 代跑，结论同为 0 / 0） |
| 撤回变异 `R-M1` 转红 7 例、`R-M2` 转红 17 例 | 未逐刀复跑；验收线另做 6 刀（§4），其中撤回 `elideBorrow` 入口冲突检查一刀与实施方口径一致转红 |

## 2. 改动审阅与修法性质（独立判定）

| 文件 | 改动 | 修法性质 | 规则唯一定义处 |
| :-- | :-- | :-: | :-- |
| `compiler/src/backend/js/arena_elide.ts`（新增 2244 行） | 两类前提判定器 `ArenaElideAnalyzer`：过程内直线段；第 ① 类只认带 `?` / `safe_direct` 的前导校验，遇非白名单调用、`.await`、含 `BumpArena` 宿主的 `drop` / 覆写 / `own` / `mut` 借出、析构钩子、分支汇合、循环头尾、含域块出口一律清空；第 ② 类扫描局部借用绑定的完整作用域，遇调用、kill、可能别名的写检查点或（对 mut 借用）其他胖指针冲突查询一律不消；3 个变异工厂 | **根本** | `next/04 §4.5`、`§9.2`；判定集中在本文件，未 import `verify/` / `sema/`（`jrt_tests` 导入守卫已纳入） |
| `compiler/runtime/arena_rt.ts` | 按 Q1 B1-A：4 个 `borrow_*` 原语在 `elideBorrow: true` 下仍做入口冲突检查，只跳过 `checkBorrowCap` 与侧表登记；`read_copy`、`write_single` 冲突检查去掉 `!elideBorrow` 门控 | **根本** | `next/03 §8.6` E-1 / E-2；默认 `elideBorrow: false` 路径逐行比对语义不变（检查与登记顺序同前） |
| `compiler/src/backend/js/arena_emit.ts` | `ArenaElidePolicy.prepare?`、`arenaSiteKey`、`emitAccess` 站点键碰撞退回不消除 | **根本**（失败关闭防线） | 单一出口 `ArenaEmitter.emitAccess` |
| `compiler/src/backend/js/gen.ts`、`run.ts`、`jenny.ts` | `GenOptions.elideArenaChecks`（默认 `false`）、`load(..., genOpts)`、`--elide-arena-checks` / `JENNY_ELIDE_ARENA_CHECKS=1`、`arenaStats` 透传 | **根本**（开关透传，默认关） | 决策 Q1 A6 / B2 |
| `compiler/tools/arena_elide_diff.ts`（新增）、`regress.ts`、`regression_catalog.md` | `E41` 差分对抗与变异自验 | 测试设施 | — |
| `compiler/tests/runtime/jrt_tests.ts` | 第 92～94 组：6 原语 `elideBorrow: true` 冲突必拒、站点碰撞退回、借用绑定逃逸 | 测试设施 | — |

未见按语法形状特判或平行旁注表：判定器按 `(spanKey, op)` 复合键记录结论，不在 AST 上写旁注（`patch_census` `T +0`），判定前置表（结构体 / 别名 / 析构钩子）每次 `prepare` 重建、不跨编译保留（`E37` 零新增）。

## 3. 五维留出探针（`H01`…）

全部探针先过 `jenny check`（零错误），再在导出副本上开 / 关两次装载比对。详细清单与命令见[探针目录 README](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/README.md)，原始输出 [`results_real.txt`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2b_arena_elide_diff_acceptance_probes/results_real.txt)。

| 编号 | 维度 | 构造 | 关消除 | 开消除 | 结论 |
| :-- | :-: | :-- | :-- | :-- | :-: |
| `h01` | 1 | `arr[rebuild(mut d)] = p.kind`（左侧下标含 kill） | `22` | `22`（① 消 1） | 一致 |
| `h02`、`h03` | 1 | `p.kind = rebuild(mut d)`、`p.kind += rebuild(mut d)` | `ARENA_STALE_ACCESS` | 同 | 一致 |
| `h04`～`h06` | 1 | 二元运算 / 实参 / 结构体字面量中间夹 kill | `ARENA_STALE_ACCESS` | 同 | 一致 |
| `h07`、`h30` | 1 | `while` / `for` 循环尾 kill 后回到循环头访问 | `ARENA_STALE_ACCESS` | 同 | 一致 |
| `h19`、`h21` | 1 | `if` 分支内 kill、内层块析构后汇合访问 | `ARENA_STALE_ACCESS` | 同 | 一致 |
| `h08` | 1 | 读借用 `r` 末次使用后同对象 `get_mut`（借用存活到作用域末） | `Err(Borrowed)` | 同（② 消 1，消的是后者） | 一致 |
| `h09`、`h11`、`h24` | 1 | mut 借用期间别名 `get()?` / `get_opt()` / `@safe` 字段读 | `Err(Borrowed)` / `ok(-7)` / `ok(6)` | 同 | 一致 |
| `h10`、`h27` | 1 | 读借用期间别名 `get_mut()?`、同指针 `@safe` 写 | `Err(Borrowed)` / `RUNTIME_BORROW_VIOLATION` | 同 | 一致 |
| `h13`～`h15`、`h25`、`h26`、`h28`、`h29` | 1 | 切片读借用 / `for x in s` / `at(0).set` / 预取元素指针 / 结构体字段里的别名指针 / 跨循环别名写 | `RUNTIME_BORROW_VIOLATION` / `Err(Borrowed)` / `ok(7)` | 同 | 一致 |
| `h16`、`h18`、`h20` | 1 | 胖指针重绑到失效指针、`own` 移交析构、数组元素 `BumpArena` 覆写 | `ARENA_STALE_ACCESS` | 同 | 一致 |
| `x1.run2` | 2 | `type D2 = dep.Doc` 宿主整体覆写 | `ARENA_STALE_ACCESS` | 同 | 一致 |
| `x1.run`、`x2` | 3 | `drop d: dep.Doc`；依赖包析构钩子 | `ARENA_STALE_ACCESS` / `RUNTIME_BORROW_VIOLATION` | 同 | 一致 |
| `h12` / `h12b` | 4 | 用户自定义 `fn assert(c, cb)` 内调回调重建宿主 vs 改名 `check_it` | `22` / `ARENA_STALE_ACCESS` | 同 / 同 | 一致（`h12` 两侧都没调用户函数，见 §6 `D268`） |
| `h17`、`x1.run` | 4 | 内层 `val p` 遮蔽外层；本地 `struct Doc` 无 `BumpArena` 与 `dep.Doc` 同名 | `ARENA_STALE_ACCESS` | 同 | 一致 |
| `x2` | 5 | `.jni` 声明 `impl HookWriter { pub fn drop(own self) }`、`.jn` 实现；钩子临时值嵌在本地结构体字段里、字段覆写旧值 | `RUNTIME_BORROW_VIOLATION` | 同 | 一致 |
| `well_typed/w_*` | 复核 | E41 核心 7 条补齐类型标注后过检版本 | 与 E41 原版相同 | 同；`E-M1` 抓 2、`E-M2` 抓 1、`E-M3` 抓 4 | 一致 |

**小结：** 29 个单文件探针 + 4 个跨模块 / 配对入口 + 7 条过检复核版，待验提交的真实判定器下开 / 关**全部一致**，未发现本单引入的健全性缺陷。

## 4. 撤回变异（验收线自做，每刀只动一处，在 `/tmp` 临时副本上）

| 刀 | 撤回内容 | `E41` | `jrt_tests`（`E18`） | 验收线探针 | 判定 |
| :-: | :-- | :-- | :-- | :-- | :-: |
| MA | `arena_rt.ts` `borrow_read_obj` 入口冲突检查重新包进 `!elideBorrow`（撤 B1-A） | **红**：`pos_caller_borrow_with_elided_callee_b1a` `Err(Borrowed)` vs `ok(14)` | **红**（第 92 组“应返回 Err”） | — | 锁住 |
| MC | `arena_emit.ts` `emitAccess` 站点碰撞后不再强制退回不消除 | 绿 | **红**（第 93 组“碰撞发射必须强制退回不消除”） | — | 锁住（由 `jrt_tests`） |
| **MB** | `arena_elide.ts` `WhileStmt`：循环头不清空，循环体继承前导证明 | **绿** | **绿** | `h07` 红：`ARENA_STALE_ACCESS` vs `violation(UAF)` | **漏测** |
| **ME** | `arena_elide.ts` `walkForStmt`：循环头不清空 | **绿** | **绿** | `h30` 红：同上 | **漏测** |
| **MD** | `arena_elide.ts` `IfExpr`：分支汇合不清空 | **绿**（① 消除 31 → 32） | **绿** | `h19`、`h21` 红：同上 | **漏测** |

MB / ME / MD 三刀撤回的都是设计卡 `FC2-8`（分支汇合与循环头尾清空 `provenValid`）——第 ① 类判定里防“kill 在另一条路径上发生”的核心防线。撤回后 `regress` 里没有任何一项变红，开消除模式会直接产生 `violation(UAF)`（块释放后无校验访问）。实施方的 `E-M1`～`E-M3` 与 `R-M1` / `R-M2` 都只覆盖“直线段上的 kill 点 / 别名写”，没覆盖控制流汇合。按验收 SOP §4 第 3 条判**漏测，退回补锁**。

## 5. 健全性与范围

- **本单健全性缺陷：0。** 真实判定器在全部留出探针下开 / 关一致；主控 `fuzz` 0 / 0；`E23` / `E24` / `E27`～`E29` 全绿。
- 漏测（§4）不是现有实现的错，是门禁缺口：以后有人改动 `arena_elide.ts` 的控制流处理而写错，`regress` 不会报。
- **测试卫生：E41 内联对抗用例几乎都过不了 `jenny check`。** 按 `id … source:` 抽出的 42 段内联源码，41 段 `check` 报错，绝大多数只是 `E0311`（`val a = BumpArena.new(64)`、`val g = p.get_mut()?` 等未写类型标注；`review/cx03` 原文是写了标注的）；另有 `E0221`（`drop r1` 对无资源值）3 处、`t3_base_closure_rebind_default` 有 `E0202`（检查器静态拒绝）。跨模块用例也是同样的未标注写法。`load()` 不经过检查门，所以 E41 照样能跑，但这些程序 `jenny run` 会拒绝执行，不代表“被接受的程序”。验收线把其中 7 条核心用例补齐标注（`well_typed/`）重跑，结论与变异捕获均不变，所以不影响本单结论；但需要在返工里收口（见 §7 第 2 条）。`t12b_*` 回调体 `p.set(...)?` 补齐标注后会撞上检查器内部崩溃（§6 `D267`），只能列为例外。

## 6. 范围外基线既有问题（新登记台账，不计入本单 `soundness_defects`）

> ⚠️ **新增台账 `D267`、`D268`**（[`docs/ledger/compiler.md`](../ledger/compiler.md)），均在 merge-base `6e0b9fd8` 基线副本上实测同样存在，与本单根因无关。

| 编号 | 现象 | 基线实测 | 与本单关系 |
| :-- | :-- | :-- | :-- |
| **D267** | 闭包体内 `expr?` 作语句（`fn() -> void ! E { may_fail(1)? }`）让 `jenny check` 抛 `TyCoverageError`（`PropagateExpr` 无 `ty`）；普通函数同样写法零诊断 | 基线同样崩溃（探针 `s6`；对照 `s7`） | 无关；导致 P-35 T12b 回调写法写不成过检程序 |
| **D268** | 用户自定义顶层 `fn assert` 检查器接受，`jrt` 却静默改调内建断言（`gen.ts` 对非局部 `assert` 一律发 `rt.assertTrue`）；同体改名后报 `INDEX_OUT_OF_BOUNDS` | 基线同样（探针 `s5` / `s5b`） | 无关；`arena_elide.ts` `PURE_FREE_FNS` 与生成器同口径，开 / 关一致（`h12`） |

## 7. 结论与必改清单

**结论：退回返工**（`REWORK`，`test_gap`）。实现本身（判定器、`arena_rt.ts` B1-A 微调、开关透传）审阅与对抗均合格，修法性质为根本；退回只为补锁测试：

1. **把 `FC2-8` 控制流防线锁进 `E41`：** 至少新增 `while` 循环尾 kill 回循环头（同 `h07`）、`for` 循环尾 kill（同 `h30`）、`if` 分支内 kill 后汇合访问（同 `h19`）、内层块持有 `BumpArena` 出口析构后外层访问（同 `h21`）四条对抗用例，`expectOff` 断言 `ARENA_STALE_ACCESS`；最好再加一个对应的显式变异（如“分支汇合 / 循环头不清空”），纳入 `MUTANT_CHECKS` 自验必红。任务日志记录本报告 MB / ME / MD 三刀撤回后 `E41` 转红的实测。
2. **E41 用例过检：** 内联与跨模块对抗用例补齐类型标注，去掉对无资源值的 `drop`，使其 `jenny check` 零错误；确属检查器静态拒绝或受 `D267` 阻挡、只能做运行期对抗的用例（如 `t3_base_closure_rebind_default`、`t12b_*`）显式列为例外并写明理由。建议在 `E41` 里加一道“除例外名单外 `check` 零错误”的断言，防止回退。

## 需留意事项（告知）

1. 新登记台账 **`D267`**（闭包体 `expr?` 语句令检查器 `TyCoverageError` 崩溃）、**`D268`**（用户自定义 `fn assert` 被 `jrt` 静默替换为内建断言，规范未写 `assert` 是否保留），均基线既有、与本单无关，待排期 / 裁定。
2. `elideBorrow: true` 按 B1-A 跳过 `checkBorrowCap`，因此在调小 `arenaBorrowCap` 时开 / 关消除对“借用计数溢出”故障的表现会不同；这属 `next/04 §4.5` 允许消除 KR 的预期差异，`E41` 只在默认上限下运行（第 0 步补充 #4），后续若加小上限测试需按此口径放宽比对。
3. 本单未追加台账“已验收”与提案“已验收”状态（结论为退回返工）。

## 流程摩擦

1. 交接单要求 E41 覆盖 5 组用例及同构变体，但没要求用例先过 `jenny check`；`load()` 本身也不经检查门，于是 41 / 42 段内联用例带着 `E0311` 等错误进了门禁而无人发觉。验收线只能抽源码逐段 `check` 才发现。建议在实施 SOP 或交接单模板里写明“差分 / 执行类对抗用例须先过 `check`，例外须列名单”。
