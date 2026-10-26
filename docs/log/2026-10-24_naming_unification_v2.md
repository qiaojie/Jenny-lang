# 开发日志 2026-10-24：类型记号统一提案 v2 修订

> 文档：[`../plan/naming_unification_proposal.md`](../plan/backlog/naming_unification_proposal.md)
> 状态：修订稿待拍板；未改动现行规范、seed_10 或编译器。

## 修订原因

初稿评审确认命名统一应在 C3/C4 前完成，但原提案遗漏第六轮 Arena、写 guard、Shared Mode、构造 API 与类型文法，且对可空表达力和“一域一词”的论证不准确。本次将提案改为可执行的 v2。

## 主要修订

1. **范围扩大**：从 core/surface 与 next/00–03 扩到 next/00–07、seed_10、编译器真值源；历史日志、评审和 archive 不做机械改写。
2. **P1 改为类型上下文关键字**：`heap/gc/raw/arena/handle/borrow/shared` 不全局保留；P1/P2 边界收窄为“存储与引用构造器 vs 库类型”。
3. **P3 重写可空规则**：`heap? T = Option<heap T>`，`heap T? = heap Option<T>`；同步列出 `weak? gc T`、`handle? T`、`borrow? T`、`arena('a)? T`、`shared(mode)? T`。修正“旧语法有歧义/新语法增强表达力”的错误论证。
4. **补全映射**：`MutBorrowGuard<T>` 建议 `mut borrow T`；Shared 覆盖 `ReadOnly/Mutex/RwLock/Atomic` 与全部 `WeakShared`；补裸 dyn、栈 fn、literal、数组、元组、错误类型及库类型边界。
5. **纳入第六轮 Arena**：`BumpArena<'a>` 与 `arena('a) T` 不动，品牌、8B/16B、展宽/收窄、元数据义务全部保留；视图 `from` 不并入 Arena。
6. **明确非正交组合**：`weak` 仅用于 gc/shared；Shared 继续受 Send 与 ContainsManaged 约束；可拼写不等于合法。
7. **暂不映射**：`tls/fls` 不建议采纳；`^in(compact)` 保持预案；`*in(arena) fn` 单列语义裁定点。
8. **补齐执行面**：类型 AST/EBNF、分配字面量、闭包构造、跨域 `.from`、Handle/Shared 工厂 API、空位/ABI/类型谓词消费者、临时双读单 AST 的迁移窗口与差分验收。

## 校验

- `git diff --check` 通过；
- 文档相对链接 4/4 存在；
- 仅修订提案，无代码改动，未运行编译器测试；正式迁移的验收命令与差分用例已写入提案 §8。

## 待用户拍板

核心域词、`mut borrow T`、Shared 全 Mode、可空规则、库边界、工厂 API 方向、品牌叙事和迁移时序，集中列于提案 §9。

---

## 追记：weak 改为构造器参数形式（2026-10-24，用户建议）

初稿 v2 的 `weak gc T` / `weak? gc T` 仍显突兀。按用户建议改为 **`gc(weak) T` / `gc(weak)? T`**：域词在前，`weak` 是括号内的能力参数，`?` 统一作用于完整构造器。

同步推广到 Shared：

- `WeakShared<T>` → `shared(weak) T`；
- `WeakShared<T, Mode>` → `shared(mode, weak) T`；
- `weak` 固定为最后一个参数，覆盖 `mutex/rwlock/atomic` 全 Mode；
- 不再使用 `weak gc` / `weak shared` 前缀形式；
- `heap(weak)`、`raw(weak)`、`handle(weak)` 未定义，良构规则拒绝。

收益：GC 与 Shared 共用“域词 + 参数”形式；可空规则不再需要 `weak?` 特例；与 `shared(mutex)? T`、`arena('a)? T` 的挂载方式一致。提案 §3/§4/§5/§6/§8/§9 已同步，现行规范未改。

---

## 追记二：文法递归组合与语义良构分工（2026-10-24，用户拍板）

用户确认：**语法层面不强行禁止嵌套写法，编译器应阻止病态组合。** 提案新增 P7：

- Parser 只构造递归类型 AST，不维护两两组合白名单；
- 类型检查器按构造器引入规则与递归谓词判定良构；
- 诊断指出外层构造器、递归类型路径和失败谓词，避免把语义错误误报成解析失败。

以 `shared heap gc T` 为例：`ContainsManaged(heap gc T)` 递归为真，触发 `shared` 的 `¬ContainsManaged` 约束，无需为该组合单写禁令。`heap gc T` 不再作为普通合法示例，明确依赖 GC F-1 修复；更常见的递归文法案例为 `Vec<heap T>`、`handle gc T`、`heap dyn Trait` 与两种可空挂载。

提案 §5 已重写为 Parser/类型检查器分工、递归谓词示例、嵌套示例地位和构造器约束；§8 增加嵌套 AST 与病态组合诊断验收；§9 总方向纳入 P7。修订过程中发现并清除了文档中一行误插入的 `asdasdasdsad`。

---

## 追记三：v2.1 补入拍板建议（2026-10-24，Commit `0d5a81e`）

逐条评审 §9 后补入六项建议：

- **P1 命名空间边界**：域词在类型命名空间保留、值命名空间不保留（seed_10 B03 已有 `val raw = ...`）；表达式位置仅 `heap` / `gc` 需要消歧。
- **P3 静默误用 lint**：`heap T?` / `handle T?` 合法但多为“想写可空引用”的误写（Kotlin/Swift/TS 习惯），新增警告与 fix_recipe，N3 实测混淆率。
- **写 guard 改为 `borrow(mut) T`**：与已否决 `weak gc` 前缀的“域词 + 括号参数”规则一致；避免 `mut g: mut borrow T` 双 `mut` 相邻。
- **新增 guard 写权限决策项**：评审中发现 next/05 §4 未规定“只读借入的写 guard 能否写 `T`”，拼写只能视觉区分参数模式轴与锁种类轴，概念须由该规则兜底。
- **Shared 规范形**、**工厂 API 函数级映射草案**（发现 next/02 无 `Shared<T, RwLock>` 构造入口）、**差分迁移路线**备选。

## 追记四：用户拍板（2026-10-24）

用户裁定：§9 全部按建议采纳；第 3 条 `borrow(mut) T`；第 4 条候选 A（写 `T` 须对 guard 持有 `mut` / `own`）；第 11 条差分路线（不设双读窗口）。

提案同步：状态改“已拍板，进入 N0”；§9 改为拍板结论；§8.1 重写为 N0 规范清理与函数表定稿 → N1 规范化类型项基线 + tag `pre-naming-unification` → N2 一次性迁移 → N3 结构差分；§10 改为“拍板后、迁移完成前”的效力说明（现行规范仍用旧记号至 N2）。第 8 条调整为“规则拍板、函数表归 N0 定稿并经用户确认后进入 N2”。
