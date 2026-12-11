# MEMORY.md —— Jenny 语言项目持久化记忆中枢

> **最后更新**：2026-12-11
> **维护规则**：只记**当前有效**的结论、工作纪律与环境；完成的里程碑在 §6 压成一行（细节在 `docs/log/`）；被取代的裁定和过程记录移入 [`docs/memo/`](./docs/memo/)（各次归档登记在 [`docs/memo/README.md`](./docs/memo/README.md)）。语言规则以规范卷与提案“拍板结论”为准，本文件只做索引和提要，二者冲突时以规范为准并修正本文件。
> **体积上限和归档方法**：[`docs/rules/archive_sop.md`](./docs/rules/archive_sop.md)。

---

## 1. 当前状态

- **主线基线（`develop` @ `7344033d`）**：**`v0.2.0` 已正式合入 `master`（`66097ee3`）并打标签发布（2026-12-10）**（含 `R01`–`R17` 全入 `ZERO_DEBT_VOLUMES`、`S2` 五同步域、`M0.2.3` 第一版 C99 原生后端 + `runtime/c99/` `libjenny_rt v1` + GCC `D436`、Windows 50/50、`jenny test` 默认 `jrt`；常驻门禁 `E48`～`E50`，`regress` 50 项，运行时按 CPU + 可用内存自适应并发）。此前过程原文见 [memo 归档](./docs/memo/memory_archive_2026-12-07.md) 与 [`v0.2` 出口核对报告](./docs/tests/2026-12-09_v0_2_exit_check.md)。
- **`v0.3` 前置双排雷全线竣工（2026-12-10 全部验收合入）**：① **编译器架构巩固（8/8，计划已归档）**：`Ref-0`/`1a`/`1b`/`1d`/`4a`（退役 `T20`/`T22`、关 `D412`/`D413`/`D419`/`D424`/`D393`）→ `Ref-2`（`verify/ownership/` 7 模块无环 DAG + `borrow_cfg` 0 全局）→ `Ref-3`（`backend/c99/` 拆薄 ≤ 1,600 行、**0 值循环**）→ `Ref-4b`（`backend/lower/` 4 巨函数 ≤ 291 行）；② **标准库地基清障（6/6）**：`Std-Found-1`（`R-Std-1`～`7` + `__jn_mem_*` 仅 `std` 可见）、`Std-Found-4`（编排器 `frozen_jni` 仅盲写 `.jn`）、`Std-Found-2a`（关 `D414`～`D418`/`D421`/`D440`～`D442` 并**退役编译器最后 `T21`**）、`Std-Found-2b`（[`P-42 v1.1`](./docs/design/archive/v0.2-landed-proposals/scalar_hardware_arithmetic_intrinsics_proposal.md) 76 硬件算术原语 + C99 `__builtin_*`）、`Std-Found-3`（`std_test` `C6` C99 64/32 位 + `C5` 硬预算 + `R-Std-7` 零 CJK）、`Std-Found-5`（`jenny-coding` Skill 刷新）。
- **当前三线焦点（`v0.3` 全面起跑，详见已拍板的[`v0.3` 协同实施总计划](./docs/plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md)）**：
  - **编译器轨 `M0.3.1`**：首个起跑 [`P-02 v3.2`](./docs/design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) `FFI-1` → [`P-39 v1.2`](./docs/design/specs/proposal/container_extensibility_and_inline_buf_proposal.md) `P39-1`（[六切片子计划](./docs/plan/2026-12-06_p02_p39_m0_3_1_landing_plan.md)），同步**前移元编程三件套**：先做 [`P-30 v2`](./docs/design/specs/proposal/spin_metaprogramming_proposal.md) C99/净版（`R19`）基线校准并错峰推进 `S3-Spin-1`～`3`（`P-18 v3` 随时插队），Wave 2B 汇合 `S3-Spin-4` + [`P-16 v2`](./docs/design/specs/proposal/compile_time_reflection_and_meta_attributes_proposal.md) + [`P-29b`](./docs/design/specs/proposal/user_variadic_type_params_proposal.md) + `P-23b`/`P39-2` + `P-06 v2`；
  - **标准库轨 `M0.3.2`（17 模块四批建设，[接口清单 `v5`](./docs/plan/2026-12-01_std_modules_and_interfaces_plan.md)）**：**批次 S0 样板间**立即可冻 **`std.mem` + `std.slice`** 全英文 `.jni` → `frozen_jni` + 本机真 32 位验真；**批次 S1**（`cmp`/`math`/`hash`/`rand`/`Duration`/`codec`）待 `S3-Spin-3` `const fn` 落地后一步冻结；**批次 S2**（`collections`/`fmt`/`str`/`path` + **`std.json` 试金石**）与 **批次 S3**（Layer 3 OS 库）随底座逐批解禁；
  - **提案定界轨（Wave 0/1 纯文档）已全部拍板（2026-12-11）**：`P-30` 附录 F 校订 + F.6 五项共享契约（含 `@spin error`）；**`P-06 v2.2`、`P-23b v1.2`、`P-16 v2.2`（`P16-Q1`～`Q9`）、`P-29b v1.2`（`P29b-Q1`～`Q6`）全按推荐整案拍板**；`G-62` 随 `P06-2` 落地，元编程评审发现的现行缺口登记 `D455`～`D457`、`G-63`/`G-64`。
- **活跃计划与提案**：[`docs/plan/`](./docs/plan/) 保持 **6 份**现行文档（[`todo.md`](./docs/plan/todo.md)、[`next_full_implementation_plan.md`](./docs/plan/next_full_implementation_plan.md) `v3`、[`2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md`](./docs/plan/2026-12-11_v0_3_stdlib_and_lang_foundation_master_plan.md) 及 3 份专项文档；130 份历史计划归档于 `docs/plan/archive/`）；[`docs/design/specs/proposal/`](./docs/design/specs/proposal/README.md) 保持 **16 份**纯增量活跃提案（8 份在 `v0.3 M0.3.1`，含前移的 `P-30`/`P-16`/`P-29b`；30 份已归档）。
- **台账与编排工具链**：台账统一在 [`docs/ledger/`](./docs/ledger/README.md)（[`compiler.md`](./docs/ledger/compiler.md) 现留 103 条未关闭 `D` 条目、开放 🔴 Major = **0**；**编译器源码 `TEMP = 0`**，工具侧 `tools/std_test/c99_gate.ts` 记有 `T23`/`T24`；33 条已验收 `D` 条目与 `T20`～`T22` 已于 2026-12-11 归档至 [`compiler_archive.md`](./docs/ledger/compiler_archive.md)；`formal_lags` = **0**；`ai_friction.md` `AF1` 已验收 / `AF3`–`AF4` 开放；[`spec_gap_ledger.md`](./docs/ledger/spec_gap_ledger.md) 含 `G-60`/`G-61`/`G-63`/`G-64` 待裁定、`G-62` 已拍板待落地）。顶层编排器 [`tools/orchestrator.ts`](./tools/orchestrator.ts)（[设计](./docs/design/tools/agent_orchestrator_design.md)）已支持 429 自动续跑、`verify` RPC、双树缓存、`regress_only`、`--gc-fault` 与 `std_factory` `frozen_jni` 模式。
- **`formal` 验证线与路线**：`E42` + 触点 `X1`–`X6`（[`tools/formal_check.ts`](./tools/formal_check.ts)，[权威设计](./docs/design/tools/formal_pipeline_integration_design.md)，`formal/docs/` 只读存档）。总路线见 [`ROADMAP.md`](./ROADMAP.md) 与[全局计划 `v3`](./docs/plan/next_full_implementation_plan.md)（§5.2 统一承接原 `vNext` 域成熟化的 `C01` 并发、GC 默认策略实测选型、选域指南与 `E0215` 重审）。暂缓：`README.md`、N3、`public/`；[`compiler_query_and_audit_design.md`](./docs/design/tools/compiler_query_and_audit_design.md) 待评审。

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
