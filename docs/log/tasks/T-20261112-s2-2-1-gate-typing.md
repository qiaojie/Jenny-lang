# T-20261112-s2-2-1-gate-typing：`S2.2-1` 放开句柄与借用门禁，补全定型

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [交接文档](../../handoff/T-20261112-s2-2-1-gate-typing.md)；[S2.2 计划 v2](../../plan/archive/s2_2_handle_runtime_borrow_plan.md) §2、§3 的 `S2.2-1`、§5；[P-20 终检报告](../../tests/2026-11-11_p20_precheck_report.md) §4.2；[台账](../../tests/2026-11-06_r15_deferred_issues.md) `D88`、`D89`
- **分支和起点：** `S2.2`，`f9f66ef9`（合流验收通过之后的 `HEAD`）
- **提交：** `eecc7697`（`feat(spec+compiler)`：门禁放开、定型、规则、第 0 步语料、测试与规范回填）、`ba68e852`（`test(corpus)`：E0301-N3 / N4）、`20e06428`（`docs(regress)`：回测清单基线）；本日志与汇总见 `git log --grep='^Task: T-20261112-s2-2-1-gate-typing'`
- **不动：** `S2.2-2` 的检查规则（`rcheck` 围栏规则、`E0326`、`E0227`、`W0201`、位置调用白名单、`own self` 经 guard、`E0202` 主柄位置锁等）与 `S2.2-3` 的 `jrt`；`DropEff`；P-26、P-27。

## 0. 前置条件核对（开工时）

| 条件 | 现状 |
| :-- | :-- |
| T2～T6、T3b 已验收 | ✅（MEMORY §1；T6 第 2 轮 `9e7de3e2`） |
| `D75`、`D83` 已关闭 | ✅（台账：`D75` 随 T4 返工关闭，`D83` 2026-11-12 验收） |
| 合流任务已验收 | ✅ `743a7455`、`f9f66ef9`（[合流验收报告](../../tests/2026-11-12_s2_2_merge_acceptance.md)） |
| `S2.2-0` 遗留三项待裁定 | 用户未拍板，**未动**：`E0711` 改 `E0327` 不碰；`P20-R9` 只落“引用构造器作 impl 目标报 `E0516`”，没有收窄到名义类型（与验收线同意的口径一致）；`E0109-N4` / `N15` 的期望码见 §5“与待裁定项的交叉” |

## 1. 句柄相关触点清单（开工前 grep，起点 `f9f66ef9`）

| 层 | 触点 | 起点现状 |
| :-- | :-- | :-- |
| 门禁 | `syntax/types`（`RefCtor`：`ctor !== "heap"` 全拦）、`syntax/new_expr`（`NewHead` 非 heap/stack 全拦）、`syntax/core_stmt`（`RcheckStmt`、`PlaceCall` 整体 vnext）、`verify/type_wellformed` + `predicates.ts`（`DEFERRED_ERRORS` 含 `HandleError`，类型位报 E0109） | 全部拦 |
| 名字 | `resolve/resolver.ts`（`TYPE_POSITION_BUILTINS` 含延迟错误名，不在 prelude） | `HandleError` 只按门禁域名字处理 |
| 类型 / 谓词 | `verify/predicates.ts`（14 处：`UniqueMove`、`NeedsDrop`、`TreeOnly`、`ArenaStorable`、`Send`、`DomainBound`） | S2.2-0 已接好，不用改 |
| 兼容 `compat` | `decl_check.ts` `compatCo`：`want.ctor !== act.ctor → OK`、`want.ctor !== "heap" → gated 跳过`、`act` 是引用 → OK；`literalCompatCo` 的 `null` | 放行 |
| 定型 `typeOf` / `synth` | `NewExpr` 保留 head 的 ctor（`new handle` 得弱柄）；方法调用 `sigOf` 只脱 heap；字段 `memberTyOf` 剥一切 `TypeRef`；`lvalueType` | 句柄按不透明处理 |
| 成员检查 | 方法接收者 `bt0.ctor !== "heap"` 直接 `return`；字段访问同 | 静默放行（旁路清单“全部放行”） |
| 门禁内归因 | `decl_check.ts` `DEFERRED_CTORS`（含 handle / borrow）、`probeRef`、`gatedPending`（门禁不命中时补 E0348）；`skip_audit.ts` `GATED_CTOR_OWNER`（handle / borrow = S2.2）；`ownership_checker.ts` 三处 `[S2.2–S2.4]` | 归因为 gated |
| 核心类型（所有权 / 借用） | `borrow_cfg/build.ts` `coreType`：非 heap 的 `TypeRef` → `unknown`；`borrow_cfg/types.ts`（`storageClass` / `hasUnknown` / `isView`） | 句柄与 guard 是“未知”，不报 E0211 / E0201 |
| 类型身份 | `sema/type_id.ts`（8 处：`handle_own<` / `handle<` 键，S2.2-0 已做） | 不用改 |
| 效应 / 遍历 | `effect_inferencer.ts`（`RcheckStmt` 遍历 2 处）、`bounds_prover.ts`、`borrow_cfg/build.ts`（`PlaceCall` 保守处理） | 不用改 |
| 后端 / 运行期 | `backend/js/gen.ts`、`runtime/jrt.ts` 里 `handle` / `HandleTable` 出现 **0** 处 | 归 `S2.2-3` |
| 内建登记 | next/10 表 2（`HandleError`）、表 4（`handle(own) T` / `handle T` 的方法行，阶段 2）；`builtin-sync` 只导出阶段 1 | 无检查器可用的方法表 |

## 2. 第 0 步：先红

在起点代码上（`--allow-vnext`，越过门禁看检查器真实行为）把 `P20-R14` 清单、`D89`、`D88` 做成 22 条反例（`E0516-N11` 的 `impl handle(own) S { … }` 是语法错误 `E0105`，不是 `E0516` 的程序，撤出，剩 21 条）：

| 类别 | 用例 | 修前 |
| :-- | :-- | :-- |
| `h.nonexistent()`、`h.nofield`、`h.touch()`（`S` 有该方法）、主柄 `o.id` | `E0339-N30`～`N33` | 4 红（零诊断） |
| `val g: i64 = h.get()?`；主柄 ↔ 弱柄；只读 ↔ 写 guard | `E0345-N160`～`N163` | 4 红 |
| `borrow T` 复制、二次 `own` | `E0211-N20`、`E0201-N20` | 2 红 |
| 含 guard 的类型擦除为 `heap dyn` | `E0335-N5` | 1 红 |
| `impl Tr for handle S` | `E0516-N10` | 1 红 |
| `D89`：`handle []i64`、`handle(own) []i64`、`borrow []i64`、`borrow(mut) str` | `E0203-N20`～`N23` | 4 红 |
| `D88`：泛型别名（`Opt<borrow S>`、`HB<S?>`）、显式类型实参 `g<borrow S>`、推断类型实参、方法显式类型实参 | `E0305-N10`～`N14` | 5 红（`N13` 起先是 `E0345` 误码） |

别名加 `?`（`type HS = handle S` 后 `HS?`）与 `borrow? T` 两条清单项起点已报 `E0301` / `E0304`（`S2.2-0` 做了），作为已绿项保留（`E0301-N2` / `E0304-N7`），不计红。

## 3. 做了什么（修复表）

| 项 | 根因 | 修法 | 性质 |
| :-- | :-- | :-- | :-- |
| 门禁 | 四处产生式 / 类型名门禁按“不是 heap 就拦” | `RefCtor` 放开 handle / borrow；`NewHead` 放开 handle；`RcheckStmt`、`PlaceCall` 的整体 vnext 标注去掉（`next/00` 行尾注释 + `ebnf_sync.ts` 白名单，`grammar-sync` 重生成）；`HandleError` 出 `DEFERRED_ERRORS` | 根本 |
| 名字与内建错误 | `HandleError` 只作“门禁域名字” | `sema/builtins.ts` 新增唯一登记点 `STAGE2_OPENED_ERRORS` / `BUILTIN_ERRORS_ACTIVE`（条目内容仍取生成物 `BUILTIN_ERRORS_ALL`），resolver prelude、变体索引、核心类型模型都取它，变体 `Invalid` / `Borrowed` 可匹配 | 根本 |
| 句柄内建方法 | 检查器没有方法表 | `verify/handle_builtins.ts`：闭集表（主柄 `weak` / `get` / `get_mut` / `is_borrowed`，弱柄 `get` / `get_mut` / `is_borrowed` / `eq`），成员查找与签名推导共用 `handleMethodSig` 一处；`tests/builtins` 对照 next/10 表 4 阶段 2 行逐项校验（名字、归属、返回形态）和表 2 变体 | 根本 |
| `typeOf` | `new handle` 得弱柄；`h.get()` 无类型 | `new handle T {…}` 得 `handle(own) T`；`get` / `get_mut` 得 `borrow[(mut)] T ! HandleError`；`.weak()` 得弱柄；`memberTyOf` 不剥句柄；`borrow T` 作接收者 / 赋值目标时透明投射到 `T` | 根本 |
| 成员检查（旁路清单 `h.nonexistent()`、`h.nofield`） | 接收者非 heap 的引用一律静默 `return` | 句柄不自动脱壳：成员只有闭集表，其余 `E0339`；`borrow T` 透明（P20-R4）；弱柄 `==` / `!=` 合法（C15，翻转原 `E0339`），主柄与 `<` 等仍 `E0339` | 根本 |
| `compat`（肯定式） | 跨构造器与裸值进 / 出引用位一律放行 | 句柄 / guard 与任何引用构造器之间：同构造器、同模式（主柄 / 弱柄；只读 / 写 guard）、内层兼容才放行；裸值 ↔ 句柄 / guard、句柄 / guard 脱壳成裸值：未知名按外部 / 能力域，其余不兼容（`E0345`）；`null` 只进弱柄与可空主柄，不进主柄 / guard | 根本 |
| 所有权（旁路清单 `borrow T` 复制、二次 `own`） | 核心类型把 handle / borrow 当 `unknown` | `borrow_cfg` 核心类型加哨兵名（`<handle_own>`、`<handle>`、`<borrow>`、`<borrow_mut>`）：主柄与 guard 是 UniqueMove ∧ NeedsDrop、弱柄是 TrivialCopy，guard 不是视图；复制 `E0211`、二次移交 `E0201` 由既有 σ 状态机判 | 根本 |
| 门禁内归因 | handle / borrow 仍在 `DEFERRED_CTORS` / `GATED_CTOR_OWNER` | 从两处移除；`ownership_checker` 三处泛标签 `[S2.2–S2.4]` 改写成实际剩余归属 `[S2.3–S4.1]`；归属 `S2.2` 的 `gated` 清零 | 根本 |
| `D89` | 句柄 / guard 的载荷是视图没有判 | `walkTypes` 里 `handle` / `borrow` 的内层是视图报 `E0203`（`heap` 一族在所有权检查器按核心类型判，口径不变） | 根本 |
| `D88` | `E0305` 只查泛型结构体 / 枚举字段 | 泛型别名并入 `generics` 表；`instantiateSig`（函数、方法、显式与推断类型实参的统一入口）末尾按代入后的形参 / 返回类型查 `nestedRefAfterSubst`，与字段路径共用这一处判定；`heap` 一族一并修 | 根本 |
| 旁路清单 `impl Tr for handle S` | 引用构造器作 impl 目标只有“内层是裸形参”才报 | `ImplPat.ref` 一律 `E0516`（P20-R9，只加引用构造器，不收窄到名义类型） | 根本 |
| 旁路清单“持有 guard 的类型擦除为 `heap dyn`” | `E0335` 从未实现 | 擦除点（`checkErasureLeaf`）与 `new handle T` 的载荷对 `TreeOnly` 报 `E0335` | 根本 |
| `rcheck` / `PlaceCall` | 门禁放开后没有检查规则 | **失败关闭**：`rcheck` 语句、赋值目标里的位置调用前缀报 `E0348`（不放行、不检查围栏体），规则归 `S2.2-2`；见 §6 登记 | 临时措施（登记，见 §6） |

## 4. 影响面（放开门禁后语料与回测的变化）

- **规范语料**：`regress` 起先红的是依赖 `handle` 被门禁拦下的旧用例，按性质迁移，不改语义：
  - 测“门禁机制”的（`E0109-N1` / `N4` / `N5` / `N6` / `N7` / `N12` / `N14` / `N15` / `N16`、`E0109-P3`）：门禁对象改成仍 deferred 的 `gc` / `shared` / `ArenaError`，期望码仍是 `E0109`；
  - 测“结构良构码”的（`E0301-N1` / `N2` / `P1` / `P2`、`E0304-N5`～`N9`、`E0305-N3`）：去掉对 `E0109` 的期望，正例转零诊断（`exec: skip`，`jrt` 归 S2.2-3）；
  - 用旧 P-20 之前写法的（`E0335-N1` / `P1`、`E0713-N1`）：`new handle` 的返回类型改 `handle(own)`；`E0335-N1` / `P1` 由 gap 升 run；
  - `rcheck` 的 4 条 gap（`E0227` / `E0326` 的 `N1` / `P1`）转 known（规则随 S2.2-2）。
  - 单测：`tests/c1_gate`（`PlaceCall` 反例撤出、新增“门禁放开”用例）、`tests/grammar`（vnext 产生式 5 → 3）、`tests/diagnostics`（编译器使用的诊断名 90 → 91，新增 `E0335`）、`tests/sema` 两处（`syntax_tests` 去 E0109 期望、`type_identity_tests` 的 T4-M4 改 `gc`）、`tests/builtins`（`E0713` 用例改 `handle(own)`，新增闭集表对照）。
- **35 号 K0 语料**：`A9-P1`、`A10-P1`、`A11-N2` 从“门禁内（vnext）”变为检查器接受（无 `jrt`，计入差分的“接受但未验证”）；`A15-P1`（`rcheck`）被拒（`E0348` 失败关闭）。E14 仍是 `parse` 模式，不受影响（74 条，通过）。
- **差分（E23）**：接受但未验证 81 → 90（+9，正好是下面新被接受的 9 个单元：`E0301-P1` / `P2`、`E0335-P1`、`E0345-P60` / `P61`、`W0201-N1`、35 号 `A9-P1` / `A10-P1` / `A11-N2`，都是句柄程序，`jrt` 归 S2.2-3），健全性缺陷 0 / 0。
- **没有成片的新接受或新拒绝**：被接受单元 280 → 289（+9，没有任何单元从接受变拒绝）；被拒单元的变化只在 §2 的新增反例和上面的迁移里。

## 5. 与待裁定项的交叉

`S2.2-0` 验收报告 §4 第 9 项（`E0109-N4` / `N15` 期望码）：放开门禁后，这两例的 `handle` 版本不再有 `E0109`，必须改。采取的做法与验收线的建议同向：门禁用例改用 `gc` 别名、期望码只剩 `E0109`；别名展开后的 `HS?` 报 `E0301` 的跨包 / 配对文件两条路径由新增的 `E0301-N3` / `N4` 守着（原先靠 `E0109-N4` / `N15` 的 `E0109,E0301` 期望兼守）。用户仍可推翻。

## 6. 失败关闭登记（暂时只报 `E0348`，不放行）

| 写法 | 现状 | 由谁替换 |
| :-- | :-- | :-- |
| `rcheck(v) { … }` | 语句级报 `E0348`，不检查围栏体 | `S2.2-2`（围栏只读 guard、`E0326`、出围栏逃逸 `E0227`、`@safe`） |
| 赋值目标里的位置调用前缀 `h.get_mut()?.f = v` | 报 `E0348` | `S2.2-2`（白名单、类型规则） |
| `own self` 方法经 guard 调用 | 现在被透明投射放行，没有 `E0211` | `S2.2-2`（P20-R4 的最后一句；next/05 §4.1） |
| guard 逃逸告警 `W0201`、`E0202` 主柄位置锁、`E0339` 句柄脱壳之外的块尾 / `return` 带出规则 | 未实现（程序按现有规则接受或拒绝） | `S2.2-2` |

“`own self` 经 guard” 与 “guard 经 `return` 带出” 两项是放开后检查器**接受**但规范要拒绝 / 告警的写法（不是失败关闭），按 S2.2 计划它们属 `S2.2-2` 第 1、3、4 条，在此显式登记，请验收线核对计划口径。

## 7. 撤回变异（导出副本，每个根因至少一刀）

20 刀，每刀只撤回一处，`spec_corpus --strict` 红的用例：

| 变异 | 红 |
| :-- | :-- |
| M1 句柄方法成员查找 | `E0339-N30`、`N32`、`N36` |
| M2 句柄字段访问 | `E0339-N31`、`N33` |
| M3 compat 同构造器同模式 | `E0345-N161`、`N162`、`N163` |
| M4 compat 构造器互入 | `E0345-N167`、`N168` |
| M5 裸值进句柄 / guard | `E0345-N169`、`N170` |
| M6 句柄 / guard 脱壳成裸值 | `E0345-N160` |
| M7 guard 的存储类（`unique` → `trivial`） | `E0211-N20`、`E0201-N20` |
| M8 `D88` 函数 / 方法类型实参 | `E0305-N12`、`N13`、`N14` |
| M9 `D88` 泛型别名 | `E0305-N10`、`N11` |
| M10 `D89` 载荷是视图 | `E0203-N20`～`N23` |
| M11 `P20-R9` 引用构造器作 impl 目标 | `E0516-N10` |
| M12 `E0335` 擦除点 | `E0335-N5` |
| M13 `E0335` 句柄载荷 | `E0335-N1` |
| M14 弱柄 `Eq` 放行 | `E0345-P60`、`P61` |
| M15 门禁：类型头放开撤回 | 42 条 |
| M16 `DEFERRED_CTORS` 含 handle / borrow（门禁内归因回退） | `E0339-N31`、`N32`、`N33`、`N36` |
| M17 `rcheck` 失败关闭 | `E0348-N20` |
| M18 `PlaceCall` 失败关闭 | **0（幸存）**——赋值目标 `h` 的类型推不出还有一层独立的 `E0348`（`lvalueType` 为 null），这条显式诊断只是把消息写具体；两层任一在，程序都被拒绝。`E0348-N21` 守的是“被拒绝”，不是“哪一层拒绝” |
| M19 `new handle` 得主柄 | `E0335-N1`、`P1`、`E0345-P60`、`E0713-N1` |
| M20 guard 透明投射（方法接收者） | `E0345-P60` |

`M4`、`M5`、`M17` 首轮幸存，补了 `E0345-N167`～`N170`、`E0348-N20` / `N21` 之后全红（`M18` 见上）。

## 8. 提交态自检（G4）

`eecc7697` 与 `20e06428` 的导出副本（后者含全部语料）：

| 项 | 结果 |
| :-- | :-- |
| `node tools/regress.ts --full` | **36 / 36**；`spec_corpus --cross-check` 868 条 × 3 方式差异 0 |
| `node tools/regress.ts --catalog` | 出处 309 个 ID，清单 309 个 ID，一致 |
| `grammar-check`、`diag-check`、`attr-check`、`builtin-check` | 全过（127 码 / 20 别名 / 23 panic 名；11 个属性；27 类 / 3 错误 / 50 常量 / 352 方法） |
| 规范语料 | 868 条：run 807 / 807，gap 53，known 8（起点 829：run 766、gap 59、known 4） |
| E34 能力缺口门禁 | 952 个单元，接受 289；被接受单元里 `capability` 跳过 **0**；登记 0、新发现 0；门禁内跳过按归属 `S2.3–S4.1` 1、`S3.4` 36，**归属 S2.2 的清零** |
| E36 | 5453 个单元，`typeOf` 求值 466 347 次，同一节点非空结果冲突 **0**；时有时无 4515（与合流态相同） |
| `skip_gate --census`（提交态逐单元对账：两棵树各自跑全部 952 / 913 个单元，对比逐单元 `skip()` 事件） | 被接受单元：reported 1、gated 1、external 77、capability **0**，与起点完全一致。全部单元：reported 51 → 56、gated 35 → 37、capability 63 → 71、external 121 → 121，上升**全部**来自新增或被改动的被拒单元：`reported` +5（反例 `E0339-N31` / `N32` / `N33` / `N36` 各 1 次 `E0348` 已报、`E0348-N21` 的 `assign` 1 次）；`gated` +2（`E0713-N1` 改用 `handle(own)` 后能走到 `ThreadLocal` 的门禁内归因，`gated/E0339`、`gated/E0345` 各 1，归属 `S3.4`）；`capability` +8（`rcheck` 的 5 个被拒单元共 6 次 `E0211-copy`：`E0227-N1` 1、`E0227-P1` 2、`E0326-N1` 1、`E0326-P1` 1、35 号 `A15-P1` 1，因围栏体内的类型未知；反例 `E0339-N31` / `N33` 各 1 次）；旧单元没有其他变化 |
| 新种子 `fuzz.ts --n 3000 --seed 20261801` | 健全性缺陷 0（内存）/ 0（类型）；R5b 变异后不可达语句变多的变异体 0 |
| `docs_links.ts` 找不到目标 | 114（不高于 114） |
| 补丁指标（`patch_census.py`，对起点） | S 47、F 21、T 6、R 262、W 99、K 34、G 9，**增减全 0**（实现途中 R 曾 +5，是注释里引用 `P20-R4` 等规范裁定号被正则当成轮次标记，已改写成 `P-20 裁定 N`） |

`fuzz` 的算子本片没有新增（计划 `S2.2-4` 才加句柄操作算子，这里只要求“不崩”，已满足）。

## 9. 修法性质

根本 12 项、补丁 0 项、临时措施 1 项（`rcheck` / `PlaceCall` 的 `E0348` 失败关闭，替换时点 `S2.2-2`）。补丁指标增减 0。

## 10. 没做 / 交接

- 提交号：`eecc7697`（实现）、`ba68e852`（语料）、`20e06428`（基线）。声称关闭的发现项：`D88`、`D89`（台账状态写“已修，自检通过，待验收线关闭”）；`P20-R14` 旁路清单逐项做成反例并全按规范报码，`E0301-N2` / `E0304-N7` 两项起点已绿。
- 没做：`S2.2-2` 的规则（§6）；`S2.2-3` 的 `jrt`（句柄正例都标 `exec: skip`，所以 E23 的“接受但未验证”+9）；矩阵里的句柄 / guard 形态（`S2.2-4`）；`gc` 系仍被门禁拦下。
- **请验收线核实后登记 / 判断**：
  1. “`own self` 方法经 guard 调用不报 `E0211`”“guard 经 `return` 带出不报 `W0201` / `E0202`”：放开后检查器接受的、规范要求拒绝或告警的写法（§6），属 `S2.2-2`，请按计划口径确认归属，或要求本片提前补；
  2. 赋值目标 `h.get_mut()?.f = v`（`PlaceCall`）在只读形参 `h` 上还会多报一个 `E0106`（赋值目标 `h` 被当成对只读形参的改写）——`get_mut` 的接收者是默认只读形式（next/05 §2.3），这个 `E0106` 是 `S2.2-2` 做白名单时要一起去掉的误报（今天被 `E0348` 先拒绝，不影响）；
  3. 句柄方法表在检查器里是手写闭集（`verify/handle_builtins.ts`），因为 `builtin-sync` 只导出阶段 1；已有 `tests/builtins` 对照 next/10 逐项校验。将来若让 `builtin-sync` 导出阶段 2 条目，这张表可以由生成物取代（`S2.8` 升格时顺手）；
  4. `E0516-N11`（固有 impl 的引用构造器目标）：这类写法在语法层就是 `E0105`，不是 `E0516`；`next/08` 的描述已按此补一句，规范正文 `next/05` §1.1 第 `P20-R9` 条写的是“统一报 `E0516`”，对固有 impl 不成立，请验收线判断是否需要改正文；
  5. `S2.2-0` 三项待裁定的处理见 §0、§5。
- 不推送；下一步交 `claude-acceptance` 验收。
