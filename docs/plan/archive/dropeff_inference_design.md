# `T-20261112-dropeff-inference` 结构设计卡：析构钩子效果 `DropEff` 计入效果推导（台账 `D133`）

> **状态：** v2（`claude-code`，2026-12-02）。v1 经验收线第 0 步核对（[核对报告](../../tests/2026-12-02_dropeff_inference_step0_check.md)，大方向通过）；用户 2026-12-02 回复“已验收”，两项待裁定按建议执行（§10.1）；本版按核对报告补齐 `R1`～`R6`（§10.2～§10.7），据此直接编码。**v1 正文（§0～§9）保留原文，与 §10 冲突处以 §10 为准。**
> **基准 `HEAD`：** `cfec213f`（`develop`）。工作分支 `DropEff`，并行小单，在 worktree `/home/ubuntu/workspace/.worktrees/jenny/DropEff` 上做（主线 `S2.7` 在编排器工作树里跑，互不占用主工作区）。本卡只加文档与基线探针，代码相对 `cfec213f` 零变动。
> **交接与日志：** [交接单](../../handoff/T-20261112-dropeff-inference.md) · [任务日志](../../log/tasks/T-20261112-dropeff-inference.md)。
> **规范依据：** [`core/04`](../../design/specs/reference/04_errors_and_effects.md) §5.1（推导制、两道门禁、`boundCalls` / `setCalls`）、§5.4（`DropEff` 全规则，本卡的唯一规则来源）、§2.3（错误载荷）、§7（故障路径不计入）；[`next/10`](../../design/specs/reference/17_builtins_registry.md) 的 `drops(T)` / `drops(—)` 契约标记。
> **触发 §4.2 的理由：** 交接单写明的第 2 种——效果推导要用所有权检查的 σ（`Moved`），把两套分析接起来。

---

## 0. 一页结论

1. **规则不改，三处各管一件事。** σ（某绑定在某条出口边上是否可能仍持有值）只在 `ownership_checker.ts` 算，它在遍历时把每个**析构点**记成一条 `DropFact`（位置 + 被析构值的 Core 类型）；**`DropEff(T)` 的类型分解**只在 `effect_inferencer.ts` 做（按声明身份 `declKey` 建“类型析构摘要表”，即规范说的进 `.jnsum` 的类型摘要）；**传播与门禁**沿用推导器现有的调用图、最小不动点和 Gate 1 / Gate 2 / `E0506`：析构点按“调用钩子”并成一条普通调用边，不另立门禁、不加新诊断码。
2. **σ 补“可能未移走”。** 检查器现在的汇合是“任一路径 `Moved` 即 `Moved`”（`ownership_checker.ts:1049-1051`），所以一边移走、另一边没移走的值在块尾被当成已移走，析构点丢失。本卡给 `Binding` 加 may-alive 分量 `mayLive`（σ 成为标准的三点格 Alive / MaybeMoved / Moved），已有的 `E0201` 判定一行不改，只有析构点按 `mayLive` 记。
3. **补齐检查器没走的出口边。** `?` 失败边（现在降成普通 `unwrap`，没有出口语义）、`?? break/continue` 的克隆现场、闭包体出口（只析构闭包自己的帧），以及语句级临时值（右值没被移交就在语句末析构）。
4. **跨模块：每个有函数体的模块都要有 σ。** `check.ts` 现在只对入口和它的导入闭包跑所有权检查，而推导器覆盖 `pkg.modules` 全部模块（含 `[modules]` 清单登记但未导入的、环形导入里被跳过的）。新增一遍“补齐”，只为取析构点，诊断不外泄。键用函数体 `Block` 的对象身份（合并 AST 与 `.jn` 共享同一个体节点），不按名字。
5. **泛型：** 被析构类型里的类型形参记 `dropCalls: [T]`，在推导器现有的 `genericCalls` 实例化循环里与 `boundCalls` 同口径代入；泛型钩子按 `genericCalls` 带实参映射登记。
6. **失败关闭：** 拿不到类型、拿不到 σ、映射未知，一律**保守计入**或记 `capability` 跳过（`skip_gate` 要求被接受单元里为 0，门禁变红），不静默放行（§5，FC-1～FC-14）。
7. **待用户裁定 2 项**：栈闭包 `own` 捕获值的计入点（规范只写了 `heap fn` / `gc fn`）；`todo.md` 给本单附带的“结构体字面量尾逗号 `E0105` 提示”是否随本单做（不同触点，不满足 §4.3 连带修复门槛）。

---

## 1. 基准与现状

### 1.1 涉及文件（`cfec213f` 实测行数）

| 文件 | 行数 | 本卡里的角色 |
| :-- | --: | :-- |
| `compiler/src/verify/effect_inferencer.ts` | 1,408 | 推导器：调用图、不动点、`E0204` / `E0506` |
| `compiler/src/verify/ownership_checker.ts` | 4,753 | σ 唯一来源：`Binding.state`、`dropFrame`、汇合 |
| `compiler/src/verify/borrow_cfg/build.ts` | 1,684 | Core → 借用检查 IR（`BcFn`、`BcParam`、`?` 降级） |
| `compiler/src/verify/borrow_cfg/ir.ts` | 254 | `BcFn` / `BcStmt` / `BcModule` |
| `compiler/src/sema/check.ts` | 272 | 模块语义主干：依赖所有权检查、`inferEffects(pkg)` 调用点 |
| `compiler/src/sema/builtin_index.ts` | 451 | 内建方法索引，已带 `drops` 字段 |
| `compiler/src/sema/builtin_sync.ts` | 2,243 | `DROPS_CONTAINER_HOSTS`（元素可能 `NeedsDrop` 的内建容器） |
| `compiler/src/core/drop_hook.ts` | 58 | “什么算钩子”的唯一判定 `isDropHook` |

### 1.2 现状断言（逐条附 `文件:行号`）

| # | 断言 | 位置 |
| :-: | :-- | :-- |
| A1 | 推导器不计任何析构点：语句扫描只处理 `ValStmt` / `VarStmt` / `AssignStmt` / `ForStmt` / `MaskStmt` 的调用与局部事实，没有作用域出口、覆写旧值、`drop` 的分支；`NewExpr` 只记 `AllocGC` / `AllocHandle` | `effect_inferencer.ts:1097-1163`、`:1020-1023` |
| A2 | 推导器的类型环境是按名字的语法级环境，`TypeRef` / `TypeNullable` 一律剥掉（`handle U`、`gc U` 都变成 `U`），没有 σ | `effect_inferencer.ts:448-463`、`:1111-1121` |
| A3 | 推导器有结构体字段表（按 `declKey`），没有枚举变体载荷表 | `effect_inferencer.ts:216-226` |
| A4 | 泛型参数化依赖只有 `boundCalls`（实例化循环 `:1217-1261`，未知映射按约束全集保守展开 `:1237-1257`）；`EffectReport` 只导出 `sets` 与 `setCalls`，没有 `dropCalls` | `effect_inferencer.ts:1191-1195`、`:1368-1379` |
| A5 | 检查器的汇合规则：任一路径 `moved` 则目标 `moved`；作用域出口只析构 `alive` 的绑定。一边移走一边没移走时块尾不记析构 | `ownership_checker.ts:1041-1051`、`:1001-1013` |
| A6 | `return` / `raise` / 返回 `never` 的调用 / `?? return` 走 `dropAll`；`break` / `continue` 由回卷时的 `checkBlock` 析构块帧 | `ownership_checker.ts:1339-1370`、`:4341-4355`、`:975-987` |
| A7 | `expr?` 降级为普通 `unwrap`，检查器对它只求值内层，**没有失败出口边** | `borrow_cfg/build.ts:694-695`、`ownership_checker.ts:4410-4413` |
| A8 | `?? break/continue` 在克隆栈上 `jumpLoop` 后立即还原，克隆不回卷，循环内层帧不析构 | `ownership_checker.ts:4341-4355`、`:1020-1038` |
| A9 | 闭包体是岛：在克隆栈上跑，体末不析构闭包自己的局部；体内 `return` 走 `dropAll`，析构整个克隆栈（含外层函数的帧） | `ownership_checker.ts:1295-1309`、`:1339-1343` |
| A10 | 整变量覆写：旧值仍 `alive` 时“静默析构”后标回 `alive`；字段 / 下标写入不建模旧值析构 | `ownership_checker.ts:1702-1728` |
| A11 | 右值传给 `own` 形参时走 `readArg`（与只读实参同一分支），检查器不区分“移交给被调方”与“语句末析构的临时值” | `ownership_checker.ts:3731-3739` |
| A12 | 运行时语义：表达式语句的非位置结果 `rt.discard` 立即析构；右值当位置用进语句级临时 `rt.tmp`，被 `own` 形参取走（`ownArg` → `take`）则不再析构，否则语句出口析构 | `backend/js/gen.ts:2902`、`runtime/jrt.ts:4447-4449`、`:4347-4352`、`:4139-4150` |
| A13 | `check.ts` 只对入口与导入闭包跑所有权检查；闭包不含环形导入里的模块，也不含 `[modules]` 登记但未被导入的模块；推导器覆盖 `pkg.modules` 全部 | `sema/check.ts:131-163`、`:201`、`:206`；`module/package.ts:1466-1481`（`cyclic` 跳过 `:1473`） |
| A14 | `LoadedModule.file` 是 `.jni` + `.jn` 合并后的 AST，`FnDecl` 是新对象，但函数体 `body` 与 `.jn` 是同一个节点；`coreOf` 按节点记忆，所以 Core 体 `Block` 在两边是同一对象 | `module/package.ts:75`、`:640`、`:664`、`:683`；`core/lower.ts:25-28`、`:99-101` |
| A15 | 检查器的 `CoreType` 用借用检查内部的唯一名（`nomName`），推导器用 `declKey`；两边类型身份不在同一键空间。表达式上的 `ty`（Core `TypeExpr`，由 `decl_check` 写，带 `declKey`）两边都能读 | `borrow_cfg/build.ts:95-160`；`core/ast.ts:20-44`、`:236-238` |
| A16 | 内建方法的 `drops` 已在 `builtin_index` 解析，`BuiltinSig`（检查器用的签名）不带它 | `sema/builtin_index.ts:33`、`:73`、`:292-319`；`sema/builtins.ts:59-70` |
| A17 | “元素可能 `NeedsDrop` 的内建容器”在 `builtin_sync.ts` 有唯一清单（`Vec<T>`、`SlotBuf<T>`、`T?`），模块私有 | `sema/builtin_sync.ts:617` |

### 1.3 实测：今天漏报的 `E0204`

探针在 [`docs/design/archive/v0.2-acceptance-probes/2026-12-02_dropeff_baseline_probes/`](../../design/archive/v0.2-acceptance-probes/2026-12-02_dropeff_baseline_probes/README.md)。根包 `allow_effects = []`，依赖 `lib`（授予 `IO`），`lib.io.Res` 的钩子执行 `io.println`。基准 `cfec213f` 实测：

| 探针 | 析构点 | 实测 | 期望 |
| :-- | :-- | :-- | :-- |
| `p01_scope` `val r: Res = mk()` | 块尾 | `check：零诊断通过` | `E0204` |
| `p02_temp` `mk()` | 语句级临时值 | 零诊断 | `E0204` |
| `p03_branch` `if c { eat(own r) }` | 一边移走 | 零诊断 | `E0204` |
| `p04_overwrite` `r = mk()` | 覆写 | 零诊断 | `E0204` |
| `p05_drop` `drop r` | `drop x` | 零诊断 | `E0204` |
| `p06_vec_clear` `v.clear()` | `drops(T)` | 零诊断 | `E0204` |
| `p07_generic` `hold<T>(own x: T)` 收 `Res` | 泛型 | 零诊断 | `E0204` |
| `p08_member` `val b: Box1<Res>` | 成员 | 零诊断 | `E0204` |
| `n01_moved` `return own r` | 反例：移出 | 零诊断 | 零诊断 |

对照：根包直接 `io.println` 报 `E0204`（台账 `D133` 复现 `2026-11-15_spec_pending_markers_census_probes/de/ctl.jn`，同日复测仍报）。另在单包内用 `jenny run --all` 跑了同类程序（丢弃的临时值、一边移走、覆写），全部 `pass` 无泄漏，确认运行时确实在这些点执行了钩子（A12）。

---

## 2. 设计

### 2.1 分工：一处算 σ，一处算 `DropEff`，传播不变

```text
ownership_checker（σ 唯一来源）
   └─ 遍历中在每个析构点 push DropFact { site, span, ty: Core TypeExpr, sel }
        │  OwnershipReport.dropFacts: Map<Core 体 Block, DropFact[]>
        ▼
sema/check.ts（收齐：入口 + 依赖实现 + 蓝图默认体 + 新增“补齐遍”）
        │  inferEffects(pkg, { dropFacts })
        ▼
effect_inferencer（DropEff 唯一定义处 + 现有传播）
   ├─ 类型析构摘要表 TypeDropSummary（按 declKey，含私有成员）
   ├─ dropEffOf(类型) → { hooks: 钩子节点 + 实参映射, params: 类型形参 }
   ├─ 钩子 → addFullEdge（= 调用钩子）；泛型钩子 → genericCalls
   ├─ 类型形参 → node.dropCalls（与 boundCalls 同构，实例化循环里代入）
   └─ 不动点、Gate 2、Gate 1a/1b、E0506 全部沿用
```

为什么这样分：σ 只有检查器有（流敏感、已处理分支 / 循环 / 回边 / 闭包岛），推导器重写一套就是平行实现（SOP §4.1 第 7 条直接退回）。反过来，`DropEff` 的类型分解必须在推导器的键空间（`declKey`）里做，因为泛型实例化（`dropCalls` 代入具体类型）只发生在推导器的 `genericCalls` 循环里（A4），检查器的 `CoreType` 用另一套唯一名（A15）。两边只交换“哪个位置析构了什么类型的值”，载体用两边都认的 Core `TypeExpr`。

### 2.2 σ 补“可能未移走”

- `Binding` 增加 `mayLive: boolean`：**存在一条到达此处的路径上该绑定仍持有值**。现有 `state` 的含义不变（`alive` = 所有路径都持有；`moved` = 某条路径已移走）。两者合起来就是三点格：`alive`（`mayLive` 必为真）、MaybeMoved（`state = moved` 且 `mayLive`）、Moved（`state = moved` 且不 `mayLive`）。
- 维护点只有四类：建绑定时置真（7 处字面量，见 §4.2）；`noteMoved` / `ownPlace` 移走时置假；作用域出口析构后置假；`phiMoved` 汇合时取“任一 alt 为真”（`:1049` 旁加一行）。`cloneOf` 用展开复制，自动带上。覆写整变量时置真。
- **消费方只有析构点**：`E0201` 等现有判定继续读 `state`，行为零变化。备选是把 `state` 改成三值（不加字段，但 21 处 `state ===` 比较要逐一改成“非 `alive`”，漏一处就是 `E0201` 漏报），本卡选加分量，理由写进“请验收线确认项”第 1 条。

### 2.3 析构点在检查器里的落点

规范 §5.4 的“计入点”逐行对应。每个落点都是“在当前（可能过近似的）状态上记一条 may 事实”：多记只会多计效果，不会漏，所以过近似是安全方向。

| 规范计入点 | 检查器落点 | 记什么 |
| :-- | :-- | :-- |
| 1 受控出口：块尾、函数尾 | `dropFrame`（`:1006`） | 帧内每个 `owned ∧ mayLive ∧ storage ≠ trivial` 的绑定，记其类型（析构钩子内的 `own self` 除外，见 FC-9） |
| 1 `return` / `raise` / `never` 调用 / `?? return` | `dropAll`（`:1341`、`:1351`、`:1367`、`:4349`） | 同上，全部帧；**闭包岛内只到岛边界**（见下行） |
| 1 `?` 失败边 | **新增**：`unwrap`（非 `await`）求值后，在当前状态上按 `dropAll` 口径记一遍（不改 `flow`、不改 σ）；同时把本语句已求值、尚未被移交的临时值记入 | 全部帧（闭包岛内到岛边界）+ 本语句挂起的临时值 |
| 1 `break` / `continue` | 现状由回卷析构（A6），不改；`?? break/continue` **新增**：克隆栈上把目标循环入口深度以上的帧记一遍（`LoopExits` 记入口栈深） | 循环内层帧 |
| 1 循环迭代回边 | 循环体是 `block` 语句，`checkBlock` 每趟析构体帧，已覆盖 | — |
| 1 `catch` 分支出口 | `catch` 降级为 `branch`（`build.ts:878-899`），臂内绑定随块帧析构，已覆盖 | — |
| 1 闭包体出口 | **新增**：闭包岛体末与岛内 `return` 只析构 `closureBoundary.depth` 以上的帧（闭包局部与形参），不碰外层帧，也不碰捕获环境帧 | 闭包局部；事实计入外围函数（与推导器“闭包体并入外围函数”同口径） |
| 1 语句级临时值 | **新增**，见 §2.4 | 未被移交的右值 |
| 2 `drop x` | `own { drop: true }`（`build.ts:1089-1091`）移走之前 | `x` 的类型（`mayLive` 时） |
| 3 覆写 `x = v` | `checkAssign` 整变量分支（`:1702`）：进入前 `mayLive` 则记旧值 | `x` 的类型 |
| 3 覆写 `s.f = v`、`v[i] = e` | `checkAssign` 字段 / 下标分支（`:1719-1728`）；用户 `[]=` 算符走方法调用，旧值析构在算符实现里，不在这里 | 位置的类型（基绑定类型 + 路径） |
| 4 内建容器方法 `drops(T)` | 内建方法调用解析处（`builtinSig`，`:3022`、`:4168`），查 `builtin_index` 的 `drops`（A16）；`"T"` 记元素类型，`"none"` 不记，`mut self` / `own self` 方法缺标记按 FC-7 | 接收者的元素类型 |
| 5 泛型 | 不在检查器：被析构类型里出现的类型形参由推导器转成 `dropCalls`（§2.6） | — |
| 6 `new gc`、`new shared`、擦除为 `heap dyn` / `gc dyn`、构造 `heap fn` / `gc fn` | 构造点：`alloc` 表达式、表达式 `coerce` 链上的擦除（`decl_check` 是 `coerce` 的唯一写者）、闭包构造（捕获清单 + 闭包种类） | 被包裹值类型 / 各 `own` 捕获值类型 |
| 7 `@tls static` | 不在检查器：声明级，由推导器按声明处理（§2.6） | — |

**不计入**（规范 §5.4 末段）：故障与取消展开路径（检查器本来就不建模），guard 归还点（主柄析构点已计），域结束工作集（持有者已计）。

### 2.4 语句级临时值

规范第 1 行写的是“离开绑定**或临时值**作用域”，运行时也确实析构（A12）。规则：**一个类型可能需要析构的右值，若没有被移交到某个位置，就在本语句末析构。** 实现分两半，都在检查器：

- **登记**：表达式求值出口（现在 `noteStmtHook` 的同一处，`:4716`）对非位置表达式（调用、构造、`alloc`、算符结果等），若类型可能需要析构，挂到本语句的临时值列表。
- **认领**：只有这些“移交位”认领临时值——绑定初值与赋值右值（`consumeInit`）、`own` 形参实参（`checkArg` own 分支，含 A11 的右值路径）、`own self` 接收者、`return` / `raise` 的值、字面量字段与数组元素（`evalSiblings`）、`new` 的操作数、值去向为“使用”的分支臂尾与块尾（递归到臂尾）、`expr?` / `??` 透传其内层。认领按表达式对象身份在本语句列表里找、打标，不建 `Set<BcExpr>`。
- **结算**：`checkStmt` 出口（现有 `stmtHookMarks` 同一位置，`:1311-1316`）把未认领的记成析构点；`while` 条件里的临时值在条件求值后结算（与 `stmtHooks` 现有口径一致，`:1146-1149`）。
- **默认计入**：没有被列为移交位的位置一律不认领，即按“析构”计——这是失败关闭的方向（FC-6）。

### 2.5 载体、键与覆盖

- **`DropFact`**：`{ site: 1|2|3|4|6, span, ty: Core TypeExpr | null, sel: 选择路径 }`。`ty` 取自：表达式的 `ty`（`decl_check` 写，带 `declKey`，A15）；`val` / `var` 绑定取注解或初值的 `ty`（`bind` 语句已带 `srcStmt`，`ir.ts:153-154`）；形参取 Core 形参声明的 `type`（`BcParam` 增加 `srcTy`，3 个构造点，见 §4.2）；模式绑定与 `for` 元素取宿主表达式的 `ty` 加选择路径 `sel`（`bind` 语句已带 `host` 与 `sel`，`ir.ts:147-150`），由推导器按同一张声明表做选择（§2.6）。`Binding` 增加 `dropTy`（`{ ty, sel }`），建绑定时一次写好。
- **键**：`BcFn` 增加 `srcBody`（Core 体 `Block`，`build.ts:1403-1415` 一个构造点）。`OwnershipReport.dropFacts` 以 `srcBody` 为键；推导器按 `FnNode.decl.body` 取。A14 保证合并 AST 与 `.jn` 取到同一对象，不按名字、不按 span 拼键。
- **收齐**：`check.ts` 把入口、依赖实现（`:158`）、蓝图 trait 默认体（`:142`、`:172`）每次 `checkOwnership` 的 `dropFacts` 合并，传给 `inferEffects`。
- **补齐遍**（A13）：对 `pkg.modules` 中有 `.jn` 实现、但不在上面各遍里的模块（环形导入、清单登记未导入），按依赖实现同一流程（`typedCore` 守卫，每份实现至多定型一次）跑一次所有权检查，只取 `dropFacts`，诊断不外泄（与依赖实现的现有做法相同）。这样推导器看到的每个有函数体的节点都有 σ，结论不随构建入口变化。

### 2.6 推导器：`DropEff` 的唯一定义处

- **类型析构摘要表 `TypeDropSummary`**（按 `declKey`）：在 `collectNodes` 现有建表处（`:211-247`）扩展——结构体字段表已有（`structFields`、`structTypeParams`），新增枚举 / 错误变体载荷表；每个声明身份另记固有 impl 上的钩子节点（用 `isDropHook` 认定，与检查器、后端同一判定）。这是规范“`DropEff` 作为类型摘要进 `.jnsum`”在本仓库的落点：与 `setCalls` 一样随 `EffectReport` 产出，不写文件（仓库里推导事实目前都在内存中跨模块传递，没有 `.jnsum` 效果文件）。
- **`dropEffOf(TypeExpr)`**，严格按规范表：
  - `TypeName` 命中摘要表 → 该声明的钩子 ∪ 各成员（字段、各变体载荷，代入实参）的 `DropEff`；
  - `T?`、元组、`[N]T` → 各分量；`heap U`、`handle(own) U` → `U`；`DROPS_CONTAINER_HOSTS` 里的内建容器（`Vec<U>`、`SlotBuf<U>`，A17，本单把这个常量导出复用，不另写清单）→ `U`；
  - `T ! E` → `T`；`E` 侧为空（core/04 §2.3：错误载荷限平凡值，节点只由 `drop_payload_fn` 释放，没有用户钩子；见“请验收线确认项”第 3 条）；
  - 类型形参 → 记入 `params`（成为 `dropCalls`）；
  - 其余（`TrivialCopy`、视图、`handle U`、`gc U`、`gc(weak) U`、`shared(m) U`、`String`、`dyn` / `fn` 擦除类型、`borrow T`、`BumpArena`）→ 空。
  - 递归类型按声明身份去重，与钩子体一起进不动点（规范“递归类型与钩子体一起取最小不动点”）。
- **消费 `DropFact`**：在 `scanNode` 末尾，对节点的每条事实取 `dropEffOf`：钩子 → `addFullEdge(node, hook, span)`（于是 Gate 2、Gate 1b 的 `crossCallSites`、`E0506` 自动生效，诊断落在析构点）；钩子是泛型的 → `genericCalls.push({ target: hook, tpMapping: 由类型实参映射, span })`；`params` → `node.dropCalls`。
- **实例化**：在现有 `genericCalls` 循环（`:1217-1261`）里，对 `gc.target.dropCalls` 的每个形参：映射到具体类型 → 对映射类型取 `dropEffOf`，钩子并成边、其中的形参再并进调用方的 `dropCalls`；映射到调用方形参 → 并进调用方 `dropCalls`；映射未知 → 按 FC-5 保守展开。与 `boundCalls` 同一循环、同一收敛判据。
- **`@tls static`（第 7 行）**：遍历 `StaticDecl` 带 `@tls` 的声明，取其类型的 `dropEffOf`，不动点后求并的能力标签若不在声明包 `allow_effects` 内，在声明处报 `E0204`。全局 `static` 不计。
- **产出**：`EffectReport` 增加 `dropCalls: Map<FnDecl, readonly string[]>`（与 `setCalls` 并列）与 `typeDropEff: Map<declKey, Set<tag>>`（每个有钩子可达的声明身份的 `DropEff` 能力标签集）。
- **诊断文案**：仍是 `E0204`，引入说明在现有“由 X 引入，经调用传入”之外加“经析构点（钩子 `Res.drop`）引入”，按调用边的目标是否钩子区分；不改诊断码、不改 `next/08`。

### 2.7 与现有机制的关系（不是平行实现的理由）

- `ownership_checker.containsUserDrop`（`:2757-2798`）与 `backend/lower/gc_roots.ts` 的 `hasTransitiveUserDrop`（`:187` 起）回答的是另一个问题：“类型是否传递地带用户钩子”（前者用于语句级钩子临时值的冻结 `E0202`，后者用于 GC 安全点），布尔、过近似（对任何带实参的名字都下钻），不区分 `gc U` / `handle U`。`DropEff` 需要的是钩子身份、类型形参与规范表里的空类型，口径不同。本单不合并它们，在“不改什么”登记。
- 推导器现有 `typeExprToInferred` 剥掉引用构造器（A2），不能用来算 `DropEff`；`dropEffOf` 直接读 `TypeExpr`。只有实例化映射仍是 `InferredType`（来自现有 `callMapping`），其中 `handle U` / `gc U` 会被看成 `U`，结果是**多计**（保守），见“请验收线确认项”第 2 条。

---

## 3. 流水线逐阶段核对（[`compiler_architecture_guide.md`](../../rules/compiler_architecture_guide.md) §1）

| 阶段 | 是否改 | 说明 |
| :-- | :-- | :-- |
| 1 前端（`fence_extractor`、`lexer`、`rd_parser`、`feature_gate`、Surface `syntax_checker`） | 否 | 无新语法、无新门禁 |
| 2 Core 去糖 `core/lower.ts`、名字解析 `resolver.ts`、`module_paths.ts` | 否 | 只读：`coreOf` 按节点记忆（A14）是键的前提，不改它 |
| 3a `type_wellformed.ts` | 否 | |
| 3b `decl_check` | 否 | 只读它写的 `ty` / `coerce`；类型覆盖不变式（`assertTyCoverage`）保证无错误时值表达式都有 `ty` |
| 3c `borrow_cfg/build.ts`、`ir.ts` | 是 | `BcFn.srcBody`、`BcParam.srcTy`、`LoopExits` 入口栈深在检查器内（不在 IR）；`?` 仍降为 `unwrap`，失败边语义在检查器加，不改 IR 形状 |
| 3d `ownership_checker.ts` | 是 | σ `mayLive`、析构点记录、临时值登记 / 认领 / 结算、三类新出口边；产出 `dropFacts` |
| 3e `bounds_prover.ts` | 否 | |
| 3f `effect_inferencer.ts` | 是 | 摘要表、`dropEffOf`、`dropCalls` 实例化、`@tls`、产出 |
| 3g `sema/check.ts` | 是 | 收齐与补齐遍、`inferEffects` 传参 |
| 4 `backend/lower/`、`backend/js/gen.ts`、`run.ts`、`jrt` | 否 | 运行时析构语义不变；本单只补静态账目 |

**没有新的平行表，也没有按裸名索引的第二张表**：析构点按 Core 体 `Block` 身份取；类型摘要按 `declKey`，扩展的是推导器既有的 `structFields` 同批表；钩子认定复用 `core/drop_hook.ts`；内建容器清单复用 `DROPS_CONTAINER_HOSTS`；`drops` 标记复用 `builtin_index`。

---

## 4. 影响面

### 4.1 规范、生成物、语料

- 规范：**不改**。`core/04` §5.4 的“落地状态”段在实现提交里改为“已落地”（同批，按 SOP 只改状态句）。
- 生成物：不改 `builtins.gen.ts`（`drops` 从 `builtin_index` 读，A16）。
- 语料：新增 `E0204` 多包语料（§6）；既有语料的新增拒绝先跑 `impact_scan.ts` 测影响面，成片出现先报用户（交接单完成标准）。

### 4.2 grep 触点清单（防复制丢键）

| 触点 | 位置 | 处理 |
| :-- | :-- | :-- |
| `Binding` 对象字面量 | `ownership_checker.ts:874`（形参）、`:926`（static）、`:1456`、`:1533`（绑定）、`:4286`（临时接收者锁）、`:4603`（闭包捕获） | 每处写 `mayLive` 与 `dropTy`；static 与临时接收者 `owned = false`，不产生析构点 |
| `Binding` 浅拷贝 | `cloneOf`（`:989-998`，展开复制）、`phiMoved`（`:1041-1066`）、循环 `mergeGuardDelta` / `noteBackEdges` | `cloneOf` 自动带上；`phiMoved` 加 `mayLive` 汇合；`noteBackEdges` 把父栈置 `moved` 时 `mayLive` 保持为真（回边上已移走、入口仍持有：循环可能一次不跑，出口仍可能持有） |
| `BcFn` 构造 | `borrow_cfg/build.ts:1403-1415`（唯一） | 加 `srcBody: fn.body` |
| `BcParam` 构造 | `borrow_cfg/build.ts:918`（闭包形参）、`:1333`、`:1384` | 加 `srcTy` |
| 检查器可变成员字段清单（FC-10 用例） | `tests/sema/run_tests.ts:1213-1215` | 新增的语句级临时值列表登记进“回滚点覆盖”清单，并在 `loopRollbackPoint`（`:1202-1231`）回滚；`dropFacts` 是 `readonly` 产物、只增，登记进“无需回滚”并写理由（与 `impls` 同类） |
| `inferEffects` 调用点 | `sema/check.ts:206`；`effect_inferencer.ts:1407`（`inferSingle`）；测试 `tests/sema/flow_summary_tests.ts:736`、`:762`，`tests/sema/type_identity_tests.ts:70`，`tests/builtins/run_tests.ts:535`、`:1493` | 第二个参数改为必填：`check.ts` 传收齐的事实；`inferSingle` 与上述测试显式传 `NO_SIGMA`（FC-1） |
| `OwnershipReport` | `ownership_checker.ts:4720-4726` | 加 `dropFacts` |
| `DROPS_CONTAINER_HOSTS` | `sema/builtin_sync.ts:617` | 导出，推导器复用 |
| 模块级状态（E37） | — | 不新增模块级可变状态（事实是每次检查的产物）；若实现中需要，按 `state_reset.ts` 文件头接复位并登记 |

### 4.3 下游可能新增的拒绝

- 根包（或任何包）持有、覆写、丢弃带钩子值，而钩子的能力不在本包授予里：新增 `E0204`（正是规则本意）。
- `impl Trait for X` 成员里析构带能力钩子的值：可能新增 `E0506`。
- 依赖边授予不含钩子能力：Gate 1b 新增 `E0204`。
- `library/std` 目前的 `drop` 钩子很少（Phase 1 `std` 量产前落地正是本单的目的）；实测数字在实现后用 `impact_scan.ts` 给出，不在本卡预估。

---

## 5. 必做失败关闭防线清单

| # | 场景 | 处置 |
| :-: | :-- | :-- |
| FC-1 | 推导器拿到的 σ 来源是 `NO_SIGMA`（`inferSingle`、只测别的事实的单测） | 每个有函数体的节点记 `skip("E0204-dropeff", "capability", …)`；`check.ts` 路径永不传 `NO_SIGMA` |
| FC-2 | `check.ts` 路径下，某个有函数体的节点在 `dropFacts` 里查不到 | 模块有解析期错误（`parseDiags` 非空，补齐遍跳过）→ `skip(…, "reported")`；否则抛内部断言（补齐遍应已覆盖，A13 的缺口不允许回来） |
| FC-3 | 析构点的类型拿不到（`ty` 缺失、`<ext_opaque>`） | 有其他错误 → `reported`；门禁内 → `gated`；外部未装载成员 → `external`；其余 → `capability`（`skip_gate` 要求被接受单元里为 0，门禁变红） |
| FC-4 | `dropEffOf` 遇到摘要表里没有、又不是内建或类型形参的名字 | 只有 `.jni` 蓝图的外部模块 → `external`（与外部调用的现行口径相同）；其余 → `capability` |
| FC-5 | `dropCalls` 实例化时映射未知（函数值、推不出的实参） | 保守展开：把满足该形参约束的、装载闭包内**全部带钩子可达的声明身份**的 `DropEff` 并入，与 `boundCalls` 未知映射的现行口径（`:1237-1257`）一致；不允许为空 |
| FC-6 | 临时值的去向不在 §2.4 的移交位清单里 | 不认领，按语句末析构计入 |
| FC-7 | 元素可能 `NeedsDrop` 的内建容器上，`mut self` / `own self` 方法的 `drops` 为空 | 抛内部断言（`builtin-check` 已在真值源拒绝漏写，运行到这里说明索引与真值源不一致） |
| FC-8 | 检查器新增 `BcStmt` / `BcExpr` 变体 | 沿用现有穷尽 `switch` 的 `never` 断言（`:1372-1376`）；析构点记录挂在 `dropFrame` / `dropAll` / 认领与结算这几个唯一入口，不按变体散落 |
| FC-9 | 析构钩子体内的 `own self` | 函数尾不对 `self` 记析构点（第 2 阶段成员析构已由 `DropEff(T)` 的成员分量计入）；钩子体内 `drop self.f` 照常记 |
| FC-10 | σ 汇合不一致（MaybeMoved） | 按 `mayLive` 计入（“可能未移走”保守计入） |
| FC-11 | 闭包岛内出口 | 只析构岛边界以上的帧；岛边界缺失（不应发生）抛内部断言，不回退到 `dropAll` 全栈 |
| FC-12 | 递归类型、互递归钩子 | 按声明身份去重进不动点；不设深度截断（截断会丢事实） |
| FC-13 | 钩子节点按 `declKey` 找不到对应 `FnNode`（钩子有体却不在节点集） | 抛内部断言 |
| FC-14 | `@tls static` 的类型拿不到 | 同 FC-3 分类 |

G4 时任务日志逐号填 `文件:行号`；省略任何一条先请示用户。

---

## 6. 验收矩阵（先写、先跑红）

### 6.1 语料（`compiler/tests/spec_corpus/E0204/`，多包目录形态与 `E0204-N7` 相同）

每类正反例各至少 1 个，一个判定分支一个目录（SOP §5 G2 ②）：

| 类 | 负例（期望 `E0204`） | 正例（期望零诊断） |
| :-- | :-- | :-- |
| 块尾 | 持有到块尾 | 同程序根包授予含 `IO`（成对同构：只改授予） |
| 函数尾 / `return` | 早 `return` 前持有 | 值经 `return own` 移出 |
| `?` 失败边 | `val r = mk(); val x = f()?; eat(own r)`（失败边上 `r` 仍持有） | 无 `?` 的同形 |
| `break` / `continue` / `?? break` | 循环内持有后 `break` | 持有前 `break` |
| 分支一边移走 | `if c { eat(own r) }` | 两边都移走 |
| 循环回边 | 每次迭代新建并丢弃 | 每次迭代移交 |
| `catch` | `catch` 绑定 / 臂内持有 | 臂内移交 |
| 临时值 | `mk()`；`peek(mk())`（只读实参） | `eat(mk())`（`own` 形参认领）；`val r = mk()` 后 `return own r` |
| 覆写 | `r = mk()` 整变量；`s.f = mk()` 字段；`v[i] = mk()` | 先 `eat(own r)` 再覆写 |
| `drop x` | `drop r` | `drop` 平凡值 |
| `drops(T)` | `Vec<Res>.clear()` / `truncate` | `drops(—)` 的方法；`Vec<i64>.clear()` |
| 泛型 | `hold<T>(own x: T)` 收 `Res`；两层转发 `g<U>` → `hold<U>` | `hold` 收 `i64`；`hold` 收 `handle Res`（规范表为空；若保守多计则按“请验收线确认项”第 2 条处理） |
| 成员 | `Box1<Res>`、`Res?`、元组、`[2]Res`、枚举载荷 | `gc Res`、`handle Res`（规范表为空） |
| 泛型钩子 | `impl<T> W<T> { fn drop }` 钩子体调用 `T` 的约束方法 | 同形，`T` 的实现无能力 |
| 跨包 | 依赖边授予不含钩子能力（Gate 1b） | 依赖边授予含 |
| 私有成员钩子 | 公开类型的私有字段类型带钩子 | — |
| 构造点（第 6 行） | `new gc Res{}`、擦除为 `heap dyn` | 平凡值 |
| `@tls static` | 声明包授予不含钩子能力 | 全局 `static`（永不析构） |
| 闭包 | 闭包体内持有 | 外层持有后经 `return own` 移出、闭包体内 `return`（不得把外层绑定算进闭包出口） |

基线探针 `p01`～`p08`、`n01` 并入语料。

### 6.2 单元用例

- `tests/sema/` 新增：`EffectReport.dropCalls` / `typeDropEff` 的直接断言（泛型转发链、递归类型不动点）；`mayLive` 汇合（一边移走、循环回边、`break` 桶）。
- 每个新增正例夹具经 `jenny check` 零诊断前置校验（SOP §5 G2 ③）。

### 6.3 撤回变异（每个根因至少一刀，导出副本上做）

| 刀 | 撤回 | 期望变红 |
| :-: | :-- | :-- |
| M1 | `phiMoved` 不汇合 `mayLive` | 分支一边移走 |
| M2 | `?` 失败边不记 | `?` 负例 |
| M3 | 临时值不登记 | 临时值负例 |
| M4 | `own` 形参不认领临时值 | `eat(mk())` 正例（误报） |
| M5 | 覆写不记 | 覆写负例 |
| M6 | `drops(T)` 不记 | `clear` 负例 |
| M7 | `dropCalls` 不实例化 | 泛型负例 |
| M8 | 摘要表不下钻成员 | 成员负例 |
| M9 | 闭包岛出口回退 `dropAll` 全栈 | 闭包正例（误报） |
| M10 | 补齐遍去掉 | 环形导入模块里的析构点（单测） |

---

## 7. 提交批次与验证

1. `feat(compiler)`：检查器（σ、析构点、临时值、出口边）+ IR 字段 + `check.ts` 收齐与补齐遍 + 推导器（摘要表、`dropEffOf`、实例化、`@tls`、产出）+ 语料与单测 + `core/04` §5.4 状态句 + 台账 `D133` 状态。检查器和推导器同批（只改一半，门禁要么全红要么无意义）。
2. `docs(tasks)`：任务日志、防线清单 `文件:行号`、交接单完成情况汇总。

**调试期：** `spec_corpus` 的 `E0204` 目录、`tests/sema`、`tests/builtins`。
**G4（提交态，导出副本）：** `regress` + `regress --catalog`；`impact_scan.ts` 前后对比（语料、`library/`、规范示例）；`fuzz.ts --n 3000 --seed <新种子>`；`patch_census.py`；`skip_gate.ts --census` 前后对照。交接单不要求 `--full` / `--with-cli`；本单不改 `spec_corpus.ts` / `regress.ts` / `state_reset.ts`，不新增模块级状态，所以也不触发例外。

**补丁指标预测（实现后以实测为准）：** `K` +1（语句级临时值列表，`private` 可变成员，与 `stmtHooks` 同类的语句作用域工作状态；产物 `dropFacts` 是 `readonly`，不计）；`T`、`W`、`F`、`S` 预期 0（不新增以 AST 为键的旁注表：析构点键是产物，认领按列表内身份查找；`dropEffOf` 按 `TypeExpr` 种类分派会新增一个 `switch (t.kind)`，若 `W` +1 将在日志说明，或改写为既有分派的分支）；`R` 0。

---

## 8. 不改什么

- `core/04` §5.4 的规则；规则覆盖不到的情形登记后问用户（交接单“不做什么”）。
- 句柄门禁与 `S2.2-1`～`S2.2-3` 的内容。
- 运行时（`jrt`）、后端与共用降级层：析构语义不变。
- `containsUserDrop` 与 `gc_roots.hasTransitiveUserDrop` 两处“传递带钩子”判断：口径不同（§2.7），不合并；作为“可统一的平行判断”登记台账，待后端清债。
- **Gate 1 经门面重导出时的传递依赖边**：现行 Gate 1b 对 `A → B（门面）→ C` 中 `C` 的函数按 `edgeMap.get(C)` 查授予，查不到就跳过（`effect_inferencer.ts:1326-1329`）。析构点并成调用边后沿用同一行为（规范“门禁 1 取持有方到**提供该类型的直接依赖**的边”在重导出时应取 `A → B`）。这是调用边上既有的同类问题，不在本单改，登记台账。
- **“公开类型的 `DropEff` 变化出现在蓝图摘要差分中”**：仓库里还没有蓝图摘要差分工具（`grep` 只在规范与 P-20 提案里出现）。本单产出 `typeDropEff` 供将来的差分工具读，不实现差分本身，登记台账。

## 9. 停止条件

- 影响面扫描出现成片新增拒绝（语料、`library/`、规范示例）：先报用户，不调规则。
- 发现规范 §5.4 覆盖不到、又不在本卡“待用户裁定项”里的情形。
- 实现中发现需要改 `decl_check` 写 `ty` / `coerce` 的口径，或需要改 IR 形状（如把 `?` 降级成显式分支）。
- 同一根因连续两轮复发（铁律 5）。

---

## 待用户裁定项

1. **栈闭包 `own` 捕获值的计入点（规范空白）。** §5.4 第 6 行只写了 `heap fn` / `gc fn` 在构造点并入捕获值的 `DropEff`；表的“`DropEff = ∅`”行把擦除类型列为空。栈闭包（`fn` 类型）的 `own` 捕获值被移进闭包环境后，外层绑定已是 `Moved`，闭包值本身算不算析构点规范没写，于是捕获值的钩子在哪儿都没计入——这正是本单要堵的漏报。**建议**：所有闭包种类一律在构造点并入 `own` 捕获值的 `DropEff`（与第 6 行和“闭包的责任归属”同理），并在 `core/04` §5.4 第 6 行补“及栈闭包”。选这个就要同批改规范（走提案 / 规范变更流程，铁律 3），也可以裁定“先按建议实现、规范另开小单”。
2. **`todo.md` 给本单附带的“结构体字面量尾逗号 `E0105` 提示优化”。** `todo.md:59` 写“同单顺手优化 `Point { x: 1, y: 2, }` 的 `E0105` 误导报错提示”，交接单没有这一项。实测仍报三条连锁的 `期望表达式，得到 `{``（`4:17` 起）。它在解析器（`rd_parser.ts`），与本单触点（检查器 / 推导器）不同，不满足 SOP §4.3 连带修复的“同触点”门槛。**建议**：拆成独立小单（先查 `next/00` 文法是否允许尾逗号：允许则是解析器缺陷，不允许则只改诊断文案），不随本单。

## 请验收线确认项

1. **σ 用新增分量 `mayLive` 表示 MaybeMoved，而不是把 `state` 改成三值**（§2.2）。依据：现有 21 处 `state` 比较都在 `E0201` 一类判定里，MaybeMoved 对它们与 `moved` 等价；加分量只改汇合与析构点，不动现有判定，回归面最小。
2. **实例化映射沿用 `InferredType`，引用构造器被剥掉**（§2.7）。`hold<T>` 收 `handle Res` / `gc Res` 时会多计 `Res` 的钩子（规范表里它们为空）。这是保守方向；若影响面扫描显示真实误报，再给 `callMapping` 补引用构造器保真（另提）。
3. **`T ! E` 的 `E` 侧 `DropEff` 记为空**，依据 core/04 §2.3（错误载荷限 `TrivialCopy ∧ Send`，节点只由 `drop_payload_fn` 释放，没有用户钩子）。
4. **补齐遍的成本**：只对环形导入与清单登记未导入的模块多跑一次所有权检查（每份实现至多定型一次）；正常导入闭包不增加工作量。若 `regress` 耗时明显上升，日志给出实测。
5. **键用函数体 `Block` 的对象身份**（§2.5）：依据 A14；这与 `EffectReport.sets` 以 `FnDecl` 对象为键的现行做法同类，不是按名字或 span 拼键的第二张表。

---

## 10. v2 修订（第 0 步核对 `R1`～`R6` 与两项裁定）

### 10.1 两项裁定的执行口径

- **Q1（栈闭包 `own` 捕获）按建议 A：** 所有闭包字面量（栈闭包、`new heap fn`、`new gc fn`）都在**闭包构造点**并入各 `own` 捕获值的 `DropEff`。闭包岛出口不再计入环境盒绑定（捕获值已在构造点计过），只计闭包形参与体内局部。规范同批改 `core/04` §5.4 第 6 行，加“及栈闭包字面量”，按规范变更 SOP 的 B 级（规则漏写，用户已裁定）走第 3～5 步。
- **Q2（结构体字面量尾逗号 `E0105` 提示）按建议 A：** 不随本单做，拆成独立小单。本单在任务日志“没做 / 交接”里登记，不改 `rd_parser.ts`。

### 10.2 `R1`：σ 的收齐面向 `pkg.modules` 全集

- **键仍是 Core 函数体 `Block` 的对象身份**（请确认项 #5），但事实一律取自**同一次 `loadPackage`** 的模块文件：`m.implFile`（纯 `.jn` 模块的 `m.file` 就是它），以及 `m.bpFile` 里的 trait 默认体。被检文件本身（`check_file` 另行解析的 `core` / `coreBps`）的所有权结果只用于诊断，不进 σ。
- **`check.ts` 新增唯一助手 `dropSigmaOf`**：对 `pkg.modules` 中每个模块，按依赖实现的同一流程（名字解析、`typedCore` 守卫的定型、`buildBorrowCfg`、`checkOwnership`）取事实。导入闭包里的依赖模块复用现有那一遍，不重跑。其余模块（入口模块本身、环形导入、清单登记未导入的、`std` 未导入的子模块）各跑一遍。
- **隔离：** 补跑的这几遍用 `skipMark` / `skipRollback` 包住，`skip()` 不写进本次审计；`FlowImpl` 写进副本，不回写主表；诊断丢弃。补跑在主遍之前做（与依赖遍同一位置），主遍的名字表随后照常重装。
- **模块状态：** 每个模块记 `ok` / `reported`（有解析期错误，或补跑遍出现错误级诊断）/ `gated`（`moduleGateDiags` 非空）。`FC-2`、`FC-3` 按这个状态分别归 `reported` / `gated`，不再抛断言、也不记 `capability`；只有状态为 `ok` 却查不到函数体事实时才抛内部断言。
- **耗时：** G4 报全量 `regress` 与 `E16` 的墙钟对比（请确认项 #4 的条件）。

### 10.3 `R2`：门禁落点与 `std` 配额

- **Gate 1b 的 `std` 回退：** 析构边（且只有析构边）的目标钩子位于 `std` 包时，配额取 `pkg.stdGrantsByPkg?.get(调用方包) ?? (调用方是根包 ? depGrants.get("std") : 无)`。普通调用边沿用现行口径，不在本单扩大（普通 `std` 方法调用经 Gate 1b 的既有缺口登记台账）。
- **析构边元数据：** `FnNode` 增加 `dropEdges`（钩子节点 → `{ span, what, hook }`，首个析构点为准）。
- **Gate 2 落点：** 本包内没有直接引入点时，若本包某节点经析构边到达的钩子集合含该能力，诊断落在**本包的析构点**，文案为“经析构点引入：`<种类>`（钩子 `Res.drop`，由包 `lib` 提供）”。钩子经私有辅助函数触及能力的情况同样命中，因为判据是钩子节点的不动点集合，不是 `sites`。其余情况沿用现行落点与文案。
- **Gate 1b 文案：** 目标是经析构边到达的钩子时，写“析构点经钩子 `Res.drop` 引入能力 …”，落在析构点。

### 10.4 `R3`：`dropCalls` 实例化与 `dropEffOf` 的覆盖

- **实例化映射用 `TypeExpr`：** `genericCalls` 每条记录增加 `tyMapping`（类型形参 → `TypeExpr`），取自调用点 `CallExpr.inst.call`（`implArgs` 对 impl 层形参，`dictArgs` 对函数自身形参，长度对不上就不给）。泛型钩子边的 `tyMapping` 由 `dropEffOf` 按 impl 目标模式匹配得到。`dropCalls` 只读 `tyMapping`，**不再读 `InferredType`**。没有 `tyMapping` 的才走 `FC-5`。请确认项 #2 按验收线意见撤回。
- **别名：** `dropEffOf` 入口按 `declKey` 查 `TypeAliasDecl`，按别名形参代换实参后展开（含泛型别名、目标为 `Res?` / `heap Res` / 元组 / 数组的别名），展开链有环保护。
- **内建类型：** 没有 `declKey` 的内建名，带类型实参的一律取各实参 `DropEff` 的并（覆盖 `Vec`、`SlotBuf`、`SlotPut`、`Range`、`RangeInclusive`、`Result` 等全部 `Structural` 内建），不带实参的为空（标量、`str`、`String`、`AnyError`、`BumpArena` 等）。所以不再需要导出 `DROPS_CONTAINER_HOSTS`。
- **关联类型投影 `T.Item`：** 首段是类型形参时，若该关联类型的声明约束含 `TrivialCopy` 则为空；否则记入 `dropCalls`（名字是 `T.Item`）。实例化时 `T` 映射到具体类型，按 impl 的 `AssocTypeBinding` 取绑定类型再算；取不到走 `FC-5`。
- **`Self`：** impl 体内取 impl 目标类型；trait 默认体内取该 trait 全部 impl 目标类型的并。

### 10.5 `R4`：检查器侧的四处补齐

1. **唯一状态转移助手 `markMoved(b)`：** 同时置 `state = "moved"` 与 `mayLive = false`。`checkReturn` 的整变量 `return r`、`ownPlace`、`dropFrame` 三处写点都改走它。只有 `noteBackEdges` 的回边保留 `mayLive`。
2. **覆写（计入点 3）：** 只对 `op === "="` 计。
   - 整变量：右值求值之后，旧值若 `mayLive` 就计入；`mut` 形参整体覆写同样计入，旧值属于调用方。
   - 字段、下标、元组分量、`*` 写穿、`placeCall` 之后的路径：都按“基绑定的 Core 类型 + 选择路径”计。路径步骤是 `field` / `elem` / `deref`；推导器做选择时自动穿过 `heap` / `gc` / `borrow` / `arena` / `handle` 壳。
   - 基绑定自身是否拥有不影响计入，因为写穿的是壳里的旧值。
3. **`?.` 失败边：** `field` 节点 `optional` 且接收者 Core 类型是 `T ! E` 时，按 `?` 失败边记（`T?` 只在表达式内短路，不记）。
4. **绑定类型来源：**
   - `bind` 语句增加 `srcTy`（Core `TypeExpr`）。`val` / `var` 取注解，否则取初值到达类型（`coerce` 末项的 `to` ?? `ty`）。
   - 模式绑定取向下转型类型，否则取宿主 Core 类型加选择路径。
   - `for` 绑定取 `itemType ?? itemTy` / `secondType ?? secondTy`；`catch` 绑定取 `binderTy`。
   - 形参由 `BcParam.srcTy` 给出，`self` 取 impl 目标，trait 默认体取 `Self`。

### 10.6 `R5`：构造点与语句级临时值

- **构造点（第 6 行）都在 `checkExpr` 既有分支里记，不另写遍历：**
  - 闭包分支：每个 `own` 捕获记一条。
  - `seq` 分支：`src` 是 `NewExpr` 且构造器是 `gc` / `shared` 时，记操作数类型。`new heap` / `new handle` 的值类型自身已带 `DropEff`，不在构造点计。
  - 擦除：表达式的 `coerce` 含 `ToHeapDyn`，或含目标为 `gc dyn` 的 `ToDyn` 时，记擦除前类型。在 `checkExpr`、`consumeInit`、`checkArg`、`checkReturn` 四个入口查（含剥掉 `own` 的内层）。
- **临时值登记 / 认领 / 结算（替换 v1 §2.4 的实现方式，规则不变）：**
  - **登记：** `checkExpr` 出口处，产出新值的节点（`call`、`struct`、`alloc`、`arrlit`、无算符的 `seq`、带算符的 `seq`、用户下标算符）登记进语句级列表，条件是类型非 `trivial`。
  - **透传：** `unwrap`、`coalesce`、`own` 和取值的 `branch` 登记“别名项”（外层 → 内层表达式）。别名在内层求值时登记，所以 `branch` 的臂尾即使先结算，也会因为被外层别名引用而转交外层，不会在臂尾语句计入。
    - `catch` 降级的 `branch` 由 `build.ts` 标记 `valueFromCond`，外层认领时连 `cond`（成功路径值）一并认领。
    - `a ?? b`（非发散）认领两侧。
  - **认领位：** `consumeInit`（绑定初值、赋值右值、字面量字段 / 元素 / 载荷、`new` 的操作数）、`own` 形参实参、`own self` 接收者、`return` / `raise` 值、`own` 捕获初值、消费型 `match` 的宿主（`own` 宿主语句）。
  - **结算：** 语句出口把本语句未认领、也没被外层别名引用的项记为析构点。
  - **出口边：** 函数出口边（`?`、`?.`、`?? return`、`return` / `raise` / `never` 调用）把闭包岛水位以上、外层语句已登记的临时值一并计入（`?` 类同时计入本语句此前登记的项，排除可失败的内层本身）。这是 may 事实，多计只会让效果集变大。
  - 列表与 `mayLive` 一样在 `loopRollbackPoint` 回滚。
- **消费型模式的剩余部分：** `build.ts` 给 `own` 宿主语句的 `own` 节点带 `keep`（本模式里 `own` 绑定拿走的选择路径）。宿主被移交时，计一条“剩余”事实：宿主类型减去 `keep` 拿走的部分，其余分量（`_` 丢弃的载荷等）计入。

### 10.7 `R6`：`for own` 提前退出

`LoopExits` 增加 `ownIter`（`for own` 的源容器 Core 类型与位置）。`break`、`continue 外层`、`?? break/continue` 以及全部函数出口边，若越过一个 `ownIter` 非空的循环，就在该出口记一条“容器剩余元素”事实，类型取源容器类型。正常跑完不计，因为元素已逐个移交给循环变量，由循环变量的析构点计。

### 10.8 新增与修订的失败关闭防线

| # | 场景 | 处置 |
| :-: | :-- | :-- |
| FC-2（修订） | `check.ts` 路径下有函数体的节点查不到事实 | 模块状态 `reported` / `gated` → 同名分类跳过；`ok` → 抛内部断言 |
| FC-3（修订） | 析构点类型缺失 | 模块状态 `reported` / `gated` → 同名分类；类型键是未装载的外部键（`?` 前缀）→ `external`；其余 → `capability` |
| FC-15 | 选择路径在类型上走不通（字段名查不到、变体不存在） | 退回取整个基类型的 `DropEff`（多计），不记空 |
| FC-16 | 多态递归类型展开超过 64 层 | 记 `capability` 跳过，不截断成空 |
| FC-17 | 内建容器宿主上 `mut self` / `own self` 方法查不到 `drops` 标记 | 抛内部断言（即 v1 的 FC-7） |

### 10.9 指标与登记（实测以 G4 为准）

- **指标：**
  - `T`：不新增以 AST 为键的表。σ 用 `{ body, facts }` 数组，推导器按身份线性查找。
  - `W`：`dropEffOf` 用 `if` 链，不新增 `switch (x.kind)`。
  - `S`：`a ?? b` 的认领在 `checkExpr` 里多一行算符判断，`F` 不增。
  - `K`：临时值列表与事实列表都是 `private readonly` 数组（只原地截断）。
- **台账：** 按 `HEAD` 最大号顺延领号，登记以下五条：
  - 核对报告“需留意事项”第 1 条，即分支臂尾 `UniqueMove` 的 `[READ_MOVED]` 健全性缺陷，请用户单独高优排期；
  - v1 §8 的三项：两处“传递带钩子”判断可统一、门面重导出时 Gate 1 的传递边、蓝图摘要差分工具；
  - 本节 §10.3 的普通 `std` 方法调用在 Gate 1b 的既有缺口。

### 10.10 v3 修订（实施中实测发现，自检阶段）

下面四条偏离 §10.2 / §10.4 的原写法，都由回归或影响面扫描实测触发，均为根本解决：

1. **入口模块的事实不再补跑取，改按位置键对上（偏离 §10.2 “被检文件本身的所有权结果只用于诊断，不进 σ”）。**
   - 触发：`E16` 的 `E0114-N14` 缺 `E0114`、`E0317-N21` 多 `E0114`。补齐遍对包内入口语法树做名字解析，改写了配对一致性检查（`E0114`）读的类型身份戳。
   - 做法：`check_file` 按物理坐标另解析被检文件，主遍与本模块蓝图默认体那一遍的事实键是这份语法树的函数体。`check.ts` 把它们按“归一路径 + 起始行列”位置键交给推导器（`DropSigma.entry.byPos`），推导器先按身份查、查不到再按位置键查。
   - 同一次 `check` 里配对另一侧（`.jni` 入口时的 `.jn` 实现体）由 `checkPairedSide` 那一遍取事实；本遍不覆盖的入口函数体（`DropSigma.entry.covered` 为假）不计、不记跳过。只有配对另一侧不干净时它才不跑，那时本次检查已报错误。登记为已接受边界。
2. **入口模块泛型调用边的类型实参取自被检文件的已定型语法树（补 §10.4）。** 包内入口语法树不再被定型，`CallExpr.inst` 缺失，`hold(5)` 会按 FC-5 全部钩子展开误报（实测 `E0204-P13`）。`check.ts` 在已定型语法树上按调用式起止位置收 `inst.call`（`DropSigma.entry.instAt`），推导器在 `scanNode` 后为入口模块的泛型调用边补 `tyMapping`（`backfillEntryInst`）。
3. **补齐遍不留身份副作用。** 触发：影响面扫描中 `E0114-N14/{a,b}.jni` 新增接受、`E0317-N21/{a,b}.jni` 新增拒绝。入口是子模块时，配对模块 `case` 未被导入而进补齐遍，同样被改写身份戳。`core/ast.ts` 的三个身份写入点（`stampDeclKey` / `stampIdentKey` / `stampFieldKey`）接入写入日志，`withStampRollback` 结束时逆序恢复。补齐遍整体包在其中，模块级变量 `stampJournal` 登记到 `state_reset.ts`（`E37`）。修后影响面扫描（含 `--allow-vnext`）6878 个可比文件全部相同。
4. **模块状态与跳过归属。**
   - 入口命中门禁时，本遍已报门禁错误，按 `reported`；只有 `--allow-vnext`（门禁不报）时按 `gated`。入口的所有权检查有错误级诊断时也按 `reported`。
   - `gated` 跳过的站点文本带归属切片 `[S2.4–S4.1：…]`，与 `bind-ann` 同一兜底归属（`E34` 要求）。

另有两处实现细节：
- `placeCall` 覆写在写入值类型平凡时不记；接收者无类型注记时，退到接收者绑定的析构来源，再退到右值类型，以消除 `E34` 的“析构点类型缺失：overwrite”。
- `trivialAssoc` 改经 `bound_alias.expandAssocTypeBounds` 读关联类型约束（`E40` 唯一入口）。

单测经 `CheckReport.effects`（新增可选字段）读 `dropCalls` / `typeDropEff`。

### 10.11 返工修订（2026-12-02 验收退回 `B1`～`B5`）

验收报告：[`2026-12-02_dropeff_inference_acceptance.md`](../../tests/2026-12-02_dropeff_inference_acceptance.md)。下面每条都是根本解决，没有按语法形状补丁。

1. **`B1`：`own` 移出必须有去向。** `own <位置>` 把值从绑定移出，成为一个右值。之前它只在被 `drop` / 消费模式接管时记析构点，否则既不记、也没人认领。现在 `noteTemp` 把 `own <位置>` 与其他右值一样登记为语句级临时值，`claimTemp` 沿 `own` 链认领（`own <位置>` 登记在 `own` 节点上，冗余的 `own <右值>` 登记在内层右值上）。没被移交位认领的，在语句出口按 FC-6 记析构点。裸 `own r`、`(own h).fd`、`val _ = own r`、无 `own` 子绑定的解构、`if (own p) is …`、`match own p` 都落在同一条规则上。
2. **`B2`：所有泛型调用形态走同一条 `recordGenericCall`。**
   - 用户算符：decl_check 的 `opCallOf` 只有探查，没有写 `inst.call`（算符按运行期分派，`inst.call` 有多个后端读者）。新增 `Inst.opCall`，只由效果推导读，避免影响发射。`==` / `+` / 一元 `-` / `[]` / `[]=` / `op=` 都按它登记泛型调用边。
   - 值位 `mod.fn`：与裸名作值同构，登记 `genericCalls`（实例化未知，按 FC-5 保守展开）。
   - `mod.Type.f`：`modTypeAssoc` 按声明身份键（声明模块 + 类型名）查方法表，本模块没有时沿 `pub import` 重导出边找声明模块（与 `memberOf` 同口径）。首版拿裸类型名查，从未命中，一直落到按方法名兜底；包门面 `mid.Holder.eat(123)` 会把同包 `Other.eat` 也算进来，由 `E0204-P33` 见证。
   - 兜底分支（接收者类型解不出时按同名方法全集）同样带 `x.inst?.call`。
3. **`B3`：trait 默认体的 `Self` 是参数。** 默认方法节点（`implDecl === null && ownerType !== null`）体内 `Self` / `Self.Assoc` 的析构记为 `dropCalls`，不在 trait 声明包里展开成全部 impl 的钩子。
   - 调用点按接收者实例化：`instTyMapping` 从 `inst.recvTy` 取 `Self`；约束方法调用经 `linkTraitDefault` 补带 `Self` 映射的边。
   - impl 未覆写、继承默认方法时，在该 impl 上按 `Self = forType` 实例化。超出 trait 声明包授予的部分报 `E0506`，位置是 impl 声明。
4. **`B4`：析构边记住类型的提供路径。** `DropCx.via` 记从被析构类型展开到钩子时经过的声明包，钩子与析构边都带这个集合。Gate 1b 对其中每个不是持有方本包的包，取持有方到它的直接依赖边核对。不是直接依赖的跳过，交给中间包自己的门禁。`std` 回退抽成 `dropEdgeGrant`，由单测 D133-9 见证；std 目前没有带钩子的类型，所以没有端到端语料。门面重导出仍按 `D344` 另行处理。
5. **`B5`：撤回变异见证。**
   - `W1`：D96 不变式（`decl_check/synth.ts` `rewriteOptChain`）在定型时已把 `T ! E` 上的 `?.` 改写成 `FieldExpr(PropagateExpr(x))`，`ownership_checker` 里 `optional && TypeResult` 两处分支不可达，所以撤回无观察效果。这两处已删去，失败边由 unwrap 分支记，由 `E0204-N61` 见证。
   - `W2`～`W5` 各补见证语料或单测（`N62`、`P31`、D133-9、`N63`）。
