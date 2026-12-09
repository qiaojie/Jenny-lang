# Std-Found-4 编排器 `frozen_jni` 仅盲写 `.jn` 模式：返工复核报告

- **任务：** `T-20261209-std-found-4-frozen-jni-orch`（批次 `B-20261209-std-found-4`）
- **验收线：** claude-acceptance，2026-12-10（复核轮）
- **验收对象提交：** `1e4b9f69`（相对 merge-base `fc4ffa2e`，改动 18 个文件）。相对上一轮 `b4330f65`，本单实质改动只有返工提交 `0de51098`：`tools/orchestrator/accept_rules.ts`、`tools/orchestrator/state_machine.ts`、`tools/tests/orch_std_frozen_jni_test.ts`，以及任务日志 / 交接单 / 编排同步文档；期间对齐合并带进来的基准改动不属本单
- **首轮报告：** [`2026-12-09_std_found_4_frozen_jni_orch_acceptance.md`](./2026-12-09_std_found_4_frozen_jni_orch_acceptance.md)
- **结论：** **已验收**（另有 1 条不阻塞的小提醒，见“需留意事项”）

---

## 1. 事实层门禁（主控实测，照抄事实块）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | 通过 50/50（复用 PREFLIGHT `9121c7d9` 实测；E16x 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 未跑（改动未触及 `compiler/`） |
| `impact_scan` | 可比文件 8879 个，预测外变化 0 处 |
| 新种子 `fuzz` / `--gc-fault` / `formal_check` | 未跑（改动未触及对应路径） |

## 2. 首轮发现逐项复核

| 发现 | 返工修法 | 复核结论 |
| :--- | :--- | :--- |
| **F1** frozen 误拦 `docs/tests/**/*.jni`，返工轮卡死 | 新增导出谓词 `accept_rules.ts:frozenBlueprintForbiddenReason`，判定顺序：先拦 `..` 和绝对路径，再豁免 `docs/tests/`，其余位置的 `.jni`（大小写不敏感）、`library/std/Tapestry.toml`、`CHECKLIST.md` 仍禁改 | ✅ 已修复。H01 通过；H02 端到端 `state=MERGED acceptRound=2`；实施方新增用例 3.6 |
| **F2** FC-3 另立平行规则表 | `findFrozenBlueprintViolations` 改为委托同一个谓词，删除 `FROZEN_NESTED_CHECKLIST_RE`；`checkStdFactoryTaskScope` 的 frozen 分支也委托它；pre-commit 经 `checkStdFrozenChange` 间接复用 | ✅ 已修复。现在只有一处定义；H08 核对 scope 与谓词在 6 类路径上结论一致 |
| **F3** M3 漏测、M4 区分不出防线 | 新增用例 3.7（锁 M3）；收紧 3.2，断言精确标题“FC-3 入口硬拦截：目标蓝图与基准字节不一致”（锁 M4） | ✅ 已修复（见 §4 R3 / R4b） |

**首轮记录更正：** 首轮报告 §4 把 M4 记为“双重防线、撤回后仍全绿”，这个结论不成立。复核时发现首轮那一刀写成了 `false && A || B || C`，按运算符优先级等于 `B || C`，变异实际没生效。本轮用 `if (false) {` 整句替换重做（R4b），3.2 精确变红，说明入口字节比对这道防线现在被单独锁住了。

## 3. 验收线实测（`/tmp` 副本，测完已删）

| 项 | 实测 |
| :--- | :--- |
| `tsc -p tools/tsconfig.json --noEmit` | 0 错误 |
| `orch_std_frozen_jni_test.ts` | 24/24 |
| 相关编排套件 | `orch_std_1_schema_test` 49/49、`orch_std_2b_loop_test` 79/79、`orchestrator_std_factory_test` 14/14、`orchestrator_v1_1_test` 242/242、`orchestrator_v1_test` 305/305、`preflight_hooks_tickets_test` 209/209、`context_packer_test` 64/64、`v0_2_friction_test` 27/27（在去掉 `BASH_*_TIMEOUT_MS` 的干净环境里跑） |
| 实施方自报数字核对 | `orch_std_frozen_jni_test` 24/24、H01–H06 6/6、各编排套件通过数，与本轮实测一致 |
| 真实入口 | 在非 `-acc` 分支 `orch/T-20261209-std-found-4-frozen-jni-orch`（`1e4b9f69`）上 `git clone --shared`，接 `tools/githooks`，写入 `jenny-std-frozen.json`，做真实 `git commit`：暂存 `library/std/cmp/mod.jni` → 退出码 1（frozen 越界）；暂存 `docs/tests/2026-12-10_x_probes/holdout.jni` → 退出码 0（首轮这里是退出码 1）。临时克隆已删 |

## 4. 撤回变异（复核轮，`/tmp` 副本，跑 `orch_std_frozen_jni_test.ts`）

| 刀 | 撤回内容 | 实测 |
| :-: | :--- | :--- |
| R1 | 谓词去掉 `docs/tests/` 豁免 | ✅ 变红（3.1、3.6、6.2；21/24） |
| R2 | `findFrozenBlueprintViolations` 绕开谓词，对任何 `.jni` 一律报违规 | ✅ 变红（3.6；23/24） |
| R3（重做首轮 M3） | `runStdPreflightGate` 去掉 frozen 下合并工作树脏改动与未追踪文件 | ✅ 变红（3.7；23/24） |
| R4b（重做首轮 M4） | `doStdImplementing` 入口目标 `.jni` 字节比对整句改成 `if (false)` | ✅ 变红（3.2；23/24） |

## 5. 留出探针（追加进首轮同一脚本 `docs/tests/2026-12-09_std_found_4_frozen_jni_orch_acceptance_probes/frozen_holdout_probes.ts`）

首轮 H01–H06 本轮全部通过（首轮是 4/6）。复核轮新增 H07–H09，实测 9/9 通过：

| 编号 | 维度映射 | 探针 | 实测 |
| :-: | :--- | :--- | :-: |
| H07 | 同名异形 / 前缀仿冒 | `docs/testsX/a.jni`、`docs/tests/../library/std/cmp/mod.jni`、`Docs/tests/a.jni`、`docs/log/a.jni`、`library/std/math/int.JNI`、`benchmarks/x/y.jni` 全拦；`docs/tests` 深层探针 `.jni` / `.jn` 放行 | ✅ |
| H08 | 多入口口径一致 | 6 类路径上，`checkStdFactoryTaskScope(frozen)` 的结论与谓词一致 | ✅ |
| H09 | 边界（信息性） | 文件名里有连续两点但不是路径穿越，例如 `docs/tests/…/notes..md` | 实测**被拦**：“非法路径（禁止路径穿越或绝对路径）” |

H09 的期望说明：`p.includes("..")` 按子串判断，会把合法文件名里的连续两点也当成路径穿越。git 给出的路径不会有 `..` 段，所以这条检查本身只是防御性的；误拦的后果是失败关闭，报错信息也清楚，现实中几乎碰不到。记为小提醒，不阻塞本单。后续可以改成按路径段判断（`..` 是完整的一段才拦）。

## 6. 修法性质独立判定

| 项 | 验收判定 |
| :--- | :--- |
| F1 `docs/tests/**` 豁免 | 根本：在唯一谓词里修了一处，所有消费点自动一致 |
| F2 单一真值源收敛 | 根本：删掉平行表，唯一定义在 `accept_rules.ts:frozenBlueprintForbiddenReason` |
| F3 测试锁 | 根本：R3、R4b 都精确变红 |
| 首轮其余各项 | 维持首轮判定（根本） |

新增 `TEMP` 标记：无。交接单没有点名要关闭或推进的台账条目和提案，所以本轮不追加台账和提案状态。`docs/plan/todo.md` 里没有对应本单的单独 `- [ ]` 行，只有第 39 行这条覆盖整个 std 前置清障的总条目，不归本单勾选，未改动。

## 需留意事项（告知）

- 谓词 `frozenBlueprintForbiddenReason` 用子串判断 `..`，会把 `notes..md` 这类合法文件名当作路径穿越拦下（失败关闭，H09 实测）。现实中极少遇到，不阻塞；后续可改成按路径段判断。
- 首轮报告 §4 对 M4 的结论（“撤回后仍全绿”）不成立：那一刀因为运算符优先级没生效。本轮已用 R4b 重做并更正，以本报告为准。
- `orchestrator_v1_test` 的“超时 (g2)”需要在去掉 `BASH_DEFAULT_TIMEOUT_MS` 的环境里跑（首轮已告知），本轮在干净环境里是 305/305。
- 本轮没有新登记台账，也没有改动提案或 todo。

## 流程摩擦

- 无。
