# 命名统一 N2.5：存储/引用构造器的良构检查与误用 lint

> **状态**：**完成**（2026-10-24）；日志见 [`../log/2026-10-24_naming_n25.md`](../../log/2026-10-24_naming_n25.md)。
> **上游**：[`./naming_unification_proposal.md`](../backlog/naming_unification_proposal.md) §3 P3 第 6 条、§5、§8.2；N2 主切片 `9869102`（[`./naming_n2_migration_plan.md`](./naming_n2_migration_plan.md) §5 第 4 条）。
> **下游**：N3 指标实测（TCR、`heap T?` / `heap? T` 混淆率）。

---

## 1. 范围

只做**类型 AST 上的结构检查**——不需要具名类型定义、不需要 `Send` / `ContainsManaged` 推导的规则。

| 码 | 级别 | 规则 | 依据 |
| :--- | :--- | :--- | :--- |
| `E0301_REDUNDANT_HANDLE_NULLABLE` | 错误 | `handle? T`：句柄已内建 null，不再叠加 Option | 提案 §5.3 第 5 条；next/05 C15 |
| `E0302_NULLABLE_DYN` | 错误 | `dyn P?` / `heap dyn P?`：不定长 trait 对象不能作 Option 载荷，可空胖指针写 `heap? dyn P` | 提案 §3 P3 第 6 条 |
| `E0303_BRAND_OUTSIDE_BUMPARENA` | 错误 | 品牌实参 `'a` 只能出现在 `BumpArena<'a>` 与 `arena('a) T` | next/04 第六轮第 20 条 |
| `W0301_BOXED_OPTION_SUSPECT` | 警告 | `heap T?` / `gc T?` / `handle T?`：装箱的是 `Option<T>`，疑似想写 `heap? T`；确需装 Option 时写分组形式 `heap (T?)` 消除警告 | 提案 §3 P3 第 6 条 |
| `W0302_NONCANONICAL_SHARED` | 警告 | `shared(readonly) T` → `shared T`；`shared Atomic<T>` → `shared(atomic) T` | 提案 §4.2 规范形 |

另在解析器补一条针对性诊断：`heap` / `raw` / `handle` 后紧跟 `(weak)` / `(mut)` / `('a)` / `(mutex)` 等参数形态时报“该构造器不接受参数”（提案 §5.3 第 1 条：`weak` 只用于 `gc` / `shared`）。

**不在本切片**：`shared` 的 `Send(T) ∧ ¬ContainsManaged(T)` 前提、`heap gc T` 的 GC 追踪限制——需要具名类型解析与谓词推导，归 C3 之后的类型检查器；规范目前也未给这两条分配码号。

## 2. 两处修正

1. **提案 §3 P3 第 6 条的消除写法有误**：原写“确有需要时可显式写 `heap Option<T>` 消除警告”，但 `Option<T>` 是 next/00 §1.3 禁用写法（`E0107`）。改为分组括号 `heap (T?)`——附录 A 已把单元素圆括号定义为“元组 / 分组”，语义与 `heap T?` 相同，只表达“确实要装 Option”的意图。
2. **单元素圆括号统一按分组处理**：投影层（N1）已如此；desugar 目前把 `(T)` 降为单元素元组，与 `heap T?` 的核心类型不同。改为分组，并在 core/01 §7 写明 `(T)` 是分组、不是一元组。

## 3. 交付

- `compiler/src/verify/type_wellformed.ts`，接入 `sema/check.ts` 的 `checkModule`；
- CLI：`W` 开头的码打印为警告，不计入退出码；
- desugar：单元素 `TypeTuple` 透明；
- 规范：core/01 §6 / §7（MVP 只涉及 `heap`）；next/00 新增 §1.7“类型良构规则”登记全部码号与警告语义；提案 §3 P3 / §8.2 修正；
- 测试：正反例逐码各一条命中 + 一条近邻不命中；警告不影响 `jenny check` 退出码。

## 4. 准出

八套件全绿；`grammar-check` 退出 0；seed_10 20/20；naming N3 差分仍恰好等于已确认清单。
