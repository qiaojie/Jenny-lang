# 返工复核报告：`T-20261210-std-found-3-std-test-gates`（`Std-Found-3`：`std_test` 正式版硬门禁升档）

- **验收线**：`claude-acceptance`（编排批次 `B-20261210-std-found-3-5`，返工复核轮）
- **验收对象**：`fb6967cd`（返工实现提交 `c5df73ba`；相对上一轮验收对象 `a669cee2`，代码只改了 `tools/std_test/budget.ts`、`tools/tests/std_test_test.ts`、`tools/README.md`）
- **基线副本**：`/tmp/jenny_orch_export_hbarw2`（merge-base，只读）
- **首轮报告**：[`2026-12-10_std_found_3_std_test_gates_acceptance.md`](./2026-12-10_std_found_3_std_test_gates_acceptance.md)
- **留出探针**：[`2026-12-10_std_found_3_std_test_gates_probes/run_probes.sh`](./2026-12-10_std_found_3_std_test_gates_probes/run_probes.sh)。本轮在同一脚本末尾追加 H11–H16，没有另开目录。
- **结论**：**已验收**（`PASS_WITH_NOTES`：本轮登记两项临时措施 `T23` / `T24`，另有覆盖面提醒）

---

## 1. 门禁事实（主控实测，直接采用）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | ✅ 50 / 50（复用 PREFLIGHT `c5df73ba` 实测，`E16x` 本次实跑通过） |
| `regress --catalog` | ✅ 一致 |
| `patch_census` | 未跑（未触及 `compiler/`） |
| `impact_scan` | ✅ 可比 9024 个文件，预测外变化 0 处 |
| 新种子 `fuzz` / `--gc-fault` / `formal_check` | 未跑（未触及触发路径） |

**验收线复核（提交态实测）**：

| 项 | 实施方自报 | 验收线实测 |
| :--- | :--- | :--- |
| `tools/tests/std_test_test.ts` | 42 / 42 | ✅ 42 / 42 |
| `tsc -p tools/tsconfig.json --noEmit` | 0 错误 | ✅ 0 错误 |
| 首轮留出探针 `run_probes.sh`（H01–H10） | 18 / 18 OK | ✅ `TOTAL_MISMATCH=0`；首轮失败开放的 H03 / H05 现在退出码都是 1 |
| 红线目录（`compiler/`、`library/`、`runtime/`、`.agents/`、`docs/ledger/`）实施方改动 | 0 | ✅ 0 |
| 首轮验收产物（报告、探针脚本）是否被实施方改动 | — | ✅ `git diff 3ec98c40 fb6967cd -- docs/tests` 为空 |

实施方自报数字全部能复现。

---

## 2. 返工清单逐项核对

| 项 | 内容 | 核对 |
| :--- | :--- | :--- |
| R1 | `parseBlueprintHeaderMeta` 先把源码切成“头部”和“首个围栏之后”两段：头部去掉合法闭合标记后，如果还残留 `<!-- std_test`（没闭合或漏冒号）就报错；围栏之后出现 `<!-- std_test` 也报错 | ✅ 修法在唯一解析器里，属**根本修复**；诊断写明“预算标记必须位于首个代码围栏之前”；`tools/README.md` 第 6 节已同步 |
| R2 | `7f`：伪造 `jrtTestRecords` 调 `runC6C99Gate`，覆盖多一条用例、改名、翻转通过态、留出探针改名四种情形 | ✅ 蓝图接线和留出探针接线都锁住（见 §4 W2 / W2b） |
| R3 | `8g`：`max_allocs=0` 时蓝图用例不分配、规模点分配，`preflight` 应拦截，`coding` 应放行且不泄露规模探针名 | ✅ |
| R4 | `7e` 补计数分布不同的反例 `{L10, L10, L12}` 对 `{L10, L12, L12}` | ✅ |
| R5 | 撤回自证、日志补数字、交接单追加 `## 完成情况汇总（返工）` | ✅ 已追加，数字与验收线实测一致 |

**R1 边界复核**：

- 头部标记没闭合、后面又跟一条无关的已闭合注释时，宽松正则会把两段吞成一条注释。此时多出来的 `<!-- unrelated note` 会被当成缺 `=` 的键值项，同样报错。H12 实测失败关闭。
- 围栏识别与编译器 `fence_extractor.ts` 一致，都只认反引号围栏，没有 `~~~` 绕过口子。
- 已知取舍：`.jni` 正文里任何位置只要出现 `<!-- std_test` 字样，例如在代码注释里提到这个标记，都会被拦。这是偏保守的失败关闭，只作告知。

---

## 3. 留出探针（真实 CLI 入口）

H01–H10 是首轮的探针，本轮全部重跑通过（`TOTAL_MISMATCH=0`），格子定义见首轮报告 §3。本轮新增的格子：

| 编号 | 维度映射 | 构造 | 期望 | 实测 |
| :--- | :--- | :--- | :---: | :---: |
| H11 | ① 头部格式边界 | `<!-- std_test max_allocs=0 -->`（漏冒号），实现有分配 | 1 | 1 ✅ |
| H12 | ① 头部格式边界 | 头部标记没闭合，后面跟一条无关的闭合注释 `<!-- unrelated note -->` | 1 | 1 ✅ |
| H13 | 环境：CRLF 换行 | 合法头部 + CRLF 换行，实现有分配 | 1（预算照常生效） | 1 ✅ |
| H14 | 环境：围栏缩进 | 合法头部 + 围栏行前面缩进 3 个空格，实现有分配 | 1 | 1 ✅ |
| H15 | 正例：CRLF | 合法头部 + CRLF，零分配实现 | 0（不误拦） | 0 ✅ |
| H16 | 正例：头部多条注释 | 无关注释 + 合法 `std_test` 注释（含 `tier=Prototype`），零分配实现 | 0 | 0 ✅ |

五维映射（工具任务）：① 本地 / 头部格式边界见 H03、H05、H11–H16；② 成员导入见 H07；③ 模块限定见 H01、H08；④ 同名异源见 H09；⑤ `.jni` / `.jn` 配对见 H02、H10。全部通过。

---

## 4. 撤回变异（`/tmp` 全量副本，每次只改一处，跑 `node tools/tests/std_test_test.ts`）

| 编号 | 撤回内容 | 结果 |
| :--- | :--- | :--- |
| W2 | 删掉蓝图套件的 `checkBackendParity` 接线 | ✅ 41/42（`7f` 红） |
| W2b | 删掉留出探针套件的 `checkBackendParity` 接线 | ✅ 41/42（`7f` 红） |
| W7 | 删掉 `max_allocs === 0` 的规模点零分配校验 | ✅ 41/42（`8g` 红） |
| W8 | `checkBackendParity` 改成 Set 去重 | ✅ 41/42（`7e` 红） |
| W9 | 删掉“围栏后出现 `<!-- std_test`”的失败关闭 | ✅ 41/42（`8f` 红） |
| W10 | 删掉“头部残留未闭合 / 漏冒号标记”的失败关闭 | ✅ 41/42（`8f` 红） |

6 刀全部被击杀；首轮存活的 W2 / W7 / W8 都已补锁。首轮的 W6（缺审计行的防御分支）仍无法由端到端用例构造，维持告知。

---

## 5. 修法性质独立判定

| 项 | 判定 | 唯一定义处 |
| :--- | :--- | :--- |
| `C6` 双字长与零泄漏硬门禁 | **根本** | `tools/std_test/c99_gate.ts#runC6C99Gate` |
| `C5` 蓝图头解析与硬预算守卫（含本轮 R1） | **根本** | `tools/std_test/budget.ts#parseBlueprintHeaderMeta` / `evaluateC5Budget` |
| `R-Std-7` 零 CJK 门禁 | **根本** | `tools/std_test/english_gate.ts#CJK_AND_FULLWIDTH_RE` + `CHECKLIST.md` |
| 仓外 holdout C99 分段装配 | **临时措施** → 登记 **`T23`** | `c99_gate.ts#prepareHoldoutC99Input` 路径 3 |
| `BlueprintAssert` 双端用例名归一化 | **临时措施** → 登记 **`T24`** | `c99_gate.ts#normalizeCaseKey` |

---

## 6. 台账与收尾

- **新登记**（`node tools/ledger_seq.ts alloc T 2` 领号）：在 `docs/ledger/compiler.md` 的“临时措施”表新增 **`T23`**（仓外 holdout C99 分段装配）和 **`T24`**（`BlueprintAssert` 用例名归一化），退役条件都是 `compiler/src/` 解禁后由编译器提供官方入口或统一命名。两条状态都写“在用（代码未挂 `// TEMP` 标注）”：本单红线和验收线可写范围都不允许回改 `tools/`，由退役单或下一张触碰 `c99_gate.ts` 的单补挂。
- 交接单没有点名要关闭的既有台账条目，也没有落地提案。
- `docs/plan/todo.md` 里没有本单单独的待办行：第 39 行是 `library/std` 总条目，还包含后续步骤，本单不勾选。

---

## 7. 结论

**已验收。** 首轮指出的失败开放（H03 / H05）已经从根本上修复，3 处漏测都已补锁；本轮新增的 6 格边界探针和 6 刀撤回变异全部符合期望；门禁 50/50。

## 需留意事项（告知）

1. **新登记临时措施 `T23`、`T24`**（`docs/ledger/compiler.md` 临时措施表）：代码里没有挂 `// TEMP(T23)` / `// TEMP(T24)` 标注，需要退役单或下一张碰 `tools/std_test/c99_gate.ts` 的单补挂。
2. **预算标记的保守口径**：`.jni` 里首个代码围栏之后只要出现 `<!-- std_test` 字样就会判失败。将来人工冻结 `.jni` 时，预算注释必须写在文件头部，正文里也不要引用这个标记。
3. **覆盖面提醒（沿用首轮）**：
   - 本宿主没有 32 位工具链，`C6` 真 32 位编译运行尚未闭环，按 `R-Std-6` 升 `Production` 前必须在 32 位宿主上跑 `--c99-bits32 on`；
   - `R-Std-7` 只扫描目标模块的 `.jni` / `.jn`；
   - 缺审计行的防御分支（W6）没有端到端用例锁。
4. **编排默认行为变化（沿用首轮）**：`preflight` / `accepting` 阶段现在默认跑 C99 64 位和 ASan/UBSan，后续 `frozen_jni` 批次耗时会增加，C99 失败也会直接阻断。
5. **基线既有现象（沿用首轮，范围外）**：仓外无清单探针导入自定义非 `std` 包的成员或结构体时，jrt 侧会误判失败；真实 `library/std` 目标不受影响。

## 流程摩擦

无。
