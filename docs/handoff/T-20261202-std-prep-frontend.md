# T-20261202-std-prep-frontend：`std` Phase 1.1 前端清障（`Std-Prep-Frontend`）—— 根治 `D339`（`WHITE_BOX` 收紧与 `std.*` 效果边）与 `D340`（配对双固有 `impl` ICE、门面私有导入隔离与 `std.mem` 测试段）

- **来自 / 交给：** agy-code（起草）→ agy-code（`gemini-4-neon-high`）→ claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 [`B-20261202-std-prep-frontend`](../orchestrator/batches/B-20261202-std-prep-frontend/plan.md)，一单，无批内依赖，**带第 0 步（`step0_required: true`）**。亦可在本地独立 worktree 手动执行后交独立验收。
- **所属计划与提案：** [`2026-11-28_phase1_std_construction_plan.md`](../plan/archive/2026-11-28_phase1_std_construction_plan.md) §3.2 门禁 G2 `Std-Prep-Frontend`；落实已拍板提案 [`P-36 v2`](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)（附录 D：`P36-Q1`、`P36-Q4`、`P36-Q7`、`P36-Q9 = A`）的前置静态清障部分。
- **防撞车边界：** 本单**完全不修改 `compiler/runtime/*`（`jrt.ts`、`gc_rt.ts`、`arena_rt.ts`）与 `library/builtin/*.jni`**，因此可与轨 B [`B-20261201-jrt-profiler-a1`](../orchestrator/batches/B-20261201-jrt-profiler-a1/plan.md) 及主线 `S2.8` **零冲突并行执行**；建议抢在重构 `verify/decl_check/` 全目录的切片 C（`C-2`/`C-3`）之前合入。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261202-std-prep-frontend`（起点须已含 `P-36`/`P-37` 拍板提交与 `D133` 合入提交 `6f53a97c`）。
- **工作位置：** 独立 worktree，不碰主工作区。
- **结构设计卡：** 不单独交；由第 0 步在任务日志开头完成实时 `HEAD` 触点核对与影响面预测。
- **规范变更级别：** A 级已拍板提案分步落地（仅同步本单对应的 [`next/02 §5.1`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) 第 8 行与 [`core/04 §5.2`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) 局部条文；`surface/03` 全卷架构更新留标准库模块落地单）。
- **落地的提案：** [`P-36`](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) §7.1–§7.2 Step 0a（部分落地，不改 `P-36` 整体状态为已完成，在状态行或台账补记 Step 0a 进度即可）。
- **台账：** 关闭 [`D339`](../ledger/compiler.md#d339)、[`D340`](../ledger/compiler.md#d340)。

## 用户已定（2026-12-02 `P-36` 附录 D 拍板结论）

1. **`WHITE_BOX` 收紧至仅内建 `Vec` 与 `SlotBuf`（`P36-Q9 = A`，关 `D339` 前半）**：
   - 将 `"VecDeque"`、`"HashMap"`、`"LruCache"` 从 [`next/02_concurrency_and_fiber.md`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) §5.1 第 8 行与 [`predicates.ts`](../../compiler/src/sema/predicates.ts) `WHITE_BOX`（以及同步消费 `WHITE_BOX` 或硬编码这三名的前端/降级层：`gc_typeinfo.ts`、`gc_guards.ts`、`arena_elide.ts`）移除；
   - 确保只有真正的内建 `Vec` / `SlotBuf`（未被本模块同名用户 `struct` 遮蔽）走白盒规则，纯 `.jn` 标准库容器（`VecDeque`、`HashMap`、`LruCache`）一律走第 6 行普通 `struct` 字段递归归纳（既封死含 `handle(own)` 的 `struct LruCache` 误判 `Send = yes`，又消除未来 `HashMap<K, gc V>` 落入 `gc_typeinfo` `whitebox("HashMap")` 撞上 `gc_rt.ts:2047` 未实现断言的隐患！）。
2. **`effect_inferencer.ts` 打通非 `STD_TAGS` 的 `std.*` 模块调用边（`P36-Q7 = a`，关 `D339` 后半）**：
   - 在 [`effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts) `aliasTable`（`:79-103`）中：当 `e.stdTag !== null` 且命中 `STD_TAGS`（`net`/`fs`/`env`/`proc`/`process`/`io`）且目标模块仅为无体桩或需维持 Stage 1 宿主标签时保留原有 `{ kind: "std", tag }`，**但当 `STD_TAGS.get(e.stdTag) === undefined` 且 `e.target !== null` 时，绝不得直接 `continue` 丢弃！必须继续落入下方的 `{ kind: "mod", module: e.target }` / `{ kind: "member", module: e.target, name: n }` 分支**，使 `std.mem`、`std.math`、`std.cmp`、`std.collections`、`std.time` 等模块按真实函数体与调用图精确传导能力标签与域局部事实（`AllocHandle` / `AllocGC` / `IO` 等），保障 `std.time.Duration` 恒为 $\varepsilon = \emptyset$；
   - 同步清理 [`library/std/Tapestry.toml`](../../library/std/Tapestry.toml) 中非规范的 `"Alloc"` / `"Panic"`，对齐规范 6 能力标签（`["IO", "FileSystem", "Net", "Env", "Process", "Unsafe"]`）。
3. **配对 `.jni`+`.jn` 双固有 `impl` 规范化实体键、门面私有 `import` 隔离与 `std.mem` 测试段修复（`P36-Q1` & `P36-Q4`，关 `D340`）**：
   - **配对双固有 `impl` 实体键（`D340` #1）**：当同一模块 `.jni` 与 `.jn` 声明多个同目标模式但泛型形参约束不同的固有 `impl` 块（如 `impl<K: NonView + Eq + Hash, V: NonView> HashMap<K, V>` 与 `impl<K: NonView + Eq + Hash, V: NonView + Clone> HashMap<K, V>`）时，配对键与代码生成实体键必须包含**按形参位置归一、约束集合展开去重排序后的规范化约束签名**，且在 [`surface_ast.ts`](../../compiler/src/frontend/surface_ast.ts) `implEntityKey`（供 `package.ts` `mergePairedAst`、[`decl_index.ts:377`](../../compiler/src/verify/decl_check/decl_index.ts) `pairKeyOf` 共用）与 [`decl_index.ts`](../../compiler/src/verify/decl_check/decl_index.ts) `implIdOf` / [`gen.ts:1812`](../../compiler/src/backend/js/gen.ts) `implInfoOf` 保持同一键语义——**同时严守 `E0114` 配对签名校验不退化**（若 `.jni` 与 `.jn` 对同一个方法写出不一致的 `impl` 约束，仍必须准确报 `E0114` 拦截，绝不可因键不同而静默当成两个独立块放过！）；
   - **私有 `import` `Trait impl` 跨包隔离（`D340` #2）**：门面模块 `mod.jn` 中的私有 `import sub` 不得把未经 `mod.jni` `pub import` 重导出的子模块内部私有扩展 `Trait impl` 泄漏给仅 `import pkg.mod` 的外部包调用点；
   - **`library/std/mem/mod.jni` 测试段修复（`D340` #3）**：查明并根治下游包 `import std.mem` 后运行 `jenny run` 时，`library/std/mem/mod.jni` 的 `jenny_test` 块内裸调 `swap(mut a, mut b)` 缺少 `e.inst` 导致 `gen.ts` 报 `unrunnable` 的根因（同时确保 `node compiler/src/jenny.ts run library/std/mem/mod.jni` 与下游导入包 `jenny run` 均 0 诊断通过）。

## 0. 第 0 步（写在任务日志开头，核对线放行后编码）

1. **实时 `HEAD` 触点全量核对**：
   - `git grep -nE 'WHITE_BOX|VecDeque|HashMap|LruCache' compiler/src/ compiler/tests/`：核实 `predicates.ts`、`gc_typeinfo.ts`、`gc_guards.ts`、`arena_elide.ts` 及现有单测 `gc_lower_tests.ts`（`:778, 787, 898, 903`）、`predicates/run_tests.ts`（`:331`）的全部引用点，给出将上述单测中未声明的裸 `"HashMap"`/`"VecDeque"`/`"LruCache"` 改为显式声明真实 `struct HashMap<K, V> { slots: SlotBuf<(K, V)> }`（测试真实聚合归纳与降级）的精确方案，并确认完全不碰 `compiler/runtime/*`；
   - `git grep -n 'implEntityKey' compiler/src/`：逐处核查 `package.ts`、`decl_index.ts`、`blueprint_signature.ts`、`syntax_checker.ts`、`gen.ts`，写出在区分合法双固有 `impl`（`r09c`）的同时 100% 保住 `.jni`/`.jn` 同名方法 `impl` 约束失配报 `E0114` 的精确匹配规则（注意约束别名如 `type EH = Eq + Hash` 或 `Ord` 隐含 `Eq` 在配对键上的归一边界）；
   - 核查 `collectImportedModules` / `decl_index.ts` 中跨包可见 `ImplDecl` 的收集条件（为何 `r01c_private_import_leak` 会把 `.jn` 私有导入子模块的 `Trait impl` 暴露给外部包，而合法 `pub import` 门面导出仍须 100% 畅通）；
   - 核查 `check_file.ts` / `run.ts` 对被导入依赖模块 `.jni` 内 `BlueprintTestBlock` 的检查与编译范围（为何 `r11c_lru_take_run` 中 `std/mem/mod.jni` 的 `jenny_test` 被送进 `gen.ts` 却未跑 `decl_check` 写入 `e.inst`，或依赖包的 `jenny_test` 是否本就不应随下游包的 `jenny run` 执行！给出根因判断：若依赖模块的 `jenny_test` 被意外编入了下游测试列表，或漏跑了检查，按规范确定根本修法）。
2. **影响面预测（`impact-predict`）**：跑全仓预扫确认存量 `spec_corpus` 0 意外变化；列出新增/修改的单测清单；`## 待用户裁定项` 若为空写“无”。

## 1. 必读

- 提案与台账：[`P-36 v2`](../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) §1.1、§3.1、§7.1、附录 A/C/D；[`compiler.md`](../ledger/compiler.md) `#d339`、`#d340`。
- 归档复现探针：[`docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/p36/`](../design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/README.md)（`r11b_lru_clean`、`r17_effect_std_probe.mjs`、`r09c_dual_inherent_final`、`r01c_private_import_leak`、`r11c_lru_take_run`）。
- 规范与源码：[`next/02 §5.1`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)、[`core/04 §5.1–§5.2`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)、[`predicates.ts`](../../compiler/src/sema/predicates.ts)、[`effect_inferencer.ts`](../../compiler/src/verify/effect_inferencer.ts)、[`surface_ast.ts`](../../compiler/src/frontend/surface_ast.ts)、[`package.ts`](../../compiler/src/module/package.ts)、[`blueprint_signature.ts`](../../compiler/src/frontend/blueprint_signature.ts)、[`decl_index.ts`](../../compiler/src/verify/decl_check/decl_index.ts)、[`gen.ts`](../../compiler/src/backend/js/gen.ts)、[`library/std/Tapestry.toml`](../../library/std/Tapestry.toml)。

## 2. 要做什么

1. **规范同批更新**：
   - 更新 [`next/02_concurrency_and_fiber.md`](../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md) §5.1 判定表第 8 行：收紧为“内建白盒容器：`Vec<T>`、`SlotBuf<T>`”，注明标准库容器（`VecDeque`、`HashMap`、`LruCache`）按第 6 行普通 `struct` 字段归纳；
   - 在 [`core/04_errors_and_effects.md`](../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md) §5.2 补一句澄清：标准库中纯计算模块与混合模块内的纯值类型/函数（如 `std.mem`、`std.math`、`std.time.Duration`）按真实调用图推导为 $\varepsilon = \emptyset$，仅实际调用宿主系统原语的入口携带对应能力标签。
2. **根治 `D339`**：
   - 在 `predicates.ts` 将 `WHITE_BOX` 收紧为 `new Set(["Vec", "SlotBuf"])` 并校验未被用户同名类型遮蔽；同步清理 `gc_typeinfo.ts`、`gc_guards.ts`、`arena_elide.ts` 中对 `"VecDeque"`/`"HashMap"`/`"LruCache"` 的白盒硬编码，更新 `gc_lower_tests.ts` 与 `predicates/run_tests.ts` 对应断言；
   - 修复 `effect_inferencer.ts` `aliasTable` 非 `STD_TAGS` 的 `std.*` 模块边与成员边传导；同步清理 `library/std/Tapestry.toml` 的 `allow_effects`。
3. **根治 `D340`（及构造字面量尾逗号诊断提示优化，若顺手只需数行）**：
   - 统一 `surface_ast.ts` / `package.ts` / `decl_index.ts` / `blueprint_signature.ts` / `gen.ts` 对同目标多固有 `impl` 块的规范化约束键处理（既跑通 `r09c` 双固有 `impl` 的 `check` + `run`，又守住 `.jni`/`.jn` 同名方法约束不一致报 `E0114`）；
   - 修复跨包模块导入中门面 `.jn` 私有 `import` 子模块的 `Trait impl` 泄漏（`r01c` 外部包未导入子模块且门面未 `pub import` 时须报 `E0339`；门面显式 `pub import` 时外部包点调用正常通过）；
   - 修复 `r11c` 下游导入 `std.mem` 后 `jenny run` 因 `library/std/mem/mod.jni` 测试段失败的问题；
   - 若解析器在结构体构造字面量或参数列表遇到多余/缺失分隔符时顺手可改进提示文案而不改任何接受/拒绝集合，可一并优化（否则留空不强求）。
4. **常驻语料与单测固化**：
   - 将红队探针 `r11b`（含 `handle(own)` 的 `struct LruCache` 跨线程 `Send` 必报 `E0704` + 用户同名伪造 `struct Vec { h: handle(own) i64 }` 必报 `E0704`）、`r17`（非 `STD_TAGS` 的 `std.*` 模块传导 `IO` / `AllocHandle` 与纯函数零污染）、`r09c`（配对 `.jni`+`.jn` 双固有 `impl` `get` + `with`/`modify` 端到端 `run` 通过 + 约束失配负例报 `E0114`）、`r01c`（私有 `import` 隔离负例 + `pub import` 门面正例）、`r11c`（导入 `std.mem` 执行 `jenny run` 通过）全部固化进 `compiler/tests/spec_corpus/` 或对应模块单测，并同步登记 `regression_catalog.md`。
5. **台账更新**：在 `compiler.md` 将 `D339`、`D340` 状态更新为“已修，待验收线关闭”并在卡片 `- **状态轨迹**：` 追加本单记录（严守只追加）。

## 3. 不做什么

- **严禁修改 `compiler/runtime/*`（`jrt.ts`、`gc_rt.ts`、`arena_rt.ts`）或 `library/builtin/*.jni`**（避免与 `JrtProfiler A1` 及 `Builtin-Prep` 冲突）。
- 不处理 `D341`（`[]T` / `[N]T` 扩展 Trait 分派归 `Builtin-Prep-3`）。
- 不处理 `D342`（控制流壳臂尾 `READ_MOVED` 另开独立小单）。
- 不手改 `formal/vectors/*.json`。

## 4. 需要停下来问（`NEED_HUMAN`）

- 第 0 步 `## 待用户裁定项` 非空，或发现存量已验收 `spec_corpus` 用例出现非预期接受/拒绝变化；
- 改动导致 `E42`（`formal_diff.ts`）失配且原因属于规范歧义。

## 5. 完成标准

1. **影响面与真值源**：`impact_scan` 在存量语料上 **0 预测外差异**；四个 `*-check` 零漂移；`E42`（`node tools/formal_diff.ts`）零失配。
2. **回归门禁**：`cd compiler && node tools/regress.ts` 全项通过，`--catalog` 一致；`npx tsc -p .` 与 `npm --prefix tools run typecheck` 0 错误（按实施 SOP §5 不要求实施方跑 `--full --with-cli`，由主控 PREFLIGHT 代跑）。
3. **新种子 `fuzz`**：从本批次 `docs/orchestrator/batches/B-20261202-std-prep-frontend/fuzz_seeds.json` 号段取未用种子并追加进 `allocations`（`phase: "IMPLEMENTING"`），运行 `node tools/fuzz.ts --n 3000 --seed <新种子> --show 0`，健全性缺陷 `0 / 0`。
4. **撤回变异（导出副本上做，每刀必红，记输出行）**：
   - **M1**：把 `"LruCache"` 加回 `predicates.ts` `WHITE_BOX`，确认新语料 `LruCache` 持 `handle(own)` 负例漏报 `E0704` 变红；
   - **M2**：恢复 `effect_inferencer.ts` `aliasTable` 对非 `STD_TAGS` `e.stdTag !== null` 直接 `continue`，确认 `std.*` 跨模块效果传导单测变红；
   - **M3**：撤回双固有 `impl` 规范化约束键（或撤回同名方法 `E0114` 跨块失配检查），确认 `r09c` 正例 ICE 或 `E0114` 负例漏报变红；
   - **M4**：撤回私有 `import` `Trait impl` 跨包隔离，确认 `r01c` 负例变红。
5. `node tools/preflight.ts --task T-20261202-std-prep-frontend --base origin/develop` 退出码 `0`。
6. **闭环**：补全任务日志（含第 0 步设计卡、修法性质独立自评、`## 需留意事项（告知）`、`## 流程摩擦`），在本交接单末尾追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 验收线核查要点（给 `claude-acceptance`）

- **越界核查**：确认 `git diff --name-only` 中 `compiler/runtime/` 与 `library/builtin/` 改动数为 **0**；
- **对抗留出探针**：
  1. 用户自定义同名 `struct Vec<T> { h: handle(own) T }` 或嵌套 `HashMap<i64, handle(own) Node>` 跨线程 `Send` 校验（必报 `E0704`），以及真实 `struct HashMap<i64, gc Node> { slots: SlotBuf<gc Node> }` 在 `jrt` GC 审计 `stress` 档下运行（0 崩溃、0 漏根）；
  2. 配对 `.jni`+`.jn` 中三组固有 `impl`（无约束、`T: Clone`、使用 `type EH = Eq + Hash` 约束别名）的方法调用与 `.jni`/`.jn` 故意写错约束时的 `E0114` 拦截；
  3. 三层模块 `pkgA`（门面 `mod.jni` 只 `pub import sub.{PubTrait}`，不导出 `PrivTrait`；`mod.jn` 私有 `import sub`）被外部 `pkgB` 导入时的可见性边界。
- **台账收尾**：验收通过时将 `D339`、`D340` 总览状态改为“已验收”并追加状态轨迹。

## 完成后

1. 全部改动提交到工作分支，主题带 `[agy-code]` 前缀，尾标连写 `Agent: agy-code`、`Task: T-20261202-std-prep-frontend` 与 `Co-Authored-By`（编排模式下勿手动 `git push`）。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写清 `human_note`。

---

## 人工决策记录（Q1：第 0 步核对结论：D339 与 D340 #1、#3 的方案方向和触点基本完整，可以放行，但要补几处同步和验证。D34）

- **选择：** A（（推荐）采纳四条可见性规则，但只用于跨包（impl 所在包不同于调用方的包）；同包模块之间维持现行传递可见。本单同批在 surface/02 §4.3 增补条文。）；动作：resume（→ IMPLEMENTING）
- **说明：** 采纳四条可见性规则
- **拍板人与时间：** human，2026-12-02 20:11:45 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261202-std-prep-frontend/decisions/T-20261202-std-prep-frontend_Q1.md`

---

## 完成情况汇总

- **当前状态**：🔎 自检通过，待独立验收
- **实施提交**：`415bdcc2`（`feat(spec+compiler)`，工作分支 `orch/T-20261202-std-prep-frontend`，基准 `develop` `a52d7109`，零修改 `compiler/runtime/*` 与 `library/builtin/*.jni`）
- **已完成交付**：
  1. **`D339` 前半（白盒收紧）**：`predicates.ts` `WHITE_BOX` 收紧至内建 `Vec`/`SlotBuf` 并补 `isBuiltinWhiteBox` 用户遮蔽守卫；清理 `gc_typeinfo.ts`、`gc_guards.ts`、`arena_elide.ts`、`gc_cycle_graph.ts`、`gc_roots.ts`；同步 `next/02 §5.1`、`next/03`、`core/05`；
  2. **`D339` 后半 + `D346` + 连带修复 A**：`effect_inferencer.ts` `aliasTable` 非 `STD_TAGS` `std.*` 落回 `e.target`，补齐 `mod.Type.f` 与成员导入 `Type.f` 关联函数调用边，Gate 1b 普通跨包调用边统一复用 `dropEdgeGrant` 收口 `D346`；`library/std/Tapestry.toml` 收紧至 6 标签；同步 `core/04 §5.2`；
  3. **`D340 #1`（配对双固有 `impl`）**：`sema/bound_alias.ts` 新增单源 `canonImplBoundsKey`/`canonImplBoundsSuffix`，贯通 `package.mergePairedAst`、`decl_index`、`impl_pat`、`borrow_cfg/build` 与 `gen.ts`（延后 `collectImpl` 至 `classifyTypeAliases()` 之后）；
  4. **`D340 #2`（跨包私有导入 `Trait impl` 隔离，按 `Q1 = A`）**：`package.ts` 新增 `buildVisibleImplFilter` 仅作用于跨包 `Trait impl`（同包维持传递可见），贯通 `decl_index`、`borrow_cfg/build`、`sema/check` 与 `gen`；同步 `surface/02 §4.3`；
  5. **`D340 #3`（`std.mem` 测试段与下游 `run`）**：`call_sig.ts` `memCallKind` 补写 `noteCall`、`gen.ts` 识别 `std::std.mem:{swap,replace,take}`、`library/std/mem/mod.jni:21` 去除冗余 `own 99`，保持 `D324` 测试检查范围不变；
  6. **台账与提案同步**：`docs/ledger/compiler.md` 更新 `D339`、`D340`、`D346` 为“已修，待验收线关闭”（追加状态轨迹）；`P-36` 卷首与 `docs/design/specs/proposal/README.md` 标明 Phase 1.1 前端清障自检通过待独立验收。
- **核心实测结果（提交态 `415bdcc2` 导出副本）**：
  - `node tools/regress.ts`：**44 / 44 通过**（`E16` 2889 条 run 2867/2867、`E19` tsc 0 错误、`E20` 157/157、`E25` 23/23、`E37` 16/16、`E40` 0 绕过、`E42` 120/120 & 198/198、`E43` 0 违规、`E44` 29/29）；`node tools/regress.ts --catalog`：**309 / 309 一致**；
  - `exec_tests.ts` #156：真实 `struct HashMap<i64, gc Node> { slots: SlotBuf<gc Node> }` 在 `jrt` `gcAuditMode: "stress"` 下 `pass`，0 崩溃、0 泄漏、`typeTable` 按普通 `struct` 归纳；
  - `exec_tests.ts` #157：`library/std/mem/mod.jni` `check` 0 错误 0 警告、`run` `1/1 pass`，下游包 `E0339-P54` `run` 全 `pass`；
  - 新种子 Fuzz（`956296000 × 3000`，已登记至批次 `fuzz_seeds.json`）：1995 变异体，187,272 步，**健全性缺陷 `0 / 0`**、审计缺陷 `0`、R5b `0`；
  - `patch_census.py`：`+0 / +0 / +0 / +0 / +0 / +0 / +0`；
  - 撤回变异 `M1`、`M1b`、`M2`、`M3`、`M4`：5 / 5 必红；
  - `impact_scan`（7228 可比文件）：预测外差异 `0`（仅 6 个预期修复的归档探针与 `library/std/mem/mod.jn`）。
- **详细记录**：见任务日志 [`docs/log/tasks/T-20261202-std-prep-frontend.md`](../log/tasks/T-20261202-std-prep-frontend.md)。

---

## 验收结论

- **结论：** 退回返工
- **验收线与对象**：`claude-acceptance`，合并后提交 `69f9c491`（基线 merge-base `41148229`）；报告 [`2026-12-02_std_prep_frontend_acceptance.md`](../tests/2026-12-02_std_prep_frontend_acceptance.md)，探针 [`2026-12-02_std_prep_frontend_acceptance_probes/`](../design/archive/v0.2-acceptance-probes/2026-12-02_std_prep_frontend_acceptance_probes/README.md)
- **合格项**：D339 前半与后半、D346、D340 #1、D340 #3 均核对合格（根本修法）；主控实测 `regress --full --with-cli` 44/44、`--catalog` 一致、`impact_scan` 预测外 0、fuzz `956296001` 缺陷 0/0；`compiler/runtime/` 与 `library/builtin/` 改动数 0
- **退回原因（D340 #2）**：
  1. `surface/02 §4.3` 规则 ③ 要求“该 `impl` 声明在 `Target` 的定义或重导出模块中”，`package.ts` `buildVisibleImplFilter` 没有核对 impl 所在模块：留出探针 `H01`（私有导入模块里的 `impl Secret for Foo`，`Foo` 经门面 `pub import` 重导出）外部包调用 0 诊断放行，规范要求报 `E0339`；
  2. 规则 ③、④ 改为恒假后全量语料与 `exec_tests` 仍全绿，两条规则都没有测试锁住。
- **返工清单**：见报告“必改清单”1～4（补规则 ③ 位置条件；按 `H01` / `H01p` 加规则 ③ 反例与正例；按 `H10` 加规则 ④ 正例；重跑规则 ③、④ 撤回变异并同步 `regression_catalog.md`）
- **新登记台账（基线既有，不计入本单）**：`D350`（跨包同名 Trait 方法运行期分派错实现）、`D351`（字面量 `str` 上的用户 Trait 方法运行期未定义）

---

## 人工决策记录（Q2：验收线写入越界（续接 1 次后仍未修正））

- **选择：** retry；动作：resume（→ ACCEPTING）
- **说明：** 人工 retry
- **拍板人与时间：** human，2026-12-02 22:59:26 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261202-std-prep-frontend/decisions/T-20261202-std-prep-frontend_Q2.md`

---

## 完成情况汇总（返工）

- **当前状态**：🔎 自检通过，待独立验收
- **返工提交**：`1342aca4`（`fix(compiler)`，零修改 `compiler/runtime/*` 与 `library/builtin/*.jni`）
- **返工清单逐项完成**：
  1. **`compiler/src/module/package.ts` `buildVisibleImplFilter` 补齐规则 ③ 位置条件**：以 `visibleTypeMods: Map<string, Set<string>>` 沿花括号 `pub import` 重导出链记录每个用户类型的定义模块与重导出链经过模块，规则 ③ 仅当 `impl` 所在模块属于该集合时放行（对齐 `surface/02 §4.3`，实测留出探针 `h01/case.jn` 报 `E0339`、`h01p/case.jn` 与 `h10/case.jn` `run` 全 `pass`）；
  2. **新增 4 条独立单分支语料锁死规则 ③ 与 ④**：`E0339-N198`（对照 `H01`，第三私有模块 `impl Secret for Foo` 报 `E0339`）、`E0339-P55`（对照 `H01p`，定义模块 `impl Secret for Foo` 接受并 `run` 断言 `r == 4`）、`E0339-P56`（对照 `H10`，第三私有模块内建 `impl Clone for Foo` 凭规则 ④ 接受并 `run` 断言 `g.x == 6`）、`E0339-P57`（三层重导出链中间模块 `pkga.mid` `impl MidExt for Foo` 接受并 `run` 断言 `r == 15`）；
  3. **撤回变异全红实测（导出副本）**：规则 ③ 改恒假（`E0339-P55` & `E0339-P57` 变红）、规则 ③ 去位置检查（`E0339-N198` 变红）、规则 ③ 漏记重导出链（`E0339-P57` 变红）、规则 ④ 改恒假（`E0339-P56` 变红）；
  4. **回测清单与台账同步**：`docs/design/specs/tests/regression_catalog.md` 更新 `E16`（2893 条，run 2871/2871）与 `E23`（606 接受干净 / 1069 非内存拒绝），`docs/ledger/compiler.md` `D340` 状态轨迹追加返工记录。
- **返工态实测（`1342aca4` 导出副本）**：
  - `node tools/regress.ts`：**44 / 44 通过**（186.9s）；`node tools/regress.ts --catalog`：**309 / 309 一致**；
  - `patch_census.py`：`67 / 27 / 9 / 277 / 125 / 41 / 10`（净变化 `+0`）；
  - 详细记录见任务日志 [`docs/log/tasks/T-20261202-std-prep-frontend.md`](../log/tasks/T-20261202-std-prep-frontend.md) §6。

---

## 复核结论

- **结论：** 已验收
- **复核对象**：待验提交 `49093ba4`（返工实现 `1342aca4`，合并 develop `c9c62652` 的合并提交 `da97488f`）；报告 [`2026-12-02_std_prep_frontend_acceptance_rework.md`](../tests/2026-12-02_std_prep_frontend_acceptance_rework.md)
- **返工核对**：上一轮必改清单 1～4 全部完成。规则 ③ 已按 `surface/02 §4.3` 补上“impl 在类型的定义或重导出模块中”的条件；新增 `E0339-N198`、`E0339-P55`、`E0339-P56`、`E0339-P57` 四条语料，撤回变异 4 刀都准确变红；首轮探针 H01 现报 `E0339`，复核新增探针 R1～R3 都符合规范
- **门禁（主控实测）**：`regress --full --with-cli` 45/45，`--catalog` 一致，`impact_scan` 预测外 0，fuzz `956296002` 缺陷 0/0
- **收尾**：`D339`、`D340`、`D346` 已追加“已验收（根本）”；`P-36` 已在提案总表一行追加；`D350`、`D351`（基线既有）仍开放
