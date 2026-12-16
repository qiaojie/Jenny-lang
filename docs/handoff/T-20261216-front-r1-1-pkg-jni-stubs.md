# 任务交接单：`T-20261216-front-r1-1-pkg-jni-stubs`（前端重构 `R1-1`：包内无 `.jni` 测试夹具机械补齐 `.jni` 存根）

- **任务 ID**：`T-20261216-front-r1-1-pkg-jni-stubs`
- **所属批次**：`B-20261216-front-r0-r1`（第 2 单 `R1-1`，依赖 `T-20261216-front-r0-ledger-stdmath`，**前置 `T-20261216-front-r1-2-r05-checks-d497`**）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P0（解除 `R1-2` 开启 Q6 门禁的前置阻断）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：不适用（`step0_required: false`——纯测试夹具机械补 `.jni` 存根，严禁修改任何编译器源码与现行规范）
- **必读与权威依据**：
  - 总计划：[`docs/plan/2026-12-16_frontend_decl_unification_refactor_plan.md`](../plan/2026-12-16_frontend_decl_unification_refactor_plan.md)（§3 Q1–Q6/Q8、§5 `R1-1`）
  - 规范依据：[`docs/design/specs/reference/05_modules_blueprints_and_stdlib_surface.md`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)（`R05 §1`–`§2`）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)

---

## 1. 背景与目标

2026-12-16 用户已拍板 **Q6 = 6A + 6A-2**：在包模式（存在 `Tapestry.toml`）下，无配对 `.jni` 的 `.jn` 文件一律禁止导出 `pub`/`pkg` 声明（报 `E0115`）且不可被其他模块 `import`（报 `E0501`），由此让 Phase 1 实现 **100% 纯 `.jni` 解析**。

全仓实测显示：`library/`（78/0）与 `benchmarks/`（25/0）已 100% 配齐 `.jni`，仅 `compiler/tests/` 下的包模式测试夹具存在约 659 个“写了 `pub`/`pkg` 但没建 `.jni`”的 `.jn` 文件（此外还有 2 个涉及 Q8 的 `impl Trait` 夹具 `E0203-N36`、`E0207-P27`）。

本单**先于 `R1-2` 独立执行机械迁移**（不改任何编译器代码！）：给包模式测试夹具自动补齐合规的配对 `.jni` 存根，并逐例校验迁移前后诊断码、报错行号与运行结果 100% 一致，确保 `R1-2` 开启 Q1–Q4/Q6 检查器时全量回归可直接全绿。

---

## 2. 要做什么（纯夹具机械迁移 + 逐例对拍）

### 2.1 编写一次性扫描与生成脚本（放临时目录或删清，不污染仓库工具链）
1. 扫描 `compiler/tests/` 下所有位于 `Tapestry.toml` 包根目录（及其子目录）内的 `.jn` 文件，找出**无同茎配对 `.jni`** 且满足以下任一条件的文件：
   - 顶层或 `impl` 内含 `pub` / `pkg` 声明；或
   - 被同包/依赖包其他文件 `import`；或
   - 含对外可见类型的 `fn drop` / 对外 `impl Trait`（确保兼容 Q8）。
2. **明确排除清单（绝不误伤）**：
   - **无清单单文件测试**（上级目录无 `Tapestry.toml` 的独立 `.jn` 用例，对应 `Q6=6A-2` 豁免）；
   - **专门测试 `E0115` / `E0501` / 语法解析错误 `E0105` 的负例夹具**（若该 `.jn` 故意写成无法解析的语法错误 `E0105` 或专门测试缺蓝图/无配对模块，切勿强行生成坏 `.jni` 改变其预期错误码！须逐例识别并记录豁免清单）；
   - 仅含私有 `fn main()` 与私有辅助项的包入口文件（不需要 `.jni`，保持纯 `.jn` 验证单文件入口路径）。
3. **生成的 `.jni` 存根必须同时满足 Q1–Q4 / Q8 新口径**（避免 `R1-2` 二次返工）：
   - 顶部保留原 `.jn` 的 `module ...` 与必要的 `import` / `pub import`；
   - 将该 `.jn` 中的公开/包内无体声明（`pub`/`pkg` 的 `struct`/`enum`/`error`/`trait`/`type`/`const`/`static`）**搬移**到 `.jni`（不要在 `.jn` 保留重述！提前满足 `Q4=4A` 与 `E0317`）；
   - 将 `pub`/`pkg` 函数、固有 `impl` 方法、对外可见 `impl Trait`（含 `type Assoc = ...` 关联类型绑定）的**签名、声明属性、可见性与 `requires`/`ensures` 契约**抽出写入 `.jni` `jenny_decl` 围栏（函数体留在 `.jn`，契约仅留 `.jni` 满足 `Q2=2B`，模板形参与值形参名保持原样满足 `Q1=A`，实现属性 `@safe`/`@trusted`、`mask`、`decreases` 留在 `.jn` 满足 `Q3=A`）；
   - `.jni` 中**严禁出现 `@spin if`**（`R19 §2.1`）与私有顶层项（`E0118`）；若某 `.jn` 顶层用 `@spin if` 条件导出了 `pub`/`pkg` 函数，签名放在 `.jni`，条件实现留在 `.jn`；
   - **特别核查 `E0519`（字段可见性）与 `E0114` / `E0115` 语料**：确保 `struct` 的私有字段正常留在 `.jni` 布局中（`R05 §1.1`），且每条 `E0519` 语料的诊断码与预期行为迁移前后完全不变！
   - 若某些测试里 `case.jn` 作为入口仅含 `pub fn main()`（或仅作测试入口无跨模块导出），优先检查是否属于“可改私有 `fn main()`”还是测试框架按 `pub fn` 驱动（如 `corpus.ts` 按 `--fn` 调用——注意 `corpus.ts` 调用的函数是否要求 `pub` 或可私有，实测确认！）。

### 2.2 逐例前后对拍自证（零漂移硬门禁）
1. 在改动前，先保存全量基线输出（`spec_corpus`、`regress`、`c99_diff`、`fv`）；
2. 迁移完成后，**逐例比对**全部受影响用例的：
   - 诊断码集合（100% 相同，零新增/零消失）；
   - 诊断落点与预期测试断言（100% 通过）；
   - `jrt` / C99 运行返回值与退出码（100% 一致）；
3. 同时核查两处 Q8 存量文件（`E0203-N36/case.jni`、`E0207-P27/case.jni`）：确认其 `.jni` 补齐 `impl BadDef for OwnedBuf` / `impl Tr for OwnedBuf` 声明后原有断言 100% 保持不变。
4. 在任务日志 `docs/log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md` 中完整记录：
   - 扫描总数、新增 `.jni` 总数、豁免保留纯 `.jn` 的清单与逐类理由；
   - 逐例对拍结果（实测数字，不估算）。

---

## 3. 不做什么（范围边界）

- **严禁修改** `compiler/src/**`、`docs/design/specs/**`、`library/**`、`benchmarks/**`、`runtime/**`、`formal/**`、`docs/design/archive/**`；
- 不把一次性迁移脚本留进仓库（放系统临时目录运行完毕即清理，或如确需留存，仅在日志记录逻辑不新增非必要工具）；
- 不修改任何测试用例的预期语义（`// expect:` 不得擅自放宽或删除）。

---

## 4. 完成标准（实施方提交态实测）

1. 再次运行包内无 `.jni` 导出扫描脚本，除日志登记的显式豁免负例（`E0105`/`E0115`/`E0501` 专测）外，**包内无 `.jni` 导出 `pub`/`pkg` 文件数 = 0**；
2. `cd compiler && npm run typecheck`（`E19` 0 错误）；
3. `cd compiler && node tools/regress.ts` 全量常驻门禁 100% 通过；
4. `cd compiler && node tools/regress.ts --catalog` 一致；
5. `node compiler/tools/docs_audit.ts` 退出码 `0`；
6. `node tools/preflight.ts --task T-20261216-front-r1-1-pkg-jni-stubs --base develop` 退出码 `0`；
7. 补全任务日志与本交接单末尾 `## 完成情况汇总`。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-16）
- **实现与测试提交**：`bc92a8873`（夹具机械迁移）、`849b219d6`（按 Q1=A 根治 `D498` 与台账登记）、`0c8e2e6ee`（`D498` 独立包隔离回归锁）、`36606792d`（任务日志与 `impact-predict`）
- **核心产出**：
  1. 扫描 `compiler/tests/` 全部 979 个包模式 `.jn` 文件，新增 **623** 个合规 `.jni` 存根（提前满足 Q1–Q4 / Q8 口径），将 **43** 个未导入包入口 / 未使用兄弟 `.jn` 改为私有声明，并补齐 **2** 处存量 Q8 蓝图（`E0203-N36/case.jni`、`E0207-P27/case.jni`）；复扫确认包内无 `.jni` 导出 `pub`/`pkg`/`pub import` 文件数 **659 → 0**、被跨模块 `import` 的无 `.jni` 文件数 **372 → 0**、全仓配对 Q8 缺口 **2 → 0**；
  2. 525 条受影响用例（518 条包模式 `spec_corpus` + 2 处 Q8 + 5 组 `sema/fixtures`）迁移前后逐例对拍：**诊断码集合差异 0/525、`jrt` 执行差异 0/525**；
  3. 依用户决策 Q1 选 A 登记台账 [`D498`](../ledger/compiler.md#d498) 并在 `compiler/src/verify/effect_inferencer.ts` 统一 `isUncoveredEntryNode` 守卫（根本解决），在 `compiler/tests/sema/dropeff_tests.ts` 补齐泛型算符与 trait 默认体双方向（`.jn`/`.jni`）正反例回归锁（`14/14` 通过，2 刀撤回变异全击杀，`patch_census` 净增 `0`）。
- **提交态实测**：
  - `node tools/orchestrator.ts verify`（提交 `36606792d`，耗时 `1432.9s`）：**通过**——`preflight` 通过（`impact_scan` 预测外变化 `0`、`patch_census` `S=108 F=45 T=7 R=214 W=173 K=39 G=13`）、`regress` **`52/52` 全绿**、`regress --catalog` **一致**；
  - 新种子模糊测试（`seed = 889837001`，`n = 3000`，登记于批次 `fuzz_seeds.json`）：2068 变异体、健全性缺陷 **0（内存）/ 0（类型）**、审计缺陷 **0**；
  - `node compiler/tools/docs_audit.ts`：退出码 `0`（失效链接 `0` 个）。
- **任务日志**：[`docs/log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md`](../log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md)


---

## 人工决策记录（Q1：前端重构 R1-1 已机械迁移全部包内测试夹具（新增 623 个 .jni、43 个入口去 pub、2 处 Q8 补齐，）

- **选择：** A（（推荐）允许 R1-1 小幅扩单根治 check_file.ts / check.ts 配对侧空 instByPos 假报 E0204，并登记台账与回归锁）；动作：resume（→ IMPLEMENTING）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-12-16 21:21:59 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q1.md`

---

## 验收结论

- **结论：** 退回返工
- **验收线与对象：** `claude-acceptance`，2026-12-16，提交 `8236438f`（merge-base `4999cbd3`）
- **报告：** [`2026-12-16_front_r1_1_pkg_jni_stubs_acceptance.md`](../tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance.md)
- **合格部分：** 夹具迁移。新增 623 个 `.jni`，声明与函数体逐项守恒，816 个 `.jn` 入口诊断码集合差异 0。
- **退回原因：** `D498` 的修法让 `.jni` 遍跳过 `.jn` 体的泛型析构效果，而 `.jni` 内的循环规约只在这一遍检查纯度。原本报 `E0801` 的程序（探针 `H01`、`H03`～`H05`）变成零诊断，属本单引入的漏报。
- **返工清单：**
  1. `.jni` 内的循环规约按完整效果集检查：`H01`、`H03`、`H04`、`H05` 从 `case.jn`、`case.jni` 两个入口都报 `E0801`，`H02` 保持零诊断；不退回 FC-5 保守展开，不按形状特判。可行方向见报告 §2。
  2. 同一修法若覆盖 `H06`，一并关闭 `D499`；不覆盖则保持开放并写明原因。`D500` 不在本单范围。
  3. 把应报与不应报两个方向写进常驻测试，并用撤回变异确认会变红。
  4. 更新 `D498` 修法说明与任务日志，文末追加 `## 完成情况汇总（返工）`。

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **返工代码/测试/台账提交**：`b38d79af1`（工作分支 `orch/T-20261216-front-r1-1-pkg-jni-stubs`）
- **任务日志**：[`docs/log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md`](../log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md)
- **返工清单逐项完成情况**：
  1. **修复 `F1`（根本）**：在 `compiler/src/sema/check.ts#checkModuleReport` 收集含规约的配对 trait 默认体蓝图 `bpSpecTargets`（含 `bpIdx ?? buildIndex(...)` 兼容 `.jni` 入口先缓存 `typedCore` 的路径），在 `.jn` 遍 `inferEffects` 产出完整 `specPurityEffects` 后对 `core` 与 `bpSpecTargets` 一并执行 `checkSpecPurity`；同时清理 `compiler/src/verify/effect_inferencer.ts` 中 `backfillEntryInst` 与 `linkTraitDefault` 两处冗余守卫（仅保留 `applyNodeDropFacts` 与 `instantiateDropCalls` 两处实效 `isUncoveredEntryNode` 守卫）。不退回 FC-5 保守展开，不按探针形状特判。实跑 `run_probes.mjs`：`H01`、`H03`、`H04`、`H05` 从 `case.jn` / `case.jni` 双入口均报 `E0801`，`H02` 双入口保持零诊断。
  2. **一并闭合 `D499`（根本）**：同一 `coreBps` `checkSpecPurity` 修法自然覆盖探针 `H06_jni_spec_hook_only`（双入口 `[spec]` 均报 `{E0801}`、`[empty]` 均报 `{E0204,E0801}`），已在 [`docs/ledger/compiler.md#d499`](../ledger/compiler.md#d499) 将 `D499` 状态推进为 `待验收` 并追加状态轨迹；`D500`（`H07`）根因独立，不在本单范围，保持 `开放`。
  3. **常驻回归锁与撤回变异**：在 `compiler/tests/sema/dropeff_tests.ts` 新增自包含测试 `D498/D499 返工锁`（覆盖 `H01` 应报、`H02` 不应报、`H06` 直接钩子，双入口 × `[IO]`/`[]`），`dropeff_tests.ts` **`15/15` 全过**；在 `git archive HEAD` 导出副本上执行 3 组撤回变异（Cut 1 撤回 `bpSpecTargets` 致 `H01` 变红、Cut 2 撤回 `instantiateDropCalls` 守卫致 `D498` 与 `H02` 双双变红、Cut 3 过宽守卫致 `D133-4` 变红），全部击杀。
  4. **台账与日志收尾**：已仅追加更新 [`docs/ledger/compiler.md#d498`](../ledger/compiler.md#d498) 的修法说明（写明 `E0204`/`E0801` 两个效果集消费方各由哪一遍负责）与状态轨迹，并在任务日志完整记录。
- **提交态实测（`b38d79af`）**：
  - `node tools/orchestrator.ts verify`：**通过**（耗时 `1706.6s`，已由主控入账）——`preflight` 通过（第 6 项 `impact_scan` 0 预测外变化，第 8 项 `patch_census` 合计 `S=108 F=45 T=7 R=214 W=173 K=39 G=13` 相对 `develop` 全项净增 0），**`regress` `52/52` 全绿**，**`regress --catalog` 一致**；
  - 新种子模糊测试（`seed = 889837003`，已登记至批次 `fuzz_seeds.json`，`n = 3000`）：变异体 2051（参考执行 521098 步），**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0；
  - `run_probes.mjs`：**32/36 格符合**（`H01`～`H06`、`H08`、`H09` 全符合，仅 `H07`/`D500` 4 格不在范围）；
  - `node compiler/tools/docs_audit.ts`：0 失效链接。

---

## 复核结论

- **结论：** 不通过（待用户裁定）
- **验收线与对象：** `claude-acceptance`，2026-12-16，提交 `c40c7bfe`（merge-base `4999cbd3`）
- **报告：** [`2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework.md`](../tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework.md)
- **已修好：** 首轮点名的 `H01`、`H03`～`H06` 全部报 `E0801`，`H02` 不误报；夹具迁移结论不变，仍合格。
- **未通过：** 循环规约写在 `.jni` 的 `jenny_test` 段时（`H10`），基线报 `E0801`，待验版零诊断。与首轮同一根因，第二轮复发，按铁律 5 停下。
- **待裁定：** A（推荐）按报告 §7 的结构修法退回实施；B 先写结构设计卡；C 撤回编译器改动，`E0204-P32/sub.jni` 列为豁免，`D498` 留给后续单。
- **台账：** 新登记 `D501`（基线既有）；`D498`、`D499` 不追加“已验收”，`D500` 仍开放。

---

## 人工决策记录（Q2：返工修好了首轮点名的全部写法，但同一根因在 .jni 的 jenny_test 段仍让 E0801 漏报（探针 H10，）

- **选择：** A（（推荐）退回实施线，按已试过的结构修法改）；动作：resume（→ IMPLEMENTING）
- **说明：** 按复核报告§7结构修法：将.jni各段规约纯度检查推迟到两侧查完后统一用.jn遍完整效果集执行，删除bpSpecTargets补丁并补齐H10-H12常驻测试
- **拍板人与时间：** human，2026-12-16 23:42:24 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q2.md`

---

## 完成情况汇总（返工 2）

- **当前状态**：🔎 自检通过，待独立验收
- **返工 2 代码/测试/台账提交**：`1a4158492`（工作分支 `orch/T-20261216-front-r1-1-pkg-jni-stubs`）
- **任务日志**：[`docs/log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md`](../log/tasks/T-20261216-front-r1-1-pkg-jni-stubs.md)
- **返工 2（Q2 选 A）逐项完成情况**：
  1. **结构修法彻底解决 `F1` 与 `D499`（根本）**：删除 `compiler/src/sema/check.ts` 中只管 trait 默认体的 `bpSpecTargets` 补查；为 `checkModuleReport` 新增 `deferSpecPurity` 选项并在 `CheckReport` 回传 `runSpecPurity(overrideEffects?)` 闭包；在 `compiler/src/check_file.ts#runFrontendCore` 收集 `.jn` 遍完整 `jnEffects`，将全部 `.jni` 围栏段（`jenny_decl` 与 `jenny_test`）的规约纯度检查推迟至两侧查完后统一用 `jnEffects` 执行（无 `.jn` 遍时自动退回本遍效果集）。零新增模块级可变状态（`state_guard.ts` 27/27 全过）。
  2. **留出探针全核对**：实跑 `node docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs`——**52/60 格符合**，`H10`、`H12` 双入口均报 `E0801`，`H11` 双入口零诊断，`H01`～`H06`、`H08`、`H09`、`H13`、`H14` 全部符合零回退；仅余不在本单范围的 `H07`（`D500`）×4 与 `H15`（`D501`）×4。
  3. **常驻测试与撤回变异**：扩充 `compiler/tests/sema/dropeff_tests.ts` `D498/D499 返工锁` 写入 `H10`～`H12`（双入口 × `[IO]`/`[]`），先红后绿，`dropeff_tests.ts` **`15/15` 全过**；在 `git archive HEAD` 导出副本上执行 5 组撤回变异（Cut 1 补跑不传 `jnEffects`、Cut 2 撤回 `checkPairedSide` `jnEffects` 收集、Cut 3 撤回 `instantiateDropCalls` 守卫、Cut 4 过宽守卫、Cut 5 仅推迟 `jenny_decl` 不推迟 `jenny_test` 精准击红 `H10`），全部击杀。
  4. **台账与日志收尾**：[`docs/ledger/compiler.md`](../ledger/compiler.md) 中 `D498`、`D499` 均仅追加 Q2=A 结构修法说明与状态轨迹（`D500`、`D501` 未动），并在任务日志补齐全部实测记录。
- **提交态实测（`1a415849`）**：
  - `node tools/orchestrator.ts verify`：**通过**（耗时 `1737.6s`，已由主控入账）——`preflight` 通过（第 6 项 `impact_scan` 0 预测外变化，第 8 项 `patch_census` 合计 `S=108 F=45 T=7 R=214 W=173 K=39 G=13` 相对 `develop` 全项净增 0），**`regress` `52/52` 全绿**，**`regress --catalog` 一致**；
  - `cd compiler && node tools/spec_corpus.ts --cross-check`（因触及 `check_file.ts` 另跑）：**3553 条 × 5 遍 + CLI 壳抽检 16 条，差异 0**（耗时 `445.3s`）；
  - 返工 2 新种子模糊测试（`seed = 889837005`，已登记至批次 `fuzz_seeds.json`，`n = 3000`）：变异体 2054（参考执行 191222 步），**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0；
  - `node compiler/tools/docs_audit.ts`：0 失效链接。

---

## 复核结论

- **结论：** 已验收
- **验收线与对象：** `claude-acceptance`，2026-12-17，提交 `127565b0`（merge-base `4999cbd3`）
- **报告：** [`2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework2.md`](../tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework2.md)
- **核对结果：** 按 Q2 选项 A 的结构修法落地。`H01`～`H06`、`H08`～`H20` 全部符合期望；五刀撤回变异全部被常驻测试击杀；夹具迁移合格结论不变。
- **台账：** `D498`、`D499` 关闭（根本）；`D500`、`D501` 为基线既有，仍开放。
- **留给 `R1-2`：** 26 个动态建包的 `.ts` 测试中，部分内联 `.jn` 含 `pub` 但没有 `.jni`，开启 Q6 门禁时须处理。
