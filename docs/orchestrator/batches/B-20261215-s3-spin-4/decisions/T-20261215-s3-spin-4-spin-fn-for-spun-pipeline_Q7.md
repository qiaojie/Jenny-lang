# T-20261215-s3-spin-4-spin-fn-for-spun-pipeline · 决策单 Q7：健全性红线 · 第 4 轮验收仍有健全性缺陷（3 个）

- **卡点类型：** SOUNDNESS_REDLINE（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261215-s3-spin-4
- 任务：T-20261215-s3-spin-4-spin-fn-for-spun-pipeline · 第 4 轮验收仍有健全性缺陷（3 个）
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline @ 8023f2ce

## 2. 完整背景与具体现象

已返工 3 轮（基础自动额度 1 轮，返工总上限 3 轮）；第 4 轮验收仍存在本单健全性缺陷（验收线退回（含健全性缺陷 3 个，自主返工））。复核轮仍有本单健全性缺陷 3 个，按健全性红线必须交用户裁定。

## 3. 实测证据与影响面

先写结构方案并经用户确认：模板定义一次性产出合并后的声明（形参名与函数体取原始 .jn，按位置并入 .jni 的契约、属性、可见性），实例只从它派生；方案列出 FnDecl 每个字段的来源、合并规则、实例是否保留。
S9：.jni 与 .jn 两侧契约合取，与 resolveEffectiveFnContracts 对普通 fn 的口径一致（h50～h52）。
S10：属性按 mergeFnAttrs 合并，unsafe_boundary.ts 按模板实体判定、不靠实例名查表；自由函数、方法、关联函数、函数值 × 单文件、跨模块、成员导入、入口自身配对逐格覆盖（h53～h57）。
S11：实例保留模板可见性供 invariant 判定或单独传递，并核对其他读取 vis 的检查（h63、h64）。
F18：is 绑定只在规范规定的范围内可见，不再泄漏到 else 分支、|| 右侧和后续语句（h58、h59）。
F19：模板体可用定义模块的 import c 别名（h60）。
F20：泛型 impl 的 @spin 方法实例按接收者类型分派效果，不被同名 IO 方法污染（h61）。
F21：已登记但入口未导入的本包模块，函数体含跨包 @spin fn 调用时，块尾析构效果仍计入 E0204（h62）。
补测试：h50～h64 的形态进 spec_corpus 或专项，S9、S11 进 c99_diff；补一条锁住契约改写后传播 declRefs 的用例（撤掉后 p43、p44 变红，但仓库测试仍绿）；D4、D10、D13、D14 对应代码若属冗余则删掉或说明保留理由。
把 meta_spin_pkg.ts 纳入实施方自检，差异逐条说明；日志订正“零补丁、全部根本解决”的表述。

## 4. 备选方案详细对比

- **A（推荐）：按建议处理后续跑**（选项 A）：编排器带着你的说明回到暂停前的阶段继续（保留会话与现场）。
- **B：终止本单**（选项 B）：任务置为终止，保留 worktree 与日志供排查；之后可 abort --cleanup 清理。
- **C：暂停，等你人工处理**（选项 C）：不改变任何内容，任务保持暂停；人工处理完用 retry 续跑。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261215-s3-spin-4/decisions/T-20261215-s3-spin-4-spin-fn-for-spun-pipeline_Q7.md
- plan.md 索引：docs/orchestrator/batches/B-20261215-s3-spin-4/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261215-s3-spin-4-spin-fn-for-spun-pipeline --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：继续
- 拍板人：human，2026-12-16 15:27:45 +09:00
