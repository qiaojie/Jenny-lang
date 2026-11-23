# P-34：带品牌参数的用户类型（`struct AstNode<'a>`）提案

- **编号：** P-34
- **状态：** `v1` 草案，待独立评审（2026-11-23，`claude-acceptance` 起草）
- **级别：** A 级语言变更：改 next/00 文法，并部分推翻 next/04 第六轮第 20 条中“struct 级 `<'a>` 维持否决”一句
- **来源：** [`S2.3-1b` 决策单 Q1](../../../orchestrator/batches/B-20261122-s2-wave1/decisions/T-20261123-s2-3-1b-arena-brand-rules_Q1.md)；规范缺口台账 [`G-34`](../../../ledger/spec_gap_ledger.md)
- **用户已定（2026-11-23）：**
  1. 节点结构体必须能持有带品牌的 arena 字段，否则写不出树结构；
  2. 不用隐式品牌参数，改用显式 `<'a>`，重新审视第六轮对 struct 级 `<'a>` 的否决；
  3. 排期选“甲”：`S2.3-1b` 先按现行条文续跑，本提案拍板后另开 `S2.3-1c` 放开；
  4. 三个子问题按建议：不省略内层品牌、每个类型限一个品牌参数、品牌参数写在类型参数之前。
- **取代：** 同日的 B 级修订稿（隐式全称品牌参数）。那份草稿在用户审阅时被否，没有合入，规则中与表示方式无关的部分（相等、作用域、kill 点、免检、擦除）由本提案继承。
- **拍板前：** 不改现行规范、编译器、语料（SOP §3 第 2 步第 4 条）

---

## 1. 动机

### 1.1 规范的本意：节点结构体可以带品牌字段

| 位置 | 原文要点 |
| :--- | :--- |
| next/04 §4.1 推论 | “`Document` 模式（宿主持 `BumpArena<'a>`，**节点字段为 `arena('a) Node`**）与带 `a: BumpArena<'a>` 形参的遍历函数都不需要 `get()` 或判空” |
| next/04 §4.4 示例 | `visit(a: BumpArena<'a>, n: arena('a) Node)` 中 `return n.child`：`Node` 的字段是 `arena('a) Node` |
| next/04 附录 D.10 收益第 3 条 | “**多 struct 可共享同一品牌**——同一 arena 的对象可在多个结构间互持”，这是第六轮选候选 C 的理由之一 |
| next/04 §6.5、§6.6；P-07 §3.3 | `struct Ident { name: arena('a) str }`；`struct AstNode { text: arena('a) str; parent: arena(mut, 'a)? AstNode; children: arena(mut, 'a) []AstNode }` |
| next/04 §6.2、`E0327` | 节点要放进 arena，必须满足 `ArenaStorable`，所以**不可能**含 `BumpArena<'a>` 字段 |

### 1.2 缺口

现行条文只规定了宿主：`BumpArena<'a>` 字段为 struct 体张开品牌作用域，struct 对外携带隐式存在性品牌参数（第 20 条、附录 D.10）。不含 `BumpArena<'a>` 字段的结构体里写的 `'a` 绑到哪里，没有规则。按 §4.7 的字面（“`arena('a) T` 只能出现在 `BumpArena<'a>` 可见的范围内”，`E0303`），§6.5、§6.6 的示例都该被拒，条文和示例冲突。

直接放行不健全。下面这段里，两个域的节点是同一类型，可以互换：

```jenny fragment
fn f() -> i64 {
    var a: BumpArena<'a> = BumpArena.new(4096)
    var b: BumpArena<'b> = BumpArena.new(4096)
    var x: AstNode = AstNode { kind: 1, text: a.alloc_str("aaaa"), children: a.empty_slice() }
    val y: AstNode = AstNode { kind: 2, text: b.alloc_str("bbbb"), children: b.empty_slice() }
    x = y          // x 此后持有 b 域的指针，类型上却仍算作 a 的品牌
    drop b
    return x.kind  // 之后若经 x 的“品牌”免检读 x.text，就是 UAF
}
```

### 1.3 现状实测

探针在 [`docs/tests/2026-11-23_p34_brand_param_probes/`](../../../tests/2026-11-23_p34_brand_param_probes/README.md)，`develop` = `7a65d07b`（含 `S2.3-1a`），每个探针分别跑默认模式和 `--allow-vnext`：

| 探针 | 写法 | 默认 | `--allow-vnext` |
| :--- | :--- | :--- | :--- |
| `q01_implicit_node` | §6.6 写法（`struct AstNode` 不带 `<'a>`）+ `make_group` | `E0109` | 零诊断 |
| `q04_implicit_mix` | 上面 1.2 的 `x = y` 互换 | `E0109` | **零诊断**（`jrt` 尚无 `BumpArena`，随 `S2.3-2`，运行期无法演示） |
| `q10_field_brand_lost` | `fn f(a: BumpArena<'a>, n: AstNode)` 中 `*n.text` | `E0109`、`E0345` | `E0345`：`n.text` 被定成无品牌 `arena str`，品牌在读字段时被丢掉 |
| `q02_explicit_node` | `struct AstNode<'a>` + `AstNode<'a>` | `E0105`、`E0109` | `E0105`（文法不接受） |
| `q03_explicit_missing_arg` | 声明 `<'a>`，使用处写裸 `AstNode` | `E0105`、`E0109` | `E0105` |
| `q05_enum_explicit` | `enum Expr<'a>` | `E0105`、`E0109` | `E0105` |
| `q06_fn_brand_param` | `fn f<'a>(a: BumpArena<'a>)` | `E0105` | `E0105` |
| `q07_brand_and_type_param` | `struct Tree<'a, T>` | `E0105` | `E0105` |
| `q08_vec_brand_arg` | `Vec<'a>` | `E0109`、`E0303` | `E0303` |
| `q09_host_with_explicit_node` | 宿主 `Document` + `root: arena('a) AstNode<'a>` | `E0105`、`E0109` | `E0105` |

结论：隐式写法在 `--allow-vnext` 下照单全收，包括两个域的互换；显式写法目前在文法层就被拒。

---

## 2. 重新审视第六轮对 struct 级 `<'a>` 的否决

next/04 附录 D.5 记录的三条否决理由，逐条复核：

| 理由 | 复核结论 |
| :--- | :--- |
| “v2.0 铁律明禁 struct 级 `<'a>`” | **已失效。** [`lessons.md`](../../../rules/lessons.md) 第 6 条写明，“`<'a>` 全面禁令”属于 v2.0 时代写进去、后来与现行规范冲突的语法铁律，“故已删除，只保留取向”。现行规范禁的是**借用的生命周期参数**（core/02 §1 “废除 `&T` / `&mut T` / `<'a>`”；AGENTS.md “不引入 Rust 式引用类型和生命周期参数”），品牌不是借用的生命周期。 |
| “与泛型 `<T>` 视觉混淆” | **反过来了。** `BumpArena<'a>` 已经把品牌放进尖括号，`'` 前缀足以区分品牌和类型参数。现在的不统一是：`BumpArena<'a>` 显式，节点类型却没有写法。 |
| “诱发 Rust 生命周期的错误心智暗示” | `BumpArena<'a>`、`arena('a) T` 已经用了 `'a`，这个暗示早就存在，禁 struct 级 `<'a>` 减不掉它。该守的是**语义边界**，见 §3.1 B2。 |

另外两点：

- 第六轮否决的候选 A / B（`struct Node brand 'a`）是让 struct 自己**引入**品牌，附录 D.10 嫌它不能跨 struct 共享。本提案的 `struct AstNode<'a>` 是**接收**品牌的参数，品牌仍只由 `BumpArena<'a>` 引入，候选 C 不变。
- [`design_principles.md`](../../../rules/design_principles.md) 第 1 条要求“隐式要先过显式优先这一关”。隐式品牌参数需要一套确定顺序（外层构造器、初始化式、唯一可见品牌），读者看不见、要靠推导，过不了这一关。

---

## 3. 设计

### 3.1 规则

**B1 声明。** `struct` / `enum` 声明可以带**一个**品牌形参，写在类型形参之前：`struct AstNode<'a> { … }`、`struct Tree<'a, T> { … }`、`enum Expr<'a> { … }`。带品牌形参的类型称为**品牌参数化类型**。

- 声明体内出现的品牌名只能是这个形参。在不含 `BumpArena<'x>` 字段的类型里写出未声明的品牌，报 `E0303`。
- 声明了品牌形参却在字段 / 载荷中没有用到，报 `E0303`。
- 品牌形参多于一个，报 `E0332`（扩充该码的含义）。
- 宿主结构体（含 `BumpArena<'x>` 字段）**不得**带品牌形参，同样报 `E0332`。宿主的品牌由字段引入，对外是存在性的，现行规则不变。

**B2 只是名义标签，不是生命周期。** 品牌形参只允许出现在三处：struct / enum 声明、`impl` 头（B5），以及品牌参数化类型和 `BumpArena` 的类型实参位。具体约束：

- 不允许写在 `fn`、`trait`、`type` 别名上：函数的品牌仍由 `BumpArena<'x>` 形参引入（第 23 条）。违者报 `E0303`。
- 没有 `'a: 'b` 这类约束，没有型变，没有子类型，不推导区域，不用于视图和借用。
- 品牌的身份仍按第 21 条：每次求值新鲜，名义相等。

**B3 使用处写全。** 每次使用品牌参数化类型，都必须写出品牌实参：`AstNode<'a>`、`arena('a) AstNode<'a>`、`arena(mut, 'a) []AstNode<'a>`、`Vec<AstNode<'a>>`。

- 漏写或个数不符报 `E0346`，沿用“显式泛型实参个数不符”的含义。
- 品牌实参必须在当前位置可见，即以下四种来源之一：外围函数的 `BumpArena<'x>` 形参、作用域里的局部 `BumpArena<'x>` 绑定、宿主结构体体内的品牌、`impl` 头声明的品牌形参。否则报 `E0303`。
- 开箱宿主得到的存在性品牌没有名字，只能由推导得到，例如 `val r = d.root`。需要写出类型时没有可写的名字，这是现行限制，本提案不改。
- `arena('a) AstNode<'b>` 是合法的：节点住在 `a` 域，字段指向 `b` 域。所以**不提供**“内层品牌省略为外层品牌”的写法（用户已定子问题 1）。

**B4 相等。** `S<'a>` 与 `S<'b>` 当且仅当 `'a`、`'b` 是同一实例时为同一类型。不同实例之间的赋值、实参、返回、容器元素、合流一律报 `E0321`。不存在无品牌的 `S`。

**B5 `impl`。** 写作 `impl<'a> AstNode<'a> { … }`、`impl<'a> Tr for AstNode<'a> { … }`，与 `impl<T> … Vec<T>` 同构。方法体内 `'a` 是可见品牌。

**B6 作用域约束随 `ContainsBrand` 走。** 现行条文对 `arena('x)` 值的约束，一律适用于类型含品牌的一切值，包括 `S<'a>` 以及 `Vec<S<'a>>`、`S<'a>?`、元组等复合值。涉及的约束有：

- 可见范围（§4.7，`E0303`）；
- 必然失效（`E0322`）；
- 逃逸闭包捕获；
- 跨线程（P-21 丙，`E0704`）；
- `typeid`（next/01 §2.2 的 `¬ContainsBrand(T)`，`E0340`，现行谓词已覆盖）。

**B7 kill 点。** 第 25 条的溯源单位不变，作用面扩大：kill 点使类型带被 kill 实例品牌的一切值失效。

- 品牌指针沿用现行规则，须 `get()`。
- `S<'a>` 值在 kill 点之后**整体不可再用**：传参、调方法、赋值、读字段一律报 `E0329`。
- 同一调用中既以 `own` 移交宿主、又传入该宿主开箱品牌的值，按 kill 后使用处理。

**B8 免检依据。** §4.1 直接访问的条件 1“域存活”增加一个来源：在品牌参数化类型的方法体内，`self` 的品牌视为存活。这条成立，依据如下：

- 调用方只能在品牌未被 kill 时使用该值（B7）；
- 被调方够不到该 arena 的所有者：品牌形参不能写 `mut`（第 23 条）；宿主只能经形参到达，以 `own` 移交属于 kill 点，由调用方追踪；`static` 里不可能有品牌值（B3 的可见性要求）。

**B9 擦除与无品牌路径。**

- 无品牌 `arena S<'a>` / `arena(mut) S<'a>` / `arena []S<'a>` / `arena(mut) []S<'a>` 是**合法**的：类型里仍带 `'a`，值受 B6 约束留在品牌作用域内；指针本身经 `get()` 校验。
- `arena('x) S<'a>` 展宽为 `arena S<'a>`（位恒等）沿用 §4.6。
- 品牌参数化类型的值**不得**擦除为 `dyn`，报 `E0303`：擦除后方法体仍按 B8 免检，`dyn` 值却能离开品牌作用域。泛型体内对类型形参做 `dyn` 擦除，在实例化点按实参检查，与 `E0340` 的两阶段检查同构。

  注：B 级修订稿曾禁止无品牌指针指向品牌携带类型。那条是因为隐式写法下 `arena S` 读不出 `S` 的品牌。显式写法下 `arena S<'a>` 品牌写在类型里，不再需要禁止。

**B10 `gc` / `heap`（暂行，失败关闭）。** `gc` 路径的品牌展宽推迟到 `S2.4`（`S2.3-1b` 交接单）。在此之前，类型含品牌的值作为 `gc` / `heap` 的内层或 `gc` 对象的字段一律拒绝，报 `E0303`。这是临时措施，退役随 `S2.4`。

**B11 分离编译。** 品牌形参属于类型签名，进入 `.jni` 与 `jni_abi_hash`（第 20 条元数据义务）。配对的 `.jni` / `.jn` 按品牌名在声明中的位置做 α-等价比对，与 `S2.3-1b` 决策 Q3a 同一机制。

### 3.2 文法改动（next/00 附录 A）

```ebnf
TypeParams      = "<" , ( BrandParam , { "," , GenericParam } | GenericParam , { "," , GenericParam } ) , ">" ;
                  (* 品牌形参至多一个且只能在最前；只在 StructDecl / EnumDecl / ImplDecl 的 TypeParams 中合法，
                     FnHeader / TraitDecl / TypeAliasDecl 中出现报 E0303（语义层，文法统一接受以便给出针对性诊断） *)
BrandParam      = Brand ;
TypeArg         = TypeExpr , [ "!" , ErrorSpec ] | Brand | ConstArgExpr ;
                  (* Brand 实参：BumpArena<'a> 品牌染色位，以及品牌参数化类型的品牌实参（P-34）；其余位置报 E0303 *)
```

关键字、优先级不变。`TypeArg` 已经能解析 `Brand`，只改注释与语义层的允许位置。

### 3.3 现行示例改写后

```jenny fragment
struct Ident<'a> {
    name: arena('a) str
    line: i64
}

struct AstNode<'a> {
    kind: i64
    inferred: i64
    text: arena('a) str
    parent: arena(mut, 'a)? AstNode<'a>
    children: arena(mut, 'a) []AstNode<'a>
}

fn make_group(a: BumpArena<'a>, src: str, count: isize) -> arena(mut, 'a) AstNode<'a> {
    val leaf: AstNode<'a> = AstNode { kind: 1, inferred: 0, text: a.alloc_str(src), parent: null, children: a.empty_slice() }
    return new arena(a) AstNode<'a> {
        kind: 2, inferred: 0, text: a.alloc_str(src), parent: null,
        children: a.alloc_slice_fill(count, leaf)
    }
}

pub struct Document {
    arena: BumpArena<'a>
    root: arena('a) AstNode<'a>
    index: HashMap<String, arena('a) AstNode<'a>>
}
```

构造字面量写 `AstNode { … }` 还是 `AstNode<'a> { … }`，按“品牌实参与类型实参同规则”处理：泛型结构体的构造字面量在现行规则下能否省略类型实参，由实施单第 0 步核对后照搬；见 §7 待裁定项 2。

---

## 4. 推演

### 4.1 1.2 的互换反例被拒

`x: AstNode<'a>`、`y: AstNode<'b>`，`x = y` 报 `E0321`（B4）。若声明写成不带 `<'a>` 的旧形态 `struct AstNode { text: arena('a) str }`，在声明处就报 `E0303`（B1）。

### 4.2 免检（B8）为什么成立

被调方能 kill 一个 arena，只有三种途径：

- 持有它的 `mut` 绑定：品牌形参禁 `mut`；不带品牌的 `BumpArena` 以 `mut` 传出时，调用方按 kill 处理（第 25 条）。
- 以 `own` 拿到宿主：调用方在移交点 kill（B7）。
- 经全局存储拿到宿主：品牌值进不了 `static`，开箱品牌也没有名字。经 `static` 宿主取出的品牌指针是否应像 `gc` 路径一样展宽，是**现行**问题，与本提案无关，见 §8。

### 4.3 泛型与容器

`Vec<AstNode<'a>>` 的品牌骑在元素类型上，单态化元数据带品牌（§4.6、第 20 条）。`struct Tree<'a, T>` 中 `T` 由调用方实例化，可以是另一个品牌参数化类型，但其品牌也必须在实例化处可见（B3）。

### 4.4 与宿主的关系

宿主不带品牌形参（B1）。宿主体内的品牌 `'a` 是可见品牌，可以写 `root: arena('a) AstNode<'a>`。读 `d.root` 时 `'a` 换成开箱的存在性品牌，沿用现行规则。

---

## 5. 正反例表

“现状”一栏取自 §1.3 实测，标“—”的格子没有对应探针，待实施单第 0 步实测。

| # | 写法 | 落地后 | 现状（`--allow-vnext`） |
| :-: | :--- | :--- | :--- |
| P1 | §3.3 全部示例（`Ident<'a>`、`AstNode<'a>`、`make_group`、`set_parents`、`Document`） | 通过 | `E0105`（`q02`、`q09`） |
| P2 | `enum Expr<'a> { Lit(i64), Add(arena('a) Expr<'a>, arena('a) Expr<'a>) }` | 通过 | `E0105`（`q05`） |
| P3 | `struct Tree<'a, T>` | 通过 | `E0105`（`q07`） |
| P4 | `impl<'a> AstNode<'a> { fn len(self) -> isize { return self.children.len() } }` 并直接读 `*self.text` | 通过（B8） | — |
| P5 | `arena('a) AstNode<'b>`（双品牌函数内） | 通过 | — |
| P6 | 无品牌 `arena AstNode<'a>` 经 `get()?` 访问 | 通过（B9） | — |
| N1 | §6.6 旧写法 `struct AstNode { text: arena('a) str }` | `E0303` | 零诊断（`q01`） |
| N2 | `x: AstNode<'a> = y`，`y: AstNode<'b>`；同容器；合流 | `E0321` | 旧写法零诊断（`q04`） |
| N3 | 使用处裸写 `AstNode` / 实参个数不符 | `E0346` | `E0105`（`q03`） |
| N4 | `fn f<'a>(…)`、`trait T<'a>`、`type A<'a> = …` | `E0303` | `E0105`（`q06`） |
| N5 | `struct E<'a, 'b>`；宿主 `struct D<'a> { arena: BumpArena<'a> }` | `E0332` | — |
| N6 | 声明 `<'a>` 而字段未用到 | `E0303` | — |
| N7 | `fn g() -> AstNode<'a>`（`'a` 不可见）；`static` 持 `AstNode<'a>` | `E0303` | — |
| N8 | `val d: dyn Tr = node`；泛型体内擦除后以 `AstNode<'a>` 实例化 | `E0303`（实例化点） | — |
| N9 | kill 点之后使用 `AstNode<'a>` 值 | `E0329` | — |
| N10 | `consume(own d, *d.root)` | `E0329` | — |
| N11 | 逃逸闭包捕获 `AstNode<'a>` 值 | 与 `arena('a)` 指针口径一致（`E0303` / `E0322`） | — |
| N12 | `gc Holder<'a>` | `E0303`（B10 暂行） | — |
| N13 | `typeid<AstNode<'a>>()` | `E0340` | — |
| N14 | `Vec<'a>`（非品牌参数化类型收品牌实参） | `E0303` | `E0303`（`q08`） |

每条反例另写一条别名、括号或跨模块的同构版本（SOP §3 第 5 步）。

---

## 6. 落地触点清单

| 位置 | 改动 |
| :--- | :--- |
| next/00 §1.3、§6 第 2 条 | 受控例外从“`BumpArena<'a>` / `arena('a) T` 的品牌染色位”扩为“……以及品牌参数化类型的品牌形参与实参（P-34）” |
| next/00 §1.7 `E0303` 行 | 触发条件补 B1、B2、B3、B9、B10 的情形 |
| next/00 附录 A | §3.2 的 `TypeParams`、`BrandParam`、`TypeArg` 注释；`grammar-sync` |
| next/04 §0.1 | 新增第十三轮第 49 条：“带品牌参数的用户类型（P-34，2026-11-23 拍板）”，并在第 20 条“struct 级 `<'a>` 形态维持否决”后加 supersede 注记 |
| next/04 §4.1 | 直接访问条件 1 补 B8；推论段补“品牌参数化类型的方法体” |
| next/04 §4.4 | 表格“品牌参数”行补“非宿主类型以 `<'a>` 接收品牌”；新增 §4.4.1 写入 B1～B11 |
| next/04 §4.5 | kill 点行补“作用面 = 类型带被 kill 实例品牌的一切值”（B7） |
| next/04 §4.6 | 泛型 / `dyn` 条补 B9 |
| next/04 §4.7 | 第一句改为“类型含品牌的值只能出现在品牌可见的范围内（`E0303`）” |
| next/04 §5、§6.5、§6.6、§4.4 示例 | 按 §3.3 改写 |
| next/04 附录 D.5、D.10 | 候选表“`<'a>` struct 形态”行与 D.10“语法张力”段加注：2026-11-23 由 P-34 部分推翻 |
| next/01 §2.1、§4.3 谓词封闭表“品牌”行 | 补 B9：品牌参数化类型不得擦除为 `dyn` |
| core/02 §1 | “废除 `<'a>`”后注明“指借用的生命周期参数；arena 品牌见 next/04 §4.4.1” |
| next/08 | `E0303`、`E0332`、`E0346` 说明按上扩充；`diag-sync` |
| 编译器 | 解析器接受品牌形参；`TypeRef` 品牌实参；`typeSame` / `CanonicalTypeKey` / `impl` 模式 / `.jni` 序列化带品牌；kill 追踪按 `ContainsBrand`；字段读取按实参代入品牌（关闭 `q10` 的品牌丢失） |
| 语料 | §5 全表；`E0109-N18.jn` 改为显式写法的正例，另立旧写法反例 |
| 台账 | `G-34` 随落地改为已回填；B10 登记为临时措施，退役随 `S2.4` |

---

## 7. 实施拆分与待裁定项

**实施拆分：** 一步完成，切片 `S2.3-1c`，排在 `S2.3-1b` 之后、`S2.3-2` 之前。依赖 `S2.3-1b` 的品牌表、kill 追踪、`impl Host` 品牌作用域与 α-等价。`S2.3-1b` 期间，不带 `<'a>` 的旧写法按现行 §4.7 报 `E0303`。这与本提案 B1 对旧写法的结论一致，1c 不用翻转。

**回测反查：** 回测清单 §2 中涉及 `E0303`、`E0321`、`E0329`、`E0332`、`E0340` 的用例，以及第 21、23、25 条对应的推演用例，由实施单第 0 步列出。

**待裁定项：**

1. **采纳 B1～B11 与 §3.2 文法。** 建议：采纳。
2. **构造字面量是否要求写品牌实参**（`AstNode<'a> { … }` 还是 `AstNode { … }`）。建议：与类型实参同规则，不另立规则；现行规则由实施单第 0 步核对后写进 §4.4.1。
3. **`impl` 写法用 `impl<'a> AstNode<'a>`。** 建议：采纳，与 `impl<T> Vec<T>` 同构，不另设隐式带入。
4. **B9：无品牌 `arena S<'a>` 合法，品牌参数化类型不得擦除为 `dyn`。** 建议：采纳。
5. **B10：`gc` / `heap` 暂行拒绝，随 `S2.4` 退役。** 建议：采纳。

---

## 8. 不在本提案范围

以下两项是**宿主侧的现行问题**，交 `S2.3-1b` 第 0 步实测，确认后另报：

- 宿主以 `mut` 传给被调方后，被调方能否整体重绑这个形参（`d = make_doc()`）。若能，调用方此前取出的 `d.root` 就失去存活依据。
- 经 `static` / `@tls static` 宿主取出的品牌指针，是否应像 §4.5 的 `gc` 路径一样展宽为无品牌。

---

## 附录 A：独立评审

（待评审）

## 附录 B：拍板结论

（待拍板）
