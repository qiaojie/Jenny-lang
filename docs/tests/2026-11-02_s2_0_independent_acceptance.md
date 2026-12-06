# 阶段 2 · S2.0 独立验收报告

> **日期**：2026-11-02
> **验收依据**：[`../plan/next_full_implementation_plan.md`](../plan/next_full_implementation_plan.md) §3.4、§4.3 与 [`../plan/stage2_proposal_integration_plan.md`](../plan/archive/stage2_proposal_integration_plan.md) §2 批次 2A
> **验收范围**：删除 `try` / `@spin dsl`、字符串不变式与位域、32/64 位布局表、默认 `struct` 重排及相关生成物、实现和语料
> **验收方式**：只读核对、全量回归复跑、标准库检查、独立布局与标识符探针
> **结论**：**通过（PASS，1 项非阻塞 Minor）**。批次 2A 满足准出条件，可解除 S2.0 待验收状态并进入 S2.1；P-20 属于后续批次 2B，不影响本结论。

---

## 1. 全量与专项复跑

| 项目 | 独立实测 | 判定 |
| :--- | :--- | :--- |
| `node tools/regress.ts`（`compiler/`） | 26 / 26；E16 348 条，run 277 / 277；E23、E24 内存与类型健全性缺陷均为 0 | 通过 |
| `node tools/regress.ts --catalog` | 出处与回测清单均为 309 / 309 ID | 通过 |
| `node compiler/src/jenny.ts check library/std/Tapestry.toml` | 零诊断 | 通过 |
| `node compiler/src/jenny.ts run library/std/mem/mod.jni` | 1 / 1 | 通过 |
| 默认 `struct` 布局探针 | `{ a: u8, b: u64, c: u8 }` 得 `size = 16, align = 8`，偏移 `b@0, a@8, c@9` | 通过 |
| `@repr(C)` 布局探针 | 同构体得 `size = 24, align = 8`，偏移 `a@0, b@8, c@16` | 通过 |
| `try` 标识符探针 | `val try: i64 = 1` 静态检查与运行均通过 | 通过 |

E1–E3、E5 与既有 `sizeof` 用例随全量回归通过；默认重排没有改变 `@repr(C)` 的声明序布局。声明序相关的析构、合成 `Eq` / `Hash` 与初始化求值次序回归随全集通过。

## 2. 验收项核对

1. **语法退役闭环**：`try` 不再是保留字并可作为普通标识符；`@spin dsl` / `DslRule` 与 `@apply` 的退役未引入新的开放特性。
2. **字符串规则**：UTF-8 不变式、`char` 标量值、码点边界、字符串位域和 `is_ascii` 规则已进入相应规范，未发现本批次的实现冲突。
3. **布局规则**：默认结构体按对齐优先并结合直接 `gc` 指针分组重排，`@repr(C)` 保持声明序；独立探针所得大小、对齐与偏移符合规则。
4. **真值源与回测**：生成与检查门禁全绿，回测清单无漂移；标准库和 `std.mem` 运行验证通过。
5. **范围边界**：本切片只完成批次 2A；P-20 的主柄/弱柄模型仍按计划在 S2.2 前独立复审、裁定与合入，没有被提前当作 S2.0 已实现功能验收。

## 3. Minor：`try` 仍残留在 deferred 卷首文字

[`../design/specs/next/00_syntax_and_control_flow.md`](../design/archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 第 8 行仍将 `try` 列在“MVP deferred 特性”中，与本批次删除 `try` 的决定冲突。这是卷首说明未同步，不影响生成文法、编译器行为或本次测试结果；应删除该处的 `try`，并顺带核对同类历史表述。

## 4. 准出结论

S2.0 批次 2A 的功能、布局、真值源、回测和标准库验证均通过，未发现 Blocker 或 Major。上述 Minor 可在下一片顺带修订，不阻塞 S2.1。
