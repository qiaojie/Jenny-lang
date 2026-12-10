# Ref-4b 独立验收报告：拆解 `backend/lower/` 4 个巨型闭包函数（单函数 ≤ 500 行，不动 `arena_elide.ts`）

- **任务：** `T-20261210-ref-4b-lower-mega-fns`（批次 `B-20261210-ref-c99-lower` 第 2 单）
- **交接单：** [`docs/handoff/T-20261210-ref-4b-lower-mega-fns.md`](../handoff/T-20261210-ref-4b-lower-mega-fns.md) · **任务日志：** [`docs/log/tasks/T-20261210-ref-4b-lower-mega-fns.md`](../log/tasks/T-20261210-ref-4b-lower-mega-fns.md)
- **验收线：** claude-acceptance · **日期：** 2026-12-10（对拍跑到 2026-12-11 凌晨）
- **验收对象：** `3f86ddba`（实现提交 `0dba3697`，第 0 步设计卡 `2018aa1a`；相对 merge-base `1023c1a7` 改动 12 个文件，其中编译器源码只有 `backend/lower/` 下 4 个目标文件）；验收 worktree 起点 `b1aaa8d5`（只多一笔主控登记 fuzz 种子的文档提交）
- **基线对照副本：** `/tmp/jenny_orch_export_f7cojg`（merge-base，只读）
- **留出探针：** [`2026-12-10_ref_4b_lower_mega_fns_acceptance_probes/`](./2026-12-10_ref_4b_lower_mega_fns_acceptance_probes/README.md)

## 结论

**已验收。** 纯结构重构，没有发现任何行为变化，也没有本单引入的健全性缺陷（`metrics.soundness_defects = 0`）。依据：

1. TS AST 独立扫描：基线 `backend/lower/` 有 7 个超 500 行函数（`mono` 2、`gc_roots` 2、`gc_guards` 2、`layout` 1），拆后为 **0**，4 个目标文件最长函数分别是 291 / 284 / 261 / 201 行，与实施方所报一致；
2. 全语料 3,327 个单元 × 共 26,044 个比较项（JS 后端产物、GC 守卫审计报告、jrt 侧 `lowerModuleGc` 快照、`--dump-lower`、C99 产物、C99 侧 `lowerModuleGc` 快照）与基线比较，扣除查明的路径噪声后**全部一致**；
3. 856 个入口（全部 `benchmarks/**/*.jni` + 规范语料中可降级的接受单元）用同一份输入路径对拍：3,318 份 `tests` 入口 C99 全量发射、176 份 `main` 入口发射、1,659 份 `--dump-lower`、1,624 份 `lowerModuleGc` 快照，以及全部报错（错误码 + 消息）都与基线**逐字节一致**；
4. 12 个留出探针入口（新写 5 个 + 复用 Ref-3 的 7 个）在基线和待验上的 check / jrt / C99 结果与降级产物逐字节一致；
5. 4 刀有效撤回变异全部让 `E44` / `E49` / `E50` 精准变红（另有 1 刀查明是近似等价变异，见 §3）。

另有一处日志数字笔误和两条提醒，见“需留意事项”。

---

## 1. 主控实测事实（导出副本，直接采用，未重跑）

| 门禁 | 结果 |
| :--- | :--- |
| `regress --full --fast` | ✅ **50 / 50**（复用 PREFLIGHT 在 `0dba3697` 上的实测，之后的改动都不在回归输入范围；`E16x --full --fast` 本次实跑：3238 条 × 2 遍 + CLI 抽检 16 条，差异 0，23.4 秒） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` 合计 | `S=98  F=41  T=5  R=214  W=161  K=32  G=13` |
| `impact_scan` | 可比文件 9024 个；**预测清单之外的变化 0 处** |
| 新种子 `fuzz` | 种子 `246930003`：退出码 0，健全性缺陷 **0（内存）/ 0（类型）**，GC 审计缺陷 0，R5b 不可达变多 0 |
| `fuzz --gc-fault` | 种子 `246930004`：退出码 0，健全性缺陷 **0 / 0**，GC 审计缺陷 0，R5b 不可达变多 0 |
| `formal_check` X1–X6 | 未跑（没有触及 `formal/` 触发路径） |
| 关键分项 | `E19` tsc 0 错误；`E23` / `E24` 健全性缺陷 0/0；`E37` src 9 项（复位 6、豁免 3）；`E43` 48 个文件 0 违规、自检 40/40；`E44` 32 通过 0 失败；`E49` 16/16；`E50` clang `runtimeDiffPassed=76`、`compileOnlyDriverLimitPassed=4`、`failed=0`，GCC 常驻档通过 |

事实块没有标出任何异常项或硬红线。

## 2. 验收线独立核查

### 2.1 函数长度、守卫与结构审计

- **TS AST 独立扫描**（`scripts/fn_len.mjs`，对基线和待验 `backend/lower/` 各跑一遍，统计全部顶层与嵌套函数）：

  | 文件 | 基线最长函数 | 基线超 500 行 | 待验最长函数 | 待验超 500 行 |
  | :--- | :--- | ---: | :--- | ---: |
  | `mono.ts` | `collectMonoProgram` 1,701 行、`scanExpr` 626 行 | 2 | `scanExpr` 291 行 | 0 |
  | `gc_roots.ts` | `lowerModuleRoots` 1,258 行、`lowerUnit` 1,109 行（`walkExpr` 497 行贴线） | 2 | `walkExprRoots` 284 行 | 0 |
  | `gc_guards.ts` | `analyzeGcGuards` 890 行、`analyzeBody` 660 行 | 2 | `walkExprGuards` 261 行 | 0 |
  | `layout.ts` | `LayoutRegistry.lowerInternal` 759 行 | 1 | `lowerBuiltinNominalLayout` 201 行 | 0 |
  | 其余 4 个文件 | 未改动，最长为 `gc_typeinfo.ts` `createGcTypeInfoRegistry` 450 行 | 0 | 同左 | 0 |

- **结构审计脚本复跑**：`docs/tests/2026-12-10_ref4b_lower_audit/audit.ts` 在待验树上 **26 / 26 通过**（`ALL REF-4B STRUCTURAL AUDITS PASSED`）；把同一脚本放进基线拷贝里跑，**14 FAIL / 12 PASS**，FC-1 精确报出上表 7 个超限函数。脚本实际是 26 项检查、445 行；实施日志写的“27 / 27”“15 FAIL / 12 PASS”“360 行”是笔误（见需留意 1）。
- **`patch_census` 双目录**：基线和待验逐文件、逐列完全相同（4 个目标文件分别是 `gc_guards` 7/3/0/0/5/0/1、`gc_roots` 6/2/2/0/5/0/0、`layout` 0/0/0/0/2/0/0、`mono` 3/2/0/0/6/0/0），合计 7 项全 `+0`，与实施日志一致。第 0 步核对补充预计 F 指标可能因归属漂移变化，实测没有漂移。
- **改动范围**：`git diff 1023c1a7 3f86ddba` 只动了 `backend/lower/{mono,gc_roots,gc_guards,layout}.ts` 4 个源文件，加上 `docs/rules/compiler_architecture_guide.md`、本单日志 / 交接单 / 审计脚本和编排器文件。`backend/js/arena_elide.ts`、`backend/c99/`、`verify/`、`sema/`、`runtime/`、`tools/`、`.agents/`、`library/`、`docs/ledger/` 都没有改动，`index.ts` 对外导出签名不变。

### 2.2 全语料双树对拍（`scripts/corpus_hash.ts`）

两棵树各跑一遍全部 3,327 个单元（规范语料 3,238 + `seed_10` 10 + 35 号 79），每个单元取：JS 后端产物、不支持清单、GC 守卫审计报告、jrt 侧 `lowerModuleGc` 快照；接受且磁盘可定位的单元另取 `--dump-lower`（64 / 32 位）、C99 产物（`main` 入口，64 / 32 位 × `cyclic` / `rc_only`）与 C99 侧 `lowerModuleGc` 快照（`cyclic` / `rc_only`）。`lowerModuleGc` 快照把 `fnPlans`、`defaultMethodPlans`、`defaultMethodClosurePlans`、`guardSites`、`guardAuditReport`、`typeTable`、`allocTypeIdx` 等全部 Map 按原插入顺序序列化（AST 节点以“种类 + 位置”标记），所以槽位命名序号（`<temp_ctor_field#N>`）、复合根、安全点、清零点的顺序都在比较范围内。

- 共 26,044 个比较项，第一遍有 10 个单元的 `--dump-lower` / C99 产物不同。查明原因：多模块程序的名字修饰哈希含入口模块的绝对路径（`path:<仓库根>/compiler/tests/spec_corpus/...`），两棵树根目录不同。把这 10 个单元换成同一份输入路径重跑后，`--dump-lower` 与全部 C99 产物逐字节一致。
- 其余比较项第一遍就一致。其中 JS 后端产物成功 3,165 份、jrt 侧非空 `lowerModuleGc` 快照 170 份、`--dump-lower` 830 份、C99 侧 `lowerModuleGc` 快照 805 份。规范语料大多没有 `fn main()`，`main` 入口的 C99 发射只成功 44 份，所以 C99 全量发射另在 §2.3 用 `tests` 入口补齐。

### 2.3 C99 全量发射对拍（`scripts/lower_hash.ts`，同一输入路径）

入口清单：全部 `benchmarks/**/*.jni`（26 个）加规范语料里 `--dump-lower` 成功的接受单元，共 856 个。两侧编译器读同一份输入文件，哈希前把两个仓库根都换成 `<root>`（生成的 C 代码里 `#line` 带各自 `library/std` 的绝对路径）。

| 比较项 | 成功（产物哈希相同） | 报错（错误码 + 消息相同） |
| :--- | ---: | ---: |
| `tests` 入口 C99 全量发射（64 / 32 位 × `cyclic` / `rc_only`） | **3,318** | 0 |
| `main` 入口 C99 发射（同上 4 种配置） | 176 | 3,142（绝大多数是 `NO_MAIN_FN`） |
| `--dump-lower`（64 / 32 位） | 1,659 | 0 |
| `lowerModuleGc` 快照（`cyclic` / `rc_only`） | 1,624 | 58 |

**856 / 856 行逐字节一致。** 这个覆盖面大于实施方报告的 22 组 `seed_10` / `full_feature_lower` 加 3 组 CLI 抽检，结论相同。

### 2.4 第 0 步核对补充逐条落实

| 补充要求 | 核对结果 |
| :--- | :--- |
| 同文件顶层阶段函数，不建子文件；新布局器只读指针一律经 `cConstPtr` | ✅ 没有新文件；`backend/lower/*.ts` 代码里的 `const*` 拼写只有 `layout.ts:44` `cConstPtr` 本身一处（其余是它上方的说明注释） |
| 3 个插槽只是纯结构位 | ✅ `gc_roots.ts:392` `dispatchCompositeRootHost` 函数体只有一行，等价转发到 `allocCompositeSlot`；`gc_guards.ts:2061` `runGuardElisionPass` 是空函数体，汇总里 `elided: 0` 原样保留；`layout.ts` 的 FFI-3 / `InlineBuf` / `raw T` 说明只出现在注释里，没有识别 `InlineBuf`、`repr(C)`、`raw T` 的新分支 |
| `returnTransitRoot` 去向、`tempSeq` 原位自增 | ✅ `returnTransitRoot` 由 `initUnitShadowFrame` 返回；`tempSeq` 迁进 `UnitRootCtx`，5 处都写成 `u.tempSeq++`，与基线 5 处 `tempSeq++` 一一对应；槽位命名序号在 §2.2 / §2.3 快照比较中一致 |
| mono 可变状态全部经 `ctx` 读写 | ✅ `totalInstCount` 只剩 `ctx.totalInstCount` 两处读写；9 个 `uses*` / `has*` 标志都经 `ctx.usage.*` 读写，没有局部副本；`collectMonoProgram` 依次调用 `buildMonoDeclIndex` → `seedMonoRoots` → `expandWorklist` → `materializeMonoItems`，队列与表的顺序在 §2.2 / §2.3 产物比较中一致 |
| `LayoutFamilyEnv` 绑定 `this` | ✅ `layout.ts:1149-1150` 用箭头函数包住 `this.resolve` / `this.register` |
| 零差异补维度（守卫报告排序、复合根、安全点、清零点顺序） | ✅ §2.2 / §2.3 的快照覆盖了这些内容 |
| E49 口径 16/16 | ✅ 主控事实 `E49` 16/16 |

`docs/rules/compiler_architecture_guide.md` §2.5 表里新写的行号锚点逐个抽查都对（`cConstPtr :43`、`dispatchCompositeRootHost :392`、`lowerUnitRoots :1474`、`expandWorklist :2186`、`runGuardElisionPass :2061`、`analyzeGcGuards :2091`、`lowerStructLayout :990`、`lowerEnumLayout :1032`、`LayoutRegistry :1135` 等）；4 处“排在 `Ref-4b` 拆解”的警示已删除，§5 坑 9 同步改写。

## 3. 撤回变异（`/tmp/ref4b_acc_mut` 副本，每刀只动一处，测完恢复；副本未变异时 `E44` 32/32、`E49` 16/16）

验收线的刀与实施方 M1～M4 选在不同的阶段函数上。

| 刀 | 变异 | 实测 | 结论 |
| :---: | :--- | :--- | :---: |
| **V1′** | `mono.ts` `enqueueUserDropIfAny`：找到匹配的 `drop` 实现后也直接返回（用户析构钩子不再单态化） | `E49`：T10、T13 FAIL（`Ref1a_D424_heap_to_dyn_dual_backend_matrix` C99 输出 `2360000`，期望 `2360207`），14 / 16；`E50`：clang `failed=1`（`G3:A13-R_8_scenarios` 首个分叉 `a13_r2_drop_hook_panic`：jrt 报 `DIVIDE_BY_ZERO`，C99 正常返回 1），GCC 常驻档失败 | ✅ 变红 |
| **V2** | `gc_roots.ts` `emitScopeDropSafepoints`：循环条件加 `&& false`（作用域出口不再登记 `user_drop_hook` 安全点） | `E44`：30 通过 2 失败（矩阵 ⑳“期望至少 3 处 user_drop_hook 安全点，实得 2”；F2 `vec_res_exit` “期望至少 1 处，实得 0”） | ✅ 变红 |
| **V3** | `gc_guards.ts` `collectModuleGuardSites`：跳过 trait 默认方法按 impl 展开 | `E44`：31 通过 1 失败（F1“`PlainS.bump_via` 须有 1 处 write_checkpoint”）；`E49` 仍 16/16 | ✅ 变红 |
| **V4** | `layout.ts` `lowerSliceOrFnLayout`：切片布局 `cSize` 多算一个指针宽 | `E49`：T01 FAIL（64 / 32 位真 C `_Static_assert` 布局矩阵），15 / 16；`E44` 仍 32/32 | ✅ 变红 |
| V1（作废） | `mono.ts` `seedMonoRoots`：不为 `BlueprintAssert` 播种 | `E44` / `E49` / `E50` 全绿。用 §2.3 的 856 个入口查影响：156 个入口的 C99 产物变化，抽查 `E0106-P11` 只是部分名字修饰哈希变了，断言体照常发射、行为不变 | 近似等价变异，不算漏测，改用 V1′ |

4 刀有效变异都在 `regress` 常驻门禁（`E44` / `E49` / `E50`）内变红，与实施方报告的 M1～M4 相互印证。

## 4. 五维留出探针

本单改的是 jrt 与 C99 共用的降级层，按 SOP §3“C99 代码生成”一行处理：五维照常构造，每个探针用 `jenny run --backend=c99` 与 jrt 对拍，并与基线逐字节比较；另用 `lower_hash.ts` 比较 `--dump-lower`、C99 产物（`main` / `tests` 入口 × 64 / 32 位 × `cyclic` / `rc_only`）与 `lowerModuleGc` 快照。脚本：`scripts/run_probes.sh`。

| 编号 | 维度 | 覆盖 | check | jrt | C99 | 基线 vs 待验 |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| H07 | 1 本作用域 | 4 个拆出阶段的主要路径：gc 直接槽与 4 类复合根、drop 钩子、`for` 遍历 gc 元素、经 gc 路径调 `mut self` 方法、trait 默认方法、各布局家族、泛型两次单态化 | 零诊断 | pass（`assert` 176 与 1108） | `1761108`，退出码 0 | 全一致 |
| H08 | 2 成员导入 + 5 配对 | `import pq.m2.{..}`，`m2` 为 `.jni` / `.jn` 配对，默认方法体在蓝图里 | 零诊断 | pass（185） | `185` | 全一致 |
| H08b | 3 模块限定 | `m2.Holder`、`m2.Counter.make`、`m2.Slot.Full(..)`、`new gc m2.Counter`、类型位 `gc m2.Counter` | 零诊断 | pass（189） | `189` | 全一致 |
| H09 | 4 同名异源 | 本模块 `Counter` / `Slot` / `Score` / `slot_val` 与 `m2` 同名不同义，两套同时使用 | 零诊断 | pass（1069） | `1069` | 全一致 |
| H09b | 4 成对遮蔽版 | 与 H09 只差闭包形参名 `m2` | 只多 `E0316` | 拒绝执行 | 拒绝执行 | 全一致 |
| Ref-3 H01～H06 | 1～5 与反例 | 复用 Ref-3 验收的 7 个入口（含 `invariant` 反例） | 与 Ref-3 报告相同 | 与 Ref-3 报告相同 | `1803` / `1691` / `1691` / `259` / 拒绝 / `10042` / `CONTRACT_VIOLATION` | 全一致 |

`lower_hash.ts`：12 个入口全部一致（成功项 120 个）。

## 5. 五项强制核查

1. **实测核对**：实施日志里的最长函数行数（291 / 284 / 261 / 201）、拆前 7 个超限函数、`E43` 48 个文件、`E44` 32/32、`E49` 16/16、`patch_census` 7 项全 `+0`、`impact_scan` 0、`regress` 50/50，都与验收线实跑或主控事实块一致。**笔误**：审计脚本实际 26 项、445 行，日志写成 27 / 27、G2“15 FAIL / 12 PASS”和 360 行；基线实测是 14 FAIL / 12 PASS（关键结论“精确报出 7 个超限函数”正确）。实施方自己的 fuzz 种子 `246930002` 按提示词未重跑；主控在新种子 `246930003` / `246930004`（`--gc-fault`）上实跑 0/0。
2. **修法性质**：**根本解决（纯结构）**。4 个巨型闭包按语义阶段拆成同文件顶层函数，原来闭包捕获的状态集中到文件内私有的显式上下文（`MonoCtx`、`RootsModuleCtx` / `UnitRootCtx`、`GuardAnalysisCtx` / `GuardBodyCtx`、`LayoutFamilyEnv`），这些上下文在一次调用内创建、用完即弃，不是模块级平行状态表（`E37` 9 项不变）。没有新增 `TEMP`，没有按语法形状特判，以 AST 为键的表只是原样迁入上下文（`patch_census` K 列 +0）。规则的唯一定义处仍在原文件。
3. **台账只追加**：本单没有改动 `docs/ledger/`（并行禁区），交接单也没有点名要关闭或推进的台账条目，所以验收线不做台账收尾。
4. **健全性底线**：`E23` / `E24` / 新种子 fuzz（含 `--gc-fault`）健全性缺陷都是 0；留出探针和全量对拍都没有发现差异。本单引入的健全性缺陷 0 个，范围外新发现缺陷 0 个。
5. **运行期夹具前置校验**：本单没有新增 jrt / 差分 / 矩阵运行期夹具，不适用。验收线探针都先跑 `jenny check`（H09b 是刻意的反例）。

## 6. 收尾项

- **台账：** 无（交接单未点名台账条目）。
- **提案：** 无（交接单写明“落地的提案：无”）。
- **待办总表：** `docs/plan/todo.md` 批 C 一行（`Ref-3` + `Ref-4b`）。`Ref-3` 已验收合入，本单验收后整批完成，勾选该行并在行末追加验收结论。

## 需留意事项（告知）

1. **日志数字笔误**：任务日志 §9 和交接单完成汇总写审计脚本“27 / 27 通过”“G2 先红 15 FAIL / 12 PASS”“360 行”；实测脚本有 26 项检查、445 行，待验 26 / 26 通过，基线 14 FAIL / 12 PASS。只是文档数字，不影响任何门禁和结论，验收线不改实施方日志，在这里记录。
2. **C99 产物与仓库路径有关（基线就是这样，与本单无关）**：多模块程序的名字修饰哈希含入口模块绝对路径，`#line` 带 `library/std` 绝对路径，同一份源码放在不同目录下生成的 C 代码不同。跨仓库做零差异对拍前要让两侧读同一份输入路径，并把仓库根换成占位符（`scripts/lower_hash.ts` 已这样处理）。如果以后要做可复现构建或跨机器构建缓存，需要单独评估；本单不登记台账。
3. **门禁覆盖面提醒**：`E44` 主要锁 GC 降级（`gc_roots` / `gc_guards`），布局破坏（V4）只有 `E49` 抓到，mono 析构钩子单态化破坏（V1′）只有 `E49` / `E50` 抓到；三项门禁合起来覆盖了本单 4 个文件。不为蓝图 `assert` 播种（作废的 V1）只改变名字修饰哈希、行为不变，不属漏测。

## 流程摩擦

无。
