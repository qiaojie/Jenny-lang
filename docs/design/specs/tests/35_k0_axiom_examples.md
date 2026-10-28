# 35 号：K0 公理正反例语料（C5 判据 (c)）

> **日期**：2026-10-28
> **依据**：[K0 第 4 版](../../memory/k0_memory_axioms.md) §5、§6；[存储类别卡片](../../memory/storage_class_cards.md)；[C5 落地映射计划](../../../plan/k0_c5_landing_plan.md) §5、§8。
> **性质**：测试语料。本文件不是规范卷，不改规范与编译器；规范卷示例随 K5 后的落地批次同步。
> **实跑**：`node compiler/tools/k0_axiom_examples.ts`（只读脚本，抽取本文件中信息串以 `jenny k0` 开头的围栏，逐条交给现行编译器）。结果见 §6。

---

## 1. 约定

每条语料一个围栏，信息串为 `jenny k0 <ID> mode=<模式> expect=<码>`：

- **ID**：`<公理>-P<n>` 为正例，`<公理>-N<n>` 为反例；
- **模式**：
  - `run`：现行编译器可验证。实际诊断码集合须与 `expect` 相等（`-` 表示零诊断），不符即失败；
  - `gap`：属核心层，现行码已登记，但承担组件尚未实现（第二批及第一批中的漏报项）。脚本只报告实际码；一旦命中，提示升为 `run`；
  - `parse`：扩展层与边界层的待验证语料（第三批），只检查现行解析器能否解析，不断言语义；
- **期望**：诊断码写短码（`E0201`）；运行期故障与错误写名称（`RUNTIME_BORROW_VIOLATION`、`ArenaError.Invalid`）；尚未登记的写 C5 计划 §3 的草案号（`D-1`）。脚本只比较 `E` / `W` 码；运行期名称与草案号在 `gap` / `parse` 模式下只作记录。

每条语料下方写明：依据的公理与卡片行、期望结果、验证状态与承担组件（C5 计划 §4 的 K-1 至 K-7；C2、C3、C4 指[编译器重构计划](../../../plan/compiler_rearchitecture_plan.md)的切片，K-1 至 K-7 的输入输出见该计划 §8）。

**验证状态**：

| 状态 | 含义 |
| :--- | :--- |
| ✅ 实跑通过 | `run` 模式，现行编译器结果与期望一致 |
| ◐ 待 C3 / C4 | 现行码，组件在 M2 / M3 排期内 |
| ◐ 待 M2 / M5 / M6 | 组件已在编译器重构计划 §8 命名并排期 |
| ◐ 待登记 | 依赖 C5 计划 §3 的诊断草案，K5 后登记 |

C5 计划 §8.1 把“C5 映射完成”与“实现验证完成”分开：本文件的 `gap` 与 `parse` 语料满足前者，实现验证由所属里程碑完成。

---

## 2. 第一批：核心层，现行编译器可验证

### A1　所有权树

依据：A1；栈卡片、原生堆：独占卡片第 1、4、14 行。

```jenny k0 A1-P1 mode=run expect=-
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn good(own p: heap Node) {
  take(own p)
}
```

易主恰好一次。✅ 期望零诊断。承担：C2 `ownership_checker`。

```jenny k0 A1-N1 mode=run expect=E0201
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn bad(own p: heap Node) {
  take(own p)
  take(own p)
}
```

易主后再使用：第二个所有者链不存在。期望 `E0201`。

```jenny k0 A1-N2 mode=run expect=E0211
struct Node { v: i64 }
fn use(p: heap Node) {}
fn bad(p: heap Node) {
  val q = p
  use(p)
}
```

易主须显式 `own`（显式性部分为策略）。期望 `E0211`。

```jenny k0 A1-P2 mode=run expect=-
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn join(own p: heap Node, flag: bool) {
  if flag {
    take(own p)
  }
}
```

φ-Join 补齐析构：未移交的路径在汇合前静默析构，`p` 恰好析构一次。期望零诊断。

```jenny k0 A1-N3 mode=run expect=E0201
struct Node { v: i64 }
fn take(own p: heap Node) {}
fn bad(own p: heap Node, n: i64) {
  var i: i64 = 0
  while i < n {
    take(own p)
    i += 1
  }
}
```

回边上已移交：第二次迭代的所有者不存在。期望 `E0201`（C2.3 回边规则）。

### A2　完整性

依据：A2；core/02 §3.1 第 7 条、§3.2。

```jenny k0 A2-P1 mode=run expect=-
fn grow(own s: String) -> String {
  return s
}
fn good(own s: String) {
  var t = own s
  t = grow(own t)
}
```

覆写三步：先求右值（消费 `t`），不再析构旧值，`t` 复活。期望零诊断。

```jenny k0 A2-N1 mode=run expect=E0214
struct Buf { ptr: heap u8 }
fn free(own p: heap u8) {}
impl Buf {
  fn drop(own self) {
    free(own self.ptr)
  }
}
fn bad(own b: Buf) {
  val p = own b.ptr
}
```

带自定义 `drop` 的值被部分移出，析构时会观察到空洞。期望 `E0214`。

```jenny k0 A2-P2 mode=run expect=-
struct Buf { ptr: heap u8 }
fn free(own p: heap u8) {}
impl Buf {
  fn drop(own self) {
    free(own self.ptr)
  }
}
```

析构钩子体内是第二阶段，逐字段移出合法。期望零诊断。

> 构造事务（全部初始化式成功后才分配并移入）与白盒容器“先收缩边界再析构元素”属代码生成次序，须运行级用例，归 C3 后端；见 A2-P3。

```jenny k0 A2-P3 mode=gap expect=-
struct Pair { a: heap Node, b: heap Node }
struct Node { v: i64 }
fn make(v: i64) -> heap Node ! AnyError {
  return new heap Node { v: v }
}
fn build() -> Pair ! AnyError {
  return Pair { a: make(1)?, b: make(2)? }
}
```

第二个初始化式失败时，已求出的 `a` 析构一次，`Pair` 从未存在。期望：静态零诊断；运行级断言“`b` 失败时 `Node(1)` 析构 1 次”。◐ 待 C3 后端（运行级用例）。

### A3　借用状态（同步部分）

依据：A3；core/02 §2.1、§3.1；原生堆：独占卡片第 7 行。

```jenny k0 A3-P1 mode=run expect=-
fn bump(mut n: i64) {
  n += 1
}
fn good() {
  var x: i64 = 0
  bump(mut x)
}
```

调用点写明 `mut`，可变绑定出借。期望零诊断。

```jenny k0 A3-N1 mode=run expect=E0106
fn bad(n: i64) {
  n = 1
}
```

只读借用期间改写。期望 `E0106`。

```jenny k0 A3-N2 mode=run expect=E0106
fn bump(mut n: i64) {
  n += 1
}
fn bad() {
  var x: i64 = 0
  bump(x)
}
```

`mut` 形参缺调用点标注：独占借用必须看得见。期望 `E0106`。

```jenny k0 A3-N3 mode=gap expect=E0106
fn pair(mut a: i64, mut b: i64) {}
fn bad() {
  var a: i64 = 0
  pair(mut a, mut a)
}
```

第二位置命中已预订的 `mut` 借用（core/02 §2.1 第 3 条，F7）。期望 `E0106`。◐ 待 C3（同根进入序未实现，现行检查器漏报）。

```jenny k0 A3-N4 mode=gap expect=E0106
fn pair(mut a: i64, b: i64) {}
fn bad() {
  var a: i64 = 0
  pair(mut a, a)
}
```

只读命中 `MutBorrowed`（`E0106` 变体）。◐ 待 C3。

```jenny k0 A3-N5 mode=gap expect=E0201
struct Node { v: i64 }
impl Node {
  fn absorb(mut self, own other: heap Node) {}
}
fn bad(own p: heap Node) {
  p.absorb(own p)
}
```

接收者先借用，`own` 实参命中同根（core/02 F7 反例 8 的 `p.extend(own p)`）。期望 `E0201`。◐ 待 C3。

### A5　冻结

依据：A5；core/03 §3.2；原生堆：独占卡片第 3、7 行。

```jenny k0 A5-P1 mode=gap expect=-
fn last_len(s: String) -> i64 {
  val v: str = s.as_str()
  return v.len
}
```

视图与源同点死亡：出口先结束 `v` 的 Live，再析构 `s`。期望零诊断。◐ 待 C3（`view_origin_checker`；现行编译器不做视图分析，零诊断不构成验证）。

```jenny k0 A5-N1 mode=gap expect=E0202
struct Elem { v: i64 }
fn bad(own v: Vec<Elem>, own e: Elem) {
  val s: []Elem = v.as_slice()
  v.push(own e)
  print(s[0])
}
```

视图活跃期改写源。期望 `E0202`。◐ 待 C3。

```jenny k0 A5-N2 mode=gap expect=E0202
struct Elem { v: i64 }
fn bad(own v: Vec<Elem>, own e: Elem) {
  for item in v {
    v.push(own e)
  }
}
```

`for` 迭代冻结。期望 `E0202`。◐ 待 C3。

### A8　空间安全

依据：A8；core/01 §2、core/04 §5.3。

```jenny k0 A8-P1 mode=gap expect=-
pub fn sum_prefix(buf: []i64, n: i64) -> i64 {
  var acc: i64 = 0
  guard n <= buf.len else { return acc }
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

`uncheck` 围栏内每次下标都有支配 guard。期望零诊断。◐ 待 C4（BoundsProver）。

```jenny k0 A8-N1 mode=gap expect=E0711
fn bad(buf: []u8, i: i64) -> u8 {
  uncheck(buf) {
    val x: u8 = buf[i]
    return x
  }
  return 0
}
```

围栏内下标未证明在界内。期望 `E0711`。◐ 待 C4。

```jenny k0 A8-P2 mode=gap expect=-
fn at(xs: []i64, i: i64) -> i64 {
  return xs[i]
}
```

围栏外的默认下标走运行期检查：静态零诊断，`i` 越界时报 `INDEX_OUT_OF_BOUNDS`，先于访问。◐ 待 C3 后端（运行级用例）。

---

## 3. 第二批：核心层，待 M2 / C3

### A3　借用状态（K6 预订与激活）

依据：A3；K6 §3.2、§6；原生堆：独占卡片第 7 行。

```jenny k0 A3-P2 mode=gap expect=-
struct Item { n: i64 }
impl Item {
  fn add(mut self, k: i64) {}
}
fn good(mut v: Vec<Item>, i: i64) {
  v[i].add(v.len())
}
```

`v.len()` 在接收者激活前求值完毕。期望零诊断。◐ 待 C3。

```jenny k0 A3-N6 mode=gap expect=E0106
struct Item { n: i64 }
impl Item {
  fn add(mut self, k: i64) {}
}
fn push_and_get(mut v: Vec<Item>) -> i64 {
  return 0
}
fn bad(mut v: Vec<Item>, i: i64) {
  v[i].add(push_and_get(mut v))
}
```

下标接收者的预订作用于容器根，实参的 `mut v` 命中预订。期望 `E0106`。◐ 待 C3。

```jenny k0 A3-N7 mode=gap expect=E0106
fn bad(mut v: String) {
  v.push_str(v.as_str())
}
```

接收者 `mut` 预订后，实参视图命中同根（core/02 §2.1）。期望 `E0106`。◐ 待 C3。

### A4　来源

依据：A4；core/03 §2、§3.3；Arena 卡片第 6 行、托管堆卡片第 2 行（扩展部分见第三批）。

```jenny k0 A4-P1 mode=gap expect=-
fn head_of(s: str, n: i64) -> str {
  return s.sub_view(0, n)
}
```

单源直通：`Origin(返回值) = {s}`，`s` 是调用方提供的借用形参。期望零诊断。◐ 待 C3。

```jenny k0 A4-N1 mode=gap expect=E0207
fn bad() -> str {
  val local: String = String.from_str("x")
  return local.as_str()
}
```

返回视图的 `Origin` 落在本函数局部。期望 `E0207`。◐ 待 C3。

```jenny k0 A4-N2 mode=gap expect=E0207
fn first(own s: String) -> str {
  return s.as_str()
}
```

按值入帧的 `own` 形参不作返回视图源（D-1′、N1）。期望 `E0207`。◐ 待 C3。

> 两层摘要（`FlowImpl`）的告警 D-4 待登记后补正反例；承担组件 K-1（M2 / C3 后续切片）。

### A6　寿命

依据：A6；core/03 §3.1、§3.4、§3.5；core/02 §3.4。

```jenny k0 A6-P1 mode=gap expect=-
fn make_inc() -> fn(i64) -> i64 {
  return fn(x: i64) -> i64 { x + 1 }
}
```

零捕获闭包在构造点直返（F5 豁免）。期望零诊断。◐ 待 C3。

```jenny k0 A6-N1 mode=gap expect=E0203
struct Header {
  name: str
}
fn bad(s: str) -> heap Header {
  return new heap Header { name: s }
}
```

视图类型驻留堆上，比其 `Origin` 长寿。期望 `E0203`。◐ 待 C3。

```jenny k0 A6-N2 mode=gap expect=E0205
fn keep(f: fn(i64) -> void) {}
fn bad() {
  var n: i64 = 0
  keep(fn[mut n](x: i64) -> void { n += x })
}
```

含借用捕获的栈闭包经形参逃逸（类型层保守：`fn(A) -> B` 一律 `IsView`）。期望 `E0205`。◐ 待 C3。

```jenny k0 A6-N3 mode=gap expect=D-1
struct Header {
  name: str
}
impl Header {
  fn drop(own self) {}
}
```

满足 `IsView` 的类型定义用户 `drop` 钩子。期望 D-1（待登记，M-K1-11）。◐ 待登记 + K-2 类型良构检查（M5）。

---

## 4. 第三批：扩展层与边界层，待 M5 / M6

素材取自已裁定方案中的推演场景：[H1](../../memory/draft/h1_async_mut_inplace_proposal.md) S1–S15、[33 号](./33_card1_fiberlocal_workstealing_dry_run.md)、[34 号](./34_k0v4_rev1_directed_reverify.md)、[K6](../../memory/draft/k6_place_and_evaluation_draft.md) §6、[K7](../../memory/draft/k7_teardown_continuation_draft.md) §9、[访问 API](../../memory/draft/fiberlocal_access_api_draft.md) §7。语法按现行 next/ 各卷书写，表达式位置不写类型实参（next/00 G5，见 §6.3 F-1）；arena 分配按 M-F2-01 写 `new arena(a)`（见 F-2）。`mode=parse` 只检查可解析性，运行期结果写在说明里。

### A7　地址稳定

依据：A7；异步帧卡片第 1、17 行；原生堆：计数卡片第 2 行；H1 S13；34 号 RV3-1。

```jenny k0 A7-N1 mode=parse expect=E0712
async fn tick() -> void ! AnyError {
  return
}
async fn bad() -> void ! AnyError {
  val s: String = String.from_str("short")
  val v: str = s.as_str()
  tick().await?
  print(v)
  return
}
```

未固定帧的内联存储（SSO 下 `s` 的内容）在挂起点可搬移，视图 `v` 跨越它。期望 `E0712`。◐ 待 M6（K-3 异步降级）。

```jenny k0 A7-N2 mode=parse expect=E0712
async fn tick() -> void ! AnyError {
  return
}
async fn bad(n: i64?) -> void ! AnyError {
  var box: i64? = n
  if box is some(x) {
    tick().await?
    print(x)
  }
  return
}
```

借用绑定 `x` 由帧内联宿主投影而来，按目标存储判定（M-AX-09：`E0712` 主体扩到一切地址引用，D-7）。期望 `E0712`（扩义后）。◐ 待登记（D-7）+ M6。

```jenny k0 A7-P1 mode=parse expect=-
async fn mutate(mut v: String) -> void ! AnyError {
  val s: str = v.as_str()
  tick().await?
  print(s)
  return
}
async fn tick() -> void ! AnyError {
  return
}
```

H1 S13：`v` 的目标在出借方帧内，出借帧在区间内固定，视图 Live 不超出被调方执行。期望零诊断（表达力放宽，是否在表面开放见 H1 §8 第 2 条）。◐ 待 M6。

### A9　共享边见证

依据：A9；托管堆卡片第 6–8 行与 §5；句柄卡片第 6–8 行；`FiberLocal` 槽卡片第 6–8 行；访问 API §9.3。

```jenny k0 A9-N1 mode=parse expect=E0215
struct Doc { title: String }
fn bad(d: gc Doc) -> i64 {
  val t: str = d.title.as_str()
  return t.len
}
```

托管对象不派生视图（托管堆卡片第 2 行）。期望 `E0215`。◐ 待 M5（K-4）。

```jenny k0 A9-P1 mode=parse expect=-
struct Session { user_id: i64 }
fn coherence(v: Vec<Session>, i: i64) -> void {
  rcheck(v) {
    val g: borrow Session = v[i]
    print(g.user_id)
  }
}
```

动态下标处静态知识缺席，`rcheck` 围栏显式申请运行期见证；围栏出口 guard 级联析构。期望零诊断；冲突时 `RUNTIME_BORROW_VIOLATION`。◐ 待 M5（K-4 + K-6）。

```jenny k0 A9-N2 mode=parse expect=D-2
static COUNTER: FiberLocal<i64> =
    FiberLocal.define(fn() -> i64 { return 0 })

fn bad() -> i64 {
  return COUNTER.read(fn(n: i64) -> i64 {
    return COUNTER.write(fn(mut m: i64) -> i64 {
      m += 1
      return m
    })
  })
}
```

同键 `read` 内 `write`，摘要可证冲突，按 E-3′ 编译期拒绝（A15）。期望 D-2（待登记）。◐ 待登记 + M6（K-7）。

```jenny k0 A9-P2 mode=parse expect=-
static A: FiberLocal<i64> =
    FiberLocal.define(fn() -> i64 { return 0 })
static B: FiberLocal<i64> =
    FiberLocal.define(fn() -> i64 { return 0 })

fn good() -> i64 {
  return A.read(fn(n: i64) -> i64 {
    return B.write(fn(mut m: i64) -> i64 {
      m += n
      return m
    })
  })
}
```

不同静态键按身份比较，不冲突；E-2′ 允许省略登记，E-1′ 入口检查仍在。期望零诊断。◐ 待 M6（K-7）。

```jenny k0 A9-N3 mode=parse expect=RUNTIME_BORROW_VIOLATION
static COUNTER: FiberLocal<i64> =
    FiberLocal.define(fn() -> i64 { return 0 })

fn bad(f: heap fn() -> i64) -> i64 {
  return COUNTER.read(fn[f](n: i64) -> i64 {
    return f()
  })
}
```

闭包体含间接调用，静态不可判，外层 `read` 在槽上登记；若 `f` 内对 `COUNTER` 做 `write`，内层入口检查在触及槽内值之前报 `RUNTIME_BORROW_VIOLATION`（访问 API §9.3 健全性第 2、3 步）。期望静态零诊断，运行级断言故障。◐ 待 M6（K-7）+ M5（K-6）。

### A10　见证持有

依据：A10；各卡片第 11 行；next/05 §4.2、§5.3。

```jenny k0 A10-P1 mode=parse expect=-
struct Session { user_id: i64, quota: i64 }
error DbError { Down }
fn all_exits(h: handle Session, flag: bool) -> i64 ! DbError {
  val g: borrow Session = h.get() catch e { return 0 }
  if flag {
    return g.user_id
  }
  val g2: borrow Session = own g
  return g2.quota
}
```

guard 由 σ 跟踪的局部持有，每个出口恰好解锁一次，`own` 易主后解锁义务随 `g2`。期望零诊断；运行级断言各出口后表项计数为 0。◐ 待 M5（K-2 + K-6）。

```jenny k0 A10-N1 mode=parse expect=E0335
struct Session { user_id: i64 }
struct Cache { g: borrow Session }
fn bad(h: handle Session) -> gc Cache ! HandleError {
  val g: borrow Session = h.get()?
  return new gc Cache { g: own g }
}
```

guard 进入 `gc` 对象（非树宿主）。期望 `E0335`（M-K4-03 改为 `TreeOnly` 口径后码名随 D-6 改）。◐ 待 M5（K-2）。

### A11　两段死亡与失效检出

依据：A11；Arena 卡片第 4、5、9 行；句柄卡片第 4、5、9 行。

```jenny k0 A11-N1 mode=parse expect=E0322
struct Node { kind: i64 }
fn make() -> arena Node {
  var a: BumpArena = BumpArena.new(4096)
  return new arena(a) Node { kind: 1 }
}
```

`a` 在出口必然销毁，返回的 `arena Node` 必然失效：编译期可判即拒（A15 情形 1）。期望 `E0322`。注：按 M-F2-01 分配写 `new arena(a)`（只读借用），next/04 现行示例仍为 `new arena(mut a)`，随 K5 后同步。◐ 待 M5（K-4）。

```jenny k0 A11-P1 mode=parse expect=-
struct Node { kind: i64, next: arena Node }
fn title_of(node: arena Node) -> i64 ! ArenaError {
  val n = node.get()?
  if n.next.get_opt() is some(m) {
    return m.kind
  }
  return n.kind
}
```

`get()` 先查表项代际号再访问对象（情形 2）；所属域已销毁时得到 `ArenaError.Invalid`，表项元数据保留到域结束第 7 步。期望静态零诊断；运行级断言陈旧引用得 `ArenaError.Invalid` 而非访问已释放块。◐ 待 M5（K-6）。

```jenny k0 A11-N2 mode=parse expect=HandleError.Invalid
struct Session { user_id: i64 }
fn stale(h: handle Session) -> i64 ! HandleError {
  h.invalidate()?
  val g: borrow Session = h.get()?
  return g.user_id
}
```

句柄失效后再解析：代际号不匹配，确定性检出，永不解析到另一个对象（Ω₁ 第 2 款）。期望运行期 `HandleError.Invalid`。◐ 待 M5（K-6）。

### A12　边界守恒

依据：A12；各卡片第 11 行；next/01 封闭表、next/02 §4、next/04 §6.2。

```jenny k0 A12-N1 mode=parse expect=E0327
struct Bad { name: String }
fn bad(a: BumpArena) -> arena Bad {
  return new arena(a) Bad { name: String.from_str("x") }
}
```

arena 对象不逐个析构，不得承载需要析构的值（Arena 卡片第 11 行）。期望 `E0327`。◐ 待 M5（K-2）。

```jenny k0 A12-N2 mode=parse expect=E0224
import std.fiber

fn body() -> void ! AnyError {
  return
}
async fn bad() -> void ! AnyError {
  fiber.scope(fn(mut s: FiberScope) -> void ! AnyError {
    s.spawn_local(body)
  }).await?
  return
}
```

`spawn_local` 子任务闭包体属于异步上下文，须写闭包字面量以便检查捕获。期望 `E0224`。◐ 待 M6（K-3）。

```jenny k0 A12-P1 mode=parse expect=-
import std.fiber

struct Packet { n: i64 }
struct Config { k: i64 }
fn inspect(p: heap Packet, c: Config) -> void ! AnyError {
  return
}
async fn process_all(pkts: Vec<heap Packet>, config: Config) -> void ! AnyError {
  fiber.scope(fn[pkts, config](mut s: FiberScope) -> void ! AnyError {
    for p in pkts {
      s.spawn_local(fn[p, config]() -> void ! AnyError { inspect(p, config) })
    }
  }).await?
  return
}
```

next/02 §4 示例：子任务借用父帧数据，视图流来源 ⊆ `FrameBorrows`，汇合点显式。期望零诊断。◐ 待 M6（K-3）。

### A13　出口

依据：A13；各卡片第 14 行；K7 §9；H1 S7。

```jenny k0 A13-N1 mode=parse expect=E0222
struct Conn { fd: i64 }
async fn flush(fd: i64) -> void ! AnyError {
  return
}
impl Conn {
  fn drop(own self) {
    flush(self.fd).await
  }
}
```

析构钩子含 `.await`：局部析构不得有挂起点。期望 `E0222`。◐ 待 M6（K-3）。

```jenny k0 A13-P1 mode=parse expect=-
async fn mutate(mut v: String) -> void ! AnyError {
  return
}
async fn caller() -> void ! AnyError {
  var v: String = String.from_str("x")
  val fut = mutate(mut v)
  fut.await?
  return
}
```

H1 S7：`caller` 在 `.await fut` 处被取消时，按 (a′) 先等 `mutate` 终止，固定计数减一，再按 LIFO 析构 `v` 一次。期望静态零诊断；运行级断言取消路径上 `v` 析构 1 次、`mutate` 局部先于 `caller` 局部析构。◐ 待 M6（K-3）+ M5（K-6）。

> K7 §9 验证清单第 3–10 条（各步注入首次故障、二次故障得 `FAULT_DURING_TEARDOWN`、第 2.3 步钩子访问得 `Invalid`、`FiberLocal` 后项钩子访问先项得 `DOMAIN_SEALED_ACCESS`）是运行时故障注入用例，不以源码片段表达，由 K-6 的运行时测试承接；本条目登记为 A13-R1 至 A13-R8，见 §5。

### A14　域隔离

依据：A14；各卡片第 12 行；33 号 S1；next/05 反例 1、2。

```jenny k0 A14-N1 mode=parse expect=E0704
import std.fiber

struct Session { user_id: i64 }
async fn leak(h: handle Session) -> void ! AnyError {
  val g: borrow Session = h.get()?
  fiber.scope(fn[g](mut s: FiberScope) -> void ! AnyError {
    s.spawn_parallel(fn[g]() -> void ! AnyError { print(g.user_id) })?
  }).await?
  return
}
```

只读借用捕获要求 `Sync`，`borrow Session` 为 `¬Sync`。期望 `E0704`。◐ 待 M6（K-3 / K-7 投递入口）。

```jenny k0 A14-N2 mode=parse expect=E0713
struct Node { v: i64 }
@tls static LAST: ThreadLocal<gc Node> = ThreadLocal.define(fn() -> gc Node {
  return new gc Node { v: 0 }
})
```

域绑定值进入 `ThreadLocal`。期望 `E0713`。◐ 待 M6（K-7）。

```jenny k0 A14-N3 mode=parse expect=E0704
struct Node { kind: i64 }
static LAST: FiberLocal<arena Node> =
    FiberLocal.define(fn() -> arena Node { return null })

async fn task() -> void ! AnyError {
  val n = LAST.read(fn(p: arena Node) -> i64 { return 0 })
  return
}
fn start(pool: WorkPool) -> void ! TaskError {
  pool.spawn_parallel(own task())?
  return
}
```

33 号 S1：访问承载 `DomainBound(T)` 的 `FiberLocal<T>` 产生 `AccessDomainLocal`，`WorkStealing` 投递入口拦截（M-CD-01，D-9 变体）。期望 `E0704`。◐ 待登记（D-9）+ M6（K-7）。

```jenny k0 A14-P1 mode=parse expect=-
struct Job { n: i64 }
async fn work(own j: Job) -> i64 ! AnyError {
  return j.n
}
fn start(pool: WorkPool) -> void ! TaskError {
  pool.spawn_parallel(own work(own Job { n: 1 }))?
  return
}
```

帧 `Send`，推导集不含 `AllocGC`、`AllocHandle`、`AccessDomainLocal`，跨载体只经 `own` 移交。期望零诊断。◐ 待 M6。

### A15　判定分层

依据：A15；各卡片第 8 行。A15 是元规则，不设独立码，由各码体现：

| 情形 | 语料 |
| :--- | :--- |
| 编译期可判即拒 | A11-N1、A15-N1（`E0322`）、A9-N2（D-2，同键重入可判） |
| 静态知识缺席才交给运行期 | A9-P1（`rcheck` 动态下标）、A9-N3（间接调用，入口检查） |
| 运行期检出先于访问 | A11-P1（`ArenaError.Invalid`）、A11-N2（`HandleError.Invalid`）、A8-P2（`INDEX_OUT_OF_BOUNDS`） |

```jenny k0 A15-N1 mode=parse expect=E0322
struct Node { kind: i64 }
fn leak() -> arena Node {
  var a: BumpArena = BumpArena.new(64)
  val n: arena Node = new arena(a) Node { kind: 1 }
  drop a
  return n
}
```

`drop a` 之后返回必然失效的引用：可判，不得降级为运行期检出。期望 `E0322`。◐ 待 M5（K-4）。

### A16　强共享边守恒

依据：A16；托管堆卡片第 6、10 行；原生堆：计数卡片第 10 行。

```jenny k0 A16-P1 mode=parse expect=-
pub struct DomNode {
  pub id: i64
  pub parent: gc(weak)? DomNode = null
  pub children: Vec<gc DomNode>
}

pub fn build_and_drop_dom() -> i64 {
  val root = new gc DomNode { id: 1, parent: null, children: Vec.new() }
  val child = new gc DomNode { id: 2, parent: root.weak(), children: Vec.new() }
  root.children.push(own child)
  return root.children.len()
}
```

next/03 示例：`own` 移交零计数易主（`child` 的 rc 保持 1）；弱回指不计数；出口 `root` 归零即析构，级联释放 `child`。期望静态零诊断；运行级断言每一步计数等于活着的强持有位置数，出口后两对象各析构 1 次。◐ 待 M5（K-5 + K-6）。

```jenny k0 A16-N1 mode=parse expect=D-8
struct Node { v: i64 }
fn many(n: gc Node) -> void {
  var keep: Vec<gc Node> = Vec.new()
  while true {
    keep.push(n)
  }
}
```

计数越过上限：撤回本次递增，报可恢复故障（`REFCOUNT_OVERFLOW`，由 `REFCOUNT_SATURATED` 改名改级，D-8），新持有位置不产生、计数不回绕。期望运行期 D-8（运行级断言：故障后计数仍为上限，不归零）。◐ 待登记 + M5（K-5 + K-6）。

---

## 5. 覆盖矩阵

“P / N”为正例与反例条数；“R”为不以源码片段表达的运行时用例。

| 公理 | 批次 | P | N | 期望码 / 故障 | 状态 | 承担组件 |
| :--- | :-: | :-: | :-: | :--- | :--- | :--- |
| A1 | 1 | 2 | 3 | `E0201`、`E0211` | ✅ 实跑 5/5 | C2 |
| A2 | 1 | 3 | 1 | `E0214`；构造事务（运行级） | ✅ 实跑 3/3；A2-P3 ◐ 待 C3 后端 | C2 + C3 后端 |
| A3 | 1、2 | 2 | 7 | `E0106`、`E0201` | ✅ 实跑 3/3；同根进入序与 K6 共 6 条 ◐ 待 C3 | C2 + C3 |
| A4 | 2 | 1 | 2 | `E0207`；D-4（待登记） | ◐ 待 C3；`FlowImpl` 待 K-1 | C3 + K-1（M2） |
| A5 | 1 | 1 | 2 | `E0202` | ◐ 待 C3 | C3 |
| A6 | 2 | 1 | 3 | `E0203`、`E0205`；D-1 | ◐ 待 C3；D-1 待登记 | C3 + K-2（M5） |
| A7 | 3 | 1 | 2 | `E0712`；D-7 | ◐ 待 M6 | K-3（M6） |
| A8 | 1 | 2 | 1 | `E0711`；`INDEX_OUT_OF_BOUNDS` | ◐ 待 C4 / C3 后端 | C4 BoundsProver + C3 后端 |
| A9 | 3 | 2 | 3 | `E0215`；D-2；`RUNTIME_BORROW_VIOLATION` | ◐ 待 M5 / M6 | K-4、K-6（M5）；K-7（M6） |
| A10 | 3 | 1 | 1 | `E0335`（D-6 改名） | ◐ 待 M5 | K-2、K-6（M5） |
| A11 | 3 | 1 | 2 | `E0322`；`ArenaError.Invalid`；`HandleError.Invalid` | ◐ 待 M5 | K-4、K-6（M5） |
| A12 | 3 | 1 | 2 | `E0327`、`E0224` | ◐ 待 M5 / M6 | K-2（M5）；K-3（M6） |
| A13 | 3 | 1 | 1 + R8 | `E0222`；`FAULT_DURING_TEARDOWN`、`DOMAIN_SEALED_ACCESS` | ◐ 待 M6 / M5 | K-3（M6）；K-6（M5） |
| A14 | 3 | 1 | 3 | `E0704`、`E0713`；D-9 | ◐ 待 M6 | K-7（M6） |
| A15 | 3 | 由各码体现 | 1 | `E0322` 等 | ◐ 待 M5 | K-4（M5）；元规则由全部检查器分工体现 |
| A16 | 3 | 1 | 1 | D-8（`REFCOUNT_OVERFLOW`） | ◐ 待 M5 | K-5、K-6（M5） |
| Ω 层 | — | 不适用 | 不适用 | 元规则，由各码体现 | — | — |

A13-R1 至 A13-R8 对应 K7 §9 验证清单第 3–10 条，由 K-6 的运行时故障注入测试承接。

每条工作公理均有至少一条正例与一条反例（A15 的正向情形由 A9-P1、A11-P1 体现）。

## 6. 实跑记录

由 `node compiler/tools/k0_axiom_examples.ts` 生成（2026-10-28，`develop` 基于 `22954bc`，Node v24）。

### 6.1 逐条结果

| ID | 模式 | 期望 | 实际 | 结果 |
| :--- | :-: | :--- | :--- | :--- |
| A1-P1 | run | - | - | ✅ 通过 |
| A1-N1 | run | E0201 | E0201 | ✅ 通过 |
| A1-N2 | run | E0211 | E0211 | ✅ 通过 |
| A1-P2 | run | - | - | ✅ 通过 |
| A1-N3 | run | E0201 | E0201 | ✅ 通过 |
| A2-P1 | run | - | - | ✅ 通过 |
| A2-N1 | run | E0214 | E0214 | ✅ 通过 |
| A2-P2 | run | - | - | ✅ 通过 |
| A2-P3 | gap | - | - | ◐ 零诊断（组件未实现，不构成验证） |
| A3-P1 | run | - | - | ✅ 通过 |
| A3-N1 | run | E0106 | E0106 | ✅ 通过 |
| A3-N2 | run | E0106 | E0106 | ✅ 通过 |
| A3-N3 | gap | E0106 | - | ◐ 漏报（组件未实现） |
| A3-N4 | gap | E0106 | - | ◐ 漏报（组件未实现） |
| A3-N5 | gap | E0201 | - | ◐ 漏报（组件未实现） |
| A5-P1 | gap | - | - | ◐ 零诊断（组件未实现，不构成验证） |
| A5-N1 | gap | E0202 | - | ◐ 漏报（组件未实现） |
| A5-N2 | gap | E0202 | - | ◐ 漏报（组件未实现） |
| A8-P1 | gap | - | - | ◐ 零诊断（组件未实现，不构成验证） |
| A8-N1 | gap | E0711 | - | ◐ 漏报（组件未实现） |
| A8-P2 | gap | - | - | ◐ 零诊断（组件未实现，不构成验证） |
| A3-P2 | gap | - | - | ◐ 零诊断（组件未实现，不构成验证） |
| A3-N6 | gap | E0106 | - | ◐ 漏报（组件未实现） |
| A3-N7 | gap | E0106 | - | ◐ 漏报（组件未实现） |
| A4-P1 | gap | - | - | ◐ 零诊断（组件未实现，不构成验证） |
| A4-N1 | gap | E0207 | - | ◐ 漏报（组件未实现） |
| A4-N2 | gap | E0207 | - | ◐ 漏报（组件未实现） |
| A6-P1 | gap | - | - | ◐ 零诊断（组件未实现，不构成验证） |
| A6-N1 | gap | E0203 | - | ◐ 漏报（组件未实现） |
| A6-N2 | gap | E0205 | - | ◐ 漏报（组件未实现） |
| A6-N3 | gap | D-1 | - | ◐ 漏报（组件未实现） |
| A7-N1 | parse | E0712 | E0109 | 解析通过（门禁 E0109） |
| A7-N2 | parse | E0712 | E0109 | 解析通过（门禁 E0109） |
| A7-P1 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A9-N1 | parse | E0215 | E0109 | 解析通过（门禁 E0109） |
| A9-P1 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A9-N2 | parse | D-2 | - | 解析通过 |
| A9-P2 | parse | - | - | 解析通过 |
| A9-N3 | parse | RUNTIME_BORROW_VIOLATION | E0109 | 解析通过（门禁 E0109） |
| A10-P1 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A10-N1 | parse | E0335 | E0109 | 解析通过（门禁 E0109） |
| A11-N1 | parse | E0322 | E0105 | 解析诊断：E0105 |
| A11-P1 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A11-N2 | parse | HandleError.Invalid | E0109 | 解析通过（门禁 E0109） |
| A12-N1 | parse | E0327 | E0105 | 解析诊断：E0105 |
| A12-N2 | parse | E0224 | E0109 | 解析通过（门禁 E0109） |
| A12-P1 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A13-N1 | parse | E0222 | E0109 | 解析通过（门禁 E0109） |
| A13-P1 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A14-N1 | parse | E0704 | E0109 | 解析通过（门禁 E0109） |
| A14-N2 | parse | E0713 | E0109 | 解析通过（门禁 E0109） |
| A14-N3 | parse | E0704 | E0109 | 解析通过（门禁 E0109） |
| A14-P1 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A15-N1 | parse | E0322 | E0105 | 解析诊断：E0105 |
| A16-P1 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A16-N1 | parse | D-8 | E0109 | 解析通过（门禁 E0109） |

### 6.2 汇总

共 56 条：run 11/11 通过；gap 20 条（待组件 20，已命中 0）；parse 25 条（解析通过 22）。

- **第一批 `run`**：11/11 通过（A1 5 条、A2 3 条、A3 3 条），即核心层现行检查器（C2）承担的部分。
- **`gap`**：20 条全部“待组件”，没有误报，也没有意外命中。13 条反例全部漏报，与 §5 的承担组件排期一致（C3 视图与借用、C4 BoundsProver、C3 后端运行级用例）。
- **`parse`**：25 条中 22 条可解析，其中 20 条被 `E0109` 门禁按 deferred 特性拦截，符合预期；A9-N2、A9-P2 只用 `static` 与 `FiberLocal<i64>`，不含 deferred 构造，现行编译器把 `FiberLocal` 当普通泛型名，解析与 M1 语义均零诊断（`FiberLocal` 回归时须补门禁或语义，记入 K-7 输入）。另有 3 条（A11-N1、A12-N1、A15-N1）报 `E0105`，原因都是解析器仍要求 `new arena(mut a)`：M-F2-01 改为只读借用的裁定尚未落地文法，K5 后随 next/00、next/04 同批切换，届时这 3 条应转为“解析通过（门禁 E0109）”。

### 6.3 编写中发现的问题

| # | 问题 | 处置 |
| :-: | :--- | :--- |
| F-1 | [访问 API 草案](../../memory/draft/fiberlocal_access_api_draft.md) §2 与 33 号 S1 写 `FiberLocal<RequestContext>.define(...)`，即表达式位置的类型实参，违反 next/00 G5（`Vec<i64>.new()` 不合法，类型由声明处标注给出）；现行解析器把 `<` 读作小于号，报 `E0105` | 本语料按 G5 改写为 `static K: FiberLocal<T> = FiberLocal.define(...)`；草案与 33 号是论证存档，不回改；K5 后落地 `FiberLocal` / `ThreadLocal` API 时按 G5 书写，登记在 C5 计划 §9 |
| F-2 | 解析器对 `new arena(a)` 报 `E0105`（“arena 参数须写 `mut`”），与 M-F2-01 已裁定的只读借用分配不符 | 属已知的“裁定未落地”，K5 后同批切换文法与诊断文案，见 §6.2；本语料保留新写法 |
