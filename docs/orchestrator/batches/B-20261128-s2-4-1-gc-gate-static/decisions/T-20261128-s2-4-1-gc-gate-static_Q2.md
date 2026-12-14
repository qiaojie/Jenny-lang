# T-20261128-s2-4-1-gc-gate-static · 决策单 Q2：预测外影响 · 已完成 S2.4-1 全部代码、真值源同步（G-43/G-44/E0353）、verify/gc/ 独立模块、§2.7 

- **卡点类型：** UNEXPECTED_IMPACT（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261128-s2-4-1-gc-gate-static
- 任务：T-20261128-s2-4-1-gc-gate-static · 已完成 S2.4-1 全部代码、真值源同步（G-43/G-44/E0353）、verify/gc/ 独立模块、§2.7 
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261128-s2-4-1-gc-gate-static @ f7290693

## 2. 完整背景与具体现象

S2.4-1（T-20261128-s2-4-1-gc-gate-static）全部代码实现、真值源同步、语料矩阵、9/9 撤回变异、批次 fuzz（seed=420293000，缺陷 0/0）与全量回归 regress.ts（42/42，--catalog 309/309）均已通过，preflight.ts 第 1～5、7、8 项均 PASS；但第 6 项 impact_scan 预测比对返回退出码 2（UNEXPECTED_IMPACT）：有 2 个既有的 S2.4-0 仅解析探针文件在第 0 步 impact-predict 中被列在 expected_new_accept，实测并未归零，而是由基准的 12/10 错降为 1 错 E0211_IMPLICIT_MOVE_FORBIDDEN@12:26（即实际落入 other_change；全仓新增拒绝仍为 0）。按协作规范不擅自修改第 0 步已审定的 impact-predict 或历史探针，停单请人类裁定。

## 3. 实测证据与影响面

1. preflight.ts 第 6 项实测输出（对比 origin/develop merge-base 625ec48d → HEAD 09c97dc6）：
   - [其他诊断变化] docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_0_gc_spec_step0/01_gc_weak_dom_node.jn  基准 12 错 [E0109...] → 当前 1 错 [E0211_IMPLICIT_MOVE_FORBIDDEN@12:26]
   - [其他诊断变化] docs/design/archive/v0.2-acceptance-probes/2026-11-27_s2_4_0_gc_spec_step0/03_a16_dom_node.jn  基准 10 错 [E0109...] → 当前 1 错 [E0211_IMPLICIT_MOVE_FORBIDDEN@12:26]
   （默认模式全仓可比 6095 项：相同 6059、新增拒绝 0、新增接受 11、其他诊断变化 25；合计 36 项正好对应原预测 13 expected_new_accept + 23 expected_other_change，仅这 2 项桶位错位。）

2. 两份文件第 10～12 行完全相同（均为 S2.4-0 阶段仅测 `jenny parse` 的历史探针）：
   ```jenny
   pub fn attach(parent: gc DomNode, child: gc DomNode) {
       child.parent = parent.weak()
       parent.children.push(child)
   }
   ```
   - `Vec<T>.push` 签名为 `pub fn push(mut self, own value: T)`；
   - `child` 为只读借用形参，类型 `gc DomNode` 属 `SharedValue ⊆ NeedsDrop`；
   - 依据 `core/02 §2.1`（台账 D114）：`own` 作用于具名位置上的所有 `NeedsDrop` 值（含 `UniqueMove` 与 `SharedValue`），漏写报 `E0211_IMPLICIT_MOVE_FORBIDDEN`；
   - 规范正文 `docs/design/specs/next/03_gc_and_managed_heap.md §5.4` L422 与 `docs/design/specs/tests/35_k0_axiom_examples.md` `A16-P1` L1097 均显式写作 `root.children.push(own child)`。
   - 因此编译器在两份历史探针第 12 行报 `E0211` 完全符合现行规范，仅为第 0 步分类误判。

## 4. 备选方案详细对比

- **（推荐）确认两处 E0211 符合规范，授权将这两份 S2.4-0 探针在任务日志 impact-predict 中由 expected_new_accept 移至 expected_other_change，不改历史探针与编译器行为，续跑 preflight 进入验收**（选项 A）：优点：严格遵守 core/02 §2.1 与 next/03 §5.4，不改动范围外历史探针文件，仅修正第 0 步预测分桶（13/23 → 11/25）并恢复交接单状态为自检通过后即可 preflight 退出码 0 进入独立验收。缺点：需多一笔纯文档小提交。
- **授权同步修改两份历史探针第 12 行为 parent.children.push(child.clone())，使其按 contentDiffers 排除对比**（选项 B）：优点：历史探针本身也能通过 check。缺点：触碰 S2.4-0 已归档历史探针目录，超出本单原定文件边界。
- **暂挂本单，重新审视 SharedValue（gc T / String）传入 own 形参是否应免写 own 隐式 retain**（选项 C）：优点：若有意放宽 SharedValue 的 own 规则可一并论证。缺点：与现行 core/02 §2.1、D114 裁定及 next/03 §5.4 显式 own 写法冲突，且会阻塞 S2.4 后续切片。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/decisions/T-20261128-s2-4-1-gc-gate-static_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261128-s2-4-1-gc-gate-static/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261128-s2-4-1-gc-gate-static --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：确认两处 E0211 符合规范
- 拍板人：human，2026-11-28 17:08:40 +09:00
