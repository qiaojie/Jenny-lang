# W3 独立纸面推演：跨域持有与组合

> **规范基线**：`80e2b03`。
> **工作包 / 范围**：[全量纸面推演计划](../../../../plan/archive/full_dry_run_plan.md) W3；逐格核对 [core/00 §4.1](../../../archive/v0.2-working-specs/specs/core/00_memory_model.md) 的 7×9=63 格持有矩阵与 [next/00 §1.7.1](../../../archive/v0.2-working-specs/specs/next/00_syntax_and_control_flow.md) 的 10×7=70 格构造器组合矩阵，并以 66 个跨域组合场景复核。两表合计 **133 格**，不是计划估计的约 140 格。
> **边界假设**：采用计划 §2.2：跨域只经 `Send` 值的 `own` 移交；原生与托管对象不互转；动态库不共享句柄表/运行时域；`dyn` 分派及字典按已正确实现；环回收为 D-a。`raw T` 仅使用 `¬Send ∧ ¬Sync` 与 `mask [Unsafe]` 现有规则，**不推演其可空表示、取址、C 函数指针或 FFI**；next/06 属阶段 4。排除 L2 性能、D-b、监督 API 和标准库算子专项。
> **方法声明**：本报告仅为纸面状态推演；所有代码块均为 `jenny fragment`，未声称经编译器解析或运行，未虚构测试数据。`rc` 指强引用计数；`roots` 只列相关根；`—` 表示该项不适用。TrivialCopy 绑定不进入 core/02 §3 的 NeedsDrop σ 跟踪。
> **结论**：**不通过**。133 格均已逐项给出 ✅ / ❌ / ⚠️ 结论，没有留白；但源矩阵仍有 2 个 `raw` 🔬 格，本报告只将它们规范化为“⚠️ 阶段 4 未决（IW3/D-1）”，不伪称已有语义裁定。发现 **0 🔴 / 7 🟠 / 2 🟡**（IW3/D-1～D-9）。其中 arena × String、@tls × guard 的冲突及持有矩阵覆盖不全直接影响跨域组合准出。
> **矩阵汇总（按本报告判定）**：持有矩阵 30 ✅ / 22 ❌ / 11 ⚠️；构造器矩阵 21 ✅ / 37 ❌ / 12 ⚠️；合计 51 ✅ / 59 ❌ / 23 ⚠️。⚠️ 含条件合法、申明义务、混合格及 D-1 的两项阶段 4 未决格。

## 0. 引用缩写与缺陷索引

条文引用采用下列缩写，冒号后为当前基线的行号；卷节与行号同时给出时以卷节便于导航。

- **C00** = `docs/design/specs/core/00_memory_model.md`；**C01** = `core/01_types.md`；**C02** = `core/02_ownership_and_borrowing.md`；**C03** = `core/03_views_and_origin.md`；**C04** = `core/04_errors_and_effects.md`（均位于 `docs/design/specs/`）。
- **N00** = `docs/design/specs/next/00_syntax_and_control_flow.md`；**N01** = `next/01_traits_and_generics.md`；**N02** = `next/02_concurrency_and_fiber.md`；**N03** = `next/03_gc_and_managed_heap.md`；**N04** = `next/04_arena.md`；**N05** = `next/05_handle_and_runtime_borrow.md`；**N07** = `next/07_stack_dynamic_alloc.md`；**N08** = `next/08_diagnostics_registry.md`。

| 缺陷 | 级别 | 最小结论 |
| :--- | :-: | :--- |
| IW3/D-1 | 🟠 | N00:137 的 `raw × fn`、`raw × T?` 仍为 🔬；与 N00:130 的“只汇总未决项”及 C00:101 的“两矩阵均无 🔬”不符，且计划 §7.2 不允许。 |
| IW3/D-2 | 🟠 | `raw × Vec/String`、`raw × dyn` 等结构拒绝没有可适用的诊断码；`E0304` 仅管引用构造器直接嵌套，不能借用。 |
| IW3/D-3 | 🟠 | arena × String：C00:108 与 N04:537 为 `E0327`，N00:138 的“Vec / String ✅”却放行。 |
| IW3/D-4 | 🟠 | @tls static × guard：C00:110 为 ❌；N05:293-295 的通用逃逸许可及 N05:406 的“没有限制进入 @tls static”给出相反结论。 |
| IW3/D-5 | 🟠 | C00 持有矩阵不是跨域持有关系的封闭矩阵：缺 handle 对象、shared 载荷两个引用者行，缺 gc(weak)、raw 被引用者列；不能据此覆盖 RISK-1 和 W8 移交的句柄载荷场景。 |
| IW3/D-6 | 🟠 | N00:138 的 arena × 值类型写无条件 ✅，漏掉 N04:95、535-546 的 `ArenaStorable` / `E0327` 前置；自定义 drop 的值类型会被表格误导放行。 |
| IW3/D-7 | 🟡 | N01:296 仍称 arena 容器缓冲归属“未闭合（🔬）”，但 N04:604-608 已明确冻结、搬入和只读规则。 |
| IW3/D-8 | 🟡 | `W0301` 触发面漂移：N00:119 含 `arena T?`，N08:125 不含；N00:136 的 gc(weak) × T? 又只写“⚠️”而未明确是否同码。 |
| IW3/D-9 | 🟠 | N00:141 的 `borrow × T?` 为 ❌，但无诊断码、理由或专条；`E0304` 不适用，因为它不是引用构造器嵌套。 |

---

## 1. core/00 §4.1 持有矩阵：63 格逐格核对

判定以 C00:99-118 的矩阵为入口，以专卷细则为证据。表内“场景”指向第 3 节；❌ 均给出诊断码，⚠️ 均写出条件或申明。`static` 行指全局共享 static，不是 @tls。

### 1.1 栈绑定引用者（9/9）

| 被持有 | 判定 | 依据 | 场景 |
| :--- | :--- | :--- | :--- |
| 栈值 T | ✅ | 栈内联值，C00:73-81、105；σ/特征按 C02:16-31、114-137 | S01 |
| heap U | ✅ | 唯一所有者可在栈绑定，C00:19、76-77、105；C02:49-59 | S02 |
| String / Vec | ✅ | String SharedValue、Vec UniqueMove，C00:79-80、105；C01:64-86、107-124 | S03 |
| 视图 | ✅（同帧） | Origin/Live 与同帧冻结，C00:105、115；C03:61-100 | S04 |
| gc U | ✅ | 强引用 rc++，直接栈根/复合根登记，C00:105、120-124；N03:98-110、170-220 | S05 |
| handle T | ✅ | 8B TrivialCopy，无所有权/析构，C00:84、105；N05:59-77 | S06 |
| arena T | ✅ | 16B TrivialCopy 胖指针，局部使用免逃逸申明，C00:85-87、105；N04:422-446 | S07 |
| shared(mode) T | ✅ | SharedValue、原子计数/锁，C00:90-91、105；N02:357-360、437-457 | S08 |
| borrow T | ✅ | UniqueMove guard，σ 零扩展、全出口解锁，C00:88-89、105；N05:220-255 | S09 |

### 1.2 原生堆对象 heap T 字段（9/9）

| 被持有 | 判定 | 依据 | 场景 |
| :--- | :--- | :--- | :--- |
| 栈值 T | ✅ | 值字段内联，C00:106；C02:146-154 | S10 |
| heap U | ✅ | 原生独占对象图，结构位置禁单独移出防空洞，C00:106；C02:146-154 | S11 |
| String / Vec | ✅ | 原生字段由宿主合成析构；Vec 缓冲区原生，C00:106；N01:284-296 | S12 |
| 视图 | ❌ `E0203` | 堆驻留恒可能超过栈 Origin，C00:106、113-115；C03:63-69 | S50 |
| gc U | ✅ | 强子边计数；heap 复合体由 trace_fn 穿入 MarkStack，C00:106、120-124；N03:461-480 | S13 |
| handle T | ✅ | TrivialCopy、无析构，C00:106；N05:59-66 | S14 |
| arena T | ⚠️ `@safe` | 不带品牌须申明，访问须 get；品牌不能存入非品牌宿主，C00:106；N04:422-446、518-529 | S15 |
| shared(mode) T | ✅ | 原子 RC 字段，C00:106；N02:357-360 | S16 |
| borrow T | ⚠️ 逃逸警告 + `@safe` | guard 可入堆字段但须申明；宿主析构即解锁，C00:106；N05:249-255、291-309 | S17 |

### 1.3 gc T 对象字段（9/9）

| 被持有 | 判定 | 依据 | 场景 |
| :--- | :--- | :--- | :--- |
| 栈值 T | ✅ | 内联字段，C00:107 | S18 |
| heap U | ✅ | 独占原生盒由 trace/detach 穿透，不从 gc 路径单独 own，C00:107；N03:467-471、546 | S19 |
| String / Vec | ✅ | String 非托管边；Vec 原生缓冲、按元素 GcTrace，C00:107；N03:471-480；N01:284-296 | S20 |
| 视图 | ❌ `E0203`；源自 gc 时 `E0215` | 视图超寿命驻留及 gc 多别名冻结不完备，C00:107；N03:484-532 | S51 |
| gc U | ✅ | 强 gc 字段计 rc；复制/覆写/销毁由类型生成，C00:107、120-124；N03:98-110、259-275 | S21 |
| handle T | ✅ | 非托管指针、TrivialCopy，C00:107；N05:59-66 | S22 |
| arena T | ⚠️ `@safe` | 不带品牌逃逸申明；不进 trace_fn；失效由 get 检查，C00:107；N04:518-529、600-602 | S23 |
| shared(mode) T | ✅ | SharedValue 字段，原子计数与 gc 非原子 rc 各自独立，C00:107；N02:357-360 | S24 |
| borrow T | ⚠️ 同 heap | 可逃逸但须 @safe；计数环/泄漏归 RISK-1，不在本包改语义，C00:107；N05:291-309、406 | S25 |

### 1.4 Arena 对象字段（9/9）

| 被持有 | 判定 | 依据 | 场景 |
| :--- | :--- | :--- | :--- |
| 栈值 T | ⚠️ 仅 `ArenaStorable`，否则 `E0327` | 不需要析构且不含强 gc，C00:108；N04:93-98、531-546 | S26 |
| heap U | ❌ `E0327` | 需要析构，域销毁不逐对象运行钩子，C00:108；N04:535-546 | — |
| String / Vec | ⚠️ Vec 冻结只读且元素须 ArenaStorable；String ❌ `E0327` | C00:108；N04:535-546、604-608。与 N00 构造器表的 String 冲突见 D-3 | S27、S47 |
| 视图 | ⚠️ 源比域长寿，否则 `E0203` | ArenaStorable 不排除视图，仍做寿命比较，C00:108；N04:541-546；C03:63-69 | S28 |
| gc U | ❌ `E0327` | arena 与 gc 解耦，C00:108；N04:542-546、600-602 | S46 |
| handle T | ✅ | TrivialCopy、无析构，C00:108；N04:543-546 | S29 |
| arena T | ✅ | 同域/跨域胖指针均可，失效由代际检查兜底，C00:108；N04:528、540 | S30 |
| shared(mode) T | ❌ `E0327` | SharedValue 需要 release，非 ArenaStorable，C00:108；N04:544-546 | — |
| borrow T | ❌ `E0327` | guard 需要解锁析构，C00:108；N04:544-546 | — |

### 1.5 全局 static 引用者（9/9）

| 被持有 | 判定 | 依据 | 场景 |
| :--- | :--- | :--- | :--- |
| 栈值 T | ⚠️ 仅编译期常量，否则 `E0704` | 全局 static 分流，C00:109；N00:190-193；N02:346-353 | S31 |
| heap U | ❌ `E0704` | 非常量独占资源禁全局，C00:109；N02:346-353 | — |
| String / Vec | ⚠️ 仅可编译期常量形态；非常量 `E0704` | C00:109；N02:106、346-353 | S31 |
| 视图 | ❌ `E0203`；static 分流亦 `E0704` | 非 Static Origin 不得驻留；全局仅限常量/shared，C00:109；C03:63-69 | — |
| gc U | ❌ `E0704` | 域对象禁全局根，必须 @tls，C00:109；N02:346-353 | S49 |
| handle T | ❌ `E0704` | 域绑定表索引，C00:109；N05:349-370 | — |
| arena T | ❌ `E0704` | 域私有且执行载体表索引，C00:109；N04:518-529、585-592 | — |
| shared(mode) T | ✅（满足模式 Send/Sync 前提） | 全局共享唯一通道，懒初始化、永不析构，C00:109；N02:106、346-353 | S31 |
| borrow T | ❌ `E0704`（视图/域绑定逃逸亦不可用） | guard !Send 且需析构，不是常量/shared，C00:109；N02:318、346-353 | — |

### 1.6 @tls static 引用者（9/9）

| 被持有 | 判定 | 依据 | 场景 |
| :--- | :--- | :--- | :--- |
| 栈值 T | ✅ | 域局部实例，C00:110；N02:346-353 | S32 |
| heap U | ✅ | 域结束按初始化逆序析构，C00:110；N03:583-593 | S32 |
| String / Vec | ✅ | 原生资源随域局部实例析构，C00:110；N03:583-593 | S32 |
| 视图 | ❌ `E0203` | 域局部静态比栈 Origin 长寿，C00:110；C03:63-69 | — |
| gc U | ✅ | 引用照计 rc，直接/复合根到域结束才撤销，C00:110；N03:197-220、583-593 | S33 |
| handle T | ✅ | 句柄表与 @tls 同域并随 Strand 迁移，C00:110；N05:349-356 | S34 |
| arena T | ❌ `E0704` | N04 明确 static/@tls 均禁止，C00:110；N04:518-529 | — |
| shared(mode) T | ✅ | SharedValue 可域局部持有，出口 strong_rc--，C00:110；N02:437-442 | S35 |
| borrow T | ❌（与 N05 冲突，D-4） | 本表禁止；N05 通用逃逸规则却未排除，须裁定，C00:110；N05:291-309、406 | S54 |

### 1.7 错误载荷引用者（9/9）

| 被持有 | 判定 | 依据 | 场景 |
| :--- | :--- | :--- | :--- |
| 栈值 T | ⚠️ 仅 `TrivialCopy ∧ Send` 且寄存器载荷 ≤8B，否则 `E0217` | C00:111；C04:74-88 | S36 |
| heap U | ❌ `E0217` | UniqueMove 非平凡；仅编译器管理的 ErrorNode 例外，C00:111；C04:80-88 | — |
| String / Vec | ⚠️ String/literal ✅ 进节点；Vec ❌ `E0217` | C00:111；C04:80-88 | S37 |
| 视图 | ❌ `E0203` | 冒泡后可能悬垂，C00:111；C04:83-87 | — |
| gc U（含 weak） | ❌ `E0217` | 域绑定 ¬Send 且非平凡/不计入节点例外，C00:111；C04:83-88；N02:318 | — |
| handle T | ❌ `E0217` | 虽 8B TrivialCopy 但 ¬Send，C00:111；N05:59-66 | S55 |
| arena T | ❌ `E0217` | 16B 超限且 ¬Send，C00:111；N04:81-83、527 | — |
| shared(mode) T | ❌ `E0217` | SharedValue 非 TrivialCopy，且不在字符串/parent 例外内，C00:111；C04:83-88 | — |
| borrow T | ❌ `E0217` | UniqueMove、!Send、需析构，C00:111；N05:224-229、257-259 | — |

**持有矩阵小计**：63/63 格；30 ✅ / 22 ❌ / 11 ⚠️。C00 行内规则与专卷大体一致，但 D-4 是实质冲突，D-5 表明“63 格全核对”不等于全部跨域拓扑已封闭。

---

## 2. next/00 §1.7.1 构造器组合矩阵：70 格逐格核对

本表只判“外层 × 直接内层”，不与第 1 节“具名字段/容器元素”混淆。N00:129-151 的总规则是直接引用构造器嵌套一律 `E0304`，泛型代入后 `E0305`。下表把源表的 🔬 明确列入缺陷，不将其伪装成已拍板规则。

### 2.1 heap / heap?（7/7）

| 直接内层 | 判定 | 依据 |
| :--- | :--- | :--- |
| 值类型 | ✅ | N00:134；C01:181；C02:61-69 |
| Vec / String | ✅（少见） | 容器是值，头部装盒，N00:134；N01:284-296 |
| str / []T | ❌ `E0203` | N00:134；C03:63-69 |
| dyn P | ✅ | heap dyn UniqueMove + vtable 精确析构，N00:134；N01:132-175 |
| fn | ✅ | heap fn 自包含捕获，N00:134、354-365 |
| 另一引用构造器 | ❌ `E0304` | N00:129、134、146-151 |
| T? | ⚠️ `W0301`；确需装箱写 `heap (T?)` | N00:115-120、134；C01:167-181 |

### 2.2 gc / gc?（7/7）

| 直接内层 | 判定 | 依据 |
| :--- | :--- | :--- |
| 值类型 | ✅ | N00:135；内层须可追踪，N00:145；N03:461-480 |
| Vec / String | ✅ | N00:135；N01:284-296；N03:471-480 |
| str / []T | ❌ `E0203`；若从 gc 对象取视图另 `E0215` | N00:135；C03:63-69；N03:484-532 |
| dyn P | ✅ | gc dyn SharedValue、强引用，N00:135；N01:167-175 |
| fn | ✅ | gc fn 托管捕获及计数，N00:135、326-365 |
| 另一引用构造器 | ❌ `E0304` | N00:129、135、146-151 |
| T? | ⚠️ `W0301`；`gc? T` 才是可空引用 | N00:115-120、135；C00:155-168 |

### 2.3 gc(weak)（7/7）

| 直接内层 | 判定 | 依据 |
| :--- | :--- | :--- |
| 值类型 | ✅（仅 `.weak()` 产物） | N00:136；N03:332-380 |
| Vec / String | ✅（同样只经 strong.weak） | N00:136；N03:360-364 |
| str / []T | ❌ `E0203` | 弱引用不拥有源，不能延长视图寿命；N00:136；C03:63-69 |
| dyn P | ❌ `E0304` | N00:136；N01:175 明确无 gc(weak) dyn |
| fn | ❌ `E0304` | fn 仅 heap/gc，N00:129、136 |
| 另一引用构造器 | ❌ `E0304` | N00:129、136 |
| T? | ⚠️（码面漂移见 D-8） | N00:136；可空弱引用编码属实现，N03:336-339；C00:163 |

### 2.4 raw（7/7；阶段 4 边界）

| 直接内层 | 判定 | 依据 |
| :--- | :--- | :--- |
| 值类型 | ⚠️ 仅 C 布局/FFI 担保 | N00:137；C00:78、118；C04:249；可空不在本包推演 |
| Vec / String | ❌（无专码，D-2） | N00:137 明确拒绝；raw 仅 C 布局，C00:31、78 |
| str / []T | ❌ `E0203`（并有 D-2 的 C 布局诊断缺口） | N00:137；视图不能借 raw 获得所有权/寿命，C03:63-69 |
| dyn P | ❌（无专码，D-2） | N00:137；dyn 三态不含 raw，N01:167-175 |
| fn | ⚠️ 阶段 4 未决（D-1；源格 🔬） | N00:137 明写“C 函数指针另议”；计划 §2.2 排除，不能在本包捏造 ✅/❌ |
| 另一引用构造器 | ❌ `E0304` | N00:129、137 |
| T? | ⚠️ 阶段 4 未决（D-1；源格 🔬） | N00:137 与 C00:78、224 均称可空表示未定；计划明确不推演 |

### 2.5 arena / arena('a)（7/7）

| 直接内层 | 判定 | 依据 |
| :--- | :--- | :--- |
| 值类型 | ✅（须 ArenaStorable；非平凡只读；源表漏条件，D-6） | N00:138；N04:93-98、324-340、531-546 |
| Vec / String | ⚠️ Vec ✅ 冻结；String ❌ `E0327`（D-3） | N00:138 与 C00:108、N04:535-546、604-608 冲突 |
| str / []T | ⚠️ 仅 `arena str` 特例 ✅；其余视图 ❌ `E0203`；`arena []T` 仍是未落地候选 | N00:138；N04:556-581；C03:63-69 |
| dyn P | ❌ `E0304` | N00:138；N01:175 |
| fn | ❌ `E0304` | fn 仅 heap/gc，N00:129、138；arena fn 未落地 |
| 另一引用构造器 | ❌ `E0304` | N00:129、138 |
| T? | ⚠️ 装箱 Option 为 `W0301`；不带品牌 `arena? T` 为 `E0331`；品牌可空写 `arena('a)? T` | N00:118-120、138；N04:276-320 |

### 2.6 arena(mut) / arena(mut, 'a)（7/7）

| 直接内层 | 判定 | 依据 |
| :--- | :--- | :--- |
| 值类型 | ⚠️ 仅 `TrivialCopy ∧ ¬IsView`，否则 `E0323` | N00:139；N04:324-340 |
| Vec / String | ❌ `E0323` | N00:139；N04:324-340 |
| str / []T | ❌ `E0323`（arena(mut) str 明文拒绝；视图本身也排除） | N00:139；N04:328-339、577 |
| dyn P | ❌ `E0304` | N00:139；N01:175 |
| fn | ❌ `E0304` | N00:129、139 |
| 另一引用构造器 | ❌ `E0304` | N00:129、139 |
| T? | ⚠️ `W0301`，且代入后仍须满足 E0323 | N00:119、139、145-150 |

### 2.7 handle（7/7）

| 直接内层 | 判定 | 依据 |
| :--- | :--- | :--- |
| 值类型 | ✅ | N00:140；N05:98-126 |
| Vec / String | ✅ | 句柄表拥有整个载荷对象，N00:140；N05:113-114、128-140 |
| str / []T | ❌ `E0203` | 句柄对象可长于视图 Origin，N00:140；C03:63-69 |
| dyn P | ❌ `E0304` | N00:140；N01:175 |
| fn | ❌ `E0304` | fn 仅 heap/gc，N00:129、140 |
| 另一引用构造器 | ❌ `E0304` | N00:129、140；具名 NodeRef 字段可替代 |
| T? | ⚠️ 装箱 Option 为 `W0301`；`handle? T` 为 `E0301` | N00:115-120、140；N05:59-77 |

### 2.8 borrow / borrow(mut)（7/7）

| 直接内层 | 判定 | 依据 |
| :--- | :--- | :--- |
| 值类型 | ✅（仅 get/get_mut 或 rcheck 产生；rcheck 只读） | N00:141；N05:160-176、271-289 |
| Vec / String | ✅（同上；借用容器而非拥有） | N00:141；N05:224-255 |
| str / []T | ❌ `E0203` | guard 可逃逸但不能把无所有权的视图变成可长寿命持有，N00:141；C03:63-69 |
| dyn P | ❌ `E0304` | N00:141；N01:175 |
| fn | ❌ `E0304` | fn 仅 heap/gc，N00:129、141 |
| 另一引用构造器 | ❌ `E0304` | N00:129、141 |
| T? | ❌（无码/无理由，D-9） | N00:141；现有 E0304、E0326 均不覆盖可空 guard |

### 2.9 shared(m)（7/7）

| 直接内层 | 判定 | 依据 |
| :--- | :--- | :--- |
| 值类型 | ✅（按模式须 Send 或 Send∧Sync，否则 `E0704`；atomic 另限标量） | N00:142、145；N02:312-340 |
| Vec / String | ✅（同左，容器按元素归纳） | N00:142；N02:316-325 |
| str / []T | ❌ `E0704` | 视图 ¬Send∧¬Sync，N00:142；N02:305-318 |
| dyn P | ❌ `E0304` | N00:142；N01:175；可经具名字段 heap dyn |
| fn | ❌ `E0304` | N00:129、142 |
| 另一引用构造器 | ❌ `E0304` | N00:129、142 |
| T? | ✅（锁保护可空槽位，但 Option 载荷仍须满足模式 Send/Sync） | N00:142；N02:321-324、417-428 |

### 2.10 shared(m, weak)（7/7）

| 直接内层 | 判定 | 依据 |
| :--- | :--- | :--- |
| 值类型 | ✅（仅 `.weak()` 产生；载荷前提同 shared(m)） | N00:143；N02:444-457 |
| Vec / String | ✅（同左） | N00:143；N02:444-457 |
| str / []T | ❌ `E0704` | N00:143；N02:305-324 |
| dyn P | ❌ `E0304` | N00:143；N01:175 |
| fn | ❌ `E0304` | N00:129、143 |
| 另一引用构造器 | ❌ `E0304` | N00:129、143 |
| T? | ✅（载荷前提不变；升级失败的可空引用是 `shared(m)? T`，不是内层 Option） | N00:143；N02:448-457 |

**构造器矩阵小计**：70/70 格；21 ✅ / 37 ❌ / 12 ⚠️。其中 2 个 ⚠️ 是 D-1 的阶段 4 未决，不是已裁定“合法但须申明”。除 D-2、D-3、D-6、D-8、D-9 外，直接嵌套拒绝与具名字段组合许可之间没有发现把同一语法形态同时放行/拒绝的情况。

### 2.11 两矩阵一致性总判定

1. **直接嵌套 vs 具名组合**：`heap gc T`、`gc heap T`、`handle gc T`、`shared handle T` 均应由 N00 `E0304` 拒绝；改写成具名 `struct Ref { ... }` 后，分别按 C00 的字段规则、N03 的计数/根、N05 的载荷规则和 N02 的 Send/Sync 判定。两层不矛盾。
2. **实质不一致**：arena × String（D-3）是同一“arena 直接承载 String”在 N00 与 C00/N04 间的正反冲突；arena × 一般值类型（D-6）则是 N00 漏前置条件。
3. **持有矩阵覆盖不足**：handle 载荷含 gc、shared 载荷含原生值、gc(weak) 入原生字段都不能在第 1 表找到对应行/列，只能依专卷补全（D-5）。场景 S38～S42 专门核验这些缺口。
4. **跨域 Send 不是持有许可**：栈/heap/gc/@tls 可以在同域持有 !Send 值；一旦整个聚合跨域，N02:302-340 的结构归纳重新否决。两个矩阵的 ✅ 不能被理解为可跨线程发送。
5. **准出结论**：D-1 的两格使“无 🔬”门禁客观未满足；D-3、D-4 使“同一组合结论一致”未满足，故不能给出 W3 通过结论。

---

## 3. 跨域组合场景（66 个）

每个场景均按“片段 → 逐语句状态 → 条文 → 结论”记录。未写出的无关根、计数和局部量不纳入状态。反例在静态拒绝点停止，不进入运行态。

### S01　栈绑定持内联值

```jenny fragment
val p = Point { x: 1, y: 2 }
val q: Point = p
use(q)
```

- `val p`：Point 为 TrivialCopy，σ 不适用，根为空。
- `val q = p`：按位复制，p/q 独立，无计数、无释放义务。
- `use(q)`：默认只读借用只在调用期成立。

**条文**：C00:73-81、105；C02:16-31。**结论**：✅；没有跨对象所有权，故无 UAF/双释路径。

### S02　栈绑定持 heap

```jenny fragment
val p = new heap Node { value: 1 }
val q: heap Node = own p
use(q)
```

- `p` 创建：σ(p)=Alive，唯一堆壳所有者。
- `own p`：σ(p)=Moved、旧槽置 NULL，σ(q)=Alive；所有权净零转移。
- `use(q)`：只读借用，q 保持 Alive。

**条文**：C00:19、105；C02:49-69。**结论**：✅；旧主出口跳过，恰好一次释放。

### S03　栈绑定持 String / Vec

```jenny fragment
val s: String = String.from_str("abc")
val t: String = s
val v: Vec<String> = Vec.new()
v.push(own t)
```

- `s`：σ(s)=Alive；若为 RC 母串，rc=1。
- `t = s`：SharedValue retain，rc+1，s/t 均 Alive。
- `push(own t)`：σ(t)=Moved，Vec 获得元素；v=Alive，s 仍持一份。
- 出口：v 先析构其元素，s 后 release；每条引用恰好减一次。

**条文**：C00:79-80、105；C01:80-86、107-124。**结论**：✅；复制与移动分流闭合。

### S04　栈绑定持同帧视图

```jenny fragment
val s: String = String.from_str("abc")
val v: str = s.as_str()
use(v)
```

- `s`：Alive。
- `v`：IsView，Origin(v)={s}，σ(s)=FrozenByView(v)。
- `use(v)`：s 保持冻结至 v 的 Live 结束；出口先结束 Live，再析构 s。

**条文**：C00:105、113-115；C03:48-78。**结论**：✅；源在整个视图活跃期不可 own/mut/覆写。

### S05　栈绑定持 gc

```jenny fragment
val n = new gc Node { value: 1 }
val m: gc Node = n
drop m
```

- `n`：rc(n)=1，roots={n 影子槽}，σ(n)=Alive。
- `m=n`：rc=2，roots={n,m}，两者 Alive。
- `drop m`：σ(m)=Moved、摘 m 根，rc=1；n 仍Alive。

**条文**：C00:105、120-124；N03:98-110、170-195、259-275。**结论**：✅；最后强引用仍存在，不提前析构。

### S06　栈绑定持 handle

```jenny fragment
val h: handle Session = new handle own session
val h2: handle Session = h
use(h2)
```

- `new handle`：表项 `{ptr,gen,type_id,borrow=0}` 拥有 session；h 为 TrivialCopy。
- `h2=h`：仅复制 `{idx,gen}`，不计数、不新增对象所有者。
- `use(h2)`：不隐式访问 pointee；若要访问必须 get 并产生 guard。

**条文**：C00:84、105；N05:59-77、98-126。**结论**：✅；句柄绑定死亡不失效对象，只有 invalidate 回收。

### S07　栈绑定持 arena 指针

```jenny fragment
var a: BumpArena = BumpArena.new(4096)
val n = new arena(mut a) Node { value: 1 }
val k: i64 = n.get()?.value
```

- `a`：σ(a)=Alive，表项 gen=g、borrow=0。
- `n`：`{idx,g,obj}`，TrivialCopy；局部持有不需 @safe。
- `get()?`：校验 idx/gen，借用期间 borrow=1；读取结束 borrow=0。
- 出口：a 销毁 gen→g+1；无存活读者，释放块。

**条文**：C00:85、105；N04:195-209、276-320、355-373。**结论**：✅；检查与读者计数防止先查后用及提前释放。

### S08　栈绑定持 shared

```jenny fragment
val s: shared(mutex) Counter = new shared(mutex) Counter { n: 0 }
val t: shared(mutex) Counter = s
drop t
```

- `s`：strong_rc=1、weak_rc=0，σ(s)=Alive。
- `t=s`：原子 strong_rc=2，t Alive。
- `drop t`：strong_rc=1；s 仍拥有载荷，不析构 Counter。

**条文**：C00:90、105；N02:357-360、437-442。**结论**：✅；原子计数与锁分别保护寿命和可变状态。

### S09　栈绑定持 borrow guard

```jenny fragment
val g: borrow Session = h.get()?
val g2: borrow Session = own g
drop g2
```

- `h.get()?`：表项 borrow:0→1，g Alive。
- `own g`：σ(g)=Moved、g2 Alive，计数仍 1，无中间解锁。
- `drop g2`：g2 Moved，borrow:1→0；出口不再解锁。

**条文**：C00:88、105；N05:224-255。**结论**：✅；guard 的所有权确定性覆盖全部出口，恰好一次解锁。

### S10　heap 对象持内联值

```jenny fragment
val p = new heap Pair { left: 1, right: 2 }
drop p
```

- 创建：Pair 内联于堆载荷，p Alive。
- `drop p`：Pair 无字段资源，随后释放堆壳；p Moved。

**条文**：C00:106；C02:139-165。**结论**：✅；内联值不形成额外寿命边。

### S11　heap 对象持 heap 对象

```jenny fragment
val child = new heap Node { value: 1 }
val parent = new heap Parent { child: own child }
drop parent
```

- `child`：Alive、唯一所有者。
- 构造 parent：child Moved，parent Alive，嵌套原生树建立。
- `drop parent`：先析构 child 的 pointee/壳，再释放 parent 壳；各一次。

**条文**：C00:106；C02:139-165。**结论**：✅；这是具名字段组合，不是被 E0304 禁止的 `heap heap Node` 类型。

### S12　heap 对象持 String / Vec

```jenny fragment
val d = new heap Document {
    title: String.from_str("x"),
    items: Vec.new()
}
drop d
```

- 构造：临时 String/Vec 移入字段，无隐式额外 retain；d Alive。
- `drop d`：字段逆序析构，Vec 缓冲和 String RC 各按自身规则释放，再释放 d 壳。

**条文**：C00:106；C02:61-69、139-165；N01:284-296。**结论**：✅；容器头部在 Document 内，缓冲区仍归原生容器。

### S13　heap 对象持 gc

```jenny fragment
val n = new gc Node { value: 1 }
val b = new heap NodeRef { node: n }
drop b
```

- `n`：rc=1，roots={n}。
- `b`：字段复制强引用，rc=2；b 是含 gc 的复合根，roots={n,b→node}。
- `drop b`：先摘 b 根并 release 字段，rc=1；n 词法根仍存活。

**条文**：C00:106、120-124；N03:197-220、461-480。**结论**：✅；heap 壳不冒充 gc 对象，trace_fn 以自定义工作项穿透。

### S14　heap 对象持 handle

```jenny fragment
val b = new heap SessionRef { session: h }
drop b
```

- `b`：只复制 handle 的 idx/gen，表项 borrow 不变。
- `drop b`：handle 字段无析构，不 invalidate，不释放 Session；仅释放 b。

**条文**：C00:106；N05:59-66。**结论**：✅；无隐藏所有权或双重失效。

### S15　heap 对象持 arena 指针（申明逃逸）

```jenny fragment
@safe("Document 不晚于 arena 使用；所有访问经 get 检查失效")
fn pack(own a: BumpArena, n: arena Node) -> heap Document {
    return new heap Document { arena: own a, root: n }
}
```

- 入口：n 为外部域的胖指针；a/n 均存活。
- 构造：a Moved 到 Document，n 复制；返回形成堆驻留逃逸，@safe 覆盖申明义务。
- 使用：必须 `doc.root.get()?`；域销毁后得 Invalid，而非解引用旧 obj。
- 析构：root 平凡无动作，arena 所有者销毁其域。

**条文**：C00:106；N04:422-484、518-529。**结论**：✅（⚠️ 申明）；安全来自代际检查，不来自 @safe 的文字断言。

### S16　heap 对象持 shared

```jenny fragment
val b = new heap SharedRef { counter: s }
drop b
```

- `b`：shared 字段 retain，strong_rc+1；b Alive。
- `drop b`：字段 release，strong_rc-1；其他 shared 所有者不受影响。

**条文**：C00:106；N02:357-360、437-442。**结论**：✅；shared 的原子计数可安全位于原生对象字段。

### S17　heap 对象持 guard

```jenny fragment
@safe("holder 析构先于对应 invalidate")
fn box_guard(own g: borrow Session) -> heap GuardBox {
    return new heap GuardBox { guard: own g }
}
```

- 入口前：get 已使 borrow+1，g Alive。
- 构造/返回：g 只易主，计数不变；堆驻留逃逸由 @safe 申明。
- GuardBox 析构：guard 合成析构，borrow-1；之后 invalidate 才能成功。

**条文**：C00:106；N05:231-255、291-309。**结论**：✅（⚠️ 申明）；不形成环时寿命确定，环风险另属 RISK-1。

### S18　gc 对象持内联值

```jenny fragment
val n = new gc Node { value: 7 }
drop n
```

- 创建：rc=1、roots={n}，value 内联。
- `drop n`：rc=0，立即合成析构、DEAD、入 pending_free；内联值无独立释放。

**条文**：C00:107；N03:259-309。**结论**：✅；无环时最后强引用消失即析构。

### S19　gc 对象持 heap

```jenny fragment
val p = new heap Node { value: 1 }
val g = new gc NativeBox { payload: own p }
drop g
```

- `p` 移入：p Moved；g rc=1，g 的 trace/detach 描述包含原生盒路径。
- `drop g`：g rc=0；合成析构释放 heap payload，再处理 g 尸体。
- 若进入后备追踪：heap 盒经显式工作栈穿透，不把 malloc 地址当 JnGcHeader。

**条文**：C00:107；N03:461-480、569-581。**结论**：✅；独占原生 teardown 与 gc 强边拆分清晰。

### S20　gc 对象持 String / Vec

```jenny fragment
val d = new gc Document {
    title: String.from_str("x"),
    children: Vec.new()
}
drop d
```

- `d`：rc=1；String 母串 RC 与 d.rc 独立，Vec 缓冲在原生堆。
- `drop d`：d.rc=0，字段合成析构释放 Vec 缓冲、release String，再处理 d。

**条文**：C00:107；N01:284-296；N03:471-480。**结论**：✅；String 不进 trace_fn，Vec 仅按元素是否含 gc 穿透。

### S21　gc 对象持 gc（含环）

```jenny fragment
val a = new gc Link { next: null }
val b = new gc Link { next: a }
a.next = b
drop a
drop b
```

- 创建 a：a.rc=1；创建 b 持 a：a.rc=2、b.rc=1。
- `a.next=b`：先 retain b（b.rc=2），写入，release 旧 null；形成 a↔b 环。
- 两次 drop：词法根逐一摘除，a.rc=1、b.rc=1；对象不可达但计数不归零。
- 后备追踪：根不可达，W={a,b}；弱项失效、白内边只清槽不计数、原生 teardown、DEAD。

**条文**：C00:107、120-124；N03:98-110、259-275、433-446。**结论**：✅；环不靠 RC 假装立即释放，而由 D-a 回收。

### S22　gc 对象持 handle

```jenny fragment
val g = new gc SessionRef { session: h }
drop g
```

- `g`：rc=1；handle 字段仅为 idx/gen，不是 gc 强边。
- `drop g`：g.rc=0，handle 字段无析构；Session 仍由句柄表拥有。

**条文**：C00:107；N05:59-66；N03:461-480。**结论**：✅；不会把 handle 的 ptr 误当 gc 指针追踪。

### S23　gc 对象持 arena 指针

```jenny fragment
@safe("gc 对象访问 arena 字段前均检查；可接受域先死亡返回 Invalid")
fn managed_node(n: arena Node) -> gc ArenaRef {
    return new gc ArenaRef { node: n }
}
```

- 构造：arena 指针按位复制；gc.rc=1；arena 不进 trace/detach。
- 域先销毁：arena 表 gen++；gc 对象仍可存活，但 `node.get()?` 返回 Invalid。
- gc 先销毁：arena 字段无析构，不改变域或其读者计数。

**条文**：C00:107；N04:518-529、600-602。**结论**：✅（⚠️ 申明）；两域死亡顺序不妨碍内存安全。

### S24　gc 对象持 shared

```jenny fragment
val g = new gc SharedRef { counter: s }
drop g
```

- 构造：shared strong_rc 原子 +1，g.rc=1；两套计数独立。
- `drop g`：g.rc=0 后字段 shared release；若还有其他 strong 引用，载荷不死。

**条文**：C00:107；N02:357-360；N03:259-275。**结论**：✅；同域 gc 可持可跨线程 shared，但反向 shared 载荷持 gc 被 Send 拒绝（S48）。

### S25　gc 对象持 guard

```jenny fragment
@safe("不在 guard 与句柄/gc 图之间构造计数环")
fn managed_guard(own g: borrow Session) -> gc GuardRef {
    return new gc GuardRef { guard: own g }
}
```

- 构造：guard 易主，根对象 borrow 计数不变；gc.rc=1。
- gc 正常归零：guard 字段析构，borrow-1。
- 若 guard 指回的图形成环：RC/借用计数可能不归零；现行只承诺域结束轻微级泄漏处置，不在本场景宣称回收。

**条文**：C00:107；N05:231-255、291-309、398-406；N03:583-593。**结论**：✅（⚠️ 申明，无环前提）；RISK-1 的结构性问题不由本包掩盖。

### S26　Arena 对象持平凡值并写回

```jenny fragment
var a: BumpArena = BumpArena.new(4096)
val n: arena(mut) Node = new arena(mut a) Node { value: 1 }
n.get_mut()?.value = 2
```

- `a`：Alive，arena 表项 gen=g、borrow=0。
- `n`：Node 为 TrivialCopy 且非视图，结果是 `arena(mut) Node`；对象无个体析构。
- `get_mut()?`：先校验 idx/gen，再写 value；平凡对象不取视图，写时不查读者计数。
- 出口：a 销毁，gen++，无存活读者即批量释放块。

**条文**：C00:108；N04:93-98、276-340、531-546。**结论**：✅；满足 `ArenaStorable` 与 `arena(mut)` 的平凡类型前提，不存在漏析构。

### S27　Arena 冻结 Vec

```jenny fragment
var a: BumpArena = BumpArena.new(4096)
val v: Vec<arena Node> = Vec.new()
v.push(new arena(mut a) Node { value: 1 })
val frozen: arena Vec<arena Node> = new arena(mut a) own v
```

- `v`：Alive，元素是 TrivialCopy arena 指针，元素本身满足 ArenaStorable。
- `push(临时 arena 值)`：复制 idx/gen/obj，不改变任何逐对象计数。
- 冻结：σ(v)=Moved；元素搬入 arena 内恰好大小的缓冲区，原原生堆缓冲释放；frozen 只读。
- 出口：frozen 无单独析构，缓冲区随 a 的块释放。

**条文**：C00:108；N04:535-546、604-608。**结论**：✅；只覆盖 Vec，不能外推为 String 也可入 arena（S47）。

### S28　Arena 对象持长寿 str 视图

```jenny fragment
var a: BumpArena = BumpArena.new(4096)
val text: arena str = new arena(mut a) str { "static" }
val snap: arena Snapshot = new arena(mut a) Snapshot { text: "static" }
use(snap.get()?.text)
use(text.get()?)
```

- `text`：arena 字符串字节复制进域，是 24B 非视图 arena 切片；`text.get()?` 派生的 str 持读者计数。
- `snap`：Snapshot 的 str 字段 Origin={Static}，源比 arena 长寿，满足 ArenaStorable 的视图基例。
- `snap.get()?`：检查 snap 所属域；派生只读借用期间 borrow+1。
- `use` 结束：派生借用死亡，borrow-1；a 销毁不会留下指向已释放块的合法视图。

**条文**：C00:108、113-115；N04:541-546、556-581；C03:48-69。**结论**：✅（⚠️ 寿命条件）；arena str 覆盖构造器特例；若 Snapshot.text 指向将在域前死亡的栈局部，则 `E0203`。

### S29　Arena 对象持 handle

```jenny fragment
var a: BumpArena = BumpArena.new(4096)
val r: arena(mut) SessionRef = new arena(mut a) SessionRef { session: h }
val g: borrow Session = r.get()?.session.get()?
drop g
```

- `r`：SessionRef 仅含 TrivialCopy handle，故可写 arena(mut) 形态成立。
- 第一个 `get()?`：校验 arena；按平凡值复制 SessionRef，不留下 arena 借用。
- 第二个 `get()?`：句柄表 borrow:0→1，g Alive。
- `drop g`：borrow→0；a 后续销毁不影响句柄表中的 Session。

**条文**：C00:108；N04:324-340、543-546；N05:160-176。**结论**：✅；arena 域销毁不触及 handle 对象，两个代际机制互不混淆。

### S30　Arena 对象持另一 arena 指针

```jenny fragment
var a: BumpArena = BumpArena.new(4096)
var b: BumpArena = BumpArena.new(4096)
val target: arena(mut) Link = new arena(mut b) Link { next: null }
val source: arena(mut) Link = new arena(mut a) Link { next: target }
drop b
```

- 两个域分别有表项 gen=ga/gb；target/source 是独立胖指针。
- `source.next=target` 在构造时只复制引用值，不形成所有权或计数边。
- `drop b`：gb++，target 失效；source 及其 next 仍是可存储位模式，但 `source.get()?.next.get()?` 返回 ArenaError.Invalid。
- `a` 最后销毁，不访问 b 已释放的对象内存。

**条文**：C00:108；N04:195-209、528-540。**结论**：✅；跨 arena 先序静态禁令已废止，代际检查兜底。

### S31　全局 static 持常量与 shared

```jenny fragment
static LIMIT: i64 = 64
static NAME: String = "global"
static CONFIG: shared Config = new shared Config { workers: 4 }
use(CONFIG)
```

- `LIMIT`：编译期常量，无析构。
- `NAME`：字面量态常量，无数值 RC 生命周期义务。
- `CONFIG`：Config 须 Send∧Sync；首次访问经 OsOnce 懒初始化，strong_rc≥1。
- `use(CONFIG)`：只读共享合法；全局 static 永不析构，CONFIG 的 T.drop 不在进程收尾执行。

**条文**：C00:109；N00:190-193；N02:106、312-353。**结论**：✅（⚠️ 仅限常量/shared）；非常量 heap、gc、handle、arena 均不能套用本例。

### S32　@tls static 持原生值、heap、String

```jenny fragment
@tls static LOCAL_LIMIT: i64 = 64
@tls static LOCAL_NODE: heap Node = new heap Node { value: 1 }
@tls static LOCAL_TEXT: String = String.from_str("tls")
use(LOCAL_TEXT)
```

- 首次初始化：三个值均属当前 JnGcHeapDomain 的域局部实例；无 gc 强边，不需 gc 复合根。
- `use`：同域只读访问，LOCAL_NODE 唯一所有权未移动。
- 域结束：按初始化逆序析构 TEXT、NODE、LIMIT；heap 壳与 String RC 各释放一次。

**条文**：C00:110；N02:346-353；N03:583-593。**结论**：✅；@tls 提供的是域局部寿命，不是全局共享根。

### S33　@tls static 持 gc

```jenny fragment
@tls static CURRENT: gc Node = new gc Node { value: 1 }
val local: gc Node = CURRENT
drop local
```

- 初始化：CURRENT.rc=1，并登记为直接根/相应复合根。
- `local=CURRENT`：rc=2，local 影子槽入 roots。
- `drop local`：rc=1，CURRENT 仍保活。
- 域结束：先析构 @tls 并 rc--，随后撤销根；若没有其他强边则立即析构，否则进入后续清扫规则。

**条文**：C00:110；N03:197-220、583-593。**结论**：✅；没有 IMMORTAL 计数例外，域结束顺序明确。

### S34　@tls static 持 handle

```jenny fragment
@tls static SESSION: handle Session = new handle own make_session()
val g: borrow Session = SESSION.get()?
drop g
```

- 初始化：当前域统一句柄表占用一项，SESSION 保存 idx/gen；@tls 本身不拥有 Session。
- `get()?`：表项 borrow+1，g Alive。
- `drop g`：borrow-1；域结束句柄表按 Destroying 协议 gen++、析构并释放无 guard 的载荷。

**条文**：C00:110；N05:128-176、349-356；N03:583-593。**结论**：✅；handle 表与 @tls 同域迁移，无跨域表索引。

### S35　@tls static 持 shared

```jenny fragment
@tls static COUNTER: shared(mutex) Counter = new shared(mutex) Counter { n: 0 }
val local: shared(mutex) Counter = COUNTER
drop local
```

- 初始化：COUNTER strong_rc=1，σ 上为域局部 SharedValue。
- `local=COUNTER`：原子 strong_rc=2。
- `drop local`：strong_rc=1；域结束再释放 COUNTER 的 strong 引用，归零时析构载荷。

**条文**：C00:110；N02:346-353、437-442；N03:583-593。**结论**：✅；@tls 的域局部性不要求 shared 载荷变成 !Send。

### S36　错误载荷持平凡标量

```jenny fragment
pub error CompileError {
    Bad(i64),
}

fn fail() -> void ! CompileError {
    raise CompileError.Bad(7)
}
```

- 声明：i64 为 TrivialCopy∧Send，载荷 8B，满足 Tier-1。
- `raise`：7 按位装入 `{code,payload}`，无节点分配、无 σ 资源状态。
- 跨域错误传递：按值复制，不携带域指针。

**条文**：C00:111；C04:64-88；N02:80-86。**结论**：✅（⚠️ 平凡值/尺寸条件）；错误冒泡不产生寿命边。

### S37　错误载荷持 String 节点字段

```jenny fragment
pub error ConfigError {
    Missing { key: String },
}

fn missing(key: String) -> void ! ConfigError {
    raise ConfigError.Missing { key: key }
}
```

- 声明：String 是明确的节点字段例外，不走普通寄存器载荷的 TrivialCopy 限制。
- `raise`：分配 heap ErrorNode，key retain 后存节点；错误值是 UniqueMove 节点形态。
- 错误值 own 冒泡：节点所有权随之易主；最终 drop_payload_fn release key 并释放节点壳。

**条文**：C00:111；C04:74-99。**结论**：✅；编译器管理的 ErrorNode 是 heap 禁令的显式例外，不开放用户 heap 载荷。

### S38　handle 载荷含 gc

```jenny fragment
val n = new gc Node { value: 1 }
val h: handle NodeRef = new handle NodeRef { node: n }
h.invalidate()?
```

- `n`：rc=1，roots={n}。
- `new handle`：NodeRef 进入表项，n.rc=2；整表作为复合根，按 type_id 找到 NodeRef.trace_fn。
- `invalidate()?`：borrow=0 校验通过，gen++；析构 NodeRef 时 release n，rc=1；随后释放载荷并清表项。
- `n` 词法根仍存活，故不提前析构。

**条文**：N03:197-220、259-275；N05:128-140、385-406。**结论**：✅；W8 移交的句柄表根覆盖成立，但 C00 矩阵缺此行（D-5）。

### S39　handle 载荷含 arena 指针

```jenny fragment
@safe("句柄载荷只保存可失效 arena 引用；访问总是 get")
fn register_node(n: arena Node) -> handle ArenaRef {
    return new handle ArenaRef { node: n }
}
```

- 构造：arena 指针按位复制进独立载荷；不是 gc 强边，无需 trace。
- 返回 handle：属于长寿命存储，@safe 覆盖 arena 逃逸申明。
- arena 域销毁：载荷仍可存在，`get()` 得 Invalid；`h.invalidate()` 只释放 ArenaRef，不销毁 arena。

**条文**：N04:422-446、518-529；N05:128-140。**结论**：✅（⚠️ 申明）；失效检测不读取已释放 arena 块。

### S40　shared 载荷含原生 heap

```jenny fragment
val b = NativeBox { payload: new heap Node { value: 1 } }
val s: shared NativeBox = new shared own b
drop s
```

- `b`：NativeBox 拥有 heap Node；若 Node 全字段 Send，则 NativeBox Send。
- `new shared own b`：b Moved，载荷进入 shared 块；strong_rc=1。
- `drop s`：若为最后强引用，先析构 NativeBox 及其 heap 字段，再在 weak_rc=0 时释放整块。

**条文**：N02:309-325、357-360、437-442；C02:61-69。**结论**：✅；跨域的是整个 Send 值的 own 移交，不是原生↔托管转换。

### S41　shared 载荷含 String

```jenny fragment
val text: String = String.from_str("shared")
val s: shared String = new shared own text
val t: shared String = s
drop s
drop t
```

- `text` 移入 shared：σ(text)=Moved；String 自身 Send∧Sync，默认 readonly 前提成立。
- `t=s`：shared strong_rc+1；String 母串 RC 不因 shared 句柄复制而重复变化。
- 两次 drop：strong_rc 2→1→0；最后强引用消失才 release String 载荷。

**条文**：N02:309-325、357-360、437-457；C01:107-124。**结论**：✅；两层 RC 的所有者位置不同，释放顺序闭合。

### S42　heap 对象持 gc(weak)

```jenny fragment
val n = new gc Node { value: 1 }
val w: gc(weak) Node = n.weak()
val b = new heap WeakRef { observer: w }
drop n
```

- `n.weak()`：n.rc 仍为 1，建立/复用弱侧表项，w={entry_idx,gen}。
- `b`：只保存弱值；n.rc 不变，b 不满足 GcTrace，不登记复合根。
- `drop n`：rc=0，弱表项 gen++、obj_ptr=NULL，n 进入析构。
- 此后 `b.observer.upgrade()` 得 null；不会因 b 存活而误标 n。

**条文**：N03:197-220、332-380、461-480。**结论**：✅；弱边不计数不追踪，但 C00 没有 gc(weak) 列（D-5）。

### S43　直接引用构造器嵌套

```jenny fragment
fn bad(x: heap gc Node) -> void {
    return
}
```

- 类型检查在 `heap gc Node` 处报 `E0304_NESTED_REF_CTOR`。
- 不生成 σ、rc 或根状态；不能用“堆字段可持 gc”为直接嵌套辩护。

**条文**：N00:125-151；C00:99-118。**结论**：❌；最小修复是 `struct NodeRef { node: gc Node }` 后再使用 `heap NodeRef`。

### S44　泛型实例化产生直接嵌套

```jenny fragment
fn consume<T>(own x: heap T) -> void {
    drop x
}

fn caller(own p: heap Node) -> void {
    consume(own p)
}
```

- 定义处：`heap T` 派生“T 不得为引用构造器类型”的事实，定义本身可检查。
- 调用处：T:=heap Node，实例化签名成为 `heap heap Node`。
- 在关联类型归一化后、实例化点报 `E0305` 并附代入链；不发生 own 移交或 drop。

**条文**：N00:145-150；N01:215-250、274-281；C04:200-202。**结论**：❌；定义处通过不能替代实例化后复检。

### S45　handle 载荷为 Vec<gc Node>

```jenny fragment
val refs: Vec<gc Node> = Vec.new()
val copy: gc Node = n
refs.push(own copy)
val h: handle Vec<gc Node> = new handle own refs
h.invalidate()?
```

- `refs`：Alive；`copy=n` 使 n.rc+1，push(own copy) 将该引用移入元素，Vec 是 GcTrace 复合体。
- `new handle`：refs Moved，句柄表拥有 Vec；表根经 type_id 遍历活跃元素，n 仍可从表根到达。
- `invalidate()?`：gen++，Vec 逐元素 release，n.rc-1，再释放原生缓冲与载荷。

**条文**：N03:197-220、461-480；N05:128-140、403。**结论**：✅；白盒容器内部缓冲也被 trace_fn 覆盖，不只追踪 Vec 头部。

### S46　Arena 对象含 gc 字段

```jenny fragment
struct Ref {
    node: gc Node,
}

val r: arena Ref = new arena(mut a) Ref { node: g }
```

- `Ref` 含强 gc，不满足 `ArenaStorable`。
- 在 arena Ref 类型/构造检查报 `E0327`；不是直接嵌套，故不以 E0304 替代。
- 不执行构造，不产生“arena 销毁时是否 release gc”的未定义状态。

**条文**：C00:108；N04:93-98、531-546、600-602。**结论**：❌；arena 与 gc 解耦是结构禁令。

### S47　arena String：两表正反对撞

```jenny fragment
val text: String = String.from_str("x")
val s: arena String = new arena(mut a) own text
```

- N00:138 的“容器 Vec / String ✅”按字面放行。
- N04:535-546 要求 String `E0327`，因为 RC 母串需析构；C00:108 同判。
- 因规则冲突无法形成唯一合法状态；本报告按专卷细则记录拒绝，并登记 D-3，不自行改矩阵。

**条文**：N00:132-145；C00:108；N04:93-103、535-546。**结论**：❌（专卷依据）+ IW3/D-3 🟠；两矩阵一致性门禁未过。

### S48　shared 载荷含 gc

```jenny fragment
struct Ref {
    node: gc Node,
}

val r = Ref { node: g }
val s: shared Ref = new shared own r
```

- `Ref` 传递性含 gc，按 N02 的封闭判定为 ¬Send∧¬Sync。
- 默认 readonly shared 要求 Send(Ref)∧Sync(Ref)，在构造/静态执行点报 `E0704`。
- 不执行 new，不建立 shared strong_rc 或跨域引用。

**条文**：N00:142；N02:302-340；N03:139-158。**结论**：❌；与 S24 的“gc 对象在同域持 shared”方向不同，不能倒置许可。

### S49　全局 static 持 gc

```jenny fragment
static ROOT: gc Node = new gc Node { value: 1 }
```

- gc 是域绑定类型，ROOT 若全局共享会绕过所属 JnGcHeapDomain。
- static 分流报 `E0704`；应改为域局部 `@tls static`，不是补 @safe。

**条文**：C00:109；N02:342-353；N03:139-158。**结论**：❌；无全局 gc 根状态产生。

### S50　heap 对象持栈源视图

```jenny fragment
fn box_view(s: str) -> heap View {
    return new heap View { text: s }
}
```

- `s` 的 Origin 来自调用方，可能短于返回的 heap View。
- 构造即触及超寿命堆驻留，报 `E0203`；返回不发生。
- 即使当前实参恰好是静态文本，泛化到任意 str 的签名仍不能放行。

**条文**：C00:106、113-115；C03:61-69。**结论**：❌；视图不拥有，装盒不延长源寿命。

### S51　gc 对象持视图

```jenny fragment
fn managed_view(s: str) -> gc View {
    return new gc View { text: s }
}
```

- gc View 可能经多别名共享并超过 s 的源，报 `E0203`。
- 若 s 是由 gc 对象字段/容器创建的视图，则创建 s 时已另报 `E0215`。
- 不建立 gc.rc 或根，不用 RC 为视图底座“保活”。

**条文**：C00:107；N03:484-532；C03:61-69。**结论**：❌；地址稳定并不解决别名绕过冻结。

### S52　返回局部 arena 的产物

```jenny fragment
fn make() -> arena Node {
    var a: BumpArena = BumpArena.new(4096)
    return new arena(mut a) Node { name: "local" }
}
```

- 返回类型不带品牌；a 是当前函数局部且出口必然销毁。
- 在 return 报 `E0322_ARENA_REF_OUTLIVES_DOMAIN`，@safe 也不能放行。
- 不进入“先 gen++ 再返回失效指针”的运行态。

**条文**：N04:422-446。**结论**：❌；与一般“未申明逃逸警告”区分，这里是必然失效的硬错误。

### S53　未申明的外部 arena 指针返回

```jenny fragment
fn passthrough(n: arena Node) -> arena Node {
    return n
}
```

- n 的域不由当前函数局部拥有，不能证明必然失效。
- return 是不带品牌的逃逸点，默认产生结构化逃逸警告；添加带文字的 @safe 后才消警。
- 调用方仍须 get 检查；申明不把失效值变成有效值。

**条文**：N04:422-446；N05:291-309。**结论**：⚠️ 合法但须申明；与 S52 的 E0322 不混同。

### S54　@tls static 持 guard 的卷间冲突

```jenny fragment
@safe("域结束前归还 guard")
@tls static GUARD: borrow Session = SESSION.get()?
```

- C00:110 的 @tls × guard 格直接判 ❌。
- N05:291-309 对 return/更长寿结构只要求 @safe，N05:406 又明确把 @tls static 列为“没有限制进入”的位置。
- 因两卷结论相反，不推导初始化/析构状态；登记 D-4，待裁定后再确定 E0704、E0217 或逃逸警告中的适用诊断。

**条文**：C00:110；N05:291-309、385-406；N03:583-593。**结论**：IW3/D-4 🟠；不能把核心矩阵和专卷各取一半拼成合法路径。

### S55　handle 入错误载荷

```jenny fragment
pub error SessionError {
    Stale(handle Session),
}
```

- handle 虽为 8B TrivialCopy，但 ¬Send，不满足普通载荷的 `TrivialCopy ∧ Send`。
- 声明处报 `E0217_PAYLOAD_NOT_PLAIN`；handle 不是 String/literal/parent 节点例外。
- 不产生错误 ABI 节点，也不能借跨域错误传播绕过域边界。

**条文**：C00:111；C04:74-88；N05:59-66。**结论**：❌；应在错误中放业务 Session ID，句柄留在原域。

### S56　heap dyn 正例

```jenny fragment
val d: heap dyn Drawable = new heap Button { width: 3 }
drop d
```

- 构造：Button 在原生堆分配并隐式上擦除为 `{data_ptr,vtable_ptr}`；d 为 UniqueMove，非视图。
- `drop d`：经 vtable 的具体 `drop_and_dealloc` 析构 Button 并释放原生壳；d Moved。
- 若 Button 含 gc，vtable 的 trace_fn 负责穿透；不因擦除丢失追踪。

**条文**：N00:134；N01:132-188；N03:471-475。**结论**：✅；构造器矩阵的 heap × dyn 格有精确析构与追踪依据。

### S57　heap fn 正例

```jenny fragment
val k: i64 = 2
val f: heap fn(i64) -> i64 = new heap fn[copy k](x: i64) -> i64 {
    return x + k
}
drop f
```

- 捕获：k 为 TrivialCopy，环境按值保存 k，与外层解耦；无栈借用。
- `f`：heap fn UniqueMove，环境自包含，可长于当前调用帧。
- `drop f`：环境及其字段按 ABI 精确析构并释放；k 的外层绑定不受影响。

**条文**：N00:134、326-365；C03:98-100。**结论**：✅；只有无借用/自包含捕获能进入此逃逸轨道。

### S58　gc dyn 正例

```jenny fragment
val d: gc dyn Drawable = new gc Button { width: 3 }
val e: gc dyn Drawable = d
drop e
```

- 构造：gc Button 上擦除为 gc dyn，d.rc=1，d 的影子槽记录 data_ptr。
- `e=d`：SharedValue retain，rc=2，e 也进根。
- `drop e`：rc=1，d 仍保活；最终 d 释放后经对象头类型描述合成析构，而非误走 vtable 的 gc 计数协议。

**条文**：N00:135；N01:132-188；N03:54-71、98-110。**结论**：✅；gc dyn 是强 gc 引用，不是栈 dyn 视图。

### S59　gc fn 正例

```jenny fragment
val k: i64 = 2
val f: gc fn(i64) -> i64 = new gc fn[copy k](x: i64) -> i64 {
    return x + k
}
val g: gc fn(i64) -> i64 = f
drop g
```

- 构造：自包含捕获环境进入托管堆，f.rc=1并登记词法根。
- `g=f`：rc=2；两个绑定各有根/计数。
- `drop g`：rc=1；f 最后释放时才析构闭包环境。

**条文**：N00:135、326-365；N03:98-110。**结论**：✅；托管闭包不使用栈借用捕获，计数规则与普通 gc 一致。

### S60　gc(weak) 指向 Vec 正例

```jenny fragment
val w: gc(weak) Vec<i64> = numbers.weak()
drop numbers
val revived: gc? Vec<i64> = w.upgrade()
```

- `numbers.weak()`：numbers.rc 不变，w 只保存弱表 idx/gen；w 不作为复合根。
- `drop numbers`：若为最后强引用，Vec 对象立即析构，弱项 gen++、obj_ptr=NULL。
- `upgrade()`：代际/空指针校验失败，revived=null，rc 不变。

**条文**：N00:136；N03:332-380。**结论**：✅；gc(weak) × 容器格只经 `.weak()` 获得，弱引用不延长容器寿命。

### S61　raw 持 C 布局值的边界内正例

```jenny fragment
fn read_header(p: raw CHeader) -> i64 {
    mask [Unsafe] {
        return p.value
    }
}
```

- 入口：p 是外部担保的 TrivialCopy 地址值，无 Jenny 对象头、rc、根或析构义务。
- `mask [Unsafe]`：在担保圈内解引用/读取；返回值是 i64，不让 p 或由其获得的资源逃逸。
- 出口：不自动 free；活性与释放仍由外部约定负责。

**条文**：N00:137；C00:22、31、78、118；C04:240-251。**结论**：✅（⚠️ C 布局与 Unsafe 申明）；本例不回答 raw fn 或 raw T? 的未决表示（D-1）。

### S62　borrow 指向 Vec 元素正例

```jenny fragment
fn use_one(v: Vec<Session>, i: i64) -> void {
    rcheck(v) {
        val g: borrow Session = v[i]
        use(g)
    }
}
```

- `rcheck(v)`：显式声明普通对象运行期借用，v 的根对象计数槽可用。
- `g=v[i]`：动态下标处产生读 guard，读者计数 0→1；v 保持 Alive 且被借出。
- `use(g)`：只读访问；围栏出口 g 按 LIFO 析构，计数 1→0，无 guard 逃逸。

**条文**：N00:141；N05:224-255、271-289、327-345。**结论**：✅；这是借用容器元素，不是让 guard 拥有 Vec 或把 Vec 装箱。

### S63　shared 持可空槽位正例

```jenny fragment
val s: shared(mutex) i64? = new shared(mutex) make_slot()
drop s
```

- `make_slot()`：返回 Option<i64> 临时值；该类型为纯值且 Send∧Sync，无 NeedsDrop σ 义务。
- `new shared`：临时值直接移入 shared 块，strong_rc=1；互斥模式只要求 Send 载荷。
- `drop s`：strong_rc=0，Option 无额外资源，weak_rc=0 时释放块。

**条文**：N00:142；N02:321-324、417-428、437-442；C01:167-180。**结论**：✅；内层 `i64?` 是锁保护值，不与升级结果的可空 shared 混淆。

### S64　shared weak 持普通值正例

```jenny fragment
val w: shared(mutex, weak) Counter = s.weak()
val t: shared(mutex)? Counter = w.upgrade()
drop w
```

- `s.weak()`：weak_rc+1，strong_rc 不变；w 为 SharedValue。
- `upgrade()`：若 strong_rc>0，原子 strong_rc+1，t=some(strong)；否则 t=null。
- `drop w`：weak_rc-1；t 若存在则独立保持载荷，最后 strong/weak 均归零才释放块。

**条文**：N00:143；N02:437-457。**结论**：✅；weak 的获得唯一经 `.weak()`，升级成功产生新的 strong 引用。

### S65　shared weak 持 Vec 正例

```jenny fragment
val w: shared(weak) Vec<i64> = values.weak()
val snapshot: shared? Vec<i64> = w.upgrade()
drop w
```

- `values` 为默认 readonly shared Vec<i64>，元素 Send∧Sync，因此 weak 形态同满足跨域前提。
- `weak()`：weak_rc+1；不改变 Vec 元素或 strong_rc。
- `upgrade()`：成功则 snapshot 持新 strong 引用，失败为 null；drop w 只减 weak_rc。

**条文**：N00:143；N02:312-325、444-457。**结论**：✅；容器按元素归纳 Send/Sync，弱 shared 不另设容器规则。

### S66　shared weak 持可空载荷正例

```jenny fragment
val w: shared(mutex, weak) i64? = slot_shared.weak()
val current: shared(mutex)? i64? = w.upgrade()
drop w
```

- 载荷 `i64?` 与 S63 相同，是锁保护 Option 值；外层 weak 仍由 slot_shared.weak() 产生。
- `upgrade()`：外层 `shared(mutex)?` 表示升级是否成功；内层 `i64?` 表示载荷是否有值，两个空位维度独立。
- `drop w`：weak_rc-1；current 若成功则 strong 生命周期照常。

**条文**：N00:143；N02:444-457；C01:167-180。**结论**：✅；构造器矩阵的 shared(m,weak) × T? 格成立，且不依赖 Option 装盒警告。

---

## 4. 缺陷复核与最小形态

### IW3/D-1　🟠 raw 两格仍未决，矩阵“无 🔬”主张不成立

- **最小形态**：`raw fn() -> void` 与 `raw i64?`。
- **证据**：N00:137 分别写“C 函数指针另议”和“可空表示未定”；C00:78、224 同样保留 raw 可空缺口。C00:101 却称两张矩阵均无 🔬。
- **判定**：这是规则空白/文书自相矛盾，不是已证明的 UAF，故 🟠 而非 🔴。计划 §2.2 明确将可空表示与 FFI 排除，本包只能保留 ⚠️ 未决，不能擅自选择语义。

### IW3/D-2　🟠 raw 结构拒绝缺诊断

- **最小形态**：`raw Vec<i64>`、`raw dyn P`。
- **证据**：N00:137 标 ❌，但 N00:113-123 的诊断表没有对应码；N08:73-104 也没有 raw 布局/组合专码。E0304 的定义仅限“引用构造器直接嵌套”，这两例不是嵌套。
- **判定**：实现者无法按单一真值源给出规定诊断，属规则/诊断空白 🟠。

### IW3/D-3　🟠 arena String 正反冲突

- **最小形态**：S47 的 `arena String`。
- **证据**：N00:138 ✅；C00:108 与 N04:537 为 `E0327`。
- **违反**：计划 §3.4 要求两矩阵不得对同一组合给出不同结论；N04 的 ArenaStorable 也禁止需析构的 RC 母串。属跨卷冲突 🟠。

### IW3/D-4　🟠 @tls guard 卷间冲突

- **最小形态**：S54 的 `@tls static GUARD: borrow Session`。
- **证据**：C00:110 ❌；N05:293-295 的一般长寿逃逸许可与 N05:406 的明确列举允许/未限制。
- **判定**：不能唯一判定合法性与诊断，需用户裁定 🟠。本包不以 C00 优先级静默抹掉专卷冲突，也不自行选择开放 guard。

### IW3/D-5　🟠 持有矩阵覆盖不封闭

- **最小形态**：`handle NodeRef`（S38）、`shared NativeBox`（S40）、`heap WeakRef`（S42）。
- **证据**：C00:103-111 的引用者行没有 handle 对象/shared 载荷，被引用者列没有 gc(weak)/raw；这些组合在 N02/N03/N05 均有独立规则，且 W8 §3 明确把句柄表内部缓冲追踪交给 W3。
- **判定**：矩阵不是其标题所称“谁可以持有谁”的全集，容易让实现漏掉句柄表根与 shared Send 检查，属规则覆盖缺口 🟠。

### IW3/D-6　🟠 arena 值类型格漏 ArenaStorable

- **最小形态**：`arena Resource`，其中 Resource 定义了用户 drop。
- **证据**：N00:138 无条件 ✅；N04:95、535-546 明确要求 `¬NeedsDrop ∧ ¬GcTrace`，违者 `E0327`。
- **判定**：N00 的“非平凡对象只读”只解决可写性，不解决析构义务；按表实现会错误接受域销毁无法清理的值，属会误导实现的规则冲突 🟠。

### IW3/D-7　🟡 容器卷残留已闭合 🔬

- **最小形态**：N01:296 的“arena 内容器缓冲区归属……未闭合（🔬）”。
- **证据**：N04:604-608 已规定 Vec 冻结、元素搬入 arena、原缓冲释放、只读。
- **判定**：陈旧标记/交叉引用，不改变语义，🟡。

### IW3/D-8　🟡 W0301 触发面漂移

- **最小形态**：`arena i64?` 与 `gc(weak) i64?`。
- **证据**：N00:119 将 arena 纳入 W0301，N08:125 只列 heap/gc/handle；N00:136 对 gc(weak) 仅写 ⚠️，没有说明是否同码。
- **判定**：诊断单一真值源与矩阵措辞不一致，属诊断文档缺陷 🟡；不改变可空语义。

### IW3/D-9　🟠 borrow 可空内层拒绝无规则与诊断

- **最小形态**：`borrow i64?`。
- **证据**：N00:141 为 ❌，但 N00:113-123、N05 与 N08 未给码或理由。它不是另一引用构造器，不能用 E0304；也不是 rcheck 写借用，不能用 E0326。
- **判定**：一个矩阵孤格无法落到可执行诊断，属规则空白 🟠。本包只记录现行拒绝，不主张 Option<guard> 应当开放。

---

## 5. 场景、矩阵与准出复核

### 5.1 场景计数与正例覆盖

- **实际场景数：66**，编号 S01–S66 连续；每个均含 `jenny fragment`、逐语句状态、条文和结论。S01–S42 以合法/申明组合为主，S43–S55 为反例与冲突，S56–S66 补足构造器矩阵剩余 ✅ 格。
- **持有矩阵 ✅/⚠️ 场景映射**：栈 S01–S09；heap S10–S17；gc S18–S25；Arena S26–S30；static S31；@tls S32–S35；错误载荷 S36–S37。@tls × guard 的冲突另由 S54 覆盖。
- **构造器矩阵全部 ✅ 格映射**：
  - heap：值 S10、容器 S12、dyn S56、fn S57；
  - gc：值 S18、容器 S20、dyn S58、fn S59；
  - gc(weak)：值 S42、容器 S60；
  - arena：值 S26、冻结 Vec S27；`arena str` 特例另见 S28；
  - handle：值 S38、容器 S45；
  - borrow：值 S09、容器 S62；
  - shared(m)：值 S08、容器 S41、T? S63；
  - shared(m,weak)：值 S64、容器 S65、T? S66。
  - raw 的值类型格在本报告按 C 布局/Unsafe 条件记 ⚠️，由 S61 覆盖；raw fn/T? 仍是 D-1 未决，不冒充正例。
- **W8 移交项**：S38、S45 核验句柄表及 Vec 内部 gc 缓冲的 trace_fn/复合根覆盖；S40–S41 核验 shared 原生/String 载荷；S42 核验弱引用不计数不登记。

### 5.2 矩阵逐格计数复核

| 矩阵 | 行列 | ✅ | ❌ | ⚠️ | 合计 |
| :--- | :---: | ---: | ---: | ---: | ---: |
| C00 §4.1 持有矩阵 | 7×9 | 30 | 22 | 11 | 63 |
| N00 §1.7.1 构造器矩阵 | 10×7 | 21 | 37 | 12 | 70 |
| **合计** | — | **51** | **59** | **23** | **133** |

- 133/133 格均有 ✅/❌/⚠️、依据及必要的诊断/申明；没有空格或用 🔬 代替核对。
- 两个 raw 源格虽在本报告归为 ⚠️，但明确是 D-1 的未决项，**不计作已裁定合法格**。N00 原表的其余状态均保留或按专卷条件细化。
- 直接嵌套与具名字段的边界已逐格区分；泛型实例化路径由 S44 核验 E0305，而非把定义处 E0304 错用到实例化点。

### 5.3 缺陷统计与分级复核

| 级别 | 数量 | 编号 |
| :-: | ---: | :--- |
| 🔴 | **0** | — |
| 🟠 | **7** | IW3/D-1、D-2、D-3、D-4、D-5、D-6、D-9 |
| 🟡 | **2** | IW3/D-7、D-8 |

本包没有构造出已被现行规则放行且可证明 UAF、双重释放或跨域数据竞争的路径，因此不虚报 🔴。D-1/D-2/D-5/D-9 是规则或诊断空白，D-3/D-4/D-6 是卷间/矩阵冲突，D-7/D-8 是陈旧标记与诊断文案漂移。实现待定（weak 空位编码、guard 布局、分配器）和性能实测项均没有计入缺陷。

### 5.4 准出结论

1. **场景要求**：66 ≥ 25，且所有构造器 ✅ 格均有场景，满足并超过 W3 场景数量要求。
2. **逐格要求**：实际 133 格全部完成核对；没有以估计的 140 格替代现行矩阵。
3. **一致性门禁**：**不通过**。D-3 是直接矩阵冲突，D-4 是持有规则跨卷冲突，D-5/D-6 使矩阵不能作为封闭实现依据。
4. **无 🔬 门禁**：**不通过**。raw fn 与 raw T? 两格客观上仍未决；阶段 4 边界不允许本包替其拍板。
5. **内存安全结论**：在专卷规则可唯一判定的合法场景中，RC、根、guard、代际与 Send/Sync 状态均能闭合；但整个 W3 不能据此判为通过。
6. **最终结论**：**W3 不通过；0 🔴 / 7 🟠 / 2 🟡；66 场景；133 矩阵格。** 需先裁定/修复 IW3/D-1～D-9 中相应条目，再复推 S47、S54 及所有受影响矩阵格。
