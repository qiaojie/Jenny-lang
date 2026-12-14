# S2.6-2a 共用降级层返工复核报告

- **任务：** `T-20261201-s2-6-2a-lower-layer`（批次 `B-20261201-s2-6-2a-lower-layer`，返工第 1 轮复核）
- **验收方：** `claude-acceptance`（2026-12-01）
- **验收对象：** `a9b7888d`（返工实现 `9a8d8466`），对照上一轮 `451f8bc1` 与 merge-base `5a59e62f`
- **依据：** [首轮报告](./2026-12-01_s2_6_2a_lower_layer_acceptance.md) F1～F4、用户决策 Q1 选 A（[决策单](../orchestrator/batches/B-20261201-s2-6-2a-lower-layer/decisions/T-20261201-s2-6-2a-lower-layer_Q1.md)）、交接单、设计卡 v3
- **结论：** 退回返工（`REWORK`，`test_gap`）。按 Q1=A 实现的 F1 逐 impl 展开、F2、F3、F4① 经独立探针核对，**实现产物都正确**（守卫点位和 gen.ts 一一对应，覆盖五维；每个 impl 的计划按 Self 正确区分）。但 F1 新增功能里有 3 个关键点没有测试锁：闭包环境按 impl 隔离、默认方法内的 KA 守卫槽、viaDefault 调用侧的 self 模态。撤回这几处，产物会变成漏追踪、漏根或过严，而 `E44` 仍然全绿。决策 Q1 要求 `E44` 补的默认方法格（计划、守卫、闭包）没有真正锁住。另外，`fnPlans` / `closureEnvTypeIdx` 里给默认方法内闭包写了首个 impl 的占位条目，会削弱 FC-7 的失败关闭，需要删除或注明。

---

## 1. 主控实测事实（直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 44/44（`E44` 26 通过 0 失败；`E43` 22 文件 0 违规；`E16x` 差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | `57 / 23 / 7 / 277 / 112 / 39 / 9`，持平（普查清单仍不含 `backend/lower/`，首轮已报） |
| `impact_scan` | 预测外 0 |
| 新种子 `fuzz` | `874191001`，缺陷 0 / 0，R5b 0 |

实施方任务日志 §9.3 报的 `E44` 26/26、44/44 跟事实块一致。

## 2. 首轮发现逐项复核

| 编号 | 返工修法 | 复核方法与实测 | 判定 |
| :-: | :--- | :--- | :--- |
| **F1** | `LoweredGcProgram` 追加 `defaultMethodPlans` / `defaultMethodClosurePlans` / `defaultMethodClosureEnvTypeIdx`；`GcGuardSiteInfo.ownerImpl`、`GcGuardSiteIndex.byDefaultMethod`；计划侧和守卫侧都按 impl 展开没有覆写的默认方法（Self 取 impl 类型、代入 trait 实参） | 首轮探针 `p_trait_default_method.ts`：gen `gcAssignWrite@p.jn:7:5` ↔ lower `write_checkpoint@p.jn:7:5/S.bump_via`，一致。新探针见 §3 | 实现正确；**测试锁不全**（§4 B5、B7、B9） |
| **F2** | `hasTransitiveUserDrop` 跟进非 const 类型实参、泛型字段 / 载荷实参替换、`handle(own)` | `p_drop_hook_transitive.ts`：`vec_res` 和 `generic_wrap` 都识别出 `user_drop_hook`；另测 `val hh: handle(own) Res` 作用域退出也识别出 | 实现正确；`handle(own)` 分支没有测试锁（B6，次要） |
| **F3** | 8 种守卫的能力集合逐项 `deepEqual` | 首轮存活的 A5、A15、A18、A19、A20 在新树上重做，**5/5 变红** | 通过 |
| **F4①** | `call_arg_*` 的 `site` 改用 `arg.value.span` | E20 源码列级差分：`call_arg` 的列号差异全部消失（`s25_write_checkpoints`、`s25_timing_and_two_hop`、`s25_borrow_classes_123` 由不一致变为一致） | 通过；`match_pat_borrow` / `nullable_narrow` / `for` 的列号仍跟 gen 不同，见 §6 |
| **F4②** | impl 关联常量从 `constKeys` 拆到 `implConstNames`，只在有 `implId` 时命中 | 读代码，跟 `gen.ts` `staticPath` 的 `implConstJs` 分支同口径 | 通过 |
| **F4③** | `buildLowerGcInput` 文档注明名字表前置条件 | 读注释 | 通过 |

## 3. 独立留出探针

探针在 [`2026-12-01_s2_6_2a_lower_layer_acceptance_rework_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-01_s2_6_2a_lower_layer_acceptance_rework_probes/)。

### 3.1 守卫点位差分复跑（回归面）

| 输入 | 实测 |
| :--- | :--- |
| 规范语料 + 35 号 + seed_10（含 `gc` 的单元 171 个，被接受 46 个） | lower 抛错 0；gen 守卫 36 处，lower 条目 35 条；45/46 一致，唯一差异是 `E0215-P2` 的标量 `Vec<i64>` for 遍历被静态排除（首轮已判健全） |
| E20 `exec_tests.ts` 截获源码（含 `gc` 且被接受的 20 段） | gen 170 处，lower 164 处；按行比对，差异只有首轮已判的 6 处静态排除；列级不一致从 9 段降到 6 段（都是 match / narrow / for 的列号口径） |

### 3.2 默认方法五维探针

| 维度 | 程序 | 实测 | 判定 |
| :--- | :--- | :--- | :--- |
| 本地、多 impl | `trait Mk` 默认方法 `twice` 里有 Self 局部、写 gc 字段、栈闭包；`A`（含 gc）、`B`（不含 gc）没有覆写，`C` 覆写了 | gen 和 lower 都在 `p.jn:7:5` 出 2 条写检查点（`A.twice`、`B.twice`）；`A::twice` 有 `self` / `a` 两个结构体复合根，`B::twice` 没有；`C` 没有默认计划；两个闭包环境的 `closureId` 带 impl 前缀，互不串号 | 正确 |
| 本地、泛型 trait | `trait Hold<T>` 默认方法 `keep(own t: T)`；`impl Hold<gc N> for S`、`impl Hold<i64> for S2` | `S::keep`：`t` 进 `direct_param`、`u` 进 `direct_local`；`S2::keep` 没有槽 | 正确 |
| 本地、守卫种类 | 默认方法里 `g.wr()`（`mut self`）、`bump(mut *g)`、`g.rd()` | gen 3 处 ↔ lower 3 条：`method_recv` `KA+KB_Reserve+KB_Write`、`call_arg_mut`、`method_recv` `KA+KB_Read`；计划里有 3 个 `temp_ka_guard` | 正确 |
| 模块限定 | 依赖包 `lib.a` 声明 `pub trait Tr`（默认方法写 gc 字段），根包写 `impl a.Tr for S` | gen `a.jn:6:5` ↔ lower `write_checkpoint@a.jn:6:5/S.d`；默认计划 1 份 | 正确 |
| 成员导入 | `import lib.a.{Tr, N}` 后写 `impl Tr for S` | 同上 | 正确 |
| 同名异源 | 本地 `trait Tr`（默认方法不写 gc）与 `a.Tr` 并存，各有一个 impl | 守卫只出在 `a.Tr` 的那份（`S.d`）；默认计划 2 份 | 正确 |
| 配对 `.jni`/`.jn` | 蓝图里声明 trait 默认方法与 `impl`，实现在 `.jn` | gen 和 lower 都是 `case.jni:6:5` × 2（契约 impl 与实现 impl 各展开一次，两边口径一致） | 正确 |
| viaDefault 调用侧 | `g.bump()`（默认 `mut self`）、`g.look()`（默认只读 `self`），`g: gc N` | gen `Reserve` / `Read` ↔ lower `KA+KB_Reserve+KB_Write` / `KA+KB_Read` | 正确 |
| 闭包环境随 Self 不同 | 默认方法 `f` 里写 `fn[own a]` 捕获 `a: Self`；`A` 含 gc，`B` 不含 | `B` 的环境 idx 为 0；`A` 的环境 idx 为 3，描述为 `closure_env{a}` | 正确 |

## 4. 撤回变异（`/tmp` 临时副本，验收 worktree 没改）

| 刀 | 撤回内容 | `E44` | 用区分程序验证变异后的产物 |
| :-: | :--- | :--- | :--- |
| B1 | 守卫侧不展开默认方法 | 红（F1 格） | — |
| B2 | 计划侧忽略覆写 | 红 | — |
| B3 | 计划侧不代入 trait 实参 | 红 | — |
| B4 | 守卫条目丢掉 `ownerImpl` | 红 | — |
| **B5** | 闭包环境不按 impl 隔离（沿用第一个 impl 的缓存） | **存活** | `A` 的环境由 `closure_env{a}` 变成 `none`，**含 gc 的环境漏追踪** |
| **B6** | 撤回 `handle(own)` 的 drop 传递 | **存活** | `handle(own) Res` 作用域退出的 `user_drop_hook` 安全点消失 |
| **B7** | 撤回 `buildLowerGcInput` 的 viaDefault 方法表登记 | **存活** | `g.look()`（只读默认方法）由 `KA+KB_Read` 变成 `KA+KB_Reserve+KB_Write`，跟 gen.ts 的 `Read` 不一致（过严，接入后会误报借用冲突） |
| B8 | 守卫侧上下文不代入 trait 实参 | 存活 | 没有构造出能区分的程序：泛型默认方法体访问不了 `T` 的字段（检查器会拒绝），疑似等价变异，不计缺口 |
| **B9** | 默认方法的 KA 守卫槽不取 `byDefaultMethod` | **存活** | `P::go` 的 `temp_ka_guard` 槽消失，**KA 根漏登记** |

外加复做首轮存活的 A5、A15、A18、A19、A20，5/5 变红（见 §2 F3）。

结论：F1 的核心承诺（多 impl 隔离、默认方法守卫进计划、调用侧 viaDefault）有 3 处可以撤回而 `E44` 不报，其中 B5、B9 接入后会直接变成健全性缺陷。决策 Q1 要求的“`E44` 增加默认方法格（计划、守卫、闭包）”只做到了“有计划、有条目”，没有锁住“对的计划”。

## 5. 发现清单

| 编号 | 级别 | 内容 | 修法性质建议 |
| :-: | :--- | :--- | :--- |
| **R1** | 应修（测试缺口） | `E44` 的 F1 格锁不住三件事。① 多 impl 闭包环境隔离：现有用例的两个 impl 捕获类型相同、环境描述也相同，B5 存活；要用一个捕获随 Self 变化的用例，断言含 gc 的 impl 环境非 0、描述正确，不含 gc 的为 0。② 默认方法计划里的 `temp_ka_guard`：B9 存活，要断言默认方法计划的 KA 守卫槽数量、种类，以及跟 `byDefaultMethod` 的对应关系。③ viaDefault 调用侧 self 模态：B7 存活，要断言 gc 接收者调用只读默认方法得到 `KA, KB_Read`、调用 `mut self` 默认方法得到 `KA, KB_Reserve, KB_Write` | 只补测试（实现已核对正确） |
| **R2** | 应修（失败关闭） | `lowerModuleRoots` 把默认方法内闭包第一个 impl 的计划写进了 `fnPlans`（`if (!fnPlans.has(e)) fnPlans.set(e, clPlan)`），`registerClosureEnv` 也把第一个 impl 的 idx 写进了 `closureEnvTypeIdx`。实测 `fnPlans` 里出现了 `S.bump_via::closure@8:14`。`S2.6-3` 在第二个 impl 的默认方法体里查闭包时，如果误用这两个通用索引，会**静默拿到另一个 impl 的计划**，FC-7 的“缺计划即断言”就失效了 | 删除这两处占位（推荐，`S2.6-3` 只能经 `defaultMethod*` 索引取用）；或者在 `LoweredGcProgram` 的字段注释里写明它们是占位、不得用于默认方法体发射，并在 `E44` 里断言这个行为 |
| R3 | 次要（测试缺口） | F2 的 `handle(own)` 分支没有测试锁（B6 存活） | 补一格：`handle(own) Res` 作用域退出的 `user_drop_hook` |

## 6. 修法性质判定

| 修复项 | 实施方自报 | 验收判定 |
| :--- | :--- | :--- |
| F1 逐 impl 展开 | 根本 | 根本（按用户裁定的表示法追加字段，跟 gen.ts 逐 impl 发射同构）；测试锁不全（R1），并留有失败关闭隐患（R2） |
| F2 drop 传递 | 根本 | 根本（跟 `ownership_checker.containsUserDrop` 同口径跟进类型实参） |
| F3 能力断言 | 根本 | 根本（测试锁） |
| F4 ①②③ | 根本 | 根本；① 只覆盖 `call_arg`，match / narrow / for 的列号口径仍跟 gen 不同（提醒，不阻塞） |
| `T18` | 临时措施 | 不变，返工没有新增临时措施 |

## 7. 需留意事项（告知）

1. `match_pat_borrow`、`nullable_narrow`、`for_unique_iter` 守卫的 `site` 列号仍跟 `gen.ts` 运行期 `site` 不同（同一行），`S2.6-3` 统一报错位置时要处理。
2. 默认方法的守卫条目同时也进 `byFn` / `byNode`（以 trait 的 `FnDecl` 为键，多个 impl 合并在一起），只有带 `ownerImpl` 标签能区分。`S2.6-3` 发射默认方法体时必须按 `byDefaultMethod` / `defaultMethodPlans` / `defaultMethodClosurePlans` / `defaultMethodClosureEnvTypeIdx` 取用。
3. 配对 `.jni`/`.jn` 时，蓝图契约 impl 和实现 impl 会各展开一次默认方法（gen.ts 也一样），守卫条目会成对出现。这是现状口径，留给 `S2.6-3` 判断是否去重。
4. 撤回变异 B8（守卫侧上下文不代入 trait 实参）存活，但没有构造出能区分的程序，按疑似等价变异处理，不计缺口。
5. 本轮没有新登记台账。

## 8. 流程摩擦

无（首轮已报的 `patch_census` 口径与覆盖面、无消费方产物要自建差分这两条，本轮不重复上报）。
