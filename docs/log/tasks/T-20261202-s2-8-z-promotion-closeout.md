# 任务日志：T-20261202-s2-8-z-promotion-closeout（`S2.8-Z` 汇合收官）

- **任务 ID**：`T-20261202-s2-8-z-promotion-closeout`
- **交接单**：[`docs/handoff/T-20261202-s2-8-z-promotion-closeout.md`](../../handoff/T-20261202-s2-8-z-promotion-closeout.md)
- **所属批次**：[`B-20261202-s2-8-z-closeout`](../../orchestrator/batches/B-20261202-s2-8-z-closeout/plan.md)
- **工作分支**：`orch/T-20261202-s2-8-z-promotion-closeout`
- **对照基准**：`origin/develop`（`87f14ba1`）；本轮第 0 步起点 `HEAD`：`2237903f`
- **执行方**：`agy-code`（实施线）
- **当前状态**：🔎 自检通过，待独立验收（实现提交 `2923fbd9`）

---

## 0. 第 0 步：前置清零核验、触点扫描与设计卡

### 0.1 硬前置门禁实测核验（`HEAD` = `2237903f`）

全部 5 项硬前置门禁均在 `HEAD` 上逐项实测通过，**无需触发 `NEED_HUMAN`**：

| 序号 | 硬前置门禁项 | 实测依据与结果 | 结论 |
| :-: | :--- | :--- | :-: |
| 1 | `B-20261202-s2-8-prep` 四单（`S2.8-1`～`4`）全部在 `HEAD` 祖先中 | `git log HEAD --oneline --grep=...` 实测：`S2.8-1` 合入 `8fcd066a`（收口 `788c23af`）、`S2.8-2` 合入 `b727ddf0`（收口 `316700f8`）、`S2.8-3` 合入 `d59ee50b`（收口 `4895bf34`）、`S2.8-4` 合入 `e6ba6a9b`（收口 `f9d426f6`） | ✅ |
| 2 | `B-20261202-d342-shell-implicit-move`（关 `D342`）在 `HEAD` 祖先中 | `git log HEAD` 实测：合入 `6f66985f`（收口 `e26c5ba5`）；`compiler.md` `D342` 状态为 `已验收` | ✅ |
| 3 | `B-20261202-builtin-prep` 三单（关 `D335`/`D337`/`D338` 等）在 `HEAD` 祖先中 | `git log HEAD` 实测：`Builtin-Prep-1` 合入 `7d058698`（收口 `b81bb302`）、`Builtin-Prep-2` 合入 `b91ce754`（收口 `d497e46b`）、`Builtin-Prep-3` 合入 `c30b331a`（收口 `5133951e`） | ✅ |
| 4 | `T-20261202-fuzz-gc-fault-ops`（及后续清障与 `P-38`）在 `HEAD` 祖先中 | `git log HEAD` 实测：`fuzz-gc-fault-ops` 合入 `9c9524e9`；后续清障 `P38-2` 合入 `fcef9a73`、`T-20261204-wave3-final-red-majors` 合入 `6abff8d1`（收口 `4a339e8b`），`origin/develop` 最新提交 `87f14ba1` 已解锁 `S2.8-Z` | ✅ |
| 5 | `compiler.md` 开放 🔴 Major = **0**、在用 `Txx` = **0** | 脚本解析 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 总览表实测：表内共 **42** 条 `🔴 Major`，**开放数 = 0**（全部状态为 `已验收`，含 Wave 2 延期 5 条 `D335`/`D337`/`D338`/`D339`/`D342` 及 Wave 3 清障 `D352`～`D362`/`D367`/`D369`～`D376`/`D379`）；`## 临时措施` 共 7 条（`T12`/`T14`/`T15`/`T16`/`T17`/`T18`/`T19`）均已验收退役，**在用 `Txx` = 0**；`git grep -n "TEMP(" compiler/src compiler/runtime` 仅命中 1 处历史非 `Txx` 注释 `compiler/src/backend/js/gen.ts:5439`（`TEMP(D78 待验收线登记)`），**`TEMP(Txx)` = 0** | ✅ |
| 6 | `formal.md` 与 `formal_diff.gaps.json`：`formal_lags` = **0** | 读取 [`docs/ledger/formal.md`](../../ledger/formal.md)（`FM01`/`FM2` 均已验收，开放 = 0）与 [`compiler/tools/formal_diff.gaps.json`](../../../compiler/tools/formal_diff.gaps.json)（共 16 条豁免，全部 `direction: "compiler_lags"` 归 `D126`/`D95`，**`formal_lags` = 0**） | ✅ |
| 7 | 关联规范缺口台账 `G-05`、`G-36`、`G-46`、`G-49`～`G-52` 状态核验 | 读取 [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)：`G-36`、`G-46`、`G-49`、`G-50`、`G-51`、`G-52` **全部已验收（根本）**；`G-05` 的 **`S2.8` 目标四卷（`next/07`/`05`/`04`/`03`）子项已全部验收闭环并由 `ZERO_DEBT_VOLUMES` 锁死**（`spec_audit --json` 实测四卷 `D1=D2=D3=D3f=D5=0`，仅余史证 `D4`：07=2、05=1、04=12、03=9；注：四卷以外旧卷仍存 5 处混写块与 `D3=13, D3f=26`，按 `S2.8-4` 验收结论留后续专题清收） | ✅ |

**基线只读快检实测（`2237903f`）**：
- 四大真值源：`grammar-check`、`diag-check`（144 码 / 28 别名 / 27 panic 名）、`attr-check`（11 属性）、`builtin-check`（57 类 / 3 错误 / 50 常量 / 564 方法）**全部通过，退出码 0**。
- `node tools/spec_audit.ts --json`：退出码 `0`，全库 178 条（`D1=20, D2=0, D3=13, D3f=26, D4=69, D5=50`），`ZERO_DEBT_VOLUMES` 四卷受控五维全 `0`。
- `node tools/docs_audit.ts`：退出码 `0`；`AGENTS.md` 5.3 KB（上限 8.0 KB）、`MEMORY.md` **37.0 KB（上限 40.0 KB）**、`MEMORY.md §1` 4.3 KB（上限 8.0 KB）；核心文档失效链接 `0` 个（223 个文件）。

---

### 0.2 `next/08` 状态翻转全表核对（全量封闭清点）

经脚本解析 [`docs/design/specs/next/08_diagnostics_registry.md`](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md) 全部 144 个编译期诊断码与 27 个运行期故障名，当前**非 `现行` 且非 `退役`**的条目共 **32 个编译期诊断码**（31 `vnext` + 1 `预留`）与 **8 个运行期故障名**（全 `vnext`）。

#### A. 本次由 `vnext` 翻转为 `现行` 清单（共 **19 项** = 14 编译期诊断码 + 5 运行期故障名）

| # | 种类 | 行号 | 码号 / 故障名 | 全名 / 级别 | 定义处 | 归属组别 | 判定列是否补注 |
| :-: | :-: | :-: | :--- | :--- | :--- | :--- | :--- |
| 1 | 诊断 | L80 | `E0227` | `E0227_RCHECK_GUARD_ESCAPES_FENCE` | `next/05 §5.2` | `next/05` 独有 | 否 |
| 2 | 诊断 | L107 | `E0326` | `E0326_RCHECK_MUT_BORROW` | `next/05 §5.1` | `next/05` 独有 | 否 |
| 3 | 诊断 | L163 | `W0201` | `W0201_GUARD_ESCAPE` | `next/05 §5.2` | `next/05` 独有 | 否 |
| 4 | 诊断 | L103 | `E0322` | `E0322_ARENA_REF_OUTLIVES_DOMAIN` | `next/04 §4.7` | `next/04` 独有 | 否 |
| 5 | 诊断 | L104 | `E0323` | `E0323_ARENA_MUT_NON_TRIVIAL` | `next/04 §4.2、§6.5` | `next/04` 独有 | 否 |
| 6 | 诊断 | L105 | `E0324` | `E0324_ARENA_WRITE_THROUGH_READONLY` | `next/04 §4.2` | `next/04` 独有 | 否 |
| 7 | 诊断 | L106 | `E0325` | `E0325_ARENA_BORROW_OF_TRIVIAL` | `next/04 §4.2、§6.6` | `next/04` 独有 | 否 |
| 8 | 诊断 | L108 | `E0327` | `E0327_ARENA_TYPE_NOT_STORABLE` | `next/04 §6.2` | `next/04` 独有 | 否 |
| 9 | 诊断 | L109 | `E0328` | `E0328_ARENA_VIEW_ESCAPES_CALL` | `next/04 §4.2；core/03 §3.3、§3.3a` | `next/04` 独有 | 否 |
| 10 | 诊断 | L110 | `E0329` | `E0329_ARENA_ACCESS_UNPROVEN` | `next/04 §4.1` | `next/04` 独有 | 否 |
| 11 | 诊断 | L112 | `E0331` | `E0331_REDUNDANT_ARENA_NULLABLE` | `next/00 §1.7、next/04 §4.1` | `next/04` 独有 | 否 |
| 12 | 诊断 | L172 | `W0306` | `W0306_ARENA_MUT_SLICE_NARROWING` | `next/04 §6.6` | `next/04` 独有 | 否 |
| 13 | 诊断 | L116 | `E0335` | `E0335_TREE_ONLY_IN_NON_TREE_STORAGE` | `next/05 §5.3；next/02 §3、§7.1；next/01 §4.3` | 跨卷共享（`05`+`02`+`01`） | **是**：句尾补注“（`next/03`/`next/02` 侧子分支随对应卷状态）” |
| 14 | 诊断 | L174 | `W0308` | `W0308_GC_POTENTIAL_STRONG_CYCLE` | `next/03 §13、next/05 §5.3` | 跨卷共享（`05`+`03`） | **是**：句尾补注“（`next/03` 侧子分支随对应卷状态）” |
| 15 | 故障 | L229 | `HANDLE_POOL_DESTROYING` | 致命 | `next/05 §2.2.1` | `next/05` 独有 | 否 |
| 16 | 故障 | L230 | `HANDLE_DESTROY_WITH_LIVE_GUARD` | 轻微 | `next/05 §2.2.1` | `next/05` 独有 | 否 |
| 17 | 故障 | L231 | **`ARENA_STALE_ACCESS`** | 可恢复 | `next/04 §4.1` | `next/04` 独有（验收报告 §4.2 补入） | 否 |
| 18 | 故障 | L225 | `RUNTIME_BORROW_VIOLATION` | 可恢复 | `next/05 §3.1、§7；next/03 §8.6；next/04 §4.2` | 跨卷共享（`05`+`04`+`03`） | **是**：句尾补注“（`next/03` 侧子分支随对应卷状态）” |
| 19 | 故障 | L233 | `BORROW_COUNT_OVERFLOW` | 可恢复 | `next/04 §4.2、next/05 §3.1、next/03 §8.6` | 跨卷共享（`05`+`04`+`03`） | **是**：句尾补注“（`next/03` 侧子分支随对应卷状态）” |

> **核对备注**：`next/07` 全部主归属码（`E0309`、`E0310`、`W0303`）与共享故障（`BAD_LENGTH`、`OUT_OF_MEMORY`）以及联动码 `E0301`、`W0307` 在基线均已为 `现行`，无需翻转。

#### B. 明确维持原状态、本次不翻转清单（共 **21 项** = 18 编译期诊断码 + 3 运行期故障名）

| 归属组别 | 维持状态 | 精确条目（含 `next/08` 行号） | 维持依据 |
| :--- | :-: | :--- | :--- |
| 纯 `next/03` 独有（5 诊断 + 2 故障） | `vnext` | `E0208`（L63）、`E0213`（L66）、`E0215`（L68）、`E0353`（L134）、`E0520`（L152）；`DOMAIN_SEALED_ACCESS`（L247）、`GC_CYCLE_LEAK_DETECTED`（L248） | `next/03` 维持候选，完整升格留 v0.4 |
| `next/02` + `next/03` 共享（1 诊断） | `vnext` | `E0713`（L161） | 两个归属卷均维持候选 |
| 纯 `next/02` / `async` 独有（11 诊断 + 1 故障） | `vnext` | `E0222`（L75）、`E0224`（L77）、`E0701`（L153）、`E0703`（L154）、`E0704`（L155）、`E0705`（L156）、`E0707`（L158）、`E0709`（L159）、`E0714`（L162）、`W0708`（L175）、`W0710`（L176）；`FAULT_DURING_TEARDOWN`（L246） | `next/02` 与 `async`/隔离单元拆除维持候选，随 v0.4 升格 |
| FFI 预留（1 诊断） | `预留` | `E0510`（L142） | 随阶段 4 FFI 专章回归 |

**封闭性对账**：14 + 18 = 32（全部非现行非退役诊断码）；5 + 3 = 8（全部非现行非退役故障名），无遗漏、无误翻。

---

### 0.3 下游消费点系统清点与无平行状态表核查

全仓检索命令：`git grep -n "registry\.gen\|DIAGNOSTICS\|PANIC_NAMES\|PANIC_LEVELS\|VARIANT_NAMES\|RETIRED_NAMES\|registry_sync" compiler/` 与 `git grep -n "08_diagnostics_registry" compiler/ tools/`。

逐消费点核查结果（确认**无新增平行状态表**，且**没有任何编译器前端/检查器/后端语义逻辑读取诊断 `status` 字段**）：

| 消费点（`文件:行号`） | 消费字段 | 状态翻转影响分析 |
| :--- | :--- | :--- |
| `compiler/src/diagnostics/registry_sync.ts:173-217` | 生成 `DIAGNOSTICS`（含 `status`）、`VARIANT_NAMES`、`RETIRED_NAMES`、`PANIC_NAMES`、`PANIC_LEVELS`（**不含**故障 `status`） | 运行 `diag-sync` 将精确更新 `registry.gen.ts` 中 14 个编译期诊断码的 `status: "vnext"` → `"现行"`；**5 个运行期故障名的 `status` 不落入 `registry.gen.ts`**（须由 `diagnostics/run_tests.ts` 直接对 `reg.panics` 断言防回退） |
| `compiler/src/sema/builtin_sync.ts:2090-2098` | `PANIC_LEVELS` 键集合与 `marker.jni` `FaultCode` 1:1 对账 | 键名与级别不变，零漂移 |
| `compiler/runtime/gc_rt.ts:57,498` & `compiler/tests/runtime/jrt_tests.ts:6054-6063` | `PANIC_LEVELS` 中级别为 `"致命"` 的 5 项漂移守卫 | 级别列不改，零漂移 |
| `compiler/tools/spec_audit.ts:27,149` | 调用 `loadRegistry` + `referenceProblems`（`D2` 维度） | 校验注册表自洽、生成物一致、全名登记，不依赖 `vnext` vs `现行` |
| `compiler/tools/spec_corpus.ts:460-467,642-652` | 解析 `next/08` 表：`if (status !== "现行" && status !== "vnext") continue;` | `现行` 与 `vnext` 在覆盖率检查中等价，128/128 码覆盖不变 |
| `compiler/tests/diagnostics/run_tests.ts:48-81` | `reg.diagnostics.length`(144)、退役(15)、`aliases`(28)、`panics`(27)、**`landing` 状态断言表（L55）**、生成物一致断言（L78） | **唯一须同步更新的测试文件**：L55 `landing` 表目前断言 `W0201`/`E0328`/`E0335`/`E0227`/`W0308` 为 `"vnext"`，必须改为 `"现行"`，并补全其余 9 个翻转编译码与 5 个翻转运行期故障名的 `"现行"` 状态断言（同时保留纯 `next/03`/`02` 条目的 `"vnext"` 对照断言） |

---

### 0.4 逐文件清理与改动清单（含实际检索目录与关键词/正则）

检索目录：`docs/design/specs/next/{04,05,07,08}_*.md`、`docs/design/specs/README.md`、`docs/design/specs/tests/regression_catalog.md`、`docs/plan/{vnext_domain_maturation_plan,s2_closure_execution_plan,s2_8_promotion_plan}.md`、`MEMORY.md`、`compiler/tests/diagnostics/run_tests.ts`。
检索正则：`grep -nE "成熟度|层级|验证状态|回归前置条件|S2\.8-Z|维持候选|待.*升格|vNext 候选|独立验收未通过|12 条|T19|不升现行" <目标文件>`。

| 序号 | 目标文件 | 精确触点行号 | 计划改动内容 |
| :-: | :--- | :--- | :--- |
| 1 | `docs/design/specs/next/08_diagnostics_registry.md` | L80、L103–110、L112、L116、L163、L172、L174、L225、L229–231、L233 | 按 §0.2 表 A 将 14 个编译期诊断码与 5 个运行期故障名（含 `ARENA_STALE_ACCESS`）由 `vnext` 翻转为 `现行`；4 个跨卷共享项（`E0335`/`W0308`/`RUNTIME_BORROW_VIOLATION`/`BORROW_COUNT_OVERFLOW`）在判定列补注 `next/03`/`next/02` 侧子分支随对应卷状态 |
| 2 | `compiler/src/diagnostics/registry.gen.ts` | 自动生成（14 行 `status`） | 由 `cd compiler && node src/jenny.ts diag-sync` 生成，严禁手改 |
| 3 | `compiler/tests/diagnostics/run_tests.ts` | L48–L75 | 更新 `landing` 表中 `W0201`/`E0328`/`E0335`/`E0227`/`W0308` 为 `"现行"` 并补齐其余 9 个翻转编译码（`E0326`/`E0322`～`E0325`/`E0327`/`E0329`/`E0331`/`W0306`）为 `"现行"`、保留未升格 `next/03`/`02` 码（如 `E0208`/`E0213`/`E0215`/`E0353`/`E0520`/`E0713`/`E0714`）为 `"vnext"`；新增对 `reg.panics` 状态列的断言（5 个已翻转故障名为 `"现行"`，3 个未升格故障名 `FAULT_DURING_TEARDOWN`/`DOMAIN_SEALED_ACCESS`/`GC_CYCLE_LEAK_DETECTED` 为 `"vnext"`）；更新测试标题注释 |
| 4 | `docs/design/specs/tests/regression_catalog.md` | §1 `E2`（L24）、`E11`（L33） | 同步记录本次 `S2.8-Z` 14 诊断码 + 5 故障名（含 `ARENA_STALE_ACCESS`）由 `vnext` 转 `现行` 与 `E11` 断言数/状态表更新；如全量回归出现其他计数更新按实测刷新 |
| 5 | `docs/design/specs/next/07_stack_dynamic_alloc.md` | L3、L5、L6 | 卷首 `成熟度` 改为 **`现行（v0.2 S2.8 升格）`**（保留跨 `.await` 随 v0.4/M6 生效标注），同步清理 L5/L6“vNext 候选 / 待 `S2.8-Z` 正式升格现行”措辞；保持全卷 `D1=D2=D3=D3f=D5=0` |
| 6 | `docs/design/specs/next/05_handle_and_runtime_borrow.md` | L3、L4、L5、L12、L18 | 卷首 `成熟度` 改为 **`现行（v0.2 S2.8 升格）`**，同步清理 L4/L5/L12/L18“vNext 候选 / 仅待 `S2.8-Z` / 维持候选至 `S2.8-Z`”措辞；保持全卷 `D1=D2=D3=D3f=D5=0` |
| 7 | `docs/design/specs/next/04_arena.md` | L3、L9、L10 | 卷首 `成熟度` 改为 **`现行（v0.2 S2.8 升格）`**，同步清理 L9/L10“vNext 候选 / 待 `S2.8-Z` 正式升格现行”措辞；保持全卷 `D1=D2=D3=D3f=D5=0` |
| 8 | `docs/design/specs/README.md` | §2 L54、L55、L57 | 将 `next/04`、`next/05`、`next/07` 成熟度栏统一更新为 **`现行（v0.2 S2.8 升格）`**；`next/03`（L53）、`next/02`（L52）、`next/06`（L56）维持不动 |
| 9 | `docs/plan/archive/vnext_domain_maturation_plan.md` | 卷首 L3、§8 L137–L141 | 结清阶段 1、2b、3 历史“独立验收未通过”旧注记，写明经 20–39 号推演、K0 公理化、`S2.1`–`S2.8` 实现与复验已闭环（实施方注记 `S2.8-Z` 待独立验收签发终验印章，不提前越权自写已验收） |
| 10 | `docs/plan/archive/s2_closure_execution_plan.md` | 卷首 L3、§6 L132–L136 | 在 §6 增补 Wave 3 `S2.8` 收口实测段，**严守铁律 6：状态标 `🔎 自检通过，待独立验收`**（由独立验收线通过后翻为 `✅ 已验收`） |
| 11 | `docs/plan/archive/s2_8_promotion_plan.md` | 卷首 L3 | 更新状态行记录 `S2.8-1`～`4` 已验收合入、`S2.8-Z` **`🔎 自检通过，待独立验收`**（严守铁律 6） |
| 12 | `MEMORY.md` | §1（L11–L17）、§3.3（L52–L55） | 更新 §1 清理过时的“12 条开放 🔴 Major / 在用 `T19`”描述，补记全仓开放 🔴 Major 归零、`T19` 退役、`P-38` 落地与 `S2.8-Z` 推进状态（标“自检通过，待独立验收”，解锁 `T-20261202-spec-archive-v02` 与 `M0.2.3`）；更新 §3.3 `next/04`/`05`/`07` 卷成熟度措辞并精炼冗余句，确保 `MEMORY.md` 体积 ≤ 38 KB（上限 40 KB）、§1 ≤ 6 KB（上限 8 KB） |
| 13 | `docs/orchestrator/batches/B-20261202-s2-8-z-closeout/fuzz_seeds.json` | 新建 | 按批次号段 `[1038332000, 1038333000)` 顺序分配并登记本单实施期 fuzz 种子（严禁修改全局 `docs/tests/fuzz_seeds.json`） |

---

### 0.5 改什么 / 不改什么

- **改什么**：仅限 §0.4 表列 13 处目标文件 + 任务日志 + 交接单文末“完成情况汇总”。
- **不改什么**：
  - 不修改任何编译器前端/检查器/降级层/后端/运行时源码（`registry.gen.ts` 仅由 `diag-sync` 生成，不手改；测试仅更新 `compiler/tests/diagnostics/run_tests.ts`）；
  - 不将 `next/03`、`next/02`、`next/06` 标为“现行”，不翻转其独有诊断码与故障名；
  - 不提前执行 `v0.2-working-specs` 备份归档或净版重排（留给 `T-20261202-spec-archive-v02`）；
  - 不修改 `docs/tests/fuzz_seeds.json`、`docs/ledger/*.md`（本单仅核验，不篡改已有已验收台账状态轨迹）、`formal/` 或 `docs/design/archive/`；
  - 严守铁律 6：不在 `s2_closure_execution_plan.md`、`s2_8_promotion_plan.md`、`MEMORY.md`、任务日志或交接单中自写“已验收”。

---

### 0.6 失败关闭防线清单（Fail-Closed Checklist）

| 编号 | 防线目标 | 触发点 / 消费点 | 预期失败关闭行为 | G4 实测登记位 |
| :-: | :--- | :--- | :--- | :--- |
| **FC-1** | `next/08` 真值源与 `registry.gen.ts` 零漂移 | `compiler/src/diagnostics/registry_sync.ts` `checkRegistry`（`E2`） | 手改 `next/08` 状态列后未跑 `diag-sync` 时，`diag-check` 必报 `生成物漂移` 并退出 1 | ✅ `2923fbd9` 导出副本 `E2` 通过（144 码 / 28 别名 / 27 panic 名）；M1 撤回变异触发漂移退出 1 |
| **FC-2** | 14 个翻转编译码 + 5 个翻转运行期故障名（含 `ARENA_STALE_ACCESS`）防回退 | `compiler/tests/diagnostics/run_tests.ts`（`E11`） | 任一翻转码或翻转故障名（含 `ARENA_STALE_ACCESS`）被改回 `vnext`，或任一纯 `next/03`/`02` 条目被误翻为 `现行`，`E11` 立即 `assert.equal` 失败退出 1 | ✅ `compiler/tests/diagnostics/run_tests.ts:48-86`（`E11` 24/24 通过）；M1/M2 双刀撤回均使 `E11` 退出 1 |
| **FC-3** | `spec_corpus` 覆盖率与状态翻转兼容 | `compiler/tools/spec_corpus.ts:642-652`（`E16`） | 覆盖率仍锁定 128/128 码，0 漏测、0 新增失败 | ✅ `2923fbd9` 导出副本 `E16` 3115 条（`run 3093/3093, gap 18, known 4`）+ `E16x` 3115×6 遍差异 0 |
| **FC-4** | 三卷升格文书改动不引入 `spec_audit` 违规 | `compiler/tools/spec_audit.ts` `ZERO_DEBT_VOLUMES`（`E15`） | 修改 `next/07`/`05`/`04` 卷首后若误引入无效链接（D1）、非法码名（D2）或未决词（D5），`spec_audit.ts` 必输出 `[ZERO_DEBT]` 并退出 1 | ✅ `2923fbd9` 导出副本 `spec_audit --json` 退出 0，178 条，目标四卷受控五维全 `0`（仅史证 D4：07=2、05=1、04=12、03=9） |
| **FC-5** | `MEMORY.md` 体积与核心文档链接防线 | `compiler/tools/docs_audit.ts` | `MEMORY.md > 40.0 KB`、`§1 > 8.0 KB` 或出现任一失效链接即退出 1 | ✅ `docs_audit.ts` 退出 0：`AGENTS.md` 5.3 KB、`MEMORY.md` 37.2 KB（≤ 40.0 KB）、`§1` 4.3 KB（≤ 8.0 KB）、失效链接 0 个 |
| **FC-6** | 撤回变异双刀实证（在导出副本执行，不碰工作区） | 导出副本 `git archive 2923fbd9` | ① 刀 1：将 `next/08` 中已翻转编译码（`E0329`）改回 `vnext` 且不跑 `diag-sync`，`E2` 与 `E11` 双红；② 刀 2：将 `next/08` 中 `ARENA_STALE_ACCESS` 改回 `vnext`，仅 `E11` 变红 | ✅ 刀 1：`M1_E2_EXIT=1`（生成物漂移）+ `M1_E11_EXIT=1`（`AssertionError: E0329 'vnext' !== '现行'`）；刀 2：`M2_E2_EXIT=0` + `M2_E11_EXIT=1`（`AssertionError: ARENA_STALE_ACCESS 'vnext' !== '现行'`） |
| **FC-7** | 批次独立 Fuzz 号段防撞号 + 全档位健全性零缺陷 | `docs/orchestrator/batches/B-20261202-s2-8-z-closeout/fuzz_seeds.json` + `compiler/tools/fuzz.ts` | 种子严格取自 `[1038332000, 1038333000)` 且与全局表零重叠；常规 / `--gc-audit=stress` / `--gc-fault` 三档均 `0` 健全性缺陷、`0` 审计缺陷，否则非 0 退出 | ✅ 登记 `1038332000`/`1038332001`/`1038332002`（三档全退出 0，0 健全性缺陷、0 审计缺陷、R5b=0） |

---

### 0.7 探针维度、全量门禁与批次 Fuzz 种子规划

1. **波次出口全量门禁（实施阶段提交态导出副本实测）**：
   - 四个 `*-check`（`grammar-check` / `diag-check` / `attr-check` / `builtin-check`）；
   - `cd compiler && node tools/regress.ts --full --with-cli` 与 `node tools/regress.ts --catalog`；
   - `cd compiler && node tools/spec_audit.ts`（核实 `next/07`/`05`/`04`/`03` 五维全 `0`）；
   - `cd compiler && node tools/docs_audit.ts`（退出码 `0`）；
   - `node tools/preflight.ts --task T-20261202-s2-8-z-promotion-closeout --base origin/develop`（退出码 `0`）。
2. **新种子 Fuzz 规划（批次号段 `[1038332000, 1038333000)`）**：
   - 已核实全局 `docs/tests/fuzz_seeds.json` 中落入 `[1038332000, 1038333000)` 的种子为 **0 个**，且本批次 `fuzz_seeds.json` 尚未创建；
   - 实施阶段将新建 `docs/orchestrator/batches/B-20261202-s2-8-z-closeout/fuzz_seeds.json`，默认顺序取 3 个未用种子分别跑三档（均 `--n 3000 --show 0`）：
     - `1038332000`：常规档（`node tools/fuzz.ts --n 3000 --seed 1038332000 --show 0`）；
     - `1038332001`：`--gc-audit=stress` 档（`node tools/fuzz.ts --n 3000 --seed 1038332001 --gc-audit=stress --show 0`）；
     - `1038332002`：`--gc-fault` 档（`node tools/fuzz.ts --n 3000 --seed 1038332002 --gc-fault --show 0`）；
     （若核对线在 `step0_notes` 指示三档共用单一新种子 `1038332000`，则按指示执行。）
3. **撤回变异实验（导出副本）**：按 FC-6 执行 2 刀撤回变异并记录实测退出码与失败断言。

---

### 0.8 影响面预测（`impact-predict`）

本单不改动任何编译器检查/降级/运行逻辑（`registry.gen.ts` 仅更新 14 项 `status` 字符串，全仓检查器无任何逻辑消费该字段），预期全仓 `.jn`/`.jni` 语料诊断结果零变化：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

---

## 待用户裁定项

无。

---

## 请验收线确认项

1. **三档新种子 Fuzz 的取号口径**：交接单 §1.3 要求跑常规档、`--gc-audit=stress` 档与 `--gc-fault` 档（`9c9524e9` 已合入且 `T19` 已退役），编排提示词要求种子从本批次 `fuzz_seeds.json` 号段 `[1038332000, 1038333000)` 顺序取号。请确认三档分取 3 个连续种子 `1038332000`/`1038332001`/`1038332002`（共 9000 个独立变异体，覆盖更广）还是三档共用同一个新种子 `1038332000`（便于同种子横向对比）？默认采用分取 3 个连续种子。
2. **`MEMORY.md` §3.3 同步边界与体积控制**：依据交接单“更新 `MEMORY.md` §1/§3”，实测当前 `MEMORY.md` 为 37.0 KB（上限 40.0 KB，仅余 3.0 KB），§3.3 L52/L54/L55 含 `next/04`/`07`“候选卷”与已退役的 `STACK_ALLOC_FAILED` 等旧句。计划仅同步 §1 与 §3.3 中 `next/04`/`05`/`07` 成熟度及明显过期表述并精简冗句，使总大小维持 ≤ 38 KB、§1 ≤ 6 KB，不触碰 §3.3 其余无关章节。请确认口径。
3. **`diagnostics/run_tests.ts` 补强运行期故障名状态断言**：实测 `registry_sync.ts` 生成的 `registry.gen.ts` 不包含运行期故障的 `status` 列，因此将 `ARENA_STALE_ACCESS` 等 5 项故障改回 `vnext` 时 `E2`（`diag-check`）不会报漂移。计划不改动 `registry_sync.ts` schema，仅在 `compiler/tests/diagnostics/run_tests.ts`（`E11`）将全部 14 个翻转编译码纳入 `landing` 表并新增 `reg.panics` 状态断言（锁死 5 个翻转故障名为 `"现行"`、3 个未升格故障名为 `"vnext"`），G4 撤回变异做双刀验证（刀 1 编译码令 `E2`+`E11` 双红，刀 2 `ARENA_STALE_ACCESS` 令 `E11` 变红）。请确认此工程口径。

---

## 需留意事项（告知）

1. **`G-05` 整条与目标四卷子项的状态区分**：`spec_gap_ledger.md` 中 `G-36`/`G-46`/`G-49`～`G-52` 均已整条验收关闭；`G-05` 的 **`S2.8` 目标四卷（`next/07`/`05`/`04`/`03`）子项**已验收闭环且由 `spec_audit.ts` `ZERO_DEBT_VOLUMES` 硬门禁锁死五维全 `0`，但四卷之外旧卷（`core/02`/`03`/`04`、`next/02`/`06`）仍存 5 处 `✅`/`❌` 混写块与 `D3=13, D3f=26`，按 `S2.8-4` 验收报告整条 `G-05` 仍留待后续专题盘点清收。
2. **`registry.gen.ts` 不生成运行期故障 `status` 列**：`PANIC_NAMES`/`PANIC_LEVELS` 不记录故障状态，本单已在 `compiler/tests/diagnostics/run_tests.ts` 新增 #3 测试直接断言 `reg.panics` 状态列（5 项翻转故障名为 `现行`、3 项未升格故障名为 `vnext`），并通过导出副本撤回变异刀 2 实证拦截有效。
3. **代码内 `TEMP(` 注释复核结果**：`compiler/src` 与 `compiler/runtime` 中 `TEMP(Txx)` 为 `0` 处；唯一命中的 `compiler/src/backend/js/gen.ts:5439` 为早期历史条目 `TEMP(D78 待验收线登记)`（对应 `compiler.md` `D78` 阶段 4 外部函数桩，不属在用 `Txx`）。
4. **`next/10` 中 Arena 族条目仍标 `vnext`（范围护栏）**：按第 0 步核对补充第 5 条，本单不改 `next/10`、`library/builtin/*.jni` 的 `@builtin` stage，也不跑 `builtin-sync` 改内建生成物；`next/10` 里 Arena 族条目仍标 `vnext` 一事留待另开后续单统一处理。

---

## 1. 实施与自检记录（2026-12-04）

### 1.1 做了什么

严格按第 0 步设计卡与 `claude-acceptance` 第 0 步核对补充（5 项）落实：

1. **G2 先红**：先在 `compiler/tests/diagnostics/run_tests.ts` 的 `landing` 表补齐 14 个翻转编译码为 `"现行"`、保留 7 个纯 `next/03`/`02` 码为 `"vnext"` 对照，并新增第 3 项测试 `S2.8-Z（设计卡 FC-2）：运行期故障名状态锁` 锁定 5 项翻转故障名为 `"现行"`、3 项未升格故障名为 `"vnext"`。执行 `node tests/diagnostics/run_tests.ts` 实测跑红（退出码 `1`，`AssertionError [ERR_ASSERTION]: E0227 'vnext' !== '现行'`）。
2. **`next/08` 状态翻转与 `diag-sync`**：在 `docs/design/specs/next/08_diagnostics_registry.md` 精确翻转 19 行（14 编译码 + 5 运行期故障含 `ARENA_STALE_ACCESS`），并按核对补充第 4 条在 4 项跨卷共享条目判定列补注未升格侧子分支说明（`E0335` 与 `RUNTIME_BORROW_VIOLATION` 注 `next/03`/`next/02` 侧，`W0308` 与 `BORROW_COUNT_OVERFLOW` 注 `next/03` 侧）；运行 `node src/jenny.ts diag-sync` 生成 `compiler/src/diagnostics/registry.gen.ts`（精确 `+14/-14` 行 `status` 翻转），`diag-check` 通过、`E11` 转绿（24/24 通过）。同步更新 `docs/design/specs/tests/regression_catalog.md` §1 `E2`/`E11` 基线。
3. **三卷成熟度升格与计划/记忆同步**：
   - `docs/design/specs/next/07_stack_dynamic_alloc.md`、`05_handle_and_runtime_borrow.md`、`04_arena.md` 卷首成熟度与 `docs/design/specs/README.md` §2 对应行全部更新为 **`现行（v0.2 S2.8 升格）`**（`next/03`/`02`/`06` 维持不动）；
   - 更新 `docs/plan/archive/vnext_domain_maturation_plan.md` 卷首与 §8 结清阶段 1、2b、3 历史“独立验收未通过”旧注记；
   - 更新 `docs/plan/archive/s2_closure_execution_plan.md` 卷首与 §6.1 及 `docs/plan/archive/s2_8_promotion_plan.md` 卷首状态行，严守铁律 6 标 **`🔎 自检通过，待独立验收`**；
   - 按核对补充第 2 条更新 `MEMORY.md` §1 与 §3.3 `next/04`/`05`/`07` 成熟度及已退役 `STACK_ALLOC_FAILED` 过时表述；
   - 新建批次种子登记表 `docs/orchestrator/batches/B-20261202-s2-8-z-closeout/fuzz_seeds.json` 顺序登记 `1038332000` / `1038332001` / `1038332002`（未修改全局 `docs/tests/fuzz_seeds.json`）。
4. **台账与提案**：无需更新台账（本单按交接单仅核验 `G-05`/`G-36`/`G-46`/`G-49`～`G-52`、`D335`/`D337`/`D338`/`D339`/`D342`、`formal_lags` 与在用 `Txx`，均已清零/闭环）；本单无新落地提案。

### 1.2 提交记录

- 第 0 步设计卡：`f6bc9fa9`（`[agy-code] docs(tasks): T-20261202-s2-8-z-promotion-closeout 第 0 步设计卡…`）
- 规范翻转、生成物、测试与升格实现：`2923fbd9`（`[agy-code] feat(spec+compiler): S2.8-Z 汇合收官——next/08 19项翻现行(含ARENA_STALE_ACCESS)与diag-sync同步、E11 24项全过、next/07·05·04升格现行`，11 文件，`+93/-60`）
- 落地日志、交接汇总、`MEMORY.md` 与批次 fuzz 种子登记：紧随本日志之后的 `docs(tasks)` 提交。

### 1.3 G4 提交态全量验证实测（在 `2923fbd9` 导出副本上执行）

| 验证项 | 命令 | 实测结果 | 退出码 |
| :--- | :--- | :--- | :-: |
| 四大真值源 | `grammar-check` / `diag-check` / `attr-check` / `builtin-check` | 全部通过零漂移（144 码 / 28 别名 / 27 panic 名；11 属性；57 类 / 3 错误 / 50 常量 / 564 方法） | `0` |
| 全量回归（含 CLI 交叉校验） | `node tools/regress.ts --full --with-cli` | **46 / 46 项通过 + `E16x` ✅**（3115 条 × 6 遍差异 0；`E11` 24 通过；`E14` 79 条 `run 50/50`；`E16` 3115 条 `run 3093/3093`；`E19` `tsc` 0 错误；`E23` 健全性 0/0、审计 0；`E24` 健全性 0/0、审计 0；`E34` 3204 单元 `capability = 0`；`E42` `predicate 133/133, matrix 238/238, formal_lags = 0`；总耗时 481.5s） | `0` |
| 回测清单覆盖 | `node tools/regress.ts --catalog` | **出处 314 个 ID，清单 314 个 ID，一致** | `0` |
| 规范一致性审计 | `node tools/spec_audit.ts --json` | 全库 178 条（`D1=20, D2=0, D3=13, D3f=26, D4=69, D5=50`）；`ZERO_DEBT_VOLUMES` 四卷（`next/07`/`05`/`04`/`03`）受控五维全 **`0`** | `0` |
| 核心文档体检 | `node tools/docs_audit.ts` | `AGENTS.md` 5.3 KB（≤ 8.0）、`MEMORY.md` **37.2 KB（≤ 40.0）**、`MEMORY.md §1` **4.3 KB（≤ 8.0）**；核心文档失效链接 **0 个**（223 文件） | `0` |
| 新种子 Fuzz 档 1（常规） | `node tools/fuzz.ts --n 3000 --seed 1038332000 --show 0` | 语料 2705、变异体 2046（跳过 954）、105081 步；接受 324（干净 245 / 未验证 79）、**健全性缺陷 0（内存）/ 0（类型）、审计缺陷 0、R5b 0** | `0` |
| 新种子 Fuzz 档 2（GC 压力审计） | `node tools/fuzz.ts --n 3000 --seed 1038332001 --gc-audit=stress --show 0` | 语料 2705、变异体 1992（跳过 1008）、153495 步；接受 290（干净 219 / 未验证 71）、**健全性缺陷 0（内存）/ 0（类型）、审计缺陷 0、R5b 0** | `0` |
| 新种子 Fuzz 档 3（GC 与故障算子） | `node tools/fuzz.ts --n 3000 --seed 1038332002 --gc-fault --show 0` | 语料 475、变异体 1527（跳过 1473）、1083896 步、`rc_only` 评估 132 次（预期残余强环 2 次）；接受 1336（干净 1127 / 未验证 209）、**健全性缺陷 0（内存）/ 0（类型）、审计缺陷 0、R5b 0** | `0` |

### 1.4 撤回变异实测（导出副本 `2923fbd9`，不碰工作区）

| 刀号 | 变异内容（不跑 `diag-sync`） | `E2` (`diag-check`) | `E11` (`tests/diagnostics/run_tests.ts`) | 结论 |
| :-: | :--- | :--- | :--- | :-: |
| **刀 1** | 将 `next/08` 中 `E0329` 改回 `vnext` | 退出码 **`1`**（`✗ 生成物漂移：compiler/src/diagnostics/registry.gen.ts 与注册表不一致`） | 退出码 **`1`**（`AssertionError [ERR_ASSERTION]: E0329` `'vnext' !== '现行'`） | ✅ 双红命中 |
| **刀 2** | 恢复 `E0329`，将 `next/08` 中 `ARENA_STALE_ACCESS` 改回 `vnext` | 退出码 **`0`**（符合预期：`registry.gen.ts` 不生成故障 `status` 列） | 退出码 **`1`**（`AssertionError [ERR_ASSERTION]: ARENA_STALE_ACCESS` `'vnext' !== '现行'`，于第 3 项测试 `S2.8-Z（设计卡 FC-2）：运行期故障名状态锁`） | ✅ `E11` 精准拦截 |

### 1.5 没做 / 交接

- **实现提交号**：`2923fbd9`（后续紧跟本日志、`MEMORY.md`、交接汇总与批次种子表的 `docs(tasks)` 提交）。
- **声称达成项**：交接单 §1、§3 全部实施与自检标准（19 项翻转 + `diag-sync` + `E11` 24/24 + 三卷升格现行 + 计划与 `MEMORY.md` 同步 + 全量 `regress --full --with-cli` 46/46 + `--catalog` 314/314 + `spec_audit` / `docs_audit` 退出 0 + 三档新种子 fuzz 全 0 缺陷 + 双刀撤回变异命中 + `preflight` 退出 0）。
- **修法性质汇总**：本单为规范状态翻转、生成物同步、测试断言锁与升格收官单（无编译器语义/降级/后端修复，无新增补丁或临时措施；不涉及 `patch_census`）。
- **未做与留待验收线/后续单事项**：
  - 严守铁律 6，未将 `s2_closure_execution_plan.md` §6 与 `s2_8_promotion_plan.md` 标为 `✅ 已验收`（留待 `claude-acceptance` 独立复验与四域交叉留出探针通过后签发正式升格印章）；
  - 未把 `next/03`/`02`/`06` 标为现行；未提前执行 `v0.2-working-specs` 归档（留 `T-20261202-spec-archive-v02`）；未改 `next/10` 中 Arena 族 `vnext` 标注（留后续单）。

---

## 流程摩擦

无。
