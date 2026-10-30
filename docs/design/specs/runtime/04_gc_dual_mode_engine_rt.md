# 运行期设计 · 04：双模式托管堆 GC 引擎（`tracing` vs `rc_only`）运行时

> **所属分卷**：`RT-Vol.4`（覆盖 `RT-08` 托管堆 GC 引擎）
> **状态**：草案 v1（2026-10-30）
> **关联语言规范**：[`../next/03_gc_and_managed_heap.md`](../next/03_gc_and_managed_heap.md)、[`../core/05_storage_classes.md`](../core/05_storage_classes.md) §8、[`../proposal/gc_acyclic_compile_option_proposal.md`](../proposal/gc_acyclic_compile_option_proposal.md)（P-04）

---

## 1. 设计总览与编译期双策略切换

托管堆 `gc T` 属于**执行域局部（Domain-Local，`!Send`）**存储。根据 [`next/03_gc_and_managed_heap.md`](../next/03_gc_and_managed_heap.md) 的语义 D（D-a 首版实现：统一引用计数 + 后备追踪）与提案 P-04（`gc_policy = "rc_only"`），运行期 `RT-08` 支持通过编译宏 `JENNY_GC_POLICY_RC_ONLY` 在两种模式间切换：

| 运行期子机制 | `gc_policy = "tracing"`（默认） | `gc_policy = "rc_only"`（Debug/Test） | `gc_policy = "rc_only"`（Release） |
| :--- | :---: | :---: | :---: |
| **`strong_rc` 即时递减与级联释放** | ✅ 启用 | ✅ 启用 | ✅ 启用 |
| **`gc(weak)` 弱引用与墓碑控制** | ✅ 启用 | ✅ 启用 | ✅ 启用 |
| **隐式守卫 `KA`（访问锁）/ `KB`（借用保活）** | ✅ 启用 | ✅ 启用 | ✅ 启用 |
| **域内活跃对象侵入式双向链表** | ✅ 启用 | ✅ 启用（仅供第 5 步查环） | ❌ **物理裁剪（0 字节）** |
| **影子栈 (`ShadowFrame`) 与 `composite_roots`** | ✅ 启用 | ❌ 裁剪 | ❌ **物理裁剪** |
| **后备标记-两遍清扫收集器 (`trace_fn`/`detach_fn`)** | ✅ 启用 | ❌ 裁剪（仅域退出第 5 步查 `rc > 0`） | ❌ **物理裁剪** |

---

## 2. `gc T` 对象头布局与对象状态机

### 2.1 对象头物理结构

```c
typedef enum jn_gc_obj_state {
    JN_GC_LIVE         = 0, // 正常存活
    JN_GC_DEAD         = 1, // 清扫第一遍：逻辑已死（不可经 weak 升级，等待摘除子边）
    JN_GC_PENDING_FREE = 2  // 清扫第二遍：子边已摘除，等待物理释放（或 weak_rc 归零）
} jn_gc_obj_state_t;

typedef struct jn_gc_hdr {
    uint32_t strong_rc;              // 强引用计数（含变量持有 + KB 借用保活计数）
    uint32_t weak_rc;                // 弱引用计数（+1 表示本体存活对内存块的保活票）
    uint16_t ka_active_borrows;      // KA 动态独占访问守卫计数（防重入写冲突）
    uint8_t  state;                  // jn_gc_obj_state_t
    uint8_t  mark_bit;               // 后备追踪颜色位（仅 tracing 模式使用）
    const jn_type_desc_t* desc;      // 类型描述符（含 drop_fn / trace_fn / detach_fn）
#if !defined(JENNY_GC_POLICY_RC_ONLY) || !defined(NDEBUG)
    struct jn_gc_hdr* prev;          // 域内所有托管对象双向链表（Release rc_only 下裁剪）
    struct jn_gc_hdr* next;
#endif
} jn_gc_hdr_t;
```

### 2.2 无环对象的确定性即时回收路径（`strong_rc` 归零）

由于含 `gc` 的类型禁止定义用户自定义 `drop` 钩子（`E0213`），当 `strong_rc` 在运行期递减至 `0` 时：
1. 若 `hdr->ka_active_borrows != 0`，立即触发动态借用冲突故障 `RUNTIME_BORROW_VIOLATION`；
2. 将 `hdr->state` 置为 `JN_GC_DEAD`（使一切指向该对象的 `gc(weak) T` 的 `.upgrade()` 立即返回 `null`）；
3. 沿 `desc->drop_fn`（编译器合成的字段级释放函数）释放对象内部持有的非托管资源（如 `String`、`Vec`、`heap` 字段），并对内部 `gc` 子字段递减 `strong_rc`（采用显式工作栈迭代释放，防止超长链表递归爆栈！）；
4. 从域对象链表摘除该节点，递减 `weak_rc` 的本体保活票；若 `weak_rc == 0` 则立即调用 `__jn_free` 归还内存，否则置为 `JN_GC_PENDING_FREE` 待最后一个 `gc(weak)` 消失时释放头块。

---

## 3. `tracing` 模式：影子栈、六类复合根与两遍清扫（Two-Pass Sweep）

### 3.1 根枚举体系（对应 [`next/03`](../next/03_gc_and_managed_heap.md) 06 号推演 R1–R7）

每个包含 `gc` 堆域的执行上下文（主线程或 `SyncContext`）维护 `jn_gc_domain_t`：
1. **影子栈（Shadow Stack）**：每个持有 `gc` 局部变量的栈帧将 `jn_shadow_frame_t { prev, num_roots, void** roots }` 链入域顶；
2. **六类复合根注册表（`composite_roots`）**：当 `Vec<gc T>`、`HashMap<K, gc T>`、`HandleTable`、冷纤程帧（Cold Fiber Frame）、栈闭包环境或 `FiberLocal` 槽位持有强 `gc` 引用时，注册至域复合根表；
3. **写屏障与分配阈值**：当累计分配字节超过阈值时，在安全点触发后备标记-清扫。

### 3.2 两遍清扫协议（彻底阻断终结期复活与悬垂访问）

在标记阶段从影子栈与 `composite_roots` 出发，通过 `desc->trace_fn` 标记所有可达对象后，对全部不可达（`mark_bit == 0`）的成环孤岛对象执行严格的**两遍清扫**：
* **第一遍（批量标记 `JN_GC_DEAD` + 释放非 GC 资源 + 摘除环内边）**：
  1. 将本轮所有不可达对象统一置为 `state = JN_GC_DEAD`（保证同轮死亡对象之间的任何弱引用升级均看到 `null`）；
  2. 对每个死亡对象调用非 GC 字段清理，并调用 `desc->detach_fn` 仅将环内子引用置空（不触发级联 RC 递减，避免重复访问同轮白对象）；
  3. 将状态推进为 `JN_GC_PENDING_FREE`。
* **第二遍（物理回收）**：
  遍历本轮 `JN_GC_PENDING_FREE` 列表，递减本体保活票；`weak_rc == 0` 者立即物理 `free`。

---

## 4. 域退出 7 步协议与 `rc_only` 第 5 步精确环检测

当 `SyncContext` 或主程序执行域结束时，按 [`next/03`](../next/03_gc_and_managed_heap.md) §12 执行 7 步协议：
1. **第 1 步（封闭入口）**：置 `domain->sealed = true`（此后任何新分配或访问触发 `DOMAIN_SEALED_ACCESS`）；
2. **第 2 步（等待子纤程）**：等待域内所有子纤程终止并析构其帧；
3. **第 3 步（清理 `FiberLocal`）**：按逆序析构所有域局部槽位；
4. **第 4 步（清理 `HandleTable` 内容）**：销毁句柄表中残余对象的强引用（保留表头至第 7 步）；
5. **第 5 步（清扫残余 `gc` 对象）**：
   * **`tracing` 模式**：执行最终一轮根清零后的两遍清扫，回收所有残余强引用环；
   * **`rc_only` Debug/Test 模式**：由于第 1–4 步已释放全部外部根且所有无环对象均已随 `strong_rc == 0` 级联释放并摘出链表，**此时域链表若非空，链表上剩余的每一个对象 100% 属于未解开的强引用环（0 误报）**！运行时遍历残余链表，聚合各类型的残留实例数与字节数，向诊断通道输出 `W_RT_GC_CYCLE` 报告；
   * **`rc_only` Release 模式**：无操作（0 指令开销）。
6. **第 6–7 步**：释放句柄表表头、Arena 表与域控制块内存。
