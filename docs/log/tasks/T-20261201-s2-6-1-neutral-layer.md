# 任务日志：T-20261201-s2-6-1-neutral-layer（`S2.6-1` 中立层下沉与 `E43` 导入方向守卫）

- **任务 ID：** `T-20261201-s2-6-1-neutral-layer`
- **批次：** `B-20261201-s2-6-1-neutral-layer`
- **交接单：** [`docs/handoff/T-20261201-s2-6-1-neutral-layer.md`](../../handoff/T-20261201-s2-6-1-neutral-layer.md)
- **结构设计卡：** [`docs/plan/archive/s2_6_lower_layer_design.md`](../../plan/archive/s2_6_lower_layer_design.md) v3（§1.4、§3.4、§6 `FC-1`、§7.1 `S2.6-1`、§7.3 `M7`、§7.4）
- **工作分支：** `orch/T-20261201-s2-6-1-neutral-layer`（起点 `d34ba2d4`，对照基准 `develop` = `origin/develop` = `d42b3753`）
- **执行方：** `agy-code`
- **状态：** 🔎 自检通过，待独立验收

---

## 1. G0 基线与计划

- **基准环境**：Node `v26.12.1`，`develop` = `origin/develop` = `d42b3753`，工作区干净。
- **G0 局部基线**：
  - `E19`：`tsc 0 错误`
  - `E37`：`扫描 15 项模块级状态，登记 15 项（复位 12、豁免 3），一致`
  - `E40`：`扫描 52 个文件，0 处未登记绕过（豁免 3 项，命中 6 行）`
  - `E42`：`predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)`
  - `npm --prefix tools run typecheck`：0 错误
  - `patch_census.py` 基线合计：`S=57, F=23, T=7, R=280, W=114, K=39, G=9`
- **影响面预测（纯重构，零行为变化）**：

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": []
}
```

- **台账说明**：交接单未点名任何台账编号，无需更新台账。

---

## 2. G2 先红与实施记录

### 2.1 G2 先红（先落地 `E43`，在未重构树上跑红）

新增只读守卫 `compiler/tools/lower_import_guard.ts`（基于 TypeScript AST 提取静态 `import` / `import type` / `export … from`、动态 `import()` 与类型级 `import().T`，内置 25 项内存自测 `--self-test`）。在未下沉基线上运行：

- `--self-test`：`lower_import_guard：规则自检全部通过（25/25）。`
- 实仓扫描（退出码 `1`，精准命中 5 处待清除的反向依赖）：
  - `src/backend/js/gen.ts:19 -> ../../verify/type_names.ts（规则：backend/js/ 禁止未白名单登记的 verify/ 导入）`
  - `src/backend/js/gen.ts:48 -> ../../verify/bound_alias.ts（规则：backend/js/ 禁止未白名单登记的 verify/ 导入）`
  - `src/backend/js/gen.ts:67 -> ../../verify/gc/gc_typing.ts（规则：backend/js/ 禁止导入检查器规则模块 verify/{safe_attr,arena,ownership_checker,borrow_cfg,gc}）`
  - `src/backend/js/gen.ts:81 -> ../../verify/decl_check/type_utils.ts（规则：backend/js/ 禁止未白名单登记的 verify/ 导入）`
  - `src/backend/js/run.ts:31 -> ../../verify/type_names.ts（规则：backend/js/ 禁止未白名单登记的 verify/ 导入）`

### 2.2 中立层下沉（纯重构，零行为变化）

1. **新增 `compiler/src/core/gc_type.ts`**（21 行）：仅 `import type { TypeExpr } from "./ast.ts"`，从 `verify/gc/gc_typing.ts` 逐字迁出 `GcRefType`、`isGcRef`、`isGcWeak`、`isStrongGc`；同步从 `verify/gc/index.ts` 移除这 4 个符号的 re-export（不留转发层），并将消费它们的 6 个 `decl_check/` 文件直接改导 `../../core/gc_type.ts`。
2. **`git mv` 迁移三文件**（保留 Git 历史，相似度 98%～99%）：
   - `compiler/src/verify/type_names.ts` → `compiler/src/sema/type_names.ts`，同步 `compiler/src/state_reset.ts`（`E37`）；
   - `compiler/src/verify/bound_alias.ts` → `compiler/src/sema/bound_alias.ts`，同步 `compiler/tools/bound_entry_guard.ts`（`E40`，唯一入口改为 `src/sema/bound_alias.ts` 并将 `src/sema` 加入扫描目录，为 `src/sema/builtin_index.ts` 与 `src/sema/builtin_sync.ts` 中 5 个内建蓝图解析/校验既有函数登记精确到“文件 + 函数名”的豁免）；
   - `compiler/src/verify/predicates.ts` → `compiler/src/sema/predicates.ts`，同步 `compiler/tools/formal_diff.ts`（`E42`）。
3. **新增 `compiler/src/sema/type_subst.ts`**（180 行）：从 `verify/decl_check/type_utils.ts` 逐字迁出 7 个符号（`expandAliasWithMap`、`isAbstractAssocProj`、`isConcreteAssocProj`、`ProjTraitLookup`、`replaceProjHead` [仅增加 `export`]、`substTypeParamsStatic`、`intLitValue`），仅依赖 `../core/ast.ts`（纯类型）与 `./type_names.ts`；`type_utils.ts` 删除重复定义并改从 `../../sema/type_subst.ts` 导入消费，不留 re-export。
4. **接入 `E43` 与文档口径同步**：
   - `compiler/tools/regress.ts` 新增常驻项 `E43`（降级层与运行时导入方向守卫），注释与用法说明 `E1–E42` 同步为 `E1–E43`；
   - `docs/design/specs/tests/regression_catalog.md` 新增 `E43` 登记行，同步 `E25` / `E40` / `E42` 路径与 `E16x` 注释中的 `E1–E43`；
   - `docs/rules/compiler_architecture_guide.md` 同步 `sema/type_names.ts`、中立纯语义层与 `decl_check/type_utils.ts` 行数/迁出说明；
   - `docs/rules/acceptance_sop.md:24` 同步 `42 项` → `43 项`；
   - `MEMORY.md`（§3.8、§5）在后续 `docs(tasks):` 提交中同步 `sema/bound_alias.ts` 与 `43 项`（含 `E43`）。

### 2.3 受影响文件全清单与设计卡清单对照

- **实现提交 `45b2e790`（47 个文件）**：
  - 新增（3）：`compiler/src/core/gc_type.ts`、`compiler/src/sema/type_subst.ts`、`compiler/tools/lower_import_guard.ts`；
  - `git mv` 迁移（3）：`compiler/src/{verify => sema}/{type_names,bound_alias,predicates}.ts`；
  - 更新导入路径（34）：
    - `compiler/src/backend/js/{gen,run}.ts`
    - `compiler/src/frontend/blueprint_signature.ts`
    - `compiler/src/resolve/resolver.ts`
    - `compiler/src/sema/type_id.ts`
    - `compiler/src/state_reset.ts`
    - `compiler/src/verify/{effect_inferencer,ownership_checker,type_wellformed}.ts`
    - `compiler/src/verify/arena/arena_typing.ts`
    - `compiler/src/verify/borrow_cfg/{build,types}.ts`
    - `compiler/src/verify/gc/{gc_cycle_graph,gc_typing,index}.ts`
    - `compiler/src/verify/decl_check/{bounds,call_sig,check,compat,context,ctfe,decl_index,decl_rules,impl_pat,literals,member_access,operators,patterns,post_inst,synth,type_utils,unprovable}.ts`（其中 `bounds`/`call_sig`/`check`/`compat`/`member_access`/`synth` 6 文件原经 `verify/gc/index.ts` 导入 `isGcRef`/`isGcWeak`/`isStrongGc`，为落实“不留 re-export 转发层”一并改为直导 `../../core/gc_type.ts`）
    - `compiler/tests/{builtins,predicates}/run_tests.ts`
  - 守卫与门禁接线（3）：`compiler/tools/{bound_entry_guard,formal_diff,regress}.ts`；
  - 测试与现行文档同步（4）：`tools/tests/preflight_hooks_tickets_test.ts:907`（非触发路径字面量同步为 `compiler/src/sema/predicates.ts`）、`docs/design/specs/tests/regression_catalog.md`、`docs/rules/compiler_architecture_guide.md`、`docs/rules/acceptance_sop.md`。
- **设计卡 §1.4 C 清单之外的补充触点（逐条说明）**：
  1. `compiler/src/verify/decl_check/{bounds,call_sig,check,compat,member_access,synth}.ts`（6 文件）：原经 `verify/gc/index.ts` 的转发导出引用 `isGcRef`/`isGcWeak`/`isStrongGc`；移除 `verify/gc/index.ts` 中的 4 项 re-export 后同步改导 `../../core/gc_type.ts`（设计卡清单仅列了 `gc_typing.ts`/`index.ts`/`gen.ts` 3 处）；
  2. `docs/rules/acceptance_sop.md:24`：现行 SOP 中编排提示语写死“复用其 42 项”，同步为“43 项”；
  3. `MEMORY.md:100`：§3.8 P-32 条目仍引用旧路径 `verify/bound_alias.ts`，随 §5 一并同步为 `sema/bound_alias.ts`。
- **明确不改的历史 / 编排器文件**：
  - 历史一次性拆分脚本 `compiler/tools/decl_split_manifest.ts` 及其配套 codemod `compiler/tools/decl_split.ts`（`:469` 字符串常量 `"../predicates.ts"`）：按交接单不改；
  - 编排器侧 `tools/orchestrator/{gates,state_machine,types}.ts`、`tools/tests/orchestrator_v1_test.ts` 与 `docs/design/tools/agent_orchestrator_design.md` 中的“42 项”字样：本单不碰编排器，按交接单 §2.2 第 5 条与 §3 不改，仅在此列出供后续编排器单统一改写。

### 2.4 失败关闭防线对照（设计卡 §6）

| 编号 | 落地位置 | 验证情况 |
| :-: | :--- | :--- |
| **`FC-1`** | `compiler/tools/lower_import_guard.ts:43-55`（精确到条目白名单）、`:101-147`（TS AST 全形态提取）、`:150-260`（规范化路径与六类目标规则矩阵）、`:499-559`（退出码 `1` 与 `file:line -> specifier` 报错输出）；`compiler/tools/regress.ts:168`（接入 `E43`） | 25/25 内存规则自检全过；实仓 18 文件 0 违规（白名单 2 项命中 2 处）；M7a–M7d 四刀撤回变异全部退出码 `1` 变红 |

---

## 3. 提交与提交态自检（G4）

- **实现提交**：`45b2e790`（`[agy-code] feat(compiler): S2.6-1 中立层下沉与 E43 导入方向守卫……`）
- **G4 导出副本全量验证（`git archive 45b2e790`，含 `E16x --with-cli`）**：
  - `node tools/regress.ts --full --with-cli`：**43 / 43 项通过**（总耗时 858.9s）：
    - `E1` grammar-check ✅ / `E2` diag-check ✅ / `E3` attr-check ✅ / `E26` builtin-check ✅（四真值源零漂移）
    - `E16` 规范语料：2795 条（run 2773/2773、gap 18、known 4）✅
    - `E16x` 语料交叉校验（`--full --with-cli`）：2795 条 × 6 遍（含逐条起进程）差异 **0** ✅
    - `E18` 参考执行运行时：110 passed ✅（既有导入方向测试保留并通过）
    - `E19` 类型检查：tsc 0 错误 ✅
    - `E23` / `E24` 差分与模糊：健全性缺陷 **0 / 0** ✅
    - `E25` 谓词封闭表：22 个测试全部通过 ✅
    - `E37` 状态守卫：扫描 15 项，登记 15 项（复位 12、豁免 3），一致；自检 22/22 ✅
    - `E40` 约束展开守卫：扫描 58 个文件，0 处未登记绕过（豁免 8 项，命中 13 行）✅
    - `E42` 形式化预言机差分：`predicate 120/120, matrix 198/198 (compiler_lags=16, formal_lags=0)` ✅
    - `E43` 导入方向守卫：扫描 18 个文件，0 处违规（白名单 2 项，命中 2 处）；自检 25/25 ✅
  - `node tools/regress.ts --catalog`：**出处 309 个 ID，清单 309 个 ID，一致** ✅
  - `npm --prefix tools run typecheck`：**0 错误** ✅
- **守卫撤回变异验证（在导出副本上执行，每刀必红，未提交）**：
  - 未变异树：`lower_import_guard：扫描 18 个文件，0 处导入方向违规（白名单 2 项，命中 2 处）；规则自检通过（25/25）。`（退出码 `0`）
  - **M7a**（`compiler/src/backend/lower/tmp_probe.ts` 导入 `../../verify/ownership_checker.ts`）：
    ```text
    lower_import_guard：发现 1 处违反架构导入方向的导入：
      - src/backend/lower/tmp_probe.ts:1 -> ../../verify/ownership_checker.ts（规则：backend/lower/ 禁止导入 verify/）
    ```
    退出码 `1` ✅
  - **M7b**（`compiler/runtime/gc_rt.ts` 添加 `import type { TypeExpr } from "../src/core/ast.ts"`）：
    ```text
    lower_import_guard：发现 1 处违反架构导入方向的导入：
      - runtime/gc_rt.ts:1 -> ../src/core/ast.ts（规则：runtime/gc_rt.ts 禁止导入 src/（含 import type））
    ```
    退出码 `1` ✅
  - **M7c**（`compiler/runtime/arena_rt.ts:30` 将 `import type { ArenaOpKind }` 改为值导入 `import { ArenaOpKind }`）：
    ```text
    lower_import_guard：发现 1 处违反架构导入方向的导入：
      - runtime/arena_rt.ts:30 -> ../src/core/arena_access.ts（规则：runtime/arena_rt.ts 禁止值导入 src/core/（仅允许 import type））
    ```
    退出码 `1` ✅
  - **M7d**（`compiler/src/core/gc_type.ts` 添加 `import { nomName } from "../sema/type_names.ts"`）：
    ```text
    lower_import_guard：发现 1 处违反架构导入方向的导入：
      - src/core/gc_type.ts:1 -> ../sema/type_names.ts（规则：core/ 禁止导入 sema/）
    ```
    退出码 `1` ✅
- **单一定义处 `git grep` 核对**：`git grep -n "verify/type_names\.ts\|verify/bound_alias\.ts\|verify/predicates\.ts" compiler/ tools/ docs/rules/ docs/design/specs/tests/regression_catalog.md` 返回 **0 条**；旧路径文件均已删除，无 re-export 转发层。
- **`patch_census.py` 双目录对照（`45b2e790` vs `develop` `d42b3753`）**：
  - 合计：`S=57 (+0), F=23 (+0), T=7 (+0), R=277 (-3), W=112 (-2), K=39 (+0), G=9 (+0)`；
  - 归属变化说明：唯一变动的行是 `verify/decl_check/type_utils.ts`（`R: 4 → 1 (-3)`, `W: 5 → 3 (-2)`），原因是原文件里 `expandAliasWithMap`（1 个 `switch (t.kind)`）与 `substTypeParamsStatic`（1 个 `switch (t.kind)` + 3 条原有 `R3-B2`/`R9-M5` 注释）逐字迁入 `sema/type_subst.ts`，而只读脚本 `docs/tests/patch_census.py` 的固定列表 `FILES` 未包含 `sema/type_subst.ts`；全仓实际总计数与基线完全相同，零新增补丁标记。
- **`tools/preflight.ts --task T-20261201-s2-6-1-neutral-layer --base origin/develop`**：退出码 **`0`**，全部通过——1 四大真值源 + `tools` 类型检查 PASS、2 三件套闭环 PASS、3 工作区洁净 PASS、4 临时措施 PASS、5 提交标记 PASS、6 `impact_scan` 可比文件 **6777 / 6777 零差异** PASS、7 台账未改动 SKIP、8 `patch_census` PASS、9 `formal/` 未触及 SKIP。

---

## 4. 没做 / 交接

- **实现提交**：`45b2e790`（首轮），`59654fc0`（返工轮 1）；后续 `docs(tasks):` 提交补齐本日志与交接单返工汇总。
- **修法性质汇总**：纯重构 1 项 + 返工轮 1 根本修复 1 项（共 2 项均为**根本解决**，补丁 0、临时措施 0；`patch_census` 无任何项净增）。
- **明确未做（归后续单）**：
  - 未新建 `backend/lower/`、未改动 `runtime/` 任何文件（归 `S2.6-2a` / `S2.6-2b`）；
  - 未改动 `gen.ts` / `run.ts` 函数逻辑，只改 import（归 `S2.6-3`）；
  - 未改动 `tools/orchestrator/` 与 `docs/design/tools/agent_orchestrator_design.md` 中的“42 项”字样（本单不碰编排器）；
  - 未改动历史一次性脚本 `compiler/tools/decl_split_manifest.ts` 与 `compiler/tools/decl_split.ts`；
  - 本返工轮仅改 `compiler/tools/lower_import_guard.ts` 与 `regression_catalog.md`（未触及 `compiler/src/` 与 `compiler/runtime/`），按返工要求实跑 `--self-test`、`regress --only E43`、`--catalog`、`tools/compiler tsc`、`e43_bypass_probes.sh` 与 `preflight`；`fuzz` 由主控验收代跑（首轮已测种子 `741851000` 健全性缺陷 0/0）。

---

## 5. 返工轮 1（验收发现 H04–H06 收口）

### 5.1 修复表

| 发现 | 根因类 | 同类路径全集 | 修法 | 修法性质 | 新增矩阵格或语料 | 结论 |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| 验收探针 H04（越根折回 `../../../../compiler/src/verify/…`）、H05（绝对路径）、H06（`file://` URL）在规则 6 `backend/js/**` 漏报 | 路径规范化未锚定 `compilerRoot`，且无越根失败关闭兜底 | 六类受管文件（`backend/lower`、`runtime/{gc_rt,gc_audit,golden_stream,arena_rt,jrt}`、`core`、`backend/js`）中所有相对路径、绝对路径与 `file:` URL 导入（含查询串/片段与非法 `file:` URL） | 在唯一路径解析入口 `resolveTarget` / `normalizeTarget`（`compiler/tools/lower_import_guard.ts`）中先把相对路径（按导入方绝对位置）、绝对路径与 `file:` URL（经 `fileURLToPath`）统一解析为绝对路径，再对 `compilerRoot` 取相对 POSIX 路径；在 `checkSingleImport` 入口对所有受管文件的越根路径（`outside`）与非法 `file:` URL 统一失败关闭拦截；`checkSources` / `main` 显式透传 `compilerRoot` | **根本**（改在路径规范化与入口校验唯一定义处，覆盖全部六类受管文件与全部相对/绝对/`file:` 形态，零按文件或按语法形状特判） | `lower_import_guard.ts` `--self-test` 新增 4 格（25 → 29）：H04 越根折回、H05 绝对路径、H06 `file://` URL、受管文件越出 `compiler` 根失败关闭（相对/绝对/`file://` 3 形态） | 关闭（待复验） |

### 5.2 返工提交与提交态实测（`59654fc0`）

- **返工实现提交**：`59654fc0`（改动 `compiler/tools/lower_import_guard.ts`、`docs/design/specs/tests/regression_catalog.md`）
- **导出副本实测（`git archive 59654fc0`）**：
  - `node tools/lower_import_guard.ts --self-test`：`lower_import_guard：规则自检全部通过（29/29）。` ✅
  - `node tools/regress.ts --only E43`：`E43 降级层与运行时导入方向守卫 ✅ 0.9s | lower_import_guard：扫描 18 个文件，0 处导入方向违规（白名单 2 项，命中 2 处）；规则自检通过（29/29）。` ✅
  - `node tools/regress.ts --catalog`：`出处 309 个 ID，清单 309 个 ID，一致。` ✅
  - `cd compiler && npm run typecheck`（`tsc -p .`）：**0 错误** ✅
  - `npm --prefix tools run typecheck`：**0 错误** ✅
  - 验收留出探针 `bash docs/design/archive/v0.2-acceptance-probes/2026-11-30_s2_6_1_neutral_layer_acceptance_probes/e43_bypass_probes.sh <导出副本>`：**退出码 `0`，`漏报格数：0`** ✅：
    - `[H00]` 未变异基线：`rc=0`（18 文件 0 违规，自检 29/29）
    - `[H01]`～`[H03]`：全部红 ✅
    - `[H04]` 越根折回：`红（符合期望）` — `src/backend/js/gen.ts:6131 -> ../../../../compiler/src/verify/ownership_checker.ts（规则：backend/js/ 禁止导入检查器规则模块 verify/{safe_attr,arena,ownership_checker,borrow_cfg,gc}）` ✅
    - `[H05]` 绝对路径：`红（符合期望）` — `src/backend/js/gen.ts:6131 -> /tmp/.../compiler/src/verify/ownership_checker.ts（规则：backend/js/ 禁止导入检查器规则模块 verify/{safe_attr,arena,ownership_checker,borrow_cfg,gc}）` ✅
    - `[H06]` `file://` URL：`红（符合期望）` — `src/backend/js/gen.ts:6131 -> file:///tmp/.../compiler/src/verify/ownership_checker.ts（规则：backend/js/ 禁止导入检查器规则模块 verify/{safe_attr,arena,ownership_checker,borrow_cfg,gc}）` ✅
    - `[H07]`、`[H08]`：全部红 ✅
  - `node tools/preflight.ts --task T-20261201-s2-6-1-neutral-layer --base origin/develop`：退出码 **`0`**，全部通过（四大真值源 + `tools` 类型检查 PASS、三件套闭环 PASS、工作区洁净 PASS、`impact_scan` 可比文件 **6777 / 6777 零差异** PASS、`patch_census` PASS，总耗时 93.5s）✅。

---

## 需留意事项（告知）

1. **`E40`（`bound_entry_guard.ts`）纳入 `src/sema/` 后登记了 5 项内建蓝图既有豁免**：原先 `E40` 只扫 `verify/`、`backend/`、`blueprint_signature.ts`；本次按设计卡将 `src/sema/` 纳入扫描后，检出 `src/sema/builtin_index.ts`（`extractBounds` 与 `buildBaseBuiltinIndex` 读 `TraitDecl.supertraits`）与 `src/sema/builtin_sync.ts`（`parseBuiltinRegistry` 解构表格产物、`parseBuiltinJniFiles` 拒绝内建蓝图写 `boundTargets`、`recordMethodFromAst` 读内建蓝图原始 `tp.bounds`）共 7 行既有合法读取。已按“精确文件 + 函数名”登记 5 条豁免（豁免 3 → 8 项，命中 6 → 13 行），未放开任何目录通配，且 `sema/` 下其余所有文件（含 `predicates.ts`/`type_subst.ts`/`check.ts`）均受 `E40` 硬约束。注：`bound_entry_guard.ts` 的 `enclosingFnName` 向上匹配最近的局部箭头函数名，因此在 `builtin_index.ts:221` 与 `builtin_sync.ts:1563` 处匹配到紧邻前文的局部箭头名 `remapHost` 与 `lookupDocRow`，豁免理由中已注明对应外层函数。
2. **去除 `verify/gc/index.ts` 转发导出连带更新了 6 个 `decl_check/` 文件**：设计卡 §1.4 C 仅列出 `gc_typing.ts`/`index.ts`/`gen.ts` 3 处；为严守“旧路径不留 re-export 转发层”，从 `verify/gc/index.ts` 移除 `GcRefType`/`isGcRef`/`isGcWeak`/`isStrongGc` 后，同步把 `decl_check/{bounds,call_sig,check,compat,member_access,synth}.ts` 改为直接导入 `../../core/gc_type.ts`。
3. **`patch_census.py` 合计显示 `R -3, W -2` 属文件迁出所致**：`expandAliasWithMap` 与 `substTypeParamsStatic` 原样迁至 `sema/type_subst.ts`，该新文件不在只读 `patch_census.py` 的 `FILES` 列表中，并非删改逻辑或注释。
4. **编排器侧“42 项”字样留待后续编排器单同步**：`tools/orchestrator/{gates,state_machine,types}.ts`、`tools/tests/orchestrator_v1_test.ts` 与 `docs/design/tools/agent_orchestrator_design.md` 中仍写“42 项”，本单按交接单不碰编排器；历史一次性脚本 `compiler/tools/decl_split.ts:469`（配套 `decl_split_manifest.ts`）亦保持原样。

---

## 流程摩擦

无。
