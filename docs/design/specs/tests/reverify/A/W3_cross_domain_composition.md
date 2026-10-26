# A 线 R1 · W3 跨域持有与组合

> **线 / 阶段**：A / R1。**基线**：`538e391`。**隔离**：按用户许可为非严格盲推。
> **规模**：25 个场景，196 个矩阵格（持有矩阵 81+45，构造器矩阵 70）；行内代码均为 `jenny fragment`。
> **结论**：**0 🔴 / 0 🟠 / 0 🟡**。两张矩阵逐格可判，专卷规则一致；阶段 4 指针不计未决。

## 1. 持有矩阵主表（81 格）

记号：✅=合法；⚠️=合法但须满足格内条件；❌=拒绝。每格已与 core/00 §4.1、next/02 §5、next/03 §11、next/04 §6、next/05 §5.3 对照，不是仅转录符号。

| 引用者 \ 被持有 | 栈值 | heap | String/Vec | 视图 | gc | handle | arena | shared | borrow |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 栈绑定 | ✅ | ✅ | ✅ | ✅ 同帧 | ✅ 计数+根 | ✅ | ✅ | ✅ | ✅ |
| heap 字段 | ✅ | ✅ | ✅ | ❌ E0203 | ✅ 计数+穿透 | ✅ | ⚠️ @safe/get | ✅ | ⚠️ @safe，树内 |
| gc 字段 | ✅ | ✅ | ✅ GcTrace | ❌ E0215/E0203 | ✅ rc | ✅ | ⚠️ @safe/get | ✅ | ❌ E0335 |
| arena 字段 | ✅ 仅 Storable | ❌ E0327 | ⚠️ Vec 冻结；String ❌ | ✅ 源更长寿 | ❌ E0327 | ✅ | ✅ | ❌ E0327 | ❌ E0327 |
| static | ✅ 仅常量 | ❌ | ✅ 仅常量 | ❌ E0203 | ❌ E0704 | ❌ E0704 | ❌ E0704 | ✅ | ❌ |
| @tls | ✅ | ✅ | ✅ | ❌ E0203 | ✅ rc+根 | ✅ | ⚠️ @safe | ✅ | ❌ E0335 |
| 错误载荷 | ✅ 平凡且 Send≤8B | ❌ E0217 | ⚠️ String 节点；Vec ❌ | ❌ E0203 | ❌ E0217 | ❌ E0217 | ❌ E0217 | ❌ E0217 | ❌ E0217 |
| handle 载荷 | ✅ | ✅ | ✅ | ❌ E0203 | ✅ rc+表根 | ✅ | ⚠️ @safe | ✅ | ❌ E0335 |
| shared 载荷 | ✅ 按 Send/Sync | ✅ 须 Send | ✅ 按元素 | ❌ E0704 | ❌ E0704 | ❌ E0704 | ❌ E0704 | ✅ | ❌ E0704/E0335 |

逐格判定要点：凡 gc 强边都同时检查 `rc` 与追踪/拆边，而非只看类型合法；凡 arena 值类型都再查 `ArenaStorable`；凡 shared 都再查模式所需 `Send/Sync`；guard 在 heap 中仅限帧拥有的独占树，非树宿主统一拒绝。

## 2. 持有矩阵补充列（45 格）

| 引用者 \ 被持有 | gc(weak) | BumpArena | shared weak | arena str | raw |
| --- | --- | --- | --- | --- | --- |
| 栈绑定 | ✅ | ✅ | ✅ | ✅ | 阶段 4 |
| heap 字段 | ✅ | ✅ | ✅ | ⚠️ @safe/get | 阶段 4 |
| gc 字段 | ✅ 不追踪 | ✅ 表第7步释放 | ✅ | ⚠️ @safe/get | 阶段 4 |
| arena 字段 | ✅ Storable | ❌ E0327 | ❌ E0327 | ✅ | 阶段 4 |
| static | ❌ E0704 | ❌ E0704 | ❌ E0704 | ❌ E0704 | 阶段 4 |
| @tls | ✅ | ✅ | ✅ | ⚠️ @safe | 阶段 4 |
| 错误载荷 | ❌ E0217 | ❌ E0217 | ❌ E0217 | ❌ E0217 | ❌ E0217 |
| handle 载荷 | ✅ | ✅ invalidate 毁域 | ✅ | ⚠️ @safe | 阶段 4 |
| shared 载荷 | ❌ E0704 | ❌ E0704 | ✅ | ❌ E0704 | ❌ E0704 |

raw 各格均为明确的 next/06 阶段 4 指针；错误载荷与 shared 载荷已有现行 `¬Send` 结论，无 🔬。

## 3. 构造器组合矩阵（70 格）

| 外层 \ 内层 | 值类型 | Vec/String | 视图 | dyn | fn | 引用构造器 | T? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| heap/heap? | ✅ | ✅ | ❌ E0203 | ✅ | ✅ | ❌ E0304 | ⚠️ W0301 |
| gc/gc? | ✅ | ✅ | ❌ E0203 | ✅ | ✅ | ❌ E0304 | ⚠️ W0301 |
| gc(weak) | ✅ weak() | ✅ | ❌ E0203 | ❌ E0304 | ❌ E0304 | ❌ E0304 | ⚠️ W0301 |
| raw | ✅ C布局 | 阶段4 | ❌ E0203 | ❌ E0304 | 阶段4 | ❌ E0304 | 阶段4 |
| arena/arena('a) | ✅ Storable | ⚠️ Vec冻结/String❌ | ⚠️ 仅arena str | ❌ E0304 | ❌ E0304 | ❌ E0304 | ⚠️ W0301/E0331 |
| arena(mut) | ✅ 平凡 | ❌ E0323 | ❌ E0323 | ❌ E0304 | ❌ E0304 | ❌ E0304 | ⚠️ W0301 |
| handle | ✅ | ✅ | ❌ E0203 | ❌ E0304 | ❌ E0304 | ❌ E0304 | ⚠️ W0301/E0301 |
| borrow/borrow(mut) | ✅ get/围栏 | ✅ | ❌ E0203 | ❌ E0304 | ❌ E0304 | ❌ E0304 | ⚠️ W0301 |
| shared(m) | ✅ Send/Sync | ✅ 同左 | ❌ E0704 | ❌ E0304 | ❌ E0304 | ❌ E0304 | ✅ |
| shared weak | ✅ weak() | ✅ | ❌ E0704 | ❌ E0304 | ❌ E0304 | ❌ E0304 | ✅ |

泛型代入后统一改报 E0305；关联类型先归一化。直接嵌套禁令不妨碍经具名字段表达等价拓扑。

## 4. 对抗场景（S01–S25）

| 场景 | 片段 | 逐语句状态与条文 | 结论 |
| --- | --- | --- | --- |
| S01 | gc 对象持 `heap Box{next: gc Node}` | Box 计数/rc 正常；trace/detach 穿透 Box，回收无漏根。 | ✅ |
| S02 | gc 对象持 `Vec<gc Node>` | 活槽全部追踪；清扫 detach 同范围，缓冲最后原生释放。 | ✅ |
| S03 | gc 对象持 `arena Node` | arena 不进 trace；访问 get 检 gen，不带品牌逃逸须 @safe。 | ✅ |
| S04 | gc 对象持 `gc(weak) Node` | 不计 rc、不追踪；目标死亡仅弱项失效。 | ✅ |
| S05 | gc 对象持 `borrow T` | ContainsGuard=true，构造点 E0335，环不可生成。 | ✅ |
| S06 | handle 载荷含 `gc Node` | 表整体复合根；invalidate release 载荷 gc 边。 | ✅ |
| S07 | handle 载荷含 guard | E0335；域结束活 guard 分支仅防御。 | ✅ |
| S08 | handle 载荷含 BumpArena | invalidate 销毁域，读者非零则 pending；表与 arena 表均存活。 | ✅ |
| S09 | arena 持 handle | handle 为平凡域引用，ArenaStorable 合法；域销毁不调用 invalidate。 | ✅ |
| S10 | arena 持 `gc(weak) Node` | 新基例合法；弱失效由 gc 侧表负责，arena 不析构。 | ✅ |
| S11 | arena 持 String | E0327；不能用清理链旧规则放行。 | ✅ |
| S12 | arena 冻结 `Vec<arena Node>` | 元素 Storable，缓冲区搬入 arena 后只读；无单独析构。 | ✅ |
| S13 | `@tls` 持 `gc Node` | 初始化时计数并登记根；第2.3步析构后根撤销。 | ✅ |
| S14 | `@tls` 持 BumpArena | 同域表有效；@tls 先析构，arena 表第7步才清空。 | ✅ |
| S15 | `@tls` 持 guard | E0335，不允许跨存储保活环。 | ✅ |
| S16 | shared 载荷含 `heap T` | Send(T) 时 own 跨域合法；unique 所有权随载荷移动。 | ✅ |
| S17 | shared 载荷含 gc | 无条件 E0704，域 rc 非原子不可跨线程。 | ✅ |
| S18 | shared weak 载荷含 shared weak | 原子 weak_rc 计数合法，Send/Sync 满足。 | ✅ |
| S19 | 错误载荷含 handle | 虽 TrivialCopy 但 !Send，E0217。 | ✅ |
| S20 | 错误字符串字段 | 编译器管理的 ErrorNode 持有，非用户任意 heap 载荷例外。 | ✅ |
| S21 | `heap dyn P` | 外层 heap+内层 dyn 合法；描述符含 drop/trace/detach/消费 thunk。 | ✅ |
| S22 | `gc dyn P` | 合法；具体对象头管 rc，VTable 不重复析构。 | ✅ |
| S23 | `shared(mutex) dyn P` | E0304；具名包装也不能擦除 Send/Sync 判定。 | ✅ |
| S24 | `Box<T>` 以 `T=heap U` 实例化 `heap T` | 定义处推迟，实例化后 E0305 并附链；不允许 heap heap U。 | ✅ |
| S25 | `handle (T?)` 后 `get()` | 得到 `borrow (T?)`，与构造矩阵 W0301 一致；窄化锁覆盖解包。 | ✅ |

## 5. 汇总

196 格均有 ✅/⚠️/❌/阶段 4 结论及依据；未发现两矩阵相互矛盾。跨域组合的计数、根、追踪与 guard 禁令能够衔接。
