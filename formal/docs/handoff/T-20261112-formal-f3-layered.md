# T-20261112-formal-f3-layered：`F3` 按分层结构重做（带控制流的程序语法、品牌消除织入器、运行期 arena 表）

- **来自 / 交给：** claude-acceptance → antigravity（实施方由用户调度，可改派）
- **分支和起点：** `formal`；**前置：[`T-20261112-formal-f3-fix2`](./T-20261112-formal-f3-fix2.md) 已验收**（运行期的写入代际校验和类型混淆出口先修好，本任务在它之上分层）
- **必读：**
  1. [`formal/docs/plan/layered_restructure_requirements.md`](../plan/layered_restructure_requirements.md)（全文）
  2. [`formal/docs/tests/2026-11-12_f0_f3_independent_review.md`](../tests/2026-11-12_f0_f3_independent_review.md) §3 的 Major-1 与 m4、m8
  3. [`docs/design/specs/next/04_arena.md`](../../../docs/design/archive/v0.2-working-specs/specs/next/04_arena.md) §0.1 第 21～25 条（`F-01`～`F-05`）、§2、§4.1～§4.5
  4. `F0` 的 [`Static.lean`](../../JennyCore/Static.lean)（`compileFn` 的织入方式和 `φ-Join`）与 `compileFn_sound` 的陈述
- **结构设计卡：** 本任务第一步产出；确认前不写证明

## 要做什么

0. **设计卡。** 按分层要求 §4 写 `formal/docs/plan/T-20261112-formal-f3-layered_design.md`，提交后停下，等评审和用户确认。
1. **语法层。** 表面语言与织入后的 Core 语言分开：
   - 表面：声明 `BumpArena`（带品牌或不带）、`new arena(a)` 分配、指针复制、解引用（表面只有一种）、`get()` 绑定区间（`KR`）、`drop a`、重绑定、宿主字段覆写、把不带品牌的 `BumpArena` 以 `mut` 传给不透明被调方、`narrow_to`、经 `gc` 路径读出品牌字段、`if` / `else`、循环；
   - Core：解引用分成 `derefChecked` 与 `derefUnchecked` 两个节点，由织入器决定。
2. **静态层。** 品牌与 kill 点的流分析加织入器，只看语法：
   - 溯源单位是（绑定，实例版本）（`F-04`）；
   - kill 点：`drop`、重绑定、字段覆写、不带品牌的 `BumpArena` 以 `mut` 传参（`M-F2-02`）；
   - `if` / `else` 汇合：两个分支出口的抽象状态由分析算出来再合并，不是外部传入的参数；
   - 循环：回边处到不动点，或在循环头保守清空，二选一，设计卡写明；
   - 经 `gc` 路径读出的品牌字段展宽（§4.5）；
   - 只有分析证明域存活时才织入 `derefUnchecked`，否则织入 `derefChecked`；
   - 品牌宿主的写一次、禁部分解构等拒绝规则（`E0332`～`E0334`）、跨品牌赋值 `E0321`。
3. **运行期层。** arena 表（沿用 `fix2` 之后的表项转移）、胖指针、`KR` 计数与延迟释放：
   - `derefUnchecked` 是裸访问：不查代际、不读任何宿主存活标记，目标不在就返回故障；
   - 运行期状态里不放 `host.alive`、`proven`、指针上的品牌这类静态事实（需要时作为幽灵状态，执行路径不依赖它分支）；
   - 代际饱和如果用“快进”操作建模，只能改写代际等于当前域代际的指针；代际不符的陈旧指针保持原样（[`f3-fix2` 验收报告](../tests/2026-11-12_f3_fix2_acceptance.md) 的 `N1`）；
   - 不透明被调方用不确定性建模：`mut` 传入的 `BumpArena` 在调用期间可能被销毁并重建。
4. **主定理。**
   - **品牌消除健全性**：对任意表面程序，织入成功后的 Core 程序在任意执行（含被调方的任意行为、任意循环次数）中，`derefUnchecked` 不产生故障。
   - **消除不改变语义**：把织入结果里的 `derefUnchecked` 全换回 `derefChecked`，两个程序的可观察结果相同。
   - **`KR` 延迟释放**：程序层面重述——任意执行里，`get()` 绑定区间内读到的对象所在的域没有被物理释放；最后一个读者退出后立即释放；释放至多一次。
   - **别名写安全**：通过检查的程序（含多个 `arena(mut)` 副本交错写）不产生 `typeConfusion`、`danglingView` 和 `fix2` 新增的陈旧访问故障。
   - **写入只落在自己的域（轨迹级）**：任意执行里，一次成功的写入改动的域，就是该指针创建时所属的那个域实例；域实例用幽灵编号标识，不用代际（承接 `N1`）。
5. **配对与变异。** 按分层要求 §3 第 2 条，对每个 kill 点、汇合、回边、`gc` 路径展宽，以及每个拒绝诊断码：
   - 一个“去掉这条规则后被错误免检”的程序，执行时 `derefUnchecked` 产生故障（裸故障定理）；
   - 在导出副本上从分析里删掉这条规则，`lake build` 失败，记下失败的定理名。
6. **探针与文档。** 新探针接入 `Main.lean`；`formal/README.md` 按新定理的实际陈述改写，旧 `ArenaBrand` 定理如保留，说明改成“状态机不变式”。

## 不做什么

- 不做跨函数的品牌参数实例化（`F-03` 的调用处实例化）；被调方一律不透明。设计卡里写明留口。
- 不做 `arena str` 子串和 `arena []T` 的元素级建模，除非别名写安全需要。
- 不改 `Predicates.lean`、`HandleBorrow.lean`、`F0` 四个文件的已有定义。
- 不改 `compiler/`、顶层 `docs/`、仓库 `MEMORY.md`。
- 不引入 `sorry`、`admit`、自定义 `axiom`、`unsafe`、`native_decide`。
- `next/04` §4.2 与 `P-07` §3.3.1 关于 `mut self` 的冲突只登记，不在模型里择一（沿用 `fix` 任务日志的口径）。

## 完成标准

1. 设计卡经确认（第 0 步）。
2. `cd formal && lake build` 退出码 0，无 warning；`lake exe jenny_proto` 退出码 0。
3. 第 4 步五条主定理的陈述与确认过的设计卡一致，`#print axioms` 只有三条标准公理。
4. 任务日志里有：静态规则清单、每条规则的配对裸故障与撤回变异结果。
5. `git diff --name-only` 只出现 `formal/` 下的路径。

## 完成后

1. 建任务日志 `formal/docs/log/tasks/T-20261112-formal-f3-layered.md`，在本文档末尾写“完成情况汇总”（第 0 步停下时状态写 `⏸ 暂停`），更新 [`README.md`](./README.md) 状态列。
2. 设计卡用 `[grok-impl] docs(plan): ...` 提交；实现用 `feat(formal)`；日志与汇总用 `docs(tasks)`。结尾带 `Agent:`、`Task: T-20261112-formal-f3-layered`，不推送。
3. 告诉用户结果，交给 `claude-acceptance`。
