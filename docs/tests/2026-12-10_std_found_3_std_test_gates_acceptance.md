# 验收报告：`T-20261210-std-found-3-std-test-gates`（`Std-Found-3`：`std_test` 正式版硬门禁升档）

- **验收线**：`claude-acceptance`（编排批次 `B-20261210-std-found-3-5`）
- **验收对象**：`a669cee2`（实现提交 `4476e5c4`；相对 merge-base `1023c1a7` 改动 15 个文件）
- **基线副本**：`/tmp/jenny_orch_export_d4zkMf`（merge-base，只读）
- **留出探针**：[`2026-12-10_std_found_3_std_test_gates_probes/run_probes.sh`](./2026-12-10_std_found_3_std_test_gates_probes/run_probes.sh)（夹具在脚本里临时生成，不入库 `.jni`/`.jn`）
- **结论**：**退回返工**（1 个本单引入的失败开放缺陷 + 3 处撤回变异存活漏测；均为本单范围内的局部修复，可自动返工）

---

## 1. 门禁事实（主控实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | ✅ 50 / 50（复用 PREFLIGHT `90b5406f` 实测，判据为其后改动均属回归中性路径；`E16x` 本次实跑通过） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 未跑（未触及 `compiler/`） |
| `impact_scan` | ✅ 可比 9024 个文件，预测外变化 0 处 |
| 新种子 `fuzz` / `--gc-fault` | 未跑（未触及 `compiler/src`、`compiler/runtime`、`library`） |
| `formal_check` | 未跑（未触及 `formal/` 触发路径） |

**验收线复核（提交态实测）**：

| 项 | 实施方自报 | 验收线实测 |
| :--- | :--- | :--- |
| `tools/tests/std_test_test.ts` | 39 / 39 | ✅ 39 / 39（51 秒） |
| `tsc -p tools/tsconfig.json --noEmit` | 0 错误 | ✅ 0 错误 |
| `orchestrator_std_factory_test.ts` | 14 / 14 | ✅ 14 / 14 |
| `orch_std_frozen_jni_test.ts` | 24 / 24 | ✅ 24 / 24 |
| `orch_std_1_schema_test.ts` | 未单列 | ✅ 49 条断言全部通过 |
| 红线目录（`compiler/`、`library/`、`runtime/`、`.agents/`、`docs/ledger/`） | 0 改动 | ✅ `git diff 1023c1a7 a669cee2 --stat` 为空 |

实施方自报数字都能复现，没有发现把没跑的项写成实测。

---

## 2. 代码审阅要点

- **`C6`（`tools/std_test/c99_gate.ts`）**：`preflight`/`accepting` 默认跑 64 位 C99，开 `strictHandles` + `auditAlloc`，零存活审计与 `null` 都按失败处理；`bits32=on` 缺 32 位工具链、`sanitize=on` 不支持时都失败关闭；`jrt` 超时就跳过原生执行并判失败；双端对拍按归一化键的计数比较。结构正确。
- **`C5`（`tools/std_test/budget.ts`）**：白名单键、未知键 / 重复键 / 非法值失败关闭；核对补充 1（缺 profile、`targetInclusive=null` 都不放行）已落实；规模预算只在 `preflight`/`accepting` 执行，`coding` 阶段不泄露题目。**缺陷**：解析器只认首个代码围栏之前、而且闭合完整的 `<!-- std_test: ... -->`。写在围栏之后或没有闭合的声明会被**静默丢弃**，门禁按“未声明预算”放行（见 §3 H03 / H05）。
- **`R-Std-7`（`tools/std_test/english_gate.ts`）**：正则和 `std_production_bar.md` §2 逐字一致；`library/std/` 以 `CHECKLIST.md` 为准，头部 `tier=` 只能一致或更严（核对补充 2）；未登记的 `library/std/` 模块按正式版拦截。结构正确。
- **Schema / 文档**：`StdStepReport` 只新增 `c5_budget` / `c6` / `english_gate`，向后兼容；`tools/README.md` 第 6 节已同步（含核对补充 4 的 32 位提示）。

---

## 3. 五维留出探针（工具任务映射为真实 CLI 入口的环境与边界盲测）

探针全部经真实入口 `node tools/std_test.ts ...` 运行，脚本见 `run_probes.sh`，最后一次运行 `TOTAL_MISMATCH=2`。

| 编号 | 维度映射 | 构造 | 期望 | 实测 | 结论 |
| :--- | :--- | :--- | :---: | :---: | :---: |
| H01 | ③ 跨模块限定调用 | `max_allocs=0`；目标函数经 `helper.boxed()` 在**另一个模块**里分配 | 1 | 1 | ✅ 包含被调方计数 |
| H02 | ⑤ `.jni` 声明 + `.jn` `impl` 方法 | `max_allocs=0`；分配发生在 `impl Acc { fn bump }` 方法体内（`coding`） | 1 | 1 | ✅ |
| **H03** | ① 头部声明位置边界 | 同一条 `<!-- std_test: max_allocs=0 -->` 移到**首个代码围栏之后**（实现仍有分配） | 1 | **0** | ❌ **静默丢弃，失败开放** |
| H04 | ① 规模点零分配 | `max_allocs=0`；蓝图用例不分配，`@N=` 规模点分配（`preflight`） | 1 | 1 | ✅ 分支有效（但单测没有锁住，见 §4 W7） |
| H04b | 阶段边界 | 同上，`coding` 阶段 | 0 | 0 | ✅ 不执行规模预算 |
| **H05** | ① 头部注释没有闭合 | `<!-- std_test: max_allocs=0`（缺 `-->`），规模点有分配 | 1 | **0** | ❌ **静默丢弃，失败开放** |
| H06 / H06b | 真实 `library/std/math/mod` | `--max-scale-alpha 0.01` / `5` | 1 / 0 | 1 / 0 | ✅ |
| H06c | `coding` 防泄题 | `--max-scale-alpha` + `--max-step-ratio` | 0，终端不出现规模探针名 | 0，无泄露 | ✅ |
| H07 | ② 成员导入 | 仓外 holdout `import std.cmp.{min, clamp, Reverse}`，含泛型结构体与裸断言 | 0 | 0 | ✅ C6 holdout 4/4，双端零分叉 |
| H08 | ③ 模块限定 | 仓外 holdout `import std.cmp`，`cmp.Reverse<i64>`、`cmp.max` | 0 | 0 | ✅ C6 holdout 3/3 |
| H09 | ④ 同名异源 | holdout 文件名与目标同为 `mod.jni`，用例名也和蓝图用例 `"inc basic"` 相同 | 0，holdout 1 条 / 蓝图 2 条 | 同 | ✅ 不混套件 |
| H10 | ⑤ 成熟度来源配对 | 副本里把 `std.mem` 改成 `Production`，头部写 `tier=Prototype` 想放宽 | 1，`header_relax_ignored=true` | 同 | ✅ |
| H10b / H10c | 未登记 std + `U+3000` 全角空格 | `library/std/zz`（未登记），用相对路径和绝对路径两种入口 | 1 / 1 | 1 / 1 | ✅ |

**H03 / H05 定性**：本单的核心目标是“声明了硬预算就失败关闭”（交接单“要做什么”第 2 条、设计卡 FC-3）。作者已经写出 `std_test` 预算标记，只是位置不在头部或注释没写完，门禁却按“未声明”放行，退出码为 0，属于**本单引入的失败开放路径**。设计卡和 `tools/README.md` 写了“只扫描头部”，但没有要求对写错位置的标记报错；按失败关闭原则，应当报 `parse_errors`。修复是解析器里约 10 行的局部改动，不涉及规范，不扩大语言报错。

---

## 4. 撤回变异（`/tmp` 全量副本，每次只改一处，跑 `node tools/tests/std_test_test.ts`）

| 编号 | 撤回内容 | 结果 | 判定 |
| :--- | :--- | :--- | :--- |
| W3 | `english_gate.ts`：去掉“头部往宽松改就忽略”的 `hSev < cSev` 分支 | 38/39（`9c` 红） | ✅ 被击杀 |
| W4 | `budget.ts`：去掉 `perTestEntries.length !== bpTestsOnly.length` 缺 profile 校验 | 38/39（`8d` 红） | ✅ 被击杀 |
| W5 | `budget.ts`：`enforced` 不再把 `parseErrors` 计入 | 38/39（`8b` 红） | ✅ 被击杀 |
| **W2** | `c99_gate.ts`：整段删掉蓝图套件的 `checkBackendParity` 接线 | **39/39 全绿** | ❌ **漏测**：交接单“要做什么”第 4 条要求的“双后端分叉拦截”（FC-9）只在 `7e` 里单测了纯函数，门禁接线没有锁住 |
| **W7** | `budget.ts`：去掉 `max_allocs === 0` 规模点零分配校验 | **39/39 全绿** | ❌ **漏测**：设计卡 §2.2 B-1 的规模点零分配分支没有任何用例覆盖（功能本身由 H04 实测有效） |
| **W8** | `c99_gate.ts`：`checkBackendParity` 改成普通 Set 去重（计数固定为 1） | **39/39 全绿** | ❌ **漏测**：核对补充 3 要求“按多重集合比较、不得用 Set 去重”，但 `7e` 的反例都能被总数检查先拦下，Set 变异体测不出来 |
| W1 | `c99_gate.ts`：去掉每个键的 `total` 比较 | 39/39 全绿 | 近似等价变异：后面的 `passed` 比较和总数比较会兜住，不算漏测 |
| W6 | `c99_gate.ts`：去掉 `auditLiveAllocs === null` 的失败关闭 | 39/39 全绿 | 防御分支：不改编译器就造不出缺审计行的原生输出；只作告知，不退回 |

实施方自报的 M1–M5 五刀，本轮没有逐刀重放；验收线另做了以上 8 刀，3 刀漏测，需要补锁。

---

## 5. 修法性质独立判定

| 项 | 实施方自报 | 验收线判定 |
| :--- | :--- | :--- |
| `C6` 双字长与零泄漏硬门禁 | 根本 | **根本**（唯一入口 `tools/std_test/c99_gate.ts#runC6C99Gate`，只读复用编译器的稳定导出） |
| `C5` 蓝图头解析与硬预算守卫 | 根本 | **根本**（唯一解析器 `budget.ts#parseBlueprintHeaderMeta`）；H03 / H05 两条失败开放路径要在本单内修掉 |
| `R-Std-7` 零 CJK 门禁 | 根本 | **根本**（唯一正则 `english_gate.ts#CJK_AND_FULLWIDTH_RE`，等级来源以 `CHECKLIST.md` 为准，没有平行表） |
| 仓外 `--holdout` C99 分段检查装配（`c99_gate.ts` `prepareHoldoutC99Input` 路径 3） | 临时措施 | **临时措施**，同意；退役条件写得清楚。本单禁改 `docs/ledger/`，合入时由验收线登记 |
| `BlueprintAssert` 双端用例名归一化（`normalizeCaseKey`） | 临时措施 | **临时措施**，同意；同上 |

---

## 6. 结论与返工清单

**结论：退回返工**（`REWORK`，`kind = local_fix`，首轮，可自动返工）。

返工清单：

1. **R1（修复 H03 / H05 失败开放）**：`tools/std_test/budget.ts#parseBlueprintHeaderMeta` 增加两种失败关闭情形，都记 `parse_errors`，使 `c5_budget.passed=false`、`gate_passed=false`、退出码 1：
   - `.jni` 首个代码围栏之后（正文任意位置）出现 `<!--\s*std_test` 标记；
   - 头部出现 `<!--\s*std_test` 但没有闭合的 `-->`。

   诊断文案要写明“预算标记必须写在首个代码围栏之前”。`tools/std_test_test.ts` 补对应用例（可直接用本报告 H03 / H05 的夹具形状），并在 `tools/README.md` 第 6 节同步写明这条失败关闭规则。
2. **R2（锁住 W2：双端分叉接线）**：新增用例。对真实小模块调用导出的 `runC6C99Gate`，传入伪造的 `jrtTestRecords`（多一条用例、改一个用例名、或改一条通过态），断言 `report.passed === false`、`bits64.parity_mismatches` 非空、`failures` 含“双端分叉”。撤回蓝图 `checkBackendParity` 接线后，这条用例必须变红；holdout 接线如果方便，也一起锁。
3. **R3（锁住 W7：规模点零分配）**：新增 `preflight` 端到端用例（H04 形状：蓝图用例不分配，`@N=` 规模点分配），断言退出码 1，且 `c5_budget.violations` 里有 `scope === "scale"`、`metric === "max_allocs"`；同一夹具在 `coding` 阶段退出码 0、终端不泄露规模探针名。
4. **R4（锁住 W8：多重集合）**：在 `7e` 补一组总数和通过数都相等、但各键计数分布不同的反例（如 jrt `{L10, L10, L12}` 对 c99 `{L10, L12, L12}`），断言能报出分叉，确保 Set 去重变异体会被击杀。
5. **R5（自证）**：返工后在 `/tmp` 副本重跑 W2 / W7 / W8 三刀和 R1 的撤回，确认都变红；在任务日志里补记实测数字，并在交接单末尾追加 `## 完成情况汇总（返工）`。

---

## 需留意事项（告知）

1. **两项临时措施待登记台账（本轮不登记）**：仓外 holdout C99 分段装配、`BlueprintAssert` 用例名归一化，都按实施 SOP §4.1 属临时措施。本单结论是退回，台账先不动，留给复核轮验收通过时由验收线一并登记（`T` 号）。
2. **基线既有的工具 / 前端现象（范围外，不阻塞本单）**：仓外无清单探针 `import <自定义非 std 包>.m.{inc, Acc}` 时，`jenny check` 零诊断，`jenny test` / `std_test` 的 jrt 侧却断言失败或报“未知的结构体”。merge-base 基线副本 1:1 复现；同一探针放进包目录就 4/4 通过；C6 路径 3 对这种情况失败关闭（`E0348`）。真实 `library/std` 目标（H07 / H08）不受影响，所以本轮只作告知，不另登记。后续给自定义包写 holdout 夹具时，应把探针放进包内或改为导入 `std`。
3. **门禁覆盖面提醒**：
   - 本宿主（Linux `aarch64`）没有 32 位工具链，`C6` 32 位只验证到“`auto` 显式跳过并醒目提示”和“`on` 失败关闭”，真 32 位编译运行尚未闭环；
   - `R-Std-7` 只扫描目标模块的 `.jni` / `.jn`，不扫 `CHECKLIST.md`、`Tapestry.toml` 等 `library/std/` 其他文件（交接单范围如此）；
   - `english_gate.total_hits` 按命中**行数**计，不按字符数计。
4. **编排默认行为变化**：`gates.ts` 用 `--stage preflight|accepting` 调起时，现在默认就跑 C99 64 位和 ASan/UBSan。后续 `frozen_jni` 批次在这两个阶段的耗时会增加，C99 失败也会直接阻断。

## 流程摩擦

无。
