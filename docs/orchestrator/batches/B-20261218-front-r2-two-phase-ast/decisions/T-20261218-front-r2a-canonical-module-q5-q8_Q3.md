# T-20261218-front-r2a-canonical-module-q5-q8 · 决策单 Q3：健全性红线 · 返工 2 复核不通过，待用户裁定。上轮 G1～G3 的点名格全部修好：原有 165 格探针不符 0（J42 期望已按第 

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261218-front-r2-two-phase-ast
- 任务：T-20261218-front-r2a-canonical-module-q5-q8 · 返工 2 复核不通过，待用户裁定。上轮 G1～G3 的点名格全部修好：原有 165 格探针不符 0（J42 期望已按第 
- 当前阶段：STEP0_IMPL（第 0 步：写设计卡）
- 分支与最新提交：orch/T-20261218-front-r2a-canonical-module-q5-q8 @ 802beebb

## 2. 完整背景与具体现象

R2a 返工 2 按结构方案让下游只看依赖模块的对外视图，G1～G3 因此修好。但后端没有跟着改，仍按类型名和方法名选方法。当依赖模块的 .jn 私有固有方法与下游 trait impl 的方法同名时，检查器按下游实现或默认体定型，运行时却执行私有方法。上轮 G1 也是检查器与后端认定的方法提供者不一致，这是连续第二轮。规范没有写明私有固有方法对其他模块算不算提供者：R03 §1.5 IT-4 只说判定范围是包，R05 §1 说无修饰项为模块内私有，跨包情形两处都没有给出答案，需要您先定口径。

## 3. 实测证据与影响面

S01（同包、own self、空块）：check 零诊断，jrt 报 STALE_REF，C99 报 free(): double free detected；基线与上轮都报 E0511。X04（跨包、空块）后果相同，基线报 E0511。X03（跨包、写出方法体）：check 零诊断、jrt 通过、C99 double free，基线报 E0201。R03、S04、S05、X02（返回类型不同）：check 零诊断、jrt illtyped、C99 得到错误的值。主控 regress 52/52、impact_scan 预测外 0、fuzz 375481004 / 375481005 健全性缺陷 0，都没有覆盖这种写法。报告：docs/tests/2026-12-18_front_r2a_canonical_module_q5_q8_acceptance_rework2.md

## 4. 备选方案详细对比

- **同包算提供者，跨包不算，后端按已解析的 impl 派发（推荐）**（选项 A）：优点：同包沿用 IT-4 字面和基线结论，跨包不受依赖的私有方法影响，D350 的同类派发错误也能一并处理。代价：要改 jrt 与 C99 的派发，改动较大，须先更新第 0 步设计卡，并补一句规范说明跨包口径。
- **同包、跨包同名一律报错**（选项 B）：优点：改动最小，后端不用动。代价：依赖包增加一个私有方法就可能让下游编译失败，私有名字因此外泄；跨包报错还须先补规范条款。
- **私有方法对其他模块一律不算提供者，后端按已解析的 impl 派发**（选项 C）：优点：可见性规则最干净，同包与跨包一致。代价：R01、R02、R05 由 E0317 变为合法，改变现行行为，须先补 IT-4 说明并改相关语料；后端改动与 A 相当。
- **暂停本单**（选项 D）：优点：可以先单独讨论提供者规则。代价：R2b、R2c 继续等待，D513、D515、D524 也不能关闭。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/decisions/T-20261218-front-r2a-canonical-module-q5-q8_Q3.md
- plan.md 索引：docs/orchestrator/batches/B-20261218-front-r2-two-phase-ast/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261218-front-r2a-canonical-module-q5-q8 --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-18 21:45:23 +09:00
