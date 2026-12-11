# T-20261211-s0-slice-sort 合并后复核报告（`std.slice.sort`，`frozen` 盲写 `.jn`）

- **验收方：** `claude-acceptance`（std_factory 验收线），2026-12-11
- **复核对象：** 合并提交 `839554c6`（合入基准 `develop` `ec695389`；merge-base `ec695389`）
- **上一轮报告：** [`2026-12-11_s0_slice_sort_acceptance.md`](./2026-12-11_s0_slice_sort_acceptance.md)（对 `3e036d18` 已验收，`PASS_WITH_NOTES`）
- **基线副本：** `/tmp/jenny_orch_export_EqCi1p`（只读，未改动）
- **结论：** **已验收（`PASS_WITH_NOTES`）**。合并只给台账加了基准的 `D459`。`sort.jn`、编译器、工具、库、规范相对上一轮验收对象都没有改动；冻结蓝图相对新 merge-base 仍是 0 字节改动。在合并提交上复跑全部 8 份留出探针，28/28 通过。上一轮的结论、规模数据和 11/11 变异击杀全部沿用；附注与上一轮相同，不新增。
- **主控事实复用：** FC-5 范围守卫、`jenny check --gc-policy=forbid`（0/0）、揭盲 `jenny run --strict-handles`（3/3）、`std_test_cmd`（accepting 8s）直接采用主控实测，未重跑。
- **按用户裁定 Q1（选 A）：** 不重跑撤回变异与 2 亿步规模探针；这两项沿用上一轮实测（`/tmp/acc_sort_gen/mut.log` 与上一轮报告 §5、§6）。

## 合并解冲突清单

| 文件 | 冲突 | 取舍 |
| :-- | :-- | :-- |
| `docs/ledger/compiler.md` | 总览表与条目详情各一处：基准新增的 `D459`（`std_test` 规模探针遇不终止目标逐点跑满预算）和本单新增的 `D460`（前向直接调用回退 `FlowContract` 误报 `E0203`）都插在 `D458` 之后 | 编号不撞，没有重新领号；两条都保留，按编号顺序排（`D459` 在前、`D460` 在后），条目内容一字未改。合并后相对基准只多 `D460` 的 1 行总览和 1 张卡片（`### D` 卡片 110 → 111）；`grammar-check` / `diag-check` / `attr-check` / `builtin-check` 全部通过 |

合并提交 `839554c6` 的两个父提交是 `20bf0c9c`（本单分支）和 `ec695389`（`develop`），是唯一一笔 Merge commit。

## 1. 增量核对

| 核对项 | 实测 | 结论 |
| :-- | :-- | :-- |
| `git diff --stat 3e036d18 839554c6 -- library compiler docs/design/specs` | 空 | ✅ 被验实现与编译器、规范和上一轮相同 |
| `git diff --name-only ec695389 839554c6 -- '*.jni' library/std/Tapestry.toml library/std/CHECKLIST.md CHECKLIST.md compiler docs/design/specs` | 只有本单 `docs/tests/` 下的探针 `.jni` | ✅ 冻结蓝图 0 字节改动 |
| `git diff --name-only ec695389 839554c6 -- library` | 只有 `library/std/slice/sort.jn` | ✅ |
| `diff -rq <基线>/compiler/src ./compiler/src` | 一致 | ✅ |
| `git diff --stat b1739069 ec695389 -- compiler tools library` | 空（两个基准之间只有一笔文档提交 `ec695389`） | ✅ 上一轮在旧基准上的实测对新基准同样有效 |

## 2. 合并提交上的留出复跑

在 `/tmp` 临时副本（合并提交内容，已删除）上执行 `node tools/std_test.ts library/std/slice/sort --stage accepting --holdout .../holdout_slice_sort_<x>.jni`。`a` 文件带 `--c99 --c99-bits32 on --c99-sanitize on --english-only on`，其余 7 个文件只跑 `jrt`（`--no-c99`）。

| 文件 | 总体 | 耗时 | 蓝图 | `jrt` 留出 | C3 | C99 64 / 32 位留出（live） |
| :-- | :-- | --: | :-- | :-- | :-- | :-- |
| `a` | PASS | 13313 ms | 3/3 | 4/4 | leaks=0、faults=0、timeouts=0 | 4/4（0）/ 4/4（0） |
| `a2` | PASS | 4964 ms | 3/3 | 3/3 | 同上 | — |
| `a3` | PASS | 5105 ms | 3/3 | 3/3 | 同上 | — |
| `b` | PASS | 2971 ms | 3/3 | 3/3 | 同上 | — |
| `b2` | PASS | 3075 ms | 3/3 | 4/4 | 同上 | — |
| `b3` | PASS | 3131 ms | 3/3 | 4/4 | 同上 | — |
| `d` | PASS | 3306 ms | 3/3 | 3/3 | 同上 | — |
| `c` | PASS | 3741 ms | 3/3 | 4/4 | 同上 | — |

合计留出 28/28。全部 8 个文件的 C99 64/32 位 + ASan/UBSan 结果见上一轮报告 §3（同一份 `sort.jn`、同一编译器）。

## 3. 沿用项

- 蓝图契约审阅、`sort.jn` 代码审查：上一轮报告 §1、§2。
- 规模探针：排序组 α 1.12～1.31，平方对照组 1.99；`is_sorted*` / `sort_unstable*` 全部规模点零分配（上一轮 §3.1、§5）。
- 撤回变异：11/11 击杀（上一轮 §6；M3 因死循环超时判为击杀，M2 只有规模 α 能识别）。
- 五向摩擦归因：`AF6`（`COMPILER_DEFECT` `D460` / `DIAG_RECIPE_WEAK`），见上一轮 §8；本轮没有新摩擦。
- 修法性质：新写实现，属根本实现，没有补丁增量。

## 需留意事项（告知）

- `D459`（`develop` 登记）与 `D460`（本单登记）已在合并里按编号顺序并存，后续合入 `develop` 时这一处不会再冲突。
- 上一轮的附注仍然有效，本轮不新增：`O(N log N)` 与零分配契约没有硬门禁（M2 只能靠规模 α 识别）；蓝图测试走不到 Heapsort 兜底；`--holdout` 探针不经 `jenny check`；编码器与验收线同属 Claude 家族；探针依赖 `D458` 直接导入 `pkg` 子模块。

## 流程摩擦

- 无（上一轮已报的 `std_test` 共享计步预算、规模预算累计与 `D459` 超时熔断、`--max-allocs` 只能整文件生效、工作树被并发修改四项不重复上报）。
