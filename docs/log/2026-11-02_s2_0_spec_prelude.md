# 开发日志：阶段 2 · `S2.0` 规范前置（2026-11-02）

- **计划**：[`stage2_proposal_integration_plan.md`](../plan/archive/stage2_proposal_integration_plan.md) 批次 2A
- **依据**：[阶段 2 提案统一评审](../tests/2026-11-02_stage2_proposals_review.md) 与用户 8 项裁定
- **分支**：`S2.0`

## S2.0-1：P-07 文法清理

删保留字 `try`（50→49），裁撤 `@spin dsl` 与 `DslRule`，`@apply` 退役。next/00 附录 B.2 第 1、6 条关闭，`grammar-sync` 重新生成。`try` 现在是普通标识符。

**遗留**：`library/patterns/*.jnp` 与其 README 仍以 `@apply(...)` 为基础。这些文件不参与编译，也不在回归内，本片未动；P-16 重新设计时一并处理。

## S2.0-2：布局与字符串

**默认布局**（core/01 §4）：`sema/type_id.ts` 新增 `fieldOrder`、`evalReorderedLayout`、`evalStructOffsets`，排序键为对齐降序 → 直接强 `gc` 指针相邻 → 声明序；`@repr(C)` 保持声明序；元组与枚举载荷同规则。这是可见的 ABI 变化：`struct { a: u8, b: u64, c: u8 }` 的 `sizeof` 由 24 变为 16。next/01 §3.2 增第 9 槽 `is_direct_gc`，`JnTypeDict` 现为十元组。

**字符串**（core/01 §3）：写明 UTF-8 不变式、`char` 标量值、码点边界；第二字定为 `is_ascii` + `is_rc` + `byte_len`（2 位，用户裁定）。`jrt` 走抽象机，不感知位域，无代码改动。

**可空空位**（core/01 §6）：`String?`、`str?`、`literal?`、`[]T?` 为 $2P$，`char?` 为 4B，`evalNullableLayout` 同步。此前 `String?` 是宽带标签，卷内注明“须另立提案”，P-01 即该提案。

**目标平台表**（core/01 §1.5）：32/64 位尺寸集中到一张表，其他卷按 64 位书写的字节数以此缩放；`isize` 与 `i64` 的 32 位可移植性按裁定写明、暂不告警。

**P-01 v2 同步修正**：删去与 `E0301`、`E0302` 冲突的行；`handle T` 对齐按实现与两个 `u32` 定为 4B（v1 写 8B，属提案错误）；`arena T` 32 位定为 12B；`T ! E` 布局以 P-17 v9 为准；`@repr` 细则交给 P-02。

**未做**：core/05 等卷内仍有按 64 位书写的字节数，没有逐处改写，统一由 core/01 §1.5 说明。

**回测**：按清单 §2，core/01 §2–§6 与 next/00、next/01 涉及的 E1–E5、E9、E14、E15、E16 通过；用例 T17 覆盖重排、`@repr(C)`、`gc` 相邻、32 位、泛型实例化、可空空位。`seed_10`、`library/std` 未受重排影响。反例运行级验证不适用：本片规则只影响 `sizeof` 与偏移，`jrt` 不依赖物理布局。
