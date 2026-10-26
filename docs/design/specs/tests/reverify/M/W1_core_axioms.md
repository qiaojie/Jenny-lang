# 复验 M 线 · W1：核心公理（core/01–04）

> **线 / 阶段**：M / R1。**基线**：`538e391`。不盲推，说明见 [W0](./W0_open_markers.md) 页首。
> **主视角**：演算级——σ 状态机、求值即进入、模式四分流、非拥有绑定消费、下标位置、视图与 Origin、`Fiber` 判定、完整性公理、故障归级。
> **统计**：36 个场景；**0 🔴 / 0 🟠 / 1 🟡**。另有 1 个场景依赖 W9 的 🔴（M-W9/D-1）。

## 1. 场景

记号：σ 为所有权状态；“预订”指 core/02 §2.1 中 `mut` 实参的只读预订态。

| # | 片段（`jenny fragment`） | 逐语句状态 | 条文 | 结论 |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `consume(own a); print(a)` | `own a` 求值后 σ(a) = Moved；`print(a)` 读 Moved | core/02 §3.1 第 4 条 | `E0201` ✅ |
| 2 | `if c { sink(own x) }`（无 else） | then 末 Moved，隐式 else 末尾补出口动作，汇合 Moved | §3.1 第 6 条 | ✅ |
| 3 | `while c { sink(own x) }` | 回边消费循环外绑定 | §3.1 第 6 条 | `E0201` ✅ |
| 4 | `x = f(own x)` | ① 右值消费 x（Moved）；② 位置不是 Alive，不移出旧值，直接写入；③ 没有 `__old` | §3.1 第 7 条 | 恰好一次 ✅ |
| 5 | `p.a = make()`，旧 `a` 的钩子发生可恢复故障 | ① `__tmp = make()`；② 旧值按位移入 `__old`，写入 `__tmp`，`p.a` 完整；③ 析构 `__old` 时故障，展开只处理 `__old` 的剩余字段（core/04 §7.6），`p` 不受影响 | §3.1 第 7 条、§3.2 完整性公理 | ✅ |
| 6 | `p.a = p.a`（`a: heap T`） | 右值是 `UniqueMove` 的非 `own` 读取 | §3.1 第 7 条末句 | `E0211` ✅ |
| 7 | `v.push(v.len())` | 接收者 `v` 求值后预订；`v.len()` 只读访问允许并结束；入口激活为 MutBorrowed，无其他借用 | §2.1 第 2、3 条 | 合法 ✅ |
| 8 | `f(mut a, a)` | `a` 预订；第二实参只读借用 `a`（允许，持续到调用期）；激活时同根有活跃借用 | §2.1 第 3 条 | `E0106` ✅ |
| 9 | `f(a, mut a)` | 第一实参 Borrowed；第二实参 `mut` 命中已借用 | §2.1 第 2 条 | `E0106` ✅ |
| 10 | `p.extend(own p)` | 接收者预订；`own p` 命中已借用 | §2.1 第 2 条 | `E0201` ✅ |
| 11 | `f(p, replace(mut p))` | `p` 求值即 Borrowed；`replace(mut p)` 命中 | §2.1 第 2 条 | `E0106` ✅（防左侧 pointee 指针悬垂） |
| 12 | `f(replace(mut p), p)` | 内层调用先完成（预订、激活、返回），借用结束；再只读借用 `p`，读到的是新值 | §2.1 | 合法 ✅ |
| 13 | `x + f(mut x)`（`x: i64`） | 左操作数是 `TrivialCopy`，求值即按位复制，不形成借用；`f(mut x)` 合法；结果用旧值 | §2.1 第 1 条 | 合法，语义确定 ✅ |
| 14 | `a[i] = g(mut a)` | 先求值右值（`g` 期间 `a` 被可变借用，可改变长度），再定位左值，此时做下标检查 | §3.1 第 7 条、core/01 §2 | 越界即 `INDEX_OUT_OF_BOUNDS`，不会写已释放缓冲 ✅ |
| 15 | `if ev is Ping(ms) { return ms }` | `ms: i64` 复制，不锁宿主 | core/02 §4.1 四分流 | ✅ |
| 16 | `match msg { Text(t) -> { val v: str = t.as_str(); msg = other; print(v) } }` | `t` 是 retain 出的独立 `String`，不锁 `msg`；Origin(v) = {t}；覆写 `msg` 后旧载荷计数减一，`t` 仍持有母串 | §4.1、§3.1 第 7 条 | `v` 仍有效 ✅ |
| 17 | `if x is A(v) { x = other }`（`v: heap T`） | `UniqueMove` 载荷为借用绑定，锁宿主 | §4.1、§4.3 | `E0202` ✅ |
| 18 | `enum E { S(str) }`；`if e is S(s) { keep(s) }` | 视图载荷按位复制，Origin(s) = Origin(e)，`e` 的源在 Live 内冻结 | §4.1、core/03 §1.2 | ✅ |
| 19 | `if err is IoError.TimedOut(t) { log(t); raise err }` | `t` 复制，不锁 `err`；`raise err` 移交 | §4.1 | 合法 ✅ |
| 20 | `fn id(s: String) -> String { return s }` | 非拥有绑定 + `SharedValue` → retain 复制 | §3.1 第 4 条 | ✅ |
| 21 | `fn idh(p: heap Node) -> heap Node { return p }` | 非拥有 + `UniqueMove` | §3.1 第 4 条 | `E0211` ✅ |
| 22 | `fn f(s: String) -> String { return own s }` | 对非拥有绑定显式写 `own` | §3.1 第 4 条 | `E0211` ✅ |
| 23 | `fn first(v: Vec<String>) -> str { return v[0].as_str() }` | `v[0]` 作接收者是位置，Origin = {v}，单源直通 | core/03 §2、§3.3 | ✅ |
| 24 | `val w: str = text[2..5]` | Origin(w) = Origin(text) | core/03 §2 | ✅ |
| 25 | `val n: heap Node = v[0]; v.push(own m)` | 绑定到变量 → 三分流：`UniqueMove` 为借用绑定，锁 `v` | core/01 §2、core/02 §4.4 | `E0202` ✅ |
| 26 | `v[0].bump()`（`bump(mut self)`，`v: Vec<Counter>`） | `v[0]` 作接收者是位置；`mut` 接收者要求对 `v` 的可变借用 | core/03 §2 “下标是位置” | 结论 ✅，但条文只写“宿主像借用绑定一样锁定”，没写 `mut` 接收者时宿主进入 MutBorrowed → **M-W1/D-1 🟡** |
| 27 | `struct Req { path: str }`；`fiber.spawn_local(own serve(own r))`，`r.path` 来自局部 `buf` | `own` 实参类型是视图，按 Origin 计入借用实参 | core/03 §1.1 | `E0205` ✅ |
| 28 | 同上，`r.path = "lit"` | Origin ⊆ {Static} | core/03 §1.1 | 零借用豁免，合法 ✅ |
| 29 | `set(mut h, t.as_str())`（`fn set(mut h: Holder, s: str) { h.s = s }`） | 被调方：`s` 是视图形参 ✅；调用方：Origin(h) ∪= {t} | core/03 §3.3a | `t` 先死时报错 ✅ |
| 30 | `fn wrap(mut h: Holder) { val t = String.from_str("x"); set(mut h, t.as_str()) }` | 内层调用吸收后，Origin(h) ∋ t（局部）；§3.3a 第 1 条只约束“直接写入”的视图；函数出口“先结束 Live 再析构源” | core/03 §3.3a、§3.2 出口时序 | **依赖 M-W9/D-1（🔴）** |
| 31 | 非根隔离单元中 `String` 计数饱和 | §7.3 第 2 步“只损失资源” → 轻微 | core/04 §7.3 | ✅ |
| 32 | 线程正常结束，`@tls` 钩子整数溢出 | 转为本域故障拆除，上报监督者 | core/04 §7.3、next/02 §11.3 第 6 步 | ✅ |
| 33 | `Pair { a: make_a(), b: faulting() }`（栈字面量） | `a` 的临时值按 LIFO 析构；字面量未成形 | core/02 §3.2 构造事务 | ✅ |
| 34 | `new heap Pair { a: make_a(), b: faulting() }` | 同上，尚未分配壳 | 同上 | ✅ |
| 35 | `val e2 = err`（`err: AnyError`） | `UniqueMove` 隐式移动 | §3.1 第 5 条 | `E0211` ✅ |
| 36 | `raise R.Rejected { reason: 1, parent: own err }; log(err)` | `err` Moved | core/04 §2.4 | `E0201` ✅ |

## 2. 缺陷

| 编号 | 级别 | 摘要 | 修复方向（汇总时定） |
| :--- | :-: | :--- | :--- |
| M-W1/D-1 | 🟡 | core/03 §2 “下标是位置”只写宿主“像借用绑定一样锁定”，没有区分下标位置作 `mut` 接收者或 `mut` 实参的情形——此时宿主应进入 MutBorrowed，并经求值即进入的预订、激活流程 | 补一句：下标位置作 `mut` 接收者 / 实参时，宿主按 `mut` 借用进入（core/02 §2.1） |
