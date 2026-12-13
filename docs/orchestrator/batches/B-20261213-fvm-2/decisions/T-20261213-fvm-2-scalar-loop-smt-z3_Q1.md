# T-20261213-fvm-2-scalar-loop-smt-z3 · 决策单 Q1：范围变更 · 完成 FVM-2 第 0 步触点扫描、Z3 5.4.1 / for 区间 / prepareCheckedCorePro

- **卡点类型：** SCOPE_CHANGE（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261213-fvm-2
- 任务：T-20261213-fvm-2-scalar-loop-smt-z3 · 完成 FVM-2 第 0 步触点扫描、Z3 5.4.1 / for 区间 / prepareCheckedCorePro
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261213-fvm-2-scalar-loop-smt-z3 @ 7b9677ec

## 2. 完整背景与具体现象

FVM-2（T-20261213-fvm-2-scalar-loop-smt-z3）第 0 步触点扫描发现，现行回归门禁 E8 运行的 compiler/tests/parser/run_tests.ts（第 546–564 行）仍硬编码断言 FVM-1 占位入口行为：执行 jenny verify --json demo.jn 并强断言退出码为 2 且 JSON 输出 status="unimplemented"、phase="FVM-1"、plannedPhase="FVM-2"、target="demo.jn"。本单需将 compiler/src/fv/index.ts#runVerifyCli 替换为真实形式化验证 CLI（输出 VerificationReport Schema，目标不存在或静态错误返回退出码 1），同时交接单 §4 #1 要求 regress.ts --full 全绿，但交接单 §0（第 13 行）与 §2.2（第 74 行）为保证与并发批次 B-20261213-s3-spin-3 物理 0 文件重叠，严禁修改 compiler/src/fv/** 与 compiler/tests/fv/** 之外的任何文件。若不更新该 19 行占位测试，E8 必红；若更新则超出本单授权文件边界。

## 3. 实测证据与影响面

1) compiler/tools/regress.ts:176 将 E8 绑定到 compiler/tests/parser/run_tests.ts（本轮基线实测 E8 35/35 通过，耗时 3.5s）；2) compiler/tests/parser/run_tests.ts:546-564 调用 node src/jenny.ts verify --json demo.jn（demo.jn 不存在），断言 status===2、report.status==="unimplemented"、report.phase==="FVM-1"、report.plannedPhase==="FVM-2"、report.target==="demo.jn"；3) 交接单 docs/handoff/T-20261213-fvm-2-scalar-loop-smt-z3.md §0/§2.2 禁止修改 compiler/src/fv/** 与 compiler/tests/fv/** 之外文件，§4 #1 要求 regress.ts --full 全绿；4) 核查并发批次 B-20261213-s3-spin-3（T-20261213-s3-spin-3-const-fn-eval-g65）交接单 §2.1 #1 涉及解除 const fn / const {} 的 E0109 门禁并要求 E1/E5/E8 全绿，仅存在极小尾部合并冲突可能。

## 4. 备选方案详细对比

- **(Recommended) 批准本单额外更新 compiler/tests/parser/run_tests.ts:546-564 后进入实施**（选项 A）：优点：根本解决 E8 占位测试过时问题，不引入临时补丁，FVM-2 可直接推进并全绿通过 regress；仅改动文件末尾 19 行（将 FVM-1 占位断言更新为 FVM-2 真实 CLI 懒加载冒烟断言），其余严格限定在 compiler/src/fv/** 与 compiler/tests/fv/**。缺点：若并发批次 B-20261213-s3-spin-3 也在该文件末尾追加测试，合入 develop 时需做一次微小的文本合并解决。
- **保持 0 触碰范围外文件，暂挂本单等待前置解除 E8 占位绑定**（选项 B）：优点：严格维持与并发批次 B-20261213-s3-spin-3 物理 0 文件重叠。缺点：阻塞 FVM-2 推进，需要等并发批次合入或另开前置小单修改 compiler/tests/parser/run_tests.ts 后再恢复。
- **不改 parser/run_tests.ts，在 fv/index.ts 为缺失目标 demo.jn 保留 FVM-1 占位临时兼容分支（不推荐）**（选项 C）：优点：无需修改范围外文件即可让 E8 通过。缺点：破坏 jenny verify 对不存在文件返回退出码 1 的失败关闭契约，属于按测试形状写的临时补丁，需登记 TEMP 台账并由 FVM-4 退役，违反实现洁净度原则。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261213-fvm-2/decisions/T-20261213-fvm-2-scalar-loop-smt-z3_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261213-fvm-2/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261213-fvm-2-scalar-loop-smt-z3 --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-13 18:29:08 +09:00
