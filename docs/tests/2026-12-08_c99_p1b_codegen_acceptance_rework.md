# C99-P1b `backend/c99` 代码生成收口、关闭 🔴 `D411`——返工复核报告

- **任务**：`T-20261208-c99-p1b-codegen`（批次 `B-20261208-c99-p1b-codegen`）
- **验收线**：`claude-acceptance`（2026-12-09，返工复核）
- **验收对象**：`23f83172`（相对 merge-base `e9f38a7c` 改动 64 个文件；返工测试提交 `230bd32d`）
- **基线副本**：`/tmp/jenny_orch_export_MYeXH4`（merge-base，只读）
- **首轮报告**：[`2026-12-08_c99_p1b_codegen_acceptance.md`](./2026-12-08_c99_p1b_codegen_acceptance.md)（结论：退回返工，`kind = test_gap`）
- **结论**：**已验收**（`PASS_WITH_NOTES`：首轮唯一必改项已补齐，本单健全性缺陷 0；首轮登记的 `D426`–`D430` 等基线既有问题仍开放、不阻塞）

---

## 1. 门禁实测（主控事实块，直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | 49 / 49 通过（复用 PREFLIGHT `230bd32d` 实测；`E16x --full --fast` 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 合计 `79 / 29 / 5 / 243 / 122 / 47 / 12`（与首轮相同） |
| `impact_scan` | 可比文件 8779 个，预测外变化 0 |
| 新种子 fuzz | `516641003`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| 新种子 fuzz `--gc-fault` | `516641004`：退出码 0，健全性缺陷 0 / 0，GC 审计缺陷 0，R5b 0 |
| `formal_check` X1–X6 | 未跑（未触及 `formal/` 触发路径，复用 PREFLIGHT 判定） |
| 分项 | `E43` 37/37、`E48` 11/11（arm64 跳过 32 位）、`E49` 13/13（`T13` 现为 45 项） |

## 2. 增量审阅

相对首轮验收对象 `10357d35`，`compiler/` 下只有两个测试文件有改动，`compiler/src`、`library/`、规范卷零改动（`git diff 10357d35 23f83172 -- compiler library` 实测）：

- `compiler/tests/c99/p1b_codegen_tests.ts` 新增常驻用例 `D411_h01_no_init_guard_match_for_nested_rebind`，对留出探针 `h01_d411_holdout.jn` 的 `rb`（初值无 arena 守卫、内层块重绑，走扩槽分支）、`ra` / `ra0`（`match` 臂）、`rc`（`for` 体）、`rd`（嵌套 `while`）、`re`（离开外层作用域）六个入口做 `jrt ↔ C99` 对拍，开 ASan+UBSan+LSan；
- `compiler/tests/lower/c99_abi_lower_tests.ts` 只改 `T13` 标题计数（44 → 45）。

实现未改，首轮对七项修法的性质判定（根本 + 已登记临时措施 `T22`）维持不变。

## 3. 复核实测

| 项 | 实测 |
| :--- | :--- |
| `/tmp` 副本（与待验树逐字节一致）跑 `node tests/c99/p1b_codegen_tests.ts` | **45 / 45 通过**（17743 ms，`sanitize=true`），与实施方自报 45/45 一致 |
| 重放首轮 **V2**：`emitAssignStmt` 扩充目标守卫槽改挂当前深度 `curDepth` | **44 / 45**，新用例 `D411_h01_…` 变红（`h01_d411_holdout.jn::rb` C99 退出码 1），精准锁住；副本已删 |
| 实施方自报 M6（同一刀）击杀 `rb` | 与验收线重放一致 |
| 台账 | 返工轮实施方未改 `docs/ledger/`；首轮登记的 `D426`–`D430` 与 `D382` 补记保持原样 |

## 4. 台账收尾

- [`D411`](../ledger/compiler.md#d411)：状态轨迹追加 `→ 已验收（根本，报告 2026-12-08_c99_p1b_codegen_acceptance_rework.md）`，总览表状态改为“已验收”。
- `T22`（临时措施，挂 `D424`）在用，不在本单关闭范围；`D422`–`D425` 为本单新登记的开放条目，按各自排期处理。
- `docs/plan/todo.md` 中没有本单对应的待办行，不改。

---

## 需留意事项（告知）

1. **首轮登记的基线既有问题仍开放（不计入本单缺陷）**：`D426`（C99 结构体视图字段重绑：同层保守、跨层失败关闭，`D411` 残余）、`D427`（`raise` 缺载荷实参 `check` 崩溃）、`D428`（jrt 无绑定 `catch` 误报 `String` 载荷泄漏）、`D429`（jrt 数组派生切片调 `impl Trait for []T` 方法 `illtyped`）、`D430`（C99 `new heap <函数名>` 生成非法 C），以及 `D382` 的 C99 补充表现。其中 `D428`、`D429` 在 C99-3 全量差分时会表现为两后端分歧，建议复工前先排期。
2. **测试依赖 `docs/tests/` 探针文件**：新常驻用例直接读取 `docs/tests/2026-12-08_c99_p1b_codegen_acceptance_probes/h01_d411_holdout.jn`（与原 `D411` 用例读 `c99_p0_safety_acceptance_probes/d411/x02_outer_view_rebind.jn` 同一做法）。以后改动或移走这份探针会直接影响 `E49 T13`，需同步改测试。
3. **沿用首轮提醒**：`T22` 退役时一并收窄 `coerceValToExpected` 第 3 段的非 `heap` 擦除兜底；`C99 tests` 模式默认口径改为“全依赖”；arm64 宿主跳过 `-m32`；复工 `C99-3` rebase 时 `handle_idx_max` 空位与 `a41b74e7` 去重；`D425` 规范文本回填随 `C99-3`。

## 流程摩擦

无。
