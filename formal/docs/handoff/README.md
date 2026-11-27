# `formal/docs/handoff/` —— 形式化线任务交接总索引

> **隔离约定（2026-11-11 用户裁定）**：`formal` 分支上的所有计划、任务交接与任务日志统一存放在 `formal/docs/{plan,handoff,log}/` 下，避免与主线顶层 `docs/` 产生合并冲突。
> **实施指派（2026-11-11 用户指定；2026-11-12 返工改派）**：首轮 `F1`～`F5` 实施交由 `grok-impl`；2026-11-12 独立评审后的四项返工（`f3-fix2`、`f1-fix2`、`f2-layered`、`f3-layered`）由用户改派 **`antigravity`** 实施（注意：根目录 `AGENTS.md` §1 默认去顶层 `docs/handoff/` 找交接文档，启动 `formal` 分支任务时请显式指向本目录路径 `formal/docs/handoff/<任务 ID>.md`）。
> **总体计划**：[`formal_spec_verification_plan.md`](../plan/formal_spec_verification_plan.md)

| 任务 ID | 接手方 | 对应形式化切片 | 助攻主线切片 | 交接文档 | 当前状态 |
| :--- | :---: | :---: | :---: | :--- | :---: |
| `T-20261111-formal-f1-f2` | `grok-impl` | `F1` + `F2` | `S2.2-0` + `S2.2`（`handle` / `borrow` / `rcheck`） | [`T-20261111-formal-f1-f2.md`](./T-20261111-formal-f1-f2.md) | ❌ 验收不通过（已由下条返工收口） |
| `T-20261112-formal-f1-f2-fix` | `grok-impl` | `F1` + `F2` 返工 | `S2.2-0` + `S2.2`（修复多槽 `HandleTable`、`Deferred` 禁新借、读写互斥、擦除 `DropEff`） | [`T-20261112-formal-f1-f2-fix.md`](./T-20261112-formal-f1-f2-fix.md) | ✅ 已验收（`antigravity`）；⚠️ 独立评审有 Major，由 `f1-fix2`、`f2-layered` 处理 |
| `T-20261111-formal-f3` | `grok-impl` | `F3` | `S2.3`（`arena` / `KR` / 品牌检查消除） | [`T-20261111-formal-f3.md`](./T-20261111-formal-f3.md) | 🗑️ 已废弃归档（P-35 废除 Arena 品牌；历史验收未通过） |
| `T-20261112-formal-f3-fix` | `grok-impl` | `F3` 返工 | `S2.3`（生成式品牌不变式、真实别名写故障语义、两槽 `ArenaTable`、`P-07` 载荷门禁） | [`T-20261112-formal-f3-fix.md`](./T-20261112-formal-f3-fix.md) | 🗑️ 已废弃归档（P-35 废除 Arena 品牌） |
| `T-20261112-formal-f3-fix2` | `antigravity` | `F3` 二次返工 | `S2.3`（写入与复制读校验当前指针代际、类型混淆故障的可达出口） | [`T-20261112-formal-f3-fix2.md`](./T-20261112-formal-f3-fix2.md) | 🗑️ 已废弃归档（P-35 废除 Arena 品牌；原 `ArenaBrand.lean` 已于 2026-11-27 移除） |
| `T-20261112-formal-f1-fix2` | `antigravity` | `F1` 补强 | `S2.2-0`（组合矩阵完备性、擦除点与出口 `DropEff`、`T ! E`、`predicates.ts` 对账表） | [`T-20261112-formal-f1-fix2.md`](./T-20261112-formal-f1-fix2.md) | ✅ 已验收（[报告](../tests/2026-11-12_f1_fix2_acceptance.md)；遗留 `N1`、`N2` 诊断码两格） |
| `T-20261112-formal-f1-fix3` | `antigravity` | `F1` 诊断码修正 | `S2.2-0`（`arena(mut)` 套视图报 `E0323`、`dyn P?` 作内层报 `E0302`） | [`T-20261112-formal-f1-fix3.md`](./T-20261112-formal-f1-fix3.md) | 🔎 自检通过，待独立验收 |
| `T-20261112-formal-f2-layered` | `antigravity` | `F2` 分层重做 | `S2.2`（程序语法、路径锁检查器、运行期句柄表三层分离；C15 双相似、轨迹级 ABA） | [`T-20261112-formal-f2-layered.md`](./T-20261112-formal-f2-layered.md) | 📋 待执行（先交设计卡） |
| `T-20261112-formal-f3-layered` | `antigravity` | `F3` 分层重做 | `S2.3`（带控制流的程序语法、品牌消除织入器、裸访问运行期） | [`T-20261112-formal-f3-layered.md`](./T-20261112-formal-f3-layered.md) | 🗑️ 已废弃（2026-11-27：P-35 废除 Arena 品牌参数，`ArenaBrand.lean` 与 `STy.arenaBrand` 已整体移除） |
| `T-20261111-formal-f4-f5` | `grok-impl` | `F4` + `F5` | `S2.4`～`S2.7`（`gc` 计数 / `KA`·`KB` / 根枚举 / 环回收 / `K7`） | [`T-20261111-formal-f4-f5.md`](./T-20261111-formal-f4-f5.md) | ⏸ 暂缓（待按新方案改用 TLA+ 状态机排雷 + 轻量 Lean 充要定理重派） |

> **独立评审（2026-11-12，`claude-acceptance`）**：[`2026-11-12_f0_f3_independent_review.md`](../tests/2026-11-12_f0_f3_independent_review.md)——`F3` 2 项 Blocker、`F1`～`F3` 5 项 Major；Major-1（静态检查与运行期揉在同一状态机）经用户 2026-11-12 裁定选乙：按 `F0` 的结构重做，约束见 [`layered_restructure_requirements.md`](../plan/layered_restructure_requirements.md)。

## 执行环境与提交备忘（首轮 `grok-impl` / 2026-11-12 返工 `antigravity`）

1. **Lean 4 工具链路径**：[`lean-toolchain`](../../lean-toolchain) 锁定为 `leanprover/lean4:v4.35.0`。Windows PowerShell 下运行 `lake` 前加 `$env:PATH = "$env:USERPROFILE\.elan\bin;$env:PATH"`（Linux 下加 `export PATH="$HOME/.elan/bin:$PATH"`）。
2. **`#print axioms` 审计**：PowerShell 管道默认带 UTF-16 BOM 会导致 `lean --stdin` 报首字符错误；请使用无 BOM UTF-8 临时文件执行 `lake env lean <tmp.lean>`（核验无 `sorryAx` 与自定义公理）。
3. **提交与状态纪律**：
   - Agent 标识使用已登记标识（当前四项返工为 **`antigravity`**，首轮归档为 `grok-impl`，勿自造后缀）；
   - 实现提交用 `[<Agent>] feat(formal): ...`，任务日志与交接汇总用 `[<Agent>] docs(tasks): ...`，结尾均附 `Agent: <Agent>` 与 `Task: <任务 ID>`，不推送；
   - 按 `AGENTS.md` 铁律 6，实施方状态只写 `🔎 自检通过，待独立验收`。
