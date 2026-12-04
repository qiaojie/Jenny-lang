# T-20261130-formal-b2-gc-cycle-audit：`S2.6` 形式化先行——`GcCycleAudit.lean` 异构图步进守恒、跨堆环审计判据与“先析构后摘根”定理（B2）

- **执行方：** `agy-code`（实施线）；独立验收：`claude-acceptance`（`opus-high`）
- **交接单：** [`docs/handoff/T-20261130-formal-b2-gc-cycle-audit.md`](../../handoff/T-20261130-formal-b2-gc-cycle-audit.md)
- **所属设计：** [`formal_pipeline_integration_design.md`](../../design/tools/formal_pipeline_integration_design.md) §5 `GcCycleAudit.lean` 行、§6 阶段 B 切片 `B2`、§7 Q3、附录 A `M7`
- **服务目标：** 在 `S2.6` 结构设计卡（[`T-20261129-s2-6-lower-design.md`](../../handoff/T-20261129-s2-6-lower-design.md) C.4）评审前落地 `GcCycleAudit.lean` 机器检查定理与派生向量 `formal/vectors/gc_cycle_audit_cases.json`，为 `S2.6` 四项独立审计（漏根、悬根、漏追踪、漏拆边）提供已证数学规约与可执行测试向量
- **工作分支：** `orch/T-20261130-formal-b2-gc-cycle-audit`（对照基准：`develop` @ `2ac1bf21`）
- **状态：** 🔎 自检通过，待独立验收（`IMPLEMENTING` 完成）

---

## 0. 第 0 步结构设计卡

### 0.1 基准 `HEAD`、工具链环境与全仓触点扫描

- **基准提交：** `HEAD` = `0f49f3b1`（`merge-base(origin/develop, HEAD)` = `2ac1bf21`）。
- **工具链环境实测（2026-11-30，于 `formal/` 目录内执行，遵循 `formal/lean-toolchain` 的 `leanprover/lean4:v4.35.0`）：**
  - `lake`：`/home/ubuntu/.elan/bin/lake`（`Lake version 5.0.0-src+eb6cafb (Lean version 4.35.0)`）；
  - `lean`：`Lean (version 4.35.0, x86_64-unknown-linux-gnu, commit eb6cafb7290e8bd5f2937522d8d804f58f02bafc, Release)`；
  - `node`：`v26.12.1`；
  - 既有 `formal/tools/audit_axioms.lean` 登记公开定理数：**191 条**（`grep -c "^#print axioms" formal/tools/audit_axioms.lean` 实测）。
- **全仓触点扫描口径（供验收线同口径复核）：**
  - 检索目录：`tools/`、`formal/`、`compiler/tools/`、`docs/design/tools/`；
  - 检索关键词 / 正则：
    1. `LEAN_VECTOR_EXPORTS|classifyFormalPaths|FORMAL_VECTOR_PATHS|formalModeFor|formalPreCommitPlan|gc_cycle_audit`
    2. `f1_predicates|gc_rc_guard_traces|--dump-f1-vectors|FORMAL_VECTOR_PATHS`
    3. `lib/git_exec|lib/ledger_rules`（复核 `tools/lib/` 叶子模块惯例与 V1.1 8g 顶层 `await` 守卫）
- **触点现状断言（精确 `文件:行号`）：**

| 位置 | 现状与本单影响 |
| :--- | :--- |
| [`formal/JennyCore.lean:1-7`](../../../formal/JennyCore.lean#L1-L7) | 仅导入 7 个模块（`Types` / `Runtime` / `Static` / `Soundness` / `Examples` / `Predicates` / `HandleBorrow`）；本单新增 `import JennyCore.GcCycleAudit`，否则 `X4` 模块覆盖检查失败 |
| [`formal/Main.lean:156-176`](../../../formal/Main.lean#L156-L176) | `runDefaultSuite` 运行 F0/F1/F2 探针并输出 `PROBES PASSED`；`main` 仅认 `[]` 与 `["--dump-f1-vectors"]`。本单接入 `gcCycleProbes` 与 `--dump-gc-cycle-cases`，并同步更新未知参数报错提示 |
| [`formal/tools/audit_axioms.lean:14-217`](../../../formal/tools/audit_axioms.lean#L14-L217) | 登记 191 条公开定理。本单须将 `JennyCore.GcCycleAudit` 下全部非 `private` `theorem` 一一登记（由 `env_audit.lean` 与 `X4` 自动核验） |
| [`formal/vectors/`](../../../formal/vectors/) | 现有 `f1_predicates.json`（137,937 字节）与 `gc_rc_guard_traces.json`（64,921 字节）。本单由 `formal_check.ts sync --mode lean` 生成 `gc_cycle_audit_cases.json` |
| [`tools/formal_check.ts:61-63`](../../../tools/formal_check.ts#L61-L63) | `LEAN_VECTOR_EXPORTS` 仅登记 `f1_predicates.json` 一项；且位于第 6 行声明为纯叶子模块、第 1208 行含顶层 `await`（`if (import.meta.main) process.exitCode = await main(...)`） |
| [`tools/preflight.ts:54`](../../../tools/preflight.ts#L54)、[`424-460`](../../../tools/preflight.ts#L424-L460) | 仅 `import type { FormalCheckReport } from "./formal_check.ts"`（运行期不导入 `formal_check.ts`）；第 457 行按 `f.slice(f.lastIndexOf("/") + 1).startsWith("gc_")` 将所有 `gc_` 前缀向量归入 `tlaVec`，会导致只改 `gc_cycle_audit_cases.json` 时错跑 `--mode tla` 而跳过 `X5` |
| [`tools/tests/formal_check_test.ts:156-157`](../../../tools/tests/formal_check_test.ts#L156-L157)、[`549-581`](../../../tools/tests/formal_check_test.ts#L549-L581)、[`638-673`](../../../tools/tests/formal_check_test.ts#L638-L673) | 第 157 行断言 `LEAN_VECTOR_EXPORTS.length === 1`；第 549–581 行的假 `lake` 夹具（`setFake` / `leanRoot`）与第 638–673 行的 `sync` 用例仅模拟 `--dump-f1-vectors` 与 `f1_predicates.json`，须同步覆盖 `--dump-gc-cycle-cases` 与 `gc_cycle_audit_cases.json` |
| [`tools/tests/preflight_hooks_tickets_test.ts:878-904`](../../../tools/tests/preflight_hooks_tickets_test.ts#L878-L904)、[`909`](../../../tools/tests/preflight_hooks_tickets_test.ts#L909)、[`953-965`](../../../tools/tests/preflight_hooks_tickets_test.ts#L953-L965)、[`1005-1015`](../../../tools/tests/preflight_hooks_tickets_test.ts#L1005-L1015) | 第 909 行将临时仓库里的 `tools/formal_check.ts` 替换为不含 `LEAN_VECTOR_EXPORTS` 导出的 `FORMAL_STUB`（这正是 `preflight.ts` 不得运行期 import `formal_check.ts` 的硬约束）；第 878–965 行须增补 `gc_cycle_audit_cases.json` 归 `leanVec` / `--mode lean` 的单测与 `pre-commit` 用例 |
| [`tools/tests/orchestrator_v1_1_test.ts:861-876`](../../../tools/tests/orchestrator_v1_1_test.ts#L861-L876) | V1.1 8g 守卫：带顶层 `await` 的 `tools/` 模块其导入闭包不得成环；抽共享常量到零依赖叶子模块 `tools/lib/formal_vectors.ts` 天然满足 8g |
| [`compiler/tools/formal_diff.ts:45`](../../../compiler/tools/formal_diff.ts#L45) | 固定只读取 `f1_predicates.json`，`E42` 不受 `gc_cycle_audit_cases.json` 影响 |
| `compiler/`、`library/`、`benchmarks/`、`docs/design/specs/`、`docs/ledger/` | 本单零触碰 |

- **规范条款一致性核查（`next/03`、`next/05`、`runtime/04`、`core/00 A16`）：**
  - [`next/03`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) §2.2（强引用持有位置与统一 `rc` 语义、`W2-2` v0.2 一律执行 `KA`）、§3.1 第 1/4/5/6/7 条（死槽置 `NULL`、安全点活跃集、逐变量先析构再摘根且两步间无安全点）、§3.2 第 1 类（同步栈复合局部 + 栈闭包环境）与第 5 类（整张句柄表含 `Live`/`Deferred` 为域级复合根，`handle(own)` 不属 `MayContainStrongGc`）、§3.4（根种子化）、§4.2–§4.3（归零迭代析构与 `DEAD` 位）、§6.2–§6.4（白集合 `W`、拆边对存活目标恰好 `rc--` 一次且不归零、原生 teardown）、§7 规则 1–5/7（`heap B` 经 `MarkStack` 穿透、擦除载体描述符）、§11 第 1/2/4/5/6 条（`MayContainStrongGc` 单一谓词、`E0213` 钩子禁令、非 `gc` 字段包装钩子、`in_finalizer` 期间分配不触发收集）、§13.3 第 1 条（`gc ↔ handle(own)` 跨界强环在域存续期由句柄表根保活）；
  - [`next/05`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md) §2.2（`Free → Live → Deferred → Free` 及 `Deferred` 保留对象与载荷直至最后 guard 归还）、§2.2.1（跨界强环域结束兜底）；
  - [`runtime/04`](../../design/specs/runtime/04_gc_dual_mode_engine_rt.md) §3（`cyclic` 模式根枚举与两遍清扫）；
  - [`core/00`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) A16（强共享边守恒，后备追踪对 `W` 内部拆边只清槽不维护计数）。
  - **核查结论：** 四份规范在持有位置清单、句柄表 `Live`/`Deferred` 入根、跨堆环判定与“先析构再摘根”次序上完全一致，**零矛盾、零规范空白**。

---

### 0.2 改什么 / 不改什么与平行状态表核查

#### 改什么

| # | 文件 | 动作 | 职责说明 |
| :-: | :--- | :-: | :--- |
| 1 | `formal/JennyCore/GcCycleAudit.lean` | 新建 | 异构多域图状态与原子步进语义、三条核心定理及其独立推论与反例定理、可执行探针 `gcCycleProbes` / `gcCycleProbes_ok`、确定性 JSON 导出函数 `dumpGcCycleAuditCasesJson`（目标约 350–500 行，待实测） |
| 2 | `formal/JennyCore.lean` | 修改 | 追加 `import JennyCore.GcCycleAudit` |
| 3 | `formal/Main.lean` | 修改 | 接入 `gcCycleProbes` 到默认探针套件（`PROBES PASSED` 行补计数）；增加 `--dump-gc-cycle-cases` 分支并更新用法错误提示 |
| 4 | `formal/tools/audit_axioms.lean` | 修改 | 追加 `GcCycleAudit.lean` 全部公开定理的 `#print axioms` 登记 |
| 5 | `formal/vectors/gc_cycle_audit_cases.json` | 新建（生成物） | 由 `node tools/formal_check.ts sync --mode lean` 自动生成，与 Lean 源同批暂存提交（绝不手改） |
| 6 | `tools/lib/formal_vectors.ts` | 新建 | 零依赖纯常量叶子模块（不含顶层 `await`），作为 `LEAN_VECTOR_EXPORTS` 单一真值源，登记 `f1_predicates.json` 与 `gc_cycle_audit_cases.json` |
| 7 | `tools/formal_check.ts` | 修改 | 从 `./lib/formal_vectors.ts` 导入并原样再导出 `LEAN_VECTOR_EXPORTS`（保持对外 API 与既有单测导入不变） |
| 8 | `tools/preflight.ts` | 修改 | 从 `./lib/formal_vectors.ts` 导入 `LEAN_VECTOR_EXPORTS`；重写 `classifyFormalPaths` 的向量分组逻辑——按 `LEAN_VECTOR_EXPORTS` 登记表判定 Lean 向量，其余归 TLA；更新注释说明 |
| 9 | `tools/tests/formal_check_test.ts` | 修改 | 更新 `[T-F0]` 的 `LEAN_VECTOR_EXPORTS` 长度与条目断言；在 `[T-F5]` 假 `lake` 夹具与 `sync` 用例中补齐 `--dump-gc-cycle-cases` 与 `gc_cycle_audit_cases.json` 校验 |
| 10 | `tools/tests/preflight_hooks_tickets_test.ts` | 修改 | 在 `case12` 补齐 `gc_cycle_audit_cases.json` 归 `leanVec` / `--mode lean`、`gc_rc_guard_traces.json` 仍归 `tlaVec` / `--mode tla`、`formal/vectors/sub/f1_predicates.json` 不被误认、以及 `pre-commit` 对 `gc_cycle_audit_cases.json` 单改拒绝 / 同源放行的用例 |
| 11 | `formal/README.md` | 修改 | 更新 §1 模块表、§2 验证命令、§3/§4 新向量与新定理说明，记录非同义反复自证与临时变异结果 |
| 12 | `tools/README.md`（可选，见确认项 3） | 修改（待确认） | 同步第 106 行（`X5` 导出说明）、第 141 行（向量归组说明）、第 266 行（`tools/lib/` 叶子模块表） |
| 13 | 本任务日志与交接单末尾汇总 | 修改 | 实施完成后回填实测数据、防线对照、临时变异记录、定理对照表与 `## 完成情况汇总` |

#### 不改什么

- 不改 `compiler/`（含 `compiler/src/`、`compiler/runtime/`、`compiler/tools/`、`compiler/tests/runtime/`）。消费 `gc_cycle_audit_cases.json` 的 `jrt` 测试归 `S2.6` 实施单。
- 不改现行规范（`docs/design/specs/`）、四大真值源生成物、`library/`、`benchmarks/`、`docs/ledger/compiler.md`、`docs/ledger/formal.md`。
- 不改 `formal/tla/`、`formal/JennyCore/` 下任何既有 Lean 模块（`Types` / `Runtime` / `Static` / `Soundness` / `Examples` / `Predicates` / `HandleBorrow`）。
- 不建模 `S2.7` 域结束第 2–7 步协议（`B3` `GcTeardownK7.tla` 范围），不重做 `B1` 的 `KA`/`KB`、溢出回滚与弱表。
- 不改 `tools/orchestrator/`、不涉及 fuzz 种子分配（不改 `fuzz_seeds.json`）。

#### 平行状态表核查

- **编译器与 `tools/` 无新增平行状态表**：`LEAN_VECTOR_EXPORTS` 集中于 `tools/lib/formal_vectors.ts` 唯一定义处，`formal_check.ts` 与 `preflight.ts` 同源消费，不出现第二份手抄向量名单。
- **Lean 模型内部无平行判定**：`GcCycleAudit.lean` 中的可执行追踪器 `computeMarkSet`、平衡方程 `checkAuditEquation` 与证明所用的规约定义同源（并证明 `computeMarkSet_sound_and_complete`），`--dump-gc-cycle-cases` 直接调用同一批函数计算并序列化 JSON，零二次翻译逻辑。

---

### 0.3 规范条款 → Lean 定义逐条映射表

#### 0.3.1 三类图节点

| 规范概念与条款 | Lean 类型与字段 | 语义要点 |
| :--- | :--- | :--- |
| **托管对象 `gc T`**（`next/03` §2.1、`§2.2`、`§4.3`） | `structure GcObj`：<br>`dead : Bool`（`JN_GC_FLAG_DEAD` 位）<br>`rcField : Nat`（独立可变强计数状态字段，**绝不按入度定义**）<br>`gcEdges : List GcId`（对象内全部直接与内联复合/容器/擦除强 `gc` 边，允许重边） | 索引 `GcId := Nat`（对应 `gcObjs : List GcObj` 的下标）。`dead = false` 为存活对象（`LiveGc`）；`dead = true` 为已析构尸体，退出标记与计数且满足 `gcEdges = []` |
| **独占原生盒 `heap B`**（`next/03` §2.2、`§7` 规则 2、`core/00` A1） | `structure UniqueBox`：<br>`alive : Bool`<br>`owner : BoxOwner`（`.stackComp cid \| .gcObj gid \| .box bid \| .handle hid`）<br>`gcEdges : List GcId` | 索引 `BoxId := Nat`。以唯一父指针 `owner` 加非循环不变式 `BoxAcyclic` 刻画“独占原生盒恰有一个活持有者且无盒间纯环”；支持任意深度嵌套 `gc → heap → heap → gc`；`traceStep` 仍从根沿所有权关系向下穿透盒内 `gcEdges` 与子盒 |
| **句柄表项 `HandleSlot`**（`next/05` §2.1–§2.2、`next/03` §3.2 第 5 类） | `inductive HandleState \| free \| live \| deferred`<br>`structure HandleSlot`：<br>`state : HandleState`<br>`owner : Option HandleOwner`（`live` 时 `some (.stackComp \| .gcObj \| .box)`，`deferred`/`free` 时 `none`）<br>`guardCount : Nat`（活跃 guard 数量）<br>`gcEdges : List GcId` | 索引 `HandleId := Nat`。`live` 与 `deferred` 表项均处于占用状态、其 `gcEdges` 与所属 `UniqueBox` 均计入目标 `rc` 且均为域级复合根；`free` 表项 `owner = none`、`guardCount = 0`、`gcEdges = []` 且无所属活盒 |

#### 0.3.2 五类强引用持有位置（对标 `next/03 §2.2` 与 `core/00 A16`）

| # | 持有位置类别 | Lean 建模表示 | 对应 `next/03 §2.2` 与 §3 条款 | 对 `totalInDeg` 的贡献 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | **栈影子槽**（含无名临时槽、v0.2 借用形参、`KA` 保活槽） | `structure ShadowSlot { target : Option GcId, rooted : Bool }`，存 `shadowSlots : List ShadowSlot` | §2.2 局部绑定、无名临时值；§3.1 第 1/4/5/6 条（`W2-4` 借用形参入本帧槽；`W2-2` v0.2 一律 `KA`）；模型不区分具名与无名临时 | 每个 `target = some o` 计 `+1` |
| 2 | **栈复合局部**（含内联复合/容器元素、栈闭包环境） | `structure StackComp { alive : Bool, rooted : Bool, gcEdges : List GcId }`，存 `stackComps : List StackComp` | §2.2 复合值的字段、容器元素、闭包环境；§3.2 第 1 类同步栈帧局部复合变量 + 栈闭包环境 | 每个 `alive = true` 项中 `o` 在 `gcEdges` 的出现次数 |
| 3 | **托管对象字段**（含 `GcObj` 内联复合/容器/`gc dyn`/`gc fn`） | `GcObj.gcEdges`（对 `dead = false` 的对象） | §2.2 其他托管对象的字段；§7 规则 1、3、4、5、7 | 每个 `dead = false` 对象的 `gcEdges.count o` |
| 4 | **独占原生盒字段**（`heap B` / `heap dyn` / `heap fn`） | `UniqueBox.gcEdges`（对 `alive = true` 的盒） | §2.2 原生对象的字段；§7 规则 2、7 | 每个 `alive = true` 盒的 `gcEdges.count o` |
| 5 | **句柄载荷字段**（`Live` 与 `Deferred` 表项） | `HandleSlot.gcEdges`（对 `state ∈ {.live, .deferred}` 的表项） | §2.2 句柄表载荷；§3.2 第 5 类；`next/05` §2.2 | 每个非 `free` 表项的 `gcEdges.count o` |

> **注（零计数借用 `next/03 §2.2` 第 3 条）：** 规范明确 `rc` 不含弱引用与 v0.3 零计数借用；v0.2（`W2-2`）一律执行 `KA` `retain`/`release`（落入第 1 类栈影子槽），即使未来启用零计数借用，其源必为已计数、已登记根的直接具名 owning 局部，不影响可达性与 `rc` 守恒方程。

#### 0.3.3 根集合与 v0.2 不建模范围

- **真实根集合（`TrueRoots s`）：**
  1. 全部 `rooted = true` 且 `target = some o` 的栈影子槽（直接根）；
  2. 全部 `alive = true ∧ rooted = true` 的栈复合局部（第 1 类复合根，含栈闭包环境）经 `traceStep` 穿透其 `gcEdges` 及所独占 `UniqueBox` 子树到达的槽；
  3. 句柄表整体（第 5 类域级复合根）：全部 `state ∈ {.live, .deferred}` 的 `HandleSlot` 经 `traceStep` 穿透其 `gcEdges` 及所独占 `UniqueBox` 子树到达的槽。
  - 依 `next/03 §3.2` 第 5 类与 `next/05 §5.3`，主柄 `handle(own) T` 不是 `MayContainStrongGc`，追踪器不二次沿主柄跳入句柄表（表项本身已在句柄表根中扫描）。
- **明确不建模的宿主及理由（与 `S2.6` 设计卡 B.3 口径一致）：**
  - **第 2 类 异步续体帧（§3.3）**：v0.2 为单线程同步子集，无 `async` / `Fiber`（归 `v0.4` 并发波次）；
  - **第 3 类 `BumpArena`**：`next/04` 第九轮已从复合根清单移除（`ArenaStorable = ¬NeedsDrop ∧ ¬GcTrace`）；
  - **第 4 类 `@tls static`（§3.2 第 4 类）**：依赖尚未开放的 `D274`，不在 v0.2 范围内；
  - **第 6 类 纤程局部区 `FiberLocal`（§3.2 第 6 类）**：依赖 `v0.4` 并发，不在 v0.2 范围内。

#### 0.3.4 原子步进动作全集与 `rcField` 局部增量表

每个动作严格只做局部 `rcField` 增量（`+1` / `-1` / 初始化 `1` / 保持不变），**绝不通过重算全图入度来赋值 `rcField`**。为支持 `next/03 §4.2` 显式迭代析构队列而不引入额外状态枚举，归零对象在待析构队列中保持 `dead = false ∧ rcField = 0`，逐边弹出其出边与子盒（每弹一条强 `gc` 边对其目标局部 `rcField--`），出边与子盒/所属主柄清空后置 `dead := true`（与 `next/03 §4.2` 迭代循环同构）。

| 动作构造器 | 对应规范条款 | 状态变换摘要 | `rcField` 局部增量 |
| :--- | :--- | :--- | :--- |
| `allocGc (loc : PlaceLoc)` | `next/03 §4.1` 创建 `new gc` | 追加新 `GcObj { dead := false, rcField := 1, gcEdges := [] }`（逻辑 ID `newId = gcObjs.length`），将其放入目标活位置 `loc`（影子槽 / 复合局部 / 对象字段 / 盒字段 / 句柄载荷） | 新对象 `rcField := 1`；其余不变 |
| `copyEdge (o : GcId) (loc : PlaceLoc)` | `next/03 §2.2` 第 1 条、`§4.1` 复制即计数 | 前提：`o` 存活（`¬dead`）且已有至少一处活持有（或 `rcField o > 0`），将 `o` 写入目标活位置 `loc` | 目标 `o`：`rcField o := rcField o + 1`；其余不变 |
| `destroyEdge (loc : PlaceLoc) (o : GcId)` | `next/03 §2.2` 第 1/2 条、`§4.1–§4.2` 持有位置销毁 | 从活位置 `loc` 移除一条指向 `o` 的边（影子槽置 `none` 或复合/对象/盒/句柄的 `gcEdges` 删去一个 `o`） | 目标 `o`：`rcField o := rcField o - 1`（若归零则可由后续 `cascadeDrain*` 步级联释边并置 `dead := true`） |
| `cascadeDrainGcEdge (g c : GcId)` | `next/03 §4.2` 归零级联释放出边 | 前提：`g` 非 `dead` 且 `rcField g = 0`（已入析构队列），从 `g.gcEdges` 弹出一条出边 `c` | 子目标 `c`：`rcField c := rcField c - 1`；其余不变 |
| `finishDeadGc (g : GcId)` | `next/03 §4.2–§4.3` 置 `DEAD` | 前提：`g` 非 `dead`、`rcField g = 0`、`g.gcEdges = []`、无活 `UniqueBox` 以 `g` 为 `owner`、无 `Live` `HandleSlot` 以 `g` 为 `owner`；置 `g.dead := true` | 无变化（`0`） |
| `moveOwnEdge (src dst : PlaceLoc) (o : GcId)` | `next/03 §2.2` 第 1 条、`§4.1` `own` 零计数移交 | 从活位置 `src` 移出一条 `o` 边并写入活位置 `dst`（`src` 置空 / 删边，`dst` 增边） | **零计数（`0`）** |
| `overwriteEdge (loc : PlaceLoc) (oldO newO : GcId)` | `next/03 §2.2` 第 1 条、`core/02 §3.1` 第 7 条 覆写三步 | 按覆写三步原子推进（等价于 `copyEdge newO` → 替换 `loc` 中 `oldO` 为 `newO` → `destroyEdge oldO`；若 `newO = oldO` 先 `+1` 再 `-1` 防自覆写误归零） | `newO`：`+1`；随后 `oldO`：`-1`（先增后减） |
| `allocBox (owner : BoxOwner)` | `next/03 §7` 规则 2 创建 `heap B` | 前提：`owner` 存活；追加 `UniqueBox { alive := true, owner, gcEdges := [] }` | 无变化（`0`） |
| `moveBox (b : BoxId) (newOwner : BoxOwner)` | `next/03 §2.2` 第 1 条 `own` 移交盒 | 前提：`b` 存活、`newOwner` 存活且不在 `b` 的盒后代子树中（保无环）；更新 `b.owner := newOwner` | **零计数（`0`）**（盒内 `gcEdges` 不复制不销毁） |
| `drainBoxGcEdge (b : BoxId) (c : GcId)` / `freeEmptyBox (b : BoxId)` | `next/03 §4.2`、`§6.4` 盒释放 | 释放盒时逐条弹出 `b.gcEdges` 中的 `c` 并局部减计；盒无出边、无活子盒、无所属 `Live` 句柄后置 `b.alive := false` | 弹出每条 `c` 时 `rcField c := rcField c - 1`；空盒释放 `0` |
| `allocHandle (owner : HandleOwner)` / `acquireGuard (h : HandleId)` / `releaseGuardLive (h : HandleId)` | `next/05 §2.1–§2.3` 句柄创建与借用锁 | 创建 `HandleSlot { state := .live, owner := some owner, guardCount := 0, gcEdges := [] }`；`Live` 槽上借出 / 归还 guard 增减 `guardCount` | 无变化（`0`） |
| `dropHandlePrimaryToDeferred (h : HandleId)` | `next/05 §2.2` 第 2 条 主柄析构转 `Deferred` | 前提：`h.state = .live ∧ h.guardCount > 0`；置 `h.state := .deferred, h.owner := none`，保留载荷与所属盒 | **无变化（`0`）**（载荷仍存活且仍为根） |
| `dropHandlePrimaryDirect` / `releaseLastGuardDeferred` + `drainHandleGcEdge` + `freeEmptyHandle` | `next/05 §2.2` 第 1/3 条 立即或最后 guard 归还后释放句柄 | 主柄析构且 `guardCount = 0`（或 `Deferred` 最后 guard 归还 `1 → 0`）：逐条弹出 `h.gcEdges` 并局部 `rcField--`，清空所属盒后置 `h.state := .free, h.owner := none` | 弹出每条 `c` 时 `rcField c := rcField c - 1`；空表项归还 `0` |
| `fallbackSweep` | `next/03 §6.2–§6.4`、`runtime/04 §3.2` 后备追踪标记、冻结 `W`、拆边与 teardown | 前提：静止安全点（无 `rcField = 0` 待析构队列项、所有活栈槽/栈复合已登记根）；按完整 `traceStep` 计算标记集 `M`，冻结白集合 `W = LiveGc \ M`；对 `W` 及所有最终宿主在 `W` 的活 `UniqueBox`：<br>① 指向存活 `u ∈ M` 的每条边对 `u` 局部执行 `rcField u := rcField u - 1` 并清槽；<br>② 指向 `W` 内部的边只清槽不动计数；<br>③ 释放 `W` 所属全部盒、置全部 `w ∈ W` 为 `dead := true`（若 `w ∈ W` 持有 `Live` 句柄主柄则按规则转 `Deferred` 或释放其载荷） | 对每个存活 `u ∈ M`：`rcField u := rcField u - fromWCount(s, W, u)`（逐边局部 `-1` 累加）；`W` 中对象置 `dead := true` |
| `scopeDropVar (v)` / `scopeUnrootVar (v)` | `next/03 §3.1` 第 7 条 作用域出口分开的“析构变量”与“摘根”两步 | `scopeDropVar` 释放栈槽或栈复合的出边与盒（每条 `rcField--`）并置空/`alive := false`；`scopeUnrootVar` 仅置 `rooted := false`（不改边、不改 `rcField`）。二者在定理 ③ 的出口执行器中严格区分先后顺序 | `scopeDropVar` 按每条释放边 `-1`；`scopeUnrootVar` 为 `0` |

---

### 0.4 三条目标定理的精确陈述、与设计文档 §5 的差异及 `S2.6` C.4 对照表

#### 定理 ①：`rc_step_preserves_cross_domain_indegree`

- **精确陈述：**
  ```lean
  theorem rc_step_preserves_cross_domain_indegree
      {s : HeapState} (hReach : ReachableState s) :
      ∀ o, isLiveGc s o → rcFieldOf s o = totalInDeg s o
  ```
  其中 `ReachableState s` 由 `HeapState.empty` 经任意有限步 `Step`（覆盖 §0.3.4 全部原子步进动作，含 `fallbackSweep`）诱导生成；`isLiveGc s o` 表示 `o < s.gcObjs.length ∧ ¬s.gcObjs[o].dead`；`rcFieldOf s o` 读取对象头状态字段 `rcField`；`totalInDeg s o` 对五类活持有位置（含经 `UniqueBox`、`Live`/`Deferred` `HandleSlot` 桥接的强边）求和。证明经单步归纳引理 `step_preserves_heapInv : HeapInv s → Step s a s' → HeapInv s'` 完成（`HeapInv` 包含 `RcConserved ∧ BoxAcyclic ∧ EdgesWellFormed ∧ HandleInv ∧ RootWellFormed`）。
- **与设计文档 §5 原陈述的差异：**
  - 名字完全沿用；将隐含的堆图结构前提（`BoxAcyclic` 独占盒无环森林、`EdgesWellFormed` 活边指向活对象且死对象无边、`HandleInv` 句柄状态一致）显式打包进 `HeapInv` 随归纳同证，并把 `fallbackSweep`（拆边后对 `M` 中存活对象保留 `rcField = totalInDeg`）一并纳入单步归纳。

#### 定理 ②：`audit_equation_characterizes_unreachable_cycles` 与独立推论

- **精确陈述：**
  ```lean
  theorem audit_equation_characterizes_unreachable_cycles
      {s : HeapState} (hReach : ReachableState s)
      (hQuiescent : AllLiveRooted s)
      (M' : GcId → Bool)
      (hSub : ∀ o, M' o = true → Reachable s o) :
      (∀ o, isUnmarkedLive s M' o →
          rcFieldOf s o = internalInDeg s (isUnmarkedLive s M') o)
        ↔ (∀ o, isUnmarkedLive s M' o → ¬ Reachable s o)
  ```
  其中 `isUnmarkedLive s M' o := isLiveGc s o ∧ M' o = false`（即 $U' = \text{LiveGc} \setminus M'$），`internalInDeg s U' o` 统计所有来自 $U'$ 内托管对象及最终宿主落在 $U'$ 的活 `UniqueBox` 的强入边数，`Reachable s o` 是从真实根（已登记栈影子槽、栈复合局部、`Live`/`Deferred` `HandleSlot`，穿透其独占 `UniqueBox` 子树）沿托管对象强边（含经 `UniqueBox` 桥接的 `gc → heap* → gc` 路径）的传递闭包。
- **独立推论定理（逐条成独立公开 `theorem`，纳入 `X4` 审计）：**
  1. `audit_imbalance_of_missed_reachable`：在相同前提下，若存在 $x \in U' \cap \text{Reach}(s)$，则必存在 $o \in U'$ 使得 **`internalInDeg s U' o < rcFieldOf s o`**（严格不平衡）；
  2. `missed_root_implies_strict_imbalance`：审计器省略某个栈影子根或栈复合根（`computeMarkSet s (cfgOmitRoot ...)`，已证满足 `⊆ Reachable`），若因此漏标某可达对象，则必有 $o \in U'$ 严格不平衡；
  3. `missed_deferred_handle_implies_strict_imbalance`：审计器漏扫 `Deferred` 句柄表项（`computeMarkSet s cfgNoDeferred`），若因此漏标某可达对象，则必有 $o \in U'$ 严格不平衡；
  4. `missed_box_penetration_implies_strict_imbalance`：审计器漏穿 `UniqueBox` 盒（`computeMarkSet s cfgNoBoxes`），若因此漏标某可达对象，则必有 $o \in U'$ 严格不平衡；
  5. `fallback_sweep_surviving_rc_pos`（`next/03 §6.4` 第 4 条论证）：完整标记 `M = Reach(s)` 后拆掉所有来自 $W = \text{LiveGc} \setminus M$ 的边时，对任一存活对象 $u \in M$，拆边后的 `rcField` 恒 $\ge 1$（不会归零）。
- **为何 `M' ⊆ Reach(真实根)` 前提必要（反例草图，并证成独立反例定理 `counterexample_overmark_breaks_audit_iff`）：**
  - **反例 1（多标半个不可达环，直接证伪无 `M' ⊆ Reach` 时的充要性 `⇐` 方向）**：构造不可达双节点环 `gc0 ↔ gc1`（无任何根，故 `Reach = ∅`，`rcField gc0 = 1, rcField gc1 = 1`）。令错误审计器多标 `M' = {gc0}`，则 `U' = {gc1}`。此时右边 `U' ∩ Reach = {gc1} ∩ ∅ = ∅` **为真**，但左边对 `gc1 ∈ U'` 有 `rcField gc1 = 1 ≠ 0 = internalInDeg U' gc1`**为假**——充要等价破裂！
  - **反例 2（多标整个不可达环，掩盖泄漏）**：对同一不可达环令 `M' = {gc0, gc1}`，则 `U' = ∅`，计数方程与 `U' ∩ Reach = ∅` 均平凡为真，却使不可达环永远不被回收。
  - 因此 `M'` 必须来自“只沿真实根与真实边”的追踪（保证 `M' ⊆ Reach`），定理 ② 才精确刻画不可达性。
- **与设计文档 §5 原陈述的差异：**
  - 设计文档 §5 以完整标记闭包 `M` 表述；按交接单 §2 第 2 条收紧为对任意满足 `M' ⊆ Reach(真实根)` 的标记集 `M'` 均成立，并显式单列 4 条漏报严格不平衡推论 + 1 条 `M' ⊆ Reach` 必要性反例定理 + 1 条 `computeMarkSet_sound_and_complete` 桥接定理。

#### 定理 ③：`unroot_after_drop_necessary_and_sound`

- **精确陈述：**
  ```lean
  theorem unroot_after_drop_necessary_and_sound :
      -- (1) 充分性：按 LIFO 逐变量“先析构、再摘根”（两步间无安全点），允许任意析构钩子分配并触发完整后备追踪
      (∀ (s : HeapState) (exitPlan : ScopeExitPlan),
          ReachableState s → AllLiveRooted s → ValidExitPlan s exitPlan →
          ∃ s', runScopeExit .dropThenUnroot s exitPlan = .ok s'
                ∧ HeapInv s' ∧ NoPrematureWhiteSweep s exitPlan)
      ∧
      -- (2) 必要性 A：先整体摘根再逐个析构，存在钩子触发收集后重复释放（对 DEAD 对象 rcField--）的反例
      (∃ (s : HeapState) (exitPlan : ScopeExitPlan) (badObj : GcId),
          ReachableState s ∧ AllLiveRooted s ∧ ValidExitPlan s exitPlan
          ∧ runScopeExit .bulkUnrootThenDrop s exitPlan = .fault (.doubleFree badObj))
      ∧
      -- (3) 必要性 B：同一变量（含非 gc 钩子字段的复合局部或存在中间安全点）先摘根再析构，同样存在重复释放反例
      (∃ (s : HeapState) (exitPlan : ScopeExitPlan) (badObj : GcId),
          ReachableState s ∧ AllLiveRooted s ∧ ValidExitPlan s exitPlan
          ∧ runScopeExit .unrootBeforeDrop s exitPlan = .fault (.doubleFree badObj))
  ```
  （注：充分性与两条必要性也会作为独立命名定理 `unroot_after_drop_sound`、`unroot_after_drop_necessary_bulk`、`unroot_after_drop_necessary_single` 导出，由 `unroot_after_drop_necessary_and_sound` 汇总组合。）
- **建模忠实度核对（`next/03 §3.1` 第 7 条、`§11` 第 2/4/6 条）：**
  - 充分性中的 `ScopeExitPlan` 允许帧内包含：① 仅含非 `gc` 资源的局部变量（可带用户 `drop` 钩子，钩子内分配并触发完整 `fallbackSweep`）；② 直接 `gc` 影子槽局部（无用户钩子，`E0213`）；③ 含 `gc` 字段与非 `gc` 包装钩子字段的栈复合局部（§11 第 4 条，字段析构期间非 `gc` 字段钩子可触发完整 `fallbackSweep`）。按 LIFO 逐项“先析构该变量/字段，再立即摘除其根（两步间无安全点）”，任何尚未析构的变量或字段在钩子触发收集时仍位于 `TrueRoots` 内，绝不会进入 `W`，因此后续析构绝不触及 `DEAD` 对象。
- **与设计文档 §5 原陈述的差异：**
  - 名字完全沿用；将必要性显式细化为“先整体摘根再逐个析构”与“单变量先摘根后析构”两个具体反例合取（对齐交接单 §2 第 2 条 ③），并在 `ScopeExitPlan` 中明确区分 `E0213` 下合法触发收集的钩子来源（独立非 `gc` 局部钩子、复合局部内的非 `gc` 字段钩子）。

#### 给 `S2.6` 设计卡 C.4 的“四项独立审计 ↔ 已证定理”对照表

| `S2.6` 审计项 | 运行期缺陷含义 | 对应 `GcCycleAudit.lean` 已证定理规约 | `gc_cycle_audit_cases.json` 覆盖用例 |
| :--- | :--- | :--- | :--- |
| **1. 漏根（Missed Root）** | 存活影子槽、无名临时槽、栈复合局部或 `Live`/`Deferred` 句柄表项未登记为根 | `audit_equation_characterizes_unreachable_cycles`、`missed_root_implies_strict_imbalance`、`missed_deferred_handle_implies_strict_imbalance`、`unroot_after_drop_necessary_and_sound`（防退出期瞬时漏根） | `GCA-14`、`GCA-15`、`GCA-16`、`GCA-17` |
| **2. 悬根（Dangling / Stale Root）** | 死槽未在安全点前置 `NULL` 或已析构变量未及时摘根，指向 `DEAD` 对象或对不可达对象造成多标 `M' ⊈ Reach` | `rc_step_preserves_cross_domain_indegree`（`HeapInv` 蕴含 `RootWellFormed` / `NoDeadTargets`：一切已登记非空根必指向存活非 `DEAD` 对象且计入 `rc`）、`counterexample_overmark_breaks_audit_iff`（揭示多标破坏方程或掩盖泄漏）、`unroot_after_drop_necessary_and_sound`（析构后立即无安全点摘根） | `GCA-19`、`GCA-20`（多标/悬根破坏效应） |
| **3. 漏追踪（Missed Trace）** | `trace_fn` 漏扫对象字段、容器元素、独占盒 `UniqueBox`（`heap B`）穿透或 `Deferred` 载荷 | `audit_equation_characterizes_unreachable_cycles`、`missed_box_penetration_implies_strict_imbalance`、`missed_deferred_handle_implies_strict_imbalance`、`computeMarkSet_sound_and_complete` | `GCA-07`～`GCA-13`（正例）、`GCA-16`、`GCA-18`（漏追踪负例） |
| **4. 漏拆边（Missed Detach）** | 后备追踪清扫 `W` 时 `detach_fn` 漏清指向存活 `M` 的强边（致 `u.rcField` 多 1）或漏清 `W` 内部边（致 `DEAD` 对象残留边） | `rc_step_preserves_cross_domain_indegree`（`fallbackSweep` 步进守恒：清扫后所有存活 $u \in M$ 必满足 `rcField = totalInDeg` 且全部 `DEAD` 对象 `gcEdges = []`）、`fallback_sweep_surviving_rc_pos`（`W → M` 拆边后 `u.rcField ≥ 1` 不归零） | `GCA-01`～`GCA-04`、`GCA-07`、`GCA-08`（含 `GCA-03` 的 `W → M` 跨界拆边场景） |

---

### 0.5 非同义反复自证计划（落实附录 A `M7`）

1. **为什么模型和定理不是算术同义反复：**
   - **分离状态与观测**：`rcField : Nat` 是 `GcObj` 上独立维护的可变字段，每个步进动作只做局部 `+1` / `-1` 增量，绝不调用 `totalInDeg` 赋值；`rc_step_preserves_cross_domain_indegree` 通过全动作归纳才把 `rcField` 与全图跨堆入度联系起来。
   - **即使给定 `rcField = totalInDeg`，定理 ② 仍非算术恒等式**：右式是跨三类节点（`GcObj`、任意深度 `UniqueBox` 链、`Live`/`Deferred` `HandleSlot`）的多跳图论可达性 `U' ∩ Reach(trueRoots) = ∅`，证明 `(⇒)` 需对可达路径做归纳定位首个跨界节点 $o_j \in U'$，证明 `(⇐)` 实质依赖前提 `M' ⊆ Reach(trueRoots)`（无该前提时充要性可被显式证伪）。
2. **入库且经 `X4` 审计的反例定理（计划 6 条，超出最低 3 条要求）：**
   - `counterexample_omit_deferred_handle_imbalance`：去掉 `Deferred` 表项追踪 → 在由 `Step` 构造的可达状态上给出 `internalInDeg < rcField` 见证；
   - `counterexample_omit_box_penetration_imbalance`：去掉 `UniqueBox` 盒穿透 → 在 `s0 → gc0 → box0 → gc1` 可达状态上给出 `internalInDeg < rcField` 见证；
   - `counterexample_omit_root_imbalance`：漏登一个栈根 → 在可达环 `s0 → gc0 ↔ gc1` 上给出 `internalInDeg < rcField` 见证；
   - `counterexample_overmark_breaks_audit_iff`：撤掉定理 ② 的 `M' ⊆ Reach` 前提（多标半个不可达环 `M' = {gc0}`）→ 见证 `U' ∩ Reach = ∅` 成立但平衡方程失败；
   - `unroot_after_drop_necessary_bulk`：作用域出口改为“先整体摘根再逐个析构” → 钩子触发收集后命中 `.doubleFree`；
   - `unroot_after_drop_necessary_single`：单变量（含非 `gc` 钩子字段的复合局部或存在中间安全点）改为“先摘根再析构” → 钩子触发收集后命中 `.doubleFree`。
3. **实施阶段临时变异实测（只在导出副本上做，不提交，结果记入任务日志与 `GcCycleAudit.lean` 卷首注释 / `formal/README.md`）：**
   - **变异 M-RC1**：将 `copyEdge` 中的 `rcField o + 1` 改为 `rcField o`（漏增计数）→ 验证 `lake build` 在 `rc_step_preserves_cross_domain_indegree` 对应的归纳分支直接报错失败；
   - **变异 M-RC2**：将 `fallbackSweep` 中拆掉 `W → M` 边时对存活目标 `u` 的 `rcField u - fromWCount` 改为不变（漏拆边）→ 验证 `lake build` 在 `fallbackSweep` 守恒分支直接报错失败。

---

### 0.6 派生向量 `formal/vectors/gc_cycle_audit_cases.json` Schema 与选例（目标 20 例）

#### Schema 设计（`schemaVersion: 1`，纯公开可观测量，无时间戳 / 耗时 / 路径 / `jrt` 私有字段）

- 顶层对象：`{ "schemaVersion": 1, "source": "formal/JennyCore/GcCycleAudit.lean", "cases": [ ... ] }`
- 单条用例结构：
  - `id`: `"GCA-01"` ～ `"GCA-20"`
  - `category`: `"pure_gc_cycle" | "cross_heap_box" | "handle_root_bridge" | "missed_root_or_trace" | "overmark_necessity"`
  - `description`: 简明中文场景说明
  - `graph`: 逻辑拓扑（对象编号均为模型逻辑名 `"gc0"` / `"box0"` / `"h0"` / `"s0"` / `"c0"`，非地址；均由 Lean 内合法 `Step` 序列从空堆构造，保证 `rc` 守恒）：
    - `gcObjs`: `[{ "id": "gc0", "rc": <Nat>, "gcEdges": ["gc1", ...] }]`
    - `uniqueBoxes`: `[{ "id": "box0", "owner": { "kind": "gcObj"|"box"|"stackComp"|"handle", "id": "..." }, "gcEdges": [...] }]`
    - `handleSlots`: `[{ "id": "h0", "state": "live"|"deferred", "owner": null | { "kind": "gcObj"|"box"|"stackComp", "id": "..." }, "gcEdges": [...] }]`
    - `shadowRoots`: `[{ "id": "s0", "target": "gc0" }]`
    - `compositeRoots`: `[{ "id": "c0", "gcEdges": [...] }]`
  - `auditorVariant`:
    - `{ "kind": "full" }`
    - `{ "kind": "omit_shadow_root", "targetId": "s0" }`
    - `{ "kind": "omit_composite_root", "targetId": "c0" }`
    - `{ "kind": "omit_deferred_handles" }`
    - `{ "kind": "omit_all_handles" }`
    - `{ "kind": "omit_box_penetration" }`
    - `{ "kind": "overmark", "extraMarked": ["gc0", ...] }`
  - `expected`（全部由 Lean 同源函数 `computeMarkSet` / `internalInDeg` / `checkAuditEquation` 实时计算，绝不手写）：
    - `marked`: 排序后的已标记逻辑 ID 数组
    - `unmarked`: 排序后的未标记活对象逻辑 ID 数组（`U'`）
    - `objects`: 逐对象观测数组 `[{ "id", "marked", "rc", "internalInDeg", "balanced" }]`
    - `allBalanced`: `Bool`
    - `unreachableClean`: `Bool`（相对完整真值根的 `U' ∩ Reach == ∅`）
    - `verdict`: `"ALL_REACHABLE" | "UNREACHABLE_CYCLE_CLEAN" | "AUDIT_IMBALANCE_DETECTED" | "OVERMARK_MASKED_CYCLE"`

#### 拟选 20 个正反例（目标值，待实测）

| 编号 | 类别 | 拓扑与审计器变体 | 预期 `verdict` |
| :-: | :--- | :--- | :--- |
| `GCA-01` | 纯 `gc` 环 | 不可达自环 `gc0 → gc0`（无根），`full` | `UNREACHABLE_CYCLE_CLEAN` |
| `GCA-02` | 纯 `gc` 环 | 不可达双节点环 `gc0 ↔ gc1`（无根），`full` | `UNREACHABLE_CYCLE_CLEAN` |
| `GCA-03` | 纯 `gc` 环 + `W → M` 边 | 不可达环 `gc0 ↔ gc1` 且 `gc1 → gc2`，`s0 → gc2`，`full`（验证环指向存活对象时 `U' = {gc0,gc1}` 仍闭合平衡） | `UNREACHABLE_CYCLE_CLEAN` |
| `GCA-04` | 纯 `gc` 环 + 尾节点 | 不可达环 `gc0 ↔ gc1` 且 `gc1 → gc2`（无根），`full` | `UNREACHABLE_CYCLE_CLEAN` |
| `GCA-05` | 可达 `gc` 环 | `s0 → gc0 ↔ gc1`，`full` | `ALL_REACHABLE` |
| `GCA-06` | 多重边与复合根 | `c0 → [gc0, gc0]`、`gc0 → gc1`（重边 `rc = 2`），`full` | `ALL_REACHABLE` |
| `GCA-07` | 跨堆 `gc → heap → gc` 环 | `gc0 → box0 → gc0`（无根），`full`（`box0` 归 `gc0 ∈ U'`） | `UNREACHABLE_CYCLE_CLEAN` |
| `GCA-08` | 跨堆嵌套盒环 | `gc0 → box0 → box1 → gc1 → gc0`（无根），`full` | `UNREACHABLE_CYCLE_CLEAN` |
| `GCA-09` | 可达跨堆链 | `s0 → gc0 → box0 → gc1`，`full` | `ALL_REACHABLE` |
| `GCA-10` | 栈复合经盒可达 | `c0 → box0 → gc0`，`full` | `ALL_REACHABLE` |
| `GCA-11` | `gc → handle(own) [Live] → gc` | `gc0` 持 `Live h0`、`h0 → gc0`（无栈根），`full`（句柄表为域级根，`next/03 §3.2` 第 5 类、`§13.3`） | `ALL_REACHABLE` |
| `GCA-12` | `gc → handle(own) [Deferred] → gc` | `Deferred h0 → gc0`、`gc0 ↔ gc1`（无栈根），`full`（`Deferred` 必追踪） | `ALL_REACHABLE` |
| `GCA-13` | `Deferred` 句柄经盒可达 | `Deferred h0 → box0 → gc0`（无栈根），`full` | `ALL_REACHABLE` |
| `GCA-14` | 漏影子根 | `s0 → gc0`，`omit_shadow_root("s0")`（`gc0`: `rc=1, internal=0`） | `AUDIT_IMBALANCE_DETECTED` |
| `GCA-15` | 漏栈复合根 | `c0 → gc0 ↔ gc1`，`omit_composite_root("c0")`（`gc0`: `rc=2, internal=1`） | `AUDIT_IMBALANCE_DETECTED` |
| `GCA-16` | 漏扫 `Deferred` 表项 | `Deferred h0 → gc0 ↔ gc1`，`omit_deferred_handles`（`gc0`: `rc=2, internal=1`） | `AUDIT_IMBALANCE_DETECTED` |
| `GCA-17` | 漏扫 `Live` 句柄表 | `gc0` 持 `Live h0 → gc0`，`omit_all_handles`（`gc0`: `rc=1, internal=0`） | `AUDIT_IMBALANCE_DETECTED` |
| `GCA-18` | 漏穿 `UniqueBox` 盒 | `s0 → gc0 → box0 → gc1 ↔ gc1`，`omit_box_penetration`（`gc1`: `rc=2, internal=1`） | `AUDIT_IMBALANCE_DETECTED` |
| `GCA-19` | `M' ⊆ Reach` 必要性（半环多标） | 不可达环 `gc0 ↔ gc1`，`overmark(["gc0"])`（`U' = {gc1}`，`unreachableClean = true` 但 `allBalanced = false`） | `AUDIT_IMBALANCE_DETECTED` |
| `GCA-20` | `M' ⊆ Reach` 必要性（全环多标） | 不可达环 `gc0 ↔ gc1`，`overmark(["gc0", "gc1"])`（`U' = []`，平衡平凡成立却掩盖垃圾环） | `OVERMARK_MASKED_CYCLE` |

---

### 0.7 工具接线方案与测试清单

#### 单一真值共享方式（消除第二份手抄清单 + 遵守 V1.1 8g 与 `FORMAL_STUB` 约束）

1. **新建零依赖叶子模块 `tools/lib/formal_vectors.ts`**：
   - 仅导出类型 `LeanVectorExport` 与常量 `LEAN_VECTOR_EXPORTS`：
     ```ts
     export interface LeanVectorExport {
       readonly vector: string;
       readonly lakeArgs: readonly string[];
     }
     export const LEAN_VECTOR_EXPORTS: readonly LeanVectorExport[] = [
       { vector: "f1_predicates.json", lakeArgs: ["exe", "jenny_proto", "--dump-f1-vectors"] },
       { vector: "gc_cycle_audit_cases.json", lakeArgs: ["exe", "jenny_proto", "--dump-gc-cycle-cases"] },
     ];
     ```
   - 零外部依赖、无顶层 `await`，与既有 `tools/lib/git_exec.ts`、`tools/lib/ledger_rules.ts` 同构，天然满足 `orchestrator_v1_1_test.ts` 8g 顶层 `await` 守卫。
2. **`tools/formal_check.ts`**：
   - 从 `./lib/formal_vectors.ts` 导入并原样再导出 `LEAN_VECTOR_EXPORTS`（及 `type LeanVectorExport`），不破坏任何既有导入方；`X5`、`sync`、`unknownVectors` 自动覆盖新向量 `gc_cycle_audit_cases.json`。
3. **`tools/preflight.ts`**：
   - 从 `./lib/formal_vectors.ts` 导入 `LEAN_VECTOR_EXPORTS`（**不运行期 import `formal_check.ts`**，保留 `preflight.ts:424` 契约并确保 `preflight_hooks_tickets_test.ts:909` 的 `FORMAL_STUB` 替身继续工作）；
   - 构建 `const LEAN_VECTOR_SET: ReadonlySet<string> = new Set(LEAN_VECTOR_EXPORTS.map((x) => x.vector));`；
   - 修改 `classifyFormalPaths`（第 457 行）：对命中 `FORMAL_VECTOR_PATHS`（`"formal/vectors/"`）的文件 `f`，取相对向量路径 `const rel = f.slice("formal/vectors/".length)`，`LEAN_VECTOR_SET.has(rel)` 则入 `leanVec`，否则入 `tlaVec`。
   - 结果：
     - 只改 `formal/vectors/gc_cycle_audit_cases.json` → `leanVec` → `preflight` 第 9 项运行 `--mode lean` → `X5` 逐字节校验漂移；
     - 只改 `formal/vectors/gc_rc_guard_traces.json` → `tlaVec` → `preflight` 第 9 项运行 `--mode tla` → `X6` 逐字节校验漂移；
     - 放进未登记文件如 `formal/vectors/rogue.json` 或 `formal/vectors/sub/f1_predicates.json` → `tlaVec` → `X6` `unknownVectors` 失败关闭，且 `pre-commit` 直接拦截。
4. **测试清单**：
   - `tools/tests/formal_check_test.ts`：
     - `[T-F0]` 更新 `LEAN_VECTOR_EXPORTS` 断言为 2 项（`f1_predicates.json` 与 `gc_cycle_audit_cases.json`）；
     - `[T-F5]` 假 `lake` 夹具 `setFake` / `leanRoot` 增补 `--dump-gc-cycle-cases` 与 `gc_cycle_audit_cases.json`（含单改 `gc_cycle_audit_cases.json` 字节不一致触发 `X5` FAIL、以及 `sync` 重写两份向量）；
     - 真实 worktree `check --mode lean` 自动覆盖新模块 `GcCycleAudit` 与新向量 `gc_cycle_audit_cases.json`。
   - `tools/tests/preflight_hooks_tickets_test.ts`（`case12`）：
     - `12a`：`formalModeFor(["formal/vectors/gc_cycle_audit_cases.json"]) === "lean"`、`classifyFormalPaths` 把 `gc_cycle_audit_cases.json` 归 `leanVec` 且把 `gc_rc_guard_traces.json` 归 `tlaVec`、`formal/vectors/sub/f1_predicates.json` 不被误归 `leanVec`、`formalPreCommitPlan` 拒绝单独暂存 `gc_cycle_audit_cases.json` 并在与 Lean 源同批暂存时放行；
     - `12b`（桩测试）：只改 `formal/vectors/gc_cycle_audit_cases.json` 时第 9 项真实调用 `formal_check --mode lean`（5 项检查含 `X5`）；
     - `12d`（真 `git commit` 钩子测试）：经 `tools/githooks` 壳脚本验证只暂存 `gc_cycle_audit_cases.json` 被拒、与 Lean 源同批暂存通过。
   - `tools/tests/orchestrator_v1_1_test.ts`：复跑 8g 顶层 `await` 守卫与全套工具单测 + `npm --prefix tools run typecheck`。

---

### 0.8 编号失败关闭防线清单（Fail-Closed Checklist）

按全部消费点（Lean 定理与环境审计、Lean CLI/导出器、`formal_check.ts`、`preflight.ts`、`pre-commit` 钩子）系统清点：

| 编号 | 消费点 | 失败关闭防线 | 违例时的拦截动作 |
| :-: | :--- | :--- | :--- |
| **FC1** | `formal/JennyCore/GcCycleAudit.lean` + `JennyCore.lean` + `audit_axioms.lean` | 0 `sorry` / `admit` / `sorryAx` / `axiom` / `native_decide`；被 `JennyCore.lean` 导入；全部源码公开 `theorem` 一一登记进 `audit_axioms.lean`，公理闭包 $\subseteq \{\text{propext}, \text{Classical.choice}, \text{Quot.sound}\}$ | `X1` / `X2` / `X4` 任一违例即退出码 `1` |
| **FC2** | `formal/Main.lean` CLI 入口 | 未知参数拒绝执行；`--dump-gc-cycle-cases` 若内部构造或校验返回 `Except.error` 立即写 stderr 并退出码 `1`，绝不输出半截 JSON | `IO.Process.exit 1`，`X5` / `sync` 失败关闭 |
| **FC3** | `GcCycleAudit.lean` 探针与向量构造 | 每条导出用例均经合法 `Step` 序列构造（禁止手填 `rc` 绕过步进守恒），并由 `gcCycleProbes_ok` 与 `lake exe jenny_proto` 双重验证 | 任一用例不守恒或断言不符则 `lake build` 或 `X3` 失败 |
| **FC4** | `tools/lib/formal_vectors.ts` 单一真值源 | `LEAN_VECTOR_EXPORTS` 仅在本文件定义，`formal_check.ts` 与 `preflight.ts` 共用，禁止手抄第二份清单 | 代码审查 + `formal_check_test.ts` 与 `preflight_hooks_tickets_test.ts` 交叉断言 |
| **FC5** | `tools/preflight.ts` `classifyFormalPaths` | 对 `formal/vectors/` 下路径按完整相对路径 `rel = f.slice("formal/vectors/".length)` 查 `LEAN_VECTOR_SET`（不用 basename），未登记文件归 `tlaVec` | 避免子目录同名欺骗；未登记文件由 `X6` `unknownVectors` 拦截，且 `pre-commit` 拒绝单独提交 |
| **FC6** | `tools/preflight.ts` 模块依赖边界 | `preflight.ts` 仅从 `./lib/formal_vectors.ts` 运行期导入，继续只 `import type` 自 `./formal_check.ts` | 满足 V1.1 8g 顶层 `await` 守卫（`orchestrator_v1_1_test.ts`）与 `preflight_hooks_tickets_test.ts` 替身测试 |
| **FC7** | `tools/formal_check.ts` `X5` & `sync` | 逐项执行 `LEAN_VECTOR_EXPORTS` 并与入库文件逐字节比对；缺文件、退出码非 0、差 1 字节（含末尾换行）或存在未登记向量一律判 FAIL | `formal_check` 退出码 `1` |
| **FC8** | `GcCycleAudit.lean` 非同义反复防线（M7） | `rcField` 仅由局部 `+1`/`-1` 维护；6 条反例定理入库并经 `X4` 审计；实施阶段在导出副本做 2 刀 `rcField` 增量变异实测确认 `lake build` 失败 | 防止空定理与同义反复 |

---

### 0.9 `impact-predict` 代码块

本单不修改 `compiler/`、`library/`、`docs/design/specs/`，预期全仓编译器诊断变化为零：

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

1. **确认项 1（`UniqueBox` / `HandleSlot` 所有权父指针建模）**：
   - **依据**：交接单 §2 第 1 条规定 `UniqueBox` 恰有一个持有者；`next/05 §2.2` 规定 `Live` 句柄表项有唯一主柄所有者、`Deferred` / `Free` 无主柄。
   - **工程口径**：在 `UniqueBox` 上存唯一父指针 `owner : BoxOwner`（`stackComp | gcObj | box | handle`）并配 `BoxAcyclic` 不变式，在 `HandleSlot` 上存 `owner : Option HandleOwner`；`traceStep` 仍从根沿所有权关系向下穿透，且 `rcField` 仍作为独立可变 `Nat` 状态字段由各动作局部 `+1`/`-1` 维护（不按入度定义）。请确认该建模满足规约忠实度与 M7 要求。
2. **确认项 2（共享 `LEAN_VECTOR_EXPORTS` 抽至 `tools/lib/formal_vectors.ts`）**：
   - **依据**：交接单 §3 第 3 条要求 `formal_check.ts` 与 `preflight.ts` 共享一份清单、不得新增第二份手抄清单；`tools/preflight.ts:424` 约定不运行期导入 `formal_check.ts`（`formal_check.ts:1208` 含顶层 `await` 受 V1.1 8g 守卫，且 `tools/tests/preflight_hooks_tickets_test.ts:909` 用不含 `LEAN_VECTOR_EXPORTS` 的 `FORMAL_STUB` 覆盖 `tools/formal_check.ts`）。
   - **工程口径**：新建零依赖叶子模块 `tools/lib/formal_vectors.ts` 导出 `LEAN_VECTOR_EXPORTS`，`formal_check.ts` 导入并原样再导出，`preflight.ts` 从 `./lib/formal_vectors.ts` 导入并按相对路径 `rel = f.slice("formal/vectors/".length)` 查表归组。请确认该实现方式。
3. **确认项 3（是否顺手同步 `tools/README.md` 3 处说明行）**：
   - **依据**：`tools/README.md:106`（`X5` 向量示例）、`:141`（仍写 `formal/vectors/gc_* 归 TLA+`）、`:266`（`tools/lib/` 叶子模块清单）与本次工具接线直接相关；交接单 §3 第 3 条写明改动面控制在 `formal_check.ts`、`preflight.ts`、`formal/README.md` 三处。
   - **工程口径**：建议实施时同步更新 `tools/README.md` 这 3 处说明行，避免文档与新分组规则矛盾；如要求严格不触碰 `tools/README.md`，请在 `step0_notes` 注明，实施时遵照执行。
4. **确认项 4（`gc → handle(own) 载荷 → gc` 在完整审计与漏扫变体下的向量判定口径）**：
   - **依据**：`next/03 §3.2` 第 5 类（整张句柄表含 `Live`/`Deferred` 为域级复合根）与 `next/03 §13.3` 第 1 条 / `next/05 §2.2.1`（域存续期后备追踪视句柄载荷为根、无法打破 `gc ↔ handle(own)` 跨界强环，故全档位静报 `W0308`）。
   - **工程口径**：因此 `GCA-11`（`Live`）与 `GCA-12`（`Deferred`）在完整审计器（`full`）下 `gc` 对象均被标记（`ALL_REACHABLE`，`U' = []`）；对应的漏扫变体 `GCA-17`（`omit_all_handles`）与 `GCA-16`（`omit_deferred_handles`）则使 `gc` 对象落入 `U'` 并触发严格不平衡（`AUDIT_IMBALANCE_DETECTED`）。请确认该口径与 `S2.6` 预期一致。

---

## 1. 实施记录（IMPLEMENTING）

### 1.1 第 0 步核对补充项逐条落实清单

全部 9 条第 0 步核对补充（见交接单第 110–122 行）已逐条落实，零遗漏、零偏离现行规范：

| 核对补充项 | 落实情况与代码落点 |
| :--- | :--- |
| 确认项 1（`UniqueBox`/`HandleSlot` 父指针 + `BoxOwnerAlive`/`BoxAcyclic` + `internalInDeg` 排除句柄载荷边） | `HeapInv` 显式包含 `RcConserved ∧ EdgesWellFormed ∧ BoxOwnerAlive ∧ BoxAcyclic ∧ HandleInv`（`GcCycleAudit.lean:486`），并由 `OwnAcyclic` 蕴含 `BoxAcyclic`；`internalInDeg` 仅计 `U` 内 `GcObj` 与 `boxUltimateHost` 落在 `U` 的活盒，句柄载荷边及其直属盒一律归 `externalInDeg`（`GcCycleAudit.lean:380-390`），卷首注释已写明依据（`next/03 §3.2` 第 5 类）。 |
| 确认项 2（零 import `tools/lib/formal_vectors.ts` + 3 处注释 + `gates.ts:497` 补记） | 新建零导入叶子模块 `tools/lib/formal_vectors.ts`（21 行）；同步更新 `tools/formal_check.ts:6`、`tools/preflight.ts:26-27` 与 `432` 三处注释；`tools/orchestrator/gates.ts:497` 经 `formalModeFor` 自动继承新分组，本单未触碰 `tools/orchestrator/`。 |
| 确认项 3（同步 `tools/README.md` 第 106 / 141 / 266 行） | 已同步 `tools/README.md` 对应 3 处文档行（按 `implementation_sop.md §4.3` 同触点纯文档连带修复）。 |
| 确认项 4（句柄判定口径 + `classifyVerdict` 纯函数判定表） | 返工提交 `04af848f` 已与实际 24 条向量完全对齐：`GCA-11`（`gc0` 持 `Live h0 → gc0`，`full`）与 `GCA-12`（`Deferred h0 → gc0 ↔ gc1`，`full`）均为 `ALL_REACHABLE`，`GCA-16`（`omit_deferred_handles`）与 `GCA-17`（`omit_all_handles`）均为 `AUDIT_IMBALANCE_DETECTED`，`GCA-20`（整环多标）为 `OVERMARK_MASKED_CYCLE`；`classifyVerdict`（`GcCycleAudit.lean:6899`）采用 `(allBalanced, unreachableClean, uEmpty, allMarkedReachable)` 四入参纯函数（新增 `allMarkedReachable` 原因见 §2 R3），卷首第 6 条、代码、`formal/README.md §3.1` 与 JSON `verdictRules` 四处完全一致。 |
| 定理 ③：清扫只能有一份定义 | `Step.fallbackSweep` 与 `runScopeExit` 内的钩子收集严格共用同一个 `doFallbackSweep`（`drainCascade ∘ teardownWhiteHandlesFuel ∘ detachWhiteEdges`）与 `drainCascade`；`unroot_after_drop_sound` 归纳证明 `dropThenUnroot` 在每个钩子触发点均满足 `HeapInv ∧ AllLiveRooted ∧ DestroyQueueEmpty` 守卫，必要性反例走同一 `doFallbackSweep`（仅守卫不成立）。 |
| 定理 ③：钩子与 `in_finalizer` 口径 + 全称量化 `ScopeExitPlan` | 卷首注释对应 `next/03 §4.2`、`§6.1` 第 2 条、`§11` 第 6 条说明仅作用域出口非 `gc` 局部钩子与栈复合内非 `gc` 字段钩子可触发收集；每释一条边均经 `drainCascade` 排空后再运行下一钩子；`ScopeExitPlan` 编码任意位置与次数的钩子并由 `unroot_after_drop_sound` 全称量化。 |
| 定理 ③：双故障种类 + 可检查 `noPrematureWhiteSweep` | `ExitFault` 同时定义 `.doubleFree (o : GcId)` 与 `.useAfterFree (o : GcId)`（`GcCycleAudit.lean:6014`）；`whiteDisjointFromStackHeld`（`GcCycleAudit.lean:6061`）在每次清扫冻结 `W` 时检查 `W` 与全部未析构栈槽/栈复合所持对象集合不交；充分性同时证 `faults = [] ∧ noPrematureWhiteSweep = true`，两条必要性反例均同时命中 `doubleFree 0`、`useAfterFree 0` 与 `noPrematureWhiteSweep = false`。 |
| 定理 ③：单复合局部反例 `{g: gc T, f: Res}` + 显式建模前提 | `scopeSingleCompWitnessState`（`GcCycleAudit.lean:6663`）按 `core/02 §3.2` 字段声明逆序先析构 `f`（钩子触发收集）再析构 `g`；显式建模前提“已释放的 `gc` 字段槽立即从 trace 视图移除（对应 `next/03 §3.2` 第 1 条、`§2.2`）”已写入 `GcCycleAudit.lean` 卷首注释，并作为 `S2.6` 合成析构契约记录于下文与交接单汇总。 |
| 验证补充 (a)–(d) | (a) 全部 6 条反例定理均附 `ReachableState` 证明（由 `Step` 从 `HeapState.empty` 构造，无手搭状态）；(b) `fallback_sweep_surviving_rc_pos`（`GcCycleAudit.lean:5996`）严格陈述于 `detachWhiteEdges` 之后、处理 `W` 名下 `Live` 句柄载荷释放之前；(c) `rcField : Nat` 抽象掉 `u32` 上限由 `B1` 覆盖，已写入卷首注释与本文；(d) `TraceCfg` 开关（`traceDeferredHandles` / `penetrateBoxes` / `omitShadow` / `omitComp`）与 `ExitOrder` 参数均为独立单点分支，支持导出副本单点撤回变异。 |

### 1.2 实际改动文件与提交清单

- **实现提交（Commit 1）：** `bd735911`（`[agy-code] feat(formal): 新增 S2.6 跨堆环审计三定理与向量导出（B2）`），共 12 个文件（`+7884 / -44`）：
  1. [`formal/JennyCore/GcCycleAudit.lean`](../../../formal/JennyCore/GcCycleAudit.lean)（新建，7,258 行，31 条公开定理，0 `sorry` / 0 `axiom` / 0 `native_decide`）；
  2. [`formal/JennyCore.lean`](../../../formal/JennyCore.lean)（追加 `import JennyCore.GcCycleAudit`）；
  3. [`formal/Main.lean`](../../../formal/Main.lean)（接入 `[6] B2 GC Cycle Audit & Scope Exit Probes` 与 `B2 20/20` 计数，新增 `--dump-gc-cycle-cases` 分支并更新用法错误提示）；
  4. [`formal/tools/audit_axioms.lean`](../../../formal/tools/audit_axioms.lean)（登记 `GcCycleAudit.lean` 全部 31 条公开定理，全仓公开定理总数 191 → 222）；
  5. [`formal/vectors/gc_cycle_audit_cases.json`](../../../formal/vectors/gc_cycle_audit_cases.json)（由 `node tools/formal_check.ts sync --mode lean` 生成，454 行 / 14,678 字节，`schemaVersion: 1`，20 条用例 `GCA-01`–`GCA-20`，与 Lean 源同批暂存提交）；
  6. [`formal/README.md`](../../../formal/README.md)（更新 §1、§2、§3.1 B2 定理与 `classifyVerdict` 判定表及 4 刀非同义反复变异记录、§4.2、§4.4、§4.5）；
  7. [`tools/lib/formal_vectors.ts`](../../../tools/lib/formal_vectors.ts)（新建，21 行，零 import 叶子模块，`LEAN_VECTOR_EXPORTS` 单一真值源）；
  8. [`tools/formal_check.ts`](../../../tools/formal_check.ts)（从 `./lib/formal_vectors.ts` 导入并原样再导出 `LEAN_VECTOR_EXPORTS`，同步更新第 6 行模块声明）；
  9. [`tools/preflight.ts`](../../../tools/preflight.ts)（从 `./lib/formal_vectors.ts` 导入 `LEAN_VECTOR_EXPORTS`，`classifyFormalPaths` 改为按 `LEAN_VECTOR_SET` 精确匹配相对路径归组，同步更新第 26–27、432 行注释）；
  10. [`tools/README.md`](../../../tools/README.md)（同步第 106、141、266 行）；
  11. [`tools/tests/formal_check_test.ts`](../../../tools/tests/formal_check_test.ts)（更新 `[T-F0]` 与 `[T-F5]` 覆盖 `gc_cycle_audit_cases.json` 的 `X5` 漂移拦截与 `sync`）；
  12. [`tools/tests/preflight_hooks_tickets_test.ts`](../../../tools/tests/preflight_hooks_tickets_test.ts)（更新 `case12` 覆盖 `gc_cycle_audit_cases.json` 归 `leanVec`/`--mode lean`、子目录同名不误认、`12b` 桩与 `12d` 真 `git commit` 钩子）。

### 1.3 三条目标定理最终陈述、与设计文档 §5 差异及 `S2.6` C.4 对照表

#### 定理 ①：`rc_step_preserves_cross_domain_indegree`（[`GcCycleAudit.lean:5856-5858`](../../../formal/JennyCore/GcCycleAudit.lean#L5856-L5858)）

```lean
theorem rc_step_preserves_cross_domain_indegree {s : HeapState} (hReach : ReachableState s) :
    ∀ o, isLiveGc s o → rcFieldOf s o = totalInDeg s o
```

- 支撑引理：`step_preserves_heapInv`（`:4741`）、`heapInv_empty`（`:5840`）、`reachableState_heapInv`（`:5850`）。
- **与 `formal_pipeline_integration_design.md §5` 差异**：定理名沿用；将堆图结构前提（`EdgesWellFormed`、`BoxOwnerAlive`、`BoxAcyclic`、`HandleInv`）显式打包进 `HeapInv` 随归纳同证，并把 `Step.fallbackSweep` 纳入单步守恒归纳。`rcField : Nat` 抽象了 `u32` 上限（溢出回滚归 `B1` 覆盖）。

#### 定理 ②：`audit_equation_characterizes_unreachable_cycles` 与 5 条独立推论（[`GcCycleAudit.lean:5863-6004`](../../../formal/JennyCore/GcCycleAudit.lean#L5863-L6004)）

```lean
theorem audit_equation_characterizes_unreachable_cycles
    {s : HeapState} (hReach : ReachableState s) (hRoot : AllLiveRooted s)
    (M' : GcId → Bool) (hSub : ∀ g, M' g = true → Reachable s g) :
    (∀ o, isUnmarkedLiveB s M' o = true → rcFieldOf s o = internalInDeg s (isUnmarkedLiveB s M') o) ↔
    (∀ o, isUnmarkedLiveB s M' o = true → ¬ Reachable s o)
```

- 5 条独立推论定理（全部入库登记于 `audit_axioms.lean`）：
  1. `audit_imbalance_of_missed_reachable`（`:5871`）
  2. `missed_root_implies_strict_imbalance`（`:5879`）
  3. `missed_deferred_handle_implies_strict_imbalance`（`:5893`）
  4. `missed_box_penetration_implies_strict_imbalance`（`:5923`）
  5. `fallback_sweep_surviving_rc_pos`（`:5996`，严格定界于 `detachWhiteEdges` 之后、`W` 名下 `Live` 句柄 teardown 之前）
- 可执行追踪桥接定理：`computeMarkSet_sound`（`:610`）、`computeMarkSet_complete`（`:765`）、`computeMarkSet_sub_reachable`（`:832`）。
- **与 `formal_pipeline_integration_design.md §5` 差异**：定理名沿用；收紧为对任意欠标记集 `M' ⊆ Reachable(s)` 成立（而非仅完整标记集 `M`），并增补 5 条独立推论与 1 条 `M' ⊆ Reach` 必要性反例定理 `counterexample_overmark_breaks_audit_iff`（`:6865`）。

#### 定理 ③：`unroot_after_drop_necessary_and_sound`（[`GcCycleAudit.lean:6712-6736`](../../../formal/JennyCore/GcCycleAudit.lean#L6712-L6736)）

```lean
theorem unroot_after_drop_necessary_and_sound :
    (∀ (s : HeapState) (plan : ScopeExitPlan),
      ReachableState s → AllLiveRooted s → DestroyQueueEmpty s → PlanReadsSafe s plan →
      let r := runScopeExit .dropThenUnroot s plan
      HeapInv r.state ∧ AllLiveRooted r.state ∧ DestroyQueueEmpty r.state ∧
      r.faults = [] ∧ r.noPrematureWhiteSweep = true) ∧
    (∃ (s : HeapState) (plan : ScopeExitPlan),
      ReachableState s ∧ AllLiveRooted s ∧ DestroyQueueEmpty s ∧
      let rBad := runScopeExit .bulkUnrootThenDrop s plan
      let rGood := runScopeExit .dropThenUnroot s plan
      ExitFault.doubleFree 0 ∈ rBad.faults ∧
      ExitFault.useAfterFree 0 ∈ rBad.faults ∧
      rBad.noPrematureWhiteSweep = false ∧
      rGood.faults = [] ∧ rGood.noPrematureWhiteSweep = true) ∧
    (∃ (s : HeapState) (plan : ScopeExitPlan),
      ReachableState s ∧ AllLiveRooted s ∧ DestroyQueueEmpty s ∧
      let rBad := runScopeExit .unrootBeforeDrop s plan
      let rGood := runScopeExit .dropThenUnroot s plan
      ExitFault.doubleFree 0 ∈ rBad.faults ∧
      ExitFault.useAfterFree 0 ∈ rBad.faults ∧
      rBad.noPrematureWhiteSweep = false ∧
      rGood.faults = [] ∧ rGood.noPrematureWhiteSweep = true)
```

- 拆分为 3 条独立公开定理组合导出：`unroot_after_drop_sound`（`:6606`）、`unroot_after_drop_necessary_bulk`（`:6639`）、`unroot_after_drop_necessary_single`（`:6687`）。
- **与 `formal_pipeline_integration_design.md §5` 差异**：定理名沿用；充分性显式增加 `DestroyQueueEmpty`（对齐 `next/03 §11` 第 6 条）、`PlanReadsSafe`（钩子仅读未析构栈持有对象），并在结论里同时证明零故障（排除 `doubleFree` 与 `useAfterFree`）、`noPrematureWhiteSweep = true` 及出口后堆不变式保持；必要性细化为批量先摘根与单复合变量 `{g: gc T, f: Res}` 先摘根两个可达见证反例。

#### 给 `S2.6` 设计卡 C.4 的“四项独立审计 ↔ 已证定理 / 向量”最终对照表（按 `04af848f` 实际 24 条用例精确对齐）

| `S2.6` C.4 审计项 | 可直接引用的已证定理（`formal/JennyCore/GcCycleAudit.lean`） | `formal/vectors/gc_cycle_audit_cases.json` 实际对应用例（`GCA-01`–`GCA-24`） |
| :--- | :--- | :--- |
| **1. 漏根（Missed Root）** | `audit_equation_characterizes_unreachable_cycles`（`:5863`）、`missed_root_implies_strict_imbalance`（`:5879`）、`missed_deferred_handle_implies_strict_imbalance`（`:5893`）、`unroot_after_drop_necessary_and_sound`（`:6712`） | `GCA-14`（`omit_shadow_root`）、`GCA-15`（`omit_composite_root`）、`GCA-16`（`omit_deferred_handles`）、`GCA-17`（`omit_all_handles`）；作用域退出防瞬时漏根：`GCA-21`（合法 `dropThenUnroot`）、`GCA-22`（`bulkUnrootThenDrop` 故障）、`GCA-23`（单复合 `unrootBeforeDrop` 故障） |
| **2. 悬根（Dangling / Stale Root）** | `rc_step_preserves_cross_domain_indegree`（`:5856`，经 `HeapInv.edges` 保障一切活根必指非 `DEAD` 对象）、`counterexample_overmark_breaks_audit_iff`（`:6865`）、`unroot_after_drop_necessary_and_sound`（`:6712`） | `GCA-19`（半环过标打破平衡方程 `AUDIT_IMBALANCE_DETECTED`）、`GCA-20`（全环过标掩盖垃圾环 `OVERMARK_MASKED_CYCLE`）；先析构后摘根防悬根：`GCA-21`–`GCA-23` |
| **3. 漏追踪（Missed Trace）** | `audit_equation_characterizes_unreachable_cycles`（`:5863`）、`missed_box_penetration_implies_strict_imbalance`（`:5923`）、`missed_deferred_handle_implies_strict_imbalance`（`:5893`）、`computeMarkSet_sound` / `computeMarkSet_complete`（`:610` / `:765`） | 正例：`GCA-06`（复合根重边）、`GCA-07`–`GCA-10`（跨堆 `UniqueBox` 环/嵌套盒/链/复合盒）、`GCA-11`（`next/03 §13.3` `Live` 跨界句柄环）、`GCA-12`（`Deferred` 句柄环）、`GCA-13`（`Deferred` 经盒可达）、`GCA-24`（白对象所属 `Live` 句柄保活且不计入 `internalInDeg`）；漏追踪负例：`GCA-16`、`GCA-17`、`GCA-18`（`omit_box_penetration`） |
| **4. 漏拆边（Missed Detach）** | `rc_step_preserves_cross_domain_indegree`（`:5856`，含 `Step.fallbackSweep` 步进守恒）、`fallback_sweep_surviving_rc_pos`（`:5996`） | `GCA-01`–`GCA-04`、`GCA-07`、`GCA-08`、`GCA-24`（含 `GCA-03` 的 `W → M` 跨界拆边边界：`survivingMinRcAfterDetach = 1`） |

### 1.4 失败关闭防线（FC1–FC8）精确落点核对表

| 编号 | 实际落点（`文件:行号`） | 核对结论 |
| :-: | :--- | :--- |
| **FC1** | [`formal/JennyCore/GcCycleAudit.lean:1-7691`](../../../formal/JennyCore/GcCycleAudit.lean#L1-L7691)、[`formal/JennyCore.lean:8`](../../../formal/JennyCore.lean#L8)、[`formal/tools/audit_axioms.lean:37-69`](../../../formal/tools/audit_axioms.lean#L37-L69) | 已闭环：`X1` 0 违例、`X2` 0 警告、`X4` 223/223 定理一一对应且公理闭包在白名单内（含 B2 32 条公开定理） |
| **FC2** | [`formal/Main.lean:185-189`](../../../formal/Main.lean#L185-L189) | 已闭环：未知参数退出码 `1`，`--dump-gc-cycle-cases` 直接输出确定性 JSON（无时间戳/路径） |
| **FC3** | [`formal/JennyCore/GcCycleAudit.lean:7460-7541`](../../../formal/JennyCore/GcCycleAudit.lean#L7460-L7541)（`all_vector_states_reachable`、`gcCycleProbes` / `gcCycleProbes_ok`）与 [`formal/Main.lean:158-174`](../../../formal/Main.lean#L158-L174) | 已闭环：全部 24 条向量状态均由 `BuildOp` 步进构造或已证见证给出，由公开定理 `all_vector_states_reachable`（经 `X4` 审计）+ `checkHeapInvB`（经 `gcCycleProbes_ok : rfl` 与 `X3` `B2 24/24 PROBES PASSED`）双重机器锁定 |
| **FC4** | [`tools/lib/formal_vectors.ts:18-21`](../../../tools/lib/formal_vectors.ts#L18-L21)、[`tools/formal_check.ts:41,61`](../../../tools/formal_check.ts#L41)、[`tools/preflight.ts:53,434`](../../../tools/preflight.ts#L53) | 已闭环：单一真值源零手抄副本，两处同源消费 |
| **FC5** | [`tools/preflight.ts:451-462`](../../../tools/preflight.ts#L451-L462) | 已闭环：按完整相对路径 `rel = f.slice(FORMAL_VECTOR_PATHS.length)` 查 `LEAN_VECTOR_SET`，`formal/vectors/sub/f1_predicates.json` 归 `tlaVec` 并由 `case12` 实测覆盖 |
| **FC6** | [`tools/preflight.ts:53-54`](../../../tools/preflight.ts#L53-L54) | 已闭环：`preflight.ts` 仅从 `./lib/formal_vectors.ts` 运行期导入，继续只 `import type` 自 `./formal_check.ts`，通过 `orchestrator_v1_1_test.ts` 8g 与 `case12` `FORMAL_STUB` 测试 |
| **FC7** | [`tools/formal_check.ts:792-797,869-900,1116-1130`](../../../tools/formal_check.ts#L869-L900) | 已闭环：`X5` 与 `sync` 自动遍历 `LEAN_VECTOR_EXPORTS` 两项向量，单字节差异即 FAIL（`[T-F5]` 实测） |
| **FC8** | [`formal/JennyCore/GcCycleAudit.lean:6616-6880`](../../../formal/JennyCore/GcCycleAudit.lean#L6616-L6880)（6 条反例定理 + 5 条 `ReachableState` 见证证明）及下文 §1.5 临时变异实测 | 已闭环：`rcField` 严格局部增量维护，6 条反例入库经 `X4` 审计，4 刀临时变异 4/4 被 `lake build` 击杀 |

### 1.5 非同义反复自证与临时变异实测（M7）

1. **入库且经 `X4` 审计的 6 条反例定理（全部自带 `ReachableState` 步进见证）：**
   - `unroot_after_drop_necessary_bulk`（`:6639`，见证 `scopeBulkWitness_reachable` `:6623`）
   - `unroot_after_drop_necessary_single`（`:6687`，见证 `scopeSingleCompWitness_reachable` `:6670`）
   - `counterexample_omit_deferred_handle_imbalance`（`:6776`，见证 `deferredHandleWitness_reachable` `:6752`）
   - `counterexample_omit_box_penetration_imbalance`（`:6809`，见证 `boxPenetrationWitness_reachable` `:6797`）
   - `counterexample_omit_root_imbalance`（`:6824`，见证 `scopeBulkWitness_reachable` `:6623`）
   - `counterexample_overmark_breaks_audit_iff`（`:6865`，见证 `unreachableTwoCycle_reachable` `:6846`）
2. **独立临时副本 4 刀非同义反复变异实测（仅在 `/tmp` 副本上执行并已清理，未提交）：**
   - **M1（`Step.copyEdge` 去掉 `incRc`）**：`lake build` 退出码 `1`，报 3 处错误（`step_preserves_heapInv`、`unreachableTwoCycle_reachable` 失败）；
   - **M2（`detachWhiteEdges` 去掉存活对象 `- internalInDeg s W p.1` 减计）**：`lake build` 退出码 `1`，报 5 处错误（`detachWhiteEdges_preserves`、`gcCycleProbes_ok` 失败）；
   - **M3（`TraceCfg.full` 将 `traceDeferredHandles` 改为 `false`）**：`lake build` 退出码 `1`，报 8 处错误；
   - **M4（`TraceCfg.full` 将 `penetrateBoxes` 改为 `false`）**：`lake build` 退出码 `1`，报 14 处错误。

### 1.6 提交态实测验证汇总（基于提交 `bd735911`）

| 验证项 | 执行方式与范围 | 实测结果 |
| :--- | :--- | :--- |
| **形式化红线 `X1`–`X5`** | `git archive HEAD` 干净导出副本执行 `node tools/formal_check.ts check --mode lean` | **全部 PASS（退出码 `0`）**：`X1` 扫 12 个 `.lean` 文件 0 违例；`X2` 冷构建 `lake build` 退出码 0、0 warning（197.1s，23 jobs）；`X3` `F0 17/17 AND F1 103/103 F2 29/29 B2 20/20 PROBES PASSED`（0.9s）；`X4` `JennyCore.*` 9 模块 / 8415 常量 / 222 条源码公开定理 == 222 条审计登记、0 公理常量、公理闭包 ⊆ 白名单（7.1s）；`X5` `f1_predicates.json`（137,937 字节）与 `gc_cycle_audit_cases.json`（14,678 字节，20 条用例）逐字节一致 |
| **编译器全量回归（含四个 `*-check` 与 `E42`）** | 干净导出副本执行 `cd compiler && node tools/regress.ts` | **42 / 42 项通过**（总耗时 347.3s）：`E1` grammar-check、`E2` diag-check、`E3` attr-check、`E26` builtin-check 全绿；`E42` `predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)` |
| **规范目录覆盖校验** | 干净导出副本执行 `cd compiler && node tools/regress.ts --catalog` | **通过**：出处 309 个 ID，清单 309 个 ID，一致 |
| **`tools/` 类型检查** | `npm --prefix tools run typecheck` | **通过（退出码 `0`，0 错误）** |
| **`formal_check_test.ts`** | `node tools/tests/formal_check_test.ts` | **132 通过，0 失败**（含真实 worktree `formal_check.ts check --mode lean` 4.0s PASS） |
| **`preflight_hooks_tickets_test.ts`** | `JENNY_PHT_ONLY=12 node tools/tests/preflight_hooks_tickets_test.ts` | **`case12` 41 / 41 通过，0 失败**（耗时 64s；全量运行为 162/164，仅既有的无关 `case6` 失配，详见 `## 需留意事项（告知）`） |
| **`orchestrator_v1_1_test.ts`** | `node tools/tests/orchestrator_v1_1_test.ts` | **211 通过，0 失败**（含 V1.1 8g 顶层 `await` 守卫） |
| **临时克隆真实 `pre-commit` 钩子** | 独立 `/tmp` 克隆执行 `git -c core.hooksPath=tools/githooks commit` | **通过**：仅暂存 `gc_cycle_audit_cases.json` 被拒（退出码 `1`）；与 `GcCycleAudit.lean` 同批暂存放行（退出码 `0`） |
| **最终 `preflight` 门禁** | 文档收口提交后执行 `node tools/preflight.ts --task T-20261130-formal-b2-gc-cycle-audit --base develop` | 待收口提交后立即实测（结果见最终回执） |

### 1.7 台账更新

无需更新台账（本单不修改 `docs/ledger/compiler.md`、`docs/ledger/formal.md` 或任何提案状态）。

### 1.8 没做 / 交接给下游

- **不改 `compiler/`（含 `compiler/tests/runtime/`）**：消费 `formal/vectors/gc_cycle_audit_cases.json` 的 `jrt` 运行期测试（`E18`）交由 `S2.6` 实施单落地；
- **不建模 `S2.7` 域结束第 2–7 步协议**：交由 `B3` `GcTeardownK7.tla`；
- **交接给 `S2.6` 合成析构的关键契约**：复合局部按逆序逐字段析构时，每个已释放的 `gc` 字段槽必须立即置空并对 `trace_fn` 不可见（对应 `next/03 §3.2` 第 1 条、`§2.2`），从而满足定理 ③ `unroot_after_drop_sound` 的前置假设，确保后续非 `gc` 字段钩子触发收集时不会二次追踪已释放字段。

---

## 2. 返工记录（REWORK Round 1，对应验收报告 `2026-11-30_formal_b2_gc_cycle_audit_acceptance.md` §9）

- **返工代码提交：** `04af848f`（`[agy-code] fix(formal): 返工补齐 B2 向量完整 Schema、24 条步进用例与四处统一 verdict 口径`，4 个文件 `+1444 / -569`：`formal/JennyCore/GcCycleAudit.lean`、`formal/tools/audit_axioms.lean`、`formal/vectors/gc_cycle_audit_cases.json`、`formal/README.md`）。三条核心定理及其证明体保持零改动，全部返工限于 §10 向量导出、步进状态证明与文档同步。

### 2.1 返工清单（R1–R5）逐条落实

1. **R1（补齐完整向量 Schema 与 `exitPlan`）**：
   - 新增单一真值归纳类型 `AuditorVariant`（`GcCycleAudit.lean:6907`，7 种构造器：`full` / `omitShadowRoot` / `omitCompositeRoot` / `omitDeferredHandles` / `omitAllHandles` / `omitBoxPenetration` / `overmark`），同时驱动 `evalMarkFn` 求值与 JSON `auditorVariant` 导出，消除平行逻辑；
   - `AuditVectorEval` 与 `formatAuditVectorJson` 完整导出：
     - `graph`：`gcObjs[{id, rc, gcEdges}]`、`uniqueBoxes[{id, owner{kind,id}, gcEdges}]`、`handleSlots[{id, state, owner, guardCount, gcEdges}]`（所有非 `free` 表项）、`shadowRoots[{id, target, rooted}]`、`compositeRoots[{id, rooted, gcEdges}]`（全部使用逻辑名 `"gc0"` / `"box0"` / `"h0"` / `"s0"` / `"c0"`，零 `jrt` 私有字段）；
     - `auditorVariant`：精确导出 7 种变体及参数（`targetId` / `extraMarked`）；
     - `exitOrder` 与 `exitPlan`：作用域出口用例（`GCA-21`–`GCA-23`）完整导出结构化 `shadow_var` / `res_hook` / `comp_var(fields[gc_field | hook_field])` 计划；
     - `expected`：全部由 Lean 同源函数（`computeMarkSet` / `internalInDeg` / `rcFieldOf` / `classifyVerdict` / `evalSurvivingMinRcAfterDetach` / `runScopeExit`）现场算出，含 `marked`、`unmarked`、逐对象 `objects[{id, marked, rc, internalInDeg, balanced}]`、`allBalanced`、`unreachableClean`、`uEmpty`、`allMarkedReachable`、`verdict`、`imbalanced`、`survivingMinRcAfterDetach`、`scopeFaults`、`noPrematureWhiteSweep`。
   - 经 `node tools/formal_check.ts sync --mode lean` 重新生成 `formal/vectors/gc_cycle_audit_cases.json`（**30,326 字节，893 行，24 条用例**）并与 Lean 源同批提交于 `04af848f`。
2. **R2（补全选例并与第 0 步 §0.6 逐号对齐，逐条说明首轮删并理由）**：
   - `GCA-01`–`GCA-20` 与第 0 步 §0.6 完整 1 对 1 编号对齐，补回全部缺失类别：
     - `GCA-11`：`next/03 §13.3` 跨界强环 `gc0` 持 `Live h0` 且 `h0 → gc0`（`full` → `ALL_REACHABLE`）；
     - `GCA-12`：对应 `Deferred` 变体 `Deferred h0 → gc0 ↔ gc1`（`full` → `ALL_REACHABLE`）；
     - `GCA-13`：`Deferred h0 → box0 → gc0`（`Deferred` 经盒可达，`full` → `ALL_REACHABLE`）；
     - `GCA-06`：复合根重边 `c0 → [gc0, gc0]`、`gc0 → gc1`（`gc0` `rc=2`，`full` → `ALL_REACHABLE`）；
     - `GCA-17`：`omit_all_handles` 施加于 `gc0` 持 `Live h0 → gc0`（`AUDIT_IMBALANCE_DETECTED`）；
     - `GCA-20`：整环多标 `overmark(["gc0", "gc1"])` 掩盖垃圾环（`OVERMARK_MASKED_CYCLE`）；
   - `GCA-21`–`GCA-23` 覆盖定理 ③ 作用域出口三序（`dropThenUnroot`、`bulkUnrootThenDrop`、`unrootBeforeDrop` 单复合局部 `{g: gc T, f: Res}`）；
   - `GCA-24` 保留白对象所属 `Live` 句柄排除用例（不可达 `gc0 → gc0` 持 `Live h0 → gc1`，验证句柄表保活 `gc1` 且 `internalInDeg(U')` 排除句柄载荷边）。
   - **首轮（`bd735911`）旧编排中合并/升级的用例逐条说明：**
     - 首轮 `GCA-01`（单根 `s0 → gc0` 无环）：合并入 `GCA-21`（同一 `scopeBulkWitnessState` 在 `full` 下验 `ALL_REACHABLE` 并叠加 `dropThenUnroot`），`GCA-01` 恢复为第 0 步 §0.6 的不可达自环；
     - 首轮 `GCA-07`（`c0 → box0 → gc0 ↔ gc1`）：已由 `GCA-10`（`c0 → box0 → gc0` 复合经盒可达）与 `GCA-05`（`s0 → gc0 ↔ gc1` 可达环）正交覆盖，释放位置给第 0 步 §0.6 的 `GCA-07`（跨堆 `gc0 → box0 → gc0` 环）；
     - 首轮 `GCA-09`（孤立 `Deferred h0 → gc0` 无环）：升级为 `GCA-12`（`Deferred h0 → gc0 ↔ gc1`，同时覆盖 `Deferred` 根与跨界环）及 `GCA-13`（`Deferred` 经盒可达），原 `deferredHandleWitnessState` 仍保留用于反例定理 `counterexample_omit_deferred_handle_imbalance`；
     - 首轮 `GCA-14` / `GCA-15` / `GCA-16`（三类宿主 `omit_box_penetration`）：按第 0 步 §0.6 收敛为 `GCA-18`（`s0 → gc0 → box0 → gc1 ↔ gc1`，`omit_box_penetration`），盒在复合根与 `Deferred` 句柄下的正例穿透由 `GCA-10`、`GCA-13` 覆盖，且定理 `missed_box_penetration_implies_strict_imbalance` 已对全部三类宿主全称证明；
     - 首轮 `GCA-10`（白对象持 `Live` 句柄保活 `gc1`）：未删除，编号顺移至 `GCA-24` 保留。
3. **R3（四处统一 `classifyVerdict` 标签名与判定顺序，说明与确认项 4 差异）**：
   - 将 `GcCycleAudit.lean` 卷首第 6 条、`classifyVerdict`（`:6899`）、`formal/README.md §3.1` 与 JSON 顶层 `verdictRules` 四处全部统一为第 0 步 §0.6 / 确认项 4 拍板的 4 个标签名与判定优先级：
     1. `allBalanced == false` → `AUDIT_IMBALANCE_DETECTED`（含半环多标 `GCA-19`，因其 `allBalanced = false`）；
     2. `allBalanced == true && allMarkedReachable == false` → `OVERMARK_MASKED_CYCLE`（全环多标 `GCA-20`）；
     3. `allBalanced == true && allMarkedReachable == true && unreachableClean == false` → `AUDIT_IMBALANCE_DETECTED`（失败关闭兜底，定理 ② 下不可达）；
     4. `allBalanced == true && allMarkedReachable == true && unreachableClean == true && uEmpty == true` → `ALL_REACHABLE`；
     5. `allBalanced == true && allMarkedReachable == true && unreachableClean == true && uEmpty == false` → `UNREACHABLE_CYCLE_CLEAN`。
   - **与第 0 步确认项 4 的差异说明**：确认项 4 原建议三元输入 `(allBalanced, unreachableClean, uEmpty)`，实施中保留为四元输入（新增 `allMarkedReachable : Bool`），理由是对于全环过标反例 `GCA-20`（`U' = []`），三元组 `(allBalanced, unreachableClean, uEmpty) = (true, true, true)` 与真正全部可达的 `ALL_REACHABLE` 不可区分，必须引入 `allMarkedReachable` 才能在纯函数内将 `OVERMARK_MASKED_CYCLE` 与 `ALL_REACHABLE` 区分开；标签名不再使用首轮临时名（`OVERMARK_UNSOUND` / `IMBALANCE_ERROR` / `NO_UNREACHABLE_CYCLE`），已全部回归确认项 4 命名。
4. **R4（按实际 24 条用例号重写 §1.1 确认项 4 与 §1.3 C.4 对照表）**：已完成（见上文 §1.1 第 4 行与 §1.3 C.4 表，并同步进交接单 `## 完成情况汇总（返工）`）。
5. **R5（消除全部手填 `rcField` 状态并双保险机器锁定）**：
   - 彻底移除首轮 9 个手填 `rcField` 的私有状态，改为用 `BuildOp` + `execBuildOp` + `runBuildOps`（`GcCycleAudit.lean:6918-7105`）从 `HeapState.empty` 严格经 `Step` 步进构造全部向量堆状态；
   - 新增公开定理 `all_vector_states_reachable : ∀ spec ∈ gcCycleAuditVectorSpecs, ReachableState spec.state`（`GcCycleAudit.lean:7460`，登记进 `formal/tools/audit_axioms.lean:68` 并纳入 `X4` 审计），机器证明全部 24 条向量状态均从空堆经 `Step` 可达（从而由 `reachableState_heapInv` 满足全部 `HeapInv`）；
   - 同时新增可判定检查器 `checkHeapInvB`、`checkAllLiveRootedB`、`checkDestroyQueueEmptyB`（`GcCycleAudit.lean:7108-7151`）接入 `gcCycleProbes`（经 `gcCycleProbes_ok : rfl` 归约锁定，任一状态不守恒即 `lake build` 失败）。

### 2.2 返工后提交态实测汇总（基于提交 `04af848f`）

| 验证项 | 命令 | 实测结果 |
| :--- | :--- | :--- |
| **形式化红线 `X1`–`X5`** | `node tools/formal_check.ts check --mode lean` | **全部 PASS（退出码 `0`）**：`X1` 12 个 `.lean` 文件 0 违例；`X2` `lake build` 0 警告（23 jobs）；`X3` `F0 17/17 AND F1 103/103 F2 29/29 B2 24/24 PROBES PASSED`；`X4` `JennyCore.*` 9 模块 / 8711 常量 / **223 条公开定理 == 223 条审计登记**（B2 32 条）、0 公理常量、公理闭包 ⊆ 白名单（2.7s）；`X5` `f1_predicates.json`（137,937 字节）与 `gc_cycle_audit_cases.json`（**30,326 字节，24 条用例 `GCA-01`–`GCA-24`**）逐字节一致 |
| **`tools/` 类型检查** | `npm --prefix tools run typecheck` | **通过（退出码 `0`，0 错误）** |
| **`formal_check_test.ts`** | `node tools/tests/formal_check_test.ts` | **132 通过，0 失败** |
| **编译器全量回归（含四个 `*-check` 与 `E42`）** | `cd compiler && node tools/regress.ts` | **42 / 42 项通过**（耗时 333.9s，`E42` `predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`） |
| **规范目录覆盖校验** | `cd compiler && node tools/regress.ts --catalog` | **通过**（出处 309 个 ID，清单 309 个 ID，一致） |
| **最终 `preflight` 门禁** | 文档提交后执行 `node tools/preflight.ts --task T-20261130-formal-b2-gc-cycle-audit --base develop` | 待收口提交后立即实测（结果见最终回执） |

- **台账更新：** 无需更新台账（基线既有的 `case6` 锚点漂移已由验收线于 `6d52a09b` 登记为 [`D328`](../../ledger/compiler.md#d328)，本单不改动台账）。

---

## 需留意事项（告知）

1. **`S2.6` 合成析构契约（已释放 `gc` 字段槽立即对 `trace_fn` 不可见）**：定理 ③ 充分性显式依赖 `removeEdgeFromLoc` 语义——复合局部析构单个 `gc` 字段后，该字段槽在后续非 `gc` 字段钩子运行前必须已清空并对 `trace_fn` 不可见（依据 `next/03 §3.2` 第 1 条、`§2.2`）。请 `S2.6` 设计卡与实施单将该约束列为合成析构的硬不变量。
2. **定理 ③ 出口计划的覆盖边界**：`ScopeExitPlan` 建模影子槽变量、非 `gc` 资源钩子以及复合局部的 `gc` 字段与钩子字段；复合局部内嵌套的 `heap B` 盒字段与 `handle(own)` 主柄字段在 `finishCompIfEmpty` 中采取保守处理（保持复合存活入根），未被定理 ③ 直接覆盖，供 `S2.6` 合成析构评审知情。
3. **`rcField : Nat` 抽象与 `B1` 分工**：`GcCycleAudit.lean` 将 `rcField` 建模为无上界 `Nat`，抽象掉了 `u32` 溢出与回滚语义（由 `B1` `GcRcGuard.tla` 按 `next/03 §2.2` 第 5 条覆盖）。
4. **`tools/orchestrator/gates.ts:497` 自动继承新分组**：`gates.ts` 调用 `formalModeFor` 复用 `tools/preflight.ts` 的 `classifyFormalPaths`，经由 `tools/lib/formal_vectors.ts` 自动把 `gc_cycle_audit_cases.json` 归入 `lean` 轨，本单无需改动 `tools/orchestrator/`。
5. **基线既有无关测试漂移已由验收线登记为 `D328`**：`tools/tests/preflight_hooks_tickets_test.ts` `case6` 的 `INJECT_ANCHOR` 漂移与本单无关，已登记至 `D328`，本单未改动 `case6` 或 `compiler/`。

---

## 流程摩擦

无
