# T-20261119-d221-trait-bound-alias-proposal：`P-32` Trait 约束别名提案 任务日志

- **来自 / 交给：** claude-acceptance → antigravity（用户 2026-11-19 指定）；**状态：`v2` 已按附录 B 修订闭环，待验收线定点复核**（`v1` 初稿提交 `be73e55b` → `claude-acceptance` 独立评审提交 `85314a12` 记入附录 B → 本轮 `v2` 按附录 B 逐项修订并附附录 C 对账表；复核通过后连同 `D225` 一次交用户拍板，拍板前不改现行规范、编译器、语料与 `library/`）
- **分支和起点：** 分支 `P32`，初稿起点 `678b1b3b`，`v2` 修订基于 `85314a12`（不触碰 `P31-1` 分支及工作区未跟踪改动 `jenny.code-workspace`）
- **交接单：** [`T-20261119-d221-trait-bound-alias-proposal`](../../handoff/T-20261119-d221-trait-bound-alias-proposal.md)
- **产出：**
  - 提案 [`trait_bound_alias_proposal.md`](../../design/archive/v0.2-working-specs/proposals/trait_bound_alias_proposal.md)（`P-32` `v2`，保留附录 B 原文不动，新增附录 C `v2` 修订对账表）；
  - 提案总表 [`docs/design/specs/proposal/README.md`](../../design/specs/proposal/README.md) 登记并同步 `P-32 v2` 状态；
  - 探针与实测目录 [`docs/design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/`](../../design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/README.md)（共 55 个探针：`v1` 52 个 + `v2` 增补 `c08`/`c09`/`c09b` 3 个、`run_probes.mjs`、`results_current.txt`、`README.md`）；
  - 台账 [`2026-11-06_r15_deferred_issues.md`](../../tests/2026-11-06_r15_deferred_issues.md) `D221` 更新为“提案 `P-32 v2` 已按附录 B 修订，待验收线定点复核”，并按 M3 新登记一般性规范议题 `D227`。

## 1. 对照交接单与 SOP §3 第 1 步覆盖核对

| 要求 | 提案落点 | 覆盖说明 |
| :--- | :--- | :--- |
| 1. 语法（首选 `TypeAliasDecl`、对比 `trait EH = ...`、混写 `\|` 与 `+`、EBNF 与 `grammar-sync`） | §3（§3.1～§3.4） | 给出可直接落地的 ISO EBNF（保持 142 产生式 / 49 关键字 / 14 级优先级不变），三维对比 `type` vs `trait` 方案，推荐禁止混写 `\|` 与 `+`（针对性 `E0105`），说明 `TypeAliasDecl.boundTargets` 与 `ast_printer` 往返恒等 |
| 2. 语义 9 条（展开、成员、禁止位置、单成员与 `D220`、带形参、空集、模块可见性、配对、诊断显示） | §4（§4.1～§4.10） | 9 条逐项写全：8 类合法约束位与 2 类排除位、三类递归分类算法、5 类允许成员 + 3 类非法成员、禁止位置诊断码复用（`E0343`/`E0511`）、单成员 4A/4B 及其对 `D220` 影响、禁带形参（5A）、声明处/使用处空集 `E0515`、声明身份键防同名异源与可见性守卫、配对展开集合比较（8A/8B）、诊断双显（9A/9B/9C）及 L0 展开等价论证 |
| 3. 正反例表 + 现状实测探针 | §5（§5.1～§5.4）+ 附录 A | 52 个探针（7 对照 + 4 语法 + 41 规则 1～9 正反例），全部正例采用 `mode: run` 风格并断言计算值；现状列与 `results_current.txt` 逐行一致 |
| 4. A / B / C 取舍 | §2 | 明确对低心智负担、分层静态安全与零运行期成本的取舍 |
| 5. 落地触点清单 | §6（§6.1～§6.4） | 逐文件列出 4 本规范卷、2 组 sync 生成物、编译器 18 处源码模块（含易遗漏的 `borrow_cfg/build.ts`、`predicates.ts`、`effect_inferencer.ts`、`backend/js/gen.ts`、`blueprint_signature.ts`）与语料/单测 |
| 6. 实施拆分与排期依赖 | §7 | 建议单切片 `P32-1` 一次性落地；说明与 `P31-2`（仅 `Ord: Eq` 闭包读取源交汇，建议排其后）和 `D220`（4A 下并入关闭）的依赖关系 |
| 7. 回测反查 | §8 | 按 `regression_catalog.md` §2 逐行反查公理（A4、A12、A14）与必跑套件 |
| 8. 待裁定项 | §9 | 一次列出全部 10 项待裁定项，每项给出选项与推荐理由（含明确不扩到 `dyn A + B`） |

## 2. 实测关键发现（基线 `678b1b3b`，Node `v26.12.1`）

运行 `node docs/design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/run_probes.mjs`：`total=52, check_pass=7, jrt_run_pass=3`。实测检出的 5 项重要事实已写入提案 §1.2 与 §9：

1. **内联展开对照组全绿（`c01`、`c05`、`c06`）**：`<T: Eq + Hash>`、`<T: TrivialCopy + Eq>`、`<T: Int + Hash>` 检查器零诊断且 `jrt` 运行通过，证实约束别名只需前端与检查器展开，不需改动 `jrt` 运行时值表示。
2. **`D220` 存在延伸漏洞（`r4_03`、`r4_04`）**：`type E = Eq` 不仅在约束位报错不准，用在值位置（`fn(x: E)`、`val y: E = x`）、`dyn E` 和 `impl E for S` 时**现状均零诊断放行**。
3. **关联类型约束现状未校验（`c03`）**：`trait Store { type Key: Eq }` 后 `impl Store for BadStore { type Key = f64 }` 现状零诊断（`decl_rules.ts:239` 只查绑定存在性，不查约束满足性）。提案 §7 与待裁定 #10 建议随 `P32-1` 顺带补齐。
4. **泛型 trait `sigCompat` 现状未代入 trait 形参（`c04`）**：`trait Tag<U> { fn tag(self) -> U }` 后 `impl Tag<i64> for Item` 现状报 `E0511`。提案 §7 与待裁定 #10 建议另立台账，不阻塞 `P32-1`。
5. **裸 trait 名直接用在值位现状漏报（`c07`）**：`fn bad(x: Eq)` 零诊断（仅 `sizeof<Eq>()` 报 `E0340`），提案建议在 `P32-1` 中一并补拦（#10）。

## 3. 自检

| 自检项 | 实测结果 |
| :--- | :--- |
| `node docs/design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/run_probes.mjs` | 退出码 0；`total=52, check_pass=7, jrt_run_pass=3`，与提案 §5 逐行一致 |
| `cd compiler && node src/jenny.ts grammar-check` | 通过（142 产生式 / 49 关键字 / 14 级优先级，零漂移） |
| `cd compiler && node src/jenny.ts diag-check` | 通过（134 码 / 20 别名 / 23 panic 名，零漂移） |
| `cd compiler && node src/jenny.ts attr-check` | 通过（11 属性，零漂移） |
| `cd compiler && node src/jenny.ts builtin-check` | 通过（54 类 / 3 错误 / 50 常量 / 352 方法，零漂移） |
| `cd compiler && node tools/regress.ts --catalog` | 通过（出处 309 个 ID = 清单 309 个 ID，一致） |
| `cd compiler && node tools/docs_links.ts` | 本任务新增文档断链 **0** 处（全仓基线 110 个 / 44 种文件名） |
| 只改提案/探针/日志/交接/台账，未动 `compiler/`、`library/`、现行规范、语料、生成物 | 是（`git status` 核验） |

## 4. `v2` 修订记录（按附录 B，2026-11-19，`85314a12` 之后）

本轮按验收线独立评审（附录 B：3 Major / 5 Minor 及 B.4 意见）逐条修订至 `v2`，**完整保留附录 B 原文未改一字**（脚本字节级比对 `oldLen=3534 === newLen=3534`），在提案末尾新增附录 C 修订对账表：

1. **M1（既有缺陷台账化与 #10 拆分解耦）**：§1.2、§4.2、§4.3、§5.2～§5.4、§7.2 与 §9 全部改引台账编号 `D222`（`c03`）、`D223`（`c04`）、`D224`（`c07`）、`D226`（被导入 `.jni` 解析错误截断）与 `D220` 补登（`r4_03`/`r4_04`）；#10 拆分为 **#10a**（缺陷修复排期与 P-32 解耦，推荐 **10a-A** 先将 `D222`+`D224` 作为独立小单修掉、`D223` 另案）与 **#10b**（范围确认：不扩到 `dyn A + B`）。
2. **M2（禁止平行硬编码 `Ord ⇒ Eq` 与硬排期约束）**：§0、§4.1、§4.2、§4.8、§6.3、§7.1、§7.2、§9 #8 全部改为按内建超 trait 关系闭包（统一读取 `P31-2` 唯一来源 `BASE_BUILTIN_INDEX.traitSupertraits`），§7.2 删掉“也可在 `P31-2` 之前”，明确**必须排在 `P31-2` 之后**。
3. **M3（查明公开签名引用私有类型现状、#7 改推荐 7B 与另登 `D227`）**：核查 `surface/02`、`next/01`、`next/08` 与 `compiler/src/` 确认无一般性规则及对应诊断码（`E0504` 仅覆盖跨模块导入）；增补对照探针 `c08_ctrl_pub_sig_priv_type.jn` 实测单文件 `pub struct`/`pub type`/`pub fn`/`pub fn<T: PrivTr>` 引用私有声明 **0 诊断通过**；#7 改推荐 **7B**（配对靠 `.jni` 天然隔离，单文件不为别名单开特例、不借用 `E0504`），并在台账新登记一般性议题 **`D227`**。
4. **Minor 1（#2 与 `D225` 一并裁定、两处同口径）**：§3.1、§3.3、§3.4、§4.1、§5.1、§6.1、§6.3、§7.2 与 §9 #2 将别名与泛型约束位的 `|`/`+` 混写规则合并并与 `D225` 一并裁定，推荐 **2B**（两处统一允许 `TypeUnionBound + TraitBounds`，`|` 紧于 `+`，仍禁 `Tr + A | B`，保留 `E0515-P6`），备选 **2A**（两处同禁并收回 `rd_parser.ts:972` 及迁移 `E0515-P6`）。
5. **Minor 2（#5 勿越界改动 `impl Int for S`）**：§4.3、§5.3、§6.3、§9 #5 的 **5A** 改为仅对约束别名 `impl EH for S` / `impl E for S` 用 `E0511`，类型集别名 `impl Int for S` 维持 `E0343` 不动；另列备选 **5A′** 并实查确认 `compiler/tests/spec_corpus/E0343/` 与 `compiler/tests/diagnostics/run_tests.ts` 均无受影响既有语料或快照。
6. **Minor 3（§4.1 位置数一致）**：正文与表格统一为 **8 类语法位置**。
7. **Minor 4（单成员类型集别名对称论据实测）**：增补 `c09_ctrl_single_typeset_alias.jn`（`type MyInt = SignedInt`，实测 **`check=PASS`、`jrt=OK (good pass)`**）与 `c09b_ctrl_single_typeset_alias_neg.jn`（实测 `E0343` + `E0515` 共 3 条），写回 §0、§1.2、§4.1、§4.4、§5.3、§9 #3 与附录 A。
8. **Minor 5（共享展开函数与跨子系统契约测试）**：§6.3 新增共享模块 `compiler/src/verify/bound_alias.ts` 供 `blueprint_signature`、`decl_check`、`borrow_cfg`、`predicates`、`effect_inferencer`、`backend/js/gen.ts` 全部消费；§7.1 第 0 步明确补写跨子系统集成单测（以 `r2_02` 扩充 `TrivialCopy + Hash + Eq` 逐子系统断言）。

### `v2` 自检（基线 `85314a12`，编译器 `7e3317df`，Node `v26.12.1`）

| 自检项 | 实测结果 |
| :--- | :--- |
| 附录 B 原文字节比对（对照 `85314a12`） | `exact match: true`（`3534 === 3534` 字节，未改一字） |
| `node docs/design/archive/v0.2-acceptance-probes/2026-11-19_p32_trait_alias_probes/run_probes.mjs` | 退出码 0；`total=55, check_pass=9, jrt_run_pass=4`（新增 `c08`、`c09` 通过检查，`c09` `jrt` 通过，`c09b` 报 `E0343` + `E0515`） |
| `cd compiler && node src/jenny.ts grammar-check` | 通过（四方一致，零漂移） |
| `cd compiler && node src/jenny.ts diag-check` | 通过（134 码 / 20 别名 / 23 panic 名，一致） |
| `cd compiler && node src/jenny.ts attr-check` | 通过（11 属性，一致） |
| `cd compiler && node src/jenny.ts builtin-check` | 通过（54 类 / 3 错误 / 50 常量 / 352 方法，一致） |
| `cd compiler && node tools/regress.ts --catalog` | 通过（出处 309 个 ID = 清单 309 个 ID，一致） |
| `cd compiler && node tools/docs_links.ts` | 本任务改动与新增文档断链 **0** 处（全仓基线 110 个 / 44 种文件名） |
| 仅改提案/探针/日志/交接/台账，未动 `compiler/`、`library/`、现行规范、语料、生成物与 `jenny.code-workspace` | 是（`git status` 核验） |

## 5. 没做 / 交接

- 严格遵守交接单范围：未修改任何现行规范卷、编译器源码、语料、生成物与 `library/`；未讨论用户超 trait（`P-31` #18 已定）；未展开 `dyn A + B` 特征对象组合设计。
- 请验收线按[附录 C](../../design/archive/v0.2-working-specs/proposals/trait_bound_alias_proposal.md#附录-cv2-修订对账表)对 M1～M3、Minor 1～5 与新增 3 个探针（`c08`/`c09`/`c09b`）做定点复核，通过后连同 `D225` 一次呈交用户拍板。
