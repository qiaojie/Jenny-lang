# `formal/tla/` —— Jenny 运行时协议 TLA+ / TLC 验证模型

本目录存放 Jenny 高风险运行时状态机与异常回滚协议的 TLA+ 模型、撤回变异清单（[`mutations.json`](./mutations.json)，`v1` Schema）与确定性场景向量导出器。权威治理设计见 [`docs/design/tools/formal_pipeline_integration_design.md`](../../docs/design/tools/formal_pipeline_integration_design.md) §3.2、§4.2（`X6`）、§5。

---

## 1. 运行命令（双后端与统一门禁）

统一通过仓库根的 [`tools/formal_check.ts`](../../tools/formal_check.ts) 驱动（`preflight` 第 9 项自动调用）：

```bash
# 运行 X6：基准模型全状态穷举 + 全部内置撤回变异杀伤 + 导出向量逐字节零漂移校验
node tools/formal_check.ts check --mode tla

# 重新导出全部派生向量（同步更新 formal/vectors/gc_rc_guard_traces.json 与 gc_teardown_k7_vectors.json，禁止手改向量）
node tools/formal_check.ts sync --mode tla
```

双后端自动探测顺序（与 `tools/formal_check.ts` 一致，显式配置无效或两后端皆缺时失败关闭）：

1. **免 JVM 原生静态 `tlc`**：`TLC_BIN` → `formal/.tools-cache/tlc[.exe]` → `PATH` 中的 `tlc`
   ```bash
   tlc -workers 1 -metadir /tmp/tlc_meta -config formal/tla/GcRcGuard.cfg formal/tla/GcRcGuard.tla
   tlc -workers 1 -metadir /tmp/tlc_meta_k7 -config formal/tla/GcTeardownK7.cfg formal/tla/GcTeardownK7.tla
   ```
2. **本地 JVM + `tla2tools.jar`**：`java`（`PATH` 或 `$JAVA_HOME/bin/java`）+ `TLA2TOOLS_JAR` / `formal/.tools-cache/tla2tools.jar`（堆上限取 `JENNY_TLC_XMX`，默认 `1g`）
   ```bash
   java -Xmx1g -XX:+UseParallelGC -cp "$TLA2TOOLS_JAR" tlc2.TLC \
     -workers 1 -metadir /tmp/tlc_meta -config formal/tla/GcRcGuard.cfg formal/tla/GcRcGuard.tla
   java -Xmx1g -XX:+UseParallelGC -cp "$TLA2TOOLS_JAR" tlc2.TLC \
     -workers 1 -metadir /tmp/tlc_meta_k7 -config formal/tla/GcTeardownK7.cfg formal/tla/GcTeardownK7.tla
   ```

> **禁止入库**：`tlc` 二进制、`tla2tools.jar`、`formal/.tools-cache/` 与 TLC 临时 `states/` 目录均已由 [`formal/.gitignore`](../.gitignore) 忽略，绝不提交进 Git。

---

## 2. `GcRcGuard.tla`（服务 `S2.4` / `S2.5`）

### 2.1 模型覆盖范围与小世界边界

对标规范：[`next/03`](../../docs/design/specs/reference/13_gc_and_managed_heap.md)（§1、§2、§4、§5、§8.4、§8.6）、[`core/02 §2.3.1 / §3.1 #7`](../../docs/design/specs/reference/08_ownership_and_borrowing.md)、[`core/05 §7`](../../docs/design/specs/reference/07_storage_classes.md)、[`runtime/04 §2`](../../docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md) 与两批排雷拍板（`W2-2`、`W2-3`、`Q1`–`Q7`）。

| 常量 | 值 | 覆盖意义 |
| :--- | :-: | :--- |
| `ObjIds` | `{1, 2}` | 逻辑分配名（非内存地址）；覆盖 2 跳共享路径 `outer(1) -> O(2)`（引理 W）、级联销毁链、强环 `1 <-> 2` 及跨对象 / 同 ID 复用 ABA |
| `Slots` | `{1, 2}` | 栈根强引用槽位（双别名、`MoveOwn` 零计数移交、覆写与 `KA` 叠加） |
| `WeakEntries` | `{1}` | 按需弱侧表槽（1:1 复用、O(1) 死亡失效、`o1 -> o2` 与同 ID 复用 ABA、`GenMax` 饱和退役） |
| `WeakSlots` | `{1, 2}` | 弱引用局部槽（内建 `null`、C15 规范化 `upgrade`/`is_alive`/`eq`） |
| `GenMax` | `2` | 覆盖 `gen = 1 -> 2 -> retired = TRUE`（`M-V4-02`） |
| `MaxGuards` | `2` | 隐式守卫 LIFO 栈深度（覆盖双读叠加与嵌套出栈；冲突/溢出尝试因回滚不入栈，深度为 2 时仍可触发） |
| `RC_MAX` | `4` | 严格大于 `1(强根) + KB_READ_MAX(2)`，确保 `BORROW_COUNT_OVERFLOW`（`KA` 通过后 `KB` 溢出回滚）与 `REFCOUNT_OVERFLOW` 均真实可达 |
| `KB_READ_MAX` | `2` | 允许真实读-读共享，第 3 次读借用触发 `BORROW_COUNT_OVERFLOW` 并回滚 `KA` |

### 2.2 建模约定与有意放宽说明

1. **`W2-2` 口径与 `hasKa` 单锚点**：基准模型中 `USE_KA_RETAIN == TRUE`，所有入栈守卫的 `hasKa` 恒为 `TRUE`，严格对应 `W2-2`（`v0.2` 一律执行 `KA` `retain` / `release`，不做 `E-2` / `E-3` 静态消除）；`ExitGuard` 仅依据 `g.hasKa` 决定是否释放 `KA`（不另读 `USE_KA_RETAIN`），确保变异 `M1` 是真正的单锚点撤回。
2. **有意放宽（模型严于表面语言）**：模型允许在 `EnterGuardFromSlot` 守卫存活期间对源槽直接执行 `ReleaseSlot(s)`；在 Jenny 表面语言层，词法借用检查器会静态冻结该源槽。该放宽使模型探索的状态空间严格大于合法表面程序，因而证明出的安全不变量更强。
3. **模型内部动作边界**：
   - `FallbackCollectCycles`：仅用于在有界对象池内按 `next/03 §6.4` 次序（先失效白集合 `W` 弱项并清 `ghostAlive`，再对指向 `W` 外存活对象的边精确 `rc--`、将 `W` 置 `Dead`）回收不可达强环，**真实理由是防止有限对象池被不可达环占满而缩小可达覆盖**（并非为了避免死锁——只读观测动作始终可执行）；
   - `DrainPendingFree`（排空待归还队列回收 `Dead -> Free`）与 `FallbackCollectCycles` 均为模型内部动作，**不作为 `jrt` 必须提供的公开原语**（`next/03 §4.3 #3` 明文不承诺物理归还时机，`§5.3` 明文反向定位属实现细节）；`ClearFault` 为模型内部故障捕获复位步；
   - `export_traces.ts` 对 `T01`–`T20` 执行失败关闭校验：若任一见证轨迹出现 `FallbackCollectCycles` 或 `DrainPendingFree`，立即报错退出。
4. **`Inv_RollbackClean` 与 `Prop_FaultAtomic` 的分工**：
   - `Inv_RollbackClean` 是**汇总性不变量**（故障步后断言四大状态不变量继续成立，供 `M3` 备选匹配）；
   - 真正独立检验“任何故障回滚步均保持全部协议状态零半途脏改写”的是 `GcRcGuard.cfg` 中的动作性质 **`Prop_FaultAtomic`**（`[][lastFault' /= "NONE" => UNCHANGED protoVars]_vars`）。
   - **独立变红实测**：在临时副本上人为篡改 `WriteInPlace` 的 `KB` 冲突故障分支，使其在报 `RUNTIME_BORROW_VIOLATION` 的同时改写 `optVal`（此时 9 条状态不变量在普通读守卫下均未立即违例），TLC 在 **3 步** 内精准报出 **`Action property Prop_FaultAtomic is violated.`（退出码 13）**，证实该动作性质具备独立检出能力。

### 2.3 基准穷举实测与 5 刀撤回变异杀伤表

以下全部为 JVM 后端（OpenJDK 21.0.13.1 + `tla2tools-v1.8.0.jar`，`-Xmx1g -workers 1`）提交态实测结果：

- **基准穷举（`GcRcGuard.tla` / `GcRcGuard.cfg`）**：
  - 结论：**0 不变量违例、0 动作性质违例、0 死锁**（`Model checking completed. No error has been found.`，退出码 `0`）
  - 生成状态总数（states generated）：**3,623,061**
  - 可达去重状态数（distinct states）：**350,652**
  - 状态图最大深度（depth）：**22**
  - 实测耗时：**52.0 秒**（`X6` 基准穷举；单次直跑 TLC 47 秒）
  - 边界可达性确认：`RC_MAX` 溢出（`T05`/`T06`/`T07`/`T14`）、`KB_READ_MAX` 读满（`T16`）、`GenMax` 永久退役（`T12`）、同 ID 物理复用后 ABA（单对象 `ObjIds={1}` 下 `M5` 6 步击红 `Inv_WeakUpgradeSafe`）均已实测可达。

| 变异 ID | 撤回防线 | 预期不变量（`mutations.json`） | 实测击中不变量 | 反例步数 | 实测耗时 |
| :---: | :--- | :--- | :--- | :-: | :-: |
| **`M1`** | 撤回 `EnterGuard` 的 `KA` 保活增计（`USE_KA_RETAIN := FALSE`） | `Inv_GuardNeverDangles` | `Inv_GuardNeverDangles` | 3 步 | 1.3 秒 |
| **`M2`** | 撤回写路径 `KB` 冲突检查（`KbWriteAllowed := TRUE`） | `Inv_ReadWriteExclusion` | `Inv_ReadWriteExclusion` | 3 步 | 1.3 秒 |
| **`M3`** | 撤回 `KB` 冲突时的 `KA` 回滚（`RollbackKaOnKbFail` 不减 `rc`） | `Inv_RcConservation` / `Inv_RollbackClean` | `Inv_RcConservation` | 3 步 | 1.4 秒 |
| **`M4`** | 撤回 `Retain`/升级/`KA` 的 `RC_MAX` 上限检查（`CanRetain := TRUE`） | `Inv_RcBounded` / `Inv_RcConservation` | `Inv_RcBounded` | 5 步 | 1.8 秒 |
| **`M5`** | 撤回对象销毁时的弱表代际推进与退役（`NextWeakGen` 不增 `gen`） | `Inv_WeakUpgradeSafe` | `Inv_WeakUpgradeSafe` | 5 步 | 1.8 秒 |

### 2.4 冻结轨迹向量（`formal/vectors/gc_rc_guard_traces.json`）

- 由 [`export_traces.ts`](./export_traces.ts) 驱动 [`GcRcGuardTrace.tla`](./GcRcGuardTrace.tla)（通过 `EXTENDS GcRcGuard` 直接复用 `NextWith(Tag(_))`，零转移漂移）自动导出，共 **20 条代表轨迹**（`T01`–`T20`）：
  - 归属 `S2.4` 共 **10 条**（`T01`–`T04`、`T08`–`T12`、`T15`）：不含任何 `S2.5` 守卫动作，覆盖统一 `rc`、`MoveOwn`、级联销毁、C15 弱表复用/失效/判空/判等/防 ABA/退役及 `*g = rhs` 原位覆写；
  - 归属 `S2.5` 共 **10 条**（`T05`–`T07`、`T13`–`T14`、`T16`–`T20`）：覆盖 `RC_MAX` 溢出回滚（含与 `KA` 叠加边界）、引理 W 跨子边 `KA` 保活抗别名覆写、`KB` 双读叠加与 `BORROW_COUNT_OVERFLOW`、`KB` 读写冲突原子回滚、持写守卫自身写入豁免，以及 `M-K3-06` 经子边可空窄化守卫。
- **公开观测边界**：向量仅断言 `expectOutcome`、`expectReturn`、`aliveObjs`、`deadObjs`、`weakAlive`、`weakIsNull`、`activeGuardCount`，不耦合任何 `jrt` 私有字段名、弱表项下标复用策略或物理归还时机。

---

## 3. 供 `S2.4` / `S2.5` 第 0 步设计卡逐条核对的必做防线清单

以下清单由 `GcRcGuard.tla` 的全部安全不变量、动作性质与 M1–M5 撤回反例直接导出；`S2.4` 与 `S2.5` 实施单第 0 步设计卡须逐条标注其在 `compiler/src/verify/gc/` 与 `compiler/runtime/gc_rt.ts` 中的落地位置：

| 编号 | 归属 | 必做防线要求 | 对应模型验证与规范依据 |
| :-: | :-: | :--- | :--- |
| **`GC-D1`** | `S2.4` | **步进精确 `rc` 与 `own` 零计数移交**：分配初始 `rc = 1`；复制到任一强持有位置 `rc++`；`own` 移交与返回易主净零变化；释放位置 `rc--` | `Inv_RcConservation`、`T01`–`T03`；`next/03 §2.2`、`§4.1` |
| **`GC-D2`** | `S2.4` | **`RC_MAX` 溢出原子回滚（`REFCOUNT_OVERFLOW`）**：`Retain`、`WeakUpgrade`、`OverwriteChild` 第 ① 步与 `KA` 增计在 `rc == RC_MAX` 时必须撤回递增、不产生新持有位置、保持目标槽与旧边零脏状态并抛可恢复故障 `REFCOUNT_OVERFLOW`（永不饱和停止、永不回绕） | `Inv_RcBounded`、`Prop_FaultAtomic`、**M4**、`T05`–`T07`、`T14`；`next/03 §2.2 #5`（`M-V4-01`） |
| **`GC-D3`** | `S2.4` | **`rc == 0` 先失效弱项再迭代级联析构**：计数归零瞬间必须先失效该对象弱侧表项，再入显式析构队列置 `DEAD`、拆强子边级联释放（防深链爆栈）、入 `pending_free`；不可达强环保持 `rc >= 1` 留交后备追踪 | `Inv_RcConservation`、`Inv_WeakUpgradeSafe`、`T04`、`T09`；`next/03 §4.2–§4.3` |
| **`GC-D4`** | `S2.4` | **按需弱侧表 1:1 复用、代际推进、饱和退役与 C15 规范化**：同对象多次 `.weak()` 复用同表项且不动 `rc`；对象销毁时 `obj_ptr = NULL` 并递增 `gen`，触顶上限后永久退役永不复用；`upgrade()` / `is_alive()` / `==` 遇失效弱引用必须按 C15 规范化为内建 `null`（失效弱引用与 `null` 互判相等） | `Inv_WeakUpgradeSafe`、`Inv_WeakTable1to1`、**M5**、`T08`–`T12`；`next/03 §5.1–§5.3`（`Q4` A2 / `Q5` / `M-V4-02`） |
| **`GC-D5`** | `S2.4`/`S2.5` | **`*g = rhs` 原位覆写与三步覆写协议**：`*g = rhs` / 字段覆写保持托管对象地址、`rc` 与弱表项不变；覆写强 `gc` 字段按“① `retain` 新值 → ①′ 左值宿主 `KB` 写检查点（失败则同步回滚第 ① 步临时 `retain`）→ ② 写入 → ③ `release` 旧值”执行，自覆写安全 | `Prop_FaultAtomic`、`Inv_RcConservation`、`T07`、`T15`、`T18`；`core/02 §2.3.1`（`Q2`）、`§3.1 #7` |
| **`GC-D6`** | `S2.5` | **引理 W 末个 `gc` 对象定位与 `v0.2` 全量 `KA` 保活（`W2-2`）**：经单跳或多跳共享路径（`owner.child.m()`、字段/下标借用、模式借用、`UniqueMove` `for` 遍历、可空窄化）发起借用时，在路径上**最后一条共享边**进入的对象 $O$ 上一律获取 `KA` 保活（`v0.2` 不做 `E-2`/`E-3` 静态消除），确保别名覆写上游中间边时 $O$ 存活至守卫退出 | `Inv_GuardNeverDangles`、**M1**、`T13`、`T20`；`next/03 §8.6 #1`、`§2.2 #3`（`W2-2`） |
| **`GC-D7`** | `S2.5` | **`KA` 先于 `KB` 获取、失败全量回滚与逆序 LIFO 释放**：守卫入口先做 `KA`（溢出报 `REFCOUNT_OVERFLOW` 且不动 `KB`），再做 `KB` 冲突与读计数上限检查（失败报 `RUNTIME_BORROW_VIOLATION` / `BORROW_COUNT_OVERFLOW` 并**立即回滚已增 `KA` 计数**）；守卫在所有退出边按 LIFO 逆序释放（先注销 `KB`，再释放 `KA` 并允许触发归零销毁） | `Inv_RcConservation`、`Prop_FaultAtomic`、**M3**、`T13`、`T14`、`T16`、`T17`；`next/03 §8.6 #1`、`core/02 §4.7` |
| **`GC-D8`** | `S2.5` | **全写路径 `KB` 写检查点封闭集与持写守卫自身豁免**：全部经 `gc` 路径的外部写入（字段覆写、`*g = rhs`、置 `null`、`take()`、进入 `mut` 借用）在破坏对象内容前一律查 `KB`（读-写与写-写冲突报 `RUNTIME_BORROW_VIOLATION`，`E-1` 永不消除）；仅持有当前独占写守卫的代码经自身借用写入不自冲突 | `Inv_ReadWriteExclusion`、**M2**、`T18`、`T19`；`next/03 §8.6 #2`、`core/05 §7 #7` / `§12.1` |
| **`GC-D9`** | `S2.5` | **经 `gc` 路径可空窄化守卫（`M-K3-06` / `W2-3`）**：`if g.opt != null` / `guard g.opt != null else` 等跨 `gc` 窄化分支必须在末个 `gc` 对象 $O$ 上登记 `KA + KB(Read)`，阻断分支内别名写空与上游断边销毁，退出分支按 LIFO 释放 | `Inv_NarrowedStillSome`、`Inv_GuardNeverDangles`、`T20`；`next/03 §8.6 #1`、`core/05 §7 #7`（`W2-3`） |
| **`GC-D10`** | `S2.5` | **`S2.5` 双独立撤回变异门禁（`Q9`）**：`S2.5` 验收须分别做 `KA` 撤回（复现 `T13` 悬垂 UAF）与 `KB` 撤回（复现 `T18`/`T20` 漏报 `RUNTIME_BORROW_VIOLATION`）两条独立变异，并在 `compiler/tests/runtime/`（`E18`）中接入 `formal/vectors/gc_rc_guard_traces.json` 回放断言 | 对应本模型 **M1** / **M2** 与 20 条冻结轨迹；`2026-11-26_wave2_gc_readiness.md` §9.2 `Q9` |

---

## 4. `GcTeardownK7.tla`（服务 `S2.7` 域结束第 2～7 步协议）

### 4.1 模型覆盖范围与小世界边界

对标现行规范：[`next/03`](../../docs/design/specs/reference/13_gc_and_managed_heap.md)（§6.2–§6.4、§11、§12、§13.4–§13.5）、[`next/05 §2.2.1`](../../docs/design/specs/reference/12_handle_and_runtime_borrow.md)、[`next/02 §11.3`](../../docs/design/specs/candidate/01_concurrency_and_fiber.md)、[`core/04 §7.5–§7.6`](../../docs/design/specs/reference/04_errors_and_effects.md)、[`runtime/04 §3–§4`](../../docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md) 与 [35 号 `A13-R` 表](../../docs/design/specs/tests/35_k0_axiom_examples.md)（`M5` 8 条：`R2, R3, R5, R6, R7, R9, R10, R11`）。

| 维度 / 常量 | 值 | 覆盖意义 |
| :--- | :--- | :--- |
| `Policies` | `{"cyclic", "rc_only_debug", "rc_only_release"}` | 全覆盖 `next/03 §13.1` 三档运行期行为 |
| `Topologies` | `{"standard", "deferred_guard", "retained_cross_live"}` | ① `standard`（**合法正常域结束初态**）：`h1/h2/h3` 均 `Live`、`borrow=0`，覆盖 2.1→2.2（`g1<->g2`）→2.3（`t2->t1`）→3→4→5（`g3<->g4`）→6→7 及 `h1` 钩子内取/还 `h3` 临时 guard；<br>② `deferred_guard`（**防御/缺陷注入初态**）：`h2` 初始 `Deferred` 且 `borrow=1`、`h2ReachesArena=FALSE`，覆盖 `Destroying` 期 guard 归还不触发析构、工作集纳入 `Deferred` 不重复 `gen++`，以及“保留句柄表头但释放 arena 表”；<br>③ `retained_cross_live`（**防御/缺陷注入初态**）：`h2` 初始 `Deferred`、`borrow=1`、`h2ReachesArena=TRUE` 且存在跨活边 `g3 -> g1`，覆盖第 5 步拆边指向存活对象精确 `rc--` 一次（`A13-R9`）及同时保留表头与 arena 表（`A13-R11`） |
| `Handles` | `{1, 2, 3}` | 按序号升序处理；`h1`/`h2` 各 2 字段、`h3` 1 字段；`h2` 持有强 `gc` 边 `h2 -> g1` |
| `TlsIds` | `{1, 2}` | 初始化逆序 `2 -> 1` 先封闭再析构；`t2` 持强 `gc` 根边 `t2 -> g3` |
| `GcObjs` | `{1, 2, 3, 4}` | `g1 <-> g2`（2.2 步清扫环）与 `g3 <-> g4`（第 5 步清扫环；`retained_cross_live` 下附加 `g3 -> g1`）；`g1`/`g3` 各 2 个原生 teardown 字段 |
| `MaxFaultBudget` | `2`（`0 / 1 / 2`） | `0` = 无故障基线；`1` = 首次可恢复故障续做完成；`2` = 二次故障立即升格 `FAULT_DURING_TEARDOWN` |

### 4.2 建模口径与边界说明

1. **清扫置 `DEAD` 时机与两遍顺序**：模型严格依现行主规范 [`next/03 §6.4`](../../docs/design/specs/reference/13_gc_and_managed_heap.md) + `K7 §5.1–§5.2` 实现——先对白集合 `W` 批量失效弱项、再逐对象逐边拆边、最后逐对象逐字段原生 teardown 并在对象提交入 `pending_free` 时置 `DEAD`（两遍处理）。`S2.7` 实现若参考 `runtime/04 §3.2` 在第 1 阶段提前置对象头 `JN_GC_FLAG_DEAD` 作逻辑死亡位，须与“已完成原生 teardown 提交（入 `pending_free`）”独立区分，避免二次故障致命终止时误判；且 `S2.7` 回放需支持两遍拆边→teardown 顺序。
2. **`gcAlive` 与 `gcDead` 向量断言边界**：导出向量中的 `gcAlive` 明确定义为“尚未逐对象提交（等于 `gcObjs − gcCommitted`，即尚未完成原生 teardown 并入 `pending_free`）”，**不对应对象头 `DEAD` 位**（清扫中途与 `Fatal` 终态切勿将 `gcAlive` 读作 `¬DEAD`）；导出向量在清扫中途与 `Fatal` 终态仅以 `gcCommitted` / `gcTeardownCounts` 断言逐对象提交进度，仅在两种读法完全一致的非 `Fatal` 清扫结束检查点（`sweepCleanDeadObjs`）与 `Done` 终态断言 `gcDead`。
3. **`GC_CYCLE_LEAK_DETECTED` 抽象条数**：`next/03 §13.4` 未限定按域报一次还是按 SCC 各报一次；模型内部采用“每类至多记录 1 次”抽象，`S2.7` 回放 `K7-V15` 时应断言 `GC_CYCLE_LEAK_DETECTED` **至少出现 1 次且早于第 5 步拆边**，不得把条数写死为 1。
4. **`claimedFullCleanup` 公开语义**：为 `true` 当且仅当非 `Fatal` 抵达 `Done`、无防御保留表项且无残余未析构强环（`Fatal`、存在 `Retained` 项或 `rc_only` Release 留存 A10 强环时均为 `false`）。
5. **不建模范围**：不建模第 1 步纤程终止 / `FiberLocal` 与 `M6` 条目（`A13-R1`/`R4`/`R8`/`R12`/`R13`；模型第 2.3 步与 `R4`/`R8` 零矛盾）；不建模 `--strict-gc-cycles` 升格；不建模第 2.2 / 5 步钩子访问 `@tls` 得 `DOMAIN_SEALED_ACCESS`（`next/03 §12 #5` C-23 已接受边界）。

### 4.3 基准穷举实测与 9 刀撤回变异杀伤表

以下全部为 JVM 后端（OpenJDK 21.0.13.1 + `tla2tools-v1.8.0.jar`，`-Xmx1g -workers 1`）实测结果：

- **基准穷举（`GcTeardownK7.tla` / `GcTeardownK7.cfg`，含 12 条语义不变量 + `TypeOK` + 活性 `Prop_EventuallyTerminates`）**：
  - 结论：**0 不变量违例、0 活性违例、0 死锁**（`Model checking completed. No error has been found.`，退出码 `0`）
  - 生成状态总数（states generated）：**36,012**
  - 可达去重状态数（distinct states）：**21,450**
  - 状态图最大深度（depth）：**57**
  - 实测耗时：**7.70 秒**（带 `PROPERTY Prop_EventuallyTerminates`；对照不带 `PROPERTY` 实测 **4.64 秒**，增量仅 3.06 秒故保留活性验证）

| 变异 ID | 撤回防线 | 预期不变量（`mutations.json`） | 实测击中不变量 | 反例步数（状态数） | 实测耗时 |
| :---: | :--- | :--- | :--- | :-: | :-: |
| **`K7-M1`** | 撤回首次故障续点保存，重置游标回起点（`RESUME_FROM_CURSOR := FALSE`） | `Inv_NoRedo` / `Inv_NoDoubleDestroy` | `Inv_NoRedo` | 4 步（5 态） | 1.3 秒 |
| **`K7-M2`** | 撤回 `Destroying` 期 guard 归还不触发析构（`GUARD_RELEASE_NO_DESTROY := FALSE`） | `Inv_NoDoubleDestroy` | `Inv_NoDoubleDestroy` | 5 步（6 态） | 1.6 秒 |
| **`K7-M3`** | 撤回二次故障升格 `FAULT_DURING_TEARDOWN`（`ESCALATE_SECOND_FAULT := FALSE`） | `Inv_SecondFaultFatal` | `Inv_SecondFaultFatal` | 4 步（5 态） | 1.4 秒 |
| **`K7-M4`** | 撤回工作集纳入 `Deferred` 表项（`INCLUDE_DEFERRED_IN_WORKSET := FALSE`） | `Inv_NoSkip` | `Inv_NoSkip` | 9 步（10 态） | 2.0 秒 |
| **`K7-M5`** | 撤回 `rc_only` 跳过第 2.2 步封闭前追踪（`RC_ONLY_SKIP_S2_2 := FALSE`） | `Inv_RcOnlyDispatch` | `Inv_RcOnlyDispatch` | 10 步（11 态） | 2.4 秒 |
| **`K7-M6`** | 撤回 `rc_only` Debug 第 5 步报 `GC_CYCLE_LEAK_DETECTED`（`REPORT_RC_ONLY_CYCLE_LEAK := FALSE`） | `Inv_RcOnlyDispatch` | `Inv_RcOnlyDispatch` | 29 步（30 态） | 6.1 秒 |
| **`K7-M7`** | 撤回拆边指向存活对象后的清槽（`CLEAR_DETACHED_EDGE := FALSE`） | `Inv_NoDoubleRelease` | `Inv_NoDoubleRelease` | 19 步（20 态） | 4.7 秒 |
| **`K7-M8`** | 撤回拆边对 `W` 内目标只清槽不动 `rc`（`DETACH_ONLY_DEC_LIVE := FALSE`） | `Inv_WhiteRcUntouched` | `Inv_WhiteRcUntouched` | 15 步（16 态） | 3.5 秒 |
| **`K7-M9`** | 撤回 `Drained` 态句柄查询必返 `HandleError.Invalid`（`DRAINED_PROBE_RESULT := "OK"`） | `Inv_DrainedSafe` | `Inv_DrainedSafe` | 10 步（11 态） | 2.4 秒 |

> **其余 5 条不变量非空转验证（隔离临时副本一次性本地变异，不入库）：** `Inv_SweepClean`（11 步）、`Inv_RetainedTable`（16 步）、`Inv_WorkSetMonotone`（2 步）、`Inv_NoUserCodeInSteps3467`（12 步）、`Inv_DrainedSafe` UAF 路径（`CHECK_DRAINED_BEFORE_ACCESS := FALSE`，6 步）全部精准变红，详见任务日志。

### 4.4 冻结向量（`formal/vectors/gc_teardown_k7_vectors.json`）与哨兵步映射

- 由 [`export_teardown_vectors.ts`](./export_teardown_vectors.ts) 驱动 [`GcTeardownK7Trace.tla`](./GcTeardownK7Trace.tla)（`EXTENDS GcTeardownK7` 复用 `NextWith(RecordStep)`，零状态机复制）确定性导出，共 **16 条互异代表轨迹（`K7-V01`～`K7-V16`，683,477 字节）**，100% 覆盖 `M5` 全部 8 条 `A13-R`（`R2, R3, R5, R6, R7, R9, R10, R11`）+ 合法无故障基线 + `rc_only` Debug / Release + 防御保留（含/不含 arena 关联）+ 拆边中途故障续做 + 合法临时 guard 归还。
- 导出向量仅含公开可观测量（含存活对象规范计数 `gcLiveRc` 与 `liveEdgeReleaseCounts`，并在顶层 `diagnosticSemantics` 与 `sentinelStepSemantics` 显式声明口径），零 `jrt` 私有字段名、零时间戳或绝对路径。
- **哨兵步与 `jrt` 驱动原语显式映射**（禁止驱动器二次推断，与向量顶层 `sentinelStepSemantics` 一致）：

| 向量动作与参数 | 语义含义 | 对应 `jrt` 驱动原语 |
| :--- | :--- | :--- |
| `Sweep_DetachEdge { obj: 0, edgeIdx: 0, injectFault: false }` | 结束本轮拆边遍（`Detach -> Teardown` 切换哨兵） | `domain.sweepFinishDetachPass()` |
| `Sweep_DetachEdge { obj: o (o > 0), edgeIdx: 0, injectFault: false }` | 跳过非白集合对象（`o ∉ W`，无拆边动作） | `domain.sweepSkipNonWhiteDetach(o)` |
| `Sweep_DetachEdge { obj: o (o > 0), edgeIdx: k (1..2), injectFault }` | 处理白对象 `o` 的第 `k` 条强出边槽位（空槽无边推进，非空槽按存活/白目标拆边） | `domain.sweepDetachEdge(o, k, { injectFault })` |
| `Sweep_TeardownField { obj: 0, field: 0, injectFault: false }` | 结束本轮原生 teardown 遍（`Teardown -> Reset` 切换哨兵） | `domain.sweepFinishTeardownPass()` |
| `Sweep_TeardownField { obj: o (o > 0), field: 0, injectFault: false }` | 跳过非白集合对象（`o ∉ W`，无 teardown 动作） | `domain.sweepSkipNonWhiteTeardown(o)` |
| `Sweep_TeardownField { obj: o (o > 0), field: f (1..2), injectFault }` | 执行白对象 `o` 的第 `f` 个非 `gc` 原生 teardown 字段（末字段提交入 `pending_free`） | `domain.sweepTeardownField(o, f, { injectFault })` |

---

## 5. 供 `S2.7` 第 0 步设计卡逐条核对的“域结束协议必做防线清单”

以下清单由 `GcTeardownK7.tla` 全部 11 条安全不变量、活性与 7 刀撤回变异导出；`S2.7` 实施单第 0 步设计卡须逐条标注其在 `compiler/runtime/` 中的落地位置：

| 编号 | 对应 `A13-R` | 必做防线要求 | 对应模型不变量、变异与向量 |
| :-: | :-: | :--- | :--- |
| **`K7-D1`** | `A13-R2` | **三层续点（阶段 → 工作项 → 字段展开）**：第 2.1 步句柄表逐表项逐字段展开时遇首次可恢复故障，必须保存游标、完成当前对象剩余字段并继续其余表项，已完成项不重做、未完成项不跳过 | `Inv_NoRedo`、`Inv_NoSkip`、**`K7-M1`**、`K7-V02` |
| **`K7-D2`** | `A13-R3` | **第 2.2 步封闭前后备追踪续做与复位**：`cyclic` 模式下封闭前追踪回收句柄表销毁后失根的环；遇首次可恢复故障按 `K7 §5` 完成本轮追踪，退出前必复位全部存活对象 `MARKED == 0` 与域 `in_finalizer == false` | `Inv_NoRedo`、`Inv_NoSkip`、`Inv_SweepClean`、`K7-V03` |
| **`K7-D3`** | `A13-R5` | **第 5 步最终清扫逐边/逐对象续做**：拆边与原生 teardown 中遇首次可恢复故障按 `K7 §5` 续做，已提交对象置 `DEAD` 入 `pending_free`，未完成对象不跳过 | `Inv_NoRedo`、`Inv_NoSkip`、`Inv_SweepClean`、`K7-V04`、`K7-V11` |
| **`K7-D4`** | `A13-R6` | **二次故障必升格致命 `FAULT_DURING_TEARDOWN`**：拆除中再次发生可恢复故障立即升格致命终止，记录诊断，已完成项绝不重做，绝不宣称完成全量语义清理或全量归还内存 | `Inv_SecondFaultFatal`、**`K7-M3`**、`K7-V05`、`K7-V06` |
| **`K7-D5`** | `A13-R7` | **第 2.1 步句柄表工作集单调、含 `Deferred`、`guard` 归还不析构、级联静默忽略**：进入 `Destroying` 时工作集包含 `Live` 与 `Deferred`（`Deferred` 不重复 `gen++`）且单调收缩；`Destroying` 期 guard 归还只减计数不触发析构；钩子内级联主柄析构对未处理项立即析构移出、对已处理项静默忽略，每项至多析构一次 | `Inv_NoDoubleDestroy`、`Inv_WorkSetMonotone`、**`K7-M2`**、**`K7-M4`**、`K7-V07`、`K7-V08`、`K7-V09`、`K7-V14` |
| **`K7-D6`** | `A13-R7` / `R8` | **表头保留至第 7 步与 `Drained` 安全返回**：第 2.1 步完成后表进入 `Drained` 但表头保留至第 7 步；此后任何句柄查询须先检表级状态，一律安全返回 `HandleError.Invalid`，绝不访问已释放存储 | `Inv_DrainedSafe`、**`K7-M9`**、`K7-V09`、`K7-V12` |
| **`K7-D7`** | `A13-R9` | **拆边先失效弱项、存活出边精确 `rc--` 一次且清槽、`W` 内只清槽不动 `rc`、半拆边不可观察**：冻结白集合 `W` 后必先失效 `W` 全部弱项再拆边；指向存活（已标记）对象 `rc--` 恰好一次并立即清槽（故障续做绝不重复 `release`）；指向 `W` 内对象只清槽不动 `rc`（且未提交对象 `rc > 0`）；拆边中途与原生 teardown 期间白对象不可观察 | `Inv_NoDoubleRelease`、`Inv_WhiteRcUntouched`、**`K7-M7`**、**`K7-M8`**、`K7-V10`、`K7-V11` |
| **`K7-D8`** | `A13-R10` | **第 5 步清扫结束全量复位**：正常/单故障离开第 5 步时，全部存活对象 `MARKED == 0`、域 `in_finalizer == false`、白集合 `W` 全部 `DEAD` | `Inv_SweepClean`、`K7-V10`、`K7-V12` |
| **`K7-D9`** | `A13-R11` | **第 6/7 步排空与防御保留元数据分流**：无保留项时第 7 步释放句柄表头与 arena 表；防御分支遇借用计数非零表项时跳过定局、记 `HANDLE_DESTROY_WITH_LIVE_GUARD`、第 3 步保留其复合根、第 7 步保留句柄表头（被保留对象可达 `BumpArena` 时一并保留 arena 表，不可达时释放 arena 表） | `Inv_RetainedTable`、`K7-V01`、`K7-V12`、`K7-V13` |
| **`K7-D10`** | `next/03 §12` | **第 3、4、6、7 步绝不运行用户代码**：撤销根、封闭域入口、排空 `pending_free`、释放元数据为纯运行时步骤，绝不调用用户析构钩子 | `Inv_NoUserCodeInSteps3467`、`K7-V01`–`K7-V16` |
| **`K7-D11`** | `next/03 §13.4–§13.5` | **`rc_only` Debug / Release 严格分流**：`rc_only`（Debug 与 Release 均）跳过第 2.2 步封闭前追踪；第 5 步 Debug 对非空残余强环必先报 `GC_CYCLE_LEAK_DETECTED`（至少 1 次且早于拆边）再执行拆边与原生 teardown；Release 第 5 步为空操作（零诊断、零拆边、零 `gc` teardown，A10 受控例外） | `Inv_RcOnlyDispatch`、**`K7-M5`**、**`K7-M6`**、`K7-V15`、`K7-V16` |
