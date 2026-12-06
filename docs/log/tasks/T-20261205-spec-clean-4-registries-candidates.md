# 任务日志：T-20261205-spec-clean-4-registries-candidates

- **任务**：`Spec-Clean-4`——第四篇机读真值源章（`R14`–`R17`）与远期候选卷（`C01`–`C02`）净版誊写
- **执行方**：`agy-code`（实施线，编码）
- **状态**：🔎 自检通过，待独立验收
- **工作分支**：`orch/T-20261205-spec-clean-4-registries-candidates`（对照基准：`develop` / `origin/develop` @ `20575544`）
- **权威方案与双向链接**：[`docs/plan/archive/spec_clean_outline_and_mapping.md`](../../plan/archive/spec_clean_outline_and_mapping.md)（`SC0-Q1`～`SC0-Q7` 全选 A）↔ 本任务日志 ↔ [`docs/handoff/T-20261205-spec-clean-4-registries-candidates.md`](../../handoff/T-20261205-spec-clean-4-registries-candidates.md)
- **本单人类决策**：[`Q1`（范围变更，选 A）](../../orchestrator/batches/B-20261205-spec-clean-rewrite/decisions/T-20261205-spec-clean-4-registries-candidates_Q1.md)——维持 `SC0-Q7 = A` 与零改源码/蓝图隔离，`R17` 改验 `--check-file --json` 满足 `D3=D3f=D5=0` 且标记外 `D1=0`（805 条标记内旧卷引用留第 4 单刷新）+ `backfillNext10Doc` 字节级一致；明确 `R14` §1.5 说明列与附录 A EBNF 注释中的旧卷号更新为 `Rxx §y` / `C01 §y`
- **台账**：无需更新台账（`G-05` / `G-55` 留第 4 单 `Spec-Clean-Cutover` 统一关闭；誊写中未发现源卷间新的实质语义矛盾）

```json impact-predict
{"expected_new_reject":[],"expected_new_accept":[],"expected_other_change":[]}
```

---

## 1. 做了什么

严格按照 [`spec_clean_outline_and_mapping.md`](../../plan/archive/spec_clean_outline_and_mapping.md) §1.2（`MC-1`–`MC-4`）、§2.2、§3.11/§3.13/§3.14/§3.17/§3.19–§3.21、§4 体例卡与决策单 `Q1 = A`，在全新目录 `docs/design/specs/reference/` 与 `docs/design/specs/candidate/` 新建 6 份净版规范文档（旧 `core/`、`surface/`、`next/`、`specs/README.md`、`archive/`、编译器源码、生成物、`library/`、`tools/` 与台账严格零改动）：

| 短代号 | 新建文件路径 | 行数 | 字节数 | 承接来源与核心要点 |
| :---: | :--- | ---: | ---: | :--- |
| **`R14`** | [`docs/design/specs/reference/14_grammar_reference.md`](../../design/specs/reference/14_grammar_reference.md) | 385 | 36,365 | 承接 `next/00` §1.1–§1.6、附录 A 与 `surface/01` §1.2–§1.3；严守 `MC-1`（`### 1.2` 共 49 关键字保序、`### 1.5` 14 级优先级表保序含 `.await (deferred)`、`## 附录 A` 144 条产生式与 8 段横幅及全部 `deferred` 注释）；完整落入 `next/00 附录 B.2 第 7 条` 全部 4 项解析消歧规则（含块尾值 × ASI 显式 `;` 才贬为语句）于 `§1.4.1`；按 `Q1 = A` 清洗 `§1.5` 说明列 3 处与 EBNF 注释 14 处旧卷号；清洗 `§1.6` 第 5 条“待裁定”改为指向活跃提案 `P-06` |
| **`R15`** | [`docs/design/specs/reference/15_diagnostics_registry.md`](../../design/specs/reference/15_diagnostics_registry.md) | 258 | 71,223 | 承接 `next/08` 全卷；严守 `MC-2`（`## 2.` 6 列 144 码、`## 3.` 4 列 28 别名、`## 4.` 5 列 27 故障名零改动）；全表“定义处”与“判定”列旧卷引用更新为新短代号（修复 `surface/01 §7` → `R05 §8`、`next/01 §3.2.1` → `R03 §3.2` 等全部 4 处 D1 深层/失效引用，`EXCLUSIVE_VIOLATION` 对齐 `R09 §2、R15 §4`） |
| **`R16`** | [`docs/design/specs/reference/16_attributes_registry.md`](../../design/specs/reference/16_attributes_registry.md) | 45 | 6,931 | 承接 `next/09` 全卷；严守 `MC-3`（`## 2.` 7 列 11 属性机读字段零改动）；更新“定义处”与“参数”列新短代号（修复原 L28 两处 `next/01 §1.7` → `R03 §1.2`）；完整保留 `§3` 6 条维护规则（含 `U1` 声明/实现属性二分） |
| **`R17`** | [`docs/design/specs/reference/17_builtins_registry.md`](../../design/specs/reference/17_builtins_registry.md) | 739 | 137,621 | 承接 `next/10` 全卷；严守 `MC-4`（完整保留 4 对 `<!-- BUILTIN_*_START/END -->` 标记）；标记外散文清洗并补全 `arena.jni` 提及、跨章引用改新短代号；标记内 4 张表由 `backfillNext10Doc(R17, parseBuiltinJniFiles(".."))` 生成，与当前 `library/builtin/*.jni` 字节级一致 |
| **`C01`** | [`docs/design/specs/candidate/01_concurrency_and_fiber.md`](../../design/specs/candidate/01_concurrency_and_fiber.md) | 703 | 70,631 | 承接 `next/02` 全卷（剥离历史附录 A，`附录 B`/`C` 顺延为 `附录 A`/`B`；按 `SC0-Q2 = A` 在 `§5`/`§7.2` 仅保留并发类型扩展行与三分对比并锚定 `R06 §6`）+ 按 `SC0-Q3 = A` 在 `§1.6` 完整承接 `next/03 §3.3` 异步续体帧 GC 根枚举协议（含冷纤程登记、`ACTION_CANCEL` 逐字段先析构后摘根、状态感知追踪）；保留候选（`v0.4`）成熟度与所有 L2“目标值（待实测）” |
| **`C02`** | [`docs/design/specs/candidate/02_domain_boundary_and_ffi.md`](../../design/specs/candidate/02_domain_boundary_and_ffi.md) | 221 | 17,043 | 承接 `next/06` 全卷（`Part A`、`Part B`、`附录 A`、`附录 B`）；保持草案（`v0.3`/`v0.4`）成熟度与全部 `🔬` 标记；`附录 A` 改为本卷独立登记（不再依赖已剥离的 `core/00 附录 B`）；跨章引用更新为新短代号 |

### 逐节 1:1 覆盖防漏勾单

- [x] `next/00 §1.1` → `R14 §1.1`；`§1.2`（49 关键字 + 上下文关键字）→ `R14 §1.2`；`§1.3`（+ `surface/01 §1.3` 运算符正交）→ `R14 §1.3`；`§1.4`（+ `surface/01 §1.2` + `附录 B.2 第 7 条` 4 项解析消歧含块尾值 × ASI）→ `R14 §1.4` / `§1.4.1`；`§1.5`（14 级优先级 + `§1.5.1` `<` 消歧）→ `R14 §1.5` / `§1.5.1`；`§1.6`（6 条细则，消 D5 指 `P-06`）→ `R14 §1.6`；`附录 A`（144 产生式完整 EBNF）→ `R14 附录 A`
- [x] `next/08 §1`–`§5`（144 诊断码 / 28 别名 / 27 故障名）→ `R15 §1`–`§5`
- [x] `next/09 §1`–`§3`（11 属性 + 6 条维护规则）→ `R16 §1`–`§3`
- [x] `next/10 §0`–`§4`（4 对自动回填标记 + `arena.jni` 补漏）→ `R17 §0`–`§4`
- [x] `next/02 §0`–`§4`、`§5`（并发扩展行，同步基例锚定 `R06 §6`）、`§6`、`§7.1`、`§7.2`（三分对比，`ThreadLocal` `E0713` 锚定 `R06 §6.3`）、`§8`–`§11`、`附录 B`/`C` → `C01 §0`–`§11`、`附录 A`/`B`（剥离原 `附录 A`）
- [x] `next/03 §3.3`（异步续体帧 5 条 GC 根枚举耦合协议）→ `C01 §1.6`
- [x] `next/06 Part A`（`A.0`–`A.6`）、`Part B`（`B.1`–`B.5`）、`附录 A`（独立化）、`附录 B` → `C02 Part A`、`Part B`、`附录 A`、`附录 B`
- [x] 卫生红线：6 份文档 0 处回链 `docs/design/archive/`；0 处指向未落盘 `./01_*.md`–`./13_*.md` 的失效相对链接；本单未触及任何旧规范卷、编译器源码、生成物、`library/`、`tools/` 或台账。

---

## 2. 提交

- `ccd0d2f1`：`[agy-code] docs(spec): Spec-Clean-4 净版誊写——新建第四篇真值源章（R14–R17）与候选卷（C01–C02），四套解析器 0 违规等价、R14–R16 零债通过、regress 46/46`（新建上述 6 份规范文档，2,351 行 / 339,814 字节）

---

## 3. 验证（全部为实测结果）

1. **单章零债机检（`R14`–`R16` 零债全过；`R17` 按 `Q1 = A` 验真通过）**：
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/14_grammar_reference.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D5=0`；信息级 `D4=2`，均为 `§1.3` 禁用语法清单提及 `view struct` / `#if`）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/15_diagnostics_registry.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D5=0`；信息级 `D4=1`，为退役别名 `E0202_ARENA_INVALIDATION` 提及 `reset()`）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/16_attributes_registry.md --zero-debt`：退出码 `0`（`D1=0, D2=0, D3=0, D3f=0, D5=0`；信息级 `D4=1`，为 `@builtin` `ret_view="none"` 参数说明）；
   - `cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/17_builtins_registry.md --json`（按 `Q1 = A`）：`D3=0, D3f=0, D5=0`，标记外散文 `D1=0`，失效相对链接 `0`；全部 805 条 `D1` 均位于 4 对 `<!-- BUILTIN_*_START/END -->` 自动回填表格内（源于未修改的 `library/builtin/*.jni` `spec` 字段，留第 4 单按 `SC0-Q7 = A` 统一刷新）；
   - `C01` / `C02` 附查：`--check-file --json` 均 `D1=0`（0 失效相对链接、0 旧卷残留引用）。
2. **四套机读解析器干跑对拍（0 违规、逻辑数据结构 100% 等价）**：
   - `R14`（`ebnf_sync.ts` `analyzeSpec`）：`violations = []`，49 关键字完全相等（`true`），14 级优先级（除按 `Q1 = A` 更新 3 处 `note` 跨章引文外）完全相等（`true`），144 条产生式（除按 `Q1 = A` 更新 14 处注释跨章引文外）完全相等（`true`）；
   - `R15`（`diagnostics/registry_sync.ts` `parseRegistry`）：`violations = []`，144 码（码号/全名/级别/状态）、28 别名、27 故障名（名/级别/状态）与旧 `next/08` 100% 相等；
   - `R16`（`attributes/registry_sync.ts` `parseAttrRegistry`）：`violations = []`，11 属性全部机读字段（除 `definedAt` 更新为新短代号外）与旧 `next/09` 100% 相等；
   - `R17`（`sema/builtin_sync.ts` `backfillNext10Doc`）：`parseBuiltinJniFiles("..")` `violations = []`（72 类 / 5 错误 / 44 常量 / 551 方法），`backfillNext10Doc(R17, reg) === R17` 为 `true`（字节级一致）。
3. **诊断码与 `@属性` 补盲扫检**：
   - `scanSpecDocs` 扫检新建文档（分别对照新 `R15` 与旧 `next/08`）：`0` 未登记码、`0` 错全名；
   - `scanSpecAttributes` 扫检全部 6 份新建文档（分别对照新 `R16` 与旧 `next/09`）：`0` 未登记 `@属性`。
4. **文档链接与实施期回归**：
   - `node compiler/tools/docs_audit.ts --all`：退出码 `0`（核心文档 228 个文件 `0` 失效链接，本单 6 份新文件 `0` 失效链接）；
   - `cd compiler && node tools/regress.ts`：退出码 `0`，**`46 / 46` 项全部通过**（总耗时 478.4 秒；`E1`–`E3`、`E15`、`E26` 均 0 漂移）；
   - `cd compiler && node tools/regress.ts --catalog`：退出码 `0`，出处 `314` 个 ID 与清单 `314` 个 ID 一致。
   - `preflight.ts`：待本日志与交接单汇总提交后在干净提交态复跑确认退出码 `0`。

---

## 4. 没做 / 交接

- 按交接单范围，本单不新建 `R01`–`R13`（分属同批后续第 2–4 单 `Spec-Clean-2` / `1` / `3`），不修改旧规范卷、编译器源码、生成物、`library/builtin/*.jni`、`tools/` 或台账。
- 第 4 单 `Spec-Clean-Cutover` 切流时需按 `SC0-Q7 = A` 统一刷新 `library/builtin/*.jni` 的 `spec = "..."` 字段并重跑 `builtin-sync`，以清零 `R17` 标记内的 805 处旧卷引用。

---

## 需留意事项（告知）

1. **决策 `Q1 = A` 落地口径**：`R17` 四对自动回填标记内当前保留由未修改 `library/builtin/*.jni` 生成的 805 处旧卷 `spec` 引用（标记外 `D1=0`、`D3=D3f=D5=0` 且 `backfillNext10Doc` 字节级一致），待 `Spec-Clean-Cutover` 按 `SC0-Q7 = A` 刷新 `.jni` 元数据后全仓 `ZERO_DEBT_VOLUMES` 归零；`R14` 已按 `Q1 = A` 同步更新 `§1.5` 说明列（3 处）与附录 A EBNF 注释（14 处）中的旧卷引用为 `Rxx §y` / `C01 §y`，切流后 `jenny_grammar.spec.ts` 中 `OPERATOR_LEVELS[2,3,9].note` 字符串将随之刷新为新短代号（所有关键字、运算符、优先级、结合律与 144 条产生式逻辑零变化）。
2. **`ebnf_sync.ts` 子串定位提醒**：`compiler/src/grammar/ebnf_sync.ts` 的 `extractSection` 与 `extractEbnfBlock` 使用无行首锚定的 `doc.indexOf("### 1.2")` / `indexOf("### 1.5")` / `indexOf("## 附录 A")`；`R14` 卷首引文已避免写出带 `#` 的字面标题前缀（改写 `§1.2` / `§1.5` / `附录 A`），后续维护 `R14` 卷首时需注意保持该写法以免抢占匹配。

---

## 流程摩擦

1. **交接单 §4.1 与 §2.4/§3/§4.2 存在口径冲突**：交接单 §4.1 要求 `R17` 在不改 `library/builtin/*.jni` 与 `compiler/tools/spec_audit.ts` 的前提下以 `spec_audit.ts --check-file --zero-debt` 退出码 `0` 通过，与 §2.4/§4.2 要求标记内表格与当前 `backfillNext10Doc` 字节级一致（含 805 处旧卷 `spec` 字符串，单文件模式下必触发 D1 退出码 `1`）互斥；已于首轮提请 `NEED_HUMAN` 并由用户拍板决策 `Q1 = A` 明确并存期验真口径后完成本单。
