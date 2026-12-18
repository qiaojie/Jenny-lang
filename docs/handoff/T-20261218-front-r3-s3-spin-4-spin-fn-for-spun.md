# 任务交接单：`T-20261218-front-r3-s3-spin-4-spin-fn-for-spun`（前端重构 Wave 3 / `R3`：基于 `CanonicalModule` + Phase 3 新架构移植并闭环 `S3-Spin-4`）

- **任务 ID**：`T-20261218-front-r3-s3-spin-4-spin-fn-for-spun`
- **所属批次**：`B-20261218-front-r3-s3-spin-4`（Wave 3，前端重构路线图 `R3`，**必须在 `B-20261218-front-r2-two-phase-ast`（`R2a → R2b → R2c`）全部合入 `develop` 后起跑**）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（全新会话实施） → `claude-acceptance`（独立验收）
- **优先级**：P0（完成 `P-30 v2` 全案与 `R19` 专章收口，直接解锁 `P-16 v2.2` 编译期反射与 `P-29b v1.2` 用户变参包）
- **基线分支**：`develop`（须以 `--base develop` 对照；从 `R2c` 合入后的 `develop` **新开干净分支**，**严禁**将 `develop` 反向合入已暂停旧分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`）
- **结构设计卡**：**强制**（`step0_required: true`——经独立评审过审后才可编码）
- **权威上位依据（唯一口径）**：
  - 前端声明统一与两阶段解析重构计划 v2：[`docs/plan/2026-12-16_frontend_decl_unification_refactor_plan.md`](../plan/2026-12-16_frontend_decl_unification_refactor_plan.md)（§2 `SpinTemplateTable`、§2 Phase 3 五步顺序、§4 `spin_weaver.ts` 重构设计、§5 `R3` 验收门槛）
  - 提案与现行规范：[`docs/design/specs/proposal/spin_metaprogramming_proposal.md`](../design/specs/proposal/spin_metaprogramming_proposal.md)（`P-30 v2`：§3.4～§3.8、§4 探针 `P13`/`P14a`/`P14b`/`P17`～`P19`、附录 E 拍板 2A/5A/6A/8A/9A、附录 F.1 #3 / F.2 #2 / F.4 #1–#3 / F.6 #1–#5 五项共享契约、附录 J/K）
  - 现行参考卷：[`R19`](../design/specs/reference/19_comptime_and_spin.md)、[`R05`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)、[`R14`](../design/specs/reference/14_grammar_reference.md)、[`R15`](../design/specs/reference/15_diagnostics_registry.md)、[`R16`](../design/specs/reference/16_attributes_registry.md)
  - 原 `S3-Spin-4` 需求基准交接单：[`docs/handoff/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline.md`](../handoff/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline.md)
  - 只读旧分支参考点（**严禁直接 merge，仅按需 `git show` 参阅/摘取经实测验证的规范、词法/解析、C99 `static` 发射、测试与 122 格留出探针**）：`origin/orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`（`@ f17ecc03e`，含 `docs/tests/2026-12-15_s3_spin_4_spin_fn_for_spun_pipeline_acceptance*.md` 与 `docs/tests/2026-12-15_s3_spin_4_spin_fn_for_spun_pipeline_probes/`）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/spec_change_sop.md`](../rules/spec_change_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 1. 背景与本次移植核心变化（为什么不在旧分支继续打补丁）

旧分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 历经 4 轮返工后停在结构性瓶颈：`spin_weaver.ts` 膨胀至 3,713 行，为了绕开旧前端 `.jni`/`.jn` 未统一合并与允许模板形参改名的问题，自己拼凑了一套 `.jni`/`.jn` 模板合并逻辑并重复实现了 4 处主干逻辑，导致修一处破一处（残余缺陷 `S10②` 与 `F18`–`F21`）。

随着 **`R0` → `R1-1` → `R1-2` → `R2a` → `R2b` → `R2c`** 全部落地：
1. `.jni`/`.jn` 已由 `buildCanonicalModule` 在 Phase 2 统一产出 `CanonicalModule`（Q1–Q8 全落地，模板形参禁止改名、契约唯一在 `.jni`）；
2. Phase 3 已建立标准的**全模块拓扑序五步管线**，其中 Step 2（纺纱工作表）、Step 3（有展开时重跑 resolve + `decl_check` 第 2 轮并去重合并诊断）与 Step 5（登记 `SpinTemplateTable`）已为本单预留正式落点；
3. 主干基线缺陷 `D493`–`D497`、`D512`–`D516`、`D500` 已全部闭环，`FVM-5` 亦已合入 `develop`（无平行 `fv/` 文件争用）。

本单的任务是在这份干净的新底座上，**以极简、零重复实现的方式一次性完成 `S3-Spin-4` 全栈闭环**。

---

## 2. 本单必须交付的核心内容

### 2.1 规范与真值源同步（`R19` / `R05` / `R14` / `R15` / `R16`）

完整交付 [`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline.md`](../handoff/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline.md) §2.1 规定的全部规范与生成物同步（可参阅旧分支 `f17ecc03e` 对应提交，但须与 `R1-2` / `R2a` 已更新的 `R05` / `R15` 正文完全对齐）：
1. **`R19`** 补完收口：第 4 类状态转为 `现行（已落地）`，写入 §3.4/§3.5、拍板 8A/9A、F.6 五项共享契约，清零 `E15` `ZERO_DEBT_VOLUMES`；
2. **`R05`**：补充 `.jni` 声明无体 `pub @spin fn` / `pkg @spin fn` 签名（参与 `CanonicalModule` 合并，严禁 `.jni` 写函数体 / `@spin for` / `@spin error`）与 `.spun/` 产物边界；
3. **`R14` + `grammar-sync`**：补齐 `SpinDecl` / `SpinErrorStmt` 产生式、`production_probes.ts`、`coverage_table.ts` 与 `E8` 往返；
4. **`R15` + `diag-sync`**：扩充 `E0355`、`E0344`、`E0114`，正式登记 **`E0356`**（`SPIN_USER_ERROR`）、**`E0521`**（`SPIN_TEMPLATE_PRIVATE_REF`）、**`W0309`**（`UNINSTANTIATED_PUB_SPIN_FN`，`@safe` 不可消）；
5. **`R16` + `attr-sync`**：刷新 `@spin` 行摘要（涵盖 `@spin if` / `@spin for` / `@spin fn` / `@spin error`）。

### 2.2 词法、解析、定义处最低检查与 `SpinTemplateTable` 接入 Phase 3

1. **词法、解析与往返（`lexer.ts`、`rd_parser.ts`、`ast_printer.ts`、`feature_gate.ts`）**：
   - 完整支持 `MetaIdent`（`$ident`）、`.spun` 内部解析模式（含 `$` 保留前缀）、`@spin fn<T>`（顶层与固有 `impl`，禁用于 `trait`/`impl Trait`）、`@spin for $k in lo..hi` / `lo..=hi`（单绑定）、`@spin error("literal")`；
   - 继续守住后置门禁：`@spin dsl`（`E0105`）、`spin.feature(...)`（`E0109`）、`fields_of`/`variants_of`、`<...T>` 用户变参包（`E0117`）。
2. **`SpinTemplateTable`（两层设计）与 Phase 3 五步集成（架构红线！）**：
   - **严禁复刻旧 `spin_weaver.ts` 的 `.jni`/`.jn` 自拼逻辑与 4 处主干重复实现！**
   - 在 Phase 3 Step 5 产出两层 `SpinTemplateTable`：
     - `exports`：直接复用 `CanonicalModule` 中已完成 `.jni`/`.jn` 合并的规范 `@spin fn` 声明头（含唯一 `.jni` 契约）+ `.jn` 函数体；
     - `closure`：模板体内部可达的私有传递闭包（附定义模块 `declRefs` 与别名视图），仅供给 `spin_weaver` 展开使用，**严禁污染下游模块的名字解析作用域**；
   - 在 Phase 3 Step 2 运行纺纱工作表（消费已拓扑就绪依赖模块的 `SpinTemplateTable` + 本模块模板；无 `@spin fn`/`@spin for`/`@spin error` 时零开销跳过；通过实例试定型发现嵌套模板调用与函数作值实例化点）；
   - 在 Phase 3 Step 3：本模块存在展开实例时，对合并后的模块重新执行 `resolve + decl_check` 第 2 轮，并将两轮诊断精确去重合并；随后自然流向 Step 4（`buildBorrowCfg` / `checkOwnership` / `inferEffects`）与 Step 5；
   - 必须**彻底消除**旧分支残留的 **`S10②`** 与 **`F18`–`F21`**（具体复现用例可在第 0 步从 `origin/orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 查阅验收报告并全部转入本单常驻验证）。
3. **定义处预检、F.6 五项共享契约、三重上限与 `.spun/` 生命周期**：
   - 全部按 [`T-20261215-s3-spin-4-spin-fn-for-spun-pipeline.md`](../handoff/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline.md) §2.2 与 §2.3 要求落地：
     - 拍板 8A（定义处最低检查 + `E0521` 自包含 + 未实例化 `pub @spin fn` 报 `W0309`）；
     - 拍板 9A & F.6 #1–#5（定义处绝对限定自由名、模板源层 `W0203` 判定与展开豁免、严格单射编码 + `$` 保留前缀 + C99 `static` 内部链接、`SpinIterable` 扩展接口、`@spin error("literal")` `E0356`）；
     - §3.5 #3 跨模块模板实参字段按定义模块判 `E0519`；
     - 拍板 6A 三重硬上限（`MAX_SPIN_INST_DEPTH = 32`、`MAX_SPIN_UNROLL = 256`、`MAX_SPUN_INSTANCES_PER_MOD = 1,024`、Token `65,536`）报 `E0355`；
     - `.spun/` 磁盘产物原子写入、`CacheKey`（含有效 `gc_policy` 与 `spin.profile`）、陈旧文件清理、且进程内单文件/语料测试零污染工作区；
     - 三段式诊断回指（文本与 `--ai-json`）。
4. **`compiler/src/fv/` 最小失败关闭**：
   - 在 `fv/vir_lower.ts`、`fv/call_graph.ts` 对新增 AST 节点补齐失败关闭分支（`E51`/`E52` 零退步）。

---

## 3. 第 0 步设计卡要求（强制，须验收线过审后编码）

在 `docs/log/tasks/T-20261218-front-r3-s3-spin-4-spin-fn-for-spun.md` 写入第 0 步设计卡，必须逐项明确：
1. **旧分支资产盘点与舍弃清单**：从 `origin/orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline` 梳理哪些模块可洁净移植（规范、词法/解析/打印、C99 `static` 发射、测试套件），哪些必须推倒重写（原 `spin_weaver.ts` 自拼 `.jni`/`.jn` 合并与 4 处重复逻辑），并逐条说明如何在新架构下根治 **`S10②`** 与 **`F18`–`F21`**；
2. **`SpinTemplateTable` 数据结构与 Phase 3 五步接入方案**：精确给出 `exports` 与 `closure` 的类型定义、在 `CanonicalModule` 上的挂接点、Step 2 工作表迭代终止条件与试定型机制、Step 3 重跑 `resolve + decl_check` 的诊断去重策略，以及零模块级可变状态（`E37`）保证；
3. **复用主干公共 helper 清单**：列出 `spin_weaver.ts` 直接复用的主干函数（`type_subst`、`decl_check`、`const_eval`、`canonicalImplPairKey` 等），明确控制 `spin_weaver.ts` 规模与职责边界；
4. **F.6 五项共享契约与 `.spun/` 落盘边界**：逐项核对在 `CanonicalModule` 下自由名限定、`E0519` 定义模块归属、`W0203` 豁免、单射命名与 C99 `static` 转义的实现落点；
5. **122 格历史探针 + 多文件蜕变器纳入自检方案**：明确如何将旧分支验收留出探针（含全部 122 格及 `S10②`/`F18`–`F21` 靶标）与单文件+多文件包蜕变测试（如 `meta_spin_pkg.ts`）纳入常驻单测与自检。

---

## 4. 不做什么（范围边界）

- **严禁**把 `develop` 反向合并进旧分支 `orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline`；
- **严禁**提前实现 `P-16 v2.2`（`fields_of`/`variants_of`/`@meta`）或 `P-29b v1.2`（`<...T>` 用户变参包）或 `R2d`（磁盘 `.jnsum` 缓存）；
- **严禁**修改 `library/**`、`formal/**`、`docs/design/archive/**`、手改任何 `*-sync` 生成物。

---

## 5. 完成标准（实施方提交态实测）

1. 原 `S3-Spin-4` 全部 122 格历史探针（含 `S10②`、`F18`–`F21` 与 `P13`/`P14a`/`P14b`/`P17`–`P19`）+ 单文件与多文件包级蜕变测试 100% 全绿；
2. `cd compiler && npm run typecheck`（`E19` 0 错误）；
3. `cd compiler && node tools/regress.ts` 全量常驻门禁全绿（含 `E8`/`E15`/`E16`/`E36`/`E37`/`E43`/`E49`/`E50` 64/32 位双端差分/`E51`/`E52`）且 `--catalog` 一致；
4. `node compiler/tools/docs_audit.ts` 退出码 `0`；
5. `python3 docs/tests/patch_census.py compiler <基准副本>/compiler` 6 项指标无异常净增；
6. 新种子 fuzz 3000 跑健全性缺陷 0，核心改动导出副本撤回变异 100% 击杀；
7. `node tools/preflight.ts --task T-20261218-front-r3-s3-spin-4-spin-fn-for-spun --base develop` 退出码 `0`；
8. 补全任务日志与本交接单末尾 `## 完成情况汇总`。
