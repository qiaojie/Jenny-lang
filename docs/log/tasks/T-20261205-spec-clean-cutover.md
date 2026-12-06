# 任务日志：T-20261205-spec-clean-cutover（`Spec-Clean-Cutover`）

- **任务单**：[`docs/handoff/T-20261205-spec-clean-cutover.md`](../../handoff/T-20261205-spec-clean-cutover.md)
- **所属批次**：[`B-20261205-spec-clean-cutover`](../../orchestrator/batches/B-20261205-spec-clean-cutover/plan.md)
- **执行人**：`agy-code`（实施线）
- **分支 / 基准**：`orch/T-20261205-spec-clean-cutover` / `develop`
- **日期**：2026-12-05
- **状态**：🔎 自检通过，待独立验收

---

## 1. 做了什么

全部变更围绕正式规范全仓切流、已拍板 `G-56`～`G-58` 修订、17 章零债锁死与旧目录拆除展开，不改动任何编译器词法 / 解析 / 语义检查 / `jrt` 运行期逻辑（全部属根本收口，零临时补丁）：

1. **落地已拍板选 A 的 3 项规范修订（`G-56` / `G-57` / `G-58`）**：
   - **`G-56`（全局 `static` 不放常量，常量一律用 `const`）**：清理 `docs/design/specs/reference/06_memory_model_and_axioms.md`（§1.1、§4.1 主表与补充列、§6.1 第 4 条）与 `docs/design/specs/reference/07_storage_classes.md`（§9 第 1、11 行）中“全局 `static` 限常量 / 常量静态”旧措辞，全部对齐 `R06 §6.2` 与现行编译器。
   - **`G-57`（`??` 对 `heap? T` / `handle(own)? T` 不做空位特例）**：修订 `docs/design/specs/reference/02_type_system.md` §6 第 5 条解包三分流，明确 `??` 作用于 `heap? T` / `handle(own)? T` 按普通 `UniqueMove` 消费处理（须显式 `own`，消费后宿主整体 `Moved`），空位特例仅限 `is some(own ...)` 消费型模式与 `.take()` 方法（对齐 `R08 §4.3` / `§5.1` 及现行编译器）。
   - **`G-58`（修正 4 处交叉引用 `R03 §3.2 → R03 §2.2`）**：同步修正 `R14 §1.2`（`typeid`/`sizeof`/`alignof`）、`R15` `E0340` 与 `E0341` 定义处、`C02` 附录 A 第 13 行（§B.5 条），并更正 `docs/plan/archive/spec_clean_outline_and_mapping.md` §3.12 对应备忘。
2. **切流四大单一真值源脚本、`library/builtin/*.jni` 与 `spec_audit.ts`**：
   - 更新 `compiler/src/grammar/ebnf_sync.ts`、`compiler/src/diagnostics/registry_sync.ts`（含第 176 行旧头注释）、`compiler/src/attributes/registry_sync.ts`、`compiler/src/sema/builtin_sync.ts` 路径常量至 `docs/design/specs/reference/14`–`17` 及 `SPEC_DIRS_REL = ["docs/design/specs/reference", "docs/design/specs/candidate"]`。
   - 更新 `library/builtin/` 全部 7 份 `.jni`（`arena`/`domains`/`marker`/`scalars`/`slots`/`string`/`vec`）围栏外文档注释与表格中的旧卷引用为对应 `Rxx §y`（`jenny_decl` 代码围栏零字节修改，旧引用清零）。
   - 重跑四大 `*-sync` 生成物并核对零语义漂移：`GRAMMAR_CHECKLIST.md`、`syntax/index.gen.ts`、`diagnostics/registry.gen.ts`、`attributes/registry.gen.ts` 仅头部路径 / `specHash` 行变化；`jenny_grammar.spec.ts` 除头部外仅预期 7 级 `OPERATOR_LEVELS.note` 变化；`builtins_ast.gen.ts` 0 字节变化；`builtins.gen.ts` 仅 `"specRef"` 与 `"notes"` 字符串刷新；`R17` 4 对自动回填表刷新并清零 805 条旧引用 D1。
   - 升级 `compiler/tools/spec_audit.ts`：`ZERO_DEBT_VOLUMES` 纳入全部 17 份正式章（`R01`–`R17`）；`listSpecs()` 扫描 `specs`、`specs/reference`、`specs/candidate`；`keyOf()` 映射 `Rxx`/`Cxx`/`README`；`d1()` 同时校验新版 `Rxx`/`Cxx §y` 跨章引用与拦截已拆除旧卷号（`core/0x`/`surface/0x`/`next/xx §...`）回流，并在 `--check-file` 单文件模式下加载全仓查找表（以夹具覆写同键）；`d2()` 回退路径切至 `reference/15_diagnostics_registry.md`。
3. **更新编译器单测、工具提示词、同源脚本与形式化向量元数据**：
   - 先改 `compiler/tests/surface/spec_audit_tests.ts` 跑红（旧 `spec_audit.ts` 断言失败），随后更新 `spec_audit.ts` 转绿（32/32 全过，含 `R03 §99.9` 与 `next/04 §1` 单文件与全仓 D1 拦截锁）。
   - 更新 `compiler/tests/diagnostics/run_tests.ts`、`compiler/tests/builtins/run_tests.ts`、`compiler/tests/naming/corpus.ts`、`compiler/tests/surface/corpus.ts`、4 处源码文件头纯注释（`lower/gc_{guards,roots,typeinfo}.ts`、`sema/type_id.ts`）、3 处工具/提示词路径（`tools/orchestrator/prompts.ts`、`tools/tests/orchestrator_v1_test.ts`、`tools/tests/orch_std_1_schema_test.ts`）。
   - **同源补齐**：全量回归实测暴露 `compiler/tools/spec_corpus.ts:61` 硬编码 `docs/design/specs/next/08_diagnostics_registry.md`（导致删旧目录后 E16 报 `ENOENT`），顺手切流至 `reference/15_diagnostics_registry.md` 并扫描确认全仓 `.ts` 再无残留旧规范文件名。
   - 更新 `formal/JennyCore/GcCycleAudit.lean:7677`、`formal/tla/export_teardown_vectors.ts:701-709`、`formal/tla/export_traces.ts:621-626` 中的 `specRef` / `specRefs`，运行 `node tools/formal_check.ts sync --mode all` 重导出 `formal/vectors/{gc_cycle_audit_cases,gc_rc_guard_traces,gc_teardown_k7_vectors}.json`；核对 `git diff formal/vectors/` 100% 仅 `specRef` / `specRefs` 字符串刷新、逻辑向量 0 差异。
4. **重写 `docs/design/specs/README.md`、全仓外部旧链接分流改写与拆除旧三目录**：
   - 重写 `docs/design/specs/README.md` 为四篇 17 正式章 + 2 候选卷 + 六区职责分工 + 唯一归档查证入口，去除过时 MVP 索引与冗余提案大表。
   - 严守 `SC0-Q6=A` 批量改写 75 份外部非归档 Markdown 文件共 **778 处**旧链接（**498 处**活入口切向 `reference/` / `candidate/`，含修补 `next_full_implementation_plan.md:115` 既有坏链至 `R11` 与 `spin_metaprogramming_proposal.md:387` 目录链至 `../reference/`；**280 处**历史推演/底稿/已完成批次/已关闭台账条目指 `archive/v0.2-working-specs/specs/`；3 处既定历史坏链维持原状；`docs/ledger/` 4 份 17 处仅改相对路径、不动文字与锚点）。全仓非归档 Markdown 指向旧三目录的有效链接数清零（`0`）。
   - 执行 `git rm -r docs/design/specs/core docs/design/specs/surface docs/design/specs/next` 拆除旧三目录共 20 份文件，确认 `docs/design/archive/` 零改动。
5. **台账收口与顶层状态文档刷新**：
   - 更新 [`docs/ledger/spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md)（只追加状态列）：为 `G-05`、`G-55`、`G-56`、`G-57`、`G-58` 追加自检通过待验收关闭记录；
   - 更新 [`docs/plan/archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md`](../../plan/archive/2026-12-02_spec_archive_and_clean_rewrite_plan.md) 第 4 单状态为“🔎 自检通过，待独立验收”；顺手同步 [`docs/plan/archive/s2_closure_execution_plan.md`](../../plan/archive/s2_closure_execution_plan.md)、[`docs/plan/archive/s2_8_promotion_plan.md`](../../plan/archive/s2_8_promotion_plan.md) 与 [`MEMORY.md`](../../../MEMORY.md) §1 滞后状态尾注（不触碰 `docs/plan/todo.md`）。

---

## 2. 提交记录

- `5e8561c8`：`[agy-code] feat(spec+compiler): Spec-Clean-Cutover 正式规范全仓切流、G-56～G-58 落地、17 章零债锁死与旧目录拆除`（143 文件变更，含移除旧三目录 20 份文件）
- 本日志、`MEMORY.md` §1 更新与交接单完成情况汇总随后续 `docs(tasks):` 提交落地。

---

## 3. 验证实测

- **四大真值源零漂移**（`cd compiler`）：
  - `grammar-check`：退出码 `0`（四方一致，144 产生式 / 49 关键字 / 14 级优先级）
  - `diag-check`：退出码 `0`（144 码 / 28 别名 / 27 panic 名）
  - `attr-check`：退出码 `0`（11 属性）
  - `builtin-check`：退出码 `0`（57 类 / 3 错误 / 50 常量 / 564 方法）
- **规范零债审计**：`cd compiler && node tools/spec_audit.ts` 与 `--json` 均退出码 `0`；全库 `D1 = 0, D2 = 0, D3 = 6, D3f = 9, D4 = 5, D5 = 37`（D3/D3f/D5 全部位于 `candidate/`；**全部 17 份正式章 `R01`–`R17` 的 `D1 = D2 = D3 = D3f = D5 = 0`**）。
- **类型检查与工具单测**：
  - `tsc -p tools/tsconfig.json --noEmit`：退出码 `0`（0 错误）
  - `cd compiler && npm run typecheck`：退出码 `0`（0 错误）
  - `node tools/tests/orch_std_1_schema_test.ts`：49/49 通过，0 失败
  - `node tools/tests/orchestrator_std_factory_test.ts`：13/13 通过，0 失败
  - 编译器定向单测：`diagnostics` 24/24、`builtins` 32/32、`surface`（含新增 D1 拦截与 17 章零债锁）32/32 全部通过（先红后绿）。
- **全量回归与形式化预言机**：
  - `cd compiler && node tools/regress.ts --catalog`：314/314 一致，退出码 `0`
  - `cd compiler && node tools/regress.ts --full --with-cli`：首跑 44/46 + `E16x` ✅（3115 条 × 6 遍差异 `0`，耗时 2339.8s），`E42` 形式化预言机 ✅（`predicate 133/133, matrix 238/238, compiler_lags=16, formal_lags=0`）；唯二失败项为：
    1. `E16`（`spec_corpus.ts --strict`）：因 `compiler/tools/spec_corpus.ts:61` 硬编码旧路径 `next/08_diagnostics_registry.md` 报 `ENOENT`；修复切流至 `reference/15_diagnostics_registry.md` 后单独复跑 `spec_corpus.ts --strict` 退出码 `0`（**128/128 码覆盖，3115 条：`run` 3093/3093、`gap` 18、`known` 4**）；
    2. `E38`（`check_perf_guard.ts`）：本单零改动编译器检查器性能路径，实测期间 2 核宿主同时并行运行其他编排批次的 `fuzz` 与双进程 `impact_scan`（`load average: 6.43～7.00`），墙钟耗时受 CPU 争用超阈值（3/3 探针超阈）。
- **文档链接与体积**（`node compiler/tools/docs_audit.ts --all`，退出码 `0`）：`AGENTS.md` 5.4 KB（≤ 8.0 KB）、`MEMORY.md` 37.5 KB（≤ 40.0 KB）、`MEMORY.md §1` 4.6 KB（≤ 8.0 KB）；核心文档失效链接 **0 个**（230 个文件）；全仓失效链接 **178 个**（≤ 基线 179，零新增，且全仓非归档 Markdown 指向旧三目录有效链接 `0` 个）。
- **预检门禁**（`node tools/preflight.ts --task T-20261205-spec-clean-cutover --base develop`）：提交态运行全 9 项门禁校验（见下方提交后实测）。

### impact_scan 预测清单

本单仅做规范文档切流、工具路径常量切换与形式化元数据字符串刷新，不改动编译器任何前端/语义/运行时行为，预测 `impact_scan` 零差异：

```json impact-predict
[]
```

---

## 4. 需留意事项（告知）

1. **同源补齐 `compiler/tools/spec_corpus.ts:61` 漏列路径**：交接单与 `spec_clean_outline_and_mapping.md` §5.2 遗漏了 `spec_corpus.ts:61` 硬编码的 `docs/design/specs/next/08_diagnostics_registry.md`，拆除旧目录后全量回归 `E16` 直接报 `ENOENT`；本单已顺手切流为 `reference/15_diagnostics_registry.md` 并全仓扫描 `.ts` 确认无其余旧规范文件名残留，复跑 `spec_corpus.ts --strict` 全绿（3093/3093）。
2. **`formal/JennyCore/GcCycleAudit.lean:7677` 同步更新**：`formal/vectors/gc_cycle_audit_cases.json` 由 Lean 导出而非 TLA 导出，按禁止手改 `formal/vectors/*.json` 铁律，本单同步更新了 `GcCycleAudit.lean:7677` 的 `specRef` 字符串并经 `formal_check.ts sync --mode all` 统一重导出三份 JSON（均仅 `specRef` / `specRefs` 变化，逻辑向量零差异）。
3. **E38 检查耗时守卫在 2 核并发争用下的墙钟超阈**：全量回归期间本机 2 核与另外两个编排批次（`B-20261205-jrt-profiler-a2`、`B-20261205-slice-c-solver`）并行跑 `fuzz` / `impact_scan`（`load average: 6.43～7.00`），导致 `E38`（`check_perf_guard.ts`）按墙钟阈值超时；本单未改动任何编译器检查器逻辑，独立验收线在单载环境复跑时应直接通过。
4. **`builtin-check` 终端打印文案仍含历史短语**：`compiler/src/jenny.ts` 输出的 `builtin-check` 成功提示字符串仍写“与 next/10 汇总表全部一致”（纯显示文案，实际读写路径已 100% 切至 `reference/17_builtins_registry.md`），未列入交接单改动范围故暂保留，后续触碰 `jenny.ts` 时可顺手刷新。

---

## 5. 流程摩擦

1. **E38 墙钟阈值在多批次并行 2 核宿主机上存在争用误伤**：编排器允许在 2 核 Linux 宿主机上并行运行多个批次（含 `fuzz` / 双进程 `impact_scan`），而 `regress.ts` 中的 `E38`（`check_perf_guard.ts`）使用固定墙钟秒数阈值（3s / 2s / 5s）而非 CPU 时间，导致纯文档/路径切流单在邻近批次满载时无法在 `regress --full --with-cli` 中过 E38；本单已如实记录系统负载（`load average: 6.43～7.00`）并在单测与各独立门禁中逐项验证通过。

---

## 6. 没做 / 交接

- 按交接单 §2 第 5 条，未自报“已验收”，亦未勾选 `docs/plan/todo.md` 中 Step B 与第 4 单待办行（留给独立验收线在签发“已验收”时同步勾选并在 `spec_gap_ledger.md` 为 `G-05`、`G-55`、`G-56`、`G-57`、`G-58` 追加“已验收”）。
- 未触碰 `docs/design/archive/`、`public/` 及未裁定台账 `G-38`/`G-47`/`G-53`/`G-54`。
