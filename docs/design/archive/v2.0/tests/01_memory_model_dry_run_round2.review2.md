# 评审意见（第二轮推演）：`01_memory_model_dry_run_round2.md`

> **评审对象**：[`01_memory_model_dry_run_round2.md`](./01_memory_model_dry_run_round2.md)（第二轮内存模型深水区推演）
> **评审基准**：[`01_memory_model_remediation.md`](./01_memory_model_remediation.md)（PATCH-01~11）、已同步合入补丁的新版规范 [`../specs/01_memory_and_ownership.md`](../specs/01_memory_and_ownership.md)、[`../specs/02_types_and_adt.md`](../specs/02_types_and_adt.md)、[`../specs/16_immix_gc_and_managed_heap_architecture.md`](../specs/16_immix_gc_and_managed_heap_architecture.md)、[`../specs/JENNY_FORMAL_SPEC_v2.0.md`](../specs/JENNY_FORMAL_SPEC_v2.0.md)
> **评审日期**：2026-10（第二轮复审）
> **总体结论**：✅ **推演质量高，建议采纳全部 7 项 R2-PATCH，但有 2 项修正要求（1 处示例标注错误、1 处并发协议缺口）与 1 处规范措辞待确认**。七个 R2-GAP 全部为真实缺陷且推演链条基本严密；与第一轮评审相比，本轮补丁已全部落盘到规范分卷与形式化规范（见 §3 核查表），规范一致性纪律执行良好。

---

## 1. 七项 R2-GAP 核验总表

| GAP | 核验结论 | 依据与备注 |
|---|---|---|
| **R2-GAP-1**（`String`/`^T` 归入第四特征 `SharedValue`） | ✅ 成立，已合入规范 | 形式化规范 §4.1（`SharedValue(τ)` 公理与赋值/传参语义，`JENNY_FORMAL_SPEC_v2.0.md:247-250`）与分卷 01 §6.3（`:245`）均已落地；与分卷 16 的 `root_rc` 管理（`val n2 = node` → `jn_gc_handle_retain`，own 移交 0 RC）完全自洽。 |
| **R2-GAP-2**（非视图绑定 `Origin(x)={x}` 重置） | ✅ 成立，推演修正确认 | 形式化规范 §4.3 溯源公理（`:286`）已写入"非视图类型绑定自身即独立数据根"。**特别肯定**：round2 对 PATCH-01 公式的修正（排除 `Own ∧ ¬IsView` 形参污染）比第一轮评审建议的版本更精确，方向正确。 |
| **R2-GAP-3**（未 Spill 的 `Vec<String>` 元素 `rc` 泄漏） | ✅ 成立，已合入规范 | 分卷 01 §5（`:157,167`）与形式化规范（`:304-305`）已改为按 `NeedsDrop(T)` 判定挂载 `JnArenaCleanupNode`，元素析构与 Spill 解耦。**注意**：分卷 01 §5.2 修复前的旧措辞"含外部资源（`*U` / `^U` / 自定义 drop）"原本确实会把 `String` 漏掉——此 GAP 抓住了规范措辞与 `NeedsDrop` 定义之间的真实错位，修复已闭环。 |
| **R2-GAP-4**（`JnStrHeapHdr.rc` 原子化） | ⚠️ 成立但**有一处并发协议缺口**，见 §2.2 | 分卷 02 §2.2（`:176`）已落地原子 `rc` + 单所有者 `relaxed == 1` 快路径；但缺少"retain-before-publish"发布顺序约定。 |
| **R2-GAP-5**（SSO-in-`^T` 的 GC 搬迁悬垂，`E0215`） | ✅ 成立，已合入规范 | 形式化规范 §4.3 法则 5（`:293`）与分卷 01（`:223`）均已明确 `gc_obj.title.as_str()` 触发 `E0215`、栈拷贝后 `local_s.as_str()` 豁免，与 round2 场景 4.1/4.2 的推演逐字吻合。 |
| **R2-GAP-6**（可变覆写三步自赋值安全协议） | ✅ 成立，已合入规范 | 形式化规范（`:274`）与分卷 01 §6.3（`:253`）均已写入"先求值 RHS → 再析构旧值 → 最后写入"；`hdr_offset = 8 + 5 = 13` 的位域验算与 8B `JnStrHeapHdr` 一致 ✓。 |
| **R2-GAP-7**（满载 SSO / `0b11` 子串无 `\0` 结尾的 C FFI 越界） | ✅ 成立，已合入规范 | 分卷 02 §2.2（`:177`）已明文规定"不保证末尾 `\0`，跨 C FFI 必须经 `std::str::cstr::{CStr, CString}`"。 |

---

## 2. 必须修正的两处问题

### 2.1 🔴 场景 1.1 示例标注错误：长字符串字面量应为 `0b00` Static，而非 `0b01` Heap Full

**位置**：`01_memory_model_dry_run_round2.md:40`

```jenny
val s2: String = "this_is_a_long_heap_allocated_string" // 形态 2 (0b01 Heap Full, 36B)：rc = 1
```

按分卷 02 §2.2（`02_types_and_adt.md:133`），字符串字面量**无论长短**均为 `static_mode (0b00)`——`.rodata` 只读段、零 RC、零堆分配。一个 36B 字面量被标注为 `0b01 Heap Full rc = 1` 与规范直接矛盾。

**影响**：场景 1.1 后续的 rc 推演链条（s2 的拷贝/释放是否触发 `rc++`/`rc--`）建立在这个错误前提上。若 s2 实为 `0b00`，则 `val s3 = s2` 应织入 **0 次** RC 操作（静态模式无 hdr），其析构也是 no-op——这恰恰是四态模型"字面量零成本"的重要性质，示例反而把它掩盖了。

**修正要求**：将示例改为 `val s2: String = String.from_str("this_is_a_long_heap_allocated_string")`（或保留字面量但改注为 `0b00 Static，零 RC`，并补充一句对比说明静态模式与堆模式在 retain/release 上的差异）。

### 2.2 🔴 R2-PATCH-4 缺少"retain-before-publish"跨线程发布顺序约定

**位置**：`01_memory_model_dry_run_round2.md:201-206`（`JnStrHeapHdr` 定义）与 `:273`（R2-PATCH-4）；对应规范落盘点 `02_types_and_adt.md:176`

**问题**：单所有者快路径的前提是"`relaxed` 读到 `rc == 1` 时，不存在其他线程正在对该 hdr 执行 retain"。但当前规范只定义了 `release` 的快路径与 `rc > 1` 时的 `acq_rel` 递减，**没有规定跨线程共享时的建立顺序**。反例：

1. 线程 A 持有 `rc == 1` 的 `String`，将副本推入 `Channel`（channel 内先执行 `rc++` 再发布指针）；
2. 若实现允许"先把指针发布到 channel，对端取出后才补 `rc++`"，则存在窗口：A 在发布后立即析构自己的副本，`relaxed` 读到 `rc == 1` 走快路径 `free`，而 B 正在并发 retain 同一块——UAF。

**修正要求**：在分卷 02 §2.2 并发安全条款与 R2-PATCH-4 中补充一条发布协议不变量：

> **跨线程/跨 Fiber 共享 `String`（或任何 `SharedValue`）时，发送方必须先在本地完成 `retain`（`rc++`，`memory_order_relaxed` 即可，但必须发生在发布之前），随后才能以 `release` 语义发布指针/副本到共享通道；接收方以 `acquire` 语义取得。** 在此不变量下，`relaxed == 1` 快路径才是安全的：若自己是唯一所有者，则不存在任何"正在途中"的对端 retain。

建议同时在形式化规范 §4.1 `SharedValue` 公理（`:248`）的"赋值与传参语义"中交叉引用该发布协议。

---

## 3. 规范同步核查（PATCH-01~11 与 R2-PATCH-1~7 落盘情况）

本轮逐一核验了规范分卷与形式化规范，补丁落盘情况良好：

| 补丁 | 落盘位置 | 状态 |
|---|---|---|
| 16B 四态 `String` 模型（PATCH-08） | `02_types_and_adt.md:114-178`（§2.2 全节，含 `JnStrHeapHdr`、四态位域、`sub_string` 语义）；形式化规范 §9 类型表 `:397` | ✅ |
| `SharedValue` 特征（R2-PATCH-1） | 形式化规范 §4.1 `:247-250`；`01_memory_and_ownership.md:245` | ✅ |
| `Origin(x)={x}` 重置（R2-PATCH-2） | 形式化规范 §4.3 `:286` | ✅ |
| Arena 元素析构与 Spill 解耦（R2-PATCH-3） | `01_memory_and_ownership.md:157,167`；形式化规范 `:304-305` | ✅ |
| 原子 rc + 单所有者快路径（R2-PATCH-4） | `02_types_and_adt.md:176` | ✅（缺发布协议，见 §2.2） |
| `E0215` 精确触发条件（R2-PATCH-5） | 形式化规范 `:293`；`01_memory_and_ownership.md:223`；诊断表 `:439` | ✅ |
| 三步覆写协议（R2-PATCH-6） | 形式化规范 `:274`；`01_memory_and_ownership.md:253` | ✅ |
| 无 `\0` FFI 边界（R2-PATCH-7） | `02_types_and_adt.md:177` | ✅ |
| `E0214` / `E0215` 诊断码登记 | 形式化规范诊断表 `:438-439` | ✅ |
| `E0208` / `E0209` 诊断码 | 形式化规范诊断表 `:432-433` | ✅ |

**一处待确认的规范措辞**：分卷 02 §2.2 原子 rc 条款（`:176`）写的是"90% 从未跨线程/跨变量共享的局部堆字符串"，而 round2 R2-GAP-4 表（`:22`）写的是"95% 未共享场景"。数字属估算无实质冲突，但建议统一口径以免后续引用混乱。

---

## 4. 遗留问题与第三轮推演建议

以下场景建议纳入第三轮推演（`01_memory_model_dry_run_round3.md`）：

1. **`Channel<SharedValue>` 缓冲的 exactly-once release**：channel 内部缓冲区持有一份 `String` 副本时，发送方 retain、接收方消费/丢弃（含 `ACTION_CANCEL` 放弃路径）两条通路的 rc 守恒推演。此场景是 §2.2 发布协议的首个实战检验场。
2. **`*in(local)` + `Vec<String>` 的逐迭代元素析构**：帧栈 Arena 在循环内反复回拨时，迭代间 `NeedsDrop` 元素的释放顺序（PATCH-04 已含"先字段析构再 restore"，建议推演一遍嵌套容器确认无遗漏边）。
3. **第一轮 Review-1 遗留项的回归确认**：cleanup 节点 `realloc` 悬垂、兄弟 Arena 先序（`b ≺_decl a`）、`FiberScope` 取消路径——round2 聚焦新 GAP，建议在 round3 开头用一节回归表格确认第一轮全部修复项在新规范文本下依然成立。
4. **`0b00` Static 模式的 `sub_string` 与 `hash_cache` 交互**：静态子串（`ro_ptr + start`）求哈希时的缓存策略——分卷 02 只规定了 `0b01` 独享 `hash_cache`、`0b11` 禁用母串缓存，`0b00` 派生子串的哈希是否每次重算（`.rodata` 不可写，无法缓存）值得推演并明文规定。

---

## 5. 评审结论

- **7/7 项 R2-GAP 核验成立**，7 项 R2-PATCH 建议全部采纳（其中 R2-PATCH-4 须按 §2.2 补充发布协议后采纳）。
- **2 处必须修正**：场景 1.1 的字面量模式标注（§2.1，修正推演稿）；retain-before-publish 协议（§2.2，修正推演稿与分卷 02）。
- **1 处建议统一**：原子 rc 条款中"90%/95%"口径（§3）。
- 规范同步纪律执行良好，PATCH-01~11 与本轮 R2-PATCH-1~7 均已落盘至对应分卷与形式化规范，无"文档间互相矛盾的旧语法"残留。

修正上述两处后，本轮推演稿可归档为内存模型设计的有效验证记录，并可按 §4 启动第三轮推演。
