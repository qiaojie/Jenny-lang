# 释放写法统一提案：`drop x` 语句

> **状态**：**已拍板**（2026-10-24，见 §7）；待实施。实施前不改现行规范与编译器。
> **动因**：释放侧的写法与语义不统一——`drop` 既是用户析构钩子 `pub fn drop(own self)` 又是调用方的 `x.drop()`，定义了钩子后 `x.drop()` 跑完整合成析构还是只跑钩子体未定义；同一个 `drop` 对唯一所有权值是“销毁”、对共享值只能是“放掉一份引用”，规范未写明；`gc T` / `shared` / guard 的显式释放无规定；句柄 `h.release()` 实为“所有副本一起失效”，与引用计数语境下 `release` = “计数减 1”的习惯相反；对无可释放内容的值（`arena T`、`handle T`、切片、`raw T`）写 `drop` 的行为未定义。
> **关联**：[`./new_expression_proposal.md`](./new_expression_proposal.md)（创建侧 `new`，本提案为对称的释放侧）；[`./declared_type_visibility_proposal.md`](./declared_type_visibility_proposal.md)。
> **A/B/C 取舍**：偏 A——一条定义覆盖全部可释放类型，模型不必按类型记不同的释放动作；B 不变（析构钩子不可直接调用，杜绝二次析构）；C 无关。

---

## 1. 核心定义

**`drop x` 等于在此处提前执行 `x` 的作用域出口动作**；之后 σ(x) = Moved，作用域出口不再重复。

```jenny
val p = new heap Packet { id: 1, ttl: 64 }
...
drop p            // 析构 pointee 并释放堆壳；此后 p 不可再用
```

释放后发生什么由类型决定，`drop` 本身只表示“这个值我不要了”（与 Rust `drop` 语义一致，见 §6）：

| 类型 | `drop x` 的效果 |
| :--- | :--- |
| 栈值（`NeedsDrop`）、`Vec`、`SlotBuf` | 完整合成析构：先执行用户 `drop` 钩子体，再按声明逆序析构剩余 `NeedsDrop` 字段 / 元素（core/02 §3.2 两阶段） |
| `heap T` | 同上，并释放堆壳（core/02 §2.5 第 5 条“消费式解壳”） |
| `String` | 引用计数减 1，归零才释放 |
| `gc T` | 放掉这个词法根（`root_rc--`）；对象可能当场级联释放（无根且单父树），也可能由其他根 / 父槽位继续持有，或留给 GC |
| `shared(mode) T` | `strong_rc--`；归零析构 `T`，`strong_rc` 与 `weak_rc` 皆归零才释放整块 |
| `shared(mode, weak) T` | `weak_rc--` |
| guard（`borrow T` / `borrow(mut) T`） | 提前解锁（读计数 −1 / 写锁复位） |
| `BumpArena` | 整域销毁：第 0 步存活标志失效，再按三步析构序（next/04 §2） |

## 2. 文法

```ebnf
DropStmt = "drop" , Ident ;
```

- **`drop` 为上下文关键字**：仅在语句开头且后随标识符时生效（与 `new`、`heap`、`weak`、`c` 同理，AGENTS.md §4 第 11 条）；其他位置 `drop` 仍可作普通标识符。
- **操作数只能是局部绑定名**（含 `self`，限 `own self` 方法内）。字段、元组组件、数组元素是结构性活位置，单独释放会留下空洞，按 core/02 §3.3 报 `E0214`；要提前释放字段，在 `drop` 钩子体外不允许，需整体释放宿主或改用 `T?` 字段配合 `.take()`。
- **所有权前提沿用 core/02**：只能 `drop` 自己拥有且处于 `Alive` 的绑定。默认只读形参、`mut` 形参不拥有值，`drop` 报现有的所有权诊断；冻结中的宿主报 `E0202`；已 Moved 的绑定报 `E0201`。

## 3. 析构钩子不可直接调用

- 用户定义的 `pub fn drop(own self) -> void` 仅作为析构钩子，由编译器在作用域出口与 `drop x` 处调用。
- **直接调用 `x.drop()` 报错** `E0117_DIRECT_DROP_HOOK_CALL`，fix_recipe：改写 `drop x`。理由：直接调用只会执行钩子体，剩余字段不析构（泄漏），且绕过 σ 状态迁移可能导致二次析构（Rust 同类规则 E0040）。
- 搜 `new ` 可找到全部创建，搜 `drop ` 可找到全部提前释放。

## 4. 无可释放内容的值：报错并指向正确写法

`E0116_DROP_NOTHING_TO_RELEASE`：对 `TrivialCopy` 值或视图写 `drop` 没有任何效果，基本都是误以为能释放背后的对象，故报错：

| 写法 | 诊断提示 |
| :--- | :--- |
| `drop h`（`handle T`） | 要让句柄指向的对象失效，写 `h.invalidate()` |
| `drop n`（`arena T` / `arena('a) T`） | arena 内对象随整个 arena 释放；要提前释放，`drop` 拥有它的 `BumpArena` |
| `drop s`（`new stack` 产出的切片、其他视图） | 视图不拥有内存；`new stack` 数组在帧出口自动回拨，不能提前释放 |
| `drop p`（`raw T`） | 外来内存由 C 侧释放：在 `mask [Unsafe]` 内调用对应的 free |
| `drop w`（`gc(weak) T`） | 弱引用不持有对象，无需释放 |
| `drop n`（标量、纯标量 struct） | 平凡值无需释放 |

## 5. 句柄失效：`h.release()` 改名为 `h.invalidate()`

- 语义不变（next/05 §2.2，🔬 附录 A-1 / A-3 仍待拍板）：只做 gen++ 逻辑失效，**所有副本一起失效**，槽位入同类型 freelist，物理回收延迟到池销毁。
- 改名理由：`release` 在引用计数语境中指“计数减 1”，与“全体失效”相反；`invalidate` 准确描述逻辑失效且不暗示内存当场归还。
- 保留方法形态而不用 `drop`：它作用于池中对象，而非结束某个绑定的所有权；句柄本身是 `TrivialCopy`，`drop h` 按 §4 报错。
- 相关诊断名（`HANDLE_STALE_RELEASE` 等，next/05 §2.2）随之改为 `HANDLE_STALE_INVALIDATE` 或统一的 invalid-handle 定名，码族仍留 vNext 定夺。

### 5.1 取出类方法不属释放

`opt.take()`、`buf.take(idx)`、`v.pop()` 把值取出交给调用方，取出的值随后按其绑定的作用域规则释放。保留原名，规范中明确划归“取出”，与释放区分。

## 6. 命名依据

| 语言 | 动词 | 释放的是什么 | 不采用的原因 |
| :--- | :--- | :--- | :--- |
| C++ | `delete` | 唯一所有者的堆内存（与 `new` 配对） | 暗示内存被释放；对 `gc T` / `shared` / `String` 只是放掉引用，对 guard 是解锁，只对 `heap T` 成立 |
| C# | `Dispose` | GC 之外的非内存资源；对象仍存活（僵尸态） | 暗示“对象还在、只是关闭”，与 Jenny 的 Moved 状态冲突 |
| Rust | `drop` | 所有权：值离开，后果由类型决定（`Box` 释放、`Rc` 减计数、`MutexGuard` 解锁） | 采用。与 Jenny 资源模型一致；钩子不可直接调用的规则也相同；模型对其语义有稳定预期 |

Jenny 与 Rust 的差别只在形态：用语句 `drop x` 而非函数 `drop(x)`，以与 `new` 对称、便于搜索。

## 7. 拍板结论（2026-10-24，用户裁定）

> 用户原话：“好的，三条都按你的建议来”。

1. **显式释放写成语句 `drop x`**，定义为“提前执行作用域出口动作”；用户 `drop` 钩子不可直接调用，`x.drop()` 报错（§3）。
2. **句柄 `h.release()` 改名为 `h.invalidate()`**（§5）。
3. **对无可释放内容的值写 `drop` 报错**，提示指向正确写法（§4）。

## 8. 影响面与实施

| 对象 | 改动 |
| :--- | :--- |
| next/00 | 附录 A 增 `DropStmt`；§1.2 上下文关键字段落增 `drop` |
| core/02 | §2.5 第 5 条、§3.2 末条改为 `drop x` 与钩子不可直接调用；示例 `p.drop()` → `drop p` |
| core/00 | §3.2 矩阵“计数机制”列与 §1 域表中 `take` / `release` 措辞；§9.2 释放写法 |
| surface/03 | §1.1 “`p.drop()` 提前销毁” → `drop p`；新增“释放与取出”小节汇总 §1 / §4 / §5.1 |
| next/03 | `gc T` 的 `drop` 语义（§1 表）写入生命周期章节 |
| next/02 | `shared` / 弱引用的 `drop` 语义写入 §6 |
| next/04 | §2 `BumpArena` 显式 `drop`；`v.drop()` 容器提前释放措辞 |
| next/05 | `release` → `invalidate`（§2.2、附录 A、诊断名）；guard 的 `drop` 语义写入 §4 |
| 编译器 | `DropStmt` 解析与 σ 迁移（与作用域出口共用析构织入）；`E0116` / `E0117`；ownership_checker 现有 `.drop()` 处理改为语句 |
| 语料 | 编译器测试语料 5 处 `.drop()`；seed_10 无 |

**码号**：`E0116_DROP_NOTHING_TO_RELEASE`、`E0117_DIRECT_DROP_HOOK_CALL`，已核对未被占用（`E0110`–`E0115` 已由路径分隔符、声明处类型可见、`new stack` 预留），随诊断码注册表（审计 🟠-1）一并登记。

**时序**：与路径分隔符统一、`new` 表达式、声明处类型可见合并为同一迁移切片（建议，见 [`./new_expression_proposal.md`](./new_expression_proposal.md) §7 第 6 条）。
