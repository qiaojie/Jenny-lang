# T-20261129-d324-check-scope：`.jni` 入口检查配对 `.jn`、`run` 执行前检查全部装载文件——`D324`（用户定范围 B）

- **来自 / 交给：** claude-code（起草）→ agy-code → claude-acceptance（`opus-medium`）
- **执行模式：** 自动编排，批次 `B-20261129-d324-check-scope`，一单。可与 `T-20261129-s2-6-lower-design` 并行（本单只改 `compiler/src/check_file.ts`、`compiler/src/jenny.ts` 与测试；设计卡单纯文档）。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261129-d324-check-scope`。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **第 0 步：** 走 `STEP0_IMPL`（`step0_required: true`），见 §4。
- **结构设计卡：** 不适用（改既有入口，不新增模块）。
- **规范变更级别：** 无（CLI 检查范围是工具行为，规范未规定；不改任何语言规则与诊断码）。
- **落地的提案：** 无。

## 用户已定

- **2026-11-29 修复范围选 B**（起草方给出 A / B / C 三档后，用户选推荐项）：
  - `check x.jni` 同时检查配对 `x.jn` 的全部函数体（与 `D271` 的“`.jn` 入口检查配对 `.jni`”对称）；
  - `run` 执行前检查**它要装进 VM 的全部文件**：入口、入口的配对文件、导入闭包内每个模块及其配对文件，任一处有错误即拒绝执行；
  - `check` 仍是“单文件 + 配对”口径，**不**递归检查被导入模块的函数体（未选 C）。

## 背景

`jenny run` 的承诺（台账 `D59`）是“执行前先跑与 `jenny check` 同一入口的检查，有错误就拒绝执行”。`T-20261129-std-prep-jrt-fixes` 验收留出探针 `H07` 发现这个承诺在 `.jni` 入口失效：`.jni` 入口只检查 `.jni` 自己的 `jenny_decl` / `jenny_test` 段，配对 `.jn` 的函数体完全不检查，`.jn` 里的所有权 / 类型 / 名字错误直通 `jrt`。起草复测进一步发现：**被导入模块的函数体在 `.jn`、`.jni` 两种入口下都不检查**，`run` 却会把它们装进 VM 执行。

## 起草实测（`develop` @ `89b14a10`）

| # | 写法 | `check x.jn` | `check x.jni` | `run x.jni` |
| :-: | :-- | :-- | :-- | :-- |
| 1 | 探针 [`h07_jni_entry/`](../design/archive/v0.2-acceptance-probes/2026-11-28_std_prep_jrt_fixes_probes/h07_jni_entry/)：`mv.jni` 声明 `pub fn f() -> i64` 并写 `f() => 1`；`mv.jn` 里对同一 `String` 连续两次 `own s` | 报 `E0201_USE_AFTER_OWN`，退出 1 | **零诊断**，退出 0 | **照常执行**，`violation [READ_MOVED] 槽 s 已移交 @mv.jn:5:23` |
| 2 | 包内跨模块（`Tapestry.toml` + `src/`）：`main.jn` `import sub` 并调 `sub.g()`；`sub.jn` 的 `g` 里同样 `own s` 两次；`main.jni` 写 `f() => 1` | `check main.jn` **零诊断**（`check sub.jn` 单独跑才报 `E0201`） | **零诊断** | **照常执行**，`violation [READ_MOVED] … @sub.jn:5:23` |
| 3 | 台账原文：`.jn` 里引用未声明名字（如 `HashMap`） | 报 `E0347` | 零诊断 | `unrunnable` |

**影响面粗扫**（起草方用 `checkFile` 扫 `compiler/tests`、`library`、`benchmarks`、`docs/tests` 共 6587 个 `.jn` / `.jni`）：
- 配对单元 470 个；其中 **37 个**是“`.jni` 入口零错误、配对 `.jn` 有错误”：14 个在 `compiler/tests/spec_corpus/`（都是目录用例的 `case.jni` 或依赖库 `lib/mod.jni`，而 `spec_corpus.ts` 以 `case.jn` 为入口，**预期语料结果零变化**，第 0 步确认），23 个在 `docs/tests/` 历史验收探针（不进 `regress`）；
- 导入闭包内某模块有错误、而 `.jni` 入口零错误的：**0 个**——`run` 全闭包检查对现有资产预期零影响。

## 要做什么

### 1. `check` 侧：`.jni` 入口检查配对 `.jn`

1. 在 `check_file.ts` `frontendRun`（`check` 与 `run` 共用的唯一入口）中，以 `.jni` 为入口且配对 `.jn` 存在时，对 `.jn` 做与 `check x.jn` **同口径**的语义检查（全部段：名字、类型、所有权、效果等，`checkModule` 同一调用方式），诊断用文件坐标经 `paired` 通道渲染；配对 `.jn` 有围栏 / 词法 / 解析错误时按 `D226` 口径透传并阻断后续语义检查。
2. **不复制第二份**：现有 `D271` 分支（`check_file.ts` 约 274～307 行，`.jn` 入口检查配对 `.jni`）与本条是同一件事的两个方向，优先抽成一个“检查配对单元另一侧”的函数，两个方向都调它，去重键沿用同一口径。若第 0 步判断抽函数会改变 `D271` 现有结论，写进确认项。
3. **目标不变式**：对同一个配对单元，`check x.jn` 与 `check x.jni` 报出的诊断集合相同（按 `(code, 文件, 行, 列)` 比较）。第 0 步先实测现在有哪些已知差异（如 `E0118`、`D271` 测试区可见域），能统一的统一，不能统一的逐条写明原因放进确认项。

### 2. `run` 侧：执行前检查全部装载文件

1. `jenny.ts` `cmdRun` 现在先 `frontendRun(file)` 检查入口，再另算一份装载清单（入口、配对、`reachableModules(pkg)` 各模块及其配对，约 247～272 行）。改为**只算一次装载清单**（抽成一个函数），检查与装载都用这一份，保证“检查过的”与“要执行的”是同一组文件。
2. 对清单里每个文件做检查（建议复用 `frontendRunAll`，它已有 `D212` 跨文件去重），汇总错误数；任一文件有错误即拒绝执行，文本输出逐文件打印诊断，`--json` 的 `checkCodes` 含全部文件的诊断码，`check` 字段仍为 `failed` / `passed` / `skipped` 三值。`--gc-policy` 等选项照常传给每次检查。
3. `--unchecked` 行为不变（仍完全跳过检查）。

### 3. 依赖 `.jni` 入口做“零诊断前置校验”的既有测试与工具

1. 列出所有以 `.jni` 为入口调用 `checkFile` / `frontendRun` / `jenny check` / `jenny run` 的测试与工具（起草时已知：`exec_tests.ts` 的 `D290` + `D320` 组 `runTarget("…/case.jni")`、`D323` 跨模块段；`tools/impact_scan.ts`、`tools/zero_diff.ts`、`tools/arena_elide_diff.ts`、`E33` R15 探针打分等，第 0 步补全）。
2. 修复后它们自动覆盖配对 `.jn`；若有夹具因此变红，说明它原来只是“没检查到”，按实际情况修夹具或另登台账，在任务日志逐条说明。

### 4. 修法性质

预期根本解决，不留临时措施；如确需临时措施，按[实施 SOP](../rules/implementation_sop.md) §4.1 登记并停下问。

## 4. 第 0 步（`STEP0_IMPL`）要交的东西

在任务日志 `docs/log/tasks/T-20261129-d324-check-scope.md` 交：

1. **触点清单**（文件、函数、行号）：`frontendRun` 的 `D271` 分支与本单新分支的合并方案；`cmdRun` 装载清单的抽取方案；`frontendRunAll` 去重是否足以覆盖“入口与配对都在清单里”的重复检查。
2. **现状矩阵实测**：起草实测表 3 行 + 你补的格（配对 `.jn` 解析错误、配对 `.jn` 类型错误、跨包依赖模块有错误、依赖模块的配对 `.jni` 有错误、正例配对单元与正例跨模块）逐格写现状与预期。
3. **两个入口诊断集合的差异清单**（§1 第 3 条）。
4. **`impact-predict`**：预期只有“`.jni` 入口新增报错”与“`run` 新增拒绝执行”两类变化；列出受影响的 `regress` 项、语料与工具；确认 `spec_corpus` 零变化；`library/`、`benchmarks/` 是否受影响。
5. **耗时**：`run` 多检查闭包模块后，`E38` 检查耗时守卫与 `regress` 总耗时的预估。
6. **确认项分两节写**：`## 待用户裁定项`（必写，没有写“无”）与 `## 请验收线确认项`（可选）。

## 必读

- 台账 [`D324`](../ledger/compiler.md#d324)（含本次排单轨迹）、[`D271`](../ledger/compiler.md#d271)（`.jn` 入口检查配对 `.jni`）；更早的 `D59`（`run` 先 `check`）、`D226`（依赖模块解析错误透传）、`D212`（批量检查去重）见 `check_file.ts` / `jenny.ts` 里对应注释；
- `compiler/src/check_file.ts`、`compiler/src/jenny.ts` `cmdRun`、`compiler/src/module/package.ts` `loadPackage` / `reachableModules`；
- [编译器架构指南](../rules/compiler_architecture_guide.md)；[实施 SOP](../rules/implementation_sop.md) §4.1、§4.3、§5。

## 不做什么

- 不让 `check x.jn` / `check x.jni` 递归检查被导入模块的函数体（用户选 B，未选 C）；
- 不改任何检查规则、诊断码与规范；不改 `D271` 定下的测试区可见域（测试区只看 `jenny_decl`，不暴露 `.jn` 私有项）；
- 不修 `jenny check <目录>` 的崩溃（起草时实测对包目录跑 `check` 抛 `EISDIR` 未捕获异常，与本单无关）——作为新发现按 `ledger_seq.ts alloc` 领号登记成 Minor，不修。

## 需要停下来问（`NEED_HUMAN`）

- §1 第 3 条的两个入口诊断集合存在不改检查规则就无法统一的差异；
- `impact_scan` 显示 `.jn` 入口的静态诊断有变化，或 `spec_corpus` 结果有变化；
- `E38` 检查耗时守卫因 `run` 全闭包检查超阈值。

## 完成标准

1. `npm run typecheck` 0 错误。
2. **经真实 CLI 入口**（`node src/jenny.ts check|run …`，不只是 `import` 调函数）跑一遍并把输出贴进任务日志：起草实测表第 1、2、3 行的 `check x.jni` 变为报错（退出 1，诊断落点在 `.jn` 文件的正确行列），`run x.jni` 与 `run main.jn --fn f` 都输出“check 未通过，拒绝执行”；正例配对单元与正例跨模块 `run` 照常通过；`--unchecked` 仍执行。
3. 新增回归测试（`exec_tests.ts` 的 CLI 组，或另建测试文件并登记回测清单）：上述正反例，含 `--json` 的 `check` / `checkCodes` 字段断言；正例夹具都带 `jenny check` 零诊断前置校验（[实施 SOP](../rules/implementation_sop.md) §5 G2 第 ③ 条）。
4. 撤回变异（每刀只动一处，必须变红）：撤回 `.jni` 入口检查配对 `.jn`（第 1 行反例变绿）；`run` 预检查回退为只查入口（第 2 行反例变回照常执行）；装载清单与检查清单分成两份、检查清单漏掉依赖模块（同上变红）。
5. 门禁：`cd compiler && node tools/regress.ts` 全部通过且 `--catalog` 一致；`node tools/preflight.ts --task T-20261129-d324-check-scope --base origin/develop` 退出码 `0`；`docs_audit` 失效链接 0；从本批次 `docs/orchestrator/batches/B-20261129-d324-check-scope/fuzz_seeds.json` 号段取一个未用种子跑 `node tools/fuzz.ts --n 3000 --seed <种子> --show 0`，健全性缺陷 0 / 0，追加进该表 `allocations`（`phase: "IMPLEMENTING"`）。
6. `impact_scan` 结果符合第 0 步预测，逐条说明；`patch_census` 增减逐项说明；修法性质标注。
7. 台账：`D324` 按格式标“已修复，待独立验收”；`check <目录>` 崩溃另登 Minor；其他新发现另登。回测清单相关行按提交态实测更新；任务日志含“## 需留意事项（告知）”与“## 流程摩擦”；本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261129-d324-check-scope`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261129-d324-check-scope` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

## 第 0 步核对补充（claude-acceptance，2026-11-30）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 确认项 1（T4-M4 接入 seen 去重）放行：改动和 D324 在同一触点（frontendRun 的去重表），只去掉同码、同文件、同行列的重复 E0109，不改任何接受/拒绝结论，也不改检查规则，满足实施 SOP §4.3 的 4 项门槛。m_tl_paired.jn 列入 expected_other_change（错误数 4→3）是对的。实施日志要写明这是根本解决，并在 impact_scan 说明里逐条对上。
- 确认项 2（cmdRun 用 pkgAnchor = 入口文件，在根包包图下检查全部闭包文件）放行。依据是 surface/02_modules_and_blueprint.md §4 第 4 条和 next/03 §13.1 第 1 条：整次构建以根包的有效 gc_policy 统一编译全部传递依赖。实施时补 3 个探针维度：(a) 跨包依赖包自己的 Tapestry.toml 声明 gc_policy = "forbid"、源码里用了 gc，run 根包时仍报 E0520（规范明文“依赖包自身声明 forbid 时其源码亦不得使用 gc”）；(b) 依赖包自己 [package] allow_effects 的上界在锚点视图下仍按依赖包目录生效，不被根包的授权放宽；(c) 跨包依赖的正例模块（带 module 头）在锚点视图下零误报（不出 E0501/E0514）。另外，在 anchored.modules 里匹配 LoadedModule 时，要同时按 m.path、m.bpPath、m.implPath 做 resolve() 比对；『未命中就回退 loadPackage(file)』这条分支要有测试或断言覆盖，不能悄悄走回 D326 那种假 E0514 路径。
- 确认项 3（双入口诊断对称的边界）放行：两侧都解析干净的 494 对单元做到零差异，满足交接单 §1 第 3 条的目标不变式。剩下 40 对都至少有一侧带围栏/解析期错误，继续沿用 D271 的阻断条件和 spec_corpus E0110-N2 锁定的 expect: E0110，不算『必须改检查规则才能统一』的差异，所以不触发交接单的 NEED_HUMAN 条件。实施日志里保留这 4 类原因说明即可。
- VM 装载集合要核对：collectRunFiles 比基线多收了 m.bpPath / m.implPath（基线只收 m.path 和 siblingPath(m.path)），还把去重从字符串比较改成了 resolve()。实施日志要实测说明：在现有回归和 E20 夹具上，送进 parseSource/load 的文件集合和基线是否一致；有不一致的逐条列出，并说明不会造成重复装载或声明冲突。CLI 回归里加一条断言：run --json 的 files 字段等于实际被检查的文件集合（用来锁住『检查清单 ≡ 装载清单』）。
- 文本模式下逐文件打印诊断时，退出提示『run：check 未通过（N 错误），拒绝执行。』里的 N 必须是 frontendRunAll 去重后所有文件的错误总数；--json 的 checkErrors 要等于 checkCodes 里错误码的个数（不算警告）。回归里给这两条加断言。fuzz 种子按设计卡用 576531000，新建本批次的 fuzz_seeds.json 并登记 phase: "IMPLEMENTING"。

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **提交**：第 0 步设计卡 `f514bf75`；实现 `1987d235`（`feat(compiler)`）；文档与登记收口提交见本分支最新 `docs(tasks)`
- **核心改动（全部根本解决，零临时措施）**：
  1. `compiler/src/check_file.ts`：`frontendRun` 抽取 `recordSemaDiag` 与 `checkPairedSide`，将原 `D271`（`.jn → .jni`）与本单 `D324`（`.jni → .jn`）合并为同一配对检查入口；`E0501` / `E0104` / `T4-M4` 共享 `seen` 去重（连带消除 `m_tl_paired.jn` 既有同位置重复 `E0109`）；`frontendRun` / `frontendRunAll` 增加可选 `pkgAnchor?: string` 锚点包视图切换；`frontendRunAll` `keyOf` 归一化 `E0109` 包装前缀。
  2. `compiler/src/jenny.ts`：新增唯一装载清单函数 `collectRunFiles(entryFile)`（`resolve()` 去重），`cmdRun` 前置 `frontendRunAll(files, true, false, gcCli.opts, file)` 与 VM 装载共用同一份 `files`，补全 `--json` `files` 与含围栏错误在内的 `checkCodes`，`--unchecked` 行为不变。
  3. 测试与夹具：`compiler/tests/runtime/exec_tests.ts` 新增 #128～#129 真实 CLI 回归组（覆盖 9 格矩阵、`--json` 错误/警告计数与 `files` 断言、`--unchecked`、依赖 `gc_policy = "forbid"` / `allow_effects` 上界、`pkgAnchor` 命中与未命中回退）；同步更新 `compiler/tests/sema/gc_policy_tests.ts`（`GC-P9`/`GC-P10`）与 `compiler/tests/sema/pkg_identity_tests.ts`（`FC-8`）。
- **提交态实测**：
  - `npm run typecheck`：0 错误；
  - 导出副本全量 `regress`：**42 / 42 通过**（`E9` ✅、`E11` 23/23、`E13` 20/20、`E16` 2773/2773、`E20` 129 passed、`E37` 15/15、`E38` 3.6s），`--catalog` **309 / 309 一致**；
  - 新种子 fuzz（`seed 576531000`，`n=3000`，已登记至 `docs/orchestrator/batches/B-20261129-d324-check-scope/fuzz_seeds.json`）：健全性缺陷 **0（内存）/ 0（类型）**；
  - 3 刀撤回变异（撤回 `.jni→.jn`、`cmdRun` 回退只查入口、分裂检查清单与装载清单）：**3 / 3 精准变红**；
  - `patch_census`：全 7 项指标相对 `origin/develop` **+0 零增减**；
  - `preflight` 与 `docs_audit`：详见任务日志 [`docs/log/tasks/T-20261129-d324-check-scope.md`](../log/tasks/T-20261129-d324-check-scope.md)。
- **台账**：`D324` 标为“已修复，待独立验收”；新登记范围外基线既有 Minor：`D325`（`check <目录>` `EISDIR`）、`D326`（`pkg.jni` 子包独立 `check` 逃逸假 `E0514`）、`D327`（`*<非引用标量>` `TyCoverageError`）。

## 验收结论

- **结论：** 已验收
- **报告：** [`2026-11-30_d324_check_scope_acceptance.md`](../tests/2026-11-30_d324_check_scope_acceptance.md)（claude-acceptance，2026-11-30，待验提交 `dc134d5c`）
- **要点：** 主控事实 regress 42/42、catalog 一致、impact_scan 预测外 0、fuzz 576531001 健全性 0/0；13 个留出探针（本地、成员导入、模块限定两跳、同名异源、配对可见域、闭包外不误拒、std 正例、去重计数、双入口对称）在基线与新版上对照全部符合预期；3 项修复都是根本解决，patch_census 零增长。D324 台账已追加“已验收（根本）”。
- **提醒：** 撤回变异采用实施方实测结果，验收线本轮没有独立重跑（见报告“流程摩擦”）。
- **补充（撤回变异独立重跑）：** 验收线回执提交后补跑了 6 刀撤回变异（撤回 `.jni → .jn`、run 只查入口、去掉 pkgAnchor、T4-M4 去掉去重、pkgAnchor 只比 m.path、`--json` 漏围栏码），6 / 6 变红，结论不变；详见报告“补充”一节。

---

## 人工决策记录（Q1：claude 回执无法解析）

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ ACCEPTING）
- **说明：** 回执以本会话 05:08 已提交的 StructuredOutput 为准，但提交号已过时：最新提交是 b1a5caab（补跑撤回变异 6/6 变红）。请直接按要求的 JSON 格式重交回执（commit 填 b1a5caab，并把撤回变异已独立重跑写进 summary / human_note），不要再做其他操作，不要后台运行或定时续跑。
- **拍板人与时间：** human，2026-11-30 14:32:28 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261129-d324-check-scope/decisions/T-20261129-d324-check-scope_Q1.md`
