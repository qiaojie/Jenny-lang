# T-20261114-compiler-state-reset：编译器模块级状态统一复位，交叉校验平常不再逐条起进程

- **来自 / 交给：** claude-acceptance → claude-code（实施方由用户调度，可改派）
- **分支和起点：** `S2.2`。**在 [`T-20261114-corpus-crosscheck-parallel`](./T-20261114-corpus-crosscheck-parallel.md) 验收之后开工**（两者都改 `tools/spec_corpus.ts` 的 `crossCheck`）；起点用那时的 `HEAD`
- **必读：** `compiler/tools/spec_corpus.ts`（`crossCheck`、`probe`、`probeCli`）；`compiler/src/check_file.ts`（`checkFile`）；`compiler/tools/regress.ts` 第 300～315 行（`--full`）；[实施 SOP](../rules/implementation_sop.md) §5 G4 之后的“`--full` 归验收线”一段与 §6 第 6 条；[回归提速计划](../plan/archive/regress_perf_plan.md) §3.1 第 5 条、§4（交叉校验的来历：E16 改成进程内批量检查时加的等价性安全网）
- **结构设计卡：** 不适用（不改语言行为，不改检查器的判定）

## 背景（验收线 2026-11-14 实测，本机 2 核、3 GB 内存）

- `regress --full` 143 秒，其中 E16x 语料交叉校验 72 秒：进程内顺序、倒序两遍约 5 秒，逐条起进程约 67 秒（991 条 × 每次约 65 毫秒；其中约 45 毫秒是 Node 启动与加载编译器 66 个模块的开销，编译缓存已开）。2 核机器上并发最多快一倍。
- 逐条起进程这一遍的作用是给“进程内连续检查”提供干净状态的标准答案。编译器里会跨检查残留的状态只有下面这些模块级变量，可以集中复位，从源头保证进程内连续检查与逐条起进程等价。
- 用户 2026-11-14 同意：加统一复位与登记守卫后，平常每次验收的交叉校验不再跑逐条起进程那一遍，只在合入 `develop` 前和里程碑复验时跑。

验收线在 `f9668425` 上 grep 到的模块级可变状态（**清单以你在起点上重新实测为准**，不要只照抄）：

| 类别 | 位置 |
| :-- | :-- |
| 每次检查开头重设的上下文 | `verify/type_names.ts` `activeNames`；`verify/borrow_cfg/build.ts` `opaquePaths`、`chainRefs`、`enumNames`、`selfAlias`、`typeAliases`、`narrowSeq` |
| 累加器、计数器 | `verify/skip_audit.ts` `events`、`muteDepth`、`probeDepth`；`verify/bounds_prover.ts` `SEQ` |
| 惰性缓存 | `frontend/rd_parser.ts` `defaultRegistry` |
| 以 AST 对象为键的缓存 | `core/lower.ts` `memo`；`verify/decl_check.ts` `typedCore`；`resolve/stamp_package.ts` `stamped` |

## 要做什么

1. **盘点。** 在起点上列全 `compiler/src` 的模块级可变状态：顶层 `let` / `var`；顶层 `const` 容器（`Map`、`Set`、数组、对象）中会被写入的；模块级的闭包状态。逐项写进日志：是什么、谁写、谁读、每次检查是否已经重设、跨检查残留会有什么后果。纯常量表不算。
2. **统一复位入口。** 每个有状态的模块导出自己的复位函数，由一个入口 `resetCompilerState()`（放哪个文件你定）统一调用；`checkFile` 每次检查开头调用它。复位后的初值必须与“刚加载模块时”完全相同。以 AST 为键的 `WeakMap` / `WeakSet` 若论证为天然不跨检查，可以登记为“豁免”并写明理由，不强行复位。
3. **登记守卫（新的回归项或并入已有项，你提方案）。** 自动扫描 `compiler/src` 的模块级可变状态（扫描规则写在工具里），与复位入口的登记表比对：出现未登记的、或登记了但已不存在的，门禁变红。目的：以后谁加了模块级状态却没接复位，当场拦住。扫描规则要覆盖第 1 步盘点出的全部形态；有扫不到的形态，在日志里写明。
4. **交叉校验调整（`spec_corpus.ts`、`regress.ts`）：**
   - 平常的 `--cross-check`：进程内顺序、倒序，再加 2～3 个固定种子的随机排列，逐条比对；**不再跑逐条起进程**。
   - 逐条起进程那一遍保留，单独一个开关（名字你定，例如 `--cross-check --with-cli`）；`regress` 相应提供一个跑它的入口（例如 `--full --with-cli`），用于合入 `develop` 前和里程碑复验。
   - 摘要行写明跑了哪几遍、各几条，`regress.ts` 取最后一行的口径不变。
5. **规则文档同步。** 实施 SOP 里“`--full` 归验收线”一段、§6 的耗时表，以及回测清单里 E16x 的说明，改成新口径：平常验收跑 `--full`（不含逐条起进程）；合入 `develop` 前与里程碑复验跑带逐条起进程的版本。

## 不做什么

- 不把模块级状态重构成按检查传递的上下文对象（那是更彻底的做法，`decl_check.ts` 改动面太大，另议）。
- 不改检查器的任何判定，不改语料与期望码。
- 不做 `regress.ts` 各项之间并发（另议）。

## 验证

1. **等价性：** 起点与改后各跑一次带逐条起进程的完整交叉校验，差异 0。
2. **复位有效（撤回变异，导出副本）：** 至少两刀：① 去掉 `checkFile` 里的复位调用，并人为制造一处残留（例如让 `skip_audit` 的计数不清零、或让 `activeNames` 不重装），进程内的随机顺序校验要能变红；② 新加一个未登记的模块级 `let`，登记守卫要变红。
3. **耗时：** 平常的 `regress --full` 与带逐条起进程的版本各实测一次，写进日志（目标值：平常的交叉校验约 10 秒，待实测）。
4. **G4：** 导出副本上全量 `regress`、`--catalog`；补丁指标增减写进日志。

## 完成后

1. 建任务日志 `docs/log/tasks/T-20261114-compiler-state-reset.md`，在本文档末尾写“完成情况汇总”，提交带 `Agent:`、`Task:` 标记，不推送。
2. 状态只写到“自检通过，待独立验收”，交 `claude-acceptance` 验收。验收线会在导出副本上跑带逐条起进程的完整版本。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-11-14
- **结果：** 新增 `src/state_reset.ts`（`STATE_REGISTRY` + `resetCompilerState()`），`frontendRun` 每次检查开头调用；盘点 15 项模块级状态（与交接单清单一致），12 项复位、3 项（以 AST / 包对象为键的 WeakMap / WeakSet）豁免并写理由；新增回归项 E37（`tools/state_scan.ts` 扫描 + `tools/state_guard.ts` 比对，自检 18 项）；交叉校验平常改为进程内顺序 / 倒序 / 3 个固定种子随机排列，逐条起进程改 `--with-cli`（`regress --full --with-cli`）。
- **提交：** 实现 `b21b43f0`，日志与文档 `f91497f8`（本汇总在其后的提交里）；分支 `S2.2`，未推送。
- **验证（导出副本，2 核）：** 起点与改后带逐条起进程的完整交叉校验 991 条差异 0（三列逐条相同）；`regress --full` 37 / 37、总耗时 80.5 秒、E16x 5.2 秒；`--full --with-cli` 37 / 37、120.4 秒（E16x 47.0 秒）；`--catalog` 309 / 309；`tsc` 0 错误；补丁指标 0 增减；fuzz 种子 20262801 缺陷 0 / 0；撤回变异 M1～M8 全部符合预期（种残留 + 去掉复位调用 / 复位漏写 → 829 条差异；新增未登记状态、复位漏写、登记过期、停用扫描规则 → E37 红）。
- **没做 / 遗留：** 不经 `frontendRun` 的进程内入口（`checkModule` 直调的工具与测试）不在复位范围；扫描有若干扫不到的形态（日志 §2）；起点上本来就没有可见差异，本单是结构性保证而非修已暴露缺陷。
- **任务日志：** [`docs/log/tasks/T-20261114-compiler-state-reset.md`](../log/tasks/T-20261114-compiler-state-reset.md)

## 验收结论

- **结论：** 通过（3 个 Minor 不挡）
- **Agent 和时间：** claude-acceptance，2026-11-14
- **依据：** [验收报告](../tests/2026-11-14_compiler_state_reset_acceptance.md)（基准 `63193dcb`）。

