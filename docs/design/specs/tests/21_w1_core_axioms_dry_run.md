# vNext 纸面推演 · 21：W1 核心公理（2026-10-26）

> **推演对象**：core/01 类型底座、core/02 所有权与借用、core/03 视图与溯源、core/04 错误与故障（[全量纸面推演计划](../../../plan/archive/full_dry_run_plan.md) W1）；涉及的 vNext 衔接条文（`Fiber` 视图判定、故障隔离拆除）一并核对。
> **规范基线**：提交 `c910faa`。
> **方法**：按计划 §3 的格式逐场景推演；对抗手段用到别名、部分移出与字段覆写、错误出口与故障展开、泛型以外的计数边界、异步投递。
> **结论**：**2 🔴 / 4 🟠 / 1 🟡**。两项 🔴 均需改 L0，按计划 §5 第 1 条随即出裁定单（[W1 裁定单](../../../plan/archive/w1_core_axioms_decisions.md)），待用户拍板后落地并复推；🟡 已在本批修复。

---

## 1. 所有权状态机（core/02 §2–§3）

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 1 | `consume(own a)` 后 `print(a)` | §3.1 第 4 条 σ(a) = Moved → `E0201` | ✅ |
| 2 | `if c { sink(own x) }`，无 else | φ-Join 在隐式 else 末尾补出口动作，汇合后 Moved | ✅ |
| 3 | `while c { sink(own x) }`，回边前不重赋 | 回边消费循环外绑定 → `E0201`；回边前 `x = make()` 则合法（覆写第 ② 步对 Moved 跳过） | ✅ |
| 4 | `x = f(own x)` | 第 ① 步消费 x → 第 ② 步跳过 → 写入，零二次释放 | ✅ |
| 5 | `p.a = f(own p.a)`（`a: heap T`） | `own p.a` 是结构性活位置 → `E0214`。这条禁令不只防空洞：若 `f` 内故障，拆除会析构 `p` 及其已被移走的 `a`。改写为 `mut self` 方法或把字段声明为 `heap? T` 后 `take()` | ✅（表达力代价已知） |
| 6 | `p.extend(own p)`、`f(mut a, mut a)`、`f(a, a)` | 进入序（§2.1）：前两者拒，第三者合法 | ✅ |
| 7 | **`v.push(v.len())`**（`push(mut self, own x: T)`） | 进入序规定接收者先进入借用态、实参依次进入，但**没有规定实参表达式的求值相对借用进入的时机**：若接收者的 `mut` 借用先于实参求值开始，`v.len()` 读到 MutBorrowed，被拒；若先求值全部实参再按序进入，则合法。全规范也没有一般的操作数 / 实参求值顺序 | **21/D-3 🟠** |
| 8 | `v.push_str(v.as_str())` | 无论哪种时机，实参是 Origin = {v} 的视图，接收者 `mut` 借用进入时命中冻结 → 拒 | ✅（两种候选下都正确拒绝） |
| 9 | **字段覆写时旧值析构内故障**：`p.a = make()`，`a` 的 `drop` 钩子内整数溢出（生产配置） | 覆写三步：① 求值右值 → ② **原地析构旧 `p.a`** → ③ 写入。② 中故障：`a` 的其余字段按 core/04 §7.6 析构完毕，展开离开本帧；`p` 仍是 Alive（σ 只按绑定跟踪），其 `a` 字段已析构。隔离拆除随后析构 `p`：`p` 若有钩子，钩子读 `self.a` 即 UAF；没有钩子则第 2 阶段再析构一次 `a`，`heap` 壳二次释放。`v[i] = rhs` 同理。另：next/03 §2.2 第 1 条把同一“覆写三步”写成“先 `rc++` 新值、写入、再 `rc--` 旧值”，与 core/02 的“先析构旧值、再写入”次序相反 | **21/D-1 🔴** |
| 10 | 同上，被覆写的是局部 `x = make()` | 第 ② 步是 `drop(own x_old)`，σ(x) = Moved；展开只析构临时右值，不再析构 x | ✅ |
| 11 | `Vec.clear()` / `for own` 消费中元素析构故障 | 白盒容器若先析构元素、后收缩 `len`，故障展开后容器析构会再析构这些元素。规范没有要求白盒容器在析构元素前先移出活性边界 | 并入 21/D-1 |
| 12 | 钩子内经 `mut self` 方法间接整体覆写 `self`（core/02 §3.4 第 5 条） | 现行次序下行为有界（文中已论证）；若按 21/D-1 改为“先写入、后析构旧值”，旧值移入临时后再析构，内层钩子作用在旧值上，外层继续作用在新值上，每个字段仍恰好析构一次 | ✅（两种次序都成立，裁定后复核措辞） |
| 13 | `drop x` 而 x 被 `rcheck` 逃逸 guard 借出 | core/02 §3.4 第 3 条写“运行期 abort”，与 core/04 §7 故障分级不一致 | 🟡 已修 |
| 14 | **`fn id(s: String) -> String { return s }`**；`fn get(n: i64) -> i64 { return n }` 对默认只读形参 | §3.1 第 4 条把 `return x` 列为所有权消费，要求 σ(x) = Alive 且绑定拥有值；只读形参与借用绑定不拥有值。`TrivialCopy` 显然应为复制、`SharedValue` 应为 retain（与 §3.1 第 5 条 `val y = x` 一致），但没有条文；`UniqueMove` 的报错码也未定 | **21/D-6 🟠** |

## 2. 借用绑定与模式（core/02 §4、next/00 §5.3、core/01 §2）

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 15 | `match pkt { Packet.Data(val payload) -> sink(own payload) }` | 借用绑定禁 `own` → `E0211` 绑定变体 | ✅ |
| 16 | `if x is E.A(v) { x = other }`（`v: heap T`） | 分支体期间锁定宿主 → `E0202` | ✅ |
| 17 | **`if err is IoError.TimedOut(t) { log(t); raise err }`**（`err: AnyError`，core/04 §6 正例） | `raise err` 是对 err 的移交。core/02 §4.3 规定 `if x is P` 的绑定一律是借用绑定、分支体期间锁定宿主 → 拒；next/00 §5.3 与 core/04 §2.3 写 `TrivialCopy` 载荷按值拷贝、`SharedValue` 载荷 retain（独立新值），按这一分流 `t` 不是借用绑定、宿主不被锁 → 合法。L0 本卷（core/02）缺这条分流，且“拷贝绑定是否锁宿主”无明文；core/04 的正例依赖“不锁” | **21/D-4 🟠** |
| 18 | `for item in v { v.push(own e) }` | 迭代冻结 → `E0202` | ✅ |
| 19 | `val n: heap Node = v[0]; sink(own n)` | 下标得借用绑定 → `E0211` | ✅ |
| 20 | `if p != null { p = null }`；`guard p != null else { return }` 之后 `drop p` | 窄化锁覆盖 then 分支 / guard 之后的整个延续 → `E0202`；消费可空堆指针的写法是 `if p is some(own n)` | ✅（guard 后整块锁住，表达力代价已知） |

## 3. 视图与溯源（core/03）

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 21 | `val v: str = s.as_str(); val t = s; print(v)`（`s` 为 SSO） | `val t = s` 是只读使用（retain 复制 16B），不改 s 的存储 → 合法 | ✅ |
| 22 | `val v = s.as_str(); sink(own s)` | 冻结 → `E0202`（SSO 地址随移交移动，正是禁令所防） | ✅ |
| 23 | `fn pick(a: str, b: str, c: bool) -> str` 两路返回 | 第 3 层联合；调用处 Origin 取并集 | ✅ |
| 24 | **`fn first(v: Vec<String>) -> str { return v[0].as_str() }`**；`val w: str = text[2..5]` | core/03 §2 的 Origin 演算只列字面量、字段、借用绑定、调用，**没有下标与切片表达式**。core/01 §2 的元素三分流只说“返回绑定”，`SharedValue` 元素按 retain 复制——若 `v[0]` 作接收者时也按值复制，`v[0].as_str()` 的 Origin 是语句临时 → `E0207`；若作位置（place）处理，Origin = {v} → 合法。`text[2..5]` 的 Origin 同样无条文 | **21/D-5 🟠** |
| 25 | `val r = get_name().as_str()` | 语句级临时 → `E0207` | ✅ |
| 26 | `return fn[copy k](x: i64) -> i64 { x + k }` | 零捕获豁免只认空清单；复制捕获的环境仍在当前帧，闭包胖指针指向帧 → 返回即悬垂，拒绝正确；需要逃逸用 `heap fn`（deferred） | ✅ |
| 27 | `async fn f(n: i64)` 以 `f(x)` 调用后 `spawn_local` | `TrivialCopy` 按值入帧 → 零借用豁免 | ✅ |
| 28 | `async fn h(p: heap Node)` 的调用交给 `spawn_local` | 只读 `heap` 是借用实参 → `E0205` | ✅ |
| 29 | **`own` 实参的类型本身是视图**：`struct Req { path: str, body: heap Buf }`、`async fn serve(own r: Req)`；调用方 `val buf: String = load(); val r = Req { path: buf.as_str(), body: own b }; fiber.spawn_local(own serve(own r))?`，随后函数返回、`buf` 析构 | core/03 §1.1 第 (1) 类把 **一切** `own` 实参排除出借用实参，于是该 `Fiber` 满足零借用豁免；`spawn_local` 不查 `Send`（同域），不拦。任务稍后读 `r.path` → 指向已释放的 `buf`。同一豁免也放行 `return serve(own r)`（第 (a) 条），绕过 `E0207`。`ctx.spawn` / `spawn_parallel` 因 `Send` 要求（视图否定 `Send`）偶然拦住 | **21/D-2 🔴** |

## 4. 错误值与故障（core/04）

| # | 场景 | 推演 | 结论 |
| :-: | :--- | :--- | :--- |
| 30 | `raise OrderError.Rejected { reason: 1, parent: own err }` 后再读 err | err Moved → `E0201` | ✅ |
| 31 | `if err is Rejected { reason, own parent } { … }`，else 分支不消费 | then 分支整枚 err 消费；φ-Join 在 else 末尾补出口动作 | ✅ |
| 32 | 无节点错误 `val e2 = err; raise e2` | 平凡复制保留来源 → `RERAISE`（D-8） | ✅ |
| 33 | `val e2 = err`（err 为 `AnyError`） | `UniqueMove` → `E0211`，须 `own` | ✅ |
| 34 | 节点变体 `raise ConfigError.Missing { key: key }`（`key: String` 只读形参） | 字符串字段进节点按 retain 复制，不消费 key | ✅ |
| 35 | MVP 中整数溢出 | 没有隔离单元，可恢复级按致命处置 | ✅ |
| 36 | 钩子内故障（非拆除中），钩子在 `own self.a` 之前或之后 | 每个调用点的字段状态静态可知，展开表据此决定第 2 阶段跳过哪些字段，每个字段恰好析构一次（17/D-3） | ✅ |
| 37 | `.as<i8>()` 截断、`checked_div` 除零 | 不产生故障；`checked_*` 得 `null` | ✅ |

## 5. 发现汇总

| 编号 | 级别 | 摘要 | 处置 |
| :--- | :-: | :--- | :--- |
| 21/D-1 | 🔴 | 覆写三步“先原地析构旧值、再写入”：旧值析构中故障时，宿主（struct 字段、容器元素）带着已析构的字段进入隔离拆除 → 钩子 UAF 或二次释放；白盒容器析构元素同理；next/03 写的是相反次序 | 裁定单 Q1：覆写改为“先求值右值 → 旧值移入临时、写入新值 → 析构临时”，与 next/03 一致；白盒容器先移出活性边界再析构元素 |
| 21/D-2 | 🔴 | `Fiber` 零借用豁免把视图类型的 `own` 实参也算作非借用 → `spawn_local` 与 `return` 可让任务活过视图源 | 裁定单 Q2：`own` 实参的类型为视图时按其 Origin 计入借用；Origin ⊆ {Static} 才豁免 |
| 21/D-3 | 🟠 | 没有一般求值顺序；实参求值相对借用进入的时机未定（`v.push(v.len())`） | 裁定单 Q3 |
| 21/D-4 | 🟠 | 模式绑定的拷贝 / retain 分流只写在 next/00 与 core/04，L0 本卷缺；拷贝绑定是否锁宿主未定 | 裁定单 Q4 |
| 21/D-5 | 🟠 | Origin 演算缺下标与切片表达式；`v[i]` 作接收者时是位置还是复制值未定 | 裁定单 Q5 |
| 21/D-6 | 🟠 | `return` / 消费对非拥有的 `TrivialCopy` / `SharedValue` 绑定的语义未写 | 裁定单 Q6 |
| 21/D-7 | 🟡 | 陈旧条文：core/02 页首“Arena 双轨”、§3.4 第 3 条“运行期 abort”、附录 B `stack.alloc`；core/03 页首 `stack.alloc` 与“记号 🔬”、§3.1 与附录 A“控制块”、附录 B.4 第 ② 条未注第十一轮 `E0329`；core/01 §3.2 表“`rc` 递减至 1 时释放” | 已修 |

## 6. 交给后续工作包的观察

- 21/D-1 的根因是“位置在其旧值析构期间仍可从宿主到达”。`gc` 覆写（next/03 已是先写后放）、`handle` 载荷与 arena 平凡对象写入在 W2 按同一判据复查；
- 字段覆写 / 元素覆写在故障下的行为与 next/02 §11.3 拆除顺序的交互，W6 再从拆除一侧复核；
- 21/D-2 修复后，`ctx.spawn` / `spawn_parallel` 的 `E0205` 与 `E0704` 两项检查的先后（next/02 §2.3）不变，W4 复核。
