# 开发日志：错误类型补充 E1–E3 落地（2026-10-25）

> 提案：[`../plan/error_type_refinements_proposal.md`](../plan/archive/error_type_refinements_proposal.md)（E1、E2 用户采纳；E3 由用户提出，Q1–Q5 按建议）。

## 1. 落地内容

| 项 | 规范 | 编译器 |
| :--- | :--- | :--- |
| E1 `some` / `ok` / `err` 上下文化 | next/00 §1.2 关键字表 52 → 49，上下文关键字段补一条；附录 B.2 第 7 条部分追认；next/05 中 `rcheck` 的计数说明 52→53 改为 49→50 | 关键字表生成物；`parsePattern` 只在其后紧跟 `(` 时识别结果 / 可空模式；`ebnf_sync` 上下文关键字白名单 |
| E2 字符串字段进节点 | core/04 §2.2 节点变体（`parent` 与 `String` / `literal` 字段同布局）、§2.3 载荷限定的例外与解包、特征归属改按“节点变体”判定；core/00 持有矩阵；next/02 判定表第 11 行；注册表 `E0217` 判定 | 语义检查推迟 |
| E3 `message` | core/04 §1 第 3 条：`message()` / `declared_message()` / 不可覆写的 `format()`，删除 `fmt_into` 覆写；§2.4 第 4 条 `format()` 改为逐层 `message()` 以 `": "` 连接；附录 A `ErrorVariant` 加文案后缀 `= StringLit`；surface/03 补标量 `to_string()`；§6 语料新增正例 | `VariantDecl.message`；只有 `error` 变体可写文案，`enum` 变体写了报诊断；printer 同步 |

## 2. 摩擦点

- **示例缺陷被 E1 暴露**：core/04 §5 那段示例此前卡在 `catch err` 的解析错误上；解析通过后，直线所有权检查报出 `authenticate(store, own token)`——`authenticate` 的形参 `token` 是只读借用，调用方不能 `own`。起初误改为把调用方形参改成 `own token`，复查发现问题在被调函数一侧，最终改为调用处去掉 `own`（`authenticate` 只读借用）。教训：解析失败会把语义层的示例缺陷一起遮住，修好文法后要重看重新可解析的段。
- **新链接层级**：core/04 与 surface/03 新加的提案链接沿用了重组前的 `../../../../plan/`，重组后应为三级；审计 D1 8 → 10 时发现并修正。
- **测试计数**：lexer（49 个关键字、`some` / `ok` / `err` 改为 ident）、grammar（关键字表 49、篡改用例的期望文本）同步更新。

## 3. 验收

8 套件全绿（parser 29）；`grammar-check` / `diag-check` / `attr-check` 通过；seed_10 20/20；审计 D1 8 / D2 0 / D3 3（next/01 旧语法反例、next/05 `rcheck` 围栏、next/05 空 `@safe` 反例，均已登记）/ D3f 24；台账 1C-1 关闭。
