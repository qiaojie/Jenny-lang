# 任务日志：`T-20261216-front-r1-1-pkg-jni-stubs`（前端重构 `R1-1`：包内无 `.jni` 测试夹具机械补齐 `.jni` 存根 + Q1=A 根治 `D498` + 返工闭合 `F1`/`D499`）

- **任务 ID**：`T-20261216-front-r1-1-pkg-jni-stubs`
- **批次**：`B-20261216-front-r0-r1`
- **工作分支**：`orch/T-20261216-front-r1-1-pkg-jni-stubs`（对照基准：`develop` @ `4999cbd3b`）
- **实施方**：`agy-code`
- **交接单**：[`docs/handoff/T-20261216-front-r1-1-pkg-jni-stubs.md`](../../handoff/T-20261216-front-r1-1-pkg-jni-stubs.md)
- **决策单**：[`docs/orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q1.md`](../../orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q1.md)（Q1 拍板选 A）、[`T-20261216-front-r1-1-pkg-jni-stubs_Q2.md`](../../orchestrator/batches/B-20261216-front-r0-r1/decisions/T-20261216-front-r1-1-pkg-jni-stubs_Q2.md)（Q2 拍板选 A）
- **当前状态**：🔎 自检通过，待独立验收

---

## 1. 做了什么

### 1.1 包内无 `.jni` 测试夹具全仓扫描与机械迁移（提交 `bc92a8873`）

使用编译器自身词法器/解析器/AST 打印器（`lexer.ts`、`rd_parser.ts`、`ast_printer.ts`、`attributes/registry.gen.ts`、`module/package.ts#loadPackage`）编写位于系统临时目录 `/tmp` 的一次性脚本，扫描 `compiler/tests/` 下全部处于 `Tapestry.toml` 包目录树内的 `.jn` 文件（运行完毕已清理全部临时脚本）：

| 统计维度 | 迁移前 | 迁移后 | 说明 |
| :--- | --: | --: | :--- |
| `compiler/tests/` 下包模式 `.jn` 总数 | 979 | 979 | 含 `spec_corpus` 802 个 `Tapestry.toml` + `sema/fixtures` 7 个 `Tapestry.toml` |
| 已有配对 `.jni` 文件数 | 87 | 710 | 新增 **623** 个 `.jni` 存根（含 7 个 `sema/fixtures/`、616 个 `spec_corpus/`） |
| 无配对 `.jni` 但含 `pub`/`pkg`/`pub import` 文件数 | 659 | **0** | 616 个新建 `.jni` 存根 + 43 个未导入入口/未使用兄弟改私有 |
| 无配对 `.jni` 但被其他模块 `import` 文件数 | 372 | **0** | 含 3 个纯私有被导入模块（`E0317-N6/b.jn`、`E0317-P3/b.jn`、`E0347-N22/m.jn`）补齐 `.jni` |
| 全仓配对 `.jn`/`.jni` 缺 Q8 `impl Trait`/`fn drop` | 2 | **0** | 补齐 `E0203-N36/case.jni`（`impl BadDef for OwnedBuf`）与 `E0207-P27/case.jni`（`impl Tr for OwnedBuf`）；另为 4 个含对外 `impl Trait` 的无 `.jni` 文件（`E0317-N6/case.jn`、`E0317-P3/case.jn`、`E0513-N1/case.jn`、`E0513-N2/json.jn`）配齐 `.jni` |
| 无配对 `.jni` 纯私有未导入入口 `.jn`（合规保留） | 226 | 269 | 原 226 个纯私有入口 + 43 个去 `pub` 入口/未导入兄弟（无 `pub`/`pkg`、未被 `import`、无对外类型 `drop`/`impl Trait`） |
| 显式豁免负例（`E0105`/`E0115`/`E0501` 专测保留无 `.jni` 导出） | — | **0** | 全部 `E0115` 既有配对 `.jni`；包内无解析出错的无 `.jni` 导出 `.jn`；`E0501-N3`/`N4`/`N5` 补 `.jni` 后均维持原 `E0501` 断言 |

**生成的 `.jni` 存根与 `.jn` 同步调整严格满足 Q1–Q4 / Q8 新口径**：
1. 顶层 `pub`/`pkg` 无体声明（`struct`/`enum`/`error`/`trait` 含默认体/`type`/`const`/`static`）、`pub import`（`E0519-N11/re.jn`）及 `impl` 内 `pub`/`pkg` 关联常量与 `delegate` 全部**搬移**到 `.jni` 并从 `.jn` 移除（提前满足 Q4=4A 与 `E0317`）；`struct` 私有字段完整保留在 `.jni` 布局中（满足 `R05 §1.1` 与全部 `E0519` 语料）；
2. `pub`/`pkg` 函数与 `impl` 方法签名仅携带声明属性（按 `attributes/registry.gen.ts` 分类保留 `@unsafe_api`/`@operator` 等，实现属性 `@safe`/`@trusted`、`mask`、`decreases` 与函数体留在 `.jn`）；`impl` 关联类型绑定（`E0207-N77/dep.jn`、`E0207-P33/dep.jn`）同步写入 `.jni` 并暂保留在 `.jn`（兼容现行 `E0511` 至 `R2a` 落 Q5）；
3. 43 个未导入包入口文件（及 1 个未导入兄弟 `E0520-P3/lib/unused_gc.jn`）改为私有声明以保持纯 `.jn` 入口路径（验证 `backend/js/run.ts#collectDecls` 与 `spec_corpus` 不要求入口函数标 `pub`）：
   - 仅含 `pub fn main()`（7 例）：`E0339-P9`、`E0345-P38`～`P41`、`E0347-P13`～`P14`；
   - `.jn` 含 `test "..."` 块的未导入入口（2 例）：`E0106-P11`、`E0355-P2`；
   - `pub` 声明引用本文件私有 `struct`/`error`/`trait`/`type`/`const` 的未导入入口（32 例）：`E0203-N7`/`P5`、`E0204-N22`/`N24`/`N48`～`N55`/`N61`～`N63`/`P15`/`P17`/`P26`/`P27`、`E0227-N42`、`E0329-P5`、`E0339-P68`、`E0344-P2`、`E0506-N1`/`P1`、`E0513-N17`、`E0515-P15`、`E0519-N4`/`N10`/`N29`/`N41`、`E0801-N18`；
   - 未导入兄弟 `E0520-P3/lib/unused_gc.jn`（1 例）与受 `D498` 影响的未导入入口 `E0506-P2/case.jn`（1 例）。

### 1.2 逐例前后对拍自证（525 例零漂移）

改动前对全部 525 条受影响用例（518 条包模式 `spec_corpus` + `E0203-N36` + `E0207-P27` + 5 组 `sema/fixtures`）捕获完整诊断码/坐标与 `jrt` 执行结果快照，迁移后逐例比对：
- **诊断码集合差异**：**0 / 525**（100% 一致，含全部 `E0519`、`E0501`、`E0114`、`E0115`、`E0105` 及两处 Q8 用例）；
- **`jrt` 执行结果差异**：**0 / 525**（100% 一致）；
- **仅坐标位移（诊断码集合与条数完全一致）**：17 例（声明搬入 `.jni` 导致行号由 `.jn` 移至 `.jni`，或去 `pub ` 后同行位移 4 列）。

### 1.3 按用户决策 Q1 选 A 根治基线缺陷 `D498`（提交 `849b219d6`、`0c8e2e6ee`）

首次运行 `node tools/orchestrator.ts verify`（提交 `bc92a8873`）在 `E49`（T12 `p1a_lower_tests` 62/63）暴露基线缺陷：当配对模块（如 `E0204-P32/sub.jn` + `sub.jni`）作为入口直检时，`check_file.ts#checkPairedSide` 对 `.jni` 侧复跑 `checkModuleReport(jniAst, [], ..., pkg)`（或直接运行 `jenny check sub.jni`），此时 `check.ts` 从 `[core, ...coreBps]` 收集的 `instByPos` 不含 `.jn` 函数体内的 `inst.call`/`inst.opCall`；`effect_inferencer.ts#applyNodeDropFacts` 已用 `!sigma.entry.covered(body.span)` 跳过未覆盖入口体，但 `backfillEntryInst`、`instantiateDropCalls` 与 `linkTraitDefault` 遗漏了同一守卫，导致未覆盖入口 `.jn` 函数体因缺失 `tyMapping` 误触发 FC-5 保守展开 `eff.any = true`，将同包依赖 `lib.io.Res.drop` 的 `IO` 效果错误归罪于 `sub.jn:7:24`（`Cell<i64>` 的 `a + b`）。

经用户决策 Q1 选 A 批准随本单根治并登记台账 **`D498`**（经 `node tools/ledger_seq.ts alloc D 1` 领号）：

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增回归锁 |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `D498`：配对模块双侧检查（`check .jn` 经 `checkPairedSide` 查 `.jni`，以及直检 `.jni`）时未覆盖入口 `.jn` 函数体误触发 FC-5 假报 `E0204` | `effect_inferencer.ts` 对未覆盖入口函数体仅在 `applyNodeDropFacts` 守卫 `sigma.entry.covered(body.span)`，在 `backfillEntryInst` / `instantiateDropCalls` / `linkTraitDefault` 漏守卫 | 全部依赖 `sigma.entry.covered` 区分当前遍覆盖范围的入口节点消费点：`applyNodeDropFacts`、`backfillEntryInst`、`inferEffects` 中 `instantiateDropCalls` 与 `linkTraitDefault` | 在 `compiler/src/verify/effect_inferencer.ts` 抽取单一守卫 `isUncoveredEntryNode(node, sigma)`，统一接入上述 4 处，使未覆盖入口体留待覆盖该体的 `.jn` 遍以完整 `instByPos` 检查并保留真实 FC-5 兜底 | **根本**（改在 `effect_inferencer.ts` 唯一入口覆盖判定处，零新增侧信道/旁注表，双向 `.jn`/`.jni` 同治） | `compiler/tests/sema/dropeff_tests.ts` `D498` 独立包正反例（`E0204-P32/sub.{jn,jni}` + 独立包 trait 默认体 `ok`/`bad` + 泛型算符 `bad_op`，全双方向） |

- **台账更新**：已按 `ledger_seq.ts alloc` 领号并在 [`docs/ledger/compiler.md`](../../ledger/compiler.md#d498) 新增 `D498` 总览行与详情卡片，状态置为 `待验收`（状态轨迹追记 `→ 已修，待独立验收`）。

### 1.4 返工：闭合验收发现 `F1` 与同触点基线缺陷 `D499`（提交 `b38d79af1`）

独立验收（[`2026-12-16_front_r1_1_pkg_jni_stubs_acceptance.md`](../../tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance.md)）确认夹具迁移部分合格，同时发现首轮 `D498` 修法让 `.jni` 遍跳过未覆盖 `.jn` 体的泛型析构实例化后，`.jni` 内 trait 默认体的循环规约（`invariant`/`decreases`）因 `checkSpecPurity` 仅在 `.jni` 遍对 `core` 运行而拿到不完整效果集，导致原本应报 `E0801` 的探针 `H01`、`H03`～`H05` 漏报（`F1`）；同一消费点还连带暴露基线既有的 `D499`（探针 `H06`，`.jni` trait 默认体循环规约调用持有带非泛型 `IO` 析构钩子类型 `Res` 的 `.jn` 函数同样漏报 `E0801`），而 `D500`（探针 `H07`，`.jn` 内循环规约调用本模块配对 `pub` 函数在 `spec_purity.ts#effectTagsOf` 按位置键查表失配）根因独立，不在本单范围。

**效果集（`EffectReport`）两个消费方在配对模块双遍检查中的明确分工**：

| 消费方 | 检查规则 | 负责遍 | 覆盖范围与去重机制 |
| :--- | :--- | :--- | :--- |
| **`E0204` / `E0506`**（`effect_inferencer.ts` 效果配额与掩码） | 推导函数体及析构点副作用并与包配额 / 函数掩码核对 | **`.jn` 遍**（`core = .jn, coreBps = [.jni]`） | `.jn` 遍同时覆盖 `.jn` 实现体与配对 `.jni` trait 默认体（`isUncoveredEntryNode === false`），拥有完整 `entryFacts` 与 `instByPos`，负责全部 `E0204`/`E0506`（含真实 FC-5 兜底）。`.jni` 遍（`core = .jni, coreBps = []`）在 `applyNodeDropFacts` 与 `instantiateDropCalls` 两处经 `isUncoveredEntryNode` 跳过未覆盖的 `.jn` 函数体，不触发假 FC-5 |
| **`E0801`**（`spec_purity.ts#checkSpecPurity` 规约纯度） | 校验循环 `invariant`/`decreases` 与函数 `decreases` 仅调用纯函数 | **`.jn` 遍查 `core` + `bpSpecTargets`**；**`.jni` 遍查 `core`** | `.jn` 遍中 `checkModuleReport` 已对含默认方法体的配对 `coreBps` 完成解析、定型与所有权检查，并产出覆盖 `.jn` 实现体与 `.jni` 默认体的完整 `EffectReport`；返工在该遍顺带记录含规约的配对蓝图 `bpSpecTargets`（含 `bpIdx ?? buildIndex(...)` 索引兜底以兼容 `case.jni` 为入口时 `typedCore` 已缓存的分支），用同一份完整 `specPurityEffects` 对 `core` 与 `bpSpecTargets` 一并执行 `checkSpecPurity`。`.jni` 遍仍查 `core` 负责无配对实现体的独立蓝图及非效果类纯度错误；跨遍同位置 `E0801` 由 `check_file.ts#recordSemaDiag` 按 `${code}@${absFile}:${startLine}:${startCol}` 去重 |

**返工修复总表**：

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增回归锁 |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `F1`（`H01`、`H03`～`H05`）与 `D499`（`H06`）：配对 `.jni` trait 默认体循环规约在 `.jni` 遍拿到缺 `.jn` 析构事实/泛型析构实例化的不完整效果集，漏报 `E0801` | `sema/check.ts#checkModuleReport` 仅对 `file: core` 调用 `checkSpecPurity`，未对已在本遍完成定型/所有权检查且共享完整 `EffectReport` 的配对 `coreBps` 执行纯度检查 | 所有配对 `.jni` 中带默认方法体且含规约子句（`hasTraitDefaultBody(bp) && hasSpecClauses(bp)`）的模块，无论从 `.jn` 还是 `.jni` 入口检查 | 在 `compiler/src/sema/check.ts#checkModuleReport` 收集 `bpSpecTargets`（并在 `bpIdx` 因 `typedCore` 已缓存而为 `null` 时按同参数调用 `buildIndex`），在 `inferEffects` 产出完整 `specPurityEffects` 后对 `core` 与 `bpSpecTargets` 一并执行 `checkSpecPurity`；不退回 FC-5 保守展开，不做探针形状特判 | **根本**（同一处统一解决 `F1` 与基线 `D499`，双入口 `.jn`/`.jni` 完全对称） | `compiler/tests/sema/dropeff_tests.ts` `D498/D499 返工锁`（自包含临时包覆盖 `H01` 泛型析构、`H02` 纯泛型对照、`H06` 直接钩子，双入口 × `[IO]`/`[]` 全组合） |
| 验收报告 §5 `M2`/`M3` 冗余守卫：`effect_inferencer.ts` 中 `backfillEntryInst` 与 `linkTraitDefault` 上的 `isUncoveredEntryNode` / `!entry.covered` 守卫无实效 | 首轮统一守卫时连带加上的两处空操作分支（`entry.instAt(gc.span)` 对未覆盖体本就返回 `undefined`，且 `linkTraitDefault` 的 `gc.tyMapping` 同样为 `undefined`） | `effect_inferencer.ts` 中全部 `isUncoveredEntryNode` 调用点 | 移除 `backfillEntryInst` 与 `linkTraitDefault` 两处冗余守卫，仅保留 `applyNodeDropFacts` 与 `instantiateDropCalls` 两处实效守卫，并更新注释写清 `E0204`/`E0801` 消费方分工 | **根本**（精简至最小充分守卫集合） | 同上（撤回变异逐刀验证两处实效守卫） |

- **台账更新**：
  - [`docs/ledger/compiler.md#d498`](../../ledger/compiler.md#d498)：修法说明仅末尾追加返工方案与 `E0204`/`E0801` 两消费方分工，状态轨迹末尾追加 `→ 返工闭合 F1，待独立验收`；
  - [`docs/ledger/compiler.md#d499`](../../ledger/compiler.md#d499)：同修法自然覆盖探针 `H06`，总览表状态由 `开放` 推进为 `待验收`，状态轨迹末尾追加 `→ 已修，待独立验收`；
  - `D500`（`H07`）：根因在 `spec_purity.ts#effectTagsOf` 键查表，与本单独立，保持 `开放` 未改动。

### 1.5 返工 2：按用户决策 Q2 选 A 实施结构修法，彻底覆盖 `.jni` 全部围栏段（提交 `1a4158492`）

返工复核（[`2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework.md`](../../tests/2026-12-16_front_r1_1_pkg_jni_stubs_acceptance_rework.md)）指出首轮返工的 `bpSpecTargets` 仅覆盖 `jenny_decl` 中的 trait 默认体（判为补丁），循环规约写在 `.jni` 的 `jenny_test` 段时（探针 `H10` 与 `H12`）因 `.jn` 遍看不到 `jenny_test` 段仍漏报 `E0801`；用户决策 Q2 拍板选 **A**：按复核报告 §7 的结构修法，将 `.jni` 各段（`jenny_decl` 与 `jenny_test`）的规约纯度检查推迟到两侧都查完后统一用 `.jn` 遍完整效果集执行，删除 `bpSpecTargets`，并补齐 `H10`～`H12` 常驻测试与撤回变异。

**最终效果集（`EffectReport`）两消费方在配对模块双遍检查中的统一结构分工**：

| 消费方 | 负责时机与入口 | 消费的效果集 | 覆盖范围与兜底 |
| :--- | :--- | :--- | :--- |
| **`E0204` / `E0506`**（`effect_inferencer.ts`） | `.jn` 遍（`core = .jn, coreBps = [.jni]`） | `.jn` 遍产出的完整 `EffectReport`（同时覆盖 `.jn` 体与 `.jni` trait 默认体） | `.jni` 遍经 `applyNodeDropFacts` 与 `instantiateDropCalls` 两处 `isUncoveredEntryNode` 跳过未覆盖 `.jn` 体，不触发假 FC-5 |
| **`E0801`**（`spec_purity.ts#checkSpecPurity`） | `.jn` 段就地执行；`.jni` 各段（`jenny_decl` 与 `jenny_test`）经 `checkModuleReport(..., deferSpecPurity = true)` 回传 `runSpecPurity` 闭包，由 `check_file.ts#runFrontendCore` 在两侧检查完成后统一执行 | `.jn` 遍产出的完整 `jnEffects` | 覆盖 `.jni` 全部合法围栏段（`jenny_decl` 默认体与 `jenny_test` 测试块，无论从 `.jn` 还是 `.jni` 入口）；无配对 `.jn` 或 `.jn` 解析阻断致 `jnEffects === undefined` 时自动退回本 `.jni` 段自身 `specPurityEffects`（`effects ?? inferSingle(core)`）；诊断按原段/配对通道经 `recordSemaDiag` 去重路由 |

**返工 2 修复总表**：

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增回归锁 |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `F1` 残留（`H10`）与 `D499` 在 `jenny_test` 段的同源漏报（`H12`），以及清理首轮 `bpSpecTargets` 补丁 | `.jni` 遍缺少 `.jn` 函数体的析构点与泛型实例化事实，却就地以不完整 `EffectReport` 执行 `checkSpecPurity`；首轮 `bpSpecTargets` 仅补查 trait 默认体，漏掉 `jenny_test` 段 | 配对 `.jni` 文件的全部围栏段（`jenny_decl` 与 `jenny_test`），以及独立 `.jni` 无配对 `.jn` 的兜底路径，无论入口是 `.jn` 还是 `.jni` | ① 删除 `compiler/src/sema/check.ts` 中的 `bpSpecTargets` 补查与多余导入，为 `checkModuleReport` 新增 `deferSpecPurity` 选项与 `CheckReport.runSpecPurity`；② 在 `compiler/src/check_file.ts#runFrontendCore` 收集 `.jn` 遍 `jnEffects`，将全部 `.jni` 段的 `runSpecPurity` 推迟至两侧查完后统一用 `jnEffects` 执行；③ 同步更新 `compiler/src/verify/effect_inferencer.ts` 注释 | **根本**（从消费时机根除“不完整效果集被当完整集消费”问题，覆盖 `.jni` 全段，零补丁分支，零新增模块级状态） | 扩充 `compiler/tests/sema/dropeff_tests.ts` `D498/D499 返工锁`，覆盖 `jenny_decl`（`H01`/`H02`/`H06`）与 `jenny_test`（`H10`/`H11`/`H12`）双入口 × `[IO]`/`[]` 全组合 |

- **台账更新**：
  - [`docs/ledger/compiler.md#d498`](../../ledger/compiler.md#d498)：修法说明末尾只追加 Q2=A 结构修法，状态轨迹末尾追加 `→ 返工 2 结构修法（Q2=A），待独立验收`；
  - [`docs/ledger/compiler.md#d499`](../../ledger/compiler.md#d499)：修法说明末尾只追加 Q2=A 结构修法覆盖 `H06`+`H12`，状态轨迹末尾追加 `→ 返工 2 补齐 jenny_test 位置（H12），待独立验收`；
  - `D500`（`H07`）与 `D501`（`H15`）：均根因独立、不在本单范围，保持 `开放` 未改动。

---

## 2. `impact_scan` 预测清单（`impact-predict`）

由于本单在修改 `compiler/src/verify/effect_inferencer.ts` 的同时迁移了 623 个包模式夹具 `.jni` 存根，以下 43 个自身文件内容未改的 `.jn`/`.jni` 文件因同目录新建 `.jni` 存根或依赖 `.jn` 行号前移而发生跨文件诊断行号位移（或配对 `.jni` 新增同码 `E0501@2:1`），**诊断码集合 100% 不变，新增拒绝 = 0、新增接受 = 0**：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": [
    "compiler/tests/spec_corpus/E0106/E0106-N54/case.jn",
    "compiler/tests/spec_corpus/E0106/E0106-N55/case.jn",
    "compiler/tests/spec_corpus/E0106/E0106-N56/case.jn",
    "compiler/tests/spec_corpus/E0106/E0106-N57/case.jn",
    "compiler/tests/spec_corpus/E0106/E0106-N58/case.jn",
    "compiler/tests/spec_corpus/E0106/E0106-N59/case.jn",
    "compiler/tests/spec_corpus/E0106/E0106-P15/case.jn",
    "compiler/tests/spec_corpus/E0106/E0106-P16/case.jn",
    "compiler/tests/spec_corpus/E0109/E0109-N4/case.jn",
    "compiler/tests/spec_corpus/E0109/E0109-N4/lib/mod.jni",
    "compiler/tests/spec_corpus/E0109/E0109-N5/case.jn",
    "compiler/tests/spec_corpus/E0109/E0109-N5/lib/mod.jni",
    "compiler/tests/spec_corpus/E0109/E0109-N6/case.jn",
    "compiler/tests/spec_corpus/E0109/E0109-N6/lib/mod.jni",
    "compiler/tests/spec_corpus/E0109/E0109-P3/case.jn",
    "compiler/tests/spec_corpus/E0109/E0109-P3/lib/mod.jni",
    "compiler/tests/spec_corpus/E0204/E0204-N10/case.jn",
    "compiler/tests/spec_corpus/E0204/E0204-N5/case.jn",
    "compiler/tests/spec_corpus/E0204/E0204-N6/case.jn",
    "compiler/tests/spec_corpus/E0204/E0204-N7/case.jn",
    "compiler/tests/spec_corpus/E0204/E0204-N9/case.jn",
    "compiler/tests/spec_corpus/E0211/E0211-N67/case.jn",
    "compiler/tests/spec_corpus/E0211/E0211-N68/case.jn",
    "compiler/tests/spec_corpus/E0211/E0211-N69/case.jn",
    "compiler/tests/spec_corpus/E0211/E0211-N70/case.jn",
    "compiler/tests/spec_corpus/E0211/E0211-N72/case.jn",
    "compiler/tests/spec_corpus/E0211/E0211-N73/case.jn",
    "compiler/tests/spec_corpus/E0211/E0211-N75/case.jn",
    "compiler/tests/spec_corpus/E0211/E0211-N76/case.jn",
    "compiler/tests/spec_corpus/E0211/E0211-N85/case.jn",
    "compiler/tests/spec_corpus/E0211/E0211-N86/case.jn",
    "compiler/tests/spec_corpus/E0225/E0225-N4/case.jn",
    "compiler/tests/spec_corpus/E0225/E0225-N5/case.jn",
    "compiler/tests/spec_corpus/E0317/E0317-N29/a.jn",
    "compiler/tests/spec_corpus/E0317/E0317-N29/a.jni",
    "compiler/tests/spec_corpus/E0317/E0317-N6/b.jn",
    "compiler/tests/spec_corpus/E0317/E0317-N6/case.jn",
    "compiler/tests/spec_corpus/E0501/E0501-N3/a1.jn",
    "compiler/tests/spec_corpus/E0501/E0501-N3/a2.jn",
    "compiler/tests/spec_corpus/E0513/E0513-N2/case.jn",
    "compiler/tests/spec_corpus/E0513/E0513-N2/json.jn",
    "compiler/tests/spec_corpus/E0514/E0514-N2/src_a.jn",
    "compiler/tests/spec_corpus/E0514/E0514-N2/src_b.jn"
  ]
}
```

---

## 3. 提交记录

- `bc92a8873`：`[agy-code] test(corpus): 前端重构 R1-1——包内测试夹具机械补齐 623 个 .jni 存根、43 个入口去 pub、2 处 Q8 补齐（525/525 诊断与 jrt 零漂移）`
- `849b219d6`：`[agy-code] feat(compiler): 按 Q1=A 根治 D498——effect_inferencer 统一 isUncoveredEntryNode 守卫消除配对侧空 instByPos 假报 E0204（dropeff 14/14、p1a 63/63、tsc 0 错）`
- `0c8e2e6ee`：`[agy-code] test(corpus): D498 回归锁按独立包隔离 ok/bad/bad_op 夹具（dropeff 14/14，双向正反例与撤回变异全击杀）`
- `36606792d`：`[agy-code] docs(tasks): T-20261216-front-r1-1-pkg-jni-stubs 补齐任务日志与 impact-predict 预测清单（待 verify 全量回填）`
- `e0c287fa7`：`[agy-code] docs(tasks): T-20261216-front-r1-1-pkg-jni-stubs 回填 verify 全量实测与交接单完成情况汇总`
- `b38d79af1`：`[agy-code] fix(sema): 返工闭合 F1/D499——配对 coreBps 规约按完整效果集查 E0801 并清理 D498 冗余守卫`
- `265d83ec5`：`[agy-code] docs(tasks): T-20261216-front-r1-1-pkg-jni-stubs 返工回填 verify 实测与交接单完成情况汇总`
- `1a4158492`：`[agy-code] fix(sema): 按 Q2=A 结构修法统一推迟 .jni 各段规约纯度检查至消费 .jn 遍完整效果集`

---

## 4. 验证实测

### 4.1 局部单测、G2 先红、撤回变异、补丁指标与新种子 Fuzz（提交 `0c8e2e6ee`）

- **G2 先红**：在修复前新增 `dropeff_tests.ts` `D498` 回归锁，实测 `FAIL D498`（`E0204-P32/sub.jn` 报 `E0204_EFFECT_GRANT_VIOLATION`，`13/14`）；修复后 `dropeff_tests.ts` **`14/14` 全过**、`npm run typecheck` **0 错误**、`p1a_lower_tests.ts` **`63/63` 全过**（`sanitize=true`）。
- **撤回变异（导出副本 2 刀）**：
  - Cut 1（撤掉 `inferEffects` 中 `instantiateDropCalls` 前的 `!uncoveredEntry` 守卫）：`dropeff_tests.ts` 变红，`FAIL D498`（`E0204-P32/sub.jn 不应假报 E0204`），击杀；
  - Cut 2（使 `isUncoveredEntryNode` 对入口模块恒返 `true`）：`dropeff_tests.ts` 变红，`FAIL D498`（`配对 bad_op.jn 真实 Cell<Res> 算符违例必须报 E0204`）及既有 `D133` 用例失败，击杀。
- **补丁指标（`python3 docs/tests/patch_census.py compiler <develop>/compiler`）**：总计 `S=108 / F=45 / T=7 / R=214 / W=173 / K=39 / G=13`，`verify/effect_inferencer.ts` 保持 `S=1, F=1, T=0, R=1, W=4, K=0, G=0`（相对 `develop` 全项净增均为 **0**）。
- **新种子模糊测试**（批次号段登记于 `docs/orchestrator/batches/B-20261216-front-r0-r1/fuzz_seeds.json`，`seed = 889837001`，`n = 3000`）：语料种子 3078、变异体 2068（跳过 932）、参考执行 434343 步；接受 315（干净 242，未验证 73），**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0，退出码 0。

### 4.2 提交态全量回归与预检（`node tools/orchestrator.ts verify` @ `36606792d`）

- **`node tools/orchestrator.ts verify`**：**通过**（提交 `36606792d`，耗时 `1432.9s`，已由主控入账）：
  - `preflight`：通过（第 1、3、4、5、6、7、8 项全过，第 9 项未触及 `formal/` 跳过，第 2 项三件套闭环随本文档提交由 `PREFLIGHT` 核对）；
  - 第 6 项 `impact_scan` 预测比对：**通过**（预测外变化 **0**；43 项跨文件坐标位移与上文 `impact-predict` 100% 匹配，新增拒绝 0、新增接受 0）；
  - 第 8 项 `patch_census` 自动实跑：**通过**（合计 `S=108 F=45 T=7 R=214 W=173 K=39 G=13`，相对 `develop` 全项净增 0）；
  - **`regress`**：**`52/52` 全绿**（含 `E16` 规范语料、`E19` `tsc` 0 错误、`E49` `c99_abi_lower_tests` 23/23、`E50` `c99_diff` Clang+GCC、`E51`/`E52` Z3）；
  - **`regress --catalog`**：**一致**。
- **`node compiler/tools/docs_audit.ts`**：退出码 `0`（失效链接 `0` 个）。

### 4.3 返工验证实测（提交 `b38d79af1`）

- **G2 先红后绿**：
  - 改码前实跑留出探针 `node docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs` 复现 **24 格不符**（`H01`、`H03`～`H07` × 4；`H02`、`H08`、`H09` 全符合）；先将自包含的 `D498/D499 返工锁` 写入 `compiler/tests/sema/dropeff_tests.ts`，改码前实跑确认 **变红**（`FAIL D498/D499 返工锁`：`H01 [IO] case.jn` 实得 `[]` 而非 `["E0801"]`，`14/15`）。
  - 改码后实跑：
    - `cd compiler && node tests/sema/dropeff_tests.ts`：**`15/15` 全过**；
    - `node docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs`：**32/36 格符合**——`H01`、`H02`、`H03`、`H04`、`H05`、`H06`、`H08`、`H09` 全部 4 格 100% 符合；仅余 `H07_jn_spec_paired_callee` 4 格不符（独立基线缺陷 `D500`，不在本单范围）；
    - `cd compiler && npm run typecheck`：**0 错误**；
    - `cd compiler && node tools/spec_corpus.ts --only=E0801,E0204,E0506`：**`128/128` 通过**（gap 0、known 0）；
    - `cd compiler && node tests/c99/p1a_lower_tests.ts`：**`63/63` 通过**（`sanitize=true`）。
- **撤回变异（导出副本 3 刀，`git archive HEAD` 于 `/tmp`，结束后已清理）**：
  - Cut 1（撤回 `sema/check.ts` 中 `bpSpecTargets.flatMap(...)`）：`dropeff_tests.ts` 退出码 `1`，`FAIL D498/D499 返工锁`（`H01 [IO] case.jn` 实得 `[]` 而非 `["E0801"]`），击杀；
  - Cut 2（撤回 `effect_inferencer.ts` 中 `instantiateDropCalls` 前的 `!uncoveredEntry`）：`dropeff_tests.ts` 退出码 `1`，`FAIL D498 配对模块双侧检查`（`E0204-P32/sub.jn` 假报 `E0204`）与 `FAIL D498/D499 返工锁`（`H02 [IO] case.jn` 假报 `E0801`）双双变红，击杀；
  - Cut 3（过宽守卫：使 `isUncoveredEntryNode` 对入口模块恒返 `true`）：`dropeff_tests.ts` 退出码 `1`，`FAIL D133-4`（`[]` vs `["IO"]`），击杀。
- **补丁指标（`python3 docs/tests/patch_census.py compiler <develop>/compiler`）**：总计 `S=108 / F=45 / T=7 / R=214 / W=173 / K=39 / G=13`，相对 `develop` 全项净增均为 **0**。
- **返工新种子模糊测试**（批次号段登记于 `docs/orchestrator/batches/B-20261216-front-r0-r1/fuzz_seeds.json`，`seed = 889837003`，`n = 3000`）：语料种子 3078、变异体 2051（跳过 949）、参考执行 521098 步；不可达语句变多 0；接受 330（干净 242，未验证 88），**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0，退出码 0。
- **提交态全量回归与预检（`node tools/orchestrator.ts verify` @ `b38d79af`）**：**通过**（耗时 `1706.6s`，已由主控入账）：
  - `preflight`：通过（已跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）；
  - 第 6 项 `impact_scan` 预测比对：**通过**（预测外变化 **0**）；
  - 第 8 项 `patch_census` 自动实跑：**通过**（合计 `S=108 F=45 T=7 R=214 W=173 K=39 G=13`，全项净增 0）；
  - 第 9 项形式化门禁：未触及 `formal/` 触发路径，跳过；
  - **`regress`**：**`52/52` 全绿**；
  - **`regress --catalog`**：**一致**。

### 4.4 返工 2 验证实测（提交 `1a4158492`，含 `check_file.ts` 触发项补充核对）

- **G2 先红后绿**：
  - 改码前实跑 `node docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs` 复现 **16 格不符**（`H07`×4、`H10`×4、`H12`×4、`H15`×4）；先将 `H10`～`H12` 写入 `compiler/tests/sema/dropeff_tests.ts` 改码前实跑确认 **变红**（`FAIL D498/D499 返工锁`：`H10 [IO] case.jn` 实得 `[]` 而非 `["E0801"]`，`14/15`）。
  - 改码后实跑：
    - `cd compiler && node tests/sema/dropeff_tests.ts`：**`15/15` 全过**；
    - `node docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs`：**52/60 格符合**——`H01`～`H06`、`H08`～`H14` 全部 4 格 100% 符合；仅余不在本单范围的 `H07`（`D500`）×4 与 `H15`（`D501`）×4 共 8 格不符；
    - `cd compiler && npm run typecheck`：**0 错误**；
    - `cd compiler && node tools/spec_corpus.ts --only=E0801,E0204,E0506`：**`128/128` 通过**（gap 0、known 0）；
    - `cd compiler && node tests/c99/p1a_lower_tests.ts`：**`63/63` 通过**（`sanitize=true`）；
    - `cd compiler && node tools/state_guard.ts`：**self-test 27/27 通过**（src 扫描 9 项与登记一致，零新增模块级可变状态）。
- **撤回变异（导出副本 5 刀，`git archive HEAD` 于 `/tmp`，结束后已清理）**：
  - Cut 1（`check_file.ts` 推迟补跑改传 `undefined` 不传 `jnEffects`）：`dropeff_tests.ts` 退出码 `1`，`FAIL D498/D499 返工锁`（`H01 [IO] case.jn` 实得 `[]` 而非 `["E0801"]`），击杀；
  - Cut 2（撤回 `checkPairedSide` 的 `jnEffects` 收集，模拟 `.jni` 入口缺失 `.jn` 效果集）：`dropeff_tests.ts` 退出码 `1`，`FAIL D498/D499 返工锁`（`H01 [IO] case.jni` 实得 `[]` 而非 `["E0801"]`），击杀；
  - Cut 3（撤回 `effect_inferencer.ts` 中 `instantiateDropCalls` 前的 `!uncoveredEntry`）：`dropeff_tests.ts` 退出码 `1`，`FAIL D498 配对模块双侧检查`（`E0204-P32/sub.jn` 假报 `E0204`）与 `FAIL D498/D499 返工锁`（`H02 [] case.jn` 假报 `E0204`）双双变红，击杀；
  - Cut 4（过宽守卫：使 `isUncoveredEntryNode` 对入口模块恒返 `true`）：`dropeff_tests.ts` 退出码 `1`，`D133-4`/`D133-8`/`D498`/`D498/D499 返工锁` 全面变红，击杀；
  - Cut 5（仅推迟 `jenny_decl` 段、不推迟 `jenny_test` 段）：`dropeff_tests.ts` 退出码 `1`，`H01`/`H02`/`H06` 均通过后精准在 `H10 [IO] case.jn`（实得 `[]` 而非 `["E0801"]`）变红，独立验证 `jenny_test` 段锁有效，击杀。
- **补丁指标（`python3 docs/tests/patch_census.py compiler <develop>/compiler`）**：总计 `S=108 / F=45 / T=7 / R=214 / W=173 / K=39 / G=13`，相对 `develop` 全项净增均为 **0**。
- **返工 2 新种子模糊测试**（批次号段登记于 `docs/orchestrator/batches/B-20261216-front-r0-r1/fuzz_seeds.json`，`seed = 889837005`，`n = 3000`）：语料种子 3078、变异体 2054（跳过 946）、参考执行 191222 步；不可达语句变多 0；接受 297（干净 217，未验证 80），**健全性缺陷 0（内存）/ 0（类型）**，审计缺陷 0，退出码 0。
- **触及 `check_file.ts`（`E16X_FULL_TRIGGERS`）附加交叉验证**：`cd compiler && node tools/spec_corpus.ts --cross-check`：**3553 条 × 5 遍（顺序 / 倒序 / 随机#20261114 / 随机#20260901 / 随机#7）+ CLI 壳抽检 16 条，差异 0**（耗时 `445.3s`）。
- **提交态全量回归与预检（`node tools/orchestrator.ts verify` @ `1a415849`）**：**通过**（耗时 `1737.6s`，已由主控入账）：
  - `preflight`：通过（已跳过第 2 项三件套闭环，留待 `PREFLIGHT` 核对）；
  - 第 6 项 `impact_scan` 预测比对：**通过**（预测外变化 **0**）；
  - 第 8 项 `patch_census` 自动实跑：**通过**（合计 `S=108 F=45 T=7 R=214 W=173 K=39 G=13`，全项净增 0）；
  - 第 9 项形式化门禁：未触及 `formal/` 触发路径，跳过；
  - **`regress`**：**`52/52` 全绿**；
  - **`regress --catalog`**：**一致**。

---

## 5. 没做 / 交接

- **提交号**：首轮实现与测试提交 `bc92a8873`、`849b219d6`、`0c8e2e6ee`；返工 1 提交 `b38d79af1`；返工 2 结构修法提交 `1a4158492`。
- **修法性质汇总**：根本解决 2 项（`D498` / `F1` 与基线缺陷 `D499` 的全部 `.jni` 位置，规则收口于 `compiler/src/verify/effect_inferencer.ts#isUncoveredEntryNode` + `compiler/src/sema/check.ts#checkModuleReport(deferSpecPurity)` + `compiler/src/check_file.ts#runFrontendCore` 统一推迟至两侧查完后消费 `jnEffects`，首轮 `bpSpecTargets` 补丁已删除），补丁 0 项，临时措施 0 项；补丁指标全项净增 0。
- **已知未做（范围外）**：静态测试夹具已 100% 配齐 `.jni`；`compiler/tests/` 下动态构造临时 `Tapestry.toml` 包的 `.ts` 测试脚本不在本单范围内（详见 §6 告知）；基线缺陷 `D500`（`H07`，`spec_purity.ts#effectTagsOf` 查键失配）与 `D501`（`H15`，`spec_purity.ts` 未按调用点实参实例化 `dropCalls`）根因独立，不在本单范围内，保持 `开放`。

---

## 6. 需留意事项（告知）

1. **按 Q1=A 与 Q2=A 结构修法根治 `D498`、`F1` 与 `D499`（全 `.jni` 段）**：删除首轮仅覆盖 trait 默认体的 `bpSpecTargets` 补查，改为在 `sema/check.ts` 与 `check_file.ts` 将 `.jni` 全部围栏段（`jenny_decl` 与 `jenny_test`）的 `E0801` 纯度检查推迟至两侧查完后统一消费 `.jn` 遍完整 `EffectReport`，`H01`～`H06`、`H08`～`H14` 双入口全符合，[`docs/ledger/compiler.md`](../../ledger/compiler.md) 中 `D498`、`D499` 均保持 `待验收` 并追加状态轨迹；独立基线缺陷 `D500`（`H07`）与 `D501`（`H15`）保持 `开放`。
2. **触及 `check_file.ts` 的全量校验提醒**：本次结构修法触及 `compiler/src/check_file.ts`（`E16X_FULL_TRIGGERS`），实施侧已自跑 `spec_corpus.ts --cross-check`（3553×5 + CLI 16 差异 0）与 `state_guard.ts`（27/27 全过，零新增模块级状态），验收回归将自动升档为 `regress --full`。
3. **供 `R1-2` 知情（`.ts` 动态内联包测试）**：全仓扫描发现 `compiler/tests/` 下除本次迁移的静态 `.jn` 夹具外，尚有 **26 个 `.ts` 测试脚本**在临时目录动态生成 `Tapestry.toml` 包（如 `sema/pkg_identity_tests.ts` 54 处、`sema/flow_summary_tests.ts` 44 处、`ffi/run_tests.ts` 15 处、`c99/p1a_lower_tests.ts`、`c99/domains_modules_tests.ts` 等），其中部分内联 `.jn` 含 `pub` 但未配 `.jni`；`R1-2` 开启 Q6（`E0115`/`E0501`）门禁时须同步核查并补齐这些脚本内的内联 `.jni`。
4. **本批次新登记 fuzz 种子**：已在 `docs/orchestrator/batches/B-20261216-front-r0-r1/fuzz_seeds.json` 依次追加登记 `seed = 889837001`（首轮）、`889837003`（返工 1）、`889837005`（返工 2，均为 `phase: "IMPLEMENTING"`），均 0 健全性缺陷。

---

## 7. 流程摩擦

无。
