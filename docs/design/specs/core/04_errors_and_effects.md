# MVP 规范 · core/04：错误与副作用（Errors & Effects）

> **成熟度**：现行（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **层级**：L0 安全公理层（修改必须伴随纸面推演复审 + 编译器正反例测试）
> **验证状态**：誊写自旧卷已过推演部分 + GAP 修复重写；待 M0 复审
> **旧卷出处**：`archive/v2.0/specs/05_errors_and_effects.md` §2/§3/§5/§6；`JENNY_FORMAL_SPEC_v2.0.md` §3.3/§5
> **GAP 修复**：S2-PATCH-5（删 `Mutate`、补能力四维细分）由 Effect 新模型整体消化；S2-GAP-2（`ErrorPayloadScratch` 环形覆写）由"仅 Tier-1"合法规避，S2-PATCH-2 转为 Tier-2 重设计前置约束（附录 B）
> **新裁定落地**：Effect 推导 + 边界授予模型、签名移除 `effects [...]` 子句、标签集 11→6、E0204/E0503 合并、朴素 BoundsProver（2026-10-21，见 MEMORY.md）
> **错误载荷限定平凡值**（2026-10-25，[错误载荷提案](../../../plan/archive/error_payload_plain_value_proposal.md)）：载荷只能是 `TrivialCopy ∧ Send` 的值，`heap T` 载荷与 F4 载荷槽清零随之删除，错误类型不再 `GcTrace`。
> **F 批次修订**（2026-10-22）：parent 链落地（§1.1/§2.2/§2.4，E0218 新立）、F4（载荷槽清零，2026-10-25 随 `heap T` 载荷删除）；方案见 [`../../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md)，提案见 [`../../../review/error_parent_chain_proposal.md`](../../review/error_parent_chain_proposal.md)
> **故障分级**（2026-10-26，用户裁定，[故障隔离提案](../../../plan/archive/fault_containment_proposal.md) §2）：错误值之外的故障分为致命 / 可恢复 / 轻微三级，处置随构建配置而定（§7）。
> **MVP 边界**：本卷只覆盖 Tier-1（≤8B 寄存器载荷）错误与原生轨道 effect 推导。错误 Tier-2/3、`ErrorTrace`（规则见 §2.5【vNext】）、`dyn`/dylib 动态缝、`Sync` 与并发诊断、里氏契约（E0506–E0509）均为 deferred，本卷不引用、不预留语法。

---

## 1. 三层渐进式错误截断（`T ! E` / `T ! (E | AnyError)` / `T!`）

单一封闭错误枚举在深层调用链上会引发"错误雪球"（底层新增一个错误，全链签名级联修改）；Jenny 在语言层提供三层错误粒度，每层只暴露该层真正关心的错误集合。

| 架构层级 | 签名语法 | 语义 | 典型场景 |
| :--- | :--- | :--- | :--- |
| 底层确定性模块（封闭精确） | `T ! E` 或 `T ! (E1 \| E2)` | 错误集合编译期封闭，调用方可 `match` 穷尽 | 数据结构、编解码器、算法原语 |
| 领域服务层（业务显式 + 基础设施截断） | `T ! (BizError \| AnyError)` | 调用方必须显式关心 `BizError`；实现内部任何底层错误经 `?` 自动截断吸收进 `AnyError` | 核心领域服务、跨模块边界 |
| 顶层应用 / 入口（全截断） | `T!`（`T ! AnyError` 简写） | 自动吸收调用链上任意错误 | CLI 入口 `main() -> void!`、业务编排、测试函数 |

**类型修饰符结合规则**（2026-10-24 命名统一提案 P3 修订）：可空 `?` 挂在紧邻的完整引用构造器上——`heap? User` ≡ `Option<heap User>`（引用本身可空），`heap User?` ≡ `heap Option<User>`（指向可空值）；可空的切片 / 定长数组写前缀形 `[]? T` / `[N]? T`（与 `heap? T` 同构，`[]? T` ≡ `([]T)?`，`[N]? T` ≡ `([N]T)?`；2026-11-12 P-27 拍板），圆括号分组写法 `([]T)?` 仍是同一个类型、不报警告；裸写的切片 `[]T?` / 数组 `[N]T?` 的 `?` 属于元素类型（等价 `[](T?)` / `[N](T?)`），元素由后缀 `?` 直接产出时报 `W0304_AMBIGUOUS_NULLABLE_ELEMENT`（含数组构造头与 `new stack` 的操作数，`@safe` 不可消，next/00 §1.7），元素可空写 `[](T?)`；数组构造头命名被构造的值，写成 `[N]? T { … }` 报针对性 `E0105`。错误通道 `!` 的结合优先级低于全部类型构造：`heap Buffer ! IoError` ≡ `(heap Buffer) ! IoError`；函数类型 `fn(A) -> B?` 的 `?` 属于返回类型。

### 1.1 `pub error` 一等公民与 64 位复合错误码

`error` 关键字声明具名错误域，与普通数据枚举 `enum` 正交解耦：

```jenny
// 普通业务枚举：0,1,2 连续序号，严禁出现在 T ! E 右侧或 raise 语句中
pub enum ConnState { Idle, Connecting, Established }

// 具名错误域：变体可带载荷（MVP 限 Tier-1，见 §2.2）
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

1. **静态防呆**：`T ! E` 错误侧、`raise` 语句仅接受 `error` 类型或 `AnyError`；误将普通 `enum` 当错误抛出即编译错误。
2. **源码全限定路径 + 运行期 64 位复合码**：每个变体的运行期判别码为
   $$\text{ErrorCode}_{64} = \big(\text{fnv1a}_{32}(\texttt{"pkg.mod.ErrorName"}) \ll 32\big) \;\mid|\; \text{fnv1a}_{32}(\texttt{"VariantName"})$$
   （a）跨模块同名变体高 32 位不同，错误并集在同一编码空间正交不重叠；（b）低 32 位用变体名哈希而非顺序下标，枚举中间插入新变体不破坏编码稳定性；（c）构建期执行全图 `TypeHash32` 唯一性扫描，静态拦截哈希碰撞；（d′）哈希输入串里凡用到包身份的部分，本地路径包取相对本次构建入口包根的正斜杠路径（入口根包 `path:.`，依赖如 `path:deps/acme`），标准库取 `std`，不把本机绝对路径放进散列（2026-11-11 `S2.1c T3b` 用户裁定 R3 选项 B，与 `typeid<T>()` 同口径，见 [`surface/02` §4.3](../surface/02_modules_and_blueprint.md)）；参考执行 `jrt` 不建模 `pkg.mod` 限定名（属 C ABI 层），只在两个包的同名错误类型同时出现时用 `名字~<归一后的包级模块键>` 区分，其余按声明名散列；（d）哈希输入串以 `.` 分隔（2026-10-25 随路径分隔符统一由 `"pkg::mod::ErrorName"` 改为 `"pkg.mod.ErrorName"`，所有具名错误的码值一次性变化，新旧串与码值对照表见 [`compiler/tests/surface/abi_strings.json`](../../../../compiler/tests/surface/abi_strings.json)）；（e）**语言内建具名错误（`BoundsError`、`CastError`、`StrError` 等，`next/10` 表 2，2026-10-31 `S1.4c-1`）**：高 32 位类型哈希键固定取 **`typeKey = "builtin.<ErrorName>"`**（如 `"builtin.BoundsError"`），低 32 位仍取变体名原串 `"<VariantName>"`。
3. **编译器自动合成的方法**：任何 `pub error` 无需手写样板，自动获得 `.error_code(self) -> i64`、`.variant_name(self) -> str`、`.message(self) -> String`、`.declared_message(self) -> String`、`.format(self) -> String`、`.to_any_error(own self) -> AnyError`（2026-10-31 `S1.4c-1` 明确 `to_any_error` 接收者为 `own self`：无节点 `TrivialCopy` 错误按值复制，含节点 `UniqueMove` 错误消费移交节点所有权以防双重析构；登记于 [`next/10`](../next/10_builtins_registry.md) 表 4）。**错误类型的 `impl` 中手写合成方法即 `E0218`**（S1-7，2026-10-29）——`format` / `declared_message` / `into_parent` / `variant_name` / `error_code` / `to_any_error` 一律禁写，仅 `message` 可按下列规则覆写；非合成名的自定义方法不受限。可读文案（2026-10-25，[错误类型补充提案](../../../plan/archive/error_type_refinements_proposal.md) E3）：
   - **`message()`** 返回**本层**错误的可读描述，不含 `parent` 链。来源优先级：用户在 `impl XxxError` 中写的 `pub fn message(self) -> String`（格式化函数，覆盖整个类型，须对全部变体给出结果）> 变体声明的文案 `Variant … = "…"` > 兜底文案（类型限定的变体名，如 `IoError.TimedOut`，载荷不自动渲染）；
   - **`declared_message()`** 返回该变体声明的文案（未声明时为兜底文案），供覆写的 `message` 对部分变体沿用声明文案；
   - 来自文案的消息以 `String` 字面量态返回，不分配；格式化函数可能分配，`AllocNative` 作推导诊断事实；
   - **`format()`** 固定为整条链的组合：从外到内逐层输出 `message()`，以 `": "` 连接（§2.4 第 4 条）；**不可覆写**，定制只经 `message`（原 `fmt_into` 覆写条款删除）；
   - `AnyError.message()` / `format()` 经 `__jn_error_registry` 描述符动态分派（描述符含 `message` 函数指针）。
4. **parent 链（2026-10-22 落地）**：变体可声明至多一个名为 `parent` 的字段（类型必须是 `AnyError` 或具名 `error`），获得节点布局与合成方法 `into_parent(own self) -> AnyError`（拆链唯一通道）；声明规则由 `E0218` 强制，物理布局、所有权与 `format()` 链式打印细则见 §2.4。

---

## 2. 16 字节同构错误 ABI 与 Tier-1 载荷

### 2.1 同构 16B 双寄存器 ABI：`E -> AnyError` 是零指令向上转型

所有具名 `pub error` 与顶层擦除容器 `AnyError` 共享同一 16 字节值结构 `{ code: u64, payload: i64 }`（目标：常驻 `RAX`+`RDX` 双寄存器，待实测回填）：

1. 具名错误 `err: IoError` 是编译期静态单态值，`err.format()` 直接静态内联，零查表；
2. `IoError -> AnyError` 向上转型物理布局完全一致，**无任何分配与转换指令**，两个寄存器原封不动返回；
3. `AnyError` 的 `code` 双角色：热路径作 RTTI 判别标签（`if e is IoError` 即单条移位比较 `(e.code >> 32) == TYPE_HASH`）；冷路径作只读描述符表索引，仅当真正调用 `format()` 时才查 `.rodata` 的 `__jn_error_registry` 多态解包。

### 2.2 MVP 仅 Tier-1：载荷总字节数 ≤ 8B（S2-GAP-2 合法规避）

旧设计的三阶 SPO（Tier-2 纤程局部暂存环 / Tier-3 托管装箱）已被推演证明存在槽位生命周期协议缺口（S2-GAP-2：环形覆写导致载荷串台与双重释放）。MVP 采取最保守切片：

- **变体载荷参数总字节数 ≤ 8B**：编译器按位域打包进 `payload: i64`（如 `(line << 32) | col`），解构与格式化直接移位掩码提取，零堆分配；
- **载荷 > 8B 直接编译错误**：报 `E0217_PAYLOAD_NOT_PLAIN`（"暂不支持：载荷 X 字节 > 8B，请收标量化或改为返回结构体"），附 fix_recipe 引导改写（多字段收标量 / 分离查询通道 / 调用方预供缓冲）。**严禁静默降级**到任何 Tier-2 机制——Tier-2 回归时必须以 S2-PATCH-2（槽位所有权绑定错误值、满槽溢出）为前置约束重新设计（附录 B）；
- **字符串字段进节点**（2026-10-25 E2）：变体字段类型为 `String` 或 `literal` 时，该变体采用节点布局（与 `parent` 相同）——载荷槽存 `heap ErrorNode`（8B），节点内依次放兄弟标量（≤ 8B）、字符串字段、可选 `parent`；寄存器载荷与无节点变体的热路径不变。
- **节点变体**（`parent` 2026-10-22 落地；字符串字段 2026-10-25 E2）：变体声明 `parent` 字段或字符串字段时，`payload` = `heap ErrorNode`（8B，仍合规 Tier-1，`E -> AnyError` 零指令转型不变）；节点布局 `{ scalars: 8B, strings…, parent?: AnyError }`，节点内兄弟标量仍 ≤8B（超限仍 `E0217`）；`parent` 与字符串字段不计入兄弟标量的 8B 限额；无节点变体布局不变——热路径零分配由结构保证。

### 2.3 载荷所有权与安全铁律

- **载荷限定平凡值（2026-10-25，`E0217`）**：变体载荷字段（`parent` 与 `String` / `literal` 字符串字段除外，二者进节点，§2.2 / §2.4）必须满足 $\text{TrivialCopy} \land \text{Send}$——标量、`bool`、`char` 及只由它们组成的 struct / 元组 / 定长数组 / enum。`handle T`、`gc(weak) T`、`raw T` 虽是 8B `TrivialCopy`，但域绑定或指向外来内存（`¬Send`，next/02 §5.1 判定表第 3、4 行），同样被拒。需要把对象交回调用方时，可能失败的函数在成功之前不接管所有权（参数用借用），或在返回值中交回（如 `-> heap? Msg ! SendError`）。
- **禁视图入载荷（`E0203_VIEW_STRUCT_ESCAPE` 错误变体）**：视图不是平凡值，由上一条已排除；视图载荷优先报本码。错误跨越任意多层栈帧冒泡后不得存在悬垂指针（L0 公理，不因 Tier 扩展而放松）。
- **按值装入、按值解包**：`raise` 把载荷随 16B 错误值按位装入；`if err is IoError.SyntaxError(line, col)` 解包出的载荷按值拷贝绑定。错误值没有寄存器载荷的析构义务，`__jn_error_registry[code].drop_payload_fn` 只负责释放节点：对字符串字段计数减一，沿 `parent` 链递归（§2.4）。字符串字段的解包（`if err is IoError.NotFound { path }`）按 `SharedValue` 载荷绑定规则 retain 得到独立值，不消耗错误值（next/00 §5.3）。原“`own` 移动装入、自动析构”“载荷绑定双态”“载荷槽清零（F4）”三条随 `heap T` 载荷一并删除（2026-10-25）。
- **错误值的特征归属**（2026-10-25；2026-10-31 `S1.4c-1` 对齐 [`next/10`](../next/10_builtins_registry.md) 表 1）：不含节点变体（`parent` 或字符串字段）的具名错误（含内建 `BoundsError`、`CastError`、`StrError`）是 `TrivialCopy`（16B 按位值）；含节点变体的具名错误与 **`AnyError`（可能承载节点，登记为 `UniqueMove ∧ NeedsDrop`）** 是 `UniqueMove`——无 `own` 的隐式赋值/传参报 **`E0211_IMPLICIT_MOVE_FORBIDDEN`**，移动后再次使用报 **`E0201_USE_AFTER_OWN`**，`raise err` 再抛、`own parent` 解包、`to_any_error(own self)`、`into_parent(own self)` 均按移交处理（§2.4）。

### 2.4 具名错误 parent 链（2026-10-22 落地）

错误包装的标准形态：`raise OrderError.Rejected { reason: code, parent: own err }`。链是**独占树**——当前错误值为唯一根，parent 先于新错误存在故循环构造不出——与 core/02 独占模型同构，**不需要托管**。

1. **声明规则（`E0218_ERROR_PARENT_CHAIN_VIOLATION`，新立）**：变体至多一个名为 `parent` 的字段；`parent` 类型必须是 `AnyError` 或具名 `error`（字段名写死 `parent`，别的名字不成链、不享受节点布局）；兄弟标量超 8B 仍归 `E0217`；`parent` 缺 `own` 归 `E0211`；`parent: str` 归类型错误 + `E0203`。
2. **所有权三条**：(a) `raise` 的 `parent:` 实参必须 `own`，移交后源绑定置 $\texttt{Moved}$；(b) `own parent` 解包（`if err is Rejected { reason, own parent }`；具名字段变体只能用字段模式解构，2026-10-25 D4）**消耗整枚外层错误**——外层兄弟标量随其析构，禁止「掏空 parent 留下活外层」（与 core/02 §3.3 结构性活位置禁令同一条）；(c) `drop_payload_fn` 对 parent 变体沿链递归析构（实现为迭代：沿 parent 指针逐层释放，防深链爆栈）。
3. **`into_parent(own self) -> AnyError`**（编译器合成方法族新增）：**拆链的唯一合法通道**——消费外层错误，把节点内 16B parent 原样移进返回寄存器并释放节点壳（零额外指令），供中间层「拆掉自己这层壳、透传原因」（链可缩短，不单调增长）。只读看一层用 `is` 借用匹配；只读按值返回 parent 会复制载荷指针成双所有者，**不提供**。由编译器合成是因为节点布局为编译器私有知识，用户代码无合法途径进入节点。
4. **`format()`**（2026-10-25 E3 改写）：沿链从外到内逐层输出该层的 `message()`，以 `": "` 连接（如 `下单失败: 连接超时`）；不可覆写。`format_with_trace` 另追加轨迹，与 parent 链正交（§2.5）。
5. **effect**：节点分配只发生在构造节点变体的 `raise`（带 `parent:` 或字符串字段）一次，`AllocNative` 按推导事实出现在该 `raise` 的推导集，不进签名（§5.1 兼容）。
6. ~~**GC 衔接（I2）**~~ **删除（2026-10-25）**：载荷限定平凡值后，错误类型（含 `parent` 链）不含托管引用，不满足 `GcTrace`。

### 2.5 `ErrorTrace`：执行上下文内的因果轨迹【vNext】

> 2026-10-25 定稿（[子任务错误与 `ErrorTrace` 提案](../../../plan/archive/subtask_error_and_trace_proposal.md)，台账 ET-1）。MVP 编译器不实现；约束：错误值保持 16B 双寄存器布局（特征归属见 §2.3：无节点的具名错误为 `TrivialCopy`，节点错误与 `AnyError` 为 `UniqueMove`），轨迹不进错误值，内建机制对用户不透明。

1. **存储**：每个执行上下文（纤程控制块；纤程外的代码用 OS 线程局部）持有 **K 层 × N 帧**的定长轨迹存储，目标值 K = 2、N = 16（待实测）；帧 8B `{ site: u32, kind_and_state: u32 }`——`site` 为编译期分配的源码位置序号，`kind` ∈ `RAISE` / `PROPAGATE` / `AWAIT_PROP` / `RERAISE` / `WRAP` / `SPAWN_JOIN` / `COMPLETION` / `RERAISE_STORED`，`state` 为挂起点编号（饱和到 1023）；不含地址，确定可复现。存储位置（内嵌或从载体的定长池取用）属实现；对用户无对象、无分配、无失败——池耗尽时该次轨迹标记为不可用，错误照常传播。
2. **生命周期**：

   | 事件 | 动作 |
   | :--- | :--- |
   | `raise` 新错误（不带 `parent`） | 当前层开始新轨迹，第 0 帧 `RAISE` 钉住（根因帧，S2-PATCH-11） |
   | `?` / 函数以错误返回 | 追加 `PROPAGATE` |
   | `.await?` 恢复分支 | 追加 `AWAIT_PROP`（带挂起点编号） |
   | `catch err { … raise err }` 原样再抛 | 追加 `RERAISE`，轨迹延续 |
   | `raise E.Y { parent: own err }` 包装 | 追加 `WRAP`，轨迹延续，根因帧不变 |
   | `raise` 的错误不是本层正在处理的错误（存储后再抛） | 开始新轨迹，第 0 帧 `RERAISE_STORED` |
   | `catch` 块正常结束 | 清空本层轨迹 |
   | 帧数超过 N | 第 0 帧保留，其余环形覆盖最旧帧，记丢弃计数 |

3. **嵌套**：进入 `catch` 块时正在处理的错误的轨迹冻结在当前层，块内新发生的错误使用下一层，块正常结束时弹出；嵌套深于 K 层时更深层错误的轨迹不可用，外层不受影响；
4. **存储后再抛**：轨迹属于执行上下文、不随错误值移动。“是否本层正在处理的错误”按**到达定义**做过程内的局部来源分析（2026-10-26 裁定 D-8 改写，取代原“沿 `own` 移交链的名字”判定，台账 IR-M8）：
   1. **来源种子**是当前 `catch` 的动态实例：进入 `catch` 块时，绑定 `err` 获得该来源；
   2. `TrivialCopy` 复制（`val e2 = err`）后原绑定与新绑定都带该来源；`own` 移交把来源从旧绑定移给新绑定；`raise E.Y { parent: own err }` 仍按 `WRAP` 处理；
   3. 覆写先杀死旧的到达定义，再采用右值的来源（右值仍来自本 `catch` 时可重新获得来源）；
   4. 控制流合流取保守的 must 规则：所有到达定义都来自同一个当前 `catch` 实例才算原样再抛；任一路径不是，或混入其他 `catch` 的来源，即为存储后再抛。不合并运行期轨迹；
   5. 分析只在局部绑定之间进行：普通函数的实参与返回值、字段、容器元素、手工 `Result` 存储都切断来源；语言内建的错误返回、`?`、`.await?` 按上表；
   6. `catch` 正常结束清空本层轨迹后，即使局部副本仍存活，再抛也是存储后再抛；嵌套 `catch` 不得绕过层栈续接外层轨迹；
   7. 本分析只用于再抛分类，不改变第 6 条 `format_with_trace()` 的读取范围；

   原样再抛追加 `RERAISE`；存储后再抛开始新轨迹（第 0 帧 `RERAISE_STORED`），并在诊断输出中标明；
5. **跨纤程 / 跨线程**：见 next/02 §1.5（`SPAWN_JOIN` 复制子任务轨迹；`complete_err` 不携带轨迹，等待端以 `COMPLETION` 为根帧）；
6. **读取**：编译器合成 `err.format_with_trace() -> String`，只在绑定 `err` 的 `catch` 块内读取该层轨迹，在别处调用等同 `format()`；进程以未处理错误结束、诊断事件与审计输出自动附带轨迹；不提供程序化遍历 API；
7. **常开**：轨迹只在错误路径上写入，正常路径零成本，不分调试 / 发布两套语义。

---

## 3. 类型安全的向下还原（`if err is SpecificError`）

`AnyError.code` 完整保留 64 位复合码，`catch` 捕获后可用 `is` 模式匹配 O(1) 还原底层具名错误并自动解包载荷：

```jenny fragment
pub error AuthError {
    InvalidCredentials,
    TokenExpired,
}

// 领域服务层：显式业务错误 + AnyError 截断底层基础设施故障
pub fn authenticate(store: UserStore, token: String) -> Session ! (AuthError | AnyError) {
    val user: User = store.lookup(token)?        // store 的底层 IoError 自动截断进 AnyError
    if !user.verify(token) {
        raise AuthError.InvalidCredentials
    }
    return user.new_session()
}

// 顶层：全截断签名，catch 中按粒度分层处理
pub fn login_handler(store: UserStore, token: String) -> i64! {
    val session: Session = authenticate(store, token) catch err {   // authenticate 只读借用 token（2026-10-25 修正：原写 own token 与其形参不符）
        // 1. 精确匹配显式业务错误
        if err is AuthError.InvalidCredentials || err is AuthError.TokenExpired {
            return 401
        }
        // 2. 穿透 AnyError 向下还原底层错误并解包载荷
        if err is IoError.TimedOut(wait_ms) {
            log_warn(fmt.format("存储超时(ms): ", wait_ms))
            return 503
        }
        // 3. 其余未知错误继续向上抛出
        raise err
    }
    return 200
}
```

---

## 4. 抛出、传播与恢复语法（`raise` / `?` / `??` / `catch`）

| 语法 | 语义 |
| :--- | :--- |
| `raise <err>` | 显式抛出；自动装入 `error` 变体或擦除为 `AnyError`（寄存器载荷按位装入；节点错误按 `own` 移交，§2.3） |
| `expr?` | 传播：对 `T ! E` 在出错时以当前函数错误类型返回（`E -> AnyError` 零指令截断）；对 `T?` 在 `null` 时以当前函数返回类型的 `null` 提前返回 |
| `opt ?? fallback` | `T?` 默认值回退；右操作数可为 `return` / `break` / `continue` 提前中断 |
| `res catch [err] { ... }` | `T ! E` / `T!` 就地拦截恢复；简写 `val port = parse(s) catch 8080` |

`?`、直接 `raise`（含再抛）与 `catch` 在词法块出口同样触发 core/02 §3.2 的 LIFO 级联析构（P-20 §8.2：原文只写 `?` 与 `catch`，`raise` 同属受控出口，§5.4 第 1 行按此计入析构效果）；`catch` 分支内对 `err` 的使用遵循 §2.3 的绑定与析构规则。

**错误通道相容（2026-11-12 `S2.1c` T6，决策 `R5a`）：** `raise` 与**作用于 `T ! E` 的** `expr?` 只能出现在声明了错误通道（`! E`、`! (E1 | E2)`、`!` / `! AnyError`）的函数或闭包里，源错误类型须与当前错误规格相容，违反报 `E0345_TYPE_MISMATCH`：

| 当前错误规格 | 接受的源错误类型 |
| :--- | :--- |
| 无错误通道 | 无（`raise`、作用于 `T ! E` 的 `expr?` 一律拒绝；闭包按它自己的签名判，外层函数的通道不替它兜底） |
| `! E`（单一错误） | 仅 `E` 本身 |
| `! (E1 \| E2 \| …)`（联合错误） | 源是单一错误时须为成员；源是联合错误时其每个成员都须属于目标联合 |
| `! AnyError`、`!` | 任意错误类型（`E -> AnyError` 擦除，零指令截断） |

源是 `AnyError`（`T!` 的调用结果、擦除后的错误值）时，目标必须也是 `AnyError` 或含 `AnyError` 的联合：擦除不可逆，不能收窄回具体错误类型。`catch err { … raise err }` 中的 `err` 带被捕获调用的错误类型（`T ! E` 为 `E`，`T!` 为 `AnyError`），原样再抛按同一表判定。测试块 `test "…" { … }` 的块体按 `-> void!` 函数体处理（[surface/02 §2](../surface/02_modules_and_blueprint.md)），故块内 `?` 合法。作用于 `T?` 的 `expr?` 是可空传播（出错即以 `null` 提前返回），**不受上面错误通道表的约束**（它的约束见下面「可空传播要求可空返回类型」）。

**`?.` 左侧是 `T ! E` 时同表判定（台账 D96）：** `x?.f`、`x?.m(...)`（`x: T ! E`）是“先 `expr?` 传播、再访问成员”（[next/00 §3.4](../next/00_syntax_and_control_flow.md)），传播这一步按上表判，违反报 `E0345`；左侧是 `T?` 时 `?.` 是可空链，不受本表约束；左侧是 `T? ! E` 时先按本表传播、得到 `T?` 之后接可空链。

**转发入口同表判定（2026-11-12 `S2.1c` T6 返工，台账 D91）：** 错误值进入当前通道的入口不止 `raise` 与 `expr?`——`T ! E` 的值还可以原样转发：`return g()`、块尾值与控制流壳各臂里的 `g()`（`return if c { g() } else { 2 }`）、箭头闭包体 `fn() -> T ! E => g()`、带通道注解的绑定 `val r: T ! E = g()`。这些位置按「`T ! E` 进 `T ! E'`」判：值部分照常兼容，**错误部分按上表**（源 `E` 须被目标 `E'` 接受，`! AnyError` 目标接受任意错误，`T!` 源不能收窄进具体通道），违反报 `E0345`。这样 `catch err` 的绑定名类型（被捕获调用声明的错误类型）才与运行期一致。

**可空传播要求可空返回类型（2026-11-12 `S2.1c` T6 返工，台账 D90）：** 作用于 `T?` 的 `expr?` 在 `null` 时以当前函数返回类型的 `null` 提前返回，所以当前函数或闭包**声明的返回类型须是可空类型**（`U?`，别名展开后；`T? ! E` 的值部分 `T?` 也算）。返回类型不可空（`T`、`T ! E`）、没写返回类型（`void`）、测试块（`-> void!`）里的 `p?` 报 `E0345`；没写返回类型的闭包返回类型由推断得出，不判。错误通道承载不了 `null`，所以 `-> i64 ! E` 里的 `p?` 同样拒绝。

---

## 5. Effect 体系：全量推导 + 模块边界授予（新裁定落地）

### 5.1 为什么是推导制而非声明制

旧设计的逐函数 `effects [...]` 声明制已被否定：修改实现即破坏契约签名（强传染 churn），而"上限语义"又会诱导保守的过度声明、使检查失去意义。新模型：

- **effect 全量编译期推导**（ground truth 不可撒谎）：函数体实际触及的能力由编译器沿调用图推导，**函数签名不再书写 `effects [...]` 子句**；推导遇递归调用环时取强连通分量上的**最小不动点**（标签单调递增、集合有限，必终止）；闭包体照常推导，单态化实例各自独立推导（同一泛型函数配不同闭包实参 = 不同推导集），高阶透传由此自然成立；
- **推导结果的跨模块载体 = 编译产物，不是 `.jni`**（2026-10-21 裁定）：推导出的 effect 集合作为编译器派生元数据附着在**模块编译产物**中（与目标文件/包清单一同产出）；`.jni` 保持纯创作平面，零机器生成物污染；跨模块推导只读依赖模块的产物元数据，不读函数体，`.jni` 防火墙不破；**模块发布时执行安全性校验**——推导集 vs grant 复核 + 产物元数据与源码重新推导的一致性校验，防止产物被篡改或滞后；
- **唯一检查点是包与依赖能力授予边界（全包 `allow_effects` + 跨包双重门禁，2026-10-31 `S1.4b-4` 回填）**：
  1. **全包自身能力上限（`[package] allow_effects`）**：所有包（含应用根包与被依赖库包）均在其 `Tapestry.toml` 的 `[package]` 表中声明 `allow_effects = [...]`（缺省为空集 `[]`），作为本包内所有函数（含传递调用依赖后）的**自身能力上限**。对任意库包单独执行 `jenny check` 时，直接按该库包自身的 `Tapestry.toml` 完成独立闭合检查；`next/01 §1.4` 的 `E0506_IMPL_EFFECT_EXCEEDS_TRAIT` 亦直接读取 Trait 定义包的 `[package] allow_effects` 上限。
  2. **跨包调用双重门禁（Self Ceiling + Dependency Grant）**：当包 `P` 调用直接依赖包 `D`（含 `std`）的公开函数或方法 `callee` 时，设 `callee` 的推导能力标签集为 $E_{\text{cap}}(\text{callee}) = \text{Effects}(\text{callee}) \cap \{\text{IO}, \text{FileSystem}, \text{Net}, \text{Env}, \text{Process}\}$：
     - **门禁 1（依赖边配额核对）**：必须满足 $E_{\text{cap}}(\text{callee}) \subseteq P.\text{dependencies}[D].\text{allow\_effects}$，否则在调用方报 **`E0204_EFFECT_GRANT_VIOLATION`**；
     - **门禁 2（传递并入调用方上限核对）**：$E_{\text{cap}}(\text{callee})$ **无条件传递并入** `P` 中调用者函数的推导集，并沿调用图向上传播，最终必须满足 $\text{Effects}(f_P) \subseteq P.\text{package}.\text{allow\_effects}$（违者报 **`E0204_EFFECT_GRANT_VIOLATION`**）。
     - **传递依赖（`A → B → C`）封装与不泄露**：包 `A` 的 `[dependencies]` 仅需声明直接依赖 `B` 的 `allow_effects`，无需列出 `B` 的内部间接依赖 `C`；但 `C` 触及的能力标签已并入 `B` 的导出函数推导集，故 `A` 对 `B` 的依赖授权及 `A` 的 `[package] allow_effects` 仍须包含该能力标签。
     - **高阶回调跨包调用的责任归属**：当包 `A` 向无能力纯库 `B` 的高阶函数 `B.map(xs, fn(x) => io.println(x))` 传入闭包时，`IO` 源自 `A` 词法作用域内的闭包构造体，直接计入 `A` 外围函数的推导集；纯库 `B` 自身的推导集仍为 `{}`，无需在 `B` 的 `Tapestry.toml` 中声明 `IO`。
     - **`dyn Trait` 虚表调用的效果传导（`01/🟠-1` 落卷，2026-11-01 `S1.5`）**：对 `x: dyn Trait` / `heap dyn Trait` / `gc dyn Trait` 的虚表方法调用 `x.m(...)`，因编译期底层具体类型已被擦除，推导器将 Trait 方法的效果上限集 $\varepsilon_{\max}(\text{Trait}::m)$（即 Trait 定义包的 `[package] allow_effects` 授予集，见 [next/01 §1.4.3](../next/01_traits_and_generics.md)）直接并入外围调用函数的推导集，并受调用方包的 `allow_effects` 边界校验（`E0204`）。
     - **泛型 `<T: Trait>` 受约束调用的参数化效果摘要（`01/🟠-2` 落卷，2026-11-01 `S1.5`）**：泛型函数 `fn f<T: Trait>(x: T)` 内调用 `x.m(...)` 时，不按粗粒度上限 $\varepsilon_{\max}(\text{Trait}::m)$ 保守封顶，而是在 `f` 的效果摘要 `EffectSummary` 中记录参数化依赖项 `boundCalls: [(T, Trait, m)]`；当调用点以具体类型实参 `c: Concrete`（实例化 `T = Concrete`）调用 `f(c)` 时，推导器精确代入 `impl Trait for Concrete` 中具体实现方法 `Concrete::m` 的真实推导效果集 $\varepsilon_{\text{infer}}(\text{Concrete}::m)$（若实参仍为外层泛型形参 `U`，则继续沿泛型调用链向调用方传递参数化依赖），与高阶闭包单态化同构。
     - **泛型 `<T: A | B>` 类型集约束调用的参数化效果摘要（2026-11-01 `P-17 v9` §2.4 规则 5 落地）**：与 `boundCalls` 同构，当泛型函数 `fn f<T_j: S_j>(x: T_j)` 体内对类型为 `T_j` 的接收者调用闭集操作 `op`（实例方法 `m`、关联函数 `T_j.g` 或重载运算符 `@operator`）时，推导器在 `f` 的 `EffectSummary`（随模块编译产物 `.jnsum` 跨模块持久化，不进 `.jni` 签名）中记录参数化依赖项 **`setCalls: [(T_j, op)]`**；当调用方以具体候选类型 $\tau_k \in S_j$ 调用 `f<\tau_k>(...)` 时，精确代入该具体候选实现 $\tau_k :: \text{op}$ 的真实推导效果集 $\varepsilon_{\text{infer}}(\tau_k :: \text{op})$ 并执行 `E0204_EFFECT_GRANT_VIOLATION` 边界检查；当外层泛型函数 `g<U: S_sub>`（$S_{\text{sub}} \subseteq S_j$）转发调用 `f<U>` 时，将 `(T_j, op)` 重绑定为外层形参依赖 `(U, op)` 并入 `g.EffectSummary.setCalls` 跨模块继续传播。
  - 推导集 − grant ≠ ∅（越界使用未授予能力）→ 报 **`E0204_EFFECT_GRANT_VIOLATION`**（合并旧 E0204/E0503），诊断列出越界标签、首次引入的函数与调用链；
  - grant − 推导集 ≠ ∅（过度授予）→ 审计警告，供 `spindle audit` 收敛最小授权；
- **推导诊断事实**：`AllocNative` 等纯实现事实仍被推导并进入诊断输出（`--ai-json`），但不构成 grant 义务、不进任何签名。
- **析构点的效果**：持有带析构钩子的值的函数，其推导集并入 `DropEff`（§5.4），随类型摘要与 `dropCalls` 进入 `.jnsum`。
- **vNext 补充事实**（2026-10-25）：`AllocHandle`（句柄分配，`WorkStealing` 投递入口据此拦截，与 `AllocGC` 同理，next/02 §2.1、next/05 §8）；“运行期借用类型集”（本模块对哪些类型执行 `rcheck` 运行期借用，跨模块汇总后决定哪些类型的析构、移交、`mut` 改写需要运行期检查，next/05 §7）；`AccessDomainLocal`（访问 `@tls static`，`WorkStealing` 投递入口据此拦截，next/02 §7.2）；残留的 `Lock`（同步区间未在函数内闭合，next/02 §8.2）。以上同属推导诊断事实，不进签名。
- **擦除点并入**【vNext】（2026-10-28 落地，M-K5-06；core/00 A14）：具体函数或闭包转换为 `fn` / `heap fn` / `gc fn` 值、具体类型擦除为 `dyn` / `heap dyn` / `gc dyn` 时，被擦除体（`dyn` 为该具体类型对该 trait 的全部方法实现）推导出的域局部事实（`AllocGC`、`AllocHandle`、`AccessDomainLocal`）并入**外围函数**的推导集。擦除后的间接调用不再单态化，不并入则这些事实会在投递入口前丢失；`heap fn` / `heap dyn` 在投递入口构造点的 `Send` 证明另查这三项（next/02 §5.1）。
- **视图流摘要 `FlowImpl`**（2026-10-28 落地，M-K1-06；2026-10-31 S1.4b-2 跨模块打通；[core/03 §3.6](./03_views_and_origin.md)、[surface/02 §4.4](../surface/02_modules_and_blueprint.md)）：与 effect 推导集同为推导事实，随模块编译产物（`.jnsum`）产出，不进 `.jni`、不进签名；产物同时记录“本函数已通过 K1-I0”；模块发布时与推导集同样校验“产物与源码重推一致”。多模块构建时，编译器按模块依赖图拓扑序自底向上分析被导入模块的 `.jn` 实现并将推导出的 `FlowImpl` 注入下游模块的视图检查器（含经 `pub import` 门面重导出的函数与类型方法）；仅对无 `.jn` 实现的纯蓝图外部声明回退 `FlowContract`（诊断注明“此处使用签名契约”）。缓存键须含全部语义依赖：函数自身的 CoreIR、用到的每个内层摘要、相关类型的 `IsView` 与形参落点、trait 签名；内层摘要的指纹按强连通分量自底向上计算，任一内层摘要变化（扩大或缩小）都会改变上层的键。上游构建对比新旧 `FlowImpl`，边集扩大时报 `W0202_FLOW_IMPL_WIDENED`，提示可能影响下游——这只是提示，失效由缓存依赖键保证。
- **~~派生约束事实~~（2026-11-22 `P-33` 废除，原台账 `D125`）**：原“引用构造器内层泛型形参派生隐式约束事实进 `.jnsum` 与 `--ai-json`”方案已废除，改由显式内建自动标记 **`NonView` / `Boxable`** 进入签名并在定义处与调用点按 `E0515` 校验（规则见 [next/00 §1.7.1](../next/00_syntax_and_control_flow.md) 与 [next/01 §1.1](../next/01_traits_and_generics.md)）。

### 5.2 标签集（11→6）

| 标签 | 类别 | 触发条件 | 检查方式 |
| :--- | :--- | :--- | :--- |
| `Net` | 能力 | 网络收发 | grant 边界 |
| `FileSystem` | 能力 | 文件读写 | grant 边界 |
| `Env` | 能力 | 环境变量、进程环境 | grant 边界 |
| `Process` | 能力 | 子进程创建/管理 | grant 边界 |
| `IO` | 能力 | 标准输入输出、系统时钟等其余非确定性外部交互 | grant 边界 |
| `Unsafe` | 可消解 | 解引用裸 C 指针、调外部裸 C 函数（下标免检由 `uncheck` 围栏承载，见 §5.3） | `mask [Unsafe]` 圈定 + 资源零逃逸义务（§5.3） |

**已删除/降级**：`Mutate`（由 `mut`/所有权系统承载，S2-PATCH-5 方案 a）、`Async`（由函数种类承载，随并发 deferred）、`Parallel`（由类型域承载，随并发 deferred）、`AllocNative`/`AllocGC`（降级为推导诊断事实）。`Sync` 随并发整体 deferred，回归时走三层诊断架构（附录 B）。

**未消解 `Unsafe` 的边界处理**：推导集中残留的 `Unsafe` 与能力类标签同构——模块 grant 须显式包含 `Unsafe`，否则报 `E0204`；`mask [Unsafe]` / `uncheck` 围栏是把 `Unsafe` 从推导集中消除的仅有途径。

**阶段 1 标准库（`std`）固定 5+1 能力标签映射表（2026-10-31 `S1.4b-4` 回填，`G-20`；2026-12-02 `P-36` `Q7 = a` 补充）**：
- 宿主能力子模块：`std.io` → `{IO}`、`std.fs` → `{FileSystem}`、`std.net` → `{Net}`、`std.env` → `{Env}`、`std.process` → `{Process}`；
- 纯计算子模块与预导入核心表面：`std.math`、`std.mem` 及 `Vec<T>` / `String` / `str` / `[]T` 的能力标签集恒为 `{}`；
- 非固定映射的 `std.*` 模块（纯计算模块与混合模块，如 `std.collections`、`std.time` 等）按真实函数体与调用图精确推导能力标签与域局部事实，绝不对整模块一刀切打标：混合模块内的纯值类型与纯函数（如 `std.time.Duration`）恒为 $\varepsilon = \emptyset$，仅实际调用宿主系统原语的入口（如系统时钟读取）携带对应能力标签并受包自身与 `[dependencies].std` 双重门禁约束。

**原生 C 外部接口（`import c`）的 `[ffi]` 强制显式登记与双轨校验（`E0505_UNDECLARED_FFI_IMPORT`，2026-10-31 `S1.4b-4` 回填）**：
1. **强制显式登记（零静默空权限漏洞）**：
   - 在有 `Tapestry.toml` 的包中，源码每条 `import c "<header>" as <alias>` 必须同时满足：① `<alias>` 在所属包 `Tapestry.toml` 的 `[ffi]` 表中已登记；② 字符串 `"<header>"` 精确包含于 `[ffi].<alias>.headers` 列表（纯计算 C 库亦须显式登记 `effects = []`，如 `libm = { headers = ["math.h"], effects = [] }`）。**凡 `<alias>` 未在 `[ffi]` 登记或 `"<header>"` 不在 `[ffi].<alias>.headers` 中的，直接报编译错误 `E0505_UNDECLARED_FFI_IMPORT`**；
   - 在**无 `Tapestry.toml` 的单文件/脚本模式**下，源码一旦出现 `import c "<header>" as <alias>`，因缺少 `[ffi]` 权限声明表，**一律报 `E0505_UNDECLARED_FFI_IMPORT`**；
   - 若 `Tapestry.toml` 的 `[ffi]` 表存在未知字段、非法能力名、重复别名、或未被本包任何源码 `import c` 使用的悬空 `<alias>` 条目，报 **`E0514_INVALID_PACKAGE_MANIFEST`**。
2. **`Unsafe` 与 `[ffi].<alias>.effects` 双轨独立校验**：
   - 调用 `<alias>.fn(...)` 同时向当前函数引入 `Unsafe` 与 `[ffi].<alias>.effects` 中声明的全部能力标签；
   - `mask [Unsafe] { ... }` **仅消解 `Unsafe` 内存安全义务，绝不消解 `[ffi].<alias>.effects` 中的宿主能力标签**（如 `curl = { headers = ["curl/curl.h"], effects = ["Net"] }` 在 `mask [Unsafe]` 内调用后，`Net` 仍保留在函数推导集中并向上传播，受包与依赖的 `allow_effects` 约束）。

**纯函数**：推导集为空的函数即观测纯函数，编译器可据此做常量折叠/缓存等优化；纯度无需用户声明。

### 5.3 `uncheck` 免检围栏、`mask [Unsafe]` 与朴素 BoundsProver（L0 证明义务）

**`uncheck(seq1, ..., seqN)` 免检围栏**是边界免检的专用形态——语句块级，显式列出免检对象集合：

```jenny
pub fn sum_prefix(buf: []i64, n: i64) -> i64 {
    var acc: i64 = 0
    guard n <= buf.len() else { return acc } // guard 公理：n <= buf.len()
    uncheck(buf) {
        var i: i64 = 0
        while i < n {                        // guard 路径公理：循环条件 i < n
            acc = acc + buf[i]               // 免检脱糖：0 <= i < n <= buf.len() ✅
            i = i + 1
        }
    }
    return acc
}
```

**围栏规则**：

1. **列出集合 = 证明义务全集**：围栏内对列出序列的每次下标访问，编译器（朴素 BoundsProver）必须证明在界内；证明通过则脱糖为白盒免检原语 `get_unchecked`，且**不向函数推导集引入 `Unsafe`**（证明即消解）；
2. **证明失败即编译错误 `E0711_UNPROVEN_BOUNDS_CONTAINMENT`**：输出具体越界反例与 fix_recipe（补 `guard` / 改用围栏外受检下标 `seq[i]`），**不回退运行期检查**——免检是显式契约，编译器不替用户含糊；
3. **围栏内列出序列及其 `Origin` 源结构冻结**：禁 `push`/`remove`/`clear`/`own`/`mut`（违例报 `E0202` 围栏变体）——`len` 不变式是全部证明的前提；列出项为视图时，其 `Origin` 源（03 卷 §2）同等冻结，与 §3.2 的视图冻结取并集；
4. **未列出的序列照常被检**，与围栏外 `seq[i]` 语义一致。

**证明器能力边界与事实失效完备规则（朴素版，不上 SMT；2026-10-31 `S1.4b` 回填）**：

1. **公理来源**：仅两类公理——(a) **guard 路径公理**：支配当前程序点的 `guard c else` / `if c` / 循环条件中的比较谓词（`<`, `<=`, `>`, `>=`, `==` 及 `&&` 合取）作为已知事实注入；`for i in a..b` 循环体入口自动注入 $a \le i$ 与 $i \le b - 1$；(b) **线性区间代数**：整型变量在 **`isize` 域**（按目标平台展开，见 core/01 §1 下标规则）内的常量区间沿赋值与 `+`/`-` 传播，校验下界（$0 \le \text{idx}$）与上界（$\text{idx} \le \text{len}(s) - 1$）；遇可能溢出的中间运算按证明失败保守处理。
2. **序列冻结（围栏规则 3 细化）**：在 `uncheck(s_1, ..., s_k)` 词法块内，所有被列出的序列 `s_j`（及其视图 `Origin` 源）进入只读冻结状态——禁止在块内对 `s_j` 调用改变长度或底层缓冲的 `mut self` / `own self` 方法（`push` / `pop` / `clear` / `remove` / `insert` / `truncate` 等）、禁止将 `s_j` 作为 `mut` 或 `own` 实参传出、禁止对 `s_j` 变量本身重赋值或 `drop`（违者直接报 `E0202_VIEW_INVALIDATION`）；定长元素原地写 `s_j[i] = v` 不改变序列长度，允许执行。
3. **路径事实失效（Kill）完备规则（`K1`–`K5`）**：从支配条件注入点 $P_{\text{guard}}$ 到 `uncheck` 下标访问点 $P_{\text{use}}$ 的控制流路径上，出现以下任一事件即立下失效墓碑（仅晚于墓碑新建的支配事实有效）：
   - **`K1`（索引变量重赋值）**：对变量 `v` 执行 `v = expr` 或复合赋值 `v += / -= / *= ...` 时，立即作废与 `v` 关联的一切既有关系边（`v <= ...`、`... <= v`），并根据右式重新计算常量下界（若右式非常量或非基于旧下界的无溢出线性偏移，则下界一并清空）；
   - **`K2`（序列变量重赋值或围栏外结构修改）**：在 `uncheck` 围栏外（即 `guard` 之后、进入 `uncheck` 之前）对序列 `s` 重新赋值（作废 `v:s` 与 `l:s`）、`drop s`、调用可变方法（`s.push(...)` / `s.clear()` 等）或将其作为 `mut` / `own` 实参传给其他函数时，立即作废与 `s.len()`（`l:s`）相关的一切上下界边；
   - **`K3`（非支配分支合流）**：`if` / `match` / `catch` 任一分支内部对变量 `v` 存在赋值时，在分支汇合点（Join Point）无条件作废 `v` 的一切既有上下界事实；
   - **`K4`（非单调循环携带）**：`while` / `for` 循环体内对变量 `v` 存在非单调增赋值（见下条单调步进引理）时，在循环头与循环出口作废 `v` 的既有上下界事实（循环入口前建立的 `lo(v)` 不得在循环体内跨迭代复活）；
   - **`K5`（闭包可变捕获构造点与调用点双重失效）**：对每个闭包字面量 `c`，收集其函数体内被赋值或经可变方法修改的外层捕获变量集合 `mayWriteCaptures(c)`。在**闭包构造点**以及**对该闭包绑定（或别名）的每次直接/间接调用点**，均立即作废 `mayWriteCaptures(c)` 中变量的一切上下界及序列上界事实；当调用未知目标的函数形参、结构体字段或容器元素中的可调用值时，保守作废当前函数内**所有曾被任何闭包以可变方式捕获或修改的变量**之边界事实。
4. **循环单调步进引理**：若 `while` / `for` 循环体（含嵌套分支与闭包）内对索引变量 `i` 的**全部**修改均为正整数常量递增（`i = i + C` 或 `i += C`，其中字面量 $C \ge 0$），且无其他赋值或 `&mut` 借用，则循环头仅作废 `i` 的**上界关系边**（上界由循环条件 `i < n` 在每轮迭代入口重新提供），**保留循环入口前已建立的下界事实 `i >= c`**（如循环前 `var i: i64 = 0` 或 `guard i >= 0` 在循环体内继续有效）。

**`mask [Unsafe]`** 保留给下标免检以外的 `Unsafe` 操作（解引用裸 C 指针、调外部裸 C 函数），函数头或块级圈定，阻断 `Unsafe` 向上推导；`mask` 块内获取的资源（裸指针等）严禁逃逸出作用域（逃逸即编译错误）。

**与两阶段迭代的衔接**：`uncheck` 围栏之外，默认下标 `seq[i]` 始终走运行期边界检查（core/01 下标三级模型）；证明器只服务免检热路径的合法性，证明不了就退回受检下标，**不存在"必须证明才能编译"的编码路径**。

### 5.4 析构点的效果 `DropEff`（P-20 §3.4，2026-11-02 用户裁定；2026-11-11 随 P-20 整案拍板，S2.2-0 落卷）

现行编译器不把析构钩子计入效果推导：lib 授予 `IO`、根包授予 `[]` 时，持有 `lib.Res` 的函数零诊断，但钩子确实执行 `IO`。这是阶段 1 起就存在的 `E0204` 漏报（36 号 🟠-1），主柄 `handle(own) T` 让它更容易发生。本节补上这条规则，与 P-20 同批落地。

> **落地状态（2026-12-02，台账 `D133`）**：计入点已在编译器实现（[`T-20261112-dropeff-inference`](../../../log/tasks/T-20261112-dropeff-inference.md)，设计见[设计卡](../../../plan/dropeff_inference_design.md)，自检通过，待独立验收）：所有权检查器沿控制流边记析构点事实（σ），`verify/effect_inferencer.ts` 按 `DropEff(T)` 把钩子并入推导集，泛型部分记 `dropCalls`，`E0204` 诊断写明经哪个析构点、哪个钩子引入。语料见 `spec_corpus/E0204` 的 `N11`～`N63`、`P10`～`P34`，以及 `spec_corpus/E0506` 的 `N2`、`P2`（impl 继承 trait 默认方法时，默认体里 `Self` 的析构按该 impl 的目标类型计入并对 trait 声明包核对）。2026-12-02 验收退回返工（`B1`～`B5`）后已修，返工自检通过，待独立验收。
> 此前（2026-11-12，`S2.2-0`）本节规则和 `next/10` 的 `drops(T)` / `drops(—)` 契约标记（`builtin-check` 已校验）先行落卷，编译器侧经用户裁定拆为独立任务，见 [`S2.2-0` 任务日志](../../../log/tasks/T-20261111-s2-2-0-p20-spec-landing.md)交接。

**规则：一个析构点等于一次对 `DropEff(T)` 的调用。**

- `DropEff(T)` = `Effects(T.drop) ∪ ⋃ DropEff(成员)`：`T` 定义了钩子；
- `DropEff(T)` = `⋃ DropEff(成员)`：`struct`、`enum`、元组、`[N]T`、`T?`；
- `DropEff(T)` = `DropEff(U)`：`heap U`、`Vec<U>` 等独占容器，`handle(own) U`；
- `DropEff(T)` = `∅`：其余（`TrivialCopy`、视图、`handle U`、`gc(weak) U`、`String`、`gc U`、`shared(m) U`、擦除类型、`borrow T`、`BumpArena`）。

递归类型与钩子体一起取最小不动点，与 §5.1 的调用图同口径。

**计入点**（并入外围函数的推导集）：

| # | 析构点 | 说明 |
| :-: | :--- | :--- |
| 1 | 受控出口 | 任一条离开绑定或临时值作用域的控制流边上，σ 未处于 `Moved`。按控制流判定，不按语句列举：块尾、`return`、`?`、直接 `raise` 与再抛、`break`、`continue`、循环迭代回边、`catch` 分支出口都算，只有下面“不计入”写明的路径除外 |
| 2 | `drop x` | |
| 3 | 覆写 | `x = v`、`s.f = v`、`v[i] = e` 的旧值 |
| 4 | 内建容器方法 | [next/10](../next/10_builtins_registry.md) 契约列标记 `drops(T)` 的方法（`clear`、`truncate`、不返回元素的移除）。元素可能 `NeedsDrop` 的容器，其 `mut self` 方法必须写明 `drops(T)` 或 `drops(—)`，漏写由 `builtin-check` 拒绝（37 号 🟠-3） |
| 5 | 泛型 | `T` 未定时在摘要记 `dropCalls: [T]`，实例化时按 `DropEff(具体类型)` 并入调用方，与 `boundCalls` 同构 |
| 6 | 释放点不可追踪的构造 | `new gc`、`new shared`、擦除为 `heap dyn` / `gc dyn`、构造 `heap fn` / `gc fn` 及栈闭包字面量：被包裹类型或 `own` 捕获值的 `DropEff` 在**构造点**并入，与“擦除点并入”和闭包的责任归属同理（栈闭包一并在构造点计入，闭包析构时不再重复计入，2026-12-02 用户裁定） |
| 7 | `@tls static` | 声明包的 `allow_effects` 须包含其 `DropEff`，违者报在声明处；全局 `static` 永不析构，不计 |

**跨包**：等同于调用钩子。`DropEff` 中的能力标签适用 §5.1 的两道门禁，门禁 1 取持有方到提供该类型的直接依赖的边。私有成员的钩子也算，所以 `DropEff` 作为类型摘要进 `.jnsum`；公开类型的 `DropEff` 属于模块对外契约，变化要出现在蓝图摘要差分中。

**不计入**（登记为已接受边界）：

- **故障与取消展开路径**：这些路径上的析构不单独计入。否则任何持有带钩子值的函数都要按“可能展开”全部计入，正常路径上已转移所有权的函数也不例外。这项豁免只含 §7 的故障和 [next/02 §1.4](../next/02_concurrency_and_fiber.md) 的取消，错误通道（`raise`、`?`）不算展开，按第 1 行计入；
- **guard 归还点的延迟析构**：主柄析构点已计入（[next/05 §2.2](../next/05_handle_and_runtime_borrow.md)），归还点不重复计入；钩子可能位于另一个包的函数里，能力标签按**主柄析构点**计入；
- **域结束工作集**：主柄的持有者已按上表计入。

这些路径的程序级能力集合不变（根包经依赖边已授予），只是单个包的账目不含这次执行。

---

## 6. 规范性正反例语料（M3 门禁验收基准）

```jenny fragment
// ✅ 正例：Tier-1 载荷 + 三层截断 + 向下还原
pub error NetError { Refused, TimedOut(i64) }
fn ping(host: str) -> i64 ! NetError { ... }
fn health(host: str) -> i64! {            // AnyError 截断
    val ms: i64 = ping(host) catch err {
        if err is NetError.TimedOut(t) { return -t }
        raise err
    }
    return ms
}

// ❌ 反例 1：载荷 > 8B（E0217）
pub error Bad1 { Context { buf: Vec<u8> } }     // 拒：Vec 不是平凡值，也不是可进节点的字符串字段

// ❌ 反例 2：视图入载荷（E0203 错误变体）
pub error Bad2 { Failed { snippet: str } }      // 拒：str 是栈绑定视图，冒泡后悬垂

// ❌ 反例 3：非平凡载荷（E0217，2026-10-25 载荷限定平凡值）
pub error Bad4 { Failed(heap Packet) }          // 拒：UniqueMove 不是平凡值——对象留在调用方，错误里放标识
pub error Bad5 { Stale(handle Session) }        // 拒：TrivialCopy 但域绑定 ¬Send

// ❌ 反例 4：越界能力（E0204）
// Tapestry.toml: allow_effects = ["FileSystem"]
fn leak() { net.get("...") }                    // 拒：推导含 Net，grant 未授予

// ❌ 反例 5：证明义务不满足（E0711，附反例）
uncheck(buf) {
    val x: u8 = buf[i]                               // 拒：i 无 < buf.len() 的支配 guard
}

// ❌ 反例 6：围栏内结构修改（E0202 围栏变体）
uncheck(v) {
    v.push(own e)                                // 拒：len 不变式是证明前提
}

// ── 2026-10-22 parent 链锚点 ──

// ✅ 正例：parent 链包装、消耗解包与拆链
pub error OrderError { Rejected { reason: i64, parent: AnyError } }
fn place(o: Order) -> Receipt ! OrderError {
    val r: Receipt = persist(o) catch err {
        raise OrderError.Rejected { reason: 1, parent: own err }   // err 置 Moved
    }
    return r
}
res catch err {
    if err is OrderError.Rejected { reason: code, own parent } {   // 消耗整枚外层
        log(parent.format())                                       // parent: AnyError，可再 is 匹配
    }
}

// ✅ 正例：拆链透传（独立场景）
res catch err {
    val cause: AnyError = err.into_parent()                                  // 拆链：剥壳透传，err 置 Moved
    return report(own cause)
}

// ❌ 反例 7：parent 缺 own（E0211）
raise OrderError.Rejected { reason: 1, parent: err }              // 拒：parent 必须 own

// ❌ 反例 8：parent 声明违规（E0218）
pub error Bad3 { Failed { parent: str } }                         // 拒：parent 必须是 error/AnyError

// ✅ 正例：字符串字段与可读文案（2026-10-25 E2 / E3）
pub error ConfigError {
    Missing { key: String } = "缺少配置项"
    BadPort(i64) = "端口无效"
}
impl ConfigError {
    pub fn message(self) -> String {
        match self {
            ConfigError.Missing { key } -> "缺少配置项：" + key
            ConfigError.BadPort(p) -> "端口无效：" + p.to_string()
        }
    }
}
fn load(key: String) -> i64 ! ConfigError {
    raise ConfigError.Missing { key: key }                         // 节点分配一次
}

// ✅ 正例：解包载荷后原样 re-raise（载荷是平凡值，没有所有权状态）
res catch err {
    if err is IoError.TimedOut(t) {
        log_timeout(t)
        raise err
    }
}
```

---

## 7. 故障分级与处置（L0，2026-10-26）

> 用户裁定：“程序进入不确定性状态且无法隔离恢复的属于致命错误，能隔离抛弃的属于可恢复错误，泄露属于更轻微的错误，不同等级的错误按不同策略来处理。”来源与归级依据：[故障隔离提案](../../../plan/archive/fault_containment_proposal.md) §2。

### 7.1 错误值与故障

- **错误值**：预期之内、由代码处理的失败，经 `T ! E` / `T?` 返回（§1–§4）。不在分级之内；
- **故障**：代码没有处理通道的程序缺陷或运行环境异常——越界、溢出、契约违例、运行期借用冲突、资源耗尽等。故障**不可 `catch`**：没有函数级的捕获机制，故障不能在发生它的代码内部被吞掉。

### 7.2 三个级别

| 级别 | 判据 | 开发配置（`panic = abort`） | 生产配置（`panic = contain`） |
| :--- | :--- | :--- | :--- |
| **致命** | 程序进入不确定状态，且没有能装下全部受影响状态的隔离单元 | 终止进程 | 终止进程 |
| **可恢复** | 检查先于破坏；受影响的状态全部在某个隔离单元内，丢弃该单元即可恢复 | 第一现场终止进程 | 拆除隔离单元并报告监督者，进程继续（隔离单元与拆除协议见 7.4） |
| **轻微** | 只损失资源（内存不能归还）或使资源释放延后（如主柄析构遇存活 guard 时对象延迟到 guard 归还，P-20 §3.2），不影响任何存活值的语义 | 记录诊断事件，继续执行；可选严格模式按可恢复处理 | 记录诊断事件（同类合并、限频），继续执行 |

两种配置的**检测完全相同**，只是检测到之后的处置不同；诊断事件的内容相同：故障名、级别、逻辑点位（源码位置，不用裸地址）、`ErrorTrace`（§2.5）与相关对象的逻辑标识。

### 7.3 归级判定

新增故障按以下顺序归级（2026-10-26 全量推演 C-43 调整次序：“只损失资源”先于“有无隔离单元”判定，否则有隔离单元时轻微级会落入可恢复）：

1. 运行时自身（分配器、GC、调度器、句柄表等内部结构）的不变式可能已被破坏，或者检测发生在破坏之后 → **致命**；
2. 否则，只是某些资源不能释放（或释放延后），所有存活值的语义不受影响 → **轻微**；
3. 否则，存在拥有全部可能不一致状态的隔离单元 → **可恢复**；找不到这样的单元时（MVP 程序只有根域；故障发生在隔离拆除过程中，§7.6）按**致命**处置。

**域正常结束中的故障**（2026-10-26 全量推演 C-44）：域按 next/03 §12 正常结束（线程 / Strand 结束）的任一步中发生可恢复级故障时，隔离单元就是这个正在结束的域——本次结束转为该域的故障拆除，后续步骤按拆除规则继续（其中再次故障按 §7.6），并向监督者报告原故障（next/02 §11.3 第 7 步）。

每个故障名在[诊断码注册表](../next/08_diagnostics_registry.md) §4 登记级别；各卷正文引用故障名，不在正文另写级别。

### 7.4 当前生效范围

- **MVP**：只有根域，没有隔离单元，可恢复故障一律按致命处置（终止进程）；轻微故障照常只记录；
- **vNext**：隔离单元（有堆域的上下文、WorkStealing 任务）、拆除顺序、对外结果（等待端、锁中毒）与监督策略见 [next/02 §11](../next/02_concurrency_and_fiber.md)（2026-10-26 拍板落地）；
- **构建配置**：`panic = abort` 为开发构建默认，`panic = contain` 为发布构建默认，可在项目配置中改选（next/02 §11.6）；
- 各卷中“abort”“终止”的表述指开发配置或无隔离单元时的处置；故障级别以 next/08 §4 为准。

### 7.5 语言内建的故障名（2026-10-26）

| 故障名 | 触发 | 定义处 |
| :--- | :--- | :--- |
| `INTEGER_OVERFLOW` | 整数溢出、`MIN / -1`、移位量越界 | core/01 §1.3 |
| `DIVIDE_BY_ZERO` | 整数除数为 0 | core/01 §1.3 |
| `INDEX_OUT_OF_BOUNDS` | 下标或切片越界，以及内建下标类参数越界（`Vec.insert` / `Vec.remove`、`[]T.slice` 的 `start` 与 `start + len`、`arena []T.at` 等）；始终检查，静态可证时省去（2026-11-26 `G-37`） | core/01 §2、surface/03 §2 |
| `BAD_LENGTH` | 内建尺寸类参数（容量、长度、增量：`Vec.with_capacity` / `reserve` / `truncate`、`[]T.slice` 的 `len`、`SlotBuf.new`、`BumpArena.new` / `alloc_slice_fill`、`new stack` 等）为负或超过单次分配上限（含溢出）；始终检查（Release 不关），静态可证时省去（2026-11-26 `G-37`） | 本节、surface/03 §2、next/04 §3.4/§6.6、next/07 §2 |
| `CONTRACT_VIOLATION` | 用户契约 `requires`（无 `else`）/ `ensures` / `invariant` 违例（内建尺寸 / 下标前置条件改报 `BAD_LENGTH` / `INDEX_OUT_OF_BOUNDS`，不报本故障） | surface/02 §3 |
| `OUT_OF_MEMORY` | 堆、arena、帧栈分配失败（分配器进程共享；暂定，原型实测后再议） | surface/03 §1.1 |
| `STACK_OVERFLOW` | 调用栈溢出（深递归、析构链；暂定，恢复依赖平台信号处理） | 本节 |
| `FAULT_DURING_TEARDOWN` | 拆除过程中发生原本属于可恢复级的故障（§7.6） | §7.6、next/02 §11.3 |
| `REFCOUNT_OVERFLOW` | 强持有位置的计数递增将越过上限：撤回本次递增，新持有位置不产生，计数不回绕；`upgrade()` 溢出同样报本故障（2026-10-28 落地，M-V4-01；取代 `REFCOUNT_SATURATED`） | core/01 §3.2、core/00 A16；`shared` 与 `gc` 的计数随 next/02 §6.4、next/03 §2.2 落地 |
| `DOMAIN_SEALED_ACCESS` | 域结束中访问已析构或已封闭的 `@tls static` / `FiberLocal`，或首次懒初始化 `@tls static` | next/03 §12 |
| `GC_CYCLE_LEAK_DETECTED` | `gc_policy = "rc_only"` 的 Debug / 测试运行期，域结束第 5 步检出残余强引用环对象（`--strict-gc-cycles` 按可恢复/失败拦截；P-04 Q5） | next/03 §12、§13 |
| `EXCLUSIVE_VIOLATION` | `jrt` 参考执行的独占借用标签栈预言机故障：活跃独占视图（`mut []T` / `mut dyn`）或只读降级子标签存活期间发生违反独占不变量的读写访问；仅 `jrt` 发射，C99 原生后端不发射（P-38 §4.2 / Q16） | P-38 §4.2、next/08 §4 |

各故障名的**级别只在** [next/08 §4](../next/08_diagnostics_registry.md) 登记（2026-10-26 全量推演 C-53：本表不再复制级别列）；全部 17 个非退役故障名在 `library/builtin/marker.jni`（[next/10 §1](../next/10_builtins_registry.md)）中以 1B 内建枚举 `pub enum FaultCode`（`IntegerOverflow`、`DivideByZero`、`IndexOutOfBounds`、`BadLength`、`ContractViolation`、`RefcountOverflow`、`OutOfMemory`、`StackOverflow`、`RuntimeBorrowViolation`、`BorrowCountOverflow`、`ArenaStaleAccess`、`HandlePoolDestroying`、`HandleDestroyWithLiveGuard`、`FaultDuringTeardown`、`DomainSealedAccess`、`GcCycleLeakDetected`、`ExclusiveViolation`；`P-35`，2026-11-24 拍板，`S2.3-1d` 恢复 `ArenaStaleAccess`；2026-11-26 `G-37` 将两项长度故障并入 `BadLength`；2026-11-27 `S2.4-0` / `P-04 Q5` 新增 `GcCycleLeakDetected`；2026-12-04 `P-38` Q16 / `P38-2` 新增 `ExclusiveViolation`）与 `FaultCode.name(self) -> str` 暴露。

### 7.6 故障路径上的析构（2026-10-26）

- 隔离拆除展开故障纤程时，析构按 core/02 §3.2 的 LIFO 运行，与 `return` 路径逐字一致；
- 析构可能看到修改到一半的对象：析构只做释放，不应依赖对象的不变式（同 Rust `Drop` 的约定）。这是对用户的说明，不是新的证明义务；
- **拆除过程中的故障**（2026-10-26 全量推演 C-45）：原本属于可恢复级的故障升格为致命级 `FAULT_DURING_TEARDOWN`，终止进程，诊断中记录原故障名；自身已登记为致命级的故障（`OUT_OF_MEMORY`、`STACK_OVERFLOW`、`DOMAIN_SEALED_ACCESS`、`HANDLE_POOL_DESTROYING`）照报原名；轻微级故障（如 `HANDLE_DESTROY_WITH_LIVE_GUARD`）仍按轻微级只记录、继续执行（`REFCOUNT_SATURATED` 已于 2026-10-28 退役，计数溢出 `REFCOUNT_OVERFLOW` 为可恢复级，在拆除中按本条升格）。
- **`Deferred` 延迟析构的故障**（P-20 §3.2 第 5 条）：主柄析构遇存活 guard 时，钩子在最后一个 guard 归还点运行，其故障按普通析构处理，处于拆除过程时按上一条升格；严格模式下该事件 `HANDLE_DESTROY_WITH_LIVE_GUARD` 按可恢复级处置（§7.2）；
- 覆写与白盒容器的元素析构，都按完整性公理（core/02 §3.2）先让位置腾空、再析构旧值，所以钩子中的故障只展开一个临时值，宿主始终完整（2026-10-26 全量推演 C-01）；
- 析构钩子内发生故障（不在拆除过程中）：钩子帧与其他帧一样展开；该对象尚未析构的字段随后照常按合成析构第 2 阶段析构（core/02 §3.2），每个字段恰好一次（[17 号推演](../tests/17_fault_containment_dry_run.md) 17/D-3）。

## 附录 A：本卷已裁定取舍（冻结依据）

| 裁决 | 结论 | 回撤条件 |
| :--- | :--- | :--- |
| 错误载荷 | 仅 Tier-1（≤8B），>8B 编译错误 E0217 | Tier-2 重设计落地后替换（前置约束 S2-PATCH-2） |
| Effect 模型 | 全量推导 + 模块边界 `allow_effects` grant；签名无 `effects` 子句 | M4 实测：推导诊断 Heal@k 与误报率回填评估 |
| 标签集 | 6 个（5 能力 + `Unsafe`）；`AllocNative`/`AllocGC` 为推导事实 | 并发回归时接入 `Lock`（2026-10-25 由 `Sync` 更名，next/02 §8.2：残留为推导诊断事实，不进 grant） |
| BoundsProver | 朴素版（guard 路径公理 + 线性区间代数），不上 SMT；E0711 带反例 | 误拒率实测后评估是否引入更强求解 |
| 默认下标 | 运行期边界检查（两阶段迭代），证明器只管 `uncheck` 围栏内的免检访问 | —（公理，不可回撤） |
| parent 链（2026-10-22） | 字段名写死 `parent`、限 `error`/`AnyError`（`E0218`）；节点 24B 布局，热路径零分配保持；`into_parent` 为拆链唯一通道；~~载荷槽清零（F4）~~（2026-10-25 随 `heap T` 载荷删除） | Tier-2 回归时复审交互 |

## 附录 B：与 deferred 特性的接口（回归时的衔接承诺）

- **错误 Tier-2/3**：回归时载荷仍限平凡值（§2.3），只放宽尺寸；原前置约束 S2-PATCH-2 中的槽位所有权与托管装箱随载荷限定不再需要；
- **`ErrorTrace`（因果轨迹）**：2026-10-25 规则定稿于 §2.5（含 S2-PATCH-11 根因帧钉住与饱和语义）；调用栈程序化查询 API 不提供；与 parent 链（§2.4）正交，回归时两者在 `format()` 汇合打印；
- **`Lock` 与并发诊断**（effect 标签 2026-10-25 由 `Sync` 更名，与特征 `Sync` 消歧）：回归时按三层架构接入——编译期持锁区间分析 + 锁序警告 → `DeterministicSim` 确定性调度枚举死锁反例 → 运行期等待图兜底，全层 `--ai-json` 结构化输出；`mask [Lock]` 的守卫零逃逸义务（旧 E0709）届时重审；
- **动态缝（`dyn` / dylib / 宿主回调）**：effect 双通道裁定——静态可推导部分编译期闭合，动态缝走运行期强制（加载期 manifest 校验 + PAL mediation 点），不违反 L0 铁律；里氏契约诊断（E0506–E0509）随 `dyn` 回归重审；
- **`gc T` 载荷与跨域传播**：`gc T` 入错误载荷（旧 Tier-1 4B 句柄）与跨堆域错误汇聚（S2-PATCH-8 / 旧 E0704）随 GC 计划（`gc_redesign_validation_plan.md`）回归，届时载荷 ABI 单列评审；
- **`E0213`**：2026-10-26 重定为 `E0213_DROP_HOOK_ON_GC_TYPE`（含 `gc` 引用的类型不得自定义析构钩子，next/03 §11）；原“`drop` 副作用禁区”取消。
