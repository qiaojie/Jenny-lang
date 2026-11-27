# T-20261111-formal-proto：核心内存模型（`core/00`～`03`）Lean 4 形式化验证原型落盘 `formal/`

- **Agent：** `antigravity`
- **状态：** ✅ 已完成（独立原型落盘 `formal` 分支）
- **来源：** 用户直接指派（构建 `core/00`～`03` Lean 4 机器检查健全性证明原型，落盘仓库 [`formal/`](../../../formal/README.md) 并开 `formal` 分支）
- **分支和起点：** `formal`（自 `S2.1c` @ `f3ec7cc2` 切出）

## 做了什么

1. 按 [`git_commit.md`](../../rules/git_commit.md) §2 先行登记 `feat(formal)` 提交作用域。
2. 在 [`formal/`](../../../formal/README.md) 下落盘基于 `leanprover/lean4:v4.35.0` 的形式化验证工程（共 12 个文件，5,293 行，[`formal/.gitignore`](../../../formal/.gitignore) 排除 `/.lake/`）：
   - [`Types.lean`](../../../formal/JennyCore/Types.lean)：`A12` 类型特征正交引理、参数三态落点 `paramLanding`、视图禁上堆定理 `box_wf_seals_view`。
   - [`Runtime.lean`](../../../formal/JennyCore/Runtime.lean)：五类物理故障检测语义 `MemoryFault`、覆写三步与容器重分配语义 `evalExpr` / `execStmt`。
   - [`Static.lean`](../../../formal/JennyCore/Static.lean)：真实诊断码子集 `DiagCode`、`σ` 五态与 `OriginToken` 演算、核验证器 `verifyCoreFn` 与前端织入器 `compileFn`。
   - [`Soundness.lean`](../../../formal/JennyCore/Soundness.lean)：统一全局不变式 `StoreInv`（$\Omega_1 \land \Omega_2 \land \Omega_3$）及零 `sorry`、零自定义 `axiom` 端到端安全定理 `verifyExpr_sound`、`verifyStmt_sound`、`verifyCoreFn_sound`、`compileFn_sound`、`closed_compileFn_sound`；证明过程捕获并闭合了 Core IR 形参表 `VarId` 互异前置条件 `(fn.params.map (·.var)).Nodup`。
   - [`Examples.lean`](../../../formal/JennyCore/Examples.lean) 与 [`Main.lean`](../../../formal/Main.lean)：8 项正例 + 9 项反例（含绕过检查器的裸 Core 故障对照）。

## 提交

- `3d79b44f`：`[antigravity] docs(rules): git_commit 登记 feat(formal) 提交作用域`
- `5a382038`：`[antigravity] feat(formal): 核心内存模型（core/00～03）Lean 4 形式化验证原型落盘——零 sorry/零自定义公理健全性证明链（StoreInv/verifyExpr_sound/verifyStmt_sound/compileFn_sound），lake build 全过，正反双向 17/17 通过`
- 本任务日志单独提交 `docs(tasks)`（查询：`git log --grep='^Task: T-20261111-formal-proto'`）

## 验证

- `cd formal && lake build`：17/17 构建目标通过，0 错误、0 警告、0 `sorry`。
- `cd formal && lake exe jenny_proto`：17/17 正反双向检查全部 `[PASS]`（退出码 `0`，正例全部零泄漏、零故障，反例精确命中 `E0106` / `E0201` / `E0202` / `E0203` / `E0207` / `E0211`）。
- `#print axioms` 核查：核心定理仅依赖 `[propext, Classical.choice, Quot.sound]`，0 `sorryAx`、0 自定义 `axiom`。
- `node compiler/tools/docs_links.ts`：新增文档 0 断链（全仓保持既有基线）。

## 没做 / 交接

- 未修改任何现行/候选规范卷、编译器源码或测试语料；未推送远端（按规则等用户要求再推送或合并）。
