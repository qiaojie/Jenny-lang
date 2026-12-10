# T-20261209-v0-2-exit-check：`v0.2` 里程碑出口核对与两笔本地提交（`d0fbcd81`、`7defd11f`）独立验收

- **Agent：** claude-acceptance
- **状态：** ✅ 已完成（两笔提交已验收；`v0.2` 出口技术门禁全绿，待用户拍板 `T20`～`T22` 延期与 `D436` GCC 口径）
- **来源：** 交接单 [`T-20261209-v0-2-exit-check`](../../handoff/T-20261209-v0-2-exit-check.md)，用户会话“执行 T-20261209-v0-2-exit-check”
- **分支和起点：** 主工作区 `develop`，`bb6373c6`（= `origin/develop`）；基线 `22ad8856`

## 做了什么

1. **环境**：`git archive` 导出基线 `22ad8856` 与待验 `bb6373c6` 到 `/tmp` 只读副本，补链 `compiler/node_modules`；所有回归、探针、变异都在副本上跑，变异副本测完即删。
2. **两笔提交独立验收**：审阅 `22ad8856..bb6373c6` 全部代码改动；写 12 条 `__jn_mem_*` 五维 + 伪装包探针与 9 条 32 位下标探针，在待验 / 基线两侧、`check` / `jrt` / C99 三端对照；做 6 刀撤回变异（M1a、M1b、M1c、M2、M3a、M3b），全部精准变红；`patch_census` 7 列净增 0；`impact_scan` 可比 8819 文件全部相同；新种子 `fuzz` `20280040` 0/0。
3. **`v0.2` 出口核对**：`regress --full` 50/50、`--catalog` 314/314、`c99_diff --full --sanitize --jobs=2 --fuzz-samples 100 --seed 20280041` 760/92/8/0、`--jobs=1`/`--jobs=4` 常驻档 75/4/0/0、`formal_diff --no-formal-lags` `formal_lags=0`、`spec_audit` 受控五维 0、`tickets status --active-only` 无 `[WARN]`；逐条核对路线图 §5.1 与计划 §6.2；解析台账：开放 🔴 Major 0、待归档已验收 18 条、在用 `T20`/`T21`/`T22`、`spec_gap` 只有 `G-60`。
4. **GCC 补测**（路线图 §5.1 第 3 条写了 GCC）：`JENNY_CC=gcc` 常驻档 69/4/0/6、全量档 652/89/8/11，全部是生成码 `const void **` → `void * const *` 编译错误，基线同样复现。经用户授权推送发号分支后领号登记 [`D436`](../../ledger/compiler.md#d436)（🟡 Minor，基线既有）。
5. **文档同步**：`P-12` 卷首追加“已验收”；回测清单 §1 刷新 20 行基线；`MEMORY.md` §1、`ROADMAP.md`、`roadmap_v0.2.md`、全局计划状态栏改为“技术门禁全绿，出口待用户拍板”；C99 计划 §6.2 补第 5 条结论；`todo.md` 勾选 `M0.2.3`；`fuzz_seeds.json` 登记两枚新种子。
6. **汇总**：通读 `M0.2.3` 各单终轮报告的告知项与各批次 `plan.md` 的流程摩擦，按主题归并写入报告 §8、§9。

## 实测数字

全部见报告 [`2026-12-09_v0_2_exit_check.md`](../../tests/2026-12-09_v0_2_exit_check.md) §1～§3（Linux `aarch64`，`bb6373c6` 导出副本实测）。Windows `x64`/`i686` 数字为实施方自测，验收宿主无法复现。

## 改动文件

- `docs/tests/2026-12-09_v0_2_exit_check.md`（新）、`docs/tests/2026-12-09_v0_2_exit_check_probes/`（新）
- `docs/tests/fuzz_seeds.json`、`docs/ledger/compiler.md`（新增 `D436`）
- `docs/design/archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md`、`docs/design/specs/tests/regression_catalog.md`
- `MEMORY.md`、`ROADMAP.md`、`docs/roadmap/roadmap_v0.2.md`、`docs/plan/next_full_implementation_plan.md`、`docs/plan/archive/2026-12-07_m0_2_3_c99_backend_plan.md`、`docs/plan/todo.md`
- `docs/handoff/T-20261209-v0-2-exit-check.md`（追加完成情况汇总与验收结论）、本日志

## 提交

- 见 `git log --grep='^Task: T-20261209-v0-2-exit-check$'`（另：发号分支 `origin/meta/ledger-seq` 领号提交 `05c95ff4`，用户当场授权推送）。

## 验证

- `node compiler/tools/docs_audit.ts`：退出码 `0`（失效链接 0）。

## 没做 / 交接

- 未改 `compiler/`、`library/`、`runtime/` 源码和规范卷正文；未做 `docs(archive)` 迁移（18 条清单见报告 §4.2）；未合并 `master`、未打标签、未推送 `develop`。
- 待用户拍板：`T20`/`T21`/`T22` 延期；`D436`（GCC）是否计入 `v0.2` 出口。拍板后才能宣布 `v0.2` 出口、合并 `master`、打 `v0.2.0`。
- 导出副本与变异副本已删除。

## 需留意事项

见报告 §8（7 条本单事项 + 13 组 `M0.2.3` 遗留告知）。

## 流程摩擦

见报告 §9：本单 6 条（交接单顺手修正前提过时；路线图写 GCC 而门禁只跑 Clang；手动验收领号需推送；SOP 维度 2 `as` 重命名不存在；变基后日志哈希未回填；汇总文档状态栏长期未刷新），另按主题归并 `M0.2.3` 批次摩擦 A～G。
