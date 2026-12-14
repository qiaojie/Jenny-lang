# T-20261202-builtin-prep-3（`Builtin-Prep-3`，`P-37` 收官）独立验收报告

- **验收线**：`claude-acceptance`（编排批次 `B-20261202-builtin-prep` 第 3 单，`ACCEPTING`）
- **验收对象**：`ddecaa36`（实施提交 `063d740e` + 收尾文档；相对 merge-base `d497e46b` 改动 96 个文件）
- **交接单**：[`T-20261202-builtin-prep-3.md`](../handoff/T-20261202-builtin-prep-3.md)；**任务日志**：[`T-20261202-builtin-prep-3.md`](../log/tasks/T-20261202-builtin-prep-3.md)
- **基线对照**：merge-base 只读副本 `/tmp/jenny_orch_export_s1fq2M`（`d497e46b`）
- **留出探针**：[`2026-12-03_builtin_prep_3_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-03_builtin_prep_3_acceptance_probes/)（`bash run_probes.sh <仓库根>`）
- **结论**：**退回返工**（实现经留出探针核对正确，但 `core/03 §3.3` 新增的“`elemFrozen` 跨调用传播”规则——`FlowImpl.retEf` / `destsEf` 两条边——撤回后全部门禁仍绿，属漏测，按 SOP §4 第 3 条退回补锁死用例；另登记 2 条基线既有缺陷 `D367`、`D368`）

---

## 1. 门禁实测（主控事实块，导出副本确定性实测，验收线直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | ✅ 45 / 45（42 项复用 `PREFLIGHT` `ff65d7ef` 实测，`E16x` 本次实跑：2996 条 × 6 遍差异 0，262.3 秒） |
| 关键分项 | `E16` 2974/2974（gap 18、known 4）；`E18` 140 passed；`E19` tsc 0 错误；`E20` 180 passed；`E23` 健全性缺陷 0/0；`E24` 健全性缺陷 0/0；`E26` 56 类 / 3 错误 / 50 常量 / 553 方法；`E27` 1206 格异常 0；`E29` 960 格异常 0；`E42` predicate 120/120、matrix 198/198 |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 合计 `S 69 / F 27 / T 9 / R 275（-1） / W 125 / K 41 / G 11（+1）` |
| `impact_scan` | 可比 7653 个文件；预测清单之外的变化 **0** 处 |
| 新种子 `fuzz` | 种子 `598707006`，退出码 0，健全性缺陷 0（内存）/ 0（类型），GC 审计缺陷 0，R5b 0 |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/` 触发路径，复用 `PREFLIGHT` 判定） |

**实施方数字核对（铁律 7）**：任务日志所报 `regress` 45/45、`E16` 2974/2974、`E18` 140、`E20` 180、`E26` 56/3/50/553、`E42` 120/120 & 198/198、`impact_scan` 可比 7653 / 0 预测外、`patch_census` `R -1 / G +1` 均与主控事实块一致；实施方批次 fuzz 种子 `598707005` 双档数字验收线未重跑（主控新种子 `598707006` 已覆盖）。

`patch_census` 增减说明：`G +1` 为 `decl_check/check.ts` 读 `e.pipe` 判定管道合成 `mut` 位（`checkWritableIndexChain` 的管道消费点，`D338` 后半规则要求的写位置之一），合理；`R -1` 为注释去掉一处轮次标记。

## 2. 改动审阅与修法性质独立结论

| 项 | 规则唯一定义处 | 验收线判定 | 说明 |
| :--- | :--- | :---: | :--- |
| `BG1`：`swap` / `as_mut_slice` / `as_slice` 跟随宿主 | `library/builtin/{vec,scalars}.jni` → `builtin-sync`；`ownership_checker.ts` `rootPath(e, allowAsMutSlice)` + `placeWriteError` | 根本 | 内建真值源登记，穿透只认 `builtinSig` 命中的内建 `Vec` / `[N]T`（用户同名方法不穿透，留出 `H37`）；`as_slice` 未打 `!ro`，守住 `P37-Q1 = 1A` |
| `AF1` `fixRecipe` | `ownership_checker.ts` `checkPlaceWritable` | 根本（诊断） | 只在 `mut_use` 且实参为内建 `as_slice()` 调用时替换修复建议；`exec_tests` 有文案断言（变异 V5 变红） |
| `D335` / `D337` `elemFrozen` | `ownership_checker.ts` 令牌正交标志 `!ef`（`parseTokFlags` / `markElemFrozen`），产生于 `placeRoots` / `originOfCore` / `hostLockTokens` / `ForStmt`，消费于 `elemFrozenHit` + `frozenHit` | 根本 | 复用既有 `origin` / `lockSrc` / `FlowImpl`，`T`、`K` 列零新增，无平行侧表；顺带纠正 `placeRoots` 对切片单点下标取 `place:r` 的旧行为（改为 `Origin(r)`），使 `fn first(r: []Vec<i64>) -> []i64 { return r[0].as_slice() }` 由基线误拒 `E0207` 变为接受（留出 `H04` 基线列），符合 `core/03` 返回视图合法源 |
| FC-6 `copyTempSliceIndex` | `ownership_checker.ts` | 根本 | 与 `r[0]` / `outer[0]` 同口径报 `E0211`（变异 V6 变红） |
| `D336` `[N]T` 共享 `Cell` 回写 | `jrt.ts` `ensureArrayElemCells` + `Cell.arrayBacking`（`lread` / `lwrite` / `swap*`） | 根本 | 单一代理表，`copy(rec)` 不共享（变异 V4 变红） |
| `BG3` `SlotBuf` 原语与已占用槽下标 | `slots.jni` → `builtin-sync`；`call_sig.ts` `indexElemOf`；`jrt.ts` `elemLoc` / `uindexAt` / `slotSet` / `slotSwapSlots` / `slotClear` | 根本 | 与 `Vec` 共用 `lread` / `lwrite` 通道；`set` 把旧值返回给调用方（不在运行时内析构），无需 `withTransientCompositeRoot`；`gcElemTypeIdx` 为多级回退之一（撤回后仍由 `dicts[0].gcDesc` 主路径追踪，`stress` 档 0 漏根，属冗余兜底，未计漏测） |
| `D338` 后半 | `decl_check/check.ts` `checkWritableIndexChain` / `checkWritableIndexHost` | 根本 | 7 类写位置统一入口；对 `Vec` / `SlotBuf` 的按名豁免冗余（两者均登记 `index_mut_place`，且内建名全局保留，用户同名报 `E0317`，留出 `H38`），不构成漏洞；`ownership_checker.ts` 对无 `[]=` 的用户下标链返回“可写”以免与 `E0339` 叠报，留出 `H26`～`H29` 确认 `E0339` 全覆盖 |
| `BG6` `arena` `slice_range` `ret_view = "none"` | `rd_parser.ts` / `builtin_sync.ts`（仅 `ref_ctor` 宿主）+ `next/09` | 根本 | 属性登记与规范同批 |
| `D341` `[]T` / `[N]T` 扩展 Trait、`P4b`、`mod.fn` 函数值 | `member_access.ts` `pickProvider`、`decl_index.ts`、`borrow_cfg/build.ts` `typeNameOf`、`gen.ts` `staticPath`、`jrt.ts` `recvNode` | 根本 | 留出 `H43`、`H44`、`H45` 跨模块实跑通过（`H45` 基线 `run` 失败） |
| 连带修复 1（泛型 `mod.fn` 作值）/ 2（`fn[mut]` 捕获 `checkFrozen`） | `check.ts` / `ownership_checker.ts` | 根本 | 第 0 步已放行；留出 `H18`、`H45` |
| `surface/03` `SlotBuf` 迭代句 | — | 文字对齐 | 原句“支持 `for x in buf` 遍历”与已拍板 `P-23 §2.2`、`core/05 §12.3`（`SlotBuf` 无 `iterate`）及既有语料 `E0345-N42/N44` 矛盾，本单改为“不支持（`E0345`）”，与既有裁定一致，不是新语义（见告知第 4 条） |

## 3. 撤回变异（`/tmp` 临时副本，每刀单独做，测完已删除）

| 编号 | 撤回内容 | 跑什么 | 结果 |
| :---: | :--- | :--- | :---: |
| V1 | `elemFrozenHit` 首行改为 `return null`（切片侧 `!ef` 拦截整体失效） | `spec_corpus --only=E0202` + 留出 `H01`～`H14` | 🔴 `run 145/162`，`E0202-N111`～`N131` 中 17 条“缺 E0202”；留出 14 格全部漏报 |
| **V2** | `recordFlowImplEdge` 不再写 `retEf`（返回边跨调用传播失效） | 全量 `spec_corpus` + `regress --only E9,E20,E21,E22,E23,E27,E29,E33` | 🟢 **全绿**：`spec_corpus` 2974/2974；8 项全过。留出 `H04`、`H05`、`H12`、`H40`～`H43` 全部变为零诊断（漏报） |
| **V2b** | `recordFlowImplEdge` 不再写 `destsEf`（`mut` 去向边跨调用传播失效） | 全量 `spec_corpus` | 🟢 **全绿**：2974/2974。留出 `H19` 变为零诊断（漏报） |
| V3 | `ForStmt` 元素借用不再给 `lockSrc` 盖 `!ef` | 全量 `spec_corpus` | 🔴 `run 2972/2974`：`E0202-N129`、`N130` 缺 `E0202` |
| V4 | `jrt.ts` `lwrite` 去掉 `ab.rec.f[ab.key] = next` 回写 | `exec_tests.ts`、留出 `R01 arr_writeback` | 🔴 `exec_tests` 断言失败 `builtin_prep3_swap_d336.jn:19:3`（`'fail' !== 'pass'`）；`R01` 断言失败 |
| V5 | `AF1` 修复建议分支改为恒假 | `exec_tests.ts` | 🔴 `AF1 E0106 诊断应提示改用 as_mut_slice()` 断言失败 |
| V6 | `copyTempSliceIndex` 不再报 `E0211` | `spec_corpus --only=E0211` | 🔴 `E0211-N112` 缺 `E0211` |
| V7 | `slotSet` 新槽不写 `gcElemTypeIdx` | `exec_tests.ts`、留出 `R02 --gc-audit=stress` | 🟢 全绿（该字段是 GC 描述符多级回退之一，主路径 `dicts[0].gcDesc` 仍生效，`stress` 档 0 漏根；判冗余兜底，不计漏测） |

实施方自报的 M1～M5（验收线未复跑，按日志记录）与验收线 V1、V3～V6 互补，后者均实测变红；**V2 / V2b 撤回后所有门禁仍绿**，即 `core/03 §3.3` 新增条款“元素内容冻结标记的跨调用传播”（`FlowImpl.retEf` / `destsEf`）没有任何常驻用例锁住。任务日志 FC-4 与 `D335` 状态轨迹写“补 `E0202-N111..N131`/`P30..P31` 固化 … 跨函数 … 正例”，逐条核对 `E0202-N111`～`N131` 头注释，没有一条走跨函数返回或 `mut` 去向边。

## 4. 五维留出探针（`run_probes.sh`，待验树 71 格全部符合）

| 维度 | 格 | 内容 | 待验 | 基线 |
| :--- | :--- | :--- | :---: | :---: |
| 1 本地 | `H01` | `match r[0] { Boxed.Hold(v) -> … }` 臂内经别名切片 `mut` 出借 | `E0202` | 漏（零诊断） |
| 1 | `H02` | 两级下标 `r[0][0].as_slice()` 后经别名切片覆写 | `E0202` | 漏 |
| 1 | `H03` | 元素视图存活期 `s[0].push(k)` 循环（扩容） | `E0202` | 漏 |
| 1 | `H06` | 同一切片 `s` 先借 `s[0].as_slice()` 再写 `s[0]` | `E0202` | `E0202` |
| 1 | `H07` | `val r2 = r; val r3 = r2[0..1]; r3[0].as_slice()` 多跳 + 区间后单点 | `E0202` | 漏 |
| 1 | `H08` | 元素视图存活期 `s.swap(0, 1)` | `E0202` | `E0339` |
| 1 | `H09` | 结构体字段包裹元素视图 `W { e: r[0].as_slice() }` | `E0202` | 漏 |
| 1 | `H10` | `for x in r` 体内经别名切片 `s[0] = …`（`Vec` 元素） | `E0202` | 漏 |
| 1 | `H11` | 控制流壳 `if c { r[0].as_slice() } else { … }` | `E0202` | 漏 |
| 1 | `H13` | `clr(mut s[0])` 元素 `mut` 出借 | `E0202` | 漏 |
| 1 | `H14` | `s[0].v = own e`（元素字段覆写） | `E0202` | 漏 |
| 1 | `H17` | 内联临时 `if outer.as_slice()[0] is Hold(v) { outer.clear() }` | `E0202` | 漏 |
| 1 | `H18` | 元素冻结期 `fn[mut s]` 捕获 | `E0202,E0311` | `E0311` |
| 1 跨函数 | `H04` / `H05` / `H12` | 包装函数 / 两跳包装 / 泛型包装返回 `r[0].as_slice()`，调用方经别名切片写 | `E0202` | `E0207`（基线误拒合法返回） |
| 1 跨函数 | `H19` | `mut` 去向：`put(r, mut h)` 内 `h.e = r[0].as_slice()` | `E0202` | `E0203` |
| 1 逃逸 | `H15` / `H16` | `own` 形参 / 局部宿主的元素视图返回 | `E0207` | `E0207` |
| 1 正例 | `H20`～`H22` | 标量拷贝后写与 `swap`、元素视图作用域结束后写、`D233` 两跳切片写（运行断言） | 零诊断 + `pass` | `H20` 误拒 `E0339` |
| 1 `BG1` | `H25` / `H33`～`H36` | `mut v.as_mut_slice()` / `[N]T` 正例；同调用双 `mut`、读 × `mut`、`val` 宿主反例；不同宿主正例 | 符合 | 多为 `E0339` |
| 1 `AF1` | `H32` | `bump(mut v.as_slice())` 报 `E0106` 且修复建议含“改用 .as_mut_slice()” | 符合 | 无该建议 |
| 1 `D338` | `H26`～`H29`、`H39` | 只读 `@operator("[]")` 上 `s[0].x = v`、`s[0] += v`、`s[0].x += v`、`s[0].inc()`、`bump(mut s[0])` | `E0339` | `E0106` / 漏 |
| 1 `D338` 正例 | `H30` / `H31` | 读写算符齐全的用户类型；`Vec` / `[]T` / `[N]T` / 已占用 `SlotBuf` 上 `f(mut s[i])`、`s[i].f = v`、`s[i] += 1`、`s[i].mut_m()`（运行断言值） | 零诊断 + `pass` | `H31` 误拒 |
| 2 成员导入 | `H40` | `import case.a.{first_view}` 包装返回元素视图 | `E0202` | `E0207` |
| 3 模块限定 | `H41` / `H45` | `a.first_view(r)`；`apply(5, a.twice)`、`apply(9, a.idg)` 泛型 `mod.fn` 实跑 | `E0202` / `pass` | 漏 / `run` 失败 |
| 4 同名异源 | `H23` / `H24` | 内层同名 `r` 遮蔽为无关切片 vs 改名版：结论一致（均零诊断 + `pass`） | 一致 | 一致 |
| 4 | `H37` / `H38` | 用户方法名 `as_mut_slice` 不穿透；用户类型名 `SlotBuf` 被保留名拒绝 | 符合 | 符合 |
| 5 配对 `.jni` | `H42` / `H43` / `H44` | 配对固有方法 `p.pick(r)`；`[]Vec<i64>` 扩展 Trait 返回元素视图；`[N]i64` `const N` 扩展 + `as_mut_slice` / `swap` 回写（运行断言） | `E0202` / `pass` | 误报 `E0207` / `E0339` |
| 运行 | `R01` | `[N]T` `as_mut_slice` / 区间回写、`Vec.swap` 外层切片可见、`UniqueMove` 数组 `swap`、`SlotBuf` `set` / `swap_slots` / `clear` / 已占用槽读写；空槽读、空槽写、`swap` 越界、`set` 越界均 `INDEX_OUT_OF_BOUNDS` | 符合 | 全部失败 |
| 运行 GC | `R02` | `SlotBuf<Entry{gc Node}>` 20 轮 `set` 替换 + `relink(mut sb[1])` + 字段改 `gc` + `swap_slots` + `clear`（`--gc-audit=stress`，断言累计值 570）；`relink` 中途除零故障 | `pass` / `DIVIDE_BY_ZERO`，无违例、无泄漏 | 失败 |
| 基线缺口 | `baseline_gap/d367` / `d368` | 见 §5 | 现状记录 | 同 |

## 5. 新登记台账（基线既有，经 merge-base 副本实测，与本单根因独立）

> ⚠️ **`D367`（🔴 Major）**：同源只读切片 `r` 与 `mut` 切片 `s` 作为两个形参传入同一调用 `g(r, mut s)`，被调方内 `r[0].as_slice()` + `s[0] = …` → `check` 零诊断、`run` 报 `[STALE_REF]`。基线 `d497e46b` 与待验 `ddecaa36` 完全相同。**与本单根因独立**：`P-37` 的 `elemFrozen` 是过程内令牌传播，被调方里 `in:r` / `in:s` 是两个形参根，按设计互不别名；缺的是调用点“两个视图实参 `Origin` 重叠”的排他规则，而 `D233` Q1=A 明确允许同源多切片并存，调用点该怎么收紧需要用户裁定（候选写在台账卡片）。不计入本单 `soundness_defects`。
>
> **`D368`（🟡 Minor）**：用户类型同时有 `@operator("[]")` 与 `@operator("[]=")` 时，`s[0] += 2` 运行期不回写（`check` 零诊断，`run` 后值不变；直接赋值正常）。基线相同；属 `gen.ts` 复合赋值降级，与 `D338` 后半的静态检查独立。

两条均经 `node tools/ledger_seq.ts alloc D 2 --task T-20261202-builtin-prep-3` 领号，已追加到 [`compiler.md`](../ledger/compiler.md) 总览与详情卡片。

## 6. 结论：退回返工

本单 9 项修复经审阅与 71 格留出探针核对，实现正确、修法均为根本解决；门禁全绿、`impact_scan` 0 预测外、新种子 fuzz 0/0。退回原因只有一条：**`core/03 §3.3` 新增的跨调用传播规则没有常驻用例锁住**（V2 / V2b 撤回后全仓门禁仍绿），按 SOP §4 第 3 条属漏测。

**返工清单（`test_gap`，实施线照做即可）**：

1. 在 `compiler/tests/spec_corpus/E0202/` 补至少 3 条反例并让 `retEf` / `destsEf` 各自被锁住：
   - 单模块包装返回：`fn first(r: []Vec<i64>) -> []i64 { return r[0].as_slice() }`，调用方 `val ev = first(r)` 存活期经同源别名切片 `s[0] = own e` 或 `wipe(mut s)` 报 `E0202`（可参照留出 `H04` / `H05`）；
   - 跨模块包装返回（模块限定或成员导入，多文件包语料），同上报 `E0202`（参照 `H40` / `H41`）；
   - `mut` 去向边：`fn put(r: []Vec<i64>, mut h: H) { h.e = r[0].as_slice() }` 后经别名切片覆写元素报 `E0202`（参照 `H19`）；
2. 补 1 条正例锁住本单顺带纠正的返回合法性：`fn first(r: []Vec<i64>) -> []i64 { return r[0].as_slice() }` 及其调用零诊断并实跑断言值（基线误报 `E0207`，防回退）；
3. 在导出副本重做两刀撤回变异并把变红输出行写进任务日志：撤回 `recordFlowImplEdge` 写 `retEf`、撤回写 `destsEf`，各自必须让上面新增用例变红；
4. 任务日志 FC-4 回填与 `D335` 状态轨迹里“跨函数”覆盖的说法按实补正（台账只追加一条更正子项，不改既有轨迹）；同步 `regression_catalog.md`。

`D367`、`D368` 不在返工范围，留待后续单。返工合格后复核轮再做台账与 `P-37` 提案“已验收”收尾（本轮按退回不追加）。

## 需留意事项（告知）

1. **新登记 `D367`（🔴 Major，基线既有）**：同源读 / `mut` 两个切片实参传入同一调用可致 `[STALE_REF]`；与 `D233` Q1=A 多切片口径冲突，需用户裁定调用点规则后排期。
2. **新登记 `D368`（🟡 Minor，基线既有）**：用户下标算符宿主上的复合赋值 `s[i] op= v` 运行期不回写。
3. **本单新增接受**：`placeRoots` 对切片单点下标改取 `Origin(切片)`，使“从只读切片形参返回元素视图”（`return r[0].as_slice()`）由基线误拒 `E0207` 变为接受；`impact_scan` 全仓无此类存量文件，故不在预测清单，属规范允许的合法写法放宽。
4. **`surface/03` 一句改写**：`SlotBuf` 原写“支持 `for x in buf` 遍历”，与已拍板 `P-23 §2.2`、`core/05 §12.3` 及语料 `E0345-N42/N44` 矛盾，本单改为“不支持（`E0345`）”，与既有裁定对齐，不是新语义，但属本单范围外的规范文字修正，合并时知悉。
5. **`D351` 排期口径**：台账 `D351` 排期栏写“`Builtin-Prep-3`（随 `D341` 同批）”，但本单交接单未点名，实施方未处理、保持开放；需在后续单或波次出口重新排期。
6. **门禁覆盖面**：`SlotBuf.set` 新槽的 `gcElemTypeIdx` 是 GC 描述符多级回退之一，撤回后主路径仍追踪（V7 全绿），属冗余兜底；交接单所写“`set` 经 `withTransientCompositeRoot` 保活”在实现上不需要（旧值返回给调用方而非运行时内析构）。
7. 实施方日志告知项（`.jnsum` 暂不序列化 `ro` / `ef` 标记、`for` 元素借用期间写同源切片的 `i64` 场景新增 `E0202`）已核对属实。

## 流程摩擦

无。
