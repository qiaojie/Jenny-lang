# S2.7-1 后备追踪与两遍清扫（`jrt`，落地 `G-48`）独立验收报告

- **任务：** `T-20261201-s2-7-1-fallback-trace`（批次 `B-20261201-s2-7-1-fallback-trace`）
- **验收线：** `claude-acceptance`（2026-12-02）
- **验收对象：** `8dc6e6d7`（相对 merge-base `f965b620`，19 个文件）；验收 worktree 起点 `342447f7`
- **基线副本：** `/tmp/jenny_orch_export_az3YGb`（merge-base，只读）
- **结论：** **退回返工**（首轮；本单健全性缺陷 0；2 条声明防线漏锁 + 1 处未声明的故障路径可观察变化）

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 44/44 通过（42 项复用 PREFLIGHT `aba4b199`；`E16x` 实跑 2795 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `66 / 27 / 9 / 277 / 125 / 39 / 10`（与实施日志“7 列增量 0”一致） |
| `impact_scan` | 可比 6865 个，预测外变化 0 |
| 新种子 `fuzz` | 种子 `538787001`，健全性缺陷 0 / 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |
| `E18` / `E20` / `E23` / `E24` | 129 / 150 passed；`E23` 干净 544、健全性 0/0、审计 0；`E24` 接受 116、健全性 0/0、审计 0（与实施日志一致） |

实施方自报数字核对：`E18` 129、`E20` 150、`E23`/`E24` 计数、`impact_scan` 0、`patch_census` 增量 0 与事实块一致；`V2`、`V4` 两刀由验收线在 `/tmp` 副本复刀，报错行与日志逐字一致（见 §3）。

## 2. 审阅结论（按交接单“验收线核查要点”）

1. **单一引擎：** `git grep` 确认 `compiler/runtime/` 只有一处 `gcMarkFromRoots` 定义（`gc_rt.ts:2147`）、一处 `detachByDesc` 定义（`gc_rt.ts:2103`）、一处 `walkDescSlotsIterative`（`gc_rt.ts:1676`）；清扫只经 `gcSweepBegin`（`:2466`）与 `ensureDetachSlots`（`:2378`）调用，`gc_audit.ts` 两处调用是 `S2.6` 既有审计。没有第二套标记或拆边遍历。✅
2. **`G-48` 规范：** `runtime/04 §2.1` 注释、§3.2 四阶段，`runtime/README.md` RT-Vol.4 行，`next/03 §6.4`“逐对象提交”澄清，三处措辞与 `next/03 §6.4` 第 3～7 步一致（不置 `DEAD` → 拆边遍 → teardown 遍逐对象提交 → 复位）。`G-48` 状态列只追加。✅
3. **实现：** 唯一置 `DEAD` 点是 `commitWhiteObj`，只在对象末字段完成后调用；拆边先清槽、推进游标，再处理注入故障；存活目标 `rc--` 后归零即断言。✅（独立探针 H06～H09 逐拍核对，见 §4）
4. **台账：** `compiler.md` 只新增 `D332`/`D333`/`D334`（总览行 + 详情卡片），没有改写既有内容；`spec_gap_ledger.md` `G-48` 只在状态列末尾追加。✅

## 3. 撤回变异（`/tmp/acc_s271_mut` 副本，每次只动一处，测完已复原并删除）

| 刀 | 撤回内容 | 结果 |
| :-: | :--- | :--- |
| V2（复刀） | `W` 内边也 `rc--` | 🔴 `E18`：`K7-D7：W 内边拆边绝不得修改 w2.rc`（与实施日志一致） |
| V4（复刀） | 弱项失效时就给 `W` 置 `DEAD` | 🔴 `E18`：`G-48：弱项失效后 w1 仍不得置 DEAD`；H06：`FC-S271-7：拆边遍中白对象 Nd#3 不得提前置 DEAD` |
| A2 | `jenny.ts` 透传回退为只看 CLI 的 `gcCli.opts.gcPolicy` | 🔴 `E20`：`应是在域结束 T17 失败（证明中途未触发收集且 w.is_alive() 为真）` |
| A3 | teardown 末字段首次故障后不提交对象 | 🔴 `E20`：`FC-S271-8：sweepFinishTeardownPass 尚有未提交白对象 NodeF#1` |
| A4 | `shouldTriggerFallbackCollect` 去掉 `gcPolicy !== "cyclic"` 门控 | 🔴 `E20`：同 A2 的 `rc_only` 断言（`E18` 129 全绿，只有 `E20` 锁住） |
| **A1** | `gcAlloc` 触发收集时去掉 `withTransientCompositeRoot`（FC-S271-2 在途操作数保根） | 🟢 **`E18` 129、`E20` 150 全绿 → 漏锁**；验收线探针 H10 精准变红：`H10：在途操作数内的 child 不得被清扫` |
| **A5** | `gcAlloc` 收集抛首次故障时去掉在途操作数 `dropValue(v)` 清理 | 🟢 **`E18` 129、`E20` 150 全绿 → 漏锁**；探针 H11 精准变红：`在途操作数的钩子须运行（已析构），hooks=boom` |

A1 / A5 说明：`gen.ts` 生成的代码里，结构体字面量走 `gcAllocFromLoc`，各字段已有 `S2.6` 临时复合根（P8 `new gc mkn(3)`、`new gc own n` 在 A1 撤回后仍全对），所以这两条防线在 `.jn` 端到端路径上是双保险；但在 `Runtime` 直连 API（`jrt_tests` 与 `S2.7-2` 回放 `K7` 向量会用到）上是唯一保护，H10/H11 证明撤回后真会误收活对象、泄漏在途值。这两条都在实施方防线清单 `FC-S271-2` 里，按 SOP §4 第 3 条判漏测，须补回归锁。`gcFn` 侧同构的两处（`<gc_fn_env>` 保根与故障清理）同样没有锁。

## 4. 留出探针（`docs/tests/2026-12-01_s2_7_1_fallback_trace_probes/`）

运行器 `harness.ts`：先 `jenny check` 零诊断，再分别以“不收集（阈值 Infinity）”“每次分配都收集（阈值 1、增长 1，`normal` / `stress`）”“默认阈值”运行，比对返回值与收集统计。

| 编号 | 维度 | 内容 | 结果 |
| :-: | :--- | :--- | :--- |
| H01 | 本地 | `p2.jn`：已有可追踪锚点后，嵌套字面量 `new gc N { a: new gc A {..nx: new gc A..}, .. }`、实参 `pick(mk2(3), mk2(4))`、普通结构体暂存、枚举载荷、元组、20 节点链表 | 6 组 × 3 档返回值与不收集档逐一相同（12/7/22/8/8/190），每组收集 6～22 次、`W` 全空 ✅ |
| H02 | 本地 | `p3.jn`：`Vec<gc A>` 局部、`heap` 盒内 gc、泛型 `Wrap<gc A>`、`gc A ! Er` catch | 4 组返回值逐一相同（45/8/10/5），收集 5～21 次、`W` 全空 ✅ |
| H03 | 本地 | `p4.jn`：经 `Vec<gc B>` 成环（含自环）且两节点都指向存活锚点；枚举载荷自环 | 阈值 1 两档 pass，返回锚点值 40、`Hk` 钩子各 1 次、锚点退出时正常析构；不收集档按 T17 报残余（同基线）✅ |
| H04 | 成员导入 / 模块限定 / 同名异源 | `mod/`（`Tapestry.toml`）：`gl.mk()` 模块限定建环、`type C2 = gl.Cyc` 别名、本地同名 `struct Cyc` 环；遮蔽版（局部 `peer`/`tag`）与改名版 `shadow_plain` 成对 | 本单默认阈值经 CLI `jenny run --gc-audit=normal|stress` 8/8 pass（断言 `is_alive()` 为假、计数 200）；基线 4/4 `assert 失败`（不收集）✅ |
| H05 | `.jni`/`.jn` 配对 | `pair/case.jni`：蓝图声明 `Cyc`/`mk_ring`/`churn`，`.jn` 实现三节点环；单行断言 `ring_collected() => 200` 与 `test` 块 | 本单两档 2/2 pass；基线 2/2 fail ✅ |
| H06 | Runtime API | `h_api.ts`：三对象环 x→y→z→x，x、z 各指向存活 `live`（`live` 另有栈根与 `other` 持有，初始 rc 4）；逐拍驱动 | 拆边遍全程三对象 `DEAD == 0`；x.b→live 恰好 `rc--` 一次；z 第 2 边注入故障后重访被拦、`live.rc` 停在 2；x 末字段完成才置 `DEAD`，y 仍未置 ✅ |
| H07 | Runtime API | 同图 `gcCollectNowForTest` | `whiteCount 3 / collected 3`，`live.rc = 2`、`other.rc = 1`，钩子 x/y/z 各 1 次，`MARKED` 清零、`inFinalizer` 复位；再收集 `W` 为空 ✅ |
| H08 | Runtime API | y 钩子抛首次可恢复故障 | 原名 `DIVIDE_BY_ZERO` 抛出；三对象全部提交、钩子全跑、`live.rc = 2`、`sweepState` 清空 ✅ |
| H09 | Runtime API | x、z 钩子都抛故障 | 升格 `FAULT_DURING_TEARDOWN`；x、y 已提交，z 未提交 ✅ |
| H10 | Runtime API | `h10_inflight_root.ts`：`gcAlloc` 在途操作数里的 child 只被操作数持有，阈值 1 | 本单 pass（收集 2 次、`W` 空）；A1 撤回后红 ✅（锁不在回归里，见 §3） |
| H11 | Runtime API | `h11_inflight_fault_cleanup.ts`：收集抛首次故障时在途操作数应被析构 | 本单 pass；A5 撤回后红 ✅（锁不在回归里） |

## 5. 未声明的故障路径可观察变化（返工项 2）

`buildValueTeardownSteps` 把 `vec` 与 `slotbuf` 的缓冲区释放 `release(buf/res)` 挪进了 `finally`。基线里元素析构抛故障时缓冲区不释放；现在会释放。实测（`probes/p5.jn`（运行 `ACC_ROOT=<compiler> node probes/leaks.ts probes/p5.jn`）：`Vec<Boom>` 第 2 个元素钩子除零）：

| | 本单 | 基线 |
| :--- | :--- | :--- |
| 故障 | `DIVIDE_BY_ZERO` | `DIVIDE_BY_ZERO` |
| `rt.leaks()` | 1 条（`p5.jn:14:10`） | 2 条（另有缓冲区 `p5.jn:14:3`） |
| 析构事件 | 末尾多一个 `buf:Vec<Boom>` | 无 |

这条路径不需要后备收集就会走到（普通作用域析构），所以和本单功能无关。它违反第 0 步核对补充 3“逐项保留 dropValue 原有的前后动作（vec 先 splice、再 dropDetachedCells、再 release(buf)）”和交接单 §3“不顺手修无关的既有缺陷”，也不符合影响预测“零可观察变化”（`impact_scan` 只看诊断，`E23`/`E24` 没有覆盖这条故障路径，所以门禁没发现）。`rec` 分支的 `release(v.res)` 挪进 `finally` 经核对与基线等价（基线两个分支都会释放），不算变化。

## 6. 修法性质独立判定

| 修复 | 判定 | 依据 |
| :--- | :--- | :--- |
| `gcCollectCycles` 两遍清扫状态机与 9 个原语 | **根本** | 规则唯一定义在 `next/03 §6.4`；实现直接复用唯一标记/拆边引擎，提交态独立于 `DEAD`，K7 原语一一对应 |
| `G-48` 规范对齐 | **根本** | 三处措辞同批改，与 `next/03 §6.4` 一致 |
| `buildValueTeardownSteps` 单一步骤生成器 | **根本（有瑕疵）** | `dropValue` 与清扫共用一份，不是平行实现；但 `vec`/`slotbuf` 的 `finally` 改动越界（§5） |
| `JN_GC_FATAL_FAULT_CODES` | **镜像常量 + 漂移守卫**（非临时补丁） | `E43` 禁止 `runtime/` 导入 `src/diagnostics/`；`E18` 用 `PANIC_LEVELS` 做相等断言 |
| `jenny.ts` 有效策略透传 | **根本**（§4.3 连带修复） | 走唯一入口 `resolveEffectiveGcPolicy`；A2 撤回即红 |
| 新增 `TEMP(` | 0 | `patch_census` 增量 0 |

## 7. 必改清单（退回返工）

1. **补 `FC-S271-2` 回归锁（`E18`）：** 对 `Runtime.gcAlloc` 与 `Runtime.gcFn` 两条直连路径各加一条用例：
   - 阈值 1 时，在途操作数（`gcFn` 为环境盒）里只被它持有的 gc 子对象在收集后仍存活、未置 `DEAD`；
   - 收集抛首次可恢复故障时，在途操作数被析构（钩子运行、所持 gc 引用的 `rc` 归还）。
   
   写完在导出副本上撤回 `withTransientCompositeRoot` 与 catch 里的 `dropValue`（各两处），确认每刀变红，把输出行记进日志。可参考 `h10_inflight_root.ts`、`h11_inflight_fault_cleanup.ts`。
2. **恢复 `vec` / `slotbuf` 析构步骤的基线次序：** 缓冲区 `release` 只在元素析构正常完成后执行，不放进 `finally`，与基线和补充 3 一致。补一条 `E18` 等价断言：`Vec<带钩子类型>` 元素钩子抛故障时，`rt.leaks()` 与析构事件序列和基线相同（参考 §5 的 p5 场景）。如果实施方认为清扫正确性必须在故障时释放缓冲区，不要保留现改动，改为停下报 `NEED_HUMAN`，附规范依据。
3. **日志更正：** 任务日志 `FC-S271-2` 写“`gcAllocFromLoc` 保留 `vLoc` 在 `rt.temps` 由栈展开正常析构”，实测不成立：`jrt` 在故障出口不回收 `rt.temps`（见 §8 第 2 条，基线同样如此）。按实测改写，修法性质写清楚。

## 需留意事项（告知）

1. 本轮没有新登记台账。实施期登记的 `D332`（待裁定）、`D333`、`D334`（开放）核对无误，仍开放。新种子 `538787001` 健全性缺陷 0。
2. **故障出口不回收临时值（基线既有，不计本单）：** `p7.jn` 的结构体字面量在字段求值时故障，本单与基线都留下 2 条 `LEAK`（`Boom` 实例与 `String`），锚点 `rc` 多 1；后备收集在分配点抛故障时（`probes/p6.jn`，`node probes/run6.ts probes/p6.jn inflight_fault`）表现相同。这和 `D333`（栈展开期间的故障拆除）属同一片区，建议 `S2.7-2` 第 0 步评估 `D333` 时一并看，本单不另登记。
3. 门禁覆盖面提醒：`impact_scan` 只比诊断，`E23`/`E24`/`fuzz` 不生成故障路径上的容器析构，§5 那类运行期事件序列变化只有定点探针能发现。
4. `P-12` 提案草案 `runtime_library_architecture_proposal.md:83, :128` 的旧措辞仍在（第 0 步已裁断本单不改）。

## 流程摩擦

1. 提示词要求“长命令直接前台等它跑完”，但 Bash 工具默认超时 120 秒，`exec_tests.ts` 变异跑超时后被工具自动转成了后台任务（A4 那一刀）。等它结束后读取了输出，之后的长命令都显式加大超时在前台跑。
2. 本轮中途因用量受限中断，按用户决策 Q1（选 A）恢复后续跑；基线副本路径随之由 `/tmp/jenny_orch_export_y2V3t1` 变为 `/tmp/jenny_orch_export_az3YGb`，对照都用新路径重做。
