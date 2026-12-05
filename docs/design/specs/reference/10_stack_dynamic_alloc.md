# 第 10 章：栈动态分配（Stack Dynamic Allocation）

> **短代号**：`R10` ｜ **所属篇**：第三篇 · 动态存储域与托管堆 ｜ **成熟度**：现行（适用版本：`v0.2`）
> **定位**：栈域的动态尺寸扩展规范——以零新类型构造器的 `new stack [n]T { fill: v }` 表达式产出 `Origin = {LocalFrame}` 的独占可变栈切片 `mut []T`（可单向降级为只读 `[]T`）；帧出口自动回拨（save/restore 织入）与循环迭代级折叠覆盖运行期尺寸临时缓冲场景，逃逸禁令由既有视图公理全覆盖。同步条款现行；`async fn` 挂起点回拨与跨 `.await` 直接规则随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效。
> **引用纪律**：本章为 `new stack` 语义、帧级 save/restore 织入与循环迭代级折叠的权威正文；存储卡片见 [`R07 §2`](./07_storage_classes.md)，视图与 `Origin` 公理见 [`R09 §3`](./09_views_and_origin.md)，语法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. 定位：栈域的动态尺寸扩展

[`R06 §1.1`](./06_memory_model_and_axioms.md) 栈域的常规分配前提是“槽位尺寸编译期可知”。本章承接其中唯一的缺口——**尺寸运行期才知道的帧内临时存储**：

- **单对象**：使用普通栈绑定 `val` / `var`（编译期尺寸已知），本章不涉及；
- **动态尺寸批量临时存储**（大缓冲、变长 scratch、解析工作台）：`new stack [n]T { fill: v }` 产出 **`mut []T`** 独占可变切片视图——分配在线程本地（TLS）线性帧栈 `local_arena` 上（可扩容，§3.1；替代危险的 `alloca` 并防止硬件调用栈溢出），词法寿命、LIFO 死亡、帧私有，与普通栈绑定同权；
- **不是独立存储域**：无域级元数据结构、无运行期清理链、无复位 API；死亡触发为帧返回（§3 织入），位于死亡确定性谱系最左端的词法确定性档位（[`R06 §1.1`](./06_memory_model_and_axioms.md)）。

```jenny
struct Request {
    hint: isize
    body: []u8
}
struct Response {
    code: u8
}
error ProcessError {
    Invalid
}
fn fill_scratch(buf: mut []u8, body: []u8) -> void ! ProcessError {
    if buf.len() > 0 && body.len() > 0 {
        buf[0] = body[0]
    }
    return
}
fn build_response(buf: []u8) -> Response {
    return Response { code: buf[0] }
}
fn process_request(req: Request) -> Response ! ProcessError {
    // 尺寸运行期可知的帧内临时缓冲：零新类型，产物是独占可变切片视图 mut []u8
    val scratch: mut []u8 = new stack [req.hint]u8 { fill: 0 } // Origin(scratch) = {LocalFrame}
    fill_scratch(scratch, req.body)?                          // 已有 mut []u8 独占重借传参（不写 mut）
    return build_response(scratch)                            // scratch 单向降级为只读 []u8，合法
} // <--- 帧出口织入 jn_local_arena_restore(__mark)（§3）
```

---

## 2. `new stack [n]T { fill: v }` 契约

1. **形态**：`new` 表达式的 `stack` 类型头（编译器内建，非库函数；`stack` 为类型上下文关键字）；元素类型 `T`、元素数 `n: isize`（与 `.len()` 返回类型同口径）、填充值 `v`；结果为 **`mut []T`**（16B `{ptr, len}` 独占可变栈视图，`IsView ∧ IsExclusiveView` 为真，可单向降级为只读 `[]T`）。禁止在 `new` 后冗余写 `new stack mut []T`，违者报 `E0105`。长度表达式类型不是 `isize` 时报 `E0345`（`isize` 为平台透明别名，64 位目标上 `i64` 等价放行，`u8` / `u64` / `f64` / `bool` / `str` 均拒绝）。
2. **`Origin`**：$\text{Origin}(\texttt{new stack [n]T}\{\dots\}) = \{\texttt{LocalFrame}\}$——与帧内任何临时对象同源同律，[`R09`](./09_views_and_origin.md) 全部视图公理直接适用。
3. **前置条件**：`n >= 0`；单次分配字节数 `n × size(T)` 不得超过可配置的单次分配上限（安全阀，数值入项目配置，防止外部输入的 `n` 一次耗尽内存）。
4. **容量与失败**：**切片不可扩容**——结果 `mut []T` 定长，需要变长用堆上 `Vec<T>` 或 Arena 切片 `arena []T` / `arena(mut) []T`（[`R11 §6.6`](./11_arena_domain.md)）；**帧栈本身可扩容**（§3.1）。失败只有两种，按 [`R04 §6`](./04_errors_and_effects.md) 分级：内存耗尽为致命级故障 **`OUT_OF_MEMORY`**；`n < 0` 或超过单次分配上限（含 `n × size(T)` 溢出）是尺寸实参错误，为统一可恢复级故障 **`BAD_LENGTH`**（始终检查，Release 不关闭；编译器静态可证明 `0 <= n <=` 上限时可省去检查）。不设签名错误通道。
5. **元素与填充**：
   - 唯一合法操作数是 `[n]T { fill: v }`，填充值 `v` **必写**，按位复制到每个元素；结果类型为 **`mut []T`**（独占可变切片视图，不是定长数组 `[n]T`）；
   - 元素类型限定 **`TrivialCopy(T) ∧ ¬IsView(T)`**：元素不得需要析构，也不得是视图或含视图的聚合（若允许视图元素按位复制，结果 `Origin` 仅记录 `{LocalFrame}` 会丢失 `fill` 表达式携带的外部视图源，导致源销毁后仍可经元素产生 UAF）；
   - **求值次序**：先求值 `n` 一次，再求值 `v` 一次，随后检查 `n >= 0` 与上限，最后按位填充；
   - **分组括号透明与诊断**：操作数外加分组括号不改变判定（`new stack ([n]u8 { fill: 0 })` 合法，[`R01 §2.7`](./01_declarations_expressions_and_control_flow.md)）。非数组操作数（如 `new stack Packet { … }`、`new stack i64 { 1 }`）或逐元素列表（如 `new stack [n]u8 { 1, 2 }`）报 `E0309_NEW_STACK_REQUIRES_FILL_ARRAY`（单对象改用 `val` / `var`）；元素需要析构或含视图报 `E0310_NEW_STACK_ELEMENT_NOT_PLAIN`；长度为编译期常量（如 `new stack [256]u8 { fill: 0 }`）报警告 `W0303_NEW_STACK_CONSTANT_LENGTH`，提示改写为定长栈数组 `var buf = [256]u8 { fill: 0 }`；
   - **动态长度唯一合法位置**：其他位置的 `[N]T` 数组构造均要求编译期常量长度（[`R02 §2.1`](./02_type_system.md)）；
   - **`drop` 禁令**：对 `new stack` 产出的切片 `s` 执行 `drop s` 报 `E0221`——视图不拥有内存，栈数组在帧出口自动回拨，不可提前释放。
6. **变异纪律**：返回切片本身为独占可变切片 `mut []T`（`val scratch = new stack [n]u8 { fill: 0 }` 即可写元素、调用 `swap` / `slice_mut` / `split_at_mut` 及传入 `mut []T` 形参；仅重绑切片游标本身时才需 `var`），遵循 [`R09 §3.1`](./09_views_and_origin.md) 的 `Origin` + `Loan` 双轨借用纪律。

---

## 3. save/restore 织入机制

### 3.1 帧级织入

1. **物理载体**：每 OS 线程维护一条 TLS 线性帧栈 `local_arena`；分配为碰撞推指针（3 条指令，**目标值（待实测）**）：
   - **可扩容帧栈**：64 位目标保留大段虚拟地址空间、按需提交物理页；32 位目标虚拟地址空间有限，按页追加，帧出口回拨时释放标记之后追加的页，并保留一页备用以避免在页边界反复申请释放；保留容量、页大小与备用策略属实现期实测参数。
2. **入口织入**：编译器检测到函数体含 `new stack` 时，在函数入口织入 `__mark = jn_local_arena_save()`。
3. **出口织入**：全部退出边（`return` / `?` / 分支汇合）织入 `jn_local_arena_restore(__mark)`——整帧回拨，零逐对象释放指令（追加页的释放见第 1 条）；子函数各自织入嵌套 `__mark_child`，返回时回拨，不破坏父帧水位（LIFO 天然嵌套）。
4. **`async fn` 的标记区间不得包含挂起点**（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 并发与纤程生效，当前受 `E0109` 门禁*）：挂起期间同线程上其他纤程继续使用 `local_arena`，且 `StrandSerial` 纤程恢复时可能位于另一 OS 线程；若延迟至函数出口才回拨，会把线程 1 的水位写回线程 2 的 `local_arena`。因此编译器在每个 `.await` **之前**回拨到本函数标记（此时不可能存在存活的 `new stack` 视图，§5.1），恢复后再重新取标记；同步函数不受影响。

### 3.2 零逐元素析构

由于 `new stack` 元素类型在编译期严格限定为 `TrivialCopy(T) ∧ ¬IsView(T)`（§2 第 5 条），非平凡或含视图元素在编译期即由 `E0310_NEW_STACK_ELEMENT_NOT_PLAIN` 拒绝。合法程序中不可能出现 `NeedsDrop(T)` 元素，因此帧出口 `jn_local_arena_restore(__mark)` 恒为零逐元素析构指令。

---

## 4. 循环迭代级折叠

循环体内的 `new stack` 产物从未赋给循环外变量时（静态可判——外层赋值本身即违反视图公理，§5），编译器自动在**迭代入口**织入 `__loop_mark`，并在 `continue` / `break` / `return` / `?` 全部出边回拨。

由此，循环内临时分配的内存峰值等于**单次迭代峰值**而非迭代次数累计峰值，长循环不会撑爆帧栈容量。

---

## 5. `Origin = {LocalFrame}` 与视图公理覆盖论证

`new stack` 的逃逸安全全部由 [`R09 §3`](./09_views_and_origin.md) 既有视图封锁公理与下述跨 `.await` 直接规则覆盖，无需单独立法新增逃逸错误码：

| 逃逸场景 | 覆盖规则 | 论证 |
| :--- | :--- | :--- |
| `return` 给调用方 | `E0207` 返回视图溯源（[`R09 §3.3`](./09_views_and_origin.md)） | `{LocalFrame}` 源在帧出口死亡；将源限于当前帧局部的视图返回给更长寿调用方由 `E0207` 静态拒绝 |
| 赋给外层 / 循环外变量、写入外部容器 | `E0203` 寿命比较禁令（[`R09 §3.1`](./09_views_and_origin.md)） | 外层变量与堆容器寿命超过当前帧或当前迭代，将视图驻留于比源更长寿的位置由 `E0203` 静态拒绝 |
| `own` 移交外部容器 | `E0203` + 范畴事实 | 切片视图是借用值，无所有权移交语义 |
| 跨 `.await` 挂起点存活 | **直接规则**：`Origin` 含 `LocalFrame` 的视图不得跨 `.await` 存活，`E0203`（§5.1） | 见 §5.1（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*） |

### 5.1 跨 `.await` 直接规则（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*）

**规则**（*随 `v0.4` 并发与纤程生效，当前受 `E0109` 门禁*）：`Origin` 含 `LocalFrame`（来自 `new stack`）的视图不得跨 `.await` 挂起点存活，违者报 `E0203`。配套挂起点前水位回拨织入见 §3.1 第 4 条。

**安全论证**：`new stack` 内存驻留在 OS 线程的 TLS `local_arena` 上，而非函数异步状态机帧 `<Fn>_Frame` 内部。跨 `.await` 存活的局部变量会打包进 `<Fn>_Frame`（[`C01 §1.2`](../candidate/01_concurrency_and_fiber.md)、[`C01 §1.6`](../candidate/01_concurrency_and_fiber.md)），其寿命超过当前物理栈帧水位；挂起期间（a）纤程可能迁移到其他 OS 线程，导致原 TLS `local_arena` 指针失效，（b）当前物理栈帧链可能已返回并回拨水位，导致指向已回收区间。因此将其定为直接静态规则并以 `E0203` 拦截。

---

## 6. 线程亲和

- **帧私有，同栈域**：`local_arena` 为 OS 线程 TLS，分配产物是帧绑定视图，与 [`R06 §1.1`](./06_memory_model_and_axioms.md) 栈域同一亲和档位——帧私有，天然 `!Send`（借用可否跨线程传址受 `Send` / `Sync` 规则约束）；
- **视图 `Send` / `Sync` 判定**：切片视图 `[]T` 与 `mut []T` 的 `Send` / `Sync` 封闭判定见 [`R06 §6.1`](./06_memory_model_and_axioms.md)；`new stack` 视图另受 §5.1 跨 `.await` 直接规则约束。
