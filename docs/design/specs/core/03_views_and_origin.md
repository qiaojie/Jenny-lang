# MVP 规范 · core/03：视图与溯源（Views & Origin Calculus）

> **成熟度**：现行（2026-10-25 起由[总索引](../README.md) §2 汇总；目录不代表成熟度）
> **层级**：L0 安全公理层
> **验证状态**：誊写自旧卷已过推演部分 + GAP 修复重写；待 M0 复审
> **旧卷出处**：`archive/v2.0/specs/01_memory_and_ownership.md` §4/§6.1/§6.2；`JENNY_FORMAL_SPEC_v2.0.md` §4.3
> **新裁定落地**：返回视图 Origin 分层规则（0 源禁止 / 1 源直通 / 多源联合）；借用终点词法基线；视图元素容器处置（见 §1.3）
> **F 批次修订**（2026-10-22）：F5（闭包视图谓词两分）、F8（路径级冻结扩展 + 出口时序）；方案见 [`../../../../plan/mvp_spec_remediation_plan.md`](../../../plan/archive/mvp_spec_remediation_plan.md)
> **2026-10-23 Arena 三轮收敛**：§3.1 E0203 从"位置禁令"精化为"寿命比较禁令" + 同域豁免【vNext】（第三轮起 `arena T` 转运行期校验胖指针、离开 `IsView` 家族，豁免的 arena 动机被吸收，原则保留）；附录 A Arena 条款改写——local arena 蒸发为栈动态分配（2026-10-24 定名 `new stack [n]T { fill: v }`，next/07，零新类型构造器），显式 arena = 单所有者批量借用域（`arena T` 16B 胖指针，记号 2026-10-24 随命名提案拍板追认）。
> **MVP 边界**：无 `gc T`（旧 E0215 托管对象条款整类不适用）、无 Arena（视图元素容器随之 deferred）、无 `dyn`、无 FFI `CStr` 溯源。
> **2026-10-23 第四轮**：附录 B 新增 B.4——`from` 标注获 arena 检查消除第二动机，M4 判据扩展为"误拒频率 + 消除率"二元实测，两动机语法须统一设计。
> **2026-10-24 第六轮注记**：arena 场景消除标注拍板为品牌参数 `BumpArena<'a>`（next/04 第 20–26 条），统一性问题处置 = 家族分工（arena = 品牌 / 视图 = `from`）；`from` 启用判据回归单一维度（§3.3 误拒频率），见附录 B.4 末注。

---

## 1. 视图谓词 `IsView`

### 1.1 定义

$$\text{IsView}(\tau) \iff \tau \in \{\texttt{str},\; \texttt{[]T},\; \texttt{fn(A)->B}\} \;\lor\; \exists f \in \text{Fields}(\tau),\; \text{IsView}(\text{Type}(f))$$

视图是**非拥有的栈绑定借用投影**：零堆分配、零 RC、生命周期严格小于源。

**栈胖指针 `dyn Trait` / `mut dyn Trait` 同属视图**（2026-10-25，随 `dyn` 回归生效）：它们是调用处隐式擦除的栈借用（next/01 §2.1），按本节公理处理；`heap dyn` / `gc dyn` 不是视图。

**闭包谓词两分（2026-10-22 F5 修订）**：(a) **类型层**——`fn(A)->B` 一律视为可能含借用捕获，`IsView` 为真：「是否含借用捕获」是值属性，接收方从类型分不出，故谓词保守取真；**零捕获豁免只在构造点判定**（捕获清单为空的闭包值在构造点可静态确证无借用，可直接 `return`/存入）；(b) **参数层**——任何 `fn(A)->B` 形参只覆盖本次调用：被调方不得 `return` 之、不得存入堆/容器/更长寿绑定（违者在被调方报 `E0205`/`E0203`）。**唯一受控例外**（2026-10-25 表面统一 S5，S1 推演 S-1 / S-2）：`FiberScope.spawn_local` 可把栈闭包保存到所属 `fiber.scope` 调用的汇合点——前提是实参为闭包字面量（环境移入作用域持有的子任务帧）、子任务全部捕获项的 Origin 位于 `fiber.scope` 调用之外，借用持续到汇合点；规则与安全论证见 [next/02 §4](../next/02_concurrency_and_fiber.md)。

**`Fiber` 值按闭包谓词两分处理【vNext】**（2026-10-26，[阶段评审处置](../../../plan/archive/stage_report_review_followup.md) 裁定 D-1，台账 IR-B1）：调用 `async fn` 得到的冷 `Fiber<T ! E>` 打包了实参，其中可能有对调用方存储的借用，与闭包的借用捕获同构，规则照搬上一段：

- **借用实参**：除下列三种外，全部实参都算借用实参——(1) `own` 形参的实参，且其类型不是视图（所有权移交给帧；**视图类型的 `own` 实参**只移交了它拥有的部分，视图字段仍指向调用方存储，按其 Origin 计入借用实参，Origin ⊆ {Static} 时归入第 (3) 种——2026-10-26 全量推演 C-02）；(2) 默认只读形参中按位复制进帧的 `TrivialCopy` 值；(3) $\text{Origin} \subseteq \{\texttt{Static}\}$ 的视图。于是默认只读的 `heap T`、`String`、非平凡的 > 16B 值（next/02 §1.3 保障二的“按值搬入”只搬位模式，不转移其拥有的资源，调用方仍是所有者）、非 `own` 的 `self`、**全部 `mut` 形参**（含平凡值：被调方出口要写回调用方位置）都是借用实参。需要把这类数据交给分离任务时，先得到副本再 `own` 移交（`String` 赋值即 retain 副本，core/02 §1）；
- **(a) 类型层**：$\text{IsView}(\texttt{Fiber<T ! E>})$ 保守取真；**零借用豁免只在构造点判定**——`async fn` 调用表达式没有借用实参时，所得 `Fiber` 可 `return`、存入、交给非结构化投递入口；
- **(b) 值的 Origin**：有借用实参时，该 `Fiber` 值的 $\text{Origin}$ = 各借用实参 $\text{Origin}$ 的并集，按 §3 公理冻结源直到它被 `.await` 消费或析构；
- **(c) 参数层**：经形参、返回值、泛型实参、容器或擦除得到的 `Fiber` 无法证明豁免，按视图处理；
- 直接 `.await` 不受影响（借用在同一语句内用完）；`fiber.scope` 的受控例外不变；非结构化投递入口（`fiber.spawn_local`、`SyncContext.spawn`、`WorkPool.spawn_parallel`）的实参须满足豁免，否则报 `E0205`（next/02 §2.3）。

### 1.2 结构体视图传染（自动推导，零标注）

含 `str` / `[]T` 字段的 `struct` 自动判定为栈绑定视图（无需 `view` 关键字），继承全部视图约束。`enum` 变体载荷同等传染：任一变体载荷含视图类型的 `enum` 判定为视图；`match`/`is` 解构出的视图载荷绑定经宿主枚举变量溯源（core/02 §4.6）。

### 1.3 视图元素容器（MVP 裁定：deferred）

`Vec<str>` 这类"元素为视图的容器"需要 Arena 轨道承载底层缓冲（旧 S1-PATCH-6 方案依赖 Arena），而 Arena 在 MVP deferred。因此：

- **MVP 禁止构造视图元素容器**（`Vec<str>`、`Vec<[]T>` 报 `E0203`）；
- `split` 类 API 在 MVP 返回**拥有型元素**（`Vec<String>`）；
- 回归条件：栈动态分配（`new stack`，next/07）或显式 arena（next/04）落地后，按"元素为视图 → 容器整体传染为视图 + Origin 并集传播"规则加回。第三轮注：`arena T` 元素（运行期校验胖指针、非视图）入容器**天然合法**，无需豁免。

## 2. `Origin(e)` 溯源演算

对每个满足 $\text{IsView}$ 的表达式 $e$，编译器静态计算数据源根变量集合 $\text{Origin}(e) \subseteq \text{Vars} \cup \{\texttt{Static}\}$：

$$\begin{aligned}
\text{Origin}(\text{字符串字面量}) &= \{\texttt{Static}\} \\
\text{Origin}(x.\text{field}) &= \text{Origin}(x) \\
\text{Origin}(\text{借用绑定 } b) &= \text{Origin}(\text{host}(b)) \quad\text{（经 core/02 §4.6 追溯至宿主）} \\
\text{Origin}(x[i]) = \text{Origin}(x[i..j]) &= \text{Origin}(x) \quad\text{（}x\text{ 为非视图拥有者时即 } \{x\}\text{）} \\
\text{Origin}(f(e_1,\dots,e_n)) &= \text{由 §3.3 分层规则确定}
\end{aligned}$$

**下标是位置**（2026-10-26 全量推演 C-18）：下标表达式 `x[i]` 作接收者、字段访问的前缀或视图源时是位置（place），不复制。宿主像借用绑定一样，锁定到该语句结束或所派生视图的 Live 结束。只有绑定到变量或按值传递时，才按 core/01 §2 的元素三分流处理。于是 `fn first(v: Vec<String>) -> str { return v[0].as_str() }` 按单源直通合法，Origin = {v}。

非视图类型的独立局部绑定是自身的数据根（$\text{Origin}(x) = \{x\}$），不因初始化右值借用他变量而被污染（`val sub: String = s.sub_string(...)` 不传染 `s`）。

## 3. 五条静态封锁公理

### 3.1 禁止超寿命驻留（`E0203_VIEW_STRUCT_ESCAPE`）—— 2026-10-23 精化

**基本形（寿命比较禁令）**：视图不得驻留于**比其 Origin 源更长寿的位置**。以下枚举禁令均为该基本形的推论（堆/static/错误载荷恒比栈源长寿）：

- 装箱为 `heap View`；存入非视图结构体字段、错误载荷、全局 `static`；`return` 给比源更长寿的宿主（见 3.3）。

**同域豁免【vNext】**（2026-10-23 Arena 借用模型重建模）：`Origin = {arena}` 的显式 arena 引用可存入**同一 arena** 的对象（同寿命互指，AST/IR 图场景）；跨域存储仍禁。**第三轮注**：`arena T` 转为运行期校验胖指针后不再经本豁免（非视图、活性由 arena 表项代际号运行期校验，细则见 [`../../next/specs/04_arena.md`](../next/04_arena.md)）；本豁免原则保留给未来纯静态场景。MVP 无 Arena，本豁免不影响 MVP 子集。

### 3.2 活跃区间源冻结（`E0202_VIEW_INVALIDATION`）

- 局部视图 `val v = ...` 的**活跃区间 $\text{Live}(v)$ 基线 = 词法作用域**（从定义点到所在块结束）——这是规范基线（裁定：先紧后松）；
- 编译器实现可将活跃区间放宽至 CFG 末次使用（反向活跃分析），但放宽必须经规范追认后方可放行（防规范/实现漂移）；
- 在 $p \in \text{Live}(v)$ 处，对任意 $s \in \text{Origin}(v)$：禁止 `f(mut s)`、`own s`、`s = ...` 重赋值（违者 `E0202`）；
- **路径级冻结扩展（2026-10-22 F8 修订）**：禁令名单扩到**根之下会释放/覆盖视图所指向存储的位置写入**——`box ∈ Origin(v)` 时，`Live(v)` 内 `box.ptr = null` / `box.ptr = other` / `box.ptr.take()` 等报 `E0202`（core/02 §3.1.7 覆写三步只保证写入前旧值安全析构，不解除本禁令）；
- **出口时序（2026-10-22 F8 修订）**：块出口**先结束相关视图的 $\text{Live}$，再析构源**——视图与源同点死亡不构成冲突；
- 冻结完备性论证：视图源分两类——唯一所有者（栈值 `T` / 独占 `heap T`），按变量名静态冻结即完备（无别名绕过）；`String`（`SharedValue`，可有别名）不可变且 RC 保活，别名无法使内容失效，唯一风险是 SSO 内联地址随 `own`/重赋值移动，已由禁 `own`/禁重赋值条款覆盖。

### 3.3 返回视图的分层溯源规则（`E0207_LOCAL_VIEW_RETURN_ESCAPE`）—— 裁定落地

设 $f(p_1,\dots,p_n) \to \tau_{\text{ret}}$ 且 $\text{IsView}(\tau_{\text{ret}})$：

1. **无视图源参数**（无 $p_i$ 能提供视图数据）→ **禁止返回视图**，每个 `return e` 必须满足 $\text{Origin}(e) = \{\texttt{Static}\}$，否则 `E0207`；
2. **恰一个视图源参数**（含 `self`）→ 返回视图直通：$\text{Origin}(\text{ret}) = \text{Origin}(p_i)$，合法当且仅当每个 `return e` 满足 $\text{Origin}(e) \subseteq \text{Origin}(p_i) \cup \{\texttt{Static}\}$；
3. **多个视图源参数** → 联合规则：函数体内每个 `return e` 须满足 $\text{Origin}(e) \subseteq \bigcup_i \text{Origin}(p_i) \cup \{\texttt{Static}\}$；**调用处** $\text{Origin}(r) = \bigcup_i \text{Origin}(a_i)$（保守并集，已知误拒代价由 M4 实测评估）。

三层均禁止的公共项：返回指向函数局部变量、局部定长数组/容器、语句级非视图临时对象（$\text{Origin} = \{\texttt{Temp}_{\text{stmt}}\}$）、以及将在函数出口销毁底座的 `own` 非视图形参的视图（一律 `E0207`）。

**异步函数的视图源参数【vNext】**（2026-10-26，裁定 D-1′，台账 IR-B5）：`async fn` 中**按值搬入被调帧**的形参——`String`、> 16B 值形参与全部 `mut` 形参（next/02 §1.3 保障二）——不计入上述视图源参数：它们的存储在被调帧内，帧随完成释放，返回由其派生的视图报 `E0207`。按指针传入的形参（视图类型形参、默认只读的 `heap T` 等）照常可作视图源。同步函数的 `mut` 形参是原地借用，不受本条影响。

> **deferred 逃生舱**：签名级 Origin 标注（如 `-> str from haystack`）已预留设计位置，是否启用由 M4 对第 3 层误拒案例的实测决定（2026-10-21 裁定）。

### 3.3a 写入 `mut` 位置的视图（双侧规则，2026-10-26 全量推演 C-03）

视图可能经 `mut` 形参或 `mut self` 带出调用。两侧规则缺一不可：

1. **被调方**：写入 `mut` 形参或 `mut self` 所指位置（含其内部路径）的视图 $e$，须满足 $\text{Origin}(e) \subseteq \{\texttt{Static}\} \cup \{p \mid p \text{ 是类型为视图或为泛型形参的形参}\}$，否则报 `E0203`。
   - 不得作为源的有：局部变量、局部定长数组 / 容器、语句级临时值、`own` 非视图形参、非视图类型的借用形参（如 `s: String`）；
   - 需要把 `String` / `Vec` 的切片写进 `mut` 形参时，形参须声明为 `str` / `[]T`，由调用点取视图；
   - 泛型形参按“可能是视图”参与本条，所以字典模式只编译一份也是安全的。
2. **调用方**：调用结束后，凡类型满足 $\text{IsView}$ 的 `mut` 实参与 `mut self` 接收者，其 Origin 并入本次调用全部视图实参的 Origin。
   - 视图实参含视图类型的 `own` 实参，以及以视图实例化的泛型实参；
   - $\text{IsView}$ 按调用点实例化后的类型判定，含 §1.2 的结构体传染与 §1.3 的容器整体传染；
   - 异步调用在 `.await` 表达式处合并，同时覆盖成功、错误与取消出口。

例：`fn set(mut h: Holder, s: str) { h.s = s }` 本身合法，调用 `set(mut h, t.as_str())` 之后 Origin(h) ∋ t，`t` 先于 `h` 死亡即报 `E0202` / `E0203`；`fn bad(mut h: Holder, s: String) { h.s = s.as_str() }` 在被调方报 `E0203`。代价是调用后 `mut` 实参被冻结，可能出现保守误拒，与 §3.3 第 3 层同类。

### 3.4 语句级临时对象封锁

若实参/接收者是未绑定局部变量的非视图右值临时对象（`val r = get_name().as_str()`），其在语句分号处销毁；视图活跃区间超出该语句即报 `E0207`，fix_recipe 引导拆两行（`val n = get_name()` 先绑定）。

### 3.5 栈闭包逃逸（`E0205_STACK_CLOSURE_ESCAPE`）

含借用捕获的栈闭包 `fn[v](...)` 是视图（$\text{Origin}(c) = \{v, \dots\}$），服从全部视图封锁公理：不得 `return`、不得存入容器、不得赋给比源长寿的绑定。**零捕获豁免（2026-10-22 F5 修订）**：捕获清单为空的闭包在**构造点**可静态确证无借用，可直接 `return`/存入；离开构造点后按类型层规则保守对待（§1.1 两分）。

## 4. 规范性正反例语料

```jenny fragment
// ✅ 正例 1：单源直通
fn slice_of(s: str, start: i64, len: i64) -> str ! StrError { ... }
val head: str = slice_of(text, 0, 4)?   // Origin(head) = {text}

// ❌ 反例 1：多源联合下的临时对象绑架（已知保守误拒，fix_recipe 引导拆行）
val r: str = pick(a, make_temp())        // 拒：Origin(r) ∋ Temp_stmt

// ❌ 反例 2：视图活跃期内修改源（E0202）
val s: []Elem = v.as_slice()
v.push(own e)                       // 拒：v 被 s 冻结
print(s[0])

// ❌ 反例 3：视图逃逸入堆（E0203）
val boxed = new heap HeaderView { ... }     // 拒：视图禁堆驻留

// ❌ 反例 4：返回局部源视图（E0207）
fn bad() -> str {
    val local: String = String.from_str(...)
    return local.as_str()           // 拒：Origin ⊆ Locals(f)
}

// ── 2026-10-22 F 批次锚点 ──

// ❌ 反例 5：闭包视图存入堆（E0205/E0203，F5 类型层保守）
save(fn[mut n](x: i64) -> void { n += x })   // 拒：fn(A)->B 类型层一律 IsView

// ✅ 正例 5：零捕获闭包构造点直返（F5 豁免）
fn make_inc() -> fn(i64) -> i64 {
    return fn(x: i64) -> i64 { x + 1 }       // 合法：零捕获，构造点豁免
}

// ❌ 反例 6：路径级冻结（E0202，F8 扩展）
val sv: str = box.ptr.as_str()                    // Origin(sv) = {box}
box.ptr = null                               // 拒：根之下覆盖视图所指向存储

// ❌ 反例 7：字段覆写冻结（E0202，F8）
val nv: str = box.name.as_str()
box.name = String.from_str("x")              // 拒：覆写三步只保证旧值安全析构，不解冻结

// ❌ 反例 8：模式绑定存活期改写宿主（E0202，F8）
match pkt {
    Packet.Data(val payload) -> { pkt = requeue(pkt) }   // 拒：payload 存活期 pkt 锁定
}

// ✅ 正例 6：视图与源同点死亡（F8 出口时序）
fn last_char(s: String) -> char {
    val v: str = s.as_str()
    return v[v.len - 1]                      // 出口先结束 v 的 Live，再析构 s——合法
}
```

## 5. 与 core/02 的边界

- 冻结状态 `FrozenByView(s)` 的**状态机条目**定义在 02 卷 §3（σ 的取值域）；**何时进入冻结**（Live 计算、冻结触发条件）定义在本卷 §3.2——两卷通过该状态名耦合，修改任一侧须同步复审另一侧；
- 借用绑定（02 卷 §4.6）可作为中转视图源：绑定 $b$ 上产生的视图经 $b$ 溯源至宿主，适用本卷全部公理。

## 附录 A：deferred 特性衔接承诺

- **`gc T` 回归**：旧 E0215"托管对象禁创视图"的多别名条款在 GC vNext 下重新评估（移动条款已随可移动性放弃删除），回归时在本卷新增一节；
- **Arena 回归**：按 2026-10-23 三轮收敛——栈动态分配（原 local arena）蒸发为零新类型的栈分配形态（`new stack [n]T { fill: v }` → `[]T`，`Origin = {LocalFrame}` 栈视图，本卷公理直接覆盖、零新增规则，细则见 [`../../next/specs/07_stack_dynamic_alloc.md`](../next/07_stack_dynamic_alloc.md)）；显式 arena（`arena T`）为单所有者批量借用域，第三轮定为 **16B 运行期校验胖指针**（离开 `IsView` 家族、自引用结构零标注合法、活性由表项代际号校验，第八轮起非平凡对象只读、派生借用持域级读者计数，细则见 [`../../next/specs/04_arena.md`](../next/04_arena.md)）；视图元素容器随之解禁（§1.3）；
- **FFI `CStr`**：`Origin = {Temp_ffi}` 局部临时溯源规则随 FFI 章节回归。

## 附录 B：与 Rust 显式生命周期（`'a`）的能力对照与补救通道

> 定位：M4「是否启用签名级 Origin 标注（`-> str from x`）」的决策依据档案。结论：移除 `'a` **零安全性损失**（五条公理保全），全部是表达力损失且表现为**保守误拒**；补救通道是一架梯子，运行期借用是末位而非唯一。

### B.1 六项能力对照

| Rust `'a` 能力 | Jenny 现状 | 丢失程度 | 补救通道 |
| :--- | :--- | :--- | :--- |
| ① 签名级"返回值借自哪个参数"（`fn first<'a>(x: &'a str, y: &str) -> &'a str`） | §3.3 第 3 层保守并集，y 被无谓冻结 | ❌ 真实损失（规范已自认，M4 待实测） | R2 `from` 标注（预留逃生舱） |
| ② 分离编译下签名即完整契约 | Origin 是流分析，`.jni` 只写 `-> str` 时调用方只能保守并集 | ❌ ①的模块边界投影 | 同 R2 |
| ③ 多字段不同寿命的视图结构体（`Ctx<'a,'b>`） | Origin 根级并集，无逐字段分离，整体冻结到最短源 | ❌ 部分损失（保守误拒） | R3 字段级精度 / R4 Arena 域化 |
| ④ HRTB（`for<'a> Fn(&'a str)`） | F5 参数层规则（只覆盖本次调用）等价覆盖常见用途 | △ 大半保住；高阶"返回可用于任意源的闭包"写不出 | R5 运行期借用 |
| ⑤ outlives / 型变（`'a: 'b`、协变） | 无继承子类型体系，需求≈0；Arena 用品牌参数 `BumpArena<'a>`（纯名义相等，无 outlives，next/04 第六轮）替代 `'arena` | ✅ 基本无损失 | — |
| ⑥ "程序员比检查器懂得多"的显式通道 | 两阶段迭代替代（诊断 → 重构/降级） | △ 换形式；复杂借用图高阶 API 代价真实存在 | R0–R5 阶梯 |

### B.2 补救通道阶梯（收益/代价对照）

两类静态失败必须区分：**I 类 = 客观安全但表达不出**（①②③属此类，Rust 靠 `'a` 静态可证）；**II 类 = 真不可判定**（运行期索引、条件别名、图遍历游标）。**对 I 类付运行期税是本末倒置**；运行期借用的设计本位是 II 类（core/00 §2.3 分层）。

| 通道 | 收益 | 代价 | 适用 |
| :--- | :--- | :--- | :--- |
| **R0 静态轨道内重构**（fix_recipe：拆行/拆函数/调整绑定） | 零运行期成本、零标注、保持全部静态保证 | 代码形态被检查器支配；API 设计者无法要求调用方重构时不可用 | 语句级临时封锁、局部代码 |
| **R1 返回拥有值**（`String` 替代 `str`；`Vec<String>` 替代 `Vec<str>`） | 简单、绝对安全、AI 友好（无借用推理面） | RC retain O(1) / `sub_string` MVP 拷贝 O(n)；语义从"借"变"造"，大对象热路径有真实成本 | 跨模块边界、结果需比源长寿；MVP `split` 已采用 |
| **R2 签名级 Origin 标注**（`-> str from haystack`，deferred） | 精确恢复 ①②；零运行期成本；复用现有 Origin 机制；`.jni` 契约完整化；关键字轨与命名提案同向 | 规范 +1 构造、检查器 +1 规则；**非信任标注**——定义处须校验实现体满足声明（收窄约束），调用处按声明溯源，分离编译闭合 | ①②（多源参数选择性返回） |
| **R3 字段级 Origin 精度** | 治③，零标注零运行期成本 | 编译器/规范复杂度显著上升（路径树、部分冻结），诊断更难解释，边际收益递减 | ③；MVP 不值得，vNext 视实测 |
| **R4 Arena 域化**（vNext） | 把"不同寿命"变"同寿命"——问题类消失而非被解；与 §1.3 视图元素容器回归联动 | 依赖 Arena 落地（deferred）；改变分配策略为批量死亡 | ③的结构性场景（解析器上下文、IR 图） |
| **R5 运行期借用**（`rcheck`/`borrow T`，vNext） | 完全通用，可表达真动态借用图 | 计数槽位/侧表开销、可恢复级故障风险、显式声明负担、`!Send` 传染、逃逸审计（`@safe`） | **II 类专属**；对 I 类是错配 |

### B.3 决策阶梯与 M4 判据

误拒发生时的推荐次序：**R0 → R1 → R2（若启用）→ R5 兜底**；R3/R4 为结构性解，按阶段评估。

M4 启用 R2 的量化判据：统计 seed_10 与真实代码中多源返回误拒的频率与处置去向——若误拒显著迫使代码掉进 R5（付运行期税于静态可证场景）或大范围 R0 扭曲 API，则启用 `from` 标注；反之保持 deferred，I 类由 R0/R1 吸收。

### B.4 第四轮增补：`from` 的第二独立动机与 M4 判据扩展（2026-10-23）

Arena 第三轮收敛后，`from` 标注获得**独立于 R2 误拒修复的第二动机**：`arena T` 运行期校验胖指针（next/04）的**检查消除优化通道**——编译器可静态确证 arena 从属关系时，免去运行期控制块校验：

- **L0 局部 Origin 流推导**：零标注，函数内 `arena.new()` 直接返回的对象天然可证；
- **L1 签名级 `from x`**：跨函数边界的从属声明（如 `fn make_node(a: Arena) -> arena(a) Node`）；
- **L2 字段级锚定**（`arena(self.arena) Node`）：自引用结构体内字段的从属声明。

三条硬性原则：① 标注**必须被校验**——定义处检查实现体满足声明，**虚假标注 = 编译错误**（非信任标注，与 R2 语义一致：收窄约束而非断言信任）；② **回退运行期检查是安全默认**——静态推不出只损失性能、不产生诊断噪音（不报警、不引导；**2026-10-26 next/04 第十一轮改为**：证明不了时直接访问报 `E0329`，由用户写显式 `get()`）；③ **消除率进 `--ai-json`** 指标，供 M 系评审实测。细则见 [`../../next/specs/04_arena.md`](../next/04_arena.md) §4.3。

由此 **M4 判据扩展**为二元实测：误拒频率（原判据，决定是否启用 R2 修复通道）+ arena 检查消除率（新判据，若大量 arena 场景静态可证，标注通道价值独立成立）。两动机合流意味着 `from` 与 `arena(a)` / `arena(self.x)` 的语法**必须统一设计**——禁止出现"返回溯源一套语法、arena 从属另一套语法"的双轨。

> **第六轮后续（2026-10-24）**：arena 场景的检查消除标注已拍板为**品牌参数 token 式染色 `BumpArena<'a>`**（next/04 第六轮第 20–26 条；dry-run 后落地，L2 字段锚定写法废止）；标注家族统一性问题的最终处置 = **家族分工而非语法合并**——arena 场景 = 品牌参数，视图场景 = `from`（本卷 §3.3 deferred 维持不变）。M4 判据的"消除率"维度改由品牌体系承担（next/04 §4.5，消除率进 `--ai-json`）；`from` 的启用判据回归单一维度 = 本卷 §3.3 第 3 层误拒频率实测。
