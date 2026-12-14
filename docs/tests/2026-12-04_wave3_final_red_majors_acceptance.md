# 验收报告：T-20261204-wave3-final-red-majors（Wave 3 出口前最后 5 条 🔴 Major 清零 + 近邻 D377/D378 + 连带 D379）

- **验收方**：`claude-acceptance`（独立验收，编排模式）
- **日期**：2026-12-04
- **验收对象**：工作分支 `orch/T-20261204-wave3-final-red-majors`，待验提交 `0af65e9d`（实现提交 `d73ba929`；相对 merge-base `43f6fb8f` 改动 29 个文件）
- **交接单**：[`docs/handoff/T-20261204-wave3-final-red-majors.md`](../handoff/T-20261204-wave3-final-red-majors.md)；任务日志：[`docs/log/tasks/T-20261204-wave3-final-red-majors.md`](../log/tasks/T-20261204-wave3-final-red-majors.md)
- **用户裁定**：Q1 选 A2——最外层结果为 `UniqueMove` 的 `T?` 可选链一律报 `E0211`；多跳链终点不是 `UniqueMove`（如 `w?.r?.n`）时允许无拷贝下钻（[决策单](../orchestrator/batches/B-20261204-wave3-final-red-majors/decisions/T-20261204-wave3-final-red-majors_Q1.md)）
- **结论**：**已验收**（`PASS_WITH_NOTES`）。8 条台账 `D372`～`D379` 全部是根本修法，五维留出探针和 11 刀撤回变异独立复核都通过；验收中另发现 1 条基线既有的静态误拒，已登记 [`D380`](../ledger/compiler.md#d380)（🟡 Minor，不阻塞本单）。全仓 `compiler.md` 开放 🔴 Major 归零。

## 一句话摘要

本单修了 8 个问题：`gc?` 可空引用在普通位置上 `.take()` 跑不起来（D372），`while ... is` 条件里的临时值提前释放（D373），`?.` 可选链浅复制独占值和临时宿主泄漏（D374），`own` 捕获带初值时重复释放（D375），`val (c, d) = own tmp` 借用了马上要销毁的临时值（D376），被拒程序进运行时留下 GC 残根（D377），两处报错文案推荐了不存在的裸块写法（D378），以及共享值字段 `own` 后再读报“已移出”（D379）。验收线自己写的 39 个运行正例在本单全部通过，在基线上有 25 个失败；负例在本单全部按预期报错，基线大多漏报。

## 1. 主控实测事实（直接采用，不重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 46/46 通过（42 项复用 PREFLIGHT `b59d9e26` 实测，`E16x` 本次实跑通过）；`E16` 3093/3093，`E18` 144，`E20` 198，`E23`/`E24` 健全性缺陷 0 / 审计缺陷 0 |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=78 F=28(+1) T=9 R=264 W=128 K=45 G=11` |
| `impact_scan` | 可比 8050 个文件，预测清单外变化 0 处 |
| 新种子 fuzz | 种子 `643230003`，退出码 0，健全性缺陷 0（内存）/ 0（类型），GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未触发（改动不涉及 `formal/` 触发路径） |

**实施方自报数字核对**：任务日志 G4 写的 `regress` 46/46、`E16` 3093/3093、`E18` 144、`E20` 198、`--catalog` 314/314、`impact_scan` 8050 可比 / 预测外 0、`patch_census` `F +1` 与上表一致；三档种子 `643230000`～`643230002` 已登记在批次 [`fuzz_seeds.json`](../orchestrator/batches/B-20261204-wave3-final-red-majors/fuzz_seeds.json)。`patch_census` 的 `F +1` 是 `gen.ts` 新增的只读帧级元信息 `FnCtx.isDropHook`（D379 区分 `drop` 钩子），不是平行状态表，接受。

## 2. 改动审阅（对照只读基线副本 `diff -ru`）

| 台账 | 落点 | 修法性质 | 审阅结论 |
| :--- | :--- | :-: | :--- |
| `D372` | `gc_guards.ts` Case A：接收者静态类型是可空、方法是 `take` 时无条件 `handledAsMethod = true`，只在经 `gc` 宿主路径到达时发 `method_recv` 守卫 | 根本 | 正确。不再滑入 Case B 把 `gc? T` 值当强 `gc` 自动解引用；`peeled.nullable === true` 在类型合法程序里到不了（未窄化的 `gc?` 宿主不能取字段），基线该分支本来就走错误的 Case B。`jrt.ts` `gcEnterMethodGuard` 三处 `take → Reserve` 分支由 `E18` #144 + `E20` `--unchecked` `dyn_take` 双锁，符合第 0 步核对补充“不留死分支” |
| `D373` | `gen.ts` `whileStmt` / `seqCond`：模式**引入绑定**才延寿（外层 `rt.enter` 托管条件临时，内层放绑定与守卫，所有出口 `rt.unwindTo(lp.outer)`），补 `rt.consumeMatchHost` + `J.compUnlinkIfMoved`；无绑定模式仍在循环体前 `rt.tend` | 根本 | 判据按核对补充改为 `patNames(pattern).length > 0`，对齐 `core/02 §3.4` 第 9 条。`continue` 走 `lp.inner`（= `lp.outer`），两层作用域一起展开，已用探针验证 |
| `D374` | 检查器：最外层 `?.` 结果为 `UniqueMove` 报 `E0211`，向下跳过中间 `optional` 段；`gen.ts` 展平连续 `?.` 链、根宿主走 `gplace`；`jrt.ts` 新增 `optChainPath`，`optChain` 委托它 | 根本 | 与 Q1 A2 一致。未定泛型 `T` 叶子按 `unique` 分类，失败关闭（探针 `A3_optchain_generic` 报 `E0211`，基线 `DOUBLE_DROP`）；`T ! E` 上的 `?.`（D96 去糖）不受误伤；`T: SharedValue` 泛型叶子放行 |
| `D375` | `gen.ts` 闭包带初值 `own` 捕获：只对位置初值（标识符 / `self` / 字段 / 下标 / `*p`）包 `OwnExpr`，右值保持 `gv`；`gc_roots.ts` 同步给 `IdentExpr` / `SelfExpr` 初值补置空点 | 根本 | 与 `arg()` 同源，复用 `OwnExpr` 全部分流（`take` / `takeDeref` / D379 `use` / 清根）；视图空操作口径与 `OwnExpr` 一致 |
| `D376` | `ownership_checker.ts` `placeRoots`：`own <place>` 且确实移交（`ownMoves`）时返回 `["temp"]`；`TrivialCopy` / 视图空操作仍穿透 | 根本 | 单一定义处修，`val` / `guard` / 结构体模式解构全部同步拦截（探针 `A5_own_tmp_neg` 4 形态全报 `E0207`）；`if own o is some(x)`、`match own o`、`val (own c, d) = own tmp` 不受误伤 |
| `D377` | `gen.ts` `OwnExpr` 与闭包无初值 `own` 捕获：先按本帧槽清根，再**无条件** `J.compUnlinkIfMoved`；`run.ts` 里该函数同步调 `jrt.ts` 新增的 `gcClearMovedCellRoot`（只清已 `moved` 槽的外层影子绑定） | 根本 | 清根仍只在 `gen.ts` 显式点调用，没有塞进 `rt.take`，漏清局部根仍会被 `STALE_SLOT_NOT_NULLED` 抓到。检查器口径不变（`core/02 §3.1` 第 4 条，基线已报 `E0211`），台账事实核正已追加 |
| `D378` | 4 处文案改为“行内临时值传参或抽成小函数” | 根本 | `grep` 复核 `compiler/src/`、`docs/tests/` 零残留（`exec_tests.ts` 只剩反向断言串）；提案卷 `view_conversion_and_dyn_origin_proposal.md` 未动 |
| `D379` | `gen.ts` `OwnExpr`：非 `drop` 钩子 `self` 路径、不跨强 `gc` 边的 `SharedValue` 投影发 `rt.use` | 根本 | 复用 `sema/predicates.ts` `sharedValueType` 单一谓词；跨 `gc` 边保持 `rt.take` 与检查器 `E0208` 同口径（`S2.8-4` 绕检测试仍过）；`drop` 钩子内 `own self.f` 保持 `rt.take` |

**零新增临时措施**：未见新增 `// TEMP(...)`，`patch_census` `T` 项 `+0`。

## 3. 五维留出探针

探针目录：[`2026-12-04_wave3_final_red_majors_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-04_wave3_final_red_majors_acceptance_probes/)，一键脚本 `bash run_probes.sh <compiler 绝对路径>`（运行项均开 `--gc-audit=stress`）。

| 探针 | 维度 / 覆盖要点 | 本单（`0af65e9d`） | 基线（merge-base `43f6fb8f`） |
| :--- | :--- | :--- | :--- |
| `A1_gc_nullable_take.jn` | ① 本地：嵌套普通结构体、`gc` 宿主里的普通结构体、`heap` 宿主、`Vec` 元素、嵌套元组 × `gc? T` / `gc? fn` × 空/非空 `.take()`，以及 `==` 等其他可空内建 | 6/6 pass | 2/6（4 × `illtyped`：`未定义的方法 rec.take` / `gc fn 上没有内建方法 take`） |
| `A2_while_is.jn` | ② 本地：两个含绑定 `is` 合取、混合链 + `continue`、`some((own r, own h))`、`&&` + `own` + `break`、嵌套带标签 `continue` + 内层 `return`、循环体 `raise` + 外层 `catch`、`while` 套 `while`、`&&` 链内无绑定视图临时（循环体改来源）、`gc` 窄化合取 + 含绑定 `is` | 9/9 pass | 1/9（8 × `[UAF] 位置 <临时> 的存储已释放`） |
| `A3_optchain_pos.jn` | ③ 本地：三跳 `mk_wrap()?.inner?.r?.n`、局部三跳后再窄化借用、`String` 共享叶子、`gc` 叶子、临时 `gc` 宿主、`gc` 宿主字段多跳、实参与 `while` 条件位 | 5/5 pass | 运行期 `GC_AUDIT_TRUTH_INCONSISTENT` 断言崩溃 |
| `A3_optchain_neg.jn` | ③ 负例：多跳终点为 `UniqueMove`、`!= null` 条件位、临时宿主、可空 `UniqueMove` 字段、返回位 | 5 × `E0211` | 只报 1 处（返回位的既有 `copyPlace`） |
| `A3_optchain_generic.jn` | ③ 未定泛型 `T` 叶子实例化为 `UniqueMove` | 2 × `E0211`（失败关闭） | `[DOUBLE_DROP]` |
| `A3_optchain_result.jn` | ③ 对照：`T ! E` 上的 `?.`（D96 去糖）与 `T: SharedValue` 泛型叶子 | 2/2 pass（无误伤） | 2/2 pass |
| `A4_closure_own_init.jn` | ④ 本地：`new gc fn[own x = r]`、`heap fn` 捕获 `String` 字段与 `gc` 字段、`Vec<String>` 元素、`own self` 方法里 `own x = self.s` / `own x = self`、`*hp` 拆盒、`gc` 局部 | 6/6 pass | 3/6（`[DOUBLE_DROP]` × 2、`[UAF]` × 1） |
| `A4_closure_own_init_neg.jn` | ④ 负例：`own x = pr.a`（`UniqueMove` 投影）、只读 `gc` 形参 `own x = g` | `E0214` + `E0211` | 同左 |
| `A5_own_tmp_pos.jn` | ⑤ 正例：`if own o is some(x)`（不加括号）、`match own o`、`guard t is (own c, d)`、`TrivialCopy` 元组、结构体模式 `own` 绑定 | 5/5 pass | 5/5 pass |
| `A5_own_tmp_neg.jn` | ⑤ 负例：`val (c, d) = own t`、`guard (own t) is (c, d)`、`guard own o is some(x)`（不加括号）、`val Pair { a, b } = own pr` | 4 × `E0207` | 0 诊断（全部漏报） |
| `A6_shared_proj_own.jn` | D379：`T: SharedValue` 泛型投影、`heap` 宿主字段、嵌套元组里的 `String` / `gc` 分量、`drop` 钩子里非 `self` 根的投影 | 3/3 pass | 0/3（`[READ_MOVED]`） |
| `A7_d377_unchecked.jn` | D377：被拒程序 `--unchecked` 送 `jrt`（与 fuzz 同路径）：`own x = g` 只读 `gc` 形参、写回宿主、`mut` 形参无初值 `own c` 捕获 | 3 × `[STALE_REF]`，**0 × `GC_AUDIT_*`** | `n4` 报 `[GC_AUDIT_DANGLING_ROOT] [STALE_COMPOSITE_NOT_CLEARED]` |
| `X_xmod/main.jn` | 成员导入（含 `type W = Wrap` 别名）、模块限定（`dep.mk_opt`、`dep.mk_wrap()?.inner?.r?.n`）、同名异源（本地 `Res` / `mk_opt` 与 `dep.Res` 并存）、配对 `.jni`/`.jn`（`dep/mod.jni` + `dep/mod.jn`） | 3/3 pass | 0/3（`[UAF]` × 2、`illtyped` × 1） |
| `X_xmod/neg.jn` | 跨模块负例：别名类型多跳 `?.` 终点 `UniqueMove`、模块限定临时宿主 `?.r`、`dep` 类型 `own` 临时解构 | 2 × `E0211` + 1 × `E0207` | 0 诊断 |

**说明**：`A7` 的 `[STALE_REF]` 是被拒程序在运行期的正当违例（检查器已经静态拒绝），fuzz 记为“拒绝且违例”；本单要消除的只是 `GC_AUDIT_*` 审计缺陷，已经清零。基线上 `n2`/`n3` 显示 `pass`，是因为基线把 `own` 误降级成复制，不说明基线更好。

**可恢复故障拆除**：`while k > 0 && mk_opt(k) is some(own a) && mk_opt(k + 1) is some(b)` 的循环体里除零，`--fn` 驱动 stress 档只报 `fault DIVIDE_BY_ZERO`，没有泄漏或审计违例（`E20` `w_fault_teardown` 另有 `leaks(0) == []` 断言）。

## 4. 撤回变异（验收线独立设计，在 `/tmp` 导出副本上做，每刀用上面的探针集判定）

| 编号 | 撤回内容 | 结果 | 变红的探针（原行摘录） |
| :-: | :--- | :-: | :--- |
| V1 | `gc_guards.ts` Case A 的 `handledAsMethod = true` 移回 `if (peeled && !peeled.nullable)` 内 | 🔴 | `A1_nested_plain_some_and_null：illtyped jrt：未定义的方法 rec.take`；`A1_tuple_nested_fn：illtyped jrt：gc fn 上没有内建方法 take`；`X_xmod q_member：illtyped` |
| V2 | `isTestHasBinding` 恒返回 `false`（所有 `while is` 都走提前 `tend`） | 🔴 | `A2_two_is_binds：violation [UAF] 位置 <临时> 的存储已释放`；另 3 项 `unrunnable`；`X_xmod q_qualified` / `q_same_name` 失败 |
| V3 | `&&` 链 `anyBoundIs` 恒 `false` | 🔴 | `A2_two_is_binds` / `A2_mixed_chain_continue` / `A2_catch_raise：[UAF]` |
| V4 | 检查器删去最外层 `?.` `UniqueMove` 的 `E0211` | 🔴 | `A3_optchain_neg` 由 5 错误降到 1 错误；`A3_generic_leaf：violation [DOUBLE_DROP]`；`X_xmod/neg.jn` 由 3 条降到 1 条 |
| V5 | `OptChainExpr` 根宿主 `gplace(root)` 撤回成 `gp(root).code` | 🔴 | `A3_optchain_pos` 运行崩溃 `GC_AUDIT_TRUTH_INCONSISTENT`；`X_xmod q_qualified：leak [LEAK] box i64` |
| V6 | `optChainPath` 中间段改成先 `use` 再下钻（模拟中间浅复制） | ⚪ 等价变异 | 无变化。`jrt` 里中间副本没有登记析构，观察不到双重释放；真正的双重释放入口（最外层 `UniqueMove` 结果进临时析构）已由检查器 `E0211` 拦住（V4 证明） |
| V7 | 闭包带初值 `own` 捕获改回 `this.gv(c.init)` | 🔴 | `A4_gc_fn_own_local_unique：[DOUBLE_DROP]`；`A4_self_projection_and_self：[UAF]`；`A4_deref_box：[DOUBLE_DROP]`；`X_xmod q_member：[DOUBLE_DROP]` |
| V8 | `placeRoots` 删去 `own` → `["temp"]` | 🔴 | `A5_own_tmp_neg` 由 4 × `E0207` 降到 0 诊断；`X_xmod/neg.jn` 由 3 条降到 2 条 |
| V9 | `OwnExpr` 的 D379 `rt.use` 分流关掉 | 🔴 | `A6_*` 3 项 `[READ_MOVED]`；`A4_heap_fn_shared_field_and_gc_field` / `A4_vec_elem_shared：[READ_MOVED]`；`X_xmod q_member：[READ_MOVED]` |
| V10 | `OwnExpr` 的无条件 `J.compUnlinkIfMoved` 改回只在无本帧槽时调 | 🔴 | `A7 n2` / `n3：[GC_AUDIT_DANGLING_ROOT] [STALE_COMPOSITE_NOT_CLEARED]` |
| V11 | `seqCond` 里“无绑定 `is` 合取项立即 `tend`”分支关掉（无绑定临时也延寿到循环体末） | ⚪ 等价变异 | 无变化。只是临时值多活一段，`jrt` 观察不到：带 Origin 的视图临时在循环体内改来源不报违例；带 `drop` 钩子的类型受 `E0213`（含 `gc`）/ `E0226`（视图）限制，钩子内没有可观察副作用。检查器两种寿命都接受，不影响健全性 |

结论：9 刀变红，2 刀属于参考执行层面观察不到的等价变异（已写明原因，不算漏测）。实施方日志 M1～M7 共 12 组撤回与本节相互印证。

## 5. 第 0 步核对补充落实情况

| 补充项 | 落实 |
| :--- | :--- |
| D372 `gcEnterMethodGuard` 三处分支锁定 | ✅ `E18` #144 逐分支锁定 + `E20` `--unchecked` `dyn_take` 三函数；日志 M1b-1/2/3/exec 逐行记录 |
| D377 双轨回归 + 合法 `own c: gc Ctrl` 正例 + 种子核正 | ✅ `E0211-N128`、`E20` #196 两条；台账追加核正（复现种子 `180747009`） |
| D379 元组分量、`Vec` 元素、非 `drop` `own self.s`、`drop` 钩子对照 | ✅ `E20` #198；验收探针 `A6` / `A4` 另外覆盖泛型约束、`heap` 宿主、嵌套元组 |
| D373 按“是否引入绑定”判定 + 嵌套 / 标签 / `raise` / `?` / 故障 | ✅ `isTestHasBinding`；`E20` #193；验收探针 `A2` 9 项 |
| D374 探针拆分，不改历史探针 | ✅ 新建 `d373_d374b_d375_pos_repro.jn`（5/5 pass）与 `d374a_neg_repro.jn`（2 × `E0211`）；历史 `step0_new_majors_repro.jn` 未改 |
| D375 只给位置初值包 `own`，`gc_roots` 同口径含 `SelfExpr` | ✅ |
| D378 `grep` 零命中，`E0202` 冻结正文同改，提案卷不动 | ✅ |

## 6. 台账与里程碑

- `docs/ledger/compiler.md`：`D372`～`D379` 状态轨迹末尾追加“→ **已验收（根本，报告 2026-12-04_wave3_final_red_majors_acceptance.md）**”，总览表状态改为“已验收”。
- 复核：总览表中 🔴 Major 行在本次更新后**没有**处于开放 / 待验收状态（更新前只剩本单 6 条待验收：`D372`～`D376`、`D379`），**全仓开放 🔴 Major = 0**。是否据此翻转 `S2.8-Z` 由后续 `B-20261202-s2-8-z-closeout` 专单处理，本单不动。
- 新登记 [`D380`](../ledger/compiler.md#d380)（见下节）。

## 需留意事项（告知）

1. **新登记 `D380`（🟡 Minor，基线既有静态误拒，不阻塞本单）**：`if (own o) is some(own x)`、`guard (own o) is some(own x) else`、`match own o { some(own x) -> … }`、`guard (own t) is (own c, d) else` 都误报 `E0201`（“绑定 o 已移交，不能再 own”），与 `val (own c, d) = own tmp` 放行不一致。merge-base 基线 1:1 复现，不触发运行违例，与本单根因独立，不计入健全性缺陷。影响：本单 D376 让 `guard (own o) is some(x)` 正确报 `E0207` 之后，其修复建议的第一条“改用 `own x`”在 `guard` 形态下会继续撞上这条 `E0201`；可用的写法是去掉宿主的 `own`（`guard o is some(own x)`）或先绑定局部变量。规范没有明文写“宿主 `own` + 载荷 `own`”是否合法，后续修之前要先核规范，必要时请用户裁定。
2. **两刀等价变异（V6、V11）**：`optChainPath` 中间段是否浅复制、`&&` 链内无绑定 `is` 临时何时析构，在 `jrt` 层都观察不到差异，所以没有回归能锁住这两处实现细节；它们不影响健全性（真正的双重释放入口由检查器 `E0211` 锁住）。如果以后 C99 后端要求“中间段零复制”可观察，需要再补后端层面的断言。
3. **被拒程序的运行期表现变化**：`own` 只读 / `mut` `gc` 形参这类被拒程序在 `--unchecked` 下，基线因为误把 `own` 降成复制而“通过”，本单改为正确移交后报 `[STALE_REF]`。fuzz 把它记为“拒绝且违例”，是检查器拒绝的佐证，不是回归。
4. **影响面**：唯一预测内新增拒绝是历史探针 `docs/design/archive/v0.2-acceptance-probes/2026-12-04_controlflow_consume_fixes_step0/step0_new_majors_repro.jn`（第 50 行两处 `peek_opt(w?.r)` 按 A2 报 `E0211`）；该文件属于前序任务，未改动，正例已拆分到本单探针。

## 流程摩擦

无。
