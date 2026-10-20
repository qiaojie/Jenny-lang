# 纸面推演 01（第二轮）：纳入 16B 四态 `String` 与第一轮补丁 (`PATCH-01`~`11`) 后的内存模型深水区推演 (`Memory Model Dry-Run Round 2`)

> **推演背景**：在完成第一轮内存模型推演修复（[`01_memory_model_remediation.md`](./01_memory_model_remediation.md) 的 `PATCH-01` ~ `PATCH-11`）并将 `String` 重构为 **16 字节四态位域模型（`0b00` Static / `0b01` Heap Full / `0b10` SSO 15B / `0b11` Heap Slice）** 后，本轮将 `String` / `str` / `StringBuf` 全量纳入三态内存与双轨 Arena 体系，开展第二轮交叉压力推演。
>
> **对照规范**：
> * [`../specs/01_memory_and_ownership.md`](../specs/01_memory_and_ownership.md)（分卷 01）
> * [`../specs/02_types_and_adt.md`](../specs/02_types_and_adt.md)（分卷 02 §2 字符串体系）
> * [`../specs/16_immix_gc_and_managed_heap_architecture.md`](../specs/16_immix_gc_and_managed_heap_architecture.md)（分卷 16）
> * [`../specs/JENNY_FORMAL_SPEC_v2.0.md`](../specs/JENNY_FORMAL_SPEC_v2.0.md)（形式化规范 v2.0）
>
> **演进修订说明（v2.0 Final Sync）**：本文档推演中的 `E0215_GC_VIEW_ACROSS_SAFEPOINT` 已在最终规范中收紧为无条件静态禁令 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**（彻底阻断从 `^T` 或 `GcTrace` 路径派生任何 `IsView` 视图，对 `GcTrace` 容器的 `for` 循环统一按索引脱糖）；同时 Arena 中的 `Vec<^Node>` 因内部存储零 `root_rc` 的 8B 裸指针，已从 `cleanup_head` 逐元素 `drop` 解耦至专用的 `arena.gc_trace_head`（`JnGcCompositeRoot`）追踪链。

---

## 0. 第二轮推演结论速览（Executive Summary）

通过将 **16B 四态 `String`** 与 **`PATCH-01` ~ `PATCH-11`** 放入 7 个高复杂度交叉场景（含容器嵌套、跨线程并发、GC 对象内联字段、自引用覆写、FFI 边界）中逐行推演，我们验证了第一轮 11 项补丁的稳健性，同时**新揪出了 7 个由“值语义引用计数类型 `String` 与三态内存交叉”引发的二阶盲点（`R2-GAP-1` ~ `R2-GAP-7`）**：

| 编号 | 第二轮推演发现的二阶隐患 (Second-Order Gap) | 严重度 | 触发根因 | 形式化修补方案 (Round-2 Fix) |
| :--- | :--- | :--- | :--- | :--- |
| **`R2-GAP-1`** | **`String` 在内建内存特征格（§3.4）中的归类悖论** | 🔴 致命 (Leak / 编译拒止) | §3.4 原仅定义 `TrivialCopy`、`UniqueMove`、`GcTrace` 三类：`String` 若归入 `TrivialCopy` 会漏调 `rc--` 泄漏；若归入 `UniqueMove` 则赋值 `val s2 = s1` 会误报 `E0211` 强制要求写 `own` | **正交拆分 `NeedsDrop(τ)` 与 `UniqueMove(τ)`，新增 `SharedValue(τ)` 特征**：`String` 满足 `SharedValue` 且 `NeedsDrop`（拷贝自动织入 `retain`、`own` 零开销移动、退出作用域/Arena/GC 自动 `release`，且免写 `own`） |
| **`R2-GAP-2`** | **通过 `s.sub_string()` 绕过 `E0207` 视图返回检查的溯源穿透漏洞** | 🔴 致命 (UAF) | 若编译器对非视图返回值也套用 $\text{Origin}(f(x)) = \text{Origin}(x)$，则函数内 `val sub: String = param.sub_string(0, 5); return sub.as_str()` 会把局部 SSO 变量 `sub` 的 $\text{Origin}$ 误算为形参 `param` 而放行 | **非视图绑定溯源重置公理**：跨调用 $\text{Origin}$ 传递仅适用于 $\text{IsView}(\tau_{\text{ret}})$；任何非视图局部变量绑定 `val x: T = ...`（如 `String`）强制重置为新的局部存储根 $\text{Origin}(x) = \{x\} \subseteq \text{Locals}(f)$ |
| **`R2-GAP-3`** | **`BumpArena` 中未触发 Spill 的 `Vec<String>` 漏释放元素 `rc`** | 🔴 致命 (Leak) | 第一轮 `PATCH-05` 规定 `Vec.in_arena` 在首次 Spill 到全局堆时才挂入 `arena.cleanup_head`；但若 `Vec<String>` 从未 Spill（缓冲区仍在 Arena 内），其内部元素的 `JnStrHeapHdr` 仍需 `rc--` | **容器缓冲区释放与元素级析构解耦**：当元素类型满足 `NeedsDrop(T)`（如 `Vec<String>`、`Vec<^Node>`、`Vec<*Node>`）时，即使 `is_spilled == false`，容器析构与 Arena 宿主清理也必须遍历 `0..len` 释放元素 |
| **`R2-GAP-4`** | **`String` 跨线程发送（`Send`）时的 `JnStrHeapHdr.rc` 并发竞争与 C11 内存序** | 🔴 致命 (Data Race / UAF) | `^T` 托管对象是线程私有的（`!Send`），但 `String` 作为基础值类型必须允许跨线程通道发送（`Send + Sync`）；若 `JnStrHeapHdr.rc` 用非原子整数或 `relaxed == 1` 直接 `free` 而不与前持有者的 `release` 同步，会触发数据竞争 | **`JnStrHeapHdr.rc` 原子计数 + `Retain-Before-Publish` 发布序 + `acquire == 1` 单一所有者快路径**：跨线程发布拷贝必须先 `retain` 再 `release` 发布（或 `own` 零 RC 移交）；`release` 时先做 `atomic_load(acquire) == 1`（x86_64 为普通 `mov`，ARM64 为 `ldar`，与前持有者 `fetch_sub(acq_rel)` 建立同步），为 `1` 直接 `free`；`> 1` 时走 `fetch_sub(acq_rel)` |
| **`R2-GAP-5`** | **指向 `^T`（或含 `^U` 的 `GcTrace` 结构体）内部 `String` 字段的 `str` 视图在 SSO 模式下的 GC 搬迁悬垂** | 🔴 致命 (GC UAF) | 虽长 `String`（`0b01`/`0b11`）在不可移动的 `JnStrHeapHdr` 上，但当 `gc_obj.title` 处于 **`0b10`（$\le 15\text{B}$ SSO 模式）** 时，其 15 字节物理内联在可被 Immix 搬迁的 `^GcObj` 内部！ | **确认 `E0215_GC_VIEW_ACROSS_SAFEPOINT` 对 $\text{Origin}(v)$ 含 `GcTrace` 根变量（如 `gc_obj.str_field.as_str()` 或 `wrap.cfg.name.as_str()`）必须生效**；并给出零堆分配修复范式：先按值拷贝 16B 字符串到栈 `val t = gc_obj.title`，再取 `t.as_str()`（此时 SSO 字节位于栈上，100% 免疫 GC 搬迁） |
| **`R2-GAP-6`** | **`s = s.sub_string(4, 20)` 自引用覆写的“先析构后求值”与 `s = f(own s)` 消费右值双重释放陷阱** | 🔴 致命 (UAF / Double-Free) | §4.2 规则 4 规定“对 `Alive` 变量覆写前先织入 `drop(x_old)`”：（1）若在求值借用右值 `s.sub_string(...)` 前先 `drop(s)`，母串在切片前已被释放；（2）若右值通过 `own s` 消费了左值而第 2 步仍无条件 `drop(s_old)`，会导致二次释放 | **三步条件覆写求值铁律（3-Step Conditional Overwrite Protocol）**：任何左值覆写 `lhs = rhs` 严格编译为：① `T __tmp = eval(rhs)`；② **仅当第 1 步后仍满足 $\sigma(\text{lhs}) == \texttt{Alive}$ 时**执行 `drop(lhs_old)`（若右值已 `own` 消费左值则跳过）；③ `lhs = __tmp` 并置 $\sigma(\text{lhs}) := \texttt{Alive}$ |
| **`R2-GAP-7`** | **16B `String`（`15B` 满载 SSO 与 `0b11` 子串）无结尾 `\0` 的 C FFI 越界** | 🟠 中危 (FFI OOB) | 16B `String` 在 `sso_mode` 满 15 字节时第 15 字节为 `0x8F`（非 `\0`），`0b11` 子串末尾也是母串后续字符；若直接传指针给 C 的 `const char*` 会越界读 | **明文规定 `str` 与 `String` 均不保证 `\0` 结尾**：跨 C FFI 传递以 `\0` 结尾的字符串必须经由 `std::str::cstr::CString`（或 `*in(local)` 临时补 `\0`），禁止直接将 `String` 裸指针当作 C 字符串 |
| **`R2-GAP-8`** | **`literal` 全局字面量池（`ro_ptr - 4` 32-bit Hash）与 `0b00` 子串切片及防 DoS 探测的冲突** | 🔴 致命 (Hash 脏读 / DoS) | （1）若对 `0b00` 字面量调 `sub_string(start, len)` 仍标为 `0b00`，`(ro_ptr+start)-4` 会误将前 4 个字符当成 Hash 且破坏全局池指针唯一性；<br>（2）若解析器查未知 Token 只有插入式池化，恶意输入会撑爆只增不删的永生池 | **确立 `literal <: String <: str`、`JnLitHdr`（`ro_ptr - 4` 存 Hash）与双方法隔离**：<br>1. `s.get_literal() -> literal?` 只读探测全局池（不存在返回 `null`，0 分配，解析器 0 `strcmp` 快路径）；<br>2. `s.create_literal() -> literal` 查找或动态入池；<br>3. `0b00` 字面量切 `>15B` 子串时标记为 `0b11 (hdr_offset = 0)`，严保 `0b00` 全局唯一与 `ro_ptr - 4` 哈希有效 |

---

## 1. 场景组一：16B 四态 `String` 的所有权特征与生命周期推演 (`R2-GAP-1` & `R2-GAP-6`)

### 场景 1.1：`String` 的隐式拷贝（`retain`）、显式移动（`own`）与作用域销毁（`release`）
```jenny
pub struct UserCard {
    pub id: i64
    pub name: String       // 含 String：UserCard 满足 SharedValue = true, NeedsDrop = true, UniqueMove = false
}

pub fn test_string_value_semantics() -> i64 {
    val s0: String = "literal_str"                                         // 形态 1 (0b00 Literal)：驻留 .rodata，0 堆分配，0 RC
    val s1: String = String.from_str("hello_sso")                          // 形态 3 (0b10 SSO, 9B)：栈内联，0 堆分配，0 RC
    val s2: String = String.from_str("this_is_a_long_heap_allocated_string") // 形态 2 (0b01 Heap Full, 36B)：rc = 1

    // 1. 隐式按值拷贝（无需写 own，不触发 E0211_IMPLICIT_MOVE_FORBIDDEN！）
    val s3: String = s2    // 编译器自动织入 JnString_retain(&s2) -> hdr->rc 变为 2，s2 继续 Alive！
    
    // 2. 显式 own 移动（零 RC 波动优化！）
    val s4: String = own s3 // 显式 own：直接按位搬移 16B，跳过 retain/release，hdr->rc 保持 2，s3 变为 Moved！

    // 3. 结构体组合拷贝
    val card1 = UserCard { id: 1, name: s4 } // 自动织入 JnString_retain(&s4) -> hdr->rc 变为 3
    val card2 = card1                        // UserCard 同样是 SharedValue，自动 retain 内部 name -> hdr->rc 变为 4

    return s0.len() + s1.len() + s2.len() + card2.name.len()
    // 作用域结束，mir/raii_weaver.ts 按 LIFO 逆序织入 NeedsDrop 变量的析构：
    // - UserCard_drop(&card2) -> JnString_release -> rc = 3
    // - UserCard_drop(&card1) -> JnString_release -> rc = 2
    // - JnString_release(&s4) -> rc = 1
    // - s3 状态为 Moved（跳过！）
    // - JnString_release(&s2) -> atomic_load(acquire) == 1 -> 触发单所有者快路径，立即调用 jn_free_str_block(hdr)！
    // - JnString_release(&s1) -> tag == 0b10 (SSO)，无操作！
    // - JnString_release(&s0) -> tag == 0b00 (Literal)，无操作！
}
```
* **推演诊断（发现 `R2-GAP-1`）**：
  * 对照《形式化规范 v2.0》§3.4，原先只定义了三个内建特征：`TrivialCopy`、`UniqueMove`、`GcTrace`。
  * 如果没有第 4 个特征区分“**需要析构（`NeedsDrop`）但允许隐式引用计数拷贝（`SharedValue`）**”与“**必须显式 `own` 移动（`UniqueMove`）**”，那么 `val s3 = s2` 和 `val card2 = card1` 要么因为 `UniqueMove` 被 `E0211` 报错拒绝，要么因为 `TrivialCopy` 而漏生成 `retain`/`release`！
* **修补方案（`R2-PATCH-1`）**：
  在形式化规范 §3.4 将内建内存特征格精确定义为五元组 $(\text{TrivialCopy}, \text{SharedValue}, \text{UniqueMove}, \text{NeedsDrop}, \text{GcTrace})$：
  1. $\text{TrivialCopy}(\tau)$：纯标量、`literal`、栈视图及仅含 `TrivialCopy` 字段的结构体/枚举（按位拷贝，`NeedsDrop = false`）；
  2. $\text{SharedValue}(\tau)$：`String`、`^T`，以及仅由 `TrivialCopy` 与 `SharedValue` 组合而成的结构体/枚举（**允许无 `own` 隐式拷贝**，拷贝时自动织入字段级 `retain`；同时支持显式 `own` 零开销移动；且满足 **`NeedsDrop = true`**，在作用域/Arena/GC 退出时自动织入字段级 `release`）；
  3. $\text{UniqueMove}(\tau)$：`*T`、含自定义 `drop(own self)` 的类型、或含有任何 `UniqueMove` 字段的结构体/枚举（**禁止无 `own` 隐式拷贝 `E0211`**，且满足 **`NeedsDrop = true`**）；
  4. $\text{NeedsDrop}(\tau) \iff \text{SharedValue}(\tau) \lor \text{UniqueMove}(\tau)$；
  5. $\text{GcTrace}(\tau)$：`^T` 及含 `GcTrace` 字段的类型（注：$\neg\text{GcTrace}(\texttt{String})$）。

---

### 🔍 场景 1.2（边界深水区 — 发现 `R2-GAP-6`）：对同一 `String` 变量执行自切片覆写 `s = s.sub_string(...)` 与消费右值 `s = identity(own s)`
```jenny
pub fn self_substring_overwrite() -> i64 ! StrError {
    var s: String = String.from_str("0123456789_abcdefghij_klmnopqrstuvwxyz") // 0b01 Heap Full, rc = 1
    
    // 1. 借用右值覆写：连续两次对自身取子串并覆写自身
    s = s.sub_string(5, 25)!  // 0b01 (rc=1) -> 0b11 Heap Slice (hdr_offset = 8 + 5 = 13, rc = 1)
    s = s.sub_string(2, 10)!  // 0b11 (rc=1) -> len=10 <= 15 -> 转为 0b10 SSO，同时原堆块 rc 归零立即释放！

    // 2. 消费右值覆写：右值通过 own s 消费了左值
    s = own s                 // 第 1 步后 σ(s) 变为 Moved，第 2 步自动跳过 drop(s_old)，防止 Double-Free！
    return s.len()
}
```
* **推演诊断（发现 `R2-GAP-6`）**：
  * 看第 1 次覆写 `s = s.sub_string(5, 25)!`：在执行该语句前，`s` 所指向的 `JnStrHeapHdr` 的引用计数 `rc == 1`！如果编译器在求值右侧 `s.sub_string(...)` 前先释放旧 `s`（使 `rc` 变为 `0` 释放堆块），就会导致 **Use-After-Free**！
  * 反之，若右值表达式通过 `own s` 消费了左值（如 `s = own s` 或 `s = identity(own s)`），第 1 步求值后 $\sigma(s)$ 已经变为 `Moved`；若第 2 步仍无条件执行 `drop(s_old)`，则会把刚移交给返回值的同一份所有权二次释放（**Double-Free**）！
* **修补方案（`R2-PATCH-6`：三步条件覆写求值铁律）**：
  * 任何针对 `NeedsDrop(τ)` 左值 `lhs` 的覆写赋值语句 `lhs = rhs_expr`，在 `mir/raii_weaver.ts` 与 C 代码生成中必须严格展开为**三步序列**：
    ```c
    JnString __rhs_tmp = JnString_sub_string(&s, 5, 25, false); // 第 1 步：完整求值右侧表达式 (若借用 s 则已完成 rc++；若消费 own s 则 σ(s) 置为 Moved)
    /* 第 2 步：编译期检查第 1 步结束后 σ(s) 是否仍为 Alive；仅当 σ(s) == Alive 时才织入旧值释放！ */
    JnString_release(&s);
    s = __rhs_tmp;                                              // 第 3 步：写入新值并置 σ(s) = Alive
    ```

---

## 2. 场景组二：`String` 四态切片、`Origin` 溯源与跨函数借用边界 (`R2-GAP-2`)

### 场景 2.1：借用形参 `s: String` 返回 `str` vs 消费形参 `own s: String` 返回 `str`
```jenny
// ✅ 合法：默认只读借用 s: String（C ABI 强制传 const JnString* s）
pub fn prefix_view(s: String) -> str ! StrError {
    return s.slice(0, 4)!
    // 即使调用方传入的 s 是 0b10 SSO 模式，&s->sso_mode.inline_bytes[0] 指向的也是【调用方栈帧】上的 s，
    // 返回后 100% 有效！（注：own s: String 与 -> String 走双寄存器按值传递；只读/可变借用必须传指针！）
}

// ❌ 非法：消费型形参 own s: String（函数退出时销毁 s 的栈槽并 release 堆块）
pub fn bad_consume_and_slice(own s: String) -> str ! StrError {
    return s.slice(0, 4)! // ❌ E0207_LOCAL_VIEW_RETURN_ESCAPE
}
```
* **推演分析**：
  * 注意 `PATCH-01` 中我们曾写到“排除满足 $\text{Mode}(p_i) = \texttt{Own} \land \text{UniqueMove}(\text{Type}(p_i))$ 的形参”。
  * 结合场景 1.1（`String` 是 `SharedValue & NeedsDrop`，而非 `UniqueMove`），这里必须将 `PATCH-01` 的公式精确修正为：**排除所有满足 $\text{Mode}(p_i) = \texttt{Own} \land \neg\text{IsView}(\text{Type}(p_i))$ 的形参**！因为任何非视图的 `own` 形参（无论是 `own buf: StringBuf` 还是 `own s: String` 或 `own arr: [16]u8`），其底座或栈槽都会在被调函数返回时销毁！

---

### 🔍 场景 2.2（边界深水区 — 发现 `R2-GAP-2`）：先调 `sub_string` 生成局部/临时 `String` 再返回 `as_str()` 的溯源穿透陷阱
```jenny
pub fn bad_sub_then_view(s: String) -> str ! StrError {
    // 情形 A：绑定到具名局部变量 sub
    val sub: String = s.sub_string(0, 5)!
    return sub.as_str() // ❌ E0207_LOCAL_VIEW_RETURN_ESCAPE (Origin(sub) = {sub} ⊆ Locals)
}

pub fn bad_temp_sub_view(s: String) -> str ! StrError {
    // 情形 B：未绑定局部变量的非视图临时对象直接取视图返回
    return s.sub_string(0, 5)!.as_str() // ❌ E0207_LOCAL_VIEW_RETURN_ESCAPE (Origin = {Temp_stmt} ⊆ Locals)
}
```
* **推演诊断（发现 `R2-GAP-2`）**：
  * `s.slice(0, 5)` 返回的是视图 `str`（$\text{IsView}(\texttt{str}) = \text{true}$），它的底层字节仍然借用自 `s`，所以 $\text{Origin}(s\text{.slice}(0, 5)) = \text{Origin}(s) = \{s\}$。
  * 但 `s.sub_string(0, 5)` 返回的是拥有型值 `String`（$\text{IsView}(\texttt{String}) = \text{false}$）！无论是绑定到局部变量 `val sub: String` 还是作为未命名临时表达式 `s.sub_string(0, 5)!.as_str()`，它都构成了一个新的局部/语句级存储宿主（尤其是当 `len <= 15` 转为 SSO 时，字节物理存放在 `sub` 或临时返回槽中）！
* **修补方案（`R2-PATCH-2`：非视图绑定与临时对象溯源重置公理）**：
  * 在分卷 01 §6.1 与形式化规范 §4.3 中明文锁定：
    1. 跨函数调用的源集合传导公式 $\text{Origin}(f(e_1, \dots, e_n)) = \bigcup \text{Origin}(e_i)$ **仅当函数返回类型满足 $\text{IsView}(\tau_{\text{ret}}) == \text{true}$ 时成立**（若结构体同时含 `String` 与 `str` 字段如 `struct Label { name: String, body: str }`，则 $\text{IsView}(\texttt{Label}) = \text{true}$，视图字段仍正常传导 $\text{Origin}$）；
    2. 对任何类型满足 $\neg\text{IsView}(\tau)$ 的具名局部变量 `val x: τ = init_expr` 或未命名右值临时表达式，其溯源集合恒重置为局部根（$\{x\}$ 或 $\{\texttt{Temp}_{\text{stmt}}\} \subseteq \text{Locals}(f)$）；
    3. 因此，`return sub.as_str()`、`return s.sub_string(0, 5)!.as_str()` 以及跨语句存活的 `val v = s.sub_string(0, 5)!.as_str()` 均 100% 被 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`** 拦截！

---

## 3. 场景组三：16B `String` 在双轨 Arena 与动态容器中的交互推演 (`R2-GAP-3`)

### 🔍 场景 3.1（边界深水区 — 发现 `R2-GAP-3`）：`BumpArena` 内未发生 Spill 的 `Vec<String>` 元素泄漏隐患
```jenny
pub struct ArenaDoc {
    pub tags: Vec<String>
}

pub fn build_doc_in_arena() -> i64 ! MemError {
    var arena = BumpArena.with_capacity(4096)!
    var doc = *in(arena) ArenaDoc {
        tags: Vec<String>.in_arena(mut arena, 8)!
    }
    // 推入 2 个长字符串（> 15B，均为 0b01 Heap Full 模式，各自分配了 JnStrHeapHdr，rc = 1）
    // 注意：因为容量是 8，只推入了 2 个，所以 doc.tags 的底层 RawBuf【从未触发 Spill 溢出】！
    doc.tags.push(String.from_str("first_long_heap_allocated_tag_string"))!
    doc.tags.push(String.from_str("second_long_heap_allocated_tag_string"))!

    return doc.tags.len()
    // 🚨 作用域退出，BumpArena_drop(&arena) 执行：
    // 如果误以为“Vec.in_arena 只有发生 Spill 溢出到全局堆时才需要挂入 arena.cleanup_head”，
    // 那么此时 doc.tags 从未 Spill，arena 直接整块释放，
    // 就会漏掉对 doc.tags[0] 和 doc.tags[1] 调用 JnString_release，导致两个长字符串的 JnStrHeapHdr 永久内存泄漏！
}
```
* **推演诊断（发现 `R2-GAP-3`）**：
  * 第一轮推演的 `PATCH-05` 解决了 `Vec<i64>.in_arena`（元素为 `TrivialCopy`）在 Spill 时的缓冲区释放问题，但忽略了**当容器元素类型 `T` 本身满足 `NeedsDrop(T)`（如 `Vec<String>`、`Vec<StringBuf>`、`Vec<^Node>`、`Vec<*Node>`）时，即使容器缓冲区本身没有 Spill（仍留在 Arena 块内），容器内的 `0..len` 个存活元素依然持有外部堆/句柄资源**！
* **修补方案（`R2-PATCH-3`：Arena 容器的元素级析构与缓冲区溢出释放正交解耦）**：
  1. **情况 A（元素为纯标量数据 `TrivialCopy(T)`，如 `Vec<i64>`）**：
     * 未发生 Spill 时：**0 清理节点**（`cleanup_head` 不挂任何钩子，退出时 $O(1)$ 整块回拨）；
     * 首次发生 Spill 时：在 `arena` 内分配 24B `JnArenaCleanupNode` 挂入 `cleanup_head`，仅负责 `free(heap_data_ptr)`。
  2. **情况 B（元素含外部资源 `NeedsDrop(T)`，如 `Vec<String>`、`Vec<StringBuf>`、`Vec<^Node>`、`Vec<*Node>`）**：
     * 容器在 Arena 中初始创建时即挂载 24B `JnArenaCleanupNode`；销毁时遍历 `0..v.len` 逐个调用 `T_drop(&v.buf[i])`，随后仅当 `is_spilled == true` 时释放 `heap_data_ptr` 并将清理节点失活置空。

---

## 4. 场景组四：16B `String` 与并发纤程 / 多线程及 Immix GC 交互 (`R2-GAP-4` & `R2-GAP-5`)

### 🔍 场景 4.1（边界深水区 — 发现 `R2-GAP-4`）：`String` 跨 OS 线程共享时的 `rc`、`Retain-Before-Publish` 与 C11 `acquire` 单所有者快路径
```jenny
pub fn parallel_word_check(ch: Channel<String>) -> i64 ! effects [Parallel, Async] {
    val base: String = String.from_str("shared_configuration_payload_over_15_bytes") // 0b01, rc = 1
    val sub: String  = base.sub_string(7, 21)!                                       // 0b11, rc = 2 (与 base 共享同一 JnStrHeapHdr!)
    
    // 将 sub 通过 own 零 RC 移交给另一个 WorkStealing OS 工作线程消费（或按拷贝先 retain 再发布），当前线程保留 base：
    ch.send(own sub)!
    return base.hash()
    // 两个 OS 线程将并发访问同一母块，并在各自结束时并发递减同一个 hdr->rc！
}
```
* **推演诊断（发现 `R2-GAP-4`）**：
  * `String` 作为基础不可变值类型必须满足 `Send + Sync`（允许放入跨线程 `Channel<String>`、`AnyError` 或并行任务中）。
  * 这里存在两个关键并发要求：
    1. **`Retain-Before-Publish` 发布序**：跨线程按拷贝共享 `String` 时，发送方必须先在本地完成 `retain`（`rc++`），再以 `release` 语义将 16B 描述符整份发布到通道（或通过 `own` 移交整份所有权），严禁“先发指针、对端取出后再补 `rc++`”；
    2. **单所有者释放快路径的 C11 `acquire` 同步**：若 `jn_str_release` 使用 `atomic_load_explicit(&hdr->rc, memory_order_relaxed) == 1` 判断单所有者并直接 `free(hdr)`，在“曾经 `rc == 2`、另一线程刚通过 `fetch_sub(acq_rel)` 减为 `1`”的场景下，`relaxed` 读取无法与对端的 `release` 建立 `synchronizes-with`，对端释放前对 `hash_cache` 的写入或字节读取会与当前线程的 `free(hdr)` 产生 C11 数据竞争！
* **修补方案（`R2-PATCH-4`：`Retain-Before-Publish` + `acquire` 单所有者快路径）**：
  * `JnStrHeapHdr` 严格定义为 `_Atomic uint32_t rc` 与 `_Atomic uint32_t hash_cache`；
  * 在 `jn_str_release` 中使用 **`memory_order_acquire`** 加载判断 `rc == 1`（在 `x86_64` 下仍编译为普通 `mov` 指令，0 `lock xadd` 总线锁；在 `aarch64` 下为 `ldar`），从而与前持有者的 `fetch_sub(acq_rel)` 严格建立 `synchronizes-with`：
    ```c
    if (atomic_load_explicit(&hdr->rc, memory_order_acquire) == 1u) {
        free(hdr); /* 与前持有者的 release 完全同步，且单线程未共享时 0 原子 RMW 开销！ */
        return;
    }
    if (atomic_fetch_sub_explicit(&hdr->rc, 1u, memory_order_acq_rel) == 1u) {
        free(hdr);
    }
    ```

---

### 🔍 场景 4.2（边界深水区 — 发现 `R2-GAP-5`）：托管共享对象 `^T` 多别名修改绕过视图冻结与 SSO `String` GC 压缩的双重陷阱 (`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`)
```jenny
pub struct GcConfig {
    pub name: String, // 16 字节内联在 GcConfig 结构体内部！
    pub items: Vec<i64>
}

pub struct ConfigWrap {
    pub cfg: ^GcConfig // GcTrace(ConfigWrap) == true
}

pub fn gc_view_aliasing_and_safepoint_hazard(w: ConfigWrap) -> i64 effects [AllocGC] {
    // 🚨 两大性命攸关的二阶陷阱：
    // 陷阱 1（多别名修改绕过 Origin 冻结）：
    //   托管对象允许自由拷贝共享句柄：`val a: ^GcConfig = w.cfg; val b: ^GcConfig = a`。
    //   若允许 `val s: []i64 = a.items.as_slice()`，语法溯源 `Origin(s) = {a}` 只冻结了符号 `a`，
    //   紧接着调用 `b.items.push(999)` 触发底层 realloc，将导致 `s` 立即 Use-After-Free！
    // 陷阱 2（15B SSO 内联字节随 Immix 整理搬迁）：
    //   若 `w.cfg.name` 处于 <= 15B 的 SSO 模式（0b10），其字节物理嵌在可移动的 `^GcConfig` 对象体内！
    val view: str = w.cfg.name.as_str() // ❌ 编译器在此处直接报错 E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN！
    
    val other = ^GcConfig { name: "new", items: Vec<i64>.new() }
    return view.len() + other.name.len()
}

// ✅ 正确的安全写法（先拷入栈值再创建视图，零堆分配、100% 免疫多别名篡改与 GC 搬迁）：
pub fn gc_sso_string_view_safe(w: ConfigWrap) -> i64 effects [AllocGC] {
    val local_name: String = w.cfg.name   // 1. 先将 16B String 按值拷到当前栈帧局部变量 local_name
    val view: str = local_name.as_str()   // 2. Origin(view) = {local_name}（¬GcTrace(String)：单所有者栈变量，SSO 在栈上，Heap 在不可移动 RC 堆上！）
    val other = ^GcConfig { name: "new", items: Vec<i64>.new() } // 3. ✅ 完全合法！
    return view.len() + other.name.len()
}
```
* **推演诊断与拍板结论（`R2-PATCH-5`：托管共享对象静态禁止直接创建任何视图 `E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`）**：
  * **彻底干净的架构一刀切**：任何满足 $\text{IsView}(\tau)$ 的视图表达式 $v$（包括 `str`、`[]T`、`dyn Trait`、栈闭包及流式迭代视图），强制要求 $\forall u \in \text{Origin}(v),\; \neg\text{GcTrace}(\text{Type}(u))$——即**托管对象 `^T`（或含 `^U` 的结构体路径）静态禁止直接创建任何视图**（违者报 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**）！
  * 这一规则将所有允许创建视图的数据源严格收敛于**唯一所有权的栈值 `T` 与独占堆 `*T`**，不仅消除了“指向 GC 堆的裸指针能否跨安全点”的心智负担，而且从数学上 100% 堵死了通过共享句柄别名 `b = a` 触发容器扩容导致的 Use-After-Free；
  * 而对于 `^T` 内部的 `String` 字段，先执行 `val local_name: String = w.cfg.name` 拷到栈局部变量后，因 $\neg\text{GcTrace}(\texttt{String})$，对 `local_name.as_str()` 取视图在四种标签（`0b00 / 0b01 / 0b10 / 0b11`）下均 100% 安全！
  * 同时在模块 16（Immix GC §4.3）中明确：Immix 碎片整理搬迁存活对象时对 `String` 字段执行纯按位 `memcpy`（0 RC 波动，旧址不调 `finalize_fn`），仅在死对象回收时由 `finalize_fn` 调用 `jn_str_release`。

---

## 5. 场景组五：16B `String` 与 C FFI 边界安全及全局字面量池 (`R2-GAP-7` & `R2-GAP-8`)

### 场景 5.1：15 字节满载 SSO 与 `0b11` 子串的无 `\0` 结尾性质
```jenny
pub fn ffi_cstr_boundary() -> void ! CStrError {
    val s1: String = String.from_str("123456789012345")          // 恰好 15 字节 SSO (0b10)：Byte 0..14 为字符，Byte 15 为 0x8F（无 '\0'！）
    val s2: String = "hello_world_long_string".sub_string(0, 5)! // 5B SSO 或 >15B 的 0b11 子串（末尾紧挨着母串后续字节，无 '\0'！）

    // 跨 C FFI 传递 NUL 结尾字符串时，必须显式通过 CString 或 CStr 转换：
    var c_str = CString.from_str_checked(s1.as_str())!
    // c_str 保证末尾以 '\0' 结尾且内部不含嵌入的 '\0'
    c_str.drop()
}
```
* **推演结论（`R2-PATCH-7`）**：
  * 16B `String` 与 16B `str` 均定义为**长度前缀字节序列（Length-Prefixed UTF-8），不提供隐式结尾 `\0` 保证**。所有需要以 `\0` 结尾的 C FFI 调用必须显式使用 `std::str::cstr::{CStr, CString}`。

### 场景 5.2：`literal` 全局字面量池、前置 32-bit Hash 与 `get_literal` / `create_literal` 解析器零 `strcmp` 快路径 (`R2-GAP-8`)
```jenny
pub fn match_http_method(raw_line: str, dict: HashMap<literal, i64>) -> i64 ! ParseError {
    val tok: str = raw_line.slice(0, 4)!
    // 1. 只读探测全局字面量池：若未知 Token 不在池中，直接返回 null（0 内存分配、防恶意输入撑爆永生池！）
    guard tok.get_literal() is some(lit) else {
        raise ParseError.UnknownToken
    }
    // 2. 拿到 lit: literal 后：
    //    - lit.hash() 直接单指令读取 *(lit.ro_ptr - 4) 预置 32-bit Hash；
    //    - 字典查找与键比较 (lit == key) 直接编译为单指令 64-bit 指针比较 (lit.ro_ptr == key.ro_ptr)，全程 0 strcmp！
    return dict.get(lit) ?? -1
}
```
* **推演结论（`R2-PATCH-8`）**：
  * `literal`（16B，`tag = 0b00`）满足 $\texttt{literal} <: \texttt{String} <: \texttt{str}$ 与 `TrivialCopy`；每个池化字面量在 `ro_ptr - 8` 处拥有与 `JnStrHeapHdr` 偏移同构的 `JnLitHdr { 0xFFFFFFFFU, hash }`，`ro_ptr - 4` 恒为非零 32-bit Hash；
  * **默认纯静态无锁（Zero-Sync Static Pool by Default）+ 动态池运行期按需开启**：默认仅启用编译期 `.rodata` 静态字面量池（只读不可变，多线程并发调用 `s.get_literal()` 零同步锁开销）；仅当显式调用 `literal::enable_dynamic_pool()` 时才启用运行期动态并发池（若未开启动态池而调用 `s.create_literal()` 且未命中静态池，直接报 `StrError.DynamicLiteralPoolDisabled` / `panic`，遵循零隐式规则）；
  * `s.get_literal() -> literal?`（以 `ro_ptr == NULL` 空位优化保持 16B）提供只读零分配探测，不存在返回 `null`；`s.create_literal() -> literal ! StrError` 提供动态入池驻留；
  * 对 `0b00` 字面量调用 `sub_string(start, len, detach: false)` 且 `len > 15` 时，返回 `0b11 (hdr_offset = 0)`，严禁直接返回未入池的 `0b00` 偏移指针，从而 100% 保护 `ro_ptr - 4` 哈希读取安全与全局池唯一性不变量。

---

## 6. 第二轮规范修补同步汇总 (`R2-PATCH-1` ~ `R2-PATCH-8`)

本轮推演发现的 8 项二阶补丁直接合入规范：
1. **`R2-PATCH-1`（形式化规范 §3.4 & §4.2）**：将内建内存特征定义为五元组 `TrivialCopy`、`SharedValue`（`String`、`^T`，允许无 `own` 拷贝自动 `retain`、支持 `own` 零开销移动、且 `NeedsDrop = true`）、`UniqueMove`（`*T`，强制显式 `own` 否则报 `E0211`，且 `NeedsDrop = true`）、`NeedsDrop`、`GcTrace`。
2. **`R2-PATCH-2`（分卷 01 §6.1 & 形式化规范 §4.3）**：明确跨函数 $\text{Origin}$ 传递仅适用于 $\text{IsView}(\tau_{\text{ret}})$；任何非视图局部变量绑定（如 `val sub: String = s.sub_string(...)`）或未绑定局部变量的非视图临时对象（如 `s.sub_string(0, 5)!.as_str()`）强制重置为局部溯源 $\subseteq \text{Locals}(f)$，并在 `E0207` 中排除所有 $\text{Mode}(p_i) = \texttt{Own} \land \neg\text{IsView}(\tau_i)$ 的形参。
3. **`R2-PATCH-3`（分卷 01 §5.2 & 形式化规范 §4.4.2）**：明确 Arena 容器的元素级析构（当 `NeedsDrop(T)` 为真时遍历 `0..len`）与缓冲区溢出释放（仅当 `is_spilled == true` 时 `free(heap_data_ptr)`）正交解耦。
4. **`R2-PATCH-4`（分卷 02 §2.2 & 形式化规范 §3.4）**：`JnStrHeapHdr` 的 `rc` 与 `hash_cache` 采用 `_Atomic uint32_t`，规定跨线程发布拷贝必须遵循 **`Retain-Before-Publish`**，并在 `release` 中采用 `atomic_load_explicit(&hdr->rc, memory_order_acquire) == 1` 单一所有者快路径（与前持有者的 `fetch_sub(acq_rel)` 建立同步），使 `String` 100% 满足 C11 内存模型下的 `Send + Sync`。
5. **`R2-PATCH-5`（形式化规范 §4.3 法则 5 & §9 诊断表）**：确立**托管共享对象禁创视图铁律（`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`）**——强制要求任何满足 $\text{IsView}(\tau)$ 的视图表达式满足 $\forall u \in \text{Origin}(v),\; \neg\text{GcTrace}(\text{Type}(u))$（静态禁止从 `^T` 或含 `^U` 的结构体直接创建任何视图，一举消除多别名 `b = a` 修改悬垂与 SSO `String` 跨 GC 压缩安全点悬垂）；而先拷入栈上独立 `String` 变量 `val local_s = gc_doc.title` 后再取 `local_s.as_str()`（$\neg\text{GcTrace}(\texttt{String})$）天然合法。
6. **`R2-PATCH-6`（形式化规范 §4.2 规则 4 & 分卷 01 §6.3）**：左值覆写赋值强制遵循三步条件求值铁律（`① Eval RHS to __tmp -> ② If σ(LHS) == Alive then Drop Old LHS -> ③ Write LHS`），确保 `s = s.sub_string(...)` 零 UAF 且 `s = f(own s)` 零 Double-Free。
7. **`R2-PATCH-7`（分卷 02 §2.1–§2.2）**：明文规定 16B `String` 与 `str` 不保证结尾 `\0`，C FFI 窄化需经由 `CStr` / `CString`。
8. **`R2-PATCH-8`（分卷 02 §2.1 & 形式化规范 §3.3 / §8）**：确立 `literal <: String <: str` 一等字面量体系（默认纯静态无锁，动态池通过 `literal::enable_dynamic_pool()` 按需开启）、前置 8B `JnLitHdr`（`ro_ptr - 4` 预置 32-bit Hash）、`get_literal() -> literal?`（只读探测返回可空 16B `literal?`）与 `create_literal() -> literal ! StrError`（动态注册入池），以及字面量子串 `0b11 (hdr_offset = 0)` 哨兵规则。
9. **`R2-PATCH-9`（分卷 01 §3.1 & 形式化规范 §4.1 / §4.5.4 / §9）**：确立**显式参数存储类型铁律（`E0216_IMPLICIT_STORAGE_DEREF_FORBIDDEN`）**——彻底废除跨函数传参时的隐式存储域脱壳擦除（函数参数必须显式标注 `x: T`、`x: *T` 或 `x: ^T`，方法接收者显式区分 `self`、`*self`、`^self`，禁止将 `*T`/`^T` 隐式脱壳传给 `: T`，禁止对 `^T` 内部子字段发起 `mut gc_obj.field` 可变借用传参，且移除 `^fn(A)->B <: fn(A)->B` 栈视图擦除），确保多层函数调用中每一层仅凭 `.jni` 签名即可 $O(1)$ 静态跟踪存储域类型，零 $3^N$ 模板膨胀且 100% 死守 `.jni` 编译防火墙。
