# 任务交接：T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig（标准库清障包 2：根治 `D458` / `D460`+`AF6` / `D453` / `D463` / `D464`）

- **任务 ID**：`T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig`
- **所属批次**：`B-20261211-std-bugfix-2`
- **处理的台账：** `D458`、`D460`（连带 `AF6`）、`D453`、`D463`、`D464`
- **任务类型**：编译器缺陷集中根治（5 项 S0 样板批次与清障包 1 实测挖出的标准库强相关缺陷 + `h05_inv_pub` 回归锁）
- **指派执行方**：`agy-code`（默认 `gemini-4-neon-high`）
- **独立验收方**：`claude-acceptance`（默认 `opus-high`）
- **明确不在本单范围**：
  - ❌ `D269`（收紧生产 `.jn` 裸 `assert` 涉及 272 个存量语料与 5 套 TS 套件迁移，单独立项，不在本单范围）；
  - ❌ 不修改 `library/builtin/*.jni`、`formal/`、`library/std/slice/*.jn` 或 `library/std/mod.jni`（`std.slice` 正式挂载与升格 `Production` 在本单关闭 `D458` 后单独收口）；
  - ❌ 禁止改动 `compiler/src/syntax/spin_meta/` 与 `R01`/`R03`/`R14` 的 `@spin` 节（与 `B-20261211-s3-spin-1` 车道隔离）。

---

## 1. 背景与权威依据

1. **缺陷与摩擦台账**：
   - [`docs/ledger/compiler.md`](../ledger/compiler.md) 中 `D458`、`D460`、`D453`、`D463`、`D464` 五张详情卡片
   - [`docs/ledger/ai_friction.md`](../ledger/ai_friction.md) 中 `AF6` 卡片
2. **现行规范卷**：
   - `R05`（[`05_modules_blueprints_and_stdlib_surface.md`](../design/specs/reference/05_modules_blueprints_and_stdlib_surface.md)）：模块级 `vis = "pkg"` 跨包可见性与 `E0504_UNEXPORTED_MODULE`
   - `R09 §4.1`（[`09_views_and_origin.md`](../design/specs/reference/09_views_and_origin.md)）：直接调用具名函数选用目标 `FlowImpl`（调用图强连通分量求最小不动点）
   - `R03 §1.4`（[`03_traits_and_generics.md`](../design/specs/reference/03_traits_and_generics.md)）：Trait 方法 `requires` / `ensures` 继承与织入实现方法
3. **必读工程规则**：
   - [`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)
   - [`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 2. 本单必须交付的 5 项根本修复（+ 1 项回归锁）

### 任务 1：根治 `D458`（`std` `vis = "pkg"` 子模块跨包导入漏报 `E0504_UNEXPORTED_MODULE`）

- **复现探针**：`docs/tests/2026-12-11_s0_slice_ops_acceptance_probes/x_d458_std_pkg_vis/probe.jn`（外加 `2026-12-11_s0_slice_mod_acceptance_probes` 中 `neg/N11`～`N13`、`pkg_e0504_{ops,search,sort}`）
- **根因**：`compiler/src/module/package.ts` 中 `checkModuleGraph` 的 `E0504` 两级可见性判定循环对 `e.stdTag !== null` 的边直接 `continue`，导致 `std` 包导入整体跳过可见性校验，`library/std/Tapestry.toml` 声明为 `vis = "pkg"` 的 `std.slice.{ops,search,sort}` 可被外部有清单包与无清单单文件直接导入，`R-Std-5` 封装隔离失效。
- **修复要求**：
  1. `std` 跨包导入边必须与普通外部包边一样按目标模块 `vis` 与门面 `pub import` 执行 `E0504_UNEXPORTED_MODULE` 判定；`std` 包自身内部模块互见（例如 `std.slice` 门面 `pub import std.slice.ops`、`std.slice.sort` 导入 `std.slice.ops`）保持放行；
  2. 核查全仓 `compiler/tests/` 与 `library/std/` 现有测试是否有直接从外部导入 `std` `pkg` 子模块的用例（若有，在第 0 步设计卡中逐一列出并说明处理方案，绝不悄悄削弱 `E0504`）；
  3. 补齐“外部有清单包 / 无清单单文件直接导入 `std.slice.{ops,search,sort}` 报 `E0504`”反例回归与“经 `import std.slice` 门面导入全部正常”正例回归。

### 任务 2：根治 `D460` 并连带关闭 `AF6`（同模块前向直接调用回退 `FlowContract` 误报 `E0203`）

- **复现探针**：`docs/tests/2026-12-11_s0_slice_sort_acceptance_probes/x_d460_forward_ref_e0203/probe.jn`
- **根因**：`compiler/src/verify/ownership/flow.ts` 按源码声明顺序逐函数检查并登记 `ctx.ledger.impls`，`compiler/src/verify/ownership/origin.ts` 在调用点查不到后置函数的 `FlowImpl` 即回退保守的 `FlowContract`，导致调用定义在后面的私有助手函数（带 `mut` 视图形参 + 局部 `mut` 视图实参）误报 `E0203`，违背 `R09 §4.1` 并迫使编码器内联绕开（`AF6`）。
- **修复要求**：
  1. 按 `R09 §4.1` 落实模块内调用图强连通分量（SCC）拓扑序不动点推导 `FlowImpl`（或两阶段先按调用图 SCC 不动点收敛全模块 `FlowImpl` 账本，再做函数体所有权与借用校验），确保直接调用具名函数的结果**完全与声明先后顺序无关**；
  2. 正确处理直接递归与互递归函数（SCC 内迭代至不动点，有限格必收敛，零死循环）；
  3. 补齐“前向引用 + 局部 `mut` 视图实参（泛型与非泛型各一）”、“后向引用对照”以及“前向引用真正发生视图逃逸时仍必报 `E0203`（不漏报！）”双面回归用例；
  4. 同步核查 `E0203` 签名契约回退路径的诊断文案，并连带将 `docs/ledger/ai_friction.md` 中 `AF6` 标为已修待验收关闭。

### 任务 3：根治 `D453`（所有权检查器按裸函数名取调用签名误报 `E0106`）

- **复现探针**：`docs/tests/2026-12-10_std_bugfix_1_slice_str_contract_cli_probes/h08_d453_sig_bare_name/solo.jn` 及同目录 `pkg/mod.jn`
- **根因**：`compiler/src/verify/ownership/call.ts`（`checkCallModes`）与 `model.sigs` 建表/查找存在裸名回退，当本模块自由函数 `fn take(dest: i64)` 与导入模块（如 `import std.mem` 的 `take(mut dest: T?)`）同名时，非限定调用错取了导入函数的 `mut`/`own` 模态，误报 `E0106` 或错显形参名 `p0`。
- **修复要求**：
  1. 将所有权检查器调用签名建表与查询统一切换为名字解析写入的声明唯一身份（`declKey` / 模块限定唯一键），彻底删除裸名覆盖与裸名回退；
  2. 补齐成对同构回归语料（无清单单文件 `import std.mem` + 有清单包跨模块同名自由函数，覆盖只读 / `mut` / `own` 三模态正反例）。

### 任务 4：根治 `D463`（`jrt` 函数值与已导入 `std` 模块树内同名函数冲突报“未定义的名字”）

- **复现探针**：`docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/x_d463_jrt_fn_value_name_collision/probe.jn`
- **根因**：`compiler/src/backend/js/gen.ts` 生成函数值标识符时未严格按声明身份键（模块键 + 名字）隔离作用域，导致本地顶层函数作函数值传参时，只要与已加载 `std` 模块树中任意私有函数（如 `sort.jn` 的 `heapsort_range`）或 `.jni` 测试块助手（如 `cmp_desc`）同名，即在 `jrt` 报 `unrunnable`“未定义的名字”，与 C99 行为分叉。
- **修复要求**：
  1. 在 `compiler/src/backend/js/gen.ts`（及相关发射模块）中按声明身份键（模块键 + 名字）精确解析函数值，确保本模块声明优先、被导入模块的非导出私有函数与蓝图测试块助手绝不泄漏或遮蔽调用方名字空间；
  2. 同步核查普通用户包跨模块同名函数值（不仅限于 `std`）一并根治；
  3. 补齐双后端 `E50` 回归用例（本地函数值与 `import std.slice` 私有函数 / `.jni` 测试助手 / 普通跨模块私有函数同名）。

### 任务 5：根治 `D464`（Trait 方法 `requires` / `ensures` 织入实现方法，双后端对齐 `R03 §1.4`）

- **复现探针**：`docs/tests/2026-12-11_s0_slice_mod_acceptance_probes/x_d464_trait_contract_not_woven/probe.jn`
- **规范口径（`R03 §1.4`）**：
  - 实现方法未写自有 `requires` 时，**直接继承所实现 Trait 方法的 `requires`**；实现方法写了自有 `requires` 时，按 `E0507` 契约弱化口径取实现方的较弱前置条件；
  - 编译器**自动将 Trait 方法的 `ensures` 与实现方自有 `ensures` 合取**，统一织入具体方法返回路径；
  - 对直接点调用、泛型约束调用（`<T: Trait>`）以及 `dyn Trait` 动态分发调用，在 `jrt` 与 `C99` 两后端均保持一致的运行期检查（违例报 `CONTRACT_VIOLATION`）。
- **修复要求**：
  1. 复用/对齐统一契约查询入口（严禁再造平行裸名查找，承接 `D443` `sema/type_subst.ts` 唯一入口纪律），在前端/降级层统一合并 Trait 契约与 impl 契约（正确替换 Trait 泛型类型形参、保留 `self` / 形参名映射与 `old(...)` / `result` 绑定）；
  2. 打通 `backend/js/gen.ts` 与 `backend/c99/`（`context.ts` / `emit_stmt.ts` / `lower/mono.ts`）双后端织入，覆盖：
     - 同文件 `trait` + `impl`；
     - `.jni`（`trait` + 无体 `impl` 桩）配对 `.jn` 实现；
     - 直接点调用、泛型约束调用、以及 `dyn Trait` 调用；
     - 实现方自带更弱 `requires` 时不叠加更强 Trait `requires`，而 `ensures` 始终合取检查；
  3. 补齐 `E50` 双后端正反回归用例。

### 顺手补回归锁（来自 `docs/plan/todo.md`）：`h05_inv_pub`

- 将 `T-20261211-std-bugfix-1` 验收报告提到的 `backend/c99/context.ts` `|| m.vis === "pub"`（`.jni` 标 `pub` 且无契约、`.jn` 省略 `pub` 的方法在 C99 织入结构体 `invariant`）补一条正式回归用例进 `compiler/tests/`，使撤回该条件时 `regress` 必红，并同步勾选 `docs/plan/todo.md` 对应条目。

---

## 3. 第 0 步（触点扫描与设计卡）必答清单

本单启用 `step0_required: true`，第 0 步须写入 `docs/log/tasks/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md` 并回答以下 6 项（附源码行号与基线复现输出）：

1. **`D458` 存量影响全仓扫描**：开启 `std` 边 `E0504` 后，扫描全仓 `compiler/tests/`、`library/std/` 与 `benchmarks/` 是否有存量用例从外部导入 `std` `pkg` 子模块；明确给出受影响清单及合法处置方案。
2. **`D460` SCC 不动点收敛论证**：给出 `verify/ownership/flow.ts` 模块内调用图构建、Tarjan/Kosaraju SCC 拓扑排序、以及单调不动点迭代的精确算法与终止性证明（含泛型函数、方法、递归/互递归与 `E37` 零全局状态核查）。
3. **`D453` 签名表键格式全仓核查**：列出 `verify/ownership/` 下全部读写 `model.sigs` 与 `callSig` 的位点，确认删除裸名回退后无残留回退点，且与内置方法/关联函数/自由函数解析全部兼容。
4. **`D463` `jrt` 函数值发射路径扫描**：定位 `backend/js/gen.ts` 中函数值发射与重名遮蔽/外部集合判定的精确行号，说明按 `modKey + name` 修复后对闭包、高阶函数、`std` 私有函数及 `.jni` 测试助手的全部影响。
5. **`D464` Trait 契约合并与参数名映射设计**：明确回答当 Trait 方法形参名（如 `fn pick(self, i: isize)`）与 `impl` 方法形参名（如 `pub fn pick(self, idx: isize)`）不同、或 Trait 带类型形参 `<T>` 时，如何将 Trait `requires`/`ensures` 安全重绑定到 `impl` 方法体上下文并在 `jrt` + `C99`（含单态化 `mono.ts` 与 `dyn` 派发）双端一致织入。
6. **防撞核查**：确认修改清单不触碰 `library/builtin/*.jni`、`formal/`、`compiler/src/syntax/spin_meta/` 与 `library/std/slice/*.jn`。

---

## 4. 验收标准与门禁要求

1. **全量回归与审计**：
   - `node compiler/tools/regress.ts --full` 全绿（含 `E16`、`E37`、`E49`、`E50`、`docs_audit`、`spec_audit`）；
   - 本单触及敏感模块（`module/package.ts`、`verify/ownership/`、`backend/js/gen.ts`、`backend/c99/`），按 `implementation_sop.md` 执行 `spec_corpus --cross-check` 并实测报数；
   - `node compiler/tools/docs_audit.ts` 与 `node compiler/tools/spec_audit.ts` 退出码均为 `0`。
2. **新增回归、Fuzz 与撤回变异**：
   - 5 项缺陷（`D458`、`D460`/`AF6`、`D453`、`D463`、`D464`）+ `h05_inv_pub` 全部补齐正式双后端/静态回归锁；
   - 执行本批次新种子 fuzz（种子区间见 `docs/orchestrator/batches/B-20261211-std-bugfix-2/fuzz_seeds.json`：`[998320000, 998321000]`）并逐项做撤回变异验证所有关键修复均被回归锁击杀。
3. **台账与文档闭环**：
   - `docs/ledger/compiler.md` 中 `D458`、`D460`、`D453`、`D463`、`D464` 与 `docs/ledger/ai_friction.md` 中 `AF6` 按只追加规则更新状态轨迹；
   - 任务日志 `docs/log/tasks/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md` 逐项标明“根本解决 / 临时补丁”并只报实测数字；
   - 完成后在本文末追加“完成情况汇总”（实施方只写到“自检通过，待独立验收”）。

---

## 完成情况汇总

- **状态**：🔎 自检通过，待独立验收
- **实施方**：`agy-code`（2026-12-11）
- **核心提交**：
  - `0c733c44`：第 0 步触点扫描、设计卡与 `impact-predict`（`47e1fe7f` 核对 `PASS_WITH_NOTES`）
  - `f957055c`：5 项根本修复（`D458`、`D460`/`AF6`、`D453`、`D463`、`D464`）+ `decl_rules.ts` `E0507`/`E0508` 形参改名连带小修 + `h05_inv_pub` 回归锁与全部新增语料/单测
  - `8ba890e6`：补齐无 `declKey` 内存单检 `std.mem.*` 路径并将 `E0504-P4/P5` 改为零参可执行正例
- **完成项（全部为根本解决，零临时补丁，且全部落实 12 条第 0 步核对补充）**：
  1. **`D458`**：`compiler/src/module/package.ts` 补齐 `visMap` 短键匹配（`relDirDotted` 仅限 `mod`/`pkg` 门面）、`effectiveMemberVis` 整模块 `pub import` 子模块名登记，并统一 `checkImportEdgeVisibility` 覆盖无清单 `std` 边与有清单全量边；新增 `E0504-N4..N10`/`P4..P6` 与 `flow_summary_tests.ts` `T64`。
  2. **`D460` / `AF6`**：`compiler/src/verify/ownership/flow.ts` 实现模块内调用图 Tarjan SCC 逆拓扑序 + 四字段单调最小不动点 + 完整干跑回滚 + 上限回退 `FlowContract`，并细化 `E0203` 签名契约回退 `fixRecipe`；新增 `E0203-P18`/`N86`/`N87` 与 `flow_summary_tests.ts` `T65`/`T66`（含 D236 覆盖转移与 `maxSccIters: 0` 回退测试）。
  3. **`D453`**：`compiler/src/verify/borrow_cfg/{ir,build,types}.ts` 与 `verify/ownership/{call,origin}.ts` 统一按 `declKey` 与 `STD_MEM_{SWAP,REPLACE,TAKE}_KEY` 解析自由函数签名并删除四处裸名/末段回退；新增 `E0106-P31`/`P32` 与 `flow_summary_tests.ts` `T67`。
  4. **`D463`**：`compiler/src/backend/js/gen.ts` 将 `gpPlain` `IdentExpr` 函数值与 `this.contracts` 查表统一切换至 `declKey` / `FnInfo.key`，删除 `declKey` 非空时裸名回退；新增 `std_bugfix_2_tests.ts` 用例 1–2（双后端覆盖 `std.slice` 私有助手、`.jni` 测试助手与用户包跨模块/泛型函数值）。
  5. **`D464` + 连带小修**：中立层 `compiler/src/sema/type_subst.ts` 统一 `resolveEffectiveFnContracts` / `rebindTraitContractExpr` / `mergeTraitDeclContracts`（含抽象 `Self` 过期 `ext: "package"` 剥离），接入 `backend/js/gen.ts`（`emitMethodAndOp` 直传 `traitDecl`/`traitMember`）、`backend/lower/mono.ts`（含 `crossModCalledFnKeys` 跨 TU 私有助手链接）、`backend/c99/{context,emit_stmt}.ts`（`fnState.contracts` 保障 `old(...)` 身份一致）与 `decl_rules.ts` `E0507`/`E0508` 改名比较；新增 `std_bugfix_2_tests.ts` 用例 3–8 与 `E0507-P8`/`N2`、`E0508-N2`，并实跑 `library/std/slice/mod.jni` 双后端 `jenny_test` 全绿（`rotate_left` 违例移至 `slice/mod.jni`）。
  6. **`h05_inv_pub` 回归锁**：新增 `std_bugfix_2_tests.ts` 用例 9（接入 `E49` T18），并勾选 `docs/plan/todo.md` 对应项。
  7. **台账闭环**：更新 `docs/ledger/compiler.md`（`D453`/`D458`/`D460`/`D463`/`D464` → 已修待验收关闭；按第 0 步核对补充 #1 领号新登记 `D465` 空块盖章契约待裁定 + C99 虚表空块 `impl` 缺口）与 `docs/ledger/ai_friction.md`（`AF6` → 已修待验收关闭）。
- **提交态实测门禁（`8ba890e6`）**：
  - `node tools/orchestrator.ts verify`：**通过**（`regress` **50 / 50**，`--catalog` 一致，`impact_scan` 0 预测外变化，`patch_census` `S=100(+2) F=42(+1) T=5 R=214 W=163(+2) K=32 G=13`，耗时 920.4s，已由主控入账）
  - 批次新种子 Fuzz（`seed=998320000`，登记于 `docs/orchestrator/batches/B-20261211-std-bugfix-2/fuzz_seeds.json`）：`--n 3000`，变异体 2072，接受 288，**健全性缺陷 0（内存）/ 0（类型）、审计缺陷 0**
  - 隔离导出副本撤回变异：**7 / 7 全部击杀**（`M1` D458、`M2` D460、`M3a`/`M3b` D453、`M4` D463、`M5` D464、`M6` `h05_inv_pub`）
  - `library/std/slice/mod.jni` 双后端蓝图测试：`jrt` 1/1 通过，C99 全通过且 `auditLiveAllocs = 0`
  - 详细 FC-1～FC-16 行号表与核对说明见 [`docs/log/tasks/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md`](../log/tasks/T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig.md) §8。

## 第 0 步核对补充（claude-acceptance，2026-12-11）

以下为第 0 步核对的工程/验证补充，实施时一并落实（不再折返重写第 0 步）；若其中任一条与现行规范明文或基线行为冲突（疑似新增未裁定语义规则），不得照改，须立即停下报 NEED_HUMAN 请用户裁定：

- 【确认项 1·空块盖章边界】同意本单不处理。交接单任务 5 列出的覆盖面只有带方法体的 impl、无体 impl 桩配对 .jn 和默认方法，排除空块盖章不算缩小用户确认的范围。但 R03 §1.4 第 2、3 条意味着空块盖章也应织入 Trait 契约；如果织进固有方法，直接调用固有方法时是否也要检查，规范没写清楚。实施方需在 docs/ledger/compiler.md 新登记一条：空块盖章 impl 的 Trait 契约织入待裁定，加上 C99 虚表在空块 impl 下找不到固有方法的既有缺口（lower/mono.ts 约 1326 行）。同时写进设计卡“不改什么”和日志“需留意事项”。
- 【确认项 2·decl_rules.ts 连带小修】同意纳入，满足 implementation_sop §4.3 四项门槛。要求：E0507 和 E0508 两处比较都用同一个 rebindTraitContractExpr 按位置重绑定形参名。回归至少锁三条：改名后写更弱的 requires 不再报 E0507；改名后写更强的 requires（例如 trait 是 i >= 0，impl 是 idx >= 1）仍报 E0507；改名后 ensures 可证明更弱时报 E0508。存量语料因此新增 E0508 的，要补进 impact-predict。
- 【确认项 3·门禁档位】以 implementation_sop.md §5 为准：实施阶段 G4 只跑 node tools/orchestrator.ts verify（全量 regress 加 --catalog 加 preflight），不跑 --full。交接单里的 spec_corpus --cross-check 就是 --full 里的 E16x 语料交叉校验，由验收线跑：常规单跑 regress --full --fast。若实施中新增或修改了模块级跨调用可变状态（设计卡承诺不会），实施方要改跑 regress --full 并在日志写明。
- 【D458·FC-1】visMap 里的目录键 relDirDotted 只能用于目录门面文件（stem 是 mod 或 pkg 的文件），同目录下的兄弟文件（如 slice/ops.jni）绝不能继承目录短键的 vis。剥前缀也只剥 `${pkgName}.`。补一条反例：用户包清单只写短键 a = { vis = "pub" }，a/mod.jni 对外可见，但没登记的 a/b.jni 仍是 pkg，跨包导入报 E0504。再补一条用户包目录模块用短键的正例。
- 【D458·收窄成员判定的防漏】成员判定改成 v !== undefined && v !== "pub" 之后，要锁住“用成员导入写法引入 pkg 子模块”这条路不能绕过封装：无清单单文件和有清单外部包两种场景下，import std.slice.{ops}/{search}/{sort} 都必须报错（resolver 报 E0347 或本处报 E0504 都可以，但不能零诊断）。同时锁住 import std.{io} 零诊断、import std.io.{nope} 只报 E0347。
- 【D460·D236 覆盖转移】E0207-N55、N56、P19 原来锁的是前向引用回退签名契约时的 D236 口径（viewTp 须含 sig.typeParams）。修复后它们走 FlowImpl，需要：① 实测这三条的预期是否不变，变了就补进 impact-predict；② 在仍然回退签名契约的路径上（函数值、T: Trait 约束调用，或只有 .jni 没有 .jn 的外部声明）补一条等价的 D236 回归，保证撤回 flowContractEdges 里的 typeParams 处理时仍然会红。
- 【D460·探针维度】在设计卡 §6 的基础上再补几类：impl 方法前向调用后面声明的方法（含跨 impl 块）；jenny_test 测试块调用定义在后面的助手函数；闭包体内的前向调用；跨模块 FlowImpl 注入回归（导入函数只从两个视图形参中的一个返回视图，调用方只冻结那一个形参），确认 calleeKey 改成按声明身份取键后，跨模块的 FlowImpl 仍能命中，不会退回签名契约造成新的误报。SCC 到上限没收敛时回退签名契约的分支，尽量用可注入的小上限做一条单元测试锁住；做不到就在日志写明不可达的理由。
- 【D460·干跑回滚完整性】干跑回滚的清单要逐项核对 OwnershipLedger、OwnershipState 和 skip_audit 的全部可写字段。设计卡已列 diagnostics、unknownSites、dropFacts、gcViewReported、skip、armOrg，还要确认 dropLog、tmps、stack、loops、closureBoundary、callReserve、stmtHooks、fences 每轮都会在 checkFn 入口重置，或者也纳入回滚，G4 时回填行号。
- 【D453】去掉裸名回退以后，在没有 resolver 的单元测试路径上，签名只查本模块 headKey；opaque 路径查不到签名时，确认调用模态检查是如实跳过并计入 unknownSites（或者保持原来的失败关闭行为），而不是静默放行一个实际应报 E0106 的同模块调用。在设计卡 FC-9 里写明这个分支怎么处理。
- 【D464·探针维度】再补几类：跨模块 Trait（Trait 在模块 A，契约里调用 A 的私有助手函数；impl 在模块 B）的 jrt 和 C99 双后端运行，并验证 C99 链接时不缺符号；Trait 契约里带 old(...) 和 result，且 impl 返回 Result 时只在 ok 分支检查 ensures；按 delegate 合成的 impl 方法契约口径保持现状，并在日志写明。另外对 library/std/slice 的 jenny_test 块在 jrt 和 C99 各实跑一遍，并跑 E50，把运行期行为变化（例如违例报告位置移到 mod.jni）如实写进日志。
- 【D464·jrt 接线】emitFn 目前不知道当前方法实现的是哪个 Trait 成员，这个信息只在 emitMethodAndOp 的 traitMember 参数上。接入 resolveEffectiveFnContracts 时，要把 traitMember 和 implDecl 从唯一来源一路传下来，不要在 emitFn 里按名字重新查 Trait 成员（违反 D443 的唯一入口纪律）。C99 的 emit_stmt.ts 有入口约 1899 行和 emitEnsuresChecks 约 1626 行两个调用点，都要改成读 fnState.contracts。
- 【fuzz 号段】以 docs/orchestrator/batches/B-20261211-std-bugfix-2/fuzz_seeds.json 的 seed_range 为准，首号取 998320000，追加 allocations 时写明 phase。

## 验收结论

- **结论：** 已验收
- **验收方**：`claude-acceptance`（2026-12-12，编排模式 `ACCEPTING`，`PASS_WITH_NOTES`）；报告 [`2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance.md`](../tests/2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance.md)，留出探针 [`2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance_probes/`](../tests/2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance_probes/)
- **门禁（主控实测）**：`regress --full --fast` 50/50（含 `E16x` 交叉校验差异 0）、`--catalog` 一致、`impact_scan` 预测外 0、新种子 fuzz `998320001` / `998320002`（`--gc-fault`）健全性缺陷全 0、`patch_census` `S+2 F+1 W+2`（均来自 `D460` 调用图完整遍历，非形状特判）
- **修法性质**：`D458`、`D460`/`AF6`、`D453`、`D463`、`D464` 与 `decl_rules.ts` 连带小修均为**根本解决**；`h05_inv_pub` 回归锁到位；临时补丁 0
- **撤回变异**：验收线独立 6 刀（SCC 上限置 0、不动点提前收敛、丢 Trait `ensures`、形参改名表置空、目录短键不限门面、删跨 TU 链接放行）全部击杀
- **留出探针**：21 组五维探针（本地 / 成员导入 / 模块限定 / 同名异源 / 配对 `.jni`）全部符合预期；成对同构探针发现类型层既有误拒，新登记 [`D467`](../ledger/compiler.md#d467)（基线既有、根因独立，不计入本单）
- **台账收尾**：`D453`、`D458`、`D460`、`D463`、`D464`（`compiler.md`）与 `AF6`（`ai_friction.md`）追加“已验收（根本）”并更新总览状态；`D465` 仍开放待裁定；`docs/plan/todo.md` `h05_inv_pub` 条目补注验收
