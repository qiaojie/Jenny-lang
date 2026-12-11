# T-20261211-s0-slice-ops：批次 S0 样板第 1 单——`std.slice.ops`（`frozen_jni` 仅盲写 `.jn`）

- **来自 / 交给：** agy-design（起草，蓝图已冻结） → agy-code（`IMPLEMENTING` 盲写 `library/std/slice/ops.jn`） → claude-acceptance（`ACCEPTING` 独立留出探针、双后端双字长与 5 刀撤回变异验收）
- **分支和起点：** `develop`（`f062e498` 已冻结 [`library/std/slice/ops.jni`](../../library/std/slice/ops.jni) 与 [`library/std/Tapestry.toml`](../../library/std/Tapestry.toml)）
- **工作位置：** 编排器独立 worktree（`orch/T-20261211-s0-slice-ops`，属批次 `B-20261211-s0-slice`）
- **蓝图模式：** **`frozen`**（严禁修改任何 `.jni`、`library/std/Tapestry.toml` 与 `library/std/CHECKLIST.md`，仅允许新建/更新 `library/std/slice/ops.jn`！）
- **必读：**
  - 已冻结蓝图（只读契约）：[`library/std/slice/ops.jni`](../../library/std/slice/ops.jni)（`vis = "pkg"`，`max_allocs=0, tier=Frozen-Blueprint`）
  - 正式版七条红线：[`docs/rules/std_production_bar.md`](../rules/std_production_bar.md)（`R-Std-1`～`R-Std-7`，特别注意 `R-Std-1` `--unchecked` 防线与 `R-Std-7` 全英文零 CJK 注释）
  - Jenny 编码指南：[`SKILL.md`](../../.agents/skills/jenny-coding/SKILL.md) 与 [`builtins_and_stdlib.md`](../../.agents/skills/jenny-coding/references/builtins_and_stdlib.md)
- **结构设计卡：** 不适用（`step0_required: false`，`workflow: "std_factory"` + `blueprint_mode: "frozen"`）。
- **落地的提案：** 无（标准库批次 S0 实现单）。

---

## 要做什么

### 1. `IMPLEMENTING`（`frozen_jni` 盲写 `library/std/slice/ops.jn`）

严格按已冻结蓝图 [`library/std/slice/ops.jni`](../../library/std/slice/ops.jni) 实现全部 18 个公开纯函数（`module std.slice.ops`）：

1. **查询与比较**：`first`、`last`、`contains`、`starts_with`、`ends_with`、`mismatch`；
2. **零拷贝切分**：`strip_prefix`、`strip_suffix`、`split_at`、`split_first_mut`、`chunks_mut`；
3. **原地重排与零分配去重**：`reverse`、`rotate_left`、`rotate_right`、`fill`、`copy_from_slice`、`dedup_in_place`、`dedup_by_in_place`。

**必须遵守的硬实现约束**：
- **零堆分配（`max_allocs = 0`）**：严禁使用 `Vec`、`new heap` 等任何堆分配；全部原地重排（`reverse`、`rotate_left`、`rotate_right`、`dedup_in_place`、`dedup_by_in_place`）均基于 `mut []T.swap(i, j)` 实现，以原生支持 `UniqueMove` 且无需 `Clone`；
- **`R-Std-1` `--unchecked` 无条件边界防线**：
  - `split_at(s, mid)`：经内建 `s.slice(0, mid)` 与 `s.slice(mid, s.len() - mid)` 切分（`--unchecked` 下依然触发内建越界故障）；
  - `rotate_left(s, mid)`：利用内建 `s.split_at_mut(mid)` 做无条件边界校验并三段反转；
  - `rotate_right(s, k)`：先对 `k` 做无条件边界校验（如 `if k < 0 || k > s.len()` 触发内建越界，或先 `s.split_at_mut(k)` 校验），再委托 `rotate_left(s, s.len() - k)`，防止负 `k` 导致 `s.len() - k` 绕过检查；
  - `copy_from_slice(dst, src)`：`if dst.len() != src.len()` 时必须无条件触发内建故障（如 `val _: mut []T = dst.slice_mut(0, -1)`），确保 `--unchecked` 绝不越界写或静默截断；
  - `chunks_mut(s, chunk_size, f)`：`if chunk_size <= 0` 时必须无条件触发内建故障（如 `val _: mut []T = s.slice_mut(0, -1)`），确保 `--unchecked` 绝不死循环；循环使用 `var cur: mut []T = s` + `val (chunk, rest) = cur.split_at_mut(take_n)` + `cur = rest`；
- **`R-Std-7` 全英文**：`library/std/slice/ops.jn` 中全部注释严禁出现任何中文或全角标点（0 CJK 命中）；
- **`.jn` 契约免重复**：省略 `.jni` 中已声明的 `requires`/`ensures`，保持签名与形参名 100% 逐位一致，零警告（无冗余 `own` `W0203`）。

### 2. `ACCEPTING`（`claude-acceptance` 独立验收）

1. 核查 `.jni` / `Tapestry.toml` / `CHECKLIST.md` 为 **0 字节改动**，`ops.jn` 满足 `R-Std-1`～`R-Std-7`（零 CJK、零堆分配、`--unchecked` 边界实测）；
2. 在 `docs/tests/` 下编写独立外部 `--holdout` 留出探针（覆盖空切片、单元素、奇偶长度旋转、`UniqueMove` 去重零泄漏、`--unchecked` 下非法 `mid`/`k`/`chunk_size == 0`/`dst.len() != src.len()` 必触发故障），执行 `node tools/std_test.ts library/std/slice/ops --stage accepting --c99 --c99-bits32 auto --english-only on --holdout <探针>`（支持 32 位主机务必跑 `--c99-bits32 on`）；
3. 在导出副本上执行 $\ge 5$ 刀关键语义撤回变异（如撤销 `chunks_mut` `chunk_size <= 0` 防线、破坏 `rotate_right` 方向、破坏 `dedup_in_place` 保留首元素顺序、撤销 `copy_from_slice` 不等长防线、漏比 `mismatch` 末尾）验证 100% 被击杀；
4. 若发现冻结蓝图本身存在规范级缺陷，挂起 `SPEC_RULING` 交人工处理，严禁私改 `.jni`。

---

## 不做什么

- **严禁修改** `library/std/slice/ops.jni`、`library/std/Tapestry.toml`、`library/std/CHECKLIST.md`、`library/std/mod.jni` 及其他任何标准库或编译器文件。

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-12-11
- **目标模块：** `library/std/slice/ops`（`library/std/slice/ops.jn`）
- **实测指标：** primary-claude-sonnet-high(primary): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0

---

## 人工决策记录（Q1：编码器上报 CONTEXT_GAP，请裁定）

- **选择：** B（B：保持冻结蓝图不变，退回 IMPLEMENTING 重试）；动作：resume（→ IMPLEMENTING）
- **说明：** 已修复 revdeps.ts C4 跳过未实现冻结蓝图下游运行，请重新盲写 ops.jn
- **拍板人与时间：** human，2026-12-11 15:40:06 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261211-s0-slice/decisions/T-20261211-s0-slice-ops_Q1.md`

---

## 完成情况汇总

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-12-11
- **目标模块：** `library/std/slice/ops`（`library/std/slice/ops.jn`）
- **实测指标：** primary-claude-sonnet-high(primary): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0；primary-claude-sonnet-high-pfretry1(primary): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0

---

## 验收结论

- **结论：** 退回返工（`MINOR_FIX`，退回 `IMPLEMENTING`）
- **验收方与时间：** `claude-acceptance`，2026-12-11；验收对象 `d9515abb`；报告 [`2026-12-11_s0_slice_ops_acceptance.md`](../tests/2026-12-11_s0_slice_ops_acceptance.md)
- **冻结铁锁：** `.jni`、`Tapestry.toml`、`CHECKLIST.md` 及其他库与编译器文件相对 merge-base `6a2115d6` 0 字节改动；蓝图契约无缺陷，无需 `SPEC_RULING`
- **实测：** `std_test accepting --c99 --c99-bits32 on --holdout` PASS：blueprint 4/4、留出 6/6，C99 64 位与 32 位（ASan+UBSan）均 ho 6/6、live=0，allocs=0，R-Std-7 0 命中；撤回变异非等价 7/7 击杀（M8 等价）
- **退回原因：** `chunks_mut` 用测试区内建 `assert(chunk_size > 0)` 充当 `R-Std-1` 防线。`R05 §2.1` 规定 `.jn` 中没有 `assert`，它只靠 `D269` 兼容期放行；擦除 `requires` 后 `jrt` 报测试断言失败、C99 报 `CONTRACT_VIOLATION`，都不是蓝图要求的内建切片故障
- **返工条目：** ① `chunks_mut` 改为 `chunk_size <= 0` 时经内建切片操作无条件故障（如 `val _: mut []T = s.slice_mut(0, -1)`，触发 `BAD_LENGTH`），`.jn` 不得出现 `assert`；② 其余 17 个函数保持不变
- **新登记台账：** `AF5`（摩擦）、`D458`（`std` `pkg` 子模块可被外部直接导入，编译器既有缺口）；`D269` 追加状态轨迹

---

## 人工决策记录（Q2：编码器上报 CONTEXT_GAP，请裁定）

- **选择：** B（B：保持冻结蓝图不变，退回 IMPLEMENTING 重试）；动作：resume（→ IMPLEMENTING）
- **说明：** 已修复 compiler_loop 返工轮附带当前 .jn 源码，请仅按验收意见替换 chunks_mut 的 assert 为不可擦除切片越界故障
- **拍板人与时间：** human，2026-12-11 16:34:39 +09:00
- **决策单：** `docs/orchestrator/batches/B-20261211-s0-slice/decisions/T-20261211-s0-slice-ops_Q2.md`

---

## 完成情况汇总（返工）

- **状态：** 🔎 自检通过，待独立验收
- **Agent 和时间：** claude-code，2026-12-11
- **目标模块：** `library/std/slice/ops`（`library/std/slice/ops.jn`）
- **实测指标：** primary-claude-sonnet-high(primary): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0；primary-claude-sonnet-high-pfretry1(primary): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0；primary-claude-sonnet-high-rework1(primary): Static@1=✅, Func@1=✅, Heal=0c/0b, SHR=0

---

## 复核结论

- **结论：** 已验收
- **复核方与时间：** `claude-acceptance`，2026-12-11；复核对象 `90ed4a0e`（实现 `179a2c19`，`-rework1`）；报告 [`2026-12-11_s0_slice_ops_acceptance_rework.md`](../tests/2026-12-11_s0_slice_ops_acceptance_rework.md)
- **冻结铁锁：** 相对 merge-base `7a218c86`，`library/` 只多出 `ops.jn`，`compiler/`、`docs/design/` 与库内 `.jni` 都是 0 字节改动
- **返工核对：** `chunks_mut` 的 `assert` 已改为内建切片负长度故障（根本修复），`.jn` 全文 0 处 `assert`，其余 17 个函数与上一轮逐字一致
- **实测：** `std_test accepting --c99 --c99-bits32 on --holdout` PASS：blueprint 4/4、留出 6/6，C99 64/32 位（ASan+UBSan）均 ho 6/6、live=0，allocs=0；契约擦除态故障探针 20/20 为内建故障（F07/F08 在 `jrt`、C99、C99 `--release` 上都是 `BAD_LENGTH`）；针对新防线的 2 刀变异全部击杀
- **遗留：** `AF5`（Skill 补写法）、`D269`、`D458` 仍开放；Windows Clang 真 32 位验真留给批次 S0 收口统一做
