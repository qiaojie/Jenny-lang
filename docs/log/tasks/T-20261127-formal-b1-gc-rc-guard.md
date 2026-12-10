# T-20261127-formal-b1-gc-rc-guard：`S2.4`/`S2.5` 形式化先行——`GcRcGuard.tla` 协议模型、5 刀撤回变异与轨迹导出（B1）

- **执行方：** `agy-code`（实施线）；独立验收：`claude-acceptance`（`opus-high`）
- **交接单：** [`docs/handoff/T-20261127-formal-b1-gc-rc-guard.md`](../../handoff/T-20261127-formal-b1-gc-rc-guard.md)（含 2026-11-28 勘误）
- **所属设计：** [`formal_pipeline_integration_design.md`](../../design/tools/formal_pipeline_integration_design.md) §3.2、§4.2（`X6`）、§5（`GcRcGuard.tla`）、§7（Q1/Q3/Q5）
- **服务目标：** [`s2_closure_execution_plan.md`](../../plan/archive/s2_closure_execution_plan.md) §5 `S2.4`（统一 `rc`、`REFCOUNT_OVERFLOW`、C15 弱表）与 `S2.5`（共享路径 `KA`/`KB` 隐式守卫与可空窄化 `M-K3-06`）
- **工作分支：** `orch/T-20261127-formal-b1-gc-rc-guard`（对照基准：`develop` @ `45d8497d`）
- **状态：** 🔎 自检通过，待独立验收（第 0 步设计卡见 §0，实施交付与提交态实测见 §1～§4）

---

## 0. 第 0 步结构设计卡

### 0.1 基准 `HEAD` 与环境/现状实测

- **基准提交：** `HEAD` = `eac9db0c`（分支起点 `origin/develop` / `develop` = `45d8497d`，已含 `S2.4-0`、`A1`、`A2`、`T-20261128-orch-wave1-friction` 与本单 2026-11-28 交接单勘误）。
- **工具链环境实测（2026-11-28）：**
  - `java`：`/usr/bin/java`（`openjdk version "21.0.13.1"`）；
  - `TLA2TOOLS_JAR`：`/home/ubuntu/.local/share/tla/tla2tools.jar`（`TLC Version 2026.11.26.020825`，`java -cp "$TLA2TOOLS_JAR" tlc2.TLC -h` 退出码 `0`）；
  - `TLC_BIN`：未设置（本机无原生 `tlc`，走 JVM 后端）；
  - `node tools/formal_check.ts check --mode tla`：当前 `[SKIP] X6`（`formal/tla/*.tla 不存在：跳过`，退出码 `0`）。
- **仓库触点现状实测（精确 `文件:行号`）：**

| 位置 | 现状 |
| :--- | :--- |
| `formal/tla/` | 尚不存在（本单新建） |
| `formal/.gitignore:1` | 仅含 1 行 `/.lake/`，尚未忽略 `/.tools-cache/`、`**/states/` 及 TLC 运行期副产物 |
| `formal/vectors/` | 仅含 `f1_predicates.json`（137,937 字节），无 `gc_rc_guard_traces.json` |
| `tools/formal_check.ts:201-247` | `detectTlcBackend` 按序探测 `TLC_BIN` → `formal/.tools-cache/tlc[.exe]` → `PATH` `tlc` → `java`（`PATH` / `$JAVA_HOME/bin/java`）+ `TLA2TOOLS_JAR` / `formal/.tools-cache/tla2tools.jar`；显式无效环境变量失败关闭不回退；JVM 堆取 `JENNY_TLC_XMX`（默认 `1g`） |
| `tools/formal_check.ts:571-665` | `parseTlaManifest` 严格校验 `formal/tla/mutations.json` v1：顶层仅允许 `schemaVersion: 1`、`models`、`auxiliary`、`vectorExports`；每个 `*.cfg` 必须在 `models` 或 `auxiliary` 登记；每个模型至少 1 个变异；`id` 全文件唯一；`find` 在目标文件须恰好出现 1 次；`expectInvariant` 须以独立单词出现在对应 `.cfg` |
| `tools/formal_check.ts:768-774` | `unknownVectors` 拦截 `formal/vectors/` 下所有未在 `LEAN_VECTOR_EXPORTS` 或 `mutations.json.vectorExports` 登记的文件 |
| `tools/formal_check.ts:879-980` | `runX6` 在临时副本运行基准模型（要求退出码 `0` 且含 `No error has been found`）、逐一注入变异体（要求输出匹配 `Invariant <名> is violated` 且命中 `expectInvariant`），并以仓库根为 `cwd` 运行 `vectorExports` 逐字节比对 `stdout` 与 `formal/vectors/<vector>` |
| `tools/preflight.ts:430-451` | `FORMAL_TLA_PATHS = ["formal/tla/"]`（排除 `.md`），`formal/vectors/gc_*` 归入 `tlaVec`；触发 `preflight` 第 9 项运行 `formal_check.ts check --mode tla`；`pre-commit` 钩子拒绝单独暂存 `formal/vectors/` 而不同步暂存生成源 |
| `tools/tsconfig.json:9` | `include` 仅覆盖 `tools/`，不覆盖 `formal/tla/export_traces.ts`（实施阶段须另跑独立严格 `tsc --noEmit` 复核） |

- **规范条款对标核查（逐卷核对 `HEAD`）：**
  - [`next/03_gc_and_managed_heap.md`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)：§2.1 对象头标志（`MARKED`/`HAS_WEAK`/`DEAD`/`ACCESSED`）、§2.2 统一 `rc` 不变式与 `W2-2`（v0.2 一律执行 `KA` retain/release 与 `KB` 登记，不做 `E-2`/`E-3` 静态消除）+ 溢出撤回报 `REFCOUNT_OVERFLOW`（`M-V4-01`）、§4.1–§4.3 计数织入点 / `rc == 0` 先失效弱项再迭代级联析构 / 尸体与 `pending_free`、§5.1–§5.3 `gc(weak) T` 内建 `null`（`Q5` 方案 B）+ C15 观测规范化 `upgrade`/`is_alive`/`eq`（`Q4` A2）+ 1:1 弱表项 + `gen` 饱和退役（`M-V4-02`）、§8.4 `UniqueMove` 元素 `for` 遍历 `KB` 读登记（`Q7`）、§8.6 共享路径末个 `gc` 对象 $O$（引理 W）的 `KA`/`KB` 隐式守卫、`KA` 先于 `KB` 获取与回滚、读写互斥及持写守卫自身写入不自冲突、`M-K3-06` 可空窄化（`W2-3`）。
  - [`core/02_ownership_and_borrowing.md`](../../design/archive/v0.2-working-specs/specs/core/02_ownership_and_borrowing.md)：§2.3.1（`Q1`/`Q2`）`*g = rhs` 原位整值覆写保地址/`rc`/弱表项 + `KB` 写检查点、§3.1 第 7 条覆写三步协议（先求值右值 `retain` → 左值 `KB` 写检查点失败则回滚右值临时 → 写入 → 释放旧值）。
  - [`core/05_storage_classes.md`](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md)：§7 托管堆卡片第 4～10、15～17 行与 §12.1 五类写检查点封闭集。
  - [`runtime/04_gc_dual_mode_engine_rt.md`](../../design/specs/runtime/04_gc_dual_mode_engine_rt.md)：§2.1–§2.2（`G-42`/`W2-8` 已修正 `KA` 保活 / `KB` 访问登记口径）。
  - 核查结论：**四份规范与排雷拍板（`W2-1`～`W2-11`、`Q1`～`Q11`）在 `S2.4`/`S2.5` 协议层面无矛盾、无规范空白。**

---

### 0.2 改什么 / 不改什么与平行状态确认

#### 改什么（全部落在 `formal/` 与本任务文档，严格遵守 2026-11-28 交接单勘误）

| # | 文件 | 动作 | 职责说明 |
| :-: | :--- | :-: | :--- |
| 1 | `formal/tla/GcRcGuard.tla` | 新建 | `S2.4`/`S2.5` 协议状态机模型（目标 ~180–240 行）：统一 `rc`、`RC_MAX` 溢出原子回滚、C15 弱侧表与代际退役、多跳共享路径引理 W `KA`/`KB` 守卫栈、可空窄化 `M-K3-06`、`*g = rhs` 原位覆写、全量安全不变量 |
| 2 | `formal/tla/GcRcGuard.cfg` | 新建 | TLC 全状态穷举配置（保持 `CHECK_DEADLOCK TRUE`，配置全部安全不变量与有界常量） |
| 3 | `formal/tla/GcRcGuardTrace.tla` | 新建 | 轨迹诱捕薄壳模块：`EXTENDS GcRcGuard`，直接复用 `GcRcGuard` 的全部原子动作定义（单一真值、零重复状态机逻辑），仅附加 `lastStep` 元数据与 `T01`–`T20` 诱捕谓词 `NotWitness_T01`…`NotWitness_T20` |
| 4 | `formal/tla/GcRcGuardTrace.cfg` | 新建 | 诱捕模块基配置，登记在 `mutations.json` 的 `auxiliary` 节（不作为基准模型运行） |
| 5 | `formal/tla/mutations.json` | 新建 | 严格遵循 `formal/README.md` §4.4 v1 Schema：登记 `GcRcGuard` 基准模型、M1～M5 五处单点文本替换变异、`auxiliary: [GcRcGuardTrace.cfg]` 与 `vectorExports: [gc_rc_guard_traces.json]` |
| 6 | `formal/tla/export_traces.ts` | 新建 | 纯 Node（仅 `node:*`，零第三方依赖，兼容 `strict` + `erasableSyntaxOnly`）确定性轨迹导出脚本：对齐 `formal_check.ts` 双后端探测顺序，在临时目录逐条用 TLC `-workers 1 -noGenerateSpecTE` 提取 `T01`–`T20` 最短反例轨迹，输出无时间戳/耗时/路径的规范 JSON 到 `stdout` |
| 7 | `formal/vectors/gc_rc_guard_traces.json` | 新建（生成物） | 由 `node tools/formal_check.ts sync` 生成，与 `formal/tla/*` 同批暂存提交（绝不手改） |
| 8 | `formal/tla/README.md` | 新建 | 记录双后端运行命令、基准穷举实测统计、M1～M5 变异杀伤表，以及**供 `S2.4`/`S2.5` 第 0 步设计卡逐条核对的“GC 引用计数与 `KA`/`KB` 必做防线清单”** |
| 9 | `formal/.gitignore` | 修改 | 追加 `/.tools-cache/`、`**/states/`、`*_TTrace_*.tla`、`*_TTrace_*.bin`、`*.old`（不触碰仓库根 `.gitignore`） |
| 10 | 本任务日志与交接单末尾汇总 | 修改 | 实施完成后补全实测数据、防线对照与 `## 完成情况汇总` |

#### 不改什么

- 不修改 `compiler/`、`library/`、`docs/design/specs/`、`tools/`（含 `tools/formal_check.ts`、`tools/preflight.ts`、`tools/orchestrator/`）、仓库根 `.gitignore`、以及 `formal/JennyCore/*.lean` / `formal/Main.lean` / `formal/tools/` / `formal/vectors/f1_predicates.json`。
- 不新建冗余的 `formal/tla/check_tla.ts`（按勘误 §1，自检与门禁统一走 `node tools/formal_check.ts check --mode tla`），不写 `.py` 脚本。
- 不提交 `tla2tools.jar`、`tlc` 二进制或任何 TLC 临时 `states/` 目录。
- 不涉及 fuzz 种子分配（本单未改动 `compiler/` 或 `jrt`，交接单未要求跑 fuzz，故不修改 `fuzz_seeds.json`）。

#### 平行状态表核查

- 编译器与 `tools/` 零改动，无任何新增平行状态表。
- `formal/tla/` 内部仅 `GcRcGuard.tla` 持有协议状态与转移定义；`GcRcGuardTrace.tla` 通过 TLA+ `EXTENDS GcRcGuard` 直接复用其全部动作算子，不复制第二套转移逻辑。

---

### 0.3 规范条款 → TLA+ 状态与动作逐条映射表

#### 0.3.1 小世界有界常量与状态空间估算

| 常量 | 设定值 | 覆盖意图与选择依据 |
| :--- | :---: | :--- |
| `ObjIds` | `{1, 2}` | 足以构造 2 跳共享路径 `outer(1) -> O(2)`（引理 W）、级联释放链 `1 -> 2`、强环 `1 <-> 2`、以及 `o1` 死后 `o2` 复用弱表项的真 ABA |
| `Slots` | `{1, 2}` | 栈根强引用槽位（支持双根别名、`MoveOwn` 移交、与 `child` / `guards` 叠加达到 `RC_MAX`） |
| `WeakEntries` | `{1}` | 1 个弱侧表槽位即可完整验证：1:1 同对象复用、死亡 O(1) 失效、`o1 -> o2` 跨对象真 ABA（M5）、以及 `GenMax` 饱和后永久退役（`retired = TRUE`），同时把弱表组合因子压缩约 30× |
| `WeakSlots` | `{1, 2}` | 2 个弱引用局部槽（支持同对象双弱快照、`w1 == w2` C15 判等：`null == stale`、`stale == live`、`live == live`） |
| `GenMax` | `2` | `gen = 1`（首代）→ 销毁递增至 `gen = 2`（复代）→ 再次销毁饱和退役（`retired = TRUE`），覆盖 M-V4-02 全状态转移 |
| `MaxGuards` | `2` | 隐式守卫栈最大深度为 2：覆盖并发双读叠加（`kbReaders = 2`）、嵌套守卫 LIFO 出栈；第 3 次冲突/溢出尝试因回滚不入栈，在 `Len(guards) = 2` 时依然可触发 |
| `RC_MAX` | `4` | 需严格大于 `1(强根) + KB_READ_MAX(2) = 3`，使第 3 次读守卫能先通过 `KA`（`3 -> 4`）再触发 `KB` `BORROW_COUNT_OVERFLOW` 并验证 `KA` 回滚；同时 2 槽 + 2 守卫（或 1 槽 + 1 子边 + 2 守卫）即可触顶 `RC_MAX = 4` 验证 `REFCOUNT_OVERFLOW` |
| `KB_READ_MAX` | `2` | 允许真实读-读共享（`kbReaders = 2`），且第 3 次读借用触顶验证 `BORROW_COUNT_OVERFLOW` + `KA` 回滚 |

- **可达状态空间估算**：`objState`（9 态，受有序分配约束）× `child`（`<= 9`）× `optVal`（`<= 4`）× `slots`（`<= 9`）× 合法互斥 `guards`（`<= 33`）× 单槽弱表与双弱槽（约 `12`）× 异常观测态（`lastFault` 仅在故障边非 `"NONE"`，因子 `< 2`），预计可达 distinct states 落在 **约 5 万 ～ 15 万（目标值，待实测）**，JVM `-Xmx1g -workers 1` 单次穷举预计 **2 ～ 10 秒（目标值，待实测）**，基准 + 5 刀变异（变异反例在深度 3～6 毫秒级终止）整体远低于 `X6` 600 秒上限。

#### 0.3.2 状态变量表（共 11 个变量，无隐藏外部状态）

| 变量 | 值域（`TypeOK`） | 语义说明与规范出处 |
| :--- | :--- | :--- |
| `objState` | `[ObjIds -> {"Free", "Alive", "Dead"}]` | 对象物理生命周期：`Free`（未分配/已从 `pending_free` 排空归还）→ `Alive` → `Dead`（在 `pending_free` 中，不可访问，`next/03 §4.3`） |
| `rc` | `[ObjIds -> Nat]` | 对象头统一强引用计数（**按动作逐步 `+1`/`-1` 维护**，非公式派算；`TypeOK` 用 `Nat` 避免 M4 被 `TypeOK` 截胡，上限由 `Inv_RcBounded` 守卫，`next/03 §2.2`） |
| `child` | `[ObjIds -> ObjIds \cup {0}]` | 每个托管对象的 1 个强 `gc?` 子字段（`0` 为 `null`），表达嵌套共享路径、级联销毁与环 |
| `optVal` | `[ObjIds -> {0, 1}]` | 对象内可空非 `gc` 载荷（`0 = null`，`1 = some`），服务可空窄化 `M-K3-06`（`W2-3`）与 `*g = rhs` 原位整值覆写（`Q2`） |
| `slots` | `[Slots -> ObjIds \cup {0}]` | 栈根强引用槽位（`0` 为空槽） |
| `weakTable` | `[WeakEntries -> [obj : ObjIds \cup {0}, gen : 1..GenMax, retired : BOOLEAN]]` | 按需弱侧表 `JnGcWeakTable`（`next/03 §5.1–§5.3`） |
| `weakSlots` | `[WeakSlots -> [idx : WeakEntries \cup {0}, gen : 0..GenMax, ghostObj : ObjIds \cup {0}, ghostAlive : BOOLEAN]]` | 弱引用局部槽（`idx = 0` 为内建 `null`，`Q5`）；`ghostObj` / `ghostAlive` 为纯预言机幽灵字段，仅随目标创建/死亡更新，供 `Inv_WeakUpgradeSafe` 精确判别跨对象与同 ID 复用后的真 ABA |
| `guards` | `Seq([obj : ObjIds, mode : {"Read", "Write", "Narrow"}, hasKa : BOOLEAN])`（长度 `<= MaxGuards`） | 隐式守卫 LIFO 栈；基准 `W2-2` 下 `hasKa` 恒为 `TRUE`（0 状态膨胀），M1 将其置 `FALSE` 以真实构造 UAF 反例 |
| `kbReaders` | `[ObjIds -> 0..KB_READ_MAX]` | 域级 `KB` 读访问侧表计数（`next/03 §8.6 #5`） |
| `kbWriter` | `[ObjIds -> BOOLEAN]` | 域级 `KB` 写独占标记 |
| `lastFault` | `{"NONE", "REFCOUNT_OVERFLOW", "RUNTIME_BORROW_VIOLATION", "BORROW_COUNT_OVERFLOW"}` | 上一步是否以可恢复故障原子回滚结束（供 `Inv_RollbackClean` 与故障见证诱捕使用） |
| `rwConflict` | `BOOLEAN` | 写检查点违例观测位：基准恒为 `FALSE`（0 状态膨胀）；仅当非 `WriteThroughMutGuard` 的写操作在 `kbReaders[o] > 0 \/ kbWriter[o]` 时提交修改才置 `TRUE`，供 M2 精准触发 `Inv_ReadWriteExclusion` |

#### 0.3.3 原子动作全集 → 规范条款与 `jrt` 原语映射表

| # | TLA+ 动作 | 对应规范条款 | 精确语义与回滚规则 | `jrt` 驱动原语（纯公开接口） |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `Alloc(s, initVal)` | `next/03 §4.1` | 要求 `slots[s] = 0` 且存在 `Free` 对象；取最小 `Free` ID `o` 置 `Alive`、`rc[o]=1`、`child[o]=0`、`optVal[o]=initVal`、`slots[s]=o` | `alloc(slot, initVal)`（`new gc Node`） |
| 2 | `Retain(src, dst)` | `next/03 §2.2 #1/#5`、`§4.1` | 要求 `slots[src] /= 0 /\ slots[dst] = 0`；若 `rc[o] < RC_MAX` 则 `rc[o]+1` 并写入 `slots[dst]=o`；否则原子回滚、`lastFault="REFCOUNT_OVERFLOW"` | `retain(srcSlot, dstSlot)`（`dst = src`） |
| 3 | `MoveOwn(src, dst)` | `next/03 §1.2`、`§4.1` | 要求 `slots[src] /= 0 /\ slots[dst] = 0`；`slots[dst]=o, slots[src]=0`，**`rc` 零变化** | `moveOwn(srcSlot, dstSlot)`（`dst = own src`） |
| 4 | `ReleaseSlot(s)` | `next/03 §4.2–§4.3`、`§5.3` | 要求 `slots[s] = o /= 0`；清槽 `slots[s]=0` 并执行 `CascadeRelease(o)`：`rc[o]-1`，若归零则**立即失效弱表项**（`obj:=0`；`gen < GenMax` 则 `gen+1` 否则 `retired:=TRUE`，且更新弱槽 `ghostAlive:=FALSE`）、置 `Dead`、断 `child[o]` 并迭代级联释放子节点 | `release(slot)`（`drop slot` / 作用域退出） |
| 5 | `OverwriteChild(ownerS, srcS)` | `core/02 §3.1 #7`、`next/03 §8.6 #2` | `owner = slots[ownerS]`、`newC = slots[srcS]`；① 尝试 `retain(newC)`（触顶 `RC_MAX` → 回滚报 `REFCOUNT_OVERFLOW`）；①′ 检查 `KbWriteAllowed(owner)`（冲突 → **回滚第 ① 步 `retain`** 报 `RUNTIME_BORROW_VIOLATION`）；② `child[owner] := newC`；③ 对旧 `oldC` 执行 `CascadeRelease(oldC)` | `overwriteChild(ownerSlot, srcSlot)`（`owner.child = src`） |
| 6 | `OverwriteChildNull(ownerS)` | `core/02 §3.1 #7`、`next/03 §8.6 #2` | `owner = slots[ownerS]`；检查 `KbWriteAllowed(owner)`（冲突 → 报 `RUNTIME_BORROW_VIOLATION`）；置 `child[owner] := 0` 并对旧 `oldC` 执行 `CascadeRelease(oldC)` | `overwriteChildNull(ownerSlot)`（`owner.child = null`） |
| 7 | `WriteInPlace(ownerS, newVal)` | `core/02 §2.3.1`（`Q1`/`Q2`）、`next/03 §8.6 #2` | `owner = slots[ownerS]`；检查 `KbWriteAllowed(owner)`（冲突 → 报 `RUNTIME_BORROW_VIOLATION`）；原位改写 `optVal[owner] := newVal`，**保持地址、`rc` 与弱表项不变** | `writeInPlace(ownerSlot, newVal)`（`*g = rhs` / `g.opt_val = v`） |
| 8 | `WriteThroughMutGuard(gIdx, newVal)` | `next/03 §8.6 #2` | 要求 `gIdx \in 1..Len(guards) /\ guards[gIdx].mode = "Write"`；允许持有独占写守卫的代码修改其所守 `o = guards[gIdx].obj` 的 `optVal[o] := newVal`，不触发冲突 | `writeViaMutGuard(guardIdx, newVal)`（`mut self` 内写） |
| 9 | `WeakCreate(ws, s)` | `next/03 §5.1–§5.3` | `o = slots[s] /= 0`；若 `o` 已有活跃弱表项 `e` 则直接复用（1:1 不变量）；否则分配空闲未退役表项并置 `obj := o`；写 `weakSlots[ws] := {idx: e, gen: entry.gen, ghostObj: o, ghostAlive: TRUE}`，**不动 `rc`** | `weakCreate(wSlot, srcSlot)`（`w = g.weak()`） |
| 10 | `WeakUpgrade(ws, dst)` | `next/03 §5.2`（`Q5`/C15）、`§2.2 #5` | 要求 `slots[dst] = 0`；若 `w` 为 `null` 返回 `null`；若表项失配或 `obj = 0` 则 **C15 写回规范化** `weakSlots[ws] := NULL_WEAK` 并返回 `null`；若存活则尝试 `rc[o]+1`（触顶 `RC_MAX` → 原子回滚报 `REFCOUNT_OVERFLOW`，不写 `dst`），成功则 `slots[dst] := o` | `weakUpgrade(wSlot, dstSlot)`（`dst = w.upgrade()`） |
| 11 | `WeakIsAlive(ws)` | `next/03 §5.2` | 若 `w` 为 `null` 返回 `false`；失配或 `obj = 0` 则 **C15 规范化** `weakSlots[ws] := NULL_WEAK` 并返回 `false`；存活返回 `true`，**不动 `rc`** | `weakIsAlive(wSlot)`（`w.is_alive()`） |
| 12 | `WeakEq(ws1, ws2)` | `next/03 §5.1–§5.2`（`Q4` A2 / C15） | 对两个槽位先执行 C15 观测规范化（失效者写回 `NULL_WEAK`），再比较规范化后的 `(idx, gen)`；`null` 与失效弱引用互判相等 | `weakEq(wSlot1, wSlot2)`（`w1 == w2`） |
| 13 | `EnterGuardFromSlot(s, mode)` | `next/03 §8.6 #1`、`§8.4`、`W2-2`、`W2-3` | 目标 `O = slots[s]`（`mode="Narrow"` 额外要求 `optVal[O] = 1`）。**`KA` 先于 `KB`**：① `KA` 尝试 `rc[O]+1`（触顶 `RC_MAX` → 立即报 `REFCOUNT_OVERFLOW`，不动 `KB`）；② `KB` 检查：`Read`/`Narrow` 遇 `kbWriter[O]` → **回滚 `KA`** 报 `RUNTIME_BORROW_VIOLATION`；遇 `kbReaders[O] = KB_READ_MAX` → **回滚 `KA`** 报 `BORROW_COUNT_OVERFLOW`；`Write` 遇 `kbWriter[O] \/ kbReaders[O] > 0` → **回滚 `KA`** 报 `RUNTIME_BORROW_VIOLATION`；③ 无冲突且 `Len(guards) < MaxGuards` 时提交 `rc`、`KB` 并压栈 | `enterGuard(slot, mode)`（含 `for` 借用与窄化） |
| 14 | `EnterGuardViaChild(ownerS, mode)` | `next/03 §8.6 #1`（引理 W） | 经两跳共享路径 `slots[ownerS] -> child[owner]` 定位**最后一条共享边**进入的对象 `O = child[slots[ownerS]]`（`O /= 0`），仅在 `O` 上执行上述 `KA` + `KB` 获取与回滚（**不在 `owner` 上登记 `KB`**） | `enterGuardViaChild(ownerSlot, mode)`（`owner.child.m()` / `if owner.child.opt_val != null`） |
| 15 | `ExitGuard` | `next/03 §8.6 #1`、`core/02 §4.7` | 弹出栈顶守卫 `g = guards[Len(guards)]`（LIFO），**逆序释放**：先注销 `KB`（`Read`/`Narrow` 减 `kbReaders`、`Write` 清 `kbWriter`），再释放 `KA`（若 `g.hasKa` 则对 `g.obj` 执行 `CascadeRelease(g.obj)`，可能在此处触发被 `KA` 保活至此刻对象的归零销毁） | `exitGuard()`（守卫作用域退出） |
| 16 | `DrainPendingFree` | `next/03 §4.3` | 对 `objState[o] = "Dead"` 的尸体执行物理归还：`objState[o] := "Free"`（允许地址/ID 后续被 `Alloc` 复用；旧弱槽因 `ghostAlive = FALSE` 仍可检验复用 ABA） | `drainPendingFree()`（归还队列排空） |
| 17 | `FallbackCollectCycles`（仅模型闭环） | `next/03 §2.2 #6`、`§6.4` | 仅当不可达强环白集合 `W = {o : Alive /\ 未从 slots/guards 可达}` 非空时可用：批量失效 `W` 弱项、清 `W` 出边、置 `rc=0` 与 `Dead`。保证有限对象池在 `CHECK_DEADLOCK TRUE` 下零伪死锁；**不纳入 `S2.4`/`S2.5` 轨迹向量 `T01`–`T20`** | （留归 `S2.7` / `GcTeardownK7.tla`） |

#### 0.3.4 核心安全不变量清单（非同义反复证明）

1. **`Inv_GuardNeverDangles`**：`\A i \in 1..Len(guards) : objState[guards[i].obj] = "Alive"` 且 `\A o \in ObjIds : (kbReaders[o] > 0 \/ kbWriter[o]) => objState[o] = "Alive"`。（M1 击红靶）
2. **`Inv_ReadWriteExclusion`**：`\A o \in ObjIds : ~(kbWriter[o] /\ kbReaders[o] > 0)`，且 `kbReaders[o]` / `kbWriter[o]` 与 `guards` 栈内对应计数精确一致，且每个 `o` 至多 1 个 `Write` 守卫，且 `~rwConflict`。（M2 击红靶）
3. **`Inv_NarrowedStillSome`**：`\A i \in 1..Len(guards) : guards[i].mode = "Narrow" => (objState[guards[i].obj] = "Alive" /\ optVal[guards[i].obj] = 1)`（验证 `M-K3-06` 可空窄化期间不被别名写空）。
4. **`Inv_RcConservation`**：对所有 `Alive` 对象 `o`，步进维护的 `rc[o]` 恒等于 `#{s : slots[s]=o} + #{p : Alive(p) /\ child[p]=o} + #{i : guards[i].obj=o /\ guards[i].hasKa}` 且 `rc[o] >= 1`；对所有非 `Alive` 对象 `o`，`rc[o] = 0 /\ child[o] = 0` 且无任何活槽或活对象边指向 `o`。（M3 击红靶之一）
5. **`Inv_RcBounded`**：`\A o \in ObjIds : rc[o] <= RC_MAX`。（M4 击红靶）
6. **`Inv_RollbackClean`**：`lastFault /= "NONE" => (Inv_RcConservation /\ Inv_RcBounded /\ Inv_GuardNeverDangles /\ Inv_ReadWriteExclusion)`（故障回滚后零半途脏状态与零幽灵计数；M3 击红靶之一）。
7. **`Inv_WeakUpgradeSafe`**：对每个非空弱槽 `w = weakSlots[ws]`，若 `weakTable[w.idx].obj /= 0 /\ weakTable[w.idx].gen = w.gen`，则必有 `objState[weakTable[w.idx].obj] = "Alive" /\ w.ghostAlive /\ weakTable[w.idx].obj = w.ghostObj`（阻断悬垂升级与跨对象/同 ID 复用真 ABA；M5 击红靶）。
8. **`Inv_WeakTable1to1`**：每个活跃弱表项非退役且指向 `Alive` 对象；每个对象至多占据 1 个活跃弱表项。
9. **`TypeOK`**：全部 11 个变量落在声明值域内（`rc \in [ObjIds -> Nat]`，避免抢先截断 `Inv_RcBounded`）。

---

### 0.4 轨迹选取与 `jrt` 对接契约（落实设计评审 `M6`）

#### 0.4.1 `formal/vectors/gc_rc_guard_traces.json` 确定性 Schema

- **零私有字段耦合原则**：不暴露任何 `jrt` 尚未编写的内部字段名（如 `hdr.flags`、`strong_rc`、`debug_live_list`、`weak_table.free_head`），仅断言四类公开可观测量：
  1. `expectOutcome`：公开结果/故障码（`"OK"` | `"REFCOUNT_OVERFLOW"` | `"RUNTIME_BORROW_VIOLATION"` | `"BORROW_COUNT_OVERFLOW"`）；
  2. `expectReturn`：动作公开返回值（对象逻辑 ID / `null` / `bool`）；
  3. `expectObserve.aliveObjs` / `expectObserve.destroyedObjs`：通过 `jrt` 析构日志/存活探针可公开观测的活对象与已销毁对象集合；
  4. `expectObserve.weakAlive` / `expectObserve.weakIsNull` / `expectObserve.activeGuardCount`：通过 `w.is_alive()`、`w == null`（C15）与词法守卫帧深度公开观测的状态。
- **确定性约束**：禁止输出任何运行时间戳、耗时毫秒数或临时目录路径；`traces` 数组固定按 `T01`～`T20` 升序排列，每条轨迹通过 TLC `-workers 1 -noGenerateSpecTE` 对固定诱捕谓词 `NotWitness_Txx` 求最短反例生成，保证任意机器多次运行 `node formal/tla/export_traces.ts` 输出**逐字节一致**。

```json
{
  "schemaVersion": 1,
  "model": "formal/tla/GcRcGuard.tla",
  "specRefs": [
    "docs/design/specs/next/03_gc_and_managed_heap.md",
    "docs/design/specs/core/02_ownership_and_borrowing.md#2.3.1",
    "docs/design/specs/core/05_storage_classes.md#7",
    "docs/design/specs/runtime/04_gc_dual_mode_engine_rt.md"
  ],
  "smallWorld": {
    "objIds": [1, 2],
    "slots": [1, 2],
    "weakEntries": [1],
    "weakSlots": [1, 2],
    "genMax": 2,
    "maxGuards": 2,
    "rcMax": 4,
    "kbReadMax": 2
  },
  "traces": [
    {
      "id": "T01",
      "category": "rc_lifecycle",
      "targetSlice": "S2.4",
      "witnessPredicate": "Witness_T01_AllocRelease",
      "specClause": "next/03 §4.1–§4.2",
      "description": "分配对象后释放唯一强槽立即归零销毁",
      "steps": [
        {
          "step": 1,
          "action": "Alloc",
          "args": { "slot": 1, "initVal": 1 },
          "expectOutcome": "OK",
          "expectReturn": { "obj": 1 },
          "expectObserve": {
            "aliveObjs": [1],
            "deadObjs": [],
            "weakAlive": { "1": false, "2": false },
            "weakIsNull": { "1": true, "2": true },
            "activeGuardCount": 0
          }
        }
      ]
    }
  ]
}
```

#### 0.4.2 拟提取的 20 条代表见证与边界故障轨迹（`T01`–`T20`）

| ID | 类别 | 目标切片 | 对应条款 | 诱捕目标与核心断言 |
| :-: | :--- | :-: | :--- | :--- |
| `T01` | `rc_lifecycle` | `S2.4` | `next/03 §4.1–§4.2` | `Alloc` → `ReleaseSlot`：`rc` 1→0 立即销毁（`1` 进入 `deadObjs`） |
| `T02` | `rc_lifecycle` | `S2.4` | `next/03 §2.2 #1/#2` | `Alloc` → `Retain` → `ReleaseSlot(1)`（仍存活）→ `ReleaseSlot(2)`（销毁） |
| `T03` | `rc_lifecycle` | `S2.4` | `next/03 §1.2`、`§4.1` | `Alloc` → `MoveOwn(1→2)`（零计数移交，源槽空、对象存活）→ `ReleaseSlot(2)` 销毁 |
| `T04` | `rc_lifecycle` | `S2.4` | `next/03 §4.2` | `o1.child = o2` → 放掉 `o2` 栈槽 → `ReleaseSlot` 放掉 `o1` 触发**级联销毁**（`o1`、`o2` 同步变 `Dead`） |
| `T05` | `rc_overflow` | `S2.4` | `next/03 §2.2 #5` | `o1` 达 `RC_MAX` 后执行 `Retain` → 原子回滚报 `REFCOUNT_OVERFLOW`，目标槽仍空 |
| `T06` | `rc_overflow` | `S2.4` | `next/03 §2.2 #5`、`§5.2` | `o1` 达 `RC_MAX` 后执行 `WeakUpgrade` → 原子回滚报 `REFCOUNT_OVERFLOW`，弱引用保持有效 |
| `T07` | `rc_overflow` | `S2.4` | `core/02 §3.1 #7` | `o2` 达 `RC_MAX` 后执行 `OverwriteChild(o1, o2)` → 第 ① 步 `retain` 溢出报 `REFCOUNT_OVERFLOW`，`o1.child` 未动 |
| `T08` | `weak_c15` | `S2.4` | `next/03 §5.2–§5.3` | 同对象两次 `WeakCreate` 复用同表项（1:1）+ `WeakUpgrade` 成功并返回新强槽 |
| `T09` | `weak_c15` | `S2.4` | `next/03 §4.2`、`§5.2` | `ReleaseSlot` 销毁对象 → O(1) 弱项失效 → `WeakUpgrade` 返回 `null` 并 C15 规范化弱槽 |
| `T10` | `weak_c15` | `S2.4` | `next/03 §5.2` | 存活期 `WeakIsAlive` 为 `true` → 销毁后 `WeakIsAlive` 返回 `false` 并 C15 规范化 |
| `T11` | `weak_c15` | `S2.4` | `next/03 §5.1`（`Q4` A2/`Q5`） | 已失效弱槽与内建 `null` 弱槽执行 `WeakEq` 返回 `true` 且将失效槽规范化为 `null` |
| `T12` | `weak_c15` | `S2.4` | `next/03 §5.3`（`M-V4-02`） | `o1` 建 `w1`(`gen=1`) → `o1` 死(`gen->2`) → `o2` 复用表项(`gen=2`) → `w1.upgrade()` 拒绝对 `o2` 升级并返回 `null`（防 ABA）→ `o2` 死后表项退役 |
| `T13` | `guard_ka` | `S2.5` | `next/03 §8.6 #1`（引理 W） | **抗 M1 核心轨迹**：`o1.child = o2` 放掉 `o2` 槽 → `EnterGuardViaChild(Read)` 在 `o2` 上加 `KA+KB` → 别名 `OverwriteChildNull(o1)` 断边成功而 `o2` 凭 `KA` **保活** → `ExitGuard` 先放 `KB` 再放 `KA` 触发 `o2` 销毁 |
| `T14` | `guard_ka` | `S2.5` | `next/03 §8.6 #1`、`§2.2 #5` | `o1` 达 `RC_MAX` 时 `EnterGuardFromSlot` 第 ① 步 `KA` 溢出 → 报 `REFCOUNT_OVERFLOW`，不登记 `KB`、守卫栈不变 |
| `T15` | `overwrite_inplace` | `S2.4`/`S2.5` | `core/02 §2.3.1`（`Q2`） | 无守卫时 `WriteInPlace`（`*g = rhs`）改写载荷，对象保持存活且既有 `WeakUpgrade` 仍成功 |
| `T16` | `guard_kb` | `S2.5` | `next/03 §8.6 #2` | 双 `KB(Read)` 叠加成功（`kbReaders = 2`）→ 第 3 次读借用触发 `BORROW_COUNT_OVERFLOW` 并回滚 `KA` |
| `T17` | `guard_kb` | `S2.5` | `next/03 §8.6 #1/#2` | **抗 M3 核心轨迹**：活跃 `KB(Read)` 下尝试 `EnterGuard(Write)` → 报 `RUNTIME_BORROW_VIOLATION` 且完整回滚 `KA` → 随后 `ExitGuard` + `ReleaseSlot` 无幽灵计数残留正常销毁 |
| `T18` | `guard_kb` | `S2.5` | `next/03 §8.6 #2`、`core/02 §3.1 #7` | **抗 M2 核心轨迹**：活跃 `KB(Read)` 下别名执行 `OverwriteChild`（带新子对象 `retain`）→ 报 `RUNTIME_BORROW_VIOLATION`、子对象临时 `retain` 同步回滚、被守对象未改写 |
| `T19` | `guard_kb` | `S2.5` | `next/03 §8.6 #2` | 活跃 `KB(Write)` 下 `WriteThroughMutGuard` 允许自身写入 → 别名读守卫 / 写检查点均报 `RUNTIME_BORROW_VIOLATION` → `ExitGuard` 后恢复可写 |
| `T20` | `narrow_w` | `S2.5` | `next/03 §8.6 #1`（`M-K3-06` / `W2-3`） | `o1.child = o2`(`optVal=1`) → `EnterGuardViaChild(Narrow)` 置 `KA+KB(Read)` 于 `o2` → 别名 `WriteInPlace(o2, 0)` 被 `RUNTIME_BORROW_VIOLATION` 拦截（窄化前提不破）→ 别名 `OverwriteChildNull(o1)` 断边后 `o2` 仍凭 `KA` 存活至 `ExitGuard` |

---

### 0.5 五刀内置撤回变异设计（`formal/tla/mutations.json` v1）

严格对齐 `formal/README.md` §4.4 与 `tools/formal_check.ts:571-665, 944-963`：

| ID | 撤回目标 | `GcRcGuard.tla` 单点替换锚点（恰好出现 1 次） | 预期违反不变量（`expectInvariant`） | 反例机理与防误截断论证 |
| :-: | :--- | :--- | :--- | :--- |
| **`M1`** | 撤回 `EnterGuard` 的 `KA` 保活增计 | `USE_KA_RETAIN == TRUE` → `USE_KA_RETAIN == FALSE`（使 `EnterGuard` 不增 `rc` 且置 `hasKa = FALSE`，`ExitGuard` 不减 `rc`） | `"Inv_GuardNeverDangles"` | `Inv_RcConservation` 按 `guards[i].hasKa` 统计实际持有的 `KA` 份额，不在入栈步提前截断；TLC 继续探索至别名 `OverwriteChildNull` 断掉唯一强边导致 `o` 归零变 `Dead` 而守卫仍在栈上，精准报出 `Invariant Inv_GuardNeverDangles is violated`（真 UAF 反例） |
| **`M2`** | 撤回写路径的 `KB` 冲突检查 | `KbWriteAllowed(o) == ~kbWriter[o] /\ kbReaders[o] = 0` → `KbWriteAllowed(o) == TRUE` | `"Inv_ReadWriteExclusion"` | 读守卫（或窄化守卫）存活期间，别名 `WriteInPlace` / `OverwriteChild` 越过检查点提交改写使 `rwConflict' = TRUE`，或 `EnterGuard(Write)` 在 `kbReaders > 0` 时入栈，精准报 `Invariant Inv_ReadWriteExclusion is violated` |
| **`M3`** | 撤回 `KB` 冲突时已增 `KA` 的回滚 | `RollbackKaOnKbFail(rcAfterKa, o) == [rcAfterKa EXCEPT ![o] = @ - 1]` → `RollbackKaOnKbFail(rcAfterKa, o) == rcAfterKa` | `["Inv_RcConservation", "Inv_RollbackClean"]` | `EnterGuard` 先增 `KA` 再遇 `KB` 冲突抛 `RUNTIME_BORROW_VIOLATION`，撤回回滚后守卫未入栈却遗留 `+1` 幽灵 `rc`，立即击红 `Inv_RcConservation` / `Inv_RollbackClean` |
| **`M4`** | 撤回 `Retain` 触顶 `RC_MAX` 的上限检查 | `CanRetain(o) == rc[o] < RC_MAX` → `CanRetain(o) == TRUE` | `["Inv_RcBounded", "Inv_RcConservation"]` | `TypeOK` 对 `rc` 使用 `Nat` 不截胡；`o` 达 `RC_MAX = 4` 后 `Retain` 继续增至 `5`，立即击红 `Inv_RcBounded` |
| **`M5`** | 撤回对象销毁时的弱表代际号递增 | `NextWeakGen(g) == IF g < GenMax THEN [gen \|-> g + 1, retired \|-> FALSE] ELSE [gen \|-> g, retired \|-> TRUE]` → `NextWeakGen(g) == [gen \|-> g, retired \|-> FALSE]` | `"Inv_WeakUpgradeSafe"` | `o1` 销毁置 `obj=0` 但未推进 `gen`；随后 `o2` 创建弱引用复用同一槽位且同 `gen`，旧弱槽 `w1`（`ghostObj=o1, ghostAlive=FALSE`）通过运行期校验命中 `o2`（真实 ABA），立即击红 `Inv_WeakUpgradeSafe` |

---

### 0.6 失败关闭防线清单（FC1–FC10）

按协议状态机、诱捕导出、清单契约与门禁消费全链路清点：

| 编号 | 防线位置 | 失败关闭规则 |
| :-: | :--- | :--- |
| **`FC1`** | `GcRcGuard.tla` / `GcRcGuard.cfg` | 保持 `CHECK_DEADLOCK TRUE`（绝不靠 `CHECK_DEADLOCK FALSE` 或空转 `NoOp` 掩盖真死锁）；`TypeOK` 对 `rc` 用 `Nat` 避免抢先遮蔽 `Inv_RcBounded`，`.cfg` 将 8 条语义不变量排在 `TypeOK` 之前 |
| **`FC2`** | `GcRcGuard.tla` `EnterGuard*` | 严格强制 `KA` 先于 `KB`：`KA` 溢出直接报 `REFCOUNT_OVERFLOW` 且绝不修改 `kbReaders`/`kbWriter`/`guards`；`KB` 冲突或 `BORROW_COUNT_OVERFLOW` 必须经 `RollbackKaOnKbFail` 恢复 `rc` 且不压栈 |
| **`FC3`** | `GcRcGuard.tla` `OverwriteChild` | 覆写三步（`core/02 §3.1 #7`）中，若第 ① 步新值 `retain` 溢出则原子中止；若第 ①′ 步宿主 `KB` 写检查点冲突，必须原子回滚第 ① 步已增的新值 `rc`（零泄漏），旧 `child` 原封不动 |
| **`FC4`** | `GcRcGuard.tla` `CascadeRelease` / `Weak*` | `rc == 0` 时须在释放子边前立即失效该对象弱项（清 `obj`、推进 `gen` 或在 `GenMax` 处永久置 `retired=TRUE`）；`WeakCreate` 绝不复用已退役表项；`WeakUpgrade`/`WeakIsAlive`/`WeakEq` 对任意失效弱槽必须执行 C15 写回规范化为 `NULL_WEAK` |
| **`FC5`** | `GcRcGuard.tla` 全部写检查点 | 覆盖全部 4 处外部写入口（`OverwriteChild`、`OverwriteChildNull`、`WriteInPlace`、`EnterGuard(..., "Write")`）统一走 `KbWriteAllowed(o)`；唯一豁免 `WriteThroughMutGuard` 严格要求 `guards[gIdx].mode = "Write" /\ guards[gIdx].obj = o` |
| **`FC6`** | `GcRcGuardTrace.tla` | 通过 `EXTENDS GcRcGuard` 直接调用主模型原子动作，严禁复制第二份转移实现导致导出轨迹与已证模型漂移 |
| **`FC7`** | `formal/tla/mutations.json` | 顶层严守 `schemaVersion: 1`、`models`、`auxiliary`、`vectorExports` 封闭键集；`GcRcGuardTrace.cfg` 必须登记于 `auxiliary`；5 处 `find` 锚点均经精确出现次数 `=== 1` 校验；所有 `expectInvariant` 与 `GcRcGuard.cfg` 精确同名 |
| **`FC8`** | `formal/tla/export_traces.ts` 后端探测 | 探测顺序与 `tools/formal_check.ts:201-247` 完全对齐（`TLC_BIN` → `formal/.tools-cache/tlc[.exe]` → `PATH` `tlc` → `java` + `TLA2TOOLS_JAR` / `formal/.tools-cache/tla2tools.jar`）；显式 `TLC_BIN` / `TLA2TOOLS_JAR` 无效或两端皆缺时直接 `process.exit(1)`，绝不静默跳过或输出空轨迹 |
| **`FC9`** | `formal/tla/export_traces.ts` 轨迹提取与解析 | `T01`–`T20` 任一条未命中对应 `Invariant NotWitness_Txx is violated`、解析步骤为空、遇到未识别动作名或非法字段时立即失败关闭退出码 `1`；临时目录在 `finally` 中清理；输出严格排除时间戳/耗时/本机路径，确保二次导出 `cmp` 零字节差 |
| **`FC10`** | 仓库卫生与同步门禁 | `gc_rc_guard_traces.json` 只能由 `node tools/formal_check.ts sync` 生成并与 `formal/tla/*` 同批暂存提交；`formal/.gitignore` 覆盖全部 TLC 运行期副产物；提交态 `git status` 零未跟踪垃圾文件 |

---

### 0.7 验证与探针维度（`IMPLEMENTING` 阶段执行计划）

1. **D1（TLC 基准全状态穷举）**：通过 `node tools/formal_check.ts check --mode tla` 及单跑 `GcRcGuard.tla / GcRcGuard.cfg` 核验退出码 `0`、`No error has been found`、0 死锁，如实记录实测 `states generated`、`distinct states`、状态图直径（depth）与耗时。
2. **D2（5/5 撤回变异精准杀伤）**：`X6` 自动执行 M1～M5 全部 5 刀单点变异，核验 5/5 全部精准触发预期不变量违例（0 存活），逐刀记录实测反例步数与耗时。
3. **D3（确定性轨迹导出与纯公开契约核验）**：执行 `node tools/formal_check.ts sync` 生成 `formal/vectors/gc_rc_guard_traces.json`；连续两次运行 `node formal/tla/export_traces.ts` 做 `cmp` 逐字节一致性验证；校验 `T01`–`T20` 20 条轨迹 JSON 合法、零时间戳/路径、零私有 `jrt` 字段名。
4. **D4（提交态导出副本全量门禁）**：
   - `export_traces.ts` 独立 `tsc --noEmit --strict --erasableSyntaxOnly` 零错误；
   - `git archive HEAD` 导出副本上执行 `node tools/formal_check.ts check --mode tla`、`cd compiler && node tools/regress.ts` 与 `--catalog`、四个 `*-check`；
   - 仓库根执行 `node tools/preflight.ts --task T-20261127-formal-b1-gc-rc-guard --base origin/develop`（退出码 `0`，第 9 项 `X6` PASS）。

---

### 0.8 影响面预测（`impact-predict`）

本单不触碰 `compiler/`、`library/` 或 `docs/design/specs/`，全部语料与编译器诊断零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无

---

## 请验收线确认项

以下 3 项均有现行规范、交接单或 `A2` 工具代码明确依据，仅请第 0 步核对线确认工程口径（不构成规范未决）：

1. **模型内 `FallbackCollectCycles` 闭环动作的归属边界**
   - **依据**：交接单 §完成标准 #1 要求基准模型“0 不变量违例、0 意外死锁”（即保持 `CHECK_DEADLOCK TRUE`），且 `next/03 §2.2 #6` / `§6.4` 明文规定不可达强环由后备追踪回收。
   - **拟采口径**：有界小世界（`ObjIds = {1, 2}`）允许形成强环 `1 <-> 2` 以验证强环下 `Inv_RcConservation`，同时在 `GcRcGuard.tla` 中保留极简 `FallbackCollectCycles` 仅用于回收不可达白集合 `W`（防有限对象池被环占满触发伪死锁），且**不纳入 `S2.4`/`S2.5` 轨迹向量 `T01`–`T20`**（留归 `S2.7` / `GcTeardownK7.tla`）。请确认。
2. **变异 M1 借守卫 `hasKa` 标志精准击红 `Inv_GuardNeverDangles`**
   - **依据**：交接单 §2.3 要求 M1 撤回 `KA` 保活增计后经别名覆写断边触发 `Inv_GuardNeverDangles` 违例；`tools/formal_check.ts:954-955` 的 `X6` 仅检查 TLC 停机时输出的首条违例不变量名。
   - **拟采口径**：守卫记录携带 `hasKa` 布尔位（基准模型恒为 `TRUE`，严格对齐 `W2-2`；M1 将 `USE_KA_RETAIN` 置 `FALSE` 模拟错误省略 `KA`），`Inv_RcConservation` 按实际持有 `hasKa` 的守卫计数，避免在入栈步即被 `Inv_RcConservation` 提前截断，从而让 TLC 走到别名覆写断边一步并真实构造出悬垂 UAF 反例精准报 `Invariant Inv_GuardNeverDangles is violated`。请确认。
3. **小世界参数上界与状态空间自适配边界**
   - **依据**：交接单 §2.1 要求小世界覆盖溢出回滚、弱表代际退役与守卫栈；`formal_pipeline_integration_design.md` §3.2 预期单模型状态图在数万至数十万量级。
   - **拟采口径**：采用 `ObjIds={1,2}, Slots={1,2}, WeakEntries={1}, WeakSlots={1,2}, GenMax=2, MaxGuards=2, RC_MAX=4, KB_READ_MAX=2`；若实施阶段实测状态空间或 `export_traces.ts` 耗时显着超预期，在不删减任何协议动作、不变量与 `T01`–`T20` 覆盖前提下做等价状态压缩（如进一步约束 `lastFault` 仅在故障后单步清零）并如实记录实测数字。请确认。

---

---

## 1. 实施与交付（实现提交 `df0ed05b`）

按 §0 设计卡与 [`docs/handoff/T-20261127-formal-b1-gc-rc-guard.md`](../../handoff/T-20261127-formal-b1-gc-rc-guard.md) `## 第 0 步核对补充（claude-acceptance，2026-11-28）` 全部 7 条补充要求完整落地，**无需更新台账**（本单未点名任何台账编号，亦未发现新的规范空白或编译器缺陷；不涉及提案落地）。

### 1.1 交付文件清单

| # | 文件 | 规模（实测） | 内容与核对补充落实 |
| :-: | :--- | :-: | :--- |
| 1 | [`formal/tla/GcRcGuard.tla`](../../../formal/tla/GcRcGuard.tla) | 539 行 | 统一 `rc`、`RC_MAX` 溢出原子回滚、C15 弱侧表与代际退役、引理 W 末个 `gc` 对象 `KA`/`KB` 守卫栈、可空窄化 `M-K3-06`、`*g = rhs` 原位覆写、9 条不变量 + 独立动作性质 `Prop_FaultAtomic`；落实核对补充：`FallbackCollectCycles` 按 `next/03 §6.4` 先失效白集合弱项并清 `ghostAlive`/`ghostObj` 再对外部存活目标精确 `rc--`；`ExitGuard` 仅看 `g.hasKa` 不另读 `USE_KA_RETAIN`；单一真值转移算子 `NextWith(Tag(_))` 供 `Next` 与 `TraceNext` 共用 |
| 2 | [`formal/tla/GcRcGuard.cfg`](../../../formal/tla/GcRcGuard.cfg) | 27 行 | 小世界常量配置 + 按核对补充锁定的不变量排列序（`Inv_GuardNeverDangles`、`Inv_ReadWriteExclusion` 在 `Inv_NarrowedStillSome` / `Inv_RollbackClean` 之前，`TypeOK` 排最后）+ `PROPERTY Prop_FaultAtomic`（保持 `CHECK_DEADLOCK TRUE`） |
| 3 | [`formal/tla/GcRcGuardTrace.tla`](../../../formal/tla/GcRcGuardTrace.tla) | 162 行 | 通过 `EXTENDS GcRcGuard` 直接调用 `NextWith(RecordStep)`（零重复动作列表），按 `TargetTrace`（`T01`–`T20`）驱动阶段诱捕谓词 `NotReachedTarget` 并禁止经由 `FallbackCollectCycles` / `DrainPendingFree` 达成目标 |
| 4 | [`formal/tla/GcRcGuardTrace.cfg`](../../../formal/tla/GcRcGuardTrace.cfg) | 16 行 | 辅助诱捕配置，已在 `mutations.json` 的 `auxiliary` 登记 |
| 5 | [`formal/tla/mutations.json`](../../../formal/tla/mutations.json) | 60 行 | 严格对齐 `formal/README.md` §4.4 `v1` Schema：登记 `GcRcGuard` 基准模型、M1～M5 五处单点替换锚点、`auxiliary`（`GcRcGuardTrace.cfg`）与 `vectorExports`（`gc_rc_guard_traces.json`） |
| 6 | [`formal/tla/export_traces.ts`](../../../formal/tla/export_traces.ts) | 634 行 | 纯 Node（仅 `node:*`、兼容 `strict` + `erasableSyntaxOnly`）：后端探测顺序对齐 `tools/formal_check.ts:201-247`；并发驱动 TLC `-workers 1 -noGenerateSpecTE` 提取 `T01`–`T20`；失败关闭拦截 `FallbackCollectCycles`、`DrainPendingFree`、未识别动作及 `S2.4` 轨迹中混入 `S2.5` 守卫动作；`ClearFault` 折叠为无状态故障恢复续点；纯公开观测字段统一为 `deadObjs` |
| 7 | [`formal/vectors/gc_rc_guard_traces.json`](../../../formal/vectors/gc_rc_guard_traces.json) | 64,921 字节（20 条轨迹） | 由 `node tools/formal_check.ts sync` 生成并与 `formal/tla/*` 同批提交；含 `S2.4` 10 条（零守卫原语）+ `S2.5` 10 条（`T05`–`T07`、`T13`–`T14`、`T16`–`T20`），零时间戳/路径/私有字段名 |
| 8 | [`formal/tla/README.md`](../../../formal/tla/README.md) | 112 行 | 双后端命令、小世界与有意放宽说明、`Prop_FaultAtomic` 独立变红实测、基准穷举与 M1–M5 杀伤表，以及供 `S2.4`/`S2.5` 第 0 步设计卡逐条核对的 `GC-D1`～`GC-D10` 必做防线清单 |
| 9 | [`formal/.gitignore`](../../../formal/.gitignore) | +6 行 | 追加 `/.tools-cache/`、`**/states/`、`**/*_TTrace_*.tla`、`**/*_TTrace_*.bin`、`**/*.old`（未触碰仓库根 `.gitignore`） |

**修法性质汇总**：根本解决 9 项 / 补丁 0 项 / 临时措施 0 项（纯 `formal/` 新增与配置，不触及 `compiler/`，按实施 SOP §4.1 第 4 条不跑 `patch_census.py`）。

---

## 2. 失败关闭防线逐号对照（FC1–FC10）

| 防线 | 实装位置（`文件:行号`） | 核验结论 |
| :-: | :--- | :--- |
| **`FC1`** | `formal/tla/GcRcGuard.cfg:17-27`、`formal/tla/GcRcGuard.tla:520-538` | 默认 `CHECK_DEADLOCK TRUE`；8 条语义不变量排在 `TypeOK` 之前，`TypeOK` 对 `rc` 使用 `Nat`；`PROPERTY Prop_FaultAtomic` 生效 |
| **`FC2`** | `formal/tla/GcRcGuard.tla:336-360`（`EnterGuardOn`）、`:61`（`RollbackKaOnKbFail`） | 严格 `KA` 先于 `KB`：`KA` 溢出直接报 `REFCOUNT_OVERFLOW` 不触碰 `KB`；`KB` 冲突与读满均经 `RollbackKaOnKbFail` 恢复 `rc` 且不压栈 |
| **`FC3`** | `formal/tla/GcRcGuard.tla:202-229`（`OverwriteChild`） | 第 ① 步 `retain(newC)` 溢出报 `REFCOUNT_OVERFLOW` 并 `UNCHANGED protoVars`；第 ①′ 步 `KB` 写冲突报 `RUNTIME_BORROW_VIOLATION` 并 `UNCHANGED protoVars`（回滚第 ① 步临时 `retain`） |
| **`FC4`** | `formal/tla/GcRcGuard.tla:89-115`（`CascadeStep`）、`:67`（`NextWeakGen`）、`:280-334`（`Weak*`） | `rc == 0` 立即失效弱表项并清 `ghostObj`/`ghostAlive` 后再级联断子边；`GenMax` 触顶置 `retired = TRUE` 且 `WeakCreate` 拒绝复用；`WeakUpgrade`/`WeakIsAlive`/`WeakEq` 失效时按 C15 写回 `NULL_WEAK` |
| **`FC5`** | `formal/tla/GcRcGuard.tla:58`（`KbWriteAllowed`）、`:202-278`、`336-359` | 4 处外部写入口统一经 `KbWriteAllowed(o)` 拦截；`WriteThroughMutGuard`（`:268-277`）严格校验 `guards[gIdx].mode = "Write"` |
| **`FC6`** | `formal/tla/GcRcGuard.tla:440-462`（`NextWith`）、`formal/tla/GcRcGuardTrace.tla:153-156`（`TraceNext`） | `GcRcGuardTrace` 直接调用 `NextWith(RecordStep)`，单一真值零重复转移列表 |
| **`FC7`** | `formal/tla/mutations.json:1-60` | 顶层仅 `schemaVersion: 1`、`models`、`auxiliary`、`vectorExports`；5 处 `find` 锚点均出现恰好 1 次；`GcRcGuardTrace.cfg` 已入 `auxiliary`；`X6` 静态校验通过 |
| **`FC8`** | `formal/tla/export_traces.ts:174-209`（`detectTlcBackend`） | 探测顺序与 `tools/formal_check.ts:201-247` 一致；显式 `TLC_BIN` / `TLA2TOOLS_JAR` 无效或双后端皆缺均抛错退出码 `1` |
| **`FC9`** | `formal/tla/export_traces.ts:351-522`（`parseCounterexampleStates` / `buildExportTrace`） | 未命中 `NotReachedTarget`、遇到 `FallbackCollectCycles` / `DrainPendingFree`、未识别动作、`S2.4` 混入守卫动作或空步骤均退出码 `1`；临时目录在 `finally` 清理；两次独立运行 `cmp` 逐字节一致 |
| **`FC10`** | `formal/.gitignore:1-6`、`formal/vectors/gc_rc_guard_traces.json` | 经 `node tools/formal_check.ts sync` 生成并与 `formal/tla/*` 同提交 `df0ed05b`；仓库零遗留 `states/`、`.jar` 或未追踪临时文件 |

---

## 3. 提交态实测与变异杀伤记录（基于 `df0ed05b` 导出副本实测）

全部核心门禁均在 `git archive HEAD` 导出副本上执行（OpenJDK 21.0.13.1 + `tla2tools-v1.8.0.jar`，`-Xmx1g -workers 1`）：

### 3.1 基准穷举与边界可达性

- **TLC 全状态穷举（`GcRcGuard.tla` / `GcRcGuard.cfg`）**：
  - 退出码 `0`，`Model checking completed. No error has been found.`（0 不变量违例、0 动作性质违例、0 死锁）；
  - `states generated = 3,623,061`，`distinct states = 350,652`，`depth = 22`；
  - 导出副本 `X6` 基准耗时 **59.7 秒**（工作区 `X6` 实测 52.0 秒，单跑 TLC 47 秒）。
- **`Prop_FaultAtomic` 独立变红验证**（临时副本篡改 `WriteInPlace` 故障分支使其在报 `RUNTIME_BORROW_VIOLATION` 同时改写 `optVal`）：TLC 在 **3 步** 报 `Action property Prop_FaultAtomic is violated.`（退出码 `13`），证实不依赖其他 9 条状态不变量的独立检出能力。
- **同 ID 复用 ABA 可达性验证**（临时副本令 `ObjIds = {1}` 并注入 M5）：TLC 在 **6 步** 报 `Invariant Inv_WeakUpgradeSafe is violated`（退出码 `12`），证实同 ID 物理复用后 ABA 可达且被 `ghostAlive`/`ghostObj` 守卫精准拦截。

### 3.2 五刀撤回变异实测表（`X6` 5/5 全杀，0 存活）

| 变异 | 实际击中不变量 | 反例步数 | 导出副本 `X6` 耗时 | 结论 |
| :-: | :--- | :-: | :-: | :-: |
| **`M1`** | `Inv_GuardNeverDangles` | 3 步 | 1.3 秒 | ✅ 被杀 |
| **`M2`** | `Inv_ReadWriteExclusion` | 3 步 | 1.4 秒 | ✅ 被杀 |
| **`M3`** | `Inv_RcConservation` | 3 步 | 1.5 秒 | ✅ 被杀 |
| **`M4`** | `Inv_RcBounded` | 5 步 | 2.1 秒 | ✅ 被杀 |
| **`M5`** | `Inv_WeakUpgradeSafe` | 5 步 | 1.9 秒 | ✅ 被杀 |

### 3.3 导出副本与全量门禁结果

| 检查项 | 实测结果 |
| :--- | :--- |
| `formal/tla/export_traces.ts` 严格类型检查（`tsc --noEmit --strict --erasableSyntaxOnly`） | 退出码 `0`，0 错误 |
| `node tools/formal_check.ts sync` + 二次独立 `export_traces.ts` `cmp` | `f1_predicates.json` 无变化；`gc_rc_guard_traces.json`（64,921 字节，20 条轨迹）两次输出逐字节一致；禁止词/路径/时间戳/内部动作审计 0 命中 |
| 导出副本 `node tools/formal_check.ts check --mode tla`（`X6`） | `[PASS] X6`（基准 0 违例 + M1～M5 5/5 被杀 + 向量逐字节一致），退出码 `0` |
| 导出副本 `cd compiler && node tools/regress.ts` | **42 / 42 全绿**（含 E1–E3/E26 四大 `*-check` 零漂移、E16 `run 2534/2534`、E19 `tsc 0`、E23/E24 健全性缺陷 `0/0`、E34 capability `0`、E42 `predicate 120/120, matrix 198/198 (compiler_lags=20, formal_lags=10)`） |
| 导出副本 `cd compiler && node tools/regress.ts --catalog` | 出处 309 个 ID，清单 309 个 ID，一致 |

---

## 4. 没做 / 交接

- **实现提交**：`df0ed05b`（`feat(formal)`，含全部 `formal/` 源码、配置、文档与 `formal/vectors/gc_rc_guard_traces.json`）；本日志与交接单汇总随后以 `docs(tasks)` 提交。
- **达成项**：交接单 §3 全部 2 项交付、2026-11-28 勘误全部 4 条及第 0 步核对补充全部 7 条均已落地并通过导出副本自检。
- **已知未做（按范围明确留归后续单）**：
  - `formal/vectors/gc_rc_guard_traces.json` 的 `jrt` 运行时消费套件留归 `S2.4`（消费 `targetSlice = "S2.4"` 的 10 条）与 `S2.5`（补齐 `targetSlice = "S2.5"` 的 10 条及双撤回变异 `Q9`）；
  - 未修改 `compiler/`、`tools/` 或任何 Lean 源码（与 `A1`/`A2` 保持 100% 物理零重叠）。
- **结论**：🔎 自检通过，待独立验收。

---

## 需留意事项（告知）

- **`formal/tla/export_traces.ts` 的类型检查覆盖面**：`tools/tsconfig.json:9` 的 `include` 仅覆盖 `tools/`，不自动检查 `formal/tla/*.ts`；本单已额外用 `tsc --noEmit --strict --erasableSyntaxOnly` 单独校验零错误，后续修改 `formal/tla/*.ts` 时需留意同步自检。
- **`T05`–`T07` 归属 `S2.5` 切片的工程标注**：在 `ObjIds={1,2}, Slots={1,2}` 的 2 槽小世界里，单对象无守卫可达最大 `rc` 为 `3`（小于 `RC_MAX = 4`），因此 `T05`/`T06`/`T07` 的最短溢出见证自然借用了 `KA` 守卫并将 `targetSlice` 标为 `"S2.5"`；`targetSlice = "S2.4"` 的 10 条轨迹（`T01`–`T04`、`T08`–`T12`、`T15`）严格零守卫动作（`export_traces.ts` 已加失败关闭守卫），供 `S2.4` 直接消费；`S2.4` 实施单另配无守卫直达上限的 `REFCOUNT_OVERFLOW` 单测即可。
- **`runtime/04 §2.2` 第 1 条的纵深防御定位**：`runtime/04 §2.2` 写明 `rc` 归零时若存在活跃 `KB` 则触发 `RUNTIME_BORROW_VIOLATION`；在 `W2-2` 现行协议下（所有 `KB` 守卫均持 `KA` 保活计数），该分支在正确实现中永不可达，属运行时纵深防御。本单通过 M1（撤回 `KA`）验证缺失 `KA` 时确会触发悬垂访问（`Inv_GuardNeverDangles` 违例）。

---

## 流程摩擦

无
