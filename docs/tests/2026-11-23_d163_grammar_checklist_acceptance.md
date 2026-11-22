# 独立验收报告：`D163`（`T-20261117-grammar-checklist-evidence`——`GRAMMAR_CHECKLIST.md` 改为按证据生成）

- **验收对象**：`T-20261117-grammar-checklist-evidence`（台账 **`D163`**，实施者 `claude-acceptance`，原始实现提交 `949a1cc3`，起点 `8f9d96f3`；已合入当前 `develop` 基线 **`b4a23a35`**）
- **独立验收方**：`antigravity`（2026-11-23，满足异构独立验收与实施/验收分离要求）
- **任务日志**：[`docs/log/tasks/T-20261117-grammar-checklist-evidence.md`](../log/tasks/T-20261117-grammar-checklist-evidence.md)
- **结论**：**已验收（根本解决）**

---

## 1. 导出副本门禁与事实核查

在干净导出副本（`git archive HEAD`，`b4a23a35`，无 `.git`）上执行核查：

| 核查项 | 命令 | 实测结果 | 说明 |
| :--- | :--- | :---: | :--- |
| **E1 文法真值源** | `node src/jenny.ts grammar-check` | ✅ 通过 | 142 产生式四方一致、注册表 `covers` 校验通过、证据列零漂移、`coverage_table` 识别谓词自检零问题 |
| **E5 文法自检** | `node tests/grammar/run_tests.ts` | ✅ `17 / 17` | 含 `D163` 新增 5 项证据列测试全部通过 |
| **E19 类型检查** | `tsc -p .`（含于 `regress`） | ✅ `0` 错误 | `production_probes.ts`、`checklist_evidence.ts`、`ebnf_sync.ts` 严格模式零错 |
| **回测清单覆盖** | `node tools/regress.ts --catalog` | ✅ `309 = 309` | 覆盖一致 |
| **全量回归 + 交叉校验** | `node tools/regress.ts --full` | `37 / 40` + `E16x ✅` | Windows 主机实测：与本单及核心编译器相关的 `E1`、`E5`、`E8`、`E15`、`E16`（`1776/1776`）、`E16x`（`1831 × 5` 遍差异 `0`）、`E19`、`E23`、`E24`（`0/0`）、`E26`、`E34`（`capability=0`）等 37 项全绿；`E31` / `E33` / `E37` 3 项为宿主机 Windows 路径分隔符 / `file://` URL 兼容性问题（非 `D163` 引入，见 §5 说明；Linux 侧 Wave 0 出口 `baf7b1d0` 已实测 `40 / 40` 全绿） |
| **补丁普查（`patch_census`）** | `python docs/tests/patch_census.py <949a1cc3>/compiler <8f9d96f3>/compiler` | ✅ 净变化 `0` | `S / F / T / R / W / K / G` 7 列在基线与 `949a1cc3` 上完全一致（`51 / 21 / 6 / 261 / 101 / 36 / 9`，净变全为 `0`），确认未改动检查器与 `jrt` |

---

## 2. 源码审查与修法性质独立判定

逐行审阅 [`production_probes.ts`](../../compiler/src/grammar/production_probes.ts)、[`checklist_evidence.ts`](../../compiler/src/grammar/checklist_evidence.ts)、[`ebnf_sync.ts`](../../compiler/src/grammar/ebnf_sync.ts) 与 [`tests/grammar/run_tests.ts`](../../compiler/tests/grammar/run_tests.ts)，并对照 `next/00` 附录 A 与 `surface_ast.ts` 核对：

1. **规则唯一定义处**：全部 142 条产生式的 AST 识别谓词集中定义于 `production_probes.ts`（`PRODUCTION_PROBES`，分 `nodes` / `union` / `lexical` 三类），并由 `checklist_evidence.ts` 的 `probeSelfTest` 在 `coverage_table.ts` 正例上强制自检；新增产生式未登记或谓词写错时 `grammar-check` 直接报错。
2. **多节点产生式核对**：
   - `Visibility`（`production_probes.ts:50`）覆盖 `surface_ast.ts` 中含 `vis` / `isPub` 的全部 10 种节点（9 种 `VIS_DECLS` + `ImportDecl.isPub`）；
   - `Label`（`production_probes.ts:116-119`）覆盖 `surface_ast.ts` 中含 `label` 的全部 5 种节点（`ForStmt` / `WhileStmt` / `BreakStmt` / `ContinueStmt` / `DivergeExpr`）；
   - `ErrorSpec`（`production_probes.ts:74`）覆盖 `ReturnSpec.error !== null` 与 `TypeResult`。
3. **证据列三源口径**：门禁列直接读取 `syntax/*/index.gen.ts` 聚合的 `gate` 规则（与 `feature_gate` 同源）；检查器列读取 `spec_corpus` 中 `mode: run`、非 `vnext: true`、期望不含 `E\d{4}` 的 `P` 号正例（与 `spec_corpus.ts` 同口径）；`jrt` 列要求上述正例无 `// exec:` 豁免。
4. **修法性质独立判定**：**根本解决**（零手填/写死状态列，零临时措施 `TEMP(...)`，零模块级可变状态）。

---

## 3. 独立边界盲测（`H01`～`H06b`，隔离导出副本实测）

| 编号 | 测试场景 | 实测结果 | 判定 |
| :-: | :--- | :--- | :-: |
| **H01** | 在 `spec_corpus/E0301/` 新增含 `MaskClause`（当前 `⬜/⬜`）的 `mode: run` 正例 | `grammar-check` 立即报漂移并点名 `MaskClause`；跑 `grammar-sync` 后 `MaskClause` 更新为 `✅ \| ✅`，复跑 `grammar-check` 零漂移 | ✅ 符合 |
| **H02** | 同一 `MaskClause` 正例追加 `// exec: skip test` | `grammar-check` 漂移精确显示 `MaskClause` 变为 `✅ \| ⬜`（`jrt` 列被精准隔离） | ✅ 符合 |
| **H03** | 同一 `MaskClause` 正例追加 `// vnext: true` | `grammar-check` 退出码 `0`（零漂移，`vnext: true` 用例不计入现行证据） | ✅ 符合 |
| **H04** | 改 `mode: gap` 及改 `case: E0301-N999` + `expect: E0301` | 两种场景均退出码 `0`（零漂移，`gap` 与反例均不混入） | ✅ 符合 |
| **H05** | 14 条跨节点识别精准性与假阳性断言（`Visibility` 3 正 1 反、`Label` 2 正 1 反、`ErrorSpec` 3 正 1 反、`TypeList` 变体载荷正例 vs 裸元组反例、`BitOrExpr` vs `BitAndExpr`、`ConstGenericParam` vs `TypeParam`） | 14 / 14 精准命中、零假阳性 | ✅ 符合 |
| **H06 / H06b** | 故意破坏 `compiler/src/syntax/index.gen.ts` 后执行恢复 | 直接调用 `ebnf_sync.syncArtifacts` 成功先重写 `index.gen.ts` 再恢复清单并通过 `grammar-check`（`WRITTEN=["compiler/src/syntax/index.gen.ts"]`）；注：走 `node src/jenny.ts grammar-sync` 时因 `jenny.ts` 顶层静态导入链早于 `syncArtifacts` 加载 `index.gen.ts` 会在启动时报语法错（既有 CLI 入口耦合，非 `D163` 引入） | ✅ 符合（附观察） |

---

## 4. 撤回变异验证（`M1`～`M4`，隔离导出副本逐刀实测）

每刀单独修改后运行 `grammar-check` 与 `tests/grammar/run_tests.ts`（`E5`），测完立即还原并销毁临时副本：

| 刀 | 变异内容 | `grammar-check` | `E5` | 变红证据 |
| :-: | :--- | :-: | :-: | :--- |
| **M1** | `production_probes.ts` 将 `ErrorSpec` 谓词改为永假（`n.error === "NEVER"`） | ❌ 退出 `1` | ❌ 退出 `1` | `证据列自检：产生式 ErrorSpec 的识别谓词在它自己的 coverage_table 正例里没有命中` + `GRAMMAR_CHECKLIST.md` 漂移 |
| **M2** | `checklist_evidence.ts:168` 去掉 `if (!meta.has("exec"))` | ❌ 退出 `1` | ❌ 退出 `1` | `GRAMMAR_CHECKLIST.md` 漂移（`InvariantClause` 等 `jrt` 列从 `⬜` 误升 `✅`） |
| **M3** | `checklist_evidence.ts:157` 去掉 `\|\| meta.get("vnext") === "true"` | ❌ 退出 `1` | ❌ 退出 `1` | `GRAMMAR_CHECKLIST.md` 漂移（`StaticDecl` 等从 `⬜` 误升 `✅`） |
| **M4** | `ebnf_sync.ts:739` 将 `gateMark` 写死为 `"—"` | ❌ 退出 `1` | ❌ 退出 `1` | `GRAMMAR_CHECKLIST.md` 漂移（`Attribute` 等门禁列从 `◐`/`🚫` 退化为 `—`） |

---

## 5. 非阻塞观察提示（不阻断本次验收）

1. **`P-31` / `P-32` 后续新增文法位的识别谓词补全（低优先）**：在 `D163` 之后的 `P-31`/`P-32` 中，`TraitBounds` 新增了 `TypeAliasDecl` 与 `TraitDecl.supertraits` 出现位、`ParamMode` 在 `ClosureParam` 也有出现；当前两者均已有主位置正例稳定命中 `✅/✅`，后续维护 `production_probes.ts` 时可顺手补全。
2. **Windows 主机 `regress` 路径兼容提示**：本次在 Windows 副本跑 `regress --full` 时观察到 3 处既有 Windows 路径问题（与 `D163` 无关）：`E31`（`typed_core_tests.ts:366` 按 `/` 查找 `E0105/E0105-N13` 而 `corpus.ts` 在 Windows 返回反斜杠）、`E33`（`probe_conform.ts` 动态导入未转 `file://` URL）、`E37`（`state_guard.ts` 路径前缀在 Windows 反斜杠下扫描 `0` 项）。
3. **CLI 入口动态恢复提示**：见 `H06` 说明，`ebnf_sync.syncArtifacts` 本身已解除对 `index.gen.ts` 的静态依赖；若未来希望 `jenny.ts grammar-sync` 也能在 `index.gen.ts` 损坏时直接自愈，可将 `jenny.ts` 中 `check`/`run` 依赖改为按子命令动态导入。

---

## 6. 验收结论

- **结论：** **已验收**（根本解决）。
- 已按验收 SOP 在 [`docs/ledger/compiler.md`](../ledger/compiler.md) 的 `D163` 状态列末尾追加已验收结论；全部临时导出副本均已清理。
