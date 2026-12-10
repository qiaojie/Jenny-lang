# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-12-10
> **维护规则**：只记**当前有效**的结论、工作纪律与环境；完成的里程碑在 §6 压成一行（细节在 `docs/log/`）；被取代的裁定和过程记录移入 [`docs/memo/`](./docs/memo/)（各次归档登记在 [`docs/memo/README.md`](./docs/memo/README.md)）。语言规则以规范卷与提案“拍板结论”为准，本文件只做索引和提要，二者冲突时以规范为准并修正本文件。
> **体积上限和归档方法**：[`docs/rules/archive_sop.md`](./docs/rules/archive_sop.md)。

---

## 1. 当前状态

- **主线基线（`develop`）**：`v0.2` 的 `S2`（Wave 0～3、`S2.8-Z` `30396c27`、规范净版切流 `2dbe72e1`：`R01`–`R17` 全入 `ZERO_DEBT_VOLUMES`）与 **`M0.2.3` 第一版 C99 后端 + `libjenny_rt v1` 全线验收**（`C99-1a`/`1b` → `C99-0` → `C99-2a`/`2b` → 红牌清零与 `C99-P0`/`P1a`/`P1b` → `C99-3` `22ad8856`；常驻门禁 `E48`～`E50`，`regress` 50 项）。2026-12-09 **`v0.2` 出口核对**（[报告](./docs/tests/2026-12-09_v0_2_exit_check.md)）：`Std-Found-1`（`d0fbcd81`，`__jn_mem_*` 仅 `std` 包可见）与 `7defd11f`（32 位全字面量下标、C99 `__jn_mem_*` 守卫、`c99_diff` 多核池）已验收；`bb6373c6` 导出副本实测 `regress --full` 50/50、`c99_diff --full --sanitize` 760/92/8/0、`fuzz` 20280040 0/0、`formal_lags=0`。此前过程原文见 [memo 归档](./docs/memo/memory_archive_2026-12-07.md)。
- **下一步主线（`v0.2` 出口 → `v0.3` 排雷与标准库地基）**：**`v0.2` 出口条件全部满足**（`33eed879`；GCC 口径 [`D436`](./docs/ledger/compiler.md#d436) 已验收 `bfebdb21`；**待用户合并 `master`、打 `v0.2.0` 标签**）。**`v0.3` 波次 0 已全线验收合入（2026-12-10，`e5399ac2`）**：**批 A [`B-20261209-ref-wave0`](./docs/orchestrator/batches/B-20261209-ref-wave0/plan.md)**（`Ref-0` 补盲 + Windows 5 脚本 + `Ref-1a` 关 `D424`/退役 `T22` + `Ref-1b` 按 `REF-Q1=A` 关 `D413`/退役 `T20` + `Ref-1d` 整型 CTFE 收敛关 `D412`/`D419` + `Ref-4a` 关 `D393`）与 **批 A′ [`B-20261209-std-found-4`](./docs/orchestrator/batches/B-20261209-std-found-4/plan.md)**（`Std-Found-4` `frozen_jni` 仅盲写 `.jn` 模式）6/6 合入。微型提案 [`P-42 v1.1`](./docs/design/specs/proposal/scalar_hardware_arithmetic_intrinsics_proposal.md) 已整案拍板（`Q1`～`Q3` 全选 A）。**波次 1 并行双批已起草待开跑**：**批 B [`B-20261210-std-found-2`](./docs/orchestrator/batches/B-20261210-std-found-2/plan.md)**（`Std-Found-2a` 清零 8 项并退役最后一项 `T21` → `Std-Found-2b` 落地 `P-42`）与 **批 B′ [`B-20261210-ref-ownership`](./docs/orchestrator/batches/B-20261210-ref-ownership/plan.md)**（`Ref-2` `verify/ownership/` DAG 拆层 + `borrow_cfg/build.ts` 去 7 全局变量），随后推进批 C（`Ref-3`/`Ref-4b`）→ `M0.3.1`（[`P-02 v3.2`](./docs/design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) + [`P-39 v1.2`](./docs/design/specs/proposal/container_extensibility_and_inline_buf_proposal.md)，[排期](./docs/plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md)）；待办 20+ 条已验收台账迁入 `compiler_archive.md`（`docs(archive)` 单独提交）。
- **待办总表**：[`docs/plan/todo.md`](./docs/plan/todo.md)（已精简；17 份已完成计划已归档至 `docs/plan/archive/`）。
- **并行线（AI 编码、`std_factory` 与 `std` 第一阶段，与编译器轨零冲突）**：`std` Phase 1.0/1.1（`P-36`/`P-37`、`Builtin-Prep-1`～`3`、`P-38` 显式 `mut []T` + G4a 知识包刷新）、`Orch-Std-1`～`3`、`JrtProfiler A1`/`A2` + `std_test.ts`（`3a487c05`）及 `Orch-Std-4` Pilot（[复盘与差距报告](./docs/tests/2026-12-08_std_pilot_problem_and_production_gap_analysis.md)）已完成；**暂停原 `Wave 1A` 自动 `DESIGNING` 冲量**，按拍板的[标准库前置地基清障与正式版建设执行计划](./docs/plan/2026-12-08_std_foundation_remediation_plan.md)推进 `Std-Found-1`～`5`（含编排器 `frozen_jni` 仅盲写 `.jn`、泛型/不变式 7 项清障、4 组真硬件算术下沉 `scalars.jni`、双后端 64/32 位 + `C5` 硬门禁，以及 `P-06 v2` $2 \times 2$ 字符串与 `FmtWrite`/`Display`/`pub`-only `Debug` 重构定向），就绪后人工交互共创冻结第一批基础 `.jni`；[`compiler_query_and_audit_design.md`](./docs/design/tools/compiler_query_and_audit_design.md) 待评审。
- **台账与编排工具链**：台账统一在 [`docs/ledger/`](./docs/ledger/README.md)（[`compiler.md`](./docs/ledger/compiler.md) 开放 🔴 Major = **0**；在用 `Txx` = **1**（仅剩 `T21`→`D414`，已排入 `Std-Found-2a` 归零；`T20`/`T22` 已随批 A 验收退役）；`formal_lags` = **0**；`ai_friction.md` `AF1` 观察中；[`spec_gap_ledger.md`](./docs/ledger/spec_gap_ledger.md) 仅 `G-60`（待裁定，归 `v0.3`））。顶层编排器 [`tools/orchestrator.ts`](./tools/orchestrator.ts)（[设计](./docs/design/tools/agent_orchestrator_design.md)）已支持 429 自动续跑、`verify` RPC、双树缓存、fail-closed `regress_only` 定向门禁（`e97bdfdf`）、`--gc-fault` 选开档（`1e3a95e9`）与 `std_factory` **`frozen_jni` 仅盲写 `.jn` 模式**（`28ecf88b`）。
- **`formal` 验证线与路线**：`E42` + 触点 `X1`–`X6`（[`tools/formal_check.ts`](./tools/formal_check.ts)，[权威设计](./docs/design/tools/formal_pipeline_integration_design.md)，`formal/docs/` 只读存档）。总路线见 [`ROADMAP.md`](./ROADMAP.md)（`v0.2` 同步规范 + `S2` + C99 后端与 `libjenny_rt v1` → `v0.3` `std` → `v0.4` 并发 → `v1.0` 自举）与[全局计划](./docs/plan/next_full_implementation_plan.md)。暂缓：`README.md`、N3、`public/`；远期未决：P-30 `v2`、[vNext 存储域成熟化](./docs/plan/vnext_domain_maturation_plan.md)（`C01` 并发与 GC 回收策略实测选型）。

---

## 2. 总体取舍与规范体系

- **路线**：v2.0 规范经六步推演确认 100 项缺陷后整体归档冻结（[`docs/design/archive/v2.0/`](./docs/design/archive/v2.0/)），转向分层重写：规范按 L0 安全公理 / L1 语义表面 / L2 性能主张三层冻结，“编译期尽力证明 + 运行期检测 + 诊断修正”两阶段迭代。
- **规范体系（单一入口 [`docs/design/specs/README.md`](./docs/design/specs/README.md)）**：
  - **正式语言参考** `reference/01`–`17`（短代号 `R01`–`R17`，全部纳入 `ZERO_DEBT_VOLUMES` 硬门禁，现行实现依据）；
  - **运行期设计专卷** `runtime/01`–`07`（短代号 `RT-Vol.1`–`07`，`v0.2` 同步底座 `RT-Vol.1`–`04` 已随 `P-12 v2.1` 拍板冻结）；
  - **远期候选区** `candidate/01`–`02`（短代号 `C01` 并发、`C02` FFI 域边界）；**提案区** `proposal/`；**工作底稿只读存档** `docs/design/archive/v0.2-working-specs/`。
- **A/B/C 三角**：保 A（编码心智负担低）与分层的 B（L0 静态硬保证），C（全路径零成本）降为实现期优化目标；新提案必须写明取舍（`AGENTS.md` §4）。
- **soundness 入 L0、completeness 入 L2**：危险代码 100% 拒绝；误拒率实测回填，编译器放宽须走规范追认；无实测的 L2 数字一律标“目标值（待实测）”。
- **四大单一真值源**：文法（`R14` → `grammar-sync`）、诊断码与故障名（`R15` → `diag-sync`，退役号不复用）、属性（`R16` → `attr-sync`）、内建蓝图（`library/builtin/*.jni` → `builtin-sync` → `R17`）。
- **冲突仲裁**：专章 > 总纲章；现行参考章 > 远期候选章；规范之间或规范与编译器矛盾时登记后请用户裁定，不自行择一。

---

## 3. 现行语言裁定提要（按主题）

### 3.1 所有权、借用与视图（`R08`、`R09`）

- 参数三态：默认只读借用 / `mut` / `own`；调用点 `own` 显式。σ 五态（Alive / Borrowed / MutBorrowed / FrozenByView / Moved）、φ-Join、覆写三步、LIFO 两阶段析构；`E0214` 位置级规则（结构性活位置禁单独 `own`，钩子内豁免）；`E0226` 禁静态 `IsView` 类型写 `drop`。
- 借用绑定演算（`R08 §4`）：`val` 解构 / `match` / `if is` / `for` 产生借用绑定，`for` 期间容器结构冻结；`own` 标记消费型模式绑定。接收者只标意图不标存储，`own self` 作用于 `heap T` = 消费式解壳；`E0216` 唯一例外为接收者自动脱壳。
- 视图五条封锁公理与返回视图分层溯源（`R09`）；闭包零隐式捕获（`E0212`）、栈闭包禁逃逸（`E0205`）、`fn` 接口类型完全一致；废除 `[N]T → []T`、`Vec<T> → []T`、`String ↔ str` 隐式转换（保留 `literal → str`/`String`），栈 `dyn` 来源统一为 $\text{PlaceRoot}(x) \cup \text{Origin}(x)$。
- **显式切片可变性（`P-38`，已落地）**：区分只读切片 `[]T` 与独占可变切片 `mut []T`（`IsExclusiveView`）；UTF-8 `as_bytes()` 只读视图 `!ro` 与切片单点下标 `elemFrozen`（`!ef`）双向冻结拦截。

### 3.2 错误与 Effect（`R04`）

- 三层错误截断 `T ! E` / `T ! (E | AnyError)` / `T!`，32/64 位统一 16B `{ code: u64, payload: i64 }` 同构 ABI，Tier-1 限 `≤ 8B` 平凡载荷（`TrivialCopy ∧ Send`，`E0217`），`parent` 链与 `String`/`literal` 字段进 `ErrorNode` 节点；合成 `message()` 与不可覆写 `format()`；`ErrorTrace` 执行上下文定长不分配存储（`catch` 块内 `format_with_trace`）。
- Effect **推导 + 模块边界双重授予**：签名无 `effects` 子句，越界报 `E0204`；标签 6 个（`Net` / `FileSystem` / `Env` / `Process` / `IO` + 可消解 `Unsafe`；`Lock` 随并发回归）；`AllocNative` / `AllocGC` 为推导诊断事实；`DropEff` 计入析构点效果推导；跨模块元数据走 `.jnsum`，`.jni` 不回写。
- `uncheck(seq…) { }` 免检围栏证明失败报 `E0711` 不回退；`i128` / `u128` / `f16` 暂在 `E0109` 门禁内。

### 3.3 五存储域与内存模型（`R06`、`R07`、`R10`–`R13`）

- **多域是有意设计**：五存储域 + 外来内存域，“能不能这么写”全静态，“对象还在不在”按需运行期；结构体存切片（含 `E0215` 重审）留待长期规划。
- **引用构造器记号**：`heap` / `gc` / `raw` / `arena` / `handle` / `borrow` / `shared` 为类型上下文关键字；弱引用只经 `.weak()` 显式派生；引用构造器直接内层不得为 `T?`（源码 `E0304`、泛型代入 `E0305`）；无冗余可空（`arena?`、`handle?` 等内建可空）。
- **`new stack`（`R10`，现行）**：`new stack [n]T { fill: v }` 结果为 `mut []T`（定长不可扩容，可单向降级 `[]T`）；64 位大段虚存按需提交、32 位分块；负长度/超单次上限报可恢复 `BAD_LENGTH`，耗尽报致命 `OUT_OF_MEMORY`。
- **Arena（`R11` + `RT-Vol.3 v2.2`，现行；`P-35` 已废除品牌系统）**：
  - `arena T` / `arena(mut) T`（`8+P`：64 位 16B / 32 位 12B）与 `arena []T` / `arena str`（`8+2P`：64 位 24B / 32 位 16B）均为内建可空（`idx == u32::MAX`）、`TrivialCopy`、`¬IsView`；`ArenaStorable = ¬NeedsDrop ∧ ¬GcTrace`（`E0327`，无冻结 `Vec`、零元素析构）；
  - 全局分段 `JnArenaTable`（`gen` 饱和至 `u32::MAX` 永久退役，`borrow > 0` 销毁走 `pending` 延迟释放、无 `ARENA_BORROW_VIOLATION`）+ 首块头四张活跃借用表（`active_muts`/`active_reads`/`active_slice_reads`/`active_slice_muts`）；
  - 双轨访问：默认轨 `get()?`/`get_mut()?`/`set()?` 返 `ArenaError.{Invalid, Borrowed}`、`get_opt()` 返 `null`；无 `@safe("非空理由")` 直访报 `E0329`，`@safe` 放行后保留运行期校验（失效 `ARENA_STALE_ACCESS` / 冲突 `RUNTIME_BORROW_VIOLATION`）；
  - 零尺寸对象与非空零尺寸元素切片按 `P-01 §3.1` 最小步进 `1B` 分配唯一地址与 1B 借用区间，与 `jrt` 零分叉（空切片/空串不分配、不入表）。
- **Handle 与 `rcheck`（`R12` + `RT-Vol.3`，现行）**：主柄 `handle(own) T`（`UniqueMove ∧ NeedsDrop`）与弱柄 `handle T`（`TrivialCopy`，C15 规范化 `Eq`）同为 8B `{ idx: u32, gen: u32 }`；每域统一句柄表，主柄带活 guard 析构转 `Deferred` 延后至最后 guard 归还，域退出走 `Destroying → Drained`；`rcheck(x) {}` 仅产只读 `borrow T`（$2P$ 四标签守卫，禁逃逸 `E0227`）。
- **GC（`R13` + `RT-Vol.4`，同步主体已落地）**：非移动统一 RC + 非递归 `destroy_queue` + 影子帧/六类复合根精确追踪 + 两遍清扫 + 7 步三层续点域退出 + `gc_policy`（`cyclic` / `rc_only` / `forbid`、`--strict-gc-cycles`、`GC_CYCLE_LEAK_DETECTED`、`FAULT_DURING_TEARDOWN`）；最终默认回收策略待 C99 多路线实测后裁定。

### 3.4 并发与 `Send` / `Sync`（`C01`，远期候选）

- effect 标签 `Lock`（特征 `Sync` 不变）；所有帧地址恒定；`async fn` `mut` 形参原地借用；`Channel<T: Send>` / `LocalChannel<T>`；`FiberScope` 为作用域函数 `fiber.scope(...)`（同步析构公理：不存在异步析构）；`Send`/`Sync` 封闭判定（视图 / 域绑定 / `raw` 否定优先，`Send` 是许可、交出方式由 `own` 决定）。

### 3.5 语言表面、文法与 Trait / 泛型（`R01`–`R03`、`R14`–`R17`）

- `.` 是唯一路径分隔符（删 `::` 报 `E0110`）；保留字 49 个；`new [(选项)] <类型头> <值>`；声明处类型可见，无约束数值字面量取自然型 `i64`/`f64`（`G-41`），`null`/`[]` 报 `E0312`；表达式位置不写类型实参；`drop x` 提前执行作用域出口动作。
- 不相交特化（`E0317`）；关联路径不写类型实参，trait `impl` 关联函数走静态路径；`drop` 钩子目标须为非泛型或全互异 `impl` 形参（`E0517`）；泛型函数名作值按期望 `fn` 绑定（`E0345`）；Trait 约束别名经单一入口 `sema/bound_alias.ts`（`E40`）。
- **标准库、内建底座与 ABI / 哈希（`P-36`/`P-37`/`P-40`/`P-12`/`P-01`）**：
  - 标准库四层 19 模块、`isize` 统一长度/下标、`usize` 限物理 ABI；内建高频方法下沉 + `[]T`/`[N]T` 扩展 Trait；
  - **`P-40 v1.1`（已拍板待落地）**：`Hash.hash(self) -> u32` 统一 32 位哈希契约，字符串走缓存前 `fmix32` 终混非零归一（`0 → 1u`），不改 `typeid`/`ErrorCode64` 裸 FNV；
  - **`P-12 v2.1` + `P-01 v2.2`（已拍板）**：`libjenny_rt` 独立于顶层 `runtime/c99/`，字长 $P \in \{4, 8\}$ 参数化，6 槽 `jn_vtable_hdr_t`（对齐 `R03 §2.2`）+ 10 槽 `jn_type_dict_t`，形参 C99 映射以 `R08 §2.6` 落点表为主键。

---

## 4. 工作纪律与经验（补充 `AGENTS.md`）

- **改语言**：提案 → 用户拍板 → 同批落地；拍板前不改现行规范，评审意见按“直接修订 / 待裁定”分开呈报；新关键字优先上下文关键字。
- **推演与迁移**：L0 改动必须纸面推演；删除/替换机制前先清点它承担的全部职责（防“保可达”等隐性职责丢失）；检查器/门禁首跑全绿必须先用反例或撤回变异验证确实在检查。
- **类型检查**：`compiler/` `tsconfig.json` 开 `strict` + `erasableSyntaxOnly`（保证 Node 24 直接剥类型运行），回测 `E19` 要求 0 错误。
- **工具与提交**：Write / Edit 前先 Read；仓库内 Markdown 一律相对链接；按 [`docs/rules/git_commit.md`](./docs/rules/git_commit.md) 提交，`feat`/`fix` 后单独 `docs(tasks)` 落任务日志。

---

## 5. 环境与常用命令

- **工具链命名**：Spinning Jenny / Jenny；`.jni` 文学化蓝图（`jenny_decl` / `jenny_test` 围栏），`.jn` 实现；包管理 `spindle`（`Tapestry.toml` / `Tapestry.lock`）；`@spin`；`Fiber`；顶层 C99 运行时 `runtime/c99/`。
- **本机（Windows）**：仓库 `f:\projects\jenny`（`develop`），`C:\Tools\LLVM\bin\clang.exe`（Clang 18.1.8，支持 `64` 位与 `--target=i686-pc-windows-msvc` 真 32 位 + `llvm-nm`）、MSYS2 UCRT64 `gcc`、Python 3.11 + `uv`、Ollama、Node v24（注意：本机主工作区默认未装 `compiler/node_modules`）。只作编译器门禁与 Windows / 真 32 位补测宿主：`tools/tests/` 依赖 POSIX shell、`chmod`、`tar`，Windows 下有环境假红，以 Linux 结果为准；一次性脚本写成文件再 `node <脚本>` 跑，不用 PowerShell 内联 `node -e`（反引号会被提前解释）。
- **远程会话机（Linux `aarch64`，2 核）**：仓库 `/home/ubuntu/workspace/jenny`，nvm 管理 Node（默认 v26.12.1 + v24 LTS），`clang 21.1.8`、`gcc 15.2.0` 与 ASan/UBSan/LSan（2026-12-09 实测）；**没有 32 位工具链**（`E48` 32 位档、`c99_diff` 原生 32 位运行跳过）；GCC 15 默认把 `-Wincompatible-pointer-types` 当错误（[`D436`](./docs/ledger/compiler.md#d436)）；在 `compiler/` 下 `npm ci`、`npm run typecheck`、`node tools/regress.ts`。
- **常用验证命令**：
  - 四大真值源（`cd compiler`）：`node src/jenny.ts {grammar,diag,attr,builtin}-{sync,check}`；
  - 回归门禁（`cd compiler`）：`node tools/regress.ts`（**50 项**，含 `E37` 状态守卫、`E40` 约束展开、`E42` `formal` 预言机、`E43` 导入方向守卫、`E44` 降级层、`E45` `JrtProfiler`、`E46` GC/故障模糊算子、`E47` 约束求解器、`E48` `libjenny_rt v1` 纯 C 单测、`E49` C99 ABI 与降级层、`E50` `jrt` ↔ C99 黄金差分；`--catalog` 核对清单；常规验收 `--full --fast`，敏感入口/波次出口 `--full`；`--with-cli` 已退役）；
  - 专项检查：`node compiler/tests/c99_rt/run_tests.ts`、`node compiler/tools/docs_audit.ts`、`node compiler/tools/impact_scan.ts <基准树> <当前树>`、`node compiler/tools/fuzz.ts --n 3000 --seed <新种子> [--gc-fault] --show 0`；
  - 流程与编排（仓库根）：`node tools/preflight.ts --task <ID> --base develop`、`node tools/handoff_check.ts <交接单>`（派发前自查）、`node tools/tickets.ts status --active-only`、`node tools/orchestrator.ts {status,validate,run,decide,retry,abort,watch}`。

---

## 6. 里程碑索引（一行一条；细节见所链日志与归档）

- **2026-12-04～12-07 · Wave 3 收官、`v0.2` 规范净版切流、切片 C 与 `libjenny_rt v1` 纯 C 运行时**：`S2.8-Z`（`30396c27`）、`Spec-Clean` 4 步切流（`2dbe72e1`）、回归效率与缓存优化（`2cb891ca`/`50cbcd49`）、`JrtProfiler A2`/`std_test.ts`（`2bdbc13f`/`3a487c05`）、`P-12 v2.1`/`P-01 v2.2`/`P-02 v3.2`/`P-39 v1.2`/`P-40 v1.1` 拍板、切片 C `C-1`～`C-4` 全线验收、`B-20261207-c99-1-runtime`（`9fd9457e`/`39c56d6d` + 遗留收口 `2a1a4c1b`）、编排器 `regress_only`（`e97bdfdf`）与 `--gc-fault`（`1e3a95e9`）：[C99-1b 复核](./docs/tests/2026-12-06_c99_1b_rt_gc_acceptance_rework.md)、[C-4 验收](./docs/tests/2026-12-06_slice_c_4_explicit_stack_perf_acceptance.md)、[切流验收](./docs/tests/2026-12-05_spec_clean_cutover_acceptance.md)、[§1 原文](./docs/memo/memory_archive_2026-12-07.md)。
- **2026-11-28～12-03 · 阶段 2 Wave 2 出口与 `std` Phase 1.1 内建底座竣工**：`S2.4`～`S2.7`、`B2`/`B3` 形式化、`D332`、`D133`、Wave 2 出口、`P-36`/`P-37`/`P-38` 与 `Builtin-Prep-1`～`3`、`Orch-Std-1`～`3`、`JrtProfiler A1`、`S2.8-0`～`4`、`D342`、`fuzz --gc-fault` 算子：[Wave 2 出口](./docs/tests/2026-12-02_wave2_exit_check.md)、[S2 收官计划](./docs/plan/archive/s2_closure_execution_plan.md)、[§1 原文](./docs/memo/memory_archive_2026-12-03.md)。
- **2026-11-22～11-28 · 阶段 2 Wave 0 & Wave 1 出口**：Wave 0（`D72`/`D226`/`P-33`/`D233`）、`S2.3` Arena + `P-35`、wave1b、`P-26`、`P-29`、`G-41`、配对比较收口、尾部加固：[Wave 1 出口](./docs/tests/2026-11-28_wave1_exit_check.md)、[S2 收官计划](./docs/plan/archive/s2_closure_execution_plan.md)、[§1 原文](./docs/memo/memory_archive_2026-11-30.md)。
- **更早里程碑与归档原文（2026-10-25～11-22）**：阶段 1、`S2.0`～`S2.2`、`fix-1118`、`P-31`/`P-32` 与编排器 V1→V1.1.1 见 [`docs/memo/README.md`](./docs/memo/README.md) 及 [`memory_archive_2026-12-07.md`](./docs/memo/memory_archive_2026-12-07.md) §三。
