# 验收报告：`T-20261201-s2-6-3-gen-integration`（`S2.6-3` `gen.ts` / `run.ts` 全量接入共用降级层、`D330`、`GC_AUDIT_*` 分类与审计默认翻转 `"normal"`）

- **验收线：** `claude-acceptance`（2026-12-01，编排批次 `B-20261201-s2-6-3-gen-integration`）
- **验收对象：** `5e89e2e5`（相对 merge-base `ef362225`，31 个文件；实现提交 `b8b6f1e1`、`5f58a0d9`、`9ec8f7ed`）
- **基线副本：** `/tmp/jenny_orch_export_pa5MCW`（merge-base，只读）
- **留出探针：** [`2026-12-01_s2_6_3_gen_integration_probes/`](./2026-12-01_s2_6_3_gen_integration_probes/)（`run_probes.sh <待验树> <基线树>` 一键复跑）
- **结论：** **退回返工**（本单引入 3 处缺陷，其中 2 处让被接受程序在默认 `"normal"` 下被误判失败，1 处把正常故障变成 `jrt` 内部断言崩溃，违反交接单 §5 第 1 条“零可观察变化”）

---

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :-- | :-- |
| `regress --full --with-cli` | 44/44 通过（42 项复用 PREFLIGHT `c3f74082`，E16x 本次实跑；E16x 2795 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | S 66（-3）/ F 27（-1）/ T 8 / R 277 / W 125（-1）/ K 39 / G 10（+1） |
| `impact_scan` | 可比文件 6804 个，预测外变化 0 |
| 新种子 `fuzz` | 种子 `696003001`，退出码 0，健全性缺陷 0 / 0，R5b 0 |
| `formal_check` | 未跑（未触 `formal/`，复用 PREFLIGHT 判定） |
| `E20` / `E23` / `E24` | 142 passed；`E23` 接受且干净 544 / 未验证 225 / 健全性缺陷 0/0 / 审计缺陷 0 / 拒绝且违例 282 …；`E24` 接受 116（干净 85）/ 疑似误拒率 52.1% / 审计缺陷 0 |

实施方日志里的 `E23` / `E24` 计数与上表逐位一致；`patch_census` 增量（`gen.ts` S -3 / F -1 / W -1，增量全部来自 U7 新纳入的 `lower/` 四文件）与事实块一致。`E44` 27、`E18` 123、`E43` 24 文件 0 违规也都与事实块一致。

上面这些门禁全绿，原因是 `E20` / `E23` / `E24` / `fuzz` 语料里**没有**下面 §3 所列的程序形态（见 §6 覆盖面说明）。

## 2. 核对清单（交接单“验收线核查要点”）

| 要点 | 结论 | 证据 |
| :-- | :-- | :-- |
| 无 `gc` 程序的生成代码保持原样 | ✅ | `n01_nogc.jn`（trait 默认方法 + 闭包 + `Vec` + `heap` + `own` 临时实参）两棵树的 `generateJs` 输出逐字相同（167 行）；`filesContainGcSyntax` 门控下不发射 `defineGcType` / 影子帧 |
| 单一真值源、`T18` 清零 | ✅ | `git grep 'TEMP(T18)' compiler/` 0 个文件（基线 `gen.ts` 有 11 处）；`asStrongGcForProjection`、`closureHasGcBorrowCaptures`、`MayContainStrongGc` / `mayContainStrongGc` 在 `gen.ts` 0 命中 |
| 分类分流 | ✅ | `cls.ts`：伪造的 `[GC_AUDIT_MISSED_ROOT]` 结果在 accepted / rejected × knownGap 四种组合下都进 `auditDefect`；`classifyNegOutcomes` 在捕获标签表被故意混入 `GC_AUDIT_MISSED_ROOT` 时仍判 `auditDefect`；普通 `[UAF]` 拒绝仍进 `rejectedBad` |
| `D330` 各形态 | ✅ | `d01_driver_shapes.jn`：`f1(own S{gc, Vec<gc>}, own enum{元组变体/记录变体}, own (gc, gc))`、`f2(own Vec<S>, own [2]gc, own gc?)`、`f3(Vec<Vec<gc>>, mut S)` 在 `stress` 下都 `pass`；基线同一探针在 `JENNY_JRT_TRUTH_CHECK_ONLY=1` 下抛 `jrt` 内部断言 |
| 接入完整：默认方法闭包（两个 impl）/ `mut` 写穿 / 返回中值跨 `ensures` / 驱动构参 | ✅ | 见 §4 H01～H04、H08 |
| 接入完整：钩子内分配 | ❌ | 见 §3 缺陷 B（`Vec` 元素析构钩子）；结构体字段形态的钩子（H05 `v3`、`v7`、`v8`）通过 |
| 影响面 | ⚠️ | 事实块全绿，但留出探针在默认模式下复现 3 处可观察回归（§3） |

## 3. 发现的缺陷（本单引入，基线全部通过）

三处缺陷都已在 merge-base 基线副本实测：基线默认配置下全部 `pass`（或报正常故障），待验树失败。`jenny check` 对每个探针都是零诊断。

### 缺陷 A：无名临时经 `own` 移交后影子根不清零，报 `GC_AUDIT_DANGLING_ROOT`（`gen.ts`，默认模式即失败）

- **最小复现** `w1_own_temp_nongeneric.jn`：`fn take(own x: gc Node) -> gc Node { val t: gc Node = new gc Node { v: 0 }; return x }`，`main` 里写 `take(new gc Node { v: 4 })`。
- **待验树（默认 `"normal"`）：** `violation [GC_AUDIT_DANGLING_ROOT] [STALE_SLOT_NOT_NULLED] 影子帧 #1(main) 槽位 <temp_arg#0>[0] 对应宿主槽 <临时> 已处于 moved，但影子槽未置 NULL`；**基线：** `pass ret=4`。
- **同族形态：** `w2`（泛型 `id<T>(own x: T)`）、`p04`（泛型 + `Vec<Wrap<gc Node>>`）、`w5`（`own` 结构体临时 `take(W { n: new gc Node {…} })`，报 `STALE_COMPOSITE_NOT_CLEARED`）在默认模式下都失败；`v4`（`gc` 对象字段覆写 `g.w = Wrap { … }`，旧值钩子分配）在 `stress` 下报同一 `STALE_COMPOSITE_NOT_CLEARED`。具名 `own n`（`w3`）与借用临时（`w4`）都通过。
- **根因（已读生成代码确认）：** 生成代码先 `rt.tmp(...)` 停放实参，再 `gcShadowSet` / `gcShadowBindCell` 绑定 `<temp_arg#0>` 槽，然后直接 `F_take($t22)`。被调方 `take` 走了这个临时，但调用方槽位要到调用返回之后才清，被调方里的分配安全点会看到一个指向已移交单元的根。`gc` 字段覆写时 `temp_arg` 复合根也是同样的问题（`emitClearRoot` 晚于覆写触发的旧值析构）。设计卡 §7.2 第 ⑱① 格（实参中间值）和第 ⑲ 格（`own` 移交置空）的交叉形态没有落实。
- **影响：** `take(new gc …)` 是最基本的写法之一。在默认 `jenny run` 下，只要被调方会分配，被接受的程序就会以退出码 1 失败。如果按这份根计划去做真正的追踪式回收，这就是一个悬垂根。

### 缺陷 B：`Vec` 批量脱离元素在析构期间没有影子侧镜像根，报 `GC_AUDIT_MISSED_ROOT`（默认模式即失败）

- **最小复现** `v6_vec_scope_exit.jn`：栈上 `var xs: Vec<Wrap>`，`Wrap { g: gc Node, r: HookRes }`，`HookRes.drop` 里 `new gc Node`，函数返回时 `xs` 析构。
- **待验树（默认 `"normal"`）：** `violation [GC_AUDIT_MISSED_ROOT] 直接根对象 Node#2（…真实持有槽 inFlight[0].cell[0].g）未被影子帧或复合根登记 @…:5:24`；**基线：** `pass ret=6`。
- **同族形态：** `v1`（`truncate`）、`v5`（`clear`）默认模式即失败；`v2`（`gc` 对象内 `Vec` 的 `truncate`）在 `stress` 下失败；2b 验收探针 `h06_vec_truncate_gcholder.jn` 现在在默认模式下失败（2b 验收时只走了守恒校验入口，当时 `gen.ts` 还不发影子帧）。
- **根因：** `jrt.ts` `dropDetachedCells`（`vec` 析构 / `clearVec` / `truncateVec` 共用）只把脱离的单元压进 `inFlightOwners`（真值侧），影子侧没有对应的根。字段覆写已经有 `withTransientCompositeRoot` / `gcOverwriteInPlace` 的瞬态镜像根（设计卡 §4.2 A 机制 2），批量脱离路径漏了。这个缺口代码上属于 2b 的运行时，但只有本单接通影子帧、把默认值翻成 `"normal"` 之后才能观察到；交接单 §2.7 第 1 条要求的第 ⑳ 格钩子安全点矩阵只覆盖了结构体，没有覆盖 `Vec` 元素。
- **影响：** 元素里有 `gc` 字段、同时带析构钩子并在钩子里分配的 `Vec`，在作用域退出、`truncate`、`clear` 时都会在默认 `jenny run` 下误判失败。

### 缺陷 C：析构钩子在返回尾声里出故障时，影子帧没有弹出，原本的故障变成 `jrt` 内部断言崩溃（`gen.ts`，与审计档位无关）

- **最小复现** `x1_hook_fault_epilogue.jn`：`Hook.drop` 先 `new gc Node`，再越界下标；`fn f()` 持有 `Hook` 和一个 `gc` 局部变量，然后 `return`。
- **待验树（`--gc-audit=off` 和默认都一样）：** 进程以 Node 未捕获异常退出：`Error: jrt 内部断言：gcShadowPop：违反严格 LIFO 顺序，栈顶为 #3，尝试弹出 #2`；**基线：** `fault INDEX_OUT_OF_BOUNDS @x1_hook_fault_epilogue.jn:8:19`。
- **对照：** 故障出在被调方函数体中段（`x2`）、块作用域退出的钩子里（`x3`）、或钩子本身没有影子帧（`x4`）时，都正常报 `fault`，与基线一致。
- **根因：** `gcShadowPush` 在序言发射，`gcShadowPop` 只放在返回尾声的 `try/finally` 里。钩子函数体中段抛出故障时，钩子自己的帧不会弹出；外层函数尾声的 `finally` 随后按严格 LIFO 弹出自己的帧，触发断言。函数体的异常出口没有任何路径保证弹帧。
- **影响：** 可观察行为变了（正常故障变成工具崩溃）。撤回变异 MB 也碰到同一机制：审计违例被这个断言盖住，没能干净地报出来。

## 4. 五维留出探针（`H` 编号对应探针目录文件）

全部经 `jenny check` 零诊断前置（`rv.ts` / `pair.ts` 内置）。断言比对返回值，不只看“跑通”。

| # | 维度 | 探针 | 形态 | 待验树 default / stress | 基线 |
| :-: | :-- | :-- | :-- | :-- | :-- |
| H01 | 1 本地 | `p01_default_closure_2impl` | trait 默认方法体内 `new gc fn[copy keep]`，两个 impl（一个含 `gc` 字段） | pass 104108 / pass 104108 | — |
| H02 | 1 本地 | `p02_mut_writethrough`、`p06_mut_forward_chain` | `mut` 结构体形参字段覆写；`mut gc` 形参两层转发后再分配 | pass 2131、33 / 同左 | — |
| H03 | 1 本地 | `p03_ret_ensures` | `ensures` + 循环内提前 `return new gc`，局部钩子在尾声里分配；元组复合返回 | pass 42181 / 同左 | — |
| H04 | 1 本地 | `d01_driver_shapes` | D330 驱动：struct / enum（元组与记录变体）/ 元组 / 数组 / `gc?` / 嵌套 `Vec` / 多 `own` 实参 / `mut` 形参 | `--fn f1/f2/f3` stress 全 pass | 守恒校验入口内部断言 |
| H05 | 1 本地 | `v3`、`v7`、`v8` | 栈结构体字段覆写钩子、`gc` 对象死亡时析构内部 `Vec`、定长数组退出 | 全 pass | pass |
| H06 | 1 本地 | `p05_handle_dyn` | `heap dyn Show` 具体类型含 `gc`；`heap Mid { heap Inner { gc } }` | pass 53 / 同左 | — |
| H07 | 1 本地 | `p04`、`w1`、`w2`、`w5` | `own` 临时实参（泛型 / 非泛型 / 结构体） | **violation**（缺陷 A） | pass |
| H08 | 1 本地 | `v1`、`v2`、`v5`、`v6` | `Vec` 元素钩子分配（退出 / `truncate` / `clear`） | **violation**（缺陷 B） | pass |
| H09 | 1 本地 | `x1`～`x4` | 钩子 / 被调方故障路径 | `x1` **内部断言崩溃**（缺陷 C），其余 fault 与基线一致 | fault |
| H10 | 2 成员导入 + 别名 | `pkg1/`（`Tapestry.toml` 包） | `import gl.{Box2, Sum}`、`type N = gl.Node`，跨模块 `gc` 结构体与默认方法闭包 | pass（返回值守卫 22043，改期望后报 `INDEX_OUT_OF_BOUNDS`，说明守卫有效） | — |
| H11 | 3 模块限定 | `pkg1/main.jn` | `gl.mk(...)`、`new gc gl.Node {…}`、`impl gl.Sum for L` | pass / pass | — |
| H12 | 4 同名异源 | `pkg1/main.jn` | 本模块 `struct Node { w: gc N }` 与导入模块 `gl.Node` 同名，各自的 `gc` 分配与描述符分开 | pass / pass（局部 `val Node` 遮蔽类型名按 `E0316` 被拒，属规范行为） | — |
| H13 | 5 配对 `.jni`/`.jn` | `pair1/pr.{jni,jn}` | 蓝图测试区 `test` 块 `mut gc` 形参覆写 + 分配 | pass / pass（改期望后 fault，说明守卫有效） | — |
| H14 | 零变化 | `n01_nogc` | 无 `gc` 程序生成代码 | 逐字相同 | — |
| H15 | 旧探针重放 | 2b `docs/tests/2026-12-01_s2_6_2b_jrt_audit_probes/*.jn`（27 个） | 2b 两轮验收探针在待验树以 `--gc-audit=stress` 重放 | 25 pass；`h06` **violation（默认模式即失败，缺陷 B）**；`h07` stress 下 `STALE_COMPOSITE_NOT_CLEARED`（缺陷 A 的 `gc` 字段覆写形态） | 默认全 pass |

## 5. 撤回变异（`/tmp` 副本，测完已删）

| # | 变异 | 目标探针 | 结果 |
| :-: | :-- | :-- | :-- |
| MA | `gen.ts` `mut` 形参转发后不登记刷新槽（`mutRefreshSlots` 恒空，FC-8） | `p02` 仍 pass（不涉及转发），补 `p06` | `p06` 变红：`[GC_AUDIT_DANGLING_ROOT] [DEAD_TARGET] 影子帧 #2(outer) 槽位 y[0] 指向已死或跨域对象 Node#1` ✅ |
| MB | `emitReturnCode` 删去直接返回中值 `gcShadowSet(… unwrapRetGcDirect …)` | `p03` | 变红，但表现为 `jrt 内部断言：gcShadowPop：违反严格 LIFO 顺序`（审计违例在钩子中段抛出后撞上缺陷 C，没能干净报出） ⚠️ |
| MC | `emitReturnCode` 删去复合返回中值 `envCell` + `compLinkRet` | `p03`（`pair()` 元组返回） | 变红：`[GC_AUDIT_MISSED_ROOT] 直接根对象 Leaf#14（…真实持有槽 inFlight[0:return_transit].0）未被影子帧或复合根登记` ✅ |
| MD | `run.ts` `driverHoldTmp` 不再 `gcCompLink`（撤回 D330 登记） | `d01` `f1` / `f2` | 变红：`[GC_AUDIT_MISSED_ROOT] 直接根对象 Node#1（分配于 <自动驱动>，真实持有槽 temp[0].<临时>）` ✅ |

实施方自报的 S1～S11 共 11 刀，验收线没有逐刀重放；抽查的 MA / MC / MD 都精准变红，说明新增锁有效。

## 6. 修法性质独立判定

| # | 修复 | 实施方自报 | 验收线判定 |
| :-: | :-- | :-- | :-- |
| 1 | `gen.ts` 消费 `lowerModuleGc`、删 11 个旧方法退役 `T18` | 根本 | **根本（方向正确，完成度不足）**：唯一定义处在 `lower/`，`gen.ts` 不再有第二份判定；但缺陷 A / C 是接入代码自身的漏路径，需返工 |
| 2 | `run.ts` `D330` 驱动登记 | 根本 | **根本**：构参全程经 `rt.tmp` + `gcCompLink` 登记，没有按站点名特判；MD 变异抓得到 |
| 3 | `corpus.ts` / `ref_exec` / `fuzz` 分流纯函数 | 根本 | **根本**：分流在单一纯函数里，`GC_AUDIT_*` 判定先于其他桶，`cls.ts` 实测 |
| 4 | `gc_typeinfo.ts` `allowStackView` 透传、`SlotPut` 仅 `Full` 变体 | 根本 | **根本**（在 `lower/` 唯一定义处修，有 `E44` #27 锁） |
| 5 | `lower/index.ts` 默认 `resolveAssoc` | 根本 | **根本**（未引入 `verify/` 依赖，`E43` 0 违规） |
| 6 | `jrt.ts` `hfn` 摘根 / `lwrite(path=[])` 写穿同步 / `storage("hfn")` | 根本 | **根本**（运行时原语层修，有 `E18` #122 锁）；属交接单 §3 允许的“接入中发现的 `runtime/` 缺陷” |
| 7 | `typeDicts` 传播 | 根本 | **根本**（`E18` #123 锁） |
| — | `filesContainGcSyntax` 门控 | 未单列 | **合理收窄，不算补丁**：闭世界里没有 `gc` 语法就不可能产生 `gc` 对象（`library/` 内建蓝图没有返回 `gc` 的接口，已 grep 核对）；但这和交接单 §2.1 第 1 条“总是调用一次”的写法不同，见告知第 2 条 |

`patch_census` 总量增长全部来自 U7 新纳入普查的 `lower/` 四个文件，`gen.ts` 本身净降，没有补丁增长。本单没有新增 `// TEMP(...)`。

## 7. 必改清单（返工）

1. **缺陷 A**：无名临时（`temp_arg` 槽与 `stack_temp` 复合根）一旦被 `own` 实参、`gc` 字段覆写这类消费点移交，必须在**进入消费方之前**（调用被调方之前，或覆写析构旧值之前）置空 / 摘除，与具名 `own x` 的 `nullifyPoints` 同一口径。如果计划层（`lower/gc_roots.ts` 的 `tempRootByExpr` / `nullifyPoints`）缺少这些点，就在计划层补，不要在 `gen.ts` 里按语法形状特判。补 `E20` 锁：`w1`、`w2`、`w5`、`v4` 四种形态在 `stress` 下 `pass`，并断言返回值。
2. **缺陷 B**：`dropDetachedCells` 的批量脱离单元在析构期间要有影子侧镜像根（参照 `withTransientCompositeRoot` / `gcOverwriteInPlace` 的机制 2）。元素描述符可以从宿主单元的 `gcCompRoot.typeIdx` 或 `gc` 对象描述符按路径解析。不得放宽 `gc_audit.ts` 的比对口径，也不得把 `inFlightOwners` 直接算进影子根，否则违反护栏 `G1`。补 `E20` 第 ⑳ 格 `Vec` 形态（作用域退出 / `truncate` / `clear` / `gc` 对象内 `Vec` `truncate`），并在 `E18` 加运行时单测。**如果修法需要改动已验收的运行时语义，按交接单 §4 停下问。**
3. **缺陷 C**：带影子帧的函数，函数体的**任何**异常出口都要弹出本帧（例如把 `gcShadowPush` 之后的整个函数体包进 `try/finally`，或者让外层弹帧先回卷到自己的帧），同时不能破坏设计卡 §3.5“`gcShadowPop` 在 `ensures` 与 `unwindTo` 之后”的顺序。补 `E20` 锁：`x1` 报 `fault INDEX_OUT_OF_BOUNDS`，不是内部断言。
4. 修完后用本报告探针目录 `run_probes.sh` 复跑：`p0*` / `v*` / `w*` 在 default 与 stress 下全部 `pass`，`x1` 与基线一致；2b 旧探针 `h06` / `h07` 在 `stress` 下 `pass`。
5. 文档小项：任务日志 §3 表里的 “U11” 一行写的是 `jrt_tests.ts` 的适配，交接单的 U11 是 `T18` 退役，请更正编号，并把 `jrt_tests.ts` 17 处显式传 `gcAuditMode: "off"` 单独列为“测试夹具适配”。

## 需留意事项（告知）

1. **门禁覆盖面**：事实块 44/44、`E23` / `E24` / 新种子 `fuzz` 审计缺陷都是 0，但三处缺陷都是常见写法（`own` 临时实参、`Vec` 元素带钩子、钩子故障），现有语料和 `fuzz` 变异器都没有生成这些形态。返工后建议把本报告的探针作为 `E20` 回归固化下来。
2. **`filesContainGcSyntax` 门控**：交接单 §2.1 第 1 条写的是“总是调用 `lowerModuleGc`，`typeTable` 只有第 0 项时不发射”。实施方改成闭世界里出现 `gc` 语法节点才调用，理由是降级层的 `FC-3` / `FC-4` 失败关闭会让无 `gc` 程序（`T.Item`、`FiberLocal`）被判不可执行，从而改变 `E23` 计数。验收线认为这是合理收窄，可观察结果不变（`n01` 逐字相同），但含 `gc` 的程序如果同时用到这类构造，仍会被判不可执行。这个口径请在合入时知悉。
3. **`jrt_tests.ts` 适配**：默认值翻转后，17 处直接调 `rt.gcAlloc`、不建影子帧的早期单测改为显式传 `gcAuditMode: "off"`。测试期望没有变，只是改了夹具配置，不属于交接单 §4 第 1 条“改期望”。
4. **`zero_diff.ts`**：实施方报告该工具在基准侧 `fuzz` 子进程以 `ENOENT` 中断，按交接单没有修改，改用 `impact_scan` + `E23` 三档逐单元比对代替。验收线未复跑该工具。
5. 本轮没有新登记台账：三处缺陷都由本单引入，退回本单修复。`T18` / `D330` 不追加“已验收”。

## 流程摩擦

- `jenny run` 没有运行 `.jni` 测试区 `test` 块的入口（`--all` 只驱动函数），配对维度探针 H13 只能写一个 `load` + `runOne` 小脚本（`pair.ts`）来跑。
