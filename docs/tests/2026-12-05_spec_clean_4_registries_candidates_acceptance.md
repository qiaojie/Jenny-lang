# 验收报告：T-20261205-spec-clean-4-registries-candidates（`Spec-Clean-4`：`R14`–`R17` 与 `C01`–`C02` 净版誊写）

- **验收方**：claude-acceptance（独立验收线）
- **日期**：2026-12-05
- **待验提交**：`8e61fcaa`（相对 merge-base `20575544`，改动 12 个文件：新建 6 份规范 + 交接单/任务日志/编排记录）
- **交接单**：[`docs/handoff/T-20261205-spec-clean-4-registries-candidates.md`](../handoff/T-20261205-spec-clean-4-registries-candidates.md)
- **任务日志**：[`docs/log/tasks/T-20261205-spec-clean-4-registries-candidates.md`](../log/tasks/T-20261205-spec-clean-4-registries-candidates.md)
- **权威方案**：[`docs/plan/archive/spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md)（`SC0-Q1`～`SC0-Q7` 全选 A）+ 本单决策 [`Q1 = A`](../orchestrator/batches/B-20261205-spec-clean-rewrite/decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md)
- **结论**：**已验收**（附告知项，回执 `PASS_WITH_NOTES`）

---

## 1. 门禁实测

### 1.1 主控代跑（事实块，直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 46/46（E1 四方一致零漂移；E2 144 码 / 28 别名 / 27 panic；E3 11 属性；E15 178 条；E16 3115 条；E16x 6 遍差异 0） |
| `regress --catalog` | 一致 |
| `impact_scan` | 可比 8112 个文件，预测外变化 0 处 |
| `patch_census` / 新种子 `fuzz` / `formal_check` | 未跑（改动未触及 `compiler/`、`library/`、`formal/`），按规则不适用 |

### 1.2 验收方独立复测（验收 worktree 只读运行 + `/tmp` 临时副本）

| 检查 | 命令 / 方法 | 实测 |
| :--- | :--- | :--- |
| `R14` 零债 | `spec_audit.ts --check-file reference/14_grammar_reference.md --zero-debt` | 退出码 0；D1=D2=D3=D3f=D5=0，D4=2（信息级） |
| `R15` 零债 | 同上 `15_diagnostics_registry.md` | 退出码 0；D1=D2=D3=D3f=D5=0，D4=1 |
| `R16` 零债 | 同上 `16_attributes_registry.md` | 退出码 0；D1=D2=D3=D3f=D5=0，D4=1 |
| `R17`（按 `Q1 = A` 口径） | 同上 `17_builtins_registry.md` | 退出码 1（预期）；D1=805、D2=D3=D3f=D5=0；脚本按行号核对 805 条 D1 **全部**位于 4 对 `BUILTIN_*_START/END` 标记内（L33–108、L116–124、L132–179、L185–739），标记外 0 条 |
| `C01` / `C02`（候选卷，不跑零债） | `--check-file`（无 `--zero-debt`） | 均退出码 0；`C01` D1=0 / D3=6 / D3f=5 / D5=1，`C02` D1=0 / D3=0 / D3f=4 / D5=36（候选/草案保留 `🔬`，与交接单口径一致） |
| `R14` 机读对拍 | `analyzeSpec(R14)` vs `analyzeSpec(next/00)` 逐字段 | violations 0；49 关键字、`declaredKeywordTotal`、`declaredLevelTotal`、7 条 notes 完全相等；14 级的 level/category/operators/assoc 完全相等，**仅 `note` 7 级不同**；144 产生式的 name/section/sectionTitle/literals/deferredAnnotated/refs/tier/keywords/operators 完全相等，**仅 `comments` 46 条不同** |
| `R15` 机读对拍 | `parseRegistry` | violations 0；144 码的码号/全名/级别/状态、28 别名、27 故障名的名/级别/状态完全相等；差异只在“定义处”（168 处）与“判定”列文字（29 处，均为旧卷号→新短代号）；`generateRegistryTs(R15) === generateRegistryTs(next/08)` 为 `true` |
| `R16` 机读对拍 | `parseAttrRegistry` | violations 0；11 属性 name/status/category/positions/arg 完全相等，仅 `definedAt` 11 处更新；`generateAttrTs` 两侧字节相等 |
| `R17` 机读对拍 | `backfillNext10Doc(R17, parseBuiltinJniFiles(root))` | 与 `R17` 自身字节相等（`true`），`.jni` 解析 0 违规；4 对标记内文本与 `next/10` 对应块逐字节相等；`parseBuiltinRegistry(R17)` 与 `parseBuiltinRegistry(next/10)` 深相等 |
| 诊断码 / 属性补盲 | `scanSpecDocs`、`scanSpecAttributes` 扫 6 份新文档，分别对照新旧注册表 | 4 组均 0 问题 |
| 文档链接 | `node compiler/tools/docs_audit.ts --all` | 退出码 0；6 份新文档 0 处回链 `archive/`、0 处删除线、相对链接只指向本单已落盘的 `R14`–`R17` / `C01`–`C02` / 提案 / `library/builtin/` |
| 范围 | `git diff --name-status 20575544 8e61fcaa` | 旧 `core/`、`surface/`、`next/`、`specs/README.md`、`archive/`、`compiler/`、`library/`、`tools/`、台账均 0 改动 |
| 切流预演 | 临时副本中用 `R14` 覆盖 `next/00` 后跑 `grammar-sync` | `GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts` 只差头部 sha 行；`coverage_table.ts` 0 差异；`jenny_grammar.spec.ts` 除 sha 行外仅 7 条 `note` 字符串变化（见 §4 第 1 条） |

## 2. 交接单验收要点逐项核对

| 要点 | 核对结果 |
| :--- | :--- |
| 机读对拍复测 | ✅ 见 §1.2；四套解析器 0 违规，机读结构字段与旧真值源 0 差异 |
| `R14 §1.4` ASI 块尾值规则 | ✅ `R14 §1.4.1` 第 1–4 条与 `next/00 附录 B.2 第 7 条` 逐项对应（条件位抑制构造、裸 `Ident` 绑定、块尾值 × ASI 显式 `;` 才贬为语句、`is TypePath {…}` 字段模式消歧）；原文末句“其余条件位不在本条裁定范围”被省略（告知，不改义） |
| `R14 §1.1`–`§1.6` 与 `surface/01 §1.2`–`§1.3` 吸收 | ✅ 6 节编号零漂移；`§1.4` 裁定（删 `<...>` 深度跟踪）并入第 2 条；`surface/01` 的三元/自增禁令进入 `§1.3`；`§1.6` 第 5 条“待裁定”改指 `P-06`（D5=0） |
| `R15` / `R16` 新短代号映射准确性 | ✅ 逐条用映射表 §3.x 自动比对 168 + 11 处“定义处”：一级节号全部与映射目标一致（如 `next/03 §9` → `R13 §12`、`next/03 §11` → `R13 §9`、`next/03 §13` → `R13 §11`、`surface/02 §6` → `R05 §5.1`、`surface/02 附录 B` → `C02 Part B`、`surface/01 §7` → `R05 §8`、`next/01 §1.7` → `R03 §1.2`）；二级节号（如 `R11 §4.2`、`R12 §5.3`）指向尚未落盘的章，只能在后续单 / 切流时由 D1 验真 |
| `C01 §1.6` 异步帧完整度 | ✅ 与 `next/03 §3.3` 五条逐条对应：影子槽一次登记、复合字段登记/摘除、`ACTION_CANCEL` 逐字段先析构后摘根且其间无分配安全点、`switch (frame->__state)` 状态感知追踪、冷纤程创建即登记 + `TreeOnly` + `mut` 实参不是根 |
| `C01 §5` / `§7.2` 并发边界 | ✅ `§5.1` 只保留旧表第 7/7′/7″/10/13/14/14′/15/16/16′/16″/16‴ 行（真值逐格一致），同步基例行锚定 `R06 §6.1`；`§5.2` 只保留 `@tls static` 并发分流；`§7.2` 三分对比保留、`E0713` 基线锚定 `R06 §6.3`；剥离旧附录 A，附录 B/C 顺延为附录 A/B |
| `C02` | ✅ `Part A` / `Part B` 节结构与 `next/06` 一致（仅 `B.4` 标题加空格），`🔬` 31→32 处（多 1 处在附录 A 说明），附录 A 13 条独立登记、附录 B 10 行溯源改指 `R06`/`R07`/`R09`/`R04` |
| 范围检查 | ✅ 见 §1.2 |

## 3. 修法性质独立判定

本单为纯文档誊写，不涉及编译器修复，无 `patch_census` 增量。

| 改动 | 性质 |
| :--- | :--- |
| 新建 `R14`–`R17`、`C01`、`C02` | 根本（按已拍板方案新建净版章，机读契约 `MC-1`–`MC-4` 零漂移） |
| `R17` 标记内 805 条旧卷 `spec` 引用保留 | 临时状态，已由用户 `Q1 = A` 拍板，由第 4 单 `Spec-Clean-Cutover` 按 `SC0-Q7 = A` 刷新 `.jni` 清零；退役计划已写入任务日志 §4 与方案 §7 |

## 4. 撤回变异（`/tmp` 临时副本，逐刀还原）

| 变异 | 期望 | 实测 |
| :--- | :--- | :--- |
| M1：`R15` 中 `E0101` 级别 `E` → `W` | 对拍报级别差异 | ✅ `R15 NONDEF diff diagnostics E0101 level`，`generateRegistryTs` 不等，violations 1 |
| M2：`R17` 标记内 `isize` 状态 `现行` → `vnext` | 回填不一致 | ✅ `backfillNext10Doc` 字节不等，TYPES 块与 `next/10` 不等 |
| M3：`R14 §1.2` 删去关键字 `never` | 关键字表差异 + 违规 | ✅ keywords 48 ≠ 49，violations 2，`ScalarType` 等产生式 keywords 字段报差 |

结论：§1.2 的对拍脚本对机读字段改动敏感，“0 差异”结论不是空检。

## 5. 实施方数字核对

| 实施方自报 | 验收实测 | 判定 |
| :--- | :--- | :--- |
| `R14`–`R16` 零债退出码 0；`R17` 805 条 D1 全在标记内 | 一致 | ✅ |
| 49 / 14 / 144、144 / 28 / 27、11、`R17` 字节一致 | 一致 | ✅ |
| “14 级优先级（除按 `Q1 = A` 更新 **3 处** `note` 外）完全相等”，“切流后 `OPERATOR_LEVELS[2,3,9].note` 将刷新” | 实际 **7 级** `note` 不同：0 起下标 `[1,2,3,6,8,9,11]`（第 2、3、4、7、9、10、12 级）。其中 3 处为 `Q1` 点名的旧卷号更新；另 4 处为删 `P-28` 补丁标签（第 2 级）、删“（旧表原样保留）”（第 7 级）、`§5` → `R01 §4`（第 9 级，`R14` 无 §5，必须改）、`return`/`break`/`continue` 两侧加空格（第 12 级） | ⚠️ 自报数字不准（告知） |
| “144 条产生式（除按 `Q1 = A` 更新 **14 处**注释跨章引文外）完全相等” | 实际 **46 条**产生式 `comments` 不同：除旧卷号更新外，还删去了日期、`P-xx`、`S2-PATCH-7`、`C1.4 回填` 等补丁标签（`MaskStmt`、`CatchExpr`、`TypeQueryExpr` 的注释因整条都是补丁标签而清空），少数注释改写措辞 | ⚠️ 自报数字不准（告知） |
| `docs_audit --all` 退出码 0、`regress` 46/46、`--catalog` 一致 | 一致（`regress` 采用主控事实块） | ✅ |

**影响判定**：多出的 4 处 `note` 与 32 条注释改动都属体例卡 §4.2 第 1 条要求清理的“编年体补丁标签”或必要的引用修正，不改语法：`deferredAnnotated`（由注释里有无 “deferred” 决定）144 条全等；`note` 在编译器里只被 `ebnf_sync.ts` 写进 `jenny_grammar.spec.ts`，没有读取它的代码。因此判为**不阻塞**。但切流单要按 7 条 `note` 变化来核对 `grammar-sync` 生成物，不能按任务日志写的 3 条。

## 6. 注释改写的语义抽查（46 条中有内容变化的）

| 产生式 | 改写 | 判定 |
| :--- | :--- | :--- |
| `DelegateClause` | “随 next/01 卷回归，见附录 B.3” → “委托语法当前受 E0109 门禁，语义见 R03 §1” | ✅ 实测 `delegate T to self.x` 解析报 `E0109`，与编译器一致 |
| `ScalarType` | “MVP 移出，vNext 全量保留” → “保留于文法，受 E0109 门禁” | ⚠️ 编译器实测 `fn f(x: i128)` 零诊断通过、`val x: i128 = 1` 报 `E0345`，**当前并无 E0109 门禁**；这是已登记的 [`D161`](../ledger/compiler.md#d161)（已拍板“补 E0109 门禁”，未落地）。新注释写的是拍板后的目标行为，非本单引入，不重复登记 |
| `BaseType` / `NewHead` | 具体 deferred 清单（`heap dyn` / `heap fn`；`gc / shared / handle / arena`）→ “部分组合与构造器 deferred” | ⚠️ 旧清单已过时（实测 `dyn Tr`、`heap dyn Tr` 均零诊断解析），新写法变得笼统但不错；属 [`D162`](../ledger/compiler.md#d162) 范围 |
| `AnnotatedStmt` | “语句级 @safe” → “语句级属性，如 @safe” | ✅ 产生式本身是 `Attribute`，附着范围由 `R16` 登记表决定 |
| `PostfixOp` | “显式标量转换，MVP core/01 §2 强制” → “R02 §1” | ✅ `core/01 §2` 是序列类型，旧引用本来就错；`R02 §1` 才是“标量类型与数值转换” |

## 7. 留出探针

本单只新建文档、不碰编译器 / 运行时 / 标准库，五维留出探针（本地、成员导入、模块限定、同名异源、配对 `.jni`/`.jn`）不适用。代替做法是 §4 的机读对拍撤回变异，加上 §6 对 `delegate`、`i128`、`dyn` 的真实 CLI 探测（临时文件放在 `/tmp/acc_sc4/`，已清理）。

## 需留意事项（告知）

1. **`R17` 805 条 D1 按 `Q1 = A` 保留**：全部在 4 对自动回填标记内，标记外 D1=0；由 `Spec-Clean-Cutover` 按 `SC0-Q7 = A` 刷新 `library/builtin/*.jni` 的 `spec` 后清零。
2. **任务日志自报的 `R14` 差异数字不准**：`OPERATOR_LEVELS` 的 `note` 实际有 **7** 级不同（0 起下标 `[1,2,3,6,8,9,11]`），不是 3 级；产生式注释实际有 **46** 条不同，不是 14 条。都是体例卡要求的清理，不改语法。但切流单跑 `grammar-sync` 时，`jenny_grammar.spec.ts` 会出现 7 条 `note` 字符串变化，应按这个数字验真（已在临时副本预演确认，其余生成物只差 sha 头行）。
3. **`R14` `ScalarType` 注释写“受 E0109 门禁”，但编译器当前不拦 `i128` / `u128` / `f16`**：这是已登记、已拍板的 `D161`，`R14` 写的是目标行为；`D161` 落地前规范与编译器在这一点上仍不一致。
4. **`R14` 仍带少量过时的 deferred 注释**（如 `BaseType` 的“栈借用 dyn / mut dyn：deferred”，实测 `dyn` 已放开），`§1.2` 正文已正确去掉 `dyn`，与注释不一致；建议 `D162` 落地时改以 `R14` 为对象。
5. **`C02` 把待拍板项里的 `raw T?` 改写为 `raw? T`**（§B.1 表与附录 A 第 8 条）：与 `P-27` 之后的拼写口径（`heap? T` 为可空引用、`heap T?` 为指向可空值）以及 `P-02` 提案用法一致，原意“可空裸指针”不变；仍是 `🔬` 待拍板项。
6. **`C01 §5.1` 只保留并发扩展行**，同步基例（旧表第 1–6、8、9、11、12 行）指向尚未落盘的 `R06 §6.1`：`Spec-Clean-2` 必须完整承接这些行，否则切流后会丢规则（并存期旧 `next/02` 仍在，不影响现状）。
7. **`R15` / `R16` 中指向 `R01`–`R13` 的二级节号**（如 `R11 §4.2`、`R12 §5.3`、`R03 §3.2`）目前无法验真，要等后续三单落盘后由全仓 D1 校验兜底。
8. 本单无新登记台账、无顺手修复、无提案状态变更。

## 流程摩擦

无。（交接单未点名台账条目、未落地提案，台账与提案状态收尾不适用，未做改动。）
