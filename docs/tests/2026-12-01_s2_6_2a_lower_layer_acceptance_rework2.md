# S2.6-2a 共用降级层返工第 2 轮复核报告

- **任务：** `T-20261201-s2-6-2a-lower-layer`（批次 `B-20261201-s2-6-2a-lower-layer`，返工第 2 轮复核）
- **验收方：** `claude-acceptance`（2026-12-01）
- **验收对象：** `8dd4617b`（返工实现 `6d0ec524`），对照上一轮 `a9b7888d` 与 merge-base `5a59e62f`
- **依据：** [首轮报告](./2026-12-01_s2_6_2a_lower_layer_acceptance.md)、[第 1 轮复核](./2026-12-01_s2_6_2a_lower_layer_acceptance_rework.md)（R1～R3）、用户决策 Q1 选 A、交接单、设计卡 v3
- **结论：** 已验收（`PASS_WITH_NOTES`）。上轮的 R1～R3 都已关闭：撤掉对应实现的变异，`E44` 全部变红；默认方法五维探针和守卫点位差分都没有回归。下面的提醒都留给 `S2.6-3`，不阻塞本单。

---

## 1. 主控实测事实（直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 44/44（`E44` 26 通过 0 失败；`E43` 22 文件 0 违规；`E16x` 差异 0） |
| `regress --catalog` | 一致 |
| `patch_census` | `57 / 23 / 7 / 277 / 112 / 39 / 9`，持平 |
| `impact_scan` | 预测外 0 |
| 新种子 `fuzz` | `874191002`，缺陷 0 / 0，R5b 0 |

实施方报的 `E44` 26/26、44/44 跟事实块一致。

## 2. 本轮增量审阅

- 实现只删了两行：`lowerModuleRoots` 不再往 `fnPlans` 写默认方法内闭包的第一个 impl 占位，`registerClosureEnv` 不再往 `closureEnvTypeIdx` 写同类占位。`LoweredGcProgram` 的这两个字段补了注释，说明默认方法体内的闭包只进 `defaultMethod*` 索引。
- 测试：F1 格补了闭包环境随 Self 变化的跨 impl 隔离、默认方法计划里的 `temp_ka_guard`、viaDefault 调用侧 self 模态、通用索引无占位泄漏；F2 格补了 `handle(own) Res`。

## 3. R1～R3 复核

用的是 `/tmp` 临时副本里的撤回变异，验收 worktree 没改。

| 上轮编号 | 变异 | `E44` | 判定 |
| :-: | :--- | :--- | :--- |
| R1① | **B5′** 闭包环境跨 impl 复用缓存（默认方法闭包查缓存时，命中任一 impl 已登记的 idx 就直接沿用） | 红（F1 格） | 关闭 |
| R1① | B5（上轮写法：经 `closureEnvTypeIdx` 回落） | 存活，**等价变异**：本轮删掉占位后，`closureEnvTypeIdx` 里不再有默认方法闭包，这条回落路径永远走不到，所以改用 B5′ 重做 | — |
| R1② | B9 默认方法的 KA 守卫槽不取 `byDefaultMethod` | 红 | 关闭 |
| R1③ | B7 撤回 viaDefault 方法表登记 | 红 | 关闭 |
| R2 | R2a 恢复 `fnPlans` 占位；R2b 恢复 `closureEnvTypeIdx` 占位 | 红；红 | 关闭 |
| R3 | B6 撤回 `handle(own)` 的 drop 传递 | 红（F2 格） | 关闭 |
| 回归 | B1～B4（守卫侧展开、覆写跳过、trait 实参代入、`ownerImpl`） | 4/4 红 | 保持 |
| — | B8 守卫侧上下文不代入 trait 实参 | 存活（上轮已判为疑似等价，不计缺口） | 保持 |

## 4. 留出探针复跑

探针都在首轮和第 1 轮复核的探针目录里，本轮只复跑，没有改动。

| 探针 | 实测 |
| :--- | :--- |
| `r_distinguish_b5_b9.ts` | 默认方法闭包 `fn[own a]` 捕获 Self：`B` 的环境 idx 为 0，`A` 的环境 idx 为 3（`closure_env{a}`）；`P::go` 计划含 `temp_ka_guard` |
| `r_distinguish_b6_b7.ts` | viaDefault：gen 是 `Reserve` / `Read`，lower 是 `KA+KB_Reserve+KB_Write` / `KA+KB_Read`；`handle(own) Res` 作用域退出识别为 `user_drop_hook` |
| `r_default_method_per_impl.ts` | R1：多 impl 守卫 2 处，对应 2 条；R2：泛型 trait 没有守卫；R3：3 处对应 3 条，能力集合一致 |
| `r_default_method_cross_pkg.ts` | 模块限定、成员导入、同名异源：gen `a.jn:6:5` ↔ lower `write_checkpoint@a.jn:6:5/S.d`，默认计划分别为 1 / 1 / 2 份 |
| `r_default_method_paired_jni.ts` | gen 和 lower 都是 `case.jni:6:5` × 2 |
| `p_trait_default_method.ts`（首轮） | 守卫一致；`fnPlans` 的键只有 `S.get`、`main_like`，**没有占位泄漏** |
| `guard_diff_spec_corpus.ts` | 含 `gc` 的单元 171 个，被接受 46 个；lower 抛错 0；45/46 一致（剩下 1 个是首轮已判健全的静态排除） |
| E20 截获源码按行差分 | 20 段：17 段一致，3 段不一致，都是首轮已判的 6 处静态排除，没有新增 |

## 5. 修法性质判定（全单汇总）

| 修复项 | 判定 |
| :--- | :--- |
| `backend/lower/` 四文件 + `E44`（含 F1 逐 impl 展开、F2、F3、F4、R1～R3） | 根本解决（新的单一真值源；默认方法按用户裁定的 Q1=A 追加只读字段，跟 gen.ts 逐 impl 发射同构） |
| `T18`（`gen.ts` 11 个旧方法与 `gc_guards.ts` 并存） | 临时措施，登记合规，退役条件为 `S2.6-3` 改读 `guardSites`；台账已追加“已验收（临时措施）” |
| 补丁形态 | 本轮没有新增补丁；`patch_census` 持平（普查清单不含 `lower/`，首轮已报） |

## 6. 台账收尾

`docs/ledger/compiler.md` 临时措施表 `T18` 行的状态列末尾已追加“→ **已验收（临时措施，报告 2026-12-01_s2_6_2a_lower_layer_acceptance_rework2.md）**”。本单没有落地提案，也没有新登记台账。

## 7. 需留意事项（告知）

1. **交给 `S2.6-3`**：发射默认方法体及其内层闭包时，必须查 `defaultMethodPlans` / `defaultMethodClosurePlans` / `defaultMethodClosureEnvTypeIdx` / `guardSites.byDefaultMethod`。通用的 `fnPlans`、`closureEnvTypeIdx` 里已经没有这些条目，查不到时要断言失败（FC-7）；`byFn` / `byNode` 里的默认方法守卫是多个 impl 合并在一起的，只能靠 `ownerImpl` 区分。
2. `match_pat_borrow`、`nullable_narrow`、`for_unique_iter` 守卫的 `site` 列号仍跟 gen.ts 运行期 `site` 不同（同一行），`S2.6-3` 统一报错位置时要处理。
3. 守卫报告会静态排除非 `UniqueMove` 元素的 `for` 遍历和复制型绑定的运行期 `isUniqueAt` 守卫，这个收窄是健全的。`S2.6-3` 接入后这些判断不再发射，要列进 `impact_scan` 预测。
4. 配对 `.jni`/`.jn` 时，契约 impl 和实现 impl 会各展开一次默认方法（gen.ts 也一样），守卫条目成对出现，留给 `S2.6-3` 判断是否去重。
5. `docs/tests/patch_census.py` 的普查清单不含 `backend/lower/**`，建议后续补上（首轮已报，这里重申，不算新摩擦）。
6. `S2.6-2b` 还没合入，所以 `RuntimeGcTypeDesc` 运行时校验器对照没做，留到 2b 或 `S2.6-3` 合入时补跑。

## 8. 流程摩擦

无（之前各轮已报的不重复上报）。
