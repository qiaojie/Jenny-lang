# 任务交接单：`T-20261218-front-r2b-phase3-derived-tables`（前端重构 `R2b`：Phase 3 五步顺序、毒化模块、`TestUnit`、内存 `.jnsum` v3 派生表与关闭 `D500`）

- **任务 ID**：`T-20261218-front-r2b-phase3-derived-tables`
- **所属批次**：`B-20261218-front-r2-two-phase-ast`（Wave 2 第 2 单 `R2b`，依赖 `T-20261218-front-r2a-canonical-module-q5-q8`，前置 `R2c`）
- **来自 / 交给**：`agy-design`（起草） → `agy-code`（实施） → `claude-acceptance`（独立验收）
- **优先级**：P0（打通 Phase 3 拓扑序单向派生表，为 `R2c` 与 `R3` `S3-Spin-4` 铺平底座）
- **基线分支**：`develop`（须以 `--base develop` 对照）
- **结构设计卡**：**必填（`step0_required: true`）**——涉及 `sema/check.ts` 核心管线重写、毒化模块状态机、`EffectSummary` 稳定键与显式开放标记改造、`.jnsum` v3 Schema 与 `ComptimeFnTable` 私有闭包设计，开工前须先交第 0 步设计卡过审
- **必读与权威依据**：
  - 总计划：[`docs/plan/2026-12-16_frontend_decl_unification_refactor_plan.md`](../plan/2026-12-16_frontend_decl_unification_refactor_plan.md)（§2.2、§2.3 Phase 3、§2.4、§4.2 `.jnsum` v3 与 `EffectSummary` 字段清单、§5 `R2b`）
  - 关联台账：[`docs/ledger/compiler.md`](../ledger/compiler.md)（`D500`，以及顺手评估 `D501`）
  - 探针复现：`docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs`（`H07`、`H08`、`H10`–`H20`）
  - 工程规范：[`docs/rules/implementation_sop.md`](../rules/implementation_sop.md)、[`docs/rules/compiler_architecture_guide.md`](../rules/compiler_architecture_guide.md)

---

## 开跑前待用户确认

- [ ] **等待前置清债单 [`T-20261219-front-r2p-impl-provider-table`](./T-20261219-front-r2p-impl-provider-table.md)（批次 `B-20261219-front-r2p-impl-provider-table`，按 2026-12-19 用户拍板 P5 = A 独立前置）验收合入 `develop`**：`R2p` 完成 `ImplProviderTable` 生产与 5 层消费全切换（P1–P4 闭环、`E43` 覆盖判定单文件守卫生效）并合入 `develop` 后，由用户勾选本项并 `decide --choice A` 放行 `R2b`。

---

## 1. 背景与目标

`R2a` 已建立 Phase 1（100% 纯 `.jni` `GlobalDeclTable`）与 Phase 2（唯一权威合并 `CanonicalModule`）。本单（`R2b`）重构 **Phase 3 语义分析主干**：
1. 确立 **全部已装载模块按依赖 DAG 拓扑序**执行的五步顺序：① 名字解析 + `decl_check` 第 1 轮（含 `.jni` 顶层 `const` 与跨模块 `const fn` 求值）→ ② 预留纺纱扩展点（`R3` 接入）→ ③ 有展开时重跑解析 + `decl_check` 第 2 轮 → ④ 所有权与效果分析 → ⑤ 登记本模块只读派生表；
2. 以显式 **4 类毒化模块状态**（解析失败 / 配对校验失败 / 命中 `E0109` 门禁 / 处于 `E0502` 环中）取代 `sema/check.ts` 脆弱的 `withStampRollback` 补齐遍；
3. 将 `.jni` 中 `trait` 默认方法体随 `CanonicalModule` 统一纳入定义模块的 Phase 3，将 `jenny_test` 封装为独立 `TestUnit`（共享合并作用域，可见同模块私有项，不进 `GlobalDeclTable` 与 `.jnsum`）；
4. 落地内存态只读派生表 **`ModuleSummaryTable`**（`.jnsum` v3 Schema：`FlowImpl` 改用 `declKey` + 规范 `impl` 键 + 形参序号令牌；`EffectSummary` 打破闭世界 `FnDecl` 对象键，改用稳定键 + 显式开放/未知标记 + 修复 `effect_inferencer.ts:1872, 1929` 的 16/64 轮不报错上限）与 **`ComptimeFnTable`**（分 `exports` 与私有传递闭包 `closure`）；
5. 顺手根治并关闭 **`D500`**（`verify/spec_purity.ts#effectTagsOf` 统一按 `CanonicalModule` 声明身份查效果集且查不到失败关闭，使 `H07` 双入口均报 `E0801`）。

---

## 2. 要做什么（严格按 `第 0 步设计卡 → plan → log → tests`）

### 2.1 Phase 3 五步主干与毒化模块机制（`compiler/src/sema/check.ts`）
1. **按 DAG 拓扑序遍历全部已装载模块**（不只限导入闭包，取代旧补齐遍），彻底删除 `withStampRollback` 补齐遍与 `check.ts:341-373` 按位置对齐两棵树的逻辑；
2. **定义 4 类毒化模块状态**（`parse_error` / `pair_error` / `gated` / `cyclic`）：毒化模块不向后传递伪诊断，统一登记保守摘要（`FlowContract` + 开放效果标记 + `status = "reported" | "gated"`），确保析构事实与 `W0309` 准确无误；
3. **统一 `trait` 默认方法体与 `jenny_test`**：
   - `trait` 默认方法体不再单独另跑一遍，直接随 `CanonicalModule` 在定义模块 Phase 3 同步完成定型、所有权与效果分析（为 `R3` 纺纱自动覆盖铺路）；
   - `jenny_test` 围栏封装为模块上的独立 `TestUnit`，共享合并后的模块作用域（可见同模块私有项与完整效果集，保持 `H10`–`H20` 全绿），绝不写入 `GlobalDeclTable` 与 `ModuleSummaryTable`。
4. **明确预留 Phase 3 第 ② 步纺纱钩子接口与 `ImplProviderTable` 衔接**：预留 `SpinWeaveHook` + `SpinTemplateTable` 两层接口（`exports` + 私有 `closure` 含 `declRefs` 与别名视图）供 `R3` 零侵入接入；同时按 [`2026-12-19_impl_provider_table_design.md`](../plan/2026-12-19_impl_provider_table_design.md) §3.4，确保第 ③ 步（有纺纱展开新 `impl` 时）之后、第 ④ 步之前重算/刷新 `ImplProviderTable`，第 ④ 步之后保持只读，毒化模块的提供者条目自动标为 `status: "reported"`。

### 2.2 内存派生表与 `.jnsum` v3 稳定化
1. **`compiler/src/verify/flow_summary.ts` 升级 `.jnsum` v3 Schema（内存表 + JSON 序列化/反序列化，本单不接通磁盘缓存）**：
   - 按计划 §4.2 落齐封闭失效指纹结构（`schemaVersion = 3`、`compilerVersion`、`.jni` 哈希、裁剪后 `.jn` 哈希、直接依赖摘要哈希、目标配置、`gc_policy`、`build_profile` 含 `test`、关联 Trait 包 `allow_effects` 指纹），并纳入 `R2p` 落地的 `ImplProviderTable` 键级模块切片（纯键无 AST 引用，随 `.jnsum` v3 往返校验），**修复现行 `flow_summary.ts:157-158` 遇到非法/缺失字段静默回退缺省值的缺陷（一律失败关闭拒绝）**；
   - **`FlowImpl` 稳定化**：函数键改为 `declKey` + 规范 `impl` 键（换入口不变，修复 M15）；摘要令牌改用**形参序号**（修复 M14 `sigKey` 改名失配）。
2. **`compiler/src/verify/effect_inferencer.ts` 稳定键与显式开放标记**：
   - 按计划 §4.2 字段清单将 `EffectSummary` 从 `FnDecl` 对象键迁移至稳定键，产出可序列化的模块摘要（能力标签、域局部标签、按形参序号编码的 `boundCalls`/`setCalls`、`dropCalls`/`typeDropEff` 及泛型钩子条件、析构提供包、标准库标签来源、`mask [Unsafe]` 授权点、诊断引入点、**显式开放/未知标记**由调用方展开或取 Trait 定义包授权上界；原始 σ `dropFacts` 仅限模块内使用）；
   - **修复 16 轮与 64 轮硬上限到顶静默截断（M16）**：先写复现探针，改为迭代至收敛或触顶失败关闭。
3. **`ComptimeFnTable` 两层结构**：
   - 每个模块 Phase 3 完成后向 `ComptimeFnTable` 登记 `exports`（`pub`/`pkg const fn` 合并后体）+ `closure`（内部可达的私有 helper、`const`、`struct`、`enum`、显式 `Eq` 与 const 方法）；`ConstEval` 消费 `exports + closure`，下游名字解析严禁可见 `closure`。

### 2.3 关闭 `D500` 与专项验收门禁
1. **`compiler/src/verify/spec_purity.ts` 根治 `D500`**：`effectTagsOf` 统一按 `CanonicalModule` 声明身份（`declKey`）查询效果集，查不到时失败关闭而非按“无记录”放行；验证 `docs/tests/2026-12-16_front_r1_1_probes/run_probes.mjs` 中 **`H07` 两个入口均报 `E0801`**（同时 `H01`–`H20` 零回退），并补入常驻规范语料（顺手核查 `D501` 是否能低风险一并根治，若独立复杂则保持单列不勉强扩单）；
2. **新增三项核心架构自检**：
   - **确定性对拍**：同一多模块包换不同入口文件、换模块扫描顺序、换并发度，产出的诊断、`FlowImpl` 稳定键与 `EffectSummary` 完全一致；
   - **`.jnsum` v3 往返与篡改/损坏失败关闭单测**（含 `build_profile = "test"`、非法字段拒收、形参改名令牌稳定）；
   - **资源实测**：在本机 2 核 / 3.8 GiB 内存环境下实测全量 `regress` 耗时与峰值内存，记入任务日志。
3. 更新 [`docs/ledger/compiler.md`](../ledger/compiler.md)：将 `D500` 标为 `待验收` 并追加状态轨迹。

---

## 3. 不做什么（范围边界）

- **不在本单接通磁盘 `.jnsum` 文件读写与增量缓存**（留给 `R2d`，排在 `R3` 之后）；
- **不在本单清理后端（`jrt`/`C99`/`mono`）与 `fv/` 的 `.jni` 回查或删除 `resolveEffectiveFnContracts` 双侧合取**（留给 `R2c` 集中清理并关闭 `D493`）；
- 不提前移植 `S3-Spin-4` 的 `spin_weaver.ts` 实现（留给 `R3`，本单仅预留清晰钩子接口）。

---

## 4. 完成标准（实施方提交态实测）

1. 第 0 步设计卡经独立核对过审；
2. `cd compiler && npm run typecheck`（`E19` 0 错误）；
3. `cd compiler && node tools/regress.ts` 全量常驻门禁 52/52 全绿 + `--catalog` 一致；
4. `node tools/formal_check.ts`（及 `E51`/`E52`）全绿；
5. 确定性单测、`.jnsum` v3 Schema 失败关闭单测、`H07`（`D500`）双入口 `E0801` 与撤回变异 100% 击杀；
6. 本机 3.8 GiB 内存下全量回归耗时与峰值内存实测写入任务日志；
7. `node compiler/tools/docs_audit.ts` 退出码 `0`、`patch_census` 记入日志；
8. `node tools/preflight.ts --task T-20261218-front-r2b-phase3-derived-tables --base develop` 退出码 `0`；
9. 补全任务日志与本交接单末尾 `## 完成情况汇总`。
