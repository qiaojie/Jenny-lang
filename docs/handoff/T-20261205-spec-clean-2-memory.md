# T-20261205-spec-clean-2-memory：`Spec-Clean-2`——第二篇所有权与内存模型正式章（`R06`–`R09`）净版誊写

- **来自 / 交给：** agy-acceptance（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，串行批次 [`B-20261205-spec-clean-rewrite`](../orchestrator/batches/B-20261205-spec-clean-rewrite/plan.md) **第 2 单**（依赖 `T-20261205-spec-clean-4-registries-candidates` 合入后启动，届时 `R14`–`R17` 与 `C01`–`C02` 已落盘），**不跑第 0 步（`step0_required: false`）**。
- **所属方案：** [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §2.2、§3.2、§3.4、§3.5、§3.7、§3.13（`§5` & `§7.2` 同步现行节选）、§4、§5.1、§7（2026-12-05 用户拍板 `SC0-Q1`～`SC0-Q7` 全选 A）。
- **分支和起点：** 编排器从最新 `origin/develop`（含 `Spec-Clean-4`）创建 `orch/T-20261205-spec-clean-2-memory`。
- **工作位置：** 独立 worktree，不碰主工作区。
- **结构设计卡：** 不适用（共用已验收并拍板的 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md)；任务日志须放双向链接与空 `impact-predict` 清单）。
- **规范变更级别：** 纯重排誊写 + 2 处 `G-05` 示例块拆清（仅新建 `docs/design/specs/reference/06`～`09_*.md` 4 份文档；旧目录、`archive/`、编译器源码、生成物、台账、`library/` 均严格零改动）。
- **落地的提案：** 无。
- **台账：** 推进 `G-05`（拆清 `core/02:430` 与 `core/03:247` 两处混写块；本单不修改台账，留第 4 单统一关闭）。

## 用户已定（已拍板约束，勿重复列为待裁定）

1. **`SC0-Q1 = A` & `SC0-Q2 = A`**：本单新建 `R06`–`R09` 四份正式章；将 `next/02 §5.1`（`Send`/`Sync` 封闭判定基例）、`§5.2`（全局 `static` `E0704`）与 `§7.2`（`ThreadLocal<T>` 禁域绑定 `E0713`）的 `v0.2` 现行条款提炼迁入 **`R06 §6`**，消除正式规范反向依赖候选卷 `C01` 的倒挂。
2. **`SC0-Q5 = A`**：彻底拆分 `core/02:430`（§5 正反例语料）与 `core/03:247`（§4 正反例语料）两处 `✅`/`❌` 混写块为独立 `jenny` 正例与逐码 `jenny expect=CODE` 反例，同时补桩正式化 `core/02 §4.5` 等片段，达成 `R06`–`R09` 全部 4 章 `D1=D3=D3f=D5=0`。
3. **并存期跨章链接口径**：引用本单内 `R06`–`R09` 及已落地的 `R14`–`R17`、`C01`–`C02` 使用标准相对 Markdown 链接；引用尚未落盘的 `R01`–`R05`、`R10`–`R13` 时**一律写纯短代号文本**（如 `` `R02 §6` ``、`` `R11 §4` ``），严禁写出尚不存在的相对文件路径。
4. **严禁重编与严禁改义红线**：根公理 $\Omega_1$–$\Omega_4$ / $\Omega_{\text{strat}}$、工作公理 **`A1`–`A16`**、存储类别卡片 **17 行序号**、联合接口表 `A.0`–`A.6` 严禁重编或遗漏；严禁私自改变任何语言规则或替开放台账（`G-38`/`G-47`/`G-53`/`G-54`）拍板；严禁正文大段回链 `archive/`。

## 1. 必读

- 权威蓝图与体例卡：[`docs/plan/archive/spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md)（§2.2、§3.2、§3.4、§3.5、§3.7、§3.13 `§5`/`§7.2`、§4、§5.1、§7）
- 本单对应源卷（只读参照，严禁修改）：
  - `docs/design/specs/core/00_memory_model.md`（全卷）
  - `docs/design/specs/next/02_concurrency_and_fiber.md`（仅 `§5.1`、`§5.2`、`§7.2` 现行条款）
  - `docs/design/specs/core/05_storage_classes.md`（全卷）
  - `docs/design/specs/core/02_ownership_and_borrowing.md`（全卷）
  - `docs/design/specs/core/03_views_and_origin.md`（全卷）

## 2. 要做什么

严格按 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §3 映射表与 §4 体例卡，新建以下 **4 份正式章**：

1. **`docs/design/specs/reference/06_memory_model_and_axioms.md`（`R06`：内存模型总纲、公理层与联合接口表）**：
   - 完整承接 `core/00` §1–§8、§9.3（核心仲裁原则与重绘为 `R06`–`R13` 新章依赖图）、§10（基本概念、$\Omega_1$–$\Omega_4$、$\Omega_{\text{strat}}$、象限）、§11（工作公理 **`A1`–`A16`**，含 `A10` `rc_only` Release 受控例外明文）、§12（三张规则归属总表更新为新短代号）与 `附录 D`（更名 **`R06 附录 A`**，`A.0`–`A.6` 联合接口表零漏行，清除旧 `memory/draft/` 过程引用）；
   - 按 `SC0-Q2 = A` 在 `R06 §6` 合并 `core/00 §7.1` 与从 `next/02 §5.1`/`§5.2`/`§7.2` 提炼的现行 `Send`/`Sync` 封闭判定表、全局 `static` `E0704` 与 `ThreadLocal<T>` `E0713`；`core/00 §7.2`（`v0.4` 同步三层诊断）精简为指向 `[C01 §8](../candidate/01_concurrency_and_fiber.md)` 的接口概述；
   - 剥离 `core/00 §9.1`–`§9.2`、`附录 A`、`附录 B`（核实所有 `🔬` 与删除线清理归零，消除全部 D5）；确保已清理的“冻结 `Vec`”与退役 `W0204` 不回流。
2. **`docs/design/specs/reference/07_storage_classes.md`（`R07`：存储类别定义语义卡片与白盒写原语）**：
   - 完整承接 `core/05` 全卷 §1–§12（17 行卡片模板 + 9 类存储卡片 + 2 类槽卡片 + F-4 白盒写原语封闭清单与 `std` 白盒足迹）；
   - **必核红线**：17 行卡片行序零变动；**`R07 §7` 托管堆卡片第 6 行（`KA` 保活）与第 7 行（`KB` 访问登记）严格不写反**；`R07 §3`（异步帧）、`§10`（外来内存）、`§11`（`FiberLocal`）保留完整卡片并标明对接 `C01`/`C02` 版本边界；全部跨卷引用更新为新短代号。
3. **`docs/design/specs/reference/08_ownership_and_borrowing.md`（`R08`：所有权、参数三态、σ 状态机与借用绑定演算）**：
   - 完整承接 `core/02` §1–§5（类型特征四分法含 `G-32`、参数三态含 `§2.2.1 new` / `§2.3.1 *e` / `W0305` / `E0215` / `§2.5` 接收者 `E0216` 唯一例外 / `P-38` `mut []T` & `mut dyn`、σ 五态与 LIFO 两阶段析构、`E0214` 位置级三类位置、`drop x` 与析构钩子、`PlaceCall` 含 `G-39`/`G-50`、借用绑定演算含 `P-29` 解构与 `§4.7` 借用区间表单一出处）；
   - 全部括号/脚注边界规则扶正为一等明文；核实 `core/02 附录 A` 中有效判据（如调用点回撤条件）不流失后再剥离 `附录 A`/`B`；
   - **清零 `G-05` 与 `D3f`**：拆分原 `core/02:430` 混写块为独立 `jenny` 正例与 `jenny expect=CODE` 反例，补桩正式化 `§4.5` 片段。
4. **`docs/design/specs/reference/09_views_and_origin.md`（`R09`：视图、Origin 溯源演算与两层视图流摘要）**：
   - 完整承接 `core/03` §1–§5（`IsView`/`IsExclusiveView`、`Origin(e)` 归纳方程含 `P-25`/`P-37` `!ro`/`!ef`/`P-38` `Origin`+`Loan`、五条静态封锁公理拆为 `§3.1`–`§3.6` 消除 `3.3a` 补丁号、两层视图流摘要 `FlowImpl`/`FlowContract` 独立为 `§4.1`–`§4.2`、与 `R08` 边界于 `§5.1`）；
   - 将原卷两个 `## 附录 B` 合并为唯一 **`R09 附录 A`**（以修订版 `B′.1`–`B′.3` 为主体，保留旧 `B.4` 未被覆盖的 `from` 第二动机判据）；剥离 `附录 A`；
   - **清零 `G-05` 与 `D3f`**：拆分原 `core/03:247` 混写块为独立 `jenny` 正例与 `jenny expect=CODE` 反例。

## 3. 不做什么

- **严禁修改**任何旧规范卷（`core/`、`surface/`、`next/`、`specs/README.md`）、`archive/`、已落地的 `R14`–`R17`/`C01`–`C02`、编译器源码、生成物、台账或 `library/`；
- 不新建 `R01`–`R05`、`R10`–`R13`。

## 4. 完成标准

1. **单章零债机检（4 章全过）**：对 `R06`–`R09` 逐章运行：
   ```bash
   cd compiler && node tools/spec_audit.ts --check-file ../docs/design/specs/reference/<章>.md --zero-debt
   ```
   每章退出码均为 `0`（`D1=D3=D3f=D5=0`），且不存在任何 `✅`/`❌` 混写块或 `~~...~~` 删除线。
2. **诊断码与 `@属性` 补盲扫检**：用只读 Node 命令调用 `scanSpecDocs` / `scanSpecAttributes` 扫检 `R06`–`R09`，确认 0 未登记诊断码、0 错全名、0 未登记 `@属性`。
3. **文档链接与编排预检**：
   - 任务日志含与 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) 双向链接及空 `impact-predict` 代码块；
   - `node compiler/tools/docs_audit.ts --all` 退出码 `0`（0 新增失效链接）；
   - `node tools/preflight.ts --task T-20261205-spec-clean-2-memory --base origin/develop` 退出码 `0`（`impact_scan` 0 变化）；
   - `cd compiler && node tools/regress.ts` 与 `--catalog` 全部通过。
4. **闭环**：补齐任务日志（含逐节勾单、`## 需留意事项（告知）`、`## 流程摩擦`）并在文末追加 `## 完成情况汇总`。

## 验收线核查要点（给独立验收）

- **1:1 防漏与红线核查**：逐行对照 [`spec_clean_outline_and_mapping.md`](../plan/archive/spec_clean_outline_and_mapping.md) §3.2、§3.4、§3.5、§3.7 及 §3.13（`§5`/`§7.2`），重点核查：`A1`–`A16` 零重编、`R06 附录 A` 零漏行、`R07` 17 行卡片行序与 `KA`/`KB` 不写反、`core/00 §7.1`/`§7.2` 与 `next/02 §5`/`§7.2` 融合完整性、`R09 附录 A` 保留 `from` 第二动机判据；
- **零债与示例核查**：在导出副本对 `R06`–`R09` 逐章重跑 `--check-file --zero-debt` 及诊断/属性扫检，确认原 `core/02:430` 与 `core/03:247` 混写块拆清且反例块 `expect=` 精准覆盖原规则。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **执行方**：`agy-code`（实施线，编码）
- **规范提交**：`abae72aa`（新建 `docs/design/specs/reference/06`–`09_*.md` 4 份正式章，2,406 行 / 301,527 字节；旧规范卷、`R14`–`R17`/`C01`–`C02`、编译器源码、生成物、`library/` 与台账严格零改动）
- **任务日志**：[`docs/log/tasks/T-20261205-spec-clean-2-memory.md`](../log/tasks/T-20261205-spec-clean-2-memory.md)
- **自检实测**：
  - 单章零债机检（`R06`–`R09` 逐章 `--check-file --zero-debt`）：**4 / 4 退出码 `0`**，每章均为 `D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`；`R08` 拆清原 `core/02:430` 混写块与 `§4.5` 为 2 正例 + 16 独立 `expect=` 反例，`R09` 拆清原 `core/03:247` 混写块为 1 正例 + 8 独立 `expect=` 反例；
  - 诊断码与 `@属性` 补盲扫检（`scanSpecDocs` / `scanSpecAttributes` 对照新 `R15`/`R16` 与旧 `next/08`/`next/09`）：**0 未登记诊断码、0 错全名、0 未登记 `@属性`**；
  - 卫生与红线核对：0 删除线、0 混写块、0 处回链 `archive/` 或 `memory/draft/`、`A1`–`A16` 零重编、`R06 附录 A` `A.0`–`A.6` 零漏行、`R07` 17 行卡片行序完整且 `§7` 第 6 行 `KA` / 第 7 行 `KB` 准确；
  - `node compiler/tools/docs_audit.ts --all`：退出码 `0`（核心文档 228 文件 `0` 失效链接，新建 4 章 `0` 失效链接）；
  - 实施期回归：`cd compiler && node tools/regress.ts` **`46 / 46` 通过**（483.3 秒），`--catalog` **314 / 314 一致**；
  - `node tools/preflight.ts --task T-20261205-spec-clean-2-memory --base develop`：随日志与汇总提交后在干净提交态复验确认退出码 `0`。

---

## 验收结论

- **结论：** 退回返工
- **验收方**：`claude-acceptance`，报告 [`2026-12-05_spec_clean_2_memory_acceptance.md`](../tests/2026-12-05_spec_clean_2_memory_acceptance.md)（验收对象 `1a36afa5`）
- **合格部分**：4 章 `--check-file --zero-debt` 复测均为 0；`A1`–`A16` 零重编；`R06 附录 A` 零漏行；`R07` 17 行行序与 `KA`/`KB` 次序正确；`R09 附录 A` 保留 `from` 第二动机；`R07 §6` 按已拍板的 `P-38` Q13 同步有依据；跨章引用补核 429 处，失效 0。
- **返工清单**（均为本单范围内的局部文字修正）：
  1. **`R06 §6.2` 全局共享 `static` 行照 `next/02 §5.2` 原义誊写**：只允许 `ThreadLocal<T>`（同步基线），并发下另允许 `shared(mode) T`、`FiberLocal<T>`；删去“与编译期常量静态”；括注恢复为“普通标量常量请改用 `const`”。编译器对 `static LIMIT: i64 = 10` 报 `E0704`。`R06 §1`/`§4.1`、`R07 §9` 里照抄的“常量”措辞**本轮不动**，留待新登记的 `G-56` 裁定。
  2. **替换 `R09 §5.2.7` 的空洞反例**：现示例的 `E0202` 来自窄化锁（删掉视图 `sv` 后照样报 `__narrow_0` 冻结），没测到路径级视图冻结。改用不经窄化的写法（例如字段 `ptr: heap String`，`val sv: str = holder.ptr.as_str()` 后写 `holder.ptr = new heap String.from_str("x")`，再用 `sv`），并自验：删掉 `sv` 后零诊断。
  3. **任务日志补披露**：在“需留意事项（告知）”逐条列出 `R08 §5` 改写的源示例（`p_opt ?? make_node()` 改 `.take() ??`、`s_opt ?? ""` 改 `enum` 的 `own` 模式、`vs.get(i)` 改 `vs[0]`、窄化区 `p_opt = null` 改赋新节点、去掉模式里的 `val`）和 `R07` 第 15 行增补的诊断码，引用 `G-56`/`G-57`；删除或更正“誊写期间未发现新的跨卷实质语义矛盾”。
  4. （建议）`R06 §6.1` 泛型约束段“`E0704`（或对应泛型约束错 `E0515`）”这种两可写法，改成单一结论，或回到源卷“违反报在实例化点”的不点码写法（实测 `T: Send` 实例化违例报 `E0515`）。
- **新登记台账**（基线既有，不计本单缺陷）：[`G-56`](../ledger/spec_gap_ledger.md)（全局 `static` 能否放常量：`core/00`/`core/05` 与 `next/02 §5.2` 及编译器矛盾）、[`G-57`](../ledger/spec_gap_ledger.md)（`heap? T ?? default` 空位特例编译器未实现；归 `Spec-Clean-1` 的 `R02 §6`）。

---

## 完成情况汇总（返工）

- **状态**：🔎 自检通过，待独立验收
- **执行方**：`agy-code`（实施线，返工）
- **返工规范提交**：`e916e42b`（局部文字修正，根本解决；修正后 4 份正式章合计 2,403 行 / 301,346 字节）
- **逐项返工处置**：
  1. **`R06 §6.2` 全局共享 `static` 行**：严格按 `next/02 §5.2` 原义改写——同步基线仅允许 `ThreadLocal<T>`，并发下另允许 `shared(mode) T` 与 `FiberLocal<T>`，删去“与编译期常量静态”，违者列恢复为“`E0704` / `E0713`（普通标量常量请改用 `const`）”；`R06 §1`/`§4.1` 与 `R07 §9` 的既有“常量”措辞按要求不动，留待 [`G-56`](../ledger/spec_gap_ledger.md) 裁定；
  2. **`R09 §5.2.7` 非空洞路径冻结反例**：改用非空字段 `ptr: heap String`，不经窄化取 `val sv: str = holder.ptr.as_str()` 后覆写 `holder.ptr = new heap String.from_str("x")` 并使用 `sv`；撤回变异实测原代码精准报 `E0202_VIEW_INVALIDATION`（“位置 `holder.ptr` 被绑定 `sv` 冻结”），删去 `sv` 行与使用后实得 `[]`（0 诊断）；
  3. **任务日志补披露**：在 [`T-20261205-spec-clean-2-memory.md`](../log/tasks/T-20261205-spec-clean-2-memory.md) 更正“未发现新的跨卷实质语义矛盾”的表述，于“## 需留意事项（告知）”逐条披露 `R08 §5` 全部 5 处源示例改写、`R07` 第 15 行增补诊断码及其余有依据措辞补齐，并准确引用 [`G-56`](../ledger/spec_gap_ledger.md) / [`G-57`](../ledger/spec_gap_ledger.md)；
  4. **`R06 §6.1` 泛型约束段（建议项）**：还原为源卷“约束检查在泛型实例化点执行，违反报在实例化点”的不点码写法，消除两可措辞。
- **返工自检实测**：
  - `R06`–`R09` 逐章 `--check-file --zero-debt`：**4 / 4 退出码 `0`**（全为 `D1=0, D2=0, D3=0, D3f=0, D4=0, D5=0`）；
  - 诊断码与 `@属性` 补盲扫检（对照新 `R15`/`R16` 与旧 `next/08`/`next/09`）：**0 未登记码、0 错全名、0 未登记 `@属性`**；
  - `node compiler/tools/docs_audit.ts --all`：退出码 `0`（核心文档 228 文件 `0` 失效链接）；
  - 实施期回归：`cd compiler && node tools/regress.ts` **`46 / 46` 通过**（470.8 秒），`--catalog` **314 / 314 一致**；
  - `node tools/preflight.ts --task T-20261205-spec-clean-2-memory --base develop`：随本汇总提交后在干净提交态复验确认退出码 `0`。

---

## 复核结论

- **结论：** 已验收
- **验收方**：`claude-acceptance`，报告 [`2026-12-05_spec_clean_2_memory_acceptance_rework.md`](../tests/2026-12-05_spec_clean_2_memory_acceptance_rework.md)（验收对象 `db69b112`，返工规范提交 `e916e42b`）
- **返工核对**：4 项全部到位。① `R06 §6.2` 全局共享 `static` 行已照 `next/02 §5.2` 原义恢复，与编译器（`static` 标量报 `E0704`）一致；② `R09 §5.2.7` 换成不经窄化的路径冻结反例，报 `E0202`（被绑定 `sv` 冻结），删掉 `sv` 后零诊断；③ 任务日志已补披露 `R08 §5` 的 5 处示例改写、`R07` 第 15 行增补码与 `G-56`/`G-57`；④ `R06 §6.1` 泛型约束段已回到不点码写法。
- **复测**：4 章 `--zero-debt` 全 0；主控 `regress --full --with-cli` 46/46，`impact_scan` 预测外变化 0。
- **台账**：`G-05` 追加 `Spec-Clean-2` 阶段已验收记录（整条仍待 `Spec-Clean-1` 与第 4 单后关闭）；`G-56`、`G-57`（基线既有）仍开放待用户裁定，其中 `G-57` 须在 `Spec-Clean-1` 誊写 `R02 §6` 前裁定。
