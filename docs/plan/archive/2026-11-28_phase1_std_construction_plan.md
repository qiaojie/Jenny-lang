# 第一阶段标准库（`library/std`）打造与 AI 语料/摩擦积累计划

> **状态**：📦 **已归档 / 被取代（2026-12-11：Phase 1.0/1.1 前置清障与 `Orch-Std-4` Pilot 均已验收完成；原 Wave 1A 自动 `DESIGNING` 冲量方案已被 [`2026-12-08_std_foundation_remediation_plan.md`](../2026-12-08_std_foundation_remediation_plan.md) 正式接管取代，正式版质量红线已升格为 [`std_production_bar.md`](../../rules/std_production_bar.md)）** *(原修订态：`v4`，2026-12-01)*
> **起草 / 修订日期**：2026-11-28 起草；2026-11-29 修订 `v2` → 定稿 `v3`；2026-12-01 修订 `v4`
> **历史任务单**：[`T-20261128-ai-std-orch-plans`](../../handoff/T-20261128-ai-std-orch-plans.md)、[`T-20261129-orch-two-stage-plan-rev`](../../handoff/T-20261129-orch-two-stage-plan-rev.md)、[`T-20261129-orch-std-plan-v3`](../../handoff/T-20261129-orch-std-plan-v3.md)
> **上位总纲与架构依据**：[`2026-11-28_ai_model_training_master_plan.md`](../2026-11-28_ai_model_training_master_plan.md) §3.1、[`P-36`（四层架构与 Rust/C++ 映射总则）](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)、[`2026-12-01_std_modules_and_interfaces_plan.md`](../2026-12-01_std_modules_and_interfaces_plan.md)
> **前置清障台账**：[`builtin_gaps.md`](../../ledger/builtin_gaps.md)（`BG1`～`BG7`）、[`builtin_inherent_impl.md`](../../ledger/builtin_inherent_impl.md)（`BI1`）、[`compiler.md`](../../ledger/compiler.md)（`D133`、`D170`）
> **工具支撑**：[`2026-11-28_orchestrator_std_extension_plan.md`](./2026-11-28_orchestrator_std_extension_plan.md)、[`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](./2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)、[`compiler_query_and_audit_design.md`](../../design/tools/compiler_query_and_audit_design.md)
> **遵循纪律**：[`library/std/CHECKLIST.md`](../../../library/std/CHECKLIST.md)、[`project_discipline.md`](../../rules/project_discipline.md) 第 2 条、[`roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md) §3.2

---

## 1. 目标定位与一石三鸟策略

在暂不启动模型权重微调的第一阶段，我们以打造生产级标准库 `library/std/` 为实战主战场，依托已建成的三角色异构编排器 `std_factory`（**强模型设计 `.jni` $\rightarrow$ 廉价快速模型盲写 `.jn` $\rightarrow$ 强模型对抗验收**），一次性达成三项目标：

1. **交付高质量、Rust/C++ 平滑对标的 `library/std` 基础底座**：严格遵守 [`project_discipline.md`](../../rules/project_discipline.md) 四阶分形闭环（`Plan Checklist -> .jni Blueprint -> .jn Implementation -> Verify`）与 [`P-36`](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) 六条机械映射总则（1:1 命名直通、全线有符号 `isize`、参数三态最小化、零 `'a` 子视图返回、双轨单元素访问、精确错误分域），一次性把接口做稳做正交；
2. **高灵敏度压测语言、诊断与 Skill**：让廉价快速大模型在完全隔离、看不到 `jenny_test` 的沙箱内实战写遍值域、`heap`、`SlotBuf`、`handle(own)`/`borrow`、泛型 Trait 约束与多层错误处理，把隐藏的编译器 bug、含糊的 `fixRecipe`、Skill 盲点与反直觉语法全部逼出来；
3. **零人工标注积累黄金训练语料**：每合入一个 `std` 子单元，通过 `export-corpus` 自动沉淀高契约密度 `<.jni, .jn>` SFT 样本、真实的“编译报错 $\rightarrow$ 修复通过”自愈轨迹、DPO 正负偏好对以及 `JrtProfiler` 抽象机计数轨迹。

---

## 2. 最新基线盘点与调整后的全局推进顺序

### 2.1 当前就绪度盘点（截至 2026-12-01）

1. **编排生产线（轨 A）已就绪**：`Orch-Std-1`、`Orch-Std-2a`、`Orch-Std-2b`、`Orch-Std-3` 四切片已全部通过独立验收合入 `develop`（`std_factory` 状态机、原位连围栏脱敏、黑盒续聊、可插拔 `std_test_cmd` 门禁钩子与幂等 `export-corpus` 均已跑通）；
2. **Phase 1.0 编译器清障已全清**：先导盲测暴露的 `D290`/`D320`、`D321`～`D323` 及全闭包检查 `D324` 全部合入 `develop`；
3. **顶层模块架构与内建缺口已摸底立账**：[`P-36`](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) 确立了四层 16 模块无环拓扑与两级扁平门面；实测探针照出 [`library/builtin/`](../../../library/builtin) 尚存 `BG1`～`BG7` 共 7 项底座原语缺口、内置类型点调用机制 `BI1` 待裁定，以及编译器 `D170`（`jrt` UTF-8 字节长不一致）与 `D133`（自定义 `drop` 效果推导）两项前置缺口；
4. **`library/std/` 存量状态**：现仅有 Stage 1 最小桩（`mem` 三原语已完备，`math` 仅 4 个 `i64` 函数，`io`/`fs`/`net`/`env`/`process` 为服务 `E0204` 门禁的宿主契约桩）；全量模块拆分与接口签名已在 [`2026-12-01_std_modules_and_interfaces_plan.md`](../2026-12-01_std_modules_and_interfaces_plan.md) 规划完毕。

### 2.2 为什么要调整为“先完成 Phase 1.1 清障与接口定案，再开跑 `std` 量产”？

若跳过内建底座清障直接让小模型盲写 `std`：
- 写 `std.slice` 原地排序时，因缺 `BG1`（`.swap` 与 `Vec.as_mut_slice`），对 `UniqueMove` 元素将撞上 `E0214` 死胡同，或退化为要求 `T: Clone` 违背零拷贝初衷；
- 写 `std.str` / `std.path` / `std.codec` 时，因缺 `BG2`（`as_bytes`/`from_utf8`）且 `D170` 未关（`jrt` 按 UTF-16 码元算 `.len()`），多字节 UTF-8 用例在 `jrt` 上必现假阳性/越界失真；
- 写 `VecDeque` / `HashMap` 时，因缺 `BG3`（`SlotBuf.set` 与只读下标）及 `D133`（`DropEff`），只能走低效“先 `take` 再 `put`”绕路且自定义 `drop` 缺效果守卫；
- 更关键的是，`std_factory` 的编码小模型在 `packed_loop` 中只看打包进去的 `Skill` / `SyntaxCard` 与 `.jni` 摘要——**若不在开工前先补齐 `builtin` 并同步刷新 `Skill`，小模型根本不知道新内建原语的存在**，会产出大量绕路脏语料。

因此，正式进入 Wave 1A 模块生产前，确立如下**严格分阶推进总图**：

```mermaid
flowchart LR
    subgraph G1["Phase 1.1-G1 · 规范与清单定案 (零代码冲突)"]
        P36["评审拍板 P-36 + BI1\n审定模块与接口规划清单"]
        P37["起草并拍板 P-37\n(BG1~BG6 + D170 精确契约)"]
        P36 --> P37
    end

    subgraph G2["Phase 1.1-G2 · 内建与编译器清障 (与主线 S2.7 错峰改 jrt.ts)"]
        DE["Std-Prep-DropEff\n(D133 + 构造尾逗号提示)"]
        BP1["Builtin-Prep-1\n(BG4 整数位 + BG5 浮点 + BG6b)"]
        BP2["Builtin-Prep-2\n(BG2 UTF-8 字节 + 关 D170)"]
        BP3["Builtin-Prep-3\n(BG1 swap/mut_slice + BG3 SlotBuf + BI1)"]
        BP1 --> BP2 --> BP3
    end

    subgraph G3["Phase 1.1-G3 · 轨 B 测试底座"]
        TB["JrtProfiler A1 -> A2\n-> std_test.ts 切片 B"]
    end

    subgraph G4["Phase 1.1-G4 · 知识包同步 & Pilot"]
        SK["刷新 jenny-coding Skill\n与 jenny_syntax_card"]
        PILOT["Orch-Std-4 Pilot 试水\n(cmp/mod + math/int)"]
        SK --> PILOT
    end

    W1A["Wave 1A 六批次量产\n(L1/L2 纯计算与安全容器 · 25 单元)"]
    W1B["Wave 1B 宿主与迭代补完\n(前置 BG7 + P-23/P-06/P-09)"]

    P37 --> BP1
    DE --> W1A
    BP3 --> SK
    TB --> PILOT
    PILOT --> W1A --> W1B
```

---

## 3. 开工前两轮清障：Phase 1.0（已收官）与 Phase 1.1（新增硬门禁）

### 3.1 Phase 1.0：先导盲测编译器与检查范围清障（5 项全部已完成 ✅）

先导盲测 [`T-20261128-ai-coding-skill-v1`](../../tests/2026-11-28_ai_coding_skill_cleanroom_selfcheck.md) 暴露的 4 项阻塞及后续验收发现的 `D324` 均已通过独立验收合入 `develop`：

| 序号 | 台账编号 | 阻塞现象 | 影响的标准库子域 | 当前状态 |
| :-: | :-: | :--- | :--- | :-: |
| **B-1** | [`D320`](../../ledger/compiler.md)（并 `D290`） | 用户自定义泛型 `struct` 零参关联函数在配对 `.jn` 抛 `TyCoverageError` | 所有泛型容器的 `.new()` / `.with_capacity()` | ✅ **已验收合入**（`83aa9693`） |
| **B-2** | [`D321`](../../ledger/compiler.md) | `arena str` 借出的 `str` 与字面量判等在 `jrt` 误报跨族比较 | Arena 文本借用与比较 | ✅ **已验收合入**（`89b14a10`） |
| **B-3** | [`D322`](../../ledger/compiler.md) | `Vec<arena T>` 调用 `Vec.new()` 在 `jrt` 报无法发射字典 | 复合容器泛型构造 | ✅ **已验收合入**（`89b14a10`） |
| **B-4** | [`D323`](../../ledger/compiler.md) | `jenny_test` 单行断言 `=> err(Variant)` 对 Tier-2 错误并集判等失配 | 多错误源模块蓝图测试 | ✅ **已验收合入**（`89b14a10`） |
| **B-5** | [`D324`](../../ledger/compiler.md) | `check x.jni` 未查配对 `x.jn` 函数体、`run` 未查导入闭包函数体 | `std_factory` 揭盲 `check / run` 门禁完整性 | ✅ **已验收合入**（[`T-20261129-d324-check-scope`](../../handoff/T-20261129-d324-check-scope.md)，`2ac1bf21`） |

---

### 3.2 Phase 1.1：正式启动 `std` 开发前的四道硬清障门禁

遵循 [`AGENTS.md`](../../../AGENTS.md) 铁律 2（单一真值源）与铁律 3（拍板前不改现行规范），以及主线 `S2.7` 对 `jrt.ts` 的文件防撞调度，按以下 4 道门禁有序清障：

#### 门禁 G1：架构提案、模块接口清单与内建补缺提案拍板（✅ 2026-12-02 已全部完成拍板）
1. ✅ **已拍板 [`P-36`](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md#附录-d用户拍板结论2026-12-02)（`P36-Q1`～`Q12`）与 [`BI1`](../../ledger/builtin_inherent_impl.md)**：确立四层 19 模块边界、两级扁平门面（显式花括号 `pub import`）、全线 `isize` 口径、`SlotBuf` 版 `LruCache`（`Q9 = A`），以及内建类型点调用**方案 C**（9 个高频零分配字符串/字符方法下沉 `builtin` + 其余走 `std` 扩展 Trait + 保留自由函数双轨，在 `Builtin-Prep-3` 打通 `D341`）；
2. ✅ **已审定锁定 [`2026-12-01_std_modules_and_interfaces_plan.md`](../2026-12-01_std_modules_and_interfaces_plan.md)（`v2`）**：冻结 Wave 1A 全部 25 个子文件单元的路径命名、公开类型与函数签名契约；
3. ✅ **已拍板 [`P-37`](../../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md#附录-d用户拍板结论2026-12-02)（`P37-Q1`～`Q9`）**：锁定 `BG1`～`BG6`、`D170` 与 `D335`～`D338` 的完整真值源、契约与三切片落地拆分（其中 `as_slice` 维持跟随宿主可变权限不打 `!ro` 并登记观察项 [`AF1`](../../ledger/ai_friction.md#af1)）。

#### 门禁 G2：内建底座与编译器清障四切片（与主线 `S2.7-1`/`S2.7-2` 及轨 B `A1`/`A2` 错峰防撞）

> **防撞车调度原则**：`Builtin-Prep-1/2/3` 均需修改 `library/builtin/*.jni`、`builtins_ast.gen.ts`、`gen.ts` 与 `jrt.ts`，与主线 `S2.7-1`/`S2.7-2` 及轨 B `A1`/`A2` 共享 `jrt.ts`/`gen.ts` 热点文件，**严禁同窗并行改 `jrt.ts`**；而 `Std-Prep-DropEff` 仅触碰前端 `effect_inferencer.ts` 与解析器诊断，可立即与 `S2.7` 并行开跑。

| 清障切片 | 覆盖台账项 | 核心交付内容 | 解锁的标准库批次 | 调度约束 |
| :--- | :---: | :--- | :--- | :--- |
| **`Std-Prep-Frontend`**<br>[交接单](../../handoff/T-20261202-std-prep-frontend.md) · 批次 [`B-20261202-std-prep-frontend`](../../orchestrator/batches/B-20261202-std-prep-frontend/plan.md)<br>*(原 `Std-Prep-DropEff`：`D133` 已于 `6f53a97c` 合入 ✅)* | [`D339`](../../ledger/compiler.md#d339) + [`D340`](../../ledger/compiler.md#d340) + 尾逗号提示 | ① 根治 `D339`：四处同步收紧 `WHITE_BOX` 仅限内建 `Vec`/`SlotBuf`，修复 `effect_inferencer.ts` `aliasTable` 非 `STD_TAGS` 模块调用边传导；② 根治 `D340`：修复配对 `.jni`+`.jn` 双固有 `impl` 规范化实体键三处不一致消 ICE、门面私有 `import` `impl` 泄漏及 `std/mem/mod.jni` 测试段 `swap` 实例化注解；顺手优化构造尾逗号提示 | Batch 1A-6 全部双轨 `get`/`with` 容器（`VecDeque`、`HashMap`、`LruCache`）及 `std.time` | 纯前端/配对静态清障（零 `compiler/runtime/*` 改动），**现在即可与轨 B `A1` 完全并行** |
| **`Builtin-Prep-1`**<br>[交接单](../../handoff/T-20261202-builtin-prep-1.md) · 批次 [`B-20261202-builtin-prep`](../../orchestrator/batches/B-20261202-builtin-prep/plan.md) 第 1 单 | [`BG4`](../../ledger/builtin_gaps.md) + [`BG5`](../../ledger/builtin_gaps.md) + [`BG6`](../../ledger/builtin_gaps.md) 后半 + [`D338`](../../ledger/compiler.md#d338) 前半 | ① 整数位指令（统一返 `isize`，旋转取 `u32`）与有符号安全绝对值（含 `isize.unsigned_abs -> usize` 映射）；② `f64`/`f32` IEEE 754 数学内建（修正 `jrt` 预埋 `round`/`min`/`max`/`clamp`）；③ `Vec<T: NonView + Clone>.extend_from_slice` 并通用补齐 `decl_check` 对 `BuiltinSig.typeParamBounds` 检查 | **Pilot**、**Batch 1A-1**（`cmp`、`math/int`、`math/float`）、`hash` | 交接单已就绪，与轨 B `A1` 在 `jrt.ts` 车道按序错峰串行 |
| **`Builtin-Prep-2`**<br>[交接单](../../handoff/T-20261202-builtin-prep-2.md) · 批次 [`B-20261202-builtin-prep`](../../orchestrator/batches/B-20261202-builtin-prep/plan.md) 第 2 单 | [`BG2`](../../ledger/builtin_gaps.md) + 关 [`D170`](../../ledger/compiler.md#d170) + [`BI1`](../../ledger/builtin_inherent_impl.md) 第一层 | ① `str`/`String`/`literal` 只读字节视图 `as_bytes`（带 `!ro` 禁写，及 `byte_at`/`is_char_boundary`）、`String.from_utf8*`、`char.{from_u32, len_utf8, encode_utf8}`，并下沉方案 C 的 9 个零分配高频方法（字符串 5 项 + `char` 4 项）；② 根治 `D170`：`jrt`/`arena_rt` 字符串 `.len()` 与 `s[i..j]` 统一为 UTF-8 字节偏移（非码点边界报 `INDEX_OUT_OF_BOUNDS`），同步修正 `gen.ts:3199` `forStmt` 字符串码点迭代 | **Batch 1A-3**（`str` 全部 5 单元）、`path`、**Batch 1A-5**（`codec`） | 接 `Builtin-Prep-1` 同批串行 |
| **`Builtin-Prep-3`**<br>[交接单](../../handoff/T-20261202-builtin-prep-3.md) · 批次 [`B-20261202-builtin-prep`](../../orchestrator/batches/B-20261202-builtin-prep/plan.md) 第 3 单 | [`BG1`](../../ledger/builtin_gaps.md) + [`BG3`](../../ledger/builtin_gaps.md) + [`BG6`](../../ledger/builtin_gaps.md) 前半 + 关 [`D335`](../../ledger/compiler.md#d335)～[`D338`](../../ledger/compiler.md#d338) 后半 + [`D341`](../../ledger/compiler.md#d341)/[`BI1`](../../ledger/builtin_inherent_impl.md) | ① `[]T`/`Vec<T>`/`[N]T.swap` 与 `Vec`/`[N]T.as_mut_slice`（`rootPath` 穿透 + [`AF1`](../../ledger/ai_friction.md#af1) `fixRecipe`），落地 `elemFrozen` 全路径穿透根治 `D335`/`D337`，修复 `D336` `[N]T` 共享 `Cell` 回写；② `SlotBuf.{set, swap_slots, clear}` 与已占用槽读写下标（`index_place` + `index_mut_place`，补 `D338` 后半）；③ `arena.jni` `slice_range`（`ret_view = "none"`）登记；④ 打通 `D341`（`[]T`/`[N]T` 扩展 Trait 分派、`P4b` 默认方法与 `mod.fn` 值发射） | **Batch 1A-2**（`slice` 原地重排与排序）、`rand.shuffle`、**Batch 1A-6**（`collections`） | 接 `Builtin-Prep-2` 同批串行 |

#### 门禁 G3：轨 B 针对性轻量测试与 `JrtProfiler` 底座就绪（`A1` → `A2` → `B`）
按 [`2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md`](./2026-11-29_std_lightweight_test_and_jrt_profiler_plan.md)（`v3`）依次合入：
1. **切片 `A1`**（[`B-20261201-jrt-profiler-a1`](../../orchestrator/batches/B-20261201-jrt-profiler-a1/plan.md)）：`jrt` 旁路 `T1/T2` 抽象机计数账本、`Vec` 几何扩容模拟、**内存域二维评分（空间效率 `spaceEfficiency` + 内存局部性 `localityScore`）**与单测异常隔离；
2. **切片 `A2`**：`gen.ts` 可选函数帧/循环标签钩子（默认零发射）、`targetInclusive` 目标模块帧与内部空间归属隔离及开/关语义零差异锁；
3. **切片 `B`**：`compiler/tools/std_test.ts`（`C1`～`C4` 功能安全硬门禁 + `C5` `JrtProfiler` 性能与二维内存域轨迹纯记录零拦截 + `--stage` 留出隔离），正式挂入 `std_factory` 的 `std_test_cmd`。

#### 门禁 G4：编码知识包刷新与 `Orch-Std-4` Pilot 试水放行
1. **强制刷新编码知识包**：在 `Builtin-Prep-1～3` 合入后，同日更新 [`.agents/skills/jenny-coding/SKILL.md`](../../../.agents/skills/jenny-coding/SKILL.md) 与 [`benchmarks/eval/jenny_syntax_card.md`](../../../benchmarks/eval/jenny_syntax_card.md)（升小版本号），写明：① 新增的 `BG1`～`BG6` 内建方法清单；② 全线 `isize` / `isize?` 规则；③ 形参修饰符严格前置（`mut x: T` / `own x: T`）且禁将保留字 `val`/`var` 作标识符；④ `BI1` 点调用导入约定；
2. **执行 `Orch-Std-4` Pilot 试水批**：选取 Batch 1A-1 中最纯粹的 2 个单元（`cmp/mod` 与 `math/int`），预先在 [`library/std/Tapestry.toml`](../../../library/std/Tapestry.toml) 登记模块路由，用本机 Ollama + 授权云端快模型开启 `full_skill` vs `syntax_card` 影子对照实跑，检验 `report_issue` 缺口直报、`K=3 / M=1` 自愈收敛与 `std_test.ts` 门禁配合，复盘确认无系统性摩擦后正式吹响 Wave 1A 六批次量产号角。

> **并行赋能项（不阻塞 Wave 1A 开工，二期 `pkg_factory` 前落地）**：按 [`compiler_query_and_audit_design.md`](../../design/tools/compiler_query_and_audit_design.md) 推进 Phase A（`jenny query` `contract` + `structure` 两镜与两级无 Span `.jnsum` 分片缓存），使智能体无需盲猜方法属于哪个模块，随时可一键拉取 `pub import` 展开后的模块契约与函数 AST。

---

## 4. Wave 1A 模块打造蓝图（纯同步 · 零外部 FFI · 6 批次 25 个实现单元）

所有模块接口严格执行 [`2026-12-01_std_modules_and_interfaces_plan.md`](../2026-12-01_std_modules_and_interfaces_plan.md)（已合并原零散的 `bits` → `std.math`、`ascii` → `std.str`，并将业务练习题 `arena_kv` 移出标准库归入外围生态练习包；全线统一有符号 `isize` 与前置 `mut`/`own` 形参语法）。每批次立项时由主控先行在 `library/std/Tapestry.toml` 登记子模块路径并搭建 `<domain>/mod.jni` `pub import` 门面，确保同批子文件可零冲突并行盲写：

### Batch 1A-1：比较组合子与数学双子域（含 Pilot 试水，3 个实现单元 + `math/mod` 门面）
> **前置**：`Builtin-Prep-1`（`BG4` + `BG5`）已合入（注：`cmp/mod` 零新内建依赖，可最先试水）。

| 物理单元路径 | 核心公共契约概要（详见[接口清单 §3.2–§3.3](../2026-12-01_std_modules_and_interfaces_plan.md#3-layer-1-模块与接口详细规划wave-1a-前半)） | 重点覆盖的语言特性与训练价值 |
| :--- | :--- | :--- |
| `library/std/cmp/mod.{jni,jn}` | `Reverse<T>`（反转 `Ord`）、`min<T: Ord>(own v1: T, own v2: T) -> T`（相等偏左）、`max`、`clamp`、`min_by`/`max_by`、`min_by_key`/`max_by_key`、`then_ordering`/`then_with` | 泛型约束 `T: Ord`、前置 `own` 形参移交、条件 `impl`、`match Ordering` 穷尽分支 |
| `library/std/math/int.{jni,jn}` | 兼容既有 `i64` 四函数；`div_euclid_*`/`rem_euclid_*`、`gcd_*`/`lcm_u64`、无溢出 `midpoint_i64`/`midpoint_isize`、`checked_pow_*`、`ilog2_u64`；收编原 `bits` 的 `is_power_of_two(n: isize)` / `next_power_of_two(n: isize) -> isize?` | 数值字面量自然定型（`G-41`）、`i64.MIN` 溢出防御、位运算符 14 级优先级实战、`ensures` 非负契约 |
| `library/std/math/float.{jni,jn}` + `math/mod.{jni,jn}` | `math/mod` 聚合重导出并声明 `PI`/`TAU`/`E`/`LN_2` 等常量；`math/float` 提供 `abs_f64`/`sqrt_f64`/`cbrt_f64`/`hypot_f64`/`floor_f64`/`ceil_f64`/`round_f64`/`lerp_f64`/`exp`/`ln`/`log2`/`log10`/`powf`/`powi`/`sin`/`cos`/`tan`/`atan2` | IEEE 754 `NaN`/`±0.0`/`±Inf` 边界契约、二层门面 `pub import` 聚合 |

### Batch 1A-2：切片算法、二分检索与双轨排序（参数三态与 `core/03` 视图规则主战场，3 个实现单元 + `slice/mod` 门面）
> **前置**：`Builtin-Prep-3`（`BG1` `.swap` + `as_mut_slice`、`BI1` 点调用方案）已合入。

| 物理单元路径 | 核心公共契约概要（详见[接口清单 §3.4](../2026-12-01_std_modules_and_interfaces_plan.md#34-stdslice拆-ops--search--sort--mod-门面)） | 重点覆盖的语言特性与训练价值 |
| :--- | :--- | :--- |
| `library/std/slice/ops.{jni,jn}` | `first`/`last`、`contains`、`starts_with`/`ends_with`、`mismatch` -> `isize`；零拷贝切分 `strip_prefix`/`strip_suffix` -> `[]? T`、`split_at` -> `([]T, []T)`；原地重排 `reverse<T>(mut s: []T)`、`rotate_left`/`right`、`fill`、`copy_from_slice`、`dedup_to_vec` | `[]T` 只读借用 vs `mut s: []T` 原地修改、可空切片 `[]? T`（`P-27`）、返回视图分层溯源（`core/03`） |
| `library/std/slice/search.{jni,jn}` | `SearchResult { Found(isize), NotFound(isize) }`；`position`/`rposition`（及 `_by`）-> `isize?`、`count_eq`；`binary_search`、`binary_search_by`、`binary_search_by_key`、`partition_point`、`lower_bound`、`upper_bound` | 非错误双态枚举 `SearchResult`、函数类型形参 `fn(T) -> Ordering`、无溢出中点 `lo + (hi - lo) / 2` |
| `library/std/slice/sort.{jni,jn}` + `slice/mod.{jni,jn}` | `is_sorted*`；原地零分配不稳定排序 `sort_unstable<T: Ord>(mut s: []T)`（Introsort/PDQ：快速分区 + 堆排序兜底 + 小区间插入排序，含 `_by`/`_by_key`）；稳定排序 `sort<T: NonView + Ord>(mut s: []T)`（含 `_by`/`_by_key`）；门面可选挂 `SliceExt` | 复杂嵌套循环、`s.swap(i, j)` 对 `UniqueMove` 元素零拷贝交换、`new stack` 临时缓冲与归并辅助缓冲协同 |

### Batch 1A-3：UTF-8 字符串、ASCII、严格数值解析与高吞吐构建器（5 个实现单元 + `str/mod` 门面）
> **前置**：`Builtin-Prep-2`（`BG2` UTF-8 字节视图 + `D170` 根治）与 `Builtin-Prep-1`（`BG6` `extend_from_slice`）已合入。

| 物理单元路径 | 核心公共契约概要（详见[接口清单 §3.5](../2026-12-01_std_modules_and_interfaces_plan.md#35-stdstr合并原-ascii拆-5-个子单元--mod-门面)） | 重点覆盖的语言特性与训练价值 |
| :--- | :--- | :--- |
| `library/std/str/ascii.{jni,jn}` | 收编原 `ascii`：`char`/`u8` ASCII 分类全集（`is_ascii_digit`/`alphabetic`/`alphanumeric`/`hexdigit`/`whitespace` 等）、大小写转换、`is_ascii_str`、`eq_ignore_ascii_case(a: str, b: str)`、`to_ascii_lowercase`/`uppercase` -> `String` | `s.as_bytes()` 只读字节遍历、无隐式整数字面量窄化强化 |
| `library/std/str/search.{jni,jn}` | `contains`、`starts_with`/`ends_with`、`find(s: str, pat: str) -> isize?`、`rfind`、`find_char`/`rfind_char`、`count_matches` -> `isize` | 可空 `isize?`（模式 `is some(idx)` / 值位直接返 `idx` 或 `null` / `??`）、UTF-8 码点边界字节偏移不变量 |
| `library/std/str/transform.{jni,jn}` | 零拷贝返回 `trim`/`trim_start`/`trim_end`/`trim_matches`、`strip_prefix`/`strip_suffix` -> `str?`、`split_once`/`rsplit_once` -> `(str, str)?`；拥有值返回 `replace`/`replacen`、`repeat`、`split_to_vec`/`lines_to_vec`/`split_whitespace_to_vec`、`join`、`chars_count` | **输入 `str` 安全切子串返回（`core/03`）**、元组 `(str, str)?`（`P-29`）、`P-25` `String` ↔ `str` 显式边界 |
| `library/std/str/num.{jni,jn}` | `ParseIntError`/`ParseFloatError`/`ParseBoolError`；`parse_bool`、`parse_i64`/`u64`/`i32`/`u32`/`isize`、`parse_radix_i64`/`u64`、`parse_f64`、`format_radix_i64`/`u64` | Tier-1 精确错误枚举、正负溢出与 `i64.MIN` 极端负边界、`?` 传播与往返恒等契约 |
| `library/std/str/builder.{jni,jn}` + `str/mod.{jni,jn}` | `StringBuilder`（内部封装 `Vec<u8>` 恒保合法 UTF-8）：`new`/`with_capacity`、`push_str`/`push_char`/`push_i64`、`reserve`/`clear`、`to_string_owned`/`into_string(own self) -> String`；门面聚合及可选 `StrExt` | 私有字段封装（`P-26`）、`mut self` 摊还追加 vs `own self` 零拷贝移交 `String` |

### Batch 1A-4：哈希器、词法路径、确定性伪随机与纯值时间跨度（4 个实现单元）
> **前置**：`Builtin-Prep-1/2/3` 相关项已合入。

| 物理单元路径 | 核心公共契约概要（详见[接口清单 §4.1–§4.4](../2026-12-01_std_modules_and_interfaces_plan.md#4-layer-2-模块与接口详细规划wave-1a-后半)） | 重点覆盖的语言特性与训练价值 |
| :--- | :--- | :--- |
| `library/std/hash/mod.{jni,jn}` | `pub trait Hasher`（`write`、`write_u8`/`u32`/`u64`/`i64`/`isize`、`finish`）；`Fnv1a64` 与 `SipHasher13`（`new_with_keys` + `impl Hasher` + `fnv1a_64`/`siphash13` 便捷函数） | Trait 定义与多结构体 `impl`、64 位状态字旋转混合、为 Batch 1A-6 `HashMap` 提供确定性哈希基座 |
| `library/std/path/mod.{jni,jn}` | 纯词法（$\varepsilon = \emptyset$）POSIX/Windows/盘符/UNC 路径：`is_absolute`/`is_relative`/`has_root`、`parent`/`file_name`/`file_stem`/`extension` -> `str?`、`join`/`with_extension`/`with_file_name`/`normalize_lexical` -> `String`、`components_to_vec` | 复杂跨平台状态分支、`str` 零拷贝提取与 `String` 按需构造协同 |
| `library/std/rand/mod.{jni,jn}` | `pub trait Rng`（`next_u64`/`next_u32`/`fill_bytes`）；确定性可复现 `SplitMix64`、`Pcg64`；采样辅助 `gen_bool`、无模偏置 `gen_range_i64`/`gen_range_isize`、`gen_f64_unit`、Fisher-Yates `shuffle<R: Rng, T>(mut rng: R, mut s: []T)` | 泛型 Trait 组合 `<R: Rng, T>`、拒绝采样循环、为 Batch 1A-6 容器模糊差分测试提供标准伪随机源 |
| `library/std/time/duration.{jni,jn}` | 纯值 `Duration`（`{ secs: u64, nanos: u32 }`，零宿主依赖）：`ZERO`、`from_secs`/`millis`/`micros`/`nanos`、`new`、`as_secs`/`subsec_nanos`、`checked_add`/`sub`/`mul`、`saturating_add`/`sub` | 结构体 `invariant`（`nanos < 1_000_000_000`）、算术进位/借位与可空溢出返回 |

### Batch 1A-5：标准二进制/文本编解码三级子模块（3 个实现单元 + `codec/mod`）
> **前置**：`Builtin-Prep-2`（`BG2` + `D170`）已合入。（*注：原草案中的 `codec/arena_kv` 因属具体业务格式练习，按 `P-36` §2.3 移出 `library/std`，改入基准示例与二期 `pkg_factory` `toml`/`json`/`kv` 包中专门锤炼 `BumpArena` 语料。*）

| 物理单元路径 | 核心公共契约概要（详见[接口清单 §4.5](../2026-12-01_std_modules_and_interfaces_plan.md#45-stdcodec三级子模块hexbase64varint)） | 重点覆盖的语言特性与训练价值 |
| :--- | :--- | :--- |
| `library/std/codec/hex.{jni,jn}` | `HexError`；`encode`/`encode_upper` -> `String`、`encode_into(src: []u8, mut dst: []u8) -> isize ! HexError`、`decode` -> `Vec<u8> ! HexError`、`decode_into` | `Vec<u8>` 分配接口与 `mut dst: []u8` 零分配写入双形态、精确错误变体携带故障下标 `isize` |
| `library/std/codec/base64.{jni,jn}` | `Base64Error`；标准与 URL-Safe / 无填充编解码（`encode`/`encode_url_safe`/`encode_no_pad`、`decode`/`decode_url_safe`、`encode_into`/`decode_into`） | 常量查表数组 `[64]u8` + `.as_slice()`（`P-25`）、四字节块与尾填充状态机 |
| `library/std/codec/varint.{jni,jn}` + `codec/mod.{jni,jn}` | `VarintError`；无符号 LEB128 与有符号 ZigZag（`encode_u64`、`decode_u64(src: []u8) -> (u64, isize) ! VarintError`、`encode_i64`、`decode_i64`、`encoded_len_u64`） | 元组解构 `val (v, consumed) = ...`（`P-29`）、7 位移位组装与 10 字节溢出截断防御 |

### Batch 1A-6：工业级安全集合容器全集（`SlotBuf` / `handle(own)` / 双轨访问主战场，7 个实现单元 + `collections/mod` 门面）
> **前置**：`Std-Prep-DropEff`（`D133`）与 `Builtin-Prep-3`（`BG1` + `BG3` `SlotBuf.set`/下标）全部合入，且 Batch 1A-1/2/4（`cmp`、`slice`、`hash`、`rand`）已就绪。

| 物理单元路径 | 核心公共契约概要（详见[接口清单 §4.6](../2026-12-01_std_modules_and_interfaces_plan.md#46-stdcollections7-个容器子单元--mod-统一门面)） | 重点覆盖的语言特性与训练价值 |
| :--- | :--- | :--- |
| `library/std/collections/bit_set.{jni,jn}` | 基于 `Vec<u64>` 的动态位集合 `BitSet`：`with_capacity(nbits: isize)`、`insert`/`remove`/`toggle`/`contains`、`count_ones`、`union_with`/`intersect_with`/`difference_with`、`is_subset`/`is_disjoint` | 私有存储封装、字级位掩码与 `u64.count_ones()` 聚合、集合代数恒等式 |
| `library/std/collections/vec_deque.{jni,jn}` | 基于 `SlotBuf<T>` 的双端环形队列 `VecDeque<T: NonView>`：`with_capacity`、`push_back`/`front`、`pop_back`/`front`、`swap`、`reserve`、双轨读取（`T: Clone` `get`/`front`/`back` + 任意 `T` `with_at`/`modify_at`）与自定义 `drop` | **深度验证 `SlotBuf<T>`（`put`/`set`/`take`）线性契约、2 的幂环形掩码扩容搬迁与自定义 `drop` 逐活槽精确析构** |
| `library/std/collections/binary_heap.{jni,jn}` | 最大堆 `BinaryHeap<T: NonView + Ord>`：`from_vec(own v: Vec<T>)`（$O(N)$ Floyd 建堆）、`push`、`pop`、`peek`/`with_peek`、`into_vec`、`into_sorted_vec`（配合 `Reverse<T>` 即最小堆） | 堆上浮/下沉 `s.swap` 零拷贝移动、堆序不变式校验 |
| `library/std/collections/flat_map.{jni,jn}` | 基于有序 `Vec` 的紧凑映射 `FlatMap<K: NonView + Ord, V: NonView>`：`insert(mut self, own k: K, own v: V) -> V?`、`remove`、`contains_key`、双轨 `get` + `with`/`modify` | 双泛型参数所有权移交、`std.mem.replace` 替换旧值返回、与 `std.slice.binary_search` 组合复用 |
| `library/std/collections/hash_map.{jni,jn}` | 基于 `SlotBuf` + Robin-Hood 开放寻址的 `HashMap<K: NonView + Eq + Hash, V: NonView>`：`with_capacity`、`reserve`、`insert`、`remove`、`contains_key`、双轨 `get` + `with`/`modify`、`get_or_insert_with` 及自定义 `drop` | **无 `unsafe` 工业级哈希表**：探测距离（PSL）置换、墓碑/后移删除、扩容重哈希与 `UniqueMove` 值零泄漏闭环 |
| `library/std/collections/hash_set.{jni,jn}` | 薄封装 `HashMap<T, bool>`（或零字节占位）的 `HashSet<T: NonView + Eq + Hash>`：`insert`/`remove`/`contains`、`is_subset`/`is_superset`/`is_disjoint` | 模块内复合类型零开销委托、集合关系代数 |
| `library/std/collections/lru_cache.{jni,jn}` + `collections/mod.{jni,jn}` | 基于 `handle(own) Entry<K, V>` 主柄池 + `handle Entry<K, V>` 弱柄双向链表 + 索引表的定容 `LruCache<K, V>`：`with_capacity`、`put`、`remove`、`peek`、`get_mut_promoted` | **零 `raw` 指针实现经典双向链表缓存**——全面压测 `next/05` `handle(own)`、`.weak()`、C15 `!= null` 与 `borrow` 守卫作用域及时释放防 `HandleError.Borrowed` |

---

## 5. Wave 1B 模块路线图（`v0.3` `M0.3.1` 落地 `P-02`/`P-39`/`BG7` 后衔接）

待 `v0.3` 入口 `M0.3.1`（见 [`2026-12-06_p02_p39_m0_3_1_landing_plan.md`](../2026-12-06_p02_p39_m0_3_1_landing_plan.md)）完成 [`P-02 v3.2`](../../design/specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md) `FFI-1`～`FFI-4`（含销项 [`BG7`](../../ledger/builtin_gaps.md) 同步宿主 OS PAL 与 `C02 → R18` 升格）、[`P-39 v1.2`](../../design/specs/proposal/container_extensibility_and_inline_buf_proposal.md) `P39-1`～`P39-3`（`InlineBuf` / `into_iterate` / `Phantom`）及 `P-23` `iter fn`/`yield`、`P-06` `Format`、`P-09` 时钟后，无缝切入 Wave 1B，对齐 [`2026-12-01_std_modules_and_interfaces_plan.md`](../2026-12-01_std_modules_and_interfaces_plan.md) §5 与 [`roadmap_v0.3.md`](../../roadmap/roadmap_v0.3.md) §3.2：

1. **Batch 1B-1（统一借用与消费迭代协议挂接 + 二期紧凑容器）**：随 `P-23` + `P39-2` 开放 `iter fn` / `into_iterate(own self)`，为 `std.slice`、`std.str`、`std.collections` 全部容器补挂零拷贝借用迭代器与消费遍历入口，并基于 `P39-1` `InlineBuf<T, N>` 扩充 `ArrayVec` / `SmallVec` 等内联容器；
2. **Batch 1B-2（统一格式化协议 `std.fmt`）**：随 `P-06` 拍板落地 `Formatter` 与 `pub trait Format`（底层复用 Batch 1A-3 已建成的 `StringBuilder`）；
3. **Batch 1B-3（Layer 3 宿主系统能力层生产化，前置 `BG7`）**：在 100% 保留既有 Stage 1 桩签名（确保既有 `E0204` 回归语料零破坏）的基础上，扩充 `std.io`（`Read`/`Write`/`Cursor`/`BufReader`/`BufWriter`）、`std.fs`（`File`/`Metadata`/目录操作）、`std.net`（纯值 `IpAddr`/`SocketAddr` + `TcpStream`/`TcpListener`/`UdpSocket`）、`std.env`、`std.process`（防注入 `Command` 构建器）与 `std.time`（`Instant`/`SystemTime`，并重导出 Batch 1A-4 `Duration`）。

---

## 6. 三线标准作业程序（SOP）与摩擦回哺闭环

### 6.1 单个 `std` 模块的四步生产流（Worktree 原位脱敏 + 缺口直报协议）

> **模块门面与文件布局约定**：严格遵循 [`P-36`](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md) §2.2“对外两级扁平门面（`library/std/<domain>/mod.jni` 经 `pub import` 聚合重导出）+ 对内 150～300 行独立子文件”；每批次开工前由主控预先在 [`library/std/Tapestry.toml`](../../../library/std/Tapestry.toml) 登记子模块路由，防止同批并行写冲突。

```mermaid
sequenceDiagram
    participant D as 设计线 (前沿大模型)
    participant O as 编排器主控 (Worktree 原位管控 & 轻量门禁)
    participant C as 编码线 (廉价小模型 · 仓外空目录 + 禁访外文件提示)
    participant A as 验收线 (异构前沿大模型 · 对抗守门)

    D->>O: 1. 按全接口规划清单写 <unit>.jni (含契约 + 隐藏 jenny_test)
    O->>O: 静态校验 .jni；备份原版后写入连围栏置空脱敏版 <unit>.jni (保 STD_PKG_ID="std")
    O->>C: 2. 一次性投喂 ContextPack (预估 ~4k-7k Tokens，含刷新后 Skill/语法卡)
    alt 模型发现上下文缺失或契约矛盾 (不强求硬凑完稿)
        C-->>O: 返回 report_issue (CONTEXT_GAP / CONTRACT_CONFLICT / SPEC_FRICTION)
        O->>O: 还原原版 <unit>.jni，记录问题点并转人工评估
    else 模型返回首稿 <unit>.jn
        C-->>O: 返回首稿 <unit>.jn (固化 snapshots/seq_001.jn)
        loop 仅 errorCount > 0 时触发编译自愈 (最多 K=3 轮，警告只记录不重跑)
            O->>O: 在任务 Worktree 跑 jenny check <unit>.jn --ai-json
            O->>C: 合并 segments 与 pairedDiagnostics 错误，注入位点与 fixRecipe
            C-->>O: 返回修复后 <unit>.jn
        end
        O->>O: 3. 还原原版 <unit>.jni (校验零 diff)，跑基础快检 + std_test.ts (C1~C5)
        alt 撞红隐藏蓝图测试 (最多 M=1 轮黑盒续聊)
            O->>C: 仅回传“断言 #k（被测函数 fn）：失败种类”(零源码/零行号泄露)
        else 预检全绿
            O->>A: 4. 注入代码 + std_test.ts (含 JrtProfiler T1/T2 轨迹) + attempts.jsonl
            A->>O: 写留出对抗探针(含状态序列差分测试) + 逐条摩擦五向归因
        end
    end
```

### 6.2 多模型梯度横向盲测机制（Coder Matrix）
为避免单一廉价模型的个体偏好误导语言改进决策：
- **常规单元（约 70%）**：单编码器运行（默认高性价比快模型，如 `claude-haiku-4-5` 或 `gemini-4-flash`），优先保障标准库建设吞吐与低成本；
- **标尺抽样单元（每批次抽 1～2 个代表单元，约 30%）**：开启编排器 `impl_matrix`，对同一份盲盒 `.jni` 同步盲跑 **3 个梯度模型**（例如：① 超小端侧档 `qwen2.5-coder:3b`；② 云端轻量快模型 `haiku` / `flash`；③ 中档主力模型 `sonnet-low` / `neon-medium`）。仅主编码器结果进入任务分支验收合入，其余梯度模型的完整 `attempts.jsonl` 同步汇入摩擦分析与 SFT/DPO 语料库。
- **决策价值**：若某语法点在三个梯度模型上均高频报错，说明是实打实的 **Skill 缺口或语言表面摩擦**；若仅 `3B` 写错算法而快模型与中档模型首稿全过，则准确归入 `MODEL_FLOOR`，避免对语言做过度补丁。

### 6.3 每批次摩擦五向分流与迭代节奏（Batch Retro）

每完成 1 个批次（3～7 个单元），必须执行一次 **批次摩擦复盘（Batch Retro）**，所有在 `attempts.jsonl` 中导致 `attempt > 1` 的失败事件按五类去向闭环处置，不留模糊地带：

| 归因类别 | 判定标准 | 闭环动作与落盘位置 | 生效时点 |
| :--- | :--- | :--- | :--- |
| **`SKILL_GAP`** | 现行规范明确且合理，但 [`jenny-coding` Skill](../../../.agents/skills/jenny-coding/SKILL.md) 未提及或缺少正反对照卡片 | 更新 `.agents/skills/jenny-coding/` 与 [`jenny_syntax_card.md`](../../../benchmarks/eval/jenny_syntax_card.md)，升小版本号 | 下一批次立即生效，观察同码复发率是否归零 |
| **`DIAG_RECIPE_WEAK`** | 编译器报错码正确，但 `message` 或 `fixRecipe` 表述抽象/误导，导致模型修错方向（`Heal` 轮数 ≥ 2） | 开编译器诊断文案优化小单，改进 `next/08` 注册表与对应 `FIX_*` 处方 | 随下一编译器批次合入 |
| **`COMPILER_DEFECT`** | 编译器内部异常、合法写法误拒、非法写法漏放或 `jrt` 假错误 | 经 `ledger_seq.ts` 领 `Dxxx` 登记 [`docs/ledger/compiler.md`](../../ledger/compiler.md) 并补最小复现 | 阻塞当前批次的优先修，非阻塞项排期修 |
| **`SPEC_ERGONOMICS`** | Skill 已写明、诊断也清晰，但多模型在自然编码直觉下仍反复踩坑（铁律 5 同根因连续两批复发） | 经 `ledger_seq.ts` 领 `AFxx` 登记 [`docs/ledger/ai_friction.md`](../../ledger/ai_friction.md)，积累实测频次证据；满两批复发则起草语言微调提案报用户裁定 | 用户拍板前绝不私改规范 |
| **`MODEL_FLOOR`** | 与 Jenny 语法无关的纯算法边界失误（如二分查找死循环、Base64 填充算错） | 直接收入 `pref_dpo_pairs.jsonl` 与 `traj_self_heal.jsonl` 作为阶段二训练负样本/自愈样本 | 留供阶段二 SFT/DPO 消化 |

---

## 7. 验收质量红线（绝不因快模型编码而降格）

每个合入 `library/std/` 的模块单元，无论编码线用了多廉价的模型，准出时必须同时满足以下 6 条硬标准：

1. **Checklist 与接口总表合规**：严格匹配 [`2026-12-01_std_modules_and_interfaces_plan.md`](../2026-12-01_std_modules_and_interfaces_plan.md) 并在 [`library/std/CHECKLIST.md`](../../../library/std/CHECKLIST.md) 勾选登记，无私造膨胀 API，全线 `isize` 与形参三态一致；
2. **零诊断通过**：`node compiler/src/jenny.ts check` 零错误、**零警告**（`W` 码同样要求清零），配对检查 `E0107`/`E0108` 全绿；
3. **双层测试与 `std_test.ts` 全过**：设计线预埋的基础 `jenny_test` + 验收线独立编写的留出对抗探针在 `std_test.ts`（`C1`～`C4` 硬门禁 + `--strict-handles`）下 100% `pass`（零 `leak`、零 `violation`、零轻微级存活 guard 事件），且 `C5` `JrtProfiler` 轨迹已完整记录；
4. **容器/编解码必过状态机差分测试**：Batch 1A-5 与 1A-6 的全部编解码器与容器单元，验收探针须包含 **不少于 2,000～10,000 步确定性伪随机操作序列测试**（使用 `std.rand.SplitMix64` 固定种子对比简单参考模型，校验长度、元素值与自定义 `drop` 析构计数恒等）；
5. **安全边界洁净**：Wave 1A 模块一律要求**零 `@unsafe`**；仅逃逸守卫或未来 Arena 外围包按规范最小范围使用 `@safe`，且每处 `@safe` 须写明为何满足存活不变量；
6. **语料与摩擦完整归档**：本单 `attempts.jsonl` 非空（首稿 `seq=1` 已完整捕获），验收报告已给出摩擦归因汇总，幂等 `export-corpus` 成功导出 SFT/Self-Heal/DPO 记录。

---

## 8. 向第二阶段（外围库 `pkg_factory` 开放小模型自主设计 + 实现）的衔接条件

当本计划中的 `library/std` Wave 1A 核心模块建成、`jenny query` Phase A（符号反查模块与展开门面 `.jni`）落地、且小模型在 `packed_loop` 下的高频 `SKILL_GAP` 与 `DIAG_RECIPE_WEAK` 摩擦趋于收敛后，无缝切入 [`2026-11-28_orchestrator_std_extension_plan.md`](./2026-11-28_orchestrator_std_extension_plan.md) §3 定义的**编排器第二阶段（`pkg_factory`）**：
1. 选题扩展至标准库以外的独立生态包（如基于 `BumpArena` 零拷贝的 `kv`/`csv`/`json`/`toml` 解析器、`cli`、`url` 等，补齐 `BumpArena` 与 `gc` 内存域实战训练语料）；
2. 借助 `jenny query` 按需检索 `library/std` 公共契约，**把 `.jni` 模块蓝图设计与 `.jn` 代码实现同步开放给廉价小模型处理**；
3. 前沿大模型集中精力守住最终双向验收关口（审查契约完备性 + 运行留出对抗探针），观测小模型从“按图施工”升级到“用 Jenny 设计模块契约”的完整表现。
