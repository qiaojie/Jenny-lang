# B 线独立复验 · W1：核心公理（core/01–04）

> **复验线**：B（对抗与跨卷视角）
> **阶段**：R1 全量推演
> **复验基线**：提交 `538e391`（工作区 `b35bb96`）
> **实际覆盖**：**38 个场景**（计划下限 35）
> **缺陷统计**：**2 🔴 / 0 🟠 / 1 🟡**（`B-W1/D-1` 🔴、`B-W1/D-2` 🔴、`B-W1/D-3` 🟡）
> **独立性声明**：本报告依据现行规范（`core/00–04`、`surface/02–03`、`next/00–05`、`next/07–08`）独立完成，未读取 `reverify/` 下其他复验线产出。

---

## 0. 缺陷汇总

| 编号 | 级别 | 位置 | 摘要 |
| :-: | :-: | :--- | :--- |
| **B-W1/D-1** | 🔴 | `core/03 §3.3a` 第 1 条、`next/01 §4.1 K1` 第 4 条 | `§3.3a` 被调方规则把“类型为泛型形参 `T` 的形参”一律列为写入 `mut` 位置的合法视图源，未区分“直接搬运 `T` 值本身”与“经 trait 方法从 `T` 借出具体视图（如 `x.as_str()`）”。当 `x` 为 `own x: T` 时函数出口析构 `x` 导致 `mut` 形参内的视图立即悬垂（UAF）；当 `x` 为只读借用 `x: T` 且以 `String` 实例化时，调用方因 `¬IsView(String)` 不吸收 `Origin(x)`，随后 `drop` 实参即 UAF |
| **B-W1/D-2** | 🔴 | `core/03 §1.1`（`Fiber` 借用实参）、`next/04 §4.2`、`next/02 §2.3` | `core/03 §1.1` 将一切默认只读 `TrivialCopy` 实参排除出 `Fiber` 的借用实参，漏判返回视图的 `async fn` 中作为视图源的 `arena T` / `arena str`（二者均为 `TrivialCopy`）。导致 `async fn f(n: arena Node) -> str` 产出的冷 `Fiber` 误获零借用豁免（`Origin = ∅`），既可脱离 `n` 移交 / 送入 `fiber.spawn_local` 使预取读者计数无法释放，又使 `.await` 所得 `str` 丢失 `Origin = {n}` 而逃逸进堆或活过 `drop a`（UAF） |
| **B-W1/D-3** | 🟡 | `core/03 §3.3a` 第 2 条 | 调用方规则左端区分了“`mut` 实参与 `mut self` 接收者”，右端只写“并入本次调用全部视图实参的 Origin”，未像 `§3.3` 第 2 条那样注明“（含满足 `IsView` 的 `self` 接收者）” |

---

## 1. 求值顺序与“求值即进入”两段式（S01–S08）

### S01　`v.push(v.len())`：接收者预订后右侧实参只读访问
```jenny fragment
var v: Vec<i64> = Vec.new()
v.push(v.len())
```
* **逐语句状态**：
  1. `v` 初始 `σ(v) = Alive`；
  2. 求值 `v.push(v.len())`：先求值接收者 `v`（`mut self`），要求 `σ(v) == Alive`，求值完成进入**只读预订态**（等同 `Borrowed`）；
  3. 求值实参 `v.len()`：接收者 `v` 为只读 `self`，在预订态下允许只读借用，调用返回 `0: i64` 后临时只读借用结束，`v` 仍为预订态且无活跃子借用/视图；
  4. 调用入口激活：`v` 从预订态升级为 `MutBorrowed(Vec.push.self)`，无冲突；调用结束后恢复 `Alive`。
* **适用条文**：`core/02 §2.1` 求值顺序与求值即进入第 1–3 条。
* **结论**：✅。

### S02　`v.push_str(v.as_str())`：右侧实参产生同源视图，入口激活拦截
```jenny fragment
var s: StringBuf = StringBuf.new()
s.push_str(s.as_str())
```
* **逐语句状态**：
  1. 接收者 `s`（`mut self`）求值完成，进入只读预订态；
  2. 实参 `s.as_str()` 求值：只读借用 `s` 在预订态下允许，产出临时视图 `__v: str`，`Origin(__v) = {s}`，使 `s` 在本调用期间进入 `FrozenByView(__v)`；
  3. 调用入口激活：试图将 `s` 升级为 `MutBorrowed`，命中同根活跃视图 `__v`（`FrozenByView`），报 `E0202`。
* **适用条文**：`core/02 §2.1` 第 2–3 条、`core/03 §3.2`。
* **结论**：✅。

### S03　`f(p, replace(mut p))`：左侧只读借用已锁定，阻止右侧实参可变替换
```jenny fragment
fn replace(mut p: heap Widget) -> i64 {
    p = new heap Widget { id: 2 }
    return 42
}
fn use_pair(a: heap Widget, n: i64) -> i64 { return a.id + n }

var p = new heap Widget { id: 1 }
val r: i64 = use_pair(p, replace(mut p))
```
* **逐语句状态**：
  1. 求值左实参 `p`（默认只读借用）：求值完成立即进入 `σ(p) = Borrowed(use_pair.a)`；
  2. 求值右实参 `replace(mut p)`：其内层实参 `mut p` 要求 `σ(p) == Alive`，命中 `Borrowed`，编译期报 `E0106`。
* **适用条文**：`core/02 §2.1` 第 2 条。
* **结论**：✅（原两段式漏洞已由“求值即进入”闭合）。

### S04　`p.foo(replace(mut p))`：接收者只读预订阻止实参修改接收者
```jenny fragment
var p = new heap Widget { id: 1 }
val r: i64 = p.add_id(replace(mut p))
```
* **逐语句状态**：
  1. 接收者 `p`（无论 `self` 只读还是 `mut self` 预订）求值完成即处于 `Borrowed` / 只读预订态；
  2. 实参 `replace(mut p)` 要求 `σ(p) == Alive`，命中锁定，报 `E0106`。
* **适用条文**：`core/02 §2.1` 第 2 条。
* **结论**：✅。

### S05　`f(mut a, a)` 与 `f(a, mut a)`：两个方向的读写冲突
```jenny fragment
var a: Vec<i64> = Vec.new()
f1(mut a, a)
f2(a, mut a)
```
* **逐语句状态**：
  1. `f1(mut a, a)`：左实参 `mut a` 进入只读预订；右实参 `a` 在预订态下进入 `Borrowed(f1.arg2)`（持续整个调用期）；调用入口激活 `mut a` 升级为 `MutBorrowed` 时，因同根仍有 `Borrowed(f1.arg2)` 活跃，报 `E0106`；
  2. `f2(a, mut a)`：左实参 `a` 进入 `Borrowed(f2.arg1)`；右实参 `mut a` 求值时要求 `σ(a) == Alive`，直接报 `E0106`。
* **适用条文**：`core/02 §2.1` 第 2–3 条。
* **结论**：✅。

### S06　`p.extend(own p)` 与 `f(own p, p)`：预订态与移交态拦截二次消费
```jenny fragment
var p: Vec<i64> = Vec.new()
p.extend(own p)
f(own p, p)
```
* **逐语句状态**：
  1. `p.extend(own p)`：接收者 `p` 进入只读预订；实参 `own p` 要求 `Alive`，命中预订报 `E0201`；
  2. `f(own p, p)`：左实参 `own p` 求值完成立即置 `σ(p) = Moved`；右实参 `p` 命中 `Moved` 报 `E0201`。
* **适用条文**：`core/02 §2.1` 第 2 条。
* **结论**：✅。

### S07　具名实参乱序书写时的求值序：`f(b: use(own x), a: x)`
```jenny fragment
fn f(a: heap Node, b: i64) -> i64 { return a.id + b }
val r: i64 = f(b: consume_and_count(own x), a: x)
```
* **逐语句状态**：
  1. 具名实参按**调用处书写顺序**从左到右求值（非按函数声明形参顺序）；
  2. 先求值 `b: consume_and_count(own x)`，`x` 在此被消费，`σ(x) = Moved`；
  3. 再求值 `a: x`，命中 `σ(x) == Moved`，报 `E0201`。
* **适用条文**：`core/02 §2.1` 第 1 条（具名实参按书写顺序求值）。
* **结论**：✅。

### S08　管道 `x |> f(g(own x), _)` 的求值顺序
```jenny fragment
var x = new heap Node { id: 1 }
val r: i64 = x |> f(consume(own x), _)
```
* **逐语句状态**：
  1. `x |> f(a, _)` 将左操作数注入 `_` 占位位置；按从左到右求值，若 `x` 先求值进入借用（或按实参位置求值），另一处 `own x` 与借用/移交必有一处冲突，报 `E0201`。
* **适用条文**：`core/02 §2.1`、`surface/01`。
* **结论**：✅。

---

## 2. 完整性公理、覆写三步与构造事务（S09–S15）

### S09　结构体字段覆写时旧值钩子发生可恢复故障
```jenny fragment
impl Part {
    pub fn drop(own self) -> void {
        val z: i64 = 1 / 0
    }
}
struct Machine { part: Part }

fn update(mut m: Machine) -> void {
    m.part = Part { id: 2 }
}
```
* **逐语句状态**：
  1. 第 ① 步：求值右值 `Part { id: 2 }` 到临时 `__tmp`；
  2. 第 ② 步：`m.part` 存活，将旧 `Part(1)` 按位移入临时 `__old`，将 `__tmp`（`Part(2)`）写入 `m.part`（其间无用户代码，`m.part` 已是完整新值）；
  3. 第 ③ 步：析构 `__old`，调用 `Part.drop` 触发 `DIVIDE_BY_ZERO`；
  4. 钩子帧展开，完成 `__old` 剩余字段第 2 阶段析构；随后展开 `update` 及调用链，当宿主 `m` 析构时，`m.part` 持有完整的 `Part(2)`，其钩子再对 `Part(2)` 执行一次（旧值 `Part(1)` 不再重复析构）。
* **适用条文**：`core/02 §3.1` 第 7 条、`core/02 §3.2` 完整性公理第 1 条、`core/04 §7.6`。
* **结论**：✅。

### S10　自引用赋值 `s = s.sub_string(0, 2)?` 与 `p = rebuild(own p)`
```jenny fragment
var s: String = String.from_str("hello")
s = s.sub_string(0, 2)?

var p: heap Node = new heap Node { id: 1 }
p = rebuild(own p)
```
* **逐语句状态**：
  1. `s = s.sub_string(0, 2)?`：① 先求值右值得到新 `String` 临时 `__tmp`（期间旧 `s` 仍 `Alive`）；② 旧 `s` 移入 `__old`、`__tmp` 写入 `s`；③ `__old` 释放旧母串 `rc--`；
  2. `p = rebuild(own p)`：① 求值右值时 `own p` 将 `σ(p)` 置为 `Moved`（栈槽置 NULL）；② 见 `σ(p) == Moved`，不产生 `__old`，直接写入新指针并置 `Alive`；③ 无 `__old` 析构。
* **适用条文**：`core/02 §3.1` 第 7 条。
* **结论**：✅。

### S11　`Vec.clear()` / `v[i] = own n` 中元素钩子故障
```jenny fragment
var v: Vec<Part> = Vec.new()
v.push(own Part { id: 1 })
v.push(own Part { id: 2 })
v.clear()
```
* **逐语句状态**：
  1. 按完整性公理第 2 条，`v.clear()` 在运行任何元素析构前先将 `v.len` 置为 `0`（元素脱离容器进入临时待析构序列）；
  2. 析构第 1 个元素触发钩子故障；
  3. 临时待析构序列中的剩余元素在展开中继续完成析构；随后宿主 `v` 在帧展开中析构时 `v.len == 0`，只释放空缓冲区，绝不二次析构元素。
* **适用条文**：`core/02 §3.2` 完整性公理第 2 条、`core/02 §3.3` 第 3 类、`core/04 §7.6`。
* **结论**：✅。

### S12　构造事务中途故障：`new heap Pair { a: make_a(), b: make_b_fault() }`
```jenny fragment
val p = new heap Pair { a: make_a(), b: make_b_fault() }
```
* **逐语句状态**：
  1. 按书写顺序先求值 `a: make_a()` 到局部临时 `__t_a`（`σ(__t_a) = Alive`）；
  2. 再求值 `b: make_b_fault()`，发生可恢复故障（或 `?` 提前返回）；
  3. 此时尚未分配 `heap Pair` 堆壳；栈展开按 LIFO 析构 `__t_a`，无半初始化堆壳泄漏或二次释放。
* **适用条文**：`core/02 §3.2` 完整性公理第 3 条、`surface/03 §1.1`。
* **结论**：✅。

### S13　析构钩子内部分移出字段后试图整体借用 `self`
```jenny fragment
impl Bundle {
    pub fn drop(own self) -> void {
        sink(own self.a)
        inspect_bundle(self)
    }
}
```
* **逐语句状态**：
  1. `own self.a` 在 `drop` 钩子内豁免 `E0214`，`self.a` 置 `Moved`（第 2 阶段跳过 `self.a`）；
  2. 下一行 `inspect_bundle(self)` 试图整体借用 `self`，违反“移出字段后不得整体使用 `self`”，编译期报 `E0201` 部分移出变体。
* **适用条文**：`core/02 §3.4` 第 5 条。
* **结论**：✅。

### S14　析构钩子内直接消费 `self` vs 经 `mut self` 间接覆写 `self`
```jenny fragment
impl Gadget {
    pub fn drop(own self) -> void {
        drop self
    }
}
```
* **逐语句状态**：
  1. 钩子体内直接写 `drop self`、`own self` 或 `self = rhs`，编译期报 `E0219_DROP_HOOK_CONSUMES_SELF`；
  2. 若未移出字段而调用 `helper(mut self)` 间接触发 `self = Gadget { ... }`，按覆写三步：① 构造新值 → ② 旧 `self` 移入 `__old`、写入新值 → ③ 析构 `__old`（若无条件覆写则递归至 `STACK_OVERFLOW` 致命故障，有条件终止则回到外层第 2 阶段只析构新值字段，每字段恰好析构一次）。
* **适用条文**：`core/02 §3.4` 第 5 条、`core/02 §3.1` 第 7 条。
* **结论**：✅。

### S15　分支汇合 φ-Join 与循环回边消费
```jenny fragment
var x = new heap Node { id: 1 }
if cond {
    sink(own x)
}
// 汇合点后 x 统一为 Moved
```
* **逐语句状态**：
  1. `then` 分支末 `σ(x) == Moved`，隐式 `else` 分支末 `σ(x) == Alive`；
  2. 编译器在 `else` 末尾静态补齐 `drop x`（并将死槽置 NULL），汇合后 `σ(x) == Moved`，后续若读取 `x` 报 `E0201`。
* **适用条文**：`core/02 §3.1` 第 6 条、`core/02 §2.2`。
* **结论**：✅。

---

## 3. 模式绑定四分流与非拥有绑定消费（S16–S23）

### S16　`TrivialCopy` 模式载荷绑定不锁宿主：`if err is IoError.TimedOut(t) { raise err }`
```jenny fragment
res catch err {
    if err is IoError.TimedOut(t) {
        log_timeout(t)
        raise err
    }
}
```
* **逐语句状态**：
  1. `t: i64` 满足 `TrivialCopy`，按四分流表为按位复制的独立值，**不锁宿主 `err`**（`σ(err) == Alive`）；
  2. 分支内 `raise err` 合法消费并再抛 `err`。
* **适用条文**：`core/02 §4.1` 四分流表、`core/04 §2.3`。
* **结论**：✅。

### S17　`SharedValue` 模式载荷绑定自动 retain，其派生视图不追溯枚举宿主
```jenny fragment
enum Event { Named(String), Empty }

fn handle(mut ev: Event) -> void {
    if ev is Event.Named(name) {
        val v: str = name.as_str()
        ev = Event.Empty
        print(v)
    }
}
```
* **逐语句状态**：
  1. `name: String` 满足 `SharedValue`，模式绑定自动 `retain`（母串 `rc++`），生成独立局部值，**不锁 `ev`**；
  2. `val v: str = name.as_str()` 的 `Origin(v) = {name}`（不追溯到 `ev`）；
  3. `ev = Event.Empty` 覆写 `ev` 并释放旧 `Event.Named` 中的引用（母串 `rc--` 但仍 `>= 1`），`v` 由 `name` 保活直到块末，`print(v)` 安全。
* **适用条文**：`core/02 §4.1` 四分流表。
* **结论**：✅。

### S18　视图（`IsView`）模式载荷绑定复制描述符并继承宿主 Origin
```jenny fragment
enum Token { Ident(str), Eof }

fn bad_escape(s: String) -> Token {
    val tok = Token.Ident(s.as_str())
    if tok is Token.Ident(id) {
        return Token.Ident(id)
    }
    return Token.Eof
}
```
* **逐语句状态**：
  1. `tok` 含视图载荷，`IsView(Token) == true`，`Origin(tok) = {s}`；
  2. `if tok is Token.Ident(id)` 中 `id: str` 为视图载荷，按位复制 16B 描述符，`Origin(id) = Origin(tok) = {s}`；
  3. `return Token.Ident(id)` 试图返回源于按值析构形参 / 局部的视图，按 `core/03 §3.3` 报 `E0207`。
* **适用条文**：`core/02 §4.1` 四分流表、`core/03 §1.2`、`core/03 §3.3`。
* **结论**：✅。

### S19　`UniqueMove` 模式载荷借用绑定锁宿主，禁止分支内覆写宿主
```jenny fragment
enum Packet { Data(Vec<u8>), Ping }

fn bad_mutate(mut pkt: Packet) -> void {
    if pkt is Packet.Data(payload) {
        pkt = Packet.Ping
        print(payload.len())
    }
}
```
* **逐语句状态**：
  1. `payload: Vec<u8>` 为 `UniqueMove`，产生借用绑定 `σ(payload) = Borrowed(pkt)`，分支期间锁定 `pkt`；
  2. `pkt = Packet.Ping` 命中宿主锁，报 `E0202`。
* **适用条文**：`core/02 §4.1–§4.3`。
* **结论**：✅。

### S20　非拥有绑定在消费位置的四分流（不写 `own` vs 显式写 `own`）
```jenny fragment
fn ret_copy(n: i64) -> i64 { return n }
fn ret_shared(s: String) -> String { return s }
fn ret_view(v: str) -> str { return v }
fn ret_unique(b: heap Node) -> heap Node { return b }
fn explicit_own_shared(s: String) -> String { return own s }
```
* **逐语句状态**：
  1. `ret_copy`：只读形参 `n: i64`（非拥有），`return n` 按 `TrivialCopy` 按位复制，合法 ✅；
  2. `ret_shared`：只读形参 `s: String`（非拥有），`return s` 按 `SharedValue` 自动 `retain` 复制，合法 ✅；
  3. `ret_view`：只读形参 `v: str`（非拥有），`return v` 按位复制描述符，单源直通合法 ✅；
  4. `ret_unique`：只读形参 `b: heap Node`（`UniqueMove`），`return b` 报 `E0211` 绑定变体 ❌；
  5. `explicit_own_shared`：对非拥有绑定 `s` **显式写 `own s`**，一律报 `E0211` 绑定变体 ❌。
* **适用条文**：`core/02 §3.1` 第 4 条。
* **结论**：✅。

### S21　`for` 遍历 `own` 配对规则
```jenny fragment
for own x in v { sink(own x) }
for x in own v { inspect(x) }
```
* **逐语句状态**：
  1. 第一行从借用容器移出元素，第二行消费容器却只借用元素；
  2. 两处 `own` 未同时出现或同时省略，均报 `E0211` 绑定变体。
* **适用条文**：`core/02 §4.5`。
* **结论**：✅。

### S22　空位特例 `heap? T` 与无空位 `String?` 的消费型解构对比
```jenny fragment
var p_opt: heap? Node = new heap Node { id: 1 }
if p_opt is some(own n) {
    sink(own n)
}
val ok_null: bool = p_opt == null

var s_opt: String? = String.from_str("hi")
if s_opt is some(own s) {
    sink_str(own s)
}
print(s_opt)
```
* **逐语句状态**：
  1. `p_opt: heap? Node` 具 8B 空位优化，`some(own n)` 消费后 `p_opt` 置 `null`、状态仍为 `Alive`，后续 `p_opt == null` 合法 ✅；
  2. `s_opt: String?` 为宽带标签无空位类型，`some(own s)` 使 `s_opt` 整体置 `Moved`，后续 `print(s_opt)` 报 `E0201` ❌。
* **适用条文**：`core/02 §4.3`、`core/02 §5` 反例 9 / 正例 18。
* **结论**：✅。

### S23　窄化锁：`if p_opt != null` 与 `p_opt?.` 链内覆写宿主
```jenny fragment
if p_opt != null {
    p_opt = null
}
```
* **逐语句状态**：
  1. `if p_opt != null` 的 `then` 分支内 `p_opt` 处于窄化锁锁定状态；
  2. `p_opt = null` 命中窄化锁，报 `E0202`。
* **适用条文**：`core/02 §4.3` 窄化锁。
* **结论**：✅。

---

## 4. 下标位置、Origin 演算与 `§3.3a` 视图写入 `mut` 规则（S24–S33）

### S24　`return v[0].as_str()`：下标作接收者时是位置（Place）
```jenny fragment
fn first_str(v: Vec<String>) -> str {
    return v[0].as_str()
}
```
* **逐语句状态**：
  1. `v[0]` 作为 `.as_str()` 的接收者，按位置（place）处理，不执行 `SharedValue` retain 产生临时 `String`；
  2. `Origin(v[0].as_str()) = Origin(v[0]) = Origin(v) = {v}`；
  3. `v` 是唯一视图源形参，按 `core/03 §3.3` 单源直通合法返回。
* **适用条文**：`core/03 §2`、`core/01 §2`、`core/03 §3.3`。
* **结论**：✅。

### S25　`val s = v[0]` 绑定到变量时走三分流
```jenny fragment
fn first_owned(v: Vec<String>) -> str {
    val s: String = v[0]
    return s.as_str()
}
```
* **逐语句状态**：
  1. `v[0]` 绑定到局部变量 `s: String`，触发三分流中的 `SharedValue` retain，`s` 为独立新值，`Origin(s) = {s}`；
  2. `return s.as_str()` 的 `Origin = {s}`（函数局部变量），在函数出口 `s` 销毁，报 `E0207`。
* **适用条文**：`core/03 §2`、`core/03 §3.3`。
* **结论**：✅。

### S26　`§3.3a` 正例与调用方吸收：`set(mut h, t.as_str())`
```jenny fragment
struct Holder { s: str }
fn set(mut h: Holder, s: str) -> void {
    h.s = s
}

fn caller() -> void {
    var h = Holder { s: "lit" }
    {
        val t: String = String.from_str("short")
        set(mut h, t.as_str())
    }
    print(h.s)
}
```
* **逐语句状态**：
  1. 被调方 `set`：`s: str` 是类型为视图的形参，`Origin(s) = {s}` 满足 `§3.3a` 第 1 条；
  2. 调用方 `caller`：`set(mut h, t.as_str())` 返回后，`IsView(Holder) == true`，`Origin(h)` 并入视图实参 `t.as_str()` 的 `Origin = {t}`，变为 `{Static, t}`；
  3. 内层块出口 `t` 先于外层 `h` 死亡，报 `E0202` / `E0203`。
* **适用条文**：`core/03 §3.3a` 第 1–2 条。
* **结论**：✅。

### S27　`§3.3a` 被调方拦截：局部源、`own String` 形参、只读 `String` 形参写入 `mut h`
```jenny fragment
fn bad1(mut h: Holder) -> void {
    val local = String.from_str("a")
    h.s = local.as_str()
}
fn bad2(mut h: Holder, own s: String) -> void {
    h.s = s.as_str()
}
fn bad3(mut h: Holder, s: String) -> void {
    h.s = s.as_str()
}
```
* **逐语句状态**：
  1. `bad1`：`Origin = {local}`（局部变量），不满足 `§3.3a` 第 1 条，报 `E0203`；
  2. `bad2`：`s: String` 为 `own` 非视图形参，报 `E0203`；
  3. `bad3`：`s: String` 为非视图类型的借用形参（不在 `{Static} ∪ {类型为视图或为泛型形参的形参}` 中），报 `E0203`。
* **适用条文**：`core/03 §3.3a` 第 1 条。
* **结论**：✅。

### S28　对抗反例（🔴 `B-W1/D-1`）：泛型形参 `T` 经 trait 方法借出具体视图写入 `mut` 形参
```jenny fragment
trait AsStr {
    fn as_str(self) -> str
}
impl AsStr for String {
    fn as_str(self) -> str { return self.as_str() }
}

// 变体 A：own x: T 在函数出口析构
fn leak_own<T: AsStr>(mut h: Holder, own x: T) -> void {
    h.s = x.as_str()
}

// 变体 B：只读借用 x: T 在调用点以 String 实例化
fn leak_borrow<T: AsStr>(mut h: Holder, x: T) -> void {
    h.s = x.as_str()
}

fn exploit() -> void {
    var h = Holder { s: "static" }
    {
        val s: String = String.from_str("dynamic")
        leak_borrow(mut h, s)
    }
    print(h.s)
}
```
* **逐语句状态**：
  1. 在 `leak_own` 与 `leak_borrow` 定义处：`x` 是类型为泛型形参 `T` 的形参；`x.as_str()` 单源直通（`core/03 §3.3` 第 2 条），故 $\text{Origin}(x.\text{as\_str}()) = \{x\}$；
  2. 核对 `core/03 §3.3a` 第 1 条原文：“写入 `mut` 形参或 `mut self` 所指位置（含其内部路径）的视图 $e$，须满足 $\text{Origin}(e) \subseteq \{\texttt{Static}\} \cup \{p \mid p \text{ 是类型为视图或为泛型形参的形参}\}$”——由于 `x` 的类型确实是泛型形参 `T`，`leak_own` 与 `leak_borrow` 在定义处**双双通过检查**！
  3. **变体 A 的 UAF**：调用 `leak_own(mut h, own String.from_str("dyn"))` 时，`leak_own` 函数出口经类型字典 `drop_fn` 释放 `x`（`core/03 §3.2` 出口时序规定块出口先结束视图 `Live` 再析构源，不报 `E0202`），`h.s` 在 `leak_own` 返回那一刻已指向释放的堆内存（**UAF**）；
  4. **变体 B 的 UAF**：在 `exploit()` 中调用 `leak_borrow(mut h, s)` 时，实例化 `T := String`。核对 `core/03 §3.3a` 第 2 条调用方规则：“并入本次调用全部视图实参的 Origin（视图实参含视图类型的 `own` 实参，以及**以视图实例化的泛型形参**）”。因为 `T` 是以非视图类型 `String`（`¬IsView(String)`）实例化的，`s` **不是视图实参**，`Origin(h)` 保持 `{Static}` 不变！内层块结束时 `s` 正常析构，`print(h.s)` 读取已释放内存（**UAF**）。
* **违反公理**：`core/03 §3.1`（禁止超寿命驻留）与 `§3.2`（活跃区间源冻结）。
* **适用条文**：`core/03 §3.3a` 第 1–2 条、`next/01 §4.1 K1` 第 4 条。
* **结论**：**🔴 `B-W1/D-1`**。泛型形参 `p: T` 仅当写入值本身是 `T`（或含 `T` 的聚合，不经方法从 `p` 借出新视图）时才可作为透传源；一旦对 `p: T` 调用方法派生出具体视图 `str` / `[]U`，`p` 即为被借用的非视图存储源，必须在定义处按 `E0203` 拒绝。

### S29　`mut self` 方法复制视图接收者：`src_holder.copy_into(mut dst_holder)`（🟡 `B-W1/D-3`）
```jenny fragment
impl Holder {
    fn copy_into(self, mut dst: Holder) -> void {
        dst.s = self.s
    }
}
```
* **逐语句状态**：
  1. 被调方：`self: Holder` 是视图类型形参，`dst.s = self.s` 满足 `§3.3a` 第 1 条；
  2. 调用方：`src.copy_into(mut dst)` 中，`src` 是只读接收者（`IsView(Holder) == true`）。`§3.3a` 第 2 条左端写“凡类型满足 `IsView` 的 `mut` 实参与 `mut self` 接收者”，右端写“并入本次调用全部视图实参的 Origin”，未像 `§3.3` 第 2 条那样写明“（含 `self`）”。
* **适用条文**：`core/03 §3.3a` 第 2 条。
* **结论**：**🟡 `B-W1/D-3`**（措辞宜补“含满足 `IsView` 的 `self` 接收者”，消除接收者/实参对立解读）。

### S30　视图类型的 `own` 实参传入 `Fiber`：`spawn_local(own serve(own req_view))`
```jenny fragment
struct ReqView { path: str, id: i64 }
async fn serve(own req: ReqView) -> i64 { return req.id }

async fn bad_spawn(s: String) -> void ! TaskError {
    val r = ReqView { path: s.as_str(), id: 1 }
    val fut = serve(own r)
    val cf = fiber.spawn_local(own fut)?
}
```
* **逐语句状态**：
  1. `ReqView` 含 `str` 字段，`IsView(ReqView) == true`，`Origin(r) = {s}`；
  2. `serve(own r)` 中 `own r` 虽为 `own` 实参，但类型是视图且 `Origin(r) = {s} ⊈ {Static}`，按 `core/03 §1.1` 计入借用实参，`Origin(fut) = {s}`，不享零借用豁免；
  3. `fiber.spawn_local(own fut)` 因 `fut` 不满足零借用豁免，报 `E0205`。
* **适用条文**：`core/03 §1.1`、`next/02 §2.3`。
* **结论**：✅（C-02 已闭合）。

### S31　对抗反例（🔴 `B-W1/D-2`）：`async fn` 从 `arena Node`（`TrivialCopy`）返回 `str` 视图，获 `Fiber` 零借用豁免
```jenny fragment
async fn async_title(n: arena Node) -> str ! ArenaError {
    return n.get()?.name
}

async fn exploit(own a: BumpArena) -> void ! AnyError {
    val n: arena Node = new arena(mut a) Node { name: ... }
    val fut: Fiber<str ! ArenaError> = async_title(n)
    val cf: CompletionFuture<str, ArenaError> = fiber.spawn_local(own fut)?
    val s: str = cf.await?
    drop a
    print(s)
}
```
* **逐语句状态**：
  1. 在 `async_title(n: arena Node) -> str ! ArenaError` 定义处：`n` 是直接 `arena` 形参（非按值搬入帧的 >16B 值/`String`/`mut` 形参），按 `next/04 §4.2`（经参数直通返回时计数交接）合法返回 `n.get()?.name`；
  2. 在 `exploit` 中调用 `val fut = async_title(n)`：核对 `core/03 §1.1` 第 30 行“借用实参：除下列三种外，全部实参都算借用实参——(1) `own` 形参的实参（非视图）；**(2) 默认只读形参中按位复制进帧的 `TrivialCopy` 值**；(3) `Origin ⊆ {Static}` 的视图”；
  3. `n: arena Node` 是 16B `TrivialCopy`（`core/00 §3.2`、`next/04 §1.1`），命中第 (2) 项豁免！因此 `async_title(n)` 被判定为**无借用实参**，`fut` 获得**零借用豁免**（$\text{Origin}(\text{fut}) = \emptyset$）；
  4. 由此引发三重破坏：
     - **破坏 ①（视图入堆 / 跨任务逃逸）**：`fut` 因获零借用豁免可合法传入 `fiber.spawn_local(own fut)`，`CompletionFuture<str, ArenaError>` 将栈视图 `str` 存入堆上共享状态块；
     - **破坏 ②（预取读者计数失联泄漏）**：`async_title` 在 `return` 处对 `n` 的域预取了 `+1` 读者计数，但 `cf.await?`（或丢弃 `cf` 分离）处只有 `CompletionFuture<str, ArenaError>`，已擦除 `n` 的 `(idx, gen)`，调用方永远无法释放该预取计数；
     - **破坏 ③（Origin 丢失致 UAF）**：即便不经过 `spawn_local`，直接写 `val fut = async_title(n); val s = fut.await?`，若 `fut` 被判为零借用豁免（`Origin(fut) = {Static}`），则 `s: str` 的 `Origin` 成为 `{Static}`，允许将 `s` 装入 `new heap BoxedStr { s: s }` 长期驻留；待局部返回视图计数在作用域末释放、随后 `drop a` 释放底层块后，`BoxedStr.s` 指向已释放内存（**UAF**）。
* **违反公理**：`core/03 §3.1`（禁止视图超寿命驻留）、`next/04 §2 / §4.2`（arena 派生视图存活期保活与计数成对释放）。
* **适用条文**：`core/03 §1.1`、`next/04 §4.2`、`next/02 §2.3`。
* **结论**：**🔴 `B-W1/D-2`**。返回类型满足 `IsView` 的 `async fn` 中，可作为返回视图源的 `arena T` / `arena str` 形参必须计入 `Fiber` 的借用实参（不适用 `TrivialCopy` 零借用豁免，且该 `Fiber` 只能在直接调用表达式处 `.await` 以完成计数交接）；同时 `CompletionFuture<T, E>` / `CompletionSender<T, E>` / `LocalChannel<T>` 须禁止 `IsView(T)`。

### S32　闭包视图两分：零捕获构造点直返 vs 形参闭包禁返回
```jenny fragment
fn make_adder() -> fn(i64) -> i64 {
    return fn(x: i64) -> i64 => x + 1
}
fn forward_cb(cb: fn(i64) -> i64) -> fn(i64) -> i64 {
    return cb
}
```
* **逐语句状态**：
  1. `make_adder`：零捕获闭包在构造点豁免，合法返回 ✅；
  2. `forward_cb`：形参 `cb: fn(i64) -> i64` 按参数层规则只覆盖本次调用，返回报 `E0205` ❌。
* **适用条文**：`core/03 §1.1`、`core/03 §3.5`。
* **结论**：✅。

### S33　`fn[copy v]` 捕获视图被拒（`E0225`）
```jenny fragment
fn bad_capture(s: str) -> void {
    val f = fn[copy s]() -> i64 => s.len()
}
```
* **逐语句状态**：
  1. `s: str` 为视图，与四特征正交，不满足 `TrivialCopy ∨ SharedValue`；
  2. `fn[copy s]` 报 `E0225_COPY_CAPTURE_NOT_COPYABLE`。
* **适用条文**：`core/02 §1`、`core/02 §4.6`。
* **结论**：✅。

---

## 5. 错误值、parent 链、Effect 与故障归级（S34–S38）

### S34　错误载荷限定平凡值 + 字符串进节点 + `parent` 链迭代析构
```jenny fragment
pub error AppError {
    BadInput { line: i32, col: i32 } = "bad input"
    IoFailed { path: String, parent: AnyError } = "io failed"
}
```
* **逐语句状态**：
  1. `BadInput`：两个 `i32` 共 8B，`TrivialCopy ∧ Send`，内联于 16B 错误值 `payload` 寄存器，该变体无节点分配；
  2. `IoFailed`：含 `String` 与 `parent: AnyError`，采用 24B+ `heap ErrorNode` 节点布局，`AppError` 整体归 `UniqueMove ∧ Send`；
  3. 丢弃 `IoFailed` 时，`drop_payload_fn` 对 `path` 执行 `rc--` 并沿 `parent` 链迭代释放节点，C 栈深度 $O(1)$。
* **适用条文**：`core/04 §2.2–§2.4`。
* **结论**：✅。

### S35　`own parent` 解包消耗整枚外层错误 vs `into_parent` 拆链
```jenny fragment
res catch err {
    if err is AppError.IoFailed { path, own parent } {
        handle_inner(own parent)
    }
}
```
* **逐语句状态**：
  1. `path: String` 按 `SharedValue` retain 绑定，`own parent` 为消费型绑定；
  2. 匹配成功后外层 `err` 整体置 `Moved`，外层节点壳与原 `path` 引用随解包完成清理，无空洞、无二次释放。
* **适用条文**：`core/04 §2.4` 第 2–3 条、`core/02 §4.1`。
* **结论**：✅。

### S36　故障归级新顺序：非根隔离单元内触发 `REFCOUNT_SATURATED`
```jenny fragment
// 在 StrandSerial 隔离单元内，String 或 gc 对象引用计数进入饱和区
```
* **逐语句状态**：
  1. 按 `core/04 §7.3` 新三步顺序：① 运行时不变式未被破坏（饱和后不再增减，不会回绕提前释放）→ ② 只是资源不能经计数释放、存活值语义不受影响 → **判定为轻微级**（在进入第 ③ 步“有隔离单元则可恢复”之前即已返回）；
  2. 仅记录 `REFCOUNT_SATURATED` 诊断事件，继续执行，**不会误拆除所在 `StrandSerial` 单元**。
* **适用条文**：`core/04 §7.3`、`next/08 §4`。
* **结论**：✅（C-43 已闭合）。

### S37　`uncheck` 围栏证明失败报 `E0711` 不回退运行期检查
```jenny fragment
fn bad_uncheck(xs: []i64, i: i64) -> i64 {
    uncheck(xs) {
        return xs[i]
    }
}
```
* **逐语句状态**：
  1. `i` 无 `0 <= i && i < xs.len()` 的支配路径证明；
  2. BoundsProver 证明失败，直接报编译期错误 `E0711_UNPROVEN_BOUNDS_CONTAINMENT`（附反例），绝不静默插入运行期边界检查。
* **适用条文**：`core/04 §5.3`。
* **结论**：✅。

### S38　算术溢出 / 除零 vs `.as<T>()` 饱和截断
```jenny fragment
val a: i8 = (300).as<i8>()
val b: i32 = (1e20).as<i32>()
val c: i64 = x / 0
```
* **逐语句状态**：
  1. `(300).as<i8>()` 按位截断，永不故障；
  2. `(1e20).as<i32>()` 浮点转整数按饱和转换（`NaN -> 0`），永不故障；
  3. `x / 0` 触发可恢复级故障 `DIVIDE_BY_ZERO`，开发与发布构建一致。
* **适用条文**：`core/01 §1.3`、`core/04 §7.5`。
* **结论**：✅。
