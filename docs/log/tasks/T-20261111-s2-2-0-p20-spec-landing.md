# T-20261111-s2-2-0-p20-spec-landing：`S2.2-0` 把 P-20（正文 + 附录 F）合入规范

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收（DropEff 推导器按用户 2026-11-12 裁定拆出，见“没做 / 交接”）
- **来源：** [交接文档](../../handoff/T-20261111-s2-2-0-p20-spec-landing.md)；[S2.2 计划 v2](../../plan/archive/s2_2_handle_runtime_borrow_plan.md) §3 的 `S2.2-0`；[P-20 v3.1 + 附录 F](../../design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md)；[终检报告](../../tests/2026-11-11_p20_precheck_report.md) §7
- **分支和起点：** `S2.2`（worktree `/home/ubuntu/workspace/.worktrees/jenny/S2.2`），起点 `5946d67`。`S2.2` 分支原来停在 `818841d`（= 合入 `S2.1c` 之后的 `develop`，已是新拉的，不是旧 v1 那条）；`S2.1c` 之后又有两个纯文档提交（`e409521`、`5946d67`，含交接文档对 `predicates.ts` 的补充），先 `merge --ff-only S2.1c` 快进到 `5946d67` 再开工。工作区干净。
- **结构设计卡：** 不适用（交接文档已写明：规范落卷，不改既有身份表示，也不合并平行实现）

## 做了什么

按交接文档的顺序：真值源（`next/00` 文法与 §1.7 / §1.7.1、`next/08` 诊断、`next/10` 内建）→ `grammar-sync` / `diag-sync` / `builtin-sync` / `attr-sync` → 规范卷 → 编译器里随真值源走的部分（解析器、谓词、类型身份键、良构检查）→ 语料。规范卷正文由两个 fork 并行改（next/05、next/03、runtime/* 一组；core/00～05、next/01、02、04、06 一组），真值源、编译器、语料和全部验证由主线做。**`handle` / `borrow` 仍报 `E0109`，没有放开门禁。**

## 表 ①：附录 F 第 1～9 条 → 落在哪卷哪节

| 附录 F 条 | 裁定 | 落点 |
| :-: | :-- | :-- |
| 1 | `P20-R1` `handle T?` / `handle(own) T?` 报 `E0304`（实例化 `E0305`），`handle? T` 报 `E0301`，`handle(own)? T` 合法，不再引用 `W0301` | `next/00` §1.7 表 `E0301` 行、§1.7.1 第 1 条；`next/05` §1.1；`core/01` §6 第 5 条；`core/00` §8 空位表；`next/08` `E0301`、`E0304`、`E0305`、`W0301`（退役行）；编译器 `type_wellformed.ts`（`E0301` 只对弱柄）、`decl_check.ts`（`handle(own) T?` 走既有 `nullableInner`） |
| 2 | `P20-R2` 组合矩阵新增 `handle(own)` / `handle(own)?` 合并行 | `next/00` §1.7.1 矩阵（`handle` 行拆为弱柄行与主柄行）；`core/00` §4.1 持有矩阵拆两列；`next/05` 附录 A.2 引用 |
| 3 | `P20-R3` 可空主柄 | `next/05` §1.5（新增）；`core/02` §4.3（窄化锁与取出）；`core/01` §6 第 4 条与空位表；`core/00` §8；`next/10` 表 1 `handle(own) T` 行（`T?.take` 既有登记不重复）；`next/08` `E0202` |
| 4 | `P20-R4` 句柄不自动脱壳（`E0339`）、guard 透明投射、`own self` 经 guard 报 `E0211` | `core/02` §2.5 第 7 条；`next/05` §2.3、§4.1；`core/03` §2 句柄行；`next/08` `E0339`、`E0211`；`next/10` 表 1 `borrow T` 行 |
| 5 | `P20-R5` 局部主柄的 guard 经块尾 / `return` 带出报 `E0202` | `next/05` §3.5 第 5 条（新增）；`core/02` §4.3 第 1 点；`core/00` §6 第 4 条与 A15 推演条；`core/05` §8 第 8 行；`next/08` `E0202` |
| 6 | `P20-R6` 禁止 `borrow? T`、`borrow(mut)? T`，外层 `?` 仅对 `heap`、`gc`、`arena('a)`、`handle(own)`、`raw` 合法 | `next/00` §1.7.1 第 1 条、矩阵 `borrow` 行；`next/05` §1.1、§4.1；`core/01` §6 第 5 条；`core/00` A10 推演条；`next/08` `E0304`、`E0305`；编译器 `decl_check.ts`（`TypeNullable` 外层 `borrow` 报 `E0304`，实例化代入报 `E0305`，别名展开同查） |
| 7 | `P20-R7` 谓词与域绑定落点（五处，不是 `next/01` §4.3） | `core/00` §3.2 表示矩阵拆两行；`next/01` §4.1 新增“句柄的谓词”条（`¬Send ∧ ¬Sync`）；`next/02` §5.1 第 3 行与 `ThreadLocal` `E0713` 列表；`next/04` §6.2；`next/05` §5.3、§8；`next/03` §3.2 第 5 类、§12；`next/08` `E0713`；编译器 `verify/predicates.ts`（逐处见下表）。**`E0711` 按 `E0327` 落卷，见“待裁定”第 1 条** |
| 8 | `P20-R8`～`R11` | `R8`：`next/05` §4.1、`next/08` `E0106`（guard 变体）；`R9`：`next/01` IT-1 新增 (h) 行、`next/08` `E0516`；`R10`：`next/05` §1.2 第 2 条删“可空窄化”、`core/00` §8 末段、`core/02` §4.3 第 3 点；`R11`：`next/00` §1.7.1 第 3 条，编译器 `decl_check.ts` 别名展开同查 `E0301`、`E0304` |
| 9 | `P20-R12`～`R14` 转交 | `R12` 随 `P-26`，不落；`R13`：`next/05` §2.1.1 第 2 条写“同一实例 = 含 `pkg_id` 的声明键与类型实参相同”；`R14` 随 `S2.2-1`，不落 |

## 表 ②：S2.2 计划 `S2.2-0` 表每一行 → 改了哪些文件

| # | 计划行 | 改了什么 |
| :-: | :-- | :-- |
| 1 | 主柄 / 弱柄语义、僵尸表项、域结束协议 | `next/05` 全卷（新增卷首合入记录、C19、§1.1 双轨对照、§1.4、§1.5、§3.5、附录 A.2；重写 §1.2、§1.3、§2.2、§2.2.1、§2.3；改写 §2.1、§2.4、§3.1、§4.1、§5.3、§6、§8、§9、附录 A）；`next/03` §3.2 第 5 类、§12 第 2.1 与 4 步、第 7 条；`runtime/03` §2.1（表项 `state`、`weak` / `is_borrowed` / `release_owner`、`Destroying`）；`runtime/README.md` |
| 2 | L0 改写与纸面推演 | `core/00`（§1 池化行、§2.1～§2.3、§3.2、§4.1、§6、§8、§12.2；A9、A10、A11、A15 各加“P-20 纸面推演”条，公理文字未改；A16 不加条，原因写在 §3.2）；`core/05` §6、§8；`core/02` §3.2、§3.4；`core/01` §1.4、§6；`core/03` 三处 |
| 3 | 文法 | `next/00` 附录 A `RefCtor`；`grammar-sync` 生成 `compiler/GRAMMAR_CHECKLIST.md`、`src/grammar/jenny_grammar.spec.ts`、`src/syntax/index.gen.ts`；解析器 `src/frontend/rd_parser.ts`（`parseRefType` 认 `handle(own)`，`own` 写在别的构造器上给针对性诊断） |
| 4 | 组合矩阵与别名展开 | `next/00` §1.7 表、§1.7.1 第 1、2、3 条与矩阵；`decl_check.ts`、`type_wellformed.ts` |
| 5 | 谓词与域绑定 | `core/00` §3.2；`next/01` §4.1；`next/02` §5.1；`next/04` §6.2；`next/05` §5.3；`verify/predicates.ts` |
| 6 | 句柄不自动脱壳、guard 成员投射 | `core/02` §2.5；`next/05` §4.1；`core/03` §2 |
| 7 | 可空主柄 | `next/05` §1.5；`core/02` §4.3；`core/01` §6 |
| 8 | 块尾 / `return` 带出 `E0202` | `next/05` §3.5；`core/02` §4.3 |
| 9 | `E0106`、`E0516`、弱柄判空 | `next/05` §1.2、§4.1；`next/01` IT-1 (h)；`next/08` |
| 10 | 内建与诊断 | `next/10`（表 1 三行 `handle(own) T`、`handle T`、`borrow T`；表 4 八行句柄方法，12 列；§0 `drops(...)` 说明）；`next/08` 21 处描述；`builtin-sync`、`diag-sync`（幂等）、`attr-sync`（幂等）；`library/builtin/{scalars,slots,vec}.jni` 由 `builtin-sync` 生成（契约列带 `drops(...)` 标记） |
| 11 | 析构钩子效果 `DropEff` | **规范侧做了**：`core/04` §4、§5.1、新增 §5.4（全规则）、§7.2、§7.3、§7.6；`next/10` 的 `drops(T)` / `drops(—)` 标记（`Vec<T>` 7 个、`SlotBuf<T>` 2 个、`T?.take` 1 个 `mut self` 方法）；`builtin_sync.ts` 校验（漏写、写错、重复都报）。**推导器没做**：`effect_inferencer.ts`、`.jnsum` 的 `dropCalls`，见“没做 / 交接” |
| 12 | 弱柄 `Eq`、主柄位置锁、`type_id` 同一实例含 `pkg_id` | `next/01` §1.2（弱柄 `Eq`、主柄无 `Eq`、`gc(weak)` 不开放、数学契约 ① 的例外）；`next/05` §1.2 第 8 条、§2.1.1 第 2 条、§3.5；`sema/type_id.ts`（`canonicalKey` 区分 `handle_own<…>` 与 `handle<…>`） |
| 13 | 语料迁移 | `35_k0_axiom_examples.md` 的 `A11-N2`（改写为 `drop owner` 后弱柄 `get()`，期望 `HandleError.Invalid`）、`A10-P1`（说明文字）；`spec_corpus/W0201/W0201-P1.jn`（`invalidate` 字样）；新增 8 条语料；`E0109-N4`、`E0109-N15` 期望码改动；`regression_catalog.md` 基线 |
| — | `verify/predicates.ts` 逐处（交接文档补充） | 见下表 |

### `verify/predicates.ts` 逐处（`handle(own) T` = `UniqueMove ∧ NeedsDrop`、`¬ArenaStorable`、`¬TreeOnly`、`¬Send ∧ ¬Sync`）

| 谓词（现行行号） | 起点 | 现在 |
| :-- | :-- | :-- |
| `treeOnly`（332） | `handle` 落到 `treeOnly(inner)`，内层含 guard 时句柄也成 `TreeOnly` | `handle` 一律 `NO`（弱柄、主柄都不是，`P20-R7`） |
| `domainBound`（363） | `handle` → `YES` | 不改：弱柄、主柄都是 `YES`，已满足 |
| `mayContainStrongGc`（400） | `handle` → `NO` | 不改：主柄也是 `NO`（句柄表自身是第 5 类复合根） |
| `needsDrop`（432） | `handle` → `NO` | 主柄 `YES`，弱柄 `NO` |
| `arenaStorable`（464） | `handle` → `YES` | 主柄 `NO`（`E0327`），弱柄 `YES` |
| `send`（497）、`sync`（538） | `handle` → `NO` | 不改：主柄、弱柄都 `NO`，已满足 |
| `classifyStorage`（589） | `handle` → `trivial` | 主柄 `unique`（→ `UniqueMove`），弱柄 `trivial` |
| `isView` | 所有 `TypeRef` → `NO` | 不改 |

## 按回测清单 §2 反查（改了哪卷 → 公理与套件）

| 改动位置 | 反查到的公理 / 套件 | 结果 |
| :-- | :-- | :-- |
| `core/00` §1–§9、§10、§11–§12 | E14、E15；A9、A10、A11、A15（A16 无推导改动） | E14 74 条：`run` 32/32，`gap` 3（已命中 0，误报 0），`parse` 39/39；`A9-P1`、`A10-P1`（`handle Session` 弱柄形参）与 `A11-N2`（已迁移）仍解析通过；纸面推导依据被触及的 A9、A10、A11、A15 已在 `core/00` 各条目写“P-20 纸面推演” |
| `core/02` §2.5、§3.2、§3.4、§4.3 | E9、E10、E13、E14；A1、A2、A3、A6、A10、A13 | E9、E10、E13、E14 与基线一致 |
| `core/03` §2、§3 | E14、E27、E32、E33 | E27 1155 组合、E32 3143 格、E33 1145 条与基线逐项一致 |
| `core/04` §5.1、§5.4、§7 | A14；E14、E25 | E25 由 14 组增为 18 组，全过；其余一致 |
| `next/00` 文法、关键字、优先级 | E1、E4、E5、E6、E8、E12、E13、E14 | E1 四方一致，E4 7、E5 12、E6 28、E8 31、E12 24、E13 20/20 与基线一致 |
| `next/01` §1.2、§4.1、IT-1 | E16（`E0516` 语料）、E14、E29 | E16 通过，E29 67 组合 0 异常 |
| `next/08`、`next/10` | E2、E26 | E2 126 码、E26 27 类 / 3 错误 / 50 常量 / 352 方法，与基线一致 |

## 验证（均在导出副本上；G4 在提交态 `ac85b7b`）

- **起点基线**：`5946d67` 导出副本 `regress --full` **36 / 36**（+ `cross-check` 差异 0）。
- **提交态 `ac85b7b`**：`regress --full` **36 / 36**（+ `spec_corpus --cross-check` 764→**772** 条 × 3 方式差异 0）；`regress --catalog` 出处 309 个 ID = 清单 309 个，一致；`grammar-check`、`diag-check`、`attr-check`、`builtin-check` 全过；`tsc` 0 错误。
- **与起点逐项对照**：只有这些数字变化，都有来由——E15 217→219（`next/05` 的 `handle(own)` 示例现在能解析，D3 +1、D3f +1）；E16 764→772（+8 条语料）；E25 14→18（+4 组谓词）；E34 单元 848→856、E36 单元 5349→5357（都是 +8 条语料）；其余 E1～E14、E17～E24、E26～E33、E35 摘要逐项相同。`regression_catalog.md` §1 的 E15、E16、E25、E34、E36 基线已同步。
- **`zero_diff`（`--base 5946d67`，当前工作树）**：`probe` 4477 项、`matrix` 4235 项、`fuzz` 2429 项、`catalog` 全部差异 0；`file` 12 项差异、`unit` 9 项差异，**逐条登记**：① 新增 8 条语料文件（`E0109-N16`、`E0301-N2`、`E0301-P2`、`E0304-N6`～`N9`、`E0305-N3`）；② `E0109-N4`、`E0109-N15`：别名 `HS?`（`HS = handle S`）现在同报 `E0301`（`P20-R11`，别名展开同查），程序未改，期望码由 `E0109` 改为 `E0109,E0301`；③ `E0301-N1`：只是 `E0301` 文案由“句柄自身已含 null”改为“弱柄自身已含 null”。没有成片的新拒绝或新接受。
- **新种子 fuzz**：`fuzz.ts --n 3000 --seed 20261224`，起点副本与改后副本输出逐字相同：变异体 2437、接受 524（干净 369、未验证 155）、**健全性缺陷 0（内存）/ 0（类型）**，拒绝 1913。（种子只跑了改后工作树导出副本，提交态与它只差注释措辞。）
- **补丁指标**（`patch_census.py compiler <起点副本>/compiler`）：S 47、F 21、T 6、R 263、W 99、K 34、G 9，**对起点逐项零增减**。（第一版 `decl_check.ts` 注释里写了 `P20-R6`、`P20-R11`，被 R 项的正则当成验收轮次标记，R +3；改成“裁定 P-20 第 N 项”后归零，不是补丁。）
- **撤回变异（11 刀，在导出副本上，一次撤一处，全部变红）**：M1 `needsDrop` 主柄恒 `NO`、M2 `arenaStorable` 主柄恒 `YES`、M3 `treeOnly` 句柄不再恒 `NO`、M4 存储分类主柄恒 `trivial`（以上 `tests/predicates` 红）；M5 身份键不分主弱（`tests/sema/type_identity_tests.ts` 红）；M6 解析器不认 `handle(own)`（`tests/predicates` 红）；M7 `E0301` 误伤可空主柄、M8 `borrow? T` 不报 `E0304`、M9 `borrow` 实例化不报 `E0305`、M10 别名 `H?` 不报 `E0301`（以上 `spec_corpus` 红）；M11 `drops` 标记校验失效（`tests/builtins` 红）。
- **`docs_links.ts`**：找不到目标 114（起点 114，不高于）。
- **全仓 grep（完成标准）**：现行规范卷（`core/`、`next/`、`runtime/`、`surface/`）里 `h.invalidate()` 0 处；裸词 `invalidate` 还有若干处，全是“已随 P-20 删除”的历史说明（`next/05`、`runtime/03` 等），没有可用写法；`W0301` 只剩 `next/08` 的退役登记两行和 `next/00` §1.7.1 第 1 条“取代原 `W0301` 警告”的历史说明；没有“单一 `handle T` 行”与主柄 / 弱柄两行并存的地方（`core/00` §3.2、`core/05` §8、`next/00` §1.7.1、`next/05` §1.1、`next/01` §4.1、`next/02` §5.1、`next/10` 表 1 逐处看过）。`proposal/` 下 P-20 正文与 `docs/plan/archive/`、`docs/memo/`、`docs/log/` 里的历史文字按交接文档“P-20 正文不回改”“归档只读”不动。
- **G2 先红的说明：** 编译器部分是先改实现再补用例，没有先红后绿；红格由上面 11 刀撤回变异补证（每个新行为至少一个用例守着，撤回即红）。规范卷与真值源没有可跑的“红”。

## 修法性质

- 根本：全部。每条规则落在唯一的定义处——谓词在 `predicates.ts` 的谓词表里改，类型身份键在 `type_id.ts` 的 `canonicalKey` 一处，`borrow?` 的 `E0304`、别名 `E0301` 并入 `decl_check.ts` 既有的 `TypeExpr` 全树遍历，没有新旁注表，没有按语法形状分派。
- 补丁 0、临时措施 0（补丁指标零增减，没有新登记的退役计划）。
- 保留下来的旧物：`frontend/surface_terms.ts` 与 `tests/surface/` 基线夹具里仍有 `.invalidate()` → `invalidate(h)` 的术语映射项。它们是“旧语法迁移”的历史基线（`corpus_old.jn` 与 `baseline/*.json`），不是语言规范，也不会被检查器当作可用写法；改它们要重生成多份基线，没有随本任务动。见“待裁定”第 8 条。

## 待裁定（落卷时发现，我没有自己补规则）

1. **`P20-R7` 原文写的 `E0711` 是笔误**：`E0711` 在 `next/08` 是 `uncheck` 围栏界内证明，`ArenaStorable` 违例的登记码是 `E0327`。`core/00` §4.1、`next/04` §6.2 按 `E0327` 落卷。请确认（终检报告 §7、交接文档里的 `E0711` 同源）。
2. **`P20-R9` 与 `next/01` IT-1 (g)**：`R9` 写“`impl` 目标须为名义类型”，但 IT-1 (g) 与 `next/10` §0 现行允许数组、元组、切片作 trait `impl` 目标。落卷只写“引用构造器作 `impl` 目标报 `E0516`”，没有收窄到名义类型。请确认。
3. **`P20-R6` 的外层 `?` 清单与 `shared`**：`R6` 写外层 `?` 仅对 `heap`、`gc`、`arena('a)`、`handle(own)`、`raw` 合法；`next/00` §1.7.1 矩阵里 `shared(m)` 行的 `T?` 列是 ✅（内层可空，锁保护的槽位），外层 `shared? T` 没有现行写法。我按字面写进第 1 条，没有给 `shared` 单列。请确认。
4. **`runtime/03` 原写“域退出遇 `borrow != 0` 即 `abort`（`HANDLE_DOMAIN_TEARDOWN_VIOLATION`）”**，与 `next/05` §2.2.1 的轻微级跳过规则矛盾，且该码在规范里没有登记；按 `next/05` 改了。请确认。
5. **`core/00` §4.1 一格没有逐条推演**：`gc T` 对象字段持有 `handle(own) T` 记 ✅（不计 `rc`、不入 `trace_fn`、父对象析构级联析构主柄），依据 P-20 §4 关键交互说明第 2 条。请验收线核。
6. **`core/02` §4.3 原文把 `p?.` 列为窄化锁形态**，`R3` 规定 `handle(own)? T` 不支持 `?.`；新增段里写明了例外。
7. **域结束时计数非零**：P-20 §3.2 写“工作集里计数非零则跳过并记事件”，终检 U3 裁定写“合法程序不可达”。`core/00`、`next/05` 都保留“防御分支”的说法。
8. **`.invalidate()` 术语映射在 `surface_terms.ts` 与表面基线夹具里保留**（见上“修法性质”），要不要清除并重生成基线？
9. **`E0109-N4`、`E0109-N15` 期望码改为 `E0109,E0301`**（别名 `HS?` 现按 `R11` 同报 `E0301`）。它们原本的用意是跨文件门禁命中，程序未改；也可改成不带 `?` 的写法保持原期望，请定。

## 没做 / 交接

- **`DropEff` 推导器（用户 2026-11-12 裁定“拆成独立任务”）**：`verify/effect_inferencer.ts` 把析构点计入推导集、`.jnsum` 的 `dropCalls`、核心分支撤回变异与新种子。需要先解决“每条出口边上 σ 是否 `Moved`”的流敏感分析（现有推导器只有按名字的语法级类型环境，没有 σ），建议复用 `borrow_cfg` 的 `Moved` 状态。规范已落（`core/04` §5.4 写了落地状态说明），编译器仍不计入析构钩子，`E0204` 漏报照旧。`S2.2-1` 不依赖它。
- **弱柄 `==` / `!=`（P-20 §6.2）**：`decl_check.ts` 里对 `handle` / `raw` 的比较运算符仍报 `E0339`（非 `null` 判等）。规范已改为开放弱柄 `Eq`；编译器规则归 `S2.2-1` / `S2.2-2`（句柄定型一起放开），本任务不动，因为 `handle` 仍在 `E0109` 门禁后面。
- **门禁后的全部检查规则**：`E0345` 主柄 / 弱柄互入、`E0339` 句柄脱壳、`E0211` guard 消费、`E0106` guard 变体、`E0516` 引用构造器 `impl` 目标、`E0202` 主柄位置锁与块尾逃逸、可空主柄窄化锁、`E0308` `new handle(own)`、`E0221` 弱柄 `drop`——规范与 `next/08` 描述已落，实现归 `S2.2-1` / `S2.2-2`（计划 §3）。
- **`P20-R12`（随 `P-26`）、`P20-R14`（`S2.2-1` 失败关闭语料，含台账 `D75`）**：按交接文档不处理。
- **`next/05` 不升现行**（阶段 2 末的事），卷首仍写候选。

## 提交

- `ac85b7b` `feat(spec+compiler)`：规范卷、真值源与生成物、编译器、语料、回测清单基线、`MEMORY.md`。
- 本日志与交接文档的完成情况汇总：一次 `docs(tasks)` 提交。查询：`git log --grep='^Task: T-20261111-s2-2-0-p20-spec-landing'`。
