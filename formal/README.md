# `formal/` —— Jenny 核心内存模型 Lean 4 形式化验证原型

本目录是 Jenny 语言核心内存安全公理（[`core/00`](../docs/design/specs/core/00_memory_model.md) ～ [`core/03`](../docs/design/specs/core/03_views_and_origin.md)）的 **Lean 4（`v4.35.0`）机器检查健全性证明与可执行测试原型**，遵循**零 `sorry`、零自定义 `axiom`** 铁律。

## 1. 模块布局

| 文件 | 对应规范 | 内容摘要 |
| :--- | :--- | :--- |
| [`JennyCore/Types.lean`](./JennyCore/Types.lean) | [`core/01`](../docs/design/specs/core/01_types.md) §2、`A12` | 核心类型族 `Ty`、四谓词（`IsView` / `NeedsDrop` / `UniqueMove` / `SharedValue`）正交引理、参数三态落点 `paramLanding`、视图禁上堆封堵定理 `box_wf_seals_view` |
| [`JennyCore/Runtime.lean`](./JennyCore/Runtime.lean) | [`core/00`](../docs/design/specs/core/00_memory_model.md) §10.2 | 堆块状态 `BlockState`、五类物理内存故障 `MemoryFault`（`useAfterMove` / `useAfterFree` / `doubleFree` / `danglingViewRead` / `typeConfusion`）、核语言 `evalExpr` 与 `execStmt` |
| [`JennyCore/Static.lean`](./JennyCore/Static.lean) | [`core/02`](../docs/design/specs/core/02_ownership_and_borrowing.md)、[`core/03`](../docs/design/specs/core/03_views_and_origin.md) | 诊断码 `DiagCode`、`σ` 五态自动机、`OriginToken` 演算、核验证器 `verifyCoreFn`、前端自动织入器 `compileFn`（`ReservedMut`、覆写三步、`φ-Join` 补齐 `dropSlot`、LIFO 两阶段出口） |
| [`JennyCore/Soundness.lean`](./JennyCore/Soundness.lean) | $\Omega_1 \land \Omega_2 \land \Omega_3$ | 全局存储不变式 `StoreInv`、9 步微转移守恒引理、`verifyExpr_sound`、`verifyStmt_sound`、`verifyCoreFn_sound`、`compileFn_sound` 与无参推论 `closed_compileFn_sound` |
| [`JennyCore/Examples.lean`](./JennyCore/Examples.lean) | 正反例语料对照 | 8 组正例（`VerifiedFn` + 安全定理实例化 + 堆快照零泄漏验证）与 9 组反例（静态诊断拦截 + 绕过检查器的裸 Core 故障对照） |
| [`Main.lean`](./Main.lean) | CLI 验证入口 | 执行 17 项正反双向检查并校验返回值、诊断码与出口堆状态 |

## 2. 构建与验证命令

前置环境：已通过 `elan` 安装 [`lean-toolchain`](./lean-toolchain) 指定的 `leanprover/lean4:v4.35.0`。

```bash
cd formal

# 1. 全量机器检查编译（验证全部定理 0 sorry）
lake build

# 2. 运行正反双向可执行验证套件（17/17）
lake exe jenny_proto
```

## 3. 公理依赖审计

可通过以下命令核验核心定理不依赖 `sorryAx` 或任何自定义公理（仅依赖 Lean 4 标准基础公理 `propext`、`Classical.choice`、`Quot.sound`）：

```lean
import JennyCore
#print axioms JennyCore.box_wf_seals_view
#print axioms JennyCore.verifyExpr_sound
#print axioms JennyCore.verifyStmt_sound
#print axioms JennyCore.verifyCoreFn_sound
#print axioms JennyCore.compileFn_sound
#print axioms JennyCore.closed_compileFn_sound
```

## 4. 伴随计划与任务交接（物理隔离约定）

为避免与主线分支顶层 `docs/` 发生合并冲突，`formal` 分支上的形式化规划、交接文档与任务日志统一存放在 [`formal/docs/`](./docs/handoff/README.md) 下：

- **总体计划（`F1` ～ `F5`，服务阶段 2 `handle` / `borrow` / `arena` / `gc`）**：[`docs/plan/formal_spec_verification_plan.md`](./docs/plan/formal_spec_verification_plan.md)
- **任务交接索引**：[`docs/handoff/README.md`](./docs/handoff/README.md)
  - [`T-20261111-formal-f1-f2.md`](./docs/handoff/T-20261111-formal-f1-f2.md)（`F1` + `F2`：助攻 `S2.2-0` 与 `S2.2` Handle / `borrow` / `rcheck`）
  - [`T-20261111-formal-f3.md`](./docs/handoff/T-20261111-formal-f3.md)（`F3`：助攻 `S2.3` Arena / `KR` / 品牌检查消除）
  - [`T-20261111-formal-f4-f5.md`](./docs/handoff/T-20261111-formal-f4-f5.md)（`F4` + `F5`：助攻 `S2.4`～`S2.7` GC 引用计数 / `KA`·`KB` / 根枚举 / 环回收 / `K7`）
