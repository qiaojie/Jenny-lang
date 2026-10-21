# 全量语言规范推演 · Step 2：Trait 契约、泛型多态、三层错误与副作用掩码（分卷 04 / 05 + 形式化规范 §3.3 / §5 / §6）纸面推演报告

> **推演方法**：同 Step 1 ——“场景构造 → 逐语句降级推演 → 跨卷规则碰撞 → 缺陷收敛闭环”。
> **推演基线**：HEAD = `0c5f361` + Step 1 报告（[`02_03_types_and_control_flow_dry_run.md`](./02_03_types_and_control_flow_dry_run.md)，其中 S1-GAP-1/12 的裁定结果直接影响本步场景 2）。
> **覆盖范围**：[分卷 04](../specs/04_traits_and_generics.md)（182 行全量）、[分卷 05](../specs/05_errors_and_effects.md)（243 行全量）、[形式化规范](../specs/JENNY_FORMAL_SPEC_v2.0.md) §3.3 / §5 / §6（兼及 §2 文法、§8 ABI、§9 诊断码交叉核验），跨卷碰撞涉及 [分卷 01](../specs/01_memory_and_ownership.md) §6.3.5 与 [分卷 02](../specs/02_types_and_adt.md)。
> **严重度约定**：🔴 致命 / 🟠 高危 / 🟡 中低危，同 Step 1。

---

## 0. 核验通过项（两卷主干与形式化规范的闭环一致性）

| 核验点 | 结果 |
| :--- | :--- |
| 16B 错误 ABI `{ code: u64, payload: i64 }`（RAX+RDX 双寄存器）与 `E -> AnyError` 零指令擦除 | ✅ 05 §3.1 ↔ 形式化 §3.3.2（T-ErrUp）↔ §8 `T ! E` 行三处一致 |
| `VTable` 头部布局（`type_id` / `drop_fn` / `size` / `align`）与 64 位类型指纹 `[PkgHash32\|TypeHash32]` | ✅ 04 §2.2 ↔ 形式化 §8 `dyn Trait` 行 ↔ §3.3.4（T-DynDown）一致 |
| 64 位复合错误码 `[TypeHash32\|VariantHash32]`、Tier-1 位域打包、Tier-3 `^PayloadStruct` 4B `JnGcHandle` 兜底 | ✅ 05 §2.3/§3.2 ↔ 01 §6.3.5 一致 |
| 里氏契约三法则（副作用子集 / `requires` 逆变 / `ensures` 协变） | ✅ 04 §1.4.3 ↔ 形式化 §6.2 逐条对应 |
| `mask [Sync]` 锁守卫零逃逸（`E0709`）与 `W0710` 审计信号 | ✅ 05 §6.3 ↔ 形式化 §5.2 一致；05 的 `KvStore.get` 示例经逐语句推演：`return guard.lookup_and_touch(key)` 先求值返回表达式、再在作用域出口按 LIFO 析构 `guard`，锁在函数返回前 100% 释放，满足 `E0709` ✅ |
| `TraceFrame` 64 位位域（`fn_sym_id:32 \| frame_kind:2 \| await_state:10 \| line_no:20`）与 16 槽 128B Fiber 局部环 | ✅ 05 §4 ↔ 形式化 §8 一致 |
| 错误载荷内 `^T` 保持 4B 词法根句柄（`root_rc >= 1`，常驻 `active_head`，免挂 `composite_roots`） | ✅ 05 §3.2 ↔ 01 §6.3.5 一致 |
| 拒绝隐式鸭子类型 + 空块盖章 `impl Trait for Type {}` | ✅ 04 §1.4 ↔ 形式化 §3.3.3 一致 |

---

## 1. 场景一推演：三态 `dyn Trait` / `*dyn Trait` / `^dyn Trait` 与存储铁律

### 1.1 🔴 致命发现：04 §2.1 宣称 `^v` 可隐式擦除为栈借用 `dyn Trait`，与形式化规范直接矛盾（S2-GAP-1）

**碰撞点逐句对比**：
- 04 §2.1 表格：`dyn Trait`（栈绑定借用胖指针）一行的“核心工程特性”写明——“只要 `T` 声明了 `impl Trait for T`，调用方无论手头是栈上值 `v`、原生堆 `*v` **还是托管堆 `^v`**，均可像 Go 一样直接隐式传入 `elem: dyn Drawable`”；
- 形式化规范 §3.3.3（T-DynUp）明确加注：“托管共享对象 `^T` **因禁止创建栈借用视图 `dyn I`**，统一使用托管多态句柄 `^dyn I`”；
- 形式化规范 §4.3 法则五（`E0215`）：严禁从任何 `^T` 创建满足 `IsView` 的视图，而 `IsView(dyn Trait) = true`。

**后果推演**：若按 04 §2.1 实现，`render_element(my_gc_widget, mut canvas)` 会将 `data_ptr` 指向 Immix 可移动堆块内部，形成一个 16B 栈上胖指针视图；被调函数内任何 `AllocGC` 安全点触发压缩疏散后，`data_ptr` 悬垂 → UAF。这正是 `E0215` 要根除的通道，04 §2.1 把它重新开了出来。

**修复（S2-PATCH-1）**：04 §2.1 表格删除“还是托管堆 `^v`”字样，改为：“`^v` 只能隐式向上擦除为 **`^dyn Trait`**（托管多态句柄），严禁擦除为栈借用 `dyn Trait`（违者报 `E0215`）”。

### 1.2 🟠 发现：`^dyn Trait` 的物理表示未定义（S2-GAP-3）

形式化规范 §8 将 `dyn Trait` / `*dyn` / `^dyn` 合并为一行 16B `{ data_ptr: *void, vtable_ptr: *const VTable }`。逐语句推演 `^dyn` 词法根的生命周期：

1. `val w: ^dyn Widget = my_gc_btn`——按 01 §6.4，词法根必须持有 4B `JnGcHandle`（`root_rc >= 1`）以免疫 GC 搬迁；但 16B 布局中 `data_ptr` 是 8B 裸指针，**没有句柄槽位**；
2. 若 `data_ptr` 直接存裸地址，则 `w` 跨过任何 `AllocGC` 安全点后悬垂（违反三级传参 ABI 的“跨安全点严禁驻留裸指针”公理）；
3. 若 `data_ptr` 改存 4B `JnGcHandle`（零扩展），则每次虚调用前需经句柄池解引用拿当前地址——可行，但与 §8 的 `data_ptr: *void` 描述不符，且虚表分派多一跳间接。

**修复（S2-PATCH-3）**：为 `^dyn Trait` 单列 ABI 行：`{ handle: u32 (零扩展至 64b), vtable_ptr: *const VTable }`，虚调用降级为 `call vtable->slot[jn_gc_slot(handle)->obj_ptr, ...]`；并规定 `^T -> ^dyn I` 向上擦除时 `root_rc++`（词法根 acquire）。

### 1.3 🟠 发现：向下转型绑定 `b` 的“借用视图”语义悬空（S2-GAP-4，依赖 Step 1 的借用绑定演算）

04 §2.2 示例：`if elem is Button(b) { return b.width * b.height }`——注释称“`b` 在块内自动窄化为**只读借用的 Button**”。但：
1. `Button` 是普通值结构体，不满足 `IsView`；“只读借用的值类型绑定”在现行五特征 + 视图演算中**没有对应概念**——这正是 Step 1 报告 §7 指出的全语言级缺口“借用绑定（Borrow Binding）”（S1-GAP-3）在 `dyn` 向下转型场景的再现；
2. 对 `*dyn Trait` 向下转型，`b` 借用原生堆对象，受借用方存活期保护 ✅；对 `^dyn Trait`（修复 S2-GAP-3 后），`b` 的借用必须锚定句柄词法根而非裸地址，且块内禁止 `own b` / 逃逸——全部待 §4.6 借用绑定演算落地后才能闭环。

**修复（S2-PATCH-4）**：04 §2.2 增补一句“`b` 为借用绑定（见形式化规范 §4.6）：类型为 `Button`、状态 `Borrowed(elem)`、禁止 `own`/`mut`/逃逸；`^dyn` 向下转型时借用锚定词法根句柄”。

---

## 2. 场景二推演：Debug 字典传递 vs Release 单态化 ABI 一致性

### 2.1 ✅ 通过项

- `fn_sym_id` 在 Debug（同泛型共享单 ID）与 Release（逐实例 ID）下的差异已在 05 §4 位域注释中显式声明 ✅；
- 同构指针擦除（`Array<^User>` / `Array<^Order>` 合并为 `Array<^GcObject>` 单一机器码模板）在类型安全上成立：`^T` 全等宽 4B 句柄/8B 裸指针 + 统一写屏障语义 ✅；
- `*dyn Trait` 经虚表 `drop_fn` + `size` 精确析构释放，与形式化 §8 虚表头一致 ✅。

### 2.2 🟠 发现：字典传递的类型描述符字段清单未定义，双模式屏障织入一致性无法验证（S2-GAP-6）

对泛型函数 `fn push_log<T>(mut v: Vec<T>, x: T)` 分别实例化推演四种 `T`：

| `T` 实例 | Release 单态化（静态已知 `T`） | Debug 字典传递（单份机器码） | 一致性缺口 |
| :--- | :--- | :--- | :--- |
| `S`（栈值结构体） | 按 `sizeof(S)` 内联拷贝；字段级析构静态织入 | 槽位宽度需从描述符读 `size/align`；析构需间接调 `drop_fn` | 描述符**仅有“vtable 与类型尺寸描述符”一句**（04 §3.2），`drop_fn`/`copy_fn` 是否必载未规定 |
| `String`（`SharedValue`） | `push` 时织入 `jn_str_retain` | 必须通过描述符间接调 `retain_fn`，否则 `rc` 漏加 → Double-Free（即 S1-GAP-12 在泛型层的爆发点） | **描述符是否携带 `retain_fn`/`release_fn` 未规定** |
| `^Node`（`GcTrace`） | `push` 织入写屏障（`HEAP_STATE` 推进）+ 复合根扫描 | 同一份机器码必须**动态**决定是否触发写屏障、容器缓冲是否挂 `composite_roots` | **描述符的 `GcTrace` 标志位与写屏障织入协议未规定** |
| `Shared<U, M>` | `jn_shared_retain` | 同 `String` 问题 | 同上 |

**结论**：若 Debug 字典模式的描述符不同时携带 `{ size, align, copy_fn, drop_fn, retain_fn, release_fn, trace_fn, gc_write_barrier_flag }` 八元组，则同一份泛型机器码在 `Vec<String>` / `Vec<^Node>` 上必然丢失 retain 或写屏障 → 内存错误；而携带完整八元组又须在规范中写明，否则编译器实现者无从对齐。

**修复（S2-PATCH-6）**：在 04 §3.2 增补“字典传递类型描述符 `JnTypeDict` 规范布局”一节，逐项列出八字段及其在 `SharedValue` / `UniqueMove` / `GcTrace` 三特征下的织入义务，并声明“Debug 字典模式与 Release 单态化对同一程序点的 retain/release/写屏障**次数与顺序必须逐指令等价**（可观察析构时点不变式）”。

### 2.3 🟡 发现：04 §4 残留旧版 `#if` 语法与三特征旧版定义（S2-GAP-9）

- 04 §4 矩阵第一行：“（**`#if T is UniqueMove`** 分支在编译期被静态裁剪消除）”——`#if` 是 v2.0 禁用的旧版元编程语法（正确写法 `@spin if`，对照 01 §3.1 示例已用 `@spin if`）；
- 04 §4 仍按旧版**三特征**（`TrivialCopy` / `UniqueMove` / `GcTrace`）表述，缺形式化 §3.4 的 `SharedValue` / `NeedsDrop`；且 `TrivialCopy` 行再次将 “SSO `String`” 列为示例——与形式化 §3.4 的 `String ∈ SharedValue` 矛盾（S1-GAP-12 的第二处病灶）；
- 同节“扩容直接 `realloc`”继续将定长 `Array<T>` 当作可扩容容器使用（S1-GAP-13 的第二处病灶：04 §4 的“通用容器矩阵”实指 `Vec<T>`）。

**修复（S2-PATCH-9）**：04 §4 整节重写为五特征版，`#if` → `@spin if`，`Array` → `Vec`（或明确声明该矩阵对定长 `Array` 仅适用“销毁”列）。

---

## 3. 场景三推演：里氏契约子类型（`E0506`–`E0508`）与 `mask [...]` 边界

### 3.1 ✅ 三法则与 `mask` 组合的推演通过项

逐格推演 `impl Trait for Type` × `mask` 组合：
1. `impl` 方法 `effects [Sync]` 超过 `trait` 声明、但经 `mask [Sync]` 消解：$\varepsilon_{\text{impl}} \setminus \mu_{\text{impl}} = \varnothing \subseteq \varepsilon_{\text{trait}}$ → 合法 ✅（04 §1.4 注与 05 §6.3 一致）；
2. `impl` 的 `mask [Unsafe]` 证明上下文注入 `trait` 的 `requires` 作为公理：逆变方向（`impl` 的 `requires` 更弱）不会缩小证明前提 → `E0711` 证明在里氏替换下保持 ✅；
3. `ensures` 协变 + `trait` 断言织入实现返回路径（04 §1.4.3）与形式化 §6.1 的自动织入规则一致 ✅。

### 3.2 🟠 发现：05 §6.1 副作用标签表与形式化 §5.1 十一维集合不一致（S2-GAP-5）

| 标签 | 形式化 §5.1（十一维 $\mathcal{E}_{\text{std}}$） | 05 §6.1 表格 |
| :--- | :---: | :---: |
| `Mutate` | ❌ 不存在 | ✅ 存在（“原地修改 `mut self`”） |
| `Net` / `FileSystem` / `Env` / `Process` | ✅ 独立四维 | ❌ 被并入 `IO` 一行 |
| `IO` / `Sync` / `Async` / `Parallel` / `AllocNative` / `AllocGC` / `Unsafe` | ✅ | ✅ |

后果不是措辞问题而是**规则悬空**：
1. 05 §6.3 的示例使用 `mask [AllocNative, Mutate]`——`Mutate` 不在 $\mathcal{E}_{\text{std}}$ 中，`mask` 它没有任何形式化语义（形式化 §5.2 的合法阻断条件只定义了 `Sync` / `Unsafe`）；
2. 形式化 `E0213`（禁用 `drop` 副作用集合 `IO | FileSystem | Net | Process | Sync | AllocGC`）与包级沙箱 `E0503`（`IO, Net, FileSystem, Env, Process, Unsafe`）都依赖细分四维，若按 05 §6.1 的合并版实现，`E0503` 的 `allow_effects = ["Net"]` 细粒度授权将无法表达；
3. `Mutate` 若保留，则 01 §3.1 的 `Array.push(mut self)`、03 的全部 `mut self` 示例都缺 `effects [Mutate]`——大规模示例违约。

**修复（S2-PATCH-5）**：二选一并全卷统一——(a) 删除 `Mutate`（推荐：`mut self` 的可变性已由参数模式与 `E0106` 静态表达，无需副作用标签），05 §6.3 示例改为 `mask [AllocNative]`；同时 05 §6.1 表补齐 `Net` / `FileSystem` / `Env` / `Process` 四行；(b) 或形式化 §5.1 扩为十二维并补 `Mutate` 的 `mask` 合法性条件。

### 3.3 🟠 发现：块级 `mask [...]` 与 `catch` / `try` / `.await` 无文法产生式（S2-GAP-7，并入 S1-GAP-14 修复范围）

- 05 §6.3.2 使用**块级** `mask [AllocNative, Mutate] { ... }`，但形式化 §2.3 的 `MaskClause` 仅挂在 `FnHeader` 上，`Stmt` 无任何 `mask` 产生式；
- 05 §3.4 / §5 的 `res catch err { ... }`、`.await catch err { ... }`、`catch 8080` 简写，以及关键字表中的 `try`、优先级表 Level 1 的 `.await`，在 §2 EBNF 中均无产生式（`catch` / `try` / `.await` / `?? return` 提前中断全部缺席）。

**修复（S2-PATCH-7）**：随 S1-PATCH-14 一并补全：新增 `MaskStmt = "mask" , "[" , IdentList , "]" , Block`、`CatchExpr = Expr , "catch" , [ Ident ] , ( Block | Expr )`、`AwaitExpr = Expr , ".await"` 及 `??` 的 `return`/`break`/`continue` 右操作数形式。

### 3.4 🟡 发现：`E0509` 在诊断码表中出现但全卷无形式化定义（S2-GAP-10）

形式化 §9 诊断表列出 `E0506 / E0507 / E0508 / E0509`（“副作用扩张 / `requires` 加严 / `ensures` 削弱 / **行为退化**”），但 §6.2 只有三条法则，`E0509`“行为退化”无任何判定规则（什么算“退化”？`@example` 差分执行失败？）。**修复（S2-PATCH-10）**：在 §6.2 增补第四条法则（`@example` 差分行为保持），或将 `E0509` 从诊断表移除并改挂到 `spindle semver-check` 工具侧文档。

---

## 4. 场景四推演：16B 错误值、三阶 SPO 与 `ErrorTrace` 因果环

### 4.1 🔴 致命发现：`ErrorPayloadScratch` 4 槽环形缓冲区的生命周期协议未定义（S2-GAP-2）

05 §3.2 Tier-2 只规定了 `raise` 时“将参数结构体 `memcpy` 至当前 Fiber 暂存槽、`payload` 存槽位指针”，但**槽位何时回收、何时允许被下一个 `raise` 覆写，全卷未规定**。对抗推演两个场景：

**场景 4.1a：嵌套错误处理（处理错误期间又触发并捕获新错误）**
```jenny
val r1 = step_a() catch err1 {          // err1 载荷占用槽位 S0（如 KeyError { key: String, line }）
    val r2 = step_b() catch err2 {      // err2 占用槽位 S1
        ... err1 ...                    // 仍可读：槽位 S0 未被覆写 ✅（深度 ≤ 4 时侥幸成立）
    }
    ...
}
```
嵌套 4 层以内侥幸正确；但 **4 槽环形意味着第 5 个并发存活错误必然覆写第 1 个的槽位**——规范既未定义溢出行为，也未定义“持有中”的判定。

**场景 4.1b：循环内捕获 + 持有外溢**
```jenny
var last_err: AnyError? = null
for i in 0..10 {
    step(i) catch e { last_err = e }     // 每轮 raise 占一个槽位
}
// 循环结束：last_err 指向的槽位已被第 5/9 轮覆写！
if last_err is some(e) {
    log(e.format())   // 读到的是别的错误的载荷字节 —— 载荷串台！
}
```
此时 `last_err` 的 `code` 仍是旧错误码，但 `payload` 指针指向的槽位已被新错误的载荷（可能是完全不同的字段布局）覆写 → **语义串台**；更危险的是：若新旧载荷都含 `String` / `^T`，`e` 最终析构时 `__jn_error_registry[code].drop_payload_fn` 将按**旧错误**的字段布局去释放**新错误**的 `String` → **双重释放 / 泄漏**（内存安全事件，不是单纯语义错误）。

**修复（S2-PATCH-2）**：为 Tier-2 槽位定义明确的获取/释放协议，三选一（推荐 a）：
- (a) **槽位所有权绑定错误值**：`catch` 绑定时槽位被“占用登记”，`err` 析构（含 `raise err` 转交）时释放；`raise` 时若 4 槽全满则自动溢出到 Tier-3 托管装箱（`^PayloadStruct`），从根上消灭覆写；
- (b) 每槽加 32 位代际号，`err.payload` 扩展为 `{slot_ptr, gen}` 双重校验（破坏 16B ABI，不推荐）；
- (c) 静态禁止被捕获错误值的活跃区间跨越超过 3 次 `raise`（静态不可判定，不推荐）。

### 4.2 🟠 发现：错误载荷 `^T` 跨协程嫁接与 `!Send` 铁律冲突未规定（S2-GAP-8）

05 §4 的 `SPAWN_JOIN` 嫁接帧允许子协程的错误经 `fiber::all` / `handle.join().await?` 汇聚到父协程；形式化 §3.4 规定 `^T` 与 `ContainsManaged` 类型一律 `!Send`、绑定单一 `JnGcHeapDomain`。若子 `Fiber` 运行在另一 OS 线程的堆域（`WorkStealing` 上下文），其 `raise` 的 `NodeFailed(^Node)`（Tier-1，4B `JnGcHandle`）被父协程接收后：句柄索引指向**子域**句柄池，父域 `jn_gc_slot(h)` 解析到错误堆域 → 查错对象或直接悬垂。

**修复（S2-PATCH-8）**：规定“携带 `^T` / `ContainsManaged` 载荷的错误**禁止跨堆域传播**”：跨域汇聚点（`fiber::all` / `join` / `CompletionCell`）在编译期要求错误类型满足 `Send`（即载荷不得含 `^T`/`weak ^T`），违反报 `E0704`；或运行期在嫁接点强制将 `^T` 载荷降级为 `format()` 后的 `String` 摘要。

### 4.3 🟡 发现：`ErrorTrace` 环形溢出策略与 `expr?` 对 `T?` 的传播语义未规定（S2-GAP-11 / S2-GAP-12）

- 05 §4 的 16 槽环在超过 16 帧（深层递归传播）时的行为未定义：丢弃最老帧（根因帧丢失！）还是丢弃中间帧？`stack_depth() -> 0..=16` 的饱和语义未说明。而第 0 帧是 `SYNC_RAISE` 根因帧，`root_cause_frame()` 的存在性依赖“根因帧绝不被挤出”这一未声明的不变量。**修复（S2-PATCH-11）**：规定“环形覆写时第 0 帧（根因帧）钉住不挤出，仅覆写第 1..15 传播帧，`stack_depth()` 饱和于 16”；
- 05 §5 称 `expr?` “线性传播错误或 `null`”，但形式化 §3.3 仅有 `T-OptLift`，`T?` 上的 `?`（`null` 提前返回）无任何推导法则；`opt ?? return` 的“提前中断”右操作数亦无文法（并入 S2-GAP-7）。**修复（S2-PATCH-12）**：§3.3 增补 `T-OptPropagate` 法则（`expr?` 对 `e: τ?` 在 `none` 时以当前函数返回类型的 `none`/`null` 提前返回）。

### 4.4 🟡 发现：规范自带示例的 `effects` 缺失（S2-GAP-13，S1-GAP-2 同类病灶）

- 04 §1.1 `trait Codec` 示例：`fn encode(self, frame) -> *Buffer ! CodecError`——返回原生堆分配物，缺 `effects [AllocNative]`；`transcode_one` 同病；
- 05 §6.3 `format_metric` 示例中 `FmtBuffer.in_arena(128)!` 的调用形态与 02 §2.3 的 `FmtBuffer.in_arena(mut arena: Arena, cap: i64)` 签名不符（少 `arena` 参数、多 `!`）。

**修复（S2-PATCH-13）**：随 S1-PATCH-2 的统一裁定（字符串/原生堆分配携带 `AllocNative`）一并修订两处示例。

---

## 5. 缺陷汇总表（S2-GAP-1 ~ S2-GAP-13）

| 编号 | 严重度 | 位置 | 缺陷 | 修复建议 |
| :--- | :---: | :--- | :--- | :--- |
| S2-GAP-1 | 🔴 | 04 §2.1 vs 形式化 §3.3.3 / §4.3 | `^v` 被宣称可隐式擦除为栈借用 `dyn Trait` → GC 搬迁悬垂通道 | PATCH-1：04 §2.1 改为 `^v` 仅可擦除为 `^dyn Trait` |
| S2-GAP-2 | 🔴 | 05 §3.2 | `ErrorPayloadScratch` 4 槽环形覆写无生命周期协议 → 载荷串台 + `drop_payload_fn` 双重释放 | PATCH-2：槽位所有权绑定错误值、满槽溢出 Tier-3 |
| S2-GAP-3 | 🟠 | 形式化 §8 vs 01 §6.4 | `^dyn Trait` 的 16B `{data_ptr, vtable}` 无句柄槽位，词法根无法免疫 GC 搬迁 | PATCH-3：`^dyn` 单列 ABI（`handle: u32` + `vtable`） |
| S2-GAP-4 | 🟠 | 04 §2.2 | 向下转型绑定 `b` 的“只读借用值类型”无概念依托（依赖借用绑定演算）；`^dyn` 窄化的 GC 锚定未规定 | PATCH-4：04 §2.2 增补借用绑定语义（待 §4.6 落地） |
| S2-GAP-5 | 🟠 | 05 §6.1 vs 形式化 §5.1 | `Mutate` 多出、`Net`/`FileSystem`/`Env`/`Process` 缺失；`mask [Mutate]` 无形式化依据 | PATCH-5：删 `Mutate`、补四维细分（推荐方案 a） |
| S2-GAP-6 | 🟠 | 04 §3.2 | 字典传递类型描述符八元组（copy/retain/release/trace/屏障标志等）未定义，Debug/Release 屏障织入一致性不可验证 | PATCH-6：新增 `JnTypeDict` 规范布局节 + 双模式逐指令等价不变式 |
| S2-GAP-7 | 🟠 | 05 §6.3/§3.4/§5 vs 形式化 §2 | 块级 `mask`、`catch` 表达式、`try`、`.await`、`?? return` 均无 EBNF 产生式 | PATCH-7：随 S1-PATCH-14 补全 5 条产生式 |
| S2-GAP-8 | 🟠 | 05 §4 vs 形式化 §3.4 | `^T` 错误载荷经 `SPAWN_JOIN` 跨堆域嫁接违反 `!Send` 铁律，无拦截规则 | PATCH-8：跨域汇聚点静态要求错误载荷 `Send`，违者 `E0704` |
| S2-GAP-9 | 🟡 | 04 §4 | 旧版 `#if` 残留；三特征旧定义（缺 `SharedValue`/`NeedsDrop`，`String` 误归类再现）；`Array` 当 `Vec` 用 | PATCH-9：04 §4 整节重写（随 S1-PATCH-12/13 落地） |
| S2-GAP-10 | 🟡 | 形式化 §9 vs §6.2 | `E0509`（行为退化）无判定规则 | PATCH-10：§6.2 增补第四法则或移除该码 |
| S2-GAP-11 | 🟡 | 05 §4 | `ErrorTrace` 16 槽溢出策略未定义（根因帧可能被挤出） | PATCH-11：第 0 帧钉住 + 深度饱和语义 |
| S2-GAP-12 | 🟡 | 05 §5 vs 形式化 §3.3 | `expr?` 对 `T?` 传播 `null` 缺推导法则 | PATCH-12：§3.3 增补 `T-OptPropagate` |
| S2-GAP-13 | 🟡 | 04 §1.1 / 05 §6.3 | `Codec` 示例缺 `effects [AllocNative]`；`FmtBuffer.in_arena(128)!` 与 02 签名不符 | PATCH-13：随 S1-PATCH-2 统一修订示例 |

---

## 6. 结论

1. **主干通过**：16B 错误 ABI、64 位复合错误码、三阶 SPO 的分层意图、`VTable` 头部布局、里氏三法则、`mask [Sync]` 的 `E0709` 闭环、`TraceFrame` 位域与 Fiber 局部隔离等核心设计在两卷与形式化规范之间闭环一致，推演未发现架构级错误。
2. **两项致命缺陷都位于“错误/多态值被持有期间，其背后存储被复用或移动”的交叉点**：`ErrorPayloadScratch` 环形覆写（S2-GAP-2）与 `^v → dyn Trait` 隐式擦除（S2-GAP-1）。前者是运行期协议缺口，后者是跨卷文本矛盾，修复成本都不高但必须先行。
3. **对 Step 1 的依赖确认**：S2-GAP-4 证实“借用绑定演算”（S1 报告 §7 建议的形式化 §4.6）是 `dyn` 向下转型、`match` 解构、`for` 遍历三处的共同前置；S2-GAP-6 证实 `TrivialCopy`/`SharedValue` 的裁定（S1-PATCH-12）直接决定字典传递描述符的字段集合。**建议先落地 S1-PATCH-3/12/15 与本步 S2-PATCH-1/2，再进入 Step 3**（分卷 07 并发与 Fiber——`Shared<T, Mode>` 的锁守卫、取消时的逆序析构将大量复用本步 S2-GAP-8 的跨域载荷裁定）。
4. **建议修复次序**：S2-PATCH-1/2（🔴）→ S2-PATCH-3/5/6/7/8（🟠）→ S2-PATCH-4（待 §4.6）→ S2-PATCH-9/10/11/12/13（🟡）。
