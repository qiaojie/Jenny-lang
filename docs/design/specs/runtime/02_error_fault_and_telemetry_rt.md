# 运行期设计 · 02：同构错误注册表、三级故障拆除与三族类型描述符运行时（Error, Fault & Type Descriptors Runtime）

> **所属分卷**：`RT-Vol.2`（覆盖 `RT-03` 错误注册表与故障拆除引擎、`RT-04` 三族类型描述符与多态分派、`RT-12a` 契约自愈遥测）
> **状态**：✅ 已拍板冻结（v2.2，2026-12-06 随 [`P-12 v2.1`](../../archive/v0.2-landed-proposals/runtime_library_architecture_proposal.md#81-拍板结论2026-12-06) 整案拍板，作为 `M0.2.3` `C99` 实施基准；2026-12-07 `C99-1a` 同步修正 §3.1 `jn_vtable_hdr_t` 头部为 6 槽以严格对齐现行规范 [`R03` §2.2](../reference/03_traits_and_generics.md)——注：`P-12 §3.1 RT-04`（L99）仅作 4 字段概览，字段顺序与槽位一律以 `R03 §2.2` 及本卷 §3.1 为准；前期修订与复核见 `P-12` 附录 B～D）
> **适用里程碑**：`v0.2` `M0.2.3`（`C99-0`/`C99-1` 单线程同步底座；§1.3 `ErrorTrace` 与 §2.2 并发子纤程/锁中毒分支由 `JENNY_RT_ENABLE_FIBER` 门控留至 `v0.4`）
> **关联语言规范**：[`R03` §2–§3](../reference/03_traits_and_generics.md)、[`R04` §1–§6](../reference/04_errors_and_effects.md)、[`R15` §4](../reference/15_diagnostics_registry.md)、[`C01` §1.5/§11](../candidate/01_concurrency_and_fiber.md)

---

## 1. `RT-03a`：16B 同构错误注册表与 `ErrorNode` 链式管理

### 1.1 物理表示与归一化错误码（32 位与 64 位统一 16B，对齐 [`R04` §1–§2](../reference/04_errors_and_effects.md)）

```c
typedef struct jn_error {
    uint64_t code;     // 高 32 位: fnv1a32(NormalizedErrorTypeKey), 低 32 位: fnv1a32("VariantName")
    int64_t  payload;  // Tier-1 (<=8B) 标量位域，或 heap ErrorNode 指针（32位下零扩展）
} jn_error_t;

typedef struct jn_error_variant_desc {
    uint64_t    code;                  // 完整 64 位复合错误码（按升序排列供 O(log N) 二分查找）
    const char* qualified_name;        // 如 "std.io.IoError.NotFound" 或 "BoundsError.IndexOutOfBounds"
    const char* declared_message;      // 声明文案（静态字面量池地址）
    jn_str_t  (*custom_message_fn)(jn_error_t err); // 用户覆写的 message(self) 函数指针（无则为 NULL）
    void      (*drop_payload_fn)(int64_t payload);  // 节点变体迭代释放函数（标量变体为 NULL）
    bool      (*extract_parent_fn)(int64_t payload, jn_error_t* out_parent); // 供 format() 遍历 parent 链
} jn_error_variant_desc_t;
```

* **高 32 位包身份键归一化规则（`R04 §1.1(d)(e)`，零本机绝对路径）**：
  * 语言内建具名错误（`BoundsError`、`CastError`、`StrError`、`HandleError`、`ArenaError` 等）：固定取 `"builtin.<ErrorName>"`；
  * 标准库模块错误：取 `"std.<mod>.<ErrorName>"`；
  * 本地路径包错误：取相对构建入口包根的正斜杠归一化路径（入口包 `path:.`，依赖如 `path:deps/acme`），与 `typeid<T>()` 同一口径。

### 1.2 `AnyError` 动态分派与 `format()` 链式拼接

1. **热路径零查表**：`if err is IoError` 编译为单条比较 `(err.code >> 32) == TYPE_HASH_IoError`；`if err is IoError.TimedOut(ms)` 编译为 `err.code == FULL_CODE_TimedOut`。
2. **冷路径二分查表与尾循环释放**：仅当对擦除态 `AnyError` 调用 `.message()`、`.format()` 或析构 `AnyError` 时，以 `err.code` 在只读段 `__jn_error_registry` 表中二分查找 `jn_error_variant_desc_t`：
   * 若 `drop_payload_fn != NULL`，释放 `ErrorNode` 内部 `String` 字段计数，并**采用迭代循环（而非递归）沿 `parent` 链逐级释放**，防止深层错误链爆栈；
   * `format()` 从外向内依次拼接每层的 `message()`，层间固定以 `": "` 连接。

### 1.3 定长 `ErrorTrace` 轨迹缓冲（*`JENNY_RT_ENABLE_FIBER = 1`，随 `v0.4` 生效*）

> **分期门禁**：对齐 [`R04` §2.5](../reference/04_errors_and_effects.md)，`v0.2`（`M0.2.3`）与 `v0.3` 同步构建默认不启用 `ErrorTrace`（0 字节开销）；`v0.4` 开启并发与纤程后，每载体嵌定长 `jn_error_trace_t`（`K = 4` 层嵌套 `catch` × 每层 `N = 32` 帧），支撑 `catch` 块内 `err.format_with_trace()`。

---

## 2. `RT-03b`：三级故障（Fault）分级、同步清理帧链与拆除二次故障升格

严格对齐 [`R04` §6](../reference/04_errors_and_effects.md)、[`R15` §4](../reference/15_diagnostics_registry.md) 现行故障表及 [`D332`](../../../ledger/compiler.md#d332) / `B3 K7` 形式化定理：

### 2.1 现行运行期故障三级分类与行为矩阵（已剔除全部退役故障名）

| 故障级别 | 故障名（[`R04` §6.5](../reference/04_errors_and_effects.md) / [`R15` §4](../reference/15_diagnostics_registry.md)） | `v0.2` / `v0.3` 单线程同步行为 | `v0.4` 并发隔离单元（`panic = contain`）行为 |
| :--- | :--- | :--- | :--- |
| **致命级 (Fatal)** | `OUT_OF_MEMORY`, `STACK_OVERFLOW`, `HANDLE_POOL_DESTROYING`, `FAULT_DURING_TEARDOWN` *(G-59)*, `FFI_BOUNDARY_FAULT` *(v0.3)*, `DOMAIN_SEALED_ACCESS` *(v0.4，@tls static / FiberLocal 受 E0109 门禁)* | 输出零裸地址结构化诊断 → 立即终止进程（`abort` / 非零退出），不执行进一步拆栈 | 同左立即终止进程（进程或域不变量已不可信，不可包含） |
| **可恢复级 (Recoverable)** | `INTEGER_OVERFLOW`, `DIVIDE_BY_ZERO`, `INDEX_OUT_OF_BOUNDS`, `BAD_LENGTH`, `CONTRACT_VIOLATION`, `REFCOUNT_OVERFLOW`, `RUNTIME_BORROW_VIOLATION`, `ARENA_STALE_ACCESS`, `BORROW_COUNT_OVERFLOW` *(另 `DEADLOCK_DETECTED` 归 v0.4)* | • **普通 `main` 入口**：打印诊断后终止进程；<br>• **`jenny test --backend=c99` 单测域隔离**：若 `in_teardown == 0`，沿当前单测域 `cleanup_top` LIFO 清理局部与守卫并执行域退出第 2～7 步后标记该 `test` 故障；**若 `in_teardown > 0`，立即升格为致命级 `FAULT_DURING_TEARDOWN`！** | 若在根域主线程：终止进程；若在子纤程 / `SyncContext` / `WorkPool` 任务且 `in_teardown == 0`：执行隔离单元拆除，向父级汇交 `TaskError.Faulted` |
| **轻微级 (Minor)** | `HANDLE_DESTROY_WITH_LIVE_GUARD`, `GC_CYCLE_LEAK_DETECTED` *(G-59)* | 写入诊断事件流（`diag_event`）并**继续正常执行**（测试运行器开启 `--strict-handles` 或 `--strict-gc-cycles` 时在测试收尾判为失败） | 同左写诊断事件并继续执行 |

> **故障状态分流说明（`P-38 Q16 = A` + 台账 [`G-59`](../../../ledger/spec_gap_ledger.md) `R-1 = A`）**：
> 1. 内建 `FaultCode` 枚举共 17 个非退役变体，`libjenny_rt` 对全部 17 项均提供 `FaultCode.name()` 字符串映射；
> 2. `DOMAIN_SEALED_ACCESS` 仅在访问已封闭的 `@tls static` / `FiberLocal` 时触发，现行受 `E0109` 门禁归属 `v0.4`（`R15 §4` 状态维持 `vnext`），`v0.2`/`v0.3` 运行期不触发；
> 3. `FAULT_DURING_TEARDOWN` 与 `GC_CYCLE_LEAK_DETECTED` 在 `R04 §6.5–§6.6` 及 `R13 §10–§11` 现行正文中已生效并在 `jrt` 验收，按用户裁定 `R-1 = A` 随 `P-12` 整案拍板在 `R15 §4` 由 `vnext` 翻转为 `现行`；
> 4. `EXCLUSIVE_VIOLATION` 明确仅为 `jrt` 参考执行的独占视图标签栈预言机故障，**C99 原生后端不发射该故障**（因此 `libjenny_rt v1` 在 `v0.2` 活跃发射其余 **14 项**故障）；已退役旧名 `STACK_ALLOC_FAILED`、`ARENA_BORROW_VIOLATION`、`REFCOUNT_SATURATED` 严禁出现。

### 2.2 同步清理帧链与拆除期二次故障升格协议（`D332` + `B3 K7`）

为保持 100% 标准 C99 可移植性（零 C++ `.eh_frame` 依赖）：

```c
typedef struct jn_cleanup_frame {
    struct jn_cleanup_frame* prev;
    void (*cleanup_fn)(void* frame_ctx);
    void* frame_ctx;
} jn_cleanup_frame_t;
```

1. **正常与错误路径（`return` / `?` / `raise`）**：由 C99 生成器直接在词法出口生成确定性的局部 `drop` 与守卫解锁代码，零 `longjmp` 开销；
2. **单测隔离可恢复故障拆栈**：测试运行器在每个 `test` 入口建立 `setjmp` 锚点；触发首次可恢复故障时，沿 `domain->cleanup_top` LIFO 弹出并执行清理回调（局部析构、释放 `KR` / `KA` / `KB` / `borrow` 守卫），随后进入 `RT-Vol.4` §4 域退出第 2～7 步；
3. **拆除期二次故障硬升格铁律（`in_teardown` 门控）**：
   - 在以下两个拆除区间内，域状态 `domain->in_teardown` 置为非零：① `gcRelease` 归零析构队列 `destroy_queue` 排空期间（[`D332`](../../../ledger/compiler.md#d332)）；② 拆栈清理帧链回滚与域退出第 2～7 步执行期间（形式化 `B3 K7`）；
   - 一旦在 `in_teardown > 0` 期间再次发生任何原本属于**可恢复级**的故障（如自定义 `drop` 内部发生除零或越界），`__jn_fault_recoverable` 检测到 `in_teardown > 0`，立即记录原故障原因并**升格调用致命级 `__jn_fault_fatal(JN_FAULT_DURING_TEARDOWN, ...)` 中止执行**（轻微级事件仍只记录不升格，自身为致命级的照报原致命故障名）。
4. *（`v0.4` 并发扩展）* `shared(mutex/rwlock)` 拆栈写锁中毒（`Poisoned`）与 `FiberScope` 等待全部子任务终止后再拆父帧（`A13`），随 `v0.4` `JENNY_RT_ENABLE_FIBER = 1` 接入。

---

## 3. `RT-04`：三族正交类型描述符与 `RT-12a` 契约遥测

### 3.1 消除单表混杂：正交拆分三族只读描述符（对齐 [`R03` §2.2/§3.2](../reference/03_traits_and_generics.md) 与 [`S2.6`](../../../plan/archive/s2_6_lower_layer_design.md)）

早期草案将虚表、泛型字典与 GC 追踪塞入单一结构，现严格按现行规范拆分为三族各司其职的 `.rodata` 常量表：

```c
// 1. dyn Trait / mut dyn Trait 虚表公共头（R03 §2.2，头 0..5 固定，6.. 为 Trait 方法槽）
typedef struct jn_vtable_hdr {
    uint64_t type_id;                                                 // 头 0: 64-bit 复合 FNV-1a 指纹（支撑 `is Concrete(b)` 单指令比较向下转型）
    void   (*drop_fn)(void* self);                                    // 头 1: 供 heap dyn Trait 析构与消费转型使用（TrivialCopy 为 NULL）
    uint64_t size;                                                    // 头 2: sizeof(Concrete)
    uint64_t align;                                                   // 头 3: alignof(Concrete)
    void   (*trace_fn)(void* self, void (*visit)(void* gc_obj));      // 头 4: MayContainStrongGc 标记遍历（无 gc 时为 NULL）
    void   (*detach_fn)(void* self, void (*detach)(void** gc_slot));  // 头 5: MayContainStrongGc 拆边清槽（与 trace_fn 同为空或非空）
} jn_vtable_hdr_t;

// 2. Debug / @dynamic 字典传递模式十元组类型描述符（严格逐槽对齐 R03 §3.2 槽位 0..9！）
typedef struct jn_type_dict {
    uint64_t type_id;                                                 // 槽 0: 视图类型置 0
    uint64_t size;                                                    // 槽 1: sizeof(T)
    uint64_t align;                                                   // 槽 2: alignof(T)
    void   (*copy_fn)(void* dst, const void* src);                    // 槽 3: 按位浅拷贝 / memcpy
    void   (*drop_fn)(void* self);                                    // 槽 4: NeedsDrop 析构（否则 NULL）
    void   (*retain_fn)(void* self);                                  // 槽 5: SharedValue retain（否则 NULL）
    void   (*release_fn)(void* self);                                 // 槽 6: SharedValue release（否则 NULL）
    void   (*trace_fn)(void* self, void (*visit)(void* gc_obj));      // 槽 7: MayContainStrongGc 标记遍历
    void   (*detach_fn)(void* self, void (*detach)(void** gc_slot));  // 槽 8: MayContainStrongGc 拆边清槽
    bool     is_direct_gc;                                            // 槽 9: 是否为直接强指针 gc U / gc? U（供 R02 §4 字段重排偏移计算）
} jn_type_dict_t;

// 3. GC 托管对象与复合根紧凑类型表项（归属 RT-08，由 backend/lower/gc_typeinfo.ts 同源生成，rc_only Release 物理裁剪 trace/detach）
typedef struct jn_gc_type_desc {
    const char* name;
    void      (*drop_fn)(void* payload);                              // 释放非 gc 原生字段并对直接强 gc 字段递减 rc
#if JENNY_RT_GC_MODE >= 2
    void      (*trace_fn)(void* payload, void (*visit)(void* gc_obj));
    void      (*detach_fn)(void* payload, void (*detach)(void** gc_slot));
#endif
} jn_gc_type_desc_t;
```

### 3.2 `RT-12a`：`Heal@k` 契约违例结构化遥测格式

当 `.jni` 蓝图中的 `requires`、`ensures` 或 `invariant` 在运行期求值为 `false` 时，`__jn_contract_fail` 输出单行无裸地址 JSON 遥测块，随后转入 `__jn_fault_recoverable(JN_FAULT_CONTRACT_VIOLATION, ...)`：

```json
{"event":"CONTRACT_VIOLATION","kind":"requires","module":"std.slice","fn":"subslice","expr":"0 <= start && start <= end && end <= s.len()","loc":"slice.jni:42:5","fix_recipe":"Ensure caller clamps or validates 0 <= start <= end <= s.len() before calling subslice()."}
```
