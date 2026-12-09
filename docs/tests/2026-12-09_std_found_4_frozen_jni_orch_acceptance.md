# Std-Found-4 编排器 `frozen_jni` 仅盲写 `.jn` 模式：独立验收报告

- **任务：** `T-20261209-std-found-4-frozen-jni-orch`（批次 `B-20261209-std-found-4`）
- **验收线：** claude-acceptance，2026-12-10
- **验收对象提交：** `b4330f65`（相对 merge-base `49658e9b`，改动 16 个文件，全部在 `tools/` 与 `docs/` 下，零触碰 `compiler/`、`library/`、`docs/design/specs/`）
- **对照基准：** `develop`；基线只读副本 `/tmp/jenny_orch_export_dpNiYx`
- **结论：** **退回返工**（1 项本单引入的功能缺陷 + 2 处测试锁缺口；没有语言健全性缺陷）

---

## 1. 事实层门禁（主控实测，照抄事实块，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --fast` | 通过 50/50（复用 PREFLIGHT `bc36894f` 实测；E16x 本次实跑通过） |
| `regress --catalog` | 一致 |
| `patch_census` | 未跑（改动未触及 `compiler/`） |
| `impact_scan` | 可比文件 8849 个，预测外变化 0 处 |
| 新种子 `fuzz` / `--gc-fault` | 未跑（改动未触及 `compiler/src`、`compiler/runtime`、`library`） |
| `formal_check`（X1–X6） | 未跑（改动未触及 `formal/`） |

## 2. 验收线实测（`/tmp` 副本，测完已删）

| 项 | 实测 |
| :--- | :--- |
| `tsc -p tools/tsconfig.json --noEmit` | 0 错误 |
| `tools/tests/*test.ts` 共 19 个套件 | 全部通过：`orch_std_frozen_jni_test` 22/22、`orch_std_1_schema_test` 49/49、`orch_std_2b_loop_test` 79/79、`orchestrator_std_factory_test` 14/14、`orchestrator_v1_test` 305/305、`orchestrator_v1_1_test` 242/242、`orch_verify_and_cache_test` 38/38、`preflight_hooks_tickets_test` 209/209、`context_packer_test` 64/64、`formal_check_test` 126/126、`std_test_test` 26/26、`regress_efficiency_test` 33/33、`v0_2_friction_test` 27/27、`orch_gc_fault_fuzz_test` 17/17、`orch_regress_only_test` 16/16、`tickets_parse_test` 17/17、`ledger_seq_test` 14/14、`corpus_bundle_test` 4/4、`ref0_guards_test` 27/27 |
| 实施方自报数字核对 | 18 个套件的通过数与自报一致；第 19 个 `ref0_guards_test` 是对齐合并 `bc36894f` 从 develop 带进来的，不属本单 |

`orchestrator_v1_test` 第一次跑是 304/305，失败项为“超时 (g2)”：验收会话本身注入了 `BASH_DEFAULT_TIMEOUT_MS` / `BASH_MAX_TIMEOUT_MS` 环境变量，被 agy 子进程继承。用 `env -u BASH_DEFAULT_TIMEOUT_MS -u BASH_MAX_TIMEOUT_MS` 重跑为 305/305，属于环境问题，与本单无关。

### 2.1 真实入口（协作规范 §4 第 5 条）

在非 `-acc` 分支 `orch/T-20261209-std-found-4-frozen-jni-orch` 上 `git clone --shared` 建临时克隆，测完删除：

- `node tools/orchestrator.ts validate`：正例（frozen + 真实 `library/std/cmp/mod.jni`）退出码 0，输出 `（workflow=std_factory，blueprint_mode=frozen）`；缺 `.jni` 反例退出码 1（`…/nope/mod.jni 不存在`）；空壳 `.jni` 反例退出码 1（`未通过 FC-1 校验（蓝图缺少非空 jenny_test …）`）。
- 真实 `git commit`（`core.hooksPath=tools/githooks`，写入 `jenny-std-frozen.json`，走的是手动提交路径）：暂存 `library/std/Tapestry.toml` → 退出码 1（frozen 越界）；暂存 `library/std/cmp/mod.jn` → 退出码 0。另外暂存 `docs/tests/2026-12-10_x_probes/holdout.jni` 也被拒（退出码 1），这是缺陷 F1 在钩子层的表现。

## 3. 留出探针（`docs/tests/2026-12-09_std_found_4_frozen_jni_orch_acceptance_probes/frozen_holdout_probes.ts`）

本单是纯编排器工具单，按验收 SOP §3 的“纯工具任务”映射，把五维改成环境与边界探针：

| 编号 | 维度映射 | 探针 | 实测 |
| :-: | :--- | :--- | :-: |
| H01 | ① 直接 API 正反例 | `checkStdFactoryTaskScope`：`docs/tests/<日期>_probes/holdout_cmp.jni` 在 design 模式放行，在 frozen 模式应放行 | ❌ frozen 被拦（`FC-3/FC-5 拦截——frozen 模式下严禁改动任何 .jni`） |
| H02 | ⑤ 配对 `.jni`/`.jn` 边界 + 中断恢复 | 端到端：首轮验收提交报告和配对探针 `.jni`，回执 `REWORK`（`rework_target: IMPLEMENTING`），返工轮应能走到 `MERGED` | ❌ 停在 `BLOCKED_HUMAN`：`FC-3 入口硬拦截 … docs/tests/2026-12-10_h02_acceptance_probes/holdout_cmp.jni` |
| H03 | ④ 工作树状态（未追踪子目录 / 已暂存未提交） | `runStdPreflightGate(frozen)`：嵌套新目录下未追踪的 `.jni` 与已暂存未提交的 `Tapestry.toml` 都要拦，只新建目标 `.jn` 时放行 | ✅ |
| H04 | ③ 限定 / 覆写路径 | 批次 frozen + 任务级 design → design；批次 design + override frozen → frozen，且 `validateBatchDir` 强检 `.jni` 存在 | ✅ |
| H05 | ② 同名异形 | `checkStdFrozenChange`：删除目标 `.jni`、改名为 `.jni.bak`、大写 `.JNI`、std 根 `mod.jni`、嵌套 `CHECKLIST.md`、`Tapestry.toml` 都拦；目标 `.jn`、任务日志、ledger、todo 放行；删除目标 `.jn` 拦 | ✅ |
| H06 | 落盘卫生对抗 | `normalizeJnForDisk`：多重 BOM、CR 与 CRLF 混合、行内 BOM 保留、全是换行时折叠为空串、幂等 | ✅ |

基线对照：基线没有 frozen 模式，design 模式下 `checkStdFactoryTaskScope` 用 `p.startsWith("docs/tests/")` 放行验收探针（H01 的 design 对照分支），所以 F1 是本单引入的。

## 4. 撤回变异（`/tmp` 副本，每次只改一处，跑 `orch_std_frozen_jni_test.ts`）

| 刀 | 撤回内容 | 实测 |
| :-: | :--- | :--- |
| M1 | `normalizeOptionNextStage` 去掉 frozen → `HOLD` 分支 | ✅ 变红（2.3、4.3） |
| M2 | `applyDecision` 去掉 frozen 恢复 `DESIGNING`/`BLUEPRINT_REVIEW` 守卫 | ✅ 变红（2.3） |
| M3 | `runStdPreflightGate` 去掉 frozen 下合并工作树脏改动与未追踪文件 | ❌ 实施方单测仍然 22/22 全绿（漏测）；验收探针 H03 能杀 |
| M4 | `doStdImplementing` 入口去掉目标 `.jni` 与 merge-base blob 的字节比对（SIGKILL 残留防线） | ⚠️ 仍然 22/22 全绿：后面的 `findFrozenBlueprintViolations` 也会因工作树 `.jni` 有差异而拦下，行为仍是失败关闭，只是 3.2 区分不出是哪道防线起作用 |
| M5 | `extractReplyFenceBlocks` 切行正则改回 `/\r?\n/` | ✅ 变红（5.2） |

实施方自报的 5 刀（doPrepare 直通、FC-5 禁 `.jni`、ACCEPTING 拦 `DESIGNING`、`normalizeJnForDisk` 调用、`validateBatchDir` 强检）和本表互补，没有复跑。

## 5. 发现的问题

### F1（本单引入，功能缺陷，必修）frozen 模式会误拦验收产物 `docs/tests/**/*.jni`，返工轮被卡死

- **位置：** `tools/orchestrator/accept_rules.ts:checkStdFactoryTaskScope` 的 frozen 分支（`p.endsWith(".jni")` 先于 `docs/tests/` 放行判断）；`tools/orchestrator/state_machine.ts:findFrozenBlueprintViolations`（对任何 `.jni` 一律报 FC-3）。
- **触发：** std 验收的留出探针惯例要带配对的 `.jni`/`.jn`（先例 `docs/tests/2026-12-08_std_pilot_cmp_acceptance_probes/holdout_cmp.jni`、`2026-12-08_std_pilot_math_int_acceptance_probes/holdout_math_int.jni`；验收 SOP §3 第 5 维也要求配对边界）。`landAcceptance` 会先把验收提交并入任务分支，再处理回执。所以只要首轮验收提交过探针 `.jni` 并给出 `REWORK`（frozen 模式唯一的自动返工路径 `rework_target: IMPLEMENTING`），返工轮的 `doStdImplementing` 入口就会报“FC-3 入口硬拦截”，挂起为 `BLOCKED_HUMAN(RUNTIME_ERROR)`；就算放过入口，`runStdPreflightGate` 和第二轮 `computeStdAcceptanceFacts` 的 FC-5 也会同样误拦。H02 实测复现。
- **依据：** 交接单第 3 条写的是“只允许新建或替换 `<target_module>.jn` 及任务日志/交接单/验收产物”；第 0 步核对补充第 2 条写明“冻结白名单其余放行项（…`docs/tests/**`…）原样保留，免得误拦验收产物”。“仓内任意其他 `.jni`”指的是蓝图（`library/` 等），不是验收探针。按验收 SOP §6.1“更具体条文 > 泛泛概括”裁断，这不属于规范空白。
- **修法性质：** 根因清晰的局部修复（frozen 下的 `.jni` 禁令对 `docs/tests/**` 豁免），在本单范围内。

### F2（本单引入，结构瑕疵，随 F1 一并修）FC-3 判定另立了一份平行规则表

`findFrozenBlueprintViolations` 自己维护了 `.jni` / `Tapestry.toml` / `FROZEN_NESTED_CHECKLIST_RE`（和 `accept_rules.ts` 的 `STD_NESTED_CHECKLIST_RE` 重复），没有复用 `checkStdFactoryTaskScope` 的 frozen 判定。第 0 步核对补充要求“单一真值源”。F1 就是因为两处都得改才暴露出来的。应把“frozen 禁改路径”提成 `accept_rules.ts` 里的一个导出谓词，由 `checkStdFactoryTaskScope` 和 `findFrozenBlueprintViolations` 共用。

### F3（测试锁缺口）M3 撤回后实施方单测全绿

`runStdPreflightGate` 在 frozen 下合并工作树脏改动和未追踪文件（FC-F9）没有专门的锁死用例，需要补一条（可参照 H03）。M4 属于双重防线，行为仍是失败关闭，可选择补一个能区分两道防线的断言，不卡准出。

## 6. 修法性质独立判定

| 项 | 实施方自报 | 验收判定 |
| :--- | :--- | :--- |
| `blueprint_mode` Schema / `effectiveBlueprintMode`（`types.ts`） | 根本 | 根本（只有一个求值入口，按 override > task > defaults 的顺序） |
| `validateBatchDir` / `validateBatchWarnings` 分模式（`store.ts`） | 根本 | 根本 |
| `doPrepare` 直通 `IMPLEMENTING`、基准 blob 与磁盘比对 | 根本 | 根本 |
| `stepTask` / `doStdDesigning` / `applyDecision` / `normalizeOptionNextStage` / `REPORTED_ISSUE` 禁入 `DESIGNING` | 根本 | 根本（多处入口都有守卫，M1、M2 被杀） |
| `doAccepting` 拦截 `rework_target: DESIGNING` → `SPEC_RULING` | 根本 | 根本 |
| `checkStdFactoryTaskScope` frozen 白名单 / `checkStdFrozenChange` / pre-commit | 根本 | 方向正确，但 **F1 把 `docs/tests/**` 的 `.jni` 判错了** |
| `findFrozenBlueprintViolations`（FC-3） | 根本 | **平行规则表（F2）**，须收敛到单一真值源 |
| `gates.ts` merge-base 为空改为失败关闭（连带修复） | 根本 | 根本 |
| `normalizeJnForDisk` + `extractReplyFenceBlocks` 认孤立 CR（连带修复） | 根本 | 根本（M5 被杀，H06 通过） |

新增 `TEMP` 标记：无。台账：本单没有点名台账条目，本轮结论是退回返工，不追加任何台账。

## 7. 返工清单

1. **修 F1：** frozen 模式下的 `.jni` 禁令对 `docs/tests/**`（验收产物）豁免，`library/**` 和其他位置的 `.jni`、`library/std/Tapestry.toml`、`CHECKLIST.md` 仍保持 0 字节铁锁。`checkStdFactoryTaskScope`、`checkStdFrozenChange` / pre-commit、`findFrozenBlueprintViolations`（FC-3 入口与出口）、`runStdPreflightGate`、`computeStdAcceptanceFacts` 的口径要一致。
2. **修 F2：** 在 `accept_rules.ts` 导出一个“frozen 禁改路径”谓词作为唯一定义处，让 `findFrozenBlueprintViolations` 和 `checkStdFactoryTaskScope` 共用，删掉 `FROZEN_NESTED_CHECKLIST_RE` 这类重复定义。
3. **补测试：** 在 `tools/tests/orch_std_frozen_jni_test.ts` 补三类用例：① 端到端，首轮验收提交 `docs/tests/**` 探针 `.jni` 后 `REWORK(IMPLEMENTING)`，返工轮能走到 `MERGED`（对应 H02）；② 单元，frozen 下 `docs/tests/**/*.jni` 放行，同时 `library/std/**/*.jni` 仍拦（对应 H01 + H05）；③ `runStdPreflightGate(frozen)` 拦截工作树未追踪 / 已暂存未提交的 `.jni` 与 `Tapestry.toml`（对应 H03，用来锁住 M3）。
4. 返工后复跑本探针脚本，H01–H06 应全部通过；在交接单末尾追加 `## 完成情况汇总（返工）`。

## 需留意事项（告知）

- 本单引入的 F1：frozen 模式会把验收探针 `docs/tests/**/*.jni` 当成蓝图篡改，验收线一旦给 `REWORK`，返工轮就卡在 `BLOCKED_HUMAN`。这是退回的主因，不是语言健全性缺陷，`soundness_defects` 记 0。
- 门禁覆盖面提醒：实施方单测没有锁住 `runStdPreflightGate` frozen 下的工作树/未追踪合并（M3 撤回后仍全绿）。SIGKILL 入口字节比对（M4）和后面的 FC-3 预检是双重防线，行为正确，但单测区分不出是哪道起作用。
- `orchestrator_v1_test` 的“超时 (g2)”在带 `BASH_DEFAULT_TIMEOUT_MS` 的会话里会误红，需在干净环境跑（305/305），与本单无关。
- 本轮没有新登记台账，也没有改动提案或 todo。

## 流程摩擦

- 无。
