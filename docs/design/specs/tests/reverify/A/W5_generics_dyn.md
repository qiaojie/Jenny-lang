# A 线 R1 · W5 泛型与 `dyn`

> **线 / 阶段**：A / R1。**基线**：`538e391`。**隔离**：按用户许可为非严格盲推。
> **规模**：25 个场景，无矩阵格；行内代码均为 `jenny fragment`。
> **结论**：**0 🔴 / 0 🟠 / 0 🟡**。类型字典、擦除描述符与消费 ABI 能闭合。

## 1. 泛型定义与实例化（S01–S10）

| 场景 | 片段 | 逐语句状态与条文 | 结论 |
| --- | --- | --- | --- |
| S01 | `fn move<T>(own x: T) { sink(own x) }` | 无约束 T 按 UniqueMove 保守检查；own 易主定义处覆盖所有实例。next/01 §4.1。 | ✅ |
| S02 | `fn bad<T>(x: T) { val y = x }` | 无约束复制 E0211，不等实例化。 | ✅ |
| S03 | `fn dup<T: TrivialCopy>(x: T) { val y = x }` | 内建标记放行按位复制，无 drop 义务。 | ✅ |
| S04 | `fn discard<T>(own x: T) { drop x }` | 经字典 drop_fn；TrivialCopy 实例为 null 空操作，不在实例点新增 E0221。 | ✅ |
| S05 | `fn post<T>(own x: T) { spawn(own x) }` | 定义处保守 !Send 拒绝；只有 T:Send 才放行。 | ✅ |
| S06 | `fn boxed<T>(own x:T)->heap T`，T=heap U | 定义处结果 heap T；实例化后 heap heap U 报 E0305。next/00 §1.7.1。 | ✅ |
| S07 | `Wrapper<T>` 以 `T=borrow U` 实例化 gc 字段 | ContainsGuard 属良构谓词，实例化点 E0335。next/05 §5.3。 | ✅ |
| S08 | 含钩子的 `Wrapper<T>`，T=gc U | 实例化后 MayContainStrongGc=true，E0213；定义处不必误拒纯原生实例。 | ✅ |
| S09 | 字典与单态化 `Vec<String>` | copy/drop/retain/release 调用次数与顺序逐指令等价，仅分派形式不同。next/01 §3.2。 | ✅ |
| S10 | 字典与单态化 `Vec<gc Node>` | 除 RC 外 trace/detach 同范围；两模式根与拆边不丢失。 | ✅ |

## 2. 三种 `dyn` 与追踪（S11–S17）

| 场景 | 片段 | 逐语句状态与条文 | 结论 |
| --- | --- | --- | --- |
| S11 | 栈值隐式擦除 `dyn P` | 胖指针借用宿主，调用期 Borrowed；不拥有、不析构。next/01 §2.1。 | ✅ |
| S12 | `gc T` 擦除为栈 dyn | E0215；不能把多别名对象降成不可追踪栈借用。 | ✅ |
| S13 | `gc T` 擦除为 `gc dyn P` | 强引用 rc 语义不变；影子槽记录 data_ptr，对象头 type_idx 管追踪。 | ✅ |
| S14 | `heap dyn` 普通析构 | VTable drop_and_dealloc 精确析构 pointee 并释放原生壳一次。 | ✅ |
| S15 | `heap dyn` 含 gc 的后备追踪 | 头4/5 trace/detach 覆盖 pointee；只拆强边，原生壳在 teardown 释放。 | ✅ |
| S16 | `heap fn` 捕获 gc | 环境盒同样携带 trace/detach；不含 gc 时两槽 null。next/03 §7.7。 | ✅ |
| S17 | `if d is Button(b)`（d:gc dyn） | b 是 retain 的独立 gc Button，不是褪去 gc 的借用；后续借用可登记访问。next/01 §2.3。 | ✅ |

## 3. 消费型 ABI（S18–S25）

| 场景 | 片段 | 逐语句状态与条文 | 结论 |
| --- | --- | --- | --- |
| S18 | `x.finish()`（x:heap dyn，own self） | thunk 移出 pointee→释放壳→调用具体方法；x Moved，方法体拥有 self。next/01 §2.2。 | ✅ |
| S19 | finish 方法正常返回 | self 按普通 own 形参析构一次；壳已由 thunk 释放，不再 drop_and_dealloc。 | ✅ |
| S20 | finish 方法故障 | 壳已释放；故障展开只析构方法内 self 与局部，无第二次壳释放。 | ✅ |
| S21 | pointee 含 gc 的 finish | 移入 self 后各 gc 持有位置不变；合成析构逐边 release，追踪描述符仍有效。 | ✅ |
| S22 | 栈 dyn 调 own self | E0211；借用值不可消费，无壳可释放。 | ✅ |
| S23 | gc dyn 调 own self | E0211；共享引用不能独占 pointee。 | ✅ |
| S24 | `if x is Button(own b)` 成功 | b:heap Button 复用原壳，x 在 then 中 Moved；无搬移/双壳。 | ✅ |
| S25 | 同一向下转型失败走 else | x 在 else 仍 Alive；φ-Join 按 core/02 在需要处补齐，不能双析构。 | ✅ |

## 4. 汇总

消费 thunk 把“壳释放”和“pointee 所有权”分开，正常与故障路径均恰好一次；`gc dyn` 的 retain 窄化保留后续访问登记所需的类型信息。未发现新缺陷。
