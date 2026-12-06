# 运行期设计 · 02：同构错误注册表、三级故障拆栈与自愈遥测运行时（Error, Fault & Telemetry Runtime）

> **所属分卷**：`RT-Vol.2`（覆盖 `RT-03` 错误注册表与故障引擎、`RT-04` 类型描述符与虚表、`RT-12` 契约自愈遥测）
> **状态**：草案 v1（2026-10-30）
> **关联语言规范**：[`../core/04_errors_and_effects.md`](../reference/04_errors_and_effects.md) §1–§7、[`../next/01_traits_and_generics.md`](../reference/03_traits_and_generics.md) §3–§4、[`../next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) §11、[`../next/08_diagnostics_registry.md`](../reference/15_diagnostics_registry.md)

---

## 1. `RT-03a`：16B 同构错误注册表与 `ErrorNode` 链式管理

### 1.1 物理表示（32 位与 64 位统一 16B）

```c
typedef struct jn_error {
    uint64_t code;     // 高 32 位: TypeHash32("pkg.mod.Err"), 低 32 位: VariantHash32("Var")
    int64_t  payload;  // Tier-1 标量位域，或 heap ErrorNode 指针（32位下零扩展）
} jn_error_t;

typedef struct jn_error_variant_desc {
    uint64_t    code;                  // 完整 64 位复合错误码（按升序排列供 O(log N) 二分查找）
    const char* qualified_name;        // 如 "std.io.IoError.NotFound"
    const char* declared_message;      // 声明文案（字面量池地址）
    jn_str_t  (*custom_message_fn)(jn_error_t err); // 用户覆写的 message(self) 函数指针（无则为 NULL）
    void      (*drop_payload_fn)(int64_t payload);  // 节点变体释放函数（标量变体为 NULL）
    bool      (*extract_parent_fn)(int64_t payload, jn_error_t* out_parent); // 供 format() 遍历 parent 链
} jn_error_variant_desc_t;
```

### 1.2 `AnyError` 动态分派与 `format()` 链式拼接

1. **热路径零查表**：`if err is IoError` 编译为单条比较 `(err.code >> 32) == 0x8A3F1902u`；`if err is IoError.TimedOut(ms)` 编译为 `err.code == 0x8A3F1902_4C110021ULL`。
2. **冷路径二分查表**：仅当对擦除态 `AnyError` 调用 `.message()`、`.format()` 或作用域末尾析构 `AnyError` 时，以 `err.code` 在只读段 `__jn_error_registry` 表中二分查找 `jn_error_variant_desc_t`：
   * 若 `drop_payload_fn != NULL`，调用其释放 `ErrorNode`（递减内部 `String` 字段计数，并沿 `parent` 链循环释放，采用尾循环避免深层错误链栈溢出！）；
   * `format()` 分配单个 `StringBuf`，沿 `extract_parent_fn` 从外向内依次追加每层的 `message()`，层间以 `": "` 连接，最后 `into_string()` 零拷贝冻结返回。

### 1.3 定长 `ErrorTrace` 轨迹缓冲（零堆分配）

每执行载体（线程/纤程）内嵌定长轨迹栈 `jn_error_trace_t`（`K = 4` 层嵌套 `catch` × 每层 `N = 32` 帧）：
* `raise` 处重置当前层计数为 1 并记录 `{ file_lit, line, col, fn_name }`；
* 每次经 `?` 或 `.await?` 向上冒泡时，若 `count < 32` 则追加一帧（超出则递增 `omitted_frames` 计数器）；
* 进入 `catch err { ... }` 时冻结当前层供 `err.format_with_trace()` 读取，正常离开 `catch` 块时弹出当前层。

---

## 2. `RT-03b`：三级故障（Fault）处置与隔离单元拆栈引擎

对应 [`core/04_errors_and_effects.md`](../reference/04_errors_and_effects.md) §7 与 [`next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) §11：

### 2.1 故障三级分类与行为矩阵

| 故障级别 | 典型故障码 | `panic = abort`（开发/测试默认） | `panic = contain`（生产发布默认） |
| :--- | :--- | :--- | :--- |
| **致命级 (Fatal)** | `OUT_OF_MEMORY`, `STACK_ALLOC_FAILED`, `CORRUPTED_STATE`, `FFI_BOUNDARY_FAULT` | 输出结构化诊断 → 立即 `abort()` | 输出结构化诊断 → 立即 `abort()`（进程状态已不可信，不可包含） |
| **可恢复级 (Recoverable)** | `INDEX_OUT_OF_BOUNDS`, `INTEGER_OVERFLOW`, `DIVIDE_BY_ZERO`, `REFCOUNT_OVERFLOW`, `DEADLOCK_DETECTED`, `CONTRACT_VIOLATION` | 输出结构化诊断 → 立即 `abort()` | 若在根域主线程：终止进程；<br>若在子纤程 / `SyncContext` / `WorkPool` 任务：**启动隔离单元拆除（Teardown）**，向父级汇交 `TaskError.Faulted` |
| **轻微级 (Minor)** | 诊断事件、Debug 模式下的 `GC_CYCLE_LEAK_DETECTED` | 写诊断日志/回调，**继续执行** | 写诊断日志/回调，**继续执行** |

### 2.2 `panic = contain` 隔离单元拆栈协议（Unwind / Teardown State Machine）

在阶段 4 C99 后端中，为避免依赖 C++ 异常表（`.eh_frame`）带来的跨平台 ABI 脆弱性，可恢复故障拆栈采用**作用域析构帧链（Cleanup Frame Stack）+ 无栈状态机早退 / `setjmp` 边界锚点**：
1. 当前任务标记 `fiber->state = FIBER_FAULTED`；
2. 沿当前任务注册的 LIFO 清理链依次调用局部变量的 `drop`、释放持有的 `KR`（Arena 读计数）与 `KA`/`KB`（GC 守卫）；
3. **写锁自动中毒（Poisoning）**：若拆栈过程中释放了正在持有的 `shared(mutex)` 独占锁或 `shared(rwlock)` 写锁，将该同步控制块的 `poisoned` 标志置为 `true`（后续其他任务获取该锁时返回 `SyncError.Poisoned`）；
4. **等待子任务先终止（A13 铁律）**：若拆栈经过活跃的 `FiberScope`，自动向该作用域的所有子任务广播取消，并挂起拆除续点直至全部子任务退出后，才继续向上拆除父帧。

---

## 3. `RT-04`：运行时类型描述符与契约自愈遥测（Telemetry）

### 3.1 `__jn_type_desc_t` 统一类型描述符

```c
typedef struct jn_type_desc {
    uint64_t    type_id;       // 64-bit FNV-1a 全限定类型哈希（链接期唯一性校验）
    uint32_t    size;          // sizeof(T)
    uint16_t    align;         // alignof(T)
    uint16_t    pred_flags;    // 位掩码: TrivialCopy | SharedValue | NeedsDrop | GcTrace | Send | Sync
    const char* name;          // 类型全限定名
    void      (*drop_fn)(void* self);
    bool      (*eq_fn)(const void* a, const void* b);
    uint64_t  (*hash_fn)(const void* self);
    void      (*trace_fn)(void* self, void (*visit)(void* gc_ptr));   // 仅 cyclic（及 rc_only Debug）模式生成
    void      (*detach_fn)(void* self, void (*detach)(void* gc_ptr)); // 仅 cyclic（及 rc_only Debug）模式生成
} jn_type_desc_t;
```

### 3.2 `Heal@k` 契约违例结构化遥测格式

当 `.jni` 蓝图中的 `requires`、`ensures` 或 `invariant` 在运行期求值为 `false` 时，`__jn_contract_fail` 输出标准化单行 JSON 遥测块（供 `spindle test --heal` 精确解析并反馈给编码模型）：

```json
{"event":"CONTRACT_VIOLATION","kind":"requires","module":"std.collections.vec","fn":"slice","expr":"0 <= start && start <= end && end <= self.len()","loc":"vec.jni:42:5","args":{"start":-1,"end":5,"self.len()":10},"fix_recipe":"Ensure caller clamps or validates start >= 0 before invoking slice()."}
```
