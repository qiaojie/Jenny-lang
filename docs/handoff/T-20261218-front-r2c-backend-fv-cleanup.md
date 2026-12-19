# 任务交接单：`T-20261218-front-r2c-backend-fv-cleanup`（前端重构 `R2c`：后端与 FV 彻底清理 `.jni` 回查、消除跨文件身份陷阱并关闭 `D493`）

- **任务 ID**：`T-20261218-front-r2c-backend-fv-cleanup`
- **所属批次**：`B-20261218-front-r2-two-phase-ast`（Wave 2 收官单 `R2c`，依赖 `T-20261218-front-r2b-phase3-derived-tables`）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P0（完成 Wave 2 收官，彻底关闭最后一条前端 🔴 Major `D493`，直接解锁 Wave 3 `S3-Spin-4` 新分支移植）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：**必填（`step0_required: true`）**——涉及 `type_subst.ts`、`backend/c99/`、`backend/js/`、`backend/lower/`、`fv/`、`verify/ffi/unsafe_boundary.ts`、`verify/gc/`、`jenny_cli.ts` 全链路消费点收口，开工前须先提交第 0 步全仓触点扫描与清理清单过审
- **必读与权威依据**：
  - 总计划：[`docs/plan/2026-12-16_frontend_decl_unification_refactor_plan.md`](../plan/2026-12-16_frontend_decl_unification_refactor_plan.md)（§4.3 全仓模块改造清单、§4.4 `D493`、§5 `R2c`、§6 跨文件 `span` 风险防线）
  - 关联台账：[`docs/ledger/compiler.md`](../ledger/compiler.md)（🔴 `D493`、`D525`，同步核对同现象 `D481` 能否合并关闭）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 背景与目标

经过 `R2a` 与 `R2b`，前端与语义层已全面切换到唯一权威的 `CanonicalModule` 与 Phase 3 单向派生表。本单（`R2c`）完成 **Wave 2 最后一公里清扫**：
1. 删除 `sema/type_subst.ts#resolveEffectiveFnContracts` 中的 `.jni`/`.jn` 双侧契约合取逻辑（仅保留 `trait` 继承契约重绑定），**彻底关闭 🔴 Major `D493`**；
2. 清理后端（`jrt` / `C99` / `mono`）、形式化验证（`fv/`）、`unsafe_boundary.ts` 与 CLI 中全部冗余的 `lookupFnBlueprintDecl` / `pairedBlueprints` 回查和 `backend/js/run.ts:1163-1167` 运行时重解析依赖；
3. 根治合并 AST 带来的**跨文件 `span` 与文件身份陷阱**（独立评审 M11 / M12 / M13）：包括 C99 `@safe` 改按 `coverSpan.file` 索引、`unsafe_boundary.ts` 改读合并模块且零双报、`spec_purity.ts` / `gc/` / `stamp_package.ts` / `fv/call_graph.ts` / `module_scope.ts` / `jenny_cli.ts` / `solver_diff.ts` 全量切换至 `declKey` 或各自节点 `span.file`。

---

## 2. 要做什么（严格按 `第 0 步设计卡 → plan → log → tests`）

### 2.1 删除双侧契约合取与冗余 `.jni` 回查（关闭 `D493`）
1. **`compiler/src/sema/type_subst.ts`**：
   - `resolveEffectiveFnContracts` 改为直接以 `CanonicalModule` 上的权威 `fnDecl.contracts` 为唯一自有契约（删除 `blueprintDecl.contracts` 拼接合取代码），仅继续处理 `trait` 继承契约的逆变/协变重绑定；
   - 清理全仓不再需要的 `lookupFnBlueprintDecl` 调用点（`backend/c99/emit_stmt.ts`、`backend/js/gen.ts`、`backend/lower/mono.ts`、`fv/call_graph.ts`、`fv/vir_lower.ts` 等），统一直接读取 `CanonicalModule` 上的权威 `vis`、`attrs`、`contracts`。
2. **`compiler/src/backend/js/run.ts`**：
   - 删除运行时再次解析依赖模块的路径（原 L1163–1167），统一消费前端产出的 `CanonicalModule`；修复 L1081 按文件身份查找改用 `declKey`。

### 2.2 根治跨文件 `span` 与文件身份消费点（M11 / M12 / M13）
1. **C99 `@safe` 跨文件索引修复（M11）**：
   - `compiler/src/backend/c99/context.ts`（原 L738–742）与 `emit_domains.ts`（原 L151）不再用 `ModuleFile.span.file` 建表，改为按每个 `@safe` 作用域自身的 `coverSpan.file` 建索引，确保合并模块中 `.jni` 声明头与 `.jn` 函数体跨文件共存时 `@safe` 查找 100% 命中；
2. **`compiler/src/verify/ffi/unsafe_boundary.ts` 单源收口（M13）**：
   - 改读 `CanonicalModule`，不再依赖 `pairedBlueprints` 回查 `.jni` 的 `@unsafe_api` / `@safe_send` / `@safe_sync` 授权属性；保证 `E0112` / `E0611` / `E0612` 每类诊断仅报一次且落点仍在源书写处；
3. **全仓文件/对象身份消费点逐一审计迁移（M12，含关闭 `D525`）**：
   - 逐一检查并收口 `verify/spec_purity.ts`、`verify/gc/{gc_cycle_graph,gc_policy}.ts`、`resolve/stamp_package.ts`、`fv/call_graph.ts`、`frontend/module_scope.ts`、`jenny_cli.ts`、`tools/solver_diff.ts` 中所有按 `ModuleFile.span.file` 或单文件行号/对象引用定位声明的逻辑，统一改为 `declKey` 或节点自身 `span.file`；
   - **顺手根治并关闭 `D525`**（`check_file.ts#prepareCheckedCoreProgram` 对配对依赖重复构造新 `FnDecl` 对象 + `fv/call_graph.ts#fnByDecl` 改按 `declKey` 而非对象引用建索引，使跨模块 `@verify` 调用配对依赖 `pub fn` 不再报 `FV_UNSUPPORTED_CONSTRUCT`；同步核对与同现象的 `D481` 能否一并关闭）。

### 2.3 跨文件专项回归锁与关闭 `D493`
1. 新增配对 `.jni` + `.jn` 跨文件端到端专项测试矩阵（覆盖 `jrt` + C99 + `fv`）：
   - 配对模块中 `.jni` 声明 `@unsafe_api` / `@operator` / `@verify` / `requires` / `ensures` / `invariant`，`.jn` 中使用 `@safe("...")` / `@trusted` / `mask` / `decreases` 的全部交叉组合；
   - 验证 C99 `@safe` 在配对合并模块中准确消除守卫告警且运行无误；验证 `E0112`/`E0611`/`E0612` 落点准确且零双报；
   - 验证 `b01_baseline_contract_rename`（`D493` 探针）持续报 `E0114` 且代码库中已彻底不存在未重绑定的双侧契约拼接逻辑，完成撤回变异击杀自证；
2. 更新 [`docs/ledger/compiler.md`](../ledger/compiler.md)：将 **`D493`** 与 **`D525`**（及若同治闭环的 `D481`）标为 `待验收` 并追加状态轨迹（供独立验收线正式关闭）。

---

## 3. 不做什么（范围边界）

- **不在本单移植 `S3-Spin-4`（`spin_weaver.ts`）**（留给 Wave 3 `R3` 新开分支移植）；
- **不在本单做磁盘 `.jnsum` 读写缓存**（留给 Wave 4 `R2d`）；
- 不修改现行规范正文（除非发现文档引用旧内部符号）。

---

## 4. 完成标准（实施方提交态实测）

1. 第 0 步设计卡经独立核对过审；
2. `cd compiler && npm run typecheck`（`E19` 0 错误）；
3. `cd compiler && node tools/regress.ts` 全量常驻门禁 52/52 全绿 + `--catalog` 一致；
4. `node tools/formal_check.ts`、`E48`/`E49`/`E50`/`E51`/`E52` 全绿；
5. 新增跨文件 `@safe`/`@unsafe_api`/`@verify` 回归锁与撤回变异 100% 击杀；
6. `node compiler/tools/docs_audit.ts` 退出码 `0`、`patch_census` 记入日志；
7. `node tools/preflight.ts --task T-20261218-front-r2c-backend-fv-cleanup --base develop` 退出码 `0`；
8. 补全任务日志与本交接单末尾 `## 完成情况汇总`。
