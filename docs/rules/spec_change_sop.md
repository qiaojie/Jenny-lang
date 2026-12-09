# 规范变更 SOP

> **何时读**：添加或修改语言规则、文法、诊断码、属性、内建，或修复规范缺陷时。
> **状态**：📋 草案（2026-11-03），下一次规范变更试行，复盘后定稿。
> **编号**：§3 的第 1–5 步沿用原 `AGENTS.md` §3.3 的条号，历史文档里的“AGENTS §3.3 第 N 条”就是这里的第 N 步。
> **关系**：语言规则本身看规范（[入口](../design/specs/README.md)）；实施走 [`implementation_sop.md`](./implementation_sop.md)；提交格式看 [`git_commit.md`](./git_commit.md)。

---

## 1. 先定级别

| 级别 | 例子 | 怎么走 |
| :--- | :--- | :--- |
| **A 语言变更** | 新语法、新语义、改公理、放宽或收紧规则、新内建能力 | 全流程：§3 第 1–5 步 |
| **B 规范缺陷** | 卷间矛盾、规则漏写、示例违规、规范和编译器不一致 | 登记到计划或日志，写明影响，**请用户裁定后**按 §3 第 3–5 步落地 |
| **C 文字修订** | 错别字、失效链接、不改变含义的措辞 | 直接改，提交 `docs(spec)` |

拿不准就按高一级走。规范之间、规范与编译器之间的矛盾不要自行择一。

## 2. 真值源和生成物

新增内容**先登记再使用**，生成物不手改。下列命令都在 `compiler/` 下运行：

| 内容 | 真值源 | 生成 | 校验 |
| :--- | :--- | :--- | :--- |
| 关键字、优先级、文法 | [`R14`（`reference/14`）](../design/specs/reference/14_grammar_reference.md) §1.2、§1.5、附录 A | `node src/jenny.ts grammar-sync` | `grammar-check` |
| 诊断码 | [`R15`（`reference/15`）](../design/specs/reference/15_diagnostics_registry.md) | `diag-sync` | `diag-check` |
| 属性 | [`R16`（`reference/16`）](../design/specs/reference/16_attributes_registry.md) | `attr-sync` | `attr-check` |
| 内建类型、错误、常量、方法 | [`library/builtin/*.jni`](../../library/builtin/)（[`R17`](../design/specs/reference/17_builtins_registry.md) 起止标记内汇总表与 `builtins.gen.ts` 为生成物） | `builtin-sync` | `builtin-check` |

## 3. 流程

### 第 1 步：提案

提案写在 [`docs/design/specs/proposal/`](../design/specs/proposal/README.md)，编号 `P-NN`，并登记到该目录的总表。提案要写明：

1. **动机：** 解决什么问题，现状的实测结果。
2. **取舍：** 对 A（心智负担）、B（形式化安全）、C（零成本）三者的取舍（[`lessons.md`](./lessons.md) 第 1 条）。
3. **语义和推演：** 规则写全；碰 L0 的要有纸面推演。
4. **正反例表：** 每行写“现状（检查器 / `jrt`）”和“落地后（检查器 / `jrt`）”，现状要实测。
5. **落地触点清单：** 逐项列出受影响的规范卷、真值源、生成物、编译器、语料和诊断文案。
6. **实施拆分：** 要不要分步，每步进哪个切片，依赖什么。
7. **回测反查：** 按[回测清单](../design/specs/tests/regression_catalog.md) §2 反查到的公理和用例。
8. **待裁定项：** 一次列完，每项给出建议。

**新增类型构造器或存储域的提案**（如 `handle`、`arena`、`gc`）另须在提案或目标规范卷正文给出下列**四张正交微矩阵**，每张无空白格，并写明 `jrt` 怎样独立检出每类违例（这里只规定“必须有”，矩阵内容写在提案或规范正文）：

1. 新构造器 × 参数三态（只读、`mut`、`own`）× 方法接收者自动脱壳；
2. 新构造器 × 可空提升（`T → T?`）、错误传播（`!`、`?`、`catch`）、`dyn` 擦除、泛型约束与特化 `impl`；
3. 新构造器 × 模式借用绑定、窄化锁、块出口寿命归属（`Locals(B)`）；
4. 跨模块同名异源类型、类型别名展开、包内外可见性下的等价性。

门禁 `skip()` 的回收对账按 [`next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) §3.4 第 11 条执行。

### 第 2 步：评审和拍板

1. **独立评审：** 由提案作者之外的 Agent 做，对现状断言做实测。评审意见附在提案后面（附录），按 Blocker / Major / Minor 分级。
2. **修订闭环：** 每轮修订附对账表，逐项说明怎么处理。修订后做定点复核。
3. **用户拍板：** 结论写进提案的拍板结论。**评审通过只说明文本可以合入，不代表实现完成。**
4. **拍板前：** 不改现行规范，新写法不写进现行示例。
5. **边界预扫（带四张微矩阵的提案）：** 整案拍板前（切片开工前同理），对照第 1 步的四张微矩阵和现行检查器做一次只读交叉预扫，把边界疑问合成一份集中裁定单，交用户一次拍板，不要等落卷后再变成规范缺陷。首次用于 `P-20 v3.1`（`next/05` Handle）拍板前（决策 `R6`）。

### 第 3 步：同批落地

受影响的全部规范卷、文法真值源与生成物、编译器、语料与诊断文案在同一切片内切换，不留“部分卷新、部分卷旧”的中间态。

1. **把触点清单抄进实施计划，逐项打勾。** 没做的项写进日志的交接内容，不能默认算完成。
2. **先改真值源，再 sync，再改编译器，最后改语料和文案。**
3. **分步实施时，** 只有提案明确划到后续步骤的触点可以留下，其余都属于当前步骤。
4. **规范示例要能被现行编译器解析**（[`lessons.md`](./lessons.md) 第 9 条）。
5. **形式化预言机联动（`E42`）：** 规范变更触及类型谓词或引用组合矩阵时，`regress` 的 `E42` 会显出编译器与派生向量 `formal/vectors/f1_predicates.json` 的差异。向量是派生预言机、不是真值源，处理方式二选一：
   - **有 `lake` 时同批改 `formal/`：** 改 Lean 模型后运行 `node tools/formal_check.ts sync` 重新导出向量，与生成源同批提交；`preflight` 第 9 项会按 `--mode lean` 跑 `X1`–`X5` 核验。
   - **先行合入（登记 `formal_lags`）：** 本单不改 `formal/`，或执行机没有形式化工具链时，在 [`docs/ledger/formal.md`](../ledger/formal.md) 登记一条 `FMxx`，并在 `compiler/tools/formal_diff.gaps.json` 加一条 `direction: "formal_lags"`、`owner: "FMxx"` 的豁免后先行合入，不阻塞规范与编译器的同批切换；波次出口前须清零或逐条经用户批准延期（[`acceptance_sop.md`](./acceptance_sop.md) §7）。
   - **只在 `E42` 实际报出差异时加豁免**：`formal_diff.gaps.json` 是双向棘轮，没有实际向量差异的豁免条目本身会被 `E42` 判红；预计以后才出现差异（如提案分步落地的前一步）时，只在 `formal.md` 登记 `FMxx`，等差异出现的那一单再加豁免（2026-12-09 补，`P38-1` 先例）。

   `formal/vectors/*.json` 禁止手改（`pre-commit` 钩子会拒绝只暂存向量的提交）。差异若是编译器偏离规范，按 `compiler_lags` 或本单修复处理；若是规范空白或矛盾，停下请用户裁定。分诊规则的权威来源是 [`formal_pipeline_integration_design.md`](../design/tools/formal_pipeline_integration_design.md) §3.3 与 §7 Q7。

### 第 4 步：验收

按[回测清单](../design/specs/tests/regression_catalog.md)回测，不凭印象挑用例：

- `node compiler/tools/regress.ts` 全部通过，结果与清单 §1 基线逐项一致；基线变化须在日志中说明并更新清单。
- 按清单 §2 从改动位置反查到的公理，其 §3 用例逐条回测：可执行的看脚本结果，纸面反例按原出处推导链重推；推导依据被本次改动触及的，重写推导链并在日志或推演报告中登记。
- 跨卷的大规模改写先建拼写无关的基线，迁移后做结构差分，差异逐条登记理由。

### 第 5 步：用例随规则同行

新增或修改规则的同一切片内补正反例（可执行的进 35 号语料或编译器测试，纸面的写进推演报告或论证稿），并在回测清单登记；`node compiler/tools/regress.ts --catalog` 必须一致。只改清单、不写用例出处，或只写出处、不登记清单，都不算完成。

**正例要能区分对错：** 断言副作用或结果的值，不能只断言“能跑通”（[`implementation_sop.md`](./implementation_sop.md) §5 G2）。

### 第 6 步：收尾

1. 更新提案状态、提案总表和规范卷首的成熟度行。
2. 从候选升为现行，按 [`next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) §3.3 的判据，由验收线核对。
3. 更新 `MEMORY.md` 的当前状态，交给验收线独立验收。

## 4. 常见错误

| 错误 | 实例 | 怎么防 |
| :--- | :--- | :--- |
| 改了真值源没跑 sync | `R5-B1`：提交态 24/29 | `implementation_sop.md` §5 G4 在导出副本上验证 |
| 只改编译器，规范没跟上 | `R6-B6`：`core/01` 和编译器互相矛盾 | 第 3 步触点清单逐项打勾 |
| 把语言规则写进流程文档 | v2.0 方法论分卷规定“静默补全 `own`” | 语言规则只写在规范卷 |
| 改完没有反查 | 补一处、破三处 | 第 4 步按清单反查；连环补丁就停（`lessons.md` 第 7 条） |
| 全局保留字误伤 | `weak` 曾使 `.weak()` 无法解析 | 新关键字优先上下文化（`lessons.md` 第 11 条） |
| 手改派生向量迁就编译器 | 规范改了谓词，直接改 `f1_predicates.json` 让 `E42` 变绿 | 第 3 步第 5 条：同批改 `formal/` 并 `sync`，或登记 `formal_lags` 先行合入 |
