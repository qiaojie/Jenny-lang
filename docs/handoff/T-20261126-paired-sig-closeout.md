# T-20261126-paired-sig-closeout：配对 `.jni` / `.jn` 比较收口——`D263`、`D264`、`D265` + `D266`、`D271`

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261126-paired-sig-closeout`，一单，无依赖。与批次 `B-20261126-wave1-tail`（`D287` → `P-29`）并行；两边都可能改 next/08、`regression_catalog.md`，后合入的一方解冲突。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261126-paired-sig-closeout`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），交结构设计卡与正交扫描设计，验收线核对后再动代码（见 §6）。
- **规范变更级别：**
  - `D264`：**B 级，用户 2026-11-26 已裁定**，按[规范变更 SOP](../rules/spec_change_sop.md) §3 第 3～5 步在本单同批落地（surface/02 §1 补一条配对规则，next/08 `E0317` 说明补一句，`diag-sync`）。不新增诊断码。
  - `D263`、`D265`、`D266`、`D271`：不改规范，按现行 surface/02 §1、next/01 §1.1 修编译器。
- **结构设计卡：** 必需（`D265` / `D266` 要把具体关联投影的归一收成一个入口，与 `D258` 返工的“宿主即本 `impl` 的 `Self`”分支共用）。
- **落地的提案：** 无。
- **五项根因各自独立**，放一单是因为前四项都在 `frontend/blueprint_signature.ts` 的配对比较里，`D271` 是同一主题（配对模块的检查范围）。每项各自一次 `fix` 提交，`D265` + `D266` 可以合一次。

## 1. `D263`：配对 `impl` 的类型形参约束不一致漏报 `E0114`

- **台账：** [`D263`](../ledger/compiler.md#d263)（Minor，漏报）。
- **现象：** `.jni` 写 `impl<T: Eq> Tr for W<T> { pub fn f(self) -> i64 }`，`.jn` 写 `impl<T> Tr for W<T> { … }`，零诊断。`implKeyOf` 按目标模式配对 `ImplDecl`，`fnDiffs` 只比方法级约束，没比 `ImplDecl.typeParams` 的约束。
- **要做：** 配对 `ImplDecl` 比较复用 `tpKey`，比较 `impl` 类型形参的个数、顺序与规范约束集合（含约束别名与超 trait 闭包），不一致在 `impl` 处报 `E0114`。补正反例（约束写法不同但规范后相同的要接受）。

## 2. `D264`：`.jn` 重述 `.jni` 已声明的 `const` / `static` 报 `E0317`

- **台账：** [`D264`](../ledger/compiler.md#d264)（Minor）。
- **用户裁定（2026-11-26）：** `.jn` 不需要重述 `.jni` 已声明的 `const` / `static`，改为禁止重述——配对模块中 `.jn` 重述 `.jni` 已声明的顶层 `const` / `static` 或 `impl` 关联常量，一律报 `E0317_DUPLICATE_NAME`，不做逐成分比较；`.jn` 出现 `.jni` 未声明的 `pub const` / `pub static` 仍报 `E0115`。
- **要做：**
  1. **规范（同批）：** surface/02 §1 配对规则补一条（上面的裁定，按规范卷文风写，注明台账 `D264`、用户 2026-11-26 裁定）；next/08 `E0317` 一行的说明补“配对模块中 `.jn` 重述 `.jni` 已声明的 `const` / `static` / `impl` 关联常量”；跑 `diag-sync`，四个 `*-check` 通过。
  2. **编译器：** 在配对合并 / 比较处（`frontend/blueprint_signature.ts` 或 `module/package.ts` 的 `mergePairedAst`，第 0 步定在哪一处）报 `E0317`，位置在 `.jn` 的重述处。
  3. **既有语料要改写（起草时 grep，三处）：** 下面三个单元的 `.jn` 重述了 `.jni` 已声明的常量 / 静态，本单落地后会多报 `E0317`。删掉 `.jn` 里的重述（保持各单元原本要测的东西不变），逐条写进日志的“语料改写”一节，不算新增拒绝：
     - `compiler/tests/spec_corpus/E0515/E0515-P14/a.jn`（`pub const K`；正例，改写后仍应接受）；
     - `compiler/tests/spec_corpus/E0704/E0704-N11/case.jn`（`pub static G_DOC`；期望 `E0704`）；
     - `compiler/tests/spec_corpus/E0118/E0118-N7/case.jn`（`const HIDDEN`；期望 `E0118`）。
     起草时只扫了同茎 `.jni` / `.jn` 文件里的顶层与缩进 `const` / `static`；第 0 步再扫一遍 `compiler/tests/` 下 `.ts` 测试里内嵌的配对源码、`docs/design/specs/` 的配对示例与 `library/`。
  4. **语料：** 顶层 `const`、顶层 `static`、`impl` 关联常量重述各一条 `E0317` 反例；`.jn` 多出未声明的 `pub const` 仍报 `E0115` 的反例（核对既有语料是否已覆盖，已覆盖写出处）；`.jn` 只用不重述的正例。

## 3. `D265` + `D266`：具体关联投影 `Host.Name` 在配对比较里统一归一

- **台账：** [`D265`](../ledger/compiler.md#d265)（Minor，误拒）、[`D266`](../ledger/compiler.md#d266)（Minor，声明处漏报）。
- **现象：**
  - `D265`：`.jni` 写 `pub fn f(h: Holder) -> Holder.Item`，`.jn` 写 `-> str`，本模块 `impl Gt for Holder { type Item = str }`，按 next/01 §1.1 两侧同型，却报 `E0114`。`ser()` 对宿主不是本 `impl` 的 `Self` 的具体投影只做字面保真，不查宿主的 `impl` 绑定。
  - `D266`：`Holder` 同时实现 `Gt`（`Item = str`）与 `Gn`（`Item = i64`），`.jni` 的 `impl Gn for Holder` 里写 `fn b(self) -> Holder.Item`、`.jn` 写 `-> i64`，零诊断；同样写法放进单文件时判歧义报 `E0345`。`D258` 返工后配对比较在本 `impl` 内把 `Holder.Item` 当成 `Self.Item` 展开，所以比较这一步也不报。
- **要做：**
  1. 具体投影按 next/01 §1.1 归一，**只有一个入口**：宿主经唯一匹配的 `impl` 绑定归一（含跨模块宿主）；宿主有多个同名关联类型时不归一，按歧义处理。`D258` 返工的“宿主即本 `impl` 的 `Self`”分支并进这个入口，不再单独展开。
  2. **口径与单文件一致：** 第 0 步先实测单文件写法（`D266` 的 `R01s` 探针）报什么码、报在哪个位置，配对写法就报同样的码、同样的位置（`.jni` 声明处）。如果单文件口径本身和 next/01 §1.1 对不上，停下报 `NEED_HUMAN`。
  3. **语料：** `D265` 正例（本模块宿主、跨模块宿主各一条）；`D266` 反例（配对写法与单文件写法各一条，码与位置一致）；`Self.Item` 与具体投影混写的正例。
- **复现件：** [`D258` 验收报告](../tests/2026-11-25_d258_paired_assoc_binding_acceptance.md) §4 探针 `L15_free_fn_conc_proj_vs_conc`；[返工复核报告](../tests/2026-11-25_d258_paired_assoc_binding_acceptance_rework.md) §3 探针 `R01`、`R01s`、`R02`。

## 4. `D271`：以 `.jn` 为入口时也检查配对 `.jni` 的测试区

- **台账：** [`D271`](../ledger/compiler.md#d271)（Minor；类型层运行违例，只在测试区代码）。
- **现象：** `case.jni` 的 `jenny_test` 写 `foo(true)`（`foo` 声明为 `fn foo(x: i64)`），`jenny check case.jni` 正确报 `E0345`，`jenny check case.jn` 零诊断，`jenny run case.jn` 照样执行该测试并报 `illtyped`。测试区调用 `.jn` 私有 `fn foo` 时，`check case.jni` 报 `E0347`，`run case.jn` 却照样执行。
- **要做：** 以 `.jn` 为入口装载配对 `.jni` 测试区时，`check` 与 `run` 都对测试区做与 `check case.jni` 同口径的检查，两个入口对同一程序结论一致（`run` 在检查不过时不执行）。检查范围只在一处决定，不在 `check`、`run` 两个子命令里各写一份。
- **复现件：** [`D267` / `D268` 复核验收报告](../tests/2026-11-26_d267_d268_closure_prop_assert_acceptance_rework.md) 探针 `a5g_foo_sig`、`a5h_private_foo`。
- **必须经真实命令行入口验证**（交接单自查清单第 5 条）：在测试里直接运行 `node compiler/src/jenny.ts check <dir>/case.jn`、`check <dir>/case.jni`、`run <dir>/case.jn` 三条命令，断言退出码与诊断码；只以 `import` 调函数的单测不算。

## 5. 撤回变异（每刀单独，在导出副本上）

1. `D263`：去掉 `impl` 形参约束比较，约束不一致反例转红；
2. `D264`：去掉重述检查，三条 `E0317` 反例转红；
3. `D265`：投影归一退回字面保真，`D265` 正例转红；
4. `D266`：恢复“本 `impl` 内具体投影当 `Self.Name`”的展开，`D266` 配对反例转红；
5. `D271`：`.jn` 入口不再检查配对测试区，命令行入口用例转红。

## 6. 第 0 步（`STEP0_IMPL`）要交的东西

1. **结构设计卡：** 具体投影归一的唯一入口放在哪、`D258` 的 `Self` 分支怎么并入；`D264` 的检查放在 `blueprint_signature.ts` 还是 `mergePairedAst`（与 `E0115` 判定的关系）；`D271` 的测试区检查范围在哪一处决定、`check` 与 `run` 怎么共用。
2. **正交扫描设计：**
   - `D263`：约束写法（无约束 / 单约束 / 多约束 / 约束别名 / 超 trait 闭包后相同）× 位置（`impl` 级 / 方法级）× trait `impl` 与固有 `impl`；
   - `D264`：声明种类（顶层 `const`、顶层 `static`、`@tls static`、`impl` 关联常量）× 可见性（`pub` / `pkg` / 无修饰符）× 重述内容（完全相同 / 类型不同 / 初值不同）；
   - `D265` / `D266`：宿主（本模块 / 跨模块）× 同名关联类型个数（1 / 2）× 投影出现位置（自由函数签名 / 本 `impl` 方法 / 别的 `impl` 方法 / 字段类型）× 单文件与配对两种写法；
   - `D271`：入口（`check case.jn` / `check case.jni` / `run case.jn` / 包模式 / 无清单直检）× 测试区错误种类（类型不符、调用私有项、未定义名字、无错误）。
3. **影响面预测：** `impact_scan` 门禁与 `--allow-vnext` 各一遍的预测（任务日志 `impact-predict` 代码块）；§2 第 3 条三处语料改写之外的命中逐条列出。

## 必读

- 台账卡片 `D263`～`D266`、`D271`；`D258` 的任务日志 §4 与两份验收报告；
- surface/02 §1（配对规则）、next/01 §1.1（具体关联投影的归一）、next/08 `E0114` / `E0115` / `E0317`；
- [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§4.3、§5；[规范变更 SOP](../rules/spec_change_sop.md) §3 第 3～5 步。

## 不做什么

- 不改配对 `struct` 的比较口径（`P-26` 已定：`E0114` / `E0115`，以 `.jni` 为准）。
- 不新增诊断码，不改文法。
- 扫描里根因不同的问题登记台账，不顺手修。
- 不碰 `P-29` 的范围（元组、`val` 解构）。

## 需要停下来问（`NEED_HUMAN`）

- 单文件写法对歧义投影的口径与 next/01 §1.1 不符；
- `D264` 落地时发现 `library/` 或规范示例里有大量重述，或重述承担了 `.jni` 表达不了的信息；
- `D271` 的修法需要改包装载结构（不只是把配对测试区纳入检查）；
- `impact_scan` 出现预测之外的差异。

## 完成标准

1. 五项的正反例全部成立；正交扫描各格结论写进日志；三处语料改写写进日志。
2. 撤回变异 5 刀各自转红，结果写进日志。
3. `D271` 的命令行入口用例经 `node compiler/src/jenny.ts` 真实运行通过。
4. 门禁：四个 `*-check` 通过；`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致；`npm run typecheck` 0 错误；`node tools/preflight.ts --task T-20261126-paired-sig-closeout --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；从本批次 `docs/orchestrator/batches/B-20261126-paired-sig-closeout/fuzz_seeds.json` 号段取一个未用种子跑 `fuzz --n 3000`，健全性缺陷 0 / 0，并追加进该表 `allocations`（`phase: "IMPLEMENTING"`），不改全局 `docs/tests/fuzz_seeds.json`。
5. 修法性质逐项标注；`patch_census` 对起点的增减逐项说明；`impact_scan` 新增拒绝只来自 `D263` / `D264` / `D266` / `D271`，新增接受只来自 `D265`，逐条说明。
6. 台账：`D263`～`D266`、`D271` 卡片状态轨迹末尾追加 `→ **已修，待独立验收**`，总览行状态改“待验收”；新发现另登，用 `node tools/ledger_seq.ts alloc` 领号。
7. 文档闭环：任务日志 `docs/log/tasks/T-20261126-paired-sig-closeout.md` 含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261126-paired-sig-closeout`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261126-paired-sig-closeout` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 人工决策记录（Q1：完成 T-20261126-paired-sig-closeout 第 0 步全仓扫描、结构设计卡与 impact-pr）

- **选择：** A（（推荐）Q1 声明处统一报 E0345 + Q2 .jn 入口同检配对 .jni 的 jenny_decl 与 jenny_test 全部段）；动作：resume（→ STEP0_IMPL）
- **说明：** 选A
- **拍板人与时间：** human，2026-11-26 21:15:41 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261126-paired-sig-closeout/decisions/T-20261126-paired-sig-closeout_Q1.md`
