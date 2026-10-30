# vNext 纸面推演 · 30：修复落地与受影响场景复推（2026-10-26）

> **依据**：[修复方案与裁定单](../../../plan/archive/dry_run_consolidated_fix_plan.md)（已拍板）§13 的批次顺序；合并编号见 [29 号](./29_dry_run_consolidation.md)。
> **写法**：
> - 每批先列改动（卷与节），再逐条复推受影响的场景（主线 `NN 号第 k 场景` / 独立线 `IWn Sk`），最后记录检查结果；
> - 复推若发现新问题，登记为 `30/D-k`，按 AGENTS.md §4 第 7 条处理：属于本批根因的，同批修；出现连环补丁时停下，回到裁定。

---

## 批次 1：G11 故障分级与故障名（C-43、C-44、C-45、C-53、C-54）

### 改动

| 卷 | 节 | 内容 |
| :--- | :--- | :--- |
| core/04 | §7.3 | 归级顺序改为“致命 → 轻微 → 可恢复 / 无单元则致命”（C-43）；新增“域正常结束中的故障”段（C-44） |
| core/04 | §7.5 / §7.6 | 两节恢复编号顺序（C-54）；§7.5 删去级别列，级别只登记在 next/08（C-53）；§7.6 拆除中故障的三种情形（C-45） |
| next/02 | §11.3 | 第 4 步故障名优先级（C-45）；新增第 6 步“正常结束转拆除”（C-44） |
| next/08 | §4 | `FAULT_DURING_TEARDOWN` 判定文字（C-45） |

### 复推

| 场景 | 改动前 | 改动后 |
| :--- | :--- | :--- |
| IW1 S37：非根隔离单元内 `REFCOUNT_SATURATED` | 落入第 2 步，判为可恢复，单元被拆除 | 新第 2 步先判出轻微：只记录，继续执行 ✅ |
| IW1 S25 / 21 号第 4 场景：`String` 饱和 | 轻微 | 不变 ✅ |
| IW1 S36：`DIVIDE_BY_ZERO` 在三种配置下 | 可恢复 | 不变：不是只损失资源，有单元则可恢复，否则致命 ✅ |
| 21 号第 35 场景：MVP 中整数溢出 | 致命 | 不变 ✅ |
| IW6 S05：拆除中钩子除零 | `FAULT_DURING_TEARDOWN` | 不变，诊断附原故障名 `DIVIDE_BY_ZERO` ✅ |
| IW6 S31：拆除中析构递归致栈溢出 | `STACK_OVERFLOW` 与 `FAULT_DURING_TEARDOWN` 优先级不明 | 报 `STACK_OVERFLOW` ✅ |
| 26 号第 15 场景：正常线程结束时 `@tls` 钩子发生可恢复故障 | 无条文 | 转为该域的故障拆除，后续按拆除规则继续，上报监督者；根域按致命 ✅ |
| 拆除中发生 `HANDLE_DESTROY_WITH_LIVE_GUARD` | 可能被升格为致命 | 仍按轻微级 ✅ |

### 检查

`diag-check` 通过；`spec_audit` D1 = 8、D3f = 24。

## 批次 2：G3 故障路径上的对象完整性（C-01、C-21；R-8 ①）

### 改动

| 卷 | 节 | 内容 |
| :--- | :--- | :--- |
| core/02 | §3.1 第 7 条 | 覆写改为：① 求值右值 → ② 旧值移入临时、写入新值 → ③ 析构临时 |
| core/02 | §3.2 | 新增完整性公理及三条义务：覆写、白盒容器先收缩边界、构造事务 |
| core/02 | §3.3 第 3 类 | 白盒实现先收缩边界、再运行元素析构 |
| core/04 | §7.6 | 覆写与元素析构中的故障只展开临时值 |
| surface/03 | §1.1 | `new heap` 的求值次序引用构造事务 |
| next/03 | §2.2 第 1 条、§4.1 | 覆写次序与 core/02 一致；`new gc` 按构造事务 |
| next/03 | §4.2 | 析构队列遇钩子故障的四步协议 |

### 复推

| 场景 | 改动后 |
| :--- | :--- |
| 21 号第 9 场景：`p.a = make()` 旧值钩子故障 | 旧值已移入 `__old`，`p.a` 持有完整新值；展开只析构 `__old` 剩余字段；隔离拆除析构 `p` 时 `a` 是新值，恰好一次 ✅ |
| 21 号第 10 场景：局部 `x = make()` | 不变（可原地） ✅ |
| 21 号第 11 场景：`Vec.clear()` 中元素钩子故障 | 先置 `len = 0`，元素在临时区间析构；故障后容器为空，拆除不再析构这些元素 ✅ |
| 21 号第 12 场景：钩子内经 `mut self` 间接整体覆写 `self` | 内层：旧值移入临时、写入新值、析构临时（再次运行钩子）；外层随后析构新值字段。每个字段恰好一次（W1 裁定单 Q1 已推） ✅ |
| 22 号第 9 场景：`v[i] = own n` 旧元素钩子故障 | 同第 9 场景 ✅ |
| 26 号第 5 场景：覆写旧值时钩子故障 | 解除对 21/D-1 的依赖 ✅ |
| IW1 S05：`s = s.sub_string(0, 1)` / `s = rebuild(own s)` | 第 ① 步先求值，两条保证不变 ✅ |
| IW6 S04：钩子故障后的第 2 阶段 | 不变 ✅ |
| IW6 S28：`new heap Pair { a: make_a(), b: make_b_that_faults() }` | `a` 的临时值按 LIFO 析构；尚未分配壳，无半初始化对象。`new gc` 同理，未置 `rc` 也未登记根 ✅ |
| 析构队列：连带归零的第 2 个对象钩子故障 | 当前对象剩余字段析构后进入待归还队列；队列排空，`destroying` 复位 ✅ |

### 检查

无诊断码变更。

## 批次 3：G2 所有权与 Origin 演算（C-02、C-03、C-16–C-20）

### 改动

| 卷 | 节 | 内容 |
| :--- | :--- | :--- |
| core/02 | §2.1 | 求值顺序（从左到右）；求值即进入；`mut` 先预订、入口激活（C-16，附录 A R-1） |
| core/02 | §3.1 第 4 条 | 非拥有绑定在消费位置的四分流；显式 `own` 报 `E0211`（C-19） |
| core/02 | §3.4 第 6 条 | 泛型 `drop x` 经 `drop_fn`，实例化处不报 `E0221`（C-20） |
| core/02 | §4.1 | 模式载荷按特征四分流表；复制 / retain 绑定不锁宿主（C-17） |
| core/03 | §1.1 | 视图类型的 `own` 实参计入 `Fiber` 借用实参（C-02） |
| core/03 | §2 | 下标与切片的 Origin；下标作接收者时是位置（C-18） |
| core/03 | 新 §3.3a | 写入 `mut` 位置的视图：被调方 + 调用方双侧规则（C-03） |
| core/01 | §2 | 元素三分流只用于绑定或按值传递 |
| next/00 | §1.5 后、§5.3 | 求值顺序引用 L0；四分流 |
| next/01 | §4.1 K1 | 泛型 `drop`；类型形参按“可能是视图”参与 §3.3a |

### 复推

| 场景 | 改动后 |
| :--- | :--- |
| 21 号第 7 场景 `v.push(v.len())` | 接收者预订后，`v.len()` 只读访问被允许；入口激活时无其他借用 ✅ 合法 |
| 21 号第 8 场景 `v.push_str(v.as_str())` | 实参视图使 `v` 冻结，激活时报 `E0202` ✅ |
| 21 号第 6 场景 `p.extend(own p)` / `f(mut a, a)` | 前者 `own` 命中预订报 `E0201`；后者在激活时，同根存在只读借用，报 `E0106` ✅ |
| 附录 A R-1 `f(p, replace(mut p))` | 左侧 `p` 求值后已 `Borrowed`，`replace(mut p)` 命中报 `E0106` ✅ |
| 21 号第 14 场景 `fn id(s: String) -> String { return s }` / `fn get(n: i64)` | retain 复制 / 按位复制 ✅；`UniqueMove` 只读形参 `return` 报 `E0211` ✅ |
| 21 号第 17 场景 / IW1 S09 `if err is IoError.TimedOut(t) { …; raise err }` | `t` 是复制绑定，`err` 不被锁 ✅；`Message.Text(text)` 中 `text.as_str()` 的 Origin = {text} ✅ |
| 21 号第 24 场景 `return v[0].as_str()` | 下标是位置，Origin = {v}，单源直通 ✅；`text[2..5]` 的 Origin = Origin(text) ✅ |
| 21 号第 29 场景：含 `str` 字段的 `Req` 以 `own` 交给 `spawn_local` | `Req` 是视图类型，按 Origin 计入借用实参，报 `E0205` ✅；`return serve(own r)` 同样被拒 ✅ |
| 25 号第 7 场景 | 解除对 21/D-2 的依赖 ✅ |
| 24 号第 8 场景 `set(mut h, t.as_str())` | 被调方：`s` 是视图形参，允许 ✅。调用方：Origin(h) ∋ t，内层块出口析构 `t` 时 `h` 仍存活，报 `E0202` ✅ |
| 24 号第 9 场景 `stash<T>` 以 `str` 实例化 | 被调方：`x: T` 按“可能是视图”允许；调用方：`T := str`，按实例化类型吸收 Origin ✅ |
| 附录 A R-2 三条被调方路径（局部源、`own String`、只读 `String`） | 均在被调方报 `E0203` ✅ |
| `mut self`：`h.set(s)` | 接收者按 `mut self` 同样吸收 ✅ |
| 24 号第 10 场景 `Vec<str>.push` | 容器规则（§1.3）与 §3.3a 调用方规则一致 ✅ |
| IW5 S03 `discard<i64>` | 定义处合法，实例化为空操作，不报 `E0221` ✅ |

### 检查

`grammar-sync`（只更新了 next/00 的哈希）、`grammar-check`、`diag-check` 通过；8 个测试套件全部通过；`spec_audit` D1 = 8、D3f = 24。

## 批次 4：G1 `gc` 域访问独占（C-04、C-05、C-15；附录 A R-3A、R-3B）

### 改动

| 卷 | 节 | 内容 |
| :--- | :--- | :--- |
| next/03 | §2.1 | 新增头部标志 `JN_GC_FLAG_ACCESSED` |
| next/03 | §2.2 第 3 条 | 计数保存活，访问登记保内容 |
| next/03 | 新 §8.6 | 访问登记、冲突检查、静态消除、载体、品牌展宽、`gc dyn` 向下转型、`take()` 前提、`E0215` 不变、C12 定位 |
| next/03 | §9 表 | 第 5、7 行 |
| next/05 | §0.1 C12、§7 | 解释条；侧表载体复用 |
| next/04 | §4.5 | 经 `gc` 路径读出的品牌字段展宽 |
| next/01 | §2.3 | `gc dyn` 向下转型的绑定改为 retain 出的 `gc Concrete`；`gc dyn` 上调用 `own self` 报 `E0211` |
| core/02 | §4.1 | 宿主经 `gc` 路径时，借用绑定登记访问 |
| next/08 | §4 | `RUNTIME_BORROW_VIOLATION` 释义扩到 `gc` 域 |

### 复推

| 场景 | 改动后 |
| :--- | :--- |
| 22 号第 17 场景 `touch(g.items, h)`，被调方经 `h` 覆写 `items` | 调用点登记 `g` 读访问；`h.items = Vec.new()` 写入前检查，冲突，报 `RUNTIME_BORROW_VIOLATION`，旧缓冲未被释放 ✅ |
| 同上，接收者形态 `g.items.f(h)`、模式绑定 `if g.opt is some(v)` | 同样登记，结论相同 ✅ |
| 附录 C.1 `g.touch()`，方法体内借用 `self.items` 并调用会改写 `h.items` 的函数 | 接收者登记读访问，覆盖整个方法体；`h.items = …` 冲突 ✅。被调方无需知道 `self` 的存储 |
| 23 号第 7 场景：`g.doc.find(name)` 中别名 `h.doc = Document {…}` | 整体替换是写入，冲突；arena 未被销毁，品牌直接访问在区间内成立 ✅ |
| 附录 A R-3B：`val r = g.doc.root` 后别名替换 `g.doc`，再 `r.kind` | `r` 已展宽为不带品牌的 `arena Node`，`r.kind` 须 `get()`，得 `Invalid` ✅ |
| 附录 A R-3A：`if d is Button(b)`（`d: gc dyn`）后借用 `b.items` 并经别名改写 | `b: gc Button`，借用 `b.items` 登记访问，冲突 ✅ |
| 22 号第 20 场景 / IW2 S21：`g.opt.take()` | 允许；属于写入，有借用登记时冲突；四条前提写入 §8.6 ✅ |
| 24 号第 13 场景 `render(g.btn)` 擦除为栈 `dyn` | 擦除点登记访问 ✅ |
| 25 号第 30 场景：经 `gc` 路径借用字段后跨 `.await` | 登记持续到借用结束；挂起期间其他纤程经别名写入即冲突 ✅ |
| 22 号第 18 场景 `gc_obj.items.len()` / §8.4 `for` 脱糖 | 白盒，不登记；行为不变 ✅ |
| 22 号第 15 场景 `f(g.child)`（`gc` 类型投影） | 仍按 GC-6 临时计数；被借的是 `gc` 引用槽而不是对象内容，不登记 ✅ |
| `mut self` 方法内经 `self` 写字段 | 持有写访问者自己写入，不冲突 ✅ |
| 读方法中经别名调用同一对象的 `mut` 方法（观察者回调） | 冲突，报故障——这是访问独占的预期代价（与 Swift 动态独占相同），已写入 §8.6 取舍 |

### 检查

`grammar-check`、`diag-check`、`attr-check` 通过；`spec_audit` D1 = 8、D3f = 24。

## 批次 5：G4 `gc` 运行时算法与追踪 / 拆边义务（C-06、C-07、C-08、C-22）

### 改动

| 卷 | 节 | 内容 |
| :--- | :--- | :--- |
| next/03 | §4.2 | `rc` 归零、进入析构队列时即失效弱项（C-06） |
| next/03 | §5.2–5.3 | 弱引用存活的判据统一为“`gen` 仍匹配”；入队与冻结白集合时失效 |
| next/03 | §6.4 第 4 步 | 边的目标对象饱和时只清槽（C-07）；`detach_fn` 只拆边，壳在第 5 步释放 |
| next/03 | §7 | 追踪 / 拆边改为按类型的义务；规则 5 改为举例，补 `SlotBuf`、完成槽、`LocalChannel`；规则 7 擦除类型带 `detach_fn`（C-08、C-22） |
| next/01 | §2.2 | VTable 头增第 5 槽 `detach_fn`，方法槽从第 6 槽开始 |
| next/02 | §3 | 完成信源对结果槽的追踪义务 |

### 复推

| 场景 | 改动后 |
| :--- | :--- |
| 22 号第 23 场景：父对象析构时，`listener` 钩子 `upgrade()` 一个已入队的子对象 | 子对象 `rc` 归零时弱项已失效，`upgrade()` 得 `null`，`is_alive()` 为假 ✅ |
| 22 号第 24 场景：后备追踪路径 | 不变 ✅ |
| IW2 S30：白对象指向饱和的存活对象 | 只清槽，计数仍饱和，不会退出饱和区 ✅ |
| 22 号第 25 场景 / IW2 S29：不可达的饱和对象 | 由追踪回收 ✅ |
| IW5 S23：白对象 `outer` 经 `heap dyn`（具体类型 `Link`）指向存活的 `root` | VTable `detach_fn` 穿透到 `Link.next`，对 `root` 恰好一次 `rc--`；第 5 步经 `drop_fn` 释放 `Link` 的壳 ✅ |
| IW5 S22：`heap dyn` 正常析构 | 不变 ✅ |
| 25 号第 26 场景：丢弃的 `CompletionFuture<gc Node>` 结果槽 / `LocalChannel<gc Node>` 缓冲 | 二者都有覆盖活槽的追踪器，存活对象被标记，不会被误清扫 ✅ |
| `heap fn` 捕获 `gc` 的环境盒成为白对象的出边 | 环境盒头部带 `detach_fn` ✅ |

### 检查

`diag-check` 通过；`spec_audit` D1 = 8、D3f = 24。

## 批次 6：G7 arena 运行期计数协议与条文一致性（C-09、C-10、C-29–C-33、C-46、C-47）

### 改动

| 卷 | 节 | 内容 |
| :--- | :--- | :--- |
| next/04 | §4.2 写入 | `get_mut()` 产出的可写借用在存活区间内一律持读计数；单条写语句按 §4.5 静态消除（C-09，附录 A R-4） |
| next/04 | §4.2 交接 | 第 2、3 条改为“被调方预取、随返回值移交”，预取到中途溢出时回滚（C-10，附录 B.4.6）；`name_of` 示例改为经 `get()` 访问（C-46） |
| next/04 | §6.1 | `@tls static` 放行持有 `arena T` / `BumpArena`（C-30） |
| next/04 | §6.2、第 39 条 | `ArenaStorable` 以结构归纳为定义，加入 `gc(weak) U`，不含 `raw U`；等式改为单向（C-31） |
| next/04 | §0.1 第 22、24 条 | 写一次三件套、禁止部分解构分别对应 `E0333` / `E0334`（C-29） |
| next/04 | §5 | `Document` 两个示例改用 `String.from_str`，`UniqueMove` 字段补 `own`（C-47） |
| next/08 | §2 | 登记 `E0333`、`E0334` |
| next/00 | §1.7.1 | arena 行：值类型须 `ArenaStorable`；`Vec` 冻结、`String` 为 ❌ `E0327`（C-32、C-33） |
| core/00 | §4.1 | `@tls × arena T` 改为 ⚠️ 放行 |
| 编译器 | `tests/diagnostics` | 码数断言 94 → 96；`diag-sync` 重新生成 |

### 复推

| 场景 | 改动后 |
| :--- | :--- |
| IW2 S48 `p.get_mut()?.kill_and_write(own a)` | `mut self` 接收者持读计数；方法内 `drop a`：`gen++`，因计数非零延迟释放；之后 `self.value = 1` 写入的仍是有效内存 ✅。调用返回释放计数时，见“待释放”即释放块 |
| 附录 A R-4 `val m = p.get_mut()?; drop a; m.x = 1` | `m` 存活期间持计数，结果同上 ✅；同一函数内可判时报 `E0202` |
| IW2 S47 / 22 号单次写 `p.get_mut()?.value = 1` | 静态消除计数，零开销 ✅ |
| IW2 S55 `bad_name(n, own a)`：返回路径上 `a` 被析构 | 被调方在局部析构前预取，条件 `gen + 1` 且待释放成立；随后 `a` 析构、被调方释放自身计数，块仍由预取的计数保活；调用方接手 ✅ |
| IW2 S54 / 22 号第 40 场景 `name_of` 正常路径 | 预取条件 `gen` 相等，移交 ✅；示例已改为 `get()` |
| 预取两个候选域，第 2 个溢出 | 第 1 个回滚，报 `BORROW_COUNT_OVERFLOW`，局部尚未析构 ✅ |
| 23 号第 14 场景 / IW5 S15：arena 对象持 `gc(weak) Node` | 结构归纳基例，✅ 合法 |
| 23 号第 16 场景：`@tls static` 持 `BumpArena` | ✅ 合法；随第 2 步析构 |
| IW3 S47 `arena String` | 两张矩阵一致为 `E0327` ✅ |
| 22 号第 43 场景：品牌宿主 `doc.arena = …` / 部分解构 | `E0333` / `E0334` ✅ |

### 检查

`diag-sync`、`diag-check`（96 码）、`grammar-check` 通过；8 个测试套件全部通过；seed_10 20/20；`spec_audit` D1 = 8、D3 = 3、D3f = 24。

## 批次 7：G8 跨线程同步语义与 WorkStealing 边界（C-11、C-12、C-34、C-35、C-36）

### 改动

| 卷 | 节 | 内容 |
| :--- | :--- | :--- |
| core/01 | §3.2 跨线程前提 | `hash_cache` 改为 relaxed 原子读写（C-11） |
| next/02 | §6.5 | `upgrade()` 为 CAS 条件递增；规定死亡的线性化点、饱和行为与 `is_alive()` 的地位（C-12） |
| next/02 | §2.3、§4 签名注释 | `FiberScope.spawn_local` 产生 `AccessDomainLocal`，`spawn_parallel` 入口拦截（C-35） |
| next/05 | §7、A-13 | WorkStealing 每 worker 一张侧表；跨线程只读共享对象固定用载体 (a)（C-34） |
| next/00 | §6.1 捕获表 | `fn[own p]` 对结构化入口的受控例外（C-36） |

### 复推

| 场景 | 改动后 |
| :--- | :--- |
| IW4 S40：两个 `spawn_parallel` 子任务同时首次 `hash()` 同一个 `String` | relaxed 原子写入同一值，有定义 ✅ |
| IW4 S38 / 25 号第 22 场景：`upgrade` 与最后一次释放竞态 | `upgrade` 读到 1，释放先 CAS / 减到 0，`upgrade` 的 CAS 失败、重读得 0，返回 `null` ✅；`upgrade` 先成功，则释放只减到 1 ✅ |
| IW4 S42：饱和 `strong_rc` | `upgrade` 恒成功，计数不变 ✅ |
| 25 号第 5 场景：WorkStealing 任务内 `rcheck(v)` | 用该 worker 的侧表；任务结束时条目为空 ✅ |
| IW4 S33：worker 上的 `fiber.scope { s.spawn_local(…) }` | 推导集含 `AccessDomainLocal`，在 `pool.spawn_parallel(own on_worker())` 处报 `E0704` ✅ |
| IW4 S30：`s.spawn_parallel(fn[own p]() { finish(own p) })` | 捕获表的受控例外允许；`p` 须 `Send` ✅ |
| 普通栈闭包 `fn[own p]` | 仍为 deferred ✅ |

### 检查

`grammar-sync`（更新哈希）、`grammar-check`、`diag-check` 通过；`spec_audit` D1 = 8、D3f = 24。

## 批次 8：G9 `dyn` 与泛型表面（C-13、C-37、C-38、C-48）

### 改动

| 卷 | 节 | 内容 |
| :--- | :--- | :--- |
| next/01 | §2.2 | `own self` 方法槽改为消费 thunk：移出 pointee → 释放壳 → 调用；栈 `dyn` / `gc dyn` 上调用 `own self` 报 `E0211`（C-13） |
| next/01 | §2.3 | `heap dyn` 的 `own` 向下转型绑定 `heap Button`，复用原堆壳（C-13） |
| next/01 | §2.1；next/00 §1.7.1 | 删去“包一层”建议，改为 `enum` / 具体类型 / 对 `gc` 包装取 `weak()`（C-38） |
| next/01 | §4.2 | 白盒 `push(own)` 示意改为只搬位模式、不 retain（C-37） |
| next/01 | 陈旧条文 4 处 | 改为“追踪 / 拆边协议”；改为 `ArenaStorable`（§6.2）；arena 容器 🔬 关闭；附录 B 第 3 条关闭（C-48） |

### 复推

| 场景 | 改动后 |
| :--- | :--- |
| IW5 S24 `finish_dyn(x)`：`finish(own self)` | thunk 移出 pointee、释放壳、调用具体方法；pointee 由方法体析构，壳释放一次，`x` 为 `Moved` ✅ |
| IW5 S24 `consume_dyn`：`if x is Button(own b)` | `b: heap Button` 沿用原壳，then 分支中 `x` 已消费；else 分支在末尾补析构 ✅ |
| IW5 S26 `DynBox` 进 arena / `shared` | 仍分别报 `E0327` / `E0704`；文中不再建议这种写法 ✅ |
| IW5 S04 / S20 `out.push(own x)`（`x: gc Node`） | `rc` 净零 ✅ |
| 24 号第 14 场景：`heap dyn` 消费 | 与上一致 ✅ |

### 检查

`grammar-sync`（更新哈希）、`grammar-check`、`diag-check` 通过；`spec_audit` D1 = 8、D3f = 24。

## 批次 9：G6 RISK-1 非树存储禁令（C-27、C-28）

### 改动

| 卷 | 节 | 内容 |
| :--- | :--- | :--- |
| next/05 | 新 §5.3 | `ContainsGuard` 结构归纳（含一切带类型实参的类型）；擦除点拒绝；非树宿主：句柄载荷、`gc` 对象、`shared` 载荷、`@tls static`；`@safe` 不豁免；`FiberLocal` 不在禁止之列 |
| next/05 | §0.1 C17、§2.2.1、§5.2、附录 A | C17 加非树例外；`Destroying` 中计数非零改为防御分支；RISK-1 关闭（原文存档） |
| next/01 | §2.1、§4.1 K1 | 擦除点不得含 guard；`ContainsGuard` 列入实例化后良构谓词 |
| next/08 | §2 | 登记 `E0335_GUARD_IN_NON_TREE_STORAGE` |
| core/00 | §4.1 | `gc` 字段 × guard、`@tls static` × guard 改为 ❌ `E0335`（C-28 按 core/00 方向统一） |
| 编译器 | `tests/diagnostics` | 码数断言 96 → 97 |

### 复推

| 场景（27 号 / 独立推演 W7） | 改动后 |
| :--- | :--- |
| 27 号第 3 场景 / W7 S3：无环，`Holder`（句柄载荷）持 `borrow Target` | `new handle Holder { saved: … }`：`Holder` 含 guard，报 `E0335` ✅ |
| 27 号第 5 场景 / W7 S6：`gc GNode` 持 guard，句柄载荷持 `gc GNode` | `new gc GNode { saved: … }` 报 `E0335`，环在构造点被截断 ✅ |
| W7 S7：`gc` 自环持外部 guard | 同上，`E0335` ✅ |
| W7 S9 / 23 号第 15 场景：`@tls static SAVED: Vec<borrow Target>` | `E0335` ✅；core/00 与 next/05 已统一 |
| W7 S10：`@tls` 根下的 `gc ↔ handle` 环 | `E0335` ✅ |
| W7 S11：`gc Outer { cell: heap Cell<borrow Target> }` | 按类型实参归纳，`ContainsGuard(heap Cell<borrow Target>)` 为真，报 `E0335` ✅ |
| 擦除：`new heap Holder2 { … }` 擦除为 `heap dyn D`（`Holder2` 含 guard） | 擦除点报 `E0335` ✅ |
| W7 S1 / S2：局部 guard、独占 `heap` 树 | 仍然合法 ✅ |
| W7 S8：`shared` 载荷含 guard | 仍由 `E0704` 拦截，`E0335` 重申 ✅ |
| 域结束第 2 步：句柄表项计数 | 合法程序中必为 0；`HANDLE_DESTROY_WITH_LIVE_GUARD` 只作防御 ✅ |

### 检查

`diag-sync`、`diag-check`（97 码）通过；8 个测试套件全部通过；`spec_audit` D1 = 8、D3f = 24。

## 批次 10：G5 域结束协议重写（C-14、C-23、C-24、C-25、C-26、C-55）

### 改动

| 卷 | 节 | 内容 |
| :--- | :--- | :--- |
| next/03 | §12 | 整节重写，详见下 |
| next/03 | 附录 B | 第 15 条状态与附录 D 统一（C-55）；第 8 条注明已由 26 号第 25 场景关闭 |
| next/02 | §11.3 第 3 步、§7.2 | 引用新顺序；`FiberLocal` 随纤程析构 |
| next/08 §4、core/04 §7.5 | `DOMAIN_SEALED_ACCESS` | 扩到逐项封闭与首次懒初始化 |

§12 重写后的内容：

- 第 1 步：`FiberLocal` 随纤程析构，逐项封闭；
- 第 2 步分三小步：句柄表 → 封闭前后备追踪 → 逆序析构 `@tls` 并逐项封闭，禁止首次懒初始化；
- 第 3 步：保留被保留句柄表的复合根；
- 第 5 步：先从保留根标记，再冻结 W；
- 第 7 步：释放 arena 表；
- 正常结束中的故障转为拆除。

### 复推

| 场景 | 改动后 |
| :--- | :--- |
| 26 号第 14 场景 / IW6 S16：`SECOND` 先析构，`FIRST` 的钩子访问 `SECOND.buf` | `SECOND` 析构前已标记“已析构”，访问即 `DOMAIN_SEALED_ACCESS` 致命，不读已释放内存 ✅ |
| 附录 B.3.2：第 2.3 步中钩子首次访问从未初始化的 `@tls C` | `DOMAIN_SEALED_ACCESS` ✅，不会产生漏出析构清单的新项 |
| 22 号第 58 场景：线程结束时成环垃圾的钩子访问 `@tls` 日志计数器 | 第 2.2 步回收该环时 `@tls` 仍完整，钩子正常运行 ✅ |
| 只挂在 `@tls` 上的环 | 第 5 步处理，钩子访问 `@tls` 致命——已接受边界，写入第 5 步 |
| 22 号第 47 场景：`gc` 对象持 `Document`（含 `BumpArena`）并成环 | 第 2.2 步或第 5 步运行 `BumpArena_drop` 时 arena 表仍在（第 7 步才释放）✅ |
| IW6 S17：`FiberLocal` 交叉访问 | 只有同一纤程可以访问，第 1 步逐项封闭 ✅ |
| IW6 S22：防御分支保留句柄表项 `H → A → B`，不可达的 `C → B` | 第 5 步先从保留根标记出 `A`、`B`，`C` 进 W；拆 `C → B` 时真实 `rc--` ✅ |
| 26 号第 15 场景：正常结束时 `@tls` 钩子发生可恢复故障 | 转为拆除（批次 1） ✅ |
| 26 号第 16 场景：句柄载荷钩子 `get()` 未处理表项并把 guard 存入另一载荷 | 存入载荷报 `E0335`（批次 9），场景在编译期即不成立 ✅ |
| 26 号第 17、18 场景 | 解除对 22/D-3、22/D-4 的依赖 ✅ |
| W7 S9：`@tls` 持 guard | `E0335`；所以把句柄表排在 `@tls` 之前处理是安全的 ✅ |
| `@tls` 钩子在第 2.3 步调用 `h.get()` | 句柄表已处理，得 `HandleError.Invalid` ✅ |

### 检查

`diag-check` 通过；`spec_audit` D1 = 8、D3f = 24。

## 批次 11：G10 两张矩阵（C-39–C-42、C-49–C-52）

### 改动

| 卷 | 节 | 内容 |
| :--- | :--- | :--- |
| next/00 | §1.7.1 | 全部 ❌ 格写码（C-51）；`raw` 的未决格改为“【阶段 4】next/06”，补“`raw` 内层限 C 布局值类型”（C-40、C-41）；`borrow × T?` 改为 ⚠️ `W0301`（C-42）；`shared` × 视图注明 `E0704` |
| next/00 | §1.7 `W0301` 行；next/08 | 触发面对齐：补 `gc(weak) T?`、`arena T?`、`borrow T?`（C-52） |
| core/00 | §4.1 | 补“句柄载荷”“`shared` 载荷”两行；新增补充列表（`gc(weak)`、`BumpArena`、`shared(m, weak)`、`arena str`、`raw U`）（C-39）；`static` / `@tls` × 视图维持 ❌ `E0203`，fix 指向 `literal`（C-49）；错误载荷 × guard 写 `E0217`（C-50）；矩阵说明改为“除阶段 4 指针外无 🔬” |
| 计划 | §7 第 2 条 | 门禁 2 豁免阶段 4 指针（D10.1） |

### 复核

- **两张矩阵一致性**，逐格对照批次 6–9 的裁定：
  - arena × `String`：两表都是 `E0327`；
  - `@tls` × arena：持有矩阵为 ⚠️；
  - `@tls` / `gc` / 句柄载荷 × guard：持有矩阵均为 `E0335`；
  - `ArenaStorable` 含 `gc(weak)`：补充列为 ✅，与 next/04 §6.2 一致；
- **矩阵中已无 🔬 格**，仅剩阶段 4 指针；
- IW3 S47（arena `String`）、S54（`@tls` guard）、S38–S42（句柄 / `shared` 载荷与 `gc(weak)` 列）：均能在矩阵中直接查到 ✅；
- 23 号 §1.2 补出的 54 格：按本批表格核对，除 `static × shared(m, weak)` 外一致。该格由 ✅ 改为 ❌ `E0704`，依据是 next/02 §5.2“全局 `static` 只允许常量或 `shared(mode) T`”，弱引用不在其列；23 号原判有误，以本表为准。

### 检查

`grammar-sync`（更新哈希）、`grammar-check`、`diag-check` 通过；8 个测试套件全部通过；`spec_audit` D1 = 8、D3f = 24。

## 批次 12：G12 其余（C-56、C-57）

### 改动

| 卷 | 节 | 内容 |
| :--- | :--- | :--- |
| surface/03 | §3 | `SlotBuf.put` 改为 `-> SlotPut<T>`；新增内建枚举 `SlotPut<T> { Placed(i64), Full(T) }`（C-56） |
| surface/02 | §7 | 内建名清单加 `SlotPut` |
| 编译器 | `resolve/resolver.ts` | prelude 加 `SlotPut` |
| core/02 | §3.2 | 原生长链析构深度登记为已接受边界（C-57） |

### 复推

| 场景 | 改动后 |
| :--- | :--- |
| 22 号第 11 场景：满槽时 `buf.put(own x)` | 返回 `SlotPut.Full(x)`，元素原样交回，调用方可重试或析构 ✅ |
| 26 号第 24 场景：析构百万节点的原生链表 | 已接受边界：`STACK_OVERFLOW` 致命，规范给出替代写法 ✅ |

### 检查

8 个测试套件全部通过；seed_10 20/20；`grammar-check`、`diag-check`、`attr-check` 通过；`spec_audit` D1 = 8、D3 = 3、D3f = 24。

---

## 总结

- 12 个批次全部落地，覆盖 57 条合并缺陷：其中 42 条按裁定修复，15 条按既有规则直接修复；
- 复推的受影响场景全部 ✅，没有发现新的 `30/D-k`；
- 推演中撤回的主线判断已在各批次注明。

**新增诊断码**：

- `E0333_BRAND_HOST_ARENA_FIELD_WRITE`
- `E0334_BRAND_HOST_PARTIAL_DESTRUCTURE`
- `E0335_GUARD_IN_NON_TREE_STORAGE`

**扩义**：`RUNTIME_BORROW_VIOLATION`（加入 `gc` 域访问独占）、`DOMAIN_SEALED_ACCESS`（加入逐项封闭与首次懒初始化）、`W0301`（加入 vNext 形态）、`FAULT_DURING_TEARDOWN`（加入故障名优先级）。

**编译器触点**：

- 诊断生成物：97 码；
- grammar 生成物：只更新了 next/00 的哈希；
- prelude 加 `SlotPut`；
- `tests/diagnostics` 的码数断言。

新增的 vNext 规则——访问独占、`ContainsGuard`、arena 计数协议、构造事务等——在编译器中均为“待补”，不在 MVP 编译器的实现范围内。

**准出门禁**（计划 §7）：

| # | 门禁 | 状态 |
| :-: | :--- | :--- |
| 1 | 0 🔴，🟠 已修或已裁定 | ✅ 落地后无未修 🔴 / 🟠 |
| 2 | 两张矩阵无 🔬（阶段 4 指针除外）、两者结论一致 | ✅ |
| 3 | 推演对象卷无未决标记 | ⚠️ 需在复验中逐卷扫描；本轮关闭了 next/01 附录 B 第 3 条、next/03 附录 B 第 8 和第 15 条 |
| 4 | 工具检查 | ✅ |
| 5 | 台账条目关闭 | ✅ 已在台账标记 |
| 6 | 独立复验 | ⏳ **未做**。按 29 号 §1.3，应由主线与独立线各做一轮**全量**推演，覆盖演算级与协议级两种视角，重点是本轮新增的规则与既有规则的交界：访问独占 × 取消 / 拆除、预取移交 × 品牌、`ContainsGuard` × 泛型擦除、构造事务 × `gc` 安全点 |
