# 纸面推演 01 第二轮评审：16B 四态 `String` 交叉场景 (`Memory Model Dry-Run Round 2 — Review 1`)

> **评审对象**：[`01_memory_model_dry_run_round2.md`](./01_memory_model_dry_run_round2.md)（下称“推演稿”）
> **对照**：
> * [`01_memory_model_remediation.md`](./01_memory_model_remediation.md)（第一轮 `PATCH-01`～`PATCH-11`，历史修复稿）
> * [`../specs/01_memory_and_ownership.md`](../specs/01_memory_and_ownership.md)（分卷 01）
> * [`../specs/02_types_and_adt.md`](../specs/02_types_and_adt.md)（分卷 02 §2.2）
> * [`../specs/05_errors_and_effects.md`](../specs/05_errors_and_effects.md)（分卷 05，错误载荷）
> * [`../specs/16_immix_gc_and_managed_heap_architecture.md`](../specs/16_immix_gc_and_managed_heap_architecture.md)（分卷 16）
> * [`../specs/JENNY_FORMAL_SPEC_v2.0.md`](../specs/JENNY_FORMAL_SPEC_v2.0.md)（形式化规范 §3.4、§4.1～§4.4、§8 ABI 表、§9 诊断表）
>
> **评审日期**：2026-10-20
> **评审结论**：七个场景应当留作回归测试。第 0 节“新揪出 7 个规范尚未闭合的二阶漏洞”这个定性过强——其中六条修补的**主体条文已经写进现行规范**。真正还开着、而且有的已经随补丁落盘的口只有少数几处：借用形参的传递 ABI 自相矛盾、`relaxed` 读到 `rc == 1` 就 `free` 的快路径在 C 内存模型下不健全、三步覆写在右值消费了左值时会双重释放。推演稿另有三处事实错误（字面量标签、`StringBuf` 归类、`E0215` 触发条件被写窄）。本评审只记录判定，不改规范、不改推演稿。

---

## 1. 七项判定

| 编号 | 判定 | 现行规范里已经写下的 | 还要改的 |
| :--- | :--- | :--- | :--- |
| **R2-GAP-1** `SharedValue` | ✅ 特征格成立，已入 §3.4 | `String` 与 `^U` 是 `SharedValue`：`val y = x` 织入 `retain`，`own x` 零 RC 移交并置 `Moved`，默认借用 0 RC。`NeedsDrop = SharedValue ∨ UniqueMove`。`^T` 同时是 `SharedValue` 与 `GcTrace`。含 `*T` 字段的结构体落到 `UniqueMove`。 | 场景 1.1 的字面量标签是错的，见 §4.1。推演稿把特征格写成四元组，漏了已经存在的第五个谓词 `GcTrace`。 |
| **R2-GAP-2** 非视图绑定重置 `Origin` | ✅ 具名绑定的公理成立，已入 §4.3 | 跨调用的 `Origin` 传导只在 `IsView(τ_ret)` 时发生。`val sub: String = s.sub_string(...)` 重置为 `Origin(sub) = {sub}`，`return sub.as_str()` 报 `E0207`。`AllowedParams` 排除 `Own ∧ ¬IsView`，因此 `own s: String` 与 `own buf: StringBuf` 一样不能当视图源。 | `return s.sub_string(0, 5)!.as_str()` 这种未命名临时对象，条文的例子写成了调用实参，见 §6.1。场景 2.1 的“合法”依赖指针 ABI，见 §2.1。 |
| **R2-GAP-3** 未 Spill 的 `Vec<String>` | ✅ 泄漏判断成立，细则已入 §5.2.4 / §4.4.2 | `NeedsDrop` 元素在容器**创建时**就挂 `JnArenaCleanupNode`，析构走 `[0..len)`。`TrivialCopy` 元素（`Vec<i64>`）只在首次 Spill 时挂节点。`Vec.drop` 把 `heap_data_ptr` 置空，`BumpArena_drop` 跳过空槽。 | 推演稿把 `StringBuf` 写成 `TrivialCopy`，见 §4.2。分卷 01 §5.2 **总表**仍写“16B 清理节点”和“仅 `*U` / `^U` / 自定义 `drop`”，见 §5.1。 |
| **R2-GAP-4** `rc` 必须原子 | ⚠️ 方向成立，**落盘的快路径不健全** | `JnStrHeapHdr.rc` 与 `hash_cache` 是 `_Atomic uint32_t`。`String` 为 `Send + Sync`。`^T` 的 `root_rc` 保持非原子（堆是线程私有的）。 | `atomic_load(relaxed) == 1` 然后直接 `free` 没有与另一持有者的 `release` 同步，见 §2.2。 |
| **R2-GAP-5** `^T` 内 SSO 视图 | ✅ 与 `E0215` 正文一致 | 判定键是 `Origin(v)` 里是否有 `GcTrace` 变量。`cfg.name.as_str()` 的源是 `cfg`。先 `val local_s = cfg.name` 再 `local_s.as_str()`，源变成栈上的 `String`（`¬GcTrace(String)`），四种标签都安全：SSO 字节在栈上，`0b01`/`0b11` 指向不可移动的 RC 堆，`0b00` 指向 `.rodata`。 | §9 诊断表那一行写成“长文本 `String`”，与正文相反，见 §5.2。推演稿 §6 把触发条件收成“顶层类型是 `^T`”，比 `GcTrace` 窄，见 §4.3。 |
| **R2-GAP-6** 自赋值覆写 | ⚠️ 对借用右值成立，对消费右值不成立 | 非消费右值（`s = s.sub_string(...)`）必须先把右值算完（含 `rc++` 或 SSO 字节拷贝），再释放旧左值，再写入。`hdr_offset = 8 + 5 = 13` 与“负载从 `hdr + 8` 起、`0b11` 用 `ptr - hdr_offset` 找回母块”一致。 | `s = own s`、`s = f(own s)` 若仍执行第二步 `drop`，会把已经移交的同一块再释放一次，见 §3。 |
| **R2-GAP-7** 无隐式 `\0` | ✅ 结论成立，已入 §2.2 | `str`、满载 15B SSO、`0b11` 子串都按 `len` 定界。过 C FFI 走 `CStr` / `CString`：拒绝内部 NUL，并在副本末尾补 `\0`。 | 场景 5.1 的第一个例子是字面量，物理标签是 `0b00`，见 §4.1。 |

计数可以留在回归里的：场景 1.1 在 **`String.from_str` 堆母串**前提下，`rc` 走 `1 → 2 →（own，保持 2）→ 3 → 4`，再按声明逆序 `4 → 3 → 2 → 1 → 0` 释放，`s3` 因 `Moved` 跳过。`UserCard { i64, String }` 是 `SharedValue`，隐式 `val card2 = card1` 合法。场景 1.2 第一次覆写结束时是 `rc = 1` 的 `0b11`；第二次 `len = 10` 拷进 SSO 后母块归零。这两段算术本身没问题，前提是左值在右值求值期间仍是那块堆内存的所有者，并且右值没有 `own` 走左值。

---

## 2. 已经写进规范、但按原文实现仍不健全的两条

### 2.1 借用形参 `s: String` 的传递 ABI 有两套说法

场景 2.1 把 `prefix_view` 标成合法，理由是 C ABI 传 `const JnString*`，SSO 的 `inline_bytes` 留在**调用方**栈槽里，返回的 `str` 在调用返回后仍然指向那块槽。

同一套规范里还有另一句：

* 分卷 02 §2.2 开篇：`String` “100% 通过两个 64 位寄存器（或单条 128-bit SIMD 寄存器）**传参与返回**”。
* 同节切片条款，以及形式化规范 §4.1 第 1 行、分卷 01 §6.3 阶段②：默认只读借用 `s: String` 传 `const JnString*`，大结构体同样走只读指针。

若借用真的按 16 字节进寄存器，被调函数会把 SSO 字节拷进自己的栈槽或返回值临时区。`return s.slice(0, 4)` 的 `Origin` 是借用形参，`E0207` 会放行，调用方拿到的 `str` 却指向已经弹出的被调帧。这是悬垂，而且类型检查认为它合法。

`own` 形参和**拥有型返回值**按 16 字节双寄存器传递是成立的：返回的 SSO 落在调用方的返回槽里。借用和 `mut` 借用必须传指针，SSO 切片才能在返回后仍指向调用方的那个 `String` 槽。

建议把分卷 02 §2.2 开篇改成三句，并让形式化规范 §8 的 `String` 行引用这三句：

1. 只读借用 `s: String` 传 `const JnString*`，可变借用 `mut s: String` 传 `JnString*`。
2. `own s: String` 与函数返回的 `String` 以两个 64 位寄存器（或一个 128 位寄存器）按值传递。
3. `0b11` 释放时释放的是 `ptr - hdr_offset` 处的 `JnStrHeapHdr`，不是子串指针本身。`0b00` 与 `0b10` 的 `release` 是空操作。

在这三句落盘之前，场景 2.1 的“合法”只在指针 ABI 下成立。

### 2.2 `relaxed` 观察到 `rc == 1` 然后 `free`，没有取得同步

分卷 02 §2.2 与推演稿 `R2-PATCH-4` 写的是：

```c
if (atomic_load_explicit(&hdr->rc, memory_order_relaxed) == 1) {
    free(hdr);
    return;
}
atomic_fetch_sub_explicit(&hdr->rc, 1, memory_order_acq_rel);
```

“读到 1 就是全宇宙唯一持有者”这个前提不成立。`rc == 1` 同样出现在“曾经共享，兄弟刚刚用 `fetch_sub(release)` 从 2 减到 1”的修改序上。兄弟在那次 `release` 之前写入的 `hash_cache`（以及任何排在该 `release` 之前的负载访问）要能 happens-before 这次 `free`，释放线程必须用一次 **acquire** 读到那次 `release`。`memory_order_relaxed` 的加载即使观察到了数值 1，也不与对方的 `release` 同步。随后 `free` 非原子地碰这块内存，与兄弟的释放前写入构成数据竞争。

另一条必要、但补上之后仍挡不住上面这个窗口的约定是发布顺序：跨线程交出 `SharedValue` 时，要么先 `retain` 再以 `release` 发布副本，要么 `own` 移交整份所有权；接收方以 `acquire` 取得。禁止“先把指针放进通道，对端取出后再补 `rc++`”。这条约定挡住的是“观察者以为自己唯一、同时另一线程正在 `retain`”。它挡不住“两个已经存在的持有者里，后释放的那个用 relaxed 负载直接 `free`”。

健全的单所有者快路径是：用 `memory_order_acquire` 做 `compare_exchange`，把 `1` 换成 `0`；成功才 `free`。失败说明计数已被别人改过，退回 `fetch_sub(acq_rel)`，仅当读到的旧值是 `1` 时 `free`。成功的 acquire CAS 与把计数写成 `1` 的那次 `release` 同步，兄弟的 `hash_cache` 写入就排在 `free` 之前。

`hash_cache` 继续用 relaxed 原子读写是可以的：它只被 `0b01` 母串使用，`0b11` 禁止碰母块的 `hash_cache`。快路径要修的是 `rc` 的释放侧，不是哈希缓存的内存序。

推演稿写的“95%”与分卷 02 写的“90%”都是估算，不必单独立项。快路径的正确性不依赖这个比例。

---

## 3. 三步覆写只覆盖了推演稿举出的那一种右值

形式化规范 §4.2 规则 4 与分卷 01 §6.3 现在写的是：`σ(x) == Alive` 时，`x = rhs` 展开为

1. `val __rhs_tmp = rhs`（先做完 `rc++` 或字节拷贝）；
2. `drop(own x_old)`；
3. `x = __rhs_tmp`，`σ(x) := Alive`。

对 `s = s.sub_string(...)` 这是对的。`sub_string` 只借用 `s`。第一次覆写：右值把 `rc` 从 1 增到 2，第二步减回 1，留下 `hdr_offset = 13` 的 `0b11`。第二次 `len = 10`：右值必须先把 10 个字节拷进 SSO 临时对象，然后第二步才把母块减到 0。拷贝若排在 `drop` 之后，读的就是已释放的母块。

缺口是右值在第 1 步里把左值变成了 `Moved`：

```jenny
pub fn overwrite_consumes_lhs() -> i64 {
    var s: String = String.from_str("heap_string_longer_than_fifteen") // 0b01, rc = 1
    s = own s
    // 第 1 步：own 把 16 字节交给 __rhs_tmp，rc 仍为 1，σ(s) = Moved
    // 第 2 步：若仍 drop(s_old)，同一块 hdr 被释放
    // 第 3 步：写回的是已经 free 的指针
    return s.len()
}

pub fn overwrite_via_callee(own_in: String) -> String {
    var s: String = own_in
    s = identity(own s) // 被调函数已对这份所有权执行过 release 或移交
    return own s        // 第 2 步再 drop 快照，就是第二次释放
}
```

若实现在求值前先按位快照一份 `x_old`（不 `retain`），这份快照和活变量是同一所有权的两个位拷贝。右值再 `own` 走左值时，快照和 `__rhs_tmp` 同时声称那一份 `rc`。第二步必须改成：第 1 步结束后若 `σ(x) == Moved`，跳过 `drop`；仅当左值仍是 `Alive` 时才释放求值前的那一份。`s = s` 对 `SharedValue` 仍是先 `retain` 再 `release`，净 RC 不变，不受这条跳过规则影响。

---

## 4. 推演稿里应改正的三处事实

### 4.1 字符串字面量是 `0b00`，不是堆母串，也不是 SSO

分卷 02 §2.1：字面量驻留 `.rodata`，零分配构成 `String`。§2.2 的 `static_mode (0b00)` 与 `str` 同构，没有 `JnStrHeapHdr`。`sub_string` 在 `len > 15` 且源为 `0b00` 时返回另一个 `0b00`。

因此场景 1.1 的两行注释都标错了：

```jenny
val s1: String = "hello_sso"                            // 实际是 0b00，不是 0b10
val s2: String = "this_is_a_long_heap_allocated_string" // 实际是 0b00，不是 0b01，也没有 rc = 1
```

按字面量推，`val s3 = s2` 与后续 `release` 都是空操作，不会出现“`rc` 减到 0 然后 `jn_free_str_block`”。场景 1.1 要保留现在这条 RC 链，右值应写成 `String.from_str(...)`。

场景 5.1 的 `"123456789012345"` 同样是 `0b00`。字节 15 为 `0x8F` 描述的是运行期 `sso_mode`：15 字节内联，第 16 字节才是 `len/tag` 半字节。这个布局要用 `String.from_str("123456789012345")` 或 `len <= 15` 的 `sub_string` 来举例。无隐式 `\0` 的结论对 SSO 和 `0b11` 仍然成立；`0b00` 与 `str` 按规范同样不保证结尾 `\0`，FFI 规则不用为字面量开例外。

同节还有一处用字：`16B String 與 16B str` 的“與”应写成“与”。

### 4.2 `StringBuf` 是 `UniqueMove`

`R2-PATCH-3` 情况 A 写成“`TrivialCopy`，如 `Vec<i64>`、`StringBuf`”。分卷 01 §6.3 把 `StringBuf` 与 `RawBuf`、`Vec`、`HashMap`、`File`、`TcpStream` 列在一起：自定义 `drop` 或内含 `*U`，满足 `UniqueMove`，因而 `NeedsDrop`。`Vec<StringBuf>` 属于情况 B，创建时就要挂清理节点，并在销毁时对 `[0..len)` 调用元素析构。情况 A 只保留纯标量，例如 `Vec<i64>`。现行 §5.2.4 / §4.4.2 的正文已经是这个划分，推演稿的例子比正文宽了。

### 4.3 `E0215` 的判定谓词是 `GcTrace`，不是“变量的顶层类型是 `^T`”

形式化规范 §4.3 法则 5 与分卷 01 §6.1 用的是：`Origin(v)` 中存在满足 `GcTrace(τ)` 的变量。`GcTrace` 对 `^U` 成立，也对**含有 `GcTrace` 字段**的结构体成立。

推演稿 §6 第 5 条收成“顶层类型为 `^T`”。下面这个函数会被收窄后的句子放行，被现行正文拒绝：

```jenny
pub struct Wrap { pub cfg: ^GcConfig } // GcTrace(Wrap)：字段是 ^GcConfig

pub fn view_through_wrapper(w: Wrap) -> i64 effects [AllocGC] {
    val view: str = w.cfg.name.as_str() // Origin(view) = {w}，w 的顶层类型不是 ^T
    val other = ^GcConfig { name: "new" } // SSO 字节在 w.cfg 指向的对象里，整理会搬走
    return view.len() + other.name.len()
}
```

`Origin(w.cfg.name) = Origin(w)`。`w` 在栈上，名字字段的 SSO 字节在 Immix 对象里。回归测试应继续用 `GcTrace`，不要改成顶层类型判断。堆模式的 `^T` 字段同样会被这条静态规则拒绝：判定看的是源类型，不看运行时 tag。这是保守的，应当保留。

最后一个使用点若早于分配，`Live(v)` 在安全点之前结束，则不报 `E0215`。驻留在 Arena 里的 SSO 本身不是 `GcTrace`；只要视图的活跃区间内没有 `arena.reset()` / `own arena`（那是 `E0202`），跨 `AllocGC` 是允许的。

---

## 5. 现行规范内部还没对齐的句子

这些不是推演稿新发明的漏洞。按旧句实现会把已经修好的规则做丢。

### 5.1 分卷 01 §5.2 总表还是 Spill 时代的清理节点

§5.2.4 与形式化规范 §4.4.2 已写明：24 字节 `JnArenaCleanupNode { prev, drop_fn, heap_data_ptr }` 分配在 `BumpArena` 块内；`NeedsDrop` 元素（含 `String`）创建时登记；只释放 `[0..len)`；Spill 缓冲区另走 `heap_data_ptr`。

同文件 §5.2 总表仍写：外部资源只列 `*U` / `^U` / 自定义 `drop`，清理节点是 **16B**。按总表实现，场景 3.1 的未 Spill `Vec<String>` 继续泄漏，节点尺寸也与 §5.2.4 不一致。以 §5.2.4 为准，总表应改成同一句话。

### 5.2 诊断表的 `E0215` 行与法则 5 相反

形式化规范 §9 诊断表现为：“指向 `^T` 或**长文本 `String`** 内部的切片”。法则 5 的危险情形是 `^T` 内部的 **SSO**（短字节嵌在可移动对象里）。栈上的长文本 `String` 是 `¬GcTrace`，explicitly 豁免。诊断表按“长文本”去拦，会漏掉短 SSO，又会误拦已经允许的栈上长串。`E0207` 的诊断行也还停在“局部变量、定长数组、局部容器”，没有带上 `own s: String` 这一种；正文的 `AllowedParams` 已经包含它。

### 5.3 修复稿有三处还停在第一轮的旧口径

[`01_memory_model_remediation.md`](./01_memory_model_remediation.md) 是第一轮记录。现行形式化规范已经往前走了一步，修复稿这些句子没有跟着改：

* `PATCH-01` 的公式正文仍写“排除 `Own ∧ UniqueMove`”。现行 §4.3 是 `Own ∧ ¬IsView`。只排除 `UniqueMove` 时，`bad_consume_and_slice(own s: String)` 会重新变成合法。
* `PATCH-01` 的错误载荷仍写“应携带 24B SSO `String`”。现行 `String` 是 16 字节。
* `PATCH-08` 的标题仍是“24B `String`”，正文已经改成 16 字节四态。

实现和后续推演以分卷 01 / 02 与形式化规范为准。修复稿作为轮次记录可以保留旧标题，但不宜再当规范正文引用。

---

## 6. 本轮没有覆盖、建议下一轮直接写成场景的四条

### 6.1 未命名临时对象上的 `as_str()`

具名 `val sub` 的重置已经在 §4.3。同一表达式不经过局部变量时，临时 `String` 必须自成一个活到本语句结束的根，不能继承 `s` 的 `Origin`：

```jenny
pub fn bad_temp_return(s: String) -> str ! StrError {
    return s.sub_string(0, 5)!.as_str()
    // len <= 15：SSO 字节在临时 String 里，return 之后临时对象销毁
}

pub fn bad_temp_bind(s: String) -> i64 ! StrError {
    val v: str = s.sub_string(0, 5)!.as_str()
    return v.len() // Live(v) 越过产生临时对象的那条语句
}
```

现行临时对象规则的例子是 `val r = get_name().as_str()` 和 `make_buf().as_slice()`。上面这种“返回一个调用的视图”应当算进同一条 `E0207`，避免实现时只对 `val` 绑定做检查。

含 `String` 字段、同时又含 `str` 字段的结构体是 `IsView`，**不能**套用非视图重置。拷贝它要 `retain` 内部的 `String`，视图字段的 `Origin` 继续向外传：

```jenny
pub struct Label { pub name: String, pub body: str } // IsView，因为 body

pub fn keep_both(s: String) -> str {
    val label = Label { name: s.sub_string(0, 4)!, body: s.slice(0, 4)! }
    return label.body // Origin 含 s；name 的那份 String 随 label 在返回前 release
}
```

### 6.2 通道里的 16 字节必须整份移交

场景 4.1 写的是 `ch.send(sub)`，注释假定发送后只剩 `base` 与通道两份所有者（`rc = 2`）。按调用点惯例，消费参数要写成 `ch.send(own sub)`；不写 `own` 时，这次发送要么是借用（通道不能在返回后留存），要么是一次 `retain`（发送方的 `sub` 仍 `Alive`，计数变成 3）。回归场景应把这两种签名分开写。

无锁通道若用两次 64 位写搬动一个 `String`，读者可能看到一侧的 `tag` 配上另一侧的指针。`release` 会把 SSO 的内联字节当成 `JnStrHeapHdr*`。`SharedValue` 进入通道只有两条路：`own` 移交（RC 不变），或先 `retain` 再发布副本。接收、丢弃、`ACTION_CANCEL` 各释放恰好一次。

### 6.3 疏散是按位搬迁，终结才 `release`

`GcConfig { name: String }` 这个**对象类型**不是 `GcTrace`（`String` 不是 GC 边），但它满足 `NeedsDrop`。分卷 16 §4.3 的 `finalize_fn` 只写了内部 `*U` 与 `UniqueMove`。死对象若只按这一句做终结，其中的 `0b01` / `0b11` 不会 `jn_str_release`，堆块泄漏。`finalize_fn` 应按 `NeedsDrop` 字段释放：`String` 走 `jn_str_release`，`^U` 走 `jn_gc_release_root`，`*U` 走原来的 `__U_destroy`。

同节的整理是“按位拷贝到 `new_addr`”。拷贝 `String` 字段时不得 `retain`，也不得把 `String` 的内部指针交给 `trace_fn` 的 `visit`（那是 RC 堆地址，不是 Immix 边）。旧地址上的副本直接作废，不跑 `drop`。若整理路径把 `NeedsDrop` 理解成“旧副本也释放一次”，新地址上的 16 字节就会变成悬垂指针。

### 6.4 错误载荷里的 `String` 仍是一份所有权

分卷 05 的物理字是 16 字节 `{ code: u64, payload: i64 }`。`KeyError { key: String, line: i64 }` 超过 8 字节，进入 Tier-2：`raise` 把载荷 `memcpy` 进纤程的 `ErrorPayloadScratch`，冒泡期间 0 RC（这是移动，不是再 `retain` 一次）。捕获且不再 `raise` 时，`__jn_error_registry[code].drop_payload_fn` 必须对这份 `String` 恰好 `release` 一次。环形槽在覆盖前也要先对旧载荷调用同一个函数。

`pub error` 变体携带非 `'static` 的 `str` 仍是 `E0203`。修复稿里的“24B SSO `String`”按现行布局就是 16 字节 `String`。本轮七个场景都没有走到这条路径。

---

## 7. 应当保留、不必再开一轮争论的结论

* `SharedValue` 与 `UniqueMove` 分开。`val s2 = s1` 不报 `E0211`，同时必须 `retain`。`own` 是零 RC 移动。
* 具名非视图绑定重置 `Origin`。`own` 非视图形参退出 `AllowedParams`。`fn id(own s: str) -> str` 仍然合法。
* Arena 容器的元素析构与 Spill 缓冲区释放分开。未 Spill 的 `Vec<String>` 也要释放元素。
* `E0215` 看 `GcTrace` 源。栈拷贝后再 `as_str()` 的豁免对四种标签都成立。
* 右值不消费左值时，覆写顺序是“算完右值 → 释放旧左值 → 写入”。
* `str` 与 `String` 不向 C 隐式提供 `\0`。
* 不新开诊断码。上述缺口都落在 `E0207`、`E0215` 和 `jn_str_release` 的内存序上。

---

## 8. 本评审没有改动的文件

未修改推演稿、修复稿、各分卷规范、`MEMORY.md`。上面 §2、§3、§5 的条文修正留待单独一轮规范编辑；§4 的三处事实错误留在推演稿里改示例即可。
