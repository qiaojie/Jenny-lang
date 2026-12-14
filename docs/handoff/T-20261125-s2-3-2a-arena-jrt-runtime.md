# T-20261125-s2-3-2a-arena-jrt-runtime：`S2.3-2` 第 1 单——Arena `jrt` 运行期语义（域、全局表项、访问校验、`KR`、活跃读写侧表与冲突分流；含两单共用的结构设计卡）

- **来自 / 交给：** claude-acceptance → agy-code → claude-acceptance（`opus-high`）
- **执行模式：** 自动编排，批次 `B-20261125-s2-3-2-arena-jrt` 第 1 单，无依赖。
- **分支和起点：** 编排器从最新 `origin/develop` 自动创建 `orch/T-20261125-s2-3-2a-arena-jrt-runtime`，起点含 `S2.3-1d`（`5b5ad7b3`）。
- **工作位置：** 编排模式独立 worktree，不碰主工作区。
- **规范变更级别：** 不改现行规范的语义。按 next/04、next/08、core/04 实现运行期；规范之间的出入（见“已知规范出入”）第 0 步核实后登记，按本单写明的口径执行，或停下问。
- **结构设计卡：** 本单含第 0 步（`step0_required: true`）。设计卡写 `docs/plan/archive/s2_3_2_arena_jrt_design.md`，**覆盖 `S2.3-2` 两单**（本单的运行期语义 + 第 2 单的检查消除开关与差分测试）。第 2 单的第 0 步在这张卡上复核增补，不另起。
- **落地的提案：** [P-35](../design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md) §7 第 2 步的运行期部分；[P-07 §3.3](../design/archive/v0.2-working-specs/proposals/compile_time_spin_and_syntax_tail_proposal.md) 与 [P-21 乙](../design/archive/v0.2-landed-proposals/arena_cross_thread_transfer_and_global_table_proposal.md) 的运行期部分（规范已于 `S2.3-0`、`S2.3-1b`、`S2.3-1d` 合入）。

## 背景

`S2.3-0`、`S2.3-1a`、新 `S2.3-1b`、`S2.3-1d` 已验收合入。检查器已经按 P-35 接受 Arena 程序：默认轨 `get()?` / `get_opt()` / `get_mut()?` / `set(v)?`，以及 `@safe("理由")` 放行的直访。但 `jrt` 里还**完全没有 Arena**，这些程序一律不可执行。

`S2.3-2` 按 [S2 收官计划](../plan/archive/s2_closure_execution_plan.md) §4 是独立一单，量大，拆成两单串行：

| 单 | 内容 |
| :-- | :-- |
| **第 1 单（本单）** | P-35 / next/04 规定的**全部运行期语义**：`BumpArena`、全局 `ArenaTable`、胖指针、默认轨与直访校验、`KR` 与延迟释放、`active_muts` / `active_reads` / `active_slice_reads` 与冲突分流、四个运行期故障。做完后 Arena 程序按规范跑起来 |
| **第 2 单** [`T-20261125-s2-3-2b-arena-elide-diff`](./T-20261125-s2-3-2b-arena-elide-diff.md) | next/04 §4.5 / §9.2 两类后端检查消除的开关，以及“开消除 vs 关消除”差分对抗测试（`cx01`、`cx03`、`T12b`、`D244` 泛型 `replace`、`fn[mut a]` 闭包重绑） |

这样切，第 1 单结束时 `jrt` 的运行期语义已经完整，不存在“能跑但结果不符合规范”的中间态。

## 已知现状（验收线 2026-11-25 在 `develop` @ `858c2d49` 实测，第 0 步要自己复核）

- **`compiler/runtime/jrt.ts`（4,884 行）没有 Arena 的任何结构**；`backend/js/gen.ts` 遇到 `new arena` 抛 `Unsupported("new arena（vnext）")`，`BumpArena` 是未定义名字。两者都归“不可执行”，**失败关闭成立**，没有静默放行。
- **基线探针** [`docs/design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2_baseline/README.md)：4 个探针 `check --allow-vnext` 全部零诊断，`run --fn main` 全部 `unrunnable`。
- **语料：** 26 条写着 `exec: skip`、理由指向 `S2.3-2`（`grep -rh "exec: *skip" compiler/tests/spec_corpus | grep -c S2.3-2`），分布在 `E0322`、`E0323`～`E0325`、`E0327`～`E0329`、`E0331`、`E0515`、`W0306`、`W0307`。另有 `compiler/tests/builtins/run_tests.ts:1578` 注明 `ArenaError.error_code` 属本单。
- **独立性护栏的现状：** [next/ 全量实现计划](../plan/next_full_implementation_plan.md) 第 25 行规定 `backend/js/`、`runtime/jrt.ts` 不得 import `verify/` 的任何**结论**。`gen.ts` 目前已 import `verify/type_names.ts`、`verify/decl_check.ts`（`typedCore`、`checkDeclRules`）、`verify/decl_check/type_utils.ts`、`verify/decl_check/impl_pat.ts`（`gen.ts:19`、`:60`～`:62`）。第 0 步说明这些属于“定型注解 / 纯工具”还是“检查结论”；**本单新增的 Arena 逻辑不得 import `verify/safe_attr.ts`、`verify/arena/*` 或所有权检查器的任何判定**。

### 已知规范出入（第 0 步核实，登记 `docs/ledger/spec_gap_ledger.md`）

1. **[runtime/03](../design/specs/runtime/03_arena_and_handle_rt.md) §1 是草案 v1，落后于 next/04：**
   - §1.1 表项写 `{gen, readers, head_chunk}`、饱和水位 `0xFFFFFFFE`；next/04 §3.2 是 `{owner_domain, gen, borrow, pending, prev_owned, next_owned, pending_head}`，`gen == u32::MAX` 退役；
   - §1.2 第 1 步“销毁时 `readers != 0` 报 `ARENA_BORROW_VIOLATION`”；next/04 §2 第 3 步是延迟释放，next/08 已把 `ARENA_BORROW_VIOLATION` 列为退役；
   - §1.2 计数溢出写 `REFCOUNT_OVERFLOW`；next/04 §4.2 与 next/08 是 `BORROW_COUNT_OVERFLOW`。

   **本单按 next/04 + next/08 实现。** runtime/03 是运行期设计专卷，不是语言规范；是否在本单顺带把 runtime/03 §1 同步到 next/04，列入设计卡待裁定项。
2. **next/04 §6.6（约 L568）** 写 `s[i]` / `for x in s` “按位复制（须满足 §4.1 免检条件，否则 `E0329`）”。而 §4.2 第 ④ 类把 `for x in s` 列为登记 `active_slice_reads` 的视图借用入口，Q3 也已取消前端免检。第 0 步判断这是措辞残留还是语义冲突：
   - 措辞残留：登记后按 §4.2 执行；
   - 语义冲突：`NEED_HUMAN`。

## 必读

- **next/04：** §1.2～§1.3、§2（销毁序）、§3（全部：句柄与首块头部、全局分段表、谱系、块管理）、§4.1、§4.2（侧表、6 类写入口、4 类只读借用入口、复制位置界线、进入 / 退出保序、`KR`、延迟释放、计数上限）、§4.3、§4.5、§6.5、§6.6、§7、§8.1、§9.1、§9.2；
- **next/08：** §2 `E0322`～`E0329`；§4 `ARENA_STALE_ACCESS`、`ARENA_SLICE_BAD_LENGTH`、`BORROW_COUNT_OVERFLOW`、`RUNTIME_BORROW_VIOLATION`（Arena 侧表部分）、`OUT_OF_MEMORY`、`ARENA_BORROW_VIOLATION`（退役）；
- **core/04** §7（故障分级、§7.4 MVP 终止进程、§7.5 `FaultCode`）；**core/02** §2.3.1 第 4 条、§4.1（借用绑定的受控入口含 `p.get()?` / `p.get_mut()?`）、§4.7（守卫在每个出口恰好释放一次）；
- **内建：** `library/builtin/arena.jni`、`domains.jni`（`ArenaError { Invalid, Borrowed }`）、`marker.jni`（`FaultCode.ArenaStaleAccess`）；
- **P-35：** §3.1 R1～R6 的运行期部分、§4.1 T1～T12b、§5 P1～P11 与 N19、§7 第 2 步、附录 B（Q4、Q8、Q11、Q12、Q14 与“交给实施单”第 1 条）、附录 D.4、D.5；探针目录 [`docs/design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-23_p35_brandless_arena_probes/README.md)（含 `review/cx01`～`cx03`、`v05`、`v06`）；
- **先例：** [`S2.2-3` jrt 设计卡](../plan/archive/s2_2_3_jrt_handle_borrow_design.md)，重点 §2.6 出口解锁单一机制、§2.9 `gen` / `jrt` 分工、§6 失败关闭防线、§7.4 反例运行级验证格、§8 `exec: skip` 去向。本单的守卫释放**沿用 §2.6 的机制，不另起一套**；
- **执行语义：** [`m2b_reference_execution_semantics.md`](../plan/archive/m2b_reference_execution_semantics.md) §0；[next/ 全量实现计划](../plan/next_full_implementation_plan.md) 第 25 行（独立性护栏）、§3.1 第 4 条（反例运行级验证）；
- **前序：** [`S2.3-1d` 交接单](./T-20261124-s2-3-1d-safe-direct-access.md)“失败关闭清单”与 FC-11、[任务日志](../log/tasks/T-20261124-s2-3-1d-safe-direct-access.md)、[验收报告](../tests/2026-11-24_s2_3_1d_safe_direct_access_acceptance.md)；
- **规则：** [实施 SOP](../rules/implementation_sop.md) §4.1、§4.2、§5；[架构指南](../rules/compiler_architecture_guide.md) §1、§2.6（`gen.ts` 地标）；[防坑指南](../plan/archive/2026-11-20_compiler_stage_retrospective_and_risk_guide.md)坑 1、坑 2、坑 5。

## 用户已定

- 2026-11-24：P-35 Q1～Q14 全部按推荐拍板（附录 B）；D.5：默认轨冲突返回 `ArenaError.Borrowed`，`RUNTIME_BORROW_VIOLATION` 只留给 `@safe` 直访。
- 2026-11-25：`S2.3-2` 为独立任务，在健全性清障批 `B-20261125-s2-wave1b` 之后。
- **2026-11-25 用户确认拆成两单**（“好的”）：本单做全部运行期语义，第 2 单做检查消除开关与差分测试。
- **2026-11-25 用户定与 `B-20261125-s2-wave1b` 并行执行**（“我会并行执行”）。两批改的代码基本不重叠；台账 `docs/ledger/` 与 `regression_catalog.md` 可能与那一批同时追加，提交前先核对最大 D 号，合入冲突由用户手工合并。

---

## 要做什么

### 第 0 步（`STEP0_IMPL`，先不改代码）

交结构设计卡 `docs/plan/archive/s2_3_2_arena_jrt_design.md` 和任务日志 `docs/log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md`。设计卡结构参照 `S2.2-3` 设计卡，**SOP §4.2 四项必须齐全**：

1. **基准与现状：** 写明基准 `HEAD` 短哈希；复跑基线探针与 26 条 `exec: skip` 语料（临时去掉 skip 实跑），输出原样粘贴；现状断言附 `文件:行号`；引用规范逐字摘录并写明小节。
2. **消费方核对：** 按架构指南 §1 的流水线，逐阶段列出读写 Arena 运行期状态的位置，确认没有平行表。
3. **触点清单：** 用 grep 列出 `gen.ts`、`jrt.ts`、`run.ts`、`corpus.ts` 及测试工具里涉及 σ、析构、故障、`Res`、守卫、`FaultCode`、`ArenaError` 的全部触点，逐处写保留策略。
4. **失败关闭防线清单：** 编号列出，每条写明报什么故障或抛什么断言，不能静默放行。至少包括：
   - 认不出的 Arena 访问形态；
   - `KR` 下溢；
   - 侧表摘除时找不到条目；
   - 访问已释放块；
   - 在销毁过程中访问；
   - `owner_domain` 不匹配；
   - 守卫出口没有恰好释放一次。

**设计卡必须回答：**

- **抽象机表示：**
  - `jrt` 只按抽象机语义判违例，不依赖 16B / 24B 布局或 ABI（验收线一贯口径）。
  - 写清对象身份的表示：一个 arena 对象由什么唯一确定；`s.at(i)`、`&s.ptr[i]`、子切片 `s[i..j]` 的第 `k` 个元素如何落到**同一身份**，使单元素写检查点能与 `active_slice_reads` 的区间正确求交。
  - **块释放必须可观测：** 块释放后，任何绕过校验到达块内存的访问记为 `jrt` 违例（UAF），不能读到旧值继续跑。第 2 单的差分测试靠这一点抓错误消除。
  - 凡借助表示事实（如地址、字节长度）的地方都要标出来并说明理由。
- **单一真值源（坑 2）：** 以下三类判定，检查器已有一份（`verify/`），生成器不得 import，也不得再手写一份按语法形状分派的副本：
  1. `@safe` 覆盖范围（函数级不进入嵌套闭包体，语句级只覆盖 6 类简单语句）；
  2. `get()?` 的借用位置与复制位置分类（Q12、Q14、附录 F E-m1）；
  3. 6 类写入口与 4 类只读借用入口的分类。

  给出方案：把纯语法 / 定型层面的分类器下沉到中立层（如 `core/`），检查器与生成器共用；或说明为什么生成器可以只依赖定型注解自行判定且不构成第二份真值源。
- **出口释放：** `KR`、`active_reads` / `active_muts` 条目在 `return`、`?`、`catch`、`??` 发散分支、`break` / `continue`（含标号）、作用域出口、`drop`、`own` 易主等出口**恰好释放一次**。落在 `S2.2-3` 设计卡 §2.6 的哪一个机制上；新出口形态如何靠去糖自动覆盖。跨 `.await` 的乱序摘除（next/04 §4.2）当前 `jrt` 是否可达，不可达就写明并列入失败关闭。
- **销毁序与零钩子：**
  - `BumpArena` 析构的触发点（作用域出口、`drop`、重绑定、字段覆写、`own` 移交终点）全部经现有析构机制进入，不新增按语法形状的特判；
  - 销毁按 next/04 §2：`gen++` → `KR == 0` 释放块，否则置 `pending`，最后一个读者释放时补做；
  - 销毁不运行任何用户代码，也不对 arena 对象调 `dropValue`。给出一条断言锁住这一点（S2 收官计划“块释放零钩子解耦”）。
- **表项与代际：**
  - 全局表单例、`owner_domain`（S2 恒等于 `current_domain`，仍要存并校验）、LIFO 确定性复用；
  - `gen == u32::MAX` 永久退役，以及测试如何触达饱和（故障注入或测试钩子，列入待裁定）；
  - `BORROW_COUNT_OVERFLOW`（arena 为 `u32::MAX`）同理。
- **冲突分流：** 列一张表：入口（6 类写入口、4 类只读借用入口、复制位置、单字段读 `p.f`）× 轨道（默认轨 / `@safe` 直访）× 结果（`Invalid` / `Borrowed` / `null` / `ARENA_STALE_ACCESS` / `RUNTIME_BORROW_VIOLATION` / 正常）。每格引 next/04 §4.1、§4.2 原文。要点：
  - `get_opt()` 冲突返回 `null`（Q11）；
  - `p.f` 不查侧表、不持 `KR`；
  - 复制位置查 `active_muts` 后立即结束临时借用；
  - 进入 / 退出保序：先校验，再查 `borrow < u32::MAX`，再查侧表，最后 `borrow++` 并入集；退出时先移出条目，再 `borrow--`。
- **`ARENA_STALE_ACCESS` 事件内容：** 逻辑点位、`(idx, gen)`、所处 `@safe` 的申明位置与理由。说明生成器如何把 `@safe` 位置与理由带给 `jrt`（与上面单一真值源一致）。
- **给第 2 单留的接口：** 所有运行期校验与侧表登记都从 `gen.ts` 的**一个出口**发出，使第 2 单的检查消除只是在这个出口上过滤，不需要重构本单的代码。写清这个出口的形状。
- **独立性护栏：** 回答上面“已知现状”最后一条。
- **26 条 `exec: skip` 与 P-35 运行期用例的去向：** 逐条列出本单改成真跑，还是继续 skip（写明理由）。预计继续 skip 的：
  - `T6`（`gc` 运行时属 `S2.4`）；
  - `T7`（`jrt` 不支持 `@tls static`，见 `B-20261125-s2-wave1b` 第 3 单）；
  - 依赖 `async` / `.await` 的格。
- **矩阵：**
  - 胖指针形态（`arena T` / `arena(mut) T` / `arena str` / `arena []T` / `arena(mut) []T`，各含 `null`）× 操作（第 1 步所列）× 域状态（存活 / 已销毁 / 销毁待释放 / 表项已复用）；
  - 入口 × 冲突状态（无 / 同对象读 / 同对象写 / 同域不同对象 / 切片区间相交 / 不相交）。

  每个反例格写明期望的运行期结果。另要有**反例运行级验证格**：`E0322`、`E0328`、`E0345` 窄化禁令、`E0324` 等静态反例用 `--unchecked` 送进 `jrt`，记录后果（期望被运行期校验接住，或明确登记为“仅靠静态拦截”）。
- **分批：** 本单内部分几批、每批改什么、先红格数（在起点上实测后再写）、撤回变异打哪几刀（每个新机制至少一刀，配能区分对错的格）、`patch_census` 预期、`impact_scan` 判据。
- **待裁定项：** 一次列完，每项给建议。至少包括：
  - runtime/03 §1 是否在本单同步；
  - 饱和与溢出的触达方式；
  - `OUT_OF_MEMORY` 是否需要在 `jrt` 里可触发；
  - `ARENA_STALE_ACCESS` 的 MVP 终止在 `jrt` 结果里的归类（故障 F 类）。

**第 0 步其他要求：**

- **台账扫描（坑 5）：** 用 `Arena`、`BumpArena`、`ArenaError`、`ARENA_`、`active_reads`、`active_muts`、`KR`、`S2.3-2`、`jrt`、`FaultCode`、`exec: skip` 检索 `docs/ledger/`，逐条标出“本单处理 / 第 2 单 / `S2.3-3` / 不相关”。
- **规模评估：** 若本单量超出单次实施时限（实施 120 分钟），在设计卡里给出再拆方案，用 `NEED_HUMAN` 交用户定。不许自行缩小范围（AGENTS.md 铁律 8）。

### 编码实现（`IMPLEMENTING`）

按设计卡的分批执行。每批顺序：先红 → 实现 → 撤回变异 → 回测。

1. **先红：** 设计卡矩阵的格先落成语料或 `jrt` 单测。正例带精确返回值断言，反例断言故障码或 `Err(ArenaError.X)`。任务日志记下修复前结果（都应为 `unrunnable`）。
2. **运行期结构：** `BumpArena`、全局 `ArenaTable`、块、胖指针值、侧表，放在 `jrt.ts`（或按坑 1 从 `jrt.ts` 拆出的新模块）。不往 4,884 行的 `jrt.ts` 里硬堆；拆分方式写进设计卡。
3. **内建与故障：**
   - `BumpArena` 的 `new` / `alloc_str` / `alloc_slice` / `alloc_slice_mut` / `alloc_slice_fill` / `empty_slice`；
   - 胖指针的 `get` / `get_opt` / `get_mut` / `set` / `len` / `at` / `eq` / `clone`；
   - 子切片 `s[i..j]`；
   - `ArenaError.error_code`；
   - `ARENA_STALE_ACCESS`、`ARENA_SLICE_BAD_LENGTH`、`BORROW_COUNT_OVERFLOW`、`RUNTIME_BORROW_VIOLATION`。

   变体清单与变体数一律取生成物（`FAULT_CODE_VARIANTS`、`BUILTIN_ERRORS_ALL`），不手写。
4. **生成器：** `new arena(a) T { … }`、默认轨四个方法、`@safe` 直访 6 类、借用位置与复制位置、6 类写入口与 4 类只读借用入口，全部经设计卡定下的单一出口发出运行期调用。
5. **语料：**
   - 26 条 `exec: skip` 按设计卡去向处理，能跑的删掉 skip 并补精确断言；
   - P-35 §5 的 P1～P11、N19 与 §4.1 的 T1～T5、T12、T12b 落成语料，T6、T7 按设计卡写明 skip 理由；
   - 基线探针 `b01`～`b04` 按 README“修复后期望”转为语料。
6. **台账：** 规范出入登记 `spec_gap_ledger.md`；过程中发现的新问题新增条目（先核对当前最大 D 号与最近提交，防止并行线撞号）。

## 不做什么

- 不做 next/04 §4.5 / §9.2 的检查消除和差分测试（第 2 单）。本单所有检查一律不消除。
- 不改语言规范的规则文字；规范不明确的写法登记后停下问。runtime/03 是否同步按待裁定结果执行。
- 不做 `S2.3-3` 的矩阵扩格、fuzz 生成器与绕检反例全量运行级验证；本单只做设计卡矩阵里的格。
- 不实现跨线程移交（`P-21 丙`，`S3.x`）、`gc` 运行时（`S2.4`）、`@tls static` 的 `jrt` 支持。
- 不碰检查器的判定（`verify/`），除非设计卡定下“把纯分类器下沉到中立层”，此时只做搬迁、不改结论，并用回测锁定零漂移。
- 不改编排器与钩子脚本。

## 需要停下来问（`NEED_HUMAN`）

- 已知规范出入第 2 条判定为语义冲突，或矩阵中某格规范期望不明确；
- 单一真值源无法在不 import `verify/` 结论的前提下做到；
- 规模超出时限需要再拆；
- `impact_scan` 出现预测之外的变化（尤其是检查器结论漂移）；
- 同一机制修一处破一处（AGENTS.md 铁律 5）。

与本单根因不同的既有问题：按验收 SOP §6.1 登记台账后继续，不停单，写进回执 `unexpected_notes` 报用户定排期。

## 完成标准

1. 基线探针 `b01`～`b04` 的运行结果与 README“修复后期望”一致。
2. 设计卡矩阵全部格有语料或单测锁定；26 条 `exec: skip` 中除设计卡写明理由的以外全部真跑通过；P1～P11、N19、T1～T5、T12、T12b 的运行期断言通过。
3. **跑通即干净的口径：** 不可执行的单元不算通过；`spec_corpus` 统计里 Arena 正例的 `unrunnable` 数，除设计卡写明理由的以外为 0。
4. 撤回变异：每个新机制至少一刀，配能区分对错的格。至少包括：
   - 代际校验；
   - `owner_domain` 校验；
   - `KR` 出口释放；
   - 延迟释放；
   - `gen` 饱和退役；
   - `active_muts` 写检查点；
   - `active_reads` 进入检查；
   - `active_slice_reads` 区间求交；
   - 默认轨 / 直访分流；
   - `get_opt()` 冲突返回 `null`；
   - 块释放后访问判违例。
5. 门禁：
   - 四个 `*-check` 通过；
   - `cd compiler && node tools/regress.ts` 全部通过，且 `--catalog` 一致；
   - `npm run typecheck` 0 错误；
   - `node tools/preflight.ts --task T-20261125-s2-3-2a-arena-jrt-runtime --base origin/develop` 退出码 `0`；
   - `docs_audit` 失效链接 0；
   - 新种子 `fuzz.ts --n 3000` 健全性缺陷 0；
   - 检查器结论零漂移：`impact_scan` 只出现设计卡预测的变化。
6. 修法性质逐项标注“根本 / 补丁 / 临时措施”；`patch_census` 对起点的增减逐项说明。
7. 文档闭环：
   - 任务日志含“## 流程摩擦”，没有就写“无”；
   - `docs/design/specs/tests/regression_catalog.md` 同步；
   - 本交接单文末追加 `## 完成情况汇总`（`🔎 自检通过，待独立验收`）。

## 完成后

1. 全部改动提交到 `orch/T-20261125-s2-3-2a-arena-jrt-runtime`（主题带 `[agy-code]` 前缀；`Agent: agy-code`、`Task: T-20261125-s2-3-2a-arena-jrt-runtime` 与 `Co-Authored-By` 三行连写在最后一段），**不要手动 `git push`**。
2. 输出合法的 `AgentReceipt` JSON 回执，用人话写好 `human_note`，并填写 `process_friction`。

---

## 人工决策记录（Q1：第 0 步设计卡覆盖面较全：7 条必备失败关闭防线、两张矩阵、反例运行级验证格、26 条 skip 的去向和 12 刀撤）

- **选择：** A（（推荐）A1 选 A：本单不同步 runtime/03，已登记 G-35；A2、A3、A4、A6 都按设计卡推荐选 A；A5(i) 改选 B：不改 spec_corpus.ts，为 W0307-P2 补自由函数或在 exec_tests 锁定；A5(ii) 登记规范缺口，先按失败关闭的临时措施实现、不写锁定语料，日后再定。退回实施方按 R1～R6 重写第 0 步一次，再交验收线复核。）；动作：resume（→ STEP0_IMPL）
- **说明：** 按推荐
- **拍板人与时间：** human，2026-11-25 18:39:08 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q1.md`

## 第 0 步核对补充（claude-acceptance，2026-11-25）

实施时一并做，不再折返重写第 0 步：

- `var r = p.get()?` 的事实纠正与处置：设计卡 §2.5 的 R3 边界表写“ownership_checker 同判不挂域锁，全仓 0 既有语料漂移”，与代码不符。verify/ownership_checker.ts 绑定处（约 :1335）对 val 和 var 一律调用 arenaDomainLockOfExpr(peeled.expr, true)，现行会给 var 也挂域锁，并在活着时报 E0202。运行期按复制位处理是对的，依据是 core/02 §2.3.1 第 4 条“借用绑定仍只由……直接局部绑定 `val r = p.get()?`……产生”（封闭列举），另有 specs/tests/37 的 R12“var c = x.get()?……c 是普通局部”。但交接单规定本单只搬迁检查器、不改结论，所以：① 检查器接入 classifyArenaGetRole 时，必须保持 var 现行挂锁行为不变（偏严但健全）；② R3 全量一致性测试把“检查器对 var 挂锁、运行期复制”声明为唯一允许的不对称，逐条列明，不许笼统放宽断言；③ 在 docs/ledger/compiler.md 新登记一条 D 项（先核对当前最大 D 号），记下检查器对 `var r = p.get()?` 的 E0202 偏严，交用户排期；④ 若实施方认为必须在本单撤掉这道锁，那属于检查器新增接受、结论改变，须同步改 impact-predict 并走 NEED_HUMAN，不得自行改。
- 检查器经 BcExpr.src / BcStmt.srcStmt 接入 classifyArenaGetRole 时，src 字段是可选的（borrow_cfg/ir.ts 里 BcExpr 的 src?: CoreExpr）。遇到 arena get/get_opt/get_mut 调用却取不到 src 的情况，必须失败关闭：内部断言，或保留旧判定并经 skip() 记账；不得默认按复制位或不挂锁放行。impact_scan 零漂移要在这条防线落地之后再测。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **执行人：** `agy-code`（2026-11-25）
- **任务日志：** [`docs/log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md`](../log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md)
- **共用设计卡（已回填 FC-1～FC-18 落点）：** [`docs/plan/archive/s2_3_2_arena_jrt_design.md`](../plan/archive/s2_3_2_arena_jrt_design.md)
- **核心交付：**
  1. **中立层单一真值源下沉**：新增 `compiler/src/core/safe_scope.ts` 与 `compiler/src/core/arena_access.ts`（零 `verify/`、零 `sema/` 依赖）；`verify/safe_attr.ts`、`verify/arena/arena_typing.ts` 与 `verify/ownership_checker.ts`（经 `BcExpr.src`/`BcStmt.srcStmt` + 缺失 `src` 失败关闭 `skip()` + 保留 `var r = p.get()?` 既有域锁并登记 **`D259`**）强制接入，`impact_scan` 相对 `origin/develop` 实测 `相同 4605 / 新增拒绝 0 / 新增接受 0 / 其他诊断变化 0`；
  2. **Arena 运行期本体**：新增 `compiler/runtime/arena_rt.ts` 并在 `compiler/runtime/jrt.ts` 接薄胶水，实现 `BumpArena`、全局 `ArenaTable`（LIFO 复用、`owner_domain`、R1 先 `gen++` 后判饱和退役、R2 规范三条件校验 + 通过后 `Live` 内部断言、`BORROW_COUNT_OVERFLOW`、`OUT_OF_MEMORY`、`// TEMP(T14)` 负 `cap` 失败关闭）、首块头部侧表（`active_muts`/`active_reads`/`active_slice_reads` 含 `arena str` 负命名空间隔离）、可观测释放（`chunk.freed`/`cell.dead`/`strBuf.freed` + FC-8 零钩子零 `dropValue` 断言）、`KR` 延迟释放、`ARENA_STALE_ACCESS` 诊断事件、默认轨/可选轨/直访轨冲突分流、以及由 `BUILTIN_ERRORS_ALL` 派生的 `ArenaError` 合成方法族；
  3. **单一发射出口与驱动**：新增 `compiler/src/backend/js/arena_emit.ts`（`ArenaEmitter` + `NO_ELIDE_POLICY`，预留第 2 单 `ArenaElidePolicy` 接口不实现开关，消费 `sema/builtin_index.ts`），接入 `gen.ts` 全部静态 `arena` 访问形态（显式声明 R4 唯一例外 `m[i]` 经 `Loc.arenaSliceElem` 动态触发）并补纯 `.jni` 无实现体 `impl` 方法不可执行桩；扩展 `run.ts` 自动驱动（`BumpArena`、`arena` 胖指针、递归计数封口、Arena 别名与跨模块结构），按 Q1 A5(i)-B 未改动 `spec_corpus.ts`；
  4. **语料、测试与变异验证**：26 条指向 `S2.3-2` 的 `exec: skip` 归零（20 条真跑含 `W0307-P2` 补等价自由函数并保留原 `test` 块、5 条泛型辅助改标 `exec: driver`、1 条 `E0329-P5` 因纯 `.jni` 蓝图无实现体改标非 Arena 跳过），同步 `grammar-sync`（`AnnotatedStmt` `jrt` 列转 `✅`）；`builtins/run_tests.ts` 31/31（新增 T31 `ArenaError` 合成方法）、`jrt_tests.ts` 91/91（新增 7 组含矩阵 §6.1/§6.2、R1/R2/M1/M2/M5/M11/M12 隔离、FC-1～FC-11、独立性导入守卫、R3 全量语料一致性守卫）、`exec_tests.ts` 89/89（新增 6 组含 `b01`～`b04`、`W0307-P2` 原 `test` 块、P-35 P1～P11/N19/T1～T5/T12/T12b、`E0515-P34`/`P35` 泛型包装、§6.3 出口释放矩阵、`ANV-1`～`ANV-8`）；12 刀撤回变异 `M1`～`M12` 在导出副本上全部实测变红；
  5. **全量门禁实测**：`npm run typecheck` 0 错误、`regress.ts` 40/40 通过、`regress.ts --catalog` 一致（309/309）、`docs_audit` 失效链接 0、新种子 `fuzz.ts --n 3000 --seed 2026112503` 健全性缺陷 0/0、`preflight.ts` 退出码 0。
- **未做 / 交接给第 2 单（`T-20261125-s2-3-2b-arena-elide-diff`）：** `next/04 §4.5`/`§9.2` 两类检查消除与开/关消除差分对抗（`ArenaElidePolicy` 接口已就位）；`T6`（`gc` 属 `S2.4`）、`T7`（`@tls static`）、跨 `.await` 语法格（`v0.4`）保持 skip；台账 `D259` 与 `G-35`/`G-36`/`G-37`（`T14`）待后续排期与裁定。

---

## 验收结论

- **结论：** 退回返工
- **Agent 和时间：** claude-acceptance，2026-11-25（由编排器按回执补写）
- **依据：** 主控 fuzz 实测出现健全性缺陷（首轮交实施线自主判断）：主控新种子 20280023 的差分模糊在导出副本上发现健全性缺陷：内存 0 / 类型 1。请先定位根因并自主判断：根因清晰且属本单可修就直接修复并自检重验；若属规范空白、既有缺陷或需调整架构，请返回 NEED_HUMAN 并附完整 human_gate 交用户裁定。
验收对象提交：4a2f061a（相对 merge-base c64d0033，改动 54 个文件）
- regress --full：通过 40/40
- regress --catalog：一致
- patch_census：| 合计 | 51 | 21 | 6 | 295（+13） | 104 | 38（+2） | 9 |
- impact_scan：可比文件 4605 个；预测清单之外的变化 0 处（预测来源：任务日志 impact-predict 代码块）
- 新种子 fuzz：种子 20280023，退出码 1，健全性缺陷 0（内存）/ 1（类型），R5b 不可达语句变多 0
- probes_script：无

---

## 人工决策记录（Q2：已定位主控 fuzz 种子 20280023 的 1 例类型健全性缺陷为 origin/develop 基线既有的静态检）

- **选择：** A（（推荐）授权本单顺手登记并修复 D260（literals.ts null 类型集逐候选校验），补正反例语料并重验种子 20280023 归零）；动作：resume（→ IMPLEMENTING）
- **说明：** 继续
- **拍板人与时间：** human，2026-11-25 20:24:28 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q2.md`

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **执行人：** `agy-code`（2026-11-25）
- **决策依据：** Q2 选 A（授权本单顺手登记并修复主控 fuzz 种子 `20280023` 暴露的基线既有缺陷 **`D260`**）
- **返工改动与验证：**
  1. **根本修复 `D260`**：修改 `compiler/src/verify/decl_check/literals.ts` `literalCompatCo`，将 `D86`/`D189` 类型集逐候选校验循环提至 `fam === "null"` 分支之前，使 `null` 与全部标量字面量统一走同一逐候选判定（零重复分支，`badLitCandidate` 自动点名拒绝候选）；同步更新 `docs/ledger/compiler.md` 登记并关闭待验 `D260`；
  2. **先红后绿一分支一文件补语料**：新增 `E0345-N321.jn`（`impl<T: A | B> Store for W<T>` 返回 `null`，种子 `20280023` 精确复现，修前 0 诊断、修后报 `E0345` 点名候选 `A`）、`E0345-N322.jn`（混合候选 `T: i64? | B` 返回 `null`，修前 0 诊断、修后报 `E0345` 点名候选 `B`）、`E0345-P84.jn`（全可空候选 `i64? | str?`、`A? | B?` 返回 `null` 零诊断且 `jrt` `good()` 实跑 `pass`）；
  3. **撤回变异 `M13`（导出副本）**：撤回 `literals.ts` `D260` 改动后 `spec_corpus` 立即变红（`E0345-N321`、`E0345-N322` 漏报）；
  4. **全量复验实测**：`fuzz.ts --n 3000 --seed 20280023` 实测 `健全性缺陷 0（内存）/ 0（类型）`、`R5b 0`；`regress.ts` 40/40 通过（`spec_corpus` 2045 条 `run 2016/2016`）；`regress.ts --catalog` 309/309 一致；`preflight.ts --task T-20261125-s2-3-2a-arena-jrt-runtime --base origin/develop` 退出码 0（`impact_scan` 4605 个可比文件零漂移）；同步更新 `docs/design/specs/tests/regression_catalog.md` 与任务日志。

---

## 复核结论

- **结论：** 退回返工
- **Agent 和时间：** `claude-acceptance`，2026-11-25
- **验收对象：** `1cfce95a`；报告 [`2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework.md`](../tests/2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework.md)，留出探针 [`2026-11-25_s2_3_2a_arena_jrt_runtime_probes/`](../design/archive/v0.2-acceptance-probes/2026-11-25_s2_3_2a_arena_jrt_runtime_probes/README.md)
- **实测：** 主控事实块 `regress --full` 40/40、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `20280024` fuzz 0/0；验收线补跑 `jrt_tests` 91、`exec_tests` 89、`builtins` 31 均通过；五维 + 对抗留出探针 76 格全部符合规范；健全性缺陷 0。
- **修法性质：** 中立层分类器下沉、`arena_rt.ts` 运行期本体、`ArenaEmitter` 单一出口、`D260` 均为根本；`T14` 为已登记临时措施。Q1、Q2 决策均已落实。
- **退回原因（漏测，不是实现错误）：** 撤回变异 V6（`@safe` 复制位 `*p` 改发只读借用）与 V7（调用级 Arena 守卫拖到语句末释放）在 `jrt_tests` / `exec_tests` / `spec_corpus` 上全部仍绿，只有验收线留出探针 `h09`、`h10` 变红；另 `proposal/README.md` P-35 一行状态栏被整格改写，丢了 `S2.3-1d` 的已验收轨迹。
- **必改：**
  1. 补锁复制位界线：`@safe` 下 `val v: T = *p` / `return *p` 之后对同一对象写成功并断言返回值（参照 `h09a`～`h09d`）；临时副本撤 `gen.ts` `UnaryExpr("*")` 的 `"read_copy"` 确认变红，记入撤回变异表。
  2. 补锁调用级守卫调用返回即释放：同一语句先只读调用后可写调用（`p.score() + p.bump()`、`rd(*p) + inc(mut p.kind)`，参照 `h10a`、`h10b`）；临时副本置空 `jrt.ts` `dropTempCell` 确认变红；顺带改正 `exec_tests.ts` P3 那条与用例不符的注释。
  3. 恢复 `docs/design/specs/proposal/README.md` P-35 状态栏原文（含 `→ **已验收（报告 2026-11-24_s2_3_1d_safe_direct_access_acceptance_rework.md）**`），本单状态只在末尾追加。
- 台账与提案状态本轮不追加“已验收”。

---

## 人工决策记录（Q3：验收第 3 轮仍不通过，自动返工上限 1 轮）

- **选择：** A（A（推荐）：按建议处理后续跑）；动作：resume（→ IMPLEMENTING）
- **说明：** 按验收三项补锁
- **拍板人与时间：** human，2026-11-25 20:55:49 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q3.md`

---

## 完成情况汇总（返工 #2）

- **状态：** 🔎 自检通过，待独立验收
- **执行人：** `agy-code`（2026-11-25）
- **决策依据：** Q3 选 A（按复核验收三项补锁，不改动实现代码、不更新台账、不提前标“已验收”）
- **返工 #2 改动与实测验证：**
  1. **补锁 V6 复制位界线与 V7 同语句调用级守卫返回即释放**：在 `compiler/tests/runtime/exec_tests.ts` 新增第 90 组用例（`p35_v6_v7_lock.jn`，经 `jenny check --allow-vnext` 零诊断通过），锁定 V6 五种复制位（`@safe val v = *p`、`return *p`、`Wrap { n: p.get()? }`、`o ?? p.get()?`、`@safe val elem = s[0]` 后同对象写成功并断言精确返回值）与 V7 四种同语句先后只读/可写调用（`p.score() + p.bump()`、`rd(*p) + inc(mut p.kind)`、`(*p).score() + (*p).bump()`、`p.get()?.score() + p.bump()`），并修正 P3 处与两行语句不符的旧注释；
  2. **撤回变异复验（临时导出副本，工作区零残留）**：V6（`gen.ts:2914` `UnaryExpr("*")` `"read_copy" → "borrow_read_obj"`）与 V7（`jrt.ts:1054` `dropTempCell` 置空）均令 `exec_tests.ts` 立即变红（退出码 1，`RUNTIME_BORROW_VIOLATION` 精确命中 `v6_safe_copy_then_write` 与 `v7_same_stmt_method`），已记入任务日志撤回变异表（`M14 (V6)` / `M15 (V7)`）；
  3. **恢复提案总表 P-35 状态栏**：逐字恢复 `docs/design/specs/proposal/README.md` P-35 原文（含 `S2.3-1d` 已验收报告轨迹），仅在末尾追加本单 `S2.3-2a` 待独立验收状态；同步更新 `docs/design/specs/tests/regression_catalog.md` `E20`（`89 → 90 通过`）与任务日志。

---

## 复核结论

- **结论：** 已验收
- **Agent 和时间：** `claude-acceptance`，2026-11-25（第 2 次返工复核）
- **验收对象：** `f8930893`；报告 [`2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework2.md`](../tests/2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework2.md)
- **实测：** 主控事实块 `regress --full` 40/40、`--catalog` 一致、`impact_scan` 预测外 0、新种子 `20280025` fuzz 0/0；验收线补跑 `exec_tests` 90、`jrt_tests` 91 通过；前序留出探针运行期 67 格与 `D260` 9 格在新提交上结果不变。
- **三项返工：** V6 复制位界线 5 格、V7 同语句调用级守卫 4 格已锁（测试程序经 `check` 零诊断）；验收线撤回 V6 / V7（及同机制 V5）均令 `exec_tests` 退出码 1、精准报 `RUNTIME_BORROW_VIOLATION`；提案总表 P-35 状态栏已恢复原文并只在末尾追加。
- **修法性质：** 运行期本体、中立层分类器、单一发射出口、`D260` 为根本；`T14` 为已登记临时措施。
- **收尾：** `D260` 追加“已验收（根本）”，`T14` 追加“已验收（临时措施）”；P-35 卷首状态行与提案总表状态栏追加“已验收”。`D259`、`G-35`～`G-37` 仍开放。

---

## 完成情况汇总（返工：合入前预演修复）

- **状态：** 🔎 自检通过，待独立验收
- **执行人：** `claude-code`（2026-11-25，Q4 预演合并冲突，用户选 A：解冲突并在本单修复 `D262`）
- **解冲突：** 合并提交 `e334c855`。本单台账 `D259` 与已合入的 `D259` 撞号，改编 **`D261`**（本交接单前文、验收报告与留出探针里的 `D259` 即 `D261`）；`fuzz_seeds.json` 合并两批分配记录。
- **`D262`（根本）：** 所有权检查从不进 `test` 块体（`verify/borrow_cfg/build.ts`），块内 `own` 实参进 `mut` 形参不报 `E0211`、移交后再读不报 `E0201`，运行期泄漏 / 读已移交；基线既有，合并后经 E24 暴露。按 surface/02 §2 把测试块包成 `-> void!` 函数交借用层；补 `E0211-N63`、`E0201-N58`、`E0201-P21`，撤回变异 M14 变红。
- **实测：** `regress --full` 40/40、`--catalog` 309/309、`impact_scan` 仅 `library/std/mem/mod.jni` 新增 1 条 `W0203`（已入 `impact-predict`）。详见[任务日志](../log/tasks/T-20261125-s2-3-2a-arena-jrt-runtime.md)“合入前预演修复记录”。

---

## 人工决策记录（Q4：预演合并冲突）

- **选择：** retry；动作：resume（→ ACCEPTING）
- **说明：** 人工 retry
- **拍板人与时间：** human，2026-11-25 21:35:59 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261125-s2-3-2-arena-jrt/decisions/T-20261125-s2-3-2a-arena-jrt-runtime_Q4.md`

---

## 复核结论

- **结论：** 已验收
- **Agent 和时间：** `claude-acceptance`，2026-11-25（第 3 次复核，合入前预演修复后）
- **验收对象：** `2fd2ba6e`（merge-base `45565179`）；报告 [`2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework3.md`](../tests/2026-11-25_s2_3_2a_arena_jrt_runtime_acceptance_rework3.md)
- **实测：** 主控事实块 `regress --full` 40/40、`--catalog` 一致、`impact_scan` 4711 个可比文件预测外 0、新种子 `20280026` fuzz 0/0；验收线补跑 `exec_tests` 90、`jrt_tests` 91、`spec_corpus --only=E0211,E0201` 134/134。
- **合并核对：** `D259` → `D261` 重编号同步到台账、代码注释与 R3 守卫；台账只追加，前轮“已验收”轨迹保留。
- **`D262`：** 根本修复（测试块按 `void!` 函数体进借用层）；撤回后 `E0211-N63`、`E0201-N58` 变红；新增五维留出 `probes/d262/` 全部命中，基线全部漏报；`std.mem` 新增 1 条正确的 `W0203` 已在预测内。
- **主体回归：** V6 / V7 撤回仍变红；前序 67 格运行期探针与 `D260` 9 格结果不变。
- **收尾：** `D262` 追加“已验收（根本）”；`D260`、`T14` 与 P-35 状态行已于上一轮追加，不重复。`D261`、`G-35`～`G-37` 仍开放。
