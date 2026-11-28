# `formal/tla/` —— Jenny 运行时协议 TLA+ / TLC 验证模型

本目录存放 Jenny 高风险运行时状态机与异常回滚协议的 TLA+ 模型、撤回变异清单（[`mutations.json`](./mutations.json)，`v1` Schema）与确定性场景向量导出器。权威治理设计见 [`docs/design/tools/formal_pipeline_integration_design.md`](../../docs/design/tools/formal_pipeline_integration_design.md) §3.2、§4.2（`X6`）、§5。

---

## 1. 运行命令（双后端与统一门禁）

统一通过仓库根的 [`tools/formal_check.ts`](../../tools/formal_check.ts) 驱动（`preflight` 第 9 项自动调用）：

```bash
# 运行 X6：基准模型全状态穷举 + 全部内置撤回变异杀伤 + 导出向量逐字节零漂移校验
node tools/formal_check.ts check --mode tla

# 重新导出全部派生向量（同步更新 formal/vectors/gc_rc_guard_traces.json，禁止手改向量）
node tools/formal_check.ts sync
```

双后端自动探测顺序（与 `tools/formal_check.ts` 一致，显式配置无效或两后端皆缺时失败关闭）：

1. **免 JVM 原生静态 `tlc`**：`TLC_BIN` → `formal/.tools-cache/tlc[.exe]` → `PATH` 中的 `tlc`
   ```bash
   tlc -workers 1 -metadir /tmp/tlc_meta -config formal/tla/GcRcGuard.cfg formal/tla/GcRcGuard.tla
   ```
2. **本地 JVM + `tla2tools.jar`**：`java`（`PATH` 或 `$JAVA_HOME/bin/java`）+ `TLA2TOOLS_JAR` / `formal/.tools-cache/tla2tools.jar`（堆上限取 `JENNY_TLC_XMX`，默认 `1g`）
   ```bash
   java -Xmx1g -XX:+UseParallelGC -cp "$TLA2TOOLS_JAR" tlc2.TLC \
     -workers 1 -metadir /tmp/tlc_meta -config formal/tla/GcRcGuard.cfg formal/tla/GcRcGuard.tla
   ```

> **禁止入库**：`tlc` 二进制、`tla2tools.jar`、`formal/.tools-cache/` 与 TLC 临时 `states/` 目录均已由 [`formal/.gitignore`](../.gitignore) 忽略，绝不提交进 Git。

---

## 2. `GcRcGuard.tla`（服务 `S2.4` / `S2.5`）

### 2.1 模型覆盖范围与小世界边界

对标规范：[`next/03`](../../docs/design/specs/next/03_gc_and_managed_heap.md)（§1、§2、§4、§5、§8.4、§8.6）、[`core/02 §2.3.1 / §3.1 #7`](../../docs/design/specs/core/02_ownership_and_borrowing.md)、[`core/05 §7`](../../docs/design/specs/core/05_storage_classes.md)、[`runtime/04 §2`](../../docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md) 与两批排雷拍板（`W2-2`、`W2-3`、`Q1`–`Q7`）。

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
