# T-20261201-s2-6-2a-lower-layer · 决策单 Q1：规范裁定 · S2.6-2a 独立验收：契约、迁移、守卫点位差分与无名临时计划都核对通过；但 trait 默认方法体整体没有被 low

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261201-s2-6-2a-lower-layer
- 任务：T-20261201-s2-6-2a-lower-layer · S2.6-2a 独立验收：契约、迁移、守卫点位差分与无名临时计划都核对通过；但 trait 默认方法体整体没有被 low
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261201-s2-6-2a-lower-layer @ 1d1814f0

## 2. 完整背景与具体现象

S2.6-2a 新建的 backend/lower/ 要为“全部 FnDecl”生成 FnShadowPlan（交接单 §2.1 第 3 条、设计卡 FC-7），并产出“全部隐式守卫点位”的审计报告（next/03 §8.6 第 10 条、设计卡 §4.5）。实测发现 trait 里带默认实现的方法体完全没有被降级。现行 gen.ts 的 emitImpl 会对每个没有覆写默认方法的 impl 各发射一份默认方法体（emitMethodAndOp(owner, m, true)，Self 取该 impl 的具体类型）。而设计卡 §3.1 的 fnPlans 和 GcGuardSiteInfo.ownerFn 都以 AST 节点为键，全文没有提到默认方法，表达不了“同一个方法体、每个 impl 一份”的实例化。如果直接拿 trait 的 FnDecl 生成一份计划，self 和 Self 类型的局部在没有 impl 上下文时谓词答案是 deferred，会触发 FC-3 的 LowerUnsupportedError。所以修法必须先定表示法。

## 3. 实测证据与影响面

探针 docs/design/archive/v0.2-acceptance-probes/2026-12-01_s2_6_2a_lower_layer_acceptance_probes/p_trait_default_method.ts：trait Bump 的默认方法 bump_via 里写了 g.x = 5，gen.ts 生成代码在 p.jn:7:5 发射了 rt.gcAssignWrite，lower 的 guardAuditReport 条目数为 0；fnPlans 里只有 S.get 和 main_like，没有 bump_via；方法体里的栈闭包也没有计划；mayContainStrongGc(Self) 为 deferred，lookupTypeIdx(Self) 抛 LowerUnsupportedError（UNREGISTERED_TYPE）。其他部分都核对通过：主控 regress --full --with-cli 44/44、impact_scan 预测外 0、fuzz 种子 874191000 缺陷 0；守卫点位和 gen.ts 实际发射差分（规范语料 46 单元、E20 S2.5 源码 20 段）没有漏报；独立变异 20 刀 15 红。同轮另有两项修法清楚的问题：F2 hasTransitiveUserDrop 不跟进类型实参（Vec<Res>、W<Res> 析构点漏识别为安全点）；F3 四种守卫的能力集合缺精确断言（变异 A5、A15、A18～A20 存活）。详见验收报告 §3～§5、§8。

## 4. 备选方案详细对比

- **推荐：退回实施线，在 LoweredGcProgram 上追加按 impl 展开的默认方法计划字段（例如 defaultMethodPlans：ImplDecl → 默认 FnDecl → FnShadowPlan，Self 取该 impl 的具体类型），守卫点位加可选 ownerImpl 维度；同轮修 F2、补 F3，E44 增加默认方法格（计划、守卫、闭包）**（选项 A）：优点：和 gen.ts 每个 impl 一份的发射方式一一对应，S2.6-3 接入成本最低；只追加字段，不删改设计卡 §3.1 已列字段，符合交接单“可以加只读字段”。缺点：多一轮返工；设计卡需要事后补一条勘误说明这个字段。
- **退回实施线，每个默认方法只生成一份多态计划，Self 按 type_param（paramName "Self"）处理；同轮修 F2、补 F3**（选项 B）：优点：计划数量少，和泛型函数的处理思路一致。缺点：要求 S2.6-3 给默认方法体补上 Self 运行期类型字典（gen.ts 现在逐 impl 发射，没有这个字典），后续单改动更大、风险更高。
- **本单按现状收尾：F1～F3 登记台账，留给 S2.6-3 处理**（选项 C）：优点：不占返工轮次，2a 立即合入。缺点：等于缩小已确认的范围；S2.6-3 要同时承担接入和补齐，而且如果漏做，默认方法体里的守卫会在接入后悄悄丢失。
- **暂停：先由设计线给设计卡补默认方法的表示法勘误，再返工**（选项 D）：优点：表示法由设计线统一定，2b 和 3 都按同一口径。缺点：多一个环节，S2.6 整体延后。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261201-s2-6-2a-lower-layer/decisions/T-20261201-s2-6-2a-lower-layer_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261201-s2-6-2a-lower-layer/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261201-s2-6-2a-lower-layer --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：按推荐
- 拍板人：human，2026-12-01 11:43:57 +09:00
