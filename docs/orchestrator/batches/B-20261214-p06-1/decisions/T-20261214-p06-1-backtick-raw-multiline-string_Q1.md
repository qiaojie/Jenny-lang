# T-20261214-p06-1-backtick-raw-multiline-string · 决策单 Q1：运行异常 · P06-1 全链路实现、单测、13 条语料、E50 双后端等价、cross-check、5 项撤回变异与新种子 fuzz

- **卡点类型：** RUNTIME_ERROR（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261214-p06-1
- 任务：T-20261214-p06-1-backtick-raw-multiline-string · P06-1 全链路实现、单测、13 条语料、E50 双后端等价、cross-check、5 项撤回变异与新种子 fuzz
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261214-p06-1-backtick-raw-multiline-string @ 68bdb2b0

## 2. 完整背景与具体现象

P06-1（反引号单/多行免转义字面量、闭合缩进剥离与 E0119 全链路落地）的全部规范同步、生成物刷新、编译器实现、单测、13 条规范语料、E50 C99 双后端黄金差分、批次新种子 fuzz（139125001 退出码 0、健全性缺陷 0/0、审计缺陷 0）、5 项撤回变异（5/5 必红）与 spec_corpus --cross-check（3518 条 × 5 遍 + CLI 16 条差异 0）均已完成并通过。但在执行收尾门禁 `node tools/orchestrator.ts verify` 时，`regress` 的 E49（`compiler/tests/lower/c99_abi_lower_tests.ts` T04）因 `develop` 基线既有断链失败，导致 `verify` 无法全绿通过。根因为 `develop`（5986b05e1）已合入的历史归档提交 `df2feb770`（T-20261214-archive-v02-acceptance-probes）将 `docs/tests/2026-12-07_c99_0_abi_lower_acceptance_probes/` 整体迁入只读归档 `docs/design/archive/v0.2-acceptance-probes/`，但因 `c99_abi_lower_tests.ts:875` 使用 `join(repoRoot, "docs", "tests", "2026-12-07_c99_0_abi_lower_acceptance_probes")` 而非斜杠字面量路径，归档扫描漏检了该处活跃测试引用。该文件不属于 P06-1 触点（不满足实施 SOP §4.3 连带修复 4 项门槛第 1 条“同触点”），且是否应在 `develop` 统一修复（并行批次 B-20261214-fvm-3b 同样会被该基线断链阻塞）或在本单内就地解绑需要用户裁定。

## 3. 实测证据与影响面

1) `develop`（5986b05e1）核查：`git cat-file -e develop:docs/tests/2026-12-07_c99_0_abi_lower_acceptance_probes/d397_tuple_same_generic.jn` 返回不存在；`git show develop:compiler/tests/lower/c99_abi_lower_tests.ts` 第 875–878 行仍断言 `existsSync(join(repoRoot, "docs", "tests", "2026-12-07_c99_0_abi_lower_acceptance_probes", probeName))`；该目录已由 `df2feb770` 迁至 `docs/design/archive/v0.2-acceptance-probes/2026-12-07_c99_0_abi_lower_acceptance_probes/`（含 `d397_tuple_same_generic.jn` 与 `d397_struct_same_generic.jn`）。2) 本单提交态（`edaf71e47` -> `d40618110` -> `aee61657b`）实测：首轮 `verify` 在 `d40618110` 上跑出 47/50（仅 E16 2 条测试缩进偏差、E19 `tests/diagnostics/run_tests.ts` 缺入参、以及基线既有 E49 T04 失败；其余 47 项含 E50 clang 86+4/0 与 GCC 常驻档全绿）；`aee61657b` 修复 E16 与 E19 后实测 `tsc -p .` 0 错误、`spec_corpus.ts` 3518 条（run 3496/3496、137/137 码覆盖）全绿，剩余唯一阻断点为 `develop` 基线既有的 E49 T04（19/20，仅 T04 报 `D397 探针文件必须存在`）。3) 其他验收前置实测均已通过：`patch_census.py` 全 7 项增量为 0；`spec_corpus --cross-check` 3518 条 × 5 遍 + CLI 16 条差异 0（189.5s）；5 项导出副本撤回变异 5/5 命中红灯；批次 fuzz 种子 `139125001` 退出码 0（2048 变异体、292844 步、健全性缺陷 0/0、审计缺陷 0）。4) 全仓检索 `docs.*tests.*2026-` 确认 `c99_abi_lower_tests.ts:875` 是唯一漏改的 `< 2026-12-08` 归档引用。

## 4. 备选方案详细对比

- **在 develop 单独修复 df2feb770 漏改的 E49 T04 引用，再恢复本单（推荐）**（选项 A）：优点：彻底保持 P06-1 分支范围纯净（零无关文件改动），且一次性解除并行批次 B-20261214-fvm-3b 的同一 E49 阻塞；缺点：需先在 develop 落地一笔小修（将那 2 个 D397 探针从归档恢复回 docs/tests/ 或在 c99_abi_lower_tests.ts 中改为内置夹具），本单再合入 develop 后重跑 verify 与文档收口。
- **授权本单顺手在 c99_abi_lower_tests.ts T04 内置那 2 个 D397 夹具源码（不碰 docs/design/archive/）并重跑 verify**（选项 B）：优点：无需暂停等 develop 修复，本单可立即重跑 verify 全绿（50/50）并完成文档收口送验；缺点：会跨出 P06-1 触点修改 `compiler/tests/lower/c99_abi_lower_tests.ts`（约 30 行），且并行批次 B-20261214-fvm-3b 在本单合入 develop 前仍可能遇到同一基线失败。
- **授权本单仅将 c99_abi_lower_tests.ts:875 路径改指 docs/design/archive/v0.2-acceptance-probes/... 并重跑 verify**（选项 C）：优点：仅改 1 行即可立即解阻；缺点：测试代码直接引用只读归档目录，弱化了“archive 仅作证据存档、不当活跃资产引用”的工程约定，且同样跨出本单范围。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261214-p06-1/decisions/T-20261214-p06-1-backtick-raw-multiline-string_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261214-p06-1/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261214-p06-1-backtick-raw-multiline-string --choice A --note "简短说明"

## 拍板记录

- 选择：B（resume）
- 说明：顺手修复
- 拍板人：human，2026-12-14 16:21:05 +09:00
