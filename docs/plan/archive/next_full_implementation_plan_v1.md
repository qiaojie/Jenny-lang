> **【已归档 · v1 历史版本，2026-11-22】** 本文件为 2026-10-29 起草的旧版全量实现规划原件归档。因 2026-11-15 全局路线图重整（`S2` 同步存储域完成后先在 `v0.2` 落地第一版 C99 后端与 `libjenny_rt v1`，`v0.3` 建 `std v1` 与 `next/06` FFI，`v0.4` 再推进多线程与异步纤程），且 `S0`–`S2.2`、`P-31`、`P-32`、`D209` 等大量工作已完成，本版规划已产生漂移。**现行全局实施计划请见重写后的 [`next_full_implementation_plan.md`](../next_full_implementation_plan.md)（v2）**；本文件仅作历史裁定原文（§7、§8）与早期过程查证之用，不再维护。

---

# `next/` 规范全量实现与解释器运行期验证整体规划（M2b–M6）

> **状态**：**已拍板**（2026-10-29 立项；同日按评审意见修订，§7 全部采纳建议，见“拍板结论”）。**S0.1 M2b-1 独立复验 2026-10-29 通过**（首次复验查出 B1/M1，R8 修复后第二次复验通过）。**阶段 1 进行中**：S1.1 有条件通过（2026-10-30 第四轮验收）；**S1.2 实施完成**（谓词封闭表 K-2 + E25，验收 M1 / m1 已修复提交）；**S1.3 静态+jrt 两侧实施完成、第五轮验收修复已提交**（2026-10-30：B1 栈 `dyn` 擦除边视图化；B3 容器/构造字段位擦除；M1 泛型字典实参单求值；M5 `mut dyn` 独占借用双向拦截；见 §8.5），待复验。**S1.4 实施完成**（2026-10-30：`effect_inferencer` + `BoundsProver` + 模块图/包授予 + `E0905` 字面量过拟合审计 + 多模块装载 + `E0513` 孤儿规则，挂账 S1-11/S1-12 均清零，见日志）；**2026-10-30 验收不通过**（B1 BoundsProver 事实不随赋值/分支/循环/结构修改失效；B2 F7 根包授予未按裁定落地、无授予条目即无约束；B3 跨模块方法调用与 C 函数值漏传播；B4 `E0905` 判定较规范收窄未经裁定；另 M1–M4，见[验收报告](../../tests/2026-10-30_s1_4_acceptance.md)）；**验收修复已实施**（B1 序号戳失效模型 + `UNCHECKED_OOB` 违例类；B2 `[package]` 授予 + 缺省空集 + std dep 条目 + `E0514`；B3 全模块方法并集 + fn 值位传播；B4 `E0905` 按规范两位独立判定；M2 目录树包边界；M3 装载闭包环；m3 跨文件行渲染；裁定见 §8.6）；**2026-10-30 第二轮验收不通过**（B2/B4 与 M1–M4 关闭；遗留 B1′ 循环条件路径下界未失效、B3′ 跨包方法调用不传播；新 M5 `E0905` 排除口径未回填规范且可被哑分支绕过，待裁定；见验收报告第二轮）；**第二轮验收修复已实施**（B1′ `loOf` 全链墓碑 + 循环定向失效；B3′ `allMethods` 全闭包并集；M5 裁定 `E0905` 暂不输出、语料转 gap；m4–m7 修齐；`regress.ts` 25/25，E16 294 条 run 214/214·gap 80，E23 378 单元缺陷 0/0，E24 65.8%）；**2026-10-30 第三轮验收有条件通过**（B1′/B3′ 关闭；条件：M6 包根向上查找修复、`E0905` 按用户新裁定退役同批落地，见 §8.6）。**当前阻塞门禁：`S1.4b` 阶段 1 规范缺口集中论证与回填**（[`s1_spec_gaps_argumentation_plan.md`](./s1_spec_gaps_argumentation_plan.md)，等 `T-1`～`T-5` 论证裁定并修订好规范后再继续 `S1.5` 与阶段 2）。实施与验收分两条线进行，见 §3.4
> **路线调整（用户 2026-11-15 定，2026-11-16 重申；以 [`ROADMAP.md`](../../../ROADMAP.md) 为准）**：本规划的阶段顺序不再适用于阶段 2 之后。阶段 2（M5 同步存储域）完成后**先做原阶段 4 的 C99 后端与同步运行时 `libjenny_rt v1`**（[`roadmap_v0.2.md`](../../roadmap/roadmap_v0.2.md)），目的是用原生代码与 ASan / UBSan / LSan 充分验证现行内存模型；next/06 FFI 随第一版 `std`（`v0.3`）；**原阶段 3（M6 异步与并发，next/02、next/03 升格）置后到 `v0.4`**。下文阶段 3、4 的内容保留作依据，排期以路线图为准。

> **前置**：
> - 公理层与 K5 联合核对通过，落地批次 B0–B7 已全部完成（[`k5_landing_batches_plan.md`](./k5_landing_batches_plan.md)），[`core/00`–`05`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) 与 [`next/00`–`05`](../../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 规则已同步；
> - 编译器 C1 前端（133 条产生式全量可解析）、C2（M1 所有权底座）、C3（M2 视图溯源 + K-1 两层摘要 `FlowImpl`）已准出（[`2026-10-28_m2_exit_report.md`](../../tests/2026-10-28_m2_exit_report.md)）；
> - 规范语料（[`spec_corpus_plan.md`](./spec_corpus_plan.md)，96 码 218 条）与 K0 公理语料（[`35_k0_axiom_examples.md`](../../design/specs/tests/35_k0_axiom_examples.md)，71 条源码 + 13 条 `A13-R` 运行时故障注入）已就位；
> - M2b-1 JS 参考执行与 `jrt` 审计运行时已准出：§7 指标 1–6 达成，2026-10-29 第二次独立复验通过（[`m2b_reference_execution_plan.md`](./m2b_reference_execution_plan.md)，[准出报告](../../tests/2026-10-28_m2b1_exit_report.md)，[复验报告](../../tests/2026-10-29_m2b1_independent_review.md)）。
> **定位**：落实 2026-10-28 路线调整（用户：“先把 c99 后端实现延后，先把语言规范都推至成熟”）。以 **JS 参考执行 + `jrt` 审计运行时** 为伴随式运行期验证底座，实现 MVP 剩余里程碑（M3、M4）与 `next/` 扩展卷组（M5、M6，对应组件 `K-2`–`K-7`），做“静态诊断 ↔ 运行期后果”双向验证，**逐卷**把 `next/` 推至“现行”；C99 后端（M2b-2）置于最后。
> **本计划的首要产出是规范缺陷的发现与修订**，实现是发现缺陷的手段；规范缺陷的处置见 §5。

---

## 1. 现状盘点与核心路线调整

### 1.1 四个维度的就绪度（2026-10-29 实测）

| 维度 | 已有基础 | 剩余缺口 |
| :--- | :--- | :--- |
| **规范与公理层** | `core/00`–`05`、`surface/01`–`03`、`next/00`、`08`、`09` 为现行；`next/01`–`05`、`07` 的 L0 安全公理已随 K5 B0–B7 落入条文，成熟度为候选 | [`next/06_domain_boundary.md`](../../design/archive/v0.2-working-specs/specs/next/06_domain_boundary.md)（Part A 跨域迁移通道 API、Part B `raw T` FFI 细则）为草案、含 `🔬` 待拍板；`next/03` M-S06（域结束协议独立成节）与 D-2 暂缓；挂账规范缺口见 §7 |
| **编译器前端与静态检查** | 133 条产生式（含全部 `next/` 语法）可解析为 Surface AST，由 `feature_gate.ts` 报 `E0109` 门禁；M1、M2 码已实现 | `node compiler/tools/spec_corpus.ts`：96 / 96 码具备正反例，共 218 条，`run` 93 / 93 通过，`gap` 123 条，`known` 2 条（F3、F4） |
| **JS 解释器与 `jrt` 运行时** | `jrt.ts` 具备存储单元 `Cell`（带代际号 `gen` 与 `dead`）+ 资源 `Res`（带 `rc` 与 `dropping`）+ 位置引用 `Loc`；`gen.ts` / `run.ts` / `ref_exec.ts` / `fuzz.ts` 打通 MVP 核心层 `A1`–`A8` | 待扩展：`dyn Trait` 装箱与分发、泛型实例化字典、`new stack` 帧栈、`HandleTable` 与 `borrow` / `rcheck`、`ArenaTable` 与 `KR` 读者计数、`gc` 统一 RC + `KA`/`KB` 守卫 + 后备追踪、确定性 `Fiber` 调度、`FiberLocal`/`ThreadLocal` 槽与域结束七步 |
| **验证与回测基线** | [`regression_catalog.md`](../../design/specs/tests/regression_catalog.md) E1–E24 全绿（24 / 24，E24 为差分模糊）；`node compiler/tools/k0_axiom_examples.ts`：35 号 71 条中 `run` 29 / 29 通过，`gap` 6 条，`parse` 36 条 | 35 号 `gap`：`A2-P3`、`A4-P3`、`A4-N4`、`A8-P1`、`A8-N1`、`A8-P2`；`parse` 36 条与 `A13-R` 13 条待实跑；M2b-1 挂账 R6-F1、R6-F2（见 §7） |

### 1.2 核心战略调整：以 `jrt` 解释器先行贯通 M3–M6，C99 后端统一后置

原 [`compiler_rearchitecture_plan.md`](./compiler_rearchitecture_plan.md) §4 / §8 设想在 M2 后即写 C99 后端（M2b-2），并在 M5 写 C99 运行时原型（K-6）。M2b-1 准出数据（语料 299 单元、约 1.1 万变异体、累计 391,064 步，健全性缺陷 0；首轮差分即查出 11 例参考执行过严与 seed 缺陷，见准出报告 §4–§5）表明参考执行改动成本低、能把规则直接变成可执行验证。本规划据此调整：

1. **静态检查与 `jrt` 运行期语义同步演进**：从 M3 到 M6，每放开一批语言特性，同时实现**编译器静态检查**与 **`jrt` 参考执行语义**，用 `spec_corpus`、35 号语料、`ref_exec.ts` 与 `fuzz.ts` 做“静态诊断 ↔ 运行期真实违例”双向验证；
2. **`jrt` 承接 K-6 的首发运行期验证职责**：在 `jrt` 的 `Cell / Res` 架构上实现统一句柄表、Arena 表、GC 统一引用计数 + 确定性后备追踪器、单线程确定性协作式 `Fiber` 调度器（`DeterministicSim`）及域结束七步状态机，跑通 35 号 `A13-R1`–`R13` 故障注入；
3. **C99 后端（M2b-2 + K-6 C99 实现）移至阶段 4**：`next/` 各卷升为现行后实现 C99 后端，以 `jrt` 的析构事件流与执行结果为黄金真值做第二轮差分，避免在语义打磨期双线维护两套后端；
4. **GC 原生机制的参考原型提前到阶段 2**（2026-10-29 用户决定，§7 G1）：next/03 §3 根枚举（影子帧、安全点活跃集、复合根、析构后摘根）与 §7 `trace_fn` / `detach_fn` 合成是原生后端的代码生成义务，`jrt` 若只靠自身的真实存活集合就验证不到它们。因此在阶段 2 先抽出共用降级层的 GC 部分（`compiler/src/backend/lower/`：根布局与类型描述符），JS 后端按它登记根、按它生成的描述符追踪与拆边，`jrt` 用独立的真值审计它；C99 后端在阶段 4 复用同一份降级层产物，`jrt` 审计模式即其参考原型与真值。

---

## 2. 阶段划分与依赖总图

全路线分为五个阶段（阶段 0 至阶段 4），严格按组件依赖序推进：

```mermaid
flowchart TD
    P0["阶段 0：M2b-1 独立复验\n参考执行底座复验通过后才被后续阶段依赖"]
    P1["阶段 1：M3 + M4 + next/01\n类型良构 / new 组合矩阵 / K-2 谓词封闭表 / Trait 与 dyn / Effect / 模块图\n阶段末：next/01 升格"]
    P2["阶段 2：M5 同步存储域 (next/07 + 05 + 04 + 03)\n静态 K-4/K-5 + jrt K-6：new stack / Handle / Arena / GC\n阶段末：next/07、05、04 升格"]
    P3["阶段 3：M6 异步与并发域 (next/02)\nK-3/K-7 + jrt 确定性纤程调度 + 域结束全闭环\n阶段末：next/03、02 升格"]
    P4["阶段 4：next/06 裁定与实现 + C99 后端对齐 (M2b-2)"]

    P0 --> P1 --> P2 --> P3 --> P4
```

**关键依赖关系说明**：
- **为什么 `next/01`（Trait 与泛型）并入阶段 1**：`next/02`–`05` 的宿主承载检查（`TreeOnly`、`ArenaStorable`、`DomainBound`、`MayContainStrongGc`）与并发边界（`Send` / `Sync`）全部依赖 [`next/01`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) §4.1 的内建标记特征与 §4.3 的**谓词封闭表（组件 `K-2`）**；擦除载体（`dyn Trait` / `heap dyn` / `heap fn`）也是 K5 `M-K5-06`（擦除点推导事实并入）的前置载体。
- **为什么 M5 先于 M6**：冷 `Fiber` 的 `FrameBorrows`（含 `gc` 见证锚定根 `{w}` 与 `arena` 借用绑定 `{b}`）、跨 `.await` 的 guard 持有、域结束七步的第 1 步与第 2–7 步衔接，均以 `gc`、`arena`、`handle`、`borrow` 的类型与守卫机制（`K-4`、`K-5`、`K-6`）为前置。
- **为什么 `next/03` 在阶段 3 末才升格**：其域结束协议第 1 步（活跃纤程取消展开、`FiberLocal` 封闭）依赖 `next/02` 的纤程语义，阶段 2 只能实跑第 2–7 步。

---

## 3. 切片纪律与升格判据

### 3.1 每切片的完成条件

每个切片遵循 [`git_commit.md`](../../rules/git_commit.md)：一次 `feat` 实现提交 + 一次 `docs` 日志与 `MEMORY.md` 提交。切片完成须同时满足：

1. `node compiler/tools/regress.ts` 全绿，基线变化在日志中说明并更新回测清单 §1；
2. `ref_exec.ts` 与 `fuzz.ts` **健全性缺陷 = 0**（检查器接受 ∧ `jrt` 违例或泄漏）；新放开的语法同批纳入 `fuzz.ts` 变异算子覆盖；
3. **用例随规则同行**（AGENTS.md §3.3 第 5 条）：本切片翻转为 `run` 的 `spec_corpus` / 35 号用例、新增的 `jrt` 自检与故障注入用例，同批登记 [`regression_catalog.md`](../../design/specs/tests/regression_catalog.md)，`node compiler/tools/regress.ts --catalog` 一致；
4. **反例运行级验证**：本切片每个翻转为 `run` 的反例，除检查器报出期望码外，还要绕过静态检查送入 `jrt`，记录 `jrt` 是否独立捕获该规则所要防止的后果（`UAF`、`STALE_REF`、`RUNTIME_BORROW_VIOLATION`、`ArenaError.Invalid`、`HandleError.Invalid` 等）。捕获不到的，按 §5 判定是规则过严、反例写法问题还是 `jrt` 缺口，并登记；
5. 发现的规范缺陷按 §5 登记，不在切片内自行改规范。

### 3.2 阶段末独立复验

阶段 1–3 末各设一个**独立复验切片**（AGENTS.md 教训 10）：由主线复跑 `regress.ts`、`spec_corpus.ts`、`k0_axiom_examples.ts`、`ref_exec.ts`、`fuzz.ts`（多种子），并对本阶段的检查器与 `jrt` 扩展做只读评审；复验结论落 `docs/tests/`。复验未通过不进入下一阶段。

**公开 `skip()` 四类数字（S2.1b-5 第 5 项，2026-11-10 起）：** 阶段末复验报告要列 `skip()` 四类——`reported`（已报别的诊断）、`gated`（门禁内，随 S2.2–S2.7 放开）、`external`（外部成员，surface/02 §7 第 7 条允许）、`capability`（能力缺口，检查器推不出就放行）——在全部单元与被接受单元里的次数，口径用 `node tools/skip_gate.ts --census`（规范语料、35 号、seed_10），并与上一次复验对照。被接受单元里 `capability` 必须为 0（E34 门禁），`gated` 与 `external` 按归属切片 / 规则名列出。**这取代 M2 的 Q4 约定**（[M2 日志](../../log/2026-10-28_m2_view_borrow.md)：“未知类型不报，每切片统计跳过点位数写入准出报告”——未知不连坐、只统计不设限）：未知不再默认放行，每一个放行点都要落在这四类之一，且 `capability` 为 0 才能准出。

### 3.3 逐卷升格判据

某卷从“候选”升为“现行”，在阶段末独立复验通过后进行，须同时满足：

1. 该卷未决项清零，纸面推演 0 🔴，跨卷矩阵无 `🔬`（沿用 [`vnext_domain_maturation_plan.md`](./vnext_domain_maturation_plan.md) §2 门禁；该计划其余部分已由 K 系列与 B0–B7 取代，仅引用其门禁定义）；
2. 该卷每个诊断码的 `spec_corpus` 正反例全部 `run` 通过（退役码除外）；
3. 该卷涉及的 35 号用例（含 `A13-R`）全部实跑通过；
4. 该卷的动态语义在 `jrt` 中有可审计模型，§3.1 第 4 条的反例运行级验证结论已记录；`next/03` 另须 §3 根枚举与 §7 描述符合成经 S2.6 / S3.2 / S3.4 审计（§7 G1）；
5. 该卷依赖的其他卷已为现行，或其依赖部分已在本阶段实跑。

升格同批将该卷诊断码在 `next/08` 由 `vnext` 改为 `现行`，`diag-sync` / `diag-check`、`spec_audit` 全绿。预期节奏：阶段 1 末 `next/01`；阶段 2 末 `next/07`、`05`、`04`；阶段 3 末 `next/03`、`02`；阶段 4 视裁定处理 `next/06`。

---

### 3.4 实施与验收分工（2026-10-29 用户决定）

- **实施线**：按 §4 逐片实施，遵守 §3.1；每片完成后先 `feat` 再 `docs` 提交，在日志中写明本片声称达成的验收项（翻转的用例、回测基线变化、登记的规范缺陷）。
- **验收线**：对每片做只读验收，不改实现代码；探针写在临时目录，需要固化为用例的写进验收报告，由实施线补入。报告落 `docs/tests/<日期>_<切片>_acceptance.md`，结论为通过 / 有条件通过 / 不通过。发现分三级：
  - **Blocker**：健全性缺陷、规则与规范不符、生成物手改、范围越界（放开了未到期的门禁）、声称的验收项复现不出；
  - **Major**：反例运行级验证缺失或结论不实、回测清单未登记、统计口径有误、规范缺陷未按 §5 登记而在切片内自改；
  - **Minor**：文档、措辞（R-D）、提交格式。

  Blocker / Major 未清不进入依赖它的切片；Minor 可在下一片顺带处理。阶段末独立复验（§3.2）与升格核对（§3.3）也由验收线执行。
- **每片验收清单**：
  1. **范围**：diff 只含本片内容；本片未放开的构造仍报 `E0109`；未改动 §4 之外的语言行为；
  2. **真值源**：新诊断码的名字、含义、出处与 next/08 一致；`grammar-check` / `diag-check` / `attr-check`（E1–E3）通过；无手改生成物；规范改动都能追到 §7 拍板结论或 §8 的裁定；
  3. **回测**：独立复跑 `regress.ts` 全绿；基线变化与日志说明逐项对应；`regress.ts --catalog` 一致；
  4. **语料**：声称翻转为 `run` 的 `spec_corpus` / 35 号用例逐条复跑；进度数字用 `spec_corpus.ts`、`k0_axiom_examples.ts` 实测，与日志一致；
  5. **反例运行级验证**（§3.1 第 4 条）：抽查翻转的反例，绕过检查器送入 `jrt` 复现记录的后果；捕获不到的须已按 §5 判定并登记；
  6. **健全性**：`ref_exec.ts` 健全性缺陷 0；`fuzz.ts` 至少两个种子（含一个实施线未用过的种子）各 5000 次为 0；“未验证”比例不升，或升高有说明；
  7. **独立性**（§6 第 1、4 条）：`runtime/`、`backend/js/`、`backend/lower/` 不 import `verify/` 的结论；GC 审计真值不由降级层产物推出；
  8. **对抗探针**：对本片每条新规则构造至少一组漏报探针与一组误报探针，检查器与 `jrt` 两侧各跑一次；
  9. **文档与提交**：计划状态、日志、`MEMORY.md`、回测清单同步；提交按 [`git_commit.md`](../../rules/git_commit.md)；
  10. **矩阵覆盖**（S2.1b-5）：新增的视图来源、中转、去向或值形态已加入矩阵（[检查器默认拒绝计划](./s2_1b_checker_fail_closed_plan.md) §4）；
  11. **`skip()` 计数**（S2.1b-5）：`skip()` 四类（`reported`、`gated`、`external`、`capability`）计数无上升（`node tools/skip_gate.ts --census` 与上一片对照），门禁内的跳过随切片减少。

## 4. 分阶段切片规划

### 4.1 阶段 0：M2b-1 独立复验

| 切片 | 内容 | 准出标准 |
| :--- | :--- | :--- |
| **S0.1 M2b-1 独立复验**（✅ 2026-10-29 通过，[复验记录](../../tests/2026-10-29_m2b1_independent_review.md)） | 按 [`m2b_reference_execution_plan.md`](./m2b_reference_execution_plan.md) §7 指标 6，主线复跑 E18–E24 与 `fuzz.ts`（另取种子），只读评审 `jrt.ts`、`gen.ts`、`run.ts` 与 R0 语义对照表的一致性，重点核查 §6.1 独立性护栏（`backend/js/`、`runtime/` 不 import `verify/`） | 复验报告落 `docs/tests/`；M2b-1 计划状态改为“已准出”；复验发现的问题处置完毕 |

### 4.2 阶段 1：M3 + M4 + `next/01` —— 类型良构、Trait/泛型、谓词封闭表与 Effect（组件 `K-2` + `C4`）

对应规范：[`core/01`](../../design/archive/v0.2-working-specs/specs/core/01_types.md)、[`core/04`](../../design/archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)、[`surface/02`](../../design/archive/v0.2-working-specs/specs/surface/02_modules_and_blueprint.md)、[`surface/03`](../../design/archive/v0.2-working-specs/specs/surface/03_stdlib_surface.md)、[`next/01`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md)。

| 切片 | 静态检查器实现 | `jrt` 解释器与降级扩展 | 验收语料（`gap/known` → `run`） |
| :--- | :--- | :--- | :--- |
| **S1.1 声明规则、类型良构与 `new` 组合矩阵**　✅ 有条件通过（2026-10-30 第四轮验收；遗留 m-4-1～m-4-3 随 S1.2 验收核对，见[验收报告](../../tests/2026-10-30_s1_1_acceptance.md)第四轮） | 1. 声明处类型可见（`E0311`）与字面量无上下文定型拒绝（`E0312`），同批迁移旧测试中未标注的局部变量（关闭 F6），并补齐类型推断后关闭 R6-F2（无标注绑定上 `drop` 漏报 `E0221`）；<br>2. 字面量越界（`E0313`）、结构体字段重复/缺失/未知（`E0314`、`E0315`）、模式形状（`E0319`）与 `match` 穷尽（`E0337`，§8.1 S1-4）、`val` 可反驳模式拒绝（`E0320`）；<br>3. `new` 引用构造器直接嵌套禁令（`E0304`）、实例化后组合矩阵检查（`E0305`）、`new` 缺初始化体（`E0306`）、`drop` 作用于非拥有位置（`E0307`）；<br>4. 错误载荷 `TrivialCopy ∧ Send` 检查（`E0217`）与 `parent` 链唯一性（`E0218`）；<br>5. 按 §7 裁定修复 F3、F4，落地 R6-F1。 | 1. 构造求值次序：书写初始化式按书写顺序，省略字段默认值随后按声明顺序（§8.1 S1-2，收口 R0 G8）；<br>2. 构造事务次序（全部初始化式成功后才分配并移入）运行级验证（35 号 `A2-P3`）；<br>3. 错误类型合成方法 `message()`、`declared_message()`、`format()` 及 `parent` 链在 `jrt` 中的完整运行行为；<br>4. `ref_exec.ts` 驱动器支持原本因 F3、`E0315`、`E0320` 跳过的用例。 | • `spec_corpus`：`E0217`、`E0218`、`E0304`–`E0307`、`E0311`–`E0315`、`E0319`、`E0320`、`E0501`；<br>• `known` 清零（2 → 0）；<br>• 35 号：`A2-P3`；`A4-P3`、`A4-N4`（M2 遗留 `gap`，开工时复核未命中原因并归入本片或说明去向）。 |
| **S1.2 谓词封闭表（组件 `K-2`）**　✅ 有条件通过（2026-10-30 验收：`verify/predicates.ts` + E25；M1 `NeedsDrop(gc(weak) T)` 须在 S1.3 开工前改为假，m1 误拒率分母随 S1.3，见[验收报告](../../tests/2026-10-30_s1_2_acceptance.md)） | 1. 按 [`next/01 §4.3`](../../design/archive/v0.2-working-specs/specs/next/01_traits_and_generics.md) 实现六大类型谓词（`IsView`、`TreeOnly`、`DomainBound`、`ArenaStorable`、`MayContainStrongGc`、`NeedsDrop`）与 `Send` / `Sync` 封闭判定表，作为独立模块供后续阶段调用；<br>2. 泛型定义处抽象形参判定（默认保守 vs `<T: TrivialCopy>` / `<T: SharedValue>` / `<T: Send>` / `<T: Sync>`）。 | 不涉及（谓词为纯静态判定）。 | • 谓词表单元测试：对 `core/00 §11 A12` 宿主表与 `next/01 §4.3` 表逐行出正反例，登记回测清单；<br>• 依赖谓词的诊断码（`E0213`、`E0327`、`E0335`）**不在本片翻转**，随各自宿主卷在阶段 2 / 3 落地，避免重复计数。 |
| **S1.3 Trait、泛型实例化与擦除载体（`next/01`）**　✅ 遗留已关闭（2026-11-01 S1.5 首轮复核 B3 / B4 / M3 / M4 / M5）；历史记录（2026-10-30 jrt 第二轮：首轮 B1/M1 已关闭；新 B3 构造式字段擦除未视图化、B4 `drop` 栈 `dyn`（fuzz 种子 37）、M3 trait impl 中 `self` 定型误报 E0312、M4 jrt `dyn` 形参返回假 UAF、M5 `mut dyn` 期间读源未拦，见[验收报告](../../tests/2026-10-30_s1_3_jrt_acceptance.md)第二轮） | 1. 放开 `trait`、`impl Trait for T`、`dyn Trait`、`heap fn` 的 `E0109` 门禁；<br>2. Trait 声明、默认方法、包级孤儿规则（`E0506`）、实现方法签名与契约里氏兼容性（`E0507`）、缺失方法检查（`E0508`）、关联类型点号投影 `T.Item`；<br>3. 擦除入口检查：视图装箱进 `heap dyn` / `heap fn` 时按封闭表拦截（`E0203`）。 | 1. 泛型函数调用点在 `gen.ts` 注入实例化类型字典（携带 `type_id`、`TrivialCopy`、`NeedsDrop` 等谓词），泛型结构体与泛型函数可执行；<br>2. `dyn Trait`（栈借用视图）与 `heap dyn Trait`（独占装箱）胖指针 `{loc/box, vtable, type_id}`、动态分发及 `.try_as<T>()` 向下转型；<br>3. `heap fn` 装箱闭包与 `[own x]` 捕获求值（检查器侧 m-2 误报已于静态侧修复轮落地）。 | • `spec_corpus`：`E0506`–`E0508`；<br>• 35 号：`A10-N1`、`A12-N1`（开工时按其期望码复核是否依赖阶段 2 宿主）；<br>• `spec_audit` D3 中 `next/00` `heap fn` 误报消除。 |
| **S1.4 Effect 推导、边界证明与模块图（M3 后半 + M4）**　✅ 有条件通过（2026-10-30 第三轮验收，见 §8.6） | 1. **`effect_inferencer`**：全函数图推导 6 个能力标签（`Net`/`FileSystem`/`Env`/`Process`/`IO`/`Unsafe`）+ `Lock` + 3 个域局部诊断事实（`AllocGC`/`AllocHandle`/`AccessDomainLocal`）；<br>2. **M-K5-06 擦除点事实并入**：函数值转换、闭包构造、`dyn` 擦除时将被调体 / Trait 实现体的推导事实并入当前外围函数；<br>3. 模块边界 `allow_effects` 校验（`E0204`，含 §7 F7 裁定的根包授予写法）与 `mask [Unsafe]` 消解检查；<br>4. **朴素 `BoundsProver`**：识别 `guard i >= 0 && i < xs.len()` 与 `for i in 0..xs.len()` 区间约束，校验 `uncheck(seq)` 围栏（`E0711`）；<br>5. **模块图与门禁（M4）**：循环依赖检测（`E0502`）、可见性检查（`E0504`）、蓝图契约漂移检测（`E0905`）。 | 1. `run.ts` 支持多模块目录联合装载（解析 `import`，同包模块链接进同一 `vm` 上下文）；<br>2. 验证 35 号 `A8-P2` 默认下标越界故障 `INDEX_OUT_OF_BOUNDS` 先于访问抛出。 | • `spec_corpus`：`E0204`、`E0711`、`E0502`、`E0504`、`E0905`（至此 MVP M1–M4 现行码全部 `run`）；<br>• 35 号：`A8-P1`、`A8-N1`、`A8-P2`。 |
| **S1.4b 阶段 1 规范缺口集中论证与回填（门禁切片，拆分为 4 个独立子切片 `S1.4b-1`～`S1.4b-4`，阻塞后续切片）**　✅ 全部 4 个子切片已落地完成（`94d16f3`、`4f61a2a`、`ccece2e`、`0a03079`，日志 [`2026-10-31_s1_4b_implementation_log.md`](../../log/2026-10-31_s1_4b_implementation_log.md)） | 1. **`S1.4b-1`（`T-1` + `T-5` + 附带 `G-22`）**：`core/04 §5.3` `BoundsProver` 规则 A/B/C（含 `K5` 闭包构造点与调用点双重失效 `b1`–`b8`）、`core/01 §1.1` 二元算术/位运算/移位运算期望类型向下传播、`next/01 §1.1` 关联类型正文、`next/04 §0.1 #43 & §4.3 & §6.5` `a.alloc_str(raw)`（`arena []T` 保持候选延后）、`E0905` 退役清理；<br>2. **`S1.4b-2`（`T-3` 包与模块核心闭环）**：`Tapestry.toml` 唯一包根与向上查找、无清单单文件模式、裁撤 `pkg.jni`、`[modules]` 两级可见性（根模块默认 `pub`、子模块默认 `pkg`）、按来源区分的 `pkg_id`（路径包纳入规范化根路径）、三平面四项元数据、`E0501`/`E0104`/`E0514` 分工、跨模块 `FlowImpl`/`FlowContract` 打通；<br>3. **`S1.4b-3`（`T-4` 最小化标准库、未知成员拦截与 `dyn` 擦除位）**：消费 `S1.4b-2` 装载器建立最小化标准库 `library/std/`（预导入核心 + `io`/`fs`/`net`/`env`/`process`/`math` + `CHECKLIST.md` 四阶闭环）、登记 `E0339_UNKNOWN_MEMBER_OR_METHOD` 废除未知方法 Q4 宽松策略、回填 `dyn` 7 类擦除位置清单与 `mut dyn` 双向独占封锁；<br>4. **`S1.4b-4`（`T-2` 跨包能力双门禁与 `[ffi]` 强制显式登记）**：全包 `[package] allow_effects`、跨包双门禁、`import c "<header>" as <alias>` 强制核对 `[ffi].<alias>.headers`（无清单、缺别名或头文件不匹配报 `E0505_UNDECLARED_FFI_IMPORT`，冗余/重复 `[ffi]` 项报 `E0514`）、`std` 5+1 能力标签表。 | 按 4 个子切片依赖序（`S1.4b-1` $\rightarrow$ `S1.4b-2` 包装载器 $\rightarrow$ `S1.4b-3` 最小 `std` $\rightarrow$ `S1.4b-4` 跨包与 FFI 门禁）同步对齐 `verify/`、`module/package.ts`、`library/std/` 与 `jrt`。 | • 4 个子切片依次独立验收提交；<br>• [`spec_gap_ledger.md`](../../ledger/spec_gap_ledger.md) 中 `G-13`、`G-14`、`G-16`、`G-20`～`G-28` 全部转为 **已回填**。 |
| **S1.4c 批次 1 提案（`P-14` + `P-15` + `P-03 前半`）规范合入与同批实现（拆分为 3 个子切片 `S1.4c-1`～`S1.4c-3`）**　✅ 已落地（2026-10-31；专项计划：[`s1_4c_batch1_implementation_plan.md`](./s1_4c_batch1_implementation_plan.md)） | 1. **`S1.4c-1`（[`P-14 v5`](../../design/archive/v0.2-working-specs/proposals/builtin_types_jni_blueprint_proposal.md)）**：建立 `next/10_builtins_registry.md` 第四个单一真值源与 `builtin-sync`/`builtin-check` 双路生成（`library/builtin/*.jni` + `builtins.gen.ts`）；修复 `AnyError` `UniqueMove ∧ NeedsDrop`、`to_any_error(own self)`、`Range<T>` `Structural(T)`；登记通用泛型约束诊断 `E0515_TRAIT_BOUND_UNSATISFIED`，升格 `E0513_ORPHAN_IMPL`；<br>2. **`S1.4c-2`（[`P-15 v3`](../../design/archive/v0.2-working-specs/proposals/operators_and_overloading_proposal.md)）**：清理 `next/01 §1.2` 幽灵算符 `<=>`，落地 14 个 `@operator` 受控重载白名单、包级唯一性（`E0317`）、`lv op= rhs` 先写后析构覆写协议（排除 `own self` 报 `E0211`）、`sizeof<T>()`/`alignof<T>()`/`typeid<T>()`（`¬IsView(T) ∧ ¬ContainsBrand(T)` 两阶段检查 `E0340`、`CanonicalTypeKey` 全图碰撞检查 `E0341`）；<br>3. **`S1.4c-3`（[`P-03 v3 前半`](../../design/archive/v0.2-working-specs/proposals/stdlib_collections_cmp_and_mem_proposal.md)）**：落地 `Eq`/`Ord`/`Hash` 全类型自动合成与成组覆写双向一致性（排除 `f32`/`f64` 与 `handle T`）、同根 `CallReserve` 重叠拦截的 `std.mem`（`swap`/`replace`/`take`）白盒原语及定宽标量字节序/浮点全序方法。 | 1. `jrt` 接入标量关联常量、九元组 `JnTypeDict`（前置第 0 槽 `type_id`）、`dyn_type_id()`、`lv op= rhs` 先写后析构协议；<br>2. 生成按字段声明序/变体标签的结构化 `eq`/`hash`、字符串族 `h32.as<u64>()` 零扩展哈希、标量字节序与浮点位方法；<br>3. 实现 `__jn_mem_swap` / `__jn_mem_replace` / `__jn_mem_take` 零中间析构语义。 | • 回测新增 **E26（`builtin-check`）**；<br>• `spec_corpus` 新增 `E0515`、`E0340`、`E0341` 正反例并转 `run`；<br>• `library/std/mem/` 通过 `jenny check` 与 `jenny run`；<br>• 解锁 `S1.5` `next/01` 升格。 |
| **S1.5 阶段 1 独立复验与 `next/01` 升格**　❌ 2026-11-02 整体验收不通过（[报告](../../tests/2026-11-02_s1_5_acceptance.md)）；由 S1.6 修复后准出，`next/01` 现行 | 按 §3.2、§3.3（须在 `S1.4b` 与 `S1.4c` 全部完成后启动） | — | 复验报告；`next/01` 升为现行或登记未达条件 |
| **S1.6 阶段 1 收尾修复**　✅ 独立复验通过（2026-11-02，[验收报告](../../tests/2026-11-02_s1_6_independent_acceptance.md)、[计划](./s1_6_stage1_closure_plan.md)、[日志](../../log/2026-11-02_s1_6_closure.md)）；解除 S2.1 阻塞 | 字段路径移动（`E0214` / `E0211`）、类型兼容（`E0345` / `E0346`）、未声明名字（`E0347`）、effect 漏传与 `dyn` 取上限 | 标量定型、实参个数、间接接收者的 bound 见证；`T?.take` 修复 | E16 348 条（run 277/277）；验收报告全部探针进语料或编译器测试 |

### 4.3 阶段 2：M5 —— 同步存储域（`next/07 + 05 + 04 + 03`，组件 `K-4`、`K-5`、`K-6[jrt]`）

对应规范：[`core/05`](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md)、[`next/03`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md)、[`next/04`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md)、[`next/05`](../../design/archive/v0.2-working-specs/specs/next/05_handle_and_runtime_borrow.md)、[`next/07`](../../design/archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md)。

| 切片 | 静态检查器实现 | `jrt` 审计运行时扩展（`K-6` JS 参考实现） | 验收语料与运行级验证 |
| :--- | :--- | :--- | :--- |
| **S2.0 阶段 2 提案规范前置**　✅ 批次 2A 独立验收通过（[验收报告](../../tests/2026-11-02_s2_0_independent_acceptance.md)、[并入计划](./stage2_proposal_integration_plan.md)、[评审报告](../../tests/2026-11-02_stage2_proposals_review.md)） | 批次 2A：删 `try` / `@spin dsl`，字符串不变式与位域，32/64 位布局表回填；P-20 v2 随后在 S2.2 前合入 | 不涉及 | E1–E3、E5，`sizeof` 用例与规范表一致 |
| **S2.1 栈动态分配与 `new` 选项（`next/07`）**　✅ **与 S2.1b 一起完成（2026-11-10，[S2.1b 阶段复验](../../tests/2026-11-10_s2_1b_stage_recheck.md)）**；此前：复验不通过，转 S2.1b（7 Blocker，[验收报告](../../tests/2026-11-02_s2_1_acceptance.md) §8）；再此前：验收修复已提交待复验（2026-11-02 首轮独立验收**不通过**——5B/1M/5m，[验收报告](../../tests/2026-11-02_s2_1_acceptance.md)；全部发现项已清零：[计划](./s2_1_stack_dynamic_alloc_plan.md)、[日志](../../log/2026-11-02_s2_1_stack_dynamic_alloc.md)「验收修复」节、[测试记录](../../tests/2026-11-02_s2_1_stack_dynamic_alloc_tests.md)） | 1. 放开 `new stack` 与 `new(...)` 选项门禁；<br>2. `new` 选项与 `new stack` 检查：未知选项（`E0308_NEW_UNKNOWN_OPTION`）、操作数不是 `[n]T { fill: v }`（`E0309_NEW_STACK_REQUIRES_FILL_ARRAY`）、元素需要析构或含视图（`E0310_NEW_STACK_ELEMENT_NOT_PLAIN`）、长度为编译期常量（`W0303_NEW_STACK_CONSTANT_LENGTH`）；<br>3. `new stack [n]T { fill: v }` 定型为 `[]T`，赋予 `Origin = {LocalFrame}`（接入 M2 视图逃逸检查与 M6 跨 `.await` 地址引用检查）。 | 1. 帧栈缓冲分配 `allocStack(n, fillVal)`：长度 `< 0` 或超单次上限抛 `STACK_ALLOC_BAD_LENGTH`（原 `STACK_ALLOC_FAILED` 已退役，[next/08 §4](../../design/archive/v0.2-working-specs/specs/next/08_diagnostics_registry.md)）；<br>2. 绑定在函数帧出口或所属循环迭代回边（循环折叠，[`next/07 §4`](../../design/archive/v0.2-working-specs/specs/next/07_stack_dynamic_alloc.md)）将底层 `Cell` 标为 `dead`，捕获悬垂切片读取。 | • `spec_corpus`：`E0308`–`E0310`、`W0303`（转 run 9 例 + 新增 E0308-N3 / E0203-N6 / E0207-N14 + 验收修复 13 例）；<br>• `jrt`：分配/填充/水位恢复失效/非整数 TypeConfusion 6 组、`exec` 端到端 4 组（regress 26/26）。 |
| **S2.1b 检查器默认拒绝**　✅ **完成（2026-11-10）**：b-0～b-5 全部验收，阶段复验通过（[复验报告](../../tests/2026-11-10_s2_1b_stage_recheck.md)；过程见计划 §8）。原状态：已拍板（[P-22](../../design/archive/v0.2-working-specs/proposals/checker_fail_closed_soundness_proposal.md)、[计划](./s2_1b_checker_fail_closed_plan.md)）；含 [P-23](../../design/archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) §8.0 第 1 步（内建 `iter fn`，关闭 `R5-B9`、`J8`） | 1. `Origin` 改为全函数，算不出时为 `{unknown}`，`Legal` 比较自动拒绝；<br>2. `typeOf` 补齐并穷尽，能力缺口报“类型推不出”；<br>3. 定长数组比较长度，下标类型收紧为 `isize`（core/01 §1.4）；<br>4. `E0347` 扩展到类型位置，`E0339` 覆盖用户类型；<br>5. 全部跳过点经 `skip()` 分四类计数，能力缺口为 0。 | 不改 `jrt`；`jrt` 是裁判，不是运行期兜底。 | • 新增视图逃逸、类型、规则三个矩阵（`tools/soundness_matrix.ts`，E27–E29）：基线漏报 38 / 117、误报 4 / 29、类型漏报 60 / 209，目标全部为 0；<br>• S2.1 与 S2.1b 一起验收，通过前不启动 S2.2。 |
| **S2.1c 复盘结论落盘**　🚧 已派发（2026-11-11，[落盘计划](./s2_1c_retro_landing_plan.md)；来源 [S2.1 复盘草案](./s2_1_retrospective_and_improvement_draft.md) §6 决策单 `R1a`～`R6`，用户全部采纳） | T1 流程文档；T2 P0（`D59`、`D68` 前半、两处静默早退、E34 扩到本地类型）；T3 包身份（`D60`，先交结构设计卡）；T4 名字与类型（`D63`、`D64` ①、`D67`、`D69`、`D71`、`D52`、`D53`）；T5 定型覆盖与 `run`（`D62`、`D65`、`D66`）；T6 规范微缺口（`R5a`～`R5d`）；T7 `D61` 提案；T8 P-20 拍板前终检（计划 §3） | T2：`jenny run` 先 `check`，`unrunnable` / `illtyped` / `fault` / `timeout` 非 0 退出；T5：`run` 装载依赖包模块 | 各任务关闭条件见计划 §3；T2～T5 在 S2.2-1 放开门禁前验收完，T6 建议同样排在 S2.2-1 之前（计划 §4） |
| **S2.2 Handle 统一句柄表与 `borrow` / `rcheck`（`next/05`，组件 `K-4` 前半）**　📋 计划草案 v2 待用户确认（2026-11-11，[计划](./s2_2_handle_runtime_borrow_plan.md)；P-20 v3.1 已于 2026-11-11 整案拍板，合入规范作为 S2.2-0；S2.2-1 等 S2.1c 的 T2～T5、T3b 验收） | 1. 放开 `handle T`、`borrow T`、`borrow(mut) T`、`rcheck`、`PlaceCall`（`.get_mut()?`）门禁；<br>2. `new handle T { ... }` 产生 `AllocHandle` 推导事实；`h.get()` / `h.get_mut()` / `h.invalidate()` 方法签名与左值 `PlaceCall` 白名单校验；<br>3. `rcheck(x, ...) {}` 围栏内动态下标借用生成只读 `borrow T`：写成 `borrow(mut) T` 报 `E0326_RCHECK_MUT_BORROW`，围栏出口逃逸报 `E0227`（`@safe` 不豁免）；<br>4. 句柄 guard 逃逸告警（`W0201`）与 `@safe("...")` 属性消解；<br>5. 句柄表宿主的承载检查（`E0335` 中 `next/05` 涉及的宿主行）。 | 1. 每域统一 `HandleTable`：表项 `{cell, gen, type_id, borrow_rc, state}`；`gen` 达上限饱和即永久退役表项（`M-V4-02`）；<br>2. C15 空值与观测规范化：失效句柄观测时将调用方槽位规范化为 `null` 并返回 `HandleError.Invalid`；读写冲突返回 `HandleError.Borrowed`；<br>3. guard 作为 `Res` 挂在 σ 槽上，在 `return`、`?`、分支汇合、`own` 易主等出口恰好解锁一次；<br>4. `rcheck` 在目标存储单元上增减运行期读计数，写/移交/析构撞上活跃读计数抛 `RUNTIME_BORROW_VIOLATION`，计数溢出抛 `BORROW_COUNT_OVERFLOW`。 | • `spec_corpus`：`E0227`、`E0326`、`W0201`；<br>• 35 号：`A9-P1`、`A10-P1`（三出口计数归零断言）、`A10-N2`、`A11-N2`（`HandleError.Invalid`）、`A15-P1`。 |
| **S2.3 Arena 胖指针、品牌与 KR 守卫（`next/04`，组件 `K-4` 中段）** | 1. 放开 `arena T`、`arena(mut) T`、`arena('a) T`、`BumpArena<'a>` 门禁（M-S2 全语境统一 16B / 24B 布局，可空 `arena('a)? T` 以 `idx = u32::MAX` 编码 `null`，无 D.9 字段 8B 瘦存储、`F-06` 与 `to_fat()`）；<br>2. 品牌：每求值新鲜铸造、写一次、参数品牌声明、**kill 点溯源（含 M-F2-02 `mut` 传参 kill 点）**，虚假或冲突品牌报 `E0321`，结构体多品牌字段报 `E0332`，品牌收窄缺 `narrow_to()` 报 `E0330`（M-S2 迁入 `next/04 §4.1`）；品牌宿主的 `BumpArena<'a>` 字段被置空、单独销毁或覆写报 `E0333`，部分解构品牌宿主报 `E0334`；<br>3. `arena(mut) T` 载荷须 `TrivialCopy ∧ ¬IsView`（`E0323`）、禁止取视图（`E0324`）、只读 `arena T` 禁止字段写（`E0325`）；`ArenaStorable` 检查（`E0327`）；<br>4. 静态可判域先死即返回报 `E0322`；不带品牌的 `arena T` 未经 `get()` / `get_opt()` 且无静态同寿证明直接访问报 `E0329`；<br>5. **D6-a′**：`arena` 派生视图禁止跨函数返回或写入 `mut`（`E0328_ARENA_VIEW_ESCAPES_CALL`）；<br>6. `E0335` 中 `next/04` 涉及的宿主行。 | 1. `ArenaTable`：表项 `{gen, readers, cells, deferredFree}`；`BumpArena.new` 分配表项；<br>2. `new arena(a) T` 在域内分配 `Cell`（容器冻结，`arena str` 复制文本并支持零拷贝切片）；<br>3. `node.get()` / `get_opt()` 校验 `gen`，成功时借用绑定持有隐式守卫 `KR`（`readers++`，绑定作用域结束 `readers--`）；<br>4. `BumpArena` 析构：`gen++`（饱和则退役表项）；`readers == 0` 立即将域内 `Cell` 标 `dead`，否则延迟到最后一个 `KR` 释放；失效访问返回 `ArenaError.Invalid`。 | • `spec_corpus`：`E0321`–`E0325`、`E0327`–`E0334`；<br>• 35 号：`A11-N1`、`A11-P1`（`ArenaError.Invalid` 运行级断言）、`A15-N1`。 |
| **S2.4 GC 统一引用计数与弱引用（`next/03`，组件 `K-5`）** | 1. 放开 `gc T`、`gc(weak) T`、`gc fn`、`gc dyn` 门禁；`new gc` 产生 `AllocGC` 推导事实；<br>2. 托管对象禁派生视图（`E0215`）、禁跨宿主部分移出（`E0208`）、含 `gc` 或 `TreeOnly` 类型禁定义 `drop` 钩子（`E0213`）；<br>3. 擦除载体 `gc dyn` / `gc fn` 装箱的视图与 `TreeOnly` 拦截（`E0203` / `E0335`）；<br>4. **组件 `K-5`（引用计数织入）**：复制强引用 `retain`、作用域出口/覆写 `release`、`own` 移交零计数易主。 | 1. `gc` 资源精确 `rc`（A16）：`jrt` **按值的复制、覆写与出口事件自行计数，不读取静态织入点**（§6.1）；`rc == 0` 立即析构并级联释放子引用；`rc` 达上限时撤回递增并抛可恢复故障 `REFCOUNT_OVERFLOW`；<br>2. 弱引用侧表 `WeakTable`（`weak()` / `upgrade()`，代际号饱和退役）。 | • `spec_corpus`：`E0208`、`E0213`、`E0215`，`E0335` 中 `gc` 宿主行；<br>• 35 号：`A16-P1`（零计数易主与级联释放断言）、`A16-N1`（`REFCOUNT_OVERFLOW`）。 |
| **S2.5 `gc` 隐式守卫 KA / KB（组件 `K-4` 后半）** | 经 `gc` 共享路径借用或写字段时，定位路径上最后一个 `gc` 对象 $O$（含可空窄化引理 W），织入 `KA`（保活计数）与 `KB`（内容读写锁）；写检查点永不消除（[`core/05 §12.2`](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md) E-1）；静态可证同根读写冲突直接报错。按 §7 G2，首版不做 E-2 / E-3 静态消除，守卫一律登记。 | 1. `KA` / `KB` 运行期守卫与写检查点（F-4 白盒写原语足迹），冲突抛 `RUNTIME_BORROW_VIOLATION`；KA 计数失败与 KB 冲突时的回滚次序；<br>2. 访问侧表与对象头 `ACCESSED` 标志的数据结构按 next/03 §8.6 第 5 条建模，作为 C99 原型。 | • 35 号：`A9-N1`；<br>• 别名写入、`mut` 方法接收者、可空窄化、`for` 借用遍历各一组运行级正反例。 |
| **S2.6 根枚举与 `trace_fn` / `detach_fn` 参考原型（next/03 §3、§7；共用降级层）** | **降级层 `backend/lower/`（JS 与 C99 共用，不依赖 `verify/` 结论）**：<br>1. **类型描述符 `gc_typeinfo`**：对 `MayContainStrongGc(T)` 为真的每个类型（谓词取自 S1.2 的 K-2 表），按 [`next/03 §7`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) 规则 1–7 生成后端中立的追踪描述（字段路径 + 规则种类：直接引用、独占原生盒压工作栈、内联成员、`enum` 按活跃变体、白盒容器活槽、闭包环境、擦除类型头部描述符）；`trace_fn` 与 `detach_fn` 由同一描述生成，范围一致；<br>2. **根布局 `gc_roots`**：逐函数确定影子帧槽（直接 `gc` 绑定、`own` 形参；首版不用 §3.1 第 5 条的借用形参豁免）、**安全点活跃集**临时槽（§3.1 第 6 条：定义与最后使用之间跨越分配安全点的无名 `gc` 值，含被调方内部的安全点，按 S1.4 推导的 `AllocGC` 事实判定）、复合根登记点（§3.2 第 1 类同步帧复合变量、栈闭包环境、无名含 `gc` 复合值）、`own` 移走后置空点（§3.1 第 1 条），以及作用域出口“逐个先析构、再摘根”的次序（§3.1 第 7 条）。 | **JS 后端按降级层产物执行，`jrt` 独立审计**：<br>1. `gen.ts` 按根布局发出影子帧压栈/出栈、槽写入与置空、复合根登记/摘除事件；`jrt` 维护 `JnGcHeapDomain` 同构的结构（影子帧链、复合根双链表、工作栈），**作为 C99 运行时的数据结构原型**；<br>2. `jrt` 按描述符解释执行 `trace_fn` / `detach_fn`；<br>3. **审计模式**（每个分配安全点执行；压力模式下每个安全点再强制一次后备追踪）：<br>  a. **计数解释检验（根漏登记）**：从已登记根经生成的 `trace_fn` 标记得集合 M；对未标记的活对象集合 U，用 `jrt` 自己的通用结构遍历数出 U 内部指向每个对象的强边数；若某对象 `rc` 大于该数，说明它被 U 之外未登记的位置持有（具名槽或临时值）→ 报 `ROOT_MISSING`，附函数、绑定或临时值的源码位置；<br>  b. **描述符覆盖检验**：对每个被访问对象，比对生成的 `trace_fn` 访问的槽集合与通用遍历得到的强 `gc` 槽集合，漏槽 → `TRACE_MISSING_EDGE`，访问了非托管槽 → `TRACE_BAD_SLOT`；`detach_fn` 执行后检查全部强 `gc` 槽已清空、对存活目标恰好 `rc--` 一次；<br>  c. **死槽时机**：`own` 移走或绑定死亡后、下一个安全点前槽位仍非空 → `STALE_ROOT`（§3.1 第 1 条：残留指针会被当作根，环垃圾因而漏收）；<br>  d. **次序**：作用域出口出现“先摘根后析构”，或析构与摘根之间出现分配安全点 → `UNROOT_ORDER`；<br>4. **审计自检（对审计做故障注入）**：对降级层产物按类别注入缺陷（删一个影子槽、漏一个临时槽、描述符少一个字段或变体、提前摘根、移走后不置空），每类注入都须被第 3 条检出，入回测清单。 | • `jrt` 用例：next/03 §10 场景 1（双向树 + 弱回指）、场景 3（跨堆环 `gc A <-> heap B <-> gc A`）、场景 4（`gc dyn` 异构容器），以及方法链临时接收者、实参中间值、构造中已求值字段等安全点活跃集形态；<br>• 审计模式下 `seed_10`、语料与 `fuzz.ts` 变异体：`ROOT_MISSING`、`TRACE_*`、`STALE_ROOT`、`UNROOT_ORDER` 均为 0；<br>• 审计自检注入类别全部检出。 |
| **S2.7 后备追踪与域结束第 2–7 步（`K-6`）** | 域结束相关静态事实（按 `next/03` 域结束协议，开工时逐条列出）。 | 1. **确定性后备追踪器**：按 [`next/03 §6`](../../design/archive/v0.2-working-specs/specs/next/03_gc_and_managed_heap.md) 从**已登记根**出发、经**生成的** `trace_fn` 标记，冻结白集合、先失效弱项、经**生成的** `detach_fn` 拆边、逐对象提交 `DEAD`（即 C99 将执行的同一路径）；同时用通用遍历从真实存活集合求白集合作真值，两者不一致即报缺陷；<br>2. **域结束第 2–7 步与 K7 三层续点状态机**：句柄表复合根（§3.2 第 5 类）随表登记与摘除；支持在任意清理阶段注入可恢复故障，验证续点不重做、二次故障升为致命 `FAULT_DURING_TEARDOWN`；`@tls` 相关小步在阶段 3 补齐。 | • 35 号 `A13-R` 中第 2–7 步用例（初步为 `R2, R3, R5, R6, R7, R9, R10, R11`，开工时按 35 号 A13-R 表逐条复核归属）；<br>• 后备追踪白集合与真值一致。 |
| **S2.7a `yield` 与原位展开**　📋（可随 S2.7b 整批后移，不影响升格；[P-23](../../design/archive/v0.2-landed-proposals/builtin_iteration_declaration_proposal.md) §8.0 第 3 步） | 1. 补 `next/00 §7` 的纸面推演（回归前置条件 c）；<br>2. 放开 `iter fn` / `yield` 门禁，开放范围开工前裁定，建议先限 `library/std`，用户代码继续报 `E0109`；<br>3. 绑定检查：`next/00 §7.3` 的借用绑定、二元 `yield (e1, e2)`、禁递归展开。 | `iter fn` 体原位展开，`break` / `return` / `raise` 的清理序按 `next/00 §7.2` 第 3、4 条。 | `yield` 正反例语料；`next/00 §7.2` 五问逐条运行级验证。 |
| **S2.7b 库与枚举增量**　📋（可整批后移，不影响升格） | 批次 2D：多行 / 原始字符串、P-18、`String` API、`StringBuf` / `Format`、`HashMap` 等（依赖 S2.7a，以 `.jn` 的 `iter fn` 实现，不经 `@builtin`） | 同步 | 见[并入计划](./stage2_proposal_integration_plan.md) §2 |
| **S2.8 阶段 2 独立复验与升格** | 按 §3.2、§3.3 | — | 复验报告；`next/07`、`05`、`04` 升为现行或登记未达条件 |

### 4.4 阶段 3：M6 —— 异步纤程、并发与域局部槽（`next/02`，组件 `K-3`、`K-7`）

对应规范：[`next/02_concurrency_and_fiber.md`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)、[`core/05`](../../design/archive/v0.2-working-specs/specs/core/05_storage_classes.md) §5（异步帧）与 §10（`FiberLocal` 槽）。

| 切片 | 静态检查器实现 | `jrt` 审计运行时扩展（确定性纤程与并发模拟器） | 验收语料与运行级验证 |
| :--- | :--- | :--- | :--- |
| **S3.1 `async fn` 状态机与跨挂起点借用（组件 `K-3` 前半）** | 1. 放开 `async fn`、`.await` 门禁；`.await` 仅在异步上下文（`E0701`）、`drop` 钩子禁含 `.await`（`E0222`）；<br>2. 跨 `.await` 的视图与借用绑定接入既有冻结 / 寿命检查（`E0202`、`E0203`、`E0106`）；作为跨挂起点地址引用来源的局部打包进帧（next/02 §1.2 第 2 条）。（`E0712` 随 2026-10-30 内存简化 M-S1 退役，不再实现） | 1. `gen.ts` 将 `async fn` 降级为可步进的 Continuation 状态机（或 JS Generator 包装），`jrt` 提供单线程确定性调度器；**调度策略写明**：固定轮转为默认，另支持带种子的随机交错，种子入日志；<br>2. 帧地址恒定：`jrt` 断言帧槽与 `String` 缓冲跨挂起点不变，跨挂起点的视图与借用绑定运行无违例。 | • `spec_corpus`：`E0222`、`E0701`；<br>• 35 号：`A7-P1`、`A7-P2`、`A7-P3`、`A7-P4`、`A7-N3`、`A7-N4`（`A7-N4` 依赖 S2.1）。 |
| **S3.2 冷 `Fiber`、`FrameBorrows` 与 `async mut` 原地借用（组件 `K-3` 后半）** | 1. **冷 `Fiber` 的 `FrameBorrows`**：按形参落点收集来源令牌，含 **M-K5-05 经 `gc` 共享路径借用实参的调用方见证锚定根 `{w}`**，使冷 `Fiber` 纳入 M2 视图逃逸与冻结检查（`E0203`、`E0207`、`E0202`）；<br>2. **`async mut` 原地借用与独占区间（M-H1-01）**：从打包入冷 `Fiber` 起至该 `Fiber` 被 `.await` 或 `drop` 消费止（含经 `own` 移交后的新绑定），冻结出借位置（`E0106` / `E0201`）。 | 1. 冷 `Fiber` 创建即登记为树形资源（持有形参槽与隐式守卫 `{w}` / `{b}`），未 `.await` 直接 `drop` 时按冷帧出口逆序释放；<br>2. **取消协议 `(a′)`**：父帧在 `.await` 处被取消时，先驱动子帧完成取消展开并终止，再按 LIFO 析构父帧局部（出借帧固定计数 `pin_count` 随 2026-10-30 M-S1 删除，次序保留）；<br>3. **异步帧根协议（next/03 §3.3，接入 S2.6 审计）**：降级层为续体帧生成影子槽区、帧内复合字段的复合根，帧创建时登记一次（帧不搬移，M-S1 删去三步搬移协议审计）；冷纤程在创建时登记；取消路径逐字段先析构再摘根；按 `__state` 只追踪当前存活字段。审计四项检验在异步帧上同样为 0。 | • 35 号：`A3-N8`、`A3-N9`、`A3-P3`、`A3-P4`、`A9-N4`、`A9-N5`、`A9-P3`、`A13-N1`、`A13-P1`。 |
| **S3.3 结构化并发、投递分流与 `shared` 同步原语（`next/02 §2–§8`）** | 1. `fiber.scope` 与 `spawn_local` 要求闭包字面量（`E0224`），子任务闭包体按异步上下文检查；<br>2. **三类投递入口分流检查（`E0704`）**：`spawn_local`（同域，禁逃逸）、`SyncContext.spawn`（要求帧 `Send`）、`WorkPool.spawn_parallel`（要求帧 `Send` + 捕获满足 `Send`/`Sync` + 推导集不含 `AllocGC \| AllocHandle \| AccessDomainLocal`）；<br>3. **M-K5-06 外部传入点合龙**：`heap fn` / `heap dyn` 的 `Send` 构造点许可证明加查被调体/方法体不含域局部推导事实；借用实参构造的冷 `Fiber` 标 `¬Send`（`M-K2-10`）；<br>4. `block_on` 重入（`E0703_REENTRANT_BLOCK_ON`，签名按 §7 F8 裁定）、持锁跨 `.await`（`E0705`）、锁重入与死锁静态诊断（`E0707`、`W0708`、`W0710`）、锁守卫/许可/临界区借用逃逸（`E0709_MASKED_LOCK_ESCAPE`）；<br>5. `LocalChannel` 与 `CompletionFuture` / `CompletionSender` 禁承载 `IsView` 与 `TreeOnly`（`E0203`、`E0335`）；<br>6. **S1.1 验收 m5 检查器缺口**：绑定标注的类型约束须穿过 `new shared(…)` 等存储类构造头传到字面量（spec_audit D3：next/02 L284 / L406 `new shared(atomic) 0` / `new shared own raw` 报 `E0312`），随本片 `shared` 构造实现一并收口。 | 1. `fiber.scope` 结构化并发（确定性步进子纤程；首个子任务返回 `err` 或故障时取消其余兄弟纤程并等待其完成析构）；<br>2. `CompletionFuture` / `CompletionSender`、`Channel<T>` / `LocalChannel<T>`、`shared(mutex/rwlock/atomic) T`；<br>3. 锁状态机与中毒传播（写锁持有期间发生可恢复故障拆除时标记 `Poisoned`，后续获取返回 `SyncError.Poisoned`）；<br>4. 运行期等待图死锁检测与 `ErrorTrace` 定长轨迹栈。 | • `spec_corpus`：`E0224`、`E0703`–`E0705`、`E0707`、`E0709` 锁守卫情形、`W0708`、`W0710`，`E0335` 并发宿主行；<br>• 35 号：`A12-N2`、`A12-P1`、`A14-N1`、`A14-P1`、`A14-N4`、`A14-P2`。 |
| **S3.4 `FiberLocal` / `ThreadLocal` 与域结束全闭环（组件 `K-7`）** | 1. `@tls static` 与 `ThreadLocal<T>` 禁承载 `DomainBound(T)`（`E0713`）；<br>2. `FiberLocal` / `ThreadLocal` 的 `read` / `write` 回调闭包返回类型 `R` 禁满足 `IsView(R)`（`E0709` 变体，[`next/02 §7.2`](../../design/archive/v0.2-working-specs/specs/next/02_concurrency_and_fiber.md)）；<br>3. **同键重入静态可判即拒（`E0714_LOCAL_SLOT_SAME_KEY_REENTRY`）**：按访问摘要（E-3′）拦截直接调用链上的同键重入；<br>4. **CARD-1**：访问承载 `DomainBound(T)` 的 `FiberLocal<T>` 产生 `AccessDomainLocal` 推导事实，由 `WorkStealing` 投递入口以 `E0704` 拦截；<br>5. 按 §7 F9 裁定处置 `E0706`。 | 1. 每纤程 `FiberLocal` 槽表与每线程 `ThreadLocal` 槽表：槽状态机 `Uninit` / `Idle` / `Reading(n)` / `Writing` / `Sealed`；<br>2. E-1′ 入口状态检查：经函数值/擦除载体间接调用发生同键冲突时，在触及槽内值之前抛 `RUNTIME_BORROW_VIOLATION`；<br>3. 域结束第 1 步（活跃纤程取消展开 + `FiberLocal` 按初始化逆序封闭与析构）与第 2.3 步（`@tls` 按初始化逆序封闭与析构），封闭后访问抛 `DOMAIN_SEALED_ACCESS`；<br>4. **域局部根（next/03 §3.2 第 4、6 类，接入 S2.6 审计）**：`@tls static`（直接 `gc` 与复合）在域首次初始化时登记、域结束第 3 步撤销；`FiberLocal<T>`（`GcTrace(T)`）的局部区随纤程登记与摘除；域结束第 5 步最终清扫从保留的复合根标记。 | • `spec_corpus`：`E0709` 闭包情形、`E0713`、`E0714`；<br>• 35 号：`A9-N2`、`A9-P2`、`A9-N3`、`A14-N2`、`A14-N3`，及 `A13-R` 中第 1 步与 2.3 步用例（初步为 `R1, R4, R8, R12, R13`）。 |
| **S3.5 阶段 3 独立复验与升格** | 按 §3.2、§3.3 | — | 复验报告；`next/03`、`02` 升为现行或登记未达条件 |

### 4.5 阶段 4：`next/06` 裁定与实现、C99 后端对齐（M2b-2）

| 切片 | 内容 | 准出标准 |
| :--- | :--- | :--- |
| **S4.1 `next/06`（域际边界）裁定与实现** | 对 [`next/06_domain_boundary.md`](../../design/archive/v0.2-working-specs/specs/next/06_domain_boundary.md) Part A（跨域深拷贝迁移通道）与 Part B（`raw T` 外来内存与 `CStr`）出裁定单并纸面推演；拍板后实现静态检查与 `jrt` 外部句柄模拟 | `next/06` 按 §3.3 判据升为候选或现行 |
| **S4.2 C99 后端与运行时（M2b-2 + K-6 C99）** | 另立计划。扩展共用降级层 `compiler/src/backend/lower/`（GC 根布局与类型描述符已在 S2.6 建成并经 `jrt` 审计），实现 C99 代码生成与 C99 运行时库；C99 运行时的数据结构以 S2.6 的 `jrt` 原型为参照，审计构建复用 S2.6 的四项检验；将 `seed_10`、35 号与 `spec_corpus` 正例编译为原生二进制（开 ASan / UBSan，并发部分加 TSan），与 `jrt` 的输出及析构事件序列做端到端差分；回填各卷 L2 实测数据 | 目标：与 `jrt` 析构事件序列一致、消毒器零报错（具体门槛在 M2b-2 计划中定，实测回填） |

---

## 5. 规范缺陷回流

本计划的首要目的是推规范成熟，实现过程暴露的规范问题按以下通道处置（AGENTS.md §3.1、§3.3）：

1. **登记**：实现或 `jrt` 反例运行级验证中发现规范自相矛盾、缺口、规则不可达、规则过严（`jrt` 捕获不到任何后果的反例）或规则过宽（健全性缺陷），登记到本计划 §8，写明类别、证据（语料编号、`jrt` 事件流）与建议；
2. **停止受影响的部分**：受影响的码或机制暂停实现，切片其余部分继续；不在切片内自行改规范，不以编译器行为“先行择一”；
3. **裁定与同批落地**：用户裁定后，受影响的全部规范卷、`next/08` / `next/09`、文法真值源与生成物、编译器、语料与回测清单同批切换；L0 改动按 AGENTS.md §3.3 第 4 条回测并做纸面推演；
4. **统一台账**：§7、§8 各节与日志中登记的规范缺口（含已裁定项）统一编入[规范缺口台账](../../ledger/spec_gap_ledger.md)，供后续论证；裁定原文仍以本计划为准，台账只索引与记录论证状态；
5. **观测指标**：每阶段准出报告统计本阶段登记的规范缺陷数（按类别）、已修订数、遗留数，作为“规范成熟度”的直接证据。

---

## 6. 风险与质量护栏

1. **防参考执行与检查器同谋（独立性护栏）**：
   - 严守 [`m2b_reference_execution_plan.md`](./m2b_reference_execution_plan.md) §2 第 2 条：`backend/js/gen.ts` 与 `runtime/jrt.ts` **不 import `verify/` 的任何结论**；
   - 引用计数（`retain` / `release`）与隐式守卫（`KA` / `KB` / `KR`）在编译器中是静态织入与静态消除，在 `jrt` 中按值的复制、覆写、出口事件与动态访问**独立计数**，不读取织入点；静态消除（E-2 / E-3）首版不做（§7 G2），阶段 4 引入时以“消除前后事件流一致”验证；
2. **确定性并发模拟的边界**：
   - `DeterministicSim` 只在被枚举的调度序列上验证纤程挂起交错、取消展开、守卫跨挂起点、锁等待图与 `FiberLocal` / `ThreadLocal` 状态机；覆盖了多少交错以实测记录（调度策略、种子数、交错数），不作完备性断言；
   - 硬件级原子内存序与指令重排无法在 JS 中模拟，由静态 `Send` / `Sync` 封闭判定表（L0）保证，并在阶段 4 由 C99 后端 + TSan 补充验证。
3. **切片过大**：每片开工时若静态与 `jrt` 两侧任一侧超出一次可评审的规模，先在日志中拆分再开工。
4. **GC 审计真值的独立性**：S2.6 的审计真值只用 `jrt` 自身的精确计数（按值的复制、覆写与出口事件计）与通用结构遍历，**不读取降级层的根布局与类型描述符**；被审计的是降级层产物，真值不得由它推出。JS 自身的内存管理不代替 `jrt` 的 `DEAD` 判定：被清扫的对象由 `jrt` 标 `dead`，此后任何访问报 `UAF`。审计只覆盖被执行到的路径与触发的安全点，覆盖情况（安全点数、压力模式追踪次数）实测记录，不作完备性断言；
5. **审计与 C99 运行时的关系**：S2.6 的 `jrt` 数据结构（影子帧链、复合根链、工作栈、弱表、析构队列、待归还队列）与 next/03 §2.4 `JnGcHeapDomain` 逐项对应，作为阶段 4 C99 运行时的参考原型；C99 运行时的审计构建应能输出与 `jrt` 同格式的根登记与析构事件，直接复用 S2.6 的检验；
6. **进度数字以工具为准**：§9 的进度只列码集合与用例集合，数字在阶段末用 `spec_corpus.ts`、`k0_axiom_examples.ts` 实测填入，不预先手填。

---

## 7. 待裁定项

用户在初稿中表态“按建议裁定”（2026-10-29）；修订后 F7、F8 的建议有调整，并新增 R6-F1、F10、G1、G2，用户同日确认“采纳建议”。

| # | 来源 | 问题 | 建议 | 落地切片 |
| :-: | :--- | :--- | :--- | :--- |
| F3 | [`spec_corpus_plan.md`](./spec_corpus_plan.md) §8 | `if e is P { a, b } {}` 条件位置字段模式解析失败，`{` 被当作块起始 | 编译器修解析：条件表达式上下文中，`is` 后模式的 `{` 按附录 A `Pattern` 解析为字段模式；不改规范示例。若修解析须改 next/00 消歧规则，则转提案 | S1.1 |
| F4 | 同上 | `import std.io.*` 报 `E0105` 而非 `E0501` | 仿 `::` → `E0110`，解析器专门识别 `.*` 并报 `E0501` | S1.1 |
| F7 | 同上 | `E0204` 的授予只能写在依赖方的 `Tapestry.toml` 依赖项里（surface/02 §4），根包（可执行程序）无法表达自身被授予的能力 | 在 surface/02 §4 补根包写法，**只选一种**：在根包 `Tapestry.toml` 的包表中写 `allow_effects = [...]`，语义为“本包入口被授予的能力”，非根包写该键报错（需新码则先在 next/08 登记）。授予仍只在 `Tapestry.toml`，不新增源码属性 | S1.4 |
| F8 | 同上 | `SyncContext.block_on` 只有名字没有签名 | 在 next/02 §2.2 补签名，形态与同节 `spawn` 一致：`pub fn block_on<T, E: Error>(self, own fiber: Fiber<T ! E>) -> T ! E`。`self` 还是 `mut self`、是否需要 `TaskError` 并入错误类型，落地时对照 §2.2 重入禁令与 `spawn` 签名核定后再写 | S3.3 |
| F9 | 同上 | `E0706`（`ThreadLocal` 借用跨 `.await`）在现行访问协议下不可达 | 退役 `E0706`（由 `E0709` 闭包返回值禁视图与 `E0704` 覆盖），同批更新 next/08 状态、next/02 码表、`EXEMPT.md` 与相关语料，回测清单登记；退役码移出语料分母 | S3.4 |
| F10 | 同上 | 规范卷 14 个 `❌` / `✅` 块多数混合多条正反例且为 `fragment`，不能按块标期望码 | 方案 B：在各卷升格切片中把该卷的这些块拆成可解析的独立块并标期望码，由 `spec_audit` 断言（“示例即规范”）。与升格同批做，不单独开片 | 各升格切片 |
| R6-F1 | M2b-1 R6 日志 | 规范没有“非 `void` 函数所有路径须返回值”的规则与诊断码，删光函数体的程序被检查器放行 | 在 core/01 或 surface/01（落点待定）补规则，在 next/08 登记新码，S1.1 实现；`jrt` 现有 ill-typed 处理保留为运行期兜底 | S1.1 |
| R6-F2 | 同上 | 无类型标注绑定上 `drop` 漏报 `E0221`（类型未知） | 无需规范改动；随 S1.1 类型推断收口 | S1.1 |
| G1 | GC 实现评估（2026-10-29） | `jrt` 只靠真实存活集合验证不到 next/03 §3 根枚举与 §7 `trace_fn` / `detach_fn` 这两类原生代码生成义务 | **已决定**（用户 2026-10-29：“继续改进 jrt，使之能验证根枚举以及 trace_fn / detach_fn，为后面 C99 的运行期实现提供可行的参考原型”）：阶段 2 抽出共用降级层的 GC 部分，`jrt` 加审计模式，见 §1.2 第 4 条、S2.6 | S2.6、S3.2、S3.4 |
| G2 | 同上 | 静态消除（next/03 §8.6 第 4 条 E-2 / E-3、§2.2 第 3 条借用零计数、成对 `retain` / `release` 省略）在 C99 之前没有消费方；E-2 依赖白盒足迹登记，而 `library/std` 仍是 `i64` 特化原型 | 首版不做静态消除：守卫一律登记、计数一律执行（健全性显然成立）；消除留到阶段 4 降级层，届时以“消除前后事件流一致”验证。S2.5 相应只做 KA / KB 本身 | S2.5 |

**拍板结论**（2026-10-29，用户：“好的，采纳建议”）：上表各项**全部按“建议”列执行**，在“落地切片”列所列切片中同批落地。其中：

1. **F3、F4**：编译器修复，不改规范；F3 若须改 next/00 消歧规则，转提案再裁定；
2. **F7**：根包授予只在 `Tapestry.toml` 包表写 `allow_effects = [...]`，不新增源码属性；是否需要新诊断码在 S1.4 落地时按 next/08 先登记后使用；
3. **F8**：`block_on` 签名形态与 next/02 §2.2 `spawn` 一致；`self` / `mut self` 与错误类型是否并入 `TaskError` 在 S3.3 落地时核定，核定结果登记日志；
4. **F9**：退役 `E0706`，S3.4 同批更新 next/08、next/02、`EXEMPT.md`、语料与回测清单；
5. **F10**：方案 B，各卷升格切片中拆分并标注 `❌` / `✅` 示例块；
6. **R6-F1**：补“非 `void` 函数所有路径须返回值”规则并在 next/08 登记新码；规则落点（core/01 或 surface/01）在 S1.1 开工时按卷职责确定并登记日志；
7. **R6-F2**：随 S1.1 类型推断收口；
8. **G1**：阶段 2 抽出共用降级层的 GC 部分，`jrt` 加根枚举与 `trace_fn` / `detach_fn` 审计模式（S2.6、S3.2、S3.4）；
9. **G2**：首版不做 GC 静态消除，守卫一律登记、计数一律执行；消除留到阶段 4 降级层。

---

## 8. 发现的问题与裁定

实施中发现的规范问题按 §5 登记于此；用户裁定原样贴入，不转述。

### 8.1 S1.1 规范问题与裁定（裁定为用户原文，2026-10-29）

| # | 类别 | 发现 | 证据 | 拍板结论（2026-10-29） | 触及规范卷 / 落地范围 |
| :-: | :--- | :--- | :--- | :--- | :--- |
| S1-1 | 规范缺口（消歧） | next/00 附录 B.2 第 7 条只规定"构造表达式在条件位置一律抑制"，未规定条件位置 `is` 变体路径后 `{` 的消歧：字段模式表 `{ x, y }` 与块起始共用一个 `{` | S1.1 验收 B1；F3 修复的投机解析在无消歧条文的情况下改变了行为 | **已裁定**：回填 `next/00` 附录 B.2 第 7 条：① 在 `guard` 条件中（有 `else` 显式分隔分支块），`is TypePath` 后的 `{ ... }` 无条件按字段模式解析；② 在 `if` / `while` 条件中，仅当 `is TypePath` 后的 `{ ... }` 能按非空 `FieldPatList` 解析，且闭合 `}` 后紧跟 `{`、`&&`、`\|\|` 或 `)`（条件继续且外层条件最终跟分支块 `{`）时按字段模式解析，否则回退为分支块起始 `{` | `next/00` 附录 B.2、解析器与测试（S1.1 收口） |
| S1-2 | 规范缺口（求值次序） | core/02 §1 第 3 条与 §3.2 只规定书写初始化式按书写顺序；省略字段默认值与书写式的**相对**次序无规定。R0 G8 只裁定默认值时机（声明位），未覆盖与书写式的交错 | S1.1 验收 B2 | **已裁定（候选 a）**：先按书写顺序求值全部显式书写的字段初始化式，再按结构体字段声明顺序求值所有省略字段的默认值，全部存入语句级临时槽位后一次性完成实例构造 | `core/02 §3.2`（S1.1 收口） |
| S1-3 | 语料与规范冲突 | 35 号 A6-P1 写 `fn(x: i64) -> i64 { x + 1 }`，与 next/00 §2.2 / surface/01 §2.1"非 `void` 多行闭包全出口显式 `return`"冲突 | S1.1 验收 B3 | **已裁定**：规范保持不变（块体闭包不做隐式块尾返回）；确认将 35 号 `A6-P1`、`A14-P2` 及编译器单测中的 6 处同形块体闭包迁移为 `=>` 单行简写或补显式 `return` | `tests/35`、编译器单测（已在修复轮落盘） |
| S1-4 | 诊断码一码多义 | 本片把 `match` 穷尽性并入 `E0319_PATTERN_SHAPE_MISMATCH` 并改了 next/08 含义栏（未经裁定），码名与实际职责不符；且穷尽只覆盖 `bool`/可空/枚举，整数、字符串等不可枚举被匹配类型无 `_` 不报错 | S1.1 验收 M2 | **已裁定**：① `E0319_PATTERN_SHAPE_MISMATCH` 恢复原义（仅管模式形状与被匹配类型不兼容）；② 在 `next/08` 新登记 `E0337_NON_EXHAUSTIVE_MATCH`（`现行`，定义处 `next/00 §5.2`），统一覆盖枚举/错误缺变体、可空只匹配一侧、`bool` 缺分支，以及整数/浮点/`char`/`str`/`String`/元组/数组等非有限域类型缺顶层 `_` 或不可反驳绑定的情形（带 `if` 守卫的分支不计入穷尽覆盖）；同批补 `spec_corpus/E0337/` | `next/00 §5.2`、`next/08`、检查器与语料（S1.1 收口） |
| S1-5 | 表达力缺口 | 可失败调用结果无法绑定：`f() -> T ! E` 时 `val r = f()` 免标注撞 `E0311`（类型本行不可见），而 `val r: T ! E` 的 `T ! E` 按 next/00 §2.2 只允许出现在返回位与类型实参位。seed_10 22 处只能内联 `assert(f() is err(…))` 绕开 | S1.1 验收 M3-1；seed_10 F6 迁移实测 | **已裁定（方案 A）**：放宽局部绑定 `val` / `var` 的类型标注位允许书写 `T ! E`（附录 A.3 `ValStmt` / `VarStmt` 类型标注复用 `TypeArg`，即 `TypeExpr ('!' ErrorSpec)?`），结构体字段、函数形参、数组/切片元素仍禁止携带 `T ! E` | `next/00 §2.2` & 附录 A.3、`grammar-sync`、解析器/检查器（S1.1 收口或 S1.2 同批） |
| S1-6 | 规则未定义（发散/出口） | `E0336` 的"控制流出口"与发散集合规范未定义：实现把 `raise`/`break`/`continue`/`rcheck`/`mask`/`uncheck` 计为发散（规范外规则，R-A）；`while true { return 1 }` 因循环后被当作可达出口而误报；`guard … else`、`pipe` 尾参等边界形态也未定义；`iter fn` 用 `yield` 产出、结尾无 `return` 是否适用显式返回规则同样未定（spec_audit D3：next/00:407） | S1.1 验收 M3-2 + Minor-4 | **已裁定**：在 `surface/01 §2.1` 与 `next/00 §2.2` 补齐语法级终止性（Syntactic Termination）封闭归纳规则：① 原子终止语句为 `return expr`、`raise expr`、`break`、`continue`、返回 `never` 的调用语句及右侧终止的 `?:` / `catch` 表达式语句；② 块内含终止语句或末句终止则块终止；③ `if-else` 双分支均终止、穷尽 `match` 全分支均终止则终止，`guard` 自身不终止后续语句；④ `while true { B }` 在 `B` 内无指向本层循环的 `break` 时视为终止（消除循环后假出口误报），其余 `while`/`for` 视为不终止；⑤ `mask`/`uncheck`/`rcheck` 透传内部块终止性；⑥ `iter fn` 自然落空代表迭代结束，豁免 `E0336` | `surface/01 §2.1`、`next/00 §2.2`、检查器（S1.1 收口） |
| S1-7 | 落地方式未规定 | core/04 §2.3 只说 `format()` 不可覆写；`jrt` 选择静默忽略用户 `impl` 里的 `format`，检查器不报。是否应诊断未规定 | S1.1 验收 M3-4 | **已裁定**：编译期明确报错拒绝，禁止静默忽略。为 `error` 类型编写 `impl` 时仅允许覆写 `message(self) -> String` 及定义自定义方法；定义编译器固定合成的不可覆写方法（`format`、`declared_message`、`into_parent`、`variant_name`、`error_code`、`to_any_error`）一律归入 `E0218_ERROR_PAYLOAD_INVALID` 报错，同批更新 `core/04 §2.3` 与 `next/08` `E0218` 触发条件 | `core/04 §2.3`、`next/08`、检查器（S1.1 收口 / S1.2） |
| S1-8 | 跨卷规范冲突 | next/04 把 `str` 用作 arena 构造头（`new arena(a) str { raw }`，L569 等），而 core/01 §1.2 与 next/08 规定 `str` 不可构造（`E0315`） | spec_audit D3：next/04:563 `E0315`；S1.1 第二轮验收 m5 | **已关闭（2026-11-02，`P-07`）**：`a.alloc_str` 已于 S1.4b-1 落地，next/04 不再写 `new arena(a) str`，`str` 维持不可构造；`arena []T` 仍是候选（附录 B 第 22 条），不随本项放开 | — |

**拍板结论汇总**（2026-10-29，用户确认回填）：`S1-1` ~ `S1-7` 全部按上表“拍板结论”列执行，作为 S1.1 收口复验与 S1.2 推进的正式依据。

**补充裁定**（2026-10-30，用户原话：“E0218可以保留，s1-6 可以新登记一个诊断码”）：

1. **S1-7**：合成方法禁写沿用 `E0218`，码号与现有全名 `E0218_ERROR_PARENT_CHAIN_VIOLATION` 均保留，不改名；裁定原文中的 `E0218_ERROR_PAYLOAD_INVALID` 按笔误处理；
2. **S1-6**：为“`guard … else` 块不发散”新登记一个静态诊断码，判定复用 S1-6 语法级终止性（`else` 块须终止）；码号与全名由实施线按 next/08 编号规则拟定，先登记后使用，同批补语料。
3. **撤出两个运行期故障名**（2026-10-30，用户：“好的，按建议来”）：next/08 中未经裁定登记的 `MATCH_NO_ARM_HIT`、`GUARD_ELSE_NOT_DIVERGING` 撤出；被检查器接受的程序到不了这两条路径（`guard else` 由第 2 条的静态码拦截，守卫臂不计入穷尽），参考执行遇到时按 R0 的 ill-typed（`TypeConfusion`）处理。

### 8.2 裁定落地核对（验收线，2026-10-30）

逐条对照 §8.1 原文与已落地的规范条文、实现（探针见 [S1.1 验收报告](../../tests/2026-10-30_s1_1_acceptance.md) 第三轮）。

| # | 规范条文 | 实现 | 不一致之处 |
| :-: | :--- | :--- | :--- |
| S1-1 | next/00 附录 B.2 第 7 条已回填 | 一致 | 条文写“`if` / `while` **等其余条件位**”，比裁定的“`if` / `while` 条件”宽，未裁定把 `for`、契约子句等也纳入；应收窄为裁定原文 |
| S1-2 | core/02 §1、§3.2 已回填 | 一致 | — |
| S1-3 | 规范不变 | 一致 | — |
| S1-4 | next/08 已登记 `E0337`；`E0319` 恢复原义 | 一致（守卫臂不计入、不可反驳绑定臂视为穷尽、`str` 与 `T ! E` 均覆盖） | **next/00 §5.2 未改**：仍只写“缺分支报错；`_` 通配收口”，没有 `E0337`、守卫臂不计入、不可反驳绑定、非有限域类型清单；next/08 `E0337` 描述缺“守卫臂不计入”“或不可反驳绑定” |
| S1-5 | next/00 §2.2 正文已改 | 解析器已接受 `val r: T ! E` | **附录 A.3 `ValStmt` / `VarStmt` 未改**，仍为 `[ ":" , TypeExpr ]`；未执行 `grammar-sync`。解析器接受了 EBNF 中没有的形态（验收 B7） |
| S1-6 | next/00 §2.2、surface/01 §2.1 已回填六条 | 第 ③ 条后半已遵守（`guard` 之后落出报 `E0336`）；嵌套 `break` 漏报（验收 B5） | 两卷条文第 ③ 条**缺“`guard` 自身不终止后续语句”** |
| S1-7 | core/04 §2.3、next/08 `E0218` 已回填 | 归入 `E0218` | 已按补充裁定解决：保留 `E0218` 及现有全名，原文全名按笔误处理 |
| 全部 | 各卷回填处标注“2026-10-30 裁定” | — | 裁定日期为 2026-10-29，应改正 |

### 8.3 S1.1 收口待办（第三轮验收后，2026-10-30）

S1.1 通过前须全部关闭。10 项均已有裁定或无需裁定，实施线可全部动手。

> **实施状态（2026-10-30）**：第 1–7、9、10 项已全部落地待第四轮复验——B5 `loopHasBreak` 收整个 `Block` 递归进块尾表达式（语料 E0336-N2/P2）；B6 `bindPattern`/`bindCond` 模式绑定继承定型（语料 E0312-P2）；B7 附录 A `ValStmt`/`VarStmt` 复用 `TypeArg` + `grammar-sync`；条文 4 处补正含日期统一 2026-10-29；M5 `E0338_GUARD_ELSE_NOT_DIVERGING` 登记实现（语料 N1/P1）+ 两故障名退役、兜底改 `TypeConfusion`；M6 `unitOutcome` 增 `illtyped` 级，ref_exec/fuzz 类型缺陷单列门禁 0（实测 0/0）。

| # | 来源 | 内容 | 裁定 |
| :-: | :--- | :--- | :-: |
| 1 | 验收 B5 | `E0336` 漏报嵌套在 `if` / `match` 分支内的 `break`：`loopHasBreak` 递归进入非循环子块，内层循环只计带标号指向本循环的 `break`；补反例语料 | — |
| 2 | 验收 B6 | `match` 臂标识符绑定上的字面量误报 `E0312`（`n if n > 0`）：绑定继承被匹配值类型，推不出即不透明；排查 `if is`、`for`、`catch` 等其他绑定位；补正例 | — |
| 3 | 验收 B7 / §8.2 S1-5 | 按裁定改附录 A.3 两条产生式，`grammar-sync` 重新生成，解析器按生成物落地 | — |
| 4 | §8.2 S1-4 | 回填 next/00 §5.2（`E0337`、守卫臂不计入、不可反驳绑定、非有限域清单）与 next/08 `E0337` 描述 | — |
| 5 | §8.2 S1-6 | 两卷第 ③ 条补“`guard` 自身不终止后续语句” | — |
| 6 | §8.2 S1-1 | B.2 第 7 条“等其余条件位”收窄为裁定原文 | — |
| 7 | §8.2 全部 | 回填处裁定日期改为 2026-10-29 | — |
| 8 | §8.2 S1-7 | ~~确认合成方法禁写的码号与全名~~ **已关闭**（补充裁定第 1 条：保留 `E0218`，不改名） | 已裁定 |
| 9 | 验收 M5 | (a) 为“`guard … else` 不发散”新登记静态诊断码并实现（判定复用 S1-6 终止性），补正反语料——**已裁定**（补充裁定第 2 条）；(b) 撤出 next/08 中未经裁定的运行期故障名 `MATCH_NO_ARM_HIT`、`GUARD_ELSE_NOT_DIVERGING`，`gen.ts` 改抛 `TypeConfusion`（ill-typed）——**已裁定**（补充裁定第 3 条） | 已裁定 |
| 10 | 验收 M6 | `ref_exec.ts` / `fuzz.ts` 把“接受 ∧ illtyped”单列为类型健全性缺陷，门禁要求为 0；复跑后逐例归因 | — |

---

### 8.5 S1.3 待裁定与挂账（2026-10-30，实施中发现）

| # | 内容 | 现状 | 裁定 |
| :-: | :--- | :--- | :-: |
| S1-9 | `impl Trait for Type` 覆盖缺失/签名不符、`impl` 目标不是 trait 的诊断码位：规范 §1.4 只命名 E0506–E0508，无覆盖码。本片**临时登记** `E0511_IMPL_TRAIT_METHOD_MISSING`（next/08 注"码位待验收裁定"）并已实现 | ✅ 已实施（裁定认可码位，状态 vnext 随卷升格） | **已裁定**（见下） |
| S1-10 | 关联类型无法在 impl 中绑定：`ImplDecl` 产生式成员仅 `DelegateClause \| FnDecl`，无 `type` 绑定位；trait 含 `type Item` 时 impl 永远写不出合法绑定 → `T.Item` 投影无落点 | ✅ 已实施：`AssocTypeBinding` 产生式 + 解析 + 覆盖检查 + `Self.X`/`Owner.X` 签名投影归一 | **已裁定**：增加（见下第 2 条） |
| S1-11 | 包级孤儿规则（`impl Trait for Type` 须在 trait 或 type 所属包内声明）依赖 M4 模块图/包归属，单文件内两声明同包恒满足 | ✅ S1.4 已实施：`E0513_ORPHAN_IMPL` 登记并落地，`checkOrphanImpls` 按目录树包归属校验，语料 E0513-N1/P1 `run`（lib/ 依赖包布局） | **已实施**（码位 2026-10-30 登记；S1.4 验收裁定认可码位、状态 vnext 随卷升格） |
| S1-12 | `E0506` 效果子集律依赖 S1.4 `effect_inferencer`（推导集 + `mask` + 模块边界 `allow_effects` 元数据），本片不可判定 | ✅ S1.4 已实施：`effect_inferencer` 落地（能力标签 + `mask [Unsafe]` + `Tapestry.toml` 授予），语料 `run`（N1 期望 `E0204,E0506`）；S1.4 验收裁定 `E0506` 状态回 `vnext` 随卷升格 | **已实施** |
| S1-13 | `heap T` 值 → `heap dyn Trait` 的实参兼容（须有 `impl Trait for T`）依赖完整实参↔形参可赋值性检查（现行检查器无该 lattice，仅字面量约束链） | ✅ 已实施：`E0512` 登记，`checkErasure` 查 impl 关系（栈 `T`/`heap T` → `dyn`/`heap dyn` 全覆盖实参/绑定/return 位） | **已裁定**：编译错误、登记专用码（见下第 3 条） |

**拍板结论**（2026-10-30，用户：“修复一下链接，裁定项按建议来”；建议见 [S1.3 静态侧验收](../../tests/2026-10-30_s1_3_static_acceptance.md) §5）：

1. **S1-9**：认可 `E0511_IMPL_TRAIT_METHOD_MISSING`（next/01 §1.4 第 2 条已要求编译期校验覆盖关系，只缺码）；状态登记为 `vnext`，随 next/01 升格改为现行（验收 M2）；
2. **S1-10**：附录 A `ImplDecl` 成员增加关联类型绑定产生式 `type Name = TypeExpr`；按 §3.3 同批改 next/01 示例、`grammar-sync`、解析器与语料；
3. **S1-13**：具体类型擦除为 `dyn Trait` / `heap dyn Trait` 而没有对应 `impl Trait for T` 时为编译错误，登记专用码（建议 `E0512_DYN_ERASURE_WITHOUT_IMPL`，先在 next/08 登记再使用），判定只查 impl 关系是否存在；不采用“归类 illtyped”；
4. **里氏契约判定口径（验收 B1 衍生）**：只有能证明违例时才报 `E0507` / `E0508`；证明不了按“未证明”处理、不报错，由 trait `ensures` 织入实现返回路径与契约 fuzz 在运行期兜底。须同批回填 next/01 §1.4 第 3 条。

S1.3 剩余交付（下一切片，均属原行 jrt 侧）：`gen.ts`/`jrt` 泛型实例化类型字典（type_id + 谓词）、`dyn`/`heap dyn` 胖指针动态分发与 `.try_as<T>()`、`heap fn` 盒装闭包求值（m-2 检查器侧已修）。

**jrt 侧已落地**（2026-10-30，见日志 §10–§15）：`__td` 隐藏形参 + `rt.dictOf` 调用点注入（type_id FNV-1a + TrivialCopy/NeedsDrop 谓词位）；栈 `dyn` 借用位 + `heap dyn` 移交拥有（`rt.take` 修复 DOUBLE_DROP）；具体类型方法表 + trait 默认体兜底分发；`is`/`try_as<T>` 下转型（err 通道不抛异常）；`envCell`/`boxFn` 环境盒 + `callFn` 解壳 + `dropValue` 级联析构；驱动器 `heap fn` 采样用 `boxFn`；m-2 `dyn`/`heap dyn`/`heap fn` 形参驱动归 `unrunnable`；`E0512-P1` 恢复 dyn 调用形态。E20 31 通过；E23 337 单元缺陷 0/0。A10-N1/A12-N1 宿主在 M5 存储域，保持 gap；spec_audit D3 稳定 8。

---

### 8.6 S1.4 验收裁定与修复（2026-10-30 验收，裁定见验收报告与本节）

S1.4 首轮验收不通过（B1–B4 + M1–M4 + m1–m3）。用户裁定（选项式问答答复原文）：

> 1. **B4 `E0905` 口径**：「按规范实现（验收推荐）」——即 surface/02 §6「条件位或返回位出现 `jenny_test` 专用字面量即报」，两位独立判定，不复用「实参字面量 ∧ 期望字面量」合取。
> 2. **M2 包定义**：「`Tapestry.toml` 目录树=包」——包 = 以其 `Tapestry.toml`（或 `pkg.jni`/`mod.jni` 门面）为根的目录树；树内子目录模块同属一包，子目录自带清单/门面者自成一包。已回填 `surface/02 §4`。
> 3. **M1 码位**：「保留 `E0513` 作为孤儿规则诊断码」；`E0506`/`E0513` 状态回 `vnext` 随 `next/01` 卷升格（与 E0507/E0508/E0511/E0512 同口径）。`E0514` 新登记（非根包写 `[package]` 表）。
> 4. **B2 依赖闭包口径**：「保持现行为（依赖包推导事实并入调用方），登记为规范缺口」——`surface/02 §4` 只写「`allow_effects` 约束该依赖引入点」，是否允许依赖包把推导事实并入调用方规范未写，登记待论证（G-14）。

排除清单（平凡字面量、类型边界值、`jenny_decl` 声明常量、同操作数 ≥2 字面量枚举分派域、返回位字符串域常量）为**实施线代拟**——第二轮验收 M5 裁定后整体失效，见下。

**第二轮验收（2026-10-30）不通过**：B2/B4/M1–M4 关闭；遗留 B1′（循环条件路径入口下界经子层 `lo` 复制复活）、B3′（跨包方法调用不传播——`allMethods` 并集未填充）、新 M5（排除口径未回填规范且枚举分派豁免可被哑分支绕过）+ m4–m7。用户裁定（原文）：

> 「`E0905_TEST_LITERAL_OVERFITTING` 规则过于复杂，可能造成误判，建议编译器暂时不输出错误信息，该特性延后留待后续论证」

落地：`auditTestLiterals` 保留实现但 `jenny.ts` 门控关闭输出（`E0905_DEFERRED`）；`E0905-N1/P1/N2/N3/N4` 语料转 `gap`；`next/08` 与 `surface/02 §6` 登记延后注记；排除清单不再回填规范。B1′ 修复：`loOf` 先算全链最大墓碑再比序（子层 `lo` 复制项同样受父层墓碑约束）+ 循环按更新方向**定向失效**（`x = x + 正常量`/`x += 正常量` 全为单调增 → `killEdges` 只杀上界边，下界迭代间仍有效；其余赋值 `killVar` 全杀）——b3 `i = i - 1` 拦、c6 体内 `guard i >= 0` 放行、P1 `i = i + 1` 保。B3′ 修复：`collectNodes` 后合并 `allMethods` 全闭包同名并集。p3 跨包方法调用→`E0204`（落点 lib 引入点）。m4：`E0514` 状态改「现行」（surface/02 为现行卷）；m5：规范正文改为「口径待论证」不引计划编号；m6：日志数字更正；m7：本节补贴裁定原文。

修复要点：BoundsProver 事实改序号戳失效模型（赋值/分支合流/循环回写/结构修改立墓碑，先杀后建者活）；`uncheck` 列出序列运行期下标走 `rt.uindex`，越界报 `UNCHECKED_OOB` 违例（jrt 健全性缺陷单列类）；fuzz 增围栏前后赋值变异算子；`checkModuleGraph` 环检测覆盖装载闭包全部 SCC；`loadPackage` 改 `treeIndex` 包树索引；诊断去重按解析后绝对路径、跨文件诊断用目标文件行渲染。

| 编号 | 规范缺口 | 口径 | 状态 |
| :--- | :--- | :--- | :--- |
| **G-14** | `surface/02 §4` 未写依赖包推导事实是否并入调用方推导集 | 现实现：并入（调用边不动点传播），再按调用方包授予面核对；依赖条目 `allow_effects` 仅约束该依赖**引入点**（std 别名标签）与依赖包自身推导集 | 登记待论证（验收 B2 裁定保留现口径） |

---

**第三轮验收（2026-10-30）有条件通过**：B1′、B3′ 关闭；新 M6（从子目录入口不向上查找包根，同一模块结论随入口改变）。`E0905` 新裁定（用户原文）：

> 「已修复。 E0905经过复盘，我认为编译器不应该承担反硬编码审计的职责，代码审计职责应该由code review来承担，可以交给审计模型来粗审，再经过大模型或人工复审」

此裁定取代上文“编译器暂不输出、论证后回归”：`E0905` 退役，反硬编码审计移交 code review。同批落地清单见[验收报告](../../tests/2026-10-30_s1_4_acceptance.md)第 13 节（next/08 退役、surface/02 §6 改写、删除 `test_literal_audit.ts` 与门控、删语料五例、回测清单、对外文章、台账 G-22）。

---

### 8.7 `S1.4b` 阶段 1 规范缺口集中论证、两轮独立评审修订与分片方案（2026-10-31 终稿）

为防止带着“暂行（实现自拟）”或“跨卷未决”的规范条文进入阶段 1 升格复验（`S1.5`）及阶段 2 存储域（M5），按用户指令（2026-10-30：“将议题整理成文档，并在计划中插入该任务，等论证完成并修订好规范再继续后续计划”），将 `S1.1`–`S1.4` 期间暴露的全部未决/暂行规范缺口集中整理为专项论证计划 [`s1_spec_gaps_argumentation_plan.md`](./s1_spec_gaps_argumentation_plan.md) 及包与模块提案 [`package_and_module_system_proposal.md`](../../design/archive/v0.2-working-specs/proposals/package_and_module_system_proposal.md)（`P-13`），并于 2026-10-31 完成两轮独立评审修订（首轮 `B1`/`B2`、`M1`–`M6` 与二轮 `R2-B1`/`R2-B2`、`R2-M1`–`R2-M8` 全部闭环，见专项计划 §7.6 与 §8.6）：

1. **`T-1`（`G-23`，`core/04 §5.3` `BoundsProver` 失效规则与单调引理，修复 `B2` & `R2-M7`）**：
   - 采纳规则 A（围栏内序列只读冻结，写操作报 `E0202`）+ 规则 B（`K1`–`K5`：索引重赋值、序列重赋值/修改、非支配分支合流、非单调循环携带、**闭包构造点与调用点双重失效 `K5`：登记 `mayWriteCaptures(c)`，在构造点及每次直接/间接调用点立即杀灭相关变量与序列上界事实，未知目标可调用值保守杀灭所有曾被任何闭包可变捕获的变量事实，覆盖 `b1`–`b8`**）+ 规则 C（循环内对 `i` 仅执行 `i += C (C > 0)` 时杀上界、保入口下界 `i >= 0`）。
2. **`T-2`（`G-14` + `G-20` + `G-26`，跨包能力门禁与 `[ffi]` 强制显式登记，修复 `B1`、`M2`、`M3` & `R2-B1`）**：
   - 所有包均可写 `[package] allow_effects` 声明本包及传递调用能力上限（`E0514` 锁定改义为 `E0514_INVALID_PACKAGE_MANIFEST`）；
   - 跨包调用执行“依赖边 `[dependencies].D.allow_effects` 核对 + 传递并入调用方受 `[package] allow_effects` 约束”双重门禁；
   - **源码 `import c "<header>" as <alias>` 必须同时核对 `<alias>` 在 `Tapestry.toml` `[ffi].<alias>` 中登记且 `"<header>"` 精确出现在 `[ffi].<alias>.headers` 中**（纯计算 C 库显式写 `effects = []`）；**无清单模式使用 `import c`、缺失 `[ffi].<alias>` 或 `<header>` 不匹配均直接报既有码 `E0505_UNDECLARED_FFI_IMPORT`**（冗余/重复 `[ffi]` 项报 `E0514_INVALID_PACKAGE_MANIFEST`，严禁默认空权限）；`[ffi].<alias>.effects` 确定性注入推导集且不被 `mask [Unsafe]` 消解；`core/04 §5.2` 补标准库 5+1 能力映射表（不含 `Lock`）。
3. **`T-3`（`G-21` + `G-25` + `G-27` + `G-28` + `S1.4 M6`，包与模块系统核心重构 `P-13`，修复 `M1`、`M3`、`M6` & `R2-M4`–`R2-M6`、`R2-M8`）**：
   - `Tapestry.toml` 为包的唯一物理根边界（向上查找；无清单时仅加载入口 `.jn`/`.jni` 及按标准 `import <mod>` 语法显式引用的同目录模块，不递归扫目录）；裁撤 `pkg.jni`，统一 `mod.jni` + `mod.jn` 约定，由 `[modules]` 声明式索引模块并配置模块级可见性 `vis = "pub" | "pkg"`（**包根模块默认 `vis = "pub"`，子模块省略 `vis` 默认 `vis = "pkg"`**）；模块配对或 `module` 头错误归属 `E0501`，签名/实现不匹配归属 `E0104`；
   - `surface/02` 补齐模块第三平面四项元数据（`jni_abi_hash`、`FlowSummary`/`FlowImpl`、`EffectSummary`、`GenericCtorFacts` 及 `W0202`），发布验真独立校验元数据一致性与 `rederivedEffects ⊆ package.allow_effects`（越界报 `E0204`），并在 `sema/check.ts` 打通跨模块 `FlowImpl` / `FlowContract`；
   - 按来源区分 `pkg_id`（公共库 `hash("registry", "@scope/name", version)`，**本地路径包 `hash("path", canonical_pkg_root_path, name, version)`** 防同名路径包碰撞）；SemVer 兼容约束交集非空时选择**最高可用版本**（Registry / SemVer / `Tapestry.lock` 与 CMake / `jndylib` 构建工具链归入阶段 4 工具链落地）。
4. **`T-4`（`G-24` + `S1.3 B3 / M5` + 最小化标准库建立，修复 `M3` & `R2-B2`、`R2-M2`、`R2-M3`）**：
   - 将旧版 v2.0 `library/std/`（约 180 个文件、7.2 万行）整体原封不动封存归档至 **`library/archive/v2.0_std/`**，在 `S1.4b-2` 包装载器落地后，于 `S1.4b-3` 从零干净重建**阶段 1 最小化标准库 `library/std/`**（预导入核心 `Option`/`Result`/`Vec`/`String`/`Clone` + 5+1 能力门面 `io`/`fs`/`net`/`env`/`process` + `math`，底层对接 `__jn_std_*` 内建原语与 `jrt` 确定性模型，遵循 `CHECKLIST.md` 四阶闭环与 `jenny check` + `jenny run --all` 验收），并直接回填 `surface/03` 容器方法表面；
   - **彻底废除已知类型上的未知方法宽松放水（Q4）**，新增诊断码 **`E0339_UNKNOWN_MEMBER_OR_METHOD`**，在已知类型上调用不存在的方法或访问不存在的字段直接报 `E0339`；
   - 回填编号 **1..7** 的 `dyn` 擦除入口位置清单与 `mut dyn Trait` 双向独占借用封锁规则（`next/01 §2.1`、`core/03 §3.1`）。
5. **`T-5`（`G-13` + `G-16` + 二元与移位字面量定型，修复 `M4`、`M5` & `R2-M1`）**：
   - 严守 `next/04 §6.5` 与附录 B 第 22 项“`arena []T` 候选、本轮不落地”边界，从 `P-07 §3.2` 仅抽取 `BumpArena<'a>.alloc_str(self, s: str) -> arena('a) str` 回填 `next/04 §0.1 #43`、`§2.4`、`§4.3`、`§6.5`，保持 `E0315_CONSTRUCT_HEAD_NOT_CONSTRUCTIBLE` 零特例规则；
   - 回填 **`next/01 §1.1`** 关联类型绑定与 `Self.Item` / `T.Item` 投影归一正文；
   - `core/01 §1.1` 与 `decl_check.ts` 将同质二元算术/位运算及移位运算（`<<`/`>>`）的期望数值/整数类型向下传播至左右操作数，并在字面量移位量上校验 $0 \le b < \text{bitwidth}(T)$（越界报 `E0313`）。

**分片实施与门禁约束（修复 `R2-B2` 依赖序）**：按 [`s1_spec_gaps_argumentation_plan.md`](./s1_spec_gaps_argumentation_plan.md) §6 拆分为 4 个独立子切片 **`S1.4b-1`（`T-1`+`T-5`+`G-22`）$\rightarrow$ `S1.4b-2`（`T-3` 包与模块装载核心）$\rightarrow$ `S1.4b-3`（`T-4` 最小标准库+`E0339`+`dyn` 7 擦除位）$\rightarrow$ `S1.4b-4`（`T-2` 跨包双门禁与 `[ffi]` 强制登记）** 依次落地验收，全部准出后解锁 `S1.5` 与阶段 2。

---

### 8.4 内存简化规范切片（2026-10-30 拍板，独立于实现切片）

用户 2026-10-30：“提案已修订完成，现在可以开工了”。两片均为规范切片，不夹在 S1.x 实现切片中，由验收线独立验收；落地日志见 [`2026-10-30_memory_simplification_landing.md`](../../log/2026-10-30_memory_simplification_landing.md)。

| 切片 | 提案 | 状态 | 须在何时之前 | 对本计划的影响 |
| :--- | :--- | :---: | :--- | :--- |
| **M-S1** `String` 两态 + 帧地址恒定 | [`string_two_state_simplification_proposal.md`](./string_two_state_simplification_proposal.md)（原 P-S、P-F 合并） | ✅ 已落地（2026-10-30） | S3.1 开工 | S3.1 删去 `E0712` 与挂起点帧重分配模拟；S3.2 删去 `pin_count` 与三步搬移协议审计，(a′) 次序保留；§9 `E0712` 计入退役码 |
| **M-S2** `arena('a) T` 统一 16B | [`arena_branded_pointer_uniform_layout_proposal.md`](./arena_branded_pointer_uniform_layout_proposal.md) | ✅ 已落地（2026-10-30） | S2.3 开工 | S2.3 按全语境统一 16B / 24B 布局实现，无 D.9 瘦字段、`F-06` 与 `to_fat()` |

### 8.8 S2.1b `jrt` 已知缺口登记（2026-11-02 验收二次复验，按 §5 通道登记）

| 编号 | 缺口 | 证据 | 处置 |
| :-: | :--- | :--- | :--- |
| **J1** | `[N]T → []T` 整体降级在 `jrt` 无运行期建模 | `E0207-N19`、`E0207-N20` 绕过检查器送入 `jrt` 判干净——两个反例拿不到运行级验证（§3.1 第 4 条） | ✅ **已修复（2026-11-02）**：`jrt` 新增 `demote`——数组位置降级为指向宿主存储的视图（与 `a[0..N]` 同一建模，`hostCell`/`hostGen` 追踪）；`gen.ts` 在切片去向统一发射（形参入槽、`return`、`val`/`var`/`const` 绑定、赋值、字段与数组元素槽）。N19/N20 绕过检查器复跑均报 `UAF` |
| **J2** | 右值切片实参 + 被调函数内覆写 → `jrt` 误报 `STALE_REF`（`develop` 上相同） | `fn f(p: []u8) -> []u8 { var h: []u8 = p; h = p; return h }` 以 `f(b[0..2])` 调用报 `STALE_REF`，先绑定再传则通过——裁判误报合法程序 | ✅ **已修复（2026-11-02）**：非 `mut`/`self` 形参入槽改经 `stabilize`——右值临时槽移出值入形参槽（重复读取与覆写不再误报），普通位置保持借用引用（UniqueMove 不可复制）；`mut`/`self` 仍为位置引用以回写。`jrt_tests`/`exec_tests` 各补 5 条正反例 |
| **J3** | `mut` 形参（位置引用槽）覆写调用方存储不翻代际——借位视图在覆写后不判失效 | `lwrite` 路径 0 透写引用槽目标值、不 `gen++`；位置写自身须保持有效（翻代际会误伤写入者），需独立的内容代际计数 | 登记待办：引入「位置代际 vs 内容代际」双计数或在内容写时翻转宿主代际；与 39 号 §4 的别名写失效模型一并处置（不阻塞 b-3） |
| **J4** | 两级 `?.` 链装载抛 `l.path is not iterable` | `a?.b?.x`（字段本身可空）——`runtime/jrt.ts` `subLoc` 按单层链建位置、二级 `?.` 返回的是值非位置；基线同缺 | ✅ **已修复（2026-11-03 R3 复验修复轮）**：`jrt` 新增 `optChain`——null 逐级短路，位置宿主走 `subLoc`+`use`（保字段级活性与复制语义）、物化右值宿主走 `field`；`gen.ts` `OptChainExpr` 统一改发 `rt.optChain`（顺带修好一级链作用在右值宿主上的同类崩溃）。`jrt_tests` 补 2 组（两级链三态 + 位置宿主 STALE_REF 保持），ref_exec 差分 0/0 缺陷 |
| **J5** | `for` 遍历**本地绑定**容器（`val`/`var v = mk()` 或 `Vec.new()`）报 `UAF 位置 <临时> 的存储已释放` | `fn f(v: Vec<i64>)` 形参位遍历正常；`val v = mk(); for x in v` 元素读即 UAF——`bindPayload` 绑到的元素位置宿主被标记「临时」后释放，单/双绑定同病（`for x in v` 与 `for i,x in v.enumerate()` 一致） | 登记待办（不阻塞 b-3）：疑似返回值/本地初始化进入的容器其存储 tag 与位置代际未衔接，需查 `iterView`/`index` 建位置时对本地槽的归属 |

## 9. 全局里程碑与语料追踪

各阶段的翻转目标以**码集合与用例集合**表述（见 §4 各切片“验收语料”列），进度数字在阶段末实测填入：

| 阶段 | `spec_corpus`（`node compiler/tools/spec_corpus.ts`） | 35 号源码语料（`node compiler/tools/k0_axiom_examples.ts`） | 35 号 `A13-R` | 本阶段规范缺陷（登记 / 已修订） | 升格卷 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **当前基线**（2026-10-29） | 218 条：`run` 93 / 93，`gap` 123，`known` 2 | 71 条：`run` 29 / 29，`gap` 6，`parse` 36 | 0 / 13 | — | — |
| **阶段 0** | 不变 | 不变 | 0 / 13 | 待实测 | — |
| **阶段 1** | 348 条：`run` 277 / 277，`gap` 71，`known` 0（2026-11-02 S1.6，已独立复验） | 74 条：`run` 32 / 32，`gap` 3，`parse` 39 | 0 / 13 | [缺口台账](../../ledger/spec_gap_ledger.md) 31 条，已回填 29 条；S1.6 新发现未声明名字诊断已裁定并落地（`E0347`） | `next/01` |
| **阶段 2** | 待实测（目标：`next/07`、`05`、`04` 码及 `next/03` 静态码全部 `run`） | 待实测 | 待实测（目标：第 2–7 步用例） | 待实测 | `next/07`、`05`、`04` |
| **阶段 3** | 待实测（目标：除退役码外全部 `run`；`E0712` 已于 M-S1 退役） | 待实测（目标：74 / 74，M-S1 增 A7-P4、A7-N3 / N4） | 待实测（目标：13 / 13） | 待实测 | `next/03`、`02` |
