# T-20261127-formal-b1-gc-rc-guard 独立验收报告（B1：`GcRcGuard.tla` 协议穷举、撤回变异与轨迹导出）

- **验收线：** claude-acceptance，2026-11-28
- **验收对象：** `79181ad4`（实现提交 `df0ed05b`，日志提交 `fe835165`；merge-base `45d8497d`，改动 14 个文件，其中 `formal/` 8 个、任务日志 / 交接单 / 编排器状态 6 个）
- **结论：** **已验收**（附告知项，见末节）

## 1. 门禁事实（主控实测，直接采用）

| 项目 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 42/42 通过（E1–E3、E26 四个 `*-check` 零漂移；E42 `predicate 120/120, matrix 198/198`） |
| `regress --catalog` | 一致 |
| `patch_census` | 未跑（改动没有碰 `compiler/`） |
| `impact_scan` | 可比文件 6118 个，预测外变化 0 处（预测为空清单） |
| 新种子 `fuzz` | 未跑（改动没有碰 `compiler/src`、`compiler/runtime`、`library`） |
| `formal_check --mode tla`（X6） | 复用 PREFLIGHT 同提交 `411777f8` 的结果：✅（基准 0 违例，M1–M5 5/5 被杀，向量逐字节一致） |

## 2. 实施方数字复核（铁律 7）

在 `/tmp` 下复制 `GcRcGuard.{tla,cfg}`，用 JVM 后端（`tla2tools.jar`，`-workers 1 -Xmx2g`）独立重跑：

| 实施方报数 | 验收线实测 | 结论 |
| :--- | :--- | :-: |
| 基准：生成 3,623,061 / 去重 350,652 / 深度 22，0 违例 | 生成 3,623,061 / 去重 350,652 / 深度 22，`No error has been found`，退出码 0，耗时 46 s | ✅ 一致 |
| `Prop_FaultAtomic` 独立变红：篡改 `WriteInPlace` 的 KB 冲突分支，让它同时改写 `optVal`，3 步变红，退出码 13 | 同样篡改：`Action property Prop_FaultAtomic is violated`，退出码 13，反例含初始共 4 个状态（3 步） | ✅ 一致 |
| M1–M5 击中的不变量与步数 | 采用 X6 事实（未重跑）；`mutations.json` 中 5 个锚点和 `expectInvariant` 都已逐条对照模型源码 | ✅ |

耗时说明：README §2.3 写的“52.0 秒 / M3 1.4 秒 / M4 1.8 秒”是在工作区跑的；日志 §3 写的“59.7 秒 / 1.5 秒 / 2.1 秒”是在导出副本上跑的。两边口径不同，但状态数一致，所以不影响结论（见告知 5）。

## 3. 规范对标核对（逐条比对现行规范）

| 模型要素 | 规范条款 | 核对 |
| :--- | :--- | :-: |
| `Retain` / `WeakUpgrade` / `OverwriteChild` 第 ① 步 / KA：在 `rc == RC_MAX` 时撤回递增，报 `REFCOUNT_OVERFLOW`，协议变量全部 `UNCHANGED` | next/03 §2.2 第 5 条；core/01 §3.2；core/04 §7（`REFCOUNT_OVERFLOW` 可恢复级，已登记） | ✅ |
| `EnterGuardOn`：先 KA 后 KB；KA 溢出时尚未获取任何见证；KB 冲突或读满时回滚 KA；先判冲突、再判读满 | next/03 §8.6 第 1 条“获取次序”、第 2 条；W2 独立推演“先判冲突、再判上限”；`BORROW_COUNT_OVERFLOW` 已登记 | ✅ |
| `OverwriteChild`：先 retain 右值，再查左值宿主的 KB 写检查点，然后写入，最后 release 旧值 | next/03 §2.2 第 1 条；§8.6 第 1 条末项（写侧守卫在右值求值之后获取）；core/02 §3.1 第 7 条 | ✅（T07 同时满足溢出和 KB 冲突两个条件，按次序先报溢出） |
| `CascadeStep`：归零时先让弱项失效、清 ghost，再置 Dead 并级联断边 | next/03 §4.2（`jn_gc_weak_table_invalidate` 在入队前）、§4.3 | ✅ |
| 弱侧表：1:1 复用、不动 `rc`、校验 `gen`、`obj != NULL`、C15 规范化写回、代际饱和后退役 | next/03 §5.1–§5.3（`Q4` A2、`Q5`、`M-V4-02`） | ✅（退役时机见告知 4） |
| `FallbackCollectCycles`：先让 W 的弱项失效，W 外存活目标 `rc--` 恰好一次，再置 Dead | next/03 §6.4 第 2–6 条 | ✅（“W 外目标”分支在本小世界里不可达，第 0 步已允许按通用写法实现） |
| `WriteThroughMutGuard`：持写守卫的代码经自身借用写入，不算冲突 | next/03 §8.6 第 2 条末句 | ✅ |
| 窄化守卫：Narrow 登记 KA + KB(Read) | next/03 §8.6 第 1 条（M-K3-06）、core/05 §7、W2-3 | ✅ |
| `hasKa` 基准恒为 TRUE；`ExitGuard` 只看 `g.hasKa` | W2-2；第 0 步确认项 2 | ✅ |

没有发现模型自造的规则；规范之间也没有发现需要用户裁定的矛盾。

## 4. 撤回变异（本单 X6 自带 M1–M5 之外，验收线另做 10 刀，全部在 `/tmp` 副本上进行，每刀只改一处）

| 编号 | 撤回内容 | 实测 | 击中 | 反例状态数 |
| :-: | :--- | :-: | :--- | :-: |
| A1 | Narrow 守卫不登记 KB 读计数 | 退出码 12 | `Inv_ReadWriteExclusion` | 3 |
| A2 | `CascadeStep` 不让弱表项失效 | 退出码 12 | `Inv_WeakUpgradeSafe` | 4 |
| A3 | `ExitGuard` 不释放 KB | 退出码 12 | `Inv_ReadWriteExclusion` | 4 |
| A4 | `OverwriteChild` 不 release 旧子对象 | 退出码 12 | `Inv_RcConservation` | 4 |
| A5 | `WeakEntryValid` 不比对 `gen` | 退出码 12 | `Inv_WeakUpgradeSafe` | 6 |
| A6 | 只撤 `WriteInPlace` 的 KB 写检查（其他写入口不动） | 退出码 12 | `Inv_ReadWriteExclusion` | 4 |
| A7 | `Retain` 溢出分支照样写目标槽（非原子回滚） | 退出码 12 | `Inv_RcConservation` | 6 |
| A8 | `WeakCreate` 允许复用已退役表项 | 退出码 12 | `Inv_WeakUpgradeSafe` | 11 |
| A9 | `ExitGuard` 不释放 KA | 退出码 12 | `Inv_RcConservation` | 4 |
| A10 | 只撤 `OverwriteChildNull` 的 KB 写检查 | 退出码 12 | `Inv_ReadWriteExclusion` | 4 |
| B1 | `WriteInPlace` 的冲突分支同时改写 `optVal`（复现 README 的 `Prop_FaultAtomic` 实测） | 退出码 13 | `Prop_FaultAtomic` | 4 |

10/10 被杀（加上 B1 共 11 刀，0 存活）。A8 需要“两轮死亡后退役，再经 `DrainPendingFree` 复用”这条较深的路径，第 11 层才被抓到，说明 `GenMax` 退役防线确实处在可达状态空间内。

## 5. 留出探针（纯工具单，按 §3 映射为环境与边界盲测）

本单没有改编译器、检查器或语言规则，五维语言探针不适用。改为以下盲测：

| 编号 | 场景 | 期望 | 实测 |
| :-: | :--- | :--- | :-: |
| H01 | `TLC_BIN=/nonexistent/tlc node formal/tla/export_traces.ts`（真实 CLI 入口） | 显式配置无效时不回退，退出码 1，stdout 不输出半截 JSON | ✅ 退出码 1，报“显式配置无效时不回退” |
| H02 | `TLA2TOOLS_JAR=/nonexistent.jar`（真实 CLI 入口） | 同上 | ✅ 退出码 1 |
| H03 | 向量公开观测边界：逐条审阅 20 条轨迹的 `expectObserve` / `expectReturn` | 不断言弱表下标复用、对象 ID 复用、归还时机；不出现 `DrainPendingFree` / `FallbackCollectCycles` | ✅ 只用 `aliveObjs` / `deadObjs` / `weakAlive` / `weakIsNull`（按 C15 观测等价计算） / `activeGuardCount`；T12 的 ABA 断言只看 `upgrade` 返回 `null`，不依赖表项是否复用 |
| H04 | `targetSlice = "S2.4"` 的 10 条轨迹不含守卫原语 | 0 条含守卫原语 | ✅（导出器也有失败关闭校验） |
| H05 | `GcRcGuardTrace.tla` 是否另写了一份动作列表 | 只复用 `NextWith(RecordStep)` | ✅ |
| H06 | 仓库卫生 | 没有入库 `states/`、`.jar` 或二进制 | ✅ `formal/.gitignore` 已覆盖；`git ls-files formal/tla` 只有 7 个源文件 |

## 6. 修法性质独立判定

| 项 | 判定 | 依据 |
| :--- | :-: | :--- |
| `GcRcGuard.tla` / `.cfg` 协议模型、9 条不变量与 `Prop_FaultAtomic` | 根本 | 新建模型，规则唯一定义在 `NextWith` 里；Trace 模型复用它，没有平行表 |
| `GcRcGuardTrace.tla` / `.cfg`、`export_traces.ts`、向量 | 根本 | 向量由脚本确定性导出，X6 逐字节校验 |
| `mutations.json`、`formal/.gitignore`、README | 根本 | 声明式配置与文档 |

结论：根本 9 / 补丁 0 / 临时措施 0，与实施方自报一致；`patch_census` 不适用。

## 7. 台账与提案

交接单没有点名台账条目，也没有要落地的提案，所以本单不追加台账、不改提案状态。验收中没有发现新的缺陷，不需要领号登记。

## 需留意事项（告知）

1. **T05–T07 的切片归属变了：** 第 0 步设计卡 §0.4.2 原先把 T05–T07 归给 S2.4，实施后改标为 S2.5。原因已实测：2 槽小世界里，不借助守卫时单对象最多只能到 `rc = 3`，达不到 `RC_MAX = 4`，所以最短溢出见证都用到了 KA。因此 S2.4 消费的 10 条向量里没有一条是无守卫的 `REFCOUNT_OVERFLOW`。S2.4 实施单需要另写无守卫直达上限的单测（实施日志告知项已写明）。
2. **KA 与 KB 的先后次序没有不变量锁住：** 把 `EnterGuardOn` 里“KA 溢出检查”和“KB 冲突检查”对调，只会改变报出的故障码，不违反任何安全不变量；20 条轨迹里也没有一条同时满足 KA 溢出和 KB 冲突两个条件。T07 锁住的是 `OverwriteChild` 的“右值 retain 先于 KB 写检查”。所以 next/03 §8.6 的 KA→KB 次序要靠 S2.5 自己补定向用例。
3. **轨迹导出的常量是写死的：** `export_traces.ts` 自己生成诱捕 cfg，`smallWorld` 也写死在脚本里，并不读入库的 `GcRcGuardTrace.cfg`（该文件只在 `auxiliary` 里登记）。另外 `WeakCreate` 的对称约简里写死了 `ws = 2`。以后改 `GcRcGuard.cfg` 的小世界参数时，这三处要一起改，否则基准常量和向量常量会不一致（这不影响 X6 当前的逐字节校验）。
4. **代际退役时机的建模口径：** 模型里 `gen` 先推进到 `GenMax`，这个表项还能再用一次；等下一次死亡、`gen` 无法再递增时才退役。这和 next/03 §5.3“`gen` 到上限后不再进 freelist、永不复用”在安全上等价（陈旧弱引用不会解析到新对象，A8 已验证），实现时按“`gen == u32::MAX` 时退役、不再递增”落地即可。
5. **README 的耗时数字口径：** README §2.3 写着“提交态实测”，但给的是工作区耗时（52.0 s 等）；导出副本的耗时（59.7 s 等）写在任务日志里。状态数、深度和反例步数三处一致，验收线也复跑核对过。

## 流程摩擦

无
