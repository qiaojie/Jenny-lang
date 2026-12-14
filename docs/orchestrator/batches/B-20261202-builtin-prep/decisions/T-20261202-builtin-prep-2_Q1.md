# T-20261202-builtin-prep-2 · 决策单 Q1：预测外影响 · 完成 T-20261202-builtin-prep-2 全部实现、规范与生成物同步（56 类 / 3 错误 / 50 

- **卡点类型：** UNEXPECTED_IMPACT（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261202-builtin-prep
- 任务：T-20261202-builtin-prep-2 · 完成 T-20261202-builtin-prep-2 全部实现、规范与生成物同步（56 类 / 3 错误 / 50 
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261202-builtin-prep-2 @ beb896dc

## 2. 完整背景与具体现象

Builtin-Prep-2 的全部实现、规范同步、45/45 导出副本回归、批次新种子 598707003（3000 轮，0/0 缺陷）、4 刀撤回变异与 preflight 第 1～5、7～9 项均已全部通过并提交（89edd3e4）。但在 preflight 第 6 项全仓 impact_scan 预测比对时，相对第 0 步全空 impact-predict 检出 3 处纯“其他诊断变化”（新增拒绝 0、新增接受 0），均来自本单新增 str.trim 与 str.byte_at 后既有旧文件上 E0339 消退，因第 0 步检索未覆盖 docs/tests/ 与 library/archive/v2.0_std/ 而漏列。按编排规则不在未获确认前擅改第 0 步预测清单，现提请确认。

## 3. 实测证据与影响面

node tools/preflight.ts --task T-20261202-builtin-prep-2 --base develop（merge-base b81bb302 -> HEAD 89edd3e4）第 6 项退出码 2（其余 1/2/3/4/5/7/8 全 PASS，9 SKIP）：
- [其他诊断变化] docs/design/archive/v0.2-acceptance-probes/2026-11-10_s2_1b_stage_recheck_probes/extra/unk_u8.jn（错误 1→1）：源码为 return s.as_str().trim()，基准因 str 无 trim 报 E0339@3:10，现因 str.trim 落地且 ret_view="selfIn" 正确改报 E0207_LOCAL_VIEW_RETURN_ESCAPE@3:3；
- [其他诊断变化] library/archive/v2.0_std/str/str_view.jn（错误 175→170）：归档只读旧库调用 str.byte_at 的 8 处 E0339 消退（其中 3 处因旧库与 i64 比较露出 E0345）；
- [其他诊断变化] library/archive/v2.0_std/time/clock.jn（错误 97→94）：归档只读旧库调用 str.byte_at 的 3 处 E0339 消退。
全仓新增拒绝 0、新增接受 0；benchmarks/stage4_native/B23_arena_json_tokenizer/arena_json_tokenizer.jn 0 差异。

## 4. 备选方案详细对比

- **A（推荐）：接受这 3 处预期内的 otherChange，允许实施方将 3 个路径补入 impact-predict 清单后继续进 PREFLIGHT**（选项 A）：仅在任务日志 impact-predict 的 expected_other_change 补列这 3 个路径并复跑 preflight（预计直接退出码 0 进验收），不丢弃已完成且 45/45 全绿的实现提交 6f936d36/89edd3e4。
- **B：不接受预测外变化，退回实施方收窄或撤回改动**（选项 B）：保持第 0 步空预测清单不变，但因这 3 处变化直接源于新增 str.trim 与 str.byte_at，撤回将无法完成本单目标。
- **C：暂挂本单等待人工检查**（选项 C）：保留当前干净工作区与提交 89edd3e4 不变，待人工复核后再决定续跑。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261202-builtin-prep/decisions/T-20261202-builtin-prep-2_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261202-builtin-prep/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261202-builtin-prep-2 --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-03 13:41:15 +09:00
