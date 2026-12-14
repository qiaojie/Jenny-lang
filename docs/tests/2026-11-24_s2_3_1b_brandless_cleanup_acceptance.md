# 独立验收报告：`T-20261124-s2-3-1b-brandless-cleanup`（S2.3-1b 无品牌清理，P-35 第 1 步前半）

- **验收线：** `claude-acceptance`（编排批次 `B-20261122-s2-wave1`，`ACCEPTING` 第 1 轮）
- **验收对象：** 工作分支 `orch/T-20261124-s2-3-1b-brandless-cleanup` 提交 `d1e47807`（相对 merge-base `b51630c7` 改动 110 个文件；实现提交 `a6c33acc`）
- **对照基线：** merge-base `b51630c7` 只读导出副本
- **交接单：** [`docs/handoff/T-20261124-s2-3-1b-brandless-cleanup.md`](../handoff/T-20261124-s2-3-1b-brandless-cleanup.md)；任务日志：[`docs/log/tasks/T-20261124-s2-3-1b-brandless-cleanup.md`](../log/tasks/T-20261124-s2-3-1b-brandless-cleanup.md)
- **留出探针与变异脚本：** [`2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-24_s2_3_1b_brandless_cleanup_acceptance_probes/)（`run_probes.mjs`、`mutate.mjs`）
- **结论：** **退回返工**（编译器、真值源、语料、台账均合格；规范卷 next/04 的 supersede 注记没有按交接单做全，属机械性文档缺项，见 §7）

---

## 1. 门禁实测（主控确定性事实，验收线直接采用，未重跑）

| 项 | 实测 |
| :--- | :--- |
| `regress --full` | 通过 **40 / 40** |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `S 51 / F 22 / T 6 / R 270 / W 104（-1） / K 35 / G 9`（七列无增加，`W` 净减 1） |
| `impact_scan` | 可比文件 **4474** 个；预测清单之外的变化 **0** 处（预测来源：任务日志 `impact-predict` 代码块） |
| 新种子 `fuzz` | 种子 **20280016**，退出码 0，健全性缺陷 **0（内存）/ 0（类型）**，R5b 不可达语句变多 0 |

实施方自报的数字（G4 `regress` 40/40、`--catalog` 309/309、fuzz 种子 `2026112411` 0/0、`patch_census` 七列、`impact_scan` 4474 / 0）与主控事实块一致或方向一致；`patch_census` 七列与主控完全相同。

## 2. 改动面核对

在两份导出副本之间逐文件比对（排除 `node_modules` 与 `.jenny-cache`），改动 110 个文件，与交接单范围一致：

- **编译器 33 个手写文件 + 2 个工具文件**（`tools/fuzz.ts`、`tools/p22_impact.ts`，第 0 步核对补充第 1 条已落实）；
- **生成物**：`GRAMMAR_CHECKLIST.md`、`jenny_grammar.spec.ts`、`syntax/index.gen.ts`、`diagnostics/registry.gen.ts`、`builtins.gen.ts`、`builtins_ast.gen.ts`、`next/10`（四个 `*-check` 由 `regress` E1/E2/E3/E26 覆盖，全绿）；
- **语料**：删 6 个退役码目录 12 文件（照 `E0905` / `W0301` / `E0706` 先例）+ 6 个品牌 / gap 文件；新增 13 个文件（`E0105-N17～N21`、`E0339-N171/N172`、`E0340-N2/P2/P3/P4`）；
- **规范卷**：next/00、01、02、03、04、05、08、10，core/00、01、03、05，runtime/03，specs/README；
- **台账、提案、编排计划**。

`compiler/src` 中 `TypeBrand`、`containsBrand`、`ContainsBrand`、`narrow_to`、`isUnbrandedArena`、`BrandMismatch`、`.brand`、`"brand"` 的检索结果只剩 `decl_check/call_sig.ts:200` 一处注释（已标“P-35 已移除 narrow_to”），满足完成标准。`isUnbrandedArena` 已改名 `isArenaRef`（第 0 步核对补充第 2 条已落实）。

## 3. 撤回变异（验收线自做 4 刀，`os.tmpdir()` 临时副本，测完已删）

| 刀 | 撤回内容 | 实测结果 |
| :-: | :--- | :--- |
| A1 | `lexer.ts` 遇 `'ident` 不再走 `rejectRemovedBrand`（回落为未闭合字符字面量） | **被杀**：`tests/lexer/run_tests.ts`、`tests/parser/run_tests.ts` 均 exit 1；`spec_corpus` 仍 1927/1927（期望码仍是 `E0105`，迁移提示文案由单测锁住） |
| A2 | `lexer.ts` 不再给下一个记号打 `afterRemovedBrand` 恢复标记 | **被杀**：`tests/parser/run_tests.ts` exit 1（“每处品牌恰 1 条 `E0105`”被单测锁住） |
| A3 | `type_id.ts` 删除 `arena []T` 元素布局递归校验 | **被杀**：`tests/builtins/run_tests.ts` exit 1；`spec_corpus` 1926/1927，`E0340-N2` 缺 `E0340` |
| A4 | `backend/js/gen.ts` `ArenaError` 变体表恢复 `BrandMismatch` | **未被杀**（单测与语料全绿）。不可观察：检查器按 `domains.jni` 先报 `E0339`（`E0339-N172`），程序到不了后端。属后端手写变体表与内建真值源无交叉校验的**既有结构债**，不是本单引入，记为提示 |

实施方自报的 4 刀（M1～M4）与本表 A1、A3 同向，结论一致。

## 4. 五维留出探针

`run_probes.mjs` 对每个探针在待验副本（cur）与基线副本（base）各跑一次 `check --ai-json`，标“run”的再跑 `run`。

| 探针 | 维度 | cur 实测 | base 实测 | 判定 |
| :--- | :--- | :--- | :--- | :--- |
| `h01_fn_lifetime_param` | 1 本地 / 词法 | 1 条 `E0105`（带 P-35 提示） | 3 条级联 `E0105` | ✅ 精确 1 条，无级联 |
| `h02_brand_nested_positions` | 1 本地 / 文法全位置（闭包类型、元组、`arena('a)?`、切片、`Vec<'a>`） | 5 条 `E0105`（均带提示），一处一条 | 5×`E0109` + `E0303` | ✅ |
| `h03_char_literals_run` | 1 本地 / 词法反向 | 0 诊断；`c1`/`c2`/`c5` 通过，`c3`/`c4` 失败 | 同 cur | ✅ 字面量未被误判为品牌；`c3`/`c4` 是基线既有的 `\u{…}` 转义取值错误，见 §6 **D251** |
| `h04_brand_struct_impl` | 1 本地 / 声明位（字段、`impl` 形参与返回） | 3 条 `E0105`（带提示） | 3×`E0109` | ✅ |
| `h05_brand_at_eof` | 1 本地 / 文件末尾、表达式位 | `E0105`（带提示）+ 探针自身的“未闭合的块” | `E0105`（期望表达式）+ 同上 | ✅ 不崩溃 |
| `h06_char_length_errors` | 1 本地 / 词法反向（`'ab'`、`''`） | 2 条原字符长度 `E0105`，无 P-35 提示 | 同 cur | ✅ 行为不变 |
| `h10_typeid_alias_run` | 2 类型别名 | 0 诊断，run 通过（别名与原名指纹相等，`arena(mut) []Node` ≠ `arena []Node`） | 4×`E0340` | ✅ D243 ① |
| `h11_typeid_module` | 2 成员导入 + 3 模块限定（跨包） | 0 诊断，run 通过（`typeid<acme.Doc>()` = `typeid<Doc>()` = 包内求值；`sizeof` 跨包一致） | 2×`E0340` | ✅ D243 ① |
| `h12_typeid_view_neg` | 1 反例 / 两阶段 | 2×`E0340`（直接写的 `typeid<str>()`、`typeid<[]i64>()`）；显式实参 `tid<str>()`、`tid<[]i64>()` **漏报** | 同 cur | 删 `containsBrand` 没有放宽视图禁令 ✅；显式实参漏报是基线既有问题，见 §6 **D250** |
| `h12b_typeid_view_inferred` | 对照 | 2×`E0340`（实参推断路径） | 同 cur | ✅ |
| `h13a_shadow_generic_named_document` / `h13b_shadow_generic_renamed` | 4 同名异源成对 | `h13a` 报 `E0316`（泛型形参遮蔽外层类型名，语言规则如此）；`h13b` 0 诊断（`tid<str>()` 漏报同 D250） | 同 cur | 同构对 cur 与 base 一致，没有因删品牌引入按名字误判 ✅ |
| `h20_sizeof_composite_run` | 1 本地 / D243 ② 复合布局 | 0 诊断，run 通过（结构体字段 32B / 对齐 8、元组 32B、`[2]arena []i64` 48B、`alignof` 作数组长度） | run 在 `sizeof<S>() == 32` 处失败（基线 16B） | ✅ D243 ② |
| `h21_sizeof_generic_composites` | 对照 | `sizeof<arena []T>()` 新报 `E0340`；`arena T`、元组、`[2]T` 照旧报；`[]T` 照旧接受 | `arena []T` 接受，其余同 cur | 见 §5 第 3 条 |
| `h30_paired` | 5 `.jni`/`.jn` 配对（`.jni` trait 方法签名写品牌） | 1 条 `E0105_JNI_PARSE_ERROR`（带提示），无 `E0114` 级联 | `E0340` + `E0114` + `E0109` | ✅ |
| `h31_paired_ok`、`h33_paired_sizes` | 5 配对正例（宿主含 `BumpArena` + `arena Node` + `arena []Node`） | 0 诊断；`h33` 7 个蓝图测试全过（测试段与实现段 `sizeof` 一致，`arena []Node` 比 `arena Node` 多 8B）；`h31` 首条 `typeid` 相等断言失败 | `h31` 报 `E0340`；`h33` 4 个蓝图测试失败（16B） | ✅ D243 ②；`h31` 的失败由 `h34` 定位为基线既有问题，见 §6 **D252** |
| `h32_host_sizes_run` | 定位用 | 宿主差值 8B、去掉 `BumpArena` 后 40B / 32B 均通过 | — | ✅ |
| `h34_paired_typeid_plain` | 对照（与 Arena 无关） | 蓝图测试段 `typeid<Node>()` ≠ 实现段 `typeid<Node>()`；`typeid<i64>()` 两边相等 | 同 cur | 基线既有，见 §6 **D252** |

## 5. 修法性质独立判定与其他核查

1. **词法 / 文法 / AST 去品牌：根本。** 品牌维度从 `TypeRef` 与 `TypeExpr` 联合体静态删除，`tsc --strict` 封住全部读写点；词法层按 P-35 R1 / A-m3 的判定条件（`'` + 标识符 + 非 `'`）给迁移提示，`afterRemovedBrand` 只是解析器错误恢复标记，不参与语义，不是平行状态表。字符字面量、`'1x`（`v07`）、`'ab'`、`''` 行为不变（`h03`、`h06`）。
2. **`D243` ①（删 `containsBrand`）：根本。** `typeid` 只按 `IsView` / `void` / `never` / 开放泛型判，规则唯一定义处在 `decl_check/check.ts` `TypeQueryExpr` 分支，与 next/01 §3.2 第 1 条（已同步改写）一致。
3. **`D243` ②（`arena []T` 24B）：根本。** `evalLayout` 按 next/04 §1.2 的 `{idx, gen, ptr, len}` 给出 64 位 24B / 32 位 16B，并沿用 `arena T` 分支的写法先确认元素布局非空（第 0 步核对补充第 6 条）。副作用是泛型体内的 `sizeof<arena []T>()` 由接受变为 `E0340`（`E0340-N2`、`h21`），与既有的 `sizeof<arena T>()`、`sizeof<(T, i64)>()`、`sizeof<[2]T>()` 同口径；只有 `sizeof<[]T>()` 仍接受，是基线就有的不一致。next/01 §3.2 只规定裸形参 `sizeof<T>()` 走字典，对含形参的复合类型未写明，这里记为观察，不作为本单缺陷。
4. **6 码退役与内建清理：根本。** 照 next/08 §5 第 3 条与 3 次语料先例处置；`ArenaError.BrandMismatch` 引用实测报 `E0339`（`E0339-N172`），`narrow_to` 报 `E0339`（`E0339-N171`）。
5. **临时措施：** 本单未新增 `TEMP(`；6 处 `TEMP(T13)` 按拆单留 1d，台账 `T13` 已只追加转交说明。
6. **台账只追加：** `compiler.md` 的 `D243`、`D244`、`T13` 与 `spec_gap_ledger.md` 的 `G-34`，新行均以原行全文开头、只在状态列末尾追加；变更日志只新增一行。✅
7. **提案状态：** P-35 卷首新增一条状态行 ✅；`proposal/README.md` P-35 一行的状态栏把原文“待随 `S2.3-1b`（无品牌清理）与 `S2.3-2` 落地”替换成了新文字，不是交接单要求的“追加”（提示，不阻塞）。
8. **1d 留置例外：** next/09 `@safe` 行、`arena_ownership.ts`、`borrow_cfg/types.ts:193`、`ownership_checker.ts` 的 `W0204` / “无品牌”文字，以及只在头注释写“无品牌”的语料，已在任务日志 §9.6 与交接单汇总逐条列出 ✅。

## 6. 范围外、基线既有缺陷（已登记台账，不计入本单 `soundness_defects`）

三项都在 merge-base 基线副本上实测复现，与本单根因无关，也不在本单声明修复的路径上：

- **D250（新）**：含 `typeid<T>()` 的泛型函数用显式类型实参 `tid<str>()` 实例化为视图类型时漏报 `E0340`（实参推断路径 `tidv(s)` 正常报）。探针 `h12`、`h13b`。Minor，漏报。
- **D251（新）**：`jrt` 字符字面量 `\u{…}` 转义取值错误（`'\u{5A}' == 'Z'` 为假）；`gen.ts` `unquote` 用 `JSON.parse` 解码，不认 `\u{…}`。探针 `h03`。Minor，参考执行取值错误。
- **D252（新）**：`.jni` 蓝图 `jenny_test` 段对用户 `struct` 求得的 `typeid` 与 `.jn` 实现段不一致（内建类型一致）。探针 `h34`、`h31`。Minor，取值不一致。

另记两条提示（不登记）：A4 后端 `ArenaError` 变体表与内建真值源没有交叉校验（既有结构债，现阶段不可观察）；§5 第 3 条 `sizeof<[]T>()` 与其他泛型复合类型口径不一。

## 7. 退回原因与必改清单

代码、真值源、语料、台账都合格，没有健全性问题（`soundness_defects = 0`）。退回只因规范卷 next/04 的 supersede 注记**没有按交接单做全**：

交接单“规范卷改写”第 1 条要求：“§0.1 新增第十三轮……，**第四、五、六、十一、十二轮的品牌条款加 supersede 注记**”。任务日志 §2.3 的设计卡也写了“对第四轮（#16–17）、第五轮（#18–19 品牌联动）、第六轮（#20–26）、第七轮（#30 品牌逃逸句、#32 #14/#15）、第八轮（#35 品牌支）、第十轮（#43 品牌支）、第十一轮（#46 补充、#47 `narrow_to`）、第十二轮（#48 `E0332`）逐条加 supersede 注记”，以及“附录 A/B 历史条目加 supersede 短注”“对 M-S2 / 第六轮 / 命名纪律历史注记加 supersede 指向”。实测（与基线逐行比对）：

- §0.1 只有第十二轮（标题与第 48 条）和新增的第十三轮有改动；**第四、五、六、七、八、十、十一轮各条与基线逐字相同**。第十三轮第 49 条集中写了“废止第六轮第 20–24 条与第十二轮第 48 条（以及第十一轮第 47 条）”，但第五轮第 19 条（“该宿主品牌下全部 `arena('a)` 字段 / 派生指针的存活证明自动获得”）、第六轮第 25、26 条（“带品牌的形参不得写 `mut`”）、第四轮第 17 条（“arena 场景 = 品牌参数”）、第七轮第 30、32 条、第八轮第 34 条（“含带品牌的”）、第十轮第 43 条（`arena('a) str`）、第十一轮第 46 条“同日补充”（“可空只针对不带品牌的胖指针”）都没有任何 supersede 指向。§0.1 是按拍板条目读的权威清单，这些条目不标注，读者会以为还有效。
- 卷首历史注记 L6（M-S2）、L7（第十一轮）、L8（第七轮）、L19（命名纪律“arena 场景 = 品牌参数 `BumpArena<'a>`”）、L20（第六轮）与基线逐字相同。
- 附录 A 表 L698～L704 的品牌条目没有短注。
- §5 L455“第六轮品牌形态拍板落地（§4.4）”与 L472、L476 示例注释里的“不带品牌的指针”“不带品牌：显式检查”仍在（本单已删去品牌形态，这些对比措辞应随 §4.7 / §6.1 一样清理或加注）；§4 引言 L302“经第六轮第 20–26 条修订（品牌参数拍板……）”也未加注。

**必改：**

1. next/04 §0.1 第四、五、六、七、八、十、十一轮里提到品牌的各条（至少第 17、19、25、26、30、32、34、43、46 条；第 20～24、47 条已由第 49 条集中废止，也要在条目处加指向）逐条加 supersede 注记，格式与第 48 条一致：“（2026-11-24 第十三轮 `P-35` 废止/修订：……）”，保留历史原文。
2. next/04 卷首 L6、L7、L8、L19、L20 五条历史注记各加一句 supersede 指向（“品牌部分已由 `P-35` 2026-11-24 拍板、`S2.3-1b` 废止，见 §0.1 第十三轮”）。
3. next/04 附录 A 表 L698～L704 的品牌条目加 supersede 短注；§4 引言 L302 与 §5 验证状态行 L455 加注；§5 示例 L472、L476 的“不带品牌”措辞删去或改写（不改代码语义，`spec_audit` 不得新增失败）。
4. 任务日志 §2.3 next/04 各行与 §9 实施记录如实更新：写明哪些已做、哪些按本报告补做；如认为某条不需要注记，写明理由，交验收线复核。

返工只动 next/04 和任务日志，不需要改编译器；返工后主控照常重跑门禁，验收线复核上面 4 条，并复核 §4 探针仍是同一结论。

## 8. 流程摩擦

1. **Grep 工具看不到长行：** 规范表格行与台账行很长，Grep 只显示“Omitted long matching line”；按提示词允许的方式改用单条 `node -e` 只读截取片段。
2. **没有现成的两目录比对工具：** 编排模式禁用 `diff`，验收要逐文件比对待验副本与基线副本；用单条 `node -e` 写了逐文件 / 逐行集合比对（只读）。
3. **命令形态受限：** 一条带 `; echo $?` 的检查命令被权限拒绝，此后只用 `node ` 开头的单条命令（探针与变异脚本放在本报告的探针目录，由 `node` 直接执行）。
4. **`run --all` 不跑蓝图测试：** 配对探针要用不带 `--all` 的 `run` 才执行 `.jni` 的 `jenny_test` 段，CLI 帮助里没写清，初次探针结果因此误读，已在 `run_probes.mjs` 里按有无 `.jni` 分流。
