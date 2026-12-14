# `T-20261112-dropeff-inference` 第 0 步结构设计卡核对报告

- **核对：** `agy-acceptance`，2026-12-02
- **对象：** 分支 `DropEff` 提交 `9204fc26`（`claude-code`），基准 `develop` @ `cfec213f`
  - 结构设计卡：[`docs/plan/archive/dropeff_inference_design.md`](../plan/archive/dropeff_inference_design.md)（v1）
  - 任务日志：[`docs/log/tasks/T-20261112-dropeff-inference.md`](../log/tasks/T-20261112-dropeff-inference.md)
  - 基线探针：[`docs/design/archive/v0.2-acceptance-probes/2026-12-02_dropeff_baseline_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-02_dropeff_baseline_probes/README.md)
- **结论：** **待用户裁定（`NEED_HUMAN`：设计卡含 2 项待用户裁定项 Q1 / Q2）**。架构主方向通过（无平行 σ 实现）；**用户拍板 Q1 / Q2 后，实施方按 §2 补齐 `R1`～`R6` 升版设计卡 v2 即可直接进入编码（G2 → G3 → G4），无需再折返停单复审第 0 步**；实现完成后的正式独立验收（G5）将逐项核验 `R1`～`R6` 与 `FC-1`～`FC-14`。

---

## 1. 导出副本复验与核对属实的部分

在 `git archive 9204fc26` 干净导出副本上复测并对照源码逐项核验：

| 核查项 | 结果 |
| :--- | :--- |
| 基线代码零改动 | `cfec213f..9204fc26` 仅含设计卡、任务日志、9 个基线探针与台账 `D133` 状态行追加（遵循只追加规则），`compiler/` / `library/` 零改动 |
| 基线探针实测（§1.3） | 导出副本实跑 `p01_scope`～`p08_member` 共 8 个负例全部 `check：零诊断通过`（均漏报 `E0204`），反例 `n01_moved` 零诊断通过，与设计卡 §1.3 100% 一致 |
| 三段式职责切分（§2.1） | **成立（符合真结构方案判据）**：`ownership_checker.ts` 唯一计算流敏感 σ 并产出 `DropFact`；`effect_inferencer.ts` 唯一按 `declKey` 构建类型析构摘要并递归分解 `DropEff(TypeExpr)`；传播与门禁复用推导器既有调用图最小不动点与 Gate 1 / Gate 2 / `E0506`，未在推导器另建第二套流敏感状态机 |
| 现状断言 `A1`～`A13`、`A15`、`A16` | 行号与行为均核对属实（`A14` 与 `A17` 存在关键边界偏差，见 §2 `R1`、`R3`） |
| 触点扫描（§4.2） | `Binding` 字面量 6 处（`:874, :926, :1456, :1533, :4286, :4603`）、`BcParam` 3 处（`build.ts:918, :1333, :1384`）、`BcFn` 唯一构造点（`build.ts:1403`）、`inferEffects` / `inferSingle` 全部源码与单测调用点（另加 `tests/sema/handle_effect_tests.ts:20` 经 `inferSingle` 间接调用）均已覆盖 |

---

## 2. 编码前必须修正的 6 项工程问题（`R1`～`R6`）

直接按 v1 落码会触发 `FC-2` / `FC-3` 内部断言或 `E34` 门禁全红，并在多条规范路径上漏报或误报 `E0204`。实施方在收到用户裁定后，须将以下 6 项并入设计卡 v2 并落实到编码与验收语料：

### `R1`（必炸 `FC-2` 内部断言 + `E34` 串扰）：`pkg.entry` 双重解析导致 `Block` 引用断裂，且补齐遍漏纯蓝图 `TraitDecl` 默认体（修正 A14 / §2.5 / 请确认项 #4、#5）

1. **双重解析断裂**：`check_file.ts:190, 201` 传给 `checkModule(segAst, segBps, ..., pkg)` 的 AST 与 `:218` `loadPackage`（`package.ts:572` `parseRawModuleFile` 重新读盘词法/语法解析）产出的 `pkg.entry.file` / `implFile` / `bpFile` 是**两套独立解析的对象树**。`sema/check.ts:172, 201` 在入参 `coreBps` / `core` 上跑 `checkOwnership` 得到的 `srcBody` `Block`，与 `inferEffects(pkg)` 遍历 `pkg.modules` 时 `coreOf(pkg.entry.file)` 内的 `FnNode.decl.body` **恒不相等（`!==`）**；且检查 `.jni` 段（`jenny_decl` / `jenny_test`）时 `core` 根本不含 `.jn` 函数体。若只把 `:172, :201` 的结果并入而不在 `pkg.entry` 的 `bpFile` / `implFile` 上跑，`pkg.entry` 全部函数都会在 `dropFacts` 查空并当场撞死 `FC-2` 内部断言。
2. **纯蓝图默认体漏入补齐遍**：§2.5 写“对有 `.jn` 实现的模块跑补齐遍”，漏掉了无 `.jn`（或环内/未导入）模块的 `m.bpFile` 中带默认方法体的 `TraitDecl`（`hasTraitDefaultBody`），其 `FnNode.decl.body !== null`，同样会撞死 `FC-2`。
3. **`std` 全包模块装载与 `E34` 隔离**：任何直接或间接 `import std.*` 的单元，`loadPackage` 都会经 `treeIndex` 把整个 `library/std/` 全部子模块装进 `pkg.modules`（基线 `p01_scope` 实测 `pkg.modules` 为 11 个，含全部 8 个 `std.*` 实现模块），故请确认项 #4“正常导入闭包不增加工作量”不成立。此外，同包未导入模块若含 `E0109` 门禁特性或语义错误（`parseDiags` 仍为空），补齐遍产生的 `skip()` 若写入全局 `skip_audit` 会污染被检单元导致 `E34 skip_gate` 误红。
4. **修法要求**：
   - 收齐/补齐统一面向 `pkg.modules` 全集（**含 `pkg.entry`**）：对每个 `parseDiags` 为空的模块 `m`，凡 `coreOf(m.bpFile)`（满足 `hasTraitDefaultBody`）或 `coreOf(m.implFile)`（及无配对单文件的 `coreOf(m.file)`）尚未在 `depMods` 遍产出 `dropFacts`，统一复用同一助手补跑（`coreOf` WeakMap 保证与 `coreOf(m.file)` 100% 共享 `Block` 对象引用，`typedCore` 保证每份 `CoreModuleFile` 至多定型一次）；
   - 对不在 `[pkg.entry, ...depMods]` 导入闭包内的补齐模块，用 `skipMark()` / `skipRollback()` 隔离其定型与所有权检查期间的 `skip()`；若补齐模块自身命中门禁或语义错误，在 `dropFacts` 记模块级状态供 `FC-2` / `FC-3` 归入 `"gated"` / `"reported"`，不抛断言也不记 `"capability"`；
   - G4 实测对比全量 `regress` 与 `E16` 墙钟耗时。

### `R2`（L0 漏报 + 落点/文案偏差）：`std` 类型析构钩子穿透 Gate 1a/1b，且 Gate 2 间接钩子文案退化（§2.6）

1. **Gate 1 漏检 `std` 析构钩子**：`package.ts:1047-1058` 将 `[dependencies] std = { allow_effects = [...] }` 存入 `pkg.stdGrantsByPkg`，**不写入 `pkg.depEdgeGrants`**。当持有方析构 `std` 类型（如 Phase 1 `std.fs.File`）时，`addFullEdge` 写入 `crossCallSites`，但 `effect_inferencer.ts:1328` `edgeMap.get(target.package)` 返回 `undefined` 直接跳过，`:1310` Gate 1a 又只查 `stdSites`——导致 `[package] allow_effects = ["FileSystem"]` + `[dependencies] std = { allow_effects = [] }` 被 `std` 类型的 `DropEff` 100% 穿透漏报。
2. **Gate 2 落点与文案**：§2.6 写“诊断落在析构点”且“按调用边目标是否钩子区分文案”，但 Gate 2（`:1292-1294`）实际查 `origin = fns.find(...) ?? nodes.find((x) => x.sites.has(tag))`。跨包析构过了 Gate 1b 撞 Gate 2 时（如 `p01_scope`），若钩子 `Res.drop` 内部调私有辅助函数 `helper()` 再调 `io.println`，`origin` 是 `helper` 而非钩子 `Res.drop`，文案退化且 `span` 落到依赖包内部。
3. **修法要求**：
   - Gate 1b 中当 `target.module.pkgId === "std"` 时，边配额回退读取 `pkg.stdGrantsByPkg?.get(n.package) ?? (n.package === pkg.rootDir ? pkg.depGrants.get("std") : undefined)`，补 1 条 `[dependencies] std` 配额拦截析构的正反例；
   - 为析构调用边记录 `{ hook, span }` 元数据：当本包经析构边（含钩子传递调用链）引入越界能力触发 Gate 2 时，明确落点口径（优先取本包析构点 `span` 或在设计卡写准与现有跨包调用一致的落点，不得前后矛盾），并按触发该能力的钩子边稳定输出“经析构点（钩子 `Res.drop`）引入”。

### `R3`（必现误报 + 漏报）：`dropCalls` 实例化须用 `TypeExpr` 映射（不沿用 `InferredType`），并补齐别名展开、`SlotPut<T>` 等内建结构类型与关联类型投影 `T.Item`（修正 A17 / §2.6 / §2.7 / 请确认项 #2）

1. **`InferredType` 不可用于 `dropCalls`**：`effect_inferencer.ts:450-463` `typeExprToInferred` 剥掉全部 `TypeRef`（把规范明文 `DropEff = ∅` 的弱柄 `handle Res`、`gc Res`、`gc(weak) Res`、`shared Res`、`borrow Res`、`arena Res` 全当成 `Res`），混同借用切片视图 `[]Res`（`DropEff = ∅`）与定长数组 `[N]Res`，且**对 `TypeTuple` `(i64, i64)`、`TypeResult`、`TypeFn` 直接返回 `null`**——一旦返回 `null` 即触发 `FC-5` 全闭包保守展开，只要依赖中存在任一 `IO` 钩子，调用 `hold((1, 2))` 传纯整数元组就会**当场误报 `E0204`**。
2. **类型别名未完整展开**：`collectNodes` 的 `typeAliases`（`:227-245`）仅记无参单 `TypeName` 别名，遗漏泛型别名 `type BoxAlias<T> = Box1<T>` 及目标为 `Res?` / `heap Res` / `(i64, Res)` / `[2]Res` 的别名，直入 `dropEffOf` 会误触 `FC-4` `"capability"`。
3. **内建 `Structural` 类型不止 `DROPS_CONTAINER_HOSTS`**：`SlotPut<T>`（内建枚举 `Placed(isize) | Full(T)`，`next/10` 表 1 `Structural(T)`）与 `Range<T>` / `RangeInclusive<T>` 因无 `mut self` 方法而不在 `DROPS_CONTAINER_HOSTS` 中；丢弃或块尾析构 `SlotPut<Res>` 实打实执行 `Res.drop`。
4. **关联类型投影 `C.Item`**：泛型函数内局部绑定类型为 `C.Item` 时既不在 `TypeDropSummary` 也不是裸 `typeParams`，直入 `FC-4` 会炸 `"capability"`。
5. **修法要求**：
   - `genericCalls` 同步携带类型形参到 **`TypeExpr`** 的映射（优先读 `decl_check` 已写入的 `CallExpr.inst?.call` / 实参 `.ty`，无 `inst` 时按 `TypeExpr` 合一），`dropCalls` 实例化直接把 `TypeExpr` 交给唯一定义处 `dropEffOf(TypeExpr)`，确保 `handle Res`、`gc Res`、`[]Res`、`(1, 2)`、`(1, mk())` 全部精确符合 `core/04 §5.4`；
   - `dropEffOf` 入口复用 `rawAliasByKey` + `sema/type_subst.ts` 展开类型别名（含泛型别名实参代换与环保护）；
   - 内建类型下钻覆盖 `BUILTIN_AST_MODULES` / `next/10` 全部 `Structural` 内建类型（补齐 `SlotPut<T>`、`Range<T>`、`RangeInclusive<T>`，语料补 `SlotPut<Res>`）；
   - 关联类型投影 `T.Assoc`（首段属 `typeParams`）：约束含 `TrivialCopy` 则 `∅`，否则随外层 `T` 实例化代入具体 `impl` 的 `AssocTypeBinding`（映射未知时按关联类型约束保守展开），不入 `"capability"`。

### `R4`（检查器侧 4 处漏记/误记与 `FC-3` 炸弹）：无 `own` 整变量 `return r`、穿透/位置调用覆写、`?.` 错误传播失败边、`CatchExpr` / `ForStmt` 绑定 `srcTy`（§2.2 / §2.3 / §2.5）

1. **`return r`（不写 `own`）漏置 `mayLive = false` 必现误报**：`fn give() -> Res { val r: Res = mk(); return r }` 合法（基线零诊断），在 `ownership_checker.ts:2014-2028` 直接写 `b.state = "moved"`（不经 `ownPlace`），紧接着 `:1341` 调 `dropAll()`。§2.2 漏了该写点（且把只读检查 `noteMoved` 误列为状态修改点），`r.mayLive` 仍为真会导致 `return r` 误报 `E0204`。须封装唯一状态转移助手 `markMoved(b)` 同时置 `state = "moved"` 与 `mayLive = false`（仅 `noteBackEdges:1285` 循环回边显式保留 `mayLive`）。
2. **覆写（计入点 3）漏 3 类左值**：① `checkAssign:1572-1592` 的 `st.placeCall !== undefined`（如 `w.get_mut()?.r = own next`，`w: handle Holder` 弱柄）在 `:1591` 提前 `return` 未走到 `:1719`；② 写穿透壳 `*g = own next` / `g.r = own next`（`g: borrow(mut) Res` / `borrow(mut) Holder` 或 `gc Holder`）：`w` 与 `g` 自身的 `DropEff` 均为 `∅`，唯一析构旧值 `Res` 的点就是该覆写！③ 元组分量 `t.p0 = own next` 与 `Vec<T>` / `[N]T` 内建下标覆写。左值类型选择须支持 `placeCall.recv` + `afterPath`、剥穿 `heap`/`gc`/`borrow`/`arena` 透明壳与 `deref`、`TypeTuple` 分量及内建序列元素，且仅对 `op === "="` 计旧值覆写。
3. **`?.` 错误传播漏失败边（计入点 1）**：`core/04 §4`（台账 `D96`）规定当左侧为 `T ! E`（或 `T? ! E`）时，`x?.f` / `x?.m(...)` 先执行 `expr?` 错误传播（出错提前返回当前函数并 LIFO 析构局部绑定），但 `borrow_cfg/build.ts:701` 将 `OptChainExpr` 降为 `{ kind: "field", optional: true }` 而非 `unwrap`。须对 `optional === true` 且 `target.src?.ty?.kind === "TypeResult"` 同步按 `?` 失败边记录（左侧仅 `T?` 时只在表达式内短路为 `null`，不离开函数，不得误记）。
4. **`CatchExpr` 与 `ForStmt` 绑定缺类型触发 `FC-3` 门禁全红**：`build.ts:883` `CatchExpr` 的 `err` 绑定（`AnyError`/节点错误为 `UniqueMove ∧ owned`）与 `:1145, :1163, :1189` `ForStmt` 元素绑定均无 `srcStmt` 且 `init` 为无 `.src` 的 `opaque`；遇自定义 `iter fn`（`:1133`）时 `host` 被改写为接收者而非序列，按 `elem` 选不出元素类型，会成片触发 `FC-3` `"capability"` 炸红 `E34`。须在 `bind` 语句直接携带 `srcTy`（`CatchExpr` 传 `e.binderTy ?? null`，`ForStmt` 传 `s.itemType ?? s.itemTy` / `s.secondType ?? s.secondTy`；`ErrorDecl` 与 `AnyError` 在 `dropEffOf` 返回 `∅`）。

### `R5`（构造点第 6 行与语句级临时值认领陷阱）：`new gc` / `new shared` 降级形态与四处透传认领（§2.3 第 6 行 / §2.4）

1. **第 6 行不在 `alloc` 节点**：`borrow_cfg/build.ts:813, 843` 中 `alloc` 仅用于 `new heap` 记录构造；`new gc`、`new shared`、`new heap fn`、`new gc fn` 全部降级为 `{ kind: "seq" }`（挂 `e.src` 为 `NewExpr`）。第 6 行须按 `e.src?.kind === "NewExpr"`（区分闭包操作数的 `own` 捕获值类型与非闭包操作数的被包裹类型）及 `e.src?.coerce` 中的 `ToHeapDyn` / 目标为 `gc dyn` 的 `ToDyn`（对齐 `gc_cycle_graph.ts:822-909`）识别。同时 `checkClosureBody`（`ownership_checker.ts:4619`）将 `[...capBinds, ...paramBinds]` 压在同一帧中，闭包岛出口须跳过已在构造点计入的 `capBinds`、只计 `paramBinds`（`own` 形参）与体内局部帧。
2. **语句级临时值的 4 处必做透传认领（防假阳性误报）**：
   - `OwnExpr`（非 `drop`）：认领外层时同步认领 `peelOwn` 穿过的全部内层节点（防 `eat(own mk())` / `val r = own mk()` 内层 `mk()` 未认领）；
   - `unwrap`（`f()?`）与 `coalesce`（`x ?? ...`）：求值自身时认领 `e.inner` / `e.left`（成功路径与外层代表同一值，仅外层等待上层认领，防双计）；
   - `NewExpr`（降为 `seq`）：认领其操作数（防 `val p: heap Res = new heap mk(); return own p` 把内层 `mk()` 误判为未认领临时值报错）；
   - `CatchExpr`（降为 `branch`，`build.ts:897`）：其 `branch.cond` 存放的是**成功路径值 `e.inner`** 而非布尔条件！外层认领该 `branch` 时，除 `arms[0]` 臂尾外**必须同时认领 `branch.cond`**（防 `val r = fallible_mk() catch err { ... }; return own r` 误报 `E0204`）。

### `R6`（`for own` 消费迭代提前退出边）：明确剩余元素析构口径（§2.3 第 1 行）

`for own x in own v` 在 `build.ts:1209` 循环入口即把 `v` 置为 `Moved`（`mayLive = false`）；若循环体内每轮把 `x` 移走（`eat(own x)`）但存在 `break` / `return` / `raise` / `?` 提前退出边，容器 `v` 中尚未遍历的剩余元素在运行期离开 `for` 时仍会被析构。设计卡 v2 须写明该边界处理（检测循环提前退出边时记 `v` 元素 `DropEff`，或统一对 `for own` 源容器保守记元素 `DropEff`）并补 1 组用例。

---

## 3. 对「待用户裁定项」与「请验收线确认项」的评审意见

### 3.1 待用户裁定项（请用户拍板 Q1 / Q2）

| # | 事项 | 验收线核实与建议 |
| :-: | :--- | :--- |
| **Q1** | **栈闭包 `own` 捕获值的 `DropEff` 计入点**（`core/04 §5.4` 第 6 行只写了 `heap fn` / `gc fn`，而表将擦除可调用类型 `fn(...)` 列为 `DropEff = ∅`，导致 `val cb = fn[own r]() => 1` 在外层绑定已 `Moved`、闭包未消费或未调用时两边落空漏报） | **核实属实（确系规范 §5.4 小缺口），建议选 A**：所有闭包字面量（栈闭包 `fn`、`new heap fn`、`new gc fn`）统一在**闭包构造点**并入各 `own` 捕获值的 `DropEff`（闭包岛出口跳过 `capBinds` 不重复计），并在本单同批将 `core/04 §5.4` 第 6 行补入栈闭包（与 §5.1 高阶闭包责任归属同口径）。<br>备选 B：本单仅按字面实现 `heap fn` / `gc fn`，栈闭包 `own` 捕获登记台账另走微提案补齐。 |
| **Q2** | **`todo.md:59` 附带的“结构体字面量尾逗号 `Point { x: 1, y: 2, }` 的 `E0105` 误导报错提示优化”是否随本单执行** | **核实属实**：`next/00` EBNF `InitList = FieldInit , { "," , FieldInit }` 不允许构造字面量尾逗号，落点在 `frontend/rd_parser.ts:1560`，与本单 `verify/` 触点完全独立，不满足实施 SOP §4.3 同触点门槛且不在交接单原文内。<br>**建议选 A**：拆出独立小单（或并入 Phase 1.1 清障小单），不混入本单。<br>备选 B：用户明确授权扩单，在本单 `rd_parser.ts:1561` 识别 `","` 后紧跟 `"}"` 给出针对性 `E0105` 尾逗号提示并补语料。 |

### 3.2 请验收线确认项逐条答复

1. **#1（`Binding` 新增 `mayLive: boolean` 分量而非改三值 `state`）**：**同意**。保持现有 21 处 `state` 判定不动回归面最小；须按 `R4-1` 经唯一助手同步置假，并在 `loopRollbackPoint` 同步回滚本函数 `dropFacts` 长度水位（2 行代码即可消除重跑冗余）。
2. **#2（实例化映射沿用剥离引用构造器的 `InferredType`）**：**不同意，按 `R3-1` 改用 `TypeExpr` 映射**（避免 `hold((1, 2))` 因 `TypeTuple → null` 触发 `FC-5` 误报，以及 `handle Res` / `gc Res` / `[]Res` 违背规范表误报）。
3. **#3（`T ! E` 的 `E` 侧与错误类型 `DropEff` 记为空）**：**同意**（依据 `core/04 §2.3`）；须配合 `R4-4` 为 `CatchExpr` 的 `err` 绑定补 `srcTy` 防误触 `FC-3`。
4. **#4（补齐遍成本）**：**有条件同意，须按 `R1` 补齐 `pkg.entry` 与 `bpFile` 默认体、用 `skipMark`/`skipRollback` 隔离非导入模块 `skip()`，并在 G4 报全量 `regress` 与 `E16` 耗时对比**。
5. **#5（以 Core 体 `Block` 对象身份做键）**：**在落实 `R1`（统一取自同一次 `loadPackage` 的 `m.implFile` / `m.bpFile`）的前提下同意**。

---

## 需留意事项（告知）

1. **【新发现基线既有 🔴 Major 内存健全性缺陷——请单独高优排期】**：第 0 步核查控制流壳臂尾移交路径时，在基线 `cfec213f` 实测发现 **`consumeInit` / `checkReturn` 遇 `branch`（`if` / `match` / `catch`）且臂尾为不带 `own` 的 `UniqueMove` 具名绑定时，`ownership_checker` 既不报 `E0211_IMPLICIT_MOVE_FORBIDDEN` 也不更新绑定为 `moved`，而 `jrt` 运行期实际移交该槽位，导致后续再次使用在运行期爆 `[READ_MOVED]` 内存违例**。最小复现（基线 `check` 零诊断通过，`jenny run` 报 `✗ bad：violation [READ_MOVED] 槽 r1 已移交`）：
   ```jenny
   struct Res { p: heap i64 }
   fn mk() -> Res { return Res { p: new heap 42 } }
   fn bad(c: bool) -> (Res, Res) {
     val r1: Res = mk()
     val r2: Res = mk()
     val y: Res = if c { r1 } else { r2 }
     return (own y, own r1)
   }
   ```
   该缺陷属 `ownership_checker` 控制流壳消费语义基线既有漏洞，与本单 `DropEff` 效果推导根因独立；按实施 SOP §4.3 第 3 条不混入本单，请实施方在编码提交同批按最新 `HEAD` 最大号（当前 `D334` 之后）顺延领号与设计卡 §8 所列 3 项一并追加进 `docs/ledger/compiler.md`，并呈报用户单独高优排期修复。

## 流程摩擦

- `todo.md:59` 在交接单 `T-20261112-dropeff-inference.md` 派发之后追加了“同单顺手优化结构体构造字面量字段尾逗号 `Point { x: 1, y: 2, }` 的 `E0105` 误导报错提示”，但未同步追加交接单勘误，导致交接单与 `todo.md` 范围表述不一致并触发待用户裁定项 Q2。
