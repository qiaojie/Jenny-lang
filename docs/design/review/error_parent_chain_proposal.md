# 提案：具名错误的 parent 异常链

> **状态**：提案。未改 [`../mvp/specs/core/04_errors_and_effects.md`](../archive/v0.2-working-specs/specs/core/04_errors_and_effects.md)。未拍板前不进规范。
> **日期**：2026-10-22。
> **对照**：core/04 §1–§2、§4；core/02 的 `*T` 独占与 `own` 移交。旧卷 `ErrorTrace` 是调用栈环，不是本提案。

## 1. 需求

在模块边界把下层错误收敛成一个具名业务错误，避免签名上的错误组合爆炸。下层错误放进这个业务错误的 `parent`，沿链还能看见原因。边界函数既然已经把所有失败都捕获并打进 `OrderError`，签名里就只写 `OrderError`。

```jenny
pub error OrderError {
    Rejected { reason: i64, parent: AnyError },
}

pub fn place(store: Store) -> Order ! OrderError {
    val ticket = store.reserve() catch err {
        raise OrderError.Rejected { reason: 1, parent: own err }
    }
    return Order { ticket: ticket }
}
```

`store.reserve` 可以是 `! IoError`，也可以是 `! (IoError | DbError | ParseError)`。这些类型都不出现在 `place` 的签名里。调用方只处理 `OrderError`。下层再增加一种错误，改的是 `place` 内部的捕获，不是 `place` 的签名，也不是更上层的签名。

这就是链要解决的问题。若边界诚实列出每一层，签名会变成 `OrderError | IoError | DbError | ...`，底层每加一个错误，整条公开签名跟着改。现行 core/04 的领域层写成 `T ! (BizError | AnyError)`，用 `?` 把没列出的错误截断进 `AnyError`，签名不再列举下层，但边界上仍留着开放的 `AnyError`，而且截断不留下「这一层把它改判成哪个业务错误」。parent 链让边界收成一个封闭的具名错误，原因留在载荷里。

`?` 不负责这次收敛。`place` 的错误类型只有 `OrderError` 时，`reserve()?` 是类型错误：`IoError` 不是 `OrderError`，`?` 不分配节点，也不自动包一层。收敛必须写 `catch`，再 `raise ... parent: own err`。同一具名错误沿调用栈继续传播时，`?` 仍可用，例如上层签名也是 `! OrderError` 时，`place()?` 通过。

## 2. 为什么不能把 parent 按值放进现有载荷

具名错误和 `AnyError` 都是 16 字节 `{ code: u64, payload: i64 }`。MVP 载荷 ≤ 8 字节，超出报 `E0217`。`AnyError` 本身是 16 字节，作为字段按值放进载荷，就是今天的反例 `Context { msg: String }` 那一类。

视图不能进载荷（`E0203`）。`parent` 必须是拥有的错误值，不能是借来的 `str` 或指向捕获栈帧的视图。捕获结束后底层错误还要活在链上。

旧卷的纤程暂存环（Tier-2）和 `ErrorTrace`（调用栈环）都是 deferred。本提案不恢复它们。`ErrorTrace` 回答「哪一行抛的」，`parent` 回答「哪一个错误被哪一个业务错误包住」。两件事以后可以在 `format` 里一起打印，本提案不依赖轨迹环。

## 3. 提案

### 3.1 语法

变体里至多一个字段名为 `parent`，类型是 `AnyError` 或某个具名 `error`。`AnyError` 能接住任意底层错误，具体 `error` 类型是更窄的链。

```jenny
pub error OrderError {
    Rejected { reason: i64, parent: AnyError },
    Closed,
}
```

没有 `parent` 的变体与今天完全一样。

抛出时 parent 必须 `own`。底层错误是 `UniqueMove`（载荷里可能有 `*T`），按现行 `E0211` 不能隐式复制。

```jenny
raise OrderError.Rejected { reason: 1, parent: own err }
```

### 3.2 物理布局

寄存器布局不变，仍是 16 字节双寄存器。`E -> AnyError` 仍是零指令。

- 无 `parent` 的变体：标量照旧打进 `payload: i64`。标量合计超过 8 字节仍是 `E0217`。
- 有 `parent` 的变体：`payload` 是一枚独占指针 `*ErrorNode`（8 字节，落在 Tier-1 里）。节点持有两样东西：不超过 8 字节的兄弟标量，以及按值存放的 parent 错误（16 字节）。parent 自己的 `payload` 若又是一枚节点指针，链就接到下一层。

节点只在这条 `raise ... parent: own err` 上分配一次。之后 `?`、向上转型、再次原样 `raise err` 都只移交这 16 字节，不再分配。

兄弟标量仍受 8 字节限制。不允许借 `parent` 把 `String` 或视图带进错误。

### 3.3 所有权

链是一棵独占树，当前这枚错误值是唯一的根。

- `parent: own err` 把捕获到的错误移进节点。捕获绑定立刻 `Moved`。`catch` 出口不再析构这份已经被移走的错误。这和 core/04 §2.3「own 移入载荷后，捕获方不再析构」是同一条；消费型模式要把被匹配值标成 `Moved` 的那句补上之后，这里才能落严。
- 匹配 `if err is OrderError.Rejected(reason, parent)`：`parent` 是借用绑定，宿主是 `err`。只读看下一层，不能把链拆走。
- `if err is OrderError.Rejected(reason, own parent)`：消耗整枚外层错误，外层绑定 `Moved`，`parent` 成为新的根。不支持「外层还活着、只把 parent 掏空」。那是活对象上拆 `UniqueMove` 字段，和推演里的字段移交禁令同一类。
- 提供 `fn into_parent(own self) -> AnyError`：消耗外层，返回 parent，外层标量随外层析构。不提供按值返回 parent 的只读方法。只读方法若返回 16 字节错误值，会复制其中的载荷指针，变成第二个所有者。

循环构不出来。parent 在新错误构造之前就已经存在，新错误不能成为自己的 parent。不需要 GC，也不需要环检测。

### 3.4 析构与传播

`catch` 处理完且没有再 `raise`、也没有 `own` 走 parent 时，`drop_payload_fn` 释放节点，并沿 parent 递归析构。节点里的 `*T` 载荷仍按现行规则释放。

`?` 不自动包一层，也不分配节点。它只传播签名里已经有的错误类型。签名是 `! OrderError` 时，下层别的错误不能靠 `?` 漏出去。现行「签名里写了 `AnyError` 时，`?` 把其余错误零指令截断进去」仍然有效；那种函数是故意不在这一层收敛。要在边界收成一个具名错误，必须 `catch` 再 `raise ... parent: own err`。

热路径因此仍是零堆分配。分配只发生在业务层显式改判的那一次。`AllocNative` 按现行 effect 模型只作为这次 `raise` 的推导事实出现，不进 `.jni` 签名，也不新增 effect 关键字。

### 3.5 阅读链

`format()` 沿 parent 打印每一层的变体名和该层标量。精确文案另定，链的顺序是从外到内：先业务错误，再 parent，直到没有 parent 的那一层。

向下还原不用新语法。parent 的 `code` 原样保存：

```jenny
pub fn confirm(store: Store) -> Receipt ! OrderError {
    val order = place(store) catch err {
        if err is OrderError.Rejected(reason, parent) {
            if parent is IoError.TimedOut(ms) {
                return Receipt.unavailable()
            }
        }
        raise err
    }
    return Receipt.ready(own order)
}
```

`confirm` 的签名仍然只有 `OrderError`。`IoError` 出现在函数体的模式里，是调用方主动向下看一层，不把 `IoError` 写回签名。不看 parent 的上层只写 `place()?`，下层错误种类的增减改不到它。

## 4. 明确不做什么

- 不把 16 字节错误 ABI 加宽成「每枚错误都带 parent 槽」。没有链的错误不付这 8 字节，也不多占一个寄存器。
- 不把 parent 放进纤程暂存环，不恢复 Tier-2。
- 不把本提案当成 `ErrorTrace`。调用栈环仍按 core/04 附录 B 的前置条件另议。
- 不让 `?` 隐式分配包装节点，也不让 `?` 把下层错误自动改判成边界上的具名错误。
- 不在已经完成收敛的边界签名上再加 `| AnyError` 或下层错误的并集。`AnyError` 只留在故意不收敛的函数上。
- 不引入托管指针。节点是普通 `*T`，随错误值独占持有。

## 5. 正反例

```jenny
pub error IoError { TimedOut(ms: i64), Failed { ptr: *Packet } }
pub error OrderError { Rejected { reason: i64, parent: AnyError } }

fn reserve(store: Store) -> Ticket ! IoError { ... }

fn place(store: Store) -> Order ! OrderError {
    val ticket = reserve(store) catch err {
        raise OrderError.Rejected { reason: 1, parent: own err }
    }
    return Order { ticket: ticket }
}
```

| 写法 | 结果 |
| :--- | :--- |
| 上例 `place` | 通过。签名只有 `OrderError`。节点在 `raise` 时分配一次，`IoError` 移进 parent |
| `fn place(...) -> Order ! OrderError { reserve()? }` | 拒绝。`IoError` 不在签名里，`?` 不自动包 parent |
| `fn place(...) -> Order ! (OrderError \| IoError \| DbError)` | 合法但不是这条边界。下层每加一种错误，公开签名都要改 |
| `Rejected { reason: i64 }`，不用 parent | 通过。与今天的 Tier-1 相同，不分配 |
| `Rejected { parent: AnyError, note: String }` | 拒绝，`E0217`。兄弟标量仍 ≤ 8 字节 |
| `Rejected { parent: str }` | 拒绝。`parent` 的类型必须是 `error` 或 `AnyError`；`str` 另触 `E0203` |
| `raise OrderError.Rejected { reason: 1, parent: err }` | 拒绝，`E0211`。parent 必须 `own` |
| 同一变体两个 `parent` 或两个错误类型字段 | 拒绝。一变体一条链 |
| `if err is OrderError.Rejected(reason, own parent)` 之后再析构原 `err` | 禁止。外层已 `Moved`，链只由 `parent` 持有 |

## 6. 开放点

1. 字段名是否写死为 `parent`。本提案写死。别的名字不当作链。
2. `into_parent(own self)` 是否进编译器合成方法。本提案建议进。只读场景走 `is` 借用，不另加返回拥有值的 `.parent()`。
3. `format()` 的具体文案。本提案只定「从外到内、每层变体名加该层标量」。

拍板后再改 core/04。本文件不改规范。
