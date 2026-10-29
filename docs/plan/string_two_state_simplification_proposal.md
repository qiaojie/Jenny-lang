# `String` 两态化简提案：移除 `0b10`（SSO）与 `0b11`（共享子串）

> **状态**：草案（待用户拍板）
> **提出日期**：2026-10-29
> **遵循宪章**：[`AGENTS.md`](../../AGENTS.md) §3.3（改语言的流程）、§4 第 1–3 条（先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化）
> **关联规划**：[`next_full_implementation_plan.md`](./next_full_implementation_plan.md)

---

## 1. 背景与动机

在 v2.0 规范中，`String` 被设计为 **16B 四态编码**（`0b00` 字面量池、`0b01` RC 堆母串、`0b10` 0..15B 栈内联 SSO、`0b11` 零拷贝共享子串）。进入 MVP 重写时，`0b11` 被标为 deferred（`sub_string` 退化为拷贝），但保留了 **`0b10`（栈内联 SSO）**。

经过 K0–K8 内存公理推演与 M2b-1 参考执行器实现的检验，我们发现保留 `0b10` SSO 与挂起 `0b11` 共享子串是典型的 **R-B（全路径微优化引发跨卷规则摩擦）**：

### 1.1 `0b10`（栈内联 SSO）造成的 5 处规则与实现摩擦

1. **打破“字符存储地址恒定”，引入栈内可搬移源（`AX-P-4` / H2）**：
   - `0b00` 与 `0b01` 的字符字节位于静态只读段 `.rodata` 或 RC 堆块上，无论 `String` 16B 值本身如何按位移动（`own`）或复制，底层字符地址从出生到释放恒定不变；
   - 唯独 `0b10` SSO 将 0..15B 字符直接内联在 `String` 变量的 16B 栈槽内，导致从 `s.as_str()` 派生的 `str` 视图实际上指向**栈变量 `s` 自身的内存地址**。一旦 `s` 发生按位移动或所在协程帧搬迁，`str` 立即悬垂（UAF）。
2. **污染 L0 地址稳定公理 `A7` 与 `E0712`（[`core/00 §10.1 / §11.1`](../design/specs/core/00_memory_model.md)、[`core/05 §5`](../design/specs/core/05_storage_classes.md)、[`next/02 §1.3`](../design/specs/next/02_concurrency_and_fiber.md)）**：
   - 因为编译器静态无法区分运行期 `String` 是 `0b00`、`0b01` 还是 `0b10`，规范被迫规定“`String` 内容静态一律按可搬移存储处理”；
   - 在 `async fn` 中，哪怕 `val s: String = "constant"` 处于冻结状态，从 `s` 派生的 `str` 视图跨越 `.await` 挂起点也会因“帧搬迁可能移动 SSO 内联字节”而被 `E0712_ADDRESS_REF_ACROSS_SUSPEND` 一刀切拒绝。
3. **扭曲 C ABI 传参约定与形参落点表（[`core/01 §3.2`](../design/specs/core/01_types.md)、[`core/02 §2.6`](../design/specs/core/02_ownership_and_borrowing.md)）**：
   - 16B 的不可变描述符原本可直接通过双寄存器按值传参；
   - 但为防止 `s: String` 在 `0b10` 态下按值传参导致被调方 `return s.as_str()` 指向被调方临时寄存器/栈副本，规范被迫规定同步函数默认借用 `s: String` 必须传调用方栈槽只读指针 `const JnString*`，并在 `async fn` 形参落点表中专门将 `String` 列为“按值搬入异步帧、禁止作返回视图源（`D-1′`）”。
4. **污染每一次字符读取的指令路径**：
   - 只要存在 `0b10`，`String` 的第一个 64 位字 `word0` 就可能是指针（`0b00`/`0b01`）也可能是前 8 个内联字符字节（`0b10`）；
   - 导致**每一次** `as_str()`、`len()`、`slice()`、`==`、`hash()` 都必须先执行分支 `tag == 0b10 ? &s.inline_bytes : s.ptr`，破坏了 `literal <: String <: str` 的零指令同构退化。
5. **增加 `jrt` 参考执行的建模负担**：
   - 为抓出 SSO 在 `own` 移动后旧栈槽失效的后果，`jrt` 不能只将 `String` 建模为引用计数资源（`Res`），还必须绑定所在栈槽存储单元（`Cell`）的代际号。

### 1.2 `0b11`（零拷贝共享子串，原 deferred）不应回归的 5 条理由

1. **大母串内存滞留（Pinning Leak，Java JDK 1.6 `String.substring` 经典翻车教训）**：
   - 对 50 MB 的母串调用 `sub_string(100, 32)` 取出 32B 的 `String` 存入长期数据结构，若走 `0b11` 给母块 `rc++`，会导致 50 MB 母块被 32B 子串永久钉在内存中无法释放；为缓解该问题又被迫在 API 上暴露 `detach: bool = false` 参数，将内存滞留的心智负担转嫁给用户与 LLM。
2. **破坏 `String -> str` 的 62-bit `len` 二进制同构**：
   - `0b11` 在第二个 64 位字中塞入 `{ len: 31b, hdr_offset: 31b, tag: 2b }`，破坏了 `0b00` / `0b01` / `str` 统一的 `{ ptr: 64b, len: 62b, tag: 2b }` 同构布局。
3. **无法使用 `ptr - 4` 哈希缓存（`.hash()` 从 $O(1)$ 退化为每次 $O(N)$）**：
   - `0b11` 的 `ptr` 指向母串中间，既不能读 `ptr - 4`（母串正文），也不能写母块头部的 `hash_cache`（母串全串哈希），导致 `0b11` 子串每次求哈希都必须重扫字节。
4. **引入 2 GiB（31-bit）硬上限与额外错误分支**：
   - 偏移或长度达到 2 GiB 时被迫报错或隐式退化为拷贝。
5. **`str` 借用切片已覆盖零拷贝子串需求**：
   - Jenny 已有 `s.slice(start, len) -> str` 承担 0 分配、0 RC、62-bit 长度的零拷贝切片，并由 `core/03` 静态保证不逃逸、不滞留母串；`s.sub_string(start, len) -> String` 专职承担“分配独立紧凑的新拥有型字符串”，语义完全正交。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../AGENTS.md)）

- **A（编码心智负担最低）**：**显著提升**。用户不再需要理解“为什么局部 `String` 的 `str` 视图不能跨 `.await`（而 `Vec` 缓冲区在堆上）”或“`sub_string` 要不要传 `detach: true` 防内存泄漏”。
- **B（编译期形式化安全）**：**公理化简，完备性不变**。消除 `core/00 A7`、`core/05 §5`、`next/02 §1.3` 中针对 `String` SSO 的特例分支；同步代码下 `s.as_str()` 依然由 `core/03 §3.2` 冻结绑定 `s`（防止 `rc == 1` 时 `drop s` 或覆写 `s` 释放堆块），安全保证零削弱。
- **C（性能目标）**：**用确定性的全局同构快路径置换局部微优化**：
  - 编译期字符串字面量（含空串 `""`）本来就走 `0b00` 静态池，**依然是 0 堆分配、0 引用计数**；
  - 运行期空串（`len == 0`）与单字节 ASCII 串可由 Runtime 直接映射至静态只读表返回 `0b00` 态，同样 **0 堆分配**；
  - 换来的是：**全语言所有 `String` 的 `ptr` 恒为首字节地址、`len()` 与 `as_str()` 恒为无分支单条位掩码指令、`ptr - 4` 恒有 $O(1)$ 哈希槽、16B 可直接走双寄存器传参**。

---

## 3. 核心设计变更：两态 16B `String`

### 3.1 统一 16B 同构布局（`literal` / `String` / `str` 三者 100% 二进制同构）

移除 `0b10`（SSO）并彻底删除 `0b11`（共享子串 deferred 条款），`String` 固定为 **16B 两态描述符**：

| `tag`（bits 126..127） | 形态 | 物理布局（16B） | 前置 8B 头（恒在 `ptr - 8`） | 释放语义（`drop` / 作用域出口） |
| :---: | :--- | :--- | :--- | :--- |
| **`0b00`** | 字面量 / 静态池态 | `{ ptr: *const u8, len: u62, tag: 0b00 }` | `{ immortal_rc: 0xFFFFFFFF, hash: u32 }` | 空操作 |
| **`0b01`** | 原生 RC 堆串态 | `{ ptr: *const u8, len: u62, tag: 0b01 }` | `{ rc: atomic_u32, hash_cache: atomic_u32 }` | `rc` 原子减 1，归零释放堆块 |

### 3.2 关键推论与化简

1. **三类型 100% 位同构**：
   - `literal`、`String`、`str` 的 16B 布局完全一致：`word0` 恒为非空首字节指针 `ptr`，`word1` 低 62 位恒为字节长度 `len`，高 2 位为 `tag`（`literal` 与 `str` 的 `tag` 恒为 `0b00`）。
   - `String -> str` 退化与 `s.as_str()` 恒为清零 `word1` 最高 2 位（`word1 & ~(3ULL << 62)`），**0 分支、0 内存访问**。
   - `s.len()` 对 `literal`、`String`、`str` 恒为读取 `word1 & ~(3ULL << 62)`，**0 分支**。
2. **字符存储地址终身稳定（从 `A7` 可搬移存储中除名）**：
   - `String` 的底层字符永远驻留在静态池（`0b00`）或 RC 堆块（`0b01`）上，其地址不随 `String` 16B 描述符的按位移动或协程帧搬迁而改变；
   - **同步冻结保持不变**：`s.as_str()` / `s.slice(...)` 的 `Origin` 仍记为绑定 `s`（`{s}` 或 `Place(s)`），在视图 `Live` 期间静态冻结 `s`（禁止 `mut s`、`own s`、`s = ...`、`drop s`，报 `E0202`），防止 `0b01` 堆块在 `rc == 1` 时被释放；
   - **异步挂起点解放**：在 `async fn` 中，被冻结的局部 `String` 派生的 `str` 视图跨越 `.await` 挂起点**不再触发 `E0712`**（因为帧搬迁只移动 16B 描述符，`ptr` 指向的堆块或静态池地址不变，且局部 `String` 在帧内存活至作用域出口不会提前释放）。
   - 注：`E0712_ADDRESS_REF_ACROSS_SUSPEND` 诊断码本身保留，专职拦截真正的帧内可搬移内联存储（局部定长数组 `[N]T`、帧内联结构体借用绑定等）跨挂起点。
3. **传参约定与形参落点统一**：
   - 默认只读传参 `s: String` 在 C ABI 下无需强制传栈槽指针，可直接按 16B 双寄存器传值（零计数借用，调用方绑定在调用期保活底层堆块）；
   - 从默认只读形参 `s: String` 派生的视图 `s.as_str()`，其底层字节由调用方实参持有保活，在同步函数中 `Origin = {Place(s)}` 照常允许作为返回视图流出（当调用方实参为语句级临时时，仍由 `core/03 §3.4` 禁止吸收进长寿绑定）。
4. **`sub_string` 终局定型**：
   - `s.sub_string(start: i64, len: i64) -> String ! StrError` 正式定型为独立拥有型子串（当 `len == 0` 时返回静态空串 `0b00`，当 `start == 0 && len == s.len()` 时直接 `retain` 返回 `s`，其余分配独立 `0b01` 堆块并拷贝 `len` 字节），删除“`0b11` deferred”条款。

---

## 4. 受影响的规范卷、语料与编译器消费者清单

| 类别 | 文件路径 | 修改内容 |
| :--- | :--- | :--- |
| **L0 公理卷** | [`docs/design/specs/core/00_memory_model.md`](../design/specs/core/00_memory_model.md) | §2.2 表中 `String` 改为“16B 两态（字面量态 / RC 堆串）”；§10.1“可搬移存储”与 §11.1 `A7` 承接/推论中删去“`String` 内容静态按可搬移处理 / SSO 源”表述 |
| **L0 类型卷** | [`docs/design/specs/core/01_types.md`](../design/specs/core/01_types.md) | §3.2 标题与表格改为两态（`0b00` + `0b01`），删去 `0b10` SSO 行与 `0b11` deferred 行；简化 `==`/`hash`/传参/`drop` 说明 |
| **L0 借用卷** | [`docs/design/specs/core/02_ownership_and_borrowing.md`](../design/specs/core/02_ownership_and_borrowing.md) | §2.6 物理传参约定与形参落点表：更新 `String` 默认只读传参说明 |
| **L0 视图卷** | [`docs/design/specs/core/03_views_and_origin.md`](../design/specs/core/03_views_and_origin.md) | §3.2 冻结完备性论证：删去“SSO 内联地址随移动风险”，只保留“强持有位置保活（防 `rc == 1` 释放）” |
| **L0 存储卡片** | [`docs/design/specs/core/05_storage_classes.md`](../design/specs/core/05_storage_classes.md) | §5 原生堆：计数卡片第 2、8、15、16、17 行：删去 SSO（H2 / `AX-P-4`）、`E0712` 与 `0b11` deferred 挂账 |
| **L1 标准库卷** | [`docs/design/specs/surface/03_stdlib_surface.md`](../design/specs/surface/03_stdlib_surface.md) | §4 `sub_string` 备注去掉“`0b11` deferred” |
| **vNext 并发卷** | [`docs/design/specs/next/02_concurrency_and_fiber.md`](../design/specs/next/02_concurrency_and_fiber.md) | §1.3 `E0712` 可搬移存储清單中移除“帧内 `String` 局部的内容” |
| **公理底稿与回测** | [`docs/design/memory/k0_memory_axioms.md`](../design/memory/k0_memory_axioms.md)、[`regression_catalog.md`](../design/specs/tests/regression_catalog.md) | 同步更新 A7 承接说明与回测清单基线说明 |
| **编译器与运行时** | [`compiler/runtime/jrt.ts`](../../compiler/runtime/jrt.ts) | `jrt` 注释已写明“无 SSO，全部共享缓冲”；仅需在后续 S3.4 实现 `E0712` 时不将 `String` 局部计入帧内联可搬移存储 |

---

## 5. 合并时机评估与建议

### 5.1 为什么现在或阶段 3 前合并成本极低？

1. **编译器当前实现零冲突**：
   - 现行前端（`sema` / `verify`）中，`s.as_str()` 对 `s` 的冻结走的是通用的 `core/03` 视图源冻结（无论有无 SSO 都需要冻结 `s` 以防 `drop s` 释放最后一份 `rc`），**无需修改任何现有通过的 M1–M3 检查器代码**；
   - `jrt` 参考执行器（[`compiler/runtime/jrt.ts:619`](../../compiler/runtime/jrt.ts)）在 M2b-1 实现时就已经采用了“无 SSO、全部共享缓冲”的模型；
   - 唯一受 SSO 影响的编译器静态检查点是 **`E0712_ADDRESS_REF_ACROSS_SUSPEND`（位于阶段 3 的 S3.4 切片，尚未编写代码）** 和 **阶段 4 的 C99 原生运行时 `jenny_rt.h`**。

### 5.2 两个候选合并窗口对比

| 候选窗口 | 时机 | 优点 | 缺点 |
| :--- | :--- | :--- | :--- |
| **窗口 A（推荐）：立即合并（在 S1.1 收口切入 S1.2 之前，单独立一小片或并入 S1.1 规范收口）** | **现在（阶段 1 初期）** | 1. S1.1 正好要按刚拍板的 `S1-1`~`S1-7` 批量回填 `core/02`、`core/04`、`surface/01`、`next/00`、`next/08`，顺手把 `core/00`、`core/01`、`core/03`、`core/05`、`surface/03`、`next/02` 的 SSO 条款一并清理，一次走完规范修订与 `regress.ts` 回测；<br>2. 避免在阶段 2 / 阶段 3 的推演与编码中继续背着 SSO 假定，S3.4 实现 `E0712` 时直接按干净的规则写。 | 需要在进入 S1.2 前多花约 15 分钟完成 7 个规范文件的文本修订。 |
| **窗口 B：阶段 3 开工前（S3.1 / S3.4 之前）合并** | 阶段 2 结束、阶段 3 启动时 | 不占用阶段 1 的任何时间，立即推进 S1.1 代码收口与 S1.2。 | 阶段 1–2 期间规范里仍留着已决定废弃的 SSO 与 `0b11` 条文。 |

**结论建议**：推荐选择 **窗口 A（现在拍板，与 `S1-1`~`S1-7` 规范回填同批或紧随其后落地）**——趁当前尚未开始写 `S3.4`（`E0712`）和阶段 4 C99 运行时，一次性把规范中的 SSO 与 `0b11` 包袱卸掉，后续所有切片直接建立在“两态同构 `String`”的干净基线上。
