# 纸面推演 01（第二轮）：纳入 16B 四态 `String` 与第一轮补丁 (`PATCH-01`~`11`) 后的内存模型深水区推演 (`Memory Model Dry-Run Round 2`)

> **推演背景**：在完成第一轮内存模型推演修复（[`01_memory_model_remediation.md`](./01_memory_model_remediation.md) 的 `PATCH-01` ~ `PATCH-11`）并将 `String` 重构为 **16 字节四态位域模型（`0b00` Static / `0b01` Heap Full / `0b10` SSO 15B / `0b11` Heap Slice）** 后，本轮将 `String` / `str` / `StringBuf` 全量纳入三态内存与双轨 Arena 体系，开展第二轮交叉压力推演。
>
> **对照规范**：
> * [`../specs/01_memory_and_ownership.md`](../specs/01_memory_and_ownership.md)（分卷 01）
> * [`../specs/02_types_and_adt.md`](../specs/02_types_and_adt.md)（分卷 02 §2 字符串体系）
> * [`../specs/16_immix_gc_and_managed_heap_architecture.md`](../specs/16_immix_gc_and_managed_heap_architecture.md)（分卷 16）
> * [`../specs/JENNY_FORMAL_SPEC_v2.0.md`](../specs/JENNY_FORMAL_SPEC_v2.0.md)（形式化规范 v2.0）

---

## 0. 第二轮推演结论速览（Executive Summary）

通过将 **16B 四态 `String`** 与 **`PATCH-01` ~ `PATCH-11`** 放入 7 个高复杂度交叉场景（含容器嵌套、跨线程并发、GC 对象内联字段、自引用覆写、FFI 边界）中逐行推演，我们验证了第一轮 11 项补丁的稳健性，同时**新揪出了 7 个由“值语义引用计数类型 `String` 与三态内存交叉”引发的二阶盲点（`R2-GAP-1` ~ `R2-GAP-7`）**：

| 编号 | 第二轮推演发现的二阶隐患 (Second-Order Gap) | 严重度 | 触发根因 | 形式化修补方案 (Round-2 Fix) |
| :--- | :--- | :--- | :--- | :--- |
| **`R2-GAP-1`** | **`String` 在内建内存特征格（§3.4）中的归类悖论** | 🔴 致命 (Leak / 编译拒止) | §3.4 原仅定义 `TrivialCopy`、`UniqueMove`、`GcTrace` 三类：`String` 若归入 `TrivialCopy` 会漏调 `rc--` 泄漏；若归入 `UniqueMove` 则赋值 `val s2 = s1` 会误报 `E0211` 强制要求写 `own` | **正交拆分 `NeedsDrop(τ)` 与 `UniqueMove(τ)`，新增 `SharedValue(τ)` 特征**：`String` 满足 `SharedValue` 且 `NeedsDrop`（拷贝自动织入 `retain`、`own` 零开销移动、退出作用域/Arena/GC 自动 `release`，且免写 `own`） |
| **`R2-GAP-2`** | **通过 `s.sub_string()` 绕过 `E0207` 视图返回检查的溯源穿透漏洞** | 🔴 致命 (UAF) | 若编译器对非视图返回值也套用 $\text{Origin}(f(x)) = \text{Origin}(x)$，则函数内 `val sub: String = param.sub_string(0, 5); return sub.as_str()` 会把局部 SSO 变量 `sub` 的 $\text{Origin}$ 误算为形参 `param` 而放行 | **非视图绑定溯源重置公理**：跨调用 $\text{Origin}$ 传递仅适用于 $\text{IsView}(\tau_{\text{ret}})$；任何非视图局部变量绑定 `val x: T = ...`（如 `String`）强制重置为新的局部存储根 $\text{Origin}(x) = \{x\} \subseteq \text{Locals}(f)$ |
| **`R2-GAP-3`** | **`BumpArena` 中未触发 Spill 的 `Vec<String>` 漏释放元素 `rc`** | 🔴 致命 (Leak) | 第一轮 `PATCH-05` 规定 `Vec.in_arena` 在首次 Spill 到全局堆时才挂入 `arena.cleanup_head`；但若 `Vec<String>` 从未 Spill（缓冲区仍在 Arena 内），其内部元素的 `JnStrHeapHdr` 仍需 `rc--` | **容器缓冲区释放与元素级析构解耦**：当元素类型满足 `NeedsDrop(T)`（如 `Vec<String>`、`Vec<^Node>`、`Vec<*Node>`）时，即使 `is_spilled == false`，容器析构与 Arena 宿主清理也必须遍历 `0..len` 释放元素 |
| **`R2-GAP-4`** | **`String` 跨线程发送（`Send`）时的 `JnStrHeapHdr.rc` 并发竞争** | 🔴 致命 (Data Race / UAF) | `^T` 托管对象是线程私有的（`!Send`），但 `String` 作为基础值类型必须允许跨线程通道发送（`Send + Sync`）；若 `JnStrHeapHdr.rc` 用普通非原子整数，多线程并发释放同一母串/子串将踩踏 `rc` | **`JnStrHeapHdr.rc` 原子计数 + 单一所有者（`rc == 1`）零原子快路径**：`release` 时先做 `relaxed` 读取，若 `rc == 1`（95% 未共享场景）直接免原子指令 `free`；仅当 `rc > 1` 时走 `acq_rel` 原子递减；`hash_cache` 采用 `relaxed` 原子读写 |
| **`R2-GAP-5`** | **指向 `^T` 内部 `String` 字段的 `str` 视图在 SSO 模式下的 GC 搬迁悬垂** | 🔴 致命 (GC UAF) | 虽长 `String`（`0b01`/`0b11`）在不可移动的 `JnStrHeapHdr` 上，但当 `gc_obj.title` 处于 **`0b10`（$\le 15\text{B}$ SSO 模式）** 时，其 15 字节物理内联在可被 Immix 搬迁的 `^GcObj` 内部！ | **确认 `E0215_GC_VIEW_ACROSS_SAFEPOINT` 对 `gc_obj.str_field.as_str()` 依然必须生效**；并给出零拷贝修复范式：先按值拷贝 16B 字符串到栈 `val t = gc_obj.title`，再取 `t.as_str()`（此时 SSO 字节位于栈上，100% 免疫 GC 搬迁） |
| **`R2-GAP-6`** | **`s = s.sub_string(4, 20)` 自引用覆写的“先析构后求值”顺序陷阱** | 🔴 致命 (UAF) | §4.2 规则 4 规定“对 `Alive` 变量覆写前先织入 `drop(x_old)`”；若代码生成在求值右侧 `s.sub_string(...)` 之前就先 `drop(s)`（或将 `&s` 作为原地输出指针传入），当 `rc == 1` 时母串在切片前已被释放 | **三步覆写求值铁律（3-Step Overwrite Protocol）**：任何左值覆写 `lhs = rhs` 必须严格编译为：① `T __tmp = eval(rhs)`（先完成 `rc++`）；② `drop(lhs_old)`（再 `rc--`）；③ `lhs = __tmp` |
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
    val s1: String = "hello_sso"                            // 形态 3 (0b10 SSO, 9B)：0 堆分配
    val s2: String = "this_is_a_long_heap_allocated_string" // 形态 2 (0b01 Heap Full, 36B)：rc = 1

    // 1. 隐式按值拷贝（无需写 own，不触发 E0211_IMPLICIT_MOVE_FORBIDDEN！）
    val s3: String = s2    // 编译器自动织入 JnString_retain(&s2) -> hdr->rc 变为 2，s2 继续 Alive！
    
    // 2. 显式 own 移动（零 RC 波动优化！）
    val s4: String = own s3 // 显式 own：直接按位搬移 16B，跳过 retain/release，hdr->rc 保持 2，s3 变为 Moved！

    // 3. 结构体组合拷贝
    val card1 = UserCard { id: 1, name: s4 } // 自动织入 JnString_retain(&s4) -> hdr->rc 变为 3
    val card2 = card1                        // UserCard 同样是 SharedValue，自动 retain 内部 name -> hdr->rc 变为 4

    return s1.len() + s2.len() + card2.name.len()
    // 作用域结束，mir/raii_weaver.ts 按 LIFO 逆序织入 NeedsDrop 变量的析构：
    // - UserCard_drop(&card2) -> JnString_release -> rc = 3
    // - UserCard_drop(&card1) -> JnString_release -> rc = 2
    // - JnString_release(&s4) -> rc = 1
    // - s3 状态为 Moved（跳过！）
    // - JnString_release(&s2) -> rc = 0 -> 触发单所有者快路径，立即调用 jn_free_str_block(hdr)！
    // - JnString_release(&s1) -> tag == 0b10 (SSO)，无操作！
}
```
* **推演诊断（发现 `R2-GAP-1`）**：
  * 对照《形式化规范 v2.0》§3.4，原先只定义了三个内建特征：`TrivialCopy`、`UniqueMove`、`GcTrace`。
  * 如果没有第 4 个特征区分“**需要析构（`NeedsDrop`）但允许隐式引用计数拷贝（`SharedValue`）**”与“**必须显式 `own` 移动（`UniqueMove`）**”，那么 `val s3 = s2` 和 `val card2 = card1` 要么因为 `UniqueMove` 被 `E0211` 报错拒绝，要么因为 `TrivialCopy` 而漏生成 `retain`/`release`！
* **修补方案（`R2-PATCH-1`）**：
  在形式化规范 §3.4 将内建内存特征格精确定义为四元组 $(\text{TrivialCopy}, \text{SharedValue}, \text{UniqueMove}, \text{NeedsDrop})$：
  1. $\text{TrivialCopy}(\tau)$：纯标量、栈视图及仅含 `TrivialCopy` 字段的结构体/枚举（按位拷贝，`NeedsDrop = false`）；
  2. $\text{SharedValue}(\tau)$：`String`、`^T`，以及仅由 `TrivialCopy` 与 `SharedValue` 组合而成的结构体/枚举（**允许无 `own` 隐式拷贝**，拷贝时自动织入字段级 `retain`；同时支持显式 `own` 零开销移动；且满足 **`NeedsDrop = true`**，在作用域/Arena/GC 退出时自动织入字段级 `release`）；
  3. $\text{UniqueMove}(\tau)$：`*T`、含自定义 `drop(own self)` 的类型、或含有任何 `UniqueMove` 字段的结构体/枚举（**禁止无 `own` 隐式拷贝 `E0211`**，且满足 **`NeedsDrop = true`**）。

---

### 🔍 场景 1.2（边界深水区 — 发现 `R2-GAP-6`）：对同一 `String` 变量执行自切片覆写 `s = s.sub_string(...)`
```jenny
pub fn self_substring_overwrite() -> i64 ! StrError {
    var s: String = String.from_str("0123456789_abcdefghij_klmnopqrstuvwxyz") // 0b01 Heap Full, rc = 1
    
    // 连续两次对自身取子串并覆写自身：
    s = s.sub_string(5, 25)!  // 0b01 (rc=1) -> 0b11 Heap Slice (hdr_offset = 8 + 5 = 13, rc = 1)
    s = s.sub_string(2, 10)!  // 0b11 (rc=1) -> len=10 <= 15 -> 转为 0b10 SSO，同时原堆块 rc 归零立即释放！
    return s.len()
}
```
* **推演诊断（发现 `R2-GAP-6`）**：
  * 看第 1 次覆写 `s = s.sub_string(5, 25)!`：在执行该语句前，`s` 所指向的 `JnStrHeapHdr` 的引用计数 `rc == 1`！
  * 如果编译器在实现 §4.2 规则 4（“对 `var x` 覆写赋值前先织入 `drop(x_old)`”）时，错误地先释放旧 `s`（使 `rc` 变为 `0` 释放堆块）再去调用 `sub_string`，或者把 `&s` 作为 C 函数的返回值写入地址直接覆盖，就会导致 **Use-After-Free**！
* **修补方案（`R2-PATCH-6`：三步覆写求值铁律）**：
  * 任何针对 `NeedsDrop(τ)` 左值 `lhs` 的覆写赋值语句 `lhs = rhs_expr`，在 `mir/raii_weaver.ts` 与 C 代码生成中必须严格展开为**三步原子序列**：
    ```c
    JnString __rhs_tmp = JnString_sub_string(&s, 5, 25, false); // 第 1 步：完整求值右侧表达式 (此时 hdr->rc 从 1 增至 2)
    JnString_release(&s);                                       // 第 2 步：释放左值旧状态 (hdr->rc 从 2 减回 1；在第二次转 SSO 时从 1 减为 0 立即释放母块!)
    s = __rhs_tmp;                                              // 第 3 步：写入新值
    ```

---

## 2. 场景组二：`String` 四态切片、`Origin` 溯源与跨函数借用边界 (`R2-GAP-2`)

### 场景 2.1：借用形参 `s: String` 返回 `str` vs 消费形参 `own s: String` 返回 `str`
```jenny
// ✅ 合法：默认只读借用 s: String（C ABI 传 const JnString* s）
pub fn prefix_view(s: String) -> str ! StrError {
    return s.slice(0, 4)!
    // 即使调用方传入的 s 是 0b10 SSO 模式，&s->sso_mode.inline_bytes[0] 指向的也是【调用方栈帧】上的 s，
    // 返回后 100% 有效！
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

### 🔍 场景 2.2（边界深水区 — 发现 `R2-GAP-2`）：先调 `sub_string` 生成局部 `String` 再返回 `as_str()` 的溯源穿透陷阱
```jenny
pub fn bad_sub_then_view(s: String) -> str ! StrError {
    // s 是合法的只读借用形参 (Origin(s) = {s})
    // 调用 sub_string 切出一个长度为 5 的拥有型子串 sub (因为 len=5 <= 15，sub 实际上是栈内联 SSO！)
    val sub: String = s.sub_string(0, 5)!
    
    // 试图返回 sub 的借用视图：
    return sub.as_str()
    // 🚨 如果编译器把跨函数调用的 Origin 传递公式 Origin(f(s)) = Origin(s) 错误地应用到了
    // 返回拥有型 String 的 `s.sub_string(0, 5)` 上，就会误以为 `Origin(sub) = {s}`，
    // 从而放行 `return sub.as_str()`，导致返回指向当前函数栈局部变量 `sub` 的悬垂指针！
}
```
* **推演诊断（发现 `R2-GAP-2`）**：
  * 这是一个非常精妙的类型系统边界！`s.slice(0, 5)` 返回的是视图 `str`（$\text{IsView}(\texttt{str}) = \text{true}$），它的底层字节仍然借用自 `s`，所以 $\text{Origin}(s\text{.slice}(0, 5)) = \text{Origin}(s) = \{s\}$。
  * 但 `s.sub_string(0, 5)` 返回的是拥有型值 `String`（$\text{IsView}(\texttt{String}) = \text{false}$）！当它绑定到局部变量 `val sub: String` 时，`sub` 自身成为了一个新的存储宿主（尤其是当 `len <= 15` 转为 SSO 时，字节物理存放在 `sub` 的栈槽中；当 `len > 15` 时，其 `rc` 在函数返回 `sub` 析构时递减）！
* **修补方案（`R2-PATCH-2`：非视图绑定溯源重置公理）**：
  * 在分卷 01 §6.1 与形式化规范 §4.3 中明文锁定：
    1. 跨函数调用的源集合传导公式 $\text{Origin}(f(e_1, \dots, e_n)) = \bigcup \text{Origin}(e_i)$ **仅当函数返回类型满足 $\text{IsView}(\tau_{\text{ret}}) == \text{true}$ 时成立**；
    2. 对任何类型满足 $\neg\text{IsView}(\tau)$ 的局部变量定义 `val x: τ = init_expr`（例如 `val sub: String = ...`），无论 `init_expr` 为何，变量 $x$ 的溯源集合恒重置为自身局部根：
       $$\neg\text{IsView}(\text{Type}(x)) \implies \text{Origin}(x) = \{x\} \subseteq \text{Locals}(f)$$
    3. 因此，`sub.as_str()` 的 $\text{Origin}$ 为 $\{\text{sub}\} \subseteq \text{Locals}(f)$，`return sub.as_str()` 100% 被 **`E0207_LOCAL_VIEW_RETURN_ESCAPE`** 拦截！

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
    // 如果誤以为“Vec.in_arena 只有发生 Spill 溢出到全局堆时才需要挂入 arena.cleanup_head”，
    // 那么此时 doc.tags 从未 Spill，arena 直接整块释放，
    // 就会漏掉对 doc.tags[0] 和 doc.tags[1] 调用 JnString_release，导致两个长字符串的 JnStrHeapHdr 永久内存泄漏！
}
```
* **推演诊断（发现 `R2-GAP-3`）**：
  * 第一轮推演的 `PATCH-05` 解决了 `Vec<i64>.in_arena`（元素为 `TrivialCopy`）在 Spill 时的缓冲区释放问题，但忽略了**当容器元素类型 `T` 本身满足 `NeedsDrop(T)`（如 `Vec<String>`、`Vec<^Node>`、`Vec<*Node>`）时，即使容器缓冲区本身没有 Spill（仍留在 Arena 块内），容器内的 `0..len` 个存活元素依然持有外部堆/句柄资源**！
* **修补方案（`R2-PATCH-3`：Arena 容器的元素级析构与缓冲区溢出释放正交解耦）**：
  1. **情况 A（元素为纯数据 `TrivialCopy(T)`，如 `Vec<i64>`、`StringBuf`）**：
     * 未发生 Spill 时：**0 清理节点**（`cleanup_head` 不挂任何钩子，退出时 $O(1)$ 整块回拨）；
     * 首次发生 Spill 时：在 `arena` 内分配 `JnArenaCleanupNode` 挂入 `cleanup_head`，仅负责 `free(heap_data_ptr)`。
  2. **情况 B（元素含外部资源 `NeedsDrop(T)`，如 `Vec<String>`、`Vec<^Node>`、`Vec<*Node>`）**：
     * 若容器是栈局部变量 `var v = Vec<String>.in_arena(mut arena, 8)!`：因为 `NeedsDrop(Vec<String>) == true`，栈作用域退出时（先于 `arena` 销毁）自动运行 `Vec_drop(&v)`，遍历 `0..v.len` 逐个调用 `T_drop(&v.buf[i])`，若已 Spill 则同时释放 `heap_data_ptr` 并将清理节点置 `NULL`；
     * 若容器内嵌在 `*in(arena) ArenaDoc` 结构体中：因为 `NeedsDrop(ArenaDoc) == true`，分配 `doc` 时编译器**无条件将 `ArenaDoc_drop_fields` 挂入 `arena.cleanup_head`**；当 `arena` 销毁时，`ArenaDoc_drop_fields` 遍历释放 `doc.tags[0..len]` 中的每个 `String`！

---

## 4. 场景组四：16B `String` 与并发纤程 / 多线程及 Immix GC 交互 (`R2-GAP-4` & `R2-GAP-5`)

### 🔍 场景 4.1（边界深水区 — 发现 `R2-GAP-4`）：`String` 跨 OS 线程共享时的 `rc` 与 `hash_cache` 线程安全
```jenny
pub fn parallel_word_check(ch: Channel<String>) -> i64 ! effects [Parallel, Async] {
    val base: String = String.from_str("shared_configuration_payload_over_15_bytes") // 0b01, rc = 1
    val sub: String  = base.sub_string(7, 21)!                                       // 0b11, rc = 2 (与 base 共享同一 JnStrHeapHdr!)
    
    // 将 sub 发送给另一个 WorkStealing OS 工作线程消费，当前线程保留 base：
    ch.send(sub)!
    return base.hash()
    // 两个 OS 线程将并发读取/缓存 hdr->hash_cache，并在各自结束时并发递减同一个 hdr->rc！
}
```
* **推演诊断（发现 `R2-GAP-4`）**：
  * 在第一轮 `PATCH-09` 中，我们确定了 `^T` 托管对象属于线程/Strand 私有（`!Send`），因此 `JnGcHandleSlot.root_rc` 可以使用非原子整数。
  * 但是 **`String` 是基础不可变值类型，必须满足 `Send + Sync`**（允许放入跨线程 `Channel<String>`、`AnyError` 或并行任务中）！
  * 如果 `JnStrHeapHdr.rc` 使用普通非原子 `uint32_t`，当 `base` 和 `sub`（或 `val s2 = s1` 拷贝出的副本）跨越两个 OS 线程并发析构执行 `hdr->rc--` 时，就会发生 CPU 缓存行竞争，导致计数丢失（内存泄漏）或同时减到 0（Double-Free）！
* **修补方案（`R2-PATCH-4`：带 `rc == 1` 单一所有者零原子快路径的原子引用计数）**：
  * `JnStrHeapHdr` 严格定义为：
    ```c
    typedef struct JnStrHeapHdr {
        _Atomic uint32_t rc;         /* 原子引用计数 */
        _Atomic uint32_t hash_cache; /* 幂等原子哈希缓存 (memory_order_relaxed) */
    } JnStrHeapHdr;
    ```
  * **单线程零开销快路径（Single-Owner Fast-Path）**：
    * 释放时先执行无锁普通读 `if (atomic_load_explicit(&hdr->rc, memory_order_relaxed) == 1)`：若当前 `rc == 1`（覆盖 95% 从未跨变量共享的独立长字符串），由于当前持有者是全宇宙唯一引用，不可能存在其他线程竞争，**直接跳过原子 `fetch_sub` 指令，当场调用 `jn_free_str_block(hdr)`**！
    * 仅当 `rc > 1`（存在共享别名或子串）时，才执行 `if (atomic_fetch_sub_explicit(&hdr->rc, 1, memory_order_acq_rel) == 1) jn_free_str_block(hdr);`。

---

### 🔍 场景 4.2（边界深水区 — 发现 `R2-GAP-5`）：`^T` 托管对象内嵌 `String` 字段在 SSO 模式下的 GC 压缩陷阱
```jenny
pub struct GcConfig {
    pub name: String // 16 字节内联在 GcConfig 结构体内部！
}

pub fn gc_sso_string_view_hazard(cfg: ^GcConfig) -> i64 effects [AllocGC] {
    // 🚨 关键拷问：虽然长 String (>15B) 的字节在不可移动的 JnStrHeapHdr 上，
    // 但如果 cfg.name 恰好是一个 <= 15B 的短字符串（0b10 SSO 模式），
    // 那么它的 15 个 UTF-8 字节就物理存放在 Immix 托管堆的 `cfg` 对象内部！
    val view: str = cfg.name.as_str() // Origin(view) = {cfg} (GcTrace(cfg) == true!)
    
    // 下一行分配新的 GC 对象，触发 Immix 碎片整理将 `cfg` 搬迁到新物理地址：
    val other = ^GcConfig { name: "new" } // ❌ 编译器必须在此处报错 E0215_GC_VIEW_ACROSS_SAFEPOINT！
    return view.len() + other.name.len()
}

// ✅ 正确的安全写法（零堆分配、100% 免疫 GC 搬迁）：
pub fn gc_sso_string_view_safe(cfg: ^GcConfig) -> i64 effects [AllocGC] {
    val local_name: String = cfg.name     // 1. 先将 16B String 按值拷到当前栈帧局部变量 local_name
    val view: str = local_name.as_str()   // 2. Origin(view) = {local_name}（若为 SSO 则字节在栈上；若为 Heap 则在不可移动的 JnStrHeapHdr 上！）
    val other = ^GcConfig { name: "new" } // 3. ✅ 完全合法！即使 GC 搬迁了 cfg，view 的底层指针也纹丝不动！
    return view.len() + other.name.len()
}
```
* **推演诊断（发现 `R2-GAP-5`）**：
  * 这个场景证明了：把长字符串移出 Immix 堆后，**直接保存在栈上的 `local_name: String`** 切出的 `str` 视图确实不再受 `E0215` 限制（因为栈槽和 `JnStrHeapHdr` 都不会被 GC 搬迁）；
  * 但是对于**存放在 `^T` 托管对象字段里的 `cfg.name`**，只要未先拷到栈局部变量就直接调 `cfg.name.as_str()`，由于 `cfg.name` 可能是 `0b10` SSO 模式（字节嵌在 `^GcConfig` 内部随 GC 搬迁），它的 $\text{Origin}$ 依然是 `cfg`（$\text{GcTrace}$），因此 **`E0215_GC_VIEW_ACROSS_SAFEPOINT` 对 `gc_obj.field.as_str()` 依然必不可少，而对栈上 `local_str.as_str()` 则可安全豁免**！
  * 这再次印证了用 $\text{Origin}(v)$ 判定 `E0215` 的精确性：
    * `cfg.name.as_str()` 的 $\text{Origin}$ 是 `{cfg}`（类型 `^GcConfig`，本身位于 Immix 可移动堆）$\implies$ 触发 `E0215`；
    * `local_name.as_str()` 的 $\text{Origin}$ 是 `{local_name}`（类型 `String`，栈槽 + 不可移动 `JnStrHeapHdr`）$\implies$ **豁免 `E0215`**！

---

## 5. 场景组五：16B `String` 与 C FFI 边界安全 (`R2-GAP-7`)

### 场景 5.1：15 字节满载 SSO 与 `0b11` 子串的无 `\0` 结尾性质
```jenny
pub fn ffi_cstr_boundary() -> void ! CStrError {
    val s1: String = "123456789012345"               // 恰好 15 字节 SSO：Byte 0..14 为字符，Byte 15 为 0x8F（无 '\0'！）
    val s2: String = "hello_world_long_string".sub_string(0, 5)! // 5B SSO 或 >15B 的 0b11 子串（末尾紧挨着母串后续字节，无 '\0'！）

    // 跨 C FFI 传递 NUL 结尾字符串时，必须显式通过 CString 或 CStr 转换：
    var c_str = CString.from_str_checked(s1.as_str())!
    // c_str 保证末尾以 '\0' 结尾且内部不含嵌入的 '\0'
    c_str.drop()
}
```
* **推演结论（`R2-PATCH-7`）**：
  * 16B `String` 與 16B `str` 均定义为**长度前缀字节序列（Length-Prefixed UTF-8），不提供隐式结尾 `\0` 保证**。所有需要以 `\0` 结尾的 C FFI 调用必须显式使用 `std::str::cstr::{CStr, CString}`。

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
1. **`R2-PATCH-1`（形式化规范 §3.4 & §4.2）**：将内建内存特征拆分为 `TrivialCopy`、`SharedValue`（`String`、`^T`，允许无 `own` 拷贝自动 `retain`、支持 `own` 零开销移动、且 `NeedsDrop = true`）、`UniqueMove`（`*T`，强制显式 `own` 否则报 `E0211`，且 `NeedsDrop = true`）。
2. **`R2-PATCH-2`（分卷 01 §6.1 & 形式化规范 §4.3）**：明确跨函数 $\text{Origin}$ 传递仅适用于 $\text{IsView}(\tau_{\text{ret}})$；任何非视图局部变量绑定（如 `val sub: String = s.sub_string(...)`）强制重置 $\text{Origin}(\text{sub}) = \{\text{sub}\} \subseteq \text{Locals}(f)$，并在 `E0207` 中排除所有 $\text{Mode}(p_i) = \texttt{Own} \land \neg\text{IsView}(\tau_i)$ 的形参。
3. **`R2-PATCH-3`（分卷 01 §5.2.4 & 形式化规范 §4.4.2）**：明确 Arena 容器的元素级析构（当 `NeedsDrop(T)` 为真时遍历 `0..len`）与缓冲区溢出释放（仅当 `is_spilled == true` 时 `free(heap_data_ptr)`）正交解耦。
4. **`R2-PATCH-4`（分卷 02 §2.2）**：`JnStrHeapHdr` 的 `rc` 与 `hash_cache` 采用 `_Atomic uint32_t`，并在 `release` 中内置 `atomic_load_explicit(&hdr->rc, memory_order_relaxed) == 1` 单一所有者免原子指令快路径，使 `String` 100% 满足跨线程 `Send + Sync`。
5. **`R2-PATCH-5`（形式化规范 §4.3 法则 5）**：精确界定 `E0215_GC_VIEW_ACROSS_SAFEPOINT` 的触发条件为 $\text{Origin}(v)$ 中存在顶层类型为 `^T` 的托管堆根变量（如 `gc_doc.title.as_str()`，因 SSO 字节嵌在可移动的 `^GcDocument` 内）；而栈上独立 `String` 变量 `local_s.as_str()`（栈槽 + 不可移动 `JnStrHeapHdr`）天然豁免 `E0215`。
6. **`R2-PATCH-6`（形式化规范 §4.2 规则 4）**：左值覆写赋值强制遵循三步求值铁律（`① Eval RHS to __tmp -> ② Drop Old LHS -> ③ Write LHS`），确保 `s = s.sub_string(...)` 等自引用覆写 100% 零 UAF。
7. **`R2-PATCH-7`（分卷 02 §2.1–§2.2）**：明文规定 16B `String` 与 `str` 不保证结尾 `\0`，C FFI 窄化需经由 `CStr` / `CString`。
8. **`R2-PATCH-8`（分卷 02 §2.1 & 形式化规范 §3.3 / §8）**：确立 `literal <: String <: str` 一等字面量体系、前置 8B `JnLitHdr`（`ro_ptr - 4` 预置 32-bit Hash）、`get_literal() -> literal?`（只读探测返回可空 16B `literal?`）与 `create_literal() -> literal`（动态注册入池），以及字面量子串 `0b11 (hdr_offset = 0)` 哨兵规则。
