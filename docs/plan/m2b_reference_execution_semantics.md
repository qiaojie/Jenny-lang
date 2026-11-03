# M2b-1 R0：参考执行语义对照表

> **状态**：**已审阅**（2026-10-28 用户：“好的，开始”，§12 G1–G8 均按建议采纳）。作为 R1–R5 的单一依据；实现中发现的规范缺口回填 §12，不凭印象实现。
> **所属计划**：[M2b-1 计划](./archive/m2b_reference_execution_plan.md) §6 R0。
> **性质**：实现说明，不是规范。每一行的规则以“出处”列所指规范为准；本表只规定参考执行如何把规则落成可审计的运行时动作。

---

## 0. 判定原则

1. **只判真实的内存错误，不复判静态规则**。冻结、预订、三禁忌、`E0207` 之类是静态规则，是对“可能出错”的保守近似；参考执行不检查它们，只检查它们要防止的后果：经已释放存储访问、重复析构、泄漏、读未初始化或已移交的值。因此“违反静态规则但本次执行没有发生内存错误”的程序落在“疑似误拒”一格（计划 §3.2），而不是参考执行的违例。
2. **动态语义只取自规范**，不取自检查器的任何结论（计划 §2 第 2 条）。
3. **凡规范留给实现的行为取最易暴露问题的一侧**（计划 §8 Q3，§11）。
4. **计划 §3.1 的 V3 改口径**：析构次序由 `jrt` 自己按 core/02 §3.2 执行，自己不可能违反自己，所以 V3 不作判定项，改为记录**析构事件序列**，供 M2b-2 与 C 后端差分。

## 1. 值模型（`jrt` 的四种实体）

| 实体 | 内容 | 判定用途 |
| :--- | :--- | :--- |
| **对象** `Obj` | `id`、类型名、状态 `Live` / `Dropped`、代际号 `gen`、分配点、内容（字段表或元素缓冲） | 访问 `Dropped` 对象 → V1（UAF）；析构 `Dropped` 对象 → V1（双重析构）；结束时仍 `Live` → V2（泄漏） |
| **缓冲区** `Buf` | `Vec` / `String` 的存储，独立于其持有者的对象；有自己的 `gen` | 重新分配时旧 `Buf` 置 `Dropped`，经旧 `Buf` 的位置或视图访问 → V1；**读视图的长度（`len()`）也是访问**：参考执行判定的是抽象机语义，不依赖 core/01 的 `{ ptr, len }` 布局把长度存在视图里（2026-10-29 独立复验 B1） |
| **槽** `Slot` | 每个绑定、形参、临时值、闭包捕获项一个；状态 `Uninit` / `Alive` / `Moved`；持有一个值 | 读 `Uninit` / `Moved` 槽 → V1；出口按声明逆序析构 `Alive` 的拥有槽 |
| **位置引用** `Loc` | （宿主对象或 `Buf`，路径，取得时的 `gen`） | 每次经 `Loc` 读写都校验宿主仍 `Live` 且 `gen` 未变；视图、借用绑定、`mut` 实参都是 `Loc` |

值按类型特征（core/02 §1）表示：

| 类型 | JS 表示 | 复制 / 传递语义 | 出处 |
| :--- | :--- | :--- | :--- |
| 整数 | `BigInt` + 类型宽度标记 | `TrivialCopy`：按值 | core/01 §1、§1.3 |
| `f32` / `f64` | `number`（`f32` 每次运算后 `Math.fround`） | 按值 | core/01 §1.3 第 6 条 |
| `bool` / `char` | `boolean` / Unicode 码点（`number`） | 按值 | core/01 §1 |
| `struct` / `enum` / 元组 / `[N]T` | 字段全为平凡值时：JS 普通对象，传递时 `jrt.copy` 深复制；否则为 `Obj` | 由字段归纳为 `TrivialCopy` / `SharedValue` / `UniqueMove`（core/02 §1） | core/01 §4、§5、§7 |
| `heap T` | 指向堆块 `Obj` 的句柄 | `UniqueMove` | core/02 §2.5 |
| `heap? T` / `T?` | `null` 或载荷 | 随载荷 | core/01 §6 |
| `Vec<T>` | `Obj`（`len`、`cap`）+ `Buf`（元素） | `UniqueMove` | core/01 §2；surface/03 §2 |
| `String` | `Obj`（引用计数 `rc`）+ `Buf`（字节）；不做 SSO、不分三态（§11） | `SharedValue`：复制即 `rc + 1`，共享同一 `Buf` | core/01 §3.2 |
| `literal` | 指向静态区 `Buf`（永不释放） | `TrivialCopy` | core/01 §3.1 |
| `str` / `[]T` | 视图 `Loc`：（`Buf`，`gen`，起止） | 视图按位复制 | core/01 §3.3；core/03 |
| `fn(A) -> B` 栈闭包 | JS 函数 + 显式环境（§9） | 视图 | core/02 §4.6 |
| 错误值 | `{ code, variant, payload, node? }`；含 `String` / `parent` 的变体有节点 `Obj` | 无节点：`TrivialCopy`；有节点：`UniqueMove` | core/04 §2.2–§2.4 |

## 2. 绑定、移交与读取

| 构造 | 动态语义 | 出处 |
| :--- | :--- | :--- |
| `val x = e` / `var x = e` | 求值 `e`，新建槽置 `Alive`。`e` 是拥有型的已有绑定且不写 `own`：`TrivialCopy` 复制、`SharedValue` 引用计数加一；`UniqueMove` 不会通过检查，参考执行按“复制句柄”处理（两槽共享一个对象，后续双重析构即 V1） | core/02 §3.1 第 1、5 条 |
| `own x` | 读槽值，源槽置 `Moved`（不析构）；之后读该槽 → V1 | core/02 §2.2、§3.1 第 4 条 |
| 使用绑定 `x` | 槽须为 `Alive`；值为 `Loc` 时同时校验 `Loc` | core/02 §3.1 |
| 非拥有绑定出现在消费位置（`return x`、`Pair { a: x }`） | 按特征：平凡复制 / 引用计数加一 / 视图复制；`UniqueMove` 不会通过检查，参考执行同上按复制句柄处理 | core/02 §3.1 第 4 条 |
| 模式载荷绑定（`match` / `is` / `guard is`） | `UniqueMove` 载荷：绑定为指向宿主内载荷的 `Loc`，不复制；`TrivialCopy`：复制；`SharedValue`：引用计数加一，绑定为拥有槽，出口析构；带 `own` 的消费型模式：载荷移入新拥有槽，宿主整体置 `Moved`（`heap? T` 置 `null`） | core/02 §4.1、§4.3 |
| `for x in c` | 逐元素同上；元素位置是（`Buf`，下标，`gen`）。循环中若 `c` 的 `Buf` 被重新分配，下一次经旧位置访问 → V1 | core/02 §4.3、§4.4 |
| `for own x in own c` | `c` 置 `Moved`；元素按槽位顺序移入循环绑定；提前退出时剩余元素随容器残骸析构 | core/02 §4.5 |
| 左值 `x = rhs`、`p.f = rhs`、`v[i] = rhs` | 覆写三步：① 求值 `rhs` 到临时；①′ 定位左值；② 旧值为 `Alive` 时移入 `__old`，写入新值，置 `Alive`；③ 析构 `__old` | core/02 §3.1 第 7 条、§3.5 |

## 3. 调用

| 构造 | 动态语义 | 出处 |
| :--- | :--- | :--- |
| 求值顺序 | 接收者先于实参，实参按书写顺序；二元运算先左后右；复合字面量按书写顺序 | core/02 §2.1 第 1 条 |
| 只读实参 `f(x)` | 传 `Loc`（按地址的类型）或复制（按值的平凡类型）；被调方经 `Loc` 访问时校验 | core/02 §2.1、§2.6 |
| `mut` 实参 `f(mut x)` | 传 `Loc`，被调方经它读写；不复制、不写回 | core/02 §2.1 |
| `own` 实参 `f(own x)` | 值移入被调方新槽，调用方槽置 `Moved`；被调方出口析构 | core/02 §2.2 |
| 接收者 `self` / `mut self` / `own self` | 同上三态；`p: heap T` 自动脱壳一层；`own self` 对 `heap T` 为消费式解壳（pointee 移入，堆壳 `Obj` 置 `Dropped`） | core/02 §2.5 |
| `return e` | 先把 `e` 求值并移入返回临时，再按 §4 逆序析构本函数全部 `Alive` 拥有槽 | core/02 §2.2、§3.2 |
| 外部函数（未解析的被调，如 `print`） | 桩：按只读访问校验全部实参（`Loc` 有效、槽为 `Alive`），返回 `void`；返回类型非 `void` 的外部函数无法执行，该程序归“不可执行”，不计入结果 | M2 计划 §7 Q3 |

## 4. 作用域出口与析构

| 构造 | 动态语义 | 出处 |
| :--- | :--- | :--- |
| 块出口、`return`、`?`、`raise`、`break`、`continue` | 对本作用域（`return` / `?` / `raise` 为全部外层作用域）中 `Alive` 的拥有槽按**声明逆序**析构；临时值在其语句出口析构 | core/02 §3.2、§4.7 |
| 合成析构 | 第 1 阶段运行用户 `drop` 钩子（若有）；第 2 阶段对仍 `Alive` 的 `NeedsDrop` 字段按声明逆序析构；对象置 `Dropped` | core/02 §3.2 |
| 钩子体内 `own self.f` / `drop self.f` | 字段移出，第 2 阶段跳过该字段 | core/02 §3.4 第 5 条 |
| `drop x` | 立即执行 `x` 的作用域出口动作，槽置 `Moved`；对 `TrivialCopy` 或视图无动作 | core/02 §3.4 第 1、6 条 |
| `heap T` 析构 | 析构 pointee，再释放堆块 | core/02 §2.5 第 5 条 |
| `Vec` 析构 | 先把 `len` 收到 0（元素脱离容器），再逐元素析构，最后释放 `Buf` | core/02 §3.2 完整性公理第 2 条 |
| `String` 析构 | `rc - 1`；归零释放 `Buf` | core/01 §3.2 |
| 析构事件 | 每次析构记一条（对象、类型、点位、所在出口），作为析构事件序列输出 | §0 第 4 条 |

## 5. 构造

| 构造 | 动态语义 | 出处 |
| :--- | :--- | :--- |
| 结构体 / 变体 / 元组 / 数组字面量 | 按书写顺序把初始化式求值到临时；全部成功后才建对象并移入；中途失败（`?`、故障）只析构已求出的临时；省略字段取默认值（在求值序列中按声明位置求值） | core/02 §3.2 完整性公理第 3 条；core/01 §4 |
| `new heap T { … }` / `new heap own p` / `new heap n` | 同上，最后分配堆块 `Obj`；`TrivialCopy` 操作数按位复制，其余须为临时值或 `own` | core/02 §2.2.1 |
| `[N]T { fill: v }` | `v` 求值一次，按位复制 `N` 份（要求 `TrivialCopy`） | core/01 §2.1 |
| `T { v }` 类型构造 | 无损拓宽到 `T` | core/01 §1.2 |

## 6. 序列与字符串（内建 API，只实现 surface/03 与 core/01 写明的部分）

| 操作 | 动态语义 | 出处 |
| :--- | :--- | :--- |
| `v[i]`、`s[i]` | `0 <= i < len` 否则故障 `INDEX_OUT_OF_BOUNDS`（先于访问）；元素按特征三分流：平凡复制、引用计数加一、`UniqueMove` 返回借用位置 `Loc` | core/01 §2 |
| `s[i..j]` | `0 <= i <= j <= len` 否则同名故障；结果为视图 | core/01 §2 |
| `get(i)` / `get_opt(i)` | 越界返回 `BoundsError` / `null` | core/01 §2 |
| `Vec.new()` / `with_capacity(n)` | 新 `Obj` + 空 `Buf` | surface/03 §2 |
| `push(own item)` | **总是重新分配**：新 `Buf` 容量加一，旧元素按位移入，旧 `Buf` 置 `Dropped`（§11） | surface/03 §2 |
| `pop()` | 收缩 `len`，元素移出给调用方；空时 `null` | surface/03 §2 |
| `len()` / `cap()` | 读 | surface/03 §2 |
| `as_slice()` | 视图 `Loc`（当前 `Buf`、`gen`、`[0, len)`） | surface/03 §2 |
| `String.from_str(s)` | 新 `String`，复制字节到新 `Buf` | surface/03 §4 |
| `s.as_str()` / `s.slice(i, n)` | 视图；`slice` 越界返回 `StrError` | surface/03 §4 |
| `s.sub_string(i, n)` | 复制为新 `String` | surface/03 §4 |
| `s.push_str(t)` | 新建 `Buf`（原内容 + `t`），`self` 改指新 `Buf`；旧 `Buf` 引用计数减一（见 §12 G2） | surface/03 §4 |
| `a + b`（`String`） | 新 `String` | surface/03 §4 |
| `len()`、`==`、`hash()` | `==` 按字节比较 | core/01 §3.2；surface/03 §4 |
| `x.to_string()` | 标量转新 `String` | surface/03 §4 |

## 7. 控制流与错误

| 构造 | 动态语义 | 出处 |
| :--- | :--- | :--- |
| `if` / `while` / `match` / `guard` | JS 对应结构；条件中的 `is` 模式按 §2 产生绑定 | next/00 §5 |
| `&&` / `||` | 短路 | core/02 §2.1 |
| `raise e` | 错误值移入返回通道，执行出口析构 | core/04 §4 |
| `expr?` | 错误时按当前函数错误类型返回（`E → AnyError` 保留码与载荷）；`T?` 为 `null` 时返回 `null`；载荷按特征三分流 | core/04 §4；core/01 §6 第 4 条 |
| `x ?? d` / `?? return` / `?? break` / `?? continue` | `null` 时取 `d` 或执行提前中断；载荷三分流 | core/04 §4 |
| `e catch err { … }` / `e catch v` | 就地拦截；`err` 为拥有槽 | core/04 §4 |
| `err is E.V(…)` | 按 64 位复合码匹配并解包载荷 | core/04 §3 |

## 8. 整数与转换

| 构造 | 动态语义 | 出处 |
| :--- | :--- | :--- |
| `+` `-` `*` 一元 `-` | 结果超出宽度 → 故障 `INTEGER_OVERFLOW`（不回绕） | core/01 §1.3 第 1 条 |
| `/` `%` | 除数 0 → `DIVIDE_BY_ZERO`；有符号 `MIN / -1`、`MIN % -1` → `INTEGER_OVERFLOW`；向零取整 | core/01 §1.3 第 2 条 |
| 移位 | 移位量为负或 `>=` 位宽 → `INTEGER_OVERFLOW`；有符号 `>>` 算术右移 | core/01 §1.3 第 3 条 |
| `wrapping_*` / `saturating_*` / `checked_*` | 按名 | core/01 §1.3 第 4 条 |
| `.as<T>()` | 永不故障：整数截断取低位按补码解释；浮点转整向零取整后饱和，NaN 得 0 | core/01 §1.3 第 7 条 |
| `.try_as<T>()` | 不在范围返回错误 | core/01 §1.3 第 8 条 |
| 同符号拓宽 | 自动 | core/01 §1 |
| `isize` / `usize` | 按 64 位处理（§12 G6） | core/01 §1 |

## 9. 闭包

| 构造 | 动态语义 | 出处 |
| :--- | :--- | :--- |
| `fn[x](…)` | 环境中存 `x` 的 `Loc`（只读） | core/02 §4.6 |
| `fn[mut w](…)` | 环境中存 `w` 的 `Loc`（可写） | core/02 §4.6 |
| `fn[copy k](…)` | 构造时复制 `k`（平凡复制或引用计数加一），闭包析构时释放副本 | core/02 §4.6 |
| `fn[k = e](…)` | 初始化式为右值时，借用的是语句级临时（随语句出口析构） | core/02 §4.6 |
| 无捕获 `fn(…)` | 空环境 | core/02 §4.6 |
| 调用闭包 | 经环境中的 `Loc` 访问，照常校验 | — |

## 10. 契约与蓝图测试

| 构造 | 动态语义 | 出处 |
| :--- | :--- | :--- |
| `requires c`（无 `else`） | 入口求值，为假 → 故障 `CONTRACT_VIOLATION` | surface/02 §3；core/04 §7.5 |
| `requires c else E.V` | 为假 → `raise E.V` | surface/02 §3 |
| `ensures c` | 正常返回时求值，`result` 为返回值，`old(e)` 为入口快照（入口按值复制，`UniqueMove` 不能快照，见 §12 G7） | surface/02 §3 |
| `invariant c` | 构造完成时与每个 `pub fn` 调用前后求值 | surface/02 §3 |
| `test "名" { … }` | 按 `-> void!` 函数体执行；`?` 传出的错误或 `assert` 为假即失败；执行结束后检查本测试新分配的对象全部已析构（V2） | surface/02 §2 |
| `assert(c)` | 为假即本测试失败 | surface/02 §2 测试区补充规则 |
| `e => expected` / `e => err(E.V)` | 求值 `e`，与期望比较（`==` 语义见 §12 G4）；错误期望按码匹配 | surface/02 §2；next/00 附录 A `BlueprintTest` |

## 11. 最坏情况实现（计划 §8 Q3）

| 规范留给实现的行为 | 参考执行的选择 | 暴露的问题 |
| :--- | :--- | :--- |
| `Vec` 扩容时机 | 每次 `push` 都重新分配 | 视图、元素位置、`for` 迭代跨 `push` 的悬垂 |
| `String` 的 SSO 与三态 | 不做 SSO，全部按共享缓冲 + 引用计数 | 依赖“短串在栈上”的错误假设 |
| 析构后的存储 | 立即置 `Dropped`，内容清空 | 析构后的任何访问 |
| 栈槽复用 | 槽从不复用，`Moved` 槽保留状态到程序结束 | 读已移交的值 |
| 证明器能否消去检查 | 下标与算术检查全部保留 | 依赖“检查被消去”的越界或溢出 |

## 12. R0 发现的规范缺口与对齐问题（2026-10-28 均按建议采纳）

落地：G1 删除 `builtins.ts` 中三项；G2 写入 surface/03 §4 `push_str` 行；G7 写入 surface/02 §3 `ensures` 条；其余为参考执行的实现口径，不改规范。


| # | 发现 | 证据 | 建议 |
| :-: | :--- | :--- | :--- |
| G1 | C3.1 内建签名表 `builtins.ts` 中有规范未定义的方法：`Vec.iter`、`Vec.map`、`String.from_literal` | surface/03 §2、§4 无对应行 | 参考运行时只实现规范写明的 API；`builtins.ts` 删去这三项，或在 surface/03 补登记。需裁定 |
| G2 | core/01 §3.2 称 `String` 为“不可变拥有型字符串”，surface/03 §4 又有 `push_str(mut self, s: str)` | core/01 §3.2；surface/03 §4 | 解释为“`self` 改指一个新内容的 `String`，旧缓冲区引用计数减一”（对其他共享者不可见）。按此实现，并在 surface/03 该行补一句说明 |
| G3 | 引用计数与泄漏判定：`String` 的 `Buf` 在结束时 `rc > 0` 即泄漏；规范未提 `rc` 与 V2 的关系 | core/01 §3.2 | 按此判定，无需改规范 |
| G4 | 蓝图测试 `e => expected` 的相等语义：MVP 中结构体、枚举的 `==` 依赖 next/01 §1.2 的自动合成（vnext） | next/00 附录 A；next/01 §1.2 | MVP 只比较标量、`String` / `str` / `literal`、无载荷与平凡载荷的变体；其余类型的期望写法登记为“不可执行” |
| G5 | 外部函数（`print` 等）无定义 | M2 计划 §7 Q3 | 按 §3 末行处理为只读桩 |
| G6 | `isize` / `usize` 的位宽随平台 | core/01 §1 | 参考执行固定 64 位 |
| G7 | `ensures` 中 `old(e)` 对 `UniqueMove` 表达式如何快照未定义 | surface/02 §3 | `old(e)` 只接受 `TrivialCopy` / `SharedValue` 表达式；其余登记为规范缺口，请裁定是否补“`old` 只用于可复制值”的规则 |
| G8 | 结构体字段默认值的求值时机与次序未写明 | core/01 §4 | 按“构造时、在省略字段的声明位置求值”实现 |
