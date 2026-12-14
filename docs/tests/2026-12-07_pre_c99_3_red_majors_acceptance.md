# `T-20261208-pre-c99-3-red-majors` 独立验收报告（C99-3 前红牌清零与用户算符闭环）

- **验收线：** `claude-acceptance`（2026-12-08）
- **验收对象：** `e46f59e5`（实施代码提交 `70fdcc55` / `c19bf114` / `033ccf36`，其后仅文档与 `plan.md` 同步；相对 merge-base `484c2a53` 改动 56 个文件）；验收 worktree 起点 `9caba548`（仅多主控登记 fuzz 种子的文档提交）
- **基线对照：** merge-base `484c2a53` 只读导出副本 `/tmp/jenny_orch_export_7dmzgz`
- **交接单：** [`T-20261208-pre-c99-3-red-majors.md`](../handoff/T-20261208-pre-c99-3-red-majors.md)；报告名按编排提示词取 `2026-12-07_pre_c99_3_red_majors_acceptance.md`
- **留出探针：** [`2026-12-07_pre_c99_3_red_majors_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-07_pre_c99_3_red_majors_acceptance_probes/README.md)

## 结论

**已验收**（`PASS_WITH_NOTES`）。`D404`、`D405`、`D406`、`D396` 四项均为根本解决，留出探针 18 组在待验树全部符合预期，5 刀撤回变异全部变红；本单健全性缺陷 0。另登记 2 条基线既有、与本单根因独立的问题：`D407`（⚪ 能力缺口）、`D408`（🟡 Minor）。

## 1. 门禁实测（主控在导出副本上实测，直接采用）

| 项 | 结果 |
| :-- | :-- |
| `regress --full` | 通过 49/49（复用 PREFLIGHT `d30dda3b` 实测，其后改动均为回归不读路径；`E16x --full` 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S=79(+1) F=29 T=5 R=243 W=123(+1) K=47 G=12` |
| `impact_scan` | 可比文件 8686 个，预测外变化 0（预测内 1 处：`library/archive/v2.0_std/core/error.jn` 去掉 `impl AnyError` 的 `E0516` 叠报） |
| 新种子 fuzz | 种子 `503446001`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 fuzz `--gc-fault` | 种子 `503446002`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` | 未跑（未触及 `formal/` 触发路径，复用 PREFLIGHT 判定） |

`patch_census` 的两处 +1 我逐行核对过：`S+1` 是 `gc_guards.ts` 用户二元算符判定里排除 `&& || .. ..= ??` 这几个不可重载算符的一行（白名单语义，不是按语法形状分派）；`W+1` 是 `typeMayHaveUserEqOrOrd` 对类型种类的 `switch (r.kind)`（遍历类型结构，不是表达式遍历入口）。两者都不算补丁增长。

实施日志 §7.4 报的数字（`regress` 49/49、`impact_scan` 0 预测外、`patch_census`、`gc_lower_tests` 32/32、`jrt_tests` 146、`domains_modules_tests` 17/17、种子 `503446000` 0/0）与主控事实块一致，或在本轮被我单独复现（`RW11/{m3,k2,k4}`、`RW12/{u_eq,q1,q2}` 四档全过）；未发现把未跑项写成实测。

## 2. 修法性质独立判定

| 台账 | 实施自报 | 验收判定 | 唯一定义处与依据 |
| :-- | :-- | :-- | :-- |
| `D404` | 根本 | **根本** | `backend/c99/emit_expr.ts` `consumeValOwnership`：非 `SharedValue` 的活局部被消费时，统一失活源局部的 `_alive` 并清 GC 根。所有消费点（`return`、块尾、`??`/`?`/`catch` 解包、`ToHeapDyn`、`own` 实参）都走这个入口，没有按 `return` 语句形状另开路径；`for own` 的重复失活已删 |
| `D406` | 根本 | **根本** | `backend/lower/gc_guards.ts` 闭世界 `collectManualEqOrdTypes` 加失败关闭的 `typeMayHaveUserEqOrOrd`，加 `hasUser*InCtx` 系列，由 `gc_guards` 与 `gc_roots` 共用。没有第三份“谁有手写 `Eq`”的判定表；未知类型、泛型形参、`dyn`、递归环一律返回 `true` |
| `D405` | 根本 | **根本** | `backend/lower/mono.ts` 新增 `MonoProgram.operatorFns`，经 `core/operator_attr.ts` 的 `operatorOf`/`traitMemberOf` 单源收集；C99 删除 `binaryOpMethodName` 硬编码猜表，改由 `findMonoOperator` 查表，查不到抛 `MONO_OPERATOR_NOT_FOUND` |
| `D396` | 根本（用户方案 A1） | **根本** | `sema/type_subst.ts` `resolveImplTargetType` 是唯一入口，检查器、`resolver`、`package`、`check_file`、降级层、双后端都调用它；`resolver.ts` 按第 0 步补充要求构造适配映射后调同一入口，没有手写别名链；`arena_elide.ts` 复用注入回调并有 FC-19 失败关闭。规范 `R03 §1.1` 第 2 条与 `R15` `E0513`/`E0516` 只补了 A1 口径 |

新增 `// TEMP` 0 处，临时措施 0。

需要说明的一处判断：`decl_rules.ts` 的 `isUserShadowedName` 对非保留内建宿主名（`BUILTIN_HOSTS`）在本包有同名用户类型时不报 `E0513`；`NOMINAL_BUILTIN_TYPES` 仍无条件报。这是为了兼容既有的用户同名类型（如 `h05_arena_names_five_dims` 的 `pub struct BumpArena`），按声明的 span 判断来源，不是按探针打补丁。我认为可以接受，记为告知项。

## 3. 撤回变异（`/tmp/acc_mut` 导出副本，每刀单独做，做完还原，已核对 `compiler/src` 与待验树零差异后删除）

| 刀 | 撤回内容 | 结果 |
| :-- | :-- | :-- |
| M1（D404） | `consumeValOwnership` 删掉 `${sourceLocalAliveFlag} = false` | `domains_modules_tests` `D15` 变红（`[jenny_rt AUDIT] double free`）；留出 `a01`/`a04` C99 ASan `heap-use-after-free` |
| M2（D406） | `collectManualEqOrdTypes` 不再把固有 `@operator("==")` 记入 `eqTypes` | `gc_lower_tests` 31 通过 1 失败；留出 `c01` jrt 压力档 5 处违例、`c03_xmod` 3 处违例；`RW12/q2` 2 处违例 |
| M3（D405） | `resolveAndEnqueueOperator` 入口直接返回 `null` | `D16` 变红（`MONO_OPERATOR_NOT_FOUND` `<main>:Num` `+`）；留出 `b01`、`b04_xmod` 同样失败关闭 |
| M4（D396 检查器） | `decl_rules.ts` 的 `expandedHost` 改回不展开 | `spec_corpus --only=E0513,E0516,E0317` 从全过跌到 57/70；留出 `n01`/`n02`/`n04`/`n05` 变为零诊断 |
| M5（D396 后端） | `gen.ts` `implOwner` 改回不展开 | `jrt_tests` 的 `alias_mut_self_ok` 断言失败（`未定义的方法 rec.bump`）；留出 `p02`/`p03`/`p04`/`c01` jrt `illtyped` |

5/5 变红，新增测试确实锁住了对应修复。

## 4. 五维留出探针（详见探针目录 README）

| 维度 | 探针 | 待验结果 | 基线 |
| :-- | :-- | :-- | :-- |
| 1 本地直接声明 | H01～H05（D404 五种移出形态）、H07、H08、H10/H11、H13、H16 | 四档全过，`live_allocs=0`；反例报码符合 A1 | D404 五个探针在基线均报 ASan `heap-use-after-free`；H11 在基线 jrt 有 7 处漏根 |
| 2 成员导入与别名 | H09 `m3` 的 `import pk.m2.{V}`；H10 `type KA = Key; impl KA`；H12 `import pk.km.{Key}`；H18 `import pk.m1.{S}` 加 `pub type A = S` | 全过 | H18 基线 jrt `illtyped`；H12 基线 4 处漏根 |
| 3 模块限定路径 | H09 `m1.V + m1.V`、`m2.V`；H12 `km.Key`、`km.mk(i)`；H18 `m1.S`、`m2.A` | 全过 | — |
| 4 同名异源与遮蔽 | H09 `m1.V`/`m2.V`/本地 `V` 三个 `+` 语义互不相同，C99 结果分别为 7 / 34 / -1；H15 泛型形参与顶层别名同名 | H09 全过；H15 报 `E0316` 等，规范禁止这种遮蔽，报码集合与基线相同，改名版通过 | H15 同待验 |
| 5 `.jni`/`.jn` 配对 | H09 `m2.jni` 声明 `@operator`；H12 `km.jni`；H18 `m2.jni` 写 `impl A`（别名目标 + `@operator`） | 全过 | — |

另覆盖：trait 默认体 `@operator` 织入（H06）、泛型多实例与 `<T: Eq>`/`<T: Ord>`（H07）、`own self` 加 `String` 载荷、`op=` 在字段和下标位、`[]=` 写非平凡值（H08）、别名到用户泛型具体实例（H16）。

范围外发现（都经基线实测确认为既有问题、与本单根因独立）：

- **`D407`**（⚪ 能力缺口，新登记）：C99 用类型别名名作路径头访问关联函数 / 常量（`A.mk()`、`A.K`、`C.N`）时失败关闭 `UNRESOLVED_IDENT`，`jrt` 正常。直接写 `impl S`、只是用别名访问，在基线上同样失败，所以和 `impl` 目标展开（D396）无关。不是健全性问题。
- **`D408`**（🟡 Minor，新登记）：`impl Trait for 别名` 里方法形参写展开后的真实类型（`impl Eq for A { fn eq(self, o: S) }`，`A = S`）误报 `E0511`，写 `o: A` 则通过；基线同样。D396 方案 A1 只针对固有 `impl`。这也是 H14（`type T = String; impl Eq for T`）在 `E0513` 之外多报一条 `E0511` 的原因。

## 5. 台账与文档

- 实施方对 `D396`/`D404`/`D405`/`D406` 的改动只追加了 `→ **已修，待独立验收**` 轨迹并更新了总览短状态，既有内容没有被改写。
- 本轮在四条卡片的状态轨迹末尾追加 `→ **已验收（根本，报告 2026-12-07_pre_c99_3_red_majors_acceptance.md）**`，总览状态改为 `已验收`；新增 `D407`、`D408` 总览行和详情卡片（编号经 `tools/ledger_seq.ts alloc D 2` 领取）。
- 本单不落地提案，所以不改提案状态；`docs/plan/todo.md` 中本单待办勾选为已完成。

## 需留意事项（告知）

- 新登记 `D407`（⚪ 能力缺口）：C99 经类型别名名调关联函数 / 读关联常量时失败关闭 `UNRESOLVED_IDENT`，基线既有，建议在 `C99-3` 的 `E50` 全量差分前处理，否则用到这种写法的语料会在 C99 侧失败关闭。
- 新登记 `D408`（🟡 Minor）：`impl Trait for 别名` 的方法签名写展开后的类型会误报 `E0511`，基线既有，属检查器保守误拒。
- `D396` 的检查器对非保留内建宿主名允许本包同名用户类型遮蔽（`isUserShadowedName`，按声明 span 判断来源），而 `NOMINAL_BUILTIN_TYPES` 仍无条件报 `E0513`。这是兼容既有语料的口径，后续调整内建名清单时要同步考虑。
- 规范 `R03 §1.1` 的列表补了 `BumpArena 等`，本包放行写成 `struct / enum / error`（比用户拍板原文多了 `error`，第 0 步已按核对补充 #8 确认，按直接写法的现行规则判，没有新增语义）。
- 覆盖面提醒：`E49` 新增的 `D15`～`D17` 只在 Linux 下跑 ASan 档；`D16` 压力档只测了单模块，跨模块与 `.jni` 配对的算符与安全点由本轮留出探针 H09/H12 覆盖，没有入库为回归。

## 流程摩擦

无。
