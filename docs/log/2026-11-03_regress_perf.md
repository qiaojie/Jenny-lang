# 回归门禁提速实施日志（2026-11-03）

> 计划：[regress_perf_plan.md](../plan/archive/regress_perf_plan.md)（用户 2026-11-03 同意先做）；验收记录：[2026-11-03_regress_perf_acceptance.md](../tests/2026-11-03_regress_perf_acceptance.md)。
> 性质：工具小切片，插在 S2.1b 第五次独立复验之前；不改语言规则、不改规范、不削弱门禁。

## 1. 落地内容

### `src/check_file.ts`（新）＋ `src/jenny.ts`

- `cmdFrontend` 的检查内核整体抽出到 `check_file.ts`：`CliDiagnostic`/`SegmentOutcome`/`LoadedFile`/`MappedDiag`/`toFileSpan`/`fromParse`/`siblingPath`/`isBlueprintFence`/`loadFile`/`fileClean`，新增进程内入口 `frontendRun(file, runSema, allowVnext)` 与工具入口 `checkFile(file, allowVnext)`（≡ `jenny.ts check`）。
- `jenny.ts` 只留 `import { frontendRun, … }` 与调用+渲染；`parse`/`check`/`--ai-json`/`--allow-vnext` 行为不变（冒烟验证）。
- 不让工具 `import jenny.ts`（其末行 `process.exit` 会在导入时执行）——计划 §3.1-1 的明确约束。

### `tools/spec_corpus.ts`

- `codesOf` 改进程内 `checkFile`，语料路径按 `compilerDir` 解析（`node tools/…` 与 `node compiler/tools/…` 两种跑法等价，已验证）。
- 单条异常隔离：`checkFile` 抛出的异常记该条失败，实际码写 `<内部异常：${message}>`，沿用 `<CLI 输出无法解析>` 判定路径，整轮继续。
- 新增 `--cross-check`：顺序进程内 / 倒序进程内 / 逐条 `jenny.ts check` 三种方式各跑一遍，比较每条的**退出码与诊断码集**，差异逐条打印、非零退出。

### `tools/regress.ts`

- `node()` 子进程环境设 `NODE_COMPILE_CACHE=<repo>/.jenny-cache/node-compile`（用户已设值时尊重原值；`.jenny-cache/` 本就在 `.gitignore`）。
- `--only E16,E28` 白名单单跑；末行标「部分运行：N 项，非门禁结论」。
- 严格参数解析：未知旗标 / 未知项号 / `--only` 缺值 → 用法错误退出 2，不启动任何测试。
- 结果表加耗时列、末行总耗时。
- `--full`：默认全量 + `spec_corpus --cross-check`（表内单列 `E16x` 行）。

## 2. 实测（2 核 / ~690MB 可用内存，Node v26.12.1）

| 指标 | 改造前 | 改造后 |
| :--- | --: | --: |
| 全量 `regress`（无缓存基线） | 220 秒 | **31.6 秒**（带编译缓存） |
| `spec_corpus`（420 条） | 约 170 秒（逐条起进程） | **0.8～1.25 秒**（进程内） |
| `spec_corpus --cross-check` | — | 213.2 秒（无缓存）/ **61.0 秒**（带缓存，`--full` 内 61.1 秒） |
| `regress --full` | — | **91.1 秒** |
| 门禁结论 | 29/29 | **29/29 不变**（E16 420 条 run 358/358 覆盖 114/114，`--catalog` 309/309） |

## 3. 验收执行（计划 §5 全过）

1. **结论不变**：`regress` 29/29，各项摘要与改动前逐项一致；`--catalog` 309/309。
2. **等价**：`--cross-check` 差异 0（420 条 × 3 方式）。
3. **变异**：人为改坏一条语料期望 → 进程内模式 357/358 报失败并还原恢复；`case.jni` 造为目录注入 EISDIR → 该条记 `<内部异常：…>` 失败、整轮跑完、还原恢复。
4. **路径**：`compiler/` 与仓库根各跑一次 `--strict`，结果相同。
5. **命令行**：`--bogus` / `--only E99` / `--only` 缺值均退出 2 且未跑测试；`--only` 末行标非门禁结论。
6. **缓存安全**：建缓存后在 `checkFile` 注入 `CACHE_MARKER_HIT`，带缓存复跑 420 条全部命中（新代码生效，缓存正确失效）；还原后恢复全绿。
7. **耗时**：上表回填 §2。

## 4. 事故与恢复

缓存安全验证时误用 `git checkout src/jenny.ts`（本意只撤 marker），把整个 `jenny.ts` 重构还原回 HEAD——`check_file.ts`（未跟踪）与两个 tools 编辑无损。重新应用三处编辑（import 块、接口/帮手删除、`cmdFrontend` 换 `frontendRun`）后 `tsc` 干净、CLI 冒烟一致、全量回归 29/29。**教训：撤临时 marker 一律用 `edit`，不用 `git checkout`。**

## 5. 挂账 / 不在本切片

- §3.4 使用纪律文案报用户确认后再写 `AGENTS.md`。
- §3.5 暂不做项：`tsc --incremental`、E10/E13 单项优化、并行执行。
- §6 模型轮次优化，用户已决定本切片之后再试。
