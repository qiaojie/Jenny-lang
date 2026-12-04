# 35 号：K0 公理正反例语料（C5 判据 (c)）

> **日期**：2026-10-28
> **依据**：[K0 第 4 版](../../memory/k0_memory_axioms.md) §5、§6；[存储类别卡片](../../memory/storage_class_cards.md)；[C5 落地映射计划](../../../plan/archive/k0_c5_landing_plan.md) §5、§8。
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

每条语料下方写明：依据的公理与卡片行、期望结果、验证状态与承担组件（C5 计划 §4 的 K-1 至 K-7；C2、C3、C4 指[编译器重构计划](../../../plan/archive/compiler_rearchitecture_plan.md)的切片，K-1 至 K-7 的输入输出见该计划 §8）。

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
  val q: heap Node = p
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

依据：A2；core/02 §3.1 第 7 条、§3.2；原生堆：独占卡片第 3 行（`new heap` 构造事务）、第 14 行（φ-Join 与故障展开续点）；栈卡片第 3、14 行。

```jenny k0 A2-P1 mode=run expect=-
fn grow(own s: String) -> String {
  return s
}
fn good(own s: String) {
  var t: String = own s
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
  val p: heap u8 = own b.ptr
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

> 构造事务（全部初始化式成功后才分配并移入）与白盒容器“先收缩边界再析构元素”属代码生成次序，须运行级用例，归 C3b 后端（M2b）；见 A2-P3。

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

第二个初始化式失败时，已求出的 `a` 析构一次，`Pair` 从未存在。期望：静态零诊断；运行级断言“`b` 失败时 `Node(1)` 析构 1 次”。◐ 待 C3b 后端（M2b，运行级用例）。运行级断言已由 M2b-1 参考执行验证（2026-10-28 R3，`compiler/tests/runtime/ownership_tests.ts`；原文 `make` 不会失败，验证用让 `make(2)` 失败的变体）；C 后端的同一断言随 M2b-2。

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

```jenny k0 A3-N3 mode=run expect=E0106
fn pair(mut a: i64, mut b: i64) {}
fn bad() {
  var a: i64 = 0
  pair(mut a, mut a)
}
```

第二位置命中已预订的 `mut` 借用（core/02 §2.1 第 3 条，F7）。期望 `E0106`。✅ C3.3 已落地。

```jenny k0 A3-N4 mode=run expect=E0106
fn pair(mut a: i64, b: i64) {}
fn bad() {
  var a: i64 = 0
  pair(mut a, a)
}
```

只读命中 `MutBorrowed`（`E0106` 变体）。✅ C3.3 已落地。

```jenny k0 A3-N5 mode=run expect=E0201
struct Node { v: i64 }
impl Node {
  fn absorb(mut self, own other: heap Node) {}
}
fn bad(own p: heap Node) {
  p.absorb(own p)
}
```

接收者先借用，`own` 实参命中同根（core/02 F7 反例 8 的 `p.extend(own p)`）。期望 `E0201`。✅ C3.3 已落地。

### A5　冻结

依据：A5；core/03 §3.2；原生堆：独占卡片第 3、7 行。

```jenny k0 A5-P1 mode=run expect=-
fn last_len(s: String) -> i64 {
  val v: str = s.as_str()
  return v.len()
}
```

视图与源同点死亡：出口先结束 `v` 的 Live，再析构 `s`。期望零诊断。✅ C3.3 已落地（Live 随绑定作用域结束，源析构在其后）。

```jenny k0 A5-N1 mode=run expect=E0202
fn keep<T>(x: T) {}
struct Elem { v: i64 }
fn bad(own v: Vec<Elem>, own e: Elem) {
  val s: []Elem = v.as_slice()
  v.push(e)
  keep(s[0])
}
```

视图活跃期改写源。期望 `E0202`。✅ C3.3 已落地。

```jenny k0 A5-N2 mode=run expect=E0202
struct Elem { v: i64 }
fn bad(own v: Vec<Elem>, own e: Elem) {
  for item in v {
    v.push(e)
  }
}
```

`for` 迭代冻结。期望 `E0202`。✅ C3.3 已落地。

### A8　空间安全

依据：A8；core/01 §2、core/04 §5.3。卡片：不适用——卡片模板没有承接 A8 的行（K0 A8 无“承接”项），下标与偏移的检查不随存储类别变化。

```jenny k0 A8-P1 mode=run expect=-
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

`uncheck` 围栏内每次下标都有支配 guard。期望零诊断。

```jenny k0 A8-N1 mode=run expect=E0711
fn bad(buf: []u8, i: i64) -> u8 {
  uncheck(buf) {
    val x: u8 = buf[i]
    return x
  }
  return 0
}
```

围栏内下标未证明在界内。期望 `E0711`。

```jenny k0 A8-P2 mode=run expect=-
fn at(xs: []i64, i: i64) -> i64 {
  return xs[i]
}
```

围栏外的默认下标走运行期检查：静态零诊断，`i` 越界时报 `INDEX_OUT_OF_BOUNDS`，先于访问（jrt 断言已覆盖）。

---

## 3. 第二批：核心层，待 M2 / C3

### A3　借用状态（K6 预订与激活）

依据：A3；K6 §3.2、§6；原生堆：独占卡片第 7 行。

```jenny k0 A3-P2 mode=run expect=-
struct Item { n: i64 }
impl Item {
  fn add(mut self, k: i64) {}
}
fn good(mut v: Vec<Item>, i: i64) {
  v[i].add(v.len())
}
```

`v.len()` 在接收者激活前求值完毕。期望零诊断。✅ C3.3 已落地（瞬时读不撞 mut 预订）。

```jenny k0 A3-N6 mode=run expect=E0106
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

下标接收者的预订作用于容器根，实参的 `mut v` 命中预订。期望 `E0106`。✅ C3.3 已落地。

```jenny k0 A3-N7 mode=run expect=E0106
fn bad(mut v: String) {
  v.push_str(v.as_str())
}
```

接收者 `mut` 预订后，实参视图命中同根（core/02 §2.1）。期望 `E0106`。✅ C3.3 已落地。

```jenny k0 A3-P5 mode=run expect=-
fn ok_mut_slice_split() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  v.push(2)
  v.push(3)
  v.push(4)
  if true {
    val m: mut []i64 = v.as_mut_slice()
    val (l, r) = m.split_at_mut(2)
    l[0] = 10
    r[0] = 20
  }
  return v[0] + v[2]
}
```

`P-38` 显式独占可变切片 `mut []T` 与 `split_at_mut` 解构不相交并发写，独占作用域退出后宿主恢复可读。期望零诊断。✅ P38-2 已落地。

```jenny k0 A3-N10 mode=run expect=E0106
fn bad_mut_slice_parent_read() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val m: mut []i64 = v.as_mut_slice()
  val m2: mut []i64 = m
  val x: i64 = m[0]
  m2[0] = 2
  return x + m2[0]
}
```

`P-38` 独占视图重借 `m2 = m` 存活期对父视图 `m` 执行只读访问违反独占状态（A3 / core/03 §3.1）。期望 `E0106`。✅ P38-2 已落地。

```jenny k0 A3-N11 mode=run expect=E0202
fn bad_mut_slice_dual_write() -> i64 {
  var v: Vec<i64> = Vec.new()
  v.push(1)
  val m: mut []i64 = v.as_mut_slice()
  val m2: mut []i64 = m
  m[0] = 10
  m2[0] = 20
  return m2[0]
}
```

`P-38` 无只读视图的同源双独占写 `m2 = m; m[0] = 10; m2[0] = 20`（Q01d）违反冻结与独占公理。期望 `E0202`。✅ P38-2 已落地。

```jenny k0 A3-N12 mode=run expect=E0515
fn id<T>(x: T) -> T {
  return x
}
fn bad_mut_slice_generic(m: mut []i64) -> i64 {
  val k: mut []i64 = id(m)
  return k[0]
}
```

`P-38` Q10 泛型形参隐含 `¬IsExclusiveView`，传入 `mut []i64` 报 `E0515`。期望 `E0515`。✅ P38-2 已落地。

### A4　来源

依据：A4；core/03 §2、§3.3；Arena 卡片第 6 行、托管堆卡片第 2 行（扩展部分见第三批）。

```jenny k0 A4-P1 mode=run expect=-
fn head_of(s: str, n: i64) -> str ! StrError {
  return s.slice(0, n)?
}
```

单源直通：`Origin(返回值) = {s}`，`s` 是调用方提供的借用形参。期望零诊断。✅ C3.2 已落地。（2026-10-28 M2 Q2：原写 `s.sub_view(0, n)`，surface/03 无此 API，改用 `s.slice`。）

```jenny k0 A4-N1 mode=run expect=E0207
fn bad() -> str {
  val local: String = String.from_str("x")
  return local.as_str()
}
```

返回视图的 `Origin` 落在本函数局部。期望 `E0207`。✅ C3.2 已落地。

```jenny k0 A4-N2 mode=run expect=E0207
fn first(own s: String) -> str {
  return s.as_str()
}
```

按值入帧的 `own` 形参不作返回视图源（D-1′、N1）。期望 `E0207`。✅ C3.2 已落地。

以下四条属两层摘要（M-K1-06，K1 §5、§7），承担组件 K-1（M2 / C3 后续切片）。

```jenny k0 A4-P2 mode=run expect=-
fn pick(a: str, b: str) -> str {
  return a
}
fn make_temp() -> String {
  return String.from_str("t")
}
fn good(x: str) -> i64 {
  val r: str = pick(x, make_temp().as_str())
  return r.len()
}
```

直接调用按被调方的 `FlowImpl` 计算来源：`FlowImpl(pick) = {a}`，`Origin(r) = {x}`，语句级临时值不进入 `r` 的来源。期望零诊断（core/03 反例 1 的多源保守误拒由 K-1 收回）。✅ C3.5 已落地。

```jenny k0 A4-N3 mode=run expect=E0207
fn make_temp() -> String {
  return String.from_str("t")
}
fn bad(x: str, f: fn(str, str) -> str) -> i64 {
  val r: str = f(x, make_temp().as_str())
  return r.len()
}
```

经函数值调用没有唯一目标，按 `FlowContract` 取两个形参的并集，`Origin(r) ∋ Temp_stmt`，视图活过语句（core/03 §3.4）。期望 `E0207`，诊断注明“此处使用签名契约”（K1 §5.4）。✅ C3.5 已落地（callSig 支持闭包值被调，契约令牌经 `viaContract` 注明）。

```jenny k0 A4-P3 mode=gap expect=-
pub fn pick(a: str, b: str) -> str {
  return a
}
```

上游第 1 版：基线构建产出 `FlowImpl(pick) = {a}`，无摘要差分。期望零诊断。

```jenny k0 A4-N4 mode=gap expect=W0202
pub fn pick(a: str, b: str) -> str {
  if a.len() > 0 {
    return a
  }
  return b
}
```

上游第 2 版：与 A4-P3 的产物比较，`FlowImpl(pick)` 由 `{a}` 扩大为 `{a, b}`，摘要差分报告“可能影响下游”（K1 §7 第 8 条）。A4-P2 那样的下游调用随之按新摘要重推并改判 `E0207`，失效由缓存依赖键保证，`W0202` 只是提示。期望 `W0202`（已登记，B0 / B7）。这是构建级用例：须先构建 A4-P3、再构建本条并比对产物，单文件实跑不能验证；✅ 由 C3.5 构建测试 `tests/sema/flow_summary_tests.ts` T3 承接（`flow_summary.diffSummaries`）。

### A6　寿命

依据：A6；core/03 §3.1、§3.4、§3.5；core/02 §3.4；next/07 §5（`new stack` 的 `Origin = {LocalFrame}` 经 `return` 逃逸由 `E0207` 覆盖）；原生堆：独占卡片第 11 行（视图不驻堆，`E0203`）、第 13 行（`IsView` 类型禁 `drop` 钩子）；栈卡片第 11 行（视图受 A6 约束，栈闭包受 `E0205` 约束）。

```jenny k0 A6-P1 mode=run expect=-
fn make_inc() -> fn(i64) -> i64 {
  return fn(x: i64) -> i64 => x + 1
}
```

零捕获闭包在构造点直返（F5 豁免）。期望零诊断。✅ C3.2 已落地。

```jenny k0 A6-N1 mode=run expect=E0203
struct Header {
  name: str
}
fn bad(s: str) -> heap Header {
  return new heap Header { name: s }
}
```

视图类型驻留堆上，比其 `Origin` 长寿。期望 `E0203`。✅ C3.2 已落地。

```jenny k0 A6-N2 mode=run expect=E0205
fn keep(f: fn(i64) -> void) -> fn(i64) -> void {
  return f
}
fn bad() -> fn(i64) -> void {
  var n: i64 = 0
  return keep(fn[mut n](x: i64) -> void { n += x })
}
```

含借用捕获的栈闭包经被调方返回值逃逸（类型层保守：`fn(A) -> B` 一律 `IsView`；`fn` 形参只覆盖本次调用，`keep` 把它返回即越出承诺）。期望 `E0205`。✅ C3.2 已落地。（2026-10-28 M2 Q2 / 语料 F1：原写 `keep` 空体，传入本身合法不构成反例，改为经返回值逃逸。）

```jenny k0 A6-N3 mode=run expect=E0226
struct Header {
  name: str
}
impl Header {
  fn drop(own self) {}
}
```

满足 `IsView` 的类型定义用户 `drop` 钩子。期望 `E0226`（core/02 §3.4 第 9 条，2026-10-28 落地）。✅ C3.5 已落地（随 M2 剩余码提前实现，不再等 K-2）。

```jenny k0 A6-N4 mode=run expect=E0207
fn bad(n: isize) -> []u8 {
  val scratch: []u8 = new stack [n]u8 { fill: 0 }
  return scratch
}
```

同步单线程 `new stack` 帧栈切片（`Origin = {LocalFrame}`）经 `return` 逃逸出当前帧，由既有视图返回分层公理拦截（next/07 §5、core/03 §3.3）。期望 `E0207`；绕检送入 `jrt` 在帧出口回拨后触发 `STALE_REF`。✅ S2.8-1 新增并实跑（对应 `S2.1` 已落地规则）。

---

## 4. 第三批：扩展层与边界层，待 M5 / M6

素材取自已裁定方案中的推演场景：[H1](../../memory/draft/h1_async_mut_inplace_proposal.md) S1–S15、[33 号](./33_card1_fiberlocal_workstealing_dry_run.md)、[34 号](./34_k0v4_rev1_directed_reverify.md)、[K6](../../memory/draft/k6_place_and_evaluation_draft.md) §6、[K7](../../memory/draft/k7_teardown_continuation_draft.md) §9、[访问 API](../../memory/draft/fiberlocal_access_api_draft.md) §7。语法按现行 next/ 各卷书写，表达式位置不写类型实参（next/00 G5，见 §6.3 F-1）；arena 分配按 M-F2-01 写 `new arena(a)`（F-2，已随 B4 文法切换关闭）。`mode=parse` 只检查可解析性，运行期结果写在说明里。

### A3　借用状态（`async mut` 原地借用）

依据：A3；异步帧卡片第 2、3、5 行；[H1](../../memory/draft/h1_async_mut_inplace_proposal.md) R1 与 S1、S11、S15（R2 出借帧固定随 2026-10-30 内存简化 M-S1 删除）。记号同 H1：调用方 `C`，被调方 `mutate`。

```jenny k0 A3-N8 mode=parse expect=E0106
fn keep<T>(x: T) {}
async fn mutate(mut v: String) -> void ! AnyError {
  return
}
async fn bad() -> void ! AnyError {
  var v: String = String.from_str("x")
  val fut = mutate(mut v)
  keep(v.len())
  fut.await?
  return
}
```

H1 S1：借用区间从打包入帧起，到 `fut` 被消费为止；区间内调用方读 `v` 命中 `MutBorrowed`。期望 `E0106`（只读命中变体）。◐ 待 M6（K-3）。

```jenny k0 A3-N9 mode=parse expect=E0106
async fn mutate(mut v: String) -> void ! AnyError {
  return
}
async fn drive(own f: Fiber<void ! AnyError>) -> void ! AnyError {
  f.await?
  return
}
async fn bad() -> void ! AnyError {
  var v: String = String.from_str("x")
  val fut = mutate(mut v)
  val d = drive(own fut)
  v = String.from_str("y")
  d.await?
  return
}
```

H1 S11：冷 `Fiber` 经 `own` 移交给 `drive`，持有借用的是新持有者 `d`，区间延续到 `d` 被消费为止；移交不解除独占。期望 `E0106`。◐ 待 M6（K-3）。

```jenny k0 A3-P3 mode=parse expect=-
fn keep<T>(x: T) {}
async fn mutate(mut v: String) -> void ! AnyError {
  return
}
async fn other() -> void ! AnyError {
  return
}
async fn good() -> void ! AnyError {
  var v: String = String.from_str("x")
  val fut = mutate(mut v)
  other().await?
  fut.await?
  keep(v.len())
  return
}
```

H1 S15：冷帧期间 `C` 在 `other().await` 挂起，`C` 帧地址恒定（A7），`v` 处于 `MutBorrowed` 独占区间；`fut` 消费后区间结束，`v` 恢复可用。期望零诊断；运行级断言：打包到 `fut.await` 完成之间 `v` 保持独占、`mutate` 经保存的地址访问的是 `C` 帧中的 `v`，之后 `v` 恢复可用（2026-10-30 M-S1 前断言固定计数，随出借帧固定删除而改写）。◐ 待 M6（K-3）。

```jenny k0 A3-P4 mode=parse expect=-
fn keep<T>(x: T) {}
async fn mutate(mut v: String) -> void ! AnyError {
  v = String.from_str("new")
  return
}
async fn good() -> void ! AnyError {
  var v: String = String.from_str("old")
  mutate(mut v).await?
  keep(v.len())
  return
}
```

R1：被调方直接覆写调用方位置（覆写三步），没有复制入帧与写回；`v` 只析构一次。期望零诊断；运行级断言：旧值析构 1 次，返回后 `v` 为新值。◐ 待 M6（K-3）。

### A7　地址稳定

依据：A7；异步帧卡片第 1、17 行；原生堆：计数卡片第 2 行；H1 S13；34 号 RV3-1。2026-10-30 内存简化 M-S1：帧与 `String` 字符地址恒定，`E0712` 退役，原反例 A7-N1、A7-N2 翻转为正例 A7-P2、A7-P3（[合并提案](../../../plan/archive/string_two_state_simplification_proposal.md) §5.2）；跨挂起点改写来源的反例由 `E0202` 语料承担。

```jenny k0 A7-P2 mode=parse expect=-
fn keep<T>(x: T) {}
async fn tick() -> void ! AnyError {
  return
}
async fn good_str_across_await() -> void ! AnyError {
  val s: String = String.from_str("short")
  val v: str = s.as_str()
  tick().await?
  keep(v)
  return
}
```

原 A7-N1（M-S1 翻转）：两态 `String` 的字符在 RC 堆块上，`s` 位于地址恒定的帧槽并被 `v` 冻结保活（A5），视图 `v` 跨挂起点有效。期望零诊断；运行级断言无违例。◐ 待 M6（K-3 异步降级）。

```jenny k0 A7-P3 mode=parse expect=-
fn keep<T>(x: T) {}
async fn tick() -> void ! AnyError {
  return
}
async fn good_borrow_bind_across_await(n: i64?) -> void ! AnyError {
  var box: i64? = n
  if box is some(x) {
    tick().await?
    keep(x)
  }
  return
}
```

原 A7-N2（M-S1 翻转）：借用绑定 `x` 由帧内宿主 `box` 投影而来；帧地址恒定，`box` 在分支内被借用冻结，`x` 跨挂起点有效。期望零诊断；运行级断言无违例。◐ 待 M6。

```jenny k0 A7-P4 mode=parse expect=-
async fn other() -> i64 ! AnyError {
  return 1
}
fn make_string() -> String {
  return String.from_str("tmp")
}
fn use(s: str, n: i64) -> i64 {
  return s.len() + n
}
async fn good_temp_across_await() -> i64 ! AnyError {
  return use(make_string().as_str(), other().await?)
}
```

2026-10-30 M-S1 新增：临时 `String` 的视图在同一语句内跨越 `.await`；跨挂起点的无名临时值按 next/02 §1.2 第 2 条进帧，生命期到语句结束。期望零诊断；运行级断言无违例。◐ 待 M6。

```jenny k0 A7-P1 mode=parse expect=-
fn keep<T>(x: T) {}
async fn mutate(mut v: String) -> void ! AnyError {
  val s: str = v.as_str()
  tick().await?
  keep(s)
  return
}
async fn tick() -> void ! AnyError {
  return
}
```

H1 S13：`v` 的目标在调用方帧内（帧地址恒定，A7），`String` 字符在堆块上，视图 Live 不超出被调方执行。期望零诊断（表达力放宽，是否在表面开放见 H1 §8 第 2 条）。◐ 待 M6。

```jenny k0 A7-N3 mode=parse expect=E0202
fn keep<T>(x: T) {}
async fn tick() -> void ! AnyError {
  return
}
async fn bad_rebind_across_await() -> void ! AnyError {
  var s: String = String.from_str("x")
  val v: str = s.as_str()
  tick().await?
  s = String.from_str("y")
  keep(v)
  return
}
```

2026-10-30 M-S1 新增，与 A7-P2 成对：`E0712` 退役后，跨挂起点视图的来源仍受冻结约束——`v` 存活期间覆写 `s` 会使 `rc == 1` 的块被释放，由 A5 拒绝。期望 `E0202`。◐ 待 M6。

```jenny k0 A7-N4 mode=parse expect=E0203
fn keep<T>(x: T) {}
async fn tick() -> void ! AnyError {
  return
}
async fn bad_stack_across_await(n: i64) -> void ! AnyError {
  val buf: []u8 = new stack [n]u8 { fill: 0 }
  tick().await?
  keep(buf.len())
  return
}
```

2026-10-30 M-S1 新增：`new stack` 数组在线程 `local_arena` 上、挂起点前回拨，不属异步帧，帧地址恒定对它不适用；跨挂起点由 A6 / next/07 §5.1 拒绝。期望 `E0203`。◐ 待 M6（同时依赖 S2.1 `new stack`）。

### A9　共享边见证

依据：A9；托管堆卡片第 6–8 行与 §5；句柄卡片第 6–8 行；`FiberLocal` 槽卡片第 6–8 行；访问 API §9.3。

```jenny k0 A9-N1 mode=run expect=E0215
struct Doc { title: String }
fn bad(d: gc Doc) -> i64 {
  val t: str = d.title.as_str()
  return t.len()
}
```

托管对象不派生视图（托管堆卡片第 2 行）。期望 `E0215`。✅ S2.4-1 实跑。

```jenny k0 A9-P1 mode=run expect=- rt=A9-P1
struct Session { user_id: i64 }
fn read_id(h: handle Session) -> i64 ! HandleError {
  val g: borrow Session = h.get()?
  return g.user_id
}
```

`handle Session` → 对象是共享边（句柄可复制），借用路径是共享路径；见证是表项读锁（句柄卡片第 6 行），持有者 `g` 位于栈上。期望零诊断；运行级断言：`g` 存活期间同一表项上的 `get_mut()` 得 `HandleError.Borrowed`，`g` 析构后计数归零。✅ S2.2-4 实跑（`rt=A9-P1`）。

```jenny k0 A9-N2 mode=parse expect=E0714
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

同键 `read` 内 `write`，摘要可证冲突，按 E-3′ 编译期拒绝（A15）。期望 `E0714`（next/02 §7.2，2026-10-28 落地）。◐ 待 M6（K-7）。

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

```jenny k0 A9-N4 mode=parse expect=E0207
struct Item { n: i64 }
struct Obj { items: Vec<Item> }
async fn walk(items: Vec<Item>) -> i64 ! AnyError {
  return items.len()
}
fn start(g: gc Obj) -> Fiber<i64 ! AnyError> {
  return walk(g.items)
}
```

K5 J5（M-K5-05，已裁定）：经 `gc` 路径的借用实参在 `FrameBorrows` 中贡献调用方的见证锚定根 `{w}`（局部令牌），`Fiber` 不能离开调用所在的块。期望 `E0207`。◐ 待 M6（K-3）。

```jenny k0 A9-N5 mode=parse expect=E0203
struct Item { n: i64 }
struct Obj { items: Vec<Item> }
async fn walk(items: Vec<Item>) -> i64 ! AnyError {
  return items.len()
}
async fn bad(g: gc Obj) -> i64 ! AnyError {
  var slot: Fiber<i64 ! AnyError>? = null
  if true {
    slot = walk(g.items)
  }
  return 0
}
```

`w` 的作用域是内层块，`slot` 更长寿（K5 计划 §10.2 变体）。期望 `E0203`。◐ 待 M6（K-3）。

```jenny k0 A9-P3 mode=parse expect=-
struct Item { n: i64 }
struct Obj { items: Vec<Item> }
async fn walk(items: Vec<Item>) -> i64 ! AnyError {
  return items.len()
}
async fn other() -> void ! AnyError {
  return
}
async fn good(g: gc Obj) -> i64 ! AnyError {
  val fut = walk(g.items)
  other().await?
  return fut.await?
}
```

同块内稍后 `.await`：`w` 的 KB 登记覆盖整个区间，期间其他别名写 `items` 得 `RUNTIME_BORROW_VIOLATION`。期望零诊断。◐ 待 M6（K-3 + K-4）。

### A10　见证持有

依据：A10；各卡片第 11 行；next/05 §4.2、§5.3。

```jenny k0 A10-P1 mode=run expect=- rt=A10-P1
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

guard 由 σ 跟踪的局部持有，每个出口恰好解锁一次，`own` 易主后解锁义务随 `g2`。`h` 是弱柄 `handle Session`（`P-20`：弱柄 `get()` 不经主柄位置锁，`next/05` §3.1 第 5 条“经弱柄取的 guard”走运行期协议；经主柄取 guard 的同形程序受主柄位置锁约束，见 `next/05` §3.5）。期望零诊断；运行级断言：`catch` 返回、`flag` 分支返回、`own` 易主后返回三个出口上表项计数均为 0。承担：C2 σ 自动机给出 guard 的析构点（`return`、`?`、`raise`、分支汇合、`own` 易主，同 NeedsDrop 局部）；K-4 在这些析构点织入解锁；K-6 维护表项计数。✅ S2.2-4 实跑（`rt=A10-P1`）。

```jenny k0 A10-N1 mode=run expect=E0335
struct Session { user_id: i64 }
struct Cache { g: borrow Session }
fn bad(h: handle Session) -> gc Cache ! HandleError {
  val g: borrow Session = h.get()?
  return new gc Cache { g: own g }
}
```

guard 进入 `gc` 对象（非树宿主）。期望 `E0335_TREE_ONLY_IN_NON_TREE_STORAGE`（2026-10-28 B6c 改名）。✅ S2.4-1 实跑。

```jenny k0 A10-N2 mode=run expect=E0227,W0307
struct Session { user_id: i64 }
@safe("调用方保证 v 存活")
fn leak(v: Vec<Session>, i: i64) -> borrow Session {
  rcheck(v) {
    val g: borrow Session = v[i]
    return g
  }
}
```

`rcheck` guard 经 `return` 逃出围栏块：普通对象的计数槽是函数内的编译期槽位，调用方的 `v.clear()` 看不到它（AX-G-6）。期望 `E0227_RCHECK_GUARD_ESCAPES_FENCE`，`@safe` 不豁免（next/05 §5.2，M-K3-08）。✅ S2.2-4 实跑。

### A11　两段死亡与失效检出

依据：A11；Arena 卡片第 4、5、9 行；句柄卡片第 4、5、9 行。

```jenny k0 A11-N1 mode=run expect=E0322
struct Node { kind: i64 }
fn make() -> arena Node {
  var a: BumpArena = BumpArena.new(4096)
  return new arena(a) Node { kind: 1 }
}
```

`a` 在出口必然销毁，返回的 `arena Node` 必然失效：编译期可判即拒（A15 情形 1）。期望 `E0322`。注：按 M-F2-01 分配写 `new arena(a)`（只读借用），2026-10-28 B4 起文法与 next/04 示例均为此写法。✅ S2.3-3 实跑。

```jenny k0 A11-P1 mode=run expect=- rt=A11-P1
struct Node { kind: i64, next: arena Node }
fn title_of(node: arena Node) -> i64 ! ArenaError {
  val n: Node = node.get()?
  if n.next.get_opt() is some(m) {
    return m.kind
  }
  return n.kind
}
```

`get()` 先查表项代际号再访问对象（情形 2）；所属域已销毁时得到 `ArenaError.Invalid`，表项元数据保留到域结束第 7 步。期望静态零诊断；运行级断言有效节点返回 `m.kind`/`n.kind`，陈旧引用得 `ArenaError.Invalid` 而非访问已释放块（2026-11-26 `S2.3-3` 按 `E0311` 迁移补全 `: Node` 注解并加 `rt=A11-P1`）。✅ S2.3-3 实跑（`rt=A11-P1`）。

```jenny k0 A11-N2 mode=run expect=HandleError.Invalid rt=A11-N2
struct Session { user_id: i64 }
fn stale() -> i64 ! HandleError {
  val owner: handle(own) Session = new handle Session { user_id: 1 }
  val w: handle Session = owner.weak()
  drop owner
  val g: borrow Session = w.get()?
  return g.user_id
}
```

主柄 `drop owner` 后弱柄 `w` 再解析：代际号不匹配，确定性检出，永不解析到另一个对象（Ω₁ 第 2 款）。期望运行期 `HandleError.Invalid`（`P-20`：销毁只经主柄析构或 `drop`，原 `h.invalidate()` 已随 `P-20` 删除，2026-11-12 `S2.2-0` 迁移）。✅ S2.2-4 实跑（`rt=A11-N2`）。

### A12　边界守恒

依据：A12；各卡片第 11 行；next/01 封闭表、next/02 §4、next/04 §6.2。

```jenny k0 A12-N1 mode=run expect=E0327
struct Bad { name: String }
fn bad(a: BumpArena) -> arena Bad {
  return new arena(a) Bad { name: String.from_str("x") }
}
```

arena 对象不逐个析构，不得承载需要析构的值（Arena 卡片第 11 行）。期望 `E0327`。✅ S2.3-3 实跑。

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

H1 S7：`caller` 在 `.await fut` 处被取消时，按 (a′) 先等 `mutate` 终止，再按 LIFO 析构 `v` 一次（2026-10-30 M-S1 删去原“固定计数减一”，次序不变）。期望静态零诊断；运行级断言取消路径上 `v` 析构 1 次、`mutate` 局部先于 `caller` 局部析构。◐ 待 M6（K-3）+ M5（K-6）。

#### A13-R：运行时故障注入用例

以下用例不以源码片段表达，由 K-6 的运行时测试（M5）与 K-3 的异步降级测试（M6）承接。来源为 [K7](../../memory/draft/k7_teardown_continuation_draft.md) §9 第 3–10 条与[访问 API](../../memory/draft/fiberlocal_access_api_draft.md) §7 第 8 条；“步”指 K7 §4 的域结束七步。K7 §9 第 1、2 条针对冷帧 / 已启动帧的写回，写回已被 M-H1-01 取消，改由 A3-P4（覆写三步）与 A13-P1（取消次序）承接，不再列为注入用例。K7 §9 第 3 条按步拆成 R1–R5。

| ID | 注入阶段 / 工作项 | 注入方式 | 期望结果 | 公理与卡片行 | 承担 | 里程碑 | 状态 |
| :--- | :--- | :--- | :--- | :--- | :--- | :-: | :--- |
| A13-R1 | 第 1 步：纤程帧局部、`FiberLocal` 项 | 在某个帧局部的 `drop` 钩子中报一次可恢复故障 | 当前帧完成剩余局部析构，其他纤程与后续 `FiberLocal` 项不跳过；子纤程先于父帧析构局部 | A13；异步帧卡片第 14 行、`FiberLocal` 槽卡片第 14 行 | K-3、K-6 | M6 | ◐ 待 M6 |
| A13-R2 | 第 2.1 步：句柄表，逐表项 | 在某个载荷字段的 `drop` 钩子中报一次可恢复故障 | 当前对象完成，继续剩余表项；表最终为 `Drained` | A13、A11；句柄卡片第 14 行 | K-6 | M5 | ✅ 已实跑（`S2.7-2`：`jrt_tests` `K7-V02` + `exec_tests` `s272_a13_r2.jn`） |
| A13-R3 | 第 2.2 步：封闭前追踪 | 在白对象拆边或析构时报一次可恢复故障 | 本轮追踪按 K7 §5 完成，标志复位后进入后续步骤 | A13、A16；托管堆卡片第 14 行 | K-6 | M5 | ✅ 已实跑（`S2.7-2`：`jrt_tests` `K7-V03` + `exec_tests` `s272_a13_r3r5_cyclic.jn`） |
| A13-R4 | 第 2.3 步：`@tls static` 逐项 | 在某项字段的 `drop` 钩子中报一次可恢复故障 | 按初始化逆序继续剩余项；各项先 sealed 再析构，未初始化项不再懒初始化 | A13；静态区卡片 §13.1 第 14 行 | K-6、K-7 | M6 | ◐ 待 M6 |
| A13-R5 | 第 5 步：最终清扫 | 在逐边或逐对象处理时报一次可恢复故障 | 按 K7 §5 续做；W 全部 `DEAD` 或明确保留 | A13、A16；托管堆卡片第 14 行 | K-6 | M5 | ✅ 已实跑（`S2.7-2`：`jrt_tests` `K7-V04`/`V11` + `exec_tests` `s272_a13_r3r5_rc_only.jn`） |
| A13-R6 | 任一清理钩子 | 首次故障后在后续钩子中再报一次可恢复故障 | `FAULT_DURING_TEARDOWN`（致命）；已完成项不重做，不宣称全量回收，被保留的值按生命期未结束处理 | A13；各卡片第 14、15 行 | K-6 | M5 | ✅ 已实跑（`S2.7-2`：`jrt_tests` `K7-V05`/`V06` + `exec_tests` `s272_a13_r6.jn`/`s272_d333_double_fault.jn`） |
| A13-R7 | 第 2.1 步：每个表项状态 | 在表项各状态（未处理 / 析构中 / 已释放）分别注入故障 | 无二次 `gen++`、无二次析构；工作集单调 | A11、A13；句柄卡片第 4、14 行 | K-6 | M5 | ✅ 已实跑（`S2.7-2`：`jrt_tests` `K7-V07`/`V08`/`V09`/`V14`） |
| A13-R8 | 第 2.3 步：`@tls` 钩子内的句柄操作 | 钩子调用 `get` / `get_mut` / `invalidate` | 均得 `HandleError.Invalid`，不访问已释放的表头 | A11、A13；句柄卡片第 9、14 行 | K-6、K-7 | M6 | ◐ 待 M6 |
| A13-R9 | 第 4、5 步：后备追踪拆边 | 对每条边、每个字段在拆除中途做结构检查 | 已清的边不重复 `release`；拆边一半的对象不可观察 | A16、A13；托管堆卡片第 10、14 行 | K-5、K-6 | M5 | ✅ 已实跑（`S2.7-2`：`jrt_tests` `K7-V10`/`V11` + `S2.7-1` #126） |
| A13-R10 | 第 5 步结束 | 检查全部存活对象 | `MARKED == 0`，`in_finalizer` 已恢复，W 均为 `DEAD` | A13；托管堆卡片第 14 行 | K-6 | M5 | ✅ 已实跑（`S2.7-2`：`jrt_tests` `K7-V12` + `exec_tests` `s272_a13_r3r5_*.jn`） |
| A13-R11 | 第 6、7 步 | 有 / 无防御保留表各走一遍 | 无保留时释放；有保留时报诊断，且元数据仍有效 | A11、A13；句柄、Arena 卡片第 5、9 行 | K-6 | M5 | ✅ 已实跑（`S2.7-2`：`jrt_tests` `K7-V01`/`V10`/`V12`/`V13`） |
| A13-R12 | 正常结束转故障拆除 | 在正常域结束的第 1 步之后注入故障 | 保留当前三层游标；不重新取消已终止的纤程，不重新析构已完成的 `FiberLocal` / `@tls` 项 | A13；异步帧、`FiberLocal` 槽、静态区卡片第 14 行 | K-3、K-6 | M6 | ◐ 待 M6 |
| A13-R13 | 第 1 步：`FiberLocal` 逆初始化析构 | 后析构项的 `drop` 钩子访问先析构的项 | `DOMAIN_SEALED_ACCESS`；不访问已析构的值 | A13；`FiberLocal` 槽卡片第 14 行 | K-6、K-7 | M6 | ◐ 待 M6 |

### A14　域隔离

依据：A14；各卡片第 12 行；33 号 S1；next/05 反例 1、2。

```jenny k0 A14-N1 mode=parse expect=E0704
import std.fiber
fn keep<T>(x: T) {}

struct Session { user_id: i64 }
async fn leak(h: handle Session) -> void ! AnyError {
  val g: borrow Session = h.get()?
  fiber.scope(fn[g](mut s: FiberScope) -> void ! AnyError {
    s.spawn_parallel(fn[g]() -> void ! AnyError { keep(g.user_id) })?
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

33 号 S1：访问承载 `DomainBound(T)` 的 `FiberLocal<T>` 产生 `AccessDomainLocal`，`WorkStealing` 投递入口拦截（M-CD-01，变体 `E0704_DOMAIN_LOCAL_SLOT_IN_WORK_STEALING`，next/02 §7.2）。期望 `E0704`。◐ 待 M6（K-7）。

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

```jenny k0 A14-N4 mode=parse expect=E0704
struct Node { kind: i64 }
static LAST: FiberLocal<arena Node> =
    FiberLocal.define(fn() -> arena Node { return null })

fn touch() -> void {
  val n = LAST.read(fn(p: arena Node) -> i64 { return 0 })
}
async fn task() -> void ! AnyError {
  val f = new heap fn() -> void { touch() }
  f()
  return
}
fn start(pool: WorkPool) -> void ! TaskError {
  pool.spawn_parallel(own task())?
  return
}
```

K5 J9 路径 2（M-K5-06，已裁定）：擦除点把被擦除体的 `AccessDomainLocal` 并入 `task` 的推导集，投递入口拦截。期望 `E0704`。◐ 待 M6（K-7）。

```jenny k0 A14-P2 mode=parse expect=-
async fn task() -> i64 ! AnyError {
  val f = new heap fn(x: i64) -> i64 => x * 2
  return f(21)
}
fn start(pool: WorkPool) -> void ! TaskError {
  pool.spawn_parallel(own task())?
  return
}
```

纯计算擦除载体，推导事实为空，`WorkStealing` 中零误拒。期望零诊断。◐ 待 M6。

### A15　判定分层

依据：A15；各卡片第 8 行。A15 是元规则，不设独立码，由各码体现：

| 情形 | 语料 |
| :--- | :--- |
| 编译期可判即拒 | A11-N1、A15-N1（`E0322`）、A9-N2（`E0714`，同键重入可判） |
| 静态知识缺席才交给运行期 | A15-P1（`rcheck` 动态下标）、A9-N3（间接调用，入口检查） |
| 运行期检出先于访问 | A11-P1（`ArenaError.Invalid`）、A11-N2（`HandleError.Invalid`）、A8-P2（`INDEX_OUT_OF_BOUNDS`） |

```jenny k0 A15-N1 mode=run expect=E0322
struct Node { kind: i64 }
fn leak() -> arena Node {
  var a: BumpArena = BumpArena.new(64)
  val n: arena Node = new arena(a) Node { kind: 1 }
  drop a
  return n
}
```

`drop a` 之后返回必然失效的引用：可判，不得降级为运行期检出。期望 `E0322`。✅ S2.3-3 实跑。

```jenny k0 A15-P1 mode=run expect=- rt=A15-P1
fn keep<T>(x: T) {}
struct Session { user_id: i64 }
fn coherence(v: Vec<Session>, i: i64) -> void {
  rcheck(v) {
    val g: borrow Session = v[i]
    keep(g.user_id)
  }
}
```

`v` 经全所有权路径到达，不属 A9 的共享路径；动态下标使区间内的元素身份静态不可判，`rcheck` 围栏显式申请运行期借用，围栏出口 guard 级联析构（next/05）。期望零诊断；冲突时 `RUNTIME_BORROW_VIOLATION`。✅ S2.2-4 实跑（`rt=A15-P1`；冲突形态的运行期违例由 `jrt_tests` / `exec_tests` 与 E0227 / E0202 语料承担）。

### A16　强共享边守恒

依据：A16；托管堆卡片第 6、10 行；原生堆：计数卡片第 10 行。

```jenny k0 A16-P1 mode=run expect=- rt=A16-P1
pub struct DomNode {
  pub id: i64
  pub parent: gc(weak) DomNode = null
  pub children: Vec<gc DomNode>
}

pub fn build_and_drop_dom() -> i64 {
  val root = new gc DomNode { id: 1, parent: null, children: Vec.new() }
  val child = new gc DomNode { id: 2, parent: root.weak(), children: Vec.new() }
  root.children.push(own child)
  return root.children.len()
}
```

next/03 示例：`own` 移交零计数易主（`child` 的 rc 保持 1）；弱回指不计数；出口 `root` 归零即析构，级联释放 `child`。期望静态零诊断；运行级断言每一步计数等于活着的强持有位置数，出口后两对象各析构 1 次。✅ S2.4-3 实跑（`rt=A16-P1`；每步 `rc` 守恒由 `jrt_tests` 分步快照断言锁定）。

```jenny k0 A16-N1 mode=run expect=REFCOUNT_OVERFLOW rt=A16-N1
struct Node { v: i64 }
fn many(n: gc Node) -> void {
  var keep: Vec<gc Node> = Vec.new()
  while true {
    keep.push(n.clone())
  }
}
```

计数越过上限：撤回本次递增，报可恢复故障（`REFCOUNT_OVERFLOW`，由 `REFCOUNT_SATURATED` 改名改级，已登记），新持有位置不产生、计数不回绕（按 `core/02 §2.1` 与 `S2.4-1` Q2 裁定，`Vec.push` 的 `own` 形参对具名 `SharedValue ∧ NeedsDrop` 绑定须显式 `.clone()` 或 `own`，此处改写为 `keep.push(n.clone())`）。期望运行期 `REFCOUNT_OVERFLOW`（运行级断言：故障后计数仍为上限，不归零）。✅ S2.4-3 实跑（`rt=A16-N1`，测试域注入 `gcRcMax=8` 验证故障后 `rc === 8`）。

---

## 5. 覆盖矩阵

“P / N”为正例与反例条数；“R”为不以源码片段表达的运行时用例。

| 公理 | 批次 | P | N | 期望码 / 故障 | 状态 | 承担组件 |
| :--- | :-: | :-: | :-: | :--- | :--- | :--- |
| A1 | 1 | 2 | 3 | `E0201`、`E0211` | ✅ 实跑 5/5 | C2 |
| A2 | 1 | 3 | 1 | `E0214`；构造事务（运行级） | ✅ 实跑 3/3；A2-P3 ◐ 待 C3b 后端 | C2 + C3b 后端（M2b） |
| A3 | 1、2、3 | 4 | 9 | `E0106`、`E0201` | ✅ 实跑 9/9；`async mut` 4 条 ◐ 待 M6 | C2 + C3；K-3（M6） |
| A4 | 2 | 3 | 4 | `E0207`、`W0202` | ✅ 实跑 5/5（A4-P3 / A4-N4 为构建级，由 C3.5 `flow_summary_tests` T3 承接，`W0202` 已验证） | C3 + K-1（M2，C3.5 落地） |
| A5 | 1 | 1 | 2 | `E0202` | ✅ 实跑 3/3（C3.3） | C3 |
| A6 | 2 | 1 | 4 | `E0203`、`E0205`、`E0207`、`E0226` | ✅ 实跑 5/5（A6-N3 的 `E0226` 随 C3.5 落地；A6-N4 的 `new stack` 逃逸随 S2.8-1 补齐） | C3 / M5 |
| A7 | 3 | 4 | 2 | `E0202`、`E0203`（`E0712` 随 2026-10-30 M-S1 退役：A7-N1 / N2 翻转为 A7-P2 / P3，新增 A7-P4、A7-N3 / N4） | ◐ 待 M6 | K-3（M6） |
| A8 | 1 | 2 | 1 | `E0711`；`INDEX_OUT_OF_BOUNDS` | ✅ run（S1.4 C4 BoundsProver 落地） | — |
| A9 | 3 | 3 | 5 | `E0215`、`E0207`、`E0203`、`E0714`；`RUNTIME_BORROW_VIOLATION` | A9-P1 ✅ 实跑（S2.2-4，句柄 + 运行级）；A9-N1 ✅ 实跑（S2.4-1，`gc`）；其余 ◐ 待 M6 | K-4、K-6（M5）；K-7（M6） |
| A10 | 3 | 1 | 2 | `E0335`（B6c 改名）、`E0227` | ✅ 实跑 3/3（A10-P1、A10-N2 S2.2-4；A10-N1 S2.4-1，`gc Cache`） | C2（σ 析构点）；K-2、K-4、K-6（M5） |
| A11 | 3 | 1 | 2 | `E0322`；`ArenaError.Invalid`；`HandleError.Invalid` | ✅ 实跑 3/3（A11-N2 S2.2-4；A11-N1、A11-P1 S2.3-3，含 `rt=A11-P1` 运行级） | K-4、K-6（M5） |
| A12 | 3 | 1 | 2 | `E0327`、`E0224` | A12-N1 ✅ 实跑（S2.3-3）；其余 ◐ 待 M6 | K-2（M5）；K-3（M6） |
| A13 | 3 | 1 | 1 + R13 | `E0222`；`FAULT_DURING_TEARDOWN`、`DOMAIN_SEALED_ACCESS` | ◐ 待 M6 / M5 | K-3（M6）；K-6（M5） |
| A14 | 3 | 2 | 4 | `E0704`（含域绑定槽变体）、`E0713` | ◐ 待 M6 | K-7（M6） |
| A15 | 3 | 1 | 1 | `E0322`；`RUNTIME_BORROW_VIOLATION` 等 | ✅ 实跑 2/2（A15-P1 S2.2-4；A15-N1 S2.3-3） | K-4、K-6（M5）；元规则由全部检查器分工体现 |
| A16 | 3 | 1 | 1 | `REFCOUNT_OVERFLOW` | ✅ 实跑 2/2（S2.4-3，`rt=A16-P1` / `rt=A16-N1` 含运行级断言） | K-5、K-6（M5） |
| Ω 层 | — | 不适用 | 不适用 | 元规则，由各码体现 | — | — |

A13-R1 至 A13-R13 见 §4 A13-R 表。

每条工作公理均有至少一条正例与一条反例。

### 5.1 按里程碑的语料归属

编译器重构计划 §8.1 的准出按本表的 ID 判定；一条语料只归一个里程碑（运行级断言需要的组件跨里程碑时，归后完成的那个）。

| 里程碑 | 语料 |
| :--- | :--- |
| M1 / C2（已准出） | A1-P1、A1-P2、A1-N1、A1-N2、A1-N3、A2-P1、A2-P2、A2-N1、A3-P1、A3-N1、A3-N2 |
| M2 / C3 | A3-P2、A3-N3、A3-N4、A3-N5、A3-N6、A3-N7、A4-P1、A4-N1、A4-N2、A5-P1、A5-N1、A5-N2、A6-P1、A6-N1、A6-N2 |
| M2 / K-1 | A4-P2、A4-N3、A4-P3、A4-N4 |
| M2b / C3b 后端 | A2-P3、A8-P2（2026-10-28 M2 Q1 裁定自 M2 拆出） |
| M3 / C4 | A8-P1、A8-N1 |
| M5 | A6-N3、A6-N4、A9-N1、A9-P1、A10-P1、A10-N1、A10-N2、A11-N1、A11-P1、A11-N2、A12-N1、A15-N1、A15-P1、A16-P1、A16-N1；A13-R2、A13-R3、A13-R5、A13-R6、A13-R7、A13-R9、A13-R10、A13-R11 |
| M6 | A3-N8、A3-N9、A3-P3、A3-P4、A7-P2、A7-P3、A7-P4、A7-P1、A7-N3、A7-N4、A9-N2、A9-P2、A9-N3、A12-N2、A12-P1、A13-N1、A13-P1、A14-N1、A14-N2、A14-N3、A14-P1、A9-N4、A9-N5、A9-P3、A14-N4、A14-P2；A13-R1、A13-R4、A13-R8、A13-R12、A13-R13 |

## 6. 实跑记录

由 `node compiler/tools/k0_axiom_examples.ts` 生成（2026-10-28，`develop`，C3.5 落地后重跑，Node v24）。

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
| A3-N3 | run | E0106 | E0106 | ✅ 通过 |
| A3-N4 | run | E0106 | E0106 | ✅ 通过 |
| A3-N5 | run | E0201 | E0201 | ✅ 通过 |
| A5-P1 | run | - | - | ✅ 通过 |
| A5-N1 | run | E0202 | E0202 | ✅ 通过 |
| A5-N2 | run | E0202 | E0202 | ✅ 通过 |
| A8-P1 | run | - | - | ✅ S1.4 BoundsProver 通过 |
| A8-N1 | run | E0711 | - | ✅ S1.4 BoundsProver 拦截 |
| A8-P2 | run | - | - | ✅ 静态零诊断；运行期 INDEX_OUT_OF_BOUNDS 由 jrt 断言覆盖 |
| A3-P2 | run | - | - | ✅ 通过 |
| A3-N6 | run | E0106 | E0106 | ✅ 通过 |
| A3-N7 | run | E0106 | E0106 | ✅ 通过 |
| A3-P5 | run | - | - | ✅ 通过（P38-2：`mut []T` 与 `split_at_mut` 解构并发写正例） |
| A3-N10 | run | E0106 | E0106 | ✅ 通过（P38-2：独占重借存活期父视图只读访问） |
| A3-N11 | run | E0202 | E0202 | ✅ 通过（P38-2：Q01d 无只读视图同源双独占写） |
| A3-N12 | run | E0515 | E0515 | ✅ 通过（P38-2：Q10 泛型实参禁 `mut []T`） |
| A4-P1 | run | - | - | ✅ 通过（C3.2） |
| A4-N1 | run | E0207 | E0207 | ✅ 通过（C3.2） |
| A4-N2 | run | E0207 | E0207 | ✅ 通过（C3.2） |
| A4-P2 | run | - | - | ✅ 通过（C3.5） |
| A4-N3 | run | E0207 | E0207 | ✅ 通过（C3.5，诊断含“此处使用签名契约”） |
| A4-P3 | gap | - | - | ◐ 构建级用例，由 flow_summary_tests T3/T4 承接 |
| A4-N4 | gap | W0202 | - | ◐ 构建级用例，flow_summary_tests T3 已验证 W0202 |
| A6-P1 | run | - | - | ✅ 通过（C3.2） |
| A6-N1 | run | E0203 | E0203 | ✅ 通过（C3.2） |
| A6-N2 | run | E0205 | E0205 | ✅ 通过（C3.2） |
| A6-N3 | run | E0226 | E0226 | ✅ 通过（C3.5） |
| A6-N4 | run | E0207 | E0207 | ✅ 通过（S2.8-1：`new stack` 局部帧栈视图 `return` 逃逸） |
| A3-N8 | parse | E0106 | E0109 | 解析通过（门禁 E0109） |
| A3-N9 | parse | E0106 | E0109 | 解析通过（门禁 E0109） |
| A3-P3 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A3-P4 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A7-P2 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A7-P3 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A7-P4 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A7-P1 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A7-N3 | parse | E0202 | E0109, E0202 | 解析通过（门禁 E0109；M2 冻结检查已命中 E0202） |
| A7-N4 | parse | E0203 | E0109 | 解析通过（门禁 E0109） |
| A9-N1 | run | E0215 | E0215 | ✅ 通过（S2.4-1） |
| A9-P1 | run | - | - | ✅ 通过（S2.2-4：含运行级 2 项——返回后表项读计数归零、g 存活期间 `get_mut()` 得 `HandleError.Borrowed`） |
| A9-N2 | parse | E0714 | - | 解析通过 |
| A9-P2 | parse | - | - | 解析通过 |
| A9-N3 | parse | RUNTIME_BORROW_VIOLATION | E0109 | 解析通过（门禁 E0109） |
| A9-N4 | parse | E0207 | E0109 | 解析通过（门禁 E0109） |
| A9-N5 | parse | E0203 | E0109 | 解析通过（门禁 E0109） |
| A9-P3 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A10-P1 | run | - | - | ✅ 通过（S2.2-4：含运行级 3 项——flag 分支、`own` 易主后、`catch` 三个出口计数均为 0） |
| A10-N1 | run | E0335 | E0335 | ✅ 通过（S2.4-1） |
| A10-N2 | run | E0227,W0307 | E0227,W0307 | ✅ 通过（S2.2-4；S2.3-1a 补齐 W0307 闲置 `@safe`） |
| A11-N1 | run | E0322 | E0322 | ✅ 通过（S2.3-3） |
| A11-P1 | run | - | - | ✅ 通过（S2.3-3：按 E0311 迁 `: Node`；含运行级 2 项——有效节点链返回 427、`drop a` 后陈旧引用得 `ArenaError.Invalid`） |
| A11-N2 | run | HandleError.Invalid | - | ✅ 通过（S2.2-4：静态零诊断；运行级 `stale()` 得 `HandleError.Invalid`） |
| A12-N1 | run | E0327 | E0327 | ✅ 通过（S2.3-3） |
| A12-N2 | parse | E0224 | E0109 | 解析通过（门禁 E0109） |
| A12-P1 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A13-N1 | parse | E0222 | E0109 | 解析通过（门禁 E0109） |
| A13-P1 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A14-N1 | parse | E0704 | E0109 | 解析通过（门禁 E0109） |
| A14-N2 | parse | E0713 | E0109 | 解析通过（门禁 E0109） |
| A14-N3 | parse | E0704 | E0109 | 解析通过（门禁 E0109） |
| A14-P1 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A14-N4 | parse | E0704 | E0109 | 解析通过（门禁 E0109） |
| A14-P2 | parse | - | E0109 | 解析通过（门禁 E0109） |
| A15-N1 | run | E0322 | E0322 | ✅ 通过（S2.3-3） |
| A15-P1 | run | - | - | ✅ 通过（S2.2-4：静态零诊断；运行级围栏内合法下标干净通过，驱动合成的越界下标得 `INDEX_OUT_OF_BOUNDS`，是边界检查，不是借用违例） |
| A16-P1 | run | - | - | ✅ 通过（S2.4-3：`rt=A16-P1` 实跑返回 `1` 且 `DomNode` 精确析构 2 次；分步 `rc` 守恒由 `jrt_tests` 锁定） |
| A16-N1 | run | REFCOUNT_OVERFLOW | - | ✅ 通过（S2.4-3：按 `core/02 §2.1` + `S2.4-1` Q2 迁 `keep.push(n.clone())`；`rt=A16-N1` 注入 `gcRcMax=8` 触发 `REFCOUNT_OVERFLOW` 且故障瞬间 `rc === 8`） |

### 6.2 汇总

共 79 条：run 50/50 通过；gap 3 条（待组件 3，已命中 0，误报 0）；parse 26 条（解析通过 26）（2026-12-04 `P38-2` 补 `A3-P5`/`A3-N10`～`N12` 后重跑）。另有 A13-R1 至 A13-R13 共 13 条运行时用例，不由本脚本实跑：其中 `M5` 全部 8 条（`A13-R2`/`R3`/`R5`/`R6`/`R7`/`R9`/`R10`/`R11`）已于 2026-12-02 `S2.7-2`（`T-20261201-s2-7-2-domain-end`）由 `E18` `compiler/tests/runtime/jrt_tests.ts`（`gc_teardown_k7_vectors.json` 全量 16 条向量回放 `K7-V01`～`K7-V16` 与专项锁）及 `E20` `compiler/tests/runtime/exec_tests.ts`（`s272_a13_r2.jn`/`s272_a13_r3r5_*.jn`/`s272_a13_r6.jn`/`s272_d333_double_fault.jn`）实跑通过；余下 `M6` 5 条（`A13-R1`/`R4`/`R8`/`R12`/`R13`）随 `v0.4` 并发与 `@tls` 运行期落地。

- **`run`**：50/50 通过。其中 2026-12-04 `P38-2` 新增 `P-38` 显式独占可变切片公理语料 4 条（`A3-P5`/`A3-N10`～`N12`）；2026-12-03 `S2.8-1` 新增同步 `new stack` 帧栈切片逃逸反例 `A6-N4`（`E0207`，M5 同步公理语料增至 15 条全 `run`）；2026-11-28 `S2.4-3` 将 M5 最后 2 条运行时 `gc` 条目（`A16-P1`、`A16-N1`）由 `parse` 翻为 `run` 并实跑通过（`A16-N1` 按 `core/02 §2.1` + `S2.4-1` Q2 改写 `keep.push(n.clone())`，`rt=A16-N1` 注入 `gcRcMax=8` 实测 `REFCOUNT_OVERFLOW` 且故障后 `rc === 8`；`A16-P1` `rt=A16-P1` 实测 `DomNode` 精确析构 2 次，逐步 `rc` 守恒由 `jrt_tests` 锁定）；2026-11-28 `S2.4-1` 将 2 条纯静态 `gc` 条目（`A9-N1`、`A10-N1`）由 `parse` 翻为 `run` 并实跑通过；2026-11-26 `S2.3-3` 将全部 4 条 Arena 条目（`A11-N1`、`A11-P1`、`A12-N1`、`A15-N1`）由 `parse` 翻为 `run`（`A11-P1` 按 `E0311` 补全 `: Node` 注解并附 `rt=A11-P1` 运行级断言有效节点读取与 `drop a` 后 `ArenaError.Invalid`）；2026-11-17 `S2.2-4` 将句柄 / `rcheck` 的 5 条（A9-P1、A10-P1、A10-N2、A11-N2、A15-P1）翻为 `run`。早先 29 条构成——C2 第一批 11 条（A1 5、A2 3、A3 3），C3.2 视图逃逸 6 条（A4-P1/N1/N2、A6-P1/N1/N2），C3.3 冻结与预约 9 条（A3-P2/N3–N7、A5-P1/N1/N2），C3.5 两层摘要与 drop 钩子 3 条（A4-P2、A4-N3、A6-N3）。
- **`gap`**：3 条——A2-P3 待 C3b 后端（M2b）；A4-P3、A4-N4 为构建级用例（两次构建比对摘要），由 C3.5 `flow_summary_tests` 承接验证，单文件实跑不构成验证。（A8-P1/N1/P2 于 S1.4 随 BoundsProver 转正。）
- **`parse`**：26 条全部可解析，全部归 M6 并发（`S3.x`；M5 已清零）；A9-N2、A9-P2 只用 `static` 与 `FiberLocal<i64>`，不含 deferred 构造，现行编译器把 `FiberLocal` 当普通泛型名，解析与 M1 语义均零诊断（F-3）。原先因 F-2 报 `E0105` 的 A11-N1、A12-N1、A15-N1 均已于 `S2.3-3` 翻为 `run` 并实跑通过。

### 6.3 编写中发现的问题

| # | 问题 | 处置 |
| :-: | :--- | :--- |
| F-1 | [访问 API 草案](../../memory/draft/fiberlocal_access_api_draft.md) §2 与 33 号 S1 写 `FiberLocal<RequestContext>.define(...)`，即表达式位置的类型实参，违反 next/00 G5（`Vec<i64>.new()` 不合法，类型由声明处标注给出）；现行解析器把 `<` 读作小于号，报 `E0105` | 本语料按 G5 改写为 `static K: FiberLocal<T> = FiberLocal.define(...)`；草案与 33 号是论证存档，不回改；K5 后落地 `FiberLocal` / `ThreadLocal` API 时按 G5 书写，登记在 C5 计划 §9 |
| F-2 | 解析器对 `new arena(a)` 报 `E0105`（“arena 参数须写 `mut`”），与 M-F2-01 已裁定的只读借用分配不符 | **已关闭**（2026-10-28 落地批次 B4）：附录 A `NewHead` 改为 `"arena" , "(" , Ident , ")"`，旧写法报 `E0105` 并提示删去 `mut` |
| F-3 | `static` 配 `FiberLocal<i64>` 不含 deferred 构造，现行编译器不门禁（A9-N2、A9-P2 零诊断） | 列为 K-7 的输入；是否现在补门禁（需改编译器）由用户裁定，见 C5 计划 §9.3 |
