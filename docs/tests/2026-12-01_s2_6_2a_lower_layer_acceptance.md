# S2.6-2a 共用降级层 `backend/lower/` 独立验收报告

- **任务：** `T-20261201-s2-6-2a-lower-layer`（批次 `B-20261201-s2-6-2a-lower-layer`）
- **验收方：** `claude-acceptance`（2026-12-01）
- **验收对象：** `451f8bc1`（实现提交 `f9150afb`），对照 merge-base `5a59e62f`，改动 16 个文件
- **依据：** [交接单](../handoff/T-20261201-s2-6-2a-lower-layer.md)、[设计卡 v3](../plan/archive/s2_6_lower_layer_design.md) §3.1～§3.3、§3.5 第 5 条、§4.5、§6、§7.2、[验收 SOP](../rules/acceptance_sop.md)
- **结论：** 待用户裁定（`NEED_HUMAN`，`SPEC_RULING`）。四文件骨架、`GcTypeDesc` 契约、11 个迁移函数、无名临时计划与 S2.5 守卫点位都核对通过；但发现 **trait 默认方法体整体没有被 `lower/` 降级**（没有影子帧计划、守卫报告漏点位、内部闭包也没有计划），而设计卡没有规定默认方法按 impl 逐份展开时计划该怎么挂键、`Self` 怎么表示，需要用户先定修法。另有 1 项局部实现偏差（F2）和 1 项测试缺口（F3），修法清楚，随返工一并做。

---

## 1. 主控实测事实（直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 44/44 通过（`E43` 22 文件 0 违规、自检 29/29；`E44` 24 通过 0 失败；`E16x` 2795 条 × 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `57 / 23 / 7 / 277 / 112 / 39 / 9`，与基线持平 |
| `impact_scan` | 可比文件 6777 个，预测外变化 0 处 |
| 新种子 `fuzz` | 种子 `874191000`，退出码 0，健全性缺陷 0 / 0，R5b 0 |
| `formal_check` | 未触发（复用 PREFLIGHT 判定） |

没有硬红线，也没有预测外影响。`lower/` 现在还没有消费方，所以 `impact_scan` 为 0、回归全绿都符合预期；下面的问题都是 `lower/` 产物本身的完整性问题，要到 `S2.6-3` 接入后才会影响运行期。

## 2. 审阅核对

| 核查点 | 方法 | 结论 |
| :--- | :--- | :--- |
| `GcTypeDesc` 14 种 `kind` 与字段名 | 设计卡 §3.3 B 代码块和 `gc_typeinfo.ts` 同名类型定义去注释、归一空白后 `diff` | 逐字一致 |
| 守卫报告 schema（`GcGuardSiteKind` 8 种、`GcGuardCapability` 5 种、`GcGuardAuditEntry` / `GcGuardAuditReport`） | 同上 | 一致（只有声明顺序不同） |
| `S2.6-2b` 运行时校验器对照 | `develop` 上还没有 `RuntimeGcTypeDesc`（2b 未合入） | 跳过，留到 2b 或 `S2.6-3` 合入时做 |
| 11 个迁移函数是否忠实 | `gen.ts` 旧方法和 `gc_guards.ts` 新函数各取一段，把 `this.X(` 归一成 `X(ctx,`、`InCtx` 后缀归一后逐行 `diff` | 判定分支逐条一致。差异只有：取上下文的方式（`this.methods` → `ctx.methods`；`declTypes.get(JS 单元名)` → `lookupLocalType(源名)`）；`default` 分支的 `Unsupported` 换成 `LowerUnsupportedError`（同样是失败关闭）；比对片段里夹着的 `emit*` 发射方法本来就不在迁移范围 |
| `isStaticPathInCtx` 和 `gen.ts` `staticPath` 是否一致 | 逐分支读代码 | 有小偏差，不影响 `gc` 路径（见 F4②） |
| 单一谓词（`FC-2`） | `grep` `lower/` 全部类型递归 | “是否含 `gc`”只调用 `mayContainStrongGcType`；`isDirectStrongGc` 只判叶子；`hasTransitiveUserDrop` 是“是否带用户 drop 钩子”的递归，不属于第二份 `gc` 判定（但有缺口，见 F2） |
| `gen.ts` 只加注释 | `git diff` 只看增删行 | 只有 11 行 `// TEMP(T18)`，没有改代码 |
| 台账只追加 | `git diff docs/ledger` | `compiler.md` 只追加 `T18` 一行 |
| 44 项口径同步 | `grep -rn "43 项\|E1–E43"` | 现行文件已全部改掉；剩下的命中都在历史记录里（`todo.md` 的 `S2.6-1` 收口记录） |

## 3. 独立探针

探针都放在 [`2026-12-01_s2_6_2a_lower_layer_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-01_s2_6_2a_lower_layer_acceptance_probes/)。夹具和 `gen.ts` 用同一个顺序：检查器接受，然后 `generateJs`（装好名字表），然后 `buildLowerGcInput` 和 `lowerModuleGc`。

### 3.1 守卫点位差分（lower 报告 vs `gen.ts` 实际发射）

拿 lower 守卫报告的 `site`，和 `gen.ts` 生成代码里每一处 `rt.gcEnterGuard` / `gcEnterMethodGuard` / `gcAssignWrite` / `gcIndexSet` / `gcAssignInPlace` / `gcCompoundAssign` 带的 `"file:line:col"` 逐站点比对。

| 输入 | 实测 |
| :--- | :--- |
| 规范语料 + 35 号 + seed_10 中含 `gc` 的单元 | 171 个，被接受 46 个；lower 抛错 0；gen 守卫 36 处，lower 条目 35 条；按 `file:line:col` 比对有 2 个单元不一致：`E0106-P19` 同一行列号不同（`bar(mut *g)`），`E0215-P2` 是 `for x in d.items`（`Vec<i64>`）被静态排除 |
| `E20` `exec_tests.ts` 全部编译源码（截获 519 段，含 `gc` 且被接受 20 段，覆盖 S2.5 KA/KB 全部语料） | gen 守卫 170 处，lower 条目 164 条（8 种 kind 都出现）；按 `file:line` 比对 17 段一致、3 段不一致 |

逐条看了不一致的地方，都不是漏报：

- **静态排除了运行期不会触发的守卫（6 处）**。`for x in g.nums`（`Vec<i64>`、`[3]i64`、`String`、`Vec<gc Node>`），以及 `match` 里的 `Copy(n)` 复制绑定：`gen.ts` 发射的是 `if (rt.isUniqueAt(elem)) gcEnterGuard(...)` 这种运行期判断，而元素不是 `UniqueMove` 时这个判断恒为假。lower 用 `uniqueMoveType` 的 `yes/deferred` 在静态期就把它们排除了；泛型 `T` 元素答案是 `deferred`，照样保留。这个口径是健全的。
- **列号口径不同（同一行）**。lower 的 `call_arg_*` 用实参整体的 span（含 `mut`），`match_pat_borrow` 用臂的位置，`nullable_narrow` 用条件的位置，跟 `gen.ts` 运行期报错用的 `site` 列号不一样。属于提醒，见 F4①。
- 首次运行时有 2 个依赖包单元（`E0106-P22`、`E0520-P2`）抛 `UNREGISTERED_TYPE`。原因是探针没有先装名字表，按 `gen.ts` 的顺序先装好之后就是 0 抛错。说明 `buildLowerGcInput` 依赖调用方先装好全局名字表（`installNameTable`），见 F4③。

### 3.2 计划层探针

| 探针 | 实测 | 判定 |
| :--- | :--- | :--- |
| 6 类无名临时：`use1(mk())`、`use2(mk(), mk())`、`mk().add(mk())`、`P { a: mk(), b: mk() }`、`[2]gc N {…}`、`(mk(), mk())`、`for n in mkv()`、`if mko() is some(z)` | 分别得到 `temp_arg`、`temp_recv` + `temp_ka_guard`、`temp_ctor_field`、`temp_host`（`Vec` 复合 / 直接槽），`astNode` 位置都对 | 符合设计卡 §3.2 B 第 3 条 |
| 泛型 `fn id<T>(own x: T) -> T` | `x` / `y` / `__ret_slot` 都登记为 `type_param` 复合根 | 符合 |
| 复合形参 `p: (gc N, i64)`、`mut q: (gc N, i64)`、`own r: gc? N` | `p`、`q` 是 `stack_param` 元组描述符；`r` 是 `direct_param`，不带借用标记 | 符合 |
| 返回 `(gc N, i64)` / `gc? N` | 前者得到复合 `returnTransitRoot`，后者得到直接 `returnTransitRoot` | 符合 |
| 嵌套块同名遮蔽 `a: gc N` | 两个独立的 `direct_local` 槽 | 符合 |
| `for n in xs: Vec<gc N>`、`while cur is some(c)` | `n`、`c` 进 `direct_local`，`xs` 是 `whitebox Vec` 复合根 | 符合 |
| **trait 默认方法体**（`p_trait_default_method.ts`） | `gen.ts` 在 `p.jn:7:5` 发射了 `gcAssignWrite`；lower 守卫报告**为空**；`fnPlans` 里只有 `S.get` 和 `main_like`，**没有** `bump_via`；方法体里的栈闭包也没有计划；`mayContainStrongGc(Self)` 在没有 impl 上下文时是 `deferred`，`lookupTypeIdx(Self)` 抛 `LowerUnsupportedError`（FC-3） | **缺陷 F1** |
| **drop 钩子经容器 / 泛型包装**（`p_drop_hook_transitive.ts`） | 直接 `Res`、`Res?`、`heap Res` 作用域退出都识别为 `user_drop_hook`；`Vec<Res>` 和 `W<Res>` 作用域退出**没有**识别 | **偏差 F2** |

## 4. 撤回变异（在 `/tmp` 临时副本里做，验收 worktree 未改）

实施方报的 6 刀 L1～L6 有日志输出行，口径可信，这里没有重做。下面是另外独立做的 20 刀，都只跑 `E44`：

| 刀 | 撤回内容 | `E44` |
| :-: | :--- | :--- |
| A1 | `mut` 形参标记恒为 `false`（交接单点名） | 红（矩阵 ②） |
| A2 | 不登记 `returnTransitRoot`（交接单点名） | 红（矩阵 ⑩⑪） |
| A3 | `call_arg_mut` 能力集合降为 `KA, KB_Read`（交接单点名：守卫能力集合） | 红（S2.5 对照） |
| A4 | `T?.take()` 能力集合降为 `KA, KB_Read` | 红 |
| **A5** | **`closure_capture` 的 `mut` 捕获能力集合降为 `KA, KB_Read`** | **存活** |
| A6 | 撤回 `temp_recv` | 红（矩阵 ⑱） |
| A7 | `closure_env` 宿主类别改成 `stack_local` | 红（矩阵 ⑬⑭） |
| A8 | `enum` 描述符列出不含 `gc` 的变体 | 红 |
| A9 | 去掉 `commitDesc` 里的去重 | 存活（等价变异：`registerTypeDesc` 在前面已经按 key 去重，见 A9b） |
| A9b | 两处去重都去掉 | 红 |
| A10 | 撤回 `nullable_narrow` 站点 | 红 |
| A11 | `result` 描述符换成 `nullable` | 红 |
| A12 | 撤回 `temp_ka_guard` | 红（矩阵 ④） |
| A13 | `type_param` 下标加 1 | 红 |
| A14 | `HashMap` 丢掉值描述 | 红 |
| **A15** | **`for_unique_iter` 能力集合降为 `KA`** | **存活** |
| A16 | 撤回覆写死槽点 | 红（矩阵 ⑲） |
| A17 | 撤回 `own` 实参移交死槽点 | 红（矩阵 ⑲） |
| **A18** | **`nullable_narrow` 能力集合降为 `KA`** | **存活** |
| **A19** | **`match_pat_borrow` 能力集合降为 `KA`** | **存活** |
| **A20** | **`closure_capture` 只读捕获能力集合降为 `KA`** | **存活** |

共 20 刀（另有 A9 为等价变异），交接单点名的 3 刀（A1、A2、A3）都变红。不过 8 种守卫里有 4 种（`nullable_narrow`、`match_pat_borrow`、`closure_capture`、`for_unique_iter`）的能力集合没有精确断言，改动全部存活。测试里只断言了“含 `KA`”。这 4 种的实现跟 `gen.ts` 的 `gcEnterGuard` 模式是对得上的（`Read` → `KA, KB_Read`，`mut` 捕获 → `KA, KB_Reserve, KB_Write`），缺的是测试锁（F3）。

## 5. 发现清单

| 编号 | 级别 | 内容 | 是否本单引入 | 修法性质建议 |
| :-: | :--- | :--- | :--- | :--- |
| **F1** | 阻塞（要裁定） | **trait 默认方法体没有被降级**。`lowerModuleRoots` 和 `analyzeGcGuards` 的顶层遍历只处理 `FnDecl` / `ImplDecl` / `BlueprintTestBlock` / `BlueprintAssert`，没有 `TraitDecl` 里带方法体的 `FnDecl`。`gen.ts` `emitImpl` 会对每个没有覆写默认方法的 impl 逐份发射默认方法体（`emitMethodAndOp(owner, m, true)`，`implSelf` 是该 impl 的具体类型）。结果是：① 违反交接单 §2.1 第 3 条和 `FC-7`“为全部 `FnDecl` 生成 `FnShadowPlan`”；② `guardAuditReport` 漏掉默认方法体里的守卫点位（实测漏了 `gcAssignWrite@p.jn:7:5`），不满足 `next/03 §8.6` 第 10 条“列出全部隐式守卫点位”；③ 方法体里的闭包没有计划。现在没有消费方，运行期不受影响；但 `S2.6-3` 一旦让 `gen.ts` 改读 `guardSites` 并删掉旧副本，默认方法体里的 KA/KB 守卫就会**悄悄消失**（守卫点位缺失没有“缺即断言”的兜底），属于潜在的健全性风险。**为什么不能直接退回**：直接按 trait 的 `FnDecl` 生成一份计划，`self` 和 `Self` 类型的局部在没有 impl 上下文时是 `deferred`，会触发 FC-3 抛错；设计卡 §3.1 `fnPlans` 和 `GcGuardSiteInfo.ownerFn` 都以 AST 节点为键，表达不了 `gen.ts`“每个 impl 一份”的实例化，而设计卡全文没有提到默认方法 | 是（新模块漏了一类单元） | 结构性：需要先定表示法（见 §8） |
| **F2** | 局部 | `gc_roots.ts` `hasTransitiveUserDrop` 遇到 `TypeName` 时只查用户 `struct` / `enum` 的声明字段，**不跟进类型实参**（白盒容器 `Vec<Res>` 等、泛型 `W<Res>` 的实参替换），导致这类局部作用域退出、覆写、`own` 形参析构点没有识别为 `user_drop_hook` 安全点。这偏离了设计卡 §3.2 B 第 3 条“含非 `gc` 用户 drop 钩子的隐式 / 显式析构 → 安全点”和交接单 §2.1 第 3 条“`safepoints` 全部按规则产出”。对照：`verify/ownership_checker.ts` 的 `containsUserDrop` 会跟进类型实参。现在 `safepoints` 只供审计和验证使用，不影响槽位决策 | 是 | 局部修复（跟进类型实参，或改用已有的单一判定），并补矩阵 ⑳ 的容器 / 泛型格 |
| **F3** | 测试缺口 | 8 种守卫里有 4 种的能力集合没有逐项断言（A5、A15、A18～A20 存活），不满足交接单 §2.3 第 5 条“能力集合逐项断言” | 是 | 只补测试 |
| F4 | 提醒 | ① 守卫报告 `site` 的列号口径跟 `gen.ts` 运行期 `site` 不一致（call_arg / match / narrow）；② `buildLowerGcInput` 从不填 `implConstKeys`（字段等于摆设），并且把 impl 关联常量按 `${owner}.${name}` 放进了 `constKeys`，而 `gen.ts` 的 `consts` 不含 impl 常量，`isStaticPathInCtx` 因此有小偏差，不过只发生在非 `gc` 的类型名路径上；③ `buildLowerGcInput` 依赖调用方先装好全局名字表（`installNameTable`），否则依赖包类型会被判成未注册而抛错，这个前置条件没有写进注释 | 是 | 不阻塞；建议返工时顺手做，或交给 `S2.6-3` |

## 6. 修法性质判定

| 修复项 | 实施方自报 | 验收判定 | 依据 |
| :--- | :--- | :--- | :--- |
| `backend/lower/` 四文件 + `E44` | 根本 | 方向是根本解决（新的单一真值源），但**完整性不达标**（F1、F2） | 见 §5 |
| `T18`（`gen.ts` 旧副本和 `gc_guards.ts` 并存） | 临时措施 | 临时措施，登记合规（台账只追加、11 处注释、退役条件清楚） | `git diff` 已核 |
| `patch_census` | 全项 +0 | 数字属实，但**普查范围不含 `backend/lower/`**，+0 说明不了新代码的情况。验收线补测了四个文件：S 12、F 5、T 1、W 14、R/K/G 0。S、W 主要来自遍历器里对 `Expr` / `Stmt` 种类的 `switch`，新遍历器本来就会有，不算补丁形态 | §7 第 2 条 |

## 7. 需留意事项（告知）

1. **F1（待裁定）**：trait 默认方法体没有被 `lower/` 降级（没有计划、守卫报告漏点位、闭包没有计划）。`S2.6-3` 接入前必须解决，否则改读 `guardSites` 后默认方法体里的守卫会悄悄丢失。
2. **门禁覆盖面**：`docs/tests/patch_census.py` 的 `FILES` 清单不含 `backend/lower/**`。今后在 lower 层打的补丁不会出现在普查里，建议 `S2.6-3` 或流程线把这四个文件加进清单。
3. **守卫报告口径**：lower 对非 `UniqueMove` 元素的 `for` 遍历、复制型模式绑定做了静态排除（`gen.ts` 是运行期 `isUniqueAt` 判断），这是健全的收窄。`S2.6-3` 改读 `guardSites` 后，这些运行期判断会变成不发射，属于预期内的行为变化，需要列进 `impact_scan` 预测。
4. **`site` 列号口径和名字表前置条件**（F4①③）：`S2.6-3` 要统一运行期报错和审计报告的 `site`，并且在 `gen.ts` 里装好名字表之后再调用 `buildLowerGcInput`。
5. 本单没有新登记台账（F1～F3 都是本单范围内的问题，留在返工或裁定里处理）。

## 8. 待用户裁定（F1 的表示法）

- **A（推荐，退回实施线）**：在 `LoweredGcProgram` 上**追加**只读字段（例如 `defaultMethodPlans: ImplDecl → (trait 默认 FnDecl → FnShadowPlan)`），对齐 `gen.ts`“每个 impl 一份、`Self` 取该 impl 的具体类型”。守卫点位同步加上 impl 维度（`GcGuardSiteInfo` 增加可选 `ownerImpl`，报告条目的 `fnName` 写成 `Owner.method`）。这样不删改设计卡 §3.1 已列的字段，也满足交接单“可以加只读字段”。同轮修 F2、补 F3，并给 `E44` 增加默认方法格（计划、守卫、闭包三项）。
- **B（退回实施线）**：每个默认方法只生成一份多态计划，把 `Self` 当作 `type_param`（`paramName: "Self"`）。这需要 `S2.6-3` 给默认方法体补上 `Self` 运行期字典（`gen.ts` 现在是逐 impl 发射、没有这个字典），对 `S2.6-3` 的改动更大。
- **C（本单按现状收尾）**：F1～F3 登记台账，留给 `S2.6-3`。这等于缩小已确认的范围，需要用户同意；风险是 `S2.6-3` 要同时承担接入和补齐。
- **D（暂停）**：先由设计线给设计卡补一条默认方法的勘误，再返工。

## 9. 流程摩擦

1. 交接单 §5 第 6 条要求“`patch_census` 中 `T` 的增量和临时措施对应”，但 `patch_census.py` 的 `T` 列统计的是“以 AST 节点为键的旁注表”，跟台账临时措施 `T` 编号没有关系，而且普查清单不含 `backend/lower/`。这条完成标准实际上无法照字面核对。验收线改为分别核对：台账 `T18` 一行加 11 处注释，另行补测 lower 四个文件的普查指标。
2. 主控事实块里的 `fuzz`、`regress` 都无法覆盖还没有消费方的 `lower/` 产物。验收线只能自己写差分探针（lower 报告 vs `gen.ts` 发射）。为了取得 `E20` 的源码，在临时副本里给 `run.ts` `parseSource` 临时加了记录钩子，跑完已还原，没有进入提交。
