# T-20261125-d258-paired-assoc-binding · 决策单 Q1：规范裁定 · 完成 T-20261125-d258-paired-assoc-binding 第 0 步设计卡、ImplDecl 成分

- **卡点类型：** SPEC_RULING（🟠 决策门）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261125-s2-wave1b
- 任务：T-20261125-d258-paired-assoc-binding · 完成 T-20261125-d258-paired-assoc-binding 第 0 步设计卡、ImplDecl 成分
- 当前阶段：IMPLEMENTING（编码与自检）
- 分支与最新提交：orch/T-20261125-d258-paired-assoc-binding @ 12add4bd

## 2. 完整背景与具体现象

任务 T-20261125-d258-paired-assoc-binding 已完成第 0 步根因定位、ImplDecl 成分清扫、正交扫描、设计卡与 4777 文件全仓隔离原型预扫并提交至 93dec2bc。本次停下请负责人一次性拍板两件事：（1）交接单 §“用户已定”第 38 行与 §“需要停下来问”第 77 行要求开跑前由用户确认规范澄清口径——将配对 impl 实体的关联类型绑定（AssocTypeBinding）纳入 surface/02 §1 与 next/08 E0114 行（两侧都写时须按展开别名后的 declKey 身份解析到同一类型，否则在 impl 处报 E0114；.jn 省略绑定仍只报 E0511 不叠报；方法签名里的 Self 与 Self.Name 按本 impl 的目标与绑定展开后再比较），目前交接单与决策单尚无用户确认记录；（2）根因定位实测发现 frontend/blueprint_signature.ts:545 过滤掉了 b.fn.vis 既非 pub 也非 pkg 的方法，而 Jenny 中 impl Trait for Type 的方法在 .jni 常规省略 pub/pkg（含交接单示例 dep.jni、C10、E0207-P34/N79、E0114-P8）；若不放行 trait impl 方法进入 fnDiffs，则“方法签名里的 Self.Name 按绑定展开后再比较”在所有无 pub 的 trait impl 上均无法生效（实测同绑定但 .jni 写 -> Self.Item、.jn 写 -> i64 漏报 E0114，形参改名零诊断）。放行后全仓 4777 个文件中无任何合法程序被误拒，仅历史验收反例探针 docs/design/archive/v0.2-acceptance-probes/2026-11-19_paired_acceptance_probes/e07_trait_impl_method_sig 的 case.jni（0→1）与 case.jn（1→2）补报真实的 E0114（.jni 写 fn t(self) 而 .jn 写 fn t(mut self)）。

## 3. 实测证据与影响面

涉及规范与符号：surface/02 §1（第 22–29 行）、next/01 §1.1/§1.5、next/08 E0114 行（第 52 行）；frontend/blueprint_signature.ts（ser、collectDecls、envOf、fnDiffs、blueprintSignatureMismatches）；sema/check.ts:210/221；不改 resolveAssocBinding 与 mergePairedAst。起点 68bf1e50 实测：C10 仅报 E0345（无 E0114）；报告 §4.3 跨模块变体与跨包变体（app→acme）check 均 0 错，run --fn f 均报 illtyped（未定义的方法 int.len）；正交矩阵中 pub fn 混写 Self.Item 与具体类型（含本地/跨模块别名、泛型 impl 改名、双 trait 同名）在起点全误报 E0114，无 pub 的 trait impl 错配与不含 Self.Item 方法的纯绑定错配均零诊断，Holder.Item 塌缩为 Holder 漏报 E0114，T.Item↔U.Item 误报 E0114。隔离原型（基于 git archive 68bf1e50 导出副本，工作树零代码改动）实测：tsc 0 错，bound_entry_guard 45/45 0 绕过，state_guard 15/15 一致，patch_census 7 列全 +0（S=51/F=21/T=6/R=302/W=106/K=38/G=9）；D247/D248 全集 65/65 通过（C10 报 E0114,E0345）；spec_corpus E0114 34/34、E0207 110/110、E0345 384/384 全过；27+7 格正交与失败关闭探针全部符合规范且正例 jrt PASS；全仓 impact_scan 4777 个可比文件中 4775 个相同、新增接受 0、新增拒绝 1（e07_trait_impl_method_sig/case.jni，0→1 +E0114）、其他诊断变化 1（e07_trait_impl_method_sig/case.jn，1→2 +E0114），0 处合法程序误拒。成分清扫另查出范围外既有项 D263（impl 形参约束未比）与 D264（const/static 未比），已登记 docs/ledger/compiler.md 留后续单。

## 4. 备选方案详细对比

- **（推荐）确认规范澄清稿，并同意把省略 pub/pkg 的 trait impl 方法纳入签名比较，直接进入编码实施**（选项 A）：优点：彻底闭合 D258 及全部无 pub 的 trait impl 方法签名比对缺口（Self.Name 展开在交接单示例、C10、E0207-P34 等常规写法上全部生效），同步消除 Holder.Item 塌缩漏报与 T.Item 改名误报；全仓 4777 文件 0 误拒，唯一变化的 e07_trait_impl_method_sig 本就是历史反例探针，已写入 impact-predict；第 0 步日志已提交，拍板后无需重跑第 0 步直接进入 IMPLEMENTING。代价：surface/02 §1 澄清稿中顺带补明“trait impl 中省略 pub/pkg 的方法同样参与签名一致性比较”，且 impact_scan 含上述 2 个历史探针文件的预期变化。
- **仅确认关联类型绑定与 Self.Name 展开澄清，保留 blueprint_signature.ts:545 仅比对显式 pub/pkg 方法的现状，直接进入编码实施**（选项 B）：优点：全仓 impact_scan 4777 文件变化数为 0/0/0，不触及 e07_trait_impl_method_sig；关联类型绑定不一致本身仍能在 impl 处报 E0114。代价：所有省略 pub/pkg 的 trait impl 方法（包括交接单示例和 C10）仍绕过 fnDiffs，同绑定下方法签名写错返回类型或改形参名不会报 E0114，需另登记新台账留后续单。
- **暂挂本单，先单独修订规范或交接单后再启动实施**（选项 C）：优点：可在编码前先独立走完规范文本与交接单修订。代价：暂停当前 Wave 1b 健全性清障批次推进。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-d258-paired-assoc-binding_Q1.md
- plan.md 索引：docs/orchestrator/batches/B-20261125-s2-wave1b/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261125-d258-paired-assoc-binding --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：确认规范澄清稿
- 拍板人：human，2026-11-25 22:29:19 +09:00
