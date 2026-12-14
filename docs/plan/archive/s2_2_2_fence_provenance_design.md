# `S2.2-2` 结构设计卡：`rcheck` 围栏 guard 来源单一化与统一流分析（台账 `D108` / `D110` / `D111` / `D112`）

- **任务 ID**：[`T-20261114-s2-2-2-fence-provenance-design`](../../handoff/T-20261114-s2-2-2-fence-provenance-design.md)（v1）；[`T-20261114-s2-2-2-fence-provenance-design-v2`](../../handoff/T-20261114-s2-2-2-fence-provenance-design-v2.md)（v2、v3 修订）
- **起草 / 修订 / 评审**：`antigravity` 起草 v1（`f65cd3a7`）→ `claude-acceptance` 第 1 轮评审需修订（`385e71e0`，附录 A）→ `claude-code` 修订为 v2（附录 B 是逐条对照）→ 第 2 轮评审需小修（`ddb772e2`，附录 C）→ `claude-code` 修订为 v3（附录 D）→ 交 `claude-acceptance` 第 3 轮评审。评审通过并经用户确认后再派编码，默认 `claude-code`
- **分支与基准提交**：`S2.2`，v2 基准 `HEAD = 7e34e34d`（v2 修订单所在提交）。`compiler/` 树与 v1 基准 `067ddf4f`、第 2 轮被验提交 `264bebb0` 完全一致（`git diff --stat 067ddf4f 7e34e34d -- compiler` 为空）。本卡所有 `文件:行号` 与实测输出都在 `7e34e34d` 上重新核对、重新运行。v3 在 `2997909d` 上修订，`compiler/` 与 `7e34e34d` 相同（`git diff --stat 7e34e34d 2997909d -- compiler` 为空），§1.2 的位置与输出仍然成立；附录 D 新贴的三段输出在 `2997909d` 上运行
- **关联验收报告**：[第 2 批第 1 轮验收](../../tests/2026-11-14_s2_2_2_batch2_acceptance.md)、[第 2 批返工第 2 轮验收](../../tests/2026-11-14_s2_2_2_batch2_rework_acceptance.md)（[盲测探针](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes)、[结果表](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/results.tsv)）；第 1 轮设计评审[探针](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes)（[结果表](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/results.tsv)）；v2 新增探针 [`2026-11-14_s2_2_2_fence_provenance_design_v2_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_v2_probes)（`k5`、`k6`、`l0`～`l3`，只用于本卡的现状断言）；第 2 轮设计评审[探针](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review2_probes)（`n1`、`n3`）
- **合规依据**：[实施 SOP](../../rules/implementation_sop.md) §4.1、§4.2 第 3 条；[编译器架构图纸](../../rules/compiler_architecture_guide.md) §1
- **状态**：✅ **定稿**（`v3`；第 3 轮评审通过，见附录 E；用户 2026-11-14 确认）。Batch 1 已验收（[`T-20261114-s2-2-2-fence-batch1`](../../handoff/T-20261114-s2-2-2-fence-batch1.md)）；Batch 2 + 3 合成一个任务、分两段提交，已派：[`T-20261115-s2-2-2-fence-batch2-3`](../../handoff/T-20261115-s2-2-2-fence-batch2-3.md)
- **用户裁定**：§9 的 `R1`～`R5` 用户 2026-11-14 均按建议取 A（见 §9 “裁定”列）。正文里写成“取 A / 取 B”两支的地方，实现按 A 支执行，B 支保留作记录

---

## 1. 基准定位、规范条文与现状实测（SOP §4.2 第 1 项）

### 1.1 规范依据（逐字摘录，`7e34e34d`）

下列引文是整行原样复制（含反引号与括注），只在行首加了引用符号。

1. **围栏取读借用、只允许读借用**：`docs/design/specs/next/05_handle_and_runtime_borrow.md` §5.1（第 399～401 行）：
   > - **围栏内取 guard 的形态**：对清单内对象的下标、字段访问与只读方法调用，在围栏内产生运行期**读**借用，绑定须写明 `borrow T`（声明处类型可见本就要求标注）；
   > - **围栏内取 guard 的路径（S2.2-2 实现口径）**：清单对象的**下标与字段路径**（`v[i]`、`v.f`、`v.f[i].g`）进 `borrow T` 位时产生读借用；清单对象上的**只读方法调用**（上一条也提到）规范没有写出它的返回类型怎样变成 guard，检查器不识别，落到普通兼容判定（`borrow T` 位置收到裸值报 `E0345`，失败关闭）——**待用户裁定**，裁定前不自行补规则；
   > - **只允许读借用**（2026-10-25 用户裁定：运行期借用是逃生手段，不宜添加过多特性）：`rcheck` 内不产生 `borrow(mut) T`（绑定写成 `borrow(mut) T` 报 `E0326`），普通对象的修改走静态 `mut`；因此本通道计数只有读者，读者之间不冲突，只剩根对象的析构、`own` 移交、`mut` 改写与存活 guard 的冲突（§3.1 第 3 条、§7）。`borrow(mut) T` 只由 handle 的 `get_mut()` 产生——handle 是规范指定的可变图机制。

2. **句柄 guard 逃逸警告、围栏 guard 禁出围栏**：同卷 §5.2（第 416～417 行）：
   > - **逃逸即默认警告**：guard 被 `return` / 存入堆或更长寿的树形结构（非树存储直接拒绝，§5.3）/ **被闭包捕获 / 跨越 `.await` 存活于续体帧**（后两种 2026-10-25 补明，用户：“闭包和 continuation 中 borrow 也会跨越围栏”）即触发默认警告 **`W0201_GUARD_ESCAPE`**（2026-10-28 定码）——这是有意的表达力红利（方案 §8.3）：现行 `E0203`/`E0207` 的硬拒绝变为「运行期检查 + 可观测成本」，非词法借用首次可表示。
   > - **`rcheck` guard 不得逃逸出围栏块**（2026-10-28 落地，M-K3-08；core/00 A9、A10）：`rcheck` 产出的普通对象 guard（以及任何装着它的值：结构体、元组、枚举、数组、捕获它的闭包）被 `return`、存入围栏外的位置、经 `own` 实参交给被调函数（自由函数、方法、内建容器方法；被调方把它存到哪里调用方看不到，2026-11-14 用户裁定；只读传参不算）、被围栏外存活的闭包捕获，报 **`E0227_RCHECK_GUARD_ESCAPES_FENCE`**，`@safe` 不豁免——普通对象的计数槽是函数内的编译期槽位（§7），guard 离开围栏后调用方的析构、`own`、`mut` 看不到它。需要跨函数或入容器持有时改用 `handle T`。上面的逃逸警告只适用于句柄 guard；

3. **围栏 guard 存活期内对清单根对象的冲突操作**：同卷 §4.2（第 371 行）：
   > - **围栏 guard 存活期内对清单根对象的冲突操作（2026-11-14 用户裁定，依据本条与 §6 A-12）**：`rcheck` 取出的 guard 存活期间，同函数内对它的根对象（或持有前缀、内部，锁粒度是根对象，§6 条件 4）做 `own` 移交、`drop`、整体 / 内部覆写、`mut` 出借（含 `mut self` 方法，如 `v.clear()`、`v.push(…)`）静态报 `E0202`。这里 `mut` 也拦，与主柄位置锁（§3.5 第 6 条：不拦 `mut`）不同——普通对象通道的 `mut` 可能搬移缓冲区使 guard 悬垂；guard 死亡（作用域出口、`drop g`、易主）后解除，只读使用不受影响。

4. **健全性条件 4、A-12、栈绑定计数槽、冲突运行期检查**：同卷 §6（第 472、475 行）、§7（第 487、501 行）：
   > 4. **锁粒度 = 根对象**——借字段锁整对象（保守但简单）；锁定期禁销毁、禁 `own` 移动（移动使 guard 指针悬垂）、禁 `mut` 改写。

   > **编译错误与运行期检查的边界**（A-12，2026-10-25）：**guard 的 Live 词法可判的冲突（同函数内对同源绑定 `own` / `mut` / `drop`）一律编译错误；仅别名不确定或 guard 逃逸出词法可判范围的冲突归运行期。** 两通道分别书写：Handle 通道：**弱柄**的对象无词法根（访问全经 guard），条件 5 对它永不触发，冲突全部在运行期（返回错误）；**主柄**的位置可静态命名（P-20），条件 5 对它生效——词法可判的 `drop` / `own` 移交 / 覆写 / guard 逃出主柄作用域是编译错误（`E0202`，§3.5），其余别名不确定的情形走 §2.2 `Deferred`。普通对象通道（`rcheck`）才存在静态 / 运行期的分野，条件 5 同样适用于它。

   > | **栈绑定** | **编译期槽位**：函数内部分配决策加隐式计数槽，无跨模块可见性 | ✅ 落锤（方案 §8.2-3；04 推演 §2.5 成立） |

   > - 别名不确定时（2026-10-28 起 `rcheck` guard 不得逃逸出围栏块，§5.2，原“guard 逃逸后”的情形不再出现），类型（无生命期参数）不记录 guard 借的是哪个对象，调用方的静态检查看不见冲突——此时由这些操作**在运行期检查根对象的计数**，冲突为可恢复级故障 `RUNTIME_BORROW_VIOLATION`（析构、移交与普通 `mut` 调用都没有错误返回的位置；2026-10-26 故障分级，原为 abort）；

5. **诊断码注册表**：`docs/design/specs/next/08_diagnostics_registry.md`（第 53、75、101、153 行）：
   > | `E0202` | `E0202_VIEW_INVALIDATION` | E | 现行 | core/03 §3.2 | 视图活跃期内对源 `own` / `mut` / 重赋值，冻结宿主上的违规转移；块尾视图含块内局部令牌流入外层绑定、赋值、字段或实参（2026-11-06 `P-25`）；句柄变体（P-20，2026-11-14 `S2.2-2` 落地）：主柄位置锁——经主柄取的 guard 存活期内对该路径或其持有前缀 `drop` / `own` 移交 / 覆写，窄化后的 `handle(own)? T` 在窄化区内 `own o` / `mut o` / 重赋值（`P20-R3`），以及同函数词法可判的局部主柄派生的 guard 经块尾表达式或 `return` 逃出主柄作用域（`P20-R5`）；动态下标、容器方法、`mut` 传递与间接持有走 next/05 §3.2 的 `Deferred` 运行期协议；`rcheck` 围栏 guard 变体（2026-11-14 裁定）：guard 存活期内对清单根对象 `own` 移交 / `drop` / 覆写 / `mut` 出借（含 `mut self` 方法） |

   > | `E0227` | `E0227_RCHECK_GUARD_ESCAPES_FENCE` | E | vnext | next/05 §5.2 | `rcheck` 产出的普通对象 guard（或装着它的结构体 / 元组 / 枚举 / 数组 / 捕获它的闭包）被 `return`、存入围栏外的位置、经 `own` 实参交给被调函数（2026-11-14 裁定）或被围栏外存活的闭包捕获；`@safe` 不豁免（M-K3-08；2026-10-28 B6c 登记，按落地批次计划 §7 码号规则取 E02xx 最大号之后） |

   > | `E0326` | `E0326_RCHECK_MUT_BORROW` | E | vnext | next/05 §5.1 | `rcheck` 围栏内把借用绑定写成 `borrow(mut) T`（围栏只产生读借用，2026-10-25）；`mut g: borrow T` 形参的写授权问题报 `E0106`（`P20-R8`），不归本码 |

   > | `W0201` | `W0201_GUARD_ESCAPE` | W | vnext | next/05 §5.2 | 句柄 guard（经弱柄、临时、函数返回等无法词法判定主柄位置的 guard；主柄位置锁能判的走 `E0202`）被 `return`、存入更长寿的树形结构、经 `own` 实参交给被调函数（2026-11-14 裁定）、被闭包捕获或跨 `.await` 存活；`@safe("…")` 消警。`rcheck` guard 逃出围栏块是错误 `E0227`（C-68、M-K8-01；2026-10-28 B6c 落地） |

6. **错误载荷只能是平凡值**（回答附录 A m5：`raise` 不是流出点）：`docs/design/specs/core/04_errors_and_effects.md` 第 9 行：
   ```text
   > **错误载荷限定平凡值**（2026-10-25，[错误载荷提案](../../../plan/archive/error_payload_plain_value_proposal.md)）：载荷只能是 `TrivialCopy ∧ Send` 的值，`heap T` 载荷与 F4 载荷槽清零随之删除，错误类型不再 `GcTrace`。
   ```

   （原文是引用块，内含相对 `core/04` 的链接，放进代码块原样保留，以免在本文件里成为断链。）

   `borrow T` 不是 `TrivialCopy`（它持有计数），所以装 guard 的错误类型在声明处就被 `E0217` 拒绝（§1.2 第 5 组 `a01`），`raise` 带出 guard 这条路走不到流出判定。

---

### 1.2 `7e34e34d` 现状代码位置与实测

**代码位置（逐处在 `7e34e34d` 上核对）：**

| 机制 | 位置 | 现状 |
| :--- | :--- | :--- |
| 围栏帧与平行名字表 | `compiler/src/verify/decl_check.ts:2860–2864`（`interface Fence`）、`:8807–8819`（`case "RcheckStmt"`，`:8814` 建 `{ roots, guards: new Set(), outer: new Set(env.keys()) }`） | `guards`、`outer` 是按裸名索引的两张表；闭包体另起 `ctx`（`:8033–8040` 构造的新 `ctx` 不带 `fences`），围栏随之挂起 |
| 产生点 | `decl_check.ts:6781`（`fenceRootInfo`）、`:6874`（`leafCompat`）、`:6914`（经 `effect` 写 `{ kind: "RcheckGuard", to: wg, root, fields }`） | 清单对象的下标 / 字段路径进 `borrow T` 位时追加 `RcheckGuard`；`borrow(mut) T` 位报 `E0326` |
| `decl_check` 侧的来源与流出 | `decl_check.ts:6809`（`fenceSource`）、`:6815`（`mentionsFenceSource`）、`:6830`（`isVariantCtorCall`）、`:6843`（`carriesFenceGuard`，内含 `:6849` 的 `switch (e.kind)`）、`:6858`（`noteFenceBinding`，唯一调用点 `:8426`）、`:6866`（`checkFenceOwnArgs`，唯一调用点 `:7283`）、`:8580–8583`（赋值）、`:8599–8602`（`return`） | 名字只在 `ValStmt` 且 `name !== null` 时登记；交出点只看 `CallExpr` 的 `args` |
| `decl_check` 的 `FIX` 表 | `decl_check.ts:149` | 没有 `E0227` 条目，打印 `= 修复建议：undefined`（`D112`，见第 3 组 `d06`） |
| 围栏、`mask`、`uncheck` 的降级 | `compiler/src/verify/borrow_cfg/build.ts:962–970` | 三种语句一起降成表达式语句 `{ kind: "expr", expr: { kind: "island", body: [desugarBlock(s.body)] } }`；`island` 是 **`BcExpr`** 变体（`borrow_cfg/ir.ts:80`），不是 `BcStmt` |
| `island` 的检查 | `compiler/src/verify/ownership_checker.ts:781–795`（`island`），由 `:3167–3168`（`checkExpr` 的 `case "island"`）调用 | 进岛 `cloneOf(savedStack)`、`this.loops = []`，出岛整栈还原 `this.stack = savedStack`、`this.flow = savedFlow`：岛内的 `own` / `drop` / 来源更新全部丢失（`D111`），岛内 `break` / `continue` 找不到外层循环被 `jumpLoop`（`:594–607`，`:607` `if (loop === undefined) return;`）静默忽略，岛内 `return` 不终止外层控制流 |
| 来源的表示 | `ownership_checker.ts:162–187`（`Binding`，`guardSrc?: readonly GuardSrc[]` 在 `:184`）、`:201–206`（`GuardSrc`）、`:207`（`GUARD_OTHER`） | `GuardSrc` 的 `fence` 变体没有围栏水位 |
| 绑定时求来源 | `ownership_checker.ts:869`（`checkBind`）；模式 / `for` 分支 `:871–907` 建绑定时不写 `guardSrc`；普通分支 `:932–945` 只在 `containsGuard(this.model, ty)` 时写（`:944`） | 模式、`for`、`is` 绑定都不带来源 |
| 赋值 | `ownership_checker.ts:963`（`checkAssign`）：`placeCall` 分支 `:968–976`；`@operator("[]=")` 分支 `:977–996`；锁检查 `:1052`；`W0201` 存入判定 `:1060–1076`（`:1074` 发警告）；整变量覆写 `:1077–1085`、字段写 `:1090` 走 `absorbAssign` | 赋值不更新 `guardSrc` |
| 栈克隆与汇合 | `ownership_checker.ts:563`（`cloneOf`）、`:615`（`phiMoved`） | `cloneOf` 用 `{ ...b }`，`guardSrc` 数组被共享引用（不是丢弃）；`phiMoved` 不合并 `guardSrc` |
| 循环 | `ownership_checker.ts:709`（`checkLoop`）、`:749`（`noteBackEdges`） | 单趟检查加回边比较（回边上已移交报 `E0201`，报在循环 `span`），不重跑 |
| 有效类型 | `ownership_checker.ts:855–858`（`tyOf`） | 读 `e.src.ty`（转换前），`v[i]` 得到 `T` |
| 来源求值 | `ownership_checker.ts:2612–2669`（`guardSources`）；`:2613–2618` 认 `RcheckGuard`；`:2666` 是 `default:` | `field`、`index`、`coalesce`、`closure`、`island` 等落进 `default` |
| 锁 | `ownership_checker.ts:2672–2688`（`guardLockHit`），调用点 `:1052`（`checkAssign`）、`:1916`（`checkFrozen`，函数起于 `:1910`）、`:2385`（`ownPlace`，函数起于 `:2356`） | `fence` 来源按字段路径双向前缀匹配（`:2681`、`:2683`），即按路径加锁（`D110`） |
| 句柄警告与让路 | `ownership_checker.ts:2701–2705`（`noteGuardOwnArg`，`:2703` 见 `fence` 就返回）、`:2708–2710`（`tailGuards`）、`:2723–2743`（`guardFlowOut`）、`:3008`（闭包捕获的 `W0201`） | `fence` 来源一律让给 `decl_check` |
| 管道与接收者 | `core/lower.ts:65`（`lowerPipe`）；`ownership_checker.ts:2446`（`effective`）、`:2461`（`checkArg`）、`:2479`（调 `noteGuardOwnArg`）、`:2879`（调 `checkReceiver(target, selfParam.mode)`）、`:2745`（`checkReceiver`），`:2763` 的 `if (mode === "own")` 分支不调 `noteGuardOwnArg` | 管道左端经 `effective` 归一成 `own`；载体 `own self` 接收者漏检 |
| 签名未知的方法调用 | `ownership_checker.ts:2851`（`if (sig === null) {`） | 只 `checkExpr` 实参，不判 `own` 交出 |
| 闭包 | `ownership_checker.ts:3079`（`closureBoundary = {…}`）、`:3087–3105`（`capBinds`，`:3103` `seq: 0`）、`:3107`（形参 `paramBinding(p, i)`）、`:3108`（`this.island(e.body, …, true)`） | 环境盒绑定与闭包形参的 `seq` 不是全局单调 |
| 跳过点静音 | `compiler/src/verify/skip_audit.ts:47`（`withSkipsMuted`）；`sema/check.ts:120` 用它包住依赖实现的那一遍 `checkOwnership` | 只能整段静音，不能回滚已记的事件 |
| 执行次序 | `compiler/src/sema/check.ts:133`（`checkDeclRules`）先于 `:148`（`buildBorrowCfg` + `checkOwnership`）；`core/lower.ts:21` 的 `memo` 与 `:99` 的 `coreOf` 让两者共享同一批 Core 节点；`borrow_cfg/build.ts:472–476`（`buildBcExpr`）把 Core 节点挂到 `b.src` | 产生点在所有权检查器读之前已写好 |

**实测命令与输出。** 在仓库根目录、`7e34e34d` 上运行，标准输出与标准错误合并（`2>&1`，与终端里看到的次序相同）。下面只保留每次运行的命令行、`-->` 行、带诊断码的 `^^^` 行、`= 修复建议：undefined` 行和汇总行；被删的是段落头（`段 …`、`声明：…`）、`|` 空行、源码行和其余修复建议行，**整行删除，留下的每一行与实际输出一字不差**（附录 A M3）。

**第 1 组：赋值、解构、`match`、`is`、`for own` 装进去的围栏 guard，`E0227` 漏报（只有 `W0201`，加 `@safe` 后零诊断）**

```text
$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a02_assign_then_store.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a02_assign_then_store.jn:8:3
  |   ^^^^^^^^^^^^^^ [W0201_GUARD_ESCAPE] guard 被存入比它更长寿的位置 s：寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
check：通过，1 条警告。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/safe_a02_assign_then_store.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a03_assign_then_ownarg.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a03_assign_then_ownarg.jn:8:9
  |         ^^^^^ [W0201_GUARD_ESCAPE] guard 经 own 实参交给被调函数：它存到哪里调用方看不到，寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
check：通过，1 条警告。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a04_assign_then_return.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a04_assign_then_return.jn:8:12
  |            ^^^^^ [W0201_GUARD_ESCAPE] guard 经 own 实参交给被调函数：它存到哪里调用方看不到，寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
check：通过，1 条警告。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a05_val_struct_pattern.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a05_val_struct_pattern.jn:7:3
  |   ^^^^^^^^^^^^^^^^^ [W0201_GUARD_ESCAPE] guard 被存入比它更长寿的位置 s：寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
check：通过，1 条警告。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/safe_a05_val_struct_pattern.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a06_match_bind.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a06_match_bind.jn:7:22
  |                      ^^^^^^^^^^^^^^ [W0201_GUARD_ESCAPE] guard 被存入比它更长寿的位置 s：寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
check：通过，1 条警告。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d01_match_direct_ownarg.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d01_match_direct_ownarg.jn:6:26
  |                          ^^^^^ [W0201_GUARD_ESCAPE] guard 经 own 实参交给被调函数：它存到哪里调用方看不到，寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
check：通过，1 条警告。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/safe_d01.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d12_is_direct.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d12_is_direct.jn:5:91
  |                                                                                           ^^^^^^^^^^^^^^ [W0201_GUARD_ESCAPE] guard 被存入比它更长寿的位置 s：寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
check：通过，1 条警告。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a09_for_own.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a09_for_own.jn:7:33
  |                                 ^^^^^^^^^^^^^^^^^^^^^^^^ [W0201_GUARD_ESCAPE] guard 经 own 实参交给被调函数：它存到哪里调用方看不到，寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
check：通过，1 条警告。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d15_struct_field_assign_reg.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d15_struct_field_assign_reg.jn:7:12
  |            ^^^^^ [W0201_GUARD_ESCAPE] guard 经 own 实参交给被调函数：它存到哪里调用方看不到，寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
check：通过，1 条警告。
```

**第 2 组：管道 `own g |> sinkg()` 与载体 `own self` 接收者 `w.put(mut acc)`**

```text
$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a11_pipe_own.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d03_pipe_own_then_use.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d03_pipe_own_then_use.jn:7:10
  |          ^^^ [E0201_USE_AFTER_OWN] 绑定 g 已移交，不能再复制
check：共 1 条诊断（1 错误，0 警告）。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/safe_d03_pipe.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a10_own_self_recv.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a10_own_self_recv.jn:6:69
  |                                                                     ^^^^^^^^ [W0201_GUARD_ESCAPE] guard 经 own 实参交给被调函数：它存到哪里调用方看不到，寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
check：通过，1 条警告。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/safe_a10_own_self_recv.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/safe_a10_own_self_recv.jn:6:69
  |                                                                     ^^^^^^^^ [W0201_GUARD_ESCAPE] guard 经 own 实参交给被调函数：它存到哪里调用方看不到，寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
check：通过，1 条警告。
```

`a10` 与 `safe_a10` 唯一的 `W0201` 都在第 6 行第 69 列，即被调方法 `Hold.put` 体内的 `acc.push(own self)`（`@safe` 写在调用方 `f` 上，消不掉被调方的警告）；调用方 `f` 里的 `w.put(mut acc)` 本身没有诊断。

**第 3 组：根对象锁漏报、两份来源定义分歧多叠的 `W0201`、`D112` 与 `D110`**

```text
$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/b04_assign_reg_lock.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/b14_if_arm_guard.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d02_match_direct_lock.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d10_val_pattern_lock.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d11_for_own_lock.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d06_if_arm_escape.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d06_if_arm_escape.jn:6:3
  |   ^^^^^^^^^^^^^^ [W0201_GUARD_ESCAPE] guard 被存入比它更长寿的位置 s：寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d06_if_arm_escape.jn:6:3
  |   ^^^^^^^^^^^^^^ [E0227_RCHECK_GUARD_ESCAPES_FENCE] `rcheck` 围栏内取出的 guard 不能存入围栏外的位置 `s`（离开围栏后它的计数槽已无人负责；`@safe` 不豁免，next/05 §5.2）
  = 修复建议：undefined
check：共 2 条诊断（1 错误，1 警告）。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d13_assign_arm.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d13_assign_arm.jn:5:69
  |                                                                     ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^ [W0201_GUARD_ESCAPE] guard 被存入比它更长寿的位置 s：寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d13_assign_arm.jn:5:69
  |                                                                     ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^ [E0227_RCHECK_GUARD_ESCAPES_FENCE] `rcheck` 围栏内取出的 guard 不能存入围栏外的位置 `s`（离开围栏后它的计数槽已无人负责；`@safe` 不豁免，next/05 §5.2）
  = 修复建议：undefined
check：共 2 条诊断（1 错误，1 警告）。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d07_if_arm_return.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d07_if_arm_return.jn:7:3
  |   ^^^^^^^^^^^^ [W0201_GUARD_ESCAPE] guard 经 return 逃出函数：它的寿命不再由词法区间保证（next/05 §5.2）；确需如此，在函数上写 @safe("申明寿命为什么安全")
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/d07_if_arm_return.jn:6:3
  |   ^^^^^^^^^^^^ [E0227_RCHECK_GUARD_ESCAPES_FENCE] `rcheck` 围栏内取出的 guard 不能经 `return` 带出围栏（普通对象的计数槽是函数内的编译期槽位，离开围栏后调用方的析构、`own`、`mut` 看不到它；`@safe` 不豁免。需要跨函数持有时改用 `handle T`，next/05 §5.2）
  = 修复建议：undefined
check：共 2 条诊断（1 错误，1 警告）。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/b01_disjoint_field_write.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/b02_disjoint_field_mut.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/b03_disjoint_field_overwrite.jn
check：零诊断通过。
```

读法：`d06`、`d13` 同一位置先报 `W0201` 再报 `E0227`，是两份来源定义的分歧（所有权检查器认不出臂值里的围栏来源，按句柄 guard 发警告）。`d07` 第 7 行的 `W0201` 不是分歧：那是 `return own q`，`q` 是句柄形参来的 guard，这条警告是对的，修完后应保留；第 6 行的 `E0227` 才是围栏那一条。

**第 4 组：`island` 丢状态（`D111`）与控制流跳转（附录 A M2）**

```text
$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/i0_block_own_twice.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/i0_block_own_twice.jn:5:13
  |             ^ [E0201_USE_AFTER_OWN] 绑定 x 已移交，不能再 own
check：共 1 条诊断（1 错误，0 警告）。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/i1_rcheck_drop_then_use.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/i2_rcheck_own_twice.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/i3_uncheck_own_twice.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/i5_mask_own_twice.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/i6_rcheck_loop_own.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_v2_probes/l0_block_break.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_v2_probes/l0_block_break.jn:9:13
  |             ^ [E0201_USE_AFTER_OWN] 绑定 x 已移交，不能再 own
check：共 1 条诊断（1 错误，0 警告）。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_v2_probes/l1_rcheck_break.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_v2_probes/l2_uncheck_continue.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_v2_probes/l3_mask_break.jn
check：零诊断通过。
```

`l0` 是对照：普通 `if` 块里 `sinkv(own x); break`，出循环后再 `own x` 报 `E0201`。`l1`（`rcheck`）、`l3`（`mask`）是同样的写法，`l2` 是 `uncheck` 块里 `sinkv(own x); continue`（回边上 `x` 已移交）；三者零诊断，因为岛内 `break` / `continue` 被 `jumpLoop` 忽略，岛内的移交又随整栈还原丢失。

**第 5 组：“围栏外的位置”（附录 A M1）与 `raise`（附录 A m5）**

```text
$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k1_alias_getmut_inside.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k4_safe_inside.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k2_alias_getmut_outside.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k2_alias_getmut_outside.jn:6:5
  |     ^^^^^^^^^^^^^ [E0227_RCHECK_GUARD_ESCAPES_FENCE] `rcheck` 围栏内取出的 guard 不能存入围栏外的位置 `r`（离开围栏后它的计数槽已无人负责；`@safe` 不豁免，next/05 §5.2）
  = 修复建议：undefined
check：共 1 条诊断（1 错误，0 警告）。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k3_placecall.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k3_placecall.jn:5:5
  |     ^^^^^^^^^^^^^^^^^^^^^^^^^ [E0227_RCHECK_GUARD_ESCAPES_FENCE] `rcheck` 围栏内取出的 guard 不能存入围栏外的位置 `hh`（离开围栏后它的计数槽已无人负责；`@safe` 不豁免，next/05 §5.2）
  = 修复建议：undefined
check：共 1 条诊断（1 错误，0 警告）。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_v2_probes/k5_mut_param_alias_inside.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_v2_probes/k5_mut_param_alias_inside.jn:5:5
  |     ^^^^^^^^^^^^^^^ [E0227_RCHECK_GUARD_ESCAPES_FENCE] `rcheck` 围栏内取出的 guard 不能存入围栏外的位置 `out`（离开围栏后它的计数槽已无人负责；`@safe` 不豁免，next/05 §5.2）
  = 修复建议：undefined
check：共 1 条诊断（1 错误，0 警告）。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_v2_probes/k6_local_owner_inside.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a01_raise_err.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/a01_raise_err.jn:6:14
  |              ^^^^^^^^ [E0217_PAYLOAD_NOT_PLAIN] `Er.A` 的载荷字段 `#0` 不是 Tier-1 纯值
check：共 1 条诊断（1 错误，0 警告）。
```

`k6` 是正例：围栏内新建的拥有存储的局部 `var h: Hold`，`h.slot = v[i]` 只在围栏内使用，现在零诊断，改完后也必须零诊断。

**第 6 组：补丁指标基线**（`python3 docs/tests/patch_census.py compiler`，`7e34e34d`，整行原样）

```text
| `verify/borrow_cfg/build.ts` | 12 | 1 | 1 | 2 | 14 | 0 | 1 |
| `verify/decl_check.ts` | 5 | 3 | 4 | 134 | 33 | 0 | 6 |
| `verify/ownership_checker.ts` | 12 | 6 | 1 | 11 | 11 | 21 | 0 |
| **合计** | 49 | 21 | 6 | 262 | 102 | 35 | 9 |
```

列依次是 S、F、T、R、W、K、G。

---

### 1.3 前置核查结论

1. **执行次序保证产生点先写入：** 见 §1.2 表最后一行。依赖实现的那一遍（`sema/check.ts:120`）包在 `withSkipsMuted` 里，诊断丢弃、只取 `flowImpls`；`rcheck` guard 不能跨函数，对 `flowImpls` 无影响。
2. **所有权检查器里有没有围栏边界、“围栏外”怎么判：** 现在没有，`rcheck` 被降成 `island`（§1.2）。v2 的做法：
   - `rcheck` 降成新的 **`BcStmt`** 变体 `{ kind: "fence", names, body, span }`，在当前栈上按普通块检查（§2.3）；
   - “围栏外的位置”**不再用纯水位判定**（附录 A M1）。只有“本围栏内新建的、拥有存储的局部”、且字段 / 下标写的路径上不经过引用，才算围栏内（整体覆写绑定自己的槽不看类型），判定式见 §2.6 第 2 行的 `fenceLocalOwner`。
3. **管道与 `own self` 在所有权检查器里的形态：** 管道在 `core/lower.ts:65` 的 `lowerPipe` 降成 `CallExpr`，左端是 `mode: null` 的 `OwnExpr`，`effective`（`ownership_checker.ts:2446`）把它归一成 `own`，`checkArg`（`:2461`）在 `:2479` 调 `noteGuardOwnArg`；漏报只因 `:2703` 对 `fence` 让路。载体 `own self` 接收者经 `:2879` 进 `checkReceiver`（`:2745`），`:2763` 的 `own` 分支没有调 `noteGuardOwnArg`。
4. **模式绑定与 `for` 绑定的入口：** `borrow_cfg/build.ts` 里 `val` 解构、`match` 臂、`is` 条件、`for` 元素都先由 `patternBinds`（`build.ts:281`）或 `narrowBind`（`:438`）产出 `ProducedBind`，再由 `bindStmt`（`:342`）统一造成 `{ kind: "bind", borrow: "borrow" | "consume", host, sel, … }`；所有权检查器里统一进 `checkBind` 的 `:871–907` 分支。在这一个分支从 `st.host` 取来源，所有模式写法一次覆盖。
5. **`E0227` 搬到所有权检查器后 `span` 与文案是否变化：** v1 断言“完全一致”，没有实测，v2 撤回这个断言（附录 A m7）。改为 Batch 3 的验证项：§8.1 Batch 3 列出存量 `E0227` 语料迁移前的 `span`（已在 `7e34e34d` 上实测，见 §8.4），迁移后逐条对照，有变化的逐个说明。文案沿用 `decl_check.ts:6870`、`:8582`、`:8601` 三条原文，同批给所有权检查器的 `FIX` 表（`ownership_checker.ts:89`）补 `E0227` 条目，修掉 `D112` 的 `undefined`。

---

## 2. 统一结构设计（单一来源 + 所有权检查器状态传递）

### 2.1 职责切分与核心不变量

```mermaid
flowchart LR
  subgraph DeclCheck["verify/decl_check.ts（只留产生点与类型规则）"]
    P1["RcheckStmt 清单名检查（E0347）"] --> P2["leafCompat：清单路径进 borrow T<br/>写 Expr.coerce += RcheckGuard<br/>（borrow(mut) T 报 E0326）"]
  end
  subgraph BorrowCfg["verify/borrow_cfg/build.ts"]
    P2 --> B1["RcheckStmt → BcStmt.fence(names, body)<br/>MaskStmt / UncheckStmt → BcStmt.block（R4 = A）"]
    B1 --> B2["val / var / 解构 / match / is / for / 管道<br/>统一成 bind / assign / call，BcExpr.src 挂 Core 节点"]
  end
  subgraph OwnCheck["verify/ownership_checker.ts（唯一传递与唯一消费）"]
    B2 --> S1["guardSources(BcExpr)<br/>穷尽 switch，无 default<br/>RcheckGuard → GuardSrc{kind:'fence', fenceSeq}"]
    S1 --> S2["Binding.guardSrc 传递<br/>checkBind（含模式 / for）· checkAssign（强 / 弱更新）<br/>phiMoved · 循环不动点 · 闭包载体"]
    S2 --> C1["E0227：return · 存入围栏外 · own 交出（含管道 / own self）"]
    S2 --> C2["E0202：guardLockHit 读存活绑定的 guardSrc"]
    S2 --> C3["W0201：同一出口，非 fence 来源才报"]
  end
```

**三条不变量：**

1. **单一产生点**：全编译器只有 `decl_check.ts:6914` 产生围栏 guard 标记（叶子 `Expr.coerce` 末尾的 `RcheckGuard`）。Batch 3 之后 `decl_check.ts` 不再有任何 guard 名字表，也不做逃逸遍历。
2. **单一来源表示**：只有所有权检查器的 `GuardSrc` 表达 guard 来源。`fence` 变体加一个字段 `fenceSeq`（来源所属围栏入口的声明序水位，Batch 3 才需要，Batch 2 先写 `-1` 占位且不读）：
   ```ts
   interface GuardSrc {
     readonly kind: "owner" | "owner-weak" | "fence" | "other";
     readonly name: string;      // owner / owner-weak / fence：根绑定名
     readonly seq: number;       // 根绑定的声明序
     readonly fields: readonly string[];
     readonly fenceSeq?: number; // 只对 fence：所属围栏入口时的 seqCounter
   }
   ```
   任何存活绑定只要可能装着 guard（静态类型含 guard，或是闭包，或类型未知），来源都记在它自己的 `Binding.guardSrc` 上，按 `(kind, name, seq, fields, fenceSeq)` 去重。**`guardSrc` 数组一律不可变：强更新、并集合并都产生新数组，不原地修改**，所以 `cloneOf` 的浅拷贝 `{ ...b }` 共享数组是安全的（附录 A m1）。
3. **单一消费层**：`E0227`、`E0202`（围栏锁与主柄位置锁）、`W0201` 都在所有权检查器的同一组出口上按 `GuardSrc.kind` 分流：含 `fence` 的走 `E0227`（`@safe` 不豁免），否则非 `@safe` 时走 `W0201`。

---

### 2.2 `decl_check.ts` 瘦身后的职责（Batch 3）

1. `interface Fence`（`:2860–2864`）删去 `guards` 与 `outer`，只留 `roots`（清单名在进入围栏时的类型，`fenceRootInfo` 用它认“还是不是清单里那个对象”）。
2. 保留：`RcheckStmt`（`:8807–8819`）的 `E0347`；闭包体另起 `ctx` 不带 `fences`（`:8033–8040`，`rc_in_closure_fence.jn` 继续报 `E0345`）；`fenceRootInfo`（`:6781`）与 `leafCompat`（`:6874`，`:6914` 写 `RcheckGuard`、`borrow(mut) T` 报 `E0326`）。
3. 删除：`fenceSource`（`:6809`）、`mentionsFenceSource`（`:6815`）、`isVariantCtorCall`（`:6830`，实现时 grep 确认无其他调用者再删）、`carriesFenceGuard`（`:6843`）、`noteFenceBinding`（`:6858`）及调用（`:8426`）、`checkFenceOwnArgs`（`:6866`）及调用（`:7283`）、赋值逃逸判定（`:8578–8583`）、`return` 逃逸判定（`:8599–8602`）。

---

### 2.3 块语句的降级：`rcheck` 进当前栈，`mask` / `uncheck` 按 `R4`（Batch 1）

**现状**：三种块都降成 `island` 表达式（`build.ts:962–970`），检查时克隆栈、出岛整栈还原（`ownership_checker.ts:781–795`）。后果见 §1.2 第 4 组：块内移交 / `drop` 丢失（`D111`）、块内 `break` / `continue` 被忽略、块内 `return` 不终止外层控制流。

**v2 改法：**

1. **IR**（`borrow_cfg/ir.ts` 的 `BcStmt`）新增：
   ```ts
   | { readonly kind: "fence"; readonly names: readonly string[]; readonly body: readonly BcStmt[]; readonly span: SourceSpan }
   ```
2. **构建**（`build.ts:962–970`）：`RcheckStmt` 单独一支，产出 `fence`；`MaskStmt` / `UncheckStmt`：
   - **`R4` 取 A（建议）**：产出普通 `{ kind: "block", stmts: desugarBlock(s.body).stmts, span }`。此后 `build.ts` 不再产出 `island` 表达式，`ir.ts:80` 的 `island` 变体随之删除，`ownership_checker.ts` 的 `case "island"`（`:1517` 来源溯源、`:3167` 检查）一并删除；`island()` 方法只留给闭包体（`:3108`）。`BcExpr` 变体从 19 个变成 18 个。
   - **`R4` 取 B**：`mask` / `uncheck` 仍产出 `island`，`D111` 对这两种块保持开放（另行登记退役计划）；`island` 变体保留，§2.4 给出它的来源规则，§5 FC-11 兜住“围栏 guard 在岛内写进岛外绑定”。
3. **检查**（`ownership_checker.ts:804` 的 `checkStmtBody`）：`case "fence"` 与 `case "block"` 一样调 `this.checkBlock(st.body)`，在当前栈上压一层普通块帧（出块弹帧、析构块内局部），块内对外层绑定的移交、`drop`、来源更新真实生效；`break` / `continue` 进入外层循环的 `LoopExits`；`return` / `raise` 让 `flow` 变成 `"return"`。Batch 3 再在 `case "fence"` 里压 / 弹围栏帧（§2.6）。
4. **预期的行为变化**（Batch 1 的新增拒绝与诊断变化，`impact_scan` 逐个说明，附录 A M2 第 3 条）：
   - **块内移交、块后再用**变成 `E0201`：`i1`、`i2`、`i6`（`rcheck`），`R4` 取 A 时还有 `i3`（`uncheck`）、`i5`（`mask`）；
   - **块内 `break` / `continue` 对外层循环生效**：`l1`（`rcheck` 里 `break` 后出循环再 `own`）、`l2`（`uncheck` 里 `continue`，回边上已移交，报在循环 `span` 的“循环回边上看见 x 已移交”）、`l3`（`mask` 里 `break`）变成 `E0201`；`l2`、`l3` 只在 `R4` 取 A 时变；
   - **块内 `return` / `raise` 终止外层控制流**：块后的语句静态不可达，不再检查（与普通 `if` 块里 `return` 后的语句相同）；不会产生新拒绝，可能减少块后语句上原有的诊断，`impact_scan` 里单列。
   - 对照：`i0`、`l0`（普通 `if` 块）现在就报 `E0201`，不变。

---

### 2.4 有效类型、载体谓词与穷尽的 `guardSources`（Batch 2）

1. **有效类型 `effTyOf(e)`**：`tyOf`（`:855–858`）读转换前的 `e.src.ty`。新增 `effTyOf(e)`：`e.src.coerce` 里有 `RcheckGuard` 时取 `toCoreType(rg.to)`（`RcheckGuard.to` 是 `Ty`，定义在 `core/ast.ts:63`；`toCoreType` 由 `borrow_cfg/build.ts` 导出，`ownership_checker.ts:33` 已导入）；否则 `coerce` 非空取最后一节的 `to`；否则回退 `tyOf(e)`。`tailGuards`（`:2708–2710`）改成直接 `return this.guardSources(e)`，不再先用 `containsGuard(this.tyOf(e))` 短路（`b14`、`d06` 的根因）。
2. **载体谓词 `mayCarryGuard(ty)`**：`ty === null` 或含未知类型 → `true`（失败关闭）；`ty.kind === "closure"` → `true`（闭包类型不写捕获清单，`borrow_cfg/types.ts:262` 的 `containsGuard` 对它恒为 `false`，但闭包值可以装 guard）；其余按 `containsGuard(this.model, ty)`（`i64`、`String`、`handle T` 等精确为 `false`，读出标量 `g.v` 不会被染上来源）。
3. **`guardSources(e)` 穷尽分派**：删掉 `:2666` 的 `default:`，末尾写 `const _exhaustive: never = e`（FC-2）。转换链有 `RcheckGuard` 时直接返回 `fence` 来源（根绑定查不到时按 FC-1）。否则按 `e.kind`：

   | `BcExpr.kind`（`ir.ts`） | 来源 | 补上的盲区 |
   | :--- | :--- | :--- |
   | `literal`、`opaque` | `containsGuard(model, effTyOf(e)) ? [GUARD_OTHER] : []` | — |
   | `own` | `guardSources(e.inner)` | — |
   | `ident`、`self` | 绑定 `b`：`b === null` 返回 `[]`；`b.guardSrc !== undefined` 返回它（**不再要求 `containsGuard(b.ty)`**，闭包变量也能带来源）；否则 `containsGuard(model, b.ty) ? [GUARD_OTHER] : []` | 闭包变量 |
   | `field` | `!mayCarryGuard(effTyOf(e))` 返回 `[]`；否则 `guardSources(e.target)` | `own w.slot` 原落 `default` |
   | `index` | `indexOpCall(e)`（`:948`）非空时按调用：`containsGuard(model, effTyOf(e)) ? [GUARD_OTHER] : []`；否则同 `field` | `own arr[0]` |
   | `struct`、`alloc` | 各字段并集 | — |
   | `arrlit` | `items` 与 `fill` 的并集 | 原漏 `fill` |
   | `stackalloc` | `fill` 非空且 `mayCarryGuard(effTyOf(e))` 时取 `fill`，否则 `[]` | 完备性 |
   | `seq` | `op` 为空（元组）或 `op === "??"`（二元算符统一降成 `seq`，`build.ts:552`）时取各分量并集；其余算符 `containsGuard(model, effTyOf(e)) ? [GUARD_OTHER] : []` | `opt ?? v[i]` |
   | `coalesce` | `guardSources(e.left)`（`left ?? return / break / continue` 的结果就是解包后的 `left`，`build.ts:526–528`） | 原落 `default` |
   | `branch` | 各臂尾 `armOrg.get(t)?.guards ?? guardSources(t)` 的并集；`e.fallthrough === true` 且 `mayCarryGuard(effTyOf(e))` 时再并 `guardSources(e.cond)`（`catch` 成功直落，`build.ts:665` 起的 `CatchExpr`） | `catch` 成功侧 |
   | `closure` | 捕获项的并集：`c.init` 非空取 `guardSources(c.init)`，否则取外层绑定 `lookup(c.name)` 的 `guardSrc` | 闭包作为一等载体 |
   | `call` | 变体构造（`variantPayload(e.callee) !== null`）取实参并集；否则 `containsGuard(model, effTyOf(e)) ? [GUARD_OTHER] : []` | — |
   | `unwrap` | 主柄 `P.get()?` / `P.weak().get()?` 规则不变（`:2646–2665`）；普通 `?` / `.await` 透传 | — |
   | `loop` | `[]`（`while` / `for` 是 `void`） | — |
   | `island`（仅 `R4` 取 B 时存在） | `[]`（岛是语句块，值恒为 `void`，不产出值）；岛内写外层绑定的来源由 FC-11 兜住 | 附录 A m3 |

---

### 2.5 来源的传递律（Batch 2）

1. **普通 `val` / `var`**（`checkBind` 的 `:909` 起普通分支）：在 `consumeInit` 之前算 `srcs = guardSources(st.init)`（`own g` 会把 `g` 置为 `moved`，但读 `g.guardSrc` 不看 `state`）。`srcs.length > 0 || mayCarryGuard(ty) && containsGuard(…)` 时写 `guardSrc: dedup(srcs)`（改动点 `:944`）。
2. **模式与 `for` 绑定**（`:871–907`）：`st.host` 非空且 `mayCarryGuard(ty)` 时取 `guardSources(st.host)` 写进新绑定。同一模式里的标量分量（`n: i64`）`mayCarryGuard` 为假，不挂来源。`host === null` 的借用 / 消费绑定按 FC-4 断言。
3. **赋值**（`checkAssign`，`:963`）：右值来源 `rhs = guardSources(st.value)` 在右值求值之后算。
   - **整变量覆写**（`fields` 为空、非下标、`op` 为空或 `=`）：旧值已析构（`core/02` §3.2），强更新 `b.guardSrc = rhs.length > 0 || containsGuard(model, b.ty) ? dedup(rhs) : undefined`（新数组）。
   - **字段 / 下标写**（含 `@operator("[]=")`、复合赋值）：其余槽位的 guard 可能还活着，弱更新 `b.guardSrc = union(b.guardSrc, rhs)`（新数组）。
   - **`placeCall`**（`:968–976`）：写入落在 guard 临时根覆盖的位置，不更新任何栈上绑定的来源；Batch 3 在这里判 `E0227`（§2.6）。
4. **栈克隆与汇合**：`cloneOf`（`:563`）不必改（不可变数组浅拷贝安全）。`phiMoved`（`:615`）对各正常出口的同一绑定做来源并集，写成新数组。`if c { k = v[i] }` 之后 `k` 带围栏来源。
5. **循环：回边不动点，带回滚的重跑**（附录 A M5 的第一种选择）。
   - **为什么不能照 `noteBackEdges` 做增量补报**：`noteBackEdges`（`:749–775`）只需回答“回边上某绑定是否已移交”，答案只看回边状态，报在循环 `span` 上就够。围栏锁和 `E0227` 要回答的是“下一轮迭代里，在 `k` 被重新赋值之前，有没有对根对象的冲突操作 / 有没有把 `k` 交出去”，答案取决于循环体内每个操作点上 `k` 是否仍持有旧来源。要增量补报，就得在第一趟里把每个锁查询点、每个流出点连同当时的栈快照记成事件表，再用回边增量重放一遍判定——那是一张以 AST 节点为键的旁注表（`patch_census` 的 `T`），并且在事件重放里复制了一份锁 / 流出判定逻辑，正是要消除的平行实现。重跑循环体复用同一份判定，不复制逻辑。
   - **算法**（`checkLoop`，`:709`）：
     1. 进入循环时照旧 `entry = cloneOf(parent)`，再取一个**回滚点**：`diagnostics.length`、`unknownSites`、`skipMark()`（skip_audit 新增的两个导出 `skipMark()` / `skipRollback(mark)`，截断事件数组；它在 `compiler/src/verify/skip_audit.ts`，不在 `patch_census` 的统计文件里）、`armOrg` 的副本、`seqCounter`、`stmtHooks.length`、`stmtHookMarks.length`、`frameScopeSeqs.length`、当前 `closureBoundary.reported` 与 `contractAccum` 的副本。回滚点是 `checkLoop` 的局部变量，不新增成员字段。`Checker` 其余可变成员字段**明确无需回滚**（附录 C cm1）：`stack`、`flow`、`loops` 由 `checkLoop` 自己克隆与还原；`curImpl`（`:233`）是只增不减的并集（循环体里的 `return` 与形参写入往 `ret` / `dests` 加元素，`:1189–1194`、`:1316–1317`），重跑时同样的元素再加一遍，结果不变；`inDrop`、`selfType`、`curSafe`、`curFn`、`curRet`、`curTypeParams`、`viewParams`、`legalRet` 是函数级的，只在 `checkFn` 入口 / 出口（`:482–534`）与闭包入口 / 出口成对设定，循环体内不改；`erasing`（`:322–324`）、`callReserve`（各处 `const saved = this.callReserve … this.callReserve = saved`）进出成对保存恢复，循环体结束时已回到进入时的值；`closureBoundary` 对象本身同理，只有它的 `reported` 集合要进回滚点；`impls` 只在 `checkFn` 末尾（`:525`）写。
     2. 用 `aug = entry` 跑一趟循环体（这一趟就是正式的一趟，诊断照常写）。
     3. 对回边集合（体尾 fallthrough 栈与各 `continue` 栈）逐个比较循环前已存在的绑定：回边上某绑定的 `guardSrc` 有 `aug` 里没有的项，就是增量 `Δ`。
     4. `Δ` 为空：结束（**没有 guard 流动的循环零额外开销**，存量代码几乎全部走这条路）。`Δ` 非空：回滚到回滚点（截断诊断与 skip 事件、恢复上述字段），`aug = aug ⊕ Δ`（对应绑定的来源取并集，新数组），回到第 2 步再跑一趟。
     5. 结束后照旧 `noteBackEdges` 与 `phiMoved`，只用最后一趟的回边。
   - **诊断去重**：不需要。每次重跑前诊断已经截断回滚点，最终留下的只有最后一趟的诊断；不存在“按 `(code, span, message)` 去重吞掉第二趟文案不同的诊断”的问题（附录 A M5 第 4 点）。
   - **`skip()` / `unknownSites`**：同样随回滚截断，最终只计最后一趟，不重复计数；不需要静音（附录 A M5 第 1 点）。
   - **`stmtHooks` / `armOrg`**：回滚时恢复到进入循环时的值，下一趟重新写；`armOrg` 有“已存在就不重算”的读法（`:657`），所以必须恢复副本，不能沿用上一趟的条目（附录 A M5 第 2 点）。
   - **嵌套循环**：每层循环在自己的 `checkLoop` 里独立做上面的不动点。外层重跑时，内层随外层的循环体重新检查，内层自己的不动点也重新算；外层回滚会连带丢掉内层上一趟的全部结果。
   - **上界**：每趟重跑都让循环前已存在绑定的来源集合严格增大，来源取自本函数内有限个产生点（`RcheckGuard` 节点、主柄 `get` 点、`GUARD_OTHER`），所以每层趟数 ≤ `可携带 guard 的循环前绑定数 × 本函数的来源种数 + 1`。实现时另设硬上限 **每层 8 趟**；到上限仍有增量时按 FC-9 处理。总工作量 ≤ 各层趟数之积；没有增量的层只跑 1 趟。
   - **撤回变异**：Batch 2 的 B2-M5“只跑一趟、不重跑”必须让 `M-ESC-06`、`M-LCK-04` 变红，且这两格不能被其他传递点杀掉（它们的冲突操作 / 流出点都在赋值之前，第一趟时 `k` 还没有围栏来源，只有重跑能看见）。
6. **闭包**：
   - **闭包值作为载体**：`val f = fn[own g]() -> i64 { return g.v }` 之后外层的 `g` 已移交，但 `f` 存活且 `f.guardSrc` 继承了 `g` 的来源（§2.4 `closure` 行 + 本节第 1 条），`guardLockHit` 扫栈时在 `f` 上命中，`v.clear()` 照常 `E0202`。
   - **闭包体内的绑定**：`capBinds`（`:3087–3105`）继承捕获前外层绑定的 `guardSrc`；`capBinds` 与闭包形参（`:3107`）的 `seq` 改成 `this.seqCounter++`（现状 `:3103` 写死 `0`、`:3107` 用下标），保证 `bindingAt(name, seq)` 不与外层绑定碰撞。
   - **闭包体内写外层**：不做 v1 的“岛出口写回”。闭包体里写进不是本闭包体内新建的绑定（`[mut x]` 捕获解析到的外层绑定、环境盒绑定、闭包形参）一律按“围栏外的位置”判（§2.6 第 2 行的条件 ⑤），写入时直接 `E0227`；这样不需要把岛内的来源更新带回外层。

---

### 2.6 统一消费规则（`E0202`：Batch 2；`E0227`：Batch 3）

记 `fenceSrcOf(srcs)` 为第一个 `kind === "fence"` 的来源。

| 出口 | 唯一拦截位置 | 触发条件 | 诊断与 `W0201` 的关系 |
| :--- | :--- | :--- | :--- |
| **1. `return`**（函数与闭包体） | `checkReturn`（`:1229`）：`branch` 值先 `checkExpr(value, "ret")` 填好各臂的 `armOrg`，再取 `srcs = guardSources(value)`；同时删掉 `:1233–1236` 为回避 `E0211` 叠报而加的 `RcheckGuard` 特判，改为“`fenceSrcOf(srcs) !== null` 时报 `E0227` 后只做 `checkExpr`，不进 `ownPlace`” | `fenceSrcOf(srcs) !== null` | `E0227` 报在 `return` 语句的 `span`，文案沿用 `decl_check.ts:8601`；`guardFlowOut`（`:2740`）已经只对非 `fence` 来源报 `W0201`，不叠 |
| **2. 存入围栏外的位置**（整变量、字段、下标、`@operator("[]=")`、复合赋值、`placeCall`） | `checkAssign`（`:963`）：在右值求值之后、各分支之前统一判（`placeCall` 分支 `:968` 与 `[]=` 分支 `:977` 也先过这一判） | `s = fenceSrcOf(guardSources(st.value))` 非空，且 `!fenceLocalOwner(b, s)`，其中 `fenceLocalOwner(b, s)` 当且仅当下面五条**全部**成立：① `st.placeCall === undefined` 且 `b !== null`；② `!b.isParam`；③ **写入路径不经过引用**（v3 按附录 C M1′ 改为按路径判）：**整体覆写**（`st.fields` 为空且不是下标写）时本条自动成立——写进的是绑定自己的槽，不看它是什么类型（围栏内 `var k: borrow T` 的 `k = v[i]` 只是换掉 `k` 自己槽里的值，`c04`）；**字段或下标写**时要求 `b.owned === true`，并且沿写入路径（Batch 3 给 `assign` 加的有序路径 `st.path`，见 §4.2）从根开始、到**最后一段之前**的每个前缀（含根本身）的类型都已知、不是 `unknown`、本身不是引用哨兵（`ty.kind === "name" && isRefSentinel(ty.name)` 为假，`borrow_cfg/types.ts:196`：`borrow T`、`borrow(mut) T`、`handle T`、`handle(own) T` 都是）。前缀类型从 `b.ty` 起逐段下钻：字段段用 `fieldType`（`ownership_checker.ts:371`），下标段用 `elemType`（`borrow_cfg/types.ts:127`）；**每段先判哨兵再下钻**（`elemType` 内部会 `autoDeref`，不能让它把引用剥掉以后再判）；任何一段类型推不出 → 判围栏外（FC-12）。`k1` 根是 `borrow(mut) Hold`、`n1` 经 `w.r: borrow(mut) Hold`，都在最后一段之前经过引用，判围栏外；④ `b.seq >= s.fenceSeq`；⑤ 不在闭包体内，或 `b.seq >= 闭包入口水位`（`closureBoundary` 对象上新增 `entrySeq` 属性，闭包入口 `:3079` 写入） | `E0227` 报在赋值语句 `span`，目标名取 `st.base`，文案沿用 `decl_check.ts:8582`；`:1060–1076` 的 `W0201` 已经只对非 `fence` 来源报，不叠 |
| **3. `own` 交出**（自由函数、方法、容器 `push`、管道左端、闭包调用、载体 `own self` 接收者、签名未知时显式写出的 `own`） | `noteGuardOwnArg`（`:2701`）：调用点 `checkArg`（`:2479`）不变，**新增** `checkReceiver` 的 `own` 分支（`:2763`，非 guard 接收者时）与签名未知分支（`:2851`，FC-6） | `fenceSrcOf(guardSources(e)) !== null` → `E0227`；否则 `containsGuard(model, effTyOf(e))` → `W0201` | `E0227` 报在实参 / 管道左端 / 接收者的 `span`，文案沿用 `decl_check.ts:6870`；`:2703` 的“见 `fence` 让路”改成“见 `fence` 报 `E0227`” |
| **4. 闭包捕获逃逸** | 不单设出口：闭包值的来源含所捕获的 `fence` 来源（§2.4），闭包经 1～3 离开围栏时在那里报；留在围栏内用完的闭包零诊断 | 经 1～3 | `E0227`；`:3008` 的捕获 `W0201` 已只对非 `fence` 来源报 |
| **5. 清单根对象冲突锁**（`own`、`drop`、整体覆写、字段 / 下标覆写、复合赋值、`mut` 实参、`mut self`、`[own v]` / `[mut v]` 捕获、`mut dyn` 擦除） | `guardLockHit`（`:2672`），调用点 `:1052`（赋值）、`:1916`（`checkFrozen`）、`:2385`（`ownPlace`）不变 | 栈上存在 `state === "alive"` 的绑定，其 `guardSrc` 含 `{ kind: "fence", name: b.name, seq: b.seq }`；粒度由 §7 决定 | `E0202`；持有者 `drop`、易主后不再存活、被非围栏值整体覆写、出作用域弹栈后立即解锁 |

**“围栏外的位置”为什么这样判**（附录 A M1）：v1 的纯水位规则 `dst.seq < fenceSeq` 假设“围栏内新建的绑定在出口前析构，所以写进它不算带出”。但析构的是绑定，不一定是它指向的存储：`k1` 里 `r: borrow(mut) Hold` 是围栏内新建的，写进 `r.slot` 的值落在句柄表对象里，活过围栏。只有写进**拥有存储**的局部、且写入路径上**不经过任何引用**，值才真正落在随绑定一起在围栏出口析构的存储里，才算留在围栏内。v2 只看根绑定的类型，第 2 轮评审指出两种判错（附录 C M1′）：写 guard 装在拥有存储局部的字段里（`n1`：`w: W` 拥有存储，但 `w.r` 是 `borrow(mut) Hold`，`w.r.slot = v[i]` 写进的是句柄表对象）会漏报；围栏内 `borrow T` 局部的整体覆写（`c04` 的 `k = v[i]`）会误报。所以条件 ③ 分两种写法：整体覆写换的是绑定自己的槽，guard 跟着绑定走，绑定在围栏内析构，不看类型；字段 / 下标写落在路径终点的存储里，路径上任何一个前缀是引用，终点就可能是别处的存储，判围栏外。形参、`placeCall`、闭包体里的外层绑定同理判围栏外（条件 ①、②、⑤）。拥有存储的局部本身再被交出（`return`、存入围栏外、`own` 交出），它的来源（§2.5）会让那个流出点报 `E0227`；围栏内的 `borrow T` 局部同样带着来源（§2.5 第 3 条强更新），它被交出时也会报——所以“写进围栏内的局部”不会成为旁路。

**嵌套围栏**：`guardSources` 遇到 `RcheckGuard` 时从内向外找第一个 `rootSeqs.get(rg.root) === root.seq` 的围栏帧，取它的 `startSeq` 作 `fenceSeq`（与 `decl_check.ts:6782` 起 `fenceRootInfo` 由内向外的查找同序）。内层围栏取的 guard 写进外层围栏声明的局部 → `b.seq < fenceSeq` → `E0227`（`rc_nested_escape.jn`）；内层围栏里取外层清单对象 → 命中外层帧 → 写进外层围栏内的拥有存储局部合法（`M-POS-04`）。

**围栏帧**：Batch 3 在 `case "fence"` 里压 / 弹 `{ startSeq: this.seqCounter, rootSeqs }`（`rootSeqs` 记清单名在入口处的 `Binding.seq`），存放在新成员字段 `private fences: { readonly startSeq: number; readonly rootSeqs: ReadonlyMap<string, number> }[] = []`（`patch_census` 的 `K` +1，§8.1 Batch 3）。

---

## 3. 全流水线消费方逐阶段核对（SOP §4.2 第 2 项）

对照[架构指南](../../rules/compiler_architecture_guide.md) §1 逐阶段核对：改完以后没有平行表，没有按裸名索引的第二张表。`RcheckGuard` / `RcheckStmt` 在 `compiler/src` 里出现的全部文件（`grep -rln "RcheckGuard\|RcheckStmt" compiler/src`，`7e34e34d`）：`core/ast.ts`、`frontend/ast_printer.ts`、`frontend/surface_ast.ts`、`grammar/ebnf_sync.ts`、`grammar/jenny_grammar.spec.ts`、`syntax/core_stmt/index.ts`、`verify/borrow_cfg/build.ts`、`verify/bounds_prover.ts`、`verify/decl_check.ts`、`verify/effect_inferencer.ts`、`verify/ownership_checker.ts`。

| 阶段 | 模块 | 对围栏 / guard 来源的读写 | 平行表核查 |
| :--- | :--- | :--- | :--- |
| 1 解析 | `syntax/core_stmt/index.ts:121`（产出 `RcheckStmt`）；`frontend/surface_ast.ts:595`、`frontend/ast_printer.ts:496` | 只解析 / 打印语法 | 无表 |
| 1 文法真值源 | `grammar/ebnf_sync.ts`、`grammar/jenny_grammar.spec.ts` | 生成物，不涉及语义 | 无表 |
| 2 Core | `core/ast.ts:63`（`RcheckGuard` 定义）、`:807`（`RcheckStmt`）；`core/lower.ts:65`（管道降成调用）、`:21` / `:99`（记忆化） | 只定义类型、做去糖；`lower.ts:47` 的 `{ ...copyFields(o), value }` 在 `decl_check` 之前运行，此时节点上还没有 `coerce` | 无表 |
| 2 名字解析 | `resolve/resolver.ts` | 按通用块遍历 `RcheckStmt` 的体（文件里没有 `RcheckStmt` 专门分支），不读 `RcheckGuard` | 无表 |
| 3 类型检查 | `verify/decl_check.ts` | **唯一产生点**（`:6914`）。Batch 3 删去 `Fence.guards`、`Fence.outer` 与 §2.2 第 3 条列的全部函数 | Batch 3 后清零；剩下的 `Fence.roots` 只是清单根的类型对照，按围栏帧作用，不是来源表 |
| 3 越界证明 | `verify/bounds_prover.ts:355`、`:764`、`:834` | `RcheckStmt` 按块遍历，只关心 `uncheck` 围栏的下标证明（`E0711`），不读来源 | 无表 |
| 3 效果推导 | `verify/effect_inferencer.ts:1128` | `RcheckStmt` 按块遍历推能力标签，不读来源 | 无表 |
| 3 借用控制流 | `verify/borrow_cfg/ir.ts`、`build.ts` | Batch 1 起 `RcheckStmt` → `BcStmt.fence`；`buildBcExpr`（`:472–476`）把 Core 节点挂到 `src`，`RcheckGuard` 随 `src.coerce` 进入所有权检查器 | 无表 |
| 3 所有权 | `verify/ownership_checker.ts` | **唯一传递与消费点**：`guardSources` 读 `src.coerce`，`Binding.guardSrc`（按绑定对象身份，`(name, seq)` 区分遮蔽）承载来源；`E0227` / `E0202` / `W0201` 同一层报 | 唯一真值状态 `Binding.guardSrc`；Batch 3 的 `fences` 栈只存围栏入口水位与清单根的 `seq`，不存 guard |
| 4 后端 | `backend/js/gen.ts`、`runtime/jrt.ts` | 不读 `RcheckGuard`，也不认 `RcheckStmt` 专名（`grep` 无匹配）；运行期计数属 `S2.2-3` | 无表 |

---

## 4. 构造 / 浅拷贝触点清单（SOP §4.2 第 3 项）

### 4.1 `Expr.coerce` 的写入与拷贝

| 位置（`7e34e34d`） | 形态 | 与 `RcheckGuard` 的关系 | 策略 |
| :--- | :--- | :--- | :--- |
| `core/ast.ts:63` | `Coercion` 定义，`RcheckGuard.to: Ty` | 定义处 | 不变 |
| `core/lower.ts:47` | `{ ...copyFields(o), value }` | 在 `decl_check` 之前运行，无 `coerce` | 不变 |
| `decl_check.ts:4349` | `{ ...e, kind: "IdentExpr", name: c.name }` 临时节点，只传给 `synth` | 不挂进树 | 不变 |
| `decl_check.ts:5905` | `compatCo` 外层可空包装 `cs.map((c) => ({ ...c, to: outer }))` | 展开保留 `kind` / `root` / `fields`，只改 `to`；`borrow? T` 被 `E0304` 封禁，围栏取值进不了这条路 | 不变；`effTyOf` 认 `RcheckGuard` 时取它自己的 `to` |
| `decl_check.ts:5913`、`:6309` | `ResultLift` 进入 `compatCo` / `literalCompatCo` 的结果 `cs` | `:6914` 写成 `[...(cs ?? []), RcheckGuard]`，`RcheckGuard` 总在最后 | 不变 |
| `decl_check.ts:6738`、`:6742`、`:6895`、`:6914`、`:7255`、`:8386` | 6 处 `coerce = …` | `:6914` 写 `RcheckGuard`；`:6738` / `:7255` 是 `HeapUnbox`（`:7255` 作用于下标子表达式）；`:6742` / `:6895` 是普通兼容 / 字面量转换；`:8386` 是元组 / 数组字面量整体的 `NullLift`。除 `:6914` 外都不作用于围栏取值的叶子 | 不变 |

### 4.2 `BcExpr` 的构造与浅拷贝

| 位置 | 形态 | `src` 是否保留 | 策略 |
| :--- | :--- | :--- | :--- |
| `build.ts:472–476` | `buildBcExpr`：`b.src = e`（透明包装返回内层节点时保留内层 `src`） | 主挂载点 | 不变 |
| `build.ts:526–528` | `??` 加发散右侧 → `coalesce` | `left` 经 `buildBcExpr`，保留 | 不变 |
| `build.ts:538–543` | `&&` / `\|\|` → `branch` | 子项经 `buildBcExpr` | 不变 |
| `build.ts:552` | 其余二元算符（含 `??` 值合并）→ `seq(op)` | 子项经 `buildBcExpr` | 不变 |
| `build.ts:787–828`（`case "AssignStmt"`）、`ir.ts:139–153` 的 `assign` 变体 | 赋值左值：`fields` 是扁平的字段名（下标之后的字段也并进来，`a[i].g` 记成 `fields: ["g"]`、`indexed: true`），丢了段的次序 | 与 `src` 无关 | **Batch 3 新增**有序路径 `path: readonly ({ kind: "field"; name: string } \| { kind: "index" })[]`（只含第一个 `PlaceCall` 之前的段），在同一个 `for (const seg of s.target.path)` 循环里顺手填；供 §2.6 条件 ③ 逐段下钻。`fields` / `indexed` / `indexes` 保留不动，其他读者不受影响；遍历 `path` 用 `if` 判段种类，不写 `switch (seg.kind)`（`patch_census` 的 `W` 不变） |
| `build.ts:438` | `narrowBind` 合成 `__narrow_N` 绑定，`hostExpr: buildBcExpr(e)` | 宿主保留 `src` | 不变 |
| `ownership_checker.ts:948–960` | `indexOpCall` 合成 `call` | 原样引用 `e.target` / `e.index` | 不变 |
| `ownership_checker.ts:983–985`、`:1014–1016` | `checkAssign` 为算符合成的左值 `lvExpr` | 只作接收者检查，右值 `st.value` 原样传入 | 不变 |
| `ownership_checker.ts:2806–2816` | `pipeMut` 返回 `{ ...call, args }` | 保留 `call.src`；被补 `mut` 的实参只改 `BcArg.mode` | 不变 |
| `ownership_checker.ts:3022` | 闭包捕获检查合成 `{ kind: "ident", name: c.name }` | 经 `lookup` 读 `Binding.guardSrc`，不依赖 `src` | 不变 |

### 4.3 `Binding` 的构造与拷贝（全仓只在 `ownership_checker.ts`）

| # | 位置 | 现状 | 策略 |
| :- | :--- | :--- | :--- |
| 1 | `paramBinding`（`:461`），调用点 `:516`（函数形参）、`:3107`（闭包形参） | 不设 `guardSrc`；闭包形参用下标 `i` 作 `seq` | 函数形参不变；闭包形参改 `this.paramBinding(p, this.seqCounter++)`（Batch 2） |
| 2 | `cloneOf`（`:563`） | `{ ...b }`，`guardSrc` 共享同一数组（不是丢弃，附录 A m1） | 不改代码；靠“`guardSrc` 不可变、更新都产生新数组”的约定保证安全，Batch 2 加一条单元测试锁住 |
| 3 | `phiMoved`（`:615`） | 不合并 `guardSrc` | Batch 2：各正常出口取并集，写新数组 |
| 4 | `checkBind` 模式 / `for` 分支（`:871–907`） | 不设 `guardSrc` | Batch 2：从 `st.host` 继承（§2.5 第 2 条） |
| 5 | `checkBind` 普通分支（`:909–945`） | 只在 `containsGuard(model, ty)` 时写（`:944`） | Batch 2：§2.5 第 1 条 |
| 6 | 闭包 `capBinds`（`:3087–3105`） | 不设 `guardSrc`，`seq: 0`（`:3103`） | Batch 2：继承捕获前的 `guardSrc`，`seq: this.seqCounter++` |
| 7 | `checkLoop` 回滚点（新增，Batch 2） | — | 只恢复栈外的字段（§2.5 第 5 条），栈本身沿用 `entry` 克隆；`Δ` 并入用新数组 |

---

## 5. 必做失败关闭防线清单（SOP §4.2 第 4 项）

实现时逐条落地，G4 在任务日志里逐号回填 `文件:行号`；要省略任何一条先请示用户。

| 编号 | 场景 | 失败关闭动作 | 批次 / 落点 |
| :--- | :--- | :--- | :--- |
| **FC-1** | `src.coerce` 有 `RcheckGuard`，但 `lookup(rg.root)` 为 `null`，或找不到匹配 `(rg.root, root.seq)` 的围栏帧 | 造最严来源 `{ kind: "fence", name: rg.root, seq: root?.seq ?? -1, fields: rg.fields, fenceSeq: Number.MAX_SAFE_INTEGER }`：`fenceLocalOwner` 的条件 ④ 对任何绑定都不成立，一切外存 / `return` / `own` 交出必报 `E0227`；不退化成 `GUARD_OTHER` 或 `[]`。锁这一侧：`seq: -1` 命中不了任何根，所以根绑定查不到时另抛内部断言（`RcheckGuard` 的根在 `decl_check` 里已确认是当前作用域里的绑定，所有权检查器查不到说明两边作用域不一致，是实现缺陷） | Batch 2 写锁侧断言；Batch 3 写 `fenceSeq` / `guardSources` |
| **FC-2** | `guardSources` 遇到新增的 `BcExpr` 变体 | 删 `default:`，末尾 `const _exhaustive: never = e`，新变体编译不过 | Batch 2 / `guardSources` |
| **FC-3** | 绑定目标类型未知（`ty === null` 或含未知），但来源含 `fence` | `mayCarryGuard` 对未知类型为真，照常挂来源；未知类型本身另有 `E0348` / skip 兜底 | Batch 2 / `mayCarryGuard`、`checkBind`、`checkAssign` |
| **FC-4** | 模式 / `for` 绑定（`st.borrow` 为 `"borrow"` / `"consume"`）的 `st.host === null` | **抛内部断言**（附录 A m6）：这类绑定只由 `bindStmt`（`build.ts:342`）产出，它总带 `host`，`host === null` 说明 IR 构建出错。v1 的保守来源 `name: "", seq: -1` 命中不了锁，形同静默放行，删除 | Batch 2 / `checkBind` |
| **FC-5** | 赋值目标在栈上查不到（`b === null`）或带 `placeCall`，右值来源含 `fence` | 按“围栏外”报 `E0227`（`fenceLocalOwner` 条件 ①） | Batch 3 / `checkAssign` |
| **FC-6** | 调用签名未知（`:2851` 的 `sig === null` 分支），某实参写成 `own expr`（含管道降出的 `own`）且来源含 `fence` | 在该分支对 `a.mode === "own" \|\| a.expr.kind === "own"` 的实参调 `noteGuardOwnArg(a.expr, a.span)`，报 `E0227` | Batch 3 / `checkCall` 一带 |
| **FC-7** | 围栏内对清单对象的只读方法调用进 `borrow T` 位（`next/05` §5.1 待裁定），或闭包体内用清单名 | `fenceRootInfo` 只认清单对象的字段 / 下标链，闭包体 `ctx` 不带 `fences`，其余返回 `null`，落普通兼容判定报 `E0345` | 不变 / `decl_check.ts:6781`、`:6874` |
| **FC-8** | `checkStmtBody`（`:804`）遇到新的 `BcStmt` 变体（含 `fence`） | 末尾加 `const _exhaustive: never = st`；不允许把 `fence` 再降回 `island` | Batch 1 / `checkStmtBody` |
| **FC-9** | 循环不动点到达每层 8 趟上限仍有增量 | 不再重跑：把本函数内出现过的全部 `fence` 来源并入所有可携带 guard 的循环前绑定，再跑最后一趟（宁可多报 `E0202` / `E0227`，不少报），并记 `skip("guard-loop-cap", "capability", …)` 让 E34 门禁看得见 | Batch 2 / `checkLoop` |
| **FC-10** | 循环回滚点漏掉了某个会被循环体改写的成员字段 | Batch 2 的单元测试对 `Checker` 的可变成员字段做清单比对（`private x = …` 全部列出，新增字段不在“回滚点已覆盖 / 明确无需回滚”两张清单里时测试失败），防止以后加字段忘了回滚。两张清单的初值见 §2.5 第 5 条（“明确无需回滚”含 `curImpl`、`inDrop`、`erasing`、`callReserve` 等，各写理由） | Batch 2 / `tests/sema` |
| **FC-12** | 字段 / 下标写的写入路径上某个前缀的类型推不出（`fieldType` / `elemType` 返回 `null`，或是 `unknown`），右值来源含 `fence` | 判围栏外，报 `E0227`（附录 C M1′）：说不清路径经不经过引用时，不能认为值留在围栏内 | Batch 3 / `checkAssign` |
| **FC-11** | 仅 `R4` 取 B：`mask` / `uncheck` 仍是 `island`，围栏 guard 在岛内写进岛外的绑定（岛出口会把这次来源更新丢掉） | 在岛内的赋值里，目标绑定位于岛入口之前的栈帧、右值来源含 `fence` 时直接报 `E0227`（与闭包体内写外层同一口径）；`R4` 取 A 时这条不需要 | Batch 3（仅 `R4` = B） |

---

## 6. 验收矩阵与报告全映射

实现时落进生成式矩阵（E29 或专用的围栏来源矩阵）与 `spec_corpus`，每个反例格都同时测 `@safe("…")` 变体，加糖 / 去糖写成对同构断言（SOP §5 G2）。

### 6.1 维度

- **S 初始来源**：`S1` 直接取值（`v[i]`、`s.f[i]`、`s.f`）；`S2` 具名绑定（`val g: borrow T = v[i]`）；`S3` 易主后的绑定（`val g2: borrow T = own g`）。
- **B 绑定 / 流转写法**：`B0` 表达式直通；`B1` `val` 名字；`B2a` `var` 整变量再赋值（先装非围栏值 `own p`，再 `k = …`）；`B2b` `var` 字段 / 下标写；`B2c` 循环回边赋值（`while c { <流出或冲突>; k = v[i] }`）；`B3` `val` 解构；`B4` `match` 臂模式（`own` 与借用两种）；`B5` `is` 模式（`if` / `guard` / `while`）；`B6` `for own` 与借用 `for`；`B7` 控制流壳臂值（`if` / `match` / `catch` 成功与恢复侧 / `??` 值合并 / `left ?? return` 解包）。
- **C 载体**：`C1` 裸 `borrow T`；`C2` 结构体；`C3` 元组；`C4` 枚举变体；`C5` 定长数组（列表与 `fill`）；`C6` 多层嵌套（含 `heap Hold`）；`C7` 闭包捕获。
- **O 流出点**（期望 `E0227`，加 `@safe` 仍 `E0227`，不叠 `W0201`）：
  - `O1` `return`（含 `return if / match …`）；
  - `O2` 存入围栏外的位置：外层 `var`、外层 `mut` / `own` 形参、字段、下标、`@operator("[]=")`、`placeCall`、**`O2-k` 围栏内新建的写 guard 别名，根就是写 guard**（`var r: borrow(mut) Hold = hh.get_mut()?; r.slot = v[i]`，探针 `k1`、`k4`）、**`O2-n` 写 guard 装在围栏内拥有存储局部的字段里**（`var w: W = W { r: hh.get_mut()? }; w.r.slot = v[i]`，探针 `n1`）、**`O2-c` 闭包体内写外层绑定**（`fn[own g, mut box]() { box = Hold { slot: own g } }`，§2.5 第 6 条）；
  - `O3a` `own` 实参给自由函数；`O3b` 给方法 / 内建容器方法；`O3c` 管道 `own x |> f()`；`O3d` 载体 `own self` 接收者（裸 guard 调 `own self` 仍是 `E0211`）；
  - `O4` 内层围栏流向外层围栏声明的局部；
  - `O5` 闭包体内流出：`fn[own g]() -> borrow T { return own g }`、`fn[own g](mut dst: Hold) { dst.slot = own g }`。
  - **不设 `raise` 流出点**（附录 A m5）：错误载荷只能是 `TrivialCopy ∧ Send`（§1.1 第 6 条），装 `borrow T` 的错误类型在声明处报 `E0217`（§1.2 第 5 组 `a01`；`a19` 的 `return err(…)` 同样被 `E0217` 挡住）。矩阵加一格 `M-ESC-16` 锁住这条前提。
- **B′ 块语句**（Batch 1，附录 A M2）：块形态 `rcheck` / `mask` / `uncheck` × 块内操作（`own x`、`drop x`、`own x; break`、`own x; continue`、`return`）× 块后操作（再 `own x`、读 `x`、出循环后 `own x`）。

### 6.2 `E0227` 逃逸格（`M-ESC-*`）

| 格号 | 组合 | 骨架（都在 `rcheck(v) { … }` 里，同测 `@safe`） | 期望 |
| :--- | :--- | :--- | :--- |
| `M-ESC-01` | `S1/S2/S3 × B0/B1 × C1..C7 × O1` | 各载体经 `return` 带出（含 `E0227-N1`、`N3`，第 1 轮 M1 表） | `E0227` |
| `M-ESC-02` | `S1/S2/S3 × B0/B1 × C1..C7 × O2`（不含 `O2-k`、`O2-c`） | 存入外层 `var` / `s.slot` / `out[0]` / 复合路径（`E0227-N2`、`a17`、`a18`、`rc_closure_assigned_out`、`k2`、`k3`、`k5`） | `E0227` |
| `M-ESC-02k` | `S1/S2 × B1 × C1/C2 × O2-k` | 围栏内新建 `var r: borrow(mut) Hold = hh.get_mut()?`，`r.slot = v[i]`（`k1`），加 `@safe`（`k4`） | `E0227`（`R5` 取 A） |
| `M-ESC-02n` | `S1/S2 × B1 × C2 × O2-n` | 围栏内新建 `var w: W = W { r: hh.get_mut()? }`（`struct W { r: borrow(mut) Hold }`），`w.r.slot = v[i]`（`n1`），同测 `@safe`；对照 `w` 在围栏外声明（`n3`）归 `M-ESC-02` | `E0227` |
| `M-ESC-02c` | `S2 × B1 × C2 × O2-c` | 围栏内 `var box: Hold = Hold { slot: own p }`，闭包 `fn[own g, mut box]() { box = Hold { slot: own g } }` 定义并调用 | `E0227`（报在闭包体内的赋值） |
| `M-ESC-03` | `S1/S2/S3 × B0/B1 × C1..C7 × O3a/O3b` | 自由函数、方法、`acc.push(own x)` | `E0227` |
| `M-ESC-04` | `S1/S2 × B2a × C1/C2/C7 × O1/O2/O3a/O3b` | `var k = own p; k = v[i]` 后各流出（`a02`、`a03`） | `E0227` |
| `M-ESC-05` | `S1/S2 × B2b × C2/C5/C6 × O1/O2/O3b` | `k.slot = v[i]` / `arr[0] = v[i]` 后流出（`a04`、`d15`） | `E0227` |
| `M-ESC-06` | `S1 × B2c × C1/C2 × O2/O3a` | `var k = own p; while c { s.slot = own k; k = v[i] }` | `E0227`（只能靠 §2.5 第 5 条的重跑变红） |
| `M-ESC-07` | `S1/S2 × B3 × C2/C3/C6 × O1/O2/O3a/O3c` | 解构后流出（`a05`） | `E0227` |
| `M-ESC-08` | `S1/S2 × B4 × C4/C6 × O1/O2/O3a/O3c/O3d` | `match` 臂绑定后流出（`a06`、`d01`） | `E0227` |
| `M-ESC-09` | `S1/S2 × B5 × C4/C6 × O1/O2/O3a` | `is` 绑定后流出（`d12`） | `E0227` |
| `M-ESC-10` | `S1/S2 × B6 × C5/C6 × O1/O2/O3b/O3c` | `for own` 绑定后流出（`a09`） | `E0227` |
| `M-ESC-11` | `S1/S2 × B7 × C1/C2/C4 × O1/O2/O3a` | 壳臂值直通或经绑定流出（`d06`、`d07`、`d13`） | `E0227`，不叠 `W0201` |
| `M-ESC-12` | `S1/S2/S3 × B1..B6 × C1..C7 × O3c` | 管道交出（`a11`、`d03`，交出后再用叠 `E0201`） | `E0227`（`d03` 另有 `E0201`） |
| `M-ESC-13` | `S1/S2/S3 × B0..B6 × C2/C4 × O3d` | 载体 `own self` 接收者（`a10`） | 调用点 `E0227` |
| `M-ESC-14` | `S1/S2 × B1/B2a/B2b × C1/C2 × O4` | 内层围栏的 guard 写进外层围栏局部（`rc_nested_escape`） | `E0227` |
| `M-ESC-15` | `S2 × B1/B2a × C1/C2/C7 × O5` | 闭包体 `return own g`、经闭包 `mut` 形参写出 | `E0227`（`R2` 取 A） |
| `M-ESC-16` | — | `error Er { A(borrow T) }` 后 `raise Er.A(v[i])` / `return err(Er.A(v[i]))`（`a01`、`a19`） | `E0217`（`raise` 不是流出点的前提） |

### 6.3 `E0202` 根对象锁格（`M-LCK-*`）

冲突操作 `K1` `own v`（含 `[own v]` 捕获）、`K2` `drop v`、`K3` `v = Vec.new()`、`K4` 内部覆写 / 复合赋值、`K5` `mut` 实参（含 `[mut v]` 捕获）、`K6` `mut self`（`v.clear()` / `v.push(…)`）；guard 状态 `L1` 存活（`E0202`）、`L2` `drop g` 后、`L3` 被非围栏值整变量覆写后、`L4` 出作用域后（`L2`～`L4` 零诊断）。

| 格号 | 组合 | 骨架 | 期望 |
| :--- | :--- | :--- | :--- |
| `M-LCK-01` | `B1 × C1..C7 × K1..K6 × L1` | `val g = v[i]` / `val w = Hold { slot: v[i] }` / `val f = fn[own g]() => g.v` | `E0202` |
| `M-LCK-02` | `B2a × C1/C2 × K1..K6 × L1` | `var k: borrow T = own p; k = v[i]; <K>`（`b04`） | `E0202` |
| `M-LCK-03` | `B2b × C2/C5 × K1..K6 × L1` | `k.slot = v[i]; <K>` | `E0202` |
| `M-LCK-04` | `B2c × C1 × K6 × L1` | `var k: borrow T = own p; while c { v.clear(); k = v[i] }` | `E0202`（只能靠重跑变红） |
| `M-LCK-05` | `B3 × C2/C3/C6 × K1..K6 × L1` | 解构后 `<K>`（`d10`） | `E0202` |
| `M-LCK-06` | `B4 × C4 × K1..K6 × L1` | `match` 臂内 `<K>`（`d02`） | `E0202` |
| `M-LCK-07` | `B5 × C4 × K1..K6 × L1` | `if … is Eg.A(own g) { <K> }` | `E0202` |
| `M-LCK-08` | `B6 × C5 × K1..K6 × L1` | `for own g in own a { <K> }`（`d11`） | `E0202` |
| `M-LCK-09` | `B7 × C1/C2 × K1..K6 × L1` | `val g: borrow T = if b { v[i] } else { v[0] }; <K>`（`b14`） | `E0202` |
| `M-LCK-10` | `B1..B7 × C1..C7 × K1..K6 × L2/L3/L4` | `drop g` / 非围栏值整体覆写 / 出块后再 `<K>` | 零诊断 |
| `M-LCK-11` | `D110`：`rcheck(s)` 取 `s.f[i]` 后改 `s.g` / `s.h.clear()` / `s.h = own nv` | `b01`、`b02`、`b03`、`E0202-P13.jn` 的 `fn sibling` | `R1` 取 A：`E0202`；取 B：零诊断 |

### 6.4 正例、句柄对照与块语句格

| 格号 | 场景 | 期望 |
| :--- | :--- | :--- |
| `M-POS-01` | 各写法、各载体的 guard 只在围栏内读标量、调只读方法、只读传参、调用捕获它的闭包，标量结果 `return` | 零诊断 |
| `M-POS-02` | `rcheck(v, w)` 取 `v[i]` 存活期间对 `w` 做 `K1..K6` | 零诊断 |
| `M-POS-03` | 围栏内新建的拥有存储的局部 `var h: Hold` 装进 `v[i]`、只在围栏内用（`k6`）；围栏内同名遮蔽外层 | 零诊断 |
| `M-POS-05` | 围栏内 `borrow T` 局部的整体覆写：`var k: borrow T = v[0]; k = v[i]; return k.v`（`c04`）；以及 `a02`、`a03`、`b04`、`d14` 里围栏内局部 `k = v[i]` 那一行 | `c04` 零诊断；`a02` 等在 `k = v[i]` 这一行不报 `E0227`（它们的期望码只出现在后面的流出 / 冲突行） |
| `M-POS-04` | 外层 `rcheck(v)` 声明 `var h: Hold`，内层 `rcheck(w)` 里 `h.slot = v[i]`（外层清单），外层围栏内用完 | 零诊断 |
| `M-HDL-01` | 句柄 guard 经 `B1..B7` 后走 `O1` / `O2` / `O3a..O3d`（含管道 `d04`、`d05`） | 无 `@safe` → `W0201`；有 `@safe` → 零诊断 |
| `M-BLK-01` | `rcheck` / `mask` / `uncheck` 块内 `own x` 或 `drop x`，块后再 `own x` / 读 `x`（`i1`、`i2`、`i3`、`i5`） | `E0201`（`mask` / `uncheck` 两格随 `R4`：取 A 报，取 B 保持零诊断并在 `D111` 登记） |
| `M-BLK-02` | 循环内三种块里 `own x`（`i6`） | `E0201`（回边） |
| `M-BLK-03` | 三种块里 `own x; break`，出循环后再 `own x`（`l1`、`l3`） | `E0201`（`mask` 一格随 `R4`） |
| `M-BLK-04` | 三种块里 `own x; continue`（`l2`） | `E0201`（报在循环 `span`；`uncheck` 一格随 `R4`） |
| `M-BLK-05` | 三种块里 `return`，块后语句 | 块后语句不可达、不再检查；无新增拒绝 |
| `M-BLK-00` | 对照：普通 `if` 块的同样写法（`i0`、`l0`） | `E0201`（不变） |

### 6.5 映射表：报告 §2 的 15 行、`results.tsv` 的全部 `❌`、评审探针与 v2 探针

报告 §2 的 15 行、第 2 轮 [`results.tsv`](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/results.tsv) 的 22 个 `❌`（17 个基础探针加 5 个 `safe_*`）与 3 个待裁定，评审 [`results.tsv`](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/results.tsv) 的 7 个 `❌`（`i1`、`i2`、`i3`、`i5`、`i6`、`k1`、`k4`），v2 新增探针，以及第 2 轮设计评审的 `n1`、`n3` 与误报守卫 `c04`：

| 来源 | 探针 | `7e34e34d` 实测（§1.2） | 修完期望 | 矩阵格 | 收口批次 / 位置 |
| :- | :--- | :--- | :--- | :--- | :--- |
| 报告 #1 | `a02`、`safe_a02` | `W0201` / 零诊断 | `E0227` | `M-ESC-04` | B2 赋值强更新 + B3 赋值出口 |
| 报告 #2 | `a03` | `W0201` | `E0227` | `M-ESC-04` | B2 + B3 `noteGuardOwnArg` |
| 报告 #3 | `a04`、`d15` | `W0201` | `E0227` | `M-ESC-04`、`M-ESC-05` | B2 强 / 弱更新 + B3 |
| 报告 #4 | `a05`、`safe_a05` | `W0201` / 零诊断 | `E0227` | `M-ESC-07` | B2 模式绑定 + B3 |
| 报告 #5 | `a06` | `W0201` | `E0227` | `M-ESC-08` | B2 + B3 |
| 报告 #6 | `d01`、`safe_d01` | `W0201` / 零诊断 | `E0227` | `M-ESC-08` | B2 + B3 |
| 报告 #7 | `d12` | `W0201` | `E0227` | `M-ESC-09` | B2 + B3 |
| 报告 #8 | `a09` | `W0201` | `E0227` | `M-ESC-10` | B2 `for` 绑定 + B3 |
| 报告 #9 | `a11`、`d03`、`safe_d03` | 零诊断 / 仅 `E0201` / 零诊断 | `E0227`（`d03` 另有 `E0201`） | `M-ESC-12` | B3 `noteGuardOwnArg` 不再让路 |
| 报告 #10 | `a10`、`safe_a10` | 调用方 `f` 无诊断（`W0201` 在被调方） | 调用方 `E0227`；被调方 `W0201` 不变 | `M-ESC-13` | B3 `checkReceiver` 的 `own` 分支 |
| 报告 #11 | `b04` | 零诊断 | `E0202` | `M-LCK-02` | B2 赋值强更新 |
| 报告 #12 | `b14`；附 `d06`、`d13` 多叠的 `W0201` | `b14` 零诊断；`d06`、`d13` 为 `W0201` + `E0227` | `b14` `E0202`；`d06`、`d13` 只剩 `E0227` | `M-LCK-09`、`M-ESC-11` | B2 `effTyOf` + `tailGuards` |
| 报告 #13 | `d02` | 零诊断 | `E0202` | `M-LCK-06` | B2 模式绑定 |
| 报告 #14 | `d10` | 零诊断 | `E0202` | `M-LCK-05` | B2 模式绑定 |
| 报告 #15 | `d11` | 零诊断 | `E0202` | `M-LCK-08` | B2 `for` 绑定 |
| 报告 §3 | `b01`、`b02`、`b03`（待裁定） | 零诊断 | 随 `R1` | `M-LCK-11` | B2 `guardLockHit` 粒度 |
| 评审 M2 | `i1`、`i2`、`i6` | 零诊断 | `E0201` | `M-BLK-01`、`M-BLK-02` | B1 `rcheck` 进当前栈 |
| 评审 M2 | `i3`、`i5` | 零诊断 | `R4` 取 A：`E0201`；取 B：不变（`D111` 留开） | `M-BLK-01` | B1（随 `R4`） |
| 评审 M1 | `k1`、`k4` | 零诊断 | `E0227` | `M-ESC-02k` | B3 `fenceLocalOwner` 条件 ③（根是引用哨兵） |
| 评审 2 M1′ | `n1` | 零诊断 | `E0227` | `M-ESC-02n` | B3 `fenceLocalOwner` 条件 ③（路径前缀 `w.r` 是引用哨兵） |
| 评审 2 对照 | `n3` | `E0227` | 不变 | `M-ESC-02` | 回归守卫 |
| 评审 2 误报守卫 | `c04`；`a02`、`a03`、`b04`、`d14` 的 `k = v[i]` 行 | `c04` 零诊断 | `c04` 零诊断；`a02` 等 `k = v[i]` 行不报 `E0227` | `M-POS-05` | B3 `fenceLocalOwner` 条件 ③（整体覆写不看类型） |
| v2 | `l1`、`l2`、`l3` | 零诊断 | `E0201`（`l2`、`l3` 随 `R4`） | `M-BLK-03`、`M-BLK-04` | B1 |
| v2 / 对照 | `i0`、`l0`、`k2`、`k3`、`k5`、`k6`、`a01`、`d07` 第 7 行 | 已正确（`E0201` / `E0227` / 零诊断 / `E0217` / 句柄 `W0201`） | 不变 | `M-BLK-00`、`M-ESC-02`、`M-POS-03`、`M-ESC-16`、`M-HDL-01` | 回归守卫 |

---

## 7. `D110` 围栏锁粒度两种取法的改动点（只在一处决定，不替用户选）

粒度只在 `ownership_checker.ts:2672` 的 `guardLockHit` 决定；来源传递和三个调用点（`:1052`、`:1916`、`:2385`）对 A、B 相同。

### 7.1 取 A：按现行 `next/05` §6 条件 4，锁整个根对象

1. **编译器**：`guardLockHit` 里 `src.kind === "fence"` 且 `src.name === b.name && src.seq === b.seq`（`:2680`）时直接返回持有者名，不再看 `fields`（删掉 `:2681` 对 `fence` 的前缀判断与 `:2683` 的内部判断；`owner` 的前缀规则 `:2681` 不动）。`RcheckGuard.fields`（`core/ast.ts:63`、`decl_check.ts:6794–6799` 的提取）与 `GuardSrc` 的 `fields` 对 `fence` 不再参与锁匹配，可以删。
2. **规范**：零改动（§4.2 第 371 行、§6 条件 4、§7 本来就是根对象粒度）。
3. **存量语料**：`compiler/tests/spec_corpus/E0202/E0202-P13.jn` 第 24～30 行的 `fn sibling`（`rcheck(s)` 取 `s.f[i]` 后 `s.h = Vec.new()`）移出这个正例，与 `b01`～`b03` 一起作为 `E0202` 反例语料；文件头第 2 行的 `spec:` 说明里“同一结构体的另一个字段”一句同步删去。

### 7.2 取 B：改规范为按字段路径加锁，静态与运行期同步

1. **编译器**：保留 `decl_check.ts:6794–6799` 的字段段提取；`guardLockHit` 保留双向前缀判定（`:2681`、`:2683`）；`S2.2-3` 的运行期计数不能只挂在根变量上，要按被借字段路径定位计数载体。
2. **要同批修订的规范**（`next/05`）：
   - §4.2 第 371 行：“同函数内对它的根对象（或持有前缀、内部，锁粒度是根对象，§6 条件 4）”改为按被借字段路径（含持有前缀与内部子路径，不相交的兄弟字段不冲突）；
   - §6 条件 4（第 472 行）：“锁粒度 = 根对象——借字段锁整对象”改为“锁粒度 = 首个动态下标之前的静态字段路径”；
   - §7（第 487、501 行）：栈绑定计数槽从每根变量一槽扩为按被借路径分槽，跨模块的“运行期借用类型集”记录实际被借的字段目标类型，否则静态放行的 `s.h.clear()` 在运行期按根计数会触发 `RUNTIME_BORROW_VIOLATION`，违反条件 5。

---

## 8. 分批实施、撤回变异与平行判定退役

### 8.1 分批（附录 A M4）

v1 把 IR 改动、来源传递、`E0227` 搬迁、`decl_check` 退役、`D110` 全放进一批，只有 4 刀撤回变异。v2 拆成三批，每批一次 `feat` 加 `docs`，逐批交验收线。拆分的约束只有一条：**`E0227` 搬进所有权检查器和删除 `decl_check` 的平行判定必须同一批**（否则同一行报两条 `E0227`）；锁本来就在所有权检查器里，提前修来源不会双报。

每批的“先红”都在该批开工时的起点提交上跑，红格数写进日志；正例格与对照格起点必须是绿的。下面写的是**预期**红格，以实测为准。

#### Batch 1：块语句进当前栈（`D111`；按 `R4` 决定是否连 `mask` / `uncheck`）

- **改动**：§2.3（`ir.ts` 加 `BcStmt.fence`；`build.ts:962–970` 拆分；`checkStmtBody` 加 `case "fence"` 按块检查；`R4` 取 A 时 `mask` / `uncheck` 降成 `block`，删除 `island` 表达式变体及 `ownership_checker.ts:1517`、`:3167` 两处 `case "island"`）；FC-8。来源与 `E0227` 不动。
- **先红**：`M-BLK-01`～`M-BLK-04` 的语料与矩阵格，起点预期红的探针：`i1`、`i2`、`i6`、`l1`，`R4` 取 A 时加 `i3`、`i5`、`l2`、`l3`；对照 `i0`、`l0` 起点即绿。
- **撤回变异**（每个新传递点至少一刀）：
  - B1-M1：`case "fence"` 改回克隆栈、出块还原（即恢复 `island` 语义）→ 预期 `i1`、`i2`、`i6`、`l1` 变红；
  - B1-M2（`R4` 取 A）：`mask` / `uncheck` 改回 `island` → 预期 `i3`、`i5`、`l2`、`l3` 变红；
  - B1-M3：`fence` 块检查时清空 `this.loops` → 预期 `l1` 变红（锁住“`break` / `continue` 对外层循环生效”）。
- **`patch_census` 预期**：S、F、T、R、W、K、G 全部 0 增减（`build.ts` 只换产出的节点种类，不出现 `SHAPE` 记号；`ownership_checker.ts` 在既有 `switch (st.kind)` 里加分支、删 `case "island"`，不新增 `switch`；无新成员字段）。
- **`impact_scan` 判据**（起点导出副本 vs 本批导出副本，门禁与 `--allow-vnext` 各一遍）：
  - 新增接受必须为 0；
  - 新增拒绝只允许是 §2.3 第 4 条列的两类（块内移交 / `drop`、块后再用；块内 `break` / `continue` 让外层循环看见移交），**逐个列出文件、行、码，并说明它是真违例**；不属于这两类的新增拒绝一律停下来查；
  - “其他变化”只允许是块内 `return` 之后的语句不再检查导致的诊断减少，逐个说明。

#### Batch 2：来源传递，只接根对象锁 `E0202`（`D108` 的锁一侧）

- **改动**：§2.4 全部（`effTyOf`、`mayCarryGuard`、`guardSources` 穷尽、`tailGuards`）；§2.5 全部（普通 / 模式绑定、赋值强 / 弱更新、`phiMoved`、循环不动点及回滚点、闭包载体与 `capBinds` / 闭包形参的 `seq`）；`skip_audit.ts` 新增 `skipMark` / `skipRollback`；按 `R1` 改 `guardLockHit` 粒度（§7）；FC-1 锁侧断言、FC-2、FC-3、FC-4、FC-9、FC-10。`GuardSrc.fenceSeq` 先写占位 `-1`、不读。`E0227` 仍由 `decl_check` 报。
- **先红**：`M-LCK-02`～`M-LCK-09`，`M-LCK-11`（`R1` 取 A 时），`M-ESC-11` 的“不叠 `W0201`”断言；起点预期红的探针：`b04`、`b14`、`d02`、`d10`、`d11`（缺 `E0202`），`d06`、`d13`（多一条 `W0201`），`R1` 取 A 时加 `b01`、`b02`、`b03`；`M-LCK-01`、`M-LCK-10`、`M-POS-*`、`M-HDL-01` 起点即绿。
- **撤回变异**（每个传递点一刀）：
  - B2-M1：模式 / `for` 分支不写 `guardSrc` → 预期 `d02`、`d10`、`d11`（`M-LCK-05`、`06`、`08`）及 `M-LCK-07` 变红；
  - B2-M2：赋值不做强更新 → `b04`（`M-LCK-02`）变红；
  - B2-M3：赋值不做弱更新 → `M-LCK-03` 变红；
  - B2-M4：`tailGuards` 退回 `containsGuard(this.tyOf(e))` 短路 → `b14`（`M-LCK-09`）与 `d06`、`d13` 的“不叠 `W0201`”变红；
  - B2-M5：循环只跑一趟、不重跑 → `M-LCK-04` 变红（且只有这一刀能让它变红）；
  - B2-M6：`phiMoved` 不合并来源 → `if c { k = v[i] }; v.clear()` 一格（归 `M-LCK-02` 的单侧赋值变体）变红；
  - B2-M7：`closure` 分支返回 `[]` → `M-LCK-01` 的闭包载体格变红；
  - B2-M8（`R1` 取 A）：`guardLockHit` 对 `fence` 恢复路径匹配 → `b01`～`b03`（`M-LCK-11`）变红。
- **`patch_census` 预期**：**S +2**（`guardSources` 新增 `case "coalesce":` 一行、`seq` 分支里 `op === "??"` 一行，`SHAPE` 正则会匹配这两行；这是 IR 上两种值合并形态的来源规则，不是按 Surface 语法形状分派），F 0（两行都在已含 `"branch"` 的 `guardSources` 里），T 0（回滚点用局部副本，`new Map(this.armOrg)` 不匹配 `TABLE` 正则所要求的 `new Map<…Expr` 写法，也不以节点为键新建表），R 0，W 0，K 0（不新增成员字段；`closureBoundary` 是既有字段），G 0。
- **`impact_scan` 判据**：新增接受 0；新增拒绝只允许是 `E0202`，且每个都落在本批先红格对应的形态里（逐个列出）；“其他变化”只允许是 `W0201` 消失、而同一位置仍有 `E0227` 的（`d06`、`d13` 类）。

#### Batch 3：`E0227` 搬进所有权检查器，同批删除 `decl_check` 的平行判定（`D108` 的逃逸一侧、`D112`）

- **改动**：`fences` 帧栈与 `fenceSeq`（§2.6 末段）；`fenceLocalOwner`（§2.6 第 2 行，条件 ③ 按写入路径判）与 `closureBoundary.entrySeq`；`assign` 的有序路径 `path`（§4.2）；§2.6 第 1～3 行的三个出口（含 `checkReceiver` 的 `own` 分支、签名未知分支）；`noteGuardOwnArg` 不再让路；`checkReturn` 删 `:1233–1236` 的特判；`FIX` 表补 `E0227`；§2.2 删除 `decl_check` 的平行判定；FC-1 的 `fenceSeq` 部分、FC-5、FC-6、FC-12（`R4` 已取 A，FC-11 不需要）；`R5` 已取 A，`k1` 走 `E0227`，不改 `E0326`。
- **先红**：`M-ESC-01`～`M-ESC-16` 中起点不报 `E0227` 的格；起点预期红的探针：`a02`、`safe_a02`、`a03`、`a04`、`a05`、`safe_a05`、`a06`、`d01`、`safe_d01`、`d12`、`a09`、`d15`、`a11`、`d03`、`safe_d03`、`a10`、`safe_a10`、`k1`、`k4`、`n1`；`M-ESC-01`～`03` 的大部分、`k2`、`k3`、`k5`、`n3`、`E0227-N1`～`N15` 起点即绿（它们是退役前后零丢格的对照）；误报守卫 `c04`（`M-POS-05`）起点零诊断，本批之后必须仍零诊断，`a02`、`a03`、`b04`、`d14` 的 `k = v[i]` 行不得新增 `E0227`。
- **撤回变异**：
  - B3-M1：`checkReceiver` 的 `own` 分支不调 `noteGuardOwnArg` → `a10`、`safe_a10`（`M-ESC-13`）变红；
  - B3-M2：`noteGuardOwnArg` 恢复“见 `fence` 让路” → `a11`、`d03`、`safe_d03`（`M-ESC-12`）与 `M-ESC-03` 变红；
  - B3-M3a：条件 ③ 只看根绑定的类型、不沿路径查前缀（即 v2 的写法）→ `n1`（`M-ESC-02n`）变红；
  - B3-M3b：整体覆写也套用哨兵检查 → `c04`（`M-POS-05`）变红，`a02`、`b04` 在 `k = v[i]` 行多出 `E0227`（误报方向的守卫）；
  - B3-M3c：去掉条件 ③（只看水位）→ `k1`、`k4`（`M-ESC-02k`）变红；
  - B3-M4：`fenceLocalOwner` 去掉条件 ④（只看拥有存储）→ `M-ESC-14`（`rc_nested_escape`）变红；
  - B3-M5：`fenceLocalOwner` 去掉条件 ⑤ → `M-ESC-02c` 变红；
  - B3-M6：签名未知分支不判 `own` 交出 → FC-6 对应的格变红；
  - B3-M7：`checkReturn` 不报 `E0227` → `M-ESC-01`、`E0227-N1` 等变红；
  - B3-M8：前缀类型推不出时判围栏内（撤回 FC-12）→ FC-12 对应的格（路径经过类型未知的字段）变红。
- **`patch_census` 预期**：**W −1**（删 `decl_check.ts:6849` `carriesFenceGuard` 里的 `switch (e.kind)`），**K +1**（`private fences: … = []`），S 0（被删的 `decl_check` 围栏代码经 `shellOf` / `armValue` 处理壳，没有 `SHAPE` 记号；新增出口不写 `SHAPE` 记号），F 0，T 0（被删的 `guards` / `outer` 是 `new Set<string>`，不以节点为键，`TABLE` 不计），R 0，G 0。
- **三批合计**：S +2、W −1、K +1，其余 0。
- **零丢格与诊断变化判据**：见 §8.2。

### 8.2 退役的零丢格证明（Batch 3）

1. **`impact_scan`**：Batch 3 的起点导出副本（即 Batch 2 提交）对本批导出副本，`node compiler/tools/impact_scan.ts <起点树根> <本批树根>`，门禁与 `--allow-vnext` 各一遍；对比集是两棵树里全部 `.jn` / `.jni`，包括存量 `spec_corpus`、`seed_10`、`library`、`benchmarks`、第 2 批第 1 轮的 122 个探针、第 2 轮的 56 个探针、第 1 轮设计评审的 10 个探针、本卡 v2 的 6 个探针。
2. **硬判据**：
   - **新增接受必须为 0**：原本报 `E0227` 的文件一个都不能变成通过；
   - **新增拒绝**只允许是本批先红格对应的形态（§8.1 Batch 3 列的探针及其语料），逐个列出；
   - **其他变化**只允许三类，逐个说明：① `W0201` 升级成 `E0227`（同一位置）；② 原来只报 `W0201`、现在加报 `E0227`；③ `E0227` 的 `span` 变化（按 §8.4 的对照表逐条解释，没有解释的不收）。
3. **`D112`**：迁移后 `E0227` 的修复建议不再是 `undefined`，`d06`、`d07`、`d13`、`k2`、`k3`、`k5` 的输出里核对。

### 8.3 每批 G4

每批都按 SOP §5：导出副本上 `regress`（本单不改 `spec_corpus.ts`，按现行 SOP 不跑 `--full`）、`--catalog`、四个 `*-check`、新种子 `fuzz --n 3000`、`patch_census`（与上表预期逐项对照，不符的写明原因）、`impact_scan`、撤回变异，数字写进日志。

### 8.4 存量 `E0227` 语料迁移前的 `span`（Batch 3 对照基线，`7e34e34d` 实测）

`node compiler/src/jenny.ts check compiler/tests/spec_corpus/E0227/<文件>`，只取 `E0227` 那一条的 `-->` 位置与文案开头：

| 语料 | 迁移前位置 | 流出类别（据文案） |
| :--- | :--- | :--- |
| `E0227-N1` | `:12:5` | `return` |
| `E0227-N2` | `:13:5` | 存入围栏外 `slot` |
| `E0227-N3` | `:13:5`（同位置另有 `E0205`） | `return`（闭包捕获 guard 后返回闭包） |
| `E0227-N4` | `:13:5` | `return` |
| `E0227-N5` | `:13:5` | `return` |
| `E0227-N6` | `:14:5` | `return` |
| `E0227-N7` | `:12:5` | 存入围栏外 `s` |
| `E0227-N8` | `:12:5` | `return` |
| `E0227-N9` | `:13:5` | `return` |
| `E0227-N10` | `:13:5` | 存入围栏外 `out` |
| `E0227-N11` | `:14:11` | `own` 实参 |
| `E0227-N12` | `:14:14` | `own` 实参 |
| `E0227-N13` | `:13:5` | 存入围栏外 `out` |
| `E0227-N14` | `:14:5` | `return` |
| `E0227-N15` | `:10:5` | `return` |
| `E0227-P1`～`P3` | 零诊断 | 正例 |

迁移后三类出口的 `span` 设计上取同一来源（`return` 语句、赋值语句、实参 / 接收者的 `span`），预期一致；`E0227-N3` 的闭包载体在 v2 里也是在 `return` 处报，与现状同位置。实际是否一致以 Batch 3 实测为准，有变化的逐个说明（附录 A m7）。

---

## 9. 待裁定项与裁定结果

以下五项由用户 2026-11-14 一次裁定，**均取 A**（“裁定”列）。

| 编号 | 事项 | 选项与影响 | 建议 | 裁定 |
| :--- | :--- | :--- | :--- | :--- |
| **`R1`**（台账 `D110`） | 围栏锁的粒度（§7） | **A**：按现行 `next/05` §4.2、§6 条件 4、§7，锁整个根对象；`rcheck(s)` 取 `s.f[i]` 期间改 `s.g` / `s.h` 报 `E0202`；`E0202-P13.jn` 的 `fn sibling` 改作反例；规范零改动，与 `S2.2-3` 按根计数一致。<br>**B**：改规范三处为按首个动态下标前的字段路径加锁 / 计数；放行不相交兄弟字段，但规范要改、`S2.2-3` 的计数载体变复杂。 | **A**：`rcheck` 是低频的显式逃生机制，根对象粒度最简单，与运行期计数位置天然一致；只想锁一个字段时，可以先把那个字段的容器单独作为清单对象 | **A**（用户 2026-11-14） |
| **`R2`** | 围栏内闭包把围栏 guard 经闭包 `return`、闭包 `mut` 形参、或闭包体内写外层绑定带出，是否一律 `E0227` | **A**：一律 `E0227`（§2.6 第 1、2 行；读出标量的闭包 `fn[own g]() -> i64 { return g.v }` 不受影响）。闭包体内写进外层的围栏内拥有存储局部（`M-ESC-02c`）也报，这是保守的，可能拒绝少量本来安全的写法。<br>**B**：允许围栏内闭包返回围栏 guard、允许写围栏内局部，为局部闭包建跨调用的来源摘要。 | **A**：零跨函数摘要，符合 `next/05` §5.2“需要跨函数持有时改用 `handle T`”；被拒的写法都能改成在闭包外赋值 | **A**（用户 2026-11-14） |
| **`R3`** | `next/05` §5.2、`next/08` 的“经 `own` 实参交给被调函数”是否补写管道与 `own self` 接收者 | 管道是 `f(own g)` 的语法糖（`next/00` §8.1），`own self` 是接收者位置的 `own` 形参（`core/02` §2.5），语义上已包含。<br>**A**：本次不改；`R1` 取 B（反正要改 `next/05`）时顺手补括号举例。<br>**B**：无论 `R1` 取哪个，都在 Batch 3 同批补括号举例并跑 `diag-sync`。 | **A**：不为纯措辞单独触发一轮 `*-sync`；用户希望写明则取 B，只改括号举例不改语义 | **A**（用户 2026-11-14） |
| **`R4`**（附录 A M2，台账 `D111`） | `mask` / `uncheck` 是否与 `rcheck` 同批（Batch 1）改成当前栈上的普通块 | **A**：同批改。`island` 表达式变体删除，只留闭包体用 `island()`；`i3`、`i5`、`l2`、`l3` 变成 `E0201`（真违例：双重移交、释放后使用）；`D111` 整条关闭。<br>**B**：只改 `rcheck`。`mask` / `uncheck` 的 `D111` 留开、另派；本卡要多一条 FC-11，`guardSources` 要保留 `island` 分支。 | **A**：改法、验证方式与 `rcheck` 完全相同，多出的只是三四条真违例的新增拒绝；留着 `island` 反而要为它多写一条防线 | **A**（用户 2026-11-14） |
| **`R5`**（附录 A M1） | `E0326` 管到哪里：只管围栏取出的 guard，还是围栏内所有写借用绑定 | `next/05` 第 401 行写“`rcheck` 内不产生 `borrow(mut) T`（绑定写成 `borrow(mut) T` 报 `E0326`）……`borrow(mut) T` 只由 handle 的 `get_mut()` 产生”，`next/08` 第 101 行写“`rcheck` 围栏内把借用绑定写成 `borrow(mut) T`”，字面上可以读成后者；现状只对围栏取出的 guard 报（`k1` 零诊断）。<br>**A**：只管围栏取出的 guard（现状）。围栏内仍可写 `var r: borrow(mut) Hold = hh.get_mut()?`；`k1`、`k4` 靠 §2.6 的 `fenceLocalOwner` 条件 ③ 报 `E0227`。<br>**B**：围栏内任何 `borrow(mut) T` 绑定都报 `E0326`。`k1`、`k4` 先报 `E0326`（在 `decl_check` 里，Batch 3 同批改）；条件 ③ 仍然需要：写 guard 可以不经 `borrow(mut) T` 类型的绑定进入围栏内的局部——装在结构体字段里（`n1` 的 `var w: W = W { r: hh.get_mut()? }`，绑定类型是 `W`，`E0326` 管不到），写入时要沿路径看到 `w.r` 是引用才能判对；整体覆写与字段写的区分（`c04`）也与 `E0326` 无关。B 会让围栏内不能再经句柄写别的对象，表达力变窄。 | **A**：`E0326` 的立意是“围栏只产生读借用”（第 401 行），针对的是围栏取出的 guard；经句柄 `get_mut()` 取写 guard 是另一条通道（handle 是规范指定的可变图机制，同一行）。`k1`、`n1` 由条件 ③ 按写入路径堵住，不需要扩大 `E0326`。用户若认为字面应读作 B，Batch 3 加一处 `decl_check` 判定即可 | **A**（用户 2026-11-14） |

---

## 附录 A：claude-acceptance 评审（第 1 轮，对 `f65cd3a7`）

- **评审人 / 日期**：`claude-acceptance`，2026-11-14
- **结论**：❌ **需修订**（5 项 Major、8 项 Minor）。总方向成立（来源只放在所有权检查器的绑定状态里，`decl_check` 只留产生点），四项必含内容齐全，报告 §2 的 15 行与 `results.tsv` 的 22 个 `❌` 全部映射到矩阵格，没有写入任何未经确认的用户裁定。修完下列各项后交第 2 轮评审。
- **评审探针**：[`2026-11-14_s2_2_2_fence_provenance_design_review_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes)（10 个，[结果表](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/results.tsv)），均在 `067ddf4f` 上实测。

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
§1.3 第 2 条和 §2.6 第 2 行把“围栏外”定义成 `(dst.isParam && dst.mode === "mut") || dst.seq < fenceSeq`，背后的假设是“在围栏内新建的绑定都在围栏出口前析构”。但绑定析构，不等于它指向的对象析构。反例 [`k1`](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review_probes/k1_alias_getmut_inside.jn)：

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

---

## 附录 B：v2 修订对照（`claude-code`，2026-11-14）

- **基准**：`7e34e34d`（`compiler/` 与 v1 基准 `067ddf4f` 相同）。正文直接改写为 v2，附录 A 原样保留。
- **新增探针**：[`2026-11-14_s2_2_2_fence_provenance_design_v2_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_v2_probes)：`k5`（`mut` 形参写入，对照）、`k6`（围栏内拥有存储的局部，正例）、`l0`（普通块里 `break` 的对照）、`l1`～`l3`（三种块里的 `break` / `continue`）。实测输出在 §1.2 第 4、5 组。

### B.1 Major

| 项 | 改了什么 | 在哪里 |
| :- | :--- | :--- |
| **M1** | 撤回纯水位规则。“围栏内”改为“本围栏内新建的、拥有存储的局部”：`fenceLocalOwner` 五个条件（非 `placeCall`、非形参、`owned` 且类型已知且不是引用哨兵、`seq ≥ fenceSeq`、闭包体内只认闭包体自己新建的绑定），写明为什么借用类绑定不算、为什么写进拥有存储的局部不构成旁路。矩阵 `O2` 加 `O2-k`（`k1`、`k4`）与 `O2-c`（闭包体内写外层），新增格 `M-ESC-02k`、`M-ESC-02c`；`k1`、`k4` 写进映射表。§9 加 `R5`，写出两种取法下 `k1` 的诊断码与条件 ③ 仍然必要的理由 | §1.3 第 2 条；§2.5 第 6 条；§2.6 第 2 行与其后的“为什么这样判”；§6.1、§6.2；§6.5；§9 `R5` |
| **M2** | 写明 v1 只搬 `rcheck`、`mask` / `uncheck` 仍会丢状态；设计改为按 `R4` 决定是否同批改成普通块，取 A 时删除 `island` 表达式变体、`island()` 只留给闭包；取 B 时加 FC-11。§2.3 第 4 条列出全部预期行为变化：块内移交 / `drop` 后再用的新增拒绝（`i1`～`i6`）、块内 `break` / `continue` 对外层循环生效（新探针 `l1`～`l3`，现状实测零诊断，对照 `l0` 报 `E0201`）、块内 `return` 终止外层控制流。Batch 1 的 `impact_scan` 判据单列这几类，要求逐个说明 | §1.2 表（`island` / `jumpLoop` 行）与第 4 组；§2.3；§5 FC-8、FC-11；§6.1 `B′`、§6.4 `M-BLK-*`；§8.1 Batch 1；§9 `R4` |
| **M3** | §1.2 全部在 `7e34e34d` 上重跑，原样粘贴；只按整行删段落头、`|` 空行、源码行与其余修复建议行，保留的行与实际输出一字不差，删行规则写在第 1 组前。v1 的 `文件:行:列: warning […]` 格式、“通过（0 错误，1 警告）”汇总行、“它的寿命”文案、虚构的 `E0227` 提示全部去掉。`d06` 的 `= 修复建议：undefined`（`D112`）原样保留，并在 §1.3 第 5 条、§2.6 第 1～3 行、§8.2 第 3 条写明 Batch 3 修掉 | §1.2；§1.3 第 5 条；§8.2 |
| **M4** | 拆成三批：Batch 1 块语句进当前栈；Batch 2 来源传递只接 `E0202`；Batch 3 `E0227` 搬迁与 `decl_check` 退役同批。每批写清先红的探针 / 格、撤回变异（B1 三刀、B2 八刀、B3 七刀，每个新传递点至少一刀）、`patch_census` 预期（B1 全 0；B2 S +2；B3 W −1、K +1）、`impact_scan` 判据 | §8.1、§8.2、§8.3 |
| **M5** | 选第一种：给出回边重跑的完整约束。重跑带回滚点（诊断截断、`skipMark` / `skipRollback` 截断 skip 事件、恢复 `unknownSites`、`armOrg` 副本、`seqCounter`、`stmtHooks` / `stmtHookMarks` / `frameScopeSeqs` 长度、`closureBoundary.reported` 与 `contractAccum` 副本），最终只留最后一趟的诊断与 skip 事件，因此不需要静音、不需要去重；嵌套循环各层独立求不动点，外层回滚连带丢掉内层结果；每层趟数有理论上界并另设硬上限 8 趟（FC-9）；没有增量的循环零额外开销。论证了为什么不照 `noteBackEdges` 做增量补报（要记事件表并复制一份锁 / 流出判定，等于平行实现）。加撤回变异 B2-M5，要求 `M-LCK-04` 只能靠它变红；`M-ESC-06` 在 Batch 3 同理 | §2.5 第 5 条；§4.3 第 7 行；§5 FC-9、FC-10；§6.2、§6.3；§8.1 Batch 2 |

### B.2 Minor

| 项 | 改了什么 | 在哪里 |
| :- | :--- | :--- |
| **m1** | 改正为“`{ ...b }` 让 `guardSrc` 共享同一数组，不是丢弃”；写明 `guardSrc` 一律不可变、强更新与并集都产生新数组，所以浅拷贝安全；`cloneOf` 不改代码，加单元测试锁住约定 | §1.2 表（栈克隆行）；§2.1 第 2 条；§2.5 第 4 条；§4.3 第 2 行 |
| **m2** | 全卷 `文件:行号` 在 `7e34e34d` 上逐处核对：`ownPlace` 改为 `:2356`（锁调用点 `:2385`）；`ResultLift` 的写入改为 `decl_check.ts:5913`、`:6309`，`:7255` 改注为作用于下标子表达式的 `HeapUnbox`；`RcheckGuard` 定义改为 `core/ast.ts:63`，`to` 的类型是 `Ty`、用 `toCoreType` 转换；签名未知分支改为 `:2851`；另外改正 v1 里其他不对的位置：`island` 是 `BcExpr`（`ir.ts:80`）不是 `BcStmt`、模式绑定统一出自 `bindStmt`（`build.ts:342`）、`checkAssign` 各分支与 `W0201` 判定的行号、闭包 `ctx` 构造在 `decl_check.ts:8033–8040`、解析在 `syntax/core_stmt/index.ts:121`；删去在 `7e34e34d` 上对不上的引用（v1 的 `gen.ts:935`、`gen.ts:2645`、`rd_parser.ts:447`、`resolver.ts:682`、`build.ts:550 / 588 / 655 / 764 / 904` 等） | §1.2、§2、§3、§4、§5、§7 全卷 |
| **m3** | `guardSources` 表删掉不存在的 `iter`；补 `island`（`R4` 取 B 时才存在，值恒为 `void`，返回 `[]`，岛内写外层由 FC-11 兜住；`R4` 取 A 时变体删除，表里只剩 18 种） | §2.3 第 2 条；§2.4 表；§5 FC-11 |
| **m4** | 按 `patch_census.py` 的正则重算：旧 `decl_check` 围栏代码没有 `SHAPE` 记号，删掉它 S / F 不变；`guardSources` 新增的 `case "coalesce":` 与 `op === "??"` 两行让 S +2、F 不变（同在已含 `"branch"` 的函数里）；删 `carriesFenceGuard` 的 `switch` 让 W −1；`fences` 成员字段让 K +1（给出确定值） | §8.1 各批“`patch_census` 预期”与“三批合计” |
| **m5** | 引 `core/04` 第 9 行：错误载荷只能是 `TrivialCopy ∧ Send`，装 `borrow T` 的错误类型在声明处报 `E0217`（`a01` 实测原样贴出，`a19` 同理）；不设 `raise` 流出点，加 `M-ESC-16` 锁住这条前提 | §1.1 第 6 条；§1.2 第 5 组；§6.1 维度 O；§6.2 `M-ESC-16` |
| **m6** | FC-4 改为内部断言（这类绑定只由 `bindStmt` 产出，总带 `host`）；FC-1 补锁侧：根绑定查不到时抛内部断言，因为 `seq: -1` 命中不了任何根 | §5 FC-1、FC-4 |
| **m7** | 撤回“`span` 与文案完全一致”的断言，改为 Batch 3 的验证项；§8.4 给出存量 `E0227` 语料迁移前的位置（`7e34e34d` 实测），迁移后逐条对照，有变化的逐个说明 | §1.3 第 5 条；§8.2 第 2 条 ③；§8.4 |
| **m8** | 映射表补上 `i1`、`i2`、`i3`、`i5`、`i6`（归 Batch 1 / `M-BLK-*`）、`k1`、`k4`（归 `M-ESC-02k`），另加 v2 探针 `l1`～`l3` 与对照 `i0`、`l0`、`k2`、`k3`、`k5`、`k6` | §6.5 |

### B.3 §9 待裁定（附录 A A.4）

`R1`（`D110`）原样保留、不替用户选；`R2`、`R3` 保留（`R2` 补了闭包体内写外层绑定这一种情形）；新增 `R4`（`mask` / `uncheck` 是否同批，M2）、`R5`（`E0326` 的范围，M1）。五项都给了建议，都没有写成用户裁定。

### B.4 没有采纳或有偏差的地方

- **v1 的闭包岛出口写回**（v1 §2.5 第 6 条）没有保留：v2 改为“闭包体内写进不是闭包体自己新建的绑定一律按围栏外判”（§2.6 第 2 行条件 ⑤），不再需要把岛内的来源更新带回外层。代价是 `M-ESC-02c` 这类写进围栏内拥有存储局部的闭包也会被拒，已在 `R2` 里写明。
- **原交接单的范围没有缩小**：四项必含内容、矩阵各维度、`D110` 两种取法、分批与退役、待裁定都在；拆批只改变交付顺序，三批合起来覆盖 v1 的全部内容。

---

## 附录 C：claude-acceptance 评审（第 2 轮，对 `18b75ba7`）

- **评审人 / 日期**：`claude-acceptance`，2026-11-14
- **结论**：❌ **需小修**（1 项 Major，2 项 Minor）。附录 A 里除 M1 以外的各项都已改好；M1 的新判定式仍有一个漏报和一个误报，原因相同，修法很小。只要按 C.2 改完 §2.6 第 2 行和相关的矩阵格、变异，第 3 轮只核对这一处。
- **评审探针**：[`2026-11-14_s2_2_2_fence_provenance_design_review2_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review2_probes)（[结果表](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review2_probes/results.tsv)）。

### C.1 核实通过

| 项 | 核实方式 | 结果 |
| :--- | :--- | :--- |
| M3 实测输出 | 脚本取出 §1.2 全部 45 条命令，在 `7e34e34d` 上重跑，按卷中写明的删行规则过滤后逐行比对 | **45 条，0 处差异** |
| 附录 A 未被改动 | 与 `385e71e0` 的附录 A 逐字比对 | 一致 |
| M2 | §2.3、§6.4 `M-BLK-*`、Batch 1 判据；`l0`～`l3` 实测 | 成立；块内 `break` / `continue`、`return` 的行为变化都已列出 |
| M4 | §8.1：三批各有先红、撤回变异（3 + 8 + 7 刀）、`patch_census`、`impact_scan` | 成立；拆批的唯一约束（`E0227` 搬迁与退役同批）写得对 |
| M5 | §2.5 第 5 条：回滚点、上界与硬上限、FC-9、FC-10；对照成员字段清单（`ownership_checker.ts:210–260`） | 成立；“不照 `noteBackEdges` 做”的理由站得住 |
| m1～m8 | 抽查新行号：`decl_check.ts:149`、`ownership_checker.ts:89`、`:804`、`:1231–1236`、`:1517`、`:3167`、`skip_audit.ts:47`、`build.ts:281`、`:342`、`:438`、`:526`、`types.ts:196`；`core/04` 第 9 行；`a01` 实测 | 全部对得上 |
| §9 | 五项都只列选项和建议，正文没有写成裁定 | 成立 |

### C.2 Major

**M1′. `fenceLocalOwner` 的条件 ③ 只看根绑定的类型，不看写入路径，所以漏报和误报都有。**

条件 ③ 要求“`b.ty` 本身不是引用哨兵”。它只检查写入路径的根，判错了两种情形：

- **漏报（[`n1`](../../design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review2_probes/n1_struct_wguard_field.jn)）：** 写 guard 装在拥有存储的局部的字段里：
  ```text
  rcheck(v) {
    var w: W = W { r: hh.get_mut()? }   // struct W { r: borrow(mut) Hold }
    w.r.slot = v[i]                     // 经 w.r 写进句柄表里的对象
  }
  ```
  `w` 是本围栏内新建的、拥有存储的局部，类型 `W` 不是引用哨兵，五条全部成立，于是判成“围栏内”；实际上 guard 写进了活过围栏的对象。基准上这个探针也零诊断。对照 `n3`（`w` 在围栏外声明）报 `E0227`。
- **误报（存量正例 `c04_assign_inner_local`）：**
  ```text
  rcheck(v) { var k: borrow T = v[0]
    k = v[i]          // 整体覆写围栏内的局部 k
    return k.v }
  ```
  `k` 的类型是 `borrow T`，属于引用哨兵，条件 ③ 不成立，`k = v[i]` 会被判成“存入围栏外”而报 `E0227`。可这只是换掉 `k` 自己这个槽里的值，guard 留在围栏内。`c04` 在第 2 轮结果表里是 ✅ 正例，这条规则会把它变成新增拒绝。
  同样，`a02`、`a03`、`b04`、`d14` 都会在 `k = v[i]` 这一行多出一条 `E0227`，和 §6.5 映射表、`M-LCK-02`（只期望 `E0202`）对不上。

**要求：** 条件 ③ 改成按写入路径判断：
- **整体覆写**（`st.fields` 为空、不是下标写）：写进去的是绑定自己的槽，不管它是什么类型，只看 ①、②、④、⑤；
- **字段或下标写**：从根开始，沿路径到**最后一段之前**的每个前缀，类型都必须已知，而且都不是引用哨兵（`borrow` / `borrow(mut)` / `handle` / `handle(own)`）。只要中途经过任何一个引用，就判为围栏外。

实现时可以在 `checkAssign` 里沿用 `selType` 逐段下钻，前缀类型未知时按围栏外处理（失败关闭，补进 FC 清单）。要同步改的地方：
- §2.6 第 2 行和其后的“为什么这样判”；
- 矩阵：`O2-k` 拆成“根是写 guard”（`k1`）和“经字段到达写 guard”（`n1`）两格，正例加一格“围栏内 `borrow T` 局部整体覆写”（`c04`）；
- B3-M3 改成两刀：
  - 去掉路径检查、只看根，`n1` 必须变红；
  - 对整体覆写也套用哨兵检查，`c04` 必须变红（这是误报方向的守卫）；
- §6.5 映射表补 `n1`、`c04`；
- §9 `R5` 里“条件 ③ 仍然必要”的理由按新写法重写。

### C.3 Minor

| # | 位置 | 问题 | 要求 |
| :- | :--- | :--- | :--- |
| cm1 | §2.5 第 5 条 回滚点 | 成员字段里的 `curImpl`（`:233`，循环体内 `return` 与形参写入会往 `ret` / `dests` 里加元素，`:1190–1194`、`:1317`）没有归类。它是只增不减的并集，重跑时多写不会出错，但 FC-10 的单元测试会把它判成“未归类” | 在“明确无需回滚”清单里写上 `curImpl`、`inDrop`、`erasing`、`callReserve`（后三者都是进出成对保存、恢复的）并写明理由 |
| cm2 | 卷首 / §9 | `7c4c1c17` 把“`R1`～`R5` 均取 A”作为用户裁定写进了台账、`MEMORY.md` 和暂存补丁。验收线没有看到这次裁定，正在向用户确认；确认之前不要并入正文 | 等用户确认后再并入暂存补丁；如果用户的裁定不同，按实际裁定改台账和 `MEMORY.md` |

> **用户确认（2026-11-14）：** 验收线已当面向用户核实，`R1`～`R5` 均取 A 属实，cm2 关闭。暂存补丁 `s2_2_2_fence_provenance_design_pending.{md,patch}` 可以在 v3 修订时一并并入正文。

---

## 附录 D：v3 修订对照（`claude-code`，2026-11-14）

- **基准**：`2997909d`（`compiler/` 与 `7e34e34d` 相同，§1.2 仍成立）。附录 A、B、C 不动。
- **范围**：按附录 C 只改 M1′ 涉及的 §2.6 第 2 行与相关格、变异、映射，另处理 cm1、cm2。

### D.1 M1′

| 要求（附录 C C.2） | 改了什么 | 在哪里 |
| :--- | :--- | :--- |
| 条件 ③ 按写入路径判 | 整体覆写不看类型；字段 / 下标写要求 `b.owned` 且从根到最后一段之前的每个前缀类型已知、不是引用哨兵；逐段用 `fieldType` / `elemType` 下钻、每段先判哨兵再下钻；前缀类型推不出判围栏外 | §2.6 第 2 行条件 ③；§1.3 第 2 条 |
| 实现所需的路径次序 | `assign` 现有的 `fields` 是扁平的（`a[i].g` 记成 `fields: ["g"]`、`indexed: true`），没有段的次序，`selType` 也只认 `BindSel`、不认结构体字段。Batch 3 给 `assign` 加有序路径 `path`（`build.ts:787–828` 的同一循环里填），`fields` / `indexed` / `indexes` 不动 | §4.2 新增一行；§8.1 Batch 3 改动 |
| 失败关闭 | 新增 FC-12：前缀类型推不出 → 判围栏外报 `E0227` | §5 |
| “为什么这样判”重写 | 说明两种写法的区别（整体覆写换绑定自己的槽、guard 跟绑定走；字段写落在路径终点的存储里），以及围栏内 `borrow T` 局部被交出时仍由来源报 `E0227`、不构成旁路 | §2.6 表后第一段 |
| 矩阵 | `O2-k` 拆成 `O2-k`（根是写 guard，`k1`、`k4`）与 `O2-n`（经字段到达写 guard，`n1`）；`M-ESC-02k` 后加 `M-ESC-02n`；正例加 `M-POS-05`（`c04` 以及 `a02`、`a03`、`b04`、`d14` 的 `k = v[i]` 行不得多出 `E0227`） | §6.1、§6.2、§6.4 |
| B3-M3 改成两刀 | B3-M3a（只看根、不查路径）→ `n1` 变红；B3-M3b（整体覆写也套哨兵检查）→ `c04` 变红、`a02` / `b04` 多出 `E0227`；原刀改名 B3-M3c（去掉条件 ③）保留；另加 B3-M8（撤回 FC-12） | §8.1 Batch 3 |
| 映射表 | 补 `n1`、`n3`、`c04`（及 `a02` 等的误报守卫）；`k1`、`k4` 的期望按 `R5` 取 A 写定为 `E0227` | §6.5 |
| `R5` 的理由 | “条件 ③ 仍然必要”改写为：写 guard 可以装在结构体字段里进入围栏内局部（`n1`），绑定类型不是 `borrow(mut) T`，`E0326` 管不到，要靠路径检查；整体覆写与字段写的区分也与 `E0326` 无关 | §9 `R5` |

在 `2997909d` 上的实测（命令、`-->`、带码的 `^^^`、`= 修复建议：undefined` 与汇总行原样保留，规则同 §1.2）：

```text
$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review2_probes/n1_struct_wguard_field.jn
check：零诊断通过。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review2_probes/n3_struct_wguard_outside_ctrl.jn
 --> docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_fence_provenance_design_review2_probes/n3_struct_wguard_outside_ctrl.jn:7:5
  |     ^^^^^^^^^^^^^^^ [E0227_RCHECK_GUARD_ESCAPES_FENCE] `rcheck` 围栏内取出的 guard 不能存入围栏外的位置 `w`（离开围栏后它的计数槽已无人负责；`@safe` 不豁免，next/05 §5.2）
  = 修复建议：undefined
check：共 1 条诊断（1 错误，0 警告）。

$ node compiler/src/jenny.ts check docs/design/archive/v0.2-acceptance-probes/2026-11-14_s2_2_2_batch2_rework_probes/c04_assign_inner_local.jn
check：零诊断通过。
```

按 v3 的条件 ③ 推演：`n1` 的 `w.r.slot = v[i]` 是字段写，前缀 `w`（`W`，非哨兵）、`w.r`（`borrow(mut) Hold`，哨兵）→ 围栏外 → `E0227`；`n3` 由条件 ④（`w` 在围栏外声明）报，不变；`c04` 的 `k = v[i]` 是整体覆写，条件 ③ 自动成立，①②④⑤ 也成立 → 围栏内 → 零诊断；`k1` 的 `r.slot = v[i]` 根 `r` 是 `borrow(mut) Hold` → 围栏外 → `E0227`。

### D.2 Minor

| 项 | 处理 | 在哪里 |
| :- | :--- | :--- |
| cm1 | “明确无需回滚”清单写全并各写理由：`stack` / `flow` / `loops`（`checkLoop` 自己还原）、`curImpl`（只增并集，重跑多加的元素不改变结果）、`inDrop` / `selfType` / `curSafe` / `curFn` / `curRet` / `curTypeParams` / `viewParams` / `legalRet`（函数级）、`erasing` / `callReserve` / `closureBoundary` 对象（进出成对保存恢复）、`impls`（只在 `checkFn` 末尾写）；FC-10 指向这份清单 | §2.5 第 5 条第 1 步；§5 FC-10 |
| cm2 | 用户已确认 `R1`～`R5` 均取 A（附录 C 末尾、`2997909d`）。暂存补丁原样并入：卷首加“用户裁定”行，§9 表加“裁定”列；`s2_2_2_fence_provenance_design_pending.md` 标“已并入”只作记录。正文里原写“按 `R4` / `R5` 取舍”的地方按 A 写定（Batch 3 的 FC-11、`k1` 的期望） | 卷首；§9；§6.2；§6.5；§8.1 Batch 3 |

### D.3 没有改的

附录 C 认可的其余部分（M2～M5、m1～m8、§1.2 的 45 段输出、三批拆分）原样不动；`patch_census` 预期不变（`path` 的遍历不用 `switch`，路径检查不出现 `SHAPE` 记号）。

---

## 附录 E：claude-acceptance 评审（第 3 轮，对 `fa6cb309`）

- **评审人 / 日期**：`claude-acceptance`，2026-11-14
- **结论**：✅ **评审通过**。待用户确认设计后派实现，按 §8.1 从 Batch 1 开始。
- **核对内容：**
  1. **M1′ 已解决。** §2.6 第 2 行的条件 ③ 改为按写入路径判断：整体覆写不看类型；字段或下标写要求根绑定拥有存储，且到最后一段之前的每个前缀都不是引用，前缀类型推不出时判为围栏外（FC-12）。按这条推演：`n1` 报 `E0227`，`k1` 报 `E0227`，`n3` 由条件 ④ 报，`c04` 以及 `a02`、`a03`、`b04`、`d14` 的 `k = v[i]` 一行都不报 `E0227`，与附录 C 的要求一致。另推演了两种下标写：围栏内拥有存储的 `Vec<Hold>` 局部 `vs[0].slot = v[i]` 判为围栏内；元素是写 guard 的 `vs[0].slot = v[i]` 判为围栏外。`@operator("[]=")` 分支（`ownership_checker.ts:977–996`）经 `checkArg` 走 `noteGuardOwnArg`，`own` 形参照样报 `E0227`，不构成旁路。
  2. **引用位置正确。** `fieldType`（`ownership_checker.ts:371`）、`elemType`（`borrow_cfg/types.ts:127`，内部先 `autoDeref`，所以卷中要求“先判哨兵再下钻”是对的）、`AssignStmt` 构建（`build.ts:787` 起，`fields` 确实是扁平的）都核对过；新增的有序路径 `path` 只在 Batch 3 加，不影响其他读者。
  3. **矩阵、撤回变异和映射都已补上：** `M-ESC-02n`（`n1`）、`M-POS-05`（`c04` 等误报守卫）、B3-M3a / M3b / M3c 与 B3-M8，映射表也补了 `n1`、`n3`、`c04`。
  4. **cm1：** “无需回滚”清单已写全，并逐项给出理由。**cm2：** 已按用户确认的裁定并入，卷首的“用户裁定”行与 §9 一致。
  5. **实测输出与附录：** §1.2 加附录 D 共 48 条命令在当前提交上重跑，逐行比对 **0 处差异**；附录 A～C 与 `2997909d` 逐字一致；本次修订没有动 `compiler/`、规范和语料。
- **转给实现的注意事项**（不影响通过）：
  - Batch 1 的 `impact_scan` 新增拒绝要逐个说明，对照 `i1`～`i6`、`l1`～`l3` 两类；
  - Batch 2 的回边重跑先单测 FC-10 的字段清单；
  - Batch 3 的 `E0227` `span` 按 §8.4 逐条对照。
