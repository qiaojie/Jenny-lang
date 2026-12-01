# `T-20261201-s2-6-2b-jrt-audit` 独立验收报告（`S2.6-2b` `jrt` 审计模式、`JRT-INV-1` 析构重构、共用标记引擎、黄金事件流 v1）

- **验收线：** `claude-acceptance`（编排模式 `ACCEPTING`，批次 `B-20261201-s2-6-2b-jrt-audit`）
- **验收对象：** `88249138`（实现提交 `9263bb8b` + 文档收口 `6be04139` + 编排器 `plan.md` 同步两笔），相对 merge-base `29e9a665`，改动 11 个文件
- **交接单：** [`T-20261201-s2-6-2b-jrt-audit.md`](../handoff/T-20261201-s2-6-2b-jrt-audit.md)；**任务日志：** [`docs/log/tasks/T-20261201-s2-6-2b-jrt-audit.md`](../log/tasks/T-20261201-s2-6-2b-jrt-audit.md)
- **结论：** **不通过（待用户裁定）**。审计引擎、`JRT-INV-1` 在途登记、向量回放与诊断隔离本身做得扎实；但交接单 §2.3 第 5 条“零可观察变化”被打破：按设计卡 §4.2 A 机制 4 给 `dropValue` 的 `res` / `enum` 分支新增的移出标记，会改写**被多个槽按引用共享的 `Result` 包装对象**，使 5 个基线 `pass`、检查器零诊断的程序在新树上报假的 `READ_MOVED`。根因是基线既有的 `Result` 复制 / 存储类缺陷（新登记 `D329`），修它要扩大本单范围或另开前置单，须用户定。

---

## 1. 门禁实测（主控事实块，验收线未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 44/44 通过（42 项复用 `PREFLIGHT` 在 `db6db037` 的实测，`E16x` 本次实跑：2795 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `E18` / `E20` / `E21` / `E22` | 119 / 129 / 15 / 17 passed |
| `E23` 差分 | 接受且干净 544；健全性缺陷 0（内存）/ 0（类型） |
| `E24` 差分模糊 | 接受 116（干净 85）；健全性缺陷 0 / 0 |
| `E37` / `E43` | 15 项登记一致 / 24 个文件 0 违规 |
| `patch_census` | 合计 `57 / 23 / 7 / 277 / 112 / 39 / 9`；验收线用同一脚本对 merge-base 副本自比，合计行逐列相同，**增量 0** |
| `impact_scan` | 未跑（未触及受影响目录，无预测清单） |
| 新种子 `fuzz` | 种子 `217861001`，退出码 0，健全性缺陷 0 / 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/`） |

门禁全绿，但下文 §3 的回归不在任何现有语料里，门禁抓不到。

## 2. 代码审阅与修法性质

| 改动 | 审阅结论 | 修法性质 |
| :--- | :--- | :--- |
| `gc_rt.ts`：域字段补齐、`RuntimeGcTypeDesc` 14 种 `kind`、`defineGcType` 严格校验、唯一 `gcMarkFromRoots` 与迭代式 `walkDescSlotsIterative` 驱动 `traceByDesc` / `detachByDesc` | 单一入口，显式工作栈；句柄表复合根覆盖 `Live` 与 `Deferred`；`// TEMP(T17)` 原样保留 | 根本 |
| `gc_audit.ts`：`jrtExtractTrueGcSlots`、`FC-17` 前置守恒、四项审计、静止安全点门控 | 只经快照视图读 `jrt` 状态；守恒失配抛 `GC_AUDIT_TRUTH_INCONSISTENT`，不出 `GC_AUDIT_*`（§4 MUT-A 独立确认） | 根本 |
| `golden_stream.ts` | `schema_version: 1`、13 类事件、拒未知 `kind` 与地址类字段；默认关闭 | 根本 |
| `jrt.ts` 机制 1（`exit` / `tend` / `dropCell` 先析构后 `finally` 摘根） | 逐段核对异常退栈：`writeGate` 抛错时 `exit` 外层 `finally` 按引用摘 `top`、`tend` 按引用摘 `c`、`dropCell` 不破坏 `c`，与基线一致；钩子抛 `Fault` 时被析构单元在 `finally` 置死，基线不置——按 `gen.ts:12`“故障在 MVP 终止进程，不再析构”，故障后不再执行出口，不可观察 | 根本 |
| `jrt.ts` 机制 2（`dropValue` 默认登记 `inFlightOwners`、`dropDetachedCells`、瞬态复合根镜像） | 调用点重新 `grep`：`runtime/` 下 27 处与任务日志表一致，无“仍在宿主却传默认值”；另有 `gen.ts:2343`（`drop` 路径，先 `take`）与 `run.ts:421/430`（驱动丢弃返回值）3 处走默认 `false`，语义正确，任务日志表未列 | 根本 |
| `jrt.ts` 机制 4（复合分支递归传 `true`、移出标记进 `finally`） | `rec` / `box` / `slotbuf` / `hfn` 的终态与基线相同；**`res` 新增 `v.mv = true`、`enum` 新增 `mv` 标记是基线没有的状态写入**，与 `Result` 按引用共享叠加后产生 §3 回归 | 方向正确，但与基线缺陷 `D329` 叠加出可观察回归 |
| `jrt_tests.ts` | 向量回放经 `rt.decl(…, true)` 在 `rt.scopes` 建拥有 `Cell` 并绑定 `boundCells`，没有绕过守恒校验；`.jn` 夹具都有 `checkerVerdict` 零诊断前置 | 测试缺口见 §4 MUT-B |

## 3. 阻断发现：`Result` 共享包装被机制 4 标记改写（本单引入的回归）

**根因链：**

1. 基线 `jrt.ts` `storage()` 对 `k === "res"` 一律返回 `"trivial"`，`copy()` 没有 `res` 分支，走 `default` 原样返回**同一个 JS 对象**。所以 `val q: T ! E = r`、`xs.push(r)` 之后，`q` / 向量元素与 `r` 共享同一个 `Result` 包装。
2. 基线 `dropValue` 的 `res` 分支只析构载荷，不写包装；`enum` 分支也不写 `mv`。共享包装被一处析构后，另一处读载荷仍正常（载荷是 `int` / 平凡 `enum` 时没有资源，无害）。
3. 本单按设计卡 §4.2 A 机制 4 在 `res` 分支 `finally { v.mv = true }`、在 `enum` 分支 `finally { v.mv.add(i) }`。共享包装被一处析构后即被标成“已移出”，另一处再读载荷就报 `READ_MOVED`。

**探针实测**（`2026-12-01_s2_6_2b_jrt_audit_probes/run_probes.sh <待验树> <基线树>`，两侧都是 `check` 零诊断）：

| 探针 | 构造 | 基线 `29e9a665` | 待验 `88249138` | 归属 |
| :--- | :--- | :--- | :--- | :--- |
| `p02_res_share` | `i64 ! E` 复制到内层绑定，内层退出后读外层 `r is ok(w)` | `pass` | `READ_MOVED` Result 的载荷已移出 | **本单引入** |
| `p04_res_err_read` | 同上，`err(E.Bad(k))` 读错误载荷 | `pass` | `READ_MOVED` | **本单引入** |
| `p07_res_vec` | `xs.push(r)` 后 `xs.clear()`，再读 `r` | `pass` | `READ_MOVED` | **本单引入** |
| `p08_res_enum_share` | 载荷为平凡 `enum` 的 `Result` 复制后读 | `pass` | `READ_MOVED` | **本单引入** |
| `p10_res_tmp_discard` | 两次 `push(r)` 后 `truncate(1)`，再读 `r` | `pass` | `READ_MOVED` | **本单引入** |
| `p09_res_rec_share` | 载荷为 `struct` 的 `Result` 复制后读 | `READ_MOVED`（字段 `P.x` 已移出） | `READ_MOVED`（Result 的载荷已移出，位置变了） | 基线既有（`D329`），本单改了报错文案与位置 |
| `p11_res_gc_share` | 载荷为 `gc Node` 的 `Result` 复制后读 | `UAF` | `READ_MOVED` | 基线既有（`D329`），本单改了故障码 |
| `p13_res_box_own` | `val q: heap Node ! Er = own r` | `DOUBLE_DROP` | `pass` | 基线既有（`D329`），本单**意外掩盖** |
| `p01_enum_share` / `p03_res_err_share` | 平凡 `enum` 复制、`err` 包装复制但不读载荷 | `pass` | `pass` | 对照格 |

这些程序被检查器接受，`jrt` 报内存违例，进 `ref_exec` / `fuzz` 差分就是假的健全性缺陷。现有语料和新种子 `fuzz` 恰好没有“复制 `Result` 后在副本死亡之后再读原值”的形态，所以门禁全绿。

**为什么不能只在本单内撤回标记**（§4 MUT-B / MUT-C 实测）：

- 只撤 `res` 标记：`p02` / `p07` / `p10` 恢复，`p04` / `p08` 仍报 `READ_MOVED`（错误枚举 / 平凡枚举载荷的 `enum` 标记仍会改写共享对象）。
- 再撤 `enum` 标记：多载荷 `enum` 部分析构期间真值会重复计入已析构载荷，留出探针 `h03_enum_multi` 立即报 `GC_AUDIT_TRUTH_INCONSISTENT [重记]`。机制 4 的 `enum` 标记是守恒校验必需的。

**根因修法原型**（验收线在 `/tmp` 副本试做，未提交）：`copy()` 增加 `res` 分支，产出新包装并复制载荷；`storage()` 对 `res` 按载荷判定（已移出时 `trivial`）。共约 4 行。实测 `p02`～`p13` 全部 `pass`，`h01`～`h07` 守恒校验 0 失配，`jrt_tests` 119、`exec_tests` 129、`ownership_tests` 15、`view_tests` 17 全过（未跑全量回归与 `fuzz`）。这个修法同时修掉基线既有的 `p09` / `p11` / `p13` 误报，即修了 `D329`——超出交接单 §3“不顺手修台账里的既有缺陷”，也会让基线行为可观察地改变（向正确方向），所以交用户定。

## 4. 撤回变异（均在 `/tmp` 副本，测完已删）

| 刀 | 变异 | 实测 |
| :--- | :--- | :--- |
| MUT-A | `dropDetachedCells` 入口不压 `inFlightOwners`（独立“漏登在途值”一刀） | `h06_vec_truncate_gcholder` 报 `GC_AUDIT_TRUTH_INCONSISTENT: 对象 Node#1 … rc=4 != TrueTotalInDeg=2 [漏记]`，**没有**报 `GC_AUDIT_*`；`jrt_tests` 变红。诊断隔离成立 |
| MUT-B | 撤回 `enum` 分支 `finally` 中的 `mv` 标记 | `h03_enum_multi` 报 `GC_AUDIT_TRUTH_INCONSISTENT … rc=2 != TrueTotalInDeg=3 [重记/移出标记滞后]`；**`jrt_tests` 仍 119 passed**——实施方单测没锁住 `enum` 标记（测试缺口） |
| MUT-C | 撤回 `res` 分支 `finally` 中的 `v.mv = true` | `jrt_tests` 仍 119 passed；`p02` / `p07` / `p10` 恢复 `pass`，`p04` / `p08` 仍 `READ_MOVED` |
| MUT-E | `slotbuf` 分支先置 `moved` 再析构元素 | `h01_slotbuf_hook` 报 `GC_AUDIT_TRUTH_INCONSISTENT … [漏记]`；`jrt_tests` 变红（`truth_jrt_inv1_hooks.jn`） |
| MUT-F | `finishHandleDestroy` 改传 `alreadyTracked = true`（不登记脱离 `htab` 的载荷） | `h02_handle_hook` 报 `GC_AUDIT_TRUTH_INCONSISTENT … rc=3 != TrueTotalInDeg=2 [漏记]` |

实施方报的 R1～R9 九刀验收线未逐刀重做，抽查对应测试块与断言文案存在、与日志一致。

## 5. 留出探针（运行时任务，五维映射为析构宿主维度）

本单不改检查器，五维按“值处在哪种宿主里被析构”映射。`h*` 探针都带用户 `drop` 钩子在析构途中 `new gc`，在守恒校验入口（`JENNY_JRT_TRUTH_CHECK_ONLY=1`）下跑；基线、待验两侧输出一致。

| 编号 | 宿主维度 | 构造 | 守恒校验 | 基线对照 |
| :--- | :--- | :--- | :--- | :--- |
| `h01` | `SlotBuf` 元素 | 两个 `put` 的元素钩子内分配，作用域退出析构 | 0 失配（MUT-E 证明有效） | 相同 |
| `h02` | 句柄载荷 | `handle(own)` 载荷钩子内分配，`drop h` 与作用域退出两条路 | 0 失配（MUT-F 证明有效） | 相同 |
| `h03` | 多载荷 `enum` | 4 载荷枚举（`gc` 与带钩子载荷交错），作用域退出与 `assign` 覆写 | 0 失配（MUT-B 证明有效） | 相同 |
| `h04` | `Result` 载荷 | `Wrap ! Er` 载荷含 `gc` 与带钩子字段 | 0 失配 | 相同 |
| `h05` | `heap` 盒与 `heap fn` 环境 | `heap Wrap` 与 `own` 捕获 `Wrap` 的堆闭包 | 0 失配 | 相同 |
| `h06` | `gc` 对象内 `Vec` 与栈 `Vec` | `h.xs.truncate(1)` 与栈 `Vec` 出口 | 0 失配（MUT-A 证明有效） | 相同 |
| `h07` | 字段覆写 | 栈复合 `o.w = …` 与 `gc` 对象字段 `g.w = …` | 0 失配 | 相同 |
| `p01`～`p13` | `Result` / `enum` 复制共享 | 见 §3 | — | 5 格本单回归，3 格基线既有 |

模块导入 / 限定路径 / 同名遮蔽 / `.jni` 配对维度不涉及本单改动的析构路径，未单独构造。

## 6. 实施方数字核对

- `E18` 119、`E20` 129、`E21` 15、`E22` 17、`E23` 544 / 0、`regress` 44/44、`--catalog` 一致：与主控事实块一致。
- 实施种子 `217861000` 已登记进批次 `fuzz_seeds.json`（`phase: "IMPLEMENTING"`）；其 690 变异体等数字验收线未复跑，主控新种子 `217861001` 结果为 0 / 0。
- 重构前后耗时表：验收线未复测，不作判断。
- 任务日志“修法性质：全部根本解决、补丁 0”：除 §3 叠加回归外认可；`patch_census` 增量 0 与之相符。

## 7. 结论与待裁定

- **结论：不通过（待用户裁定）**。本单引入 1 个缺陷：参考执行对被接受程序误报 `READ_MOVED`（5 个留出探针复现，`metrics.soundness_defects = 1`）；其根因 `D329` 是基线既有缺陷，修法会扩大本单范围。
- **如选“本单返工并根治 `D329`”，返工清单：**
  1. `copy()` 对 `res` 产出新包装并复制载荷；`storage()` 对 `res` 按载荷判定。修完 `p02`～`p13` 全部 `pass`，任务日志写明这是 `D329` 的根本修法，并在 `D329` 状态轨迹追加。
  2. 把 `p02` / `p04` / `p07` / `p08` / `p09` / `p10` / `p11` / `p13` 落成 `exec_tests.ts` 或 `jrt_tests.ts` 用例（期望 `pass` 并断言返回值）。改 `exec_tests.ts` 需交接单 §3 豁免，也一并请用户确认；否则放 `jrt_tests.ts`。
  3. 补锁 `enum` 移出标记的单测（`h03` 形态：多载荷交错、钩子内分配，守恒校验 0 失配），使 MUT-B 变红；`res` 标记同理补一刀。
  4. 任务日志调用点表补 `gen.ts:2343`、`run.ts:421/430` 三处。
  5. 返工后跑全量 `regress` 与新种子 `fuzz`（基线行为有意改变，`E23` / `E24` 计数若有变化需逐条说明）。

## 需留意事项（告知）

1. **新登记台账 `D329`（🔴 Major，基线既有）**：`jrt` 的 `Result` 值存储类恒判 `trivial`、`copy()` 按引用共享包装，基线上 `p09` / `p11` / `p13` 三种被接受程序误报 `READ_MOVED` / `UAF` / `DOUBLE_DROP`；本单机制 4 标记把影响扩大到平凡载荷（5 格新回归），并意外掩盖 `p13`。
2. **门禁覆盖面**：`E16` / `E20` / `E23` / `E24` 与新种子 `fuzz` 都没有“复制 `Result` 后在副本析构之后再读原值”的形态，本回归在全绿门禁下漏过；建议返工时把探针落进语料。
3. **测试缺口**：实施方 `jrt_tests` 未锁住 `enum` / `res` 两处机制 4 标记（MUT-B、MUT-C 撤回后仍 119 全过）。
4. 设计卡 §4.2 A 机制 4 的 `res` / `enum` 条目本身没考虑 `Result` 按引用共享；若用户选根治 `D329`，设计卡无需改动；若选其他路线，设计卡该条需同步修订。

## 流程摩擦

无。
