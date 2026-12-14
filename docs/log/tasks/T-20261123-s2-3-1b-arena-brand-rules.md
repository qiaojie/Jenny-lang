# 任务日志：`T-20261123-s2-3-1b-arena-brand-rules`

- **任务**：S2.3-1b 放开 Arena 品牌，实现 kill 点溯源与直接访问证明（`E0321` / `E0322` / `E0329` / `E0330`，及 Q2c 已拍板并入的 `E0332` / `E0333` / `E0334`）
- **批次**：`B-20261122-s2-wave1`
- **Agent**：`agy-code`（实施线，第 0 步续跑）
- **分支 / 基线**：`orch/T-20261123-s2-3-1b-arena-brand-rules`（起点 `5b437f71`，用户裁定 `9dde69fb` / `1fff0605`，对照基准 `origin/develop` `2a224a2f`）
- **交接单**：[`docs/handoff/T-20261123-s2-3-1b-arena-brand-rules.md`](../../handoff/T-20261123-s2-3-1b-arena-brand-rules.md)
- **状态**：⏸ 待拍板（第 0 步设计卡已按 2026-11-23 用户裁定 `9dde69fb` 更新完毕；追加核对两项实测确认存在宿主侧健全性缺口，已登记台账 `D243`～`D245` 并按交接单 L133 以 `NEED_HUMAN` / `SPEC_RULING` 呈报用户，尚未写实现代码）

---

## 0. 设计卡总览

### 0.1 改什么（拍板后进入实施阶段的范围）

1. **放开品牌语法门禁与 `gated` 跳过**：
   - `compiler/src/syntax/types/index.ts`：移出 `TypeRef(ctor === "arena", brand !== null)` 与 `TypeBrand` 的 `E0109` 门禁（保留 `BumpArena<'a>` 以外 `TypeBrand` 实参位的 `E0303` 语义检查）。
   - 清零所有因品牌 `arena('a)` 触发的 `gated` 跳过点（`verify/decl_check/compat.ts`、`context.ts`、`unprovable.ts`、`verify/borrow_cfg/build.ts`、`verify/ownership_checker.ts`）。
2. **新增单一 Arena 品牌与 kill 点证明模块 `compiler/src/verify/arena/arena_brand.ts`**：
   - 集中承载全部品牌作用域解析、名义身份分配（`mint` / 形参品牌 / 宿主结构体隐式开域 / 存在类型开箱）、品牌宿主不变式校验（`E0332` 禁嵌套、`E0333` 写一次、`E0334` 禁部分解构，Q2c 已拍板并入）、以及 `BorrowCfg` 上的 `ArenaKillTracker` 数据流分析（kill 点溯源、实例版本号、非空支配、直接访问证明 `E0329`、局部域跨出 `E0322`、显式收窄 `narrow_to()` `E0330`、跨品牌混用/覆写/循环回边 `E0321`）。
   - **零模块级可变状态**（严格满足 `E37` 并发确定性），不新增平行状态表。
3. **补全类型系统与全链路品牌感知**：
   - 修复所有漏比 `brand` / `params` 的类型相等、比较、键化、打印与特征判定入口（`compat.ts`、`context.ts`、`ctfe.ts`、`bounds.ts`、`impl_pat.ts`、`sema/builtin_index.ts`、`sema/type_id.ts`、`frontend/blueprint_signature.ts`），**品牌表示按任意具名类型可带品牌实参设计**（Q1 裁定第 6 条，为 `S2.3-1c` P-34 留位）。
   - 接入 `verify/arena/arena_typing.ts`：放行品牌指针在合法方法/构造上的品牌保留（`alloc_*` / `empty_slice` / `new arena(a)` / `at()` / `clone()` / `narrow_to()`），退役 6 处 `TEMP(T13)` 无条件 `E0329`，改由 `decl_check` 正常合成内层 `T` 类型（继续判 `E0324`/`E0339`），由 `ArenaKillTracker` 统一给出直接访问证明或 `E0329`。
4. **修复 2 处基线 `sema/type_id.ts` 偏差**（Q3b 已拍板，已先登记台账 `D243`）：
   - `type_id.ts:183` 不再误拒无品牌 `typeid<BumpArena>()`（仅对带品牌 `BumpArena<'a>` / `arena('a)` / 未来任意含 `TypeBrand` 实参类型报 `E0340`）；
   - `type_id.ts:512-518` `evalLayout` 修正 `arena []T` / `arena('a) []T` 布局尺寸为 `next/04 §1.2` 规定的 24B（当前误算为 16B）。
5. **语料、内置蓝图与台账闭环**：
   - 同步更新受影响的 `spec_corpus`（`E0109-N17/N19`、`E0109-N18` 期望改 `E0303`、`E0303`、`E0321`、`E0322`、`E0329`、`E0330`、`E0331`、`E0332`、`E0333`、`E0334`、`W0204` 等）及 `docs/ledger/compiler.md` 中 `T13` 退役与 `D243` 关闭记录；按 Q2b 同步 `narrow_to` 内建解析与 `library/builtin/arena.jni`（若入蓝图则跑 `builtin-sync`）。

### 0.2 不改什么

- 不改 `jrt` 运行时与 JS 后端执行模型（`S2.3-2` 负责 `ArenaTable` / `jrt` 指针与切片运行实现；`backend/js/gen.ts` 仅保留已有 `brand` 透传，不加运行语义）。
- 不改 `core/ast.ts` / `core/types.ts` 的公开联合体结构（`TypeRef.brand: string | null` 与 `TypeBrand.name: string` 已就位；`CoreType` 复用现有 `opaque` 哨兵前缀映射）。
- 不改 `arena` 之外的存储域（`heap` / `gc` / `handle` / `borrow` / `shared` / `raw`）规则，不碰非本单开放台账项（如 `D242`、`D127` 非 `ArenaStorable` 部分）。
- 不做跨函数过程间精确别名分析或自动为未标注 `arena T` 推断品牌（规范明确禁止，未证出即失败关闭报 `E0329` / `E0330`）。

### 0.3 用户已拍板裁定（2026-11-23，`9dde69fb` / `1fff0605`）与本轮追加核对触发的待裁定项

#### 已拍板（Q1–Q3，权威口径见交接单文末“用户裁定（2026-11-23）”）

| 编号 | 拍板结论 | 本单执行要点 |
| :--- | :--- | :--- |
| **Q1** | **改选 A 续跑，节点结构体另立 P-34（`G-34`，显式 `struct AstNode<'a>`，排期甲，`S2.3-1c` 落地）** | ① 不带 `<'a>` 的旧写法（如 `next/04 §6.5/§6.6` 的 `struct Ident`/`struct AstNode`）在**默认模式与 `--allow-vnext` 均报 `E0303`**（P-34 B1 结论同为 `E0303`，不算临时措施）；② `E0109-N18.jn` 期望改为 `E0303` 并注释显式正例随 `S2.3-1c`（P-34）补；③ 显式 `struct AstNode<'a>` 本单不动文法，保持 `E0105`；④ **不改 `next/04 §6.5/§6.6` 示例正文，不做“示例勘误”**（若规范示例检查变红登记已知项并链 P-34）；⑤ Document 模式正例使用不含品牌字段的节点结构体（如 `struct Leaf { kind: i64 }`，`root: arena('a) Leaf`）；⑥ **品牌表示按“任意具名类型可带品牌实参”设计**（见 §3），不写死为只有 `BumpArena` 能带，以便 1c 只需放开文法与声明检查 |
| **Q2** | **全按推荐拍板** | ① `mut a: BumpArena<'a>` 报 `E0106_READONLY_PARAM_MUTATION`；② 5 种无品牌 `arena` 指针支持 `x.narrow_to(arg)?`，`arg` 接受品牌宿主或 `BumpArena<'a>`（传无品牌 `BumpArena` 报 `E0321`），任意 `arena('a)` 期望位证不出报 `E0330`；③ `E0332`、`E0333`、`E0334` 正式并入 1b |
| **Q3** | **全按推荐拍板** | ① `impl Host` 带入宿主品牌；配对 `.jni`/`.jn` 品牌名按首次出现次序做 α-归一化；② 随 1b 修复 `sema/type_id.ts` 两处基线偏差（已先登记台账 **`D243`**） |

#### 本轮追加核对新触发的待裁定项（Q4，按交接单 L128–133 触发 `NEED_HUMAN` / `SPEC_RULING`）

| 编号 | 级别 | 议题摘要 | 实测证据与台账 | 推荐方案 |
| :--- | :--- | :--- | :--- | :--- |
| **Q4a** | 🔴 健全性缺口（UAF） | **宿主以 `mut` 传参后被调方整值重绑（含泛型 `fn replace<T>(mut dst: T, own src: T)`）**，使调用方此前取出的 `d.root` 失去存活依据 | 实测 `t1_generic_replace_host` 在 `mvp` 与 `--allow-vnext` 均 **0 错误通过**、`t6` 具名重绑无拦截；`next/04 §4.5` 与 `core/05 §6` 未将 `mut d: Host` 传参列入 kill 点（已登 **`D244`**） | **选 1A（推荐）**：将品牌宿主（及含品牌宿主的复合值）作为 `mut` 实参/接收者传给被调方（含 `mut self` 与泛型 `mut T`）统一纳入**调用方 kill 点**（与 `M-F2-02` 无品牌 `mut BumpArena` 同构） |
| **Q4b** | 🔴 规范空白 + 基线冲突 | **经 `static` / `@tls static` / `FiberLocal` / `shared` 宿主取出的品牌指针是否应像 `next/04 §4.5` 的 `gc` 路径一样展宽** | 实测：① 全局 `static` 已被 `E0704` 拒绝，但 `t2_shared_mutex_host`（`static shared(mutex) Doc`）漏报 `E0704`（`0`/`0`）；② `@tls static` 实测被 `decl_rules.ts:702` 误报 `E0713`（违背 `next/04 §6.1` L555、`next/00` L247），且规范允许 `@tls static` 承载 `Doc` 并在域结束第 2.3 步逆序析构，却未说明读出 `T_DOC.root` 是否展宽；③ `FiberLocal<Doc>` 实测 `0` 通过，由闭包局部作用域约束逃逸（已登 **`D245`**） | **选 2A（推荐）**：① 任何经 `static` / `@tls static` 静态绑定读出的品牌字段一律展宽为无品牌 `arena T`（对齐 `next/04 §4.5` `gc` 路径，静态宿主只读方法内 `self` 仍免检）；② 1b 不解开 `decl_rules.ts:702` 的 `@tls static` 误拒与 `shared` 的 `!Send` 检查（登记 `D245` 留后续独立修复，或按用户指令顺手补 `shared` 的 `!Send` 拦截） |

---

## 1. 品牌正交全表（7 行 × 10 列，坑 2）

说明：
- **行（7 种品牌来源/形态）**：
  - R1：`BumpArena<'a>` 局部新建（`mint`，每次创建唯一名义品牌，含重绑/循环重建）
  - R2：`struct` 宿主字段隐式开域（含 `BumpArena<'a>` 字段的宿主结构体及不同实例存在类型开箱 `d1`/`d2`）
  - R3：函数形参品牌声明（`a: BumpArena<'a>, x: arena('a) T`，含 `mut` 禁用与孤立自由品牌）
  - R4：返回值带品牌（`-> arena('a) T` / `-> arena('a)? T` / 局部域逃逸 `E0322`）
  - R5：同品牌拷贝 / 字段读写 / 直接访问（含 `T` 方法、`*p`、`s[i]`、`for`、`mut`→只读退化）
  - R6：`narrow_to` 显式收窄（无品牌 `arena` → `arena('a) ! ArenaError`，及漏写 `narrow_to` 报 `E0330`）
  - R7：擦除 / 拓宽（`arena('a) T → arena T`、`arena('a)? T → arena T`、进 `dyn` / 闭包捕获）
- **列（10 种上下文）**：
  - C1 构造/绑定、C2 分支合流（`if`/`match`）、C3 循环回边（`while`/`for`）、C4 `mut` 实参/形参、C5 `struct` 字段、C6 泛型实参（`Vec`/`Box`/泛型函数）、C7 闭包捕获/形参、C8 跨模块/类型别名、C9 配对 `.jni`/`.jn`、C10 `typeid`/`sizeof`/`Eq`/`Hash`
- 每格记录：**规范期望（条款） ｜ 当前 `--allow-vnext` 实测 ｜ 1b 落点**。基线实测均来自 2026-11-23 `HEAD 5b437f71` 上运行的 `p01`–`p15` 与既有 28 份品牌语料/探针实跑结果。

| 行 \ 列 | C1 构造 / 绑定 | C2 分支合流（`if`/`match`） | C3 循环回边（`while`/`for`） | C4 `mut` 实参 / 形参 | C5 `struct` 字段 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **R1 局部 `BumpArena<'a>` mint** | **规范**：`next/04 §4.3` 同域 `new arena(a)` / `alloc_*` 产 `arena('a)`，可直访；重绑 `a = BumpArena.new()` 产新实例 `'a#2` 旧品牌失效（`E0321`/`E0329`）<br>**现测**：`p01` 重绑后直访 `0`（漏报）；`p13` 直访误报 `E0329`（`T13`）<br>**1b**：`arena_brand` 局部 mint 分配唯一实例号；重绑为 kill 点，旧品牌标 dead | **规范**：`next/04 §4.3` 两臂同 mint 实例合流保品牌；两臂不同局部 `BumpArena` 合流不统一（品牌期望报 `E0321`，无品牌期望拓宽为 `arena T` 且 kill 直访证明）<br>**现测**：`p02` 分支新建 `a`/`b` 退化合流后直访 `0`（漏报）<br>**1b**：CFG φ-join 对比两臂品牌集合与实例版本号 | **规范**：`next/04 §4.3` 循环体内新建/重绑 `BumpArena<'a>`，把当轮 `arena('a)` 写入循环外同牌变量报 `E0321`（防止跨迭代混域）<br>**现测**：`p03` 循环重绑写入外层 `0`（漏报）<br>**1b**：循环头引入 fresh 循环版本 φ；回边版本变更使循环外旧实例不可写回 | **规范**：`next/04 §4.5` 局部 `var a: BumpArena<'a>` 允许 `mut` 传参，但若被调方接收 `mut a: BumpArena`（无品牌），调后视为可能重绑（kill 旧 `'a`）<br>**现测**：`p05` 因 `T13` 巧报 `E0329`<br>**1b**：无品牌 `mut BumpArena` 调用记入 kill 点表，退役 `T13` 后仍稳报 `E0329`/`E0321` | **规范**：`next/04 §4.1`/`§4.7` 局部 `own a` 装入宿主结构体须与同品牌指针同构初始化（`E0333` 写一次）；装入无品牌字段自动拓宽；装入含 `arena('b)` 结构体报 `E0321`<br>**现测**：`E0333-N1` `0`（漏报）<br>**1b**：宿主构造时核对 `arena` 字段与 `BumpArena` 字段同品牌，字段覆写报 `E0333` |
| **R2 宿主 `struct` 字段隐式开域** | **规范**：`next/04 §4.7` 含 `BumpArena<'a>` 字段的结构体隐式开域 `'a`；不同宿主实例 `d1`/`d2` 开箱为不同存在品牌 `'a@d1` ≠ `'a@d2`；嵌套两层品牌宿主报 `E0332`（`D.10`）<br>**现测**：`p06` `d1.root = d2.root` 判 `0`（漏报）；`E0332-N1` 判 `0`<br>**1b**：存在品牌以 `(hostBinding, fieldEpoch)` 命名；嵌套校验报 `E0332`（Q2c） | **规范**：`next/04 §4.7` `if c { d1.root } else { d2.root }` 两宿主存在品牌不同：期望 `arena('a)` 报 `E0321`，无品牌期望拓宽为 `arena T`（不可直访）<br>**现测**：`compat` 走 `gated` 跳过<br>**1b**：存在品牌不同即不兼容，合流拓宽并清零直访证明 | **规范**：循环中重绑宿主 `d = make_doc()` 改变 `fieldEpoch`，使循环外保存的 `d.root` 品牌失效；对 `d.root` 再直访报 `E0329` 或写回新 `d.root` 报 `E0321`<br>**现测**：无检查（`0`）<br>**1b**：宿主整绑定重绑/移动同步递增宿主 epoch，kill 旧存在品牌 | **规范**：`next/04 §4.7`、`D.10` `mut d: Doc` 方法内可修改 `d.root`（同品牌指针），禁止覆写 `d.arena`（`E0333`）；`own d` 传走后旧 `d.root` 失去存活域；禁止部分解构宿主（`E0334`）<br>**现测**：`E0333-N1`/`E0334-N1` 均 `0`<br>**1b**：对宿主绑定追踪 `E0333`（`d.arena = ...`）与 `E0334`（模式/拆出 `d.arena`） | **规范**：⚠️ **Q1 矛盾格**：含 `BumpArena<'a>` 的宿主结构体可含 `arena('a)` 字段；**不含 `BumpArena<'a>` 字段的 `struct AstNode { text: arena('a) str }`** 在 `§0.1 #20`/`§4.7` 报 `E0303`，在 `§6.5`/`§6.6` 与 `E0109-N18` 中出现<br>**现测**：`p15` 判 `0`<br>**1b**：**停下等 Q1 裁定**（推荐 A：无 `BumpArena<'a>` 字段报 `E0303`） |
| **R3 函数形参品牌声明** | **规范**：`next/04 §4.3`/`§4.5` 函数形参列表出现 `a: BumpArena<'a>` 开启函数级刚性品牌 `'a@fn`，同签名其余形参/返回可引用 `'a`；无 `BumpArena<'a>` 形参却出现 `arena('a)` 报 `E0303`<br>**现测**：`m2e` / `h17` 走 `E0109` 门禁，`--allow-vnext` 判 `0`<br>**1b**：签名扫描建立函数刚性品牌表；自由未绑定 `'a` 报 `E0303` | **规范**：形参 `a: BumpArena<'a>` 与 `b: BumpArena<'b>` 在函数体内视为两独立刚性品牌（即使调用方传同一 arena，函数体内亦不可混用，`E0321`）<br>**现测**：`compat` 走 `gated` 跳过<br>**1b**：每个带品牌 `BumpArena<'x>` 形参独立刚性 ID `'x@param:i` | **规范**：刚性形参 `a: BumpArena<'a>` 因禁止 `mut`（`M-F2-02`）在函数内永不被重绑，循环中反复分配同属 `'a@param:i` 且持续存活，直访保持合法<br>**现测**：`p13` 误报 `E0329`（`T13`）<br>**1b**：只读形参品牌实例标记为 `immutable_param`，循环回边不失效 | **规范**：⚠️ **Q2a 缺码格**：`next/04 §0.1 #23`/`§4.5`、`core/05 §6`（`M-F2-02`）禁 `mut a: BumpArena<'a>`，未指定诊断码；`own a: BumpArena<'a>` 合法（消费后 kill `'a`）<br>**现测**：`p04` `fn bad(mut a: BumpArena<'a>)` 判 `0`<br>**1b**：**待 Q2a 拍板**（推荐报 `E0106`）；`own a` 移交/drop 记 kill 点 | **规范**：形参传入 `d: Doc`（品牌宿主）在函数体内打开存在品牌 `'a@param_host:d`；`d.root` 与外部形参 `b: BumpArena<'a>` 即使字面同名 `'a` 亦属不同名义品牌（`E0321`）<br>**现测**：`compat` 按字面字符串判同（漏报！）<br>**1b**：名义 ID 区分形参品牌与宿主存在品牌，杜绝字面同名撞车 |
| **R4 返回值带品牌** | **规范**：`next/04 §4.3`/`§4.5` 返回 `arena('a) T` 仅当 `'a` 源自函数形参（且形参非 `own` 未被释放）；返回局部 `BumpArena<'a>` 派生的 `arena('a) T` 报 **`E0322`**（不可由 `@safe` 抑制）<br>**现测**：`p14` 返回局部域指针判 `0`（漏报）；`E0322-N1` 为 `gap`<br>**1b**：返回/块逃逸检查局部品牌归属，报 `E0322` 并压制重复 `W0204` | **规范**：`if c { return p_param } else { return p_local }` 任一路径携带局部品牌指针返回即报 `E0322`；若两臂均为不同形参品牌 `'a`/`'b` 返回 `arena('a)` 报 `E0321`<br>**现测**：无检查<br>**1b**：每条 `return` 边与隐式尾表达式逐臂核对品牌与局部域逃逸 | **规范**：循环内 `return p_local` 报 `E0322`；循环内提前 `return p_param` 仅在循环未 kill 该形参（非 `own` 被消费）时合法<br>**现测**：无检查<br>**1b**：`return` 点查 `ArenaKillTracker` 存活集 | **规范**：`own a: BumpArena<'a>` 若在返回前已移交或 `drop a`，返回 `arena('a) T` 报 `E0322`（或 `E0201`+`E0322`）<br>**现测**：`p14` `drop a; return p` 判 `0`<br>**1b**：`drop`/`own` 移交标记域已死，返回带该品牌指针报 `E0322` | **规范**：返回品牌宿主 `Doc` 本身合法（宿主拥有 `BumpArena<'a>`）；只返回 `d.root`（`d` 为局部宿主）报 `E0322`<br>**现测**：无检查<br>**1b**：局部宿主的存在品牌归属局部域，其指针单独返回报 `E0322` |
| **R5 同品牌拷贝 / 直接访问** | **规范**：`next/04 §4.1`/`§4.2` 品牌非空指针 `arena('a) T` / `arena(mut, 'a) T` 为 `TrivialCopy`；在域存活期内可直接 `n.f`、`n.f = v`、`n.m()`、`*p`、`s[i]`、`for x in s`；`arena('a)? T` 直访前须判空窄化，否则报 `E0329`；`arena(mut, 'a)` 可退化到 `arena('a)`，反之 `E0324`<br>**现测**：`p13` 误报 `E0329`（`T13`）<br>**1b**：退役 `T13`，`ArenaKillTracker` 证明域存活 ∧ 非空后放行直访 | **规范**：`if p != null { p.kind }` 或 `guard p != null else { return }` 后，在支配分支内 `arena('a)? T`（及同域无品牌 `arena T`）非空成立，可直访；分支外合流失去非空，直访报 `E0329`<br>**现测**：无非空窄化证明<br>**1b**：CFG 分支条件提取 `x != null` / `x == null` / `guard` / `is` 窄化事实，合流做交集 | **规范**：`while p != null { ... p = p.next }` 循环体入口 `p` 非空；若循环体内部修改 `p` 为可能空值（`p = p.next`），赋值点之后同一迭代再直访 `p.kind` 须重新判空（否则 `E0329`）<br>**现测**：无检查<br>**1b**：赋值 `p = expr` 立即更新 `p` 的非空与品牌事实 | **规范**：`arena(mut, 'a) T` 支持 `n.f = v`、`*p = v`、`n.mut_method()`；只读 `arena('a) T` 写操作报 `E0324`；严禁隐式解引用为值 `T`（`E0216`，`p12`）<br>**现测**：`p12` `val x: Node = p` 判 `0`（漏报 `E0216`！）<br>**1b**：`compatCo` 对 `arena('a) T → T` 补全 `E0216`；保持只读 `E0324` | **规范**：从宿主字段 `d.root` 读取品牌指针，域存活与宿主绑定 `d` 同步；读取 `d.opt_root`（`arena('a)? T`）须判空后直访；`arena(mut, 'a)` 字段不允许经只读宿主 `d` 直接写入（`E0106`/`E0324`）<br>**现测**：只读路径写检查已有 `E0106`，品牌未接<br>**1b**：宿主字段访问关联宿主存在品牌，只读宿主透传只读约束 |
| **R6 `narrow_to` 显式收窄** | **规范**：⚠️ **Q2b 细化格**：`next/04 §4.1` 无品牌 `arena T` 写入 `arena('a) T` 位置必须写 `x.narrow_to(host_or_a)?`，漏写报 `E0330`；成功返回 `arena('a) T ! ArenaError`（保可变性）<br>**现测**：`E0330-N1/P1` 为 `gap`；`h14` 走 `E0109`<br>**1b**：实现 `narrow_to` 类型规则与 `E0330`（按 Q2b 拍板） | **规范**：`val b = if c { x.narrow_to(a)? } else { y.narrow_to(a)? }` 两臂同属 `'a` 可合流为 `arena('a) T`；一臂 `narrow_to(a)?` 一臂未收窄直接合流进 `arena('a) T` 报 `E0330`<br>**现测**：无检查<br>**1b**：`check` 期望类型下推至分支各臂，未收窄臂报 `E0330` | **规范**：循环体内对无品牌集合元素逐一 `elem.narrow_to(a)?` 可在同域 `a` 存活期内使用；若 `a` 在循环中被重绑，旧收窄结果失效<br>**现测**：无检查<br>**1b**：`narrow_to(arg)?` 结果绑定到 `arg` 当前实例版本 | **规范**：`arena(mut) T.narrow_to(a)? -> arena(mut, 'a) T ! ArenaError`；只读 `arena T.narrow_to(a)? -> arena('a) T ! ArenaError`（不可借 `narrow_to` 提权为 `mut`，否则 `E0324`）<br>**现测**：未实现<br>**1b**：`arena_typing.ts` 严格保持 `params`（`mut` 不提权） | **规范**：`d.root = raw_p` 缺 `narrow_to` 报 `E0330`；`d.root = raw_p.narrow_to(d)?` 合法；`d.root = raw_p.narrow_to(d2)?` 报 `E0321`（存在品牌不匹配）<br>**现测**：`E0330-P1` 为 `gap`<br>**1b**：字段赋值/构造初始化走统一 `compatCo` + `arena_brand` 核验 |
| **R7 擦除 / 拓宽（含 `dyn`）** | **规范**：`next/04 §4.1`/`§4.3` `arena('a) T → arena T` 与 `arena('a)? T → arena T` 隐式拓宽合法（位级零开销）；拓宽后的 `arena T` 丢弃品牌，若域仍在当前作用域存活且可溯源无 kill，仅作无品牌直访证明受限管理<br>**现测**：`compatCo` 走 `gated` 跳过<br>**1b**：`compatCo` 正向放行 branded→unbranded（含可空→无品牌可空），`ArenaKillTracker` 记录来源域（若有）以便检测 `W0204` | **规范**：`if c { p_branded } else { p_unbranded }` 在无品牌期望下拓宽为 `arena T`；在 `arena('a) T` 期望下，无品牌臂报 `E0330`<br>**现测**：`gated` 跳过<br>**1b**：合流按期望类型区分拓宽（合法）与隐式收窄（`E0330`） | **规范**：循环内把局部 `arena('a)` 拓宽后存入外层 `Vec<arena T>` 属无品牌局部域逃逸，报 `W0204`（可由 `@safe` 抑制，区别于品牌逃逸 `E0322`）<br>**现测**：`p08` 报重复 `W0204`（报 2 次！）<br>**1b**：去重 `W0204`，确保 `W0204` 与 `E0322` 边界清晰 | **规范**：`arena(mut, 'a) T` 拓宽为 `arena(mut) T` 或 `arena T` 合法；只读 `arena('a) T` 拓宽为 `arena(mut) T` 报 `E0324`<br>**现测**：`gated` 跳过<br>**1b**：拓宽检查先校验可变性（`ro → mut` 报 `E0324`） | **规范**：品牌指针可写入结构体无品牌 `arena T` 字段（隐式拓宽）；反向从无品牌字段读回品牌位置报 `E0330`<br>**现测**：`gated` 跳过<br>**1b**：字段写/读走统一 `compatCo` |

续表（列 C6–C10）：

| 行 \ 列 | C6 泛型实参（`Vec`/`Box`/泛型函数） | C7 闭包捕获 / 形参 | C8 跨模块 / 类型别名 | C9 配对 `.jni` / `.jn` | C10 `typeid` / `sizeof` / `Eq` / `Hash` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **R1 局部 `BumpArena<'a>` mint** | **规范**：`Vec<arena('a) T>` 合法且对品牌**不变**（invariant）：`Vec<arena('a) T>` ≠ `Vec<arena('b) T>` ≠ `Vec<arena T>`；推入异品牌元素报 `E0321`；泛型形参 `T` 可被 `arena('a) N` 实例化（`TrivialCopy ∧ NonView`；不满足 `Boxable` / `ArenaStorable`）<br>**现测**：`p07` 报 `E0211`（`CoreType=unknown`）且 `typeSame` 忽略 `brand`<br>**1b**：修 `typeSame` + `borrow_cfg` 正式 `CoreType` 哨兵 | **规范**：`next/04 §4.3`/`§4.5` 闭包捕获局部 `arena('a)`：非逃逸闭包可直访（受外层 kill 约束）；逃逸闭包（返回/`heap fn`）捕获局部 `arena('a)` 报 `E0322`；闭包签名写自由 `'a` 无 `BumpArena<'a>` 报 `E0303`<br>**现测**：`p08` 重复 `W0204`；`h17` 走 `E0109`<br>**1b**：闭包体继承外层品牌表；逃逸闭包捕获局部品牌报 `E0322` | **规范**：`type B = arena('a) Node` 顶层类型别名不含 `BumpArena<'a>` 作用域，按 `§0.1 #20` 报 `E0303`（`h08` L4）；仅 `type MyArena = BumpArena` 无品牌别名合法<br>**现测**：`h08` L4 走 `E0109`<br>**1b**：顶层 `TypeAliasDecl` 检验自由 `'a` 报 `E0303` | **规范**：无局部 mint 跨越 `.jni` 边界；`.jni` 中的自由函数签名按 R3 核对<br>**现测**：无局部 mint<br>**1b**：见 R3-C9 | **规范**：`next/01 §2.2` L366 `typeid<BumpArena<'a>>()` / `typeid<arena('a) T>()` 报 **`E0340`**；无品牌 `typeid<BumpArena>()` 合法；`sizeof<arena('a) T>()` = 8B，`sizeof<arena('a) []T>()` = 24B（`next/04 §1.2`）；`arena('a) T` 满足 `Eq + Hash`（`next/01 §1.2`）<br>**现测**：`p09` 报 `E0515`（漏 `Hash`）；`p10` 误拒无品牌 `BumpArena`；`p11` `evalLayout` 算 16B<br>**1b**：补 `bounds.ts` 品牌 `Hash`；按 Q3b 修 `type_id.ts` |
| **R2 宿主 `struct` 字段隐式开域** | **规范**：`Vec<Doc>` 合法（每个元素各自封装存在品牌，取出不同索引 `v[0].root` / `v[1].root` 不可混用）；宿主含 `BumpArena<'a>`（`UniqueMove ∧ NeedsDrop`），故不能装进 `arena Doc`（`E0327`）<br>**现测**：`E0327` 已由 1a 覆盖；索引存在品牌未区分<br>**1b**：下标投影 `v[i]` 生成独立临时存在品牌，禁止跨元素混用 | **规范**：闭包按值/只读捕获 `d: Doc` 保持 `d` 存在品牌；`own d` 捕获移动宿主，闭包外旧 `d.root` 失效；逃逸闭包捕获局部 `d.root` 报 `E0322`<br>**现测**：无检查<br>**1b**：闭包捕获 `d` 或 `d.root` 纳入 `ArenaKillTracker` | **规范**：跨模块导入 `pub struct Doc` 时，调用方读 `d.root` 同样开箱存在品牌；若 `Doc.arena` 字段私有，跨模块不可直接构造或读取 `d.arena`，但仍可调用 `Doc` 方法与 `narrow_to(d)`<br>**现测**：跨模块结构体字段可见性已走 `D61`<br>**1b**：按结构体定义（含已导入 `.jni` AST）识别品牌宿主，不要求 `arena` 字段 `pub` | **规范**：⚠️ **Q3a**：`.jni` 声明 `struct Doc { arena: BumpArena<'a>, root: arena('a)? Node }` 与 `.jn` 的 `impl Doc { fn get(self) -> arena('a)? Node }` 须对齐宿主品牌（含 `.jni`/`.jn` 品牌名 α-等价）<br>**现测**：`blueprint_signature.ts:115` 按原名字面序列化<br>**1b**：`impl Host` 自动带入宿主品牌；按 Q3a 做 α-归一化 | **规范**：`typeid<Doc>()` **合法**（`Doc` 是具体具名结构体，品牌封装在内部，非类型实参 `BumpArena<'a>`）；`typeid<arena('a) Node>()` 在 `Doc` 方法内报 `E0340`<br>**现测**：`containsBrand` 对 `TypeName("Doc")` 返回 `false`（符合）<br>**1b**：保持 `Doc` 可 `typeid`，内部 `arena('a)` 字段类型不可 `typeid` |
| **R3 函数形参品牌声明** | **规范**：泛型函数 `fn f<T: ArenaStorable>(a: BumpArena<'a>, x: arena('a) T) -> arena('a) T` 合法；调用点将实参名义品牌统一代入返回位 `'a`，多处 `'a` 实参品牌不一致报 `E0321`<br>**现测**：泛型代入走 `substTypeParamsStatic` 未做品牌统一<br>**1b**：在调用点执行品牌参数统一（unification），冲突报 `E0321` | **规范**：高阶形参 `f: fn(arena('a) T)` 仅当外层已有 `BumpArena<'a>` 时合法，否则 `E0303`；闭包 `fn(x: arena('a) T)` 若无外层 `'a` 报 `E0303`<br>**现测**：`h17` 走 `E0109`<br>**1b**：函数类型 `TypeFn` 内的品牌引用查外层品牌作用域，未声明报 `E0303` | **规范**：跨模块调用 `m.f(a, p)` 按 `.jni` 签名执行品牌统一；导入的函数签名中 `'a` 按调用点实参品牌实例化<br>**现测**：未做跨模块品牌统一<br>**1b**：调用点统一逻辑对本地与跨模块 `FnDecl` 同一套实现 | **规范**：⚠️ **Q3a**：`.jni` 写 `pub fn f(a: BumpArena<'a>, p: arena('a) Node)`，`.jn` 写 `pub fn f(a: BumpArena<'b>, p: arena('b) Node)`：语义完全等价（α-等价），不应误报 `E0114`；若 `.jn` 把同牌改成两不同牌 `'a`/`'b` 则报 `E0114`<br>**现测**：`blueprint_signature.ts` 直接比较 `t.brand`/`t.name`（不同名误报 `E0114`）<br>**1b**：待 Q3a 拍板后在 `blueprint_signature.ts` 做首次出现序 α-归一化 | **规范**：形参位置 `sizeof<arena('a) T>()` 合法（8B）；`typeid<arena('a) T>()` 报 `E0340`；`fn h<T: Hash>(x: T)` 接受 `arena('a) Node`<br>**现测**：`p09` 报 `E0515`；`p10` 报 `E0340`<br>**1b**：`bounds.ts` 放行品牌 `Hash`，`type_id.ts` 维持 `E0340` |
| **R4 返回值带品牌** | **规范**：泛型函数返回 `arena('a) T` / `Vec<arena('a) T>` 经调用点品牌统一还原为调用方实参的名义品牌；不可返回 `BumpArena<'a>` 与 `arena('a) T` 组成的无宿主元组（局部变量打包返回会逃逸局部域，除非装进品牌宿主结构体）<br>**现测**：无检查<br>**1b**：返回元组/结构体若含局部品牌指针且非同构品牌宿主，报 `E0322` | **规范**：闭包返回局部 `arena('a) T` 且闭包自身逃逸（或作为函数返回值）报 `E0322`；内联非逃逸闭包返回外层形参品牌合法<br>**现测**：无检查<br>**1b**：闭包返回位复核外层局部域归属 | **规范**：跨模块函数返回 `arena('a) T` 自动绑定为调用方传入 `BumpArena<'a>` 的当前实例版本<br>**现测**：无检查<br>**1b**：调用点返回类型替换名义品牌 ID | **规范**：`.jni` 与 `.jn` 返回类型中的品牌编号在 α-归一化后须一致，不一致报 `E0114`<br>**现测**：字面比较<br>**1b**：见 R3-C9 | **规范**：返回类型嵌套 `arena('a)` 不改变 `sizeof`（标量指针 8B / 切片 24B），不能用于 `typeid`<br>**现测**：见 R1-C10<br>**1b**：同 R1-C10 |
| **R5 同品牌拷贝 / 直接访问** | **规范**：从 `Vec<arena('a) Node>` 取出的元素保留名义品牌 `'a`，在域存活期内可直接访问；`arena('a) []Node` 的 `at(i)` 返回 `arena('a) Node`（保留品牌！）<br>**现测**：`builtin_index.ts:400` 忽略 `brand !== null`，`at()` 返回无品牌<br>**1b**：`builtin_index.ts` 与 `arena_typing.ts` 在 `at()` / `clone()` / 切片索引上保留接收者品牌 | **规范**：闭包内直接访问捕获的 `arena('a) Node`：若捕获前非空且域未 kill 则合法；若外层后续重绑 `a` 后再调闭包报 `E0329`（遵循借用/kill 序）<br>**现测**：未接入<br>**1b**：闭包捕获点快照域版本，外层 kill 后调用该闭包视为域失效 | **规范**：对跨模块导入结构体 `m.Node` 的 `arena('a) m.Node` 直接访问字段遵循 `D61` 字段可见性 + 品牌域存活证明<br>**现测**：`T13` 一刀切 `E0329`<br>**1b**：退役 `T13`，走常规字段解析（含可见性）+ `ArenaKillTracker` | **规范**：`.jni` 中带品牌参数/返回的方法签名在调用方同样保留品牌，使 `d.get_root()` 结果可直接访问<br>**现测**：未接品牌替换<br>**1b**：方法返回位做宿主/形参品牌代入 | **规范**：同品牌 `p1 == p2`（`Eq`）合法，异品牌 `p1 == p2` 报 `E0321`（指针不相等或类型不兼容）；`Hash` 仅对同品牌有效，可作 `HashMap<arena('a) Node, i64>` 键<br>**现测**：`p09` `Hash` 报 `E0515`<br>**1b**：`bounds.ts` 品牌 `arena('a)` 实现 `Eq + Hash`，`==` 两侧走 `compatCo`（异品牌 `E0321`） |
| **R6 `narrow_to` 显式收窄** | **规范**：`Vec<arena Node>` 元素 `v[i].narrow_to(a)?` 可推入 `Vec<arena('a) Node>`；不能直接把 `Vec<arena Node>` 赋给 `Vec<arena('a) Node>`（容器不变，报 `E0345`/`E0321`）<br>**现测**：未实现<br>**1b**：容器类型实参不变，`typeSame` 区分品牌 | **规范**：闭包内调用 `raw_p.narrow_to(a)?` 使用捕获的 `a: BumpArena<'a>` 或 `d: Doc` 合法<br>**现测**：未实现<br>**1b**：`narrow_to` 查参数在当前作用域（含捕获）的名义品牌 | **规范**：跨模块返回的无品牌 `arena m.Node` 经 `narrow_to(d)?` 收窄为本模块宿主 `d` 的品牌合法（运行期由 `S2.3-2` 做 `arena_id` 校验）<br>**现测**：未实现<br>**1b**：`narrow_to` 仅要求内层类型 `T` 一致且目标提供有效品牌 | **规范**：`.jni` 蓝图如含 `narrow_to` 内建签名，由 `builtin-sync` 生成；不在手写 `.jni` 中绕过<br>**现测**：`library/builtin/arena.jni` 暂无 `narrow_to`<br>**1b**：按 Q2b 决定在 `arena_typing.ts` 内建解析并同步 `arena.jni` | **规范**：`narrow_to` 返回 `arena('a) T ! ArenaError`，错误类型 `ArenaError`（不可作 `typeid` 的是带品牌载荷，非 `ArenaError`）<br>**现测**：未实现<br>**1b**：返回 `TypeErrorUnion(brandedRef, ArenaError)` |
| **R7 擦除 / 拓宽（含 `dyn`）** | **规范**：`arena('a) T` 单个值可 `push` 到 `Vec<arena T>`（元素位触发隐式拓宽）；`Vec<arena('a) T>` 不能整体转 `Vec<arena T>`（容器对 `T` 不变）<br>**现测**：`gated` 跳过<br>**1b**：元素位走 `compatCo` 拓宽，容器级 `typeSame` 严格不变 | **规范**：`arena('a) T` 拓宽为 `arena T` 后再被逃逸闭包捕获，按无品牌局部域逃逸报 `W0204`（非 `E0322`）<br>**现测**：`p08` 报 2 次重复 `W0204`<br>**1b**：去重 `W0204`，保持 `E0322`（带品牌逃逸）与 `W0204`（无品牌逃逸）分流 | **规范**：`arena('a) T` 不可直接擦除为 `dyn P`（除非该 `arena('a)` 本身实现 `P`，如内建 `Eq`/`Hash`，且 `dyn` 仍按 `core/03` 借用来源跟踪防逃逸）；不隐式解引用为 `T` 再擦除为 `dyn P`（`E0216`）<br>**现测**：`p12` 漏报 `E0216`<br>**1b**：禁止 `arena('a) T → T` 隐式解引用（`E0216`） | **规范**：`.jni` 接口声明无品牌 `arena T` 时，调用方传 `arena('a) T` 在实参位合法拓宽；反之 `.jni` 声明 `arena('a) T`、调用方传无品牌 `arena T` 报 `E0330`<br>**现测**：`gated` 跳过<br>**1b**：实参位走统一 `compatCo` | **规范**：`arena('a) T` 拓宽为 `arena T` 后失去 `Hash`（无品牌仅 `Eq`，`next/01 §1.2`），满足 `typeid<arena T>()`<br>**现测**：无品牌 `Hash` 已被 `bounds.ts` 拒绝，`typeid<arena T>()` 合法<br>**1b**：拓宽后的静态类型为 `brand: null`，自动对齐无品牌规则 |

### 1.1 单列：规范未覆盖 / 矛盾的格子清单（Q1–Q3 已拍板；新增 Q4a/Q4b 待裁定）

- **已由 2026-11-23 裁定 `9dde69fb` 拍板的 5 格**：
  1. **R2-C5（Q1 已拍板）**：无 `BumpArena<'a>` 字段的旧节点结构体在默认与 `--allow-vnext` 均报 `E0303`；显式 `struct AstNode<'a>` 另立 P-34（`G-34`、`S2.3-1c`）。
  2. **R3-C4（Q2a 已拍板）**：`mut a: BumpArena<'a>` 报 `E0106_READONLY_PARAM_MUTATION`。
  3. **R6-C1 / R6-C5（Q2b 已拍板）**：5 种无品牌 `arena` 指针支持 `x.narrow_to(arg)?`，`arg` 接受品牌宿主或 `BumpArena<'a>`（无品牌 `BumpArena` 报 `E0321`），任意 `arena('a)` 期望位证不出报 `E0330`。
  4. **R2-C1 / R2-C4（Q2c 已拍板）**：`E0332`、`E0333`、`E0334` 正式并入 1b。
  5. **R2-C9 / R3-C9 / R1-C10（Q3a/Q3b 已拍板）**：`impl Host` 带入宿主品牌、`.jni`/`.jn` 品牌 α-归一化；随 1b 修复 `sema/type_id.ts:183` 与 `:512`（已登 `D243`）。
- **本轮追加核对新查出、待用户拍板的 2 项宿主侧缺口（见 §6.4）**：
  6. **R2-C4（🔴 健全性缺口 → Q4a，`D244`）**：品牌宿主以 `mut d` 传给被调方（含具名 `d = Doc { ... }` 与实测 0 错误通过的泛型 `fn replace<T>(mut dst: T, own src: T)`）后整体重绑并析构旧域，使调用方此前取出的 `d.root` 失去存活依据。
  7. **R2-C8 / 静态宿主路径（🔴 规范空白 + 基线冲突 → Q4b，`D245`）**：经 `static` / `@tls static` 宿主读出的品牌字段是否应像 `next/04 §4.5` 的 `gc` 路径一样展宽；并记录 `decl_rules.ts:702` 对 `@tls static` 误报 `E0713` 与 `static shared(mutex) Doc` 漏报 `!Send` `E0704`。

---

## 2. 单一模块设计与全链路触点清单

### 2.1 单一模块架构：`compiler/src/verify/arena/arena_brand.ts`

按交接单硬约束，**品牌表与 kill 点追踪必须放在同一个模块**，由 `verify/arena/arena_brand.ts` 集中拥有，其他模块只经其公开接口查询，绝不在 `decl_check`、`ownership_checker`、`borrow_cfg` 中各自维护平行的品牌表或 kill 表。

#### 模块边界与职责划分
- **`verify/arena/arena_typing.ts`（1a 既有）**：负责 Arena 指针静态形态分类（5 种形态）、`ArenaStorable` / 嵌套规则、`new arena(a)` 与内建方法签名（1b 仅扩充：保留品牌、`narrow_to`、移除 6 处 `TEMP(T13)` 改为正常合成内层 `T` 并查 `E0324`）。
- **`verify/arena/arena_ownership.ts`（1a 既有）**：负责语句级 `@safe` 判定与无品牌局部域逃逸 `W0204`（1b 仅去重 `W0204` 并在已报 `E0322` 时不重复发 `W0204`）。
- **`verify/arena/arena_brand.ts`（1b 新增，单一真值模块）**：
  - **上半层（声明与定型期，供 `decl_check` / `arena_typing` 调用）**：
    1. `BrandScope`（每次 `checkModule` / 每个函数/结构体/impl 实例化的纯局部不可变/帧内对象，**零模块级可变状态**）：
       - 扫描 `StructDecl` 识别品牌宿主（含 `BumpArena<'a>` 字段）并校验 `E0332`（禁嵌套）与 `E0303`（Q1 确认后对无宿主结构体/顶层别名/无 `BumpArena<'a>` 签名报 `E0303`）；
       - 为函数形参 `BumpArena<'a>`、局部 `BumpArena<'a>` mint、宿主存在类型开箱 `d: Host` 分配**名义品牌 ID**；
       - 检查 `mut a: BumpArena<'a>`（Q2a 确认码位）；
       - 提供调用点品牌统一 `unifyCallBrands(calleeParams, argTypes, retType, dc)` 与 `resolveNarrowTo(recvTy, argExpr, scope, dc)`。
    2. 名义品牌编码与展示：`makeNominalBrand(display, tag)`、`isSameBrand(b1, b2)`、`displayBrand(b)`、`isLocalBrand(b)`、`brandOwnerKey(b)`。
  - **下半层（控制流与所有权期，供 `ownership_checker` 经 `BorrowCfg` 调用）**：
    3. `ArenaKillTracker`（每次函数检查实例化一次，挂载于单次 CFG 数据流求解，**零模块级可变状态**）：
       - **数据来源**：仅消费 Core AST 节点上的 `ty`（含名义 `brand`）与 `BorrowCfg` 的基本块/边/σ 语句序列（不回头重读原始源码、不再造第二套 CFG）。
       - **跟踪格（Lattice）**：
         - `arenaEpoch: Map<ArenaRootKey, number>` — 每个局部 `BumpArena`（带品牌或无品牌）与宿主绑定当前的实例代际号（重绑/覆写/无品牌 `mut` 实参调用/`drop`/`own` 移交即递增或置 `DEAD`）；
         - `ptrFact: Map<PlaceKey, { brand: string | null; rootKey: ArenaRootKey | null; epoch: number; nonNull: boolean }>` — 每个指针绑定/路径对应的名义品牌（或无品牌溯源根）、绑定时的代际号、以及经 `new arena(a)` / `alloc_*` / `narrow_to()?` / `x != null` / `guard` / `is` 证明的非空标志；
         - **Meet（φ-join）**：前驱块交集——`arenaEpoch` 不等或任一前驱 `DEAD` 则标 `KILLED`；`ptrFact` 仅当所有前驱同一 `rootKey`、同一活跃 `epoch` 时保留可直访性，`nonNull` 取逻辑与（`&&`）；循环头迭代求不动点（有限格：单调降级 `ALIVE(k) → KILLED`、`true → false`，保证至多 2 轮收敛）。
       - **统一校验入口**：
         - `checkDirectAccess(site, recvPlace, recvTy, state)` → 若 `recvTy` 为品牌非空指针且品牌对应根 `ALIVE`（或为只读形参品牌）放行；若为品牌可空 `arena('a)?` 须额外满足 `nonNull`；若为无品牌 `arena` 指针须同时满足 `rootKey !== null && epoch === arenaEpoch[rootKey] && alive && nonNull`；否则报 **`E0329`**；
         - `checkReturnOrEscape(expr, ty, state, isClosureEscape)` → 若类型/值携带局部域品牌（`isLocalBrand`）或已死域品牌，报 **`E0322`**（免疫 `@safe`）；
         - `checkHostMutation(stmt, state)` → 覆写品牌宿主 `BumpArena` 字段报 **`E0333`**；部分解构/拆出品牌宿主 `BumpArena` 字段报 **`E0334`**；
         - `checkBrandFlow(dstPlace, dstTy, srcExpr, srcTy, state)` → 循环回边/分支后跨代际写回同品牌槽位报 **`E0321`**；未证明归属写入品牌位报 **`E0330`**。

#### `E37` 确定性与零平行状态表核对
- 模块内不声明任何 `let` / 可变 `Map` / `Set` / 全局计数器。名义 ID 序号由函数/模块检查上下文内局部递增整数（如 `dc.nextBrandId++` 或 `BrandScope` 内部计数器）按 AST 确定性遍历次序生成，重复运行与并发调用输出逐字节一致。
- 不在 `ownership_checker.ts` 或 `decl_check` 中复制品牌映射；`decl_check` 直接把已解析的名义品牌写入 Core AST 的 `TypeRef.brand` / `TypeBrand.name`，`ownership_checker` 直接读取 `node.ty` 并调用 `ArenaKillTracker`。

### 2.2 全链路触点扫描（按 `compiler_architecture_guide.md §1` 流水线）

| 阶段 | 文件 / 符号 | 1b 改动内容 | 是否新增平行表 |
| :--- | :--- | :--- | :---: |
| **1. 解析与语法门禁** | `compiler/src/syntax/types/index.ts:23-37` | 放开 `TypeRef(arena, brand !== null)` 与 `TypeBrand` 的 `E0109` 门禁 | 否 |
| **1b. 文法生成检查** | `compiler/src/grammar/ebnf_sync.ts`、`docs/design/specs/next/00_syntax_and_control_flow.md:652,659` | `ebnf_sync.ts` 无 `TypeBrand`/`ArenaArgs` 门禁，无需改同步逻辑；若改 `next/00` L659 注释则跑 `grammar-sync` | 否 |
| **2. 蓝图签名核对** | `compiler/src/frontend/blueprint_signature.ts:115-116` | 按 Q3a 对 `.jni`/`.jn` 签名中的品牌名按首次出现次序做 α-归一化 | 否 |
| **3. 内建索引与类型查询** | `compiler/src/sema/builtin_index.ts:400`、`sema/type_id.ts:154-223,465,512-518,688,735`、`library/builtin/arena.jni` | ① `builtinHostKeyAndArgs` 放行带品牌 `arena('a)`；② 修复 `type_id.ts:183` 不再误拒无品牌 `typeid<BumpArena>()`；③ 修复 `type_id.ts:512` `arena []T` 24B；④ 按 Q2b 同步 `arena.jni`（若登记 `narrow_to` 则跑 `builtin-sync`） | 否 |
| **4. 声明/类型良构性** | `compiler/src/verify/type_wellformed.ts`、`verify/decl_check/decl_rules.ts` | ① `BumpArena<'a>` 以外 `TypeBrand` 实参报 `E0303`；② 品牌宿主嵌套报 `E0332`；③ 无 `BumpArena<'a>` 作用域的自由 `'a` 按 Q1 报 `E0303`；④ `mut a: BumpArena<'a>` 按 Q2a 报错 | 否 |
| **5. 类型检查与兼容** | `compiler/src/verify/decl_check/{compat,context,ctfe,bounds,impl_pat,call_sig,member_access,synth,stmt_check,unprovable}.ts` | ① **清零 `gated` 跳过**（`compat.ts:99-108,168-170`、`context.ts:630`、`unprovable.ts:84`）；② 修复 `typeSame`/`tyNoteKey`/`showType`/`impl_pat` 品牌感知；③ `bounds.ts:614` 放行品牌 `Hash`；④ 调用点品牌统一、`E0321`/`E0330`/`E0216` 分流；⑤ 接入 `arena_brand.ts` | 否 |
| **6. Arena 定型子模块** | `compiler/src/verify/arena/arena_typing.ts`、`arena_brand.ts`（新）、`arena_ownership.ts` | ① 新增 `arena_brand.ts`；② `arena_typing.ts` 退役全部 6 处 `TEMP(T13)`，保留方法返回品牌并支持 `narrow_to`；③ `arena_ownership.ts` 去重 `W0204` 并让位于 `E0322` | 否（单一模块） |
| **7. BorrowCFG 与所有权** | `compiler/src/verify/borrow_cfg/build.ts:138,169`、`verify/borrow_cfg/types.ts`、`verify/ownership_checker.ts:1296,3003,3945` | ① `build.ts` 为品牌 `arena('a)` 映射正式 `CoreType` 哨兵（`trivial`、`hasUnknown=false`、`isView=false`），**清零 `ownership_checker.ts` 全部 branded `gated` 跳过**；② 接入 `ArenaKillTracker` 做直接访问证明（`E0329`）、局部域逃逸（`E0322`）、宿主写一次/禁部分解构（`E0333`/`E0334`）与流敏感品牌失效（`E0321`） | 否 |
| **8. 后端（只读核查）** | `compiler/src/backend/js/{gen,run}.ts` | `gen.ts:117,931` 与 `run.ts:283` 已透传 `brand`；不改 `jrt` 运行语义（归 `S2.3-2`） | 否 |

### 2.3 全仓 `TypeRef` / `TypeBrand` 构造与浅拷贝触点清单（SOP §4.2 #3）

实测 grep（`kind: "(TypeRef|TypeBrand)"` 及 `{ ...t, inner: ... }`，排除自动生成 `builtins_ast.gen.ts`）共检出 **25 处**，逐一核对品牌字段保真性：

| # | 文件与行号 | 操作性质 | 品牌字段保真核对 |
| :-: | :--- | :--- | :--- |
| 1 | `frontend/rd_parser.ts:793` | 构造 `TypeBrand` | 读词法 `'a` 去掉前导 `'` 写入 `name`（保留） |
| 2 | `frontend/rd_parser.ts:944` | 构造 `TypeRef` | 完整写入 `ctor` / `params` / `brand` / `inner`（保留） |
| 3 | `verify/dyn_downcast.ts:52,55` | 构造 `gc`/`heap` `TypeRef` | 非 `arena`，`brand: null`（无影响） |
| 4 | `verify/decl_check/synth.ts:583,587` | 构造 `new arena(a)` `TypeRef` | 已写入 `brand: arenaBrand`，1b 须确保 `arenaBrand` 为已解析的**名义品牌 ID** 而非原始字面名 |
| 5 | `verify/decl_check/type_utils.ts:493,496` | 构造 `borrow`/`handle` `TypeRef` | 非 `arena`，`brand: null`（无影响） |
| 6 | `verify/borrow_cfg/build.ts:69,71` | `{ ...t, inner }` 浅拷贝 | 透传 `brand` ✅（注：`substSurfaceType` 须同步支持 `TypeBrand` / `TypeRef.brand` 替换） |
| 7 | `verify/predicates.ts:185,186` | `{ ...t, inner }` 浅拷贝 | 透传 `brand` ✅ |
| 8 | `verify/decl_check/bounds.ts:894,898` | `{ ...x, inner }` 浅拷贝 | 透传 `brand` ✅ |
| 9 | `verify/decl_check/ctfe.ts:507,549-550,610-611` | `{ ...t, inner }` 浅拷贝 | 透传 `brand` ✅ |
| 10 | `verify/decl_check/ctfe.ts:573-574` | `fillOpaque` 浅拷贝 | ⚠️ `act.ctor === want.ctor` 时复制 `act`，若 `act.brand` 与 `want.brand` 异，不可用 `act` 覆盖品牌不匹配（需保持 `act.brand`，交由 `compatCo` 报 `E0321`/`E0330`） |
| 11 | `verify/decl_check/type_utils.ts:125,127,160,162,262,264,509` | 别名展开 / 泛型与 `Self` 代入 `{ ...t, inner }` | 透传 `brand` ✅；**需扩充** `substTypeParamsStatic` / `substSelf`：代入宿主 `Self` 或跨函数实例化时同步做品牌映射（如宿主 `'a` 绑定到具体宿主实例存在品牌） |
| 12 | `sema/type_id.ts:120,122` | `substTypeExpr` `{ ...t, inner }` | 透传 `brand` ✅ |
| 13 | `backend/js/run.ts:282-283` | `substTy` `{ ...t, inner }` | 透传 `brand` ✅ |
| 14 | `backend/js/gen.ts:117,930-931` | 序列化 & `substSelfTy` | 已含 `brand: r.brand` 与 `{ ...t, inner }` ✅ |

---

## 3. 身份表示与全部类型相等 / 比较 / 序列化入口清单

### 3.1 名义品牌身份表示（面向 P-34 可扩展：任意具名类型可带品牌实参）

按用户 2026-11-23 Q1 裁定第 6 条，本单品牌表示**不写死为只有 `BumpArena` 能携带品牌实参**，而是按「任意具名类型 `TypeName` 的 `segArgs` 均可携带 0 或 1 个 `TypeBrand` 实参（如 `BumpArena<'a>` 与未来 P-34 的 `AstNode<'a>`），`TypeRef(arena)` 携带 `brand`」通用设计：

- 复用 `core/ast.ts:265`（`TypeRef.brand: string | null`）与 `:271`（`TypeBrand.name: string`），**不改 Core AST 公开联合体**，在 `verify/arena/arena_brand.ts` 中用结构化名义编码区分不同作用域/实例：
  - 形式：`"<display>#<kind>:<id>"`（内部不可由源码字符 `#` 构造，源码字面品牌仅含标识符字符 `[A-Za-z0-9_]`）：
    - 局部 `mint`：`a#local:<fnId>:<siteId>`（如 `a#local:3:1`）
    - 函数刚性形参：`a#param:<fnId>:<paramIdx>`（如 `a#param:3:0`）
    - 结构体声明期隐式/显式品牌：`a#struct:<structKey>`（如 `a#struct:mod.Doc`）
    - 宿主实例存在类型开箱（表达式期）：`a#host:<structKey>:<rootId>@<epoch>`（如 `a#host:mod.Doc:d1@0`）
- **通用化机制（为 `S2.3-1c` P-34 预留）**：
  - `substBrands(ty, brandMap)` 统一递归遍历 **`TypeRef.brand` 与任意 `TypeName.segArgs` 中的 `TypeBrand` 节点**，不按类型名特判 `BumpArena`；
  - `typeSame`、`CanonicalTypeKey`（`sema/type_id.ts`）、`tyNoteKey`、`impl_pat`、`blueprint_signature.ts`（α-归一化）、`containsBrand`、`showType` 全部按 `TypeBrand` 节点和 `TypeRef.brand` 通用处理；
  - 仅在声明良构门禁层（`type_wellformed.ts` / `decl_rules.ts`）校验 1b 的单点限制「`TypeBrand` 类型实参仅限 `BumpArena<'a>`，否则 `E0303`」，从而 `S2.3-1c` 落地 P-34 时只需放开文法与声明门禁，**无需重改任何身份/相等/序列化入口**。
- 对用户报错或 `showType` 输出时统一经 `displayBrand(b)` 剥离 `#...` 显示原始品牌名（如 `'a`），同函数内两异品牌若字面同名则附加来源提示（如 `'a（来自 d1）` vs `'a（来自 d2）`）。

### 3.2 全仓类型相等 / 比较 / 键化 / 序列化入口逐项审计（12 处）

| # | 文件与符号 | 现状（`HEAD 5b437f71`） | 1b 改造方案 |
| :-: | :--- | :--- | :--- |
| 1 | `verify/decl_check/compat.ts:99-108` (`compatCo` `TypeRef↔TypeRef`) | 对带品牌 `arena` 调 `skip("gated")` 直接放行 | 正式实现：① `ro → mut` 报 `E0324`；② `branded('x) → branded('y)` 比较名义 ID，不等报 `E0321`；③ `branded → unbranded`（含 `arena('a)? → arena`）合法拓宽；④ `unbranded → branded` 拒绝并报 `E0330`（除非已由 `narrow_to` 产生带品牌结果）；⑤ `arena('a) T → T` 报 `E0216` |
| 2 | `verify/decl_check/compat.ts:168-170` (`compatCo` `TypeBrand`) | 调 `skip("gated")` 直接放行 | 严格比较名义品牌 ID，不等报 `E0321`（覆盖 `BumpArena<'a>` ↔ `BumpArena<'b>`） |
| 3 | `verify/decl_check/compat.ts:354-357,372-373` (`typeSame`) | 🔴 **既有缺陷**：`TypeRef` 漏比 `params` 与 `brand`；`TypeBrand` 只比原始 `name` | `TypeRef` 必须同时比 `ctor`、`params`（含 `mut`）、`isSameBrand(w.brand, a.brand)` 与 `inner`；`TypeBrand` 比较 `isSameBrand(w.name, a.name)`；保证 `Vec<arena('a) N>` ≠ `Vec<arena('b) N>` ≠ `Vec<arena N>` |
| 4 | `verify/decl_check/context.ts:307` (`tyNoteKey`) | 🔴 仅拼 `R:${t.ctor}:${tyNoteKey(t.inner)}`，丢弃 `params` 与 `brand` | 改为 `R:${t.ctor}:${t.params.join(",")}:${t.brand ?? ""}:${tyNoteKey(t.inner)}`，并补 `TypeBrand` 分支 `B:${t.name}` |
| 5 | `verify/decl_check/ctfe.ts:650-668` (`showType`) | 🔴 丢弃 `t.brand`，且未格式化 `TypeBrand` | 输出 `arena('a) T` / `arena(mut, 'a) T`（经 `displayBrand`）与 `'a` |
| 6 | `verify/decl_check/bounds.ts:614` (`satisfiesTrait` `TypeRef`) | `arena` 仅满足 `Eq`，漏掉带品牌的 `Hash`（`p09` 报 `E0515`） | `t.ctor === "arena" && t.brand !== null` 同时满足 `Eq` 与 `Hash`（无品牌保持仅 `Eq`） |
| 7 | `verify/decl_check/impl_pat.ts:133-134,166,231` (`patOfType`/`serPat`/`matchPat`) | 🔴 仅存 `ctor`/`inner`，丢弃 `params` 与 `brand` | 在 `TypeRef` 模式中保留 `params` 与 `brand`，补 `TypeBrand` 节点 |
| 8 | `sema/builtin_index.ts:400` (`builtinHostKeyAndArgs`) | 仅处理 `t.brand === null`，带品牌返回 `null` | 放行 `t.ctor === "arena"` 无论 `brand` 是否为空，使内建方法（`len`/`at`/`clone`/`eq` 等）统一可达，并由 `arena_typing.ts` 保留接收者品牌 |
| 9 | `sema/type_id.ts:154-223` (`containsBrand`) | 🔴 `:183` 把无品牌 `BumpArena` 也判作含品牌，误拒 `typeid<BumpArena>()` | 去掉 `:183` 的 `declName === "BumpArena"` 特判（`:184-186` 已递归检测 `segArgs` 里的 `TypeBrand`，精确区分 `BumpArena<'a>` 与无品牌 `BumpArena`） |
| 10 | `sema/type_id.ts:465,512-518,688,735` (`layoutInstKey`/`evalLayout`/`canonicalTypeParts`) | 🔴 `:512` 将 `arena []T` 算作 16B 而非 24B；`layoutInstKey` 仅含 `ctor`/`inner` | 修正 `arena []T` / `arena('a) []T` 布局为 24B（`[u32, u32, ptr, ptr]`，`next/04 §1.2`）；`layoutInstKey` 纳入 `params`（`brand` 不改变物理布局，但 `canonicalTypeParts` 仅允许无品牌进入，已在 `containsBrand` 拦住） |
| 11 | `frontend/blueprint_signature.ts:115-116` (`ser`) | 直接输出原字面品牌名 `t.brand` / `t.name` | 按 Q3a 拍板对整条签名中的品牌按首次出现序 α-归一化为 `'0`/`'1`… |
| 12 | `verify/borrow_cfg/build.ts:138,169` & `ownership_checker.ts:1296,3003,3945` | 对带品牌 `arena` 返回 `unknown` 并触发 `gated` 跳过 | 为 5 种带品牌 `arena('a)` 映射正式 `CoreType` 哨兵（`trivial`、非视图、非 unknown），彻底消除 `ownership_checker` 的 branded `gated` 跳过 |

---

## 4. 1a 失败关闭（`TEMP(T13)`）退役方案

`compiler/src/verify/arena/arena_typing.ts` 当前有 **6 处** `// TEMP(T13)`（登记于 `docs/ledger/compiler.md` `T13`）。1b 退役策略为：**全部删除 `TEMP(T13)`，将直访合法性统一移交 `ArenaKillTracker`（`arena_brand.ts`）做流敏感证明**。

| # | 1a `TEMP(T13)` 位置 | 1a 临时行为 | 1b 退役后的正式行为 |
| :-: | :--- | :--- | :--- |
| 1 | `arena_typing.ts:311` (`reportArenaDirectFieldRead`) | 无品牌 `n.f` 一律报 `E0329` | `decl_check` 正常按 `T` 查字段类型（含 `E0339` / 字段可见性 `D61`）；`ArenaKillTracker` 校验域存活 ∧ 非空，证不出报 `E0329` |
| 2 | `arena_typing.ts:338` (`reportArenaDirectFieldWrite`) | 只读报 `E0324`，可写一律报 `E0329` | `decl_check` 保持只读报 `E0324`、写字段查右值类型；`ArenaKillTracker` 校验域存活 ∧ 非空，证不出报 `E0329` |
| 3 | `arena_typing.ts:411` (`checkArenaMethodCall`) | 命中 `T` 自身方法时，只读调 `mut self` 报 `E0324`，其余一律报 `E0329` | `decl_check` 正常绑定 `T` 方法并校验实参/返回类型（保留只读 `E0324`）；`ArenaKillTracker` 校验域存活 ∧ 非空，证不出报 `E0329` |
| 4 | `arena_typing.ts:432` (`reportArenaDirectDeref`) | 显式 `*p` / `*p = v` 一律报 `E0329` | `decl_check` 合成 `T`（`*p = v` 只读报 `E0324`）；`ArenaKillTracker` 校验域存活 ∧ 非空，证不出报 `E0329` |
| 5 | `arena_typing.ts:468` (`reportArenaDirectIndex`) | `s[i]` 单元素下标一律报 `E0329`（`s[i..j]` 已放行） | `decl_check` 合成元素 `T`（写下标只读报 `E0324`）；`ArenaKillTracker` 校验域存活 ∧ 非空，证不出报 `E0329` |
| 6 | `arena_typing.ts:478` (`reportArenaDirectFor`) | `for x in s` 一律报 `E0329` | `decl_check` 绑定循环变量 `x: T`（或 `u8` 对 `arena str`）；`ArenaKillTracker` 校验域存活 ∧ 非空，证不出报 `E0329` |

### 语料状态迁移清单（1a 锁死用例与 1b 接手 `gap` 语料）

- **保持反例（仍报 `E0329`）**：
  - `E0329-N1.jn`（`fn f(n: arena Node)` 形参无品牌直访：来源域未知，证不出）
  - `E0329-N2`～`N7`（1a 返工锁死的 6 类未证明直接访问反例：均来自形参/跨函数未知域，退役 `T13` 后由 `ArenaKillTracker` 仍稳报 `E0329`）
- **由反例转为正例（因直访可证）**：
  - `docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h03_direct_access_failclosed.jn` 中第 21 行 `d14`：`(new arena(a) Node { kind: 1 }).kind` 同作用域新建立即直访（存活 ∧ 非空，1b 后应接受；该文件其余 21 条 `E0329` 均来自无品牌形参/未判空，继续报 `E0329`）。已计入 §7 `impact-predict`。
- **`gap` / `known` 转 `run`（本单主动更新的 `spec_corpus`）**：
  - `E0321-N1/P1`、`E0322-N1/P1`、`E0329-P1`、`E0330-N1/P1`、`E0303-N1/P1`、`E0331-P1`
  - 已由 Q2c 拍板一并转 `run`：`E0332-N1/P1`、`E0333-N1/P1`、`E0334-N1/P1`
  - 按 Q1 裁定：`E0109-N18.jn` 期望由 `E0109` 改为 `E0303`（注释说明显式写法正例随 `S2.3-1c` P-34 补）；`E0109-N17/N19` 改测剩余未放开域或同步迁移；**不改 `next/04 §6.5/§6.6` 正文**；Document 正例使用不含品牌字段的节点结构体（如 `struct Leaf { kind: i64 }`）
  - `W0204-P1`（1a 遗留 `gap` 或品牌对照正例复核）
  - `docs/design/specs/tests/35_k0_axiom_examples.md` 中的 `A11-N1`（`E0322`）与 `A15-N1`（`E0321`）复核升格。

---

## 5. 失败关闭（FC）防线清单（按 AST 消费点系统清点）

按 `implementation_sop.md` 与任务要求，以下按 **AST 节点/分析消费点** 穷举所有消费品牌类型或 Arena 指针值的位置，不按表面写法枚举：

| 编号 | AST 消费点类别 | 覆盖的具体 AST 节点 / 位置 | 失败关闭规则（证不出即拒） | 目标码 |
| :-: | :--- | :--- | :--- | :--- |
| **FC-1** | **类型标注与声明消费点** | `TypeRef(arena, brand)`、`TypeBrand` 出现在：`TypeArg`（非 `BumpArena`）、`StructDecl` 字段、`EnumDecl` 载荷、`TypeAliasDecl`、`FnDecl` 形参/返回、`TypeFn`、`Param`、`ValStmt`/`VarStmt` 标注、`ImplDecl` 目标/成员 | 非 `BumpArena` 类型实参位出现 `TypeBrand` → 拒；无可见 `BumpArena<'a>` 作用域（局部/形参/宿主结构体，按 Q1）出现 `arena('a)` → 拒；`mut a: BumpArena<'a>` → 拒（Q2a）；品牌宿主嵌套另一个品牌宿主 → 拒（Q2c） | `E0303` / `E0106`(Q2a) / `E0332`(Q2c) |
| **FC-2** | **构造与初始化消费点** | `NewExpr(new arena(a) ...)`、`StructLit`（宿主构造与普通结构构造）、`ArrayLit`、`TupleExpr`、枚举变体构造 | 宿主构造时，宿主内 `arena('a)` 字段必须与同一宿主 `BumpArena<'a>` 字段同源品牌（未收窄无品牌指针拒，异品牌拒）；非宿主结构/元组打包局部品牌指针并返回时拒 | `E0321` / `E0330` / `E0322` |
| **FC-3** | **赋值与覆写消费点** | `AssignStmt`（`x = rhs`、`obj.f = rhs`、`*p = rhs`、`s[i] = rhs`）、`CompoundAssignStmt`（`+=` 等） | 目标为 `arena('a)` 槽位：右值为异品牌 → 拒；右值为无品牌 → 拒；右值为只读进 `mut` → 拒；覆写品牌宿主 `d.arena` 字段 → 拒；对局部 `BumpArena` 变量或宿主整绑定重新赋值 → 立即递增 `arenaEpoch`（kill 所有旧实例） | `E0321` / `E0330` / `E0324` / `E0333`(Q2c) |
| **FC-4** | **直接访问表达式消费点** | `FieldExpr`（`p.f`）、`OptChainExpr`（`p?.f`）、`MethodCallExpr`（`p.m(...)`，命中 `T` 自身方法）、`UnaryExpr(*p)`、`IndexExpr(s[i])`、`ForStmt(for x in s)` | 任何非内建透传方法（`get`/`get_opt`/`get_mut`/`len`/`is_null`/`at`/`clone`/`eq`/`narrow_to` 之外）对 `arena` 指针内层 `T` 的直接访问，必须通过 `ArenaKillTracker` 证明「源域存活 ∧ 非空」；任一条件未证出（含未知形参源、分支未窄化、已 kill、已 drop、循环跨代际）一律失败关闭拒绝 | `E0329`（只读写先报 `E0324`） |
| **FC-5** | **调用、方法与管道消费点** | `CallExpr`、`MethodCallExpr`、`PipeExpr`（`x \|> f(...)`）、`TryExpr`（`x.narrow_to(a)?`） | ① 调用点所有共享同一形参品牌 `'a` 的实参须统一到同一名义品牌，冲突拒；② 无品牌实参传给带品牌形参拒；③ `mut a: BumpArena`（无品牌形参）调用后立即 kill 实参 `a` 的当前实例代际；③b **品牌宿主（及含品牌宿主的复合值）作为 `mut` 实参/接收者传参（含 `mut self` 与泛型 `mut T`）按 Q4a 拍板作为调用方 kill 点（推荐 1A）**；④ `own a` / `own d` 传参后立即置 `DEAD`；⑤ `x.narrow_to(arg)?` 要求 `arg` 为有效品牌宿主或 `BumpArena<'a>`，无品牌 `BumpArena` 拒且不提权 `ro→mut` | `E0321` / `E0330` / `E0324` / `E0329` |
| **FC-6** | **模式匹配与解构消费点** | `MatchExpr`/`MatchArm`、`IsExpr`（`x is P`）、`GuardStmt`、`ValStmt` 解构（元组/结构体解构） | ① 禁止对品牌宿主做部分解构或移出 `BumpArena` 字段（`val Doc { arena, root } = d` 等）→ 拒；② 禁止用结构体/变体模式隐式解引用 `arena('a) Node`（延用 1a F1 `E0216`）；③ `match`/`if`/`guard` 仅在明确判空/解包分支内注入 `nonNull = true`，守卫失败/默认臂绝不继承非空 | `E0334`(Q2c) / `E0216` / `E0329` |
| **FC-7** | **控制流合流、循环与逃逸消费点** | `IfExpr`/`IfStmt`、`MatchExpr`、`CoalesceExpr(??)`、`WhileStmt`、`ForStmt`、`ReturnStmt`、`DropStmt`、块尾隐式返回 | ① 分支 φ-join：异品牌合流进品牌期望拒，合流进无品牌期望清零直访证明；② 循环回边：循环体内重绑/新建 `BumpArena` 使外部旧实例不可接收当轮指针（`E0321`），并杀掉循环体前建立的直访证明；③ `drop a` / `drop d` 立即置 `DEAD`；④ 任何局部品牌指针（或已死域指针）经 `return` 或块出口逃离其 `BumpArena` 声明作用域一律报 `E0322`（无视 `@safe`） | `E0321` / `E0322` / `E0329` |
| **FC-8** | **闭包与高阶函数消费点** | `ClosureExpr`（`fn[...](...)`）、捕获列表、闭包体及返回位、高阶函数实参/调用 | ① 逃逸闭包（返回、存堆、存结构体）捕获局部品牌指针（或局部宿主指针）报 `E0322`；② 非逃逸闭包捕获外层品牌指针后，若外层先 kill 再调用该闭包，在调用点报 `E0329`；③ 闭包签名自由 `'a` 无外层 `BumpArena<'a>` 报 `E0303` | `E0322` / `E0329` / `E0303` |
| **FC-9** | **比较、容器与隐式转换消费点** | `BinaryExpr(== / !=)`、泛型类型实参实例化（`Vec<T>`、`HashMap<K,V>`、`Option<T>`）、`ToDyn` 擦除、`ValStmt`/`ReturnStmt` 期望位 | ① `arena('a) T == arena('b) T` 异品牌比较拒；② 泛型容器对品牌严格不变（`typeSame` 比名义品牌与 `mut`）；③ `arena('a) T → T` 隐式解引用一律拒；④ 无品牌 `arena T` 不满足 `Hash`（仅品牌 `arena('a) T` 满足） | `E0321` / `E0345` / `E0216` / `E0515` |
| **FC-10** | **类型查询、配对蓝图与下游 `BorrowCfg` 消费点** | `TypeIdExpr`、`SizeOfExpr`、`AlignOfExpr`、`.jni`/`.jn` 签名核对、`BorrowCfg` 类型映射、`ownership_checker` 借用/冻结 | ① `typeid` 含任意 `TypeBrand` 或 `TypeRef.brand !== null` 报 `E0340`（无品牌 `BumpArena` 合法）；② `.jni`/`.jn` 品牌结构等价性不符报 `E0114`；③ `BorrowCfg` 对带品牌 `arena` 绝不退回 `unknown` 或走 `gated` 跳过（`skip_gate` `gated` 计数中品牌项清零） | `E0340` / `E0114` / 零 `gated` skip |

---

## 6. 台账扫描、基线实测与先红用例

### 6.1 台账扫描（`docs/ledger/compiler.md` & `docs/ledger/spec_gap_ledger.md`）

| 台账条目 | 当前状态 | 与本单（`S2.3-1b`）关系 |
| :--- | :--- | :--- |
| `compiler.md` **`T13`** | 在用（已验收，1a 临时措施） | **本单直接退役并关闭**：删除 `arena_typing.ts` 6 处 `TEMP(T13)`，改由 `arena_brand.ts` `ArenaKillTracker` 给出真实证明 |
| `compiler.md` **`D126`** | 部分关闭（1a 已落无品牌行） | 本单完成后追加说明：品牌 `arena('a)` 行落地 |
| `compiler.md` **`D127`** | 开放（层 2 非 `ArenaStorable` 部分） | 不在本单范围（1a 已将 `ArenaStorable` 移出两阶段名单） |
| `compiler.md` **`D242`** | 开放（健全性红线，归属待定） | 不在本单范围；本单在 FC-6 保持 `arena('a)` 壳按 `E0216` 拦截（对齐 1a F1，不回归） |
| `compiler.md` **`D243`** | 开放（本单第 0 步按 Q3-b 新登记） | **本单随 1b 修复并关闭**：`sema/type_id.ts:183` 误拒无品牌 `typeid<BumpArena>()` 及 `:512` `sizeof<arena []T>()` 误算 16B |
| `compiler.md` **`D244`** | 开放（健全性缺口，本单追加核对新登记） | **触发 Q4a `SPEC_RULING`**：品牌宿主 `mut` 传参整值重绑（含泛型 `fn replace<T>(mut dst: T, own src: T)`）使调用方既有 `d.root` 失活构成 UAF 通道，待用户裁定后随 1b 落地 |
| `compiler.md` **`D245`** | 开放（规范空白 + 基线缺陷，本单追加核对新登记） | **触发 Q4b `SPEC_RULING`**：① `@tls static` 宿主读出品牌字段是否像 `gc` 路径展宽；② 基线 `decl_rules.ts:702` 对 `@tls static` 误报 `E0713` 与 `static shared(mutex) Doc` 漏报 `!Send` `E0704` |
| `spec_gap_ledger.md` `G-01`～`G-33`（`develop` 已登 `G-34`） | 31 已回填 + 2 待落地 + `G-34`（P-34） | 本分支尚未合入 `G-34`，避免合并冲突不在本单改 `spec_gap_ledger.md`；Q4a/Q4b 拍板后由规范/验收线补登 |

### 6.2 基线实测数据（`HEAD 5b437f71`，2026-11-23 实跑）

1. **`skip_gate --census` 基线**：
   - 总单元：**1990**（接受 **570**）
   - `reported`: 104（2 acc）｜ **`gated`: 37（1 acc：`E0221`）** ｜ `external`: 128（77 acc）｜ `capability`: 77（0 acc）
   - 目标值（待实测）：1b 落地后所有因品牌触发的 `gated` 跳过归零，零错误程序 `capability` 保持 `0`。
2. **15 条正交定向探针（`--allow-vnext` 实测，测完已清理临时目录）**：

| 探针 | 覆盖维度 | 当前 `--allow-vnext` 实测 | 1b 期望 |
| :--- | :--- | :--- | :--- |
| `p01_mint_rebind` | R1-C1 局部 mint 重绑后直访旧指针 | `0`（🔴 漏报） | `E0329` |
| `p02_branch_join` | R1-C2 双局部域分支合流拓宽后直访 | `0`（🔴 漏报） | `E0329` |
| `p03_loop_rebind` | R1-C3 循环内重绑写回外层同牌变量 | `0`（🔴 漏报） | `E0321` |
| `p04_mut_branded_param` | R3-C4 `fn f(mut a: BumpArena<'a>)` | `0`（🔴 漏报） | `E0106`（待 Q2a） |
| `p05_mut_unbranded_kill` | R1-C4 无品牌 `mut BumpArena` 调用 kill 旧指针 | `E0329@7`（仅靠 `T13`） | 退役 `T13` 后仍 `E0329` |
| `p06_existential_swap` | R2-C1 `d1.root = d2.root` 异宿主存在品牌交换 | `0`（🔴 漏报） | `E0321` |
| `p07_vec_brand_mismatch` | R1-C6 `Vec<arena('a) N>` 推入 `arena('b) N` | `E0211@4,5`（`CoreType=unknown` + `typeSame` 漏品牌） | `E0321` |
| `p08_closure_widen_escape` | R7-C7 拓宽指针进逃逸闭包 | `W0204@4, W0204@4`（重复报 2 次） | 单条 `W0204` |
| `p09_branded_hash` | R1-C10 品牌指针满足 `Hash` | `E0515@3, E0515@3`（🔴 误拒） | `0`（接受） |
| `p10_typeid_brand_vs_unbranded` | R1-C10 `typeid<BumpArena<'a>>` vs `typeid<BumpArena>` | L4,5,6,7 全报 `E0340`（🔴 L7 误拒无品牌 `BumpArena`） | L4,5,6 `E0340`，L7 合法（待 Q3b） |
| `p11_sizeof_arena_slice` | R1-C10 `sizeof<arena []i64>()` | 编译 `0`（内部 `evalLayout` 误算 16B） | 24B（待 Q3b） |
| `p12_branded_implicit_deref` | R5-C4 `val x: Node = p`（`p: arena('a) Node`） | `0`（🔴 漏报 `E0216`） | `E0216` |
| `p13_direct_access_proven` | R1-C1/R3-C1 可证非空存活直访 | `E0329@4, E0329@8`（`T13` 误拒） | `0`（接受） |
| `p14_e0322_drop_then_ret` | R4-C4 局部域 `drop a` 后返回 `arena('a)` | `0`（🔴 漏报 `E0322`） | `E0322` |
| `p15_free_brand_struct` | R2-C5 无 `BumpArena<'a>` 字段的 `struct AstNode` | `0`（🔴 矛盾格） | `E0303`（待 Q1 拍板） |

### 6.4 第 0 步追加核对两项实测与健全性分析（交接单 L128–133，2026-11-23 `HEAD 1fff0605` 实跑）

#### 核对项 1：宿主以 `mut` 传给被调方后，被调方能否整体重绑形参，使调用方此前取出的 `d.root` 失去存活依据？

- **基线实测（`HEAD 1fff0605`，`mvp` 与 `--allow-vnext` 一致）**：
  1. `t1_generic_replace_host`（泛型 `fn replace<T>(mut dst: T, own src: T) { dst = own src }`，调用方 `replace(mut d1, own d2)`，`d1, d2: Doc`）：**`mvp: 0`、`--allow-vnext: 0`（完全接受）**。
  2. `t6_mut_host_rebind_valid_syntax`（具名 `fn replace_doc(mut d: Doc) { d = Doc { arena: own a2, root: n2 } }`）：无任何重绑拦截（无品牌形态仅报 `W0204`；品牌宿主放开后构造零告警，整值重绑直接合法）。
  3. `h1_mut_host_rebind_and_dangling`（品牌宿主 `val saved = d.root; replace_doc(mut d); return saved.kind`）：当前仅因 1b 尚未实现品牌宿主构造与类型推导报 `E0345`/`E0311`，**没有任何规则在调用点将 `mut d` 记作 kill 点或阻止 `d = ...` 整值替换**。
- **健全性结论**：**🔴 确认为健全性缺口（直接 UAF 通道，已登记 `docs/ledger/compiler.md` `D244`）**。
  - `next/04 §4.5`（L430）与 `core/05 §6`（L140）只将「无品牌 `BumpArena` 的 `mut` 传参」列为调用方 kill 点（`M-F2-02`），只禁 `mut a: BumpArena<'a>` 与字段覆写 `d.arena = ...`（`E0333`），未覆盖「品牌宿主 `mut d: Doc` 传参」。
  - 关键证明：即便语法层禁止具名 `mut d: Doc` 上的 `d = ...`，泛型 `fn replace<T>(mut dst: T, own src: T) { dst = own src }` 或 `swap<T>` 在类型系统层面无须任何约束即可合法接收 `mut d: Doc` 并析构旧 `d.arena`（`t1` 实测 `0`）。因此若调用方不将 `mut d` 传参（含 `mut self` 方法与泛型 `mut T` 调用）视为 `d` 存在品牌的 kill 点，调用方此前取出的 `d.root` 将在旧 `BumpArena` 销毁后继续免检直访导致 UAF。
- **呈报裁定（Q4a）**：按交接单 L133 不自行选择处置方式，以 `NEED_HUMAN` 呈报两选项——推荐 **1A**（将品牌宿主 `mut` 传参/接收者纳入调用方 kill 点集合，与 `M-F2-02` 同构）vs **1B**（禁止品牌宿主整值重绑并限制泛型 `mut T`）。

#### 核对项 2：经 `static` / `@tls static` 宿主取出的品牌指针，是否应像 `next/04 §4.5` 的 `gc` 路径一样展宽？

- **基线实测（`HEAD 1fff0605`，`mvp` 与 `--allow-vnext` 一致）**：
  1. `h2a_global_static_host`（`static G_DOC: Doc = ...`）：**`E0704`**（全局 `static` 仅允许 `shared(mode) T`、`FiberLocal<T>`、`ThreadLocal<T>`，符合 `next/00` L247 与 `next/04 §6.1` L554）。
  2. `t2_shared_mutex_host`（`static G_DOC: shared(mutex) Doc = new shared(mutex) Doc { ... }`）：**`mvp: 0`、`--allow-vnext: 0`（基线漏报！）**——`decl_rules.ts:692` 仅核对 `stTy.ctor === "shared"` 未核对 `Send(Doc)`，而 `BumpArena` 为 `!Send`，违背 `next/02 §5.2` L379（应报 `E0704`）。
  3. `h2b_tls_static_host`、`h2d_tls_static_unbranded_arena`、`h2h_tls_static_unbranded_host`（`@tls static T_DOC: Doc` / `BumpArena`）：**均报 `E0713`（基线实现与规范矛盾！）**——`decl_rules.ts:702-710`（`if (hasTls || isThreadLocal)`）误将 `@tls static` 与 `ThreadLocal<T>` 一并套用 `E0713`，违背 `next/04 §6.1` L555、`core/00` L118、`next/00` L247 与 `next/02 §7.2` L518–519（规范明文允许 `@tls static` 承载 `BumpArena` 与 `arena T`，`E0713` 仅限 `ThreadLocal<T>`）。另实测 `t5_tls_static_struct_mut` 与 `tls_read_doc_method_mut_self` 均按 `core/02 §2` L206（`M-CD-05`）报 `E0106`（`@tls static` 绑定只读），而 `tls_read_doc_readonly_method` 误报 `E0348`（`@tls static` 未接入只读方法宿主解析）。
  4. `h2j_fiberlocal_host` & `fl_escape_unbranded`（`static F_DOC: FiberLocal<Doc>` 经 `read`/`write` 闭包访问）：**`h2j` 返回 `0`**，`fl_escape_unbranded` 仅对无品牌返回/外存报 `W0204`。注意 `FiberLocal<Doc>.read(fn(d: Doc) -> R)` 中 `d` 是闭包局部形参，其存在品牌 `'a@d` 归属该闭包作用域，逃出闭包自然被 1b 的 `E0322` / 拓宽规则拦截（`R` 不能带局部 `'a`）。
- **健全性结论**：**🔴 确认为规范空白与潜在健全性缺口（已登记 `docs/ledger/compiler.md` `D245`）**。
  - 虽然 `core/02 §2` L206 保证 `@tls static T_DOC: Doc` 绑定本身只读不可重赋值，但 `@tls static` 是**非局部的模块级静态项**，按 `core/05 §9` L210 与 `next/03 §12` 在域结束第 2.3 步按初始化逆序封闭并析构，不锚定于任何词法栈帧：若允许从 `@tls static` 宿主直接读出带品牌指针（不展宽），该指针不触发局部逃逸 `E0322`，一旦在域结束第 2.3 步其他 `@tls` 的 `drop` 钩子或跨函数路径中继续直访已封闭析构的 `T_DOC`，即构成悬垂访问；此外 `next/04 §4.5` 只写了 `gc` 路径展宽，未写 `static` / `@tls static` 路径。
- **呈报裁定（Q4b）**：按交接单 L133 不自行选择处置方式，以 `NEED_HUMAN` 呈报两选项——推荐 **2A**（经 `static`/`@tls static` 宿主读出的品牌字段一律像 `next/04 §4.5` `gc` 路径一样展宽为无品牌 `arena T`，调用其只读方法时方法体内 `self` 仍享有品牌免检；同时确认 `decl_rules.ts:702` 的 `@tls static` 误报 `E0713` 与 `t2` `shared(mutex)` 漏报 `E0704` 留在 `D245` 另单修复、不扩大 1b 范围）vs **2B**（视 `@tls static` 为永生只读宿主保留品牌免检，并仅在域拆除钩子路径另加限制）。

### 6.5 先红用例与探针维度规划（拍板后进入 `IMPLEMENTING` 第一步执行）

按交接单要求，先写以下 5 维先红探针 + 对应 `spec_corpus` 跑红后再动实现代码：
1. **维 1（品牌身份与宿主隔离）**：局部双 mint 混用（`E0321`）、双形参品牌 `'a`/`'b` 混用（`E0321`）、双宿主实例 `d1`/`d2` 存在品牌交换（`E0321`）、`Vec<arena('a) T>` 不变性（`E0321`）、宿主嵌套（`E0332`）、宿主 `arena` 字段覆写（`E0333`）、宿主部分解构（`E0334`）。
2. **维 2（kill 点溯源与非空证明）**：重绑 kill、无品牌 `mut` 实参 kill、`drop`/`own` kill、分支 φ-join kill、循环回边 kill、未判空 `arena('a)?` 直访（均 `E0329`）；对照 `new arena(a)` / `alloc_*` / `guard p != null` / `if p != null` / 形参品牌直访全部 6 类操作（读字段/写字段/调 `T` 方法/`*p`/`s[i]`/`for`）接受。
3. **维 3（逃逸边界与收窄/拓宽）**：局部品牌返回与逃逸闭包捕获（`E0322`，加 `@safe` 仍拒）；无品牌写入品牌位缺 `narrow_to`（`E0330`）；`narrow_to(d)?` 与 `narrow_to(a)?` 正例（含 `mut` 保权与只读不提权 `E0324`）；`arena('a)`/`arena('a)?` 拓宽到 `arena` 合法；隐式解引用 `E0216`。
4. **维 4（单分支/独立语法语料）**：确保每个独立规则点有单焦点正反例（`E0303`、`E0321`、`E0322`、`E0329`、`E0330`、`E0332`、`E0333`、`E0334`、`E0106`）。
5. **维 5（跨特性正交）**：泛型函数品牌统一、品牌 `Hash` 进 `HashMap`、配对 `.jni`/`.jn` 品牌 α-等价与结构不符 `E0114`、`typeid<BumpArena>()` 接受 vs `typeid<BumpArena<'a>>()` `E0340`、`sizeof<arena []T>() == 24`。

---

## 7. 影响面预测

> **口径说明**：
> 1. 本预测基于 2026-11-23 对全仓 111 个匹配 `arena`/品牌模式文件的逐一 `mvp` + `--allow-vnext` 基线实测；
> 2. 本单在 `IMPLEMENTING` 阶段将主动修改的 `spec_corpus` 文件（`E0109-N17/N18/N19`、`E0303-N1/P1`、`E0321-N1/P1`、`E0322-N1/P1`、`E0329-P1`、`E0330-N1/P1`、`E0331-P1`、`E0332-N1/P1`、`E0333-N1/P1`、`E0334-N1/P1`、`W0204-P1`）属于 `contentDiffers`，不列在下方未改动文件的 `impact-predict` 数组中；
> 3. 下方预测以 **Q1 已拍板口径（选 A，默认与 `--allow-vnext` 无宿主自由品牌均报 `E0303`）** 及 **Q4a/Q4b 按推荐（1A + 2A）** 为前提。

```json impact-predict
{
  "expected_new_reject": [],
  "expected_new_accept": [],
  "expected_other_change": [
    "compiler/tests/naming/corpus_old.jn",
    "compiler/tests/surface/corpus_old.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_nullable_slice_probes/m2/m2a_arena_brand.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-11_nullable_slice_probes/m2/m2e_arena_brand_nullable.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-19_checker_minors_acceptance_probes/h202.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h03_direct_access_failclosed.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h08_brand_gate_still_closed.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h14_narrow_to_gate.jn",
    "docs/design/archive/v0.2-acceptance-probes/2026-11-23_s2_3_1a_arena_gate_typing_probes/h17_brand_closure_param.jn"
  ]
}
```

逐文件变化原因核对：
- `compiler/tests/naming/corpus_old.jn`、`compiler/tests/surface/corpus_old.jn`：旧综合语料含 `arena('a)` 写法，门禁放开后不再报 `E0109`（其余旧语法报错仍在，总体仍拒）。
- `m2a_arena_brand.jn`、`h202.jn`：`arena('a)` 门禁 `E0109` 消失，改按自由品牌报 `E0303`（原 `E0304` 保持）。
- `m2e_arena_brand_nullable.jn`、`h17_brand_closure_param.jn`：函数/闭包参数含自由 `'a` 而无 `BumpArena<'a>`，按 Q1-A 由 `E0109` 变为 `E0303`（仍拒）。
- `h03_direct_access_failclosed.jn`：第 21 行 `d14` `(new arena(a) Node { kind: 1 }).kind` 退役 `T13` 后可证直访不再报 `E0329`，文件其余 21 处未证明直访继续报 `E0329`（仍拒，仅诊断集减少 1 条）。
- `h08_brand_gate_still_closed.jn`：原品牌门禁 `E0109` 行转为 `E0303`/`E0321`（原 L8 `E0105` 保持）。
- `h14_narrow_to_gate.jn`：原 `E0109@6`（品牌门禁）因 `a: BumpArena` 无品牌传给 `narrow_to(a)` 转为 `E0321`（仍拒）。

---

## 8. 规模评估

- 按 2026-11-23 已拍板 Q1–Q3（选 A，节点品牌参数化走 P-34 / `S2.3-1c`）及 Q4a/Q4b 推荐方案（1A 调用方 `mut` 宿主 kill 点 + 2A 静态宿主字段读取展宽）测算：
  - 核心新增集中在单一模块 `compiler/src/verify/arena/arena_brand.ts`（预估 ~550–750 行，目标值待实测），其余为 12 个既有入口的通用品牌接入（不写死 `BumpArena`，为 1c 留位）、`D243` 两处 `type_id.ts` 修复与 `T13` 清理，总代码变动量可控在单切片预算内，**无需再拆单**，Q4 拍板后即可直接进入 `IMPLEMENTING`。
- 若 Q4a 拍板选 1B（限制泛型 `mut T` 整值重绑），会引入新的全语言特征约束，届时需另起提案并拆单。

---

## 流程摩擦

1. **交接单标题/必读/规则表码列遗漏 `E0332`/`E0333`/`E0334`（已由 Q2c 拍板闭环）**：`docs/handoff/T-20261123-s2-3-1b-arena-brand-rules.md` 标题、必读与规则表“码”列仅列 `E0321`/`E0322`/`E0329`/`E0330`，但同表第 1 行正文写了“写一次”“禁部分解构”，且 `S2.3-1a` 已将 `E0332`/`E0333`/`E0334` 共 6 条 `gap` 语料划归 1b；经首轮汇报后已由用户 Q2c 正式拍板并入 1b。
2. **台账维护权限口径冲突与跨分支编号风险**：`docs/ledger/compiler.md` 第 3 行规定“只有验收线增删条目、改状态”，且 `docs/ledger/spec_gap_ledger.md` 的 `G-34` 已在 `develop` 占用而本分支未合入；但交接单 L126（Q3-b）与 L133（追加核对两项）明确要求实施方在第 0 步先在台账登记 `type_id.ts` 偏差与新确认的健全性缺口。为遵循交接单要求且避免 `spec_gap_ledger.md` 产生 `G-34` 合并冲突，本轮在 `docs/ledger/compiler.md` 追加登记 `D243`～`D245`（合入时由验收线核对编号），未改 `spec_gap_ledger.md`。
3. **本单分支与 `develop` 间跨分支文档引用**：交接单 L107、L115、L128 引用了仅存在于 `develop` 分支上的 `P-34` 提案及 `2026-11-23_p34_brand_param_probes/`（本工作分支不含上述文件，且通用规则禁止切分支或碰主工作区）；已仅依据本工作树现行规范、编译器源码与实测探针完成两项追加核对并登记台账。
