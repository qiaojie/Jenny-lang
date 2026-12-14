# `S2.3-2a` Arena `jrt` 运行期语义——返工复核验收报告

- **任务：** [`T-20261125-s2-3-2a-arena-jrt-runtime`](../handoff/T-20261125-s2-3-2a-arena-jrt-runtime.md)（批次 `B-20261125-s2-3-2-arena-jrt` 第 1 单）
- **验收线：** `claude-acceptance`，2026-11-25
- **验收对象：** `1cfce95a`（相对 merge-base `c64d0033`，改动 60 个文件）；导出副本 `/tmp/jenny_orch_export_xefaLM`，基线副本 `/tmp/jenny_orch_export_tuurWI`
- **本轮性质：** 返工复核。上一轮是编排器按主控 fuzz（种子 `20280023`，类型健全性缺陷 1 例）自动退回，未做完整验收；用户 Q2 选 A，授权本单顺修基线缺陷 `D260`。所以本轮对整单（运行期本体 + `D260`）做完整验收。
- **结论：** **退回返工**（不是健全性问题：运行期行为在全部留出探针上符合规范，健全性缺陷 0；退回原因是两处必备机制没有测试锁住，撤回后全部门禁仍全绿，按验收 SOP §4 第 3 条判漏测；另有一处提案总表状态被改写）

---

## 1. 门禁实测（主控事实块，按编排模式直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full` | 通过 40/40 |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S 51 / F 21 / T 6 / R 295（+13）/ W 104 / K 38（+2）/ G 9` |
| `impact_scan` | 可比文件 4605 个；预测清单之外的变化 0 处（预测：三类均空） |
| 新种子 fuzz | 种子 `20280024`，退出码 0，健全性缺陷 0（内存）/ 0（类型），R5b 不可达语句变多 0 |
| probes_script | 无 |

验收线补测（导出副本，只读）：`node tests/runtime/jrt_tests.ts` **91 passed**；`node tests/runtime/exec_tests.ts` **89 passed**；`node tests/builtins/run_tests.ts` **31 passed**——与任务日志所报一致。

**`patch_census` 增量核对：** `K +2` 是 `jrt.ts` 的 `dropValueCallsCount` / `userDropHookCallsCount`（FC-8 零钩子断言计数器，`Runtime` 实例字段，非模块级状态），说明属实；`R +13` 经 grep 核对是注释里引用设计卡条款号 `R1`～`R5` 命中正则，不是补丁轮次标记，说明属实（工具口径问题实施方已在流程摩擦里报过）。

**`impact_scan` 零漂移核对：** 本单动了检查器 5 个文件（`safe_attr.ts` 搬迁到 `core/safe_scope.ts`、`arena_typing.ts` / `ownership_checker.ts` 改用 `core/arena_access.ts`、`borrow_cfg` 补 `srcStmt`、`literals.ts` 修 `D260`），4605 个可比文件零变化，与 `impact-predict` 三类全空一致；`D260` 新增的拒绝只出现在新增语料 `E0345-N321` / `N322`（不在可比集合内）。

## 2. 用户决策落实核对

| 决策 | 要求 | 核对 |
| :-- | :-- | :-- |
| Q1 A1-A | 不同步 `runtime/03 §1`，登记缺口 | `spec_gap_ledger.md` 新增 `G-35`，`runtime/03` 未改 ✅ |
| Q1 A5(i)-B | 不改 `spec_corpus.ts`；`W0307-P2` 补自由函数或在 `exec_tests` 锁定 | `compiler/tools/spec_corpus.ts` 与基线逐字节相同；`W0307-P2` 保留原 `test` 块并补 `check_safe_narrow_len`，`exec_tests` 直接跑该 `test` 块 ✅ |
| Q1 A5(ii) | 负 `cap` 登记缺口，失败关闭临时措施，不写锁定语料 | `G-37` + `T14` 已登记；`arena_rt.ts:324` 标 `// TEMP(T14)`；`spec_corpus` 无任何负 `cap` 语料，只在 `jrt_tests.ts:1847` 内部自检 ✅ |
| Q2 A | 顺修 `D260`，补正反例，种子 `20280023` 归零 | 见 §5；新种子 `20280024` 亦 0/0 ✅ |

## 3. 五维留出探针

目录：[`2026-11-25_s2_3_2a_arena_jrt_runtime_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/README.md)（运行器 `run_probes.ts`，实测输出 `results_current.txt`）。共 **76 格**（运行期 67 格 + `D260` 检查器 9 格），**全部符合规范期望**。

| 编号 | 维度 | 格数 | 要点 | 结果 |
| :-- | :-- | :-: | :-- | :-- |
| H01 | 1 本地 | 10 | 默认轨值 92；跨函数延迟释放读者读到原值、返回后 `get_opt()` 为 `null`（1005）；`break`/`continue`/`?` 出口释放 `KR` 后写成功；`@safe` 冲突写 / 复制位 `*p` 报 `RUNTIME_BORROW_VIOLATION`；`get_mut` 存活时 `p.f` 不查侧表读到 9；默认轨冲突 `Borrowed` 原值保留 | ✅ |
| H02 | 1 本地（切片） | 11 | 不相交区间写成功（102）、相交得 `Borrowed`（71）；`sub.at(0)` 与 `s.at(2)` 同一身份（72）；可写整段借用 `m` 及其子切片 `m[2..4]` 的单元素写落到正确槽位、遇相交读视图报 `RUNTIME_BORROW_VIOLATION`、遇不相交读视图通过（31）；`arena str` 与同块对象槽不假碰撞；空切片 `at(0)` 越界；切片视图跨函数延迟释放（1042） | ✅ |
| H2 | 2 成员导入 + 别名 | 5 | 依赖包 `pa`（`.jni` 门面 + `.jn` 实现）成员导入 + `type NP = arena(mut) PN`：跨包读借用返回即释放（200009）、跨包默认轨冲突 `Borrowed`、`@safe` 方法穿透 + `mut self`（102）、别名类型失效直访 `ARENA_STALE_ACCESS` 带 `@safe` 位置与理由 | ✅ |
| H3 | 3 模块限定 | 4 | `arena(mut) m.Node`、`[]m.Node` 的 `for` / 单元素写 / `mut self`（306）、`for` 期间 `s[0].bump()`（静态 `E0202`，运行期亦报 `RUNTIME_BORROW_VIOLATION`）、`m.read` 跨包延迟释放（6001） | ✅ |
| H4 | 4 同名异源 | 5 | 局部名 `get`/`set` 与改名版成对同构结论一致（1135 = 1135）；`(*p).get(4)` / `(*p).set(5)` 走目标类型方法（715）；形参遮蔽 | ✅ |
| H5 | 5 配对 `.jni`/`.jn` | 5 | 配对模块 `impl Score`；`dyn` 擦除后 trait impl 里 `@safe` 直访失效报 `ARENA_STALE_ACCESS`；闭包 `mut` 捕获存活期间 `get_opt()` 为 `null`、闭包死后可读（111）；泛型 `T: Node \| i64` 复制位（78）；函数级 `@safe` 不进闭包体（`E0329`） | ✅ |
| H06–H07 | 对抗 | 14 | 借用绑定值经 `if` 表达式 / 结构体两次 / `own` 实参 / 链式复制 / 数组字面量 / `match` 离开作用域，无 `KR` 泄漏、无双释；`Pending` 表项不被新域复用（1071）；嵌套指针链 `h.next.get()?` 存活时对尾结点 `get_mut` 得 `Borrowed`；`var r = p.get()?` 运行期复制位（123）；`@safe` 复合赋值冲突；`@safe` 写失效 `s[i] = v` / `*p = v` 报 `ARENA_STALE_ACCESS`；测试钩子 `arenaBorrowCap=1` 报 `BORROW_COUNT_OVERFLOW`、`arenaGenCap=2` 饱和退役后旧指针失效 | ✅ |
| H08–H11 | 对抗（撤回变异区分格） | 13 | `*s` / `*t` 视图借用持 `KR` 跨域销毁（42 / 5）；**H09** 复制位界线 4 格（15 / 26 / 37 / 48）；**H10** 同语句先只读调用后可写调用 3 格（32 / 1211 / 32）；H11 `is null`（静态 `E0345`，仅 `--unchecked` 语义） | ✅ |
| D260 | 检查器 | 9 | `T: A \| B` 收 `null` 的 5 种写法（`val` 绑定、自由函数 `return`、实参 `id<T>(null)`、标量候选 `i64 \| str`、trait 默认方法）现报 `E0345`，基线均零诊断；`T?`、全可空候选、整数字面量正例零诊断 | ✅ |

## 4. 撤回变异

全部在 `/tmp/acc2a/mut`（导出副本复制品，补链 `node_modules`）上做，每刀只动一处，测完还原，最后整目录删除。判定口径：`jrt_tests` + `exec_tests` + `spec_corpus --only=<Arena 相关 13 个码>` 任一变红即“锁住”。

| 刀 | 撤回 / 改动点 | 门禁实测 | 留出探针 | 判定 |
| :-: | :-- | :-- | :-- | :-- |
| V1 | `core/arena_access.ts` `classifyArenaGetRole`：`val r = p.get()?` 借用位改复制位（检查器与生成器共用一份） | `jrt_tests` R3 一致性守卫红（行号 `[9,22,28,29,30]` 变 `[29,30]`）；`exec_tests` b03 红；`spec_corpus` `E0202-N92` 缺码 | — | ✅ 锁住（也证明单一真值源确实被两侧共用） |
| V2 | `arena_rt.ts` `dropArenaGuard`：最后一个读者释放时不补做延迟释放 | `jrt_tests`、`exec_tests` 均红 | — | ✅ 锁住 |
| V3 | `hasReadConflictForSlice` 恒 `false`（切片读借用不查 `active_muts`） | `jrt_tests` 红（应返 `Err`，实得 `res`） | — | ✅ 锁住 |
| V4 | `jrt.ts` `bindPayload`：不接手语句临时槽里的 `ArenaGuardV` | `exec_tests` §6.3 出口矩阵红（`UAF`） | — | ✅ 锁住 |
| V5 | `read_copy` 在 `@safe` 轨残留 `active_reads` | **全绿**（91 / 89 / 665） | — | 见 V6（同一机制） |
| **V6** | `gen.ts` `UnaryExpr("*")`：`@safe` 复制位 `*p` 改发 `borrow_read_obj`（不结束临时借用） | **全绿**（`jrt_tests` 91、`exec_tests` 89、`spec_corpus` 665/665） | `h09a` 变 `RUNTIME_BORROW_VIOLATION`、`h09d` 变 `Err` | ❌ **漏测** |
| **V7** | `jrt.ts` `dropTempCell` 置空：调用级 Arena 守卫不在调用返回时释放，拖到语句末由 `tend` 兜底 | **全绿**（91 / 89 / 665） | `h10a` / `h10b` 变 `RUNTIME_BORROW_VIOLATION`、`h10c` 变 `Err` | ❌ **漏测** |
| V8 | `matchAt` `null` 模式：失效 `arena` 胖指针不再按空匹配 | 全绿 | `h11a` 由 11 变 1 | 观察项：该路径在检查通过的程序里不可达（`p is null` 检查器报 `E0345`），不计漏测 |
| V9 | `retBinding` 撤 FC-18（守卫随 `return` 移出函数） | `exec_tests` 红 | `h06a` 变 `Err` | ✅ 锁住 |

另核对实施方自报 13 刀（M1～M12、M13）：本轮未逐刀复跑（V1～V4、V9 与 M3/M4/M6/M8/M11 落点相邻且均变红，`D260` 的 M13 等价于下文 §5 基线对照）；不发现与自报矛盾的地方。

**漏测说明：**

- **V6（复制位界线）**：交接单“冲突分流”要点明写“复制位置查 `active_muts` 后立即结束临时借用”，next/04 §4.2“复制位置与冲突检查界线（附录 F E-m1）”规定 `val v: T = *p`、`return *p` 复制后不留存 `active_reads`。实现是对的（`h09a`=15、`h09d`=48），但没有任何测试在 `@safe` 复制位之后对同一对象写，撤掉这条界线全部门禁仍绿。第 2 单要在同一出口上做消除，这条界线没锁住，回归时不会被发现。
- **V7（调用级守卫调用返回即释放）**：设计卡 §2.6 / 交接单“出口释放”要求守卫恰好释放一次，`exec_tests.ts` P3 的注释写“同语句先后调用只读与可写方法，调用级借用立即释放无假冲突”，但用例里 `p.score()` 和 `p.bump()` 写在两条语句，实际没测到同语句；拖到语句末释放时全部门禁仍绿。实现是对的（`h10a`=32、`h10b`=1211）。

## 5. `D260`（Q2 授权顺修）

- **改动：** `verify/decl_check/literals.ts` `literalCompatCo` 把 `D86` / `D189` 的类型集逐候选循环从 `fam !== "null"` 之后挪到 `fam === "null"` 分支之前，`null` 与标量字面量共用同一判定；删掉原位置的重复循环；`litOpenName` 未动。对非 `null` 字面量，挪动前后进入循环的条件相同（都要求 `want.kind === "TypeName"`，前面几个分支只处理非 `TypeName`），结论不变——`impact_scan` 零漂移佐证。
- **修法性质：** **根本**（规则唯一定义处是 `literalCompatCo` 的逐候选循环，`badLitCandidate` 复用同一函数点名；没有新增按语法形状的特判）。
- **留出：** 见 §3 `D260` 行，5 种新写法现报 `E0345`、基线零诊断；3 个正例两边一致零诊断；原有整数字面量坏候选（`n6`）两边都报。
- **台账：** `compiler.md` 新增 `D260` 条目，状态“开放 → 已修…待独立验收”是在新增行内一次写成，不涉及改写既有行。本轮结论为退回，不追加“已验收”。

## 6. 修法性质独立判定

| 改动 | 实施方自报 | 验收线判定 | 依据 / 规则唯一定义处 |
| :-- | :-: | :-: | :-- |
| 中立层下沉 `core/safe_scope.ts`、`core/arena_access.ts`，检查器与生成器共用 | 根本 | **根本** | `classifyArenaGetRole` 是借用位 / 复制位唯一判定处，V1 撤一处两侧同时变红；`core/` 只 import `core/ast.ts`、`frontend/span.ts`；`gen.ts` 的 `verify/` 导入与基线相同，`arena_rt.ts` / `arena_emit.ts` 零 `verify/` 导入（grep 核实） |
| `ownership_checker.ts` 保留 `var r = p.get()?` 域锁（`D259`） | — | 按第 0 步补充执行 | 唯一允许的不对称已在 R3 守卫里逐条列明；`D259` 已登记 |
| `arena_rt.ts` 运行期本体（表、侧表、`KR`、延迟释放、分流） | 根本 | **根本** | 全部状态挂 `Runtime` 实例；校验谓词只用规范三条件，`state === "Live"` 只作通过后断言 |
| `BumpArena.new` 负 `cap`（`TEMP(T14)`） | 临时措施 | **临时措施** | 已登记 `T14` 与 `G-37`，退役条件清楚，未写锁定语料 |
| `arena_emit.ts` 单一出口 + `NO_ELIDE_POLICY`；`m[i]` 经 `Loc.arenaSliceElem` 动态触发为唯一声明例外 | 根本 | **根本** | 第 2 单的过滤点只有 `emitAccess` 一处；例外已在设计卡与文件头声明为不可消除 |
| `gen.ts` 纯 `.jni` 无实现体方法登记不可执行桩 | 根本 | **根本** | 与外部自由函数同口径，消掉 `E23` 误报 |
| `literals.ts`（`D260`） | 根本 | **根本** | 见 §5 |

## 7. 台账与提案状态核对

- **`docs/ledger/compiler.md`：** 新增 `D259`、`D260`、`T14` 三行与三条变更记录，既有行未改，只追加 ✅。
- **`docs/ledger/spec_gap_ledger.md`：** 新增 `G-35`～`G-37` ✅；另改了表下说明“从 G-34 起编”→“G-38”和 §4 统计表（汇总数字），不是条目行，preflight R15 已放行；记录在案，不作返工项。
- **提案 P-35 卷首：** 新增一条“> **状态**”行，未动旧状态行 ✅。
- **提案总表 `proposal/README.md` P-35 一行：** ❌ **状态栏被整格改写**——原文“**第 1 步已落地，待独立验收（2026-11-25）：…** → **已验收（报告 2026-11-24_s2_3_1d_safe_direct_access_acceptance_rework.md）**”被替换成新文字，`S2.3-1d` 的已验收轨迹丢失。按验收 SOP §1 第 2 条，提案状态行只追加不改写。列入返工项。
- 本轮结论为退回，不追加任何“已验收”。

## 8. 范围外观察（不计入本单，未新开台账）

1. `p.get_mut()?.bump()`（默认轨可写借用作 `mut self` 接收者）检查器报 `E0106`，基线同样报（`h10c`）；`p is null`（`arena` 胖指针上的 `null` 模式）检查器报 `E0345`，基线同样（`h11a`）。两者都是检查器在规范没写明处的偏严口径，是否要放行需要先在规范层确认，本轮不臆断为缺陷、不登记，留第 2 单或 `S2.3-3` 矩阵扩格时一并确认。
2. `E0329-P5`（跨包同名异源 + 别名 + `@safe`）仍 `exec: skip`，理由已从“`S2.3-2`”改为“纯 `.jni` 无实现体”，设计卡 §B3 写明；本轮 H2 / H3 用带 `.jn` 实现的依赖包补了这一维的运行期覆盖。

## 9. 结论与返工清单

**结论：退回返工。** 健全性缺陷 0（主控 fuzz 0/0，76 格留出探针全部符合规范），运行期实现与 `D260` 修复本身合格；退回只为补测试锁与恢复提案总表状态，不涉及改实现。

必改：

1. **补锁复制位界线（V6）：** 在 `exec_tests.ts` 或语料里加能区分对错的格——`@safe` 下 `val v: T = *p` 之后同一语句外对 `p` 直写成功并断言返回值；`@safe fn f(p) -> T { return *p }` 返回后调用方 `p.set(..)?` 成功；建议同时覆盖默认轨 `S { f: p.get()? }`、`o ?? p.get()?`（可参照留出探针 `h09a`～`h09d`）。在临时副本把 `gen.ts` `UnaryExpr("*")` 分支的 `"read_copy"` 改成 `"borrow_read_obj"`，确认新格变红，结果写进任务日志撤回变异表。
2. **补锁调用级守卫“调用返回即释放”（V7）：** 加同一语句内先只读调用、后可写调用的格（`p.score() + p.bump()`、`rd(*p) + inc(mut p.kind)`，参照 `h10a`、`h10b`），断言返回值；把 `jrt.ts` `dropTempCell` 置空后确认变红。同时把 `exec_tests.ts` P3 那条“同语句先后调用……”注释改成与用例相符。
3. **恢复提案总表 P-35 状态栏：** 把 `docs/design/specs/proposal/README.md` P-35 一行状态栏恢复为原文（含“→ **已验收（报告 2026-11-24_s2_3_1d_safe_direct_access_acceptance_rework.md）**”），再在末尾追加本单的状态说明，不改写旧文字。

返工后复核只需核对上面三项与门禁，不重跑全部留出探针。

## 流程摩擦

1. 编排提示词要求“直接采用主控事实块数字，不要重跑”，但事实块没有 `jrt_tests` / `exec_tests` / `builtins` 的分项数，核对实施方所报数字只能自己跑这三个只读单测；已跑并写入 §1，未重跑 `regress` / fuzz / `impact_scan`。
2. 撤回变异要用 `spec_corpus --only` 加速，但临时副本只复制 `compiler/` 时 `spec_corpus` 会因缺 `../library/` 误报 2 条失败（`E0345-N65`、`E0345-P24`）；改为复制整个导出副本（排除 `docs/` 与 `node_modules`）后恢复正常。提示词里“复制时跳过 node_modules 软链”的说明没提到 `library/` 也必须一起带上。
3. 验收 SOP §4 只说“撤回某分支后测试仍全绿判漏测、退回补锁”，没区分“本轮是否已是返工复核轮”；本单上一轮是 fuzz 自动退回、未做完整验收，本轮是第一次完整验收却已处在返工轮。按“漏测 → 退回”执行，健全性缺陷计 0，是否会触发返工轮数上限由编排器判定。
