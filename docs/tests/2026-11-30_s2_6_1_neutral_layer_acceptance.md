# 验收报告：T-20261201-s2-6-1-neutral-layer（`S2.6-1` 中立层下沉与 `E43` 导入方向守卫）

- **验收方：** `claude-acceptance`（独立验收，2026-12-01）
- **验收对象：** `91f1925c`（实现提交 `45b2e790`，相对 merge-base `d42b3753` 改动 56 个文件）
- **交接单：** [`T-20261201-s2-6-1-neutral-layer.md`](../handoff/T-20261201-s2-6-1-neutral-layer.md)；任务日志：[`T-20261201-s2-6-1-neutral-layer.md`](../log/tasks/T-20261201-s2-6-1-neutral-layer.md)
- **留出探针：** [`2026-11-30_s2_6_1_neutral_layer_acceptance_probes/e43_bypass_probes.sh`](../design/archive/v0.2-acceptance-probes/2026-11-30_s2_6_1_neutral_layer_acceptance_probes/e43_bypass_probes.sh)
- **结论：** **退回返工**（中立层下沉本身合格；新守卫 `E43` 的 `backend/js/**` 规则有 3 种目录穿越 / 绝对路径写法会漏报，属交接单 §2.2 第 1 条明文要求未达成的局部漏路径）

---

## 1. 门禁事实（主控在导出副本上代跑，直接采用，未重跑）

| 项 | 结果 |
| :--- | :--- |
| `regress --full --with-cli` | 通过 43/43（42 项复用 PREFLIGHT `3fe57863` 实测，`E16x` 本次实跑 2795 条 × 6 遍差异 0）；`E37` 15 项一致、`E40` 58 文件 0 绕过（豁免 8 项命中 13 行）、`E42` predicate 120/120 + matrix 198/198、`E43` 18 文件 0 违规（白名单 2 项命中 2 处，自检 25/25） |
| `regress --catalog` | 一致 |
| `patch_census` 合计 | `S 57 / F 23 / T 7 / R 277（-3）/ W 112（-2）/ K 39 / G 9` |
| `impact_scan` | 可比文件 6777 个，预测外变化 0 处 |
| 新种子 `fuzz` | 种子 `741851000`，退出码 0，健全性缺陷 0 / 0，R5b 不可达语句变多 0 |
| `formal_check` | 未触及 `formal/`，复用 PREFLIGHT 判定 |

实施方日志所报 `E37`/`E40`/`E42`/`E43` 数字、`--catalog`、`patch_census` 增量与上表逐项一致；`E37` 日志写“自检 22/22”，与我在临时副本跑 `state_guard.ts` 的输出“self-test：22 项全部通过”一致。

## 2. 纯重构核对（交接单“验收线核查要点”第 1 条）

| 核对项 | 方法 | 结果 |
| :--- | :--- | :--- |
| 三个 `git mv` 文件只有路径与 import 变化 | `git diff -M d42b3753 HEAD` | `sema/type_names.ts`（98%）、`sema/bound_alias.ts`（99%）、`sema/predicates.ts`（99%）：只改文件头注释里的模块名与 `../sema/` → `./` 的 import 路径 ✅ |
| `core/gc_type.ts` 四符号逐字一致 | 对比基线 `verify/gc/gc_typing.ts` | `GcRefType`、`isGcRef`、`isGcWeak`、`isStrongGc` 逐字一致；只导 `import type { TypeExpr } from "./ast.ts"` ✅ |
| `sema/type_subst.ts` 七符号逐字一致 | 按顶层声明块逐块比对基线 `type_utils.ts` | `expandAliasWithMap`（59 行）、`isAbstractAssocProj`、`isConcreteAssocProj`、`ProjTraitLookup`、`substTypeParamsStatic`（70 行）、`intLitValue` 全部 IDENT；`replaceProjHead` 只差 `function` → `export function`；随迁的两条 `/** */` 文档注释原样保留 ✅ |
| 其余文件只改 import | 过滤 `git diff -U0` 中全部非 import 行 | 仅剩 2 处文件头注释与 `state_reset.ts` 登记行的 `file:` 字段 ✅ |
| 不留旧路径、无转发层 | `ls` 旧路径；`git grep` 旧路径于 `compiler/ tools/ docs/rules/ docs/design/specs/` | 旧文件不存在；`verify/gc/index.ts` 已删 4 项 re-export；`compiler/`、`tools/`、`docs/rules/` 0 命中（`decl_split*.ts` 按交接单不改）✅；`docs/design/specs/proposal/` 里仍有历史提案正文引用旧路径（见“需留意事项”第 3 条） |
| `gen.ts` / `run.ts` 只改 import | diff | `gen.ts` 4 行、`run.ts` 1 行 import 路径 ✅ |

## 3. 撤回变异（临时副本 `/tmp/acc_s261_*`，测完已删）

| 编号 | 变异内容 | 结果 |
| :-: | :--- | :--- |
| V-E37a | `sema/type_names.ts` 追加未登记顶层 `let accProbeCounter` | `E37` 红：`未登记的模块级状态：sema/type_names.ts#accProbeCounter`，退出码 1 ✅ |
| V-E37b | `state_reset.ts` 登记行 `file:` 改回旧路径 `verify/type_names.ts` | `state_guard.ts` 读不到旧文件 ENOENT 崩溃，退出码 1 ✅ |
| V-E40a | `sema/type_subst.ts` 追加直读 `tp.bounds` 的函数 | `E40` 红：`src/sema/type_subst.ts:182（accBypass）[成员访问]`，退出码 1 ✅ |
| V-E40b | `sema/predicates.ts` 追加直读 `boundTargets` 的函数 | `E40` 红：`src/sema/predicates.ts:910（accBypass2）`，退出码 1 ✅ |
| V-E42 | `sema/predicates.ts` 的 `trivialCopyType` 把 `shared` 也判为 YES | `E42` 红：`predicate 98/120`，退出码 1；还原后 120/120 ✅ |
| M7a | `src/backend/lower/t.ts` 导入 `../../verify/ownership_checker.ts` | `E43` 红（规则：backend/lower/ 禁止导入 verify/）✅ |
| M7b | `runtime/gc_rt.ts` 加 `import type … from "../src/core/ast.ts"` | `E43` 红 ✅ |
| M7c | `runtime/arena_rt.ts:30` 改成值导入 | `E43` 红 ✅ |
| M7d | `src/core/gc_type.ts` 加 `import { nomName } from "../sema/type_names.ts"` | `E43` 红 ✅ |

三项既有守卫（`E37`/`E40`/`E42`）已指向新路径，且仍能抓到各自负责的违规；实施方报的 M7 四刀输出可复现。

## 4. 留出探针（纯工具任务，五维映射为导入写法的绕过形态）

脚本：[`e43_bypass_probes.sh`](../design/archive/v0.2-acceptance-probes/2026-11-30_s2_6_1_neutral_layer_acceptance_probes/e43_bypass_probes.sh)（整仓临时副本上逐格改动、立即还原）。期望每格都让 `E43` 退出码 1。

| 编号 | 写法 | 期望 | 实测 |
| :-: | :--- | :-: | :--- |
| H00 | 未变异树 | 绿 | 18 文件 0 违规 ✅ |
| H01 | `backend/lower/sub/x.ts` 动态 `import("../../core/../../verify/decl_check.ts")` | 红 | 红 ✅ |
| H02 | `runtime/jrt.ts` 追加 `export * from "../src/verify/skip_audit.ts"` | 红 | 红 ✅ |
| H03 | `backend/js/gen.ts` 模板字面量动态 `` import(`../../verify/gc/gc_typing.ts`) `` | 红 | 红 ✅ |
| **H04** | `backend/js/gen.ts` 加 `import … from "../../../../compiler/src/verify/ownership_checker.ts"`（越出 compiler 根再折回，同一个文件） | 红 | **绿，漏报** ❌ |
| **H05** | `backend/js/gen.ts` 用绝对路径 `<compiler>/src/verify/ownership_checker.ts` | 红 | **绿，漏报** ❌ |
| **H06** | `backend/js/gen.ts` 用 `file://<compiler>/src/verify/ownership_checker.ts` | 红 | **绿，漏报** ❌ |
| H07 | `runtime/arena_rt.ts` 把 `import type {X}` 改成 `import { type X }` | 红 | 红 ✅ |
| H08 | `src/core/gc_type.ts` 加类型级 `import("../sema/predicates.ts").PredIndex` | 红 | 红 ✅ |
| H09（告知） | `backend/js/gen.ts` 用 `createRequire(import.meta.url)("../../verify/…")` | — | 绿；不在设计卡 §3.4 列出的扫描形态内，只告知 |

**H04 不是纸面问题**：把该行加进 `gen.ts` 后，`tsc -p .` 0 错误，`node` 能正常加载 `gen.ts` 且导入的 `checkOwnership` 是函数。

**根因**：`normalizeTarget`（`compiler/tools/lower_import_guard.ts:161-171`）只在“compiler 相对路径”上做 `posix.normalize`，没有把结果锚定回 compiler 根：
- 越出根的相对路径规范化成 `../compiler/src/verify/…`；
- 绝对路径原样保留为 `/…/compiler/src/verify/…`；
- `file:` URL 当成裸包名原样返回。

规则 1～5 是白名单式判定，这些形态会落到“不在允许范围”而失败关闭（文案不准，但不会漏报）。规则 6（`backend/js/**`）是黑名单式，只判断 `target.startsWith("src/verify/")`（`:265`），所以上面三种写法直接放行。

交接单 §2.2 第 1 条明确要求“按规范化后的**仓库相对路径**判定，`../verify`、`../../verify` 这类目录穿越也要抓到”。本单验收要点也要求“独立再做至少 3 刀变异，包括一刀目录穿越……确认都变红”。H04 未达成这一条。自检 25 项里的“绕过 1”只覆盖根内穿越，没有覆盖越出根再折回。

## 5. 修法性质独立判定

| 项 | 判定 | 依据 |
| :--- | :--- | :--- |
| 中立层下沉（`core/gc_type.ts`、`sema/{type_names,bound_alias,predicates,type_subst}.ts`） | **根本**（结构清理） | 单一定义处、零转发层；逐字迁移；`impact_scan` 0、`fuzz` 0 缺陷 |
| `E37`/`E42` 路径同步 | **根本** | 登记与预言机导入只有一处，变异实测仍能抓到违规 |
| `E40` 扫描纳入 `src/sema/` 并新增 5 条豁免 | **根本，附覆盖面提醒** | 扩大扫描范围属加严。5 条豁免是“文件 + 函数名”，其中 `remapHost`、`lookupDocRow` 两条借用了 `enclosingFnName` 的就近匹配：从局部箭头函数所在行一直到下一个函数头的整段都被豁免（`builtin_index.ts:188` 起到 `buildBaseBuiltinIndex` 结束；`builtin_sync.ts:1329` 起到 `parseBuiltinJniFiles` 后续约 240 行）。这些文件都是内建蓝图解析代码，不构成本单缺陷，见“需留意事项”第 1 条 |
| `E43` `lower_import_guard.ts` | **根本（常驻守卫），但有局部漏路径** | 设计卡 §3.4 六类矩阵齐全；白名单精确到“文件 → 目标”，自检里有 `run.ts` 不能借用 `gen.ts` 白名单的反例；`import { type X }` 按值导入处理，判定正确。漏洞：规则 6 的路径锚定（§4 H04–H06） |
| `patch_census` | 合计无净增；`R -3 / W -2` 是标记随代码迁进 `sema/type_subst.ts`，而该文件不在 `patch_census.py` 的 `FILES` 列表里，属统计口径变化，不是真实减少（见“需留意事项”第 2 条） | — |

台账：交接单未点名台账条目和提案，本单没有台账或提案状态需要收尾；本单也未改动 `docs/ledger/`。

## 6. 结论与返工清单

**结论：退回返工。** 本单健全性缺陷 0。问题限于新守卫的路径锚定，根因清晰，修改范围只在 `compiler/tools/lower_import_guard.ts` 一个文件。

必改清单：
1. **`normalizeTarget` 锚定 compiler 根**：先把说明符解析成绝对路径。相对说明符按导入方文件的绝对位置解析；绝对路径直接用；`file:` URL 先 `fileURLToPath`。然后对 compiler 根取 `relative` 并转成 POSIX 路径。要求 `../../../../compiler/src/verify/x.ts`、`<compiler>/src/verify/x.ts`、`file://<compiler>/src/verify/x.ts` 都规范化成 `src/verify/x.ts`。内存自检需要传入假根目录，可以给 `checkSources` / `checkSingleImport` 加根目录参数，或在自检里固定一个假根。
2. **失败关闭兜底**：规范化后仍落在 compiler 根之外的相对路径或绝对路径（`node:*` 与裸包名除外），在六类受管文件里一律报违规。实测现有受管文件中没有越出 compiler 根的导入：`gen.ts`、`run.ts` 的 `../../../runtime/jrt.ts` 都落在根内。
3. **自检补格**：补上 H04、H05、H06 三种写法各一个违规正例；规则 6 至少要覆盖。
4. **重跑并记录**：`node tools/lower_import_guard.ts --self-test`、`node tools/regress.ts --only E43`、`npm --prefix tools run typecheck`、`npx tsc -p .`（compiler）、`preflight`；跑本报告探针脚本，H04–H06 应全部变红；在任务日志补记修法性质（根本）。

## 需留意事项（告知）

1. **`E40` 两条豁免的实际覆盖面大于名义函数**：`remapHost`、`lookupDocRow` 是局部箭头函数名。由于 `bound_entry_guard.ts` 的 `enclosingFnName` 取最近的函数头，这两条豁免实际覆盖外层函数从该箭头起的后续整段。目前只覆盖内建蓝图解析与生成代码，不阻塞本单。今后若要收紧，可以把 `enclosingFnName` 改为按 TS AST 取真正的外层函数，属 `E40` 工具改进。
2. **`patch_census.py` 未覆盖 `sema/type_subst.ts`**：`expandAliasWithMap` / `substTypeParamsStatic` 里原有的 3 处 `R`、2 处 `W` 标记随代码迁出后不再计数。合计 `-3/-2` 是统计口径变化，不是补丁减少。建议后续把 `sema/type_subst.ts`（以及下沉的 `sema/predicates.ts` 等）补进 `FILES`，由验收线维护。
3. **规范提案正文仍引用旧路径 `verify/predicates.ts` / `verify/bound_alias.ts`**：涉及 `proposal/README.md` 的 P-32 行，以及 `trait_bound_alias_proposal.md`、`owned_and_boxable_marker_traits_proposal.md` 等。它们属历史提案正文，不在交接单要求同步的范围（`compiler/`、`tools/`、`compiler_architecture_guide.md`）内，本单没改是对的；后续若有现行文档引用这些路径，需要按新路径读。
4. **`E43` 不覆盖 `createRequire`、`require()` 之类的非 `import` 加载**（H09）：设计卡 §3.4 只要求扫描 `import` / `export … from` / 动态 `import()`，属已知覆盖面边界，只告知。
5. **编排器侧“42 项”字样**（`tools/orchestrator/{gates,state_machine,types}.ts`、`tools/tests/orchestrator_v1_test.ts`、`agent_orchestrator_design.md`）按交接单留给后续编排器单统一改，实施方已在日志列出。

## 流程摩擦

无。
