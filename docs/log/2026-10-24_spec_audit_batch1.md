# 2026-10-24 规范一致性审计 · 第 1 批机械修复

> 依据：审计报告 [`../tests/2026-10-24_spec_consistency_audit.md`](../tests/2026-10-24_spec_consistency_audit.md) §4 第 1 批；用户 2026-10-24 裁定时序“审计第 1 批 → 路径分隔符迁移 → 第 2 批其余项”（[`../plan/dot_path_unification_proposal.md`](../plan/archive/dot_path_unification_proposal.md) §8 第 8 条）。
> 纪律：只按已有裁定回写，不引入新的语言规则；碰到未裁定之处标 🔬，不自行定案。

## 1. 逐项处置

| 发现 | 处置 |
| :--- | :--- |
| 🔴-4 next/07 语义反转 | 第 9、20 行恢复 `*in(local) T`（史证旧记号），第 20 行加注“旧记号，史证” |
| 🟠-9 迁移残留 | surface/02 §5 `buf: heap T` / `-> heap RingBuffer<T>`；surface/03 §1.1 “前置 `heap`”、§3 `[N]heap T`；core/02 反例 12/13 `[4]heap Node` / `[8]heap Node`；core/00 §9.3 关系图 4 处；next/03 C 注释 5 处（`gc T` / `gc(weak) T` / `heap B`）；next/02 第 333 行同义反复改为“`shared(atomic) T` 规范形 / `shared Atomic<T>` 非规范（W0302）”；next/05 `handle.alloc(v)`；next/00 §1.5 第 2 级去掉 `*` `^`，`heap T{...}` 注明为构造前缀（上下文关键字、非算符），已 `grammar-sync` |
| 🟠-9 next/02 §5.1 LaTeX | `\texttt{\^{}U}` / `\texttt{weak\ \^{}U}` → `\texttt{gc U}` / `\texttt{gc(weak) U}`（L0 归纳规则公式） |
| 🟠-13 失效链接 | core/03 4 个链接补一级 `../` |
| 🟠-10 过时未决标记 | `raw T` 定名改“已拍板”，可空表示保留 🔬（core/00 §1、附录 B 第 5 条 (a)；next/06 §B.1 表与附录 A 第 8 条）；core/00 §1 第 5 条 `arena T` 追认；next/04 `arena.alloc` 方法形态改为**独立待拍板**（提案只裁定走 `BumpArena` API）；next/05 `rcheck` 改“优先上下文关键字，全局保留则 52→53”；core/00 Handle 导航改指 next/05，附录 B 第 1 条补 next/06 Part A、第 3 条补第六轮品牌拍板与品牌推演链接 |
| 🟠-12 矩阵补行 | core/00 §3.2 新增 `arena('a) T`（字段 8B / 边界 16B）、`borrow(mut) T`（写锁、候选 A 写权限）、`shared(mode, weak) T`（`weak_rc`、`upgrade`）三行 |
| 🟠-16 状态标注 | next/README 推演产出、52 关键字 / 14 级、04/05 卷推演已完成、C1–C15；next/01、next/02 页首改“纸面推演已完成”并指向推演报告与 🟠-11 |
| 🟡-1 示例笔误 | `heap Node { value: 1 }`；`pub iter fn items(self)`（连带 §7.2 两处 `c.items()`）；next/06 结构体字段去 `val`；`is some(v)`（core/01、next/03），next/03 §5.2 `Some(obj)` 改“返回该对象”；core/03 `String.from_str`、形参 `from` → `start`；surface/02 `RawBuf` 改为如实登记缺口；next/05 `borrow(v[i])` 改为 `v[i]` 并注明取 guard 的表达式形态 🔬 随 A-11 |
| 🟡-2 旧类型名作概念名 | 围栏外 41 处：`Handle` → `handle T`、`BorrowGuard` → `borrow T`、`WeakShared` → `shared(mode, weak) T`、`Shared` → `shared(mode) T`；含“更名自 / 原 / 旧 / 史证”的行保留 |
| 🟡-3 措辞 | core/03 “中转视图源”、附录 B.1 改品牌参数；core/00 §7.2 E0705/E0706/E0707 分述，§1 托管堆行“对象与引用”，§9.2 改“栈动态分配 + Arena 显式借用域”；next/04 §4.5 表“品牌宿主存活”；next/05 C3 “guard”；next/01 `§3.1` → `§3 第 1 条`（该卷 §3 无 3.1 标题） |

## 2. 未处理与新发现

1. **surface/03 缺定长连续缓冲区 API**：surface/02 §5 范例 `buf: heap T` 承载 `cap` 个槽位，但 `heap T` 只是单对象；规范缺口，转第 3 批。
2. **naming 差分清单**：本批改动使 next/00 §7.1、next/06 §A.2 / §A.6 三段由解析失败转为干净解析，差分新增 6 条，已逐条登记理由（`compiler/tests/naming/accepted_diffs.json` 共 23 条）。

## 3. 验收

- `grammar-check`：四方一致零漂移（next/00 两次改动后均已 `grammar-sync`）；
- 测试：c1_gate 6、grammar 11、lexer 28、naming 6、parser 24、sema 49，全部通过；seed_10 20/20；
- `spec_audit.ts` 复跑：D1 12 → 8（失效链接 4 → 0，余 8 条为有效深层引用），D3 解析失败段 37 → 35；D5 新增条目均为启发式噪声（同行同时出现“已拍板”与剩余 🔬）。
