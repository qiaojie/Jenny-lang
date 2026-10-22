# MVP 内存模型补洞与错误 parent 链 · 修复方案（计划）

> **状态**：v1.0（2026-10-22 立项；待用户对 §4 待落锤项拍板后动工）
> **输入**：
> - 推演原稿 [`../design/mvp/tests/mvp_lifetime_exclusive_borrow_dry_run.md`](../design/mvp/tests/mvp_lifetime_exclusive_borrow_dry_run.md)（§6 六条补洞优先级）
> - 评审与补充推演 [`../design/mvp/tests/mvp_lifetime_exclusive_borrow_dry_run.review1.md`](../design/mvp/tests/mvp_lifetime_exclusive_borrow_dry_run.review1.md)（R1–R5 修正 + 补 1–9 新场景，合并优先级 9 条）
> - 新提案 [`../design/review/error_parent_chain_proposal.md`](../design/review/error_parent_chain_proposal.md)（具名错误 parent 链）
> **纪律**：本批改动以规范文本为主（core/01–04），编译器实现按 C3/C4 切片承接；每条规范改动必须带正反例语料（两阶段迭代纪律）。本文件落锤前不改规范。

---

## 1. 修复项总表

编号沿用 review1 §5 的合并优先级。每条给出：问题、规范改动点、措辞方向、验证锚点。

### F1 「部分移出」统一立法（原 🔴 + 补 4 + 补 5）

- **问题**：活对象的非空 `UniqueMove` 字段/`[N]T` 元素/元组组件可单独 `own`，留下不可表示的空洞 → 双释放（规范无 `PartiallyMoved` 状态）。
- **规范改动**：core/02 §3 新增「位置（place）级所有权规则」小节：
  1. 栈绑定可整份 `own`（移交即 `Moved`）；活对象内的非空 `UniqueMove` 字段/元素/组件禁止单独 `own`，违者报 `E0214`（规则从"仅自定义 drop 类型"扩展为全类型，诊断文案分两档）。
  2. **豁免族**（R3，必须同条写死）：(a) `drop` 体内 `own self.f`；(b) 宿主已整体 `Moved` 后的载荷/元素 drain（`for own`、消费型模式按 F3）；(c) 可空槽位的合法拿空（`*T?` 的 `.take()` / 写 `null`；`pop(mut self)` 等经 `mut self` 授权的容器内部槽位移出）。统一原则：**只允许从"正在死亡的对象"里移交字段/元素**。
  3. 覆写三步扩展到字段/下标左值（补 5）：先算右值 → 旧字段值仍 Alive 则析构 → 写入；`p.a = p.b` 按先算右值安全；`p.a = p.a` 由 E0211 拦截。
- **验证**：原 🔴 双释放例（反）、`p.a = make()` 当场写回（正）、`for own` drain（正）、`drop` 体内拆字段（正）、`[N]*T` 元素 own（反）、元组解构整消费（正）。

### F2 容器元素返回规则（补 2，🔴 同级）

- **问题**：`v[i] -> T` / `v.get(i) -> T` 对 `Vec<*Node>` 按字面是 `*Node` 隐式拷贝，与 E0211 自相矛盾。
- **规范改动**：core/01 §2 下标三级模型补「元素所有权三分流」——`v[i]` / `get(i)` 的返回按元素类型分流：`UniqueMove` 元素返回**借用绑定**（02 §4.6 三禁忌，宿主 = 容器，锁定至绑定死亡）；`TrivialCopy` 按值；`SharedValue` retain。拿走元素只走 `pop` / `.take()` / `for own`。surface/03 §2 Vec 表同步注明。
- **验证**：`val n = v[0]; sink(own n)`（反，E0211 绑定变体）；`val n = v[0]; use(n)`（正）；`v.get(i)` 对 `Vec<String>` retain（正）。

### F3 解包三分流（补 1 + 原例 8 + 补 9）

- **问题**：`??` / `?` / 无标记 some 解包对 `UniqueMove` 载荷的所有权走向全文未写；消费型 `own` 模式未写宿主置 `Moved`。
- **规范改动**：
  1. core/02 §4.3 消费型模式补一句：`own` 标记使**被匹配值整体置 `Moved`**；`*T?` 是唯一能"置 `null` 留下合法空槽"的特例（空位优化），无空位类型（`String?` 宽带标签、含 `SharedValue` 载荷的 enum）宿主必须整体 `Moved`，出口只析构新根。
  2. core/01 §6 或 04 §4 补：`??` 与 `expr?` 的 some 路径对 `UniqueMove` 载荷 = 消费（宿主置 `Moved`）；`TrivialCopy` 拷贝；`SharedValue` retain——与 02 §3.1.5 同一条三分流的延伸。
- **验证**：`val q = p ?? make(); use(p)`（反，E0201）；`if p is some(own n)` 后出口只析构 `n`（正）；`String?` 消费解包后再读宿主（反）。

### F4 错误载荷槽清零（补 8）

- **问题**：catch 载荷 `own` 解包后 `raise err`，payload 寄存器仍携原指针 → 下层 catch 的 `drop_payload_fn` 双释放。
- **规范改动**：core/04 §2.3 补：`*T` 载荷被 `own` 解包时，错误值的载荷槽**物理清零**（i64 置 0）；`drop_payload_fn` 与 `format()` 对空槽按"载荷已取"处理；re-raise 携空槽合法。（`*T` 载荷的非空性使全零可用，与 02 §2.4 同源。）
- **验证**：own 解包后 re-raise、上层 catch 正常析构（正，单释放）；own 解包后本层不再 raise（正，现状）。

### F5 闭包视图谓词修订（原 🟠 + R2）

- **问题**：`IsView(fn(A)->B)` 以"含借用捕获"为条件，是值属性写进了类型谓词；接收方从类型分不出，`E0205` 进了被调方就守不住。
- **规范改动**：core/03 §1.1 拆两句——(a) 类型层：`fn(A)->B` 一律视为可能含借用捕获，`IsView` 为真；零捕获豁免只在**构造点**判定（捕获清单为空的值可直接 return/存入）；(b) 参数层：任何 `fn(A)->B` 形参只覆盖本次调用（被调方不得 return、不得存入堆/容器/更长寿绑定）。surface/01 §4.3 同步一句。
- **验证**：`save(fn[mut n](...))` 存堆（反，E0205/E0203）；零捕获闭包构造点直接 return（正）；`for_each_item` 调用内使用（正）。

### F6 构造右值移交（补 3，**待落锤**，建议 (b)）

- **问题**：`Pair { a: p }`（p: `*Node`）是移交还是拷贝，三种消费形态清单未覆盖字面量构造。
- **裁定方向**：(a) 构造即消费（隐式 `own`）；(b) 强制显式 `Pair { a: own p }`。**建议 (b)**：与调用点三态同形（`f(own x)`）及 parent 链提案的 `raise ... { parent: own err }` 写法一致，"显式移交"在所有消费位置同形，AI 生成与审查时无隐式动作。TrivialCopy/SharedValue 字段不受影响。
- **规范改动**：core/02 §3.1.4 消费形态清单补"字面量字段初始化 `own`"；01 §4 与 surface/03 §1.1 各引一句。
- **验证**：`Pair { a: p }`（反，E0211）；`Pair { a: own p }` 后 `use(p)`（反，E0201）、不再用（正）。

### F7 接收者/多实参同根（补 6 + 补 7）

- **问题**：`p.extend(own p)`、`f(mut a, mut a)`——前提规则逐语句写，同一调用内的进入顺序未写，实现可"同时判定"放行。
- **规范改动**：core/02 §2.1 补一条求值序规则：**接收者最先进入借用态，实参从左到右依次进入**；后续位置命中已借用/已移交的同根绑定，按对应码拒绝（own→E0201、mut→E0106、只读借用 vs MutBorrowed→E0106 变体）。
- **验证**：`p.extend(own p)`（反）；`f(mut a, mut a)`（反）；`f(mut a, a)`（反）；`f(a, a)` 双只读（正）。

### F8 冻结扩展与死槽澄清（原例 7/9 + R1）

- **规范改动**：
  1. core/03 §3.2 禁令名单扩到**根之下会释放/覆盖视图所指向存储的位置写入**：`box.ptr = null`、`box.ptr = other`、`box.ptr.take()` 等在 `Live(v)` 内报 E0202（例 7 修法一）。
  2. core/02 §4.3 产生点补窄化锁：`if p != null` / `guard p != null` / `p?.` 在窄化区域（then 分支体 / guard 延续 / `?.` 链内）锁住被窄化位置，机制与路径宿主锁同一条（R4）。
  3. core/02 §2.2 死槽澄清两句（R1）：置 NULL 仅适用于 `Moved` 死槽（Alive 绑定只有出口析构一个动作）；该动作不得早于任何 Origin 含该绑定的视图的 `Live`（E0202 已蕴含，写明即可）。
  4. core/03 §3.2 或 02 §3.2 补出口时序一句（原例 9）：块出口先结束相关视图的 `Live`，再析构源。
- **验证**：`field_bool`（反）、`field_pattern`（反，机制已覆盖转门禁）、`ends_together`（正）。

### F9 物理层传参（原 §7，原判维持）

- **规范改动**：core/02 §2 新增「物理层」小节：`mut` 传调用方位置的地址；`own T` 按值移交（被调方析构）、`own *T` 移交 8B 指针（被调方释放壳），返回拥有值同规则；默认借用不产生所有者——`UniqueMove` 与内部地址须在调用期保持有效的类型传地址，`x: *T` 传 8B 指针，`TrivialCopy` 可进寄存器；不加传参关键字，要副本显式拷贝/retain。
- **验证**：属 ABI 约定，由 C5 codegen 实测回填；本批只落文本。

---

## 2. 错误 parent 链提案 · 实现方案评估

**结论：提案在 MVP 独占模型内自洽，物理方案可行，建议采纳并随本批写入 core/04；编译器实现归 C4（错误与 effect 切片）。** 关键依据与落地要点如下。

### 2.1 自洽性核验（对现有规范与本次修复的依赖）

- **载荷合规**：parent 变体的 `payload` = 8B `*ErrorNode`，落在 Tier-1 限内，不动 16B 双寄存器 ABI，`E -> AnyError` 零指令转型保持（提案 §3.2 成立）。节点 24B = 兄弟标量 ≤8B + 按值 `AnyError` 16B。
- **所有权**：链是独占树（当前错误值为唯一根），循环构造不出（parent 先于新错误存在）——与独占模型同构，**不需要托管**。这正是推演 §4「能指出唯一绑定」判定标准的正例。
- **依赖本次修复**（提案 §3.3 已自承）：(a) `parent: own err` 后 catch 绑定置 `Moved`——依赖 **F3**（消费型模式宿主置 `Moved`）落地才严密；(b) `if err is Rejected(reason, own parent)` 消耗整枚外层错误、禁止"掏空 parent 留下活外层"——与 **F1** 的部分移出禁令同一条（外层错误值即"活对象"，parent 是它的 `UniqueMove` 字段）；(c) 非 parent 的 `*T` 载荷 own 解包——依赖 **F4** 的载荷槽清零。**因此 F1/F3/F4 是本提案的规范前置，必须同批落地。**
- **effect**：节点分配只发生在显式 `raise ... parent:` 一次，`AllocNative` 按推导事实出现在该 `raise` 的推导集，不进签名（core/04 §5.1 现状兼容）。

### 2.2 规范改动点（core/04）

1. **§1.1 声明规则**：变体至多一个名为 `parent` 的字段，类型必须是 `AnyError` 或某具名 `error`；`parent` 字段不计入兄弟标量的 8B 限额。
2. **§2.2 Tier-1 口径修订**：分两类变体——无 parent：标量 ≤8B 直入 `payload`（现状）；有 parent：`payload` = `*ErrorNode`（8B，合规），节点内兄弟标量仍 ≤8B（超限仍 `E0217`），节点布局 `{ scalars: 8B, parent: AnyError }`。
3. **§2.3 所有权补三条**：`raise` 的 parent 必须 `own`（E0211）；`own parent` 解包消耗整枚外层（宿主 `Moved`，禁掏空）；`drop_payload_fn` 对 parent 变体沿链递归析构（含节点内 `*T` 载荷按现行规则释放）。
4. **§1.1 合成方法**：编译器合成方法族新增 `into_parent(own self) -> AnyError`（消耗外层返回 parent，外层标量随外层析构）；**不提供**按值返回 parent 的只读方法（16B 按值返回会复制载荷指针成双所有者——提案论证成立）。
5. **`format()`**：沿链从外到内打印每层变体名 + 标量；空槽按 F4"载荷已取"渲染。
6. **诊断码归属（待落锤）**：声明形错误（两个 `parent` 字段、`parent` 类型非 error/AnyError）建议新立 **`E0218_ERROR_PARENT_CHAIN_VIOLATION`** 聚合；兄弟标量超 8B 仍归 `E0217`；`parent` 缺 `own` 归 `E0211`；`parent: str` 归类型错误 + `E0203`。
7. 附录 A 登记裁决；附录 B 补一句：`ErrorTrace` 回归时与 parent 链在 `format()` 汇合打印，两者正交。

### 2.3 编译器实现位置（归 C4）

- **解析**：变体字段语法已存在，零文法改动（产生式保持 106）。
- **语义检查**（C4 切片）：声明规则校验（E0218）；`raise` 处 parent 的 `own` 校验（复用 E0211 通道）；`?` 不自动包 parent 已由封闭签名规则覆盖（`IoError` 不在 `! OrderError` 签名里即类型错误，无需新机制）。
- **运行期描述符**：`__jn_error_registry` 条目加"布局类别"位（标量直通 / 节点指针）；`drop_payload_fn` 对节点类别递归；`format_fn` 链式遍历。C99 codegen 时节点分配 = `jn_alloc_box(24)`，释放沿链。
- **门禁**：提案 §5 正反例表 8 行全部转 C4 正反例语料；热路径零分配由"无 parent 变体布局不变"结构性保证，另加一条 `place()?` 同型传播的编译期正例。
- **开放点建议**（对应提案 §6）：字段名写死 `parent`（同意）；`into_parent` 进合成方法（同意）；`format` 文案细节留 C4 实现时定。

### 2.4 风险与边界

| 风险 | 评估 |
| :--- | :--- |
| 节点分配失败（OOM） | MVP 分配失败 trap（surface/03 §1.1 现状），`raise` 路径分配失败 = trap；OOM 错误化 deferred 不变 |
| 深层链递归析构栈深 | 链长受"每层一次显式 catch+raise"自然限制；递归析构改迭代（沿 parent 指针逐层释放）即可，实现备注 |
| `AnyError` parent 吞下已收敛边界的具名错误 | 合法且有意（链的全部意义）；审计侧由 `format()` 链打印兜底 |
| 与 Tier-2 回归的关系 | 提案不恢复 Tier-2；Tier-2 若回归，parent 节点是独立机制，互不阻塞 |

---

## 3. 落地次序与依赖

```
F3（解包三分流）─┐
F1（部分移出立法）┼─→ parent 链规范写入 core/04 ─→ C4 编译器实现
F4（载荷槽清零）─┘
F2（容器元素返回）──→ C3（借用绑定切片自然承载）
F5（闭包谓词）────→ C3（E0205 实现时）
F7（同根进入序）──→ C3（所有权检查器小改）
F8（冻结扩展）────→ C3（视图检查器主体）
F6（构造右值）────→ 待落锤后随 C3
F9（物理层传参）──→ 文本先行，C5 codegen 实测回填
```

建议执行顺序：**第一步**用户对 §4 待落锤项拍板 → **第二步**一次性修订 core/01–04（F1–F9 + parent 链，五卷同批，避免同一章节二次翻动）→ **第三步**规范改动经一轮复审（对照本文件逐条核销）→ **第四步**编译器侧按依赖图归入 C3/C4 切片。

## 4. 待落锤项（用户拍板后才动工）

1. **F6 二选一**：构造右值 (a) 隐式消费 / (b) 强制显式 `own`（本方案建议 b）。
2. **E0218 是否新立**：parent 链声明形错误聚合码（本方案建议新立）。
3. **parent 链提案 §6 三个开放点**：字段名写死 `parent`（建议同意）、`into_parent` 进合成方法（建议同意）、`format` 文案（建议留 C4）。
4. **E0214 扩展的诊断文案分档**：原义（自定义 drop 类型）与扩展义（无 drop 类型的非空 UniqueMove 字段）共用一码分两档文案，还是新立一码（本方案建议共用 E0214 分档，避免码膨胀）。

## 5. 明确不做

- 不恢复 Tier-2 / `ErrorTrace` / 纤程暂存环；不引入托管指针或 GC 依赖。
- 不改 16B 错误 ABI、不改 `?` 的传播语义（不自动包 parent）。
- 本批不动编译器代码（规范修订先行，编译器归 C3/C4 切片）；不动 seed_10 源。
- `String` `0b11` 共享子串、Arena、`*fn` 等 deferred 项不在本批。
