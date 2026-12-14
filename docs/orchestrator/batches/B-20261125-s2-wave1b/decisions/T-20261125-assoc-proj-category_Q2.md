# T-20261125-assoc-proj-category · 决策单 Q2：返工上限 · 返工复核：首轮 R1～R4 全部根本修好，健全性缺陷清零；但新查出一处本单引入的保守误拒（泛型类型字段投影丢了所属 tr

- **卡点类型：** REWORK_LIMIT（🔴 熔断）
- **状态：** 已拍板
- **权威来源：** 用户裁定以交接单 / 提案附录为准；本单是副本，由编排器生成，拍板后回写本文件末尾与 plan.md §5

## 1. 任务定位

- 批次：B-20261125-s2-wave1b
- 任务：T-20261125-assoc-proj-category · 返工复核：首轮 R1～R4 全部根本修好，健全性缺陷清零；但新查出一处本单引入的保守误拒（泛型类型字段投影丢了所属 tr
- 当前阶段：ACCEPTING（独立复核）
- 分支与最新提交：orch/T-20261125-assoc-proj-category @ 581f27a3

## 2. 完整背景与具体现象

本单修 D256（Major，健全性）、D255、D254：关联类型投影 T.Item 在各个判定入口统一按泛型形参的规则处理。首轮验收退回了 R1～R4（视图容器回归、具体实例化存储类漏报、结构体字面量误报、歧义分支漏测），本轮返工全部根本修好，健全性缺陷为 0。复核中新发现一处本单引入的误拒：借用层（borrow_cfg/build.ts 生成的字段类型编码）里，泛型结构体或枚举字段上的投影，比如 enum E<T: B> { P(T.Item) } 的 T.Item，没有记录它属于 trait B。实例化成同时实现 A 和 B 两个都声明 Item 的宿主或形参后，borrow_cfg/types.ts 的 resolveConcreteCoreAssoc（具体根）和 resolveCoreAssocBounds（抽象根）在两个 trait 里都查到 Item，按设计失败关闭成 unique，复制被拒。规范 next/01 §1.1 第 3 条按 T 的约束 trait 的唯一 impl 归一，所以这类程序应当接受。交接单“需要停下来问”第 2 条要求保守误拒时停下来问；验收 SOP §5 第 4 条最多 1 轮自动返工，本轮已是第 2 轮。

## 3. 实测证据与影响面

主控实测：regress --full 40/40，--catalog 一致，patch_census S=51 F=21 T=6 R=289(+7) W=106(+2) K=36 G=9，impact_scan 4625 个可比文件里预测外变化 0，fuzz 种子 20280024 健全性缺陷 0/0。验收探针（docs/design/archive/v0.2-acceptance-probes/2026-11-25_assoc_proj_category_probes/）：R07：宿主 C 实现 A（Item = String）和 B（Item = i64），enum E<T: B>，复制 E<C>；基线零诊断，本单报 E0211_IMPLICIT_MOVE_FORBIDDEN。R07d：fn dup<U: A + B>，B.Item 标了 TrivialCopy，复制 E<U>；基线零诊断，本单报 E0211；首轮提交 0eb19017 上就有。对照：R07b（只实现 B）、R07c（U: B）都是零诊断；R06（B.Item = String）正确报 E0201，--unchecked 运行是 READ_MOVED，说明误拒只是精度问题、不涉及健全性。首轮 26 个、本轮 13 个探针的健全性结论全部正确（含跨包同名宿主 R10、配对 .jni/.jn R12/R13、泛型 impl R02/R03、多级具体投影 R04）。撤回变异 10 刀：健全方向的失败关闭分支全部被锁住（E0203-N45/N46、E0345-N320、E0211-P15、E0515-P39/P40 等）。台账 D254/D255/D256 只追加核对通过。详见 docs/tests/2026-11-25_assoc_proj_category_acceptance_rework.md §4、§8。

## 4. 备选方案详细对比

- **（推荐）登记新台账条目留后续单，本单按“已验收（根本）”收尾**（选项 A）：优点：三条缺陷（含 Major 健全性 D256）都已根本修好，健全性清零；误拒只出现在“两个 trait 同名关联类型 + 泛型类型字段”这种少见写法里，全仓 0 处，而且可以靠给关联类型换名绕开；批次不被拖住。代价：这种写法暂时会被多拒，需要后续单让借用层字段投影带上所属 trait。收尾时由验收线新增台账条目（取当时最大 D 号 +1），并给 D254/D255/D256 追加“已验收”。
- **授权再返工一轮：借用层字段投影带上声明处所属 trait**（选项 B）：优点：本单一次做干净，R07/R07d 落成正例语料、R06 保持反例。代价：超出 SOP 允许的 1 轮自动返工；要改 borrow_cfg/build.ts 的投影编码，与 decl_check 调用点代换里已有的 projTrait 对齐，可能牵动 subst 与已有语料，批次第 2、3 单要等。
- **暂停本单，等批次其他单推进后再定**（选项 C）：优点：不占当前资源。代价：D256 这个 Major 健全性修复迟迟合不进去，后续单也可能和本单的改动冲突。

## 5. 操作指令与全文路径

- 决策单全文：docs/orchestrator/batches/B-20261125-s2-wave1b/decisions/T-20261125-assoc-proj-category_Q2.md
- plan.md 索引：docs/orchestrator/batches/B-20261125-s2-wave1b/plan.md §5
- 终端命令（可直接复制）：

    node tools/orchestrator.ts decide T-20261125-assoc-proj-category --choice A --note "简短说明"

## 拍板记录

- 选择：A（resume）
- 说明：继续
- 拍板人：human，2026-11-25 20:25:07 +09:00
