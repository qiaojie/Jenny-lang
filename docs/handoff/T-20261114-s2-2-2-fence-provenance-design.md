# T-20261114-s2-2-2-fence-provenance-design：`rcheck` 围栏 guard 来源的结构设计卡（只做设计）

- **来自 / 交给：** claude-acceptance → antigravity
- **分支和起点：** `S2.2`（worktree `.worktrees/jenny/S2.2`），本文档所在提交
- **必读：** [返工第 2 轮验收报告](../tests/2026-11-14_s2_2_2_batch2_rework_acceptance.md) 全文（尤其 §2 根因、§3、§6）；[探针](../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/) 与 [结果表](../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/results.tsv)；[返工单](../handoff/T-20261114-s2-2-2-batch2-rework.md) 与 [实施方日志](../log/tasks/T-20261114-s2-2-2-batch2-rework.md) §1、§4；`next/05` §4.2、§5.1、§5.2、§6（条件 4、5 与 A-12）；[实施 SOP](../rules/implementation_sop.md) §4.2；[`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §1
- **结构设计卡：** 本任务就是写设计卡（SOP §4.2 第 3 条：验收线叫停、转结构方案）
- **来由：** 用户 2026-11-14 同意叫停，转结构设计，指定由 `antigravity` 写设计文档。设计通过评审、经用户确认后，实现另派（默认 `claude-code`）。

## 背景（台账原文，已摘录，不必另查）

> **D108**：`rcheck` 围栏的 guard 带出围栏有三类写法不报 `E0227`……（第 1 轮）。状态：开放，**第 2 轮叫停转结构方案**（`44e2b1d5`～`264bebb0` 修好了第 1 轮的表，但同根因复发：来源只在 `val 名字 = …` 登记，赋值、解构、`match` / `is` / `for` 模式装进去的 guard 不报 `E0227`（只 `W0201`，加 `@safe` 零诊断），管道 `own g |> f()` 与 `own self` 接收者零诊断；裁定 2 的根对象锁对上述写法和 `if` 臂值的 guard 不加锁，`v.clear()` 零诊断；两个检查器各有一份来源定义）。
>
> **D110**：围栏锁粒度与规范不一致：`next/05` §6 条件 4 写“锁粒度 = 根对象——借字段锁整对象”，实现按路径加锁（`rcheck(s)` 里取 `s.f[i]` 后 `s.g = 5`、`s.h.clear()`、`s.h = own nv` 零诊断）。**待用户裁定**（A：按条件 4 锁根对象；B：改规范为静态按路径、运行期同步）。

**要守住的规则（用户已定，设计不得改动）：**

1. `rcheck` 围栏里产生的 guard，以及任何装着它的值，不能 `return`、不能存入围栏外已存在的位置、不能经 `own` 交给被调函数（只读传参不算）、不能被活过围栏的闭包捕获，报 `E0227`，`@safe` 不豁免（`next/05` §5.2；`own` 交出是 2026-11-14 裁定）。句柄 guard 的同类写法报 `W0201`，`@safe` 可消。
2. 围栏 guard 存活期间，同函数内对它的清单根对象做 `own` 移交、`drop`、覆写、`mut` 出借（含 `mut self` 方法）报 `E0202`；guard 死亡后解除；只读使用不受影响（`next/05` §4.2，2026-11-14 裁定）。

**验收线读到的现状（`264bebb0`，设计卡要自己复核，不要照抄）：**

| 位置 | 现状 |
| :--- | :--- |
| `decl_check.ts:2860` `interface Fence`、`:8814` 进入围栏时建 `{ roots, guards, outer }` | 围栏帧；`guards` 是名字表，`outer` 是进入围栏时 env 里的名字 |
| `decl_check.ts:6914` | 兼容判定把清单对象路径进 `borrow T` 位转成 `RcheckGuard`（产生点，带 `root` / `fields`） |
| `decl_check.ts:6809` `fenceSource`、`:6815` `mentionsFenceSource`、`:6843` `carriesFenceGuard` | 逃逸判定：节点带 `RcheckGuard`，或是 `guards` 里的名字 |
| `decl_check.ts:6858` `noteFenceBinding`，唯一调用点 `:8426`（`ValStmt` 且 `name !== null`） | 名字表只在这里写入 |
| `decl_check.ts:7283` | `own` 实参检查只在 `checkRules` 入口节点是 `CallExpr` 时做 |
| `ownership_checker.ts:944` | 绑定的 `guardSrc` 只在声明时由 `guardSources(st.init)` 求一次 |
| `ownership_checker.ts:2612` `guardSources`、`:2672` `guardLockHit`、`:1910` `checkFrozen` | 根对象锁（`fence` 来源）的判定 |
| `ownership_checker.ts:2701` `noteGuardOwnArg`、`:2708` `tailGuards`、`:2740`、`:3008` | 句柄 guard 的 `W0201`；见到 `fence` 来源就让给 `decl_check`；`tailGuards` 按 `containsGuard(tyOf(臂值))` 判断，`v[i]` 的类型是 `T`，得到空数组 |

## 要做什么

写一份结构设计卡，放 `docs/plan/archive/s2_2_2_fence_provenance_design.md`。

**设计目标：** 围栏 guard 的“来源”只有一处定义，经所有绑定写法和交出写法传递；`E0227` 的各流出点和 `E0202` 的根对象锁都读这一处。新写法（新的模式、新的语法糖）只要去糖到已覆盖的核心形态，就不用再改判定。

**验收线建议的方向**（报告 §6，请对照代码核实可行性，不可行就说明理由、给替代方案）：

- 来源作为所有权检查器里绑定状态的一部分，在去糖后的树上传递：每次绑定（含模式绑定、`for` 绑定）、赋值（整体、字段）、易主都更新；`E0227` 的流出点和根对象锁读同一状态。
- `decl_check` 只保留产生点（`RcheckGuard` 转换），删掉 `fence.guards` 名字表与 `carriesFenceGuard` 一套平行判定。
- 需要先查清的事：所有权检查器看到的树里有没有围栏的边界（“围栏外已存在的位置”怎么判）、管道和 `own self` 接收者在那里是什么形态、模式绑定与 `for` 绑定的入口在哪里、`E0227` 搬过去以后诊断位置和文案是否变化、`decl_check` 与所有权检查器的执行次序会不会让产生点信息还没写就被读。

**设计卡的四项要求（SOP §4.2，缺一不收）：**

1. **基准与现状：** 卷首写基准 `HEAD` 短哈希。每条现状断言附该提交下的 `文件:行号` 和实测输出（`node src/jenny.ts check <文件>` 的命令与结果）。不凭记忆描述；引用规范条文要逐字摘录，并写出所在文件与小节。
2. **消费方核对：** 对照架构指南 §1 的流水线逐阶段列出读写 guard 来源的位置，确认改完以后没有平行表，也没有按裸名索引的第二张表。
3. **触点清单：** grep 全仓构造或浅拷贝带 `coerce`、`guardSrc` 的节点 / 绑定的位置，逐处写保留策略。
4. **失败关闭防线清单：** 逐条编号，写明认不出的绑定写法、认不出的交出形态、来源推不出时报什么诊断或抛什么断言，不能静默放行。

**另外要写：**

- **矩阵**（实现时进 E29 或语料，验收线会逐格核对）：
  - 来源：直接取值、具名绑定、易主后的绑定；
  - **绑定写法**：`val` 名字、`var` 再赋值（整体 / 字段）、`val` 解构、`match` 臂模式、`is` 模式、`for own`、`if` / `match` 臂值；
  - 载体：裸 guard、结构体、元组、枚举、定长数组、嵌套、闭包捕获；
  - 流出点：`return`、存入围栏外绑定 / 字段 / 下标、`own` 实参（自由函数、方法、`push`）、**管道 `|>`**、**`own self` 接收者**、内层围栏流到外层；
  - 根对象锁：上述每种绑定写法 × 操作（`own`、`drop`、整体覆写、内部覆写、`mut` 实参、`mut self`）× guard 状态（存活、已 `drop`、作用域结束）；
  - 正例：只在围栏内使用、读出标量、只读传参、另一个清单对象。
  - 报告 §2 表的 15 行、`results.tsv` 里每个 ❌ 必须对应到矩阵格。
- **D110 两种取法的改动点：** 粒度只在一处决定。分别写出取 A、取 B 时改哪里，B 还要列出需要改的规范条文（§6 条件 4、§7）。不替用户选。
- **分批：** 每批改什么、怎么验证、撤回变异打哪几刀；第一批之前先把矩阵在 `264bebb0` 上跑红，写下红格数。
- **退役：** 现有 `decl_check` 的平行判定在哪一批删、删前删后用什么对比证明没有丢格；补丁指标（`patch_census`）预期怎么变。
- **待裁定项：** 一次列完，每项给建议。

## 不做什么

- **不写编译器代码**，不改规范、语料、矩阵。
- 不替用户裁定（包括 `D110`）。设计里需要改规范的地方写进待裁定项。
- 不记录任何“用户裁定”，除非它已经写在本文档或台账里；需要用户定的一律列为待裁定。
- 不在 `decl_check` 里继续按写法补登记点（比如给 `match` 模式、赋值各加一处 `noteFenceBinding`）：这就是被叫停的补丁做法。
- 不碰 `PlaceCall`、主柄位置锁、`P20-R8`、`S2.2-3` 的 `jrt`。

## 完成标准

- 设计卡四项齐全，现状断言都能在基准提交上复现（验收线会抽查每一条 `文件:行号` 和实测输出）。
- 矩阵覆盖报告 §2 全部 15 行与结果表全部 ❌。
- 交 `claude-acceptance` 评审；评审意见附在设计卡后面，修订到通过为止；之后由用户确认，再派实现。

## 完成后

1. 建任务日志 `docs/log/tasks/T-20261114-s2-2-2-fence-provenance-design.md`，在本文档末尾写“完成情况汇总”，一起提交，都带 `Agent:`、`Task:` 标记；不推送。
2. 状态只写到“自检通过，待独立评审”。告诉用户结果，下一步交 `claude-acceptance` 评审设计卡。


---

## 完成情况汇总

- **执行 Agent**：`antigravity`（2026-11-14）
- **状态**：🔎 自检通过，待独立评审
- **基准核对**：`HEAD = 067ddf4f`（分支 `S2.2`，`compiler/` 与 `docs/design/` 树与 `264bebb0` 一致）
- **交付物**：
  1. 结构设计卡：[`docs/plan/archive/s2_2_2_fence_provenance_design.md`](../plan/archive/s2_2_2_fence_provenance_design.md)
     - 满足 SOP §4.2 四项必含要求（§1 基准哈希、规范逐字引用、`文件:行号` 与实测 CLI 输出；§3 按架构指南 §1 四阶段逐模块消费方核对，确认零平行表与零裸名副表；§4 全仓 `coerce`/`BcExpr`/`Binding` 构造与浅拷贝触点保留策略；§5 编号防线清单 `FC-1`～`FC-8`）；
     - 核实并补齐验收线建议方向：将 `RcheckStmt` 从会吞掉外层状态变更的 `island` 拆为显式 `BcStmt.fence` + 水位 `fenceSeq`，在 `ownership_checker.ts` 单一 `Binding.guardSrc` 状态上打通全部绑定写法、强/弱赋值、`cloneOf`、`phiMoved`、循环回边不动点、闭包一等载体与内岛写回，统一 `E0227`/`E0202`/`W0201` 消费出口，同批删除 `decl_check.ts` 平行名字表与逃逸遍历（预期 `patch_census` `W -1`，`T +0`）；
     - §6 矩阵完整映射第 2 轮验收报告 §2 全部 15 行与 `results.tsv` 全部 22 个 `❌`（含 5 个 `safe_*`）、3 个 `待裁定`（`b01`～`b03`）及 `d06` 多叠警告；
     - §7 单列 `D110` 选项 A / B 在单一判定点 `guardLockHit` 的改动、语料 `E0202-P13.jn` 改动与规范条文改动（不替用户选）；
     - §8 给出 Batch 0（G2 先红）→ Batch 1（落地 + 退役）、`impact_scan` 零丢格证明与 4 刀撤回变异；§9 汇总待裁定项 `R1`～`R3` 并附建议。
  2. 任务日志：[`docs/log/tasks/T-20261114-s2-2-2-fence-provenance-design.md`](../log/tasks/T-20261114-s2-2-2-fence-provenance-design.md)
- **范围确认**：未改编译器代码、规范或测试语料；下一步交 `claude-acceptance` 独立评审设计卡，并请用户确认设计卡 §9 的 `R1`～`R3`。

---

## 评审意见（第 1 轮，claude-acceptance，2026-11-14）

- **结论：** ❌ 需修订。意见写在[设计卡附录 A](../plan/archive/s2_2_2_fence_provenance_design.md#附录-aclaude-acceptance-评审第-1-轮对-f65cd3a7)，共 5 项 Major、8 项 Minor；评审探针见 [`2026-11-14_s2_2_2_fence_provenance_design_review_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/)。
- **Major：**
  - M1：“围栏外”的水位规则漏掉在围栏内新建的写 guard 别名（探针 `k1`、`k4`）；
  - M2：`mask` / `uncheck` 的 `island` 也会丢掉移交，台账登记为 `D111`；
  - M3：§1.2 的输出不是原样复制的；
  - M4：Batch 1 太大，建议拆成三批；
  - M5：回边重跑缺少约束。
- **台账：** 新增 `D111`、`D112`；`k1` 并入 `D108`。
- **下一步：** `antigravity` 按附录 A 修订成 v2。正文直接改，附录 A 保持原样，v2 在其后追加“修订对照”：逐条写明怎么改的，或者为什么不改。改完再交第 2 轮评审。§9 新增的 `R4`、`R5` 和 `R1`（`D110`）一起，留给用户裁定。
- **改派（2026-11-14）：** 用户把 v2 修订改派给 `claude-code`，修订单是 [`T-20261114-s2-2-2-fence-provenance-design-v2`](./T-20261114-s2-2-2-fence-provenance-design-v2.md)，上面“下一步”里由 `antigravity` 修订的安排作废。
