# A 线 R1 · W7 guard 与非树存储

> **线 / 阶段**：A / R1。**基线**：`538e391`。**隔离**：按用户许可为非严格盲推。
> **规模**：15 个场景，无矩阵格；行内代码均为 `jenny fragment`。
> **结论**：**0 🔴 / 0 🟠 / 0 🟡**。`ContainsGuard` 覆盖结构、泛型与擦除入口，防御分支不可由合法程序到达。

| 场景 | 片段 | 逐语句状态与条文 | 结论 |
| --- | --- | --- | --- |
| S01 | `return h.get()?` | guard 可经返回值逃逸，@safe 警告协议适用；根计数随 guard 易主。next/05 §5.2。 | ✅ |
| S02 | 帧局部 `Vec<borrow T>` | 树形容器合法；帧先于句柄表析构，guard 全解锁。 | ✅ |
| S03 | 帧拥有 `heap Box<borrow T>` | 独占树合法；Box 死亡在表处理前，不能形成跨存储环。 | ✅ |
| S04 | `new handle Box<borrow T>` | 带类型实归纳，ContainsGuard=true，E0335。 | ✅ |
| S05 | `new gc Outer{cell: heap Cell<borrow T>}` | 穿透 heap 与 Cell，非树构造点拒绝。 | ✅ |
| S06 | `new shared(mutex) own box` 含 guard | !Send 先拒绝，E0335 重申；无跨线程 guard。 | ✅ |
| S07 | `@tls static S: Option<borrow T>` | Option/T? 按成员归纳，E0335；@safe 不豁免。 | ✅ |
| S08 | `SlotPut<borrow T>` 进入非树宿主 | SlotPut 泛型按 T 归纳，Full(guard) 不能洗白。 | ✅ |
| S09 | 泛型 `Wrap<T>`，T=borrow U | 定义处推迟，实例化后按最终宿主检查并报 E0335。next/01 §4.1。 | ✅ |
| S10 | 含 guard 具体类型擦除 heap dyn | 擦除点 E0335；heap dyn 不含 guard 的不变量保持。 | ✅ |
| S11 | 含 guard 捕获构造 heap fn | 捕获环境按具体类型检查，E0335；不能经环境盒隐藏。 | ✅ |
| S12 | 同类构造 gc dyn / gc fn | 两种 gc 擦除点也拒绝，四类擦除类型谓词恒 false。 | ✅ |
| S13 | 栈闭包捕获 guard | 允许留在帧内栈闭包；闭包随帧死亡，不能借此进非树宿主。 | ✅ |
| S14 | FiberLocal<borrow T> | 明确允许；FiberLocal 在第1步随纤程析构，早于句柄表。next/03 §12。 | ✅ |
| S15 | 销毁期计数非零防御分支 | 上述合法入口均封闭，仅剩运行时缺陷/阶段4 FFI；保留表与根可防 UAF。 | ✅ |

## 汇总

无环顺序泄漏与 `gc ↔ handle` 环都在构造点截断；防御分支没有因“包装、泛型、擦除、闭包或 FiberLocal”重新变成合法可达。未修改规范。
