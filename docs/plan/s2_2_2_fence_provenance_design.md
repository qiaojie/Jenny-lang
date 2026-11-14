# `S2.2-2` 结构设计卡：`rcheck` 围栏 guard 来源单一化与统一流分析（台账 `D108` / `D110`）

- **任务 ID**：[`T-20261114-s2-2-2-fence-provenance-design`](../handoff/T-20261114-s2-2-2-fence-provenance-design.md)
- **起草 / 评审**：`antigravity` → `claude-acceptance`（设计评审通过并经用户确认后再派编码，默认 `claude-code`）
- **分支与基准提交**：`S2.2`，基准 `HEAD = 067ddf4f`（本文档交接单提交；`compiler/` 与 `docs/design/` 树与第 2 轮被验提交 `264bebb0` 完全一致）
- **关联验收报告**：[第 2 批第 1 轮验收](../tests/2026-11-14_s2_2_2_batch2_acceptance.md)、[第 2 批返工第 2 轮验收](../tests/2026-11-14_s2_2_2_batch2_rework_acceptance.md)（[盲测探针](../tests/2026-11-14_s2_2_2_batch2_rework_probes/)、[结果表](../tests/2026-11-14_s2_2_2_batch2_rework_probes/results.tsv)）
- **合规依据**：[实施 SOP](../rules/implementation_sop.md) §4.1、§4.2 第 3 条；[编译器架构图纸](../rules/compiler_architecture_guide.md) §1
- **状态**：🔎 自检通过，待独立评审（`v1`）

---

## 1. 基准定位、规范条文与现状实测（SOP §4.2 第 1 项）

### 1.1 规范依据（逐字摘录）

以下条文均摘自 `067ddf4f` 提交态的现行/候选规范原文，实现与矩阵严格以此为准，不臆造、不自行折中：

1. **围栏取读借用与产生路径** —— [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../design/specs/next/05_handle_and_runtime_borrow.md) §5.1 第 2 条（`:399–401`）：
   > - **围栏内取 guard 的形态**：对清单内对象的下标、字段访问与只读方法调用，在围栏内产生运行期**读**借用，绑定须写明 `borrow T`（声明处类型可见本就要求标注）；
   > - **围栏内取 guard 的路径（S2.2-2 实现口径）**：清单对象的**下标与字段路径**（`v[i]`、`v.f`、`v.f[i].g`）进 `borrow T` 位时产生读借用；清单对象上的**只读方法调用**（上一条也提到）规范没有写出它的返回类型怎样变成 guard，检查器不识别，落到普通兼容判定（`borrow T` 位置收到裸值报 `E0345`，失败关闭）——**待用户裁定**，裁定前不自行补规则；
   > - **只允许读借用**（2026-10-25 用户裁定：运行期借用是逃生手段，不宜添加过多特性）：`rcheck` 内不产生 `borrow(mut) T`（绑定写成 `borrow(mut) T` 报 `E0326`），普通对象的修改走静态 `mut`；因此本通道计数只有读者，读者之间不冲突，只剩根对象的析构、`own` 移交、`mut` 改写与存活 guard 的冲突（§3.1 第 3 条、§7）。

2. **围栏 guard 禁出围栏与句柄 guard 逃逸警告** —— [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../design/specs/next/05_handle_and_runtime_borrow.md) §5.2（`:416–417`）：
   > - **逃逸即默认警告**：guard 被 `return` / 存入堆或更长寿的树形结构（非树存储直接拒绝，§5.3）/ **被闭包捕获 / 跨越 `.await` 存活于续体帧**（后两种 2026-10-25 补明，用户：“闭包和 continuation 中 borrow 也会跨越围栏”）即触发默认警告 **`W0201_GUARD_ESCAPE`**（2026-10-28 定码）——这是有意的表达力红利（方案 §8.3）：现行 `E0203`/`E0207` 的硬拒绝变为「运行期检查 + 可观测成本」，非词法借用首次可表示。
   > - **`rcheck` guard 不得逃逸出围栏块**（2026-10-28 落地，M-K3-08；core/00 A9、A10）：`rcheck` 产出的普通对象 guard（以及任何装着它的值：结构体、元组、枚举、数组、捕获它的闭包）被 `return`、存入围栏外的位置、经 `own` 实参交给被调函数（自由函数、方法、内建容器方法；被调方把它存到哪里调用方看不到，2026-11-14 用户裁定；只读传参不算）、被围栏外存活的闭包捕获，报 **`E0227_RCHECK_GUARD_ESCAPES_FENCE`**，`@safe` 不豁免——普通对象的计数槽是函数内的编译期槽位（§7），guard 离开围栏后调用方的析构、`own`、`mut` 看不到它。需要跨函数或入容器持有时改用 `handle T`。上面的逃逸警告只适用于句柄 guard；

3. **围栏 guard 存活期内对清单根对象的冲突操作** —— [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../design/specs/next/05_handle_and_runtime_borrow.md) §4.2（`:371`）与 §3.5 第 6 条对照（`:315`）：
   > - **围栏 guard 存活期内对清单根对象的冲突操作（2026-11-14 用户裁定，依据本条与 §6 A-12）**：`rcheck` 取出的 guard 存活期间，同函数内对它的根对象（或持有前缀、内部，锁粒度是根对象，§6 条件 4）做 `own` 移交、`drop`、整体 / 内部覆写、`mut` 出借（含 `mut self` 方法，如 `v.clear()`、`v.push(…)`）静态报 `E0202`。这里 `mut` 也拦，与主柄位置锁（§3.5 第 6 条：不拦 `mut`）不同——普通对象通道的 `mut` 可能搬移缓冲区使 guard 悬垂；guard 死亡（作用域出口、`drop g`、易主）后解除，只读使用不受影响。

4. **健全性条件 4、条件 5、A-12 与计数三通道** —— [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../design/specs/next/05_handle_and_runtime_borrow.md) §6（`:472–475`）与 §7（`:487`、`:499–502`）：
   > 4. **锁粒度 = 根对象**——借字段锁整对象（保守但简单）；锁定期禁销毁、禁 `own` 移动（移动使 guard 指针悬垂）、禁 `mut` 改写。
   > 5. **层间相干性**（[core/00](../design/specs/core/00_memory_model.md) A15 判定分层的实例，2026-10-28 M-AX-03）——静态知识存在处不许 fallback：对处于静态 `Frozen`/`MutBorrowed` 的对象申请冲突的运行期借用仍是**编译错误**；运行期借用只在静态知识缺席处启用（动态下标、擦除载荷、词法外逃逸）。该条件同时是免误报条件（§3.2）。
   >
   > **编译错误与运行期检查的边界**（A-12，2026-10-25）：**guard 的 Live 词法可判的冲突（同函数内对同源绑定 `own` / `mut` / `drop`）一律编译错误；仅别名不确定或 guard 逃逸出词法可判范围的冲突归运行期。**
   >
   > | **栈绑定** | **编译期槽位**：函数内部分配决策加隐式计数槽，无跨模块可见性 |
   >
   > **冲突操作的运行期检查**（2026-10-25，台账 H-3，L0）：guard 存活期间，被借根对象的**销毁、`own` 移交、`mut` 改写**均为冲突（健全性条件 4）。……此时由这些操作**在运行期检查根对象的计数**，冲突为可恢复级故障 `RUNTIME_BORROW_VIOLATION`……**各模块编译产物记录本模块对哪些类型执行运行期借用**（推导诊断事实，core/04 §5.1），跨模块汇总得到“运行期借用类型集”；集合外类型的析构、移交、`mut` 改写不做检查，不收全民税。

5. **诊断码注册表真值源** —— [`docs/design/specs/next/08_diagnostics_registry.md`](../design/specs/next/08_diagnostics_registry.md) §2（`:53`、`:75`、`:101`、`:153`）：
   > - `E0202`（`:53`）：`… rcheck 围栏 guard 变体（2026-11-14 裁定）：guard 存活期内对清单根对象 own 移交 / drop / 覆写 / mut 出借（含 mut self 方法）`
   > - `E0227`（`:75`）：`rcheck 产出的普通对象 guard（或装着它的结构体 / 元组 / 枚举 / 数组 / 捕获它的闭包）被 return、存入围栏外的位置、经 own 实参交给被调函数（2026-11-14 裁定）或被围栏外存活的闭包捕获；@safe 不豁免`
   > - `E0326`（`:101`）：`rcheck 围栏内把借用绑定写成 borrow(mut) T（围栏只产生读借用，2026-10-25）；mut g: borrow T 形参的写授权问题报 E0106（P20-R8），不归本码`
   > - `W0201`（`:153`）：`句柄 guard（经弱柄、临时、函数返回等无法词法判定主柄位置的 guard；主柄位置锁能判的走 E0202）被 return、存入更长寿的树形结构、经 own 实参交给被调函数（2026-11-14 裁定）、被闭包捕获或跨 .await 存活；@safe("…") 消警。rcheck guard 逃出围栏块是错误 E0227`

---

### 1.2 基准 `HEAD = 067ddf4f` 现状代码核实与活体实测

逐项复核 `067ddf4f` 代码，当前围栏 guard 的来源定义、传递和消费分裂在**两个检查器、两套数据结构**里：

| 机制分块 | `067ddf4f` 精确位置 | 现状行为与结构缺陷 |
| :--- | :--- | :--- |
| 围栏栈与平行名字表 | [`compiler/src/verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) `:2853`、`interface Fence` (`:2860–2864`)、`RcheckStmt` (`:8807–8819`) | 进入围栏压入 `{ roots, guards: new Set(), outer: new Set(env.keys()) }`；其中 `guards` 是**按裸变量名索引的第二张平行表**，`outer` 是按裸名记录的围栏外名字集；闭包入口 `:8033` 将 `fences` 置 `undefined` |
| 产生点（`RcheckGuard` 转换） | [`compiler/src/verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) `fenceRootInfo` (`:6781–6803`)、`leafCompat` (`:6903–6918`) | 清单对象的下标/字段路径进入 `borrow T` 位时，`:6914` 通过 `effect` 在叶子 `Expr.coerce` 末尾追加 `{ kind: "RcheckGuard", to: wg, root: fr.root, fields: fr.fields }`（若写成 `borrow(mut) T` 在 `:6907` 报 `E0326`） |
| 第 1 套来源与逃逸判定（`decl_check`） | [`compiler/src/verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) `fenceSource` (`:6809–6813`)、`mentionsFenceSource` (`:6815–6828`)、`carriesFenceGuard` (`:6843–6856`)、`noteFenceBinding` (`:6858–6864`) | `noteFenceBinding` **全仓唯一调用点在 `:8426`**（`ValStmt` 且 `name !== null`）；`AssignStmt`、解构 `ValStmt` (`pat !== null`)、`match` 臂、`is` 模式、`for own` 均不登记。流出点只在 3 个表层语法位检查：`checkFenceOwnArgs` (`:6866–6873`，只在 `:7283` `e.kind === "CallExpr"` 且 `a.mode === "own"` 时调)、`AssignStmt` (`:8580–8583`)、`ReturnStmt` (`:8600–8602`) |
| `RcheckStmt` 去糖到 `borrow_cfg` | [`compiler/src/verify/borrow_cfg/build.ts`](../../compiler/src/verify/borrow_cfg/build.ts) `:964–970`；[`compiler/src/verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts) `island` (`:781–795`) | `RcheckStmt` 与 `MaskStmt`、`UncheckStmt` 合用 `:964–970`，降成 `{ kind: "island", body }`！这带来两个隐藏缺陷：① `ownership_checker` 看不到围栏边界与围栏入口 `seq` 水位；② `island()` 在 `:785` 克隆 `savedStack`、`:788` 清空 `this.loops = []`、`:792` 退出时把 `this.stack = savedStack` **整栈还原**，导致围栏内对外层绑定的 `own`/`drop` 移动与 `guardSrc` 更新在出围栏后被丢弃，且围栏内的 `break`/`continue` 看不到外层循环 |
| 第 2 套来源与根对象锁（`ownership_checker`） | [`compiler/src/verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts) `checkBind` (`:871–908`、`:932–945`)、`guardSources` (`:2612–2669`)、`guardLockHit` (`:2672–2688`)、`tailGuards` (`:2708–2710`) | ① `guardSrc` 只在 `:944`（`st.borrow === null` 且 `containsGuard(model, ty)`）求一次；模式/`for` 分支（`:871–908`）、`checkAssign`（`:963–1080`）、`cloneOf`（`:563–572`）、`phiMoved`（`:615–637`）、闭包 `capBinds`（`:3092–3105`）全不写/不传递 `guardSrc`；② `tyOf(e)`（`:855–858`）只读 `e.src.ty`（转换前的 `T`）而不看 `RcheckGuard` 的目标类型 `borrow T`，导致 `tailGuards(v[i])`（`:2709`）返回 `[]`；③ `guardSources` 缺 `closure`、`field`、`index`、`coalesce`、`seq(op="??")`、`CatchExpr` 成功路径，落入 `default:` 退化成 `[GUARD_OTHER]` 或 `[]`，丢失 `"fence"` 身份；④ `noteGuardOwnArg`（`:2703`）、`guardFlowOut`（`:2740`）、闭包捕获（`:3008`）见到 `"fence"` 主动让路给 `decl_check`，而 `checkReceiver` 的 `mode === "own"` 分支（`:2763–2774`）对载体根本没调 `noteGuardOwnArg`；⑤ `guardLockHit`（`:2681–2683`）按 `src.fields` 前缀/扩展匹配，形成按字段路径加锁而非根对象加锁（`D110`） |

在基准提交 `067ddf4f` 上执行实测命令及逐字输出核验如下：

1. **赋值 / 解构 / `match` / `is` / `for own` 逃逸漏报 `E0227`，加 `@safe` 后零诊断**：
   ```text
   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/a02_assign_then_store.jn
   docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/a02_assign_then_store.jn:8:3: warning [W0201_GUARD_ESCAPE] guard 被存入比它更长寿的位置 s：它的寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
   check：通过（0 错误，1 警告）。

   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/safe_a02_assign_then_store.jn
   check：零诊断通过。

   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/a05_val_struct_pattern.jn
   docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/a05_val_struct_pattern.jn:7:3: warning [W0201_GUARD_ESCAPE] guard 被存入比它更长寿的位置 s：它的寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
   check：通过（0 错误，1 警告）。

   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/d01_match_direct_ownarg.jn
   docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/d01_match_direct_ownarg.jn:6:26: warning [W0201_GUARD_ESCAPE] guard 经 own 实参交给被调函数：它存到哪里调用方看不到，寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
   check：通过（0 错误，1 警告）。

   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/d12_is_direct.jn
   docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/d12_is_direct.jn:5:91: warning [W0201_GUARD_ESCAPE] guard 被存入比它更长寿的位置 s：它的寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
   check：通过（0 错误，1 警告）。

   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/a09_for_own.jn
   docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/a09_for_own.jn:7:33: warning [W0201_GUARD_ESCAPE] guard 经 own 实参交给被调函数：它存到哪里调用方看不到，寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
   check：通过（0 错误，1 警告）。
   ```
   同因漏报还有 `a03_assign_then_ownarg.jn`（`:8:9 W0201`）、`a04_assign_then_return.jn`（`:8:12 W0201`）、`a06_match_bind.jn`（`:7:22 W0201`）、`d15_struct_field_assign_reg.jn`（`:7:12 W0201`），加 `@safe` 变体 `safe_a05_val_struct_pattern.jn`、`safe_d01.jn` 均为 `check：零诊断通过。`。

2. **管道 `own g |> sinkg()` 与 `own self` 接收者 `w.put(mut acc)` 逃逸漏报 `E0227`**：
   ```text
   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/a11_pipe_own.jn
   check：零诊断通过。

   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/d03_pipe_own_then_use.jn
   docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/d03_pipe_own_then_use.jn:7:10: error [E0201_USE_AFTER_OWN] 绑定 g 已移交，不能再复制
     --> 提示：避免在移交后继续使用该变量，或在移交前显式克隆数据。
   check：发现 1 个错误。

   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/a10_own_self_recv.jn
   docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/a10_own_self_recv.jn:6:69: warning [W0201_GUARD_ESCAPE] guard 经 own 实参交给被调函数：它存到哪里调用方看不到，寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
   check：通过（0 错误，1 警告）。
   ```
   注：`a10_own_self_recv.jn:6:69` 的唯一警告在被调方法 `Hold.put` 内部的 `acc.push(own self)` 上，调用方 `f` 内的 `w.put(mut acc)` 完全零诊断。

3. **根对象锁漏报 `E0202`、两检查器来源分歧多叠 `W0201`、以及 `D110` 路径锁现状**：
   ```text
   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/b04_assign_reg_lock.jn
   check：零诊断通过。

   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/b14_if_arm_guard.jn
   check：零诊断通过。

   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/d06_if_arm_escape.jn
   docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/d06_if_arm_escape.jn:6:3: warning [W0201_GUARD_ESCAPE] guard 被存入比它更长寿的位置 s：它的寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
   docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/d06_if_arm_escape.jn:6:3: error [E0227_RCHECK_GUARD_ESCAPES_FENCE] `rcheck` 围栏内取出的 guard 不能存入围栏外的位置 `s`（离开围栏后它的计数槽已无人负责；`@safe` 不豁免，next/05 §5.2）
     --> 提示：`rcheck` 产出的普通对象 guard（以及装着它的结构体 / 元组 / 枚举 / 数组、捕获它的闭包）不能离开围栏（不能 `return`、存入围栏外的位置、经 `own` 实参交给被调函数，也不能被围栏外存活的闭包捕获，`@safe` 不豁免）。需要跨函数或入容器持有时改用 `handle T`。
   check：发现 1 个错误，1 个警告。

   $ node compiler/src/jenny.ts check docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/b01_disjoint_field_write.jn
   check：零诊断通过。
   ```
   同因漏锁 `d02_match_direct_lock.jn`、`d10_val_pattern_lock.jn`、`d11_for_own_lock.jn` 实测均为 `check：零诊断通过。`；`b02_disjoint_field_mut.jn`、`b03_disjoint_field_overwrite.jn` 实测均为 `check：零诊断通过。`。

4. **基准补丁指标（`python docs/tests/patch_census.py compiler`，于 `067ddf4f` 实测）**：
   - 全仓总计：`S=49, F=21, T=6, R=262, W=102, K=35, G=9`
   - 涉及文件基线：`verify/decl_check.ts`（`S=5, F=3, T=4, R=134, W=33, K=0, G=6`）、`verify/ownership_checker.ts`（`S=12, F=6, T=1, R=11, W=11, K=21, G=0`）、`verify/borrow_cfg/build.ts`（`S=12, F=1, T=1, R=2, W=14, K=0, G=1`）。

---

### 1.3 交接单五项前置核查结论

针对交接单要求先行核实的 5 个关键架构问题，逐源码查证结论如下（**验收线建议方向完全可行，且可顺手修掉 `RcheckStmt → island` 克隆丢状态的隐患**）：

1. **`decl_check` 与 `ownership_checker` 的执行次序是否保证产生点已写入？**
   - **结论：严格保证。** [`compiler/src/core/lower.ts`](../../compiler/src/core/lower.ts) `:21, 99` 的 `coreOf(file)` 用 `WeakMap<Surface.ModuleFile, Core.ModuleFile>` 记忆化同一批 Core AST 对象引用。在 [`compiler/src/sema/check.ts`](../../compiler/src/sema/check.ts) `:133–148` 中，`checkDeclRules` 在 `:133` 先运行并将 `ty` 与 `coerce`（含 `RcheckGuard`，[`decl_check.ts:6914`](../../compiler/src/verify/decl_check.ts#L6914)）写到同一棵 Core `Expr` 上；`buildBorrowCfg` 与 `checkOwnership` 在 `:148` 后运行，并通过 [`borrow_cfg/build.ts:472–475`](../../compiler/src/verify/borrow_cfg/build.ts#L472-L475) 的 `b.src = e` 直接持有该 Core `Expr`。
   - **唯一旁路核查**：[`sema/check.ts:120`](../../compiler/src/sema/check.ts#L120) 为跨模块依赖实现文件 `depImpl` 单独跑一遍 `checkOwnership` 以提取返回视图摘要 `FlowImpl`，其诊断全部丢弃（不并入 `diagnostics`），且 `borrow T` 满足 `¬IsView`（[`predicates.ts:300`](../../compiler/src/verify/predicates.ts#L300)）、`rcheck` guard 不能跨函数边界，故对 `FlowImpl` 零影响。
2. **所有权检查器看到的树里有没有围栏边界，“围栏外已存在的位置”怎么判？**
   - **结论：当前 `borrow_cfg/build.ts:964–970` 把 `RcheckStmt` 混同 `MaskStmt`/`UncheckStmt` 降成了 `island`，必须拆成专用的 `BcStmt` `{ kind: "fence", names, body, span }`，并在现场栈上直接走 `checkBlock`（不克隆还原外层栈！）。**
   - 进入 `fence` 语句时，在 `this.fences` 栈压入帧 `{ startSeq: this.seqCounter, rootSeqs }`（`rootSeqs` 记录每个清单名在入口处查到的 `Binding.seq`）。由于 `this.seqCounter` 在整个函数（含嵌套块与闭包）内严格单调递增，且 `RcheckStmt` 是词法块语句（不产出块尾表达式值），任何在围栏内新建的非 `mut` 形参局部绑定都有 `b.seq >= fenceSeq` 且必然在该围栏块出口或之前析构。因此，对于来源带 `fenceSeq` 的围栏 guard，目标根绑定 `dst` 属于**该围栏外的位置**当且仅当 **`(dst.isParam && dst.mode === "mut") || dst.seq < src.fenceSeq`**（`placeCall` 目标如 `h.get_mut()?.slot = ...` 不属栈帧局部，同样视为围栏外位置）。这一单行算术不变量同时覆盖外层 `mut`/`own` 形参、外层局部 `var`、外层围栏局部（嵌套围栏 `rc_nested_escape.jn`）以及闭包 `mut` 形参。
3. **管道 `|>` 与 `own self` 接收者在所有权检查器里是什么形态？**
   - **管道 `own g |> sinkg()`**：[`core/lower.ts:65–81`](../../compiler/src/core/lower.ts#L65-L81) 已将 `PipeExpr` 降级为普通 `CallExpr`，左端 `OwnExpr(g)` 填入 `args[leftIndex]`（`mode: null`，`span` 为 `e.left.span` 即 `own g`）；[`borrow_cfg/build.ts:570–579`](../../compiler/src/verify/borrow_cfg/build.ts#L570-L579) 生成 `call`；[`ownership_checker.ts:2446–2454`](../../compiler/src/verify/ownership_checker.ts#L2446-L2454) 的 `effective(arg)` 把 `{ mode: null, expr: { kind: "own" } }` 归一为 `eff.mode === "own"`，随后 `:2479` 调 `noteGuardOwnArg`。此前漏报仅仅是因为 `noteGuardOwnArg`（`:2703`）见到 `"fence"` 就返回让给 `decl_check`，而 `decl_check` 只查 `a.mode === "own"`。
   - **`own self` 接收者 `w.put(mut acc)`**：在 `borrow_cfg` 中表现为 `call.callee = { kind: "field", target: w, name: "put" }`，由 [`ownership_checker.ts:2879`](../../compiler/src/verify/ownership_checker.ts#L2879) 调 `checkReceiver(target, "own")`（`:2745–2774`）。当 `target` 是裸 guard 时 `:2755` 报 `E0211`（`next/05` §4.1）；当 `target` 是装着 guard 的载体（如 `Hold`）时，`viaGuard === null`，落入 `:2763–2774` 的 `if (mode === "own")` 分支——该分支漏调了 `noteGuardOwnArg(expr, expr.span)`！在该分支补调同一入口后，围栏载体接收者报 `E0227`、句柄载体接收者报 `W0201` 一次补齐。
4. **模式绑定与 `for` 绑定的入口在哪里？**
   - **结论：只有一处汇聚点。** `ValStmt` 解构（[`borrow_cfg/build.ts:764–770`](../../compiler/src/verify/borrow_cfg/build.ts#L764-L770)）、`MatchExpr` 臂模式（`:655–660`）、`IfExpr` / `GuardStmt` / `WhileStmt` 的 `is` 模式（`:462–469, 643, 846, 863`）与 `ForStmt` 元素绑定（`:904–942`）在 `borrow_cfg` 中**全部降级为同一种语句** `BcStmt` `{ kind: "bind", borrow: "borrow" | "consume", host, sel, init: opaque(...) }`，在 `ownership_checker.ts` 里统一进入 `checkBind` 的 `:871–908` 分支。只要在该分支从 `st.host` 提取 `guardSrc`，所有已有和未来的模式/循环语法糖一次打通。
5. **`E0227` 搬到 `ownership_checker` 后，诊断位置（`span`）与文案是否变化？**
   - **结论：完全保持一致，且消除了 `d06_if_arm_escape.jn` 等处重复叠加的虚假 `W0201`。**
     - `return`：报在 `ReturnStmt` 的 `st.span`（对 `branch` 返回值先求值填好 `armOrg`，再在 `checkReturn` 顶层发 1 条 `E0227`，不在每个分支臂尾重复发）；
     - 围栏外赋值：报在 `AssignStmt` 的 `st.span`，目标名取 `st.base`；
     - `own` 实参（含普通实参与管道左端）：报在 `arg.span`（管道 `own g |> sinkg()` 的 `arg.span` 即 `own g` 的 `span`）；
     - `own self` 载体接收者：报在接收者 `expr.span`；
     - 闭包越界逃逸：闭包本身作为一等载体（`guardSources` 对 `closure` 汇总捕获项的 `guardSrc`），当闭包被 `return`、赋给围栏外位置或经 `own` 交出时，直接在对应流出点报 `E0227`（与现有 `E0227-N3`、`rc_closure_assigned_out`、`e9_closure_direct` 的 `span` 逐字一致）。

---

## 2. 统一结构设计（单一来源 + `borrow_cfg` 状态机传递）

### 2.1 职责切分与核心不变量

```mermaid
flowchart LR
  subgraph DeclCheck["verify/decl_check.ts（仅保留产生点与类型规则）"]
    P1["RcheckStmt 清单名声明检查 (E0347)"] --> P2["leafCompat: 清单路径进 borrow T<br/>写 Expr.coerce += RcheckGuard<br/>(borrow(mut) T 报 E0326)"]
  end

  subgraph BorrowCfg["verify/borrow_cfg/build.ts"]
    P2 --> B1["RcheckStmt → BcStmt.fence(names, body)<br/>所有表达式保留 BcExpr.src = Core.Expr"]
    B1 --> B2["val/var/解构/match/is/for/管道<br/>统一降级为 bind / assign / call"]
  end

  subgraph OwnCheck["verify/ownership_checker.ts（唯一传递与唯一消费）"]
    B2 --> S1["guardSources(BcExpr)<br/>19 种 BcExpr 全分支穷尽（无 default）<br/>RcheckGuard → GuardSrc{kind:'fence', fenceSeq}"]
    S1 --> S2["Binding.guardSrc 状态流转<br/>checkBind(含模式/for) · checkAssign(强/弱更新)<br/>cloneOf · phiMoved · checkLoop 不动点 · 闭包捕获"]
    S2 --> C1["E0227 流出点统一拦截<br/>return · 围栏外赋值 · own 实参/管道/own self"]
    S2 --> C2["E0202 根对象锁统一拦截<br/>guardLockHit 读存活绑定的 guardSrc"]
    S2 --> C3["W0201 句柄逃逸警告<br/>同一出口非 fence 来源才报"]
  end
```

**三条核心不变量：**

1. **单一产生点**：全编译器只有 [`decl_check.ts:6914`](../../compiler/src/verify/decl_check.ts#L6914) 一处产生围栏 guard 标记（在叶子 `Expr.coerce` 写入 `RcheckGuard`）。`decl_check.ts` 不再维护任何 guard 名字集合，不再做任何逃逸遍历。
2. **单一来源表示与状态载体**：全编译器只有 `ownership_checker.ts` 的 `GuardSrc` 表达 guard 来源，其中围栏来源扩充一个水位字段：
   ```ts
   type GuardSrc =
     | { readonly kind: "owner" | "owner-weak"; readonly name: string; readonly seq: number; readonly fields: readonly string[] }
     | { readonly kind: "fence"; readonly name: string; readonly seq: number; readonly fields: readonly string[]; readonly fenceSeq: number }
     | { readonly kind: "other" };
   ```
   任何当前存活的值绑定（不论类型是 `borrow T`、结构体、元组、枚举、定长数组、`heap` 盒、泛型还是**闭包 `fn(...) -> ...`**），只要可能携带 guard，其 `Binding.guardSrc` 就持有对应的 `GuardSrc[]`（按 `(kind, name, seq, fields.join("."), fenceSeq)` 去重）。**全仓零平行表、零裸名索引表。**
3. **单一消费层**：`E0227`（围栏逃逸）、`E0202`（围栏根对象锁与主柄位置锁）和 `W0201`（句柄逃逸警告）全部在 `ownership_checker.ts` 同一组值流出口上按 `GuardSrc.kind` 分流：含 `kind === "fence"` 的走硬错误 `E0227`（`@safe` 不豁免），其余在非 `@safe` 下走 `W0201`（主柄词法冲突仍走既有的 `E0202`）。

---

### 2.2 `decl_check.ts` 瘦身后的最小职责

1. `interface Fence`（`:2860`）删去 `guards: Set<string>` 与 `outer: ReadonlySet<string>`，只留清单根表：
   ```ts
   interface Fence {
     readonly roots: ReadonlyMap<string, TypeExpr | undefined>;
   }
   ```
2. 保留 `RcheckStmt`（`:8807–8819`）对清单名的 `E0347` 检查、闭包入口（`:8033`）挂起 `fences: undefined`（围栏效力不跨入闭包体，`rc_in_closure_fence.jn` 继续报 `E0345`）、`fenceRootInfo`（`:6781–6803`）与 `leafCompat`（`:6903–6918`）的 `E0326` / `RcheckGuard` 写入。
3. **整段删除** `fenceSource`（`:6809–6813`）、`mentionsFenceSource`（`:6815–6828`）、`isVariantCtorCall`（`:6830–6837`，若无他处引用）、`carriesFenceGuard`（`:6843–6856`）、`noteFenceBinding`（`:6858–6864`）及其调用（`:8426`）、`checkFenceOwnArgs`（`:6866–6873`）及其调用（`:7283`）、`AssignStmt` 围栏逃逸检查（`:8578–8583`）与 `ReturnStmt` 围栏逃逸检查（`:8599–8602`）。

---

### 2.3 `borrow_cfg` 显式围栏语句 `BcStmt.fence` 与作用域水位 `fenceSeq`

1. **IR 定义（[`compiler/src/verify/borrow_cfg/ir.ts`](../../compiler/src/verify/borrow_cfg/ir.ts) `BcStmt`）**：新增变体：
   ```ts
   | { readonly kind: "fence"; readonly names: readonly string[]; readonly body: readonly BcStmt[]; readonly span: SourceSpan }
   ```
2. **构建降级（[`compiler/src/verify/borrow_cfg/build.ts`](../../compiler/src/verify/borrow_cfg/build.ts) `:964–970`）**：将 `case "RcheckStmt":` 从 `MaskStmt | UncheckStmt` 分离：
   ```ts
   case "RcheckStmt":
     return { kind: "fence", names: s.names, body: desugarBlock(s.body).stmts, span: s.span };
   ```
   （同时核查 `borrow_cfg/ir.ts` 或 `ownership_checker.ts` 内遍历 `BcStmt` 的辅助函数如 `inferredRet` 剥块循环 `:3050–3058`，确保新变体被显式处理。）
3. **检查器围栏栈（[`compiler/src/verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts)）**：
   - 在检查器实例上维护 `private fences: { readonly startSeq: number; readonly rootSeqs: ReadonlyMap<string, number> }[] = []`；
   - 执行 `case "fence":` 时：
     1. 对 `st.names` 中每个 `n`，查当前栈 `const b = this.lookup(n)`，若 `b !== null` 记入 `rootSeqs.set(n, b.seq)`；
     2. 压入 `{ startSeq: this.seqCounter, rootSeqs }`；
     3. **直接在当前 `this.stack` 上调用 `this.checkBlock(st.body)`**（推入一层普通块栈帧，出块时自动弹出围栏内局部，而对围栏外绑定的 `own`/`drop`/`guardSrc` 修改与 `break`/`continue` 全部真实生效！）；
     4. `finally` 弹出 `this.fences.pop()`。
   - **嵌套围栏归属解析**：当 `guardSources` 遇到 `RcheckGuard`（`rg.root`）时，从内向外遍历 `this.fences`（与 `decl_check.ts:6791` 完全同序），找到第一个满足 `f.rootSeqs.get(rg.root) === root.seq` 的围栏帧 `f`，取 `fenceSeq = f.startSeq`。
     - 若内层围栏 `rcheck(w)` 中取 `w[i]`，命中内层 `f_inner`（`fenceSeq = f_inner.startSeq`），存入外层围栏 `rcheck(v)` 声明的 `h`（`h.seq < f_inner.startSeq`）立即报 `E0227`（`rc_nested_escape.jn`）；
     - 若内层围栏 `rcheck(w)` 中取外层清单对象 `v[i]`（且 `w` 未重列 `v`），命中外层 `f_outer`（`fenceSeq = f_outer.startSeq`），存入外层围栏内的 `h`（`h.seq >= f_outer.startSeq`）在 `f_outer` 出口前析构，合法；存入 `f_outer` 之外的位置（`seq < f_outer.startSeq`）仍报 `E0227`。

---

### 2.4 有效类型 `effTyOf`、载体谓词与 19 分支穷尽的 `guardSources`

1. **有效类型读取 `effTyOf(e: BcExpr): CoreType | null`**：
   - 现有 `tyOf(e)`（`:855–858`）读取 `e.src.ty`，对 `v[i]` 拿到的是转换前的元素类型 `T`，丢失了 `e.src.coerce` 末尾 `RcheckGuard`（或 `NullWrap` / `ResultLift`）转换后的目标类型 `borrow T`（第 2 轮报告 §2 第 12 行根因）。
   - 新增 `effTyOf(e)`：若 `e.src?.coerce` 非空，取最后一节 `last.to` 经 `convertTypeExpr` 转换后的 `CoreType`；否则回退 `this.tyOf(e)`。
   - **`tailGuards(e)`（`:2708–2710`）改为直接调用 `this.guardSources(e)`**（不再用转换前 `containsGuard(this.tyOf(e))` 提前短路！）。

2. **载体判定分层（静态已知类型载体 vs 运行期值级闭包载体）**：
   - 名义类型、元组、数组、可空、结果、`heap` 等静态类型仍用 `containsGuard(this.model, ty)` 判定；
   - **闭包类型 `fn(...) -> ...`** 在类型语法上不写捕获清单，`containsGuard` 对 `{ kind: "closure" }` 恒为 `false`（[`borrow_cfg/types.ts:262`](../../compiler/src/verify/borrow_cfg/types.ts#L262)）；但闭包字面量及其后续绑定的 `guardSrc` 在**值级**精确记录了所捕获的 guard 来源！
   - 因此定义辅助谓词 `mayCarryGuard(ty: CoreType | null): boolean`：
     - `ty === null` 或 `hasUnknown(this.model, ty, this.curTypeParams)` → `true`（未知类型保守可携带，配合 `FC-3` 失败关闭）；
     - `ty.kind === "closure"` → `true`（闭包环境盒可捕获 guard）；
     - 其余具体类型 → `containsGuard(this.model, ty)`（如 `i64`、`bool`、`String`、`handle T`、`handle(own) T` 精确返回 `false`，读出标量 `g.v` 或 `.weak()` 绝不误染 guard 来源）。

3. **`guardSources(e: BcExpr)` 全 19 种 `BcExpr` 穷尽分派（删掉 `default:`，用 `never` 守卫）**：
   若 `e.src?.coerce` 含 `RcheckGuard`：直接返回对应的 `"fence"` `GuardSrc`（若 `lookup(rg.root)` 或围栏帧异常缺失，走 §5 `FC-1` 保守造 `{ kind: "fence", name: rg.root, seq: -1, fields: rg.fields, fenceSeq: Number.MAX_SAFE_INTEGER }`，保证任何外存/交出必报 `E0227`）。否则按 `e.kind` 穷尽处理全部 19 种节点：

   | `BcExpr.kind` | 来源计算规则 | 修复的盲区 |
   | :--- | :--- | :--- |
   | `"literal"` / `"opaque"` | `containsGuard(model, effTyOf(e)) ? [GUARD_OTHER] : []` | — |
   | `"own"` | `guardSources(e.inner)` | — |
   | `"ident"` / `"self"` | 查绑定 `b`：若 `b === null` 返回 `[]`；若 `b.guardSrc !== undefined` 返回 `[...b.guardSrc]`（**不再要求 `containsGuard(b.ty)` 为真**，从而让装着 guard 的闭包变量 `f` 保留 `guardSrc`！）；否则 `containsGuard(model, b.ty) ? [GUARD_OTHER] : []` | 闭包变量传递（`val f = fn[own g]...; return f` / `s.f = f`） |
   | `"field"` | 若 `!mayCarryGuard(effTyOf(e))` 返回 `[]`（标量投影 `g.v` 为空）；否则返回 `guardSources(e.target)` | `own w.slot`、`own pair.0` 此前落入 `default:` 退化为 `[GUARD_OTHER]` 丢掉 `"fence"` |
   | `"index"` | 若 `indexOpCall(e) !== null`（用户 `@operator("[]")` 调用），按普通调用处理：`containsGuard(model, effTyOf(e)) ? [GUARD_OTHER] : []`；否则若 `!mayCarryGuard(effTyOf(e))` 返回 `[]`；否则返回 `guardSources(e.target)` | 定长数组元素投影 `own arr[0]` 此前落入 `default:` 丢掉 `"fence"` |
   | `"struct"` / `"alloc"` | `e.fields.flatMap(f => guardSources(f))` | — |
   | `"arrlit"` | `[...e.items.flatMap(x => guardSources(x)), ...(e.fill !== null ? guardSources(e.fill) : [])]` | 补齐 `[N]borrow T { fill: v[i] }` 的 `e.fill` |
   | `"stackalloc"` | `e.fill !== null && mayCarryGuard(effTyOf(e)) ? guardSources(e.fill) : []` | 完备性（`new stack` 本已由 `E0310` 拒 `NeedsDrop`） |
   | `"seq"` | 若 `e.op === undefined`（元组字面量）返回 `e.exprs.flatMap(guardSources)`；若 `e.op === "??"`（[`borrow_cfg/build.ts:552`](../../compiler/src/verify/borrow_cfg/build.ts#L552) 空合并值表达式 `opt ?? v[i]`）返回 `e.exprs.flatMap(guardSources)`；其余算符运算：`containsGuard(model, effTyOf(e)) ? [GUARD_OTHER] : []` | 修复 `opt ?? fallback` 此前因 `e.op !== undefined` 返回 `[]` 丢失两侧 guard 来源 |
   | `"coalesce"` | `guardSources(e.left)`（[`ir.ts:83`](../../compiler/src/verify/borrow_cfg/ir.ts#L83)：`left ?? return/break/continue` 的结果值即解包后的 `left`） | 此前落入 `default:` 丢失 `"fence"` |
   | `"branch"` | 汇总各臂尾 `armOrg.get(t)?.guards ?? guardSources(t)`；**当 `e.fallthrough === true` 且 `mayCarryGuard(effTyOf(e))` 时（如 `CatchExpr` 成功直落路径，`e.cond` 即被尝试的 `T ! E` 表达式，[`borrow_cfg/build.ts:683`](../../compiler/src/verify/borrow_cfg/build.ts#L683)），并入 `guardSources(e.cond)`** | 修复 `ok_guard() catch \|e\| { ... }` 成功侧 `e.cond` 的 guard 来源遗漏 |
   | `"closure"` | 逐项汇总 `e.captures`：对 `c.init !== null` 取 `guardSources(c.init)`；对 `c.init === null` 查外层绑定 `lookup(c.name)` 的来源（优先用进入闭包求值前快照的 `capGuardSrc`） | 闭包字面量成为一等 guard 载体：围栏内调用零诊断，逃出围栏报 `E0227`，存活期锁根对象 `E0202` |
   | `"call"` | 若 `variantPayload(e.callee) !== null`（枚举变体构造 `Eg.A(v[i])`）返回 `e.args.flatMap(a => guardSources(a.expr))`；否则返回 `containsGuard(model, effTyOf(e)) ? [GUARD_OTHER] : []` | — |
   | `"unwrap"` | 主柄 `P.get()?` / `P.weak().get()?` 返回 `owner` / `owner-weak`；其余 `get` / `get_mut` 返回 `[GUARD_OTHER]`；普通 `?` / `.await` 透传 `guardSources(e.inner)` | — |
   | `"loop"` / `"iter"` | `containsGuard(model, effTyOf(e)) ? [GUARD_OTHER] : []`（`while`/`for` 在 Jenny 中为 `void` 语句，`iter fn` 非值 `E0349`） | 19 分支静态穷尽闭环 |

---

### 2.5 全绑定、再赋值、分支汇合、循环回边与闭包环境的 `guardSrc` 传递律

1. **直接声明绑定 `val` / `var`（`checkBind` `st.borrow === null`，`:909–945`）**：
   - 计算 `const srcs = this.guardSources(st.init)`（注意：**在 `consumeInit` 之前或基于绑定快照读取**，即使 `st.init` 是 `own g` 把 `g.state` 置为 `"moved"`，`ident` 读取 `b.guardSrc` 不受 `b.state` 影响，仍完整拿到 `g.guardSrc`！）；
   - 当 `srcs.length > 0 || containsGuard(this.model, ty)` 时，写入 `guardSrc: dedupGuardSrc(srcs)`（使闭包载体绑定 `val f = fn[own g]() => g.v` 与类型未知的载体绑定都能保留 `guardSrc`）。

2. **模式绑定与 `for` 绑定（`checkBind` `st.borrow === "borrow" | "consume"`，`:871–908`）**：
   - 所有解构（`val Hold { own slot } = ...`、`val (own a, b) = ...`）、`match` 臂模式（`Eg.A(own g) -> ...`、`Eg.A(g) -> ...`）、`if` / `guard` / `while` 的 `is` 模式（`if x is Eg.A(own g)`）以及 `for` 循环绑定（`for own g in own arr`、`for g in arr`）均在此创建绑定；
   - 若 `st.host !== null && this.mayCarryGuard(ty)`，令 `const hostSrcs = this.guardSources(st.host)`；当 `hostSrcs.length > 0 || containsGuard(this.model, ty)` 时，给新绑定写入 `guardSrc: dedupGuardSrc(hostSrcs)`。
   - **标量过滤自动成立**：若模式同时解构出 `val Pair { own g, n } = Pair { g: v[i], n: 1 }`，`g` 的 `ty` 是 `borrow T`（`mayCarryGuard === true`，继承 `hostSrcs`），而 `n` 的 `ty` 是 `i64`（`mayCarryGuard === false`，不挂 `guardSrc`），不会把纯标量字段误标为 guard 载体！

3. **赋值语句（`checkAssign`，`:963–1080`）的强更新与弱更新**：
   - 设右值来源为 `const rhsSrcs = this.guardSources(st.value)`：
   - **整变量直接覆写**（`b !== null && st.fields.length === 0 && !st.indexed && (st.op === undefined || st.op === "=")`）：旧值在覆写第 2 步已析构解锁（`core/02` §3.2），执行**强更新（Strong Update）**：
     - 若 `rhsSrcs.length > 0 || containsGuard(this.model, b.ty)`，令 `b.guardSrc = dedupGuardSrc(rhsSrcs)`；否则 `b.guardSrc = undefined`。
     - 推论：`var k: borrow T = v[i]; k = own p; v.clear()` 中，`k = own p` 覆写析构了旧的围栏 guard 并把 `k.guardSrc` 换成 `[GUARD_OTHER]`，其后 `v.clear()` 不误报 `E0202`；反之 `var k: borrow T = own p; k = v[i]` 把 `k.guardSrc` 强更新为 `[fence(v)]`，其后 `s.slot = own k` 报 `E0227`、`v.clear()` 报 `E0202`（修复报告 §2 第 1、2、3、11 行）！
   - **部分路径写入**（`b !== null && (st.fields.length > 0 || st.indexed)`，含 `@operator("[]=")` 容器写入如 `localVec[0] = v[i]`）：旧宿主其余槽位的 guard 可能仍存活，执行**弱更新（Weak / May-Union Update）**：
     - 当 `rhsSrcs.length > 0` 时，令 `b.guardSrc = mergeGuardSrc(b.guardSrc, rhsSrcs)`（修复报告 §2 第 3 行后半 `k.slot = v[i]` / `d15_struct_field_assign_reg.jn`）。
   - **方法接收者容器推入**（如围栏内局部 `var localAcc: Vec<Hold> = Vec.new(); localAcc.push(own Hold { slot: v[i] })`）：
     - 注意：`localAcc.push(...)` 是方法调用而非 `AssignStmt`！`next/05` §5.2 与 2026-11-14 用户裁定已明文规定：**围栏 guard 经 `own` 实参交给任何被调函数（自由函数、方法、内建容器方法如 `push`）本身即报 `E0227`**（因为被调方内部存储对调用方不可见），所以在 `localAcc.push(...)` 调用点就已经直接拦截报 `E0227`，不存在经方法调用悄悄塞进局部容器再逃逸的漏口！

4. **栈克隆 `cloneOf`（`:563–572`）与分支汇合 `phiMoved`（`:615–637`）**：
   - `cloneOf` 必须深拷贝 `guardSrc`：`...(b.guardSrc !== undefined ? { guardSrc: [...b.guardSrc] } : {})`；
   - `phiMoved` 在合并正常出口分支 `alts` 时，除合并 `state`、`origin`、`lockSrc` 外，同步对 `guardSrc` 做 **May-Union 并集归并**：若任一分支上 `ab.guardSrc` 非空（或原 `b.guardSrc` 在 `alts` 中有保留），合并去重写入 `b.guardSrc`。这样 `if cond { k = v[i] }` 单侧赋值后，汇合点之后的 `s.slot = own k` 与 `v.clear()` 均必报！

5. **循环回边不动点（`checkLoop`，`:709–779`）**：
   - 考虑循环跨迭代流转：`var k: borrow T = own p; while cond { s.slot = own k; k = v[i] }` 或 `while cond { v.clear(); k = v[i] }`。第 1 轮迭代入口处 `k` 尚无 `"fence"` 来源，第 2 轮迭代入口处 `k` 已携带上轮末尾赋入的 `"fence"` 来源！
   - 在 `checkLoop` 中：第 1 趟跑完循环体后，收集所有回边栈（fallthrough 的 `this.stack` 与 `loopCtx.continues`）对循环前已存在绑定的 `guardSrc` 增量；若存在任何绑定新增了入口栈没有的 `GuardSrc`，将该增量并入入口克隆栈并**重跑 1 趟循环体**（对同一 `(code, span, message)` 去重，避免第 1 趟已报诊断重复输出；`GuardSrc` 集合只来自本函数内有限个 `RcheckGuard`/`owner`/`GUARD_OTHER` 站点，1 趟并集即可覆盖循环体内可达回边，若仍有新增可再迭代直至稳定，上界 ≤ 函数内 guard 产生点数 + 1）。

6. **闭包捕获与内岛回写（`checkExpr` `case "closure"`，`:3001–3116`；`island`，`:781–795`）**：
   - **闭包自身作为载体保留锁**：`val f = fn[own g]() -> i64 { return g.v }` 中，虽然外层绑定 `g` 因 `own` 捕获变为 `state = "moved"`，但新绑定 `f` 是 `state = "alive"` 且 `f.guardSrc` 继承了 `g` 的 `[fence(v)]`！因此只要闭包 `f` 还活着（未 `drop`/未出作用域/未移交），`guardLockHit` 扫描 `this.stack` 时直接在存活的 `f` 上命中 `fence(v)`，其间 `v.clear()` 照常报 `E0202`！
   - **闭包体内 `capBinds`（`:3092–3105`）**：给 `capBinds` 分配单调序号 `seq: this.seqCounter++`（不再硬编码 `seq: 0`！硬编码 `0` 会让闭包内捕获绑定伪装成 `0 < fenceSeq` 的围栏外变量！），并把捕获前快照到的 `guardSrc` 赋给 `capBinds`；闭包形参 `paramBinds` 同样赋 `seq: this.seqCounter++`（保留 `isParam: true, mode: p.mode`）。
   - **闭包 `[mut box]` 写回传播**：闭包 `island` 退出还原 `savedStack` 前，对 `0 .. savedStack.length - 1` 各帧同序号绑定做 `savedB.guardSrc = mergeGuardSrc(savedB.guardSrc, innerB.guardSrc)`。若闭包体内出现 `fn[own g, mut box]() { box = Hold { slot: own g } }`，围栏内局部 `box` 在外层立即保守并入 `g` 的 `"fence"` 来源，后续 `s.slot = own box.slot`（`E0227`）与 `v.clear()`（`E0202`）一个不漏。

---

### 2.6 `E0227` 四类流出点与 `E0202` 根对象锁的统一消费规则

设辅助提取函数 `fenceSrcOf(srcs: readonly GuardSrc[]): Extract<GuardSrc, { kind: "fence" }> | null` 返回首个 `kind === "fence"` 的来源：

| 流出点 / 冲突点 | `ownership_checker.ts` 唯一拦截位置 | 触发条件 | 诊断码、`span` 与与 `W0201` 的互斥关系 |
| :--- | :--- | :--- | :--- |
| **1. `return` 带出**（含函数 `return` 与闭包体 `return`） | `checkReturn`（`:1229–1243`；对 `branch` 先跑 `:1239` 填好各臂 `armOrg`，再取 `srcs = guardSources(value)`） | `fenceSrcOf(srcs) !== null` | 报 **`E0227`** 于 `ReturnStmt` 的 `span`（文案沿用现有 `decl_check.ts:8601`）；`guardFlowOut` 见 `srcs` 含 `"fence"` 不叠 `W0201`。**注**：闭包体 `fn[own g]() -> borrow T { return own g }` 同样在此报 `E0227`，彻底堵死“借闭包返回值把来源洗白成 `GUARD_OTHER`”的旁路（见 §9 `R2`） |
| **2. 存入围栏外位置**（直接赋值、字段/下标赋值、`@operator("[]=")`、复合赋值、`placeCall`、闭包 `[mut x]` 写外层、内层围栏写外层围栏局部） | `checkAssign`（`:963` 顶部，先于 `placeCall` 与 `@operator("[]=")` 分支执行右值来源检查；为确保 `branch` 右值的 `armOrg` 已填，封装 `checkFenceAssign(st)` 在右值求值后统一判定） | `srcs = guardSources(st.value)` 中存在 `s.kind === "fence"`，且满足：`st.placeCall !== undefined` **或** `(b !== null && ((b.isParam && b.mode === "mut") || b.seq < s.fenceSeq))` | 报 **`E0227`** 于 `st.span`（目标名 `${st.base}`，文案沿用现有 `decl_check.ts:8582`）；原 `:1076` 的 `W0201` 赋值逃逸判定加 `!srcs.some(s => s.kind === "fence")`，绝不双报（修复 `d06_if_arm_escape.jn` 多报 `W0201`） |
| **3. `own` 交出给被调方**（自由函数 `own` 实参、方法 `own` 实参、容器 `push`、**管道 `own g \|> f()`**、**载体 `own self` 接收者 `w.put(...)`**、闭包调用 `f(own g)`） | `noteGuardOwnArg(e, span)`（`:2701`）：调用点为 `checkArg`（`:2479`，已含管道归一后的 `eff.mode === "own"`）**加上** `checkReceiver` 的 `mode === "own"` 分支（`:2769`，当 `viaGuard === null` 时对接收者 `expr` 调 `this.noteGuardOwnArg(expr, expr.span)`） | `srcs = guardSources(e)`：若 `fenceSrcOf(srcs) !== null` → 报 **`E0227`**；否则若 `containsGuard(model, effTyOf(e))` → 报 **`W0201`** | 报 **`E0227`** 于 `span`（实参/管道左端/接收者的 `span`，文案沿用现有 `decl_check.ts:6870`）；句柄载体接收者同时补齐缺失的 `W0201` |
| **4. 闭包捕获逃逸** | 闭包字面量在 `guardSources` 中携带所捕获的 `GuardSrc[]`：若闭包留在围栏内使用并析构，不触碰上述 1～3 任何流出点 → **零诊断**（`rc_closure_inside_ok`）；若闭包经 `return`、外存、`own` 实参（如传给 `heap fn` 包装或外层高阶接收者）离开围栏 → 自动命中上述 1～3 流出点报 **`E0227`**！同时 `:3008` 闭包捕获 `W0201` 仅对非 `"fence"` 来源触发 | 经流出点 1 / 2 / 3 自动覆盖 | 报 **`E0227`**，不叠 `W0201` |
| **5. 清单根对象冲突锁**（`own`、`drop`、整体覆写、字段/下标覆写、复合赋值、`mut` 实参、`mut self`、闭包 `[own v]`/`[mut v]` 捕获、`mut dyn` 擦除） | `guardLockHit(b, fields, forMut, viaIndex)`（`:2672`，由 `ownPlace` `:1846`、`checkAssign` `:1061`、`checkFrozen` `:1916` 统一调用） | 栈上存在 `cand.state === "alive"` 且 `cand.guardSrc` 含 `{ kind: "fence", name: b.name, seq: b.seq, ... }`（粒度由 §7 `D110` 唯一出口决定） | 报 **`E0202`**；当 `cand` 被 `drop`、被 `own` 移交且未进入新存活绑定、被非围栏值整变量覆写或离开词法块弹出栈帧后，锁立即解除 |

---

## 3. 全流水线消费方逐阶段核对（SOP §4.2 第 2 项）

对照 [`compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md) §1 的四大阶段逐模块核对，确认改完后全流水线**没有平行表，也没有按裸名索引的第二张表**，且**不新增任何模块级跨调用可变状态**（`state_reset.ts` / E37 零改动）：

| 流水线阶段 | 模块路径 | 对围栏 / guard 来源的读 / 写职责 | 平行表与裸名副表核查结论 |
| :--- | :--- | :--- | :--- |
| **阶段 1：前端解析与门禁** | [`check_file.ts`](../../compiler/src/check_file.ts)、[`frontend/lexer.ts`](../../compiler/src/frontend/lexer.ts)、[`frontend/rd_parser.ts`](../../compiler/src/frontend/rd_parser.ts) (`parseRcheckStmt` `:447`) | 只将上下文关键字 `rcheck(x, ...) { ... }` 解析为 Surface `RcheckStmt`；不接触类型与 guard 来源 | 无表 |
| **阶段 1：前端门禁与表层语法检查** | [`frontend/feature_gate.ts`](../../compiler/src/frontend/feature_gate.ts)、[`verify/syntax_checker.ts`](../../compiler/src/verify/syntax_checker.ts) | `rcheck` / `borrow` 已随 `S2.2-1` 放开 `E0109`；`syntax_checker.ts` 不接触 `RcheckStmt` 与 `coerce` | 无表 |
| **阶段 2：Core 去糖** | [`core/ast.ts`](../../compiler/src/core/ast.ts) (`Coercion` `:45–48`、`RcheckStmt` `:677`)、[`core/lower.ts`](../../compiler/src/core/lower.ts) (`coreOf` `:99`) | 定义 `Coercion` 变体 `RcheckGuard`；`lower.ts` 将 `PipeExpr` 降级为 `CallExpr`（`:65–81`），剥 `GroupExpr`，`RcheckStmt` 原样保留并由 `WeakMap` 保证全通道共享同一批节点引用 | 无表 |
| **阶段 2：名字解析** | [`resolve/module_paths.ts`](../../compiler/src/resolve/module_paths.ts)、[`resolve/resolver.ts`](../../compiler/src/resolve/resolver.ts) (`walkStmt` `:682`) | `resolver.ts` 在 `RcheckStmt` 内推块作用域遍历 `s.body`（注：`s.names` 清单名声明检查当前在 `decl_check.ts:8810`，保持现状不移动，避免影响诊断次序）；不接触 `RcheckGuard` | 无表 |
| **阶段 3a：类型良构** | [`verify/type_wellformed.ts`](../../compiler/src/verify/type_wellformed.ts)、[`verify/predicates.ts`](../../compiler/src/verify/predicates.ts) | 校验 `borrow? T`（`E0304`）、`TreeOnly` 谓词（`borrow T` → `true`）；只看静态类型，不接触值级来源 | 无表 |
| **阶段 3b：声明与双向类型检查** | [`verify/decl_check.ts`](../../compiler/src/verify/decl_check.ts) (`fenceRootInfo` `:6781`、`leafCompat` `:6903–6918`、`RcheckStmt` `:8807`) | **唯一写入产生点**：校验 `s.names` 已声明（`E0347`）、拒 `borrow(mut) T`（`E0326`）、在叶子 `Expr.coerce` 写入 `{ kind: "RcheckGuard", to, root, fields }`。**删除 `Fence.guards`、`Fence.outer`、`fenceSource`、`mentionsFenceSource`、`carriesFenceGuard`、`noteFenceBinding`、`checkFenceOwnArgs` 及 `AssignStmt`/`ReturnStmt` 围栏逃逸分支** | **平行名字表 `Fence.guards` 与 `Fence.outer` 彻底清零**；剩下的 `Fence.roots` 只是词法围栏头 `rcheck(x, y)` 自身的清单绑定对照（防内层同名重绑定冒充清单根） |
| **阶段 3c：`borrow_cfg` 构建与所有权状态机** | [`verify/borrow_cfg/ir.ts`](../../compiler/src/verify/borrow_cfg/ir.ts)、[`verify/borrow_cfg/build.ts`](../../compiler/src/verify/borrow_cfg/build.ts)、[`verify/borrow_cfg/types.ts`](../../compiler/src/verify/borrow_cfg/types.ts)、[`verify/ownership_checker.ts`](../../compiler/src/verify/ownership_checker.ts) | **唯一来源读取、传递与消费点**：`build.ts` 将 `RcheckStmt` 降为 `BcStmt.fence` 并把 Core `Expr` 挂在 `BcExpr.src`；`ownership_checker.ts` 经 `guardSources` 读取 `e.src.coerce` 的 `RcheckGuard`，在栈帧 `Binding.guardSrc`（按 `(name, seq)` 唯一身份，非裸名！）上经所有绑定、赋值、汇合、回边和闭包传递，并在同一层统一报 `E0227`、`E0202`、`W0201` | **唯一真值状态 `Binding.guardSrc`**，挂在既有词法帧 `Binding` 对象上（用单调 `seq` 区分遮蔽/重绑定，无第二张表，无裸名索引表） |
| **阶段 3d：越界证明与效果推导** | [`verify/bounds_prover.ts`](../../compiler/src/verify/bounds_prover.ts)、[`verify/effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts)、[`module/package.ts`](../../compiler/src/module/package.ts) | `bounds_prover.ts` 只关心 `uncheck` 围栏内的下标证明（`E0711`）；`effect_inferencer.ts` 推导能力标签（`E0204`）；均不读 `RcheckGuard` 或 `guardSrc` | 无表 |
| **阶段 4：参考后端与运行期（`jrt`）** | [`backend/js/gen.ts`](../../compiler/src/backend/js/gen.ts) (`:935`、`coerceExpr` `:2645`)、[`backend/js/run.ts`](../../compiler/src/backend/js/run.ts) | `gen.ts:935` 当前将 `RcheckStmt` 按块展开，`gen.ts:2645` 的 `coerceExpr` 只消费数值/字符串/`ResultLift`/`NullWrap` 转换，不读 `guardSrc`（`rcheck` 与句柄运行期借用计数属后续切片 `S2.2-3`，届时 `gen.ts` 直接读 `BcStmt.fence` / `RcheckStmt` 与 `Expr.coerce` 的唯一产生点 `RcheckGuard`，无需新表） | 无表 |

---

## 4. 全仓 `coerce` 与 `guardSrc` 构造 / 浅拷贝触点清单（SOP §4.2 第 3 项）

对 `compiler/src/` 全仓递归检索所有写入或浅拷贝（`{ ... }`）`Coercion`、Core `Expr`、`BcExpr` 及 `Binding` 的位置，逐处核实保留策略如下：

### 4.1 `Expr.coerce` 与 `Coercion` 写入 / 拷贝触点

| 文件与行号 | 代码形态 | 是否触及 `RcheckGuard` | 保留策略 |
| :--- | :--- | :--- | :--- |
| [`core/ast.ts:26, 45–48`](../../compiler/src/core/ast.ts#L26) | `ExprBase.coerce?: readonly Coercion[]`；`Coercion` 含 `RcheckGuard` | 定义处 | 保持不变 |
| [`core/lower.ts:47`](../../compiler/src/core/lower.ts#L47) | `{ ...(inner as unknown as Core.Expr), grouped: true }` | 否（在 `decl_check` 之前运行，此时尚无 `coerce`） | 安全，无需改动 |
| [`verify/decl_check.ts:4349`](../../compiler/src/verify/decl_check.ts#L4349) | `{ ...e, kind: "IdentExpr", name: c.name }` | 否（仅传给 `synth` 求枚举变体类型的临时合成节点，用完即弃，不挂入 AST） | 安全，无需改动 |
| [`verify/decl_check.ts:4753, 4762`](../../compiler/src/verify/decl_check.ts#L4753) | `probing()` 事务回滚对 `coerce` 的快照检查 | 只读校验探针事务无副作用 | 保持不变（`leafCompat:6914` 已包在 `effect(...)` 内） |
| [`verify/decl_check.ts:5905`](../../compiler/src/verify/decl_check.ts#L5905) | `compatCo` 外层可空包装：`cs.map((c) => ({ ...c, to: outer }))` | **会拷贝 `Coercion` 元素** | `{ ...c, to: outer }` 使用对象展开保留了 `c.kind`、`c.root`、`c.fields`，且将最终目标类型更新为 `outer`；`borrow? T` 本已由 `E0304` 封禁，若与 `ResultLift` 组合（`:7255` `[...(prev ?? []), { kind: "ResultLift", to }]`）同样保留前序 `RcheckGuard` 且末尾 `to` 为 `Result<borrow T, E>`（因此 §2.4 的 `effTyOf` 对 `ResultLift` 取 `ok` 分量或直接优先取 `RcheckGuard.to`！） |
| [`verify/decl_check.ts:6738, 6742, 6895, 6914, 7255, 8386`](../../compiler/src/verify/decl_check.ts#L6914) | 6 处写 `e.coerce = ...` | `:6914` 写 `RcheckGuard`；`:7255` 在既有 `prev = e.coerce` 后追加 `ResultLift`（`[...(prev ?? []), ...]`，**不覆盖**前序 `RcheckGuard`！）；其余 4 处分别为 `Deref`、字面量转换、`NullWrap`，与 `:6914` 分支互斥 | **注意细节**：因 `:7255` 会在 `return v[i]`（函数返回 `borrow T ! E`）时在 `RcheckGuard` 之后再追加一节 `{ kind: "ResultLift", to: borrow T ! E }`，`guardSources` 查 `e.src?.coerce?.find(c => c.kind === "RcheckGuard")` 不受影响，而 `effTyOf(e)` 若见 `RcheckGuard` 应直接取 `rg.to`（或剥 `Result` 的 `ok`），防止 `Result` 外壳遮住 `borrow T`！ |
| [`verify/decl_check.ts:8470, 8475`](../../compiler/src/verify/decl_check.ts#L8470) | `{ ...s.target, path: ... }` | 否（拷贝的是左值 `LValue`，非值 `Expr`） | 安全，无需改动 |

### 4.2 `BcExpr` 构造与浅拷贝触点

| 文件与行号 | 代码形态 | 是否保留 `BcExpr.src`（含 `coerce`） | 保留策略 |
| :--- | :--- | :--- | :--- |
| [`verify/borrow_cfg/build.ts:472–475`](../../compiler/src/verify/borrow_cfg/build.ts#L472-L475) | `buildBcExpr`：`b.src = e` | **主挂载点**：所有由 Core `Expr` 降级的 `BcExpr` 均在此挂载 `src = e` | **检查 `buildBcExprInner` 内手工合成的子 `BcExpr`**：① `:465` `is` 条件合成的临时 `ident`（查绑定 `guardSrc`，不靠 `src`）；② `:550` `LogicalExpr("&&"/"\|\|")`、`:552` `NullCoalesceExpr("??")` 子项 `left`/`right` 均递归调 `buildBcExpr`，保留各自 `src`；③ `:588` `OptChainExpr` 合成臂，叶子递归调 `buildBcExpr`，保留 `src` |
| [`verify/ownership_checker.ts:955–960`](../../compiler/src/verify/ownership_checker.ts#L955-L960) | `indexOpCall` 合成 `{ kind: "call", callee, args }` | 实参 `e.index` 与接收者 `e.target` 原样引用，保留各自 `src` | 安全，无需改动 |
| [`verify/ownership_checker.ts:983–985, 1014–1016`](../../compiler/src/verify/ownership_checker.ts#L983-L985) | `checkAssign` 算符重载合成接收者 `lvExpr` | 只作 `mut`/`read` 接收者位置检查，右值 `st.value` 原样传入 `checkArg`，保留 `st.value.src` | 安全，无需改动 |
| [`verify/ownership_checker.ts:2803–2816`](../../compiler/src/verify/ownership_checker.ts#L2803-L2816) | `pipeMut`：`return { ...call, args }` | `{ ...call, args }` 保留 `call.src`；未改动的实参保持原 `BcArg`，被补 `mut` 的管道实参只改 `BcArg.mode: "mut"`，`a.expr`（及其 `src`）原封未动 | 安全，无需改动 |
| [`verify/ownership_checker.ts:3022`](../../compiler/src/verify/ownership_checker.ts#L3022) | 闭包捕获检查合成 `{ kind: "ident", name: c.name, span: c.span }` | 通过 `lookup(c.name)` 读栈帧 `Binding.guardSrc`，不依赖 `ident.src` | 安全，无需改动 |

### 4.3 `Binding` 构造与拷贝触点（全仓仅在 `verify/ownership_checker.ts`，共 6 处）

| # | `ownership_checker.ts` 行号 | 位置 | `067ddf4f` 现状 | 本方案保留 / 更新策略 |
| :- | :--- | :--- | :--- | :--- |
| 1 | `:461–479`（调用点 `:516` 函数形参、`:3107` 闭包形参） | `paramBinding` | 不设 `guardSrc`（回退 `[GUARD_OTHER]`）；闭包形参 `seq` 传的是下标 `0..k-1` | 函数形参保持不变；**闭包形参 `:3107` 改为 `this.paramBinding(p, this.seqCounter++)`**，保证 `seq` 全局单调且不与外层绑定碰撞 `bindingAt(name, seq)` |
| 2 | `:563–572` | `cloneOf`（分支、循环、内岛、`coalesce` 克隆栈帧） | **丢弃了 `guardSrc`！** | **必改**：补 `...(b.guardSrc !== undefined ? { guardSrc: [...b.guardSrc] } : {})` |
| 3 | `:615–637` | `phiMoved`（`if`/`match`/`catch` 正常出口汇合） | **不合并 `guardSrc`！** | **必改**：将各正常出口 `alts` 上对应绑定的 `guardSrc` 做去重并集写回 `b.guardSrc` |
| 4 | `:871–908` | `checkBind` 模式绑定 / `for` 绑定分支（`st.borrow === "borrow" \| "consume"`） | **不设 `guardSrc`！** | **必改**：当 `st.host !== null && this.mayCarryGuard(ty)` 时，取 `hostSrcs = this.guardSources(st.host)`，非空或 `containsGuard(model, ty)` 时写入 `guardSrc` |
| 5 | `:932–945` | `checkBind` 直接 `val`/`var` 分支（`st.borrow === null`） | 仅 `containsGuard(this.model, ty)` 时写 `guardSrc` | **必改**：条件扩为 `srcs.length > 0 \|\| containsGuard(this.model, ty)`，使闭包载体绑定（`fn(...) -> ...`）与未知类型载体同样保留 `guardSrc` |
| 6 | `:3092–3105` | 闭包体内 `capBinds`（`[own x]` / `[copy x]` 环境盒内绑定） | **不设 `guardSrc`，且硬编码 `seq: 0`！** | **必改**：赋 `seq: this.seqCounter++`，并继承捕获前快照的 `guardSrc`；同时在 `island` 退出时把外层帧（`< savedStack.length`）的 `guardSrc` 增量并回 `savedStack` |

---

## 5. 编号的必做失败关闭防线清单（SOP §4.2 第 4 项）

实现阶段必须在代码中逐条落地以下防线，G4 提交态自检时在任务日志中逐号回填 `文件:行号`；欲省略任一条须先请示用户：

| 编号 | 异常 / 边界场景 | 失败关闭动作（严禁静默放行） | 落点模块 |
| :--- | :--- | :--- | :--- |
| **`FC-1`** | `BcExpr.src.coerce` 含 `RcheckGuard`，但在 `ownership_checker` 中 `this.lookup(rg.root)` 为 `null` 或 `this.fences` 中找不到匹配 `(rg.root, root.seq)` 的围栏帧 | **保守构造最严围栏来源** `{ kind: "fence", name: rg.root, seq: root?.seq ?? -1, fields: rg.fields, fenceSeq: Number.MAX_SAFE_INTEGER }`（令 `dst.seq < fenceSeq` 对一切栈绑定恒成立，任何外存 / `return` / `own` 交出必报 `E0227`），绝不退化为 `GUARD_OTHER` 或 `[]` | `verify/ownership_checker.ts` (`guardSources`) |
| **`FC-2`** | `guardSources(e: BcExpr)` 的 `switch (e.kind)` 遇到未来新增的 `BcExpr` 变体 | **删除 `default:` 分支**，在 `switch` 末尾写编译期穷尽守卫 `const _exhaustive: never = e; return _exhaustive;`，新增 IR 节点未定义来源传递规则时直接编译失败 | `verify/ownership_checker.ts` (`guardSources`) |
| **`FC-3`** | 绑定或解构目标的类型未知（`ty === null` 或 `hasUnknown(model, ty, curTypeParams)`），但初值 `st.init` 或模式宿主 `st.host` 的 `guardSources` 含 `kind === "fence"` | `mayCarryGuard(ty)` 对未知类型返回 **`true`**，照常将 `fence` 来源挂入 `Binding.guardSrc`（未知类型不能洗掉已观测到的围栏 guard 来源；若程序无前序类型错，未知类型另有 `E0348` 兜底） | `verify/ownership_checker.ts` (`mayCarryGuard`、`checkBind`、`checkAssign`) |
| **`FC-4`** | 模式绑定语句（`st.borrow === "borrow" \| "consume"`）目标类型 `containsGuard(model, ty)` 为真，但 `st.host === null` | 不允许留 `guardSrc: undefined` 静默漏检：若当前处于围栏内（`this.fences.length > 0`），保守记栈顶围栏 `{ kind: "fence", name: "", seq: -1, fields: [], fenceSeq: topFence.startSeq }`；否则记 `[GUARD_OTHER]` | `verify/ownership_checker.ts` (`checkBind`) |
| **`FC-5`** | 赋值语句 `checkAssign` 中目标根在栈上查不到（`b === null`）或目标带 `st.placeCall !== undefined`（如 `h.get_mut()?.slot = ...`），而右值 `guardSources(st.value)` 含 `kind === "fence"` | **一律视为围栏外位置**，立即在 `st.span` 报 **`E0227`**（无法证明目标属于当前围栏词法块内栈帧时，一律拒绝写入） | `verify/ownership_checker.ts` (`checkAssign`) |
| **`FC-6`** | 调用点（`checkCall` / `indexOpCall` / 算符调用）签名未知（`sig === undefined \|\| sig === null`，`:2909–2911` 兜底分支），但某个实参写成了显式 `own expr`（或管道降级出的 `{ kind: "own" }`）且 `guardSources(expr)` 含 `kind === "fence"` | 在无签名兜底循环中对 `a.mode === "own" \|\| a.expr.kind === "own"` 同样调用 `this.noteGuardOwnArg(a.expr, a.span)`，报 **`E0227`**（不能因被调函数签名推断失败就在 `@safe` 下漏掉 `E0227`，或在前序无错时放行） | `verify/ownership_checker.ts` (`checkCall`) |
| **`FC-7`** | `rcheck` 围栏内对清单对象调用只读方法进 `borrow T` 位（如 `val g: borrow T = v.first()`，`next/05` §5.1 待裁定项），或围栏内对非清单对象/闭包体内的清单名进 `borrow T` 位 | `fenceRootInfo` 只认清单对象的字段/下标链（且闭包入口挂起 `fences: undefined`），其余一律返回 `null`，落入常规类型相容判定报 **`E0345`**（返回值若类型本就是 `borrow T`，则按 `call` 走 `GUARD_OTHER` + `W0201`） | `verify/decl_check.ts` (`fenceRootInfo`、`leafCompat`) |
| **`FC-8`** | `checkStmtBody` 遇到 `BcStmt` 新变体（含新增的 `kind: "fence"`） | `checkStmtBody` 的 `switch (st.kind)` 保持全变体显式分支 + 末尾 `const _exhaustive: never = st`，禁止把 `RcheckStmt` 回退进会吞掉外层状态修改的 `island` | `verify/borrow_cfg/build.ts`、`verify/ownership_checker.ts` |

---

## 6. 验收矩阵与报告全映射

实现阶段将本节矩阵落入生成式矩阵（`E29` / 专用围栏来源矩阵脚本）与 `spec_corpus`（按 SOP §5 G2，包含带 `@safe("…")` 对照与成对加糖/去糖同构断言）。

### 6.1 维度定义（正交四维：来源 × 绑定/流转写法 × 载体 × 流出点）

- **维度 S（初始来源）**：
  - `S1`：直接取值（`v[i]`、`s.f[i]`、`s.f` 直接进入目标位）
  - `S2`：具名绑定（`val g: borrow T = v[i]`）
  - `S3`：易主后的绑定（`val g: borrow T = v[i]; val g2: borrow T = own g`）
- **维度 B（绑定与流转写法）**：
  - `B0`：无中间重绑定（表达式直通）
  - `B1`：`val` 名字绑定（`val x: C = …`）
  - `B2a`：`var` 整变量再赋值（局部先装非围栏值 `own p`，再 `k = …`）
  - `B2b`：`var` 字段 / 下标部分赋值（局部载体先装非围栏值，再 `k.slot = …` 或 `arr[0] = …`）
  - `B2c`：循环跨迭代回边赋值（`while cond { <流出或冲突>; k = v[i] }`）
  - `B3`：`val` 不可反驳解构模式（`val Hold { own slot } = …`、`val (own a, b) = …`）
  - `B4`：`match` 臂模式绑定（`match … { Eg.A(own g) -> … }` 及只读借用绑定 `Eg.A(g) -> …`）
  - `B5`：`is` 模式绑定（`if … is Eg.A(own g)`、`guard … is Eg.A(own g) else { … }`、`while … is Eg.A(own g)`）
  - `B6`：`for own` 循环元素绑定（`for own g in own arr` 及借用迭代 `for g in arr`）
  - `B7`：控制流壳臂值（`if` / `match` / `catch` 成功与恢复侧 / `??` 值合并 / `left ?? return` 解包）
- **维度 C（载体形态）**：
  - `C1`：裸 `borrow T`
  - `C2`：结构体 `Hold { slot: borrow T }`
  - `C3`：元组 `(borrow T, i64)`
  - `C4`：枚举变体 `Eg.A(borrow T)`（及 `T ! E` 结果载体）
  - `C5`：定长数组 `[2]borrow T`（列表字面量与 `fill` 字面量）
  - `C6`：多层嵌套载体（如 `Outer { inner: (Eg, [1]Hold) }`、`heap Hold`）
  - `C7`：闭包捕获载体（`fn[own g]() -> i64`、`fn[g]() -> i64`、`fn[own w]() -> i64`）
- **维度 O（越界流出点，期望均为 **`E0227`** 且加 `@safe("…")` 后仍报 **`E0227`**、不叠 `W0201`）**：
  - `O1`：函数 `return`（含直接 `return` 与 `return if/match …`）
  - `O2`：存入围栏外已存在位置（外层 `var`、外层 `mut`/`own` 形参整变量、字段 `s.slot = …`、下标 `out_arr[0] = …`、`@operator("[]=")`、`placeCall`、闭包 `[mut out]` 写外层）
  - `O3a`：`own` 实参交给自由函数（`sink(own x)`）
  - `O3b`：`own` 实参交给方法 / 内建容器方法（`acc.push(own x)`、`obj.take(own x)`）
  - `O3c`：**管道 `|>` 交出**（`own x |> sink()`、`own x |> obj.take(_)`）
  - `O3d`：**载体 `own self` 接收者交出**（`w.put(mut acc)`，其中 `fn put(own self, …)`；裸 guard 调 `own self` 仍报 `E0211`）
  - `O4`：内层围栏流向外层围栏局部（`rcheck(v) { var h = …; rcheck(w) { h.slot = w[i] } }`）
  - `O5`：闭包体内越界流出（`fn[own g]() -> borrow T { return own g }` 经闭包 `return` 洗白、或 `fn[own g](mut dst: Hold) { dst.slot = own g }` 经闭包 `mut` 形参流出）

### 6.2 `E0227` 逃逸核心矩阵格（`M-ESC-*`）

| 格号 | 组合（`S × B × C × O`） | 代表代码骨架（均置于 `rcheck(v) { … }` 内，且同步测 `@safe("ok")` 变体） | 期望诊断 |
| :--- | :--- | :--- | :--- |
| `M-ESC-01` | `S1/S2/S3 × B0/B1 × C1..C7 × O1` | 直接 / `val` / `own` 易主后裸 guard 及全部 7 类载体经 `return` 带出（含 `E0227-N1`、`E0227-N3`、第 1 轮 M1 表） | `E0227` |
| `M-ESC-02` | `S1/S2/S3 × B0/B1 × C1..C7 × O2` | 同上存入外层 `var` / `s.slot` / `out[0]` / 复合路径（含 `E0227-N2`、`a17`、`a18`、`rc_closure_assigned_out`） | `E0227` |
| `M-ESC-03` | `S1/S2/S3 × B0/B1 × C1..C7 × O3a/O3b` | 同上经自由函数 `sink(own x)`、方法、`acc.push(own x)` 交出 | `E0227` |
| `M-ESC-04` | `S1/S2 × B2a × C1/C2/C7 × O1/O2/O3a/O3b` | `var k = own p; k = v[i]`（或 `k = Hold { slot: v[i] }` / 闭包赋入 `k`）后 `return k` / `s.slot = own k` / `sinkg(own k)` / `acc.push(own k)` | `E0227` |
| `M-ESC-05` | `S1/S2 × B2b × C2/C5/C6 × O1/O2/O3b` | `var k = Hold { slot: own p }; k.slot = v[i]`（或 `arr[0] = v[i]`）后 `return k` / `s.h = own k` / `acc.push(own k)` | `E0227` |
| `M-ESC-06` | `S1 × B2c × C1/C2 × O2/O3a` | `var k = own p; while cond { s.slot = own k; k = v[i] }`（跨迭代回边传递） | `E0227` |
| `M-ESC-07` | `S1/S2 × B3 × C2/C3/C6 × O1/O2/O3a/O3c` | `val Hold { own slot } = Hold { slot: v[i] }`、元组嵌套解构后经 `return` / `s.slot = own slot` / `sinkg(own slot)` / `own slot \|> sinkg()` 流出 | `E0227` |
| `M-ESC-08` | `S1/S2 × B4 × C4/C6 × O1/O2/O3a/O3c/O3d` | `match Eg.A(v[i]) { Eg.A(own g) -> … }` 后经 `return` / 外存 / `sinkg(own g)` / 管道 / `own self` 流出 | `E0227` |
| `M-ESC-09` | `S1/S2 × B5 × C4/C6 × O1/O2/O3a` | `if Eg.A(v[i]) is Eg.A(own g) { … }` 与 `guard … is Eg.A(own g) else { … }` 绑定后外存 / `return` / `own` 实参 | `E0227` |
| `M-ESC-10` | `S1/S2 × B6 × C5/C6 × O1/O2/O3b/O3c` | `val a: [2]borrow T = [v[0], v[1]]; for own g in own a { … }` 后 `acc.push(…)` / 外存 / 管道 | `E0227` |
| `M-ESC-11` | `S1/S2 × B7 × C1/C2/C4 × O1/O2/O3a` | `if` / `match` / `catch`（含成功侧直落与恢复侧）/ `opt ?? v[i]` / `(own opt) ?? return 0` 产出值赋入 `val g` 或直通外存/`return`/`own` 实参 | `E0227`（零多余 `W0201`） |
| `M-ESC-12` | `S1/S2/S3 × B1..B6 × C1..C7 × O3c` | **管道交出全组合**：`own g \|> sinkg()`、`own Hold { slot: v[i] } \|> sinkHold()`、解构/`match` 绑定后管道交出（及交出后再读叠加 `E0201`） | `E0227`（再用加 `E0201`） |
| `M-ESC-13` | `S1/S2/S3 × B0..B6 × C2/C4 × O3d` | **载体 `own self` 接收者交出全组合**：`Hold { slot: v[i] }.put(mut acc)`、`val w = …; w.put(mut acc)`、赋值/解构/`match` 后调 `w.put(mut acc)` | 调用点 `E0227` |
| `M-ESC-14` | `S1/S2 × B1/B2a/B2b × C1/C2 × O4` | 内层 `rcheck(w)` 产生的 guard（经任意绑定写法）写入外层 `rcheck(v)` 声明的变量 `h` / `h.slot` | `E0227` |
| `M-ESC-15` | `S2 × B1/B2a × C1/C2/C7 × O5` | 围栏内闭包 `fn[own g]() -> borrow T { return own g }`、`fn[own g](mut dst: Hold) { dst.slot = own g }`、以及 `fn[own g, mut box]() { box = Hold { slot: own g } }` 后外存 `box` | `E0227` |

### 6.3 `E0202` 根对象锁矩阵（`M-LCK-*`：绑定写法 × 冲突操作 × guard 状态）

设 `v: Vec<T>`（或 `s: S`）为 `mut` / `own` 形参或局部 `var`，在 `rcheck(v)` 内测试以下组合：

- **冲突操作集 `K`**：`K1` `own v` 移交（含闭包 `[own v]`）· `K2` `drop v` · `K3` 整体覆写 `v = Vec.new()` · `K4` 内部覆写 / 复合赋值 `v[0] = …` / `v[0].n += 1` · `K5` `mut` 实参 `clear_vec(mut v)`（含闭包 `[mut v]`）· `K6` `mut self` 方法 `v.clear()` / `v.push(…)`。
- **生命周期状态 `L`**：`L1` guard 存活期（期望 **`E0202`**）· `L2` `drop g` 之后（期望 **零诊断**）· `L3` `k = own other_non_fence_guard` 整变量覆写旧围栏 guard 之后（期望 **零诊断**）· `L4` 内层块 / 围栏作用域结束之后（期望 **零诊断**）。

| 格号 | 绑定写法 × 载体 × 操作 × 状态 | 代表代码骨架 | 期望诊断 |
| :--- | :--- | :--- | :--- |
| `M-LCK-01` | `B1` (`val` 名字) × `C1..C7` × `K1..K6` × `L1` | `val g = v[i]` / `val w = Hold { slot: v[i] }` / `val f = fn[own g]() => g.v` 存活期执行 `K1..K6` | `E0202` |
| `M-LCK-02` | `B2a` (`var` 整变量再赋值) × `C1/C2` × `K1..K6` × `L1` | `var k: borrow T = own p; k = v[i]; <K1..K6>; return k.v` | `E0202` |
| `M-LCK-03` | `B2b` (`var` 字段/下标赋值) × `C2/C5` × `K1..K6` × `L1` | `var k: Hold = Hold { slot: own p }; k.slot = v[i]; <K1..K6>; return k.slot.v` | `E0202` |
| `M-LCK-04` | `B2c` (循环回边赋值) × `C1` × `K6` × `L1` | `var k: borrow T = own p; while cond { v.clear(); k = v[i] }` | `E0202` |
| `M-LCK-05` | `B3` (`val` 解构模式) × `C2/C3/C6` × `K1..K6` × `L1` | `val Hold { own slot } = Hold { slot: v[i] }; <K1..K6>; return slot.v` | `E0202` |
| `M-LCK-06` | `B4` (`match` 臂模式：`own` 与借用两种) × `C4` × `K1..K6` × `L1` | `match Eg.A(v[i]) { Eg.A(own g) -> { <K1..K6>; return g.v } … }` | `E0202` |
| `M-LCK-07` | `B5` (`is` 模式：`if is` / `guard is`) × `C4` × `K1..K6` × `L1` | `if Eg.A(v[i]) is Eg.A(own g) { <K1..K6>; return g.v }` | `E0202` |
| `M-LCK-08` | `B6` (`for own` / `for` 借用) × `C5` × `K1..K6` × `L1` | `val a: [2]borrow T = [v[0], v[1]]; for own g in own a { <K1..K6>; n += g.v }` | `E0202` |
| `M-LCK-09` | `B7` (`if` / `match` / `catch` / `??` 臂值) × `C1/C2` × `K1..K6` × `L1` | `val g: borrow T = if b { v[i] } else { v[0] }; <K1..K6>; return g.v` | `E0202` |
| `M-LCK-10` | `B1..B7` × `C1..C7` × `K1..K6` × `L2/L3/L4` | guard 显式 `drop`、被非围栏值整变量覆写或出内层块/出围栏后再执行 `v.clear()` / `own v` | 零诊断 |
| `M-LCK-11` | `D110` 同根不相交字段 `rcheck(s)` 取 `s.f[i]` 后改 `s.g` / `s.h.clear()` / `s.h = own nv` | 对应 `b01`、`b02`、`b03` 与 `E0202-P13.jn` `fn sibling` | 随 §7 用户裁定：选 A 报 `E0202`，选 B 零诊断 |

### 6.4 正例与句柄对照矩阵（`M-POS-*` / `M-HDL-*`）

| 格号 | 场景 | 期望诊断 |
| :--- | :--- | :--- |
| `M-POS-01` | 围栏内取 guard（含全部 `B1..B7` 写法与 `C1..C7` 载体），仅在围栏内读取标量字段 `g.v`、调只读方法 `v.len()`、传给只读形参 `rd(g)` / `rdHold(w)`、在围栏内调用捕获 `g` 的闭包 `f()`，标量结果 `return` 出函数 | 零诊断 |
| `M-POS-02` | `rcheck(v, w)` 取 `v[i]` 存活期间，对另一个不相交的清单根对象 `w` 执行 `w.clear()` / `own w` / `w[0] = …` | 零诊断 |
| `M-POS-03` | 围栏内新建局部 `var inner: Hold = Hold { slot: own p }; inner = Hold { slot: v[i] }`（或内层同名块遮蔽），不逃出该围栏 | 零诊断 |
| `M-POS-04` | 外层围栏 `rcheck(v)` 声明 `var h: Hold`，内层围栏 `rcheck(w)` 中把**外层清单**的 `v[i]` 赋入 `h.slot = v[i]`，在 `rcheck(v)` 内消费完 | 零诊断 |
| `M-HDL-01` | 弱柄 / 形参 guard（非围栏来源）经 `B1..B7` 绑定后走 `O1` / `O2` / `O3a..O3d`（含管道 `d04` 与载体 `own self` 接收者）：无 `@safe` 报 `W0201`，加 `@safe("…")` 零诊断 | 无 `@safe` → `W0201`；有 `@safe` → 零诊断 |

### 6.5 第 2 轮验收报告 §2 全部 15 行与 `results.tsv` 全部异常项逐格映射表

核对确认：验收报告 §2 的 **15 行**全部覆盖；[`results.tsv`](../tests/2026-11-14_s2_2_2_batch2_rework_probes/results.tsv) 中共 **22 个 `❌` 探针**（17 个基础探针 + 5 个 `safe_*` 探针）、**3 个 `待裁定` 探针**（`b01`～`b03`）及 **1 个多叠警告探针**（`d06_if_arm_escape`）全部精确映射到上表矩阵格：

| 报告 §2 行号 | `results.tsv` 探针名（含 `safe_*`） | `067ddf4f` 实测 | 修复后期望 | 对应矩阵格 | 根因收口位置 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| #1 | `a02_assign_then_store`、`safe_a02_assign_then_store` (`❌`×2) | `W0201` / `@safe` 下 `0` | `E0227` | `M-ESC-04` | `checkAssign` 强更新 `b.guardSrc` + 统一赋值流出检查 |
| #2 | `a03_assign_then_ownarg` (`❌`) | `W0201` | `E0227` | `M-ESC-04` | `checkAssign` 强更新 `b.guardSrc` + `noteGuardOwnArg` |
| #3 | `a04_assign_then_return`、`d15_struct_field_assign_reg` (`❌`×2) | `W0201` | `E0227` | `M-ESC-04`、`M-ESC-05` | `checkAssign` 整变量强更新与字段路径弱更新 `mergeGuardSrc` |
| #4 | `a05_val_struct_pattern`、`safe_a05_val_struct_pattern` (`❌`×2) | `W0201` / `@safe` 下 `0` | `E0227` | `M-ESC-07` | `checkBind` 模式分支从 `st.host` 继承 `guardSrc` |
| #5 | `a06_match_bind` (`❌`) | `W0201` | `E0227` | `M-ESC-08` | `checkBind` 模式分支从 `st.host` 继承 `guardSrc` |
| #6 | `d01_match_direct_ownarg`、`safe_d01` (`❌`×2) | `W0201` / `@safe` 下 `0` | `E0227` | `M-ESC-08` | `checkBind` 模式分支 + `noteGuardOwnArg` |
| #7 | `d12_is_direct` (`❌`) | `W0201` | `E0227` | `M-ESC-09` | `checkBind` 模式分支（`is` 与 `match` 同一去糖入口） |
| #8 | `a09_for_own` (`❌`) | `W0201` | `E0227` | `M-ESC-10` | `checkBind` `for` 分支从迭代宿主 `st.host` 继承 `guardSrc` |
| #9 | `a11_pipe_own`、`d03_pipe_own_then_use`、`safe_d03_pipe` (`❌`×3) | `0` / 仅 `E0201` / `0` | `E0227`（`d03` 为 `E0227 + E0201`） | `M-ESC-12` | 管道在 Core 已降为 `call + own`，`noteGuardOwnArg` 统一报 `E0227` |
| #10 | `a10_own_self_recv`、`safe_a10_own_self_recv` (`❌`×2) | `f` 内 `0`（仅 `put` 内 `W0201`） | `f` 内报 `E0227` | `M-ESC-13` | `checkReceiver` 的 `mode === "own"` 分支补调 `noteGuardOwnArg` |
| #11 | `b04_assign_reg_lock` (`❌`) | `0` | `E0202` | `M-LCK-02` | `checkAssign` 更新 `k.guardSrc`，`guardLockHit` 立即命中 |
| #12 | `b14_if_arm_guard` (`❌`)；附 `d06_if_arm_escape`（多报 `W0201`） | `b14` 为 `0`；`d06` 为 `E0227 + W0201` | `b14` 报 `E0202`；`d06` 仅 `E0227` | `M-LCK-09`、`M-ESC-11` | `effTyOf` 识别 `RcheckGuard` + `tailGuards` 直接调 `guardSources` |
| #13 | `d02_match_direct_lock` (`❌`) | `0` | `E0202` | `M-LCK-06` | `checkBind` 模式分支写入 `guardSrc`，`guardLockHit` 命中 |
| #14 | `d10_val_pattern_lock` (`❌`) | `0` | `E0202` | `M-LCK-05` | `checkBind` 模式分支写入 `guardSrc`，`guardLockHit` 命中 |
| #15 | `d11_for_own_lock` (`❌`) | `0` | `E0202` | `M-LCK-08` | `checkBind` `for` 分支写入 `guardSrc`，`guardLockHit` 命中 |
| §3 (`D110`) | `b01_disjoint_field_write`、`b02_disjoint_field_mut`、`b03_disjoint_field_overwrite`（`待裁定`×3） | `0` | 选 A → `E0202`；选 B → `0` | `M-LCK-11` | `guardLockHit` 单点粒度开关（§7） |

---

## 7. `D110` 围栏锁粒度两种取法的精确改动点（单点决策，不替用户选）

无论用户裁定选 A 还是选 B，**锁粒度在整个编译器中只在 [`ownership_checker.ts:2672`](../../compiler/src/verify/ownership_checker.ts#L2672) 的 `guardLockHit` 一处决定**，上游来源传递与下游 `ownPlace` / `checkAssign` / `checkFrozen` 调用点完全相同：

### 7.1 选项 A（按现行 `next/05` §6 条件 4 实现：锁整个清单根对象）

1. **编译器改动点**：
   - [`ownership_checker.ts:2680–2684`](../../compiler/src/verify/ownership_checker.ts#L2680-L2684) `guardLockHit`：当 `src.kind === "fence"` 且 `src.name === b.name && src.seq === b.seq` 时，**直接 `return cand.name`**（不论访问路径 `fields` 是根自身、被借字段前缀、被借字段内部，还是根对象上的兄弟字段 `s.g` / `s.h`！主柄位置锁 `src.kind === "owner"` 的前缀规则 `:2681` 保持原样不动）；
   - [`decl_check.ts:6794–6800`](../../compiler/src/verify/decl_check.ts#L6794-L6800) 与 [`core/ast.ts:47`](../../compiler/src/core/ast.ts#L47)：`RcheckGuard.fields` 与 `GuardSrc("fence").fields` 不再参与锁匹配，可顺手删掉 `fields` 字段让数据结构更干净。
2. **规范改动**：**零改动**（现行 `next/05` §4.2、§6 条件 4 与 §7 本就写的是“锁粒度 = 根对象——借字段锁整对象”，与 `S2.2-3` 即将实现的根对象计数槽完全一致，不会发生静态放行、运行期 `RUNTIME_BORROW_VIOLATION` 的层间相干性撕裂）。
3. **存量语料同步改动（仅 1 处）**：
   - [`compiler/tests/spec_corpus/E0202/E0202-P13.jn:2, 24–29`](../../compiler/tests/spec_corpus/E0202/E0202-P13.jn#L24-L29)：该正例文件里的 `fn sibling(mut s: S, i: i64)`（`rcheck(s)` 取 `s.f[i]` 后写 `s.h = Vec.new()`）是上一轮实施方自行加的“同一结构体的另一个字段”，与 `next/05` §6 条件 4 冲突。选 A 时从 `E0202-P13.jn` 移出 `fn sibling`（保留 `readonly`、`other`、`afterDrop`、`afterFence` 四个真正合法的正例），并将 `sibling` + 探针 `b01`、`b02`、`b03` 收编为 `E0202` 负例语料。

### 7.2 选项 B（改规范为按字段路径加锁，静态与运行期同步按路径计数）

1. **编译器改动点**：
   - `decl_check.ts:6794–6800` 保留提取 `RcheckGuard.fields`（清单根名之后、首个动态下标之前的字段段，如 `s.f[i]` 记 `["f"]`）；
   - `ownership_checker.ts:2680–2684` `guardLockHit` 保持双向路径前缀重叠判定：`fields.every((f, i) => src.fields[i] === f) || src.fields.every((f, i) => fields[i] === f)`（锁住 `s.f`、其持有前缀 `s` 及内部 `s.f.x`，放行兄弟字段 `s.g`、`s.h`）；
   - 后续 `S2.2-3` 在 `gen.ts` 与 `jrt` 实现普通对象运行期借用计数时，不能只在根变量 `s` 上挂单一计数槽，必须按被借子对象 / 字段路径定位计数载体。
2. **必须同批修订的规范条文（[`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../design/specs/next/05_handle_and_runtime_borrow.md) 共 3 处）**：
   - **§4.2 第 2 项（`:371`）**：将“同函数内对它的根对象（或持有前缀、内部，锁粒度是根对象，§6 条件 4）”改为“同函数内对被借字段路径（含其持有前缀与内部子路径，§6 条件 4；静态不相交的兄弟字段不冲突）”；
   - **§6 条件 4（`:472`）**：将“**锁粒度 = 根对象**——借字段锁整对象（保守但简单）；锁定期禁销毁、禁 `own` 移动（移动使 guard 指针悬垂）、禁 `mut` 改写”改写为按首个动态下标前的静态字段路径定锁目标（被借路径自身、持有前缀、内部改写冲突，兄弟字段独立）；
   - **§7 栈绑定计数槽与冲突运行期检查（`:487`、`:499–502`）**：栈绑定隐式计数槽需从“每根变量一槽”扩为“按被借字段路径分配槽位（或落到子对象侧表）”，且跨模块“运行期借用类型集”需记录实际被借的字段目标类型（例如 `rcheck(s)` 借 `s.f[i]` 时，`s.h.clear()` 在被调模块内操作的是 `Vec<T>`，若计数挂在根 `s` 上则 `s.h.clear()` 看不见，若挂在 `s.f` 上则 `s.f` 与 `s.h` 各自独立计数，必须把 §7 的计数载体位置与静态路径粒度严格对齐，否则违反 §6 条件 5）。

---

## 8. 分批实施、撤回变异与平行判定退役计划

### 8.1 分批方案（严格遵循 SOP §5 G2 → G3 → G4 与 §6 第 8 条）

| 批次 | 内容与边界 | 验证命令与准出条件 |
| :--- | :--- | :--- |
| **Batch 0（G2 先红）** | 不改 `compiler/src/` 任何一行检查器代码；将 §6 矩阵（覆盖报告 §2 全部 15 行、`results.tsv` 全部 22 个 `❌` + `D110` 裁定项、循环回边、闭包越界、正例与句柄对照）写成矩阵测试与 `spec_corpus` 用例 | 在基准 `067ddf4f`（同 `264bebb0`）上实测运行新增矩阵与语料，**把确切红格数写入任务日志**（预期至少 22+ 负例格跑红、`d06` 等格因多报 `W0201` 跑红，正例格全绿） |
| **Batch 1（统一状态机落地 + 平行判定同批退役）** | ① `borrow_cfg/ir.ts` & `build.ts`：`RcheckStmt` 独立降为 `BcStmt.fence`；② `ownership_checker.ts`：实现 `this.fences` 水位栈、`effTyOf`、`mayCarryGuard`、19 分支穷尽 `guardSources`、全绑定/强弱赋值/`cloneOf`/`phiMoved`/循环不动点/闭包环境传递、统一 `E0227`/`E0202`/`W0201` 流出点与 `D110` 裁定粒度，并落地 `FC-1`～`FC-8`；③ **同批删除 `decl_check.ts` 里的 `Fence.guards`、`Fence.outer`、`fenceSource`、`mentionsFenceSource`、`carriesFenceGuard`、`noteFenceBinding`、`checkFenceOwnArgs` 及 `AssignStmt`/`ReturnStmt` 围栏逃逸分支**（消除双份实现共存窗口） | ① Batch 0 全部红格转绿；② 验收报告两轮全部历史探针（第 1 轮 122 个 + 第 2 轮 56 个）逐条复核；③ `tsc --noEmit` + 全量 `node tools/regress.ts` + `node tools/regress.ts --catalog`；④ 新种子 `node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`；⑤ 导出副本跑 `impact_scan.ts`、`patch_census.py` 与 4 刀撤回变异 |

> **为什么退役与新实现放在同一提交批（Batch 1）内完成，而不留双轨共存过渡批？**
> 因为 `ownership_checker.ts` 接管 `E0227` 后，若不删除 `decl_check.ts` 的旧分支，旧分支能认出的用例（如 `E0227-N1`～`N15`）会在同一行报出**两条重复的 `E0227`**！在 Batch 1 内先写好新逻辑、紧接删净 `decl_check.ts` 旧平行代码，再对比 `067ddf4f` 基线做全量 `impact_scan.ts` 差分，即可一步证明**“旧实现能抓到的每一格新实现全抓到（新增接受 = 0），旧实现漏掉的红格全部补齐（新增拒绝全为预期负例）”**。

### 8.2 退役前后的零丢格证明方法与 `patch_census` 预期变化

1. **零丢格硬证明（`impact_scan.ts` + 双轮探针集全集比对）**：
   - 将基准提交 `067ddf4f` 与 Batch 1 提交各做 `git archive` 导出，执行：
     `node compiler/tools/impact_scan.ts <067ddf4f导出根> <Batch1导出根>`
     并在对比目标中纳入存量 `spec_corpus`、`seed_10`、`library`、`benchmarks`、第 1 轮 122 个探针（`docs/tests/2026-11-14_s2_2_2_batch2_probes/`）与第 2 轮 56 个探针（`docs/tests/2026-11-14_s2_2_2_batch2_rework_probes/`）。
   - **硬判据**：
     - **新增接受（Previously Rejected → Now Accepted）必须严格为 `0`**（若 `D110` 选 A，`E0202-P13` 拆出的 `sibling` 为新增拒绝；绝不允许任何原本报 `E0227` / `E0202` 的文件变成通过！）；
     - **其他诊断变化**只允许是消除了 `d06_if_arm_escape.jn` 等处原本多余叠加的 `W0201`（`E0227 + W0201 → E0227`），以及由原本只报 `W0201` 升级为报 `E0227`；
     - **新增拒绝**必须 100% 对应本次补齐的漏判负例。

2. **补丁指标（`python docs/tests/patch_census.py compiler <067ddf4f>/compiler`）预期变化**：

   | 指标 | `067ddf4f` 基线 | 预期变化 | 依据核实 |
   | :--- | ---: | :---: | :--- |
   | **`S`**（语法形状分派行） | 49 | **`-1` 或 `0`**（绝不增加） | 删除 `decl_check.ts` 旧逃逸逻辑（清掉 `CaptureItem` / `OwnExpr` / `TupleExpr` / `ArrayLitExpr` 特判）；`ownership_checker.ts` 只分派去糖后的 `BcExpr.kind`（小写 `'field'` / `'coalesce'` 等，不触碰 Surface/Core AST 节点名） |
   | **`F`**（分派散落函数数） | 21 | **`-1` 或 `0`** | 删除 `decl_check.ts` 里的 `mentionsFenceSource` / `carriesFenceGuard` / `checkFenceOwnArgs` |
   | **`T`**（旁注表） | 6 | **`0`** | 不建任何 `WeakMap` / 模块级 `Map`；`Fence.guards` 与 `Fence.outer` 局部 `Set` 一并删除 |
   | **`R`**（轮次标记注释） | 262 | **`0`** | 严禁写轮次号注释，注释只写规范章节与语义不变量 |
   | **`W`**（AST 遍历入口） | 102 | **`-1`**（`102 → 101`） | 删除 `decl_check.ts:6849` `carriesFenceGuard` 中的 `switch (e.kind)`（`W -1`）；`ownership_checker.ts` 复用既有的 `guardSources` `switch (e.kind)` 与 `checkStmtBody` `switch (st.kind)`，零新增 `switch` 遍历入口 |
   | **`K`**（侧信道成员字段） | 35 | **`0`（或 `+1` `fences` 栈）** | 若将 `fences` 作为 `OwnershipChecker` 的实例栈字段，`K` 可能 `+1`（或将 `fences` 合入既有的块作用域上下文帧则 **`K +0`**——推荐合入既有块栈帧元数据，实现 **`K +0`**！） |

### 8.3 G4 必做撤回变异计划（导出副本上打 4 刀）

在导出副本上分别独立执行以下 4 刀单点撤回变异，验证门禁必须精准爆红（杜绝死代码与虚假覆盖）：

1. **变异 M1（撤回模式 / `for` 绑定传递）**：注释掉 `checkBind` 模式分支（`st.borrow === "borrow" | "consume"`）写入 `guardSrc` 的逻辑 → 预期 `M-ESC-07..10` 与 `M-LCK-05..08`（解构、`match`、`is`、`for own`）立即变红。
2. **变异 M2（撤回赋值更新与回边不动点）**：注释掉 `checkAssign` 对局部 `b.guardSrc` 的强/弱更新 → 预期 `M-ESC-04..06` 与 `M-LCK-02..04`（`var` 整变量/字段再赋值、循环跨迭代）立即变红。
3. **变异 M3（撤回 `effTyOf` / 分支臂尾来源计算）**：将 `tailGuards` 退回旧版 `containsGuard(this.model, this.tyOf(e))` → 预期 `M-LCK-09`（`b14_if_arm_guard`）与 `M-ESC-11`（`d06` 不叠 `W0201`）立即变红。
4. **变异 M4（撤回载体 `own self` 接收者或 `fenceSeq` 水位判定）**：注释掉 `checkReceiver` `mode === "own"` 中的 `noteGuardOwnArg` 调用（或将 `b.seq < src.fenceSeq` 改成只查 `b.isParam`） → 预期 `M-ESC-13`（`a10_own_self_recv`）或 `M-ESC-02`/`M-ESC-14`（外层局部 `var` 与嵌套围栏 `rc_nested_escape`）立即变红。

---

## 9. 待裁定项汇总（请用户一次拍板）

以下事项本设计卡均不替用户裁定，逐项列出利弊与建议，待 `claude-acceptance` 评审并经用户确认后再派发实现：

| 编号 | 待裁定事项 | 选项与影响 | 设计卡建议 |
| :--- | :--- | :--- | :--- |
| **`R1`（台账 `D110`）** | **`rcheck` 围栏锁的静态与运行期粒度**（见 §7） | **选项 A**：按现行 `next/05` §4.2、§6 条件 4 与 §7 实现，锁整个清单根对象（`rcheck(s)` 取 `s.f[i]` 期间改写 `s.g` / `s.h` 报 `E0202`；`E0202-P13.jn` 的 `fn sibling` 迁负例，规范零改动，与 `S2.2-3` 根对象计数槽天然一致）。<br/>**选项 B**：改 `next/05` §4.2、§6 条件 4、§7 为静态与运行期均按首个动态下标前的字段路径加锁/计数（放行不相交兄弟字段 `s.g` / `s.h`，但须同步改规范三节并增加 `S2.2-3` 栈槽/侧表复杂度）。 | **建议选 A**（与验收线建议一致）：`rcheck` 定位是低频显式逃生机制（`next/05` §5.1），根对象粒度最小、最稳，且当需要只锁单个容器字段时，用户只需把字段先借到局部或直接把容器本身作为独立变量传入 `rcheck`，无需复杂化 §7 的运行期槽位模型。 |
| **`R2`** | **围栏内闭包的 `return` 与 `mut` 形参流出是否统一报 `E0227`？** | 围栏内定义且未逃出围栏的闭包，若写成：<br/>① `val f = fn[own g]() -> borrow T { return own g }; s.slot = f()`（经闭包 `return` 把围栏 guard 返回给调用点，而函数/闭包调用结果因类型不含围栏标识只能算 `GUARD_OTHER`）；<br/>② `val f = fn[own g](mut dst: Hold) -> void { dst.slot = own g }; f(mut s)`（经闭包 `mut` 形参写进调用方外层槽位）。<br/>**选项 A**：按 §2.6 规则，任何携带 `kind === "fence"` 来源的值跨出 `return`（含闭包 `return`）或写入 `mut` 形参（含闭包 `mut` 形参）一律报 **`E0227`**（围栏内闭包读取 guard 返回标量 `fn[own g]() -> i64 { return g.v }` 完全不受影响，仍零诊断）。<br/>**选项 B**：允许围栏内闭包 `return` 围栏 guard，另外为局部闭包建立跨调用流摘要追踪 `f()` 的返回值来源。 | **建议选 A**：符合 `next/05` §5.2“需要跨函数持有时改用 `handle T`”的设计边界，零跨函数摘要复杂度，一次封死借闭包签名洗白来源的健全性旁路。 |
| **`R3`** | **`next/05` §5.2 与 `next/08` 的“经 `own` 实参交给被调函数”条文措辞是否补明管道与 `own self` 接收者？** | 在 Jenny 核心语义中，管道 `own g \|> f()` 本就是 `f(own g)` 的语法糖（`next/00` §8.1），`own self` 本就是接收者位置的 `own` 形参（`core/02` §2.5），语义上本已包含在 2026-11-14 用户裁定内。<br/>**选项 A**：若 `R1` 选 A（无需改规范），本次不改规范，待 `next/05` 全卷复审时顺手在括号举例里加一句“（含自由函数、方法、`own self` 接收者、内建容器方法与管道左端）”防后续读者漏看；若 `R1` 选 B（本就要改 `next/05`），则同批顺手补上该括号说明并跑 `diag-sync`。<br/>**选项 B**：不论 `R1` 选哪个，都在实现批次同步补上该括号说明。 | **建议选 A**（少动现行/候选规范，避免纯措辞修补单独触发一轮 `*-sync`；若用户希望写得一目了然，选 B 亦可，仅改括号列举不改语义）。 |

---

## 附录 A：claude-acceptance 评审（第 1 轮，对 `f65cd3a7`）

- **评审人 / 日期**：`claude-acceptance`，2026-11-14
- **结论**：❌ **需修订**（5 项 Major、8 项 Minor）。总方向成立（来源只放在所有权检查器的绑定状态里，`decl_check` 只留产生点），四项必含内容齐全，报告 §2 的 15 行与 `results.tsv` 的 22 个 `❌` 全部映射到矩阵格，没有写入任何未经确认的用户裁定。修完下列各项后交第 2 轮评审。
- **评审探针**：[`2026-11-14_s2_2_2_fence_provenance_design_review_probes/`](../tests/2026-11-14_s2_2_2_fence_provenance_design_review_probes/)（10 个，[结果表](../tests/2026-11-14_s2_2_2_fence_provenance_design_review_probes/results.tsv)），均在 `067ddf4f` 上实测。

### A.1 已核实成立的部分（v2 保留）

| 设计卡论断 | 核实方式 | 结果 |
| :--- | :--- | :--- |
| `RcheckStmt` 和 `MaskStmt`、`UncheckStmt` 一起降成 `island`（`build.ts:962–970`），`island()` 克隆外层栈、出块整栈还原（`ownership_checker.ts:781–795`） | 读代码；探针 `i1`/`i2`/`i6` | **成立，而且比设计卡写的更严重**：块内的 `own` / `drop` 出块后全部丢失，`rcheck(v) { drop x }` 之后 `x.len()` 零诊断（见 A.2 M2） |
| 管道在 Core 里降成 `CallExpr`，左端是 `mode: null` 的 `OwnExpr`（`lower.ts:65–81`），由 `effective()` 归一成 `own`（`:2446–2454`） | 读代码 | 成立 |
| `checkReceiver` 的 `mode === "own"` 分支（`:2763–2773`）不调 `noteGuardOwnArg` | 读代码 | 成立 |
| 闭包 `capBinds` 写死 `seq: 0`（`:3103`），闭包形参用下标做 `seq`（`:3107`） | 读代码 | 成立 |
| `tyOf` 读的是转换前的 `e.src.ty`（`:855–858`），所以 `tailGuards(v[i])` 返回空 | 读代码 | 成立 |
| `checkDeclRules` 先于 `buildBorrowCfg` / `checkOwnership` 执行（`sema/check.ts` `:133`、`:148`）；`depImpl` 那一遍的诊断全部丢弃 | 读代码 | 成立 |
| §1.1 的规范摘录 | 逐条对照 `next/05`、`next/08` 原文 | 成立（只去掉了反引号、截了尾，没有改动文字） |
| 补丁指标基线 `S=49 F=21 T=6 R=262 W=102 K=35 G=9` | 实跑 `patch_census.py` | 成立 |
| 报告 §2 的 15 行、`results.tsv` 的 22 个 `❌` 和 3 个待裁定都已映射 | 逐行对照 | 成立 |

### A.2 Major（必须修）

**M1. “围栏外的位置”用的水位规则会漏掉在围栏内新建、但指向围栏外存储的写 guard。**
§1.3 第 2 条和 §2.6 第 2 行把“围栏外”定义成 `(dst.isParam && dst.mode === "mut") || dst.seq < fenceSeq`，背后的假设是“在围栏内新建的绑定都在围栏出口前析构”。但绑定析构，不等于它指向的对象析构。反例 [`k1`](../tests/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k1_alias_getmut_inside.jn)：

```text
rcheck(v) {
  var r: borrow(mut) Hold = hh.get_mut()?
  r.slot = v[i]          // guard 被写进句柄表里的对象，这个对象活过围栏
}
```

基准上零诊断，加 `@safe` 后（`k4`）也零诊断；按 v1 的规则，`r.seq ≥ fenceSeq`，同样判成围栏内。对照组 `k2`（`r` 在围栏外声明）、`k3`（写成 `hh.get_mut()?.slot = …`）都报 `E0227`。
**要求：** 把判定改成“只有本围栏内新建的、拥有存储的局部才算围栏内”，也就是 `b.owned`，绑定本身不是 guard 或借用类型，不是形参，不是 `placeCall`。经 `borrow(mut) T` 或其他借用绑定写进去的，一律算围栏外。矩阵 `O2` 加一格“围栏内新建的写 guard 别名”，并把 `k1`、`k4` 写进映射表。
另有一个规范上的疑问：`next/05:401` 写的是“`rcheck` 内不产生 `borrow(mut) T`（绑定写成 `borrow(mut) T` 报 `E0326`）”，`next/08:101` 写的是“围栏内把借用绑定写成 `borrow(mut) T`”。按字面读，围栏内的 `var r: borrow(mut) Hold = hh.get_mut()?` 本身也许就该报 `E0326`，但现在零诊断。这一条列进 §9 待裁定（暂编 `R5`：`E0326` 只管围栏取出的 guard，还是围栏内所有写借用绑定），写出两种取法对 M1 的影响，不替用户选。

**M2. `island` 丢状态的问题，`mask` 和 `uncheck` 也有，设计只修了 `rcheck`。**
探针 `i3`（`uncheck(buf) { sinkv(own x) }` 之后再 `sinkv(own x)`）和 `i5`（`mask [Unsafe] { … }`）都零诊断，是双重移交；`i0` 是对照（普通 `if` 块报 `E0201`）。主检出（`S2.1c`）上同样零诊断，可见早就存在，与 `S2.2-2` 无关。验收线已登记为台账 **`D111`**。
**要求：**
1. §2.3 和 FC-8 写明：v1 只把 `rcheck` 搬到当前栈上，`mask` / `uncheck` 仍是 `island`，会继续丢状态。
2. 在 §9 加待裁定（暂编 `R4`）：`mask` / `uncheck` 是否在同一批一起改成当前栈上的普通块（`island` 只留给闭包）。建议同批改：改法相同，验证也相同。
3. 把 `rcheck` 搬到当前栈上之后，存量代码会出现一类新增拒绝：块内移交、块后再用，探针是 `i1`、`i2`、`i6`。§8.2 的硬判据“新增拒绝必须 100% 对应本次补齐的漏判负例”要把这一类单独列出来，`impact_scan` 里逐个说明。块内的 `break` / `continue` 改为对外层循环生效，也要列为预期的行为变化，并配探针。

**M3. §1.2 的“逐字输出”不是原样复制的。**
诊断码和行列都对，但文本是重新组织过的：
- **输出格式：** 实际是 `--> 文件:行:列` 加源码行和 `^^^ [W0201_GUARD_ESCAPE] …`，不是 `文件:行:列: warning [W0201…]`。
- **汇总行：** 实际是 `check：通过，1 条警告。` 和 `check：共 2 条诊断（1 错误，1 警告）。`，不是“通过（0 错误，1 警告）”“发现 1 个错误，1 个警告”。
- **`W0201` 文案：** 实际是“寿命不再由词法区间保证”，没有“它的”。
- **`E0227` 提示：** 设计卡写的提示原文不存在。`d06` 实际打印的是 `= 修复建议：undefined`，这是现存的小缺陷，已登记 **`D112`**；§1.3 第 5 条说“文案沿用现有”，搬迁时要把这里修掉。

SOP §4.2 第 1 项要求附实测输出。v2 必须把命令输出原样贴进来；篇幅太长可以只保留每条诊断的 `-->` 行、`[码]` 行和汇总行，但不能改写。

**M4. Batch 1 太大，做不了逐刀验证。**
v1 把 IR 改动、19 分支的 `guardSources`、绑定 / 赋值 / 汇合 / 回边 / 闭包传递、`E0227` 搬迁、`decl_check` 退役、`D110` 粒度全放进一批，却只有 4 刀撤回变异。这次叫停的原因就是“改动大、只能靠探针兜底”，一批全做又回到老路。“新旧并存会重复报 `E0227`”这个理由，只要求搬迁和退役放在同一批，不要求其余部分也一起。建议拆成：
- **Batch 1：** `rcheck` 搬到当前栈上（按 `R4` 的裁定决定是否连 `mask` / `uncheck` 一起），带 `i0`～`i6` 的语料。
- **Batch 2：** `guardSrc` 的传递（`checkBind` 模式分支、`checkAssign` 强 / 弱更新、`phiMoved`、回边、闭包、`effTyOf`、`guardSources` 穷尽），只接根对象锁 `E0202`，同时去掉 `d06` 多叠的 `W0201`。锁本来就在所有权检查器里，不会出现双报。
- **Batch 3：** `E0227` 搬到所有权检查器，同一提交删除 `decl_check` 的平行判定，用 `impact_scan` 做零丢格对比。

每批写清：先红的格子、撤回变异打哪几刀（每个新传递点至少一刀）、`patch_census` 预期。

**M5. 循环回边“重跑一趟循环体”（§2.5 第 5 条）缺少关键约束。**
现有的 `checkLoop` / `noteBackEdges`（`:709–775`）是单趟检查加回边比对，不重跑。重跑会带来几个问题，v1 都没说：
- `skip()`、`unknownSites` 会被重复计数，影响 `skip` 审计；
- `stmtHooks`、`armOrg` 会被覆写；
- 嵌套循环要重跑多少趟，上界没给；
- 按 `(code, span, message)` 去重，可能把第二趟才出现、但位置相同、文案不同的诊断吞掉。

**要求：** 写清楚第二趟是否静音 `skip()` / `unknownSites`，嵌套时只在最外层迭代还是逐层迭代，上界是多少；并论证为什么不能照 `noteBackEdges` 的方式解决：在回边上比较 `guardSrc` 的增量，只对“循环体内、在赋值之前的锁操作和 `own` 交出”补报。如果重跑确有必要，加一刀撤回变异，证明 `M-ESC-06` / `M-LCK-04` 只能靠它变红。

### A.3 Minor

| # | 位置 | 问题 | 要求 |
| :- | :--- | :--- | :--- |
| m1 | §4.3 第 2 行 | 说 `cloneOf`“丢弃了 `guardSrc`”不对：`{ ...b }` 会把 `guardSrc` 一起拷过去，只是共享同一个数组 | 改正说法；写明 `mergeGuardSrc` 和强更新一律产生新数组、不原地修改，这样浅拷贝也安全 |
| m2 | §2.6、§4.1、§5 FC-6、§2.4 | 行号或类型不对：`ownPlace` 在 `:2356`，不是 `:1846`；`ResultLift` 的写入在 `decl_check.ts:5913`、`:6309`，`:7255` 是 `HeapUnbox`；`RcheckGuard` 定义在 `core/ast.ts:63`，不是 `:45–48`；它的 `to` 类型是 `Ty`，应当用 `toCoreType` 转换，不是 `convertTypeExpr`；签名未知的兜底分支在 `:2851` 一带，不是 `:2909–2911` | 逐条改正，v2 的每个行号重新核对 |
| m3 | §2.4 表 | 19 种 `BcExpr` 里列了不存在的 `iter`，漏了 `island`（`ir.ts:80`，闭包仍要用；`R4` 不改的话 `mask` / `uncheck` 也要用） | 补上 `island` 的来源规则 |
| m4 | §8.2 表 | 补丁指标预期自相矛盾：旧的 `decl_check` 围栏代码里没有 `S` 统计的形状记号（壳走 `armValue`），删掉它 `S` / `F` 都不变；而新 `guardSources` 里的 `e.op === "??"` 会让 `S` +1（`F` 可能也 +1）；`K` 写成“0 或 +1”没有给结论 | 按设计卡写定的实现重新估算，`K` 给出确定值 |
| m5 | §6.1 维度 O | 漏了 `raise` 流出点（`BcStmt` 有 `raise`，`ir.ts:155`） | 引规范说明错误载荷能不能装 `borrow T`；能装就加一格，不能装就写明由哪条规则挡住 |
| m6 | §5 FC-4 | 保守来源 `name: "", seq: -1` 永远命中不了 `guardLockHit`，所以锁这一侧并没有失败关闭 | 改成断言（`host === null` 却含 guard 的模式绑定理论上不该出现），或写明锁侧由哪一条兜住 |
| m7 | §1.3 第 5 条 | “`span` 与文案完全保持一致”是断言，没有实测；尤其闭包捕获的 `E0227` 要从捕获点挪到流出点，`span` 很可能会变 | 改成 Batch 3 的验证项：列出存量 `E0227` 语料迁移前后的 `span` 对照，有变化的逐个说明 |
| m8 | §6.5 映射表 | 表里没有评审探针 `i1`～`i6`、`k1`、`k4` | v2 补上（`k1`、`k4` 归 M1 新格，`i*` 归 Batch 1） |

### A.4 v2 的 §9 待裁定应当包含

- `R1`（`D110`）：原样保留，不替用户选；
- `R2`、`R3`：保留；
- `R4`：`mask` / `uncheck` 是否同批改成当前栈上的块（M2）；
- `R5`：`E0326` 的范围（M1）。
