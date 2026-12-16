# 第 04 章：错误处理、故障分级与 Effect 能力体系（Errors, Faults & Effects）

> **短代号**：`R04` ｜ **所属篇**：第一篇 · 语言基础与模块表面 ｜ **成熟度**：现行（适用版本：`v0.2`）
> **定位**：三层渐进式错误截断、`pub error` 与 64 位复合错误码、16B 同构错误 ABI 与 `parent` 链、类型安全向下还原、错误传播与通道相容、Effect 全量推导与模块边界授予、`uncheck` 免检围栏与 `BoundsProver`、`DropEff` 以及故障三级分级的权威正文；§2.5 `ErrorTrace` 因果轨迹与 `Lock` 并发标签随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效。
> **引用纪律**：本章为错误处理与效果系统的权威正文；声明与控制流见 [`R01`](./01_declarations_expressions_and_control_flow.md)，类型底座见 [`R02`](./02_type_system.md)，Trait 里氏契约见 [`R03 §1.4`](./03_traits_and_generics.md)，包清单与能力授予表见 [`R05 §3`](./05_modules_blueprints_and_stdlib_surface.md)，语法真值见 [`R14`](./14_grammar_reference.md)，诊断码与故障级别真值见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. 三层渐进式错误截断（`T ! E` / `T ! (E | AnyError)` / `T!`）

Jenny 在语言层提供三层错误粒度，使每层接口只暴露该层真正关心的错误集合，避免底层错误变更引发全调用链签名级联改写：

| 架构层级 | 签名语法 | 语义 | 典型场景 |
| :--- | :--- | :--- | :--- |
| 底层确定性模块（封闭精确） | `T ! E` 或 `T ! (E1 \| E2)` | 错误集合编译期封闭，调用方可 `match` 穷尽 | 数据结构、编解码器、算法原语 |
| 领域服务层（业务显式 + 基础设施截断） | `T ! (BizError \| AnyError)` | 调用方必须显式关心 `BizError`；实现内部任何底层错误经 `?` 自动截断吸收进 `AnyError` | 核心领域服务、跨模块边界 |
| 顶层应用 / 入口（全截断） | `T!`（`T ! AnyError` 简写） | 自动吸收调用链上任意错误 | CLI 入口 `main() -> void!`、业务编排、测试函数 |

**类型修饰符结合规则**：可空 `?` 挂在紧邻的完整引用构造器上——`heap? User` 表示可空堆指针，`heap User?`（直接内层 `T?`）受 [`R02 §8.2`](./02_type_system.md) 禁止（报 `E0304`）；可空切片 / 定长数组写前缀形 `[]? T` / `mut []? T` / `[N]? T`（裸写 `[]T?` / `[N]T?` 报 `W0304_AMBIGUOUS_NULLABLE_ELEMENT`，见 [`R02 §8.1`](./02_type_system.md)；构造头写 `[N]? T { … }` 报 `E0105`）。错误通道 `!` 的结合优先级低于全部类型构造：`heap Buffer ! IoError` ≡ `(heap Buffer) ! IoError`；函数类型 `fn(A) -> B?` 的 `?` 属于返回类型。

### 1.1 `pub error` 一等公民与 64 位复合错误码

`error` 关键字声明具名错误域，与普通数据枚举 `enum` 正交解耦：

```jenny
// 普通业务枚举：严禁出现在 T ! E 右侧或 raise 语句中
pub enum ConnState { Idle, Connecting, Established }

// 具名错误域：变体可带载荷（Tier-1，见 §2.2）
pub error AuthError {
    InvalidCredentials,
    TokenExpired,
}

pub error IoError {
    UnexpectedEof = "意外的文件结尾",                        // 变体文案：message() 的默认来源
    TimedOut(i64) = "操作超时",                              // 8B：直入 payload 寄存器
    SyntaxError { line: i32, col: i32 } = "语法错误",        // 4+4=8B：位域打包进同一寄存器
    NotFound { path: String } = "文件不存在",                // 字符串字段：进节点（§2.2）
}
```

1. **静态防呆**：`T ! E` 错误侧、`raise` 语句仅接受 `error` 类型或 `AnyError`；误将普通 `enum` 当错误抛出即编译错误；
2. **源码全限定路径 + 运行期 64 位复合码**：每个变体的运行期判别码为
   $$\text{ErrorCode}_{64} = \big(\text{fnv1a}_{32}(\texttt{"pkg.mod.ErrorName"}) \ll 32\big) \;\mid\; \text{fnv1a}_{32}(\texttt{"VariantName"})$$
   - (a) 跨模块同名变体高 32 位不同，错误并集在同一编码空间正交不重叠；
   - (b) 低 32 位使用变体名哈希而非顺序下标，在中间插入新变体不破坏编码稳定性；
   - (c) 构建期执行全图 `TypeHash32` 唯一性扫描，静态拦截哈希碰撞；
   - (d) 哈希输入串以 `.` 分隔；包身份部分中，本地路径包取相对本次构建入口包根的正斜杠路径（入口根包 `path:.`，依赖如 `path:deps/acme`），标准库取 `std`，不含本机绝对路径（与 `typeid<T>()` 同口径，见 [`R05 §3.3`](./05_modules_blueprints_and_stdlib_surface.md)）；参考执行器 `jrt` 仅在两个包的同名错误类型同时出现时用 `名字~<归一后的包级模块键>` 区分，其余按声明名散列；
   - (e) **语言内建具名错误**（`BoundsError`、`CastError`、`StrError`、`HandleError`、`ArenaError` 等，[`R17 §2`](./17_builtins_registry.md)）：高 32 位类型哈希键固定取 `"builtin.<ErrorName>"`（如 `"builtin.BoundsError"`），低 32 位仍取变体名原串 `"<VariantName>"`。
3. **编译器自动合成的方法**：任何 `pub error` 自动获得 `.error_code(self) -> i64`、`.variant_name(self) -> str`、`.message(self) -> String`、`.declared_message(self) -> String`、`.format(self) -> String`、`.to_any_error(own self) -> AnyError`（`to_any_error` 接收者为 `own self`：无节点 `TrivialCopy` 错误按值复制，含节点 `UniqueMove` 错误消费移交节点所有权以防双重析构；登记于 [`R17 §4`](./17_builtins_registry.md)）。**在错误类型的 `impl` 中手写合成方法即报 `E0218_ERROR_PARENT_CHAIN_VIOLATION`**——`format` / `declared_message` / `into_parent` / `variant_name` / `error_code` / `to_any_error` 一律禁写，仅 `message` 可按下列规则覆写；非合成名的自定义方法不受限：
   - **`message()`**：返回**本层**错误的可读描述，不含 `parent` 链。来源优先级：用户在 `impl XxxError` 中编写的 `pub fn message(self) -> String`（覆盖整个类型，须对全部变体给出结果）> 变体声明文案 `Variant … = "…"` > 兜底文案（类型限定的变体名，如 `IoError.TimedOut`，载荷不自动渲染）；
   - **`declared_message()`**：返回该变体声明的文案（未声明时为兜底文案），供覆写的 `message` 对部分变体沿用声明文案；
   - 来自文案的消息以 `String` 字面量态返回，不分配；格式化函数可能分配，`AllocNative` 作推导诊断事实；
   - **`format()`**：固定为整条链的组合——从外到内逐层输出 `message()`，以 `": "` 连接（§2.4 第 4 条）；**不可覆写**，定制仅经 `message`；
   - `AnyError.message()` / `format()` 经 `__jn_error_registry` 描述符动态分派（描述符含 `message` 函数指针）。
4. **`parent` 链**：变体可声明至多一个名为 `parent` 的字段（类型必须是 `AnyError` 或具名 `error`），获得节点布局与合成方法 `into_parent(own self) -> AnyError`（拆链唯一通道）；声明规则由 `E0218` 强制，细则见 §2.4。

---

## 2. 16 字节同构错误 ABI、Tier-1 载荷与 `parent` 链

### 2.1 同构 16B 双寄存器 ABI：`E -> AnyError` 零指令向上转型

所有具名 `pub error` 与顶层擦除容器 `AnyError` 共享同一 16 字节值结构 `{ code: u64, payload: i64 }`（常驻双寄存器 `RAX` + `RDX` 为**目标值（待实测）**）：

1. 具名错误 `err: IoError` 是编译期静态单态值，`err.format()` 直接静态内联，零查表；
2. `IoError -> AnyError` 向上转型物理布局完全一致，**无任何分配与转换指令**，双字原封不动返回；
3. `AnyError` 的 `code` 承担双角色：热路径作 RTTI 判别标签（`if e is IoError` 即单条移位比较 `(e.code >> 32) == TYPE_HASH`）；冷路径作只读描述符表索引，仅当调用 `format()` / `message()` 时查 `.rodata` 的 `__jn_error_registry`。

### 2.2 Tier-1 载荷（≤ 8B）与节点布局

- **纯值变体载荷总字节数 ≤ 8B**：编译器按位域打包进 `payload: i64`（如 `(line << 32) | col`），解构与格式化直接移位掩码提取，零堆分配；
- **载荷 > 8B 直接编译错误**：报 `E0217_PAYLOAD_NOT_PLAIN` 并引导改写（多字段收标量 / 分离查询通道 / 调用方预供缓冲），绝不静默降级；
- **节点变体（字符串字段与 `parent` 字段）**：当变体声明 `String` / `literal` 字段或 `parent` 字段时，该变体采用节点布局——`payload` 槽存放 `heap ErrorNode`（8B，仍满足 16B 同构与 `E -> AnyError` 零指令转型）；节点布局 `{ scalars: 8B, strings…, parent?: AnyError }`，节点内兄弟标量仍限 `≤ 8B`（超限报 `E0217`），`parent` 与字符串字段不计入兄弟标量的 8B 限额；无节点变体保持热路径零分配布局不变。

### 2.3 载荷所有权与安全铁律

- **载荷限定平凡值（`E0217`）**：变体载荷字段（`parent` 与 `String` / `literal` 字段除外，二者进节点，§2.2 / §2.4）必须满足 $\text{TrivialCopy} \land \text{Send}$——标量、`bool`、`char` 及仅由它们组成的 `struct` / 元组 / 定长数组 / `enum`。`handle T`、`gc(weak) T`、`raw T` 虽为 8B `TrivialCopy`，但域绑定或指向外来内存（`¬Send`，见 [`R06 §6.1`](./06_memory_model_and_axioms.md)），同样报 `E0217`。需要把拥有型对象交回调用方时，失败前不接管所有权（用借用形参）或经返回值交回（如 `-> heap? Msg ! SendError`）；
- **禁视图入载荷（`E0203_VIEW_STRUCT_ESCAPE`）**：视图不是平凡值，且错误跨越任意多层栈帧冒泡后不得携带悬垂指针，视图载荷优先报 `E0203`；
- **按值装入、按值解包**：`raise` 把寄存器载荷随 16B 错误值按位装入；`if err is IoError.SyntaxError { line, col }` 解包出的标量载荷按值拷贝绑定。`__jn_error_registry[code].drop_payload_fn` 只负责释放节点：对字符串字段计数减一，沿 `parent` 链递归（§2.4）。字符串字段解包（`if err is IoError.NotFound { path }`）按 `SharedValue` 载荷规则 `retain` 得到独立值，不消耗错误值（[`R01 §4.3`](./01_declarations_expressions_and_control_flow.md)）；
- **错误值的特征归属**：不含节点变体（`parent` 或字符串字段）的具名错误（含内建 `BoundsError`、`CastError`、`StrError`、`FmtError`）是 `TrivialCopy`（16B 按位值）；含节点变体的具名错误与 **`AnyError`（登记为 `UniqueMove ∧ NeedsDrop`）** 是 `UniqueMove`——无 `own` 的隐式赋值 / 传参报 `E0211_IMPLICIT_MOVE_FORBIDDEN`，移动后再次使用报 `E0201_USE_AFTER_OWN`，`raise err` 再抛、`own parent` 解包、`to_any_error(own self)`、`into_parent(own self)` 均按移交处理。错误类型（含 `parent` 链）不含托管引用，恒不满足 `GcTrace`，`AnyError` 恒满足 `Send`。全体具名 `error` 与 `AnyError` 自动实现不可覆写的 `Display`（流式等价 `self.format()`）与 `Debug`（输出变体标识与错误链消息），用户手写 `impl Display` 或 `impl Debug` 报 `E0218_ERROR_PARENT_CHAIN_VIOLATION`；在 `Display.to_string` 或内存态 `f"..."` 写入 `StringBuf` 期间被调 `Display.fmt_display` 返回 `err(FmtError)` 时触发可恢复级运行期故障 `FORMAT_ERROR_IN_MEMORY`。

### 2.4 具名错误 `parent` 链

错误包装的标准形态：`raise OrderError.Rejected { reason: code, parent: own err }`。链是**独占树**——当前错误值为唯一根，`parent` 先于新错误存在故不可能成环——无需托管堆：

1. **声明规则（`E0218_ERROR_PARENT_CHAIN_VIOLATION`）**：变体至多一个名为 `parent` 的字段；`parent` 类型必须是 `AnyError` 或具名 `error`（字段名固定为 `parent`，其他名字不成链、不享受节点布局）；兄弟标量超 8B 归 `E0217`；`parent` 实参缺 `own` 归 `E0211`；`parent` 字段类型为非错误类型（如 `str` / `i64`）报 `E0218`；
2. **所有权三条**：
   - (a) `raise` 的 `parent:` 实参必须显式写 `own`，移交后源绑定置 `Moved`；
   - (b) `own parent` 解包（`if err is Rejected { reason, own parent }`；具名字段变体只能用字段模式解构）**消耗整枚外层错误**——外层兄弟标量随其析构，禁止“掏空 `parent` 留下活外层”（同 [`R08 §3.3`](./08_ownership_and_borrowing.md) 结构性活位置禁令）；
   - (c) `drop_payload_fn` 对 `parent` 变体沿链迭代释放（防止深链爆栈）；
3. **`into_parent(own self) -> AnyError`**：**拆链的唯一合法通道**——消费外层错误，将节点内 16B `parent` 原样移入返回寄存器并释放节点壳，供中间层剥壳透传原因；不提供只读按值返回 `parent` 的方法（只读查看一层用 `is` 借用匹配）；
4. **`format()`**：沿链从外到内逐层输出该层的 `message()`，以 `": "` 连接（如 `下单失败: 连接超时`）；不可覆写；
5. **effect**：节点分配仅发生在构造节点变体的 `raise`（带 `parent:` 或字符串字段）处，`AllocNative` 作为推导诊断事实出现，不进签名（§5.1）。

### 2.5 `ErrorTrace`：执行上下文内的因果轨迹（*随 `v0.4` 并发与纤程生效*）

> **版本边界**：本节机制随 `v0.4` [`C01 §1.5`](../candidate/01_concurrency_and_fiber.md) 生效，当前同步基线编译器暂未启用；错误值保持 16B 双寄存器布局，轨迹不进错误值、对用户不透明。

1. **存储**：每个执行上下文（纤程控制块；纤程外代码用 OS 线程局部）持有 **K 层 × N 帧**的定长轨迹存储，K = 2、N = 16 为**目标值（待实测）**；每帧 8B `{ site: u32, kind_and_state: u32 }`——`site` 为编译期源码位置序号，`kind` $\in$ `RAISE` / `PROPAGATE` / `AWAIT_PROP` / `RERAISE` / `WRAP` / `SPAWN_JOIN` / `COMPLETION` / `RERAISE_STORED`，`state` 为挂起点编号（饱和到 1023）；不含地址、确定可复现；池耗尽时该次轨迹标记为不可用，错误照常传播；
2. **生命周期**：

| 事件 | 动作 |
| :--- | :--- |
| `raise` 新错误（不带 `parent`） | 当前层开始新轨迹，第 0 帧 `RAISE` 钉住（根因帧） |
| `?` / 函数以错误返回 | 追加 `PROPAGATE` |
| `.await?` 恢复分支 | 追加 `AWAIT_PROP`（带挂起点编号） |
| `catch err { … raise err }` 原样再抛 | 追加 `RERAISE`，轨迹延续 |
| `raise E.Y { parent: own err }` 包装 | 追加 `WRAP`，轨迹延续，根因帧不变 |
| `raise` 的错误不是本层正在处理的错误（存储后再抛） | 开始新轨迹，第 0 帧 `RERAISE_STORED` |
| `catch` 块正常结束 | 清空本层轨迹 |
| 帧数超过 N | 第 0 帧保留，其余环形覆盖最旧帧，记丢弃计数 |

3. **嵌套**：进入 `catch` 块时正在处理的错误轨迹冻结在当前层，块内新错误使用下一层，块正常结束弹出；嵌套深于 K 层时更深层错误轨迹不可用，外层不受影响；
4. **存储后再抛（过程内到达定义判定）**：“是否本层正在处理的错误”按过程内到达定义分析判定：
   1. 来源种子是当前 `catch` 的动态实例，进入 `catch` 时绑定 `err` 获得该来源；
   2. `TrivialCopy` 复制（`val e2 = err`）后原绑定与新绑定均带该来源；`own` 移交把来源移给新绑定；`raise E.Y { parent: own err }` 按 `WRAP` 处理；
   3. 覆写先杀死旧到达定义，再采用右值来源；
   4. 控制流合流取保守 `must` 规则：所有到达定义都来自同一个当前 `catch` 实例才算原样再抛，否则为存储后再抛，不合并运行期轨迹；
   5. 分析只在局部绑定之间进行：普通函数实参 / 返回值、字段、容器元素、手工存储均切断来源；语言内建错误返回、`?`、`.await?` 按上表；
   6. `catch` 正常结束清空本层轨迹后，即使局部副本存活，再抛也是存储后再抛；嵌套 `catch` 不得绕过层栈续接外层轨迹；
   7. 本分析只用于再抛分类，不改变第 6 条 `format_with_trace()` 的读取范围；
5. **跨纤程 / 跨线程传播**：详见 [`C01 §1.5`](../candidate/01_concurrency_and_fiber.md)（`SPAWN_JOIN` 复制子任务轨迹；`complete_err` 不携带轨迹，等待端以 `COMPLETION` 为根帧）；
6. **读取**：编译器合成 `err.format_with_trace() -> String`，仅在绑定 `err` 的 `catch` 块内读取该层轨迹，在别处调用等同 `format()`；未处理错误结束、诊断事件与审计输出自动附带轨迹；不提供程序化遍历 API；
7. **常开**：轨迹仅在错误路径写入，正常路径零成本，不分调试 / 发布两套语义。

---

## 3. 类型安全的向下还原（`if err is SpecificError`）

`AnyError.code` 完整保留 64 位复合码，`catch` 捕获后可用 `is` 模式匹配 $O(1)$ 还原底层具名错误并解包载荷：

```jenny
pub error IoError {
    TimedOut(i64) = "操作超时",
}

pub error AuthError {
    InvalidCredentials,
    TokenExpired,
}

pub struct User {
    pub valid: bool,
    pub session_id: i64,
}

impl User {
    pub fn verify(self, token: str) -> bool {
        return self.valid && token.len() > 0
    }
    pub fn new_session(self) -> i64 {
        return self.session_id
    }
}

pub struct UserStore {
    pub should_timeout: bool,
}

impl UserStore {
    pub fn lookup(self, token: str) -> User ! IoError {
        if self.should_timeout {
            raise IoError.TimedOut(3000)
        }
        return User { valid: token.len() > 0, session_id: 1 }
    }
}

// 领域服务层：显式业务错误 + AnyError 截断底层基础设施错误
pub fn authenticate(store: UserStore, token: String) -> i64 ! (AuthError | AnyError) {
    val user: User = store.lookup(token.as_str())?
    if !user.verify(token.as_str()) {
        raise AuthError.InvalidCredentials
    }
    return user.new_session()
}

// 经 ? 截断为 AnyError 供顶层统一向下还原
pub fn authenticate_any(store: UserStore, token: String) -> i64! {
    return authenticate(store, token)?
}

// 顶层：全截断签名，catch 中按粒度分层向下还原
pub fn login_handler(store: UserStore, token: String) -> i64! {
    val session_id: i64 = authenticate_any(store, token) catch err {
        if err is AuthError.InvalidCredentials || err is AuthError.TokenExpired {
            return 401
        }
        if err is IoError.TimedOut(wait_ms) {
            if wait_ms > 0 { return 503 }
        }
        raise err
    }
    return 200 + session_id
}
```

---

## 4. 抛出、传播与恢复语法（`raise` / `?` / `??` / `catch`）

| 语法 | 语义 |
| :--- | :--- |
| `raise <err>` | 显式抛出；自动装入 `error` 变体或擦除为 `AnyError`（寄存器载荷按位装入；节点错误按 `own` 移交，§2.3） |
| `expr?` | 传播：对 `T ! E` 在出错时以当前函数错误类型返回（`E -> AnyError` 零指令截断）；对 `T?` 在 `null` 时以当前函数返回类型的 `null` 提前返回 |
| `opt ?? fallback` | `T?` 默认值回退；右操作数可为 `return` / `break` / `continue` 提前中断 |
| `res catch [err] { ... }` | `T ! E` / `T!` 就地拦截恢复；简写 `val port: i64 = parse(s) catch 8080` |

`?`、直接 `raise`（含再抛）与 `catch` 在词法块出口同样触发 [`R08 §3.2`](./08_ownership_and_borrowing.md) 的 LIFO 级联析构（并按 §5.4 第 1 行计入 `DropEff`）；`catch` 分支内对 `err` 的使用遵循 §2.3 的绑定与析构规则。

**错误通道相容**：`raise` 与**作用于 `T ! E` 的** `expr?` 只能出现在声明了错误通道（`! E`、`! (E1 | E2)`、`!` / `! AnyError`）的函数或闭包里，源错误类型须与当前错误规格相容，违反报 `E0345_TYPE_MISMATCH`：

| 当前错误规格 | 接受的源错误类型 |
| :--- | :--- |
| 无错误通道 | 无（`raise`、作用于 `T ! E` 的 `expr?` 一律拒绝；闭包按自身签名判，外层函数通道不替其兜底） |
| `! E`（单一错误） | 仅 `E` 本身 |
| `! (E1 \| E2 \| …)`（联合错误） | 源是单一错误时须为成员；源是联合错误时其每个成员均须属于目标联合 |
| `! AnyError`、`!` | 任意错误类型（`E -> AnyError` 擦除，零指令截断） |

- 源是 `AnyError`（`T!` 的调用结果、擦除后的错误值）时，目标必须也是 `AnyError` 或含 `AnyError` 的联合：擦除不可逆，不能收窄回具体错误类型；`catch err { … raise err }` 中的 `err` 带被捕获调用的错误类型，原样再抛按同表判定；测试块 `test "…" { … }` 按 `-> void!` 函数体处理（[`R05 §2.1`](./05_modules_blueprints_and_stdlib_surface.md)）；
- **`?.` 左侧是 `T ! E` / `T? ! E` 同表判定**：`x?.f` / `x?.m(...)` 先按 `expr?` 传播，该传播步按上表判定（违反报 `E0345`），左侧为 `T? ! E` 时传播后接可空链（[`R01 §2.4`](./01_declarations_expressions_and_control_flow.md)）；
- **转发入口同表判定**：`T ! E` 值经 `return g()`、块尾值与控制流壳各臂（`return if c { g() } else { 2 }`）、箭头闭包体 `fn() -> T ! E => g()`、带通道注解绑定 `val r: T ! E = g()` 原样转发时，值部分按类型兼容判定，**错误部分按上表判定**，违反报 `E0345`；
- **可空传播要求可空返回类型**：作用于 `T?` 的 `expr?` 不受上表错误通道约束，但要求当前函数或闭包**声明的返回类型是可空类型**（`U?`，别名展开后；`T? ! E` 的值部分 `T?` 亦算）。返回类型不可空（`T`、`T ! E`）、未写返回类型（`void`）或测试块（`-> void!`）内的 `p?` 报 `E0345`；未写返回类型的闭包由推断得出，不按本条拦截。

---

## 5. Effect 体系：全量推导与模块边界授予

### 5.1 全量推导与包 / 依赖双重门禁

- **全量编译期推导**：函数体实际触及的能力由编译器沿调用图推导，**函数签名不书写效果声明子句**；推导遇递归调用环时取强连通分量上的**最小不动点**；闭包体照常推导，单态化实例各自独立推导；
- **跨模块载体 = 编译产物元数据（`.jnsum`），不写回 `.jni`**：推导出的效果集与视图流摘要作为编译器派生元数据附着在模块编译产物中；跨模块推导只读依赖产物元数据，不读函数体，保持 `.jni` 蓝图纯净；模块发布时执行安全性校验（推导集与授予集复核 + 产物元数据与源码重新推导一致性校验）；
- **全包 `allow_effects` 与跨包双重门禁**：
  1. **全包自身能力上限（`[package] allow_effects`）**：所有包（应用根包与库包）均在 `Tapestry.toml` 的 `[package]` 表声明 `allow_effects = [...]`（缺省 `[]`），作为本包内所有函数（含传递调用依赖后）的自身能力上限。Trait 里氏法则 `E0506` 亦读取 Trait 定义包的 `[package] allow_effects` 上限（[`R03 §1.4`](./03_traits_and_generics.md)）；
  2. **跨包调用双重门禁**：当包 `P` 调用直接依赖包 `D`（含 `std`）的公开函数或方法 `callee` 时，设 $E_{\text{cap}}(\text{callee}) = \text{Effects}(\text{callee}) \cap \{\text{IO}, \text{FileSystem}, \text{Net}, \text{Env}, \text{Process}\}$：
     - **门禁 1（依赖边配额核对）**：须满足 $E_{\text{cap}}(\text{callee}) \subseteq P.\text{dependencies}[D].\text{allow\_effects}$，否则报 `E0204_EFFECT_GRANT_VIOLATION`；
     - **门禁 2（传递并入调用方上限核对）**：$E_{\text{cap}}(\text{callee})$ 无条件传递并入 `P` 中调用者的推导集并向上传播，最终须满足 $\text{Effects}(f_P) \subseteq P.\text{package}.\text{allow\_effects}$（违者报 `E0204_EFFECT_GRANT_VIOLATION`）；
     - **传递依赖（`A → B → C`）封装**：包 `A` 仅需在 `[dependencies]` 声明直接依赖 `B` 的 `allow_effects`，但 `C` 触及的能力已并入 `B` 导出函数推导集，故 `A` 对 `B` 的授权及 `A` 自身上限仍须覆盖该能力；
     - **高阶回调跨包责任**：包 `A` 向纯库 `B` 的高阶函数传入含 `IO` 的闭包时，`IO` 源自 `A` 词法作用域内的闭包体，直接计入 `A` 外围函数推导集；纯库 `B` 自身推导集仍为空；
     - **`dyn Trait` 虚表调用的效果传导**：对 `x: dyn Trait` / `heap dyn Trait` / `gc dyn Trait` 的虚表调用 `x.m(...)`，推导器将 Trait 方法的效果上限集 $\varepsilon_{\max}(\text{Trait}.m)$（[`R03 §1.4`](./03_traits_and_generics.md)）并入调用方推导集并受 `E0204` 边界校验；
     - **泛型 `<T: Trait>` 参数化效果摘要**：在 `EffectSummary` 中记录 `boundCalls: [(T, Trait, m)]`，实例化 `T = Concrete` 时精确代入具体实现的真实效果集 $\varepsilon_{\text{infer}}(\text{Concrete}.m)$；
     - **泛型 `<T: A | B>` 类型集参数化效果摘要**：在 `EffectSummary`（随 `.jnsum` 跨模块持久化）中记录 `setCalls: [(T_j, op)]`，实例化为候选 $\tau_k$ 时精确代入 $\varepsilon_{\text{infer}}(\tau_k.\text{op})$ 并做 `E0204` 校验，转发至外层泛型时重绑定为外层形参继续传播；
  - 推导集 − grant $\ne \emptyset$ 报 `E0204_EFFECT_GRANT_VIOLATION`（列出越界标签、首次引入函数与调用链）；grant − 推导集 $\ne \emptyset$ 由包审计提示收敛最小授权；
- **推导诊断事实**：`AllocNative`、`AllocGC`、`AllocHandle`（`R12 §6`）、“运行期借用类型集”（跨模块汇总对哪些类型执行 `rcheck`，`R12 §6`）、`AccessDomainLocal`（访问 `@tls static`，[`C01 §7.2`](../candidate/01_concurrency_and_fiber.md)）与残留 `Lock`（[`C01 §8.2`](../candidate/01_concurrency_and_fiber.md)）均属推导诊断事实，进入诊断与编译产物元数据，不构成 grant 义务、不进签名；
- **擦除点并入**（[`R06 §9.4`](./06_memory_model_and_axioms.md) `A14`）：具体函数或闭包转为 `fn` / `heap fn` / `gc fn` 值、具体类型擦除为 `dyn` / `heap dyn` / `gc dyn` 时，被擦除体推导出的域局部事实（`AllocGC`、`AllocHandle`、`AccessDomainLocal`）并入**外围函数**的推导集；
- **析构点效果**：持有带析构钩子值的函数，其推导集并入 `DropEff`（§5.4），随类型摘要与 `dropCalls` 进入 `.jnsum`；
- **视图流摘要 `FlowImpl`**（[`R09 §4.1`](./09_views_and_origin.md)、[`R05 §3.4`](./05_modules_blueprints_and_stdlib_surface.md)）：随模块编译产物 `.jnsum` 产出，不进 `.jni`；多模块构建按依赖图拓扑序自底向上注入下游视图检查器（含 `pub import` 重导出），仅无 `.jn` 实现的纯蓝图外部声明回退 `FlowContract`；缓存键涵盖全部语义依赖（CoreIR、内层摘要指纹、相关类型 `IsView` 与形参落点、trait 签名）；上游构建发现 `FlowImpl` 边集扩大时报提示警告 `W0202_FLOW_IMPL_WIDENED`。

### 5.2 标签集（6 标签）与标准库 / `[ffi]` 映射

| 标签 | 类别 | 触发条件 | 检查方式 |
| :--- | :--- | :--- | :--- |
| `Net` | 能力 | 网络收发 | grant 边界 |
| `FileSystem` | 能力 | 文件读写 | grant 边界 |
| `Env` | 能力 | 环境变量、进程环境 | grant 边界 |
| `Process` | 能力 | 子进程创建 / 管理 | grant 边界 |
| `IO` | 能力 | 标准输入输出、系统时钟等其余非确定性外部交互 | grant 边界 |
| `Unsafe` | 可消解 | 解引用裸 C 指针、调外部裸 C 函数（下标免检由 `uncheck` 围栏承载，§5.3） | `mask [Unsafe]` 圈定 + 资源零逃逸义务（§5.3） |

> **并发同步标签**：`Lock` 随 `v0.4` 并发与纤程接入三层诊断架构（[`C01 §8`](../candidate/01_concurrency_and_fiber.md)），残留 `Lock` 为推导诊断事实，不进 grant 表。

- **块级 `mask [Unsafe]`、包授权与 `@unsafe_api`**：触发 `Unsafe` 的五类封闭底层操作——① `raw`/`raw(mut)` 的 `read`/`write`/`offset`/`byte_offset`、② 内建取址 `.as_ptr`/`.as_mut_ptr`、③ 读 `@repr(C) union` 字段（随 `C02 Part B` 生效）、④ 调用 `import c` 或 `extern("C") fn`、⑤ 直接调用标有 `@unsafe_api("前置条件")` 的函数/方法——必须词法位于语句块 `mask [Unsafe] { ... }` 内（围栏外一律报 `E0611_UNMASKED_UNSAFE_OP`；嵌套闭包体按词法位于块内，继承外层 `mask [Unsafe]`）；书写 `mask [Unsafe]` 块的所在包 `[package] allow_effects` 须显式包含 `"Unsafe"`（含无清单单文件模式，`grant = ∅`），否则报 `E0204_EFFECT_GRANT_VIOLATION`；块出口消解 `Unsafe` 不向上传染，但绝不消解 `[ffi].<alias>.effects` 等宿主能力标签。声明带 `@unsafe_api("前置条件")`（或 `@safe_send`/`@safe_sync`）的所在包同样须含 `"Unsafe"` 授权，否则报 `E0612_SAFE_ATTR_WITHOUT_UNSAFE_GRANT`；`@unsafe_api` 仅限自由函数与固有 `impl` 方法（禁 `trait` 与 `impl Trait` 方法，违者报 `E0112`），禁置于值位置退化为普通函数值（报 `E0611`），函数体内执行底层不安全操作仍须词法 `mask [Unsafe]` 块；
- **标准库（`std`）固定 5+1 能力标签映射**：
  - 宿主能力子模块：`std.io` → `{IO}`、`std.fs` → `{FileSystem}`、`std.net` → `{Net}`、`std.env` → `{Env}`、`std.process` → `{Process}`；
  - 纯计算子模块与内建表面：`std.math`、`std.mem` 及 `Vec<T>` / `String` / `str` / `[]T` 的能力标签集恒为 `{}`；
  - 非固定映射的 `std.*` 模块（如 `std.collections`、`std.time` 等）按真实函数体与调用图精确推导能力标签与域局部事实，不对整模块一刀切打标（纯值类型与纯函数恒为 $\emptyset$，仅调用宿主系统原语的入口携带对应能力标签并受双重门禁约束）；
- **原生 C 外部接口（`import c`）的 `[ffi]` 强制显式登记与双轨校验**：
  1. 在有 `Tapestry.toml` 的包中，每条 `import c "<header>" as <alias>` 必须同时满足：① `<alias>` 已在 `[ffi]` 表登记；② `"<header>"` 精确包含于 `[ffi].<alias>.headers`（纯计算 C 库亦须显式登记 `effects = []`）。缺项报 `E0505_UNDECLARED_FFI_IMPORT`；无 `Tapestry.toml` 的单文件模式出现 `import c` 一律报 `E0505_UNDECLARED_FFI_IMPORT`；`[ffi]` 表存在未知字段、非法能力名、重复别名或未被源码使用的悬空 `<alias>` 条目时报 `E0514_INVALID_PACKAGE_MANIFEST`；
  2. 调用 `<alias>.fn(...)` 同时引入 `Unsafe` 与 `[ffi].<alias>.effects` 声明的全部能力标签；**`mask [Unsafe] { ... }` 仅消解 `Unsafe` 内存安全义务，绝不消解 `[ffi].<alias>.effects` 中的宿主能力标签**；
- **纯函数**：推导集为空的函数即观测纯函数，无需用户声明。

### 5.3 `uncheck` 免检围栏、`mask [Unsafe]` 与朴素 `BoundsProver`

`uncheck(seq1, ..., seqN)` 是边界免检的专用语句块级围栏，显式列出免检对象集合：

```jenny
pub fn sum_prefix(buf: []i64, n: i64) -> i64 {
    var acc: i64 = 0
    guard n <= buf.len() else { return acc }
    uncheck(buf) {
        var i: i64 = 0
        while i < n {
            acc = acc + buf[i]
            i = i + 1
        }
    }
    return acc
}
```

**围栏规则**：

1. **列出集合 = 证明义务全集**：围栏内对列出序列的每次下标访问，编译器（朴素 `BoundsProver`）必须证明在界内；证明通过则脱糖为白盒免检原语 `get_unchecked`，且不向函数推导集引入 `Unsafe`；
2. **证明失败即编译错误 `E0711_UNPROVEN_BOUNDS_CONTAINMENT`**：输出具体越界反例与修复建议（补 `guard` 或改用围栏外受检下标 `seq[i]`），**不回退运行期检查**；
3. **围栏内列出序列及其 `Origin` 源结构冻结**：禁止在块内对列出序列 `s_j`（及其视图 `Origin` 源）调用改变长度或底层缓冲的 `mut self` / `own self` 方法（`push` / `pop` / `clear` / `remove` / `insert` / `truncate` 等）、禁止作 `mut` / `own` 实参传出、禁止重赋值或 `drop`（违者报 `E0202_VIEW_INVALIDATION`）；定长元素原地写 `s_j[i] = v` 不改变序列长度，允许执行；
4. **未列出的序列照常受检**，与围栏外 `seq[i]` 语义一致；
5. **受限块禁 `yield`（`E0229_YIELD_IN_RESTRICTED_BLOCK`）**：`mask [...] { ... }`、`uncheck(...) { ... }` 与 `rcheck(...) { ... }` 受限块内部（含任意嵌套子块）严禁出现 `yield` 语句，以防生成器原位展开将调用方循环体包入效果消解区、免检区或运行期守卫区（详规见 [`R01 §6.2.1`](./01_declarations_expressions_and_control_flow.md)）。

**证明器能力边界与路径事实失效完备规则（`K1`–`K5`）**：

1. **公理来源**：仅两类公理——(a) **`guard` 路径公理**：支配当前程序点的 `guard c else` / `if c` / 循环条件中的比较谓词（`<`, `<=`, `>`, `>=`, `==` 及 `&&` 合取）作为已知事实注入；`for i in a..b` 循环体入口自动注入 $a \le i$ 与 $i \le b - 1$；(b) **线性区间代数**：整型变量在 `isize` 域（[`R02 §1`](./02_type_system.md)）内的常量区间沿赋值与 `+` / `-` 传播，校验 $0 \le \text{idx}$ 与 $\text{idx} \le \text{len}(s) - 1$；遇可能溢出的中间运算按证明失败保守处理；
2. **路径事实失效（Kill）完备规则（`K1`–`K5`）**：从支配条件注入点 $P_{\text{guard}}$ 到 `uncheck` 下标访问点 $P_{\text{use}}$ 的控制流路径上，出现以下任一事件即立下失效墓碑（仅晚于墓碑新建的支配事实有效）：
   - **`K1`（索引变量重赋值）**：对变量 `v` 执行 `v = expr` 或复合赋值 `v += / -= / *= ...` 时，立即作废与 `v` 关联的一切既有关系边（`v <= ...`、`... <= v`），并根据右式重新计算常量下界（若右式非常量或非基于旧下界的无溢出线性偏移，则下界一并清空）；
   - **`K2`（序列变量重赋值或围栏外结构修改）**：在 `uncheck` 围栏外（`guard` 之后、进入 `uncheck` 之前）对序列 `s` 重新赋值（作废 `v:s` 与 `l:s`）、`drop s`、调用可变方法（`s.push(...)` / `s.clear()` 等）或将其作为 `mut` / `own` 实参传给其他函数时，立即作废与 `s.len()`（`l:s`）相关的一切上下界边；
   - **`K3`（非支配分支合流）**：`if` / `match` / `catch` 任一分支内部对变量 `v` 存在赋值时，在分支汇合点（Join Point）无条件作废 `v` 的一切既有上下界事实；
   - **`K4`（非单调循环携带）**：`while` / `for` 循环体内对变量 `v` 存在非单调增赋值（见下条单调步进引理）时，在循环头与循环出口作废 `v` 的既有上下界事实（循环入口前建立的 `lo(v)` 不得在循环体内跨迭代复活）；
   - **`K5`（闭包可变捕获构造点与调用点双重失效）**：对每个闭包字面量 `c`，收集其函数体内被赋值或经可变方法修改的外层捕获变量集合 `mayWriteCaptures(c)`。在**闭包构造点**以及**对该闭包绑定（或别名）的每次直接 / 间接调用点**，均立即作废 `mayWriteCaptures(c)` 中变量的一切上下界及序列上界事实；当调用未知目标的函数形参、结构体字段或容器元素中的可调用值时，保守作废当前函数内**所有曾被任何闭包以可变方式捕获或修改的变量**之边界事实；
3. **循环单调步进引理**：若 `while` / `for` 循环体（含嵌套分支与闭包）内对索引变量 `i` 的**全部**修改均为正整数常量递增（`i = i + C` 或 `i += C`，字面量 $C \ge 0$），且无其他赋值或可变借用，则循环头仅作废 `i` 的**上界关系边**（上界由循环条件 `i < n` 每轮重新提供），**保留循环入口前已建立的下界事实 `i >= c`**。

**`mask [Unsafe]`**：保留给下标免检以外的五类 `Unsafe` 操作，**仅允许语句块级 `mask [Unsafe] { ... }` 圈定**（函数头 `MaskClause` 归属 `.jn` 实现侧：写于 `.jni` 蓝图函数头〔含 `mask [Unsafe]`〕先由 `.jni` 解析禁令报 `E0105_JNI_PARSE_ERROR`，不与 `E0611` 双报；写于 `.jn` 函数头含 `Unsafe` 一律报 `E0611_UNMASKED_UNSAFE_OP`；`MaskClause` 通用产生式仍保留供 `C01 §8.2` `mask [Lock]` 等候选效果使用）；词法 `mask [Unsafe]` 块内禁止出现 `.await`（报 `E0610_AWAIT_IN_UNSAFE_MASK`）；块内由本地对象借出的带锁裸指针与瞬态外源视图严禁逃逸出该块作用域（细则随 `C02 Part B` 完善），无本地借用来源的外源句柄地址允许传出块外以封装安全名义类型。

### 5.4 析构点的效果 `DropEff`

**核心规则：一个析构点等于一次对 `DropEff(T)` 的调用。**

- $\text{DropEff}(T) = \text{Effects}(T.\text{drop}) \cup \bigcup \text{DropEff}(\text{成员})$（`T` 定义了析构钩子）；
- $\text{DropEff}(T) = \bigcup \text{DropEff}(\text{成员})$（`struct`、`enum`、元组、`[N]T`、`T?`）；
- $\text{DropEff}(T) = \text{DropEff}(U)$（`heap U`、`Vec<U>` 等独占容器、`handle(own) U`、`Phantom<U>`）；
- $\text{DropEff}(T) = \emptyset$（其余：`TrivialCopy`、视图、`handle U`、`gc(weak) U`、`String`、`gc U`、`shared(m) U`、擦除类型、`borrow T`、`BumpArena`）。

递归类型与钩子体一起取最小不动点，与 §5.1 的调用图同口径。

**计入点（并入外围函数推导集）**：

| # | 析构点 | 说明 |
| :-: | :--- | :--- |
| 1 | 受控出口 | 任一条离开绑定或临时值作用域的控制流边上，$\sigma$ 未处于 `Moved`。按控制流判定：块尾、`return`、`?`、直接 `raise` 与再抛、`break`、`continue`、循环迭代回边、`catch` 分支出口均计入 |
| 2 | `drop x` | 显式提前析构点 |
| 3 | 覆写 | `x = v`、`s.f = v`、`v[i] = e` 的旧值析构 |
| 4 | 内建容器方法 | [`R17 §4`](./17_builtins_registry.md) 契约列标记 `drops(T)` 的方法（`clear`、`truncate`、不返回元素的移除）。元素可能 `NeedsDrop` 的容器，其 `mut self` 方法须在蓝图写明 `drops(T)` 或 `drops(—)` |
| 5 | 泛型 | `T` 未定时在摘要记 `dropCalls: [T]`，实例化时按 `DropEff(具体类型)` 并入调用方，与 `boundCalls` 同构（`impl` 继承 trait 默认方法时，默认体里 `Self` 的析构按该 `impl` 目标类型计入并对 trait 定义包核对 `E0506`） |
| 6 | 释放点不可追踪的构造 | `new gc`、`new shared`、擦除为 `heap dyn` / `gc dyn`、构造 `heap fn` / `gc fn` 及栈闭包字面量：被包裹类型或 `own` 捕获值的 `DropEff` 在**构造点**并入（栈闭包在构造点计入，闭包析构时不重复计入） |
| 7 | `@tls static` | 声明包的 `allow_effects` 须包含其 `DropEff`，违者报在声明处；全局 `static` 永不析构，不计 |

- **跨包**：等同于调用钩子。`DropEff` 中的能力标签适用 §5.1 双重门禁，门禁 1 取持有方到提供该类型的直接依赖边。私有成员的钩子同样计入，`DropEff` 作为类型摘要进 `.jnsum`；公开类型的 `DropEff` 属于模块对外契约；
- **不计入边界**：
  1. **故障与取消展开路径**：§6 故障展开与 [`C01 §1.4`](../candidate/01_concurrency_and_fiber.md) 取消展开路径上的析构不单独计入（错误通道 `raise` / `?` 不属展开，按第 1 行计入）；
  2. **`guard` 归还点的延迟析构**：主柄析构点已计入（`R12 §2`），归还点不重复计入，能力标签按主柄析构点计入；
  3. **域结束工作集**：主柄持有者已按上表计入。

---

## 6. 故障分级与处置

### 6.1 错误值与故障

- **错误值**：预期之内、由代码处理的失败，经 `T ! E` / `T?` 返回（§1–§4），不在故障分级之内；
- **故障**：代码没有处理通道的程序缺陷或运行环境异常（越界、溢出、契约违例、运行期借用冲突、资源耗尽等）。故障**不可 `catch`**，不能在发生它的代码内部被吞掉。

### 6.2 三个级别

| 级别 | 判据 | 开发配置（`panic = abort`） | 生产配置（`panic = contain`） |
| :--- | :--- | :--- | :--- |
| **致命** | 程序进入不确定状态，且没有能装下全部受影响状态的隔离单元 | 终止进程 | 终止进程 |
| **可恢复** | 检查先于破坏；受影响的状态全部在某个隔离单元内，丢弃该单元即可恢复 | 第一现场终止进程 | 拆除隔离单元并报告监督者，进程继续（见 §6.4） |
| **轻微** | 只损失资源（内存不能归还）或使资源释放延后（如主柄析构遇存活 guard 时延迟释放），不影响任何存活值的语义 | 记录诊断事件，继续执行；可选严格模式按可恢复处理 | 记录诊断事件（同类合并、限频），继续执行 |

两种配置的**检测完全相同**，差异仅在处置；诊断事件包含故障名、级别、逻辑点位（源码位置，不用裸地址）、`ErrorTrace`（§2.5）与相关对象逻辑标识。

### 6.3 归级判定与域正常结束中的故障

新增故障按以下顺序归级（“只损失资源”先于“有无隔离单元”判定）：

1. 运行时自身（分配器、GC、调度器、句柄表等内部结构）的不变式可能已被破坏，或者检测发生在破坏之后 → **致命**；
2. 否则，只是某些资源不能释放（或释放延后），所有存活值的语义不受影响 → **轻微**；
3. 否则，存在拥有全部可能不一致状态的隔离单元 → **可恢复**；找不到这样的单元时（同步单域基线或故障发生在隔离拆除过程中，§6.6）按**致命**处置。

**域正常结束中的故障**：域按 `R13 §10` 正常结束的任一步中发生可恢复级故障时，隔离单元即这个正在结束的域——本次结束转为该域的故障拆除，后续步骤按拆除规则继续（其中再次故障按 §6.6），并向监督者报告原故障（[`C01 §11.3`](../candidate/01_concurrency_and_fiber.md)）。

每个故障名的级别在 [`R15 §4`](./15_diagnostics_registry.md) 单一登记；正文引用故障名，不另复写级别列。

### 6.4 同步基线与并发隔离范围

- **同步单域基线（`v0.2`）**：只有根域，没有独立隔离单元，可恢复故障按致命处置（终止进程）；轻微故障照常记录；
- **并发隔离扩展（*随 `v0.4` [`C01 §11`](../candidate/01_concurrency_and_fiber.md) 生效*）**：隔离单元（有堆域的上下文、`WorkStealing` 任务）、拆除顺序、对外结果（等待端、锁中毒）与监督策略详见 [`C01 §11`](../candidate/01_concurrency_and_fiber.md)；`panic = abort` 为开发构建默认，`panic = contain` 为发布构建默认，可在项目配置中改选。

### 6.5 语言内建故障名

| 故障名 | 触发 | 定义处 |
| :--- | :--- | :--- |
| `INTEGER_OVERFLOW` | 整数溢出、`MIN / -1`、移位量越界 | [`R02 §1.3`](./02_type_system.md) |
| `DIVIDE_BY_ZERO` | 整数除数为 0 | [`R02 §1.3`](./02_type_system.md) |
| `INDEX_OUT_OF_BOUNDS` | 下标或切片越界，以及内建下标类参数越界（`Vec.insert` / `Vec.remove`、`[]T.slice` 的 `start` 与 `start + len`、`arena []T.at` 等）；始终检查，静态可证时省去 | [`R02 §2`](./02_type_system.md)、[`R05 §7.1`](./05_modules_blueprints_and_stdlib_surface.md) |
| `BAD_LENGTH` | 内建尺寸类参数（容量、长度、增量：`Vec.with_capacity` / `reserve` / `truncate`、`[]T.slice` 的 `len`、`SlotBuf.new`、`BumpArena.new` / `alloc_slice_fill`、`new stack` 等）为负或超过单次分配上限（含溢出）；始终检查（Release 不关），静态可证时省去 | 本节、[`R05 §7.1`](./05_modules_blueprints_and_stdlib_surface.md)、`R10 §2`、`R11 §3`、`R11 §6` |
| `CONTRACT_VIOLATION` | 用户契约 `requires`（无 `else`）/ `ensures` / `invariant` 违例（内建尺寸 / 下标前置条件改报 `BAD_LENGTH` / `INDEX_OUT_OF_BOUNDS`，不报本故障） | [`R05 §2.2`](./05_modules_blueprints_and_stdlib_surface.md) |
| `OUT_OF_MEMORY` | 堆、Arena、帧栈分配失败 | [`R05 §6`](./05_modules_blueprints_and_stdlib_surface.md) |
| `STACK_OVERFLOW` | 调用栈溢出（深递归、析构链） | 本节 |
| `FAULT_DURING_TEARDOWN` | 拆除过程中发生原本属于可恢复级的故障 | §6.6、[`C01 §11.3`](../candidate/01_concurrency_and_fiber.md) |
| `REFCOUNT_OVERFLOW` | 强持有位置的计数递增将越过上限：撤回本次递增，新持有位置不产生，计数不回绕；`upgrade()` 溢出同报本故障 | [`R02 §3.2`](./02_type_system.md)、[`R06 §9.2`](./06_memory_model_and_axioms.md) `A16`、`R13 §2.2`、[`C01 §6.4`](../candidate/01_concurrency_and_fiber.md) |
| `DOMAIN_SEALED_ACCESS` | 域结束中访问已析构或已封闭的 `@tls static` / `FiberLocal`，或首次懒初始化 `@tls static` | `R13 §10` |
| `GC_CYCLE_LEAK_DETECTED` | `gc_policy = "rc_only"` 的 Debug / 测试运行期，域结束第 5 步检出残余强引用环对象（`--strict-gc-cycles` 按可恢复 / 失败拦截） | `R13 §10`、`R13 §11` |
| `EXCLUSIVE_VIOLATION` | `jrt` 参考执行的独占借用标签栈预言机故障：活跃独占视图（`mut []T` / `mut dyn`）或只读降级子标签存活期间发生违反独占不变量的读写访问；仅 `jrt` 发射，C99 原生后端不发射 | [`R09 §2`](./09_views_and_origin.md)、[`R15 §4`](./15_diagnostics_registry.md) |
| `FFI_BOUNDARY_FAULT` | `extern("C")` 回调或 `@export_c` 导出函数内部发生未捕获故障试图跨 C 栈帧传播时立即终止进程（随 `C02 Part B` / `FFI-4` 防火墙生效） | 本节、[`R15 §4`](./15_diagnostics_registry.md) |

全部故障名及其级别以 [`R15 §4`](./15_diagnostics_registry.md) 为单一真值源；全部 18 个非退役故障名在 `library/builtin/marker.jni`（[`R17 §1`](./17_builtins_registry.md)）中以 1B 内建枚举 `pub enum FaultCode`（`IntegerOverflow`、`DivideByZero`、`IndexOutOfBounds`、`BadLength`、`ContractViolation`、`RefcountOverflow`、`OutOfMemory`、`StackOverflow`、`RuntimeBorrowViolation`、`BorrowCountOverflow`、`ArenaStaleAccess`、`HandlePoolDestroying`、`HandleDestroyWithLiveGuard`、`FaultDuringTeardown`、`DomainSealedAccess`、`GcCycleLeakDetected`、`ExclusiveViolation`、`FfiBoundaryFault`）与 `FaultCode.name(self) -> str` 暴露。

### 6.6 故障路径上的析构

1. 隔离拆除展开故障纤程时，析构按 [`R08 §3.2`](./08_ownership_and_borrowing.md) 的 LIFO 运行，与 `return` 路径一致；
2. 析构可能看到修改到一半的对象：析构只做释放，不应依赖对象的不变式；
3. **拆除过程中的故障**：原本属于可恢复级的故障升格为致命级 `FAULT_DURING_TEARDOWN`，终止进程，诊断中记录原故障名；自身已登记为致命级的故障（`OUT_OF_MEMORY`、`STACK_OVERFLOW`、`DOMAIN_SEALED_ACCESS`、`HANDLE_POOL_DESTROYING`）照报原名；轻微级故障（如 `HANDLE_DESTROY_WITH_LIVE_GUARD`）仍按轻微级只记录、继续执行；`REFCOUNT_OVERFLOW` 为可恢复级，在拆除中按本条升格；
4. **`Deferred` 延迟析构的故障**：主柄析构遇存活 guard 时，钩子在最后一个 guard 归还点运行，其故障按普通析构处理，处于拆除过程时按第 3 条升格；严格模式下 `HANDLE_DESTROY_WITH_LIVE_GUARD` 按可恢复级处置（§6.2）；
5. 覆写与白盒容器的元素析构按完整性公理（[`R08 §3.2`](./08_ownership_and_borrowing.md)）先腾空位置再析构旧值，钩子中的故障只展开临时值，宿主始终完整；
6. 析构钩子内发生故障（不在拆除过程中）：钩子帧照常展开，该对象尚未析构的字段随后按合成析构第 2 阶段析构（[`R08 §3.2`](./08_ownership_and_borrowing.md)），每个字段恰好析构一次。

---

## 7. 规范性正反例语料

### 7.1 正例：Tier-1 载荷、三层截断、向下还原与原样再抛

```jenny
pub error NetError {
    Refused,
    TimedOut(i64),
}

pub fn ping(host: str) -> i64 ! NetError {
    if host.len() == 0 {
        raise NetError.Refused
    }
    if host.len() > 64 {
        raise NetError.TimedOut(500)
    }
    return 12
}

pub fn health(host: str) -> i64! {
    val ms: i64 = ping(host) catch err {
        if err is NetError.TimedOut(t) {
            return -t
        }
        raise err
    }
    return ms
}

pub fn audit_ping(host: str) -> i64 ! NetError {
    val ms: i64 = ping(host) catch err {
        if err is NetError.TimedOut(t) {
            if t > 1000 { return -1 }
            raise err
        }
        raise err
    }
    return ms
}
```

### 7.2 正例：`parent` 链包装、消耗解包、拆链透传与字符串字段文案

```jenny
pub error StoreError {
    Disconnected = "存储连接断开",
}

pub error OrderError {
    Rejected { reason: i64, parent: AnyError } = "下单失败",
}

pub error ConfigError {
    Missing { key: String } = "缺少配置项",
    BadPort(i64) = "端口无效",
}

impl ConfigError {
    pub fn message(self) -> String {
        return match self {
            ConfigError.Missing { key } -> "缺少配置项：" + key
            ConfigError.BadPort(p) -> "端口无效：" + p.to_string()
        }
    }
}

pub fn persist(order_id: i64) -> i64! {
    if order_id <= 0 {
        raise StoreError.Disconnected
    }
    return order_id
}

pub fn place(order_id: i64) -> i64 ! OrderError {
    val r: i64 = persist(order_id) catch err {
        raise OrderError.Rejected { reason: 1, parent: own err }
    }
    return r
}

pub fn inspect_order(order_id: i64) -> String {
    val ok_id: i64 = place(order_id) catch err {
        if err is OrderError.Rejected { reason: code, own parent } {
            return code.to_string() + ":" + parent.format()
        }
        return ""
    }
    return ok_id.to_string()
}

pub fn unwrap_cause(order_id: i64) -> i64! {
    val ok_id: i64 = place(order_id) catch err {
        val cause: AnyError = err.into_parent()
        raise cause
    }
    return ok_id
}

pub fn load_config(key: String) -> i64 ! ConfigError {
    raise ConfigError.Missing { key: key }
}
```

### 7.3 反例：非平凡容器载荷（`E0217`）

```jenny expect=E0217
pub error Bad1 {
    Context { buf: Vec<u8> },
}
```

### 7.4 反例：视图入错误载荷（`E0203`）

```jenny expect=E0203
pub error Bad2 {
    Failed { snippet: str },
}
```

### 7.5 反例：独占堆指针入错误载荷（`E0217`）

```jenny expect=E0217
pub struct Packet {
    pub len: i64,
}

pub error Bad4 {
    Failed(heap Packet),
}
```

### 7.6 反例：域绑定弱柄入错误载荷（`E0217`）

```jenny expect=E0217
pub struct Session {
    pub id: i64,
}

pub error Bad5 {
    Stale(handle Session),
}
```

### 7.7 反例：越界能力未授予（包边界 `E0204` 示意）

当包的 `Tapestry.toml` 声明 `[package] allow_effects = ["FileSystem"]` 而函数体调用 `std.net` 能力时，包级效果校验报 `E0204_EFFECT_GRANT_VIOLATION`：

```text
// Tapestry.toml: [package] allow_effects = ["FileSystem"]
import std.net

pub fn leak() -> void {
    net.get("https://example.com")  // 拒（E0204）：推导含 Net，grant 未授予
}
```

### 7.8 反例：`uncheck` 围栏证明义务不满足（`E0711`）

```jenny expect=E0711
pub fn bad_uncheck(buf: []u8, i: i64) -> u8 {
    var out: u8 = 0
    uncheck(buf) {
        out = buf[i]
    }
    return out
}
```

### 7.9 反例：`uncheck` 围栏内修改序列结构（`E0202`）

```jenny expect=E0202
pub fn bad_mutate_in_uncheck(mut v: Vec<i64>) -> isize {
    var total: isize = 0
    uncheck(v) {
        v.push(1)
        total = v.len()
    }
    return total
}
```

### 7.10 反例：`parent` 字段实参缺少 `own`（`E0211`）

```jenny expect=E0211
pub error LowError {
    Lost,
}

pub error OrderError {
    Rejected { reason: i64, parent: AnyError },
}

pub fn fail_low() -> i64! {
    raise LowError.Lost
}

pub fn bad_wrap() -> i64 ! OrderError {
    val n: i64 = fail_low() catch err {
        raise OrderError.Rejected { reason: 1, parent: err }
    }
    return n
}
```

### 7.11 反例：`parent` 字段声明为非错误类型（`E0218`）

```jenny expect=E0218
pub error Bad3 {
    Failed { parent: str },
}
```
