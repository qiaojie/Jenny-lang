# Jenny 语言规范 —— 模块五：三层渐进式错误截断与静态副作用契约系统 (Layered Error Truncation & Static Effect Contracts)

> **状态**：已定稿 (v2.0 — AI-Native 演进版)  
> **核心理念**：彻底终结编程语言史上“底层精确枚举导致高层签名雪球爆炸（Rust `thiserror` 痛点）”与“抽象接口 `trait` 无法预知具体实现错误（Java `throws` 痛点）”的世纪矛盾；首创 **“底层精确错误 `T ! E` $\times$ 领域/接口层混合截断 `T ! (BizError | AnyError)` $\times$ 顶层全截断 `T!`（`T ! AnyError`）”** 三层错误架构，配合 **16 字节小错误寄存器内联（零堆分配）** 与 **线程局部零成本错误传播轨迹栈（Error Trace RingBuffer）**。

---

## 1. 为什么传统强类型错误系统在高层业务与抽象接口中会崩溃？

站在大型工程与 AI 生成代码的视角下，单一的静态错误枚举（如仅支持 `Result<T, E>`）面临两大不可调和的架构困境：
1. **深层调用链的“错误雪球效应”**：一个高层业务工作流往往调用了 DB、Redis、HTTP、JSON、文件系统等 8 个底层模块。若强迫高层函数将底层 30 种具体错误全部暴露在签名上，会导致顶层错误枚举极度臃肿，且最底层新增一个细微错误就会引发整条调用链签名的级联修改。
2. **可替换抽象接口（`trait`）的“未知实现悖论”**：定义抽象接口 `trait Storage` 时，架构师根本无法预知未来的实现是内存 Mock、SQLite、RocksDB 还是远程 S3（它们各自抛出截然不同的底层基础设施错误）。

为此，Jenny 在语言层原生提供**三层渐进式错误截断体系**，让每一层代码只暴露该层级真正关心的错误粒度！

---

## 2. 三层渐进式错误类型体系 (`T ! E` / `T ! (E | AnyError)` / `T!`)

### 2.1 三层架构全景矩阵

| 架构层级 | 标准签名语法 | 语义契约与 `?` 自动传播行为 | 典型应用场景 |
| :--- | :--- | :--- | :--- |
| **第一层：底层确定性模块**<br>*(封闭精确错误)* | **`T ! E`**<br>或联合 **`T ! (E1 \| E2)`** | 错误集合 100% 编译期封闭已知，栈上按值返回，调用方可通过 `match` 穷尽处理所有分支。 | 数据结构（`RingBuffer`）、编解码器、底层算法、系统原语 |
| **第二层：抽象接口 (`trait`) 与领域服务层**<br>*(业务显式 + 基础设施截断)* | **`T ! (BizError \| AnyError)`** | **神级解耦设计**：调用方在业务上必须显式关心 `BizError`（如 `UserNotFound`、`InsufficientFunds`）；而具体实现内部触发的任何底层基础设施错误（SQL 断连、磁盘满、超时），在使用 `?` 时**自动被截断擦除并吸收进 `AnyError`**！ | `trait` 多态接口定义、核心领域服务、跨模块 RPC 边界 |
| **第三层：顶层应用 / 控制器 / 脚本**<br>*(全量开放截断)* | **`T ! AnyError`**<br>*(语法糖简写为 **`T!`**)* | 后缀单感叹号 **`T!`** 即 `T ! AnyError` 的标准简写。一键自动吸收调用链上任意模块抛出的任何错误，彻底消灭顶层样板错误定义！ | HTTP Controller、CLI 入口 `main() -> void!`、业务编排管线、测试函数 |

### 2.2 类型修饰符结合优先级铁律
**前缀内存轨道修饰符（`*`、`^`、`[]`）的结合优先级严格高于后缀可空符 `?` 与结果符 `!`**：
* `*User?` $\equiv$ `(*User)?`（8 字节空位优化的可空原生指针）
* `*Buffer ! IoError` $\equiv$ `(*Buffer) ! IoError`
* `^Session!` $\equiv$ `(^Session) ! AnyError`（成功返回托管会话句柄，失败返回 `AnyError`）

### 2.3 专属 `pub error` 一等公民关键字与跨模块 64 位防冲突编码 (`[TypeHash32 | VariantHash32]`)
为彻底消除传统语言中“用普通 `enum` 混充具名错误”引发的编码两难与跨模块值冲突，Jenny 设立专属的 **`error`** 关键字声明具名错误域，与普通业务数据枚举 **`enum`** 正交解耦：

```jenny
// 1. 普通业务数据枚举：保持极简 0, 1, 2 连续序号编码，严禁出现在 T ! E 右侧或 raise 语句中
pub enum ConnState { Idle, Connecting, Established }

// 2. 专属具名错误域：使用 error 关键字声明，支持无负载变体与 <=8B 寄存器内联负载变体
pub error AuthError {
    InvalidCredentials,
    TokenExpired,
}

pub error SqlError {
    Deadlock,
    PoolTimedOut(i64),
    SyntaxError { line: i32, col: i32 },
}
```

1. **静态防呆与职责隔离**：
   * 编译器强制约束 **`T ! E` 的错误侧、`requires ... else ...` 契约以及 `raise` 语句仅接受 `error` 类型（或 `AnyError`）**；若误将普通 `enum` 当作错误抛出，编译器直接触发静态类型错误。
2. **源码级防名字冲突 + 运行期 64 位复合码防值冲突**：
   * **源码全限定路径隔离**：每个具名错误的规范身份绑定在 `<pkg>::<module>::<ErrorName>` 下，且强制书写错误类型前缀（如 `CursorError.UnexpectedEof` vs `CodecError.UnexpectedEof`）；若同文件导入同名错误类型，可通过模块前缀 `cursor::Error` 或 `import ... as ...` 消歧。
   * **运行期 64 位二元复合错误码（`[TypeHash32 | VariantHash32]`）**：每个 `error` 变体的运行期判别码由高 32 位模块+类型指纹 `fnv1a_32("pkg::mod::ErrorName")` 与低 32 位变体名语义哈希 `fnv1a_32("VariantName")` 组合而成：
     $$\text{ErrorCode}_{64} = \big(\text{TypeHash}_{32}(\texttt{"pkg::mod::ErrorName"}) \ll 32\big) \;\middle|\; \text{VariantHash}_{32}(\texttt{"VariantName"})$$
   * **三大工程优势**：（a）跨模块/跨包的同名变体（如两个 `UnexpectedEof`）高 32 位绝对不同，**100% 零错误值冲突**；（b）错误并集 `T ! (CursorError | CodecError)` 天然在同一 64 位编码空间正交不重叠，**0 字节额外包装开销**；（c）低 32 位采用变体名哈希而非顺序下标，动态库升级在枚举中间插入新变体时**绝不破坏二进制 ABI 兼容性**；（d）`Spindle` 在构建期与动态加载握手期执行全图 `TypeHash32` 唯一性扫描，静态保证 **0 哈希碰撞**。
3. **编译器自动合成 `std::core::error::Error` Trait**：
   * 任何 `pub error` 声明无需手写样板代码，编译器自动为其合成 `std::core::error::Error`（继承 `ToStr`），内建提供 `.error_code() -> i64`、`.type_hash() -> i64`、`.variant_hash() -> i64`、`.error_name() -> str`、`.to_any_error() -> AnyError` 以及直接回溯调用栈的 `.stack_depth()` / `.root_cause_frame()` / `.caller_frame_at(idx)` 方法。

---

## 3. `AnyError` 的零堆分配物理实现与 `is` 动态向下还原

### 3.1 16 字节小错误寄存器内联优化 (Small-Error Inline Optimization)
在传统语言中，将具体错误擦除为动态错误（如 `Box<dyn Error>`）意味着触发一次堆内存分配。Jenny 在 `std::core::error` 中显式定义的 `AnyError` 采用 **16 字节双寄存器内联结构 `{ code: i64, payload: i64 }`**：
* **`code` (64-bit)**：直接存放上述 64 位复合错误码 `[TypeHash32 | VariantHash32]`。
* **`payload` (64-bit)**：
  * **当底层具名错误的负载大小 $\le 8$ 字节时**（覆盖 95% 以上的错误变体，如空变体、错误码 `i32`、偏移量 `i64`、或单个引用句柄）：**直接将负载按位内联存储在 `payload` 寄存器中，100% 零堆分配（Zero Heap Allocation）**！因此，即使在禁止 `AllocGC` 的硬实时路径中，也可零成本将任意具名 `error` 通过 `?` 自动擦除提升为 `AnyError`！
  * 仅当错误负载超过 8 字节时，`payload` 才存储指向托管/区域错误块的句柄。

### 3.2 类型安全的动态向下还原 (`if err is SpecificError`)
由于 `AnyError.code` 完整保留了原始 `error` 类型的 64 位 `[TypeHash32 | VariantHash32]`，当高层代码通过 `catch err` 捕获了 `AnyError`（或 `BizError | AnyError`）后，依然可以使用 **`is` 模式匹配运算符**（或 `.matches_code(...)`）执行 $O(1)$ 寄存器比对并还原出底层具名错误：

```jenny
pub error AuthError {
    InvalidCredentials,
    TokenExpired,
}

// 抽象接口：显式声明业务错误 AuthError，同时用 AnyError 截断未知实现（SQLite/Redis/gRPC）的底层故障
pub trait AuthProvider {
    fn authenticate(self, token: str) -> ^UserSession ! (AuthError | AnyError)
        effects [IO, Async]
}

// 顶层路由控制器：使用 Response! (即 Response ! AnyError) 全截断签名
pub fn handle_login_request(provider: dyn AuthProvider, req: HttpRequest) -> HttpResponse! 
    effects [IO, Async] 
{
    val session = provider.authenticate(req.bearer_token()).await catch err {
        // 1. 精确匹配显式业务错误
        if err is AuthError.InvalidCredentials || err is AuthError.TokenExpired {
            return HttpResponse::unauthorized("登录凭证无效或已过期")
        }
        // 2. 穿透 AnyError 动态向下还原特定底层基础设施错误（如数据库连接池耗尽）！
        if err is SqlError.PoolTimedOut(wait_ms) {
            log::warn("数据库繁忙，等待耗时: " + wait_ms.to_string())
            return HttpResponse::service_unavailable("系统繁忙，请稍后重试")
        }
        // 3. 其他未知底层故障：继续向上抛出 AnyError，自动附带完整错误传播轨迹栈！
        raise err
    }

    return HttpResponse::ok(session.user_id)
}
```

---

## 4. 零成本错误传播轨迹栈 (Zero-Cost Error Trace RingBuffer & Callstack API)

针对 Rust / Go 中“值返回错误丢失调用栈，导致顶层收到 `IndexOutOfBounds` 却不知道是哪一层、哪一行代码触发”的工程顽疾，Jenny 通过**“错误值寄存器传递 + 线程/Fiber 局部轨迹环（`std::core::error::ErrorTrace`）物理分离、语义绑定”**，实现了正常路径零开销、具名错误与 `AnyError` 均可直接回溯完整 Callstack 的机制：

1. **正常成功路径（Happy Path）：100% 零开销**
   * 不生成任何栈帧构建指令，不依赖庞大的 C++ `.eh_frame` 异常展开表。
2. **错误触发与 `?` / `.await?` 传播路径（Cold Error Path）：逻辑因果栈织入与跨协程嫁接**
   * **Fiber-Local 隔离（杜绝协程切换串台）**：每个 `Fiber` 控制块内嵌一个极轻量的固定大小 **16 槽位环形轨迹缓冲区（`ErrorTrace` RingBuffer，仅占 `16 × 8 = 128` 字节，零动态堆分配）**，随协程跨越 `.await` 挂起与恢复移动，绝不因 OS 线程切换而与其他协程混杂。
   * **64 位（8 字节）`TraceFrame` 紧凑位域编码**：单个 64 位整数同时记录模块、函数、源码行号、帧传播类别与 Continuation 状态机挂起点编号：
     * `bits [63..48]` (`16 bits`)：`module_id`（模块字典 ID）；
     * `bits [47..32]` (`16 bits`)：`fn_id`（模块内函数 ID）；
     * `bits [31..30]` (`2 bits`)：**`frame_kind`**（`0 = SYNC_RAISE` 最初根因点、`1 = SYNC_PROP` 同步 `?` 传播点、`2 = AWAIT_PROP` 异步 `.await?` 恢复传播点、`3 = SPAWN_JOIN` 跨协程 `fiber::all`/`join` 或 `CompletionCell` 事件汇聚嫁接点）；
     * `bits [29..24]` (`6 bits`)：**`await_state`**（函数内的 Continuation 状态机编号 `0..63`，精确指出是第几个 `.await` 挂起点恢复时失败）；
     * `bits [23..0]` (`24 bits`)：`line_no`（源码行号 `1..16,777,215`）。
   * **三类因果帧自动织入**：
     1. **第 0 帧（`SYNC_RAISE` 根因帧）**：当 `.jni` 前置契约 `requires ... else Err` 校验失败、`.jn` 执行 `raise Err`、或异步事件源调用 `CompletionCell.complete_err` 时，重置轨迹环并写入第 0 帧；
     2. **第 `1..N` 帧（`SYNC_PROP` / `AWAIT_PROP` 传播帧）**：同步 `expr?` 或 Continuation 状态机在 `.await?` 恢复分支收到子任务 `POLL_ERR` 时，自动沿着恢复链向上追加 `(module_id, fn_id, frame_kind, await_state, line_no)`，彻底解决物理栈被状态机拍平导致的异步调用栈丢失问题；
     3. **跨协程嫁接帧（`SPAWN_JOIN`）**：当父协程在 `fiber::all` / `join_all` / `handle.join().await?` 处捕获到子协程失败时，自动调用 `ErrorTrace.stitch_from_child` 将失败子协程的根因帧复制到父协程 `ErrorTrace` 头部并压入 `SPAWN_JOIN` 边界帧。
3. **在具名 `error` 与 `AnyError` 上统一查询 Callstack**：
   * 无论 `catch err` 捕获的是底层 8 字节具名错误（如 `VecError`、`TaskError`）还是顶层 16 字节 `AnyError`，均可直接调用 `Error` Trait 方法：
     * `err.stack_depth() -> i64`：获取当前错误经过的调用栈帧数（`0..=16`）；
     * `err.root_cause_frame() -> TraceFrame ! TraceError`：一步获取最底层最初报错的根因函数与行号（`frame[0]`）；
     * `err.caller_frame_at(idx: i64) -> TraceFrame ! TraceError`：按层级遍历整条同步/异步因果传播链！

---

## 5. 错误抛出、传播与就地恢复语法汇总 (`raise`, `?`, `??`, `catch`)

* **`raise <err>`**：显式抛出错误（支持自动装入枚举变体或自动擦除为 `AnyError`）。
* **`expr?`**：线性传播错误或 `null`。
* **`opt ?? fallback`**：可空类型 `T?` 的默认值回退或提前中断（如 `val x = get_opt() ?? return`）。
* **`res catch [err] { ... }`**：结果类型 `T ! E` 或 `T!` 的就地拦截与恢复（支持简写 `val port = parse(s) catch 8080`）。

---

## 6. 静态副作用契约系统 (`effects [...]`)

### 6.1 编译期能力与纯度契约（100% 零运行时开销）
| 副作用标签 | 触发条件 | 静态约束与工程价值 |
| :--- | :--- | :--- |
| **`IO`** | 调用文件、网络、系统时钟、环境变量、标准输入输出或外部有状态 C 函数 | 标识非确定性外部交互；未声明 `IO` 的函数保证不会产生外部 I/O |
| **`Async`** | 函数内部包含 `.await` 挂起点（底层编译为无栈协程状态机） | 仅允许在异步上下文或 `Fiber` 中调用 |
| **`Parallel`** | 内部触发多线程数据并行分发（如 `par_map`）或派生并发任务 | 帮助调用方识别 CPU 密集型线程池调度操作 |
| **`AllocGC`** | 在函数内直接或间接分配 `^T` 托管堆内存 | **天然取代 `@nogc`**：任何未包含 `AllocGC` 的函数，编译器 100% 静态保证其调用链内绝不发生 GC 堆分配！ |
| **`Unsafe`** | 解引用裸 C 指针 `*c_raw<T>`、调用 `.as_raw_ptr()` 传递裸地址或调用外部裸 C 函数 | 将安全审计边界精确收敛到函数签名级 |

> **纯函数（Pure Functions）**：当一个函数未包含任何 `effects`（`effects []`）时，它即是严格的**编译期验证纯函数**。

### 6.2 边界显式与内部自动推导规则
1. **`.jni` 蓝图中的公开函数（`pub fn`）强制显式声明 `effects [...]`**：保障人类阅读 `.jni` 与 AI 跨模块检索时 100% 局部自包含。
2. **`.jn` 内部私有辅助函数与闭包自动推导**：免去内部实现层的手写负担，高阶函数（如 `map`）自动透传闭包实参的副作用集合。
