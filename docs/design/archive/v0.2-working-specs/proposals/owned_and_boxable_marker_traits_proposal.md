# `P-33`：内建存储约束标记特征 `Owned` 与 `Boxable`（视图与引用构造器内层定义处检查方案）

> **状态（2026-11-23 实施完成）**：§9 `ArenaStorable` 标记特征随实施单 [`T-20261123-s2-3-1a-arena-gate-typing`](../../../../handoff/T-20261123-s2-3-1a-arena-gate-typing.md) 落地，自检通过，待独立验收。 → **已验收（报告 2026-11-23_s2_3_1a_arena_gate_typing_acceptance.md）**
> **状态**：**已拍板并落地**：2026-11-22 用户“全部按推荐”拍板（见[附录 F](#附录-f拍板结论)；`Owned` 定名 `NonView`）；实施单 [`T-20261122-p33-nonview-boxable`](../../../../handoff/T-20261122-p33-nonview-boxable.md) 同日独立验收通过（[报告](../../../../tests/2026-11-22_p33_nonview_boxable_acceptance.md)），合入 `develop`（`7edb4a47`），`D125`、`D128`、`D231`、`G-32` 已关闭，`D127`、`D232` 继续开放。历史：`v1` 独立评审见附录 A → `v2` 对账见附录 B → 定点复核与补充见附录 C → `v3` 对账见附录 D → 逐项核对通过见附录 E → 拍板见附录 F。 **增补 §9（`ArenaStorable` 标记特征）：已拍板（2026-11-23，`v2` 定点复核通过、用户对 A1～A5 全部按推荐拍板，见[附录 I](#附录-i9-v2-定点复核通过与拍板结论2026-11-23)；历史：`v1` 评审见附录 G → `v2` 对账见附录 H），待随 `S2.3-1` 同批落地。**
> **提案编号**：`P-33`（A 级语言变更，按 [`spec_change_sop.md`](../../../../rules/spec_change_sop.md) §3 走完整流程）
> **作者**：`agy-code`（2026-11-22 `/grill-me` 批前对齐后起草，同日按附录 A 修订至 `v2`、按附录 C / C.6 修订至 `v3`）
> **实测基线**：`develop` = `16ab9c22` / `a6591e58`；14 个起草探针存档于 [`docs/tests/2026-11-22_p33_owned_boxable_probes/`](../../../../tests/2026-11-22_p33_owned_boxable_probes/results.txt)，25 个评审与复核补充探针（`r01`–`r12`、`v01`–`v04`、`w01`–`w10`）存档于 [`docs/tests/2026-11-22_p33_review_probes/`](../../../../tests/2026-11-22_p33_review_probes/results.txt)
> **取代/关闭/同批修复台账与裁定变更**：
> - **关闭** [`docs/ledger/compiler.md`](../../../../ledger/compiler.md) 中的 **`D125`**（废除引用构造器内层隐藏派生事实）与 **`D128`**（**明确取代 2026-11-16 用户对 `D128` 的裁定 A**——原裁定为“未约束 `T` 的 `heap T` 定义处放行、实例化点报 `E0305`”，本提案改为定义处要求 `T: Boxable` 并统一报 `E0515`）；
> - **同批修复并关闭 `D231`**（复核补充探针 `w03`–`w05`、`w08`–`w10` 检出的 `Send` / `Sync` / `SharedValue` / `UniqueMove` 约束恒不满足缺陷，与 `Owned`/`Boxable` 落在同一 `satisfiesTrait` 触点，随本实施单同批根治）；
> - **收窄并继续开放 `D127`、新登记并继续开放 `D232`**（均**不随 `P-33` 关闭**：`D127` 收窄为其余两阶段良构谓词与函数体内 `T?`/`TreeOnly` 的实例化后复查，覆盖 `r06`、`r12`；`D232` 记录复核实测的 `T?` 实例化为 `handle?`（`v01`）与 `dyn?`（`v02`）在实例化点漏报）；
> - **封堵实测 L0 视图逃逸 UAF 漏洞**：`Box<str>` / `Bag<str>` / `H<str>`（`p07`、`p08`、`p13`、`p14_box_str_uaf`）与函数体内 `heap T` 嵌套漏报（`p02`）；
> - **新登记 B 级规范矛盾 [`G-32`](../../../../ledger/spec_gap_ledger.md)**：`core/02 §1` 第 32 行与 `core/03 §3.3` 第 131 行对“视图是否属于 `TrivialCopy`”的冲突（待用户裁定）。
> **关联规范**：[`next/00 §1.7.1 / 附录 A TraitDecl`](../specs/next/00_syntax_and_control_flow.md)、[`next/01 §1.1 / §1.1.1 / §1.2 / §3.1 / §4.1`](../specs/next/01_traits_and_generics.md)、[`P-31 附录 C.3 #18`](./builtin_traits_operators_and_preparsed_ast_proposal.md)、[`core/01 §8`](../specs/core/01_types.md)、[`core/02 §1`](../specs/core/02_ownership_and_borrowing.md)、[`core/03 §1.3`](../specs/core/03_views_and_origin.md)、[`core/04 §5.1`](../specs/core/04_errors_and_effects.md)、[`library/builtin/{marker,vec,slots,domains}.jni`](../../../../../library/builtin/marker.jni)、[`next/08`](../specs/next/08_diagnostics_registry.md)、[`next/10`](../specs/next/10_builtins_registry.md)

---

## 1. 动机与现状实测（基准 `16ab9c22` / `a6591e58`）

### 1.1 现状暴露的三重结构问题

在 Wave 0 批前对齐 `D125` + `D127` + `D128` 时，对 `develop`（`16ab9c22`）实跑 14 个探针（见 [`results.txt`](../../../../tests/2026-11-22_p33_owned_boxable_probes/results.txt)），独立评审与复核又补跑 25 个探针（见 [`review_probes/results.txt`](../../../../tests/2026-11-22_p33_review_probes/results.txt)），暴露出三个紧耦合的结构缺陷：

1. **真实 L0 内存安全漏洞（`check` 零诊断放行、`jrt` 触发 `[UAF]`）**：
   - `struct Box<T> { v: heap T }`、`struct Bag<T> { items: Vec<T> }`、`struct H<T> { h: handle(own) T }` 在定义处均零诊断通过；
   - 以视图类型 `str` 实例化得到 `Box<str>`（`p07`）、`Bag<str>`（`p08`）、`H<str>`（`p13`）时，**`jenny check` 全部零诊断通过**；
   - **`p14_box_str_uaf.jn`** 通过 `Box<str>` 将局部 `String` 的 `s.as_str()` 装入 `heap str` 返回出作用域，`jenny check` 退出码 `0`（零诊断），而 `jenny run` 在 `jrt` 中实测触发真实内存违例：
     ```text
     ✗ uaf：violation  [UAF] 字符串缓冲（分配于 p14_box_str_uaf.jn:3:19）已释放 @p14_box_str_uaf.jn:9:10
     ```
   - 同样，函数体内 `fn f<T>(own x: T) -> i64 { val h: heap T = new heap own x; return 0 }` 以 `heap U` 实例化调用（`p02_boxed_body_leak.jn`）时，`jenny check` 退出码 `0`（零诊断），直接漏报 `heap heap U`。
2. **合法泛型代码与规范原例在定义处/调用点被误拒**：
   - 规范原例 `fn boxed<T>(own x: T) -> heap T { return new heap own x }`（`p01_boxed_def.jn`）与最普通的容器函数 `fn mk<T>() -> Vec<T> { return Vec.new() }`（`p03_vec_generic_def.jn`）均在定义处被 `ownership_checker.ts:2557, 2567` 报 `E0203` 拒绝；
   - 即使写上已排除视图的约束 `fn mk<T: Send>() -> Vec<T>`（`p04_vec_with_send.jn`），定义处仍因 `ownership_checker.checkViewContainer` 未查 `paramAnswer("isView")` 报 `E0203`；且复核补充探针（`w03`–`w05`、`w08`–`w10`）进一步证实，由于 `decl_check/bounds.ts` 的 `satisfiesTrait` 仅对 `TrivialCopy` 设了内建分支，**`Send` / `Sync` / `SharedValue` / `UniqueMove` 约束当前无法被任何类型满足**（已登记台账 **`D231`**，列为本单同批修复项）。
3. **原“隐式派生约束（`D125`）”路线破坏视图存储与引用构造器内层契约的 `.jni` 蓝图独立性**：
   - 现行 `next/00 §1.7.1 第 5 条` 与 `core/04 §5.1` 试图不在泛型签名里表达“非视图 / 可直接装入引用构造器”，改为由编译器从函数体隐式派生约束事实写进 `.jnsum` 并在调用图上求不动点；
   - 实查 `compiler/src/` 发现全仓尚无 `.jnsum` 磁盘序列化实现（仅 `module/package.ts:14` 注释提及）；更根本的是，在 Jenny 核心的**“先写 `.jni` 蓝图、再并行实现 `.jn`”**工作流中，调用方若只看 `.jni` 签名（如 `pub fn save<T>(own x: T) -> i64`），既看不出实现体是否用了 `new heap own x` 或 `Vec<T>`，也无法在纯 `.jni` 阶段拦截 `str` / `heap U` / `U?` 实参；后期修改 `.jn` 私有实现（从栈改为 `new heap`）甚至会悄无声息地击穿下游调用方。

### 1.2 根因与清晰的两层边界（回应评审 B1、B2、C.2 N1）

**根本原因**：现行 `library/builtin/marker.jni` 仅登记了 `TrivialCopy`、`SharedValue`、`UniqueMove`、`Send`、`Sync` 五个自动标记特征，**缺少表达“非视图（`¬IsView`）”和“可直接装入引用构造器（`¬IsView ∧ ¬IsRefCtor ∧ ¬IsNullable`）”的内建自动标记特征**，导致这两类最基础的存储契约无法写入泛型签名。

同时，本提案**明确划清两层分工，不夸大边界、如实反映实测现状**（采纳评审 B2 方案 1、B1 方案 b 与 C.2 N1）：

| 层级 | 覆盖的规则范围 | 检查时机与现状实测 | `.jni` 独立性 | 台账归属 |
| :--- | :--- | :--- | :--- | :--- |
| **层 1（本提案 `P-33` 闭环）** | ① **容器与存储位的非视图要求**（`Owned`：`Vec<T>`、`SlotBuf<T>`、`SlotPut<T>`）；<br>② **引用构造器的直接内层要求**（`Boxable`：`heap` / `handle(own)` / `handle` / `borrow` / `borrow(mut)` / 后续 `gc` / `arena` 的内层不得为视图、引用构造器或 `T?`） | **定义处全检 + 实例化点按签名校验（`E0515`）**；同批补齐 `satisfiesTrait` 的 `Send`/`Sync`/`SharedValue`/`UniqueMove` 分支 | **100% 纯 `.jni` 签名自足**，无需 `.jn` 函数体或 `.jnsum` 隐式派生 | 关闭 **`D125`**、**`D128`**（取代 2026-11-16 裁定 A）、同批关闭 **`D231`**；封堵 `p01`–`p04`、`p07`、`p08`、`p13`、`p14_box_str_uaf` |
| **层 2（维持 `next/01 §4.1` 第 4 条两阶段模型，非本提案目标）** | ① **外层 `?` 作用于泛型形参 `T?`**（**实测口径**：当前编译器在签名/字段位仅拦截 `borrow?` / `borrow(mut)?` 报 `E0305`，见 `E0305-N3/N12/N13/N14`；函数体内 `r06` 漏报；实例化点代入 `handle?`（`v01`）与 `dyn?`（`v02`）现状亦**零诊断漏报**；`arena?` 现行在门禁内，**随 `S2.3` 定**；实例化后出现 `handle?`/`dyn?` 的统一诊断码见 §8 **Q4**）；<br>② **无约束泛型类型别名展开**（`E0305-N10/N11`、`p09`）；<br>③ **`next/01 §4.1` 第 4 条其余类型良构谓词**：`ArenaStorable`（`E0327`）、`TreeOnly` 非树宿主禁令（`E0335`，含评审反例 `r12` `H<G>`）、`DomainBound`、`E0213`（含 `gc` 类型的 `drop` 钩子）、`typeid<T>` 的 `¬IsView ∧ ¬ContainsBrand`（`E0340`） | **定义处检具体类型 + 实例化后复查（含函数体）** | 仍依赖实例化后复查（与 `next/01 §4.1` 第 4 条一致） | **`D127` 收窄并继续开放**（承接函数体内实例化复查，含 `r06`、`r12`）；**新登记 `D232` 并继续开放**（记录 `v01` `handle?` 与 `v02` `dyn?` 实例化点漏报，均**不随 `P-33` 关闭**） |

---

## 2. A/B/C 三角取舍、方案对比与全仓影响实测（[`AGENTS.md`](../../../../../AGENTS.md) §4）

2026-11-22 `/grill-me` 对比了三条路线，用户初步认可**方案 α（全显式 `Owned` + `Boxable: Owned`）**：

| 维度 | **方案 α（本提案 `v3`）：全显式 `Owned` + `Boxable: Owned`（层 1 闭环）** | 方案 β：泛型默认非视图（`?Owned`）+ 显式 `Boxable` | 现行规范：隐式派生 `D125` + 体内复查 `D127` |
| :--- | :--- | :--- | :--- |
| **A：心智负担与直觉性** | **零黑盒默认、零反向语法**：裸 `<T>` 就是任意类型（包括 `str`/`[]T`），需入容器写 `<T: Owned>`、需入引用构造器写 `<T: Boxable>`；用户 trait 需要约束 `Self` 时在声明头上显式写 `trait Rep: Owned`（**Q7-B′**，与 **Q6-A**“显式标注、零隐含推导”完全一致）；常用组合约束可借助约束别名 `type Key = Owned + Eq + Hash` 减样板；漏写时在定义处立报 `E0515` 并给出确切改写建议 | 日常 `Vec<T>` 少写 `: Owned`，但引入类 Rust `?Sized` 的反向语法（`?Owned`），违背 Jenny“显式优先、不做黑盒默认”取向 | 签名零标注，但契约藏在 `.jn` 函数体和 `.jnsum` 里，AI 只看 `.jni` 看不出限制，易在多跳调用后才炸 |
| **B：形式化安全与 `.jni` 独立性** | **对视图存储与引用构造器内层实现定义处静态闭环**：纯 `.jni` 蓝图无需 `.jn` 或 `.jnsum` 即可 100% 独立验真这两类契约；天然封堵 `p14_box_str_uaf` 类跨泛型视图逃逸与嵌套引用构造器漏洞；其余 `next/01 §4.1` 第 4 条两阶段谓词与 `T?` 外层漏报（`r06`、`r12`、`v01`、`v02`）诚实留在层 2（`D127` / `D232`） | 同方案 α | 连最基础的 `Vec<T>` / `heap T` 契约都必须依赖 `.jn` 实现体或 `.jnsum` 元数据与全调用图不动点，纯 `.jni` 蓝图无法独立验真 |
| **C：编译器与后续演进成本** | **低且收敛**：直接复用 `P-31` 内建 `.jni` 真值源 + `P-32` `bound_alias.ts` 唯一超 trait 闭包入口 + 既有 `E0515`；**彻底取消 `D125` 隐式派生与调用图不动点**；同批顺手根治 `D231`（其余四个自动标记约束分支）；未来 `S2.3 ArenaStorable` 是否升格为显式标记特征列为**后续待办**（本提案不预支设计） | 需在文法/解析器/约束系统新增 `?Trait` 否定/放宽语义 | 需新建体内派生事实收集、调用图不动点、`.jnsum` 序列化与差分协议 |

### 全仓存量代码影响清单（宽口径实测，回应评审 M3、C.3 #3）

按宽口径扫描全仓 `library/std/`、`benchmarks/seed_10/` 与 `compiler/tests/spec_corpus/` 中全部泛型声明（形参出现在 `Vec` / `SlotBuf` / `SlotPut` / 引用构造器 / `T?` / `Self` 下），分类处置如下：

| 分类 | 涉及文件与位置 | 数量 | 处置方式 |
| :--- | :--- | :-: | :--- |
| **① 需改写语料** | `spec_corpus/E0305/E0305-{N1,N2,P1,P2}.jn`（`struct Box<T> { value: heap T }`）<br>`spec_corpus/E0517/E0517-N4.jn`（`impl<T> W<Vec<T>>`） | **5 个** | `E0305-{N1,N2,P1,P2}` 迁为泛型类型别名形态保留 `E0305` 覆盖，并把 `struct Box<T: Boxable>` 对应正反例补入 `E0515/`；`E0517-N4` 补 `<T: Owned>` |
| **② `T?` 位置（受 B1 方案 b 保护，零改动）** | `library/std/mem/mod.{jni,jn}`（`mem.take<T>(mut dest: T?) -> T?`）；`spec_corpus/E0305/E0305-{N3,N12,N13,N14}.jn`；`W0304-P6.jn`；`E0345-{P42,P44,P77,N104,N252}.jn`；`E0347-N39.jn` | **13 个文件（零改动）** | 采纳 B1 方案 (b)：`T?` 不要求标记特征；现状已拦截的 `borrow?` 继续报 `E0305`，`v01`/`v02` 漏报归入 `D232` 独立跟踪 |
| **③ 泛型类型别名（受 §3.4 第 4 条豁免保护，零改动）** | `spec_corpus/E0305/E0305-{N10,N11}.jn`；`spec_corpus/E0515/E0515-P24.jn`（`type Opt = T?`）；`spec_corpus/E0345/E0345-{N81..N85,P31..P33}`（跨模块 `pub type V<T> = Vec<T>`，共 16 个文件） | **19 个文件（零改动）** | 明确泛型类型别名体豁免定义处 `Owned`/`Boxable` 约束检查，仅在展开点校验（见 §3.4 第 4 条） |
| **④ 类型集自动满足（零改动）** | `spec_corpus/E0349/E0349-P5.jn`（`fn g3<T: Int>(c: Vec<T>)`） | **1 个文件（零改动）** | `Int` 候选集全员标量，按 §3.2 逐候选自动满足 `Owned` 与 `Boxable` |
| **⑤ 用户 `trait` 的 `Self` 位置（按 Q7-B′ 裁定）** | 存量语料与标准库暂无；评审探针 `r08`（`trait Rep { fn all(self) -> Vec<Self> }`） | **存量 0 个** | 采纳 **Q7-B′（推荐）** 后，须显式写 `trait Rep: Owned { fn all(self) -> Vec<Self> }`（默认方法体与调用方 `<T: Rep>` 同时生效） |
| **⑥ 内建蓝图与标准库/基准** | `library/builtin/{marker,vec,slots,domains}.jni`（见 §5.1 完整清单含条件 `impl`）；`library/std/`（除 `mem.take` 已入②外 0 处）；`benchmarks/seed_10/`（0 处） | **4 个内建 `.jni`** | 随本单同步更新并跑 `builtin-sync` |

**小结**：受 B1 方案 (b)、别名体豁免与类型集逐候选规则保护，标准库与基准**零改动**，既有语料仅需改写 **5 个文件**（另有 **33 个**宽口径命中文件靠规则设计保住零破坏，列入 §5.3 零改动保活清单）。

---

## 3. 核心语义、结构归纳表与 L0 纸面推演

### 3.1 两个内建自动标记特征与用户 trait 超 trait 例外（`library/builtin/marker.jni`）

在 `library/builtin/marker.jni` 新增两个**编译器自动结构归纳、用户禁止手写 `impl`（`E0513_ORPHAN_IMPL`）**的内建自动标记特征（是否同步新增独立规则禁止全部 `AUTO_MARKER_TRAITS` 用作 `dyn` 特征对象，见 §8 **Q5**）：

```jenny_decl
@builtin(marker_trait, auto_derive = "true")
pub trait Owned {}

@builtin(marker_trait, auto_derive = "true")
pub trait Boxable: Owned {}
```

- **`Owned`**（命名候选见 §8 **Q8**：推荐 `NonView` 或 `Owned`）：精确语义为**非视图（`¬IsView(T)`）**，可存入 `Vec<T>`、`SlotBuf<T>`、`SlotPut<T>` 等容器；**注意**：满足 `Owned` 仅代表“不是借用视图”，不代表“可任意跨作用域或进入非树宿主”——`borrow U`、`arena('a) U`、弱柄 `handle U`、锁守卫等均满足 `Owned`（非视图），它们能否跨作用域或入非树宿主另由 `TreeOnly`（`E0335`）、`DomainBound`、`E0709` 等正交谓词裁定。
- **`Boxable: Owned`**：精确语义为**可直接作为引用构造器的内层载荷**（`¬IsView(T) ∧ ¬IsRefCtor(T) ∧ ¬IsNullable(T)`），自动蕴含 `Owned`（经 [`verify/bound_alias.ts`](../../../../../compiler/src/verify/bound_alias.ts) 的唯一约束展开入口自动展开，无需写成 `T: Owned + Boxable`）。
- **用户 `trait` 对 `P-31 #18` 的受控内建标记例外（Q7-B′ 推荐，用户 2026-11-22 已同意此推荐方向）**：
  - 允许用户 `trait` 声明以本提案放开的内建自动标记作超 trait：`trait Rep: Owned { fn all(self) -> Vec<Self> }`、`trait Store: Boxable { ... }`（允许 `+` 组合多个放开的内建标记；**本提案建议先只放开 `Owned` 与 `Boxable`**，`Send`/`Sync`/`TrivialCopy`/`SharedValue`/`UniqueMove` 待有需求再议）；
  - `:` 右侧出现任何用户 trait、内建协议 trait（`Eq`/`Ord`/`Hash`/`Default`/`Clone`）或约束别名，照旧报 **`E0105`**（`w07`），不破坏 `P-31 #18` 对一般 trait 继承的禁令——标记无方法（零菱形继承冲突）、不进虚表且不可作 `dyn`（零子转超）、用户 trait 不能出现在 `:` 右侧（不可能成环），仅在现有超 trait 闭包上增加“用户 trait 的标记超 trait”一个来源；
  - `impl Rep for X` 在 `impl` 处检查 `X` 满足 `Rep` 的全部标记超 trait，不满足报 **`E0515`**（如 `impl Rep for str`）；
  - `<T: Rep>` 经 `bound_alias.ts` 约束闭包自动推出 `T: Owned`，`Rep` 的签名与默认方法体内 `Self: Owned` 均成立，调用方无须再重复写 `<T: Rep + Owned>`。

### 3.2 类型构造结构归纳表（单一语义真值）

下表与 [`compiler/src/verify/predicates.ts`](../../../../../compiler/src/verify/predicates.ts) 的 `isView` 判定共用同一结构递归，不建平行判定：

| 类型构造 $\tau$ | 满足 `Owned`（$\lnot\text{IsView}(\tau)$）？ | 满足 `Boxable`（$\lnot\text{IsView}(\tau) \land \lnot\text{IsRefCtor}(\tau) \land \lnot\text{IsNullable}(\tau)$）？ | 理由 / 依据 |
| :--- | :---: | :---: | :--- |
| 标量（`i8..u64`、`isize`/`usize`、`f32`/`f64`、`bool`、`char`） | ✅ | ✅ | 非视图、非引用构造器、非可空 |
| `String`、`literal` | ✅ | ✅ | `String` 为共享拥有值；`literal` 指向永生静态池（`IsView(literal) = false`，`core/01 §3.1`） |
| `str`、`[]T`（切片视图） | ❌ | ❌ | 借用视图（`IsView = true`） |
| `[N]T`（定长数组） | 仅当 `T: Owned` | 仅当 `T: Owned` | 数组本身非引用构造器且非可空；`IsView([N]T) = IsView(T)` |
| `(T0, T1, ...)`（元组） | 仅当全分量 `Ti: Owned` | 仅当全分量 `Ti: Owned` | 积类型视图性由分量或归纳；非引用构造器、非可空 |
| `Range<T>`、`RangeInclusive<T>` | 仅当 `T: Owned` | 仅当 `T: Owned` | `Structural(T)` 内建值类型（标量范围全 ✅） |
| `Vec<T>`、`SlotBuf<T>`、`SlotPut<T>` | ✅（构造前提已要求 `T: Owned`） | ✅ | 容器本身为值类型（`next/00 §1.7.1` 矩阵“容器”列全 ✅） |
| 具名 `struct S` / `enum E` | 仅当全部字段/载荷类型满足 `Owned` | 仅当全部字段/载荷类型满足 `Owned` | 含视图字段的 `struct` 整体 `IsView = true`；具名 `struct Slot { v: i64? }` 或 `struct Cell { inner: heap T }` **满足 `Boxable`**（`next/00 §1.7.1` 推荐的具名包装逃生舱，`E0305-P2`）；含 `borrow U` 字段的 `struct G` 满足 `Boxable`，但其能否入 `handle(own)` 等非树宿主另由 `TreeOnly`（`E0335`，层 2 `D127`）裁定 |
| 具名 `error E`、`AnyError` | ✅ | ✅ | 错误载荷禁止视图（`E0203`/`E0217`），本身非引用构造器、非可空 |
| `T ! E`（可失败结果，局部绑定位 `G-10`） | 仅当 `T: Owned`（`E` 恒非视图） | ❌（且 `G-10` 已禁 `T ! E` 进入字段/容器/形参） | `T ! E` 仅限局部绑定与返回位，不出现在容器与引用构造器内层 |
| `void` / `never` | 不适用（非值类型，由 `D123` / `E0315` 等规则单独拒绝） | 不适用（非值类型，由 `D123` / `E0315` 等规则单独拒绝） | 保持与 `predicates.ts` `isView(void) = false` 零矛盾，不进入 `Owned`/`Boxable` 判定 |
| `T?`（可空包装，含 `heap? U` / `handle(own)? U` / `[]? U`） | 仅当 `T: Owned`（如 `i64?` ✅、`str?` ❌、`[]? u8` ❌） | ❌ | 顶层为可空包装（`next/00 §1.7.1` 第 1 条：引用构造器直接内层禁 `T?`）；注意 `Vec<i64?>` 合法（满足 `Owned`），`heap (i64?)` 非法（不满足 `Boxable`） |
| 引用构造器：`heap U`、`gc U`、`gc(weak) U`、`handle(own) U`、`handle U`、`borrow U`、`borrow(mut) U`、`arena U`、`arena('a) U`、`shared(m) U`、`raw U` | ✅（`borrow`/`borrow(mut)` 属 `TreeOnly` 非视图；其内层已排除视图） | ❌ | 顶层为引用构造器（`next/00 §1.7.1` 第 1 条：引用构造器不得直接嵌套）。注：`Vec<heap U>`、`Vec<handle U>` 及帧内局部 `Vec<borrow U>` 均合法（`r02` 实测零诊断，`next/05 §5.3` 非树宿主不含 `Vec`）；`borrow U` 进入非树宿主（句柄/`gc`/`shared` 等）另由 `TreeOnly`（`E0335`）裁定 |
| 锁守卫（`OsMutexGuard`、`AsyncMutexGuard` 等）/ `Mutex<T>` / `RwLock<T>` / 通道端点 / `BumpArena` / `FiberScope` | ✅（非视图） | ✅（具名内建结构，非引用构造器、非可空） | `IsView = false`；**注**：锁守卫在 `predicates.ts` 中**非 `TreeOnly`**，其跨 `.await` 等逃逸另由 `E0709` 管；其余类型能否入特定域另由 `DomainBound`/`ArenaStorable` 裁定 |
| 栈闭包 `fn(...) -> ...`、栈特征对象 `dyn Trait` | ❌ | ❌ | 借用视图（`IsView = true`） |
| 拥有擦除载体 `heap fn(...)`、`heap dyn Trait`、`gc fn(...)`、`gc dyn Trait` | ✅ | ❌ | 顶层为引用构造器 `heap`/`gc`（`IsView = false`，可入 `Vec<heap dyn Tr>`，但不可直接再包 `heap (heap dyn Tr)`） |
| 冷 `Fiber<T ! E>` | ❌（保守：有借用实参时为视图，`next/01 §4.3` 策略 V） | ❌ | 保守非 `Owned`（且 `TreeOnly` 禁入非树宿主 `E0335`） |
| 泛型形参 `T`（无相关约束） | ❌（保守：可能是视图） | ❌ | 定义处不假设 `Owned` 或 `Boxable` |
| 泛型形参 `T`（约束闭包含 `Owned` / `Boxable` / `Send` / `Sync` / `SharedValue`，或约束了声明 `: Owned`/`: Boxable` 的用户 trait） | ✅（见 §3.3 与 Q7-B′；`TrivialCopy` 待 `G-32` 裁定） | 仅当约束闭包含 `Boxable` | 见 §3.3、§8 Q1 与 Q7-B′ |
| 用户 `trait` 中的 `Self` | 当且仅当 trait 声明 `: Owned`（或 `: Boxable`，见 §8 **Q7-B′**） | 当且仅当 trait 声明 `: Boxable`（见 §8 **Q7-B′**） | 显式声明、签名与默认方法体同口径，`impl` 处校验具体类型 |
| 类型集约束形参 `<T: A \| B>` | 仅当候选集全员 $\tau_i$ 满足 `Owned` | 仅当候选集全员 $\tau_i$ 满足 `Boxable` | 与 `P-17` / `D189` / `D209` 逐候选判定同构（例如 `<T: Int>` 全员标量，自动同时满足 `Owned` 与 `Boxable`，`E0349-P5` 零改动通过） |
| 关联类型投影 `T.Item` | 仅当 trait 中 `type Item: Owned`（或具体实参归一后满足） | 仅当 trait 中 `type Item: Boxable`（或具体实参归一后满足） | 复用 `D222` 关联类型约束检查 |
| 类型别名 `type A = ...` | 展开后按目标类型判定（别名体定义处豁免，见 §3.4 #4） | 展开后按目标类型判定（别名体定义处豁免，见 §3.4 #4） | 保护 `pub type V<T> = Vec<T>` 等既有泛型别名 |

> 其余未单独列举的类型构造均按 [`compiler/src/verify/predicates.ts`](../../../../../compiler/src/verify/predicates.ts) 的 `isView`、`isRefCtor`、`isNullable` 判定规则统一归纳。

### 3.3 内建标记特征间的蕴含关系与 `G-32` 规范矛盾隔离（回应评审 M1）

- **`Boxable: Owned`**（必须，无异议）；
- **`Send`、`Sync`、`SharedValue`**：在现行规范（`core/02 §1`、`next/02 §5.1`）与现行编译器 `predicates.ts` `paramAnswer("isView")` 中**完全一致**——三者均从定义上排除了视图（但不蕴含 `Boxable`，因为 `heap i64` 满足 `Send`、`String?` 满足 `Send`、`gc T` 满足 `SharedValue`，均不可直接再套 `heap`）。**§8 Q1-A 仅覆盖 `Send: Owned`、`Sync: Owned`、`SharedValue: Owned`**（经 `bound_alias.ts` 唯一入口自动闭合，且随本单同批修复 **`D231`** 使调用点真正可用）；
- **`TrivialCopy` 暂不纳入 Q1-A（先解规范矛盾 `G-32`）**：
  - 独立评审检出一条现行跨卷矛盾：`core/02 §1` 第 32 行规定“视图与四特征正交（不属于 `TrivialCopy`）”，而 `core/03 §3.3` 第 131 行（`D10` / `P-25`）写着“纯视图 `[]T` / `str`……都是 `TrivialCopy`”；编译器行为亦分裂（`r01` 中 `str` 满足不了 `T: TrivialCopy` 报 `E0515`，但 `predicates.ts` `paramAnswer` 注释明确不让 `TrivialCopy` 排除视图）；
  - 遵循 `AGENTS.md` 铁律 1，本提案不自行择一，已将该矛盾登记为 B 级规范缺陷 **[`G-32`](../../../../ledger/spec_gap_ledger.md)**（状态：`待裁定`），呈报用户裁定：若用户裁定 `core/02` 为准（视图不属于 `TrivialCopy`），可同步将 `TrivialCopy: Owned` 加入 `marker.jni`；若裁定 `core/03` 为准，则 `TrivialCopy` 不得蕴含 `Owned`。

### 3.4 规则落点、泛型别名豁免与诊断码统一

1. **内建容器与条件 `impl` 统一以蓝图约束表达**（回应评审 M4）：
   - `library/builtin/vec.jni`：`pub struct Vec<T: Owned>`、`impl<T: Owned> Vec<T>`、`impl<T: Owned> Default for Vec<T>`、`impl<T: Owned + Clone> Clone for Vec<T>`；
   - `library/builtin/slots.jni`：`pub enum SlotPut<T: Owned>`、`impl<T: Owned + Eq> Eq for SlotPut<T>`、`impl<T: Owned + Eq + Hash> Hash for SlotPut<T>`、`impl<T: Owned + Clone> Clone for SlotPut<T>`、`pub struct SlotBuf<T: Owned>`、`impl<T: Owned> SlotBuf<T>`；
   - `library/builtin/domains.jni`：`struct OwnedHandle<T: Boxable>`、`impl<T: Boxable> OwnedHandle<T>`、`struct WeakHandle<T: Boxable>`、`impl<T: Boxable> WeakHandle<T>`、`impl<T: Boxable> Eq for WeakHandle<T>`、`impl<T: Boxable> Default for WeakHandle<T>`、`impl<T: Boxable> Clone for WeakHandle<T>`、`struct BorrowGuard<T: Boxable>`、`struct BorrowMutGuard<T: Boxable>`；
   - 后续标准库容器（如 `v0.3` `HashMap<K: Owned + Eq + Hash, V: Owned>`）一律沿用同一写法。
2. **引用构造器对泛型形参内层检查 `Boxable`**：
   - `decl_check/bounds.ts` 的 `walkTypes`（所有 `RefType` 节点，覆盖 `heap`/`heap?`/`handle(own)`/`handle(own)?`/`handle`/`borrow`/`borrow(mut)` 及未来放开的 `gc`/`arena`）以及 `check.ts` 中无显式类型标注的 `NewExpr`（`new heap own x`、`new handle own x` 等）：
     - **具体类型内层**（非泛型形参）：完全维持现行规则与诊断码不变——直接嵌套引用构造器或直接内层 `T?` 报 **`E0304`**；内层为具体视图（如 `heap str`、`handle(own) []u8`）报 **`E0203`**；
     - **泛型形参内层**（如 `heap T`、`new heap own x`（`x: T`）、`handle(own) T`、`borrow T`）：在**泛型定义处**检查 `satisfiesTrait(dc, T, "Boxable", ...)`——满足则放行（`ownership_checker.ts:2567` 对满足 `Owned`/`Boxable` 约束的泛型形参不再误报 `E0203`），不满足则在**定义处直接报 `E0515_TRAIT_BOUND_UNSATISFIED`**，消息点名缺失的 `Boxable` / `Owned` 约束、给出直接改写（`<T: Boxable>` / `trait Rep: Owned`），并提示常用组合可用约束别名（如 `type Key = Owned + Eq + Hash`，回应 C.6 #2）；
     - **特例说明 `shared(mode) T`**：按 `next/00 §1.7.1`，`shared(mode) T?` 是合法的锁保护可空槽位（允许 `T?`，仍禁视图与另一引用构造器）；`shared` 当前在 `E0109` 门禁内，随 `v0.4` 放开时单列校验（见 §8 Q3）。
3. **诊断码口径统一与去重规则（回应评审 B1、A.4 #6、C.2 N1）**：
   - **泛型定义处缺失 `Owned`/`Boxable` 与实例化点实参违例**：统一报 **`E0515_TRAIT_BOUND_UNSATISFIED`**，消息针对内建标记特征定制人话原因（区分“视图类型 `str` 不满足 `Owned`（视图不得存入容器）”、“引用构造器 `heap U` 不满足 `Boxable`（引用构造器不得直接嵌套）”、“可空类型 `U?` 不满足 `Boxable`（可空值请经具名 struct 包装）”）；
   - **具体类型直接写出 `Vec<str>` / `SlotBuf<str>` / `SlotPut<str>` 的去重规则（Q2-A 推荐）**：
     - 保留 **`E0203_VIEW_STRUCT_ESCAPE`**（与 `heap str` 报 `E0203` 对称，零改动既有 `E0203` 语料与三维矩阵 `E27`/`E28`）；
     - **单一去重落点**：在 `decl_check/bounds.ts` 的 `checkGenericTypeArgs` 中，当目标类型为内建容器 `Vec` / `SlotBuf` / `SlotPut`、缺失约束为 `Owned` 且对应实参是**不含泛型形参的具体视图类型**（如 `Vec<str>`、`Vec<[]u8>`、`Vec<ViewStruct>`）时，`checkGenericTypeArgs` 抑制该条 `E0515`，统一交由 `ownership_checker.ts` 的 `checkViewContainer` 唯一产出 `E0203`（零双报）；当实参涉及泛型形参（`Vec<T>` 缺 `Owned`）或经泛型调用传递实参（`mk<str>()`、`Bag<str>`）时，由 `checkGenericTypeArgs` 产出 `E0515`，且 `checkViewContainer` 不再对已由约束覆盖的泛型位置重复报 `E0203`；
   - **`E0305_NESTED_REF_CTOR_IN_INSTANTIATION` 的准确留用范围与实测现状（回应 B1 方案 b、C.2 N1）**：保留不退役，承担**两类**实例化期检查：
     1. **无约束泛型类型别名展开**触发构造器组合矩阵违例（`type Opt<T> = T?` 配 `Opt<borrow S>`、`type HB<T> = heap T` 配 `HB<S?>` / `HB<heap U>` / `HB<str>`，见 §8 Q4）；
     2. **泛型外层 `?`（`T?`）**在实例化后撞上禁止外层可空的类型：
        - **现状已覆盖**：签名/字段位代入 `borrow S` / `borrow(mut) S` 报 `E0305`（`E0305-N3`、`N12`–`N14`）；
        - **现状漏报（已登记，不随 `P-33` 关闭）**：函数体内 `val y: T? = null` 代入 `borrow S`（`r06`，归收窄后的 `D127`）；实例化点代入 `handle S` → `handle? S`（`v01`）与 `dyn Sh` → `dyn Sh?`（`v02`，归新登记 **`D232`**）；`arena?` 随 `S2.3` 定；上述实例化后组合违例统一报 `E0305` 还是按源码原码分报，在 §8 **Q4** 一并裁定；
   - **废除 `D125` 隐式派生、收窄 `D127`**：`next/00 §1.7.1 第 5 条`、`core/04 §5.1`、`next/01 §3.1 第 4 条` 删去“引用构造器派生约束事实进 `.jnsum`/`--ai-json` 与调用图不动点”；`next/01 §4.1 第 4 条` 将“容器/引用内层视图与引用构造器直接嵌套”移出推迟检查名单，其余两阶段良构谓词（含 `T?` 外层、`TreeOnly`、`ArenaStorable`、`DomainBound`、`E0213`、`typeid<T>`）继续留在两阶段名单并由 `D127` / `D232` 承接。
4. **泛型类型别名定义处豁免规则（回应评审 M3）**：
   - 顶层泛型类型别名（如 `pub type V<T> = Vec<T>`、`type Opt<T> = T?`、`type HB<T> = heap T`）维持现行文法，不支持 `<T: Bound>` 约束位；
   - **`walkTypes` 对 `TypeAliasDecl` 右侧别名体豁免定义处 `Owned`/`Boxable` 检查**（不会对 `type V<T> = Vec<T>` 报 `E0515`）；所有别名在**每个展开使用点**按替换后的目标类型接受完整校验（展开为 `Vec<T>` 且当前作用域 `T` 未满足 `Owned` 报 `E0515`；展开为 `Vec<str>` 按 Q2 报 `E0203`/`E0515`；展开为 `heap S?` / `borrow? S` 报 `E0305`）。

### 3.5 L0 纸面推演（分层健全性边界，回应评审 B1、B2、C.2 N1/N2）

**层 1 需证目标（本提案 `P-33` 100% 静态闭环范围）**：
> **不存在任何通过 `jenny check` 的程序，能够经泛型结构体/枚举、泛型函数/方法、泛型 `impl`/关联类型、用户 `trait`（含 `Self` 与默认方法体）、泛型类型别名、泛型函数作值或跨模块纯 `.jni` 蓝图，构造出 `heap <view>`、`handle(own) <view>`、`handle <view>`、`borrow <view>`、`Vec<view>`、`SlotBuf<view>`、`SlotPut<view>`、`heap (RefCtor)`、`heap (U?)`、`handle (RefCtor)` 或 `handle (U?)`。**

按六条引入泛型实例化的路径逐一闭合：

1. **路径 1：泛型结构体/枚举字段（`struct Box<T: ...> { v: heap T }`、`struct Bag<T: ...> { items: Vec<T> }`）**
   - 定义处 `walkTypes` 检查字段 `heap T` / `handle(own) T` 要求 `T: Boxable`，字段 `Vec<T>` / `SlotBuf<T>` / `SlotPut<T>` 要求 `T: Owned`；缺约束即在定义处拒（`E0515`）；
   - 实例化点（任意模块，哪怕仅有 `.jni` 蓝图）构造或引用 `Box<A>` / `Bag<A>` 时，`checkGenericTypeArgs` 校验实参 `A` 满足 `Boxable` / `Owned`；
   - 由 §3.2 归纳表，任何视图、引用构造器、`U?` 均不满足 `Boxable`，任何视图均不满足 `Owned`。**直接关闭 `p07`、`p08`、`p13`、`p14_box_str_uaf`。**
2. **路径 2：泛型函数/方法/trait 默认体（含体内局部绑定与 `new` 表达式，如 `p02_boxed_body_leak`）**
   - 定义处检查签名与函数体内全部类型位置（`val h: heap T = new heap own x`、`Vec<T>.new()`、`new handle own x`），要求 `T: Boxable` 或 `T: Owned`；缺约束即在定义处拒（`E0515`）；
   - 调用方（含跨模块纯 `.jni` 蓝图调用与多跳泛型转发 `f<T> → g<T> → boxed<T>`）在每一跳调用点均按被调签名检查实参满足 `Boxable` / `Owned`；传递约束由显式签名逐跳闭合，无需 `D125` 不动点。**直接关闭 `p02`、`D125`、`D128`。**
3. **路径 3：泛型 `impl` 与关联类型投影（`impl<T: Boxable> MyTrait for Box<T>`、`A.Out`）**
   - `impl` 目标与方法体同样在定义处校验 `Boxable`/`Owned`；
   - 关联类型投影 `A.Out` 出现在 `heap A.Out` 时，要求 trait 声明 `type Out: Boxable`（否则定义处报 `E0515`）；实现方写 `impl Tk for S { type Out = heap U }` 时由 `D222` 关联类型约束检查立即报 `E0515`。**关闭 `a8_assoc.jn` 绕过路径。**
4. **路径 4：用户 `trait` 签名与默认方法体中的 `Self`（如 `trait Rep: Owned { fn all(self) -> Vec<Self> }`）**
   - 按 **Q7-B′（推荐）**：trait 声明头显式写出 `: Owned` / `: Boxable`，定义处（签名 + 默认方法体）`Self` 满足对应约束；未写则在 trait 定义处即报 `E0515`；每处 `impl Rep for C` 在 `impl` 处校验 `C: Owned` / `Boxable`（`impl Rep for str` 报 `E0515`）；调用方 `<T: Rep>` 经 `bound_alias.ts` 约束闭包获得 `T: Owned`，不可能实例化出 `Vec<str>` 或 `heap str`；
   - 备选 **Q7-C**：`impl` 处检查，调用方须显式写 `<T: Rep + Owned>`，同样闭合（但无法覆盖默认方法体）。
5. **路径 5：泛型类型别名（`type V<T> = Vec<T>`、`type HB<T> = heap T`、`type Opt<T> = T?`）**
   - 别名体仅作透明展开、不承载外部不透明实现；展开点按替换后类型接受完整校验（`V<str>` 报 `E0203`/`E0515`、`HB<S?>`/`HB<heap U>`/`HB<str>`/`Opt<borrow S>` 报 `E0305`），且当别名在泛型函数内展开为 `Vec<T>` 时照常触发定义处 `T: Owned` 检查。
6. **路径 6：`fn` 泛型函数名作值（`next/01 §3.4`）**
   - 作值点按期望 `fn` 类型绑定类型实参后照常校验约束（`E0515`），不会绕过 `Owned`/`Boxable`。

**层 2 显式保留边界（不由 `P-33` 声明闭合，继续归属 `next/01 §4.1` 第 4 条与 `D127` / `D232`）**：
- 外层 `?` 实例化违例：签名/字段位 `borrow?` 现状已报 `E0305`（`E0305-N3/N12/N13/N14`）；函数体内 `borrow?`（`r06`，现状零诊断）归收窄后的 **`D127`**；实例化点 `handle?`（`v01`）与 `dyn?`（`v02`，现状均零诊断）归新登记的 **`D232`**；`arena?` 随 `S2.3` 定；
- `TreeOnly` 非树宿主禁令经泛型代入（评审反例 `r12`：`struct G { g: borrow S }; struct H<T: Boxable> { h: handle(own) T }; H<G>`——`G` 满足 `Boxable` 但违反 `TreeOnly` `E0335`，归收窄后的 **`D127`**）；
- 其余 `next/01 §4.1` 第 4 条两阶段良构谓词（`ArenaStorable` `E0327`、`DomainBound`、`E0213`、`typeid<T>` `E0340`）。

**推演结论**：层 1 目标六条路径全部封闭，**0 🔴**（视图逃逸 UAF 与引用构造器直接嵌套/内层 `T?` 在定义处与纯 `.jni` 边界下严格闭合）；层 2 边界清晰透明，由 `D127` / `D232` 独立承接，不存在虚报闭合。

---

## 4. 正反例表（现状实测 vs 落地后期望）

现状均实测于 `develop`（`16ab9c22` / `a6591e58`），起草探针见 [`p33_owned_boxable_probes/results.txt`](../../../../tests/2026-11-22_p33_owned_boxable_probes/results.txt)，评审与复核补充探针见 [`p33_review_probes/results.txt`](../../../../tests/2026-11-22_p33_review_probes/results.txt)。

| # | 探针 / 场景 | 代码摘要 | 现状（实测） | 落地后期望（检查器 / `jrt`） |
| :-: | :--- | :--- | :--- | :--- |
| 1 | `p01_boxed_def` | `fn boxed<T>(own x: T) -> heap T { return new heap own x }` | ❌ 检查器误报 `E0203`（规范原例被拒） | 定义处缺 `Boxable` 报 `E0515`（提示补 `<T: Boxable>`）；改写 `fn boxed<T: Boxable>` 后零诊断通过，且 `boxed(42)` 在 `jrt` 真执行通过 |
| 2 | `p02_boxed_body_leak` | `fn f<T>(own x: T) -> i64 { val h: heap T = new heap own x; return 0 }; f(own u)`（`u: heap U`） | 🔴 检查器 **0 诊断放行**（漏报 `heap heap U`） | 定义处缺 `Boxable` 报 `E0515`；补 `<T: Boxable>` 后调用 `f(own u)` 在调用点报 `E0515`（`heap U` 不满足 `Boxable`） |
| 3 | `p03_vec_generic_def` | `fn mk<T>() -> Vec<T> { return Vec.new() }` | ❌ 检查器报 `E0203`（加任何现有约束也写不出） | 定义处缺 `Owned` 报 `E0515`；改写 `fn mk<T: Owned>() -> Vec<T>` 后零诊断通过，且 `mk<i64>()` / `mk<heap U>()` / `mk<i64?>()` 全通并在 `jrt` 真执行 |
| 4 | `p04_vec_with_send` + `w03`–`w04`/`w08`–`w10`（`D231`） | `fn mk<T: Send>() -> Vec<T> { return Vec.new() }; mk<i64>()`；`T: Sync/SharedValue/UniqueMove` | ❌ 定义处误报 `E0203`（`checkViewContainer` 未读 `paramAnswer("isView")` 独立缺陷）；调用点再因 **`D231`**（`satisfiesTrait` 缺四项自动标记分支）恒报 `E0515` | 采纳 Q1-A（`Send`/`Sync`/`SharedValue: Owned`）、修复 `checkViewContainer` 并**同批修复 `D231`** 后，定义处与 `mk<i64>()` 等调用点均零诊断通过 |
| 5 | `p05` / `p13` | `struct H<T> { h: handle(own) T }; fn f(x: H<str>) {}` | 🔴 检查器 **0 诊断放行**（漏报 `handle(own) str`） | 定义处缺 `Boxable` 报 `E0515`；补 `<T: Boxable>` 后 `H<str>` / `H<heap U>` / `H<i64?>` 均报 `E0515` |
| 6 | `p06_struct_box_heap` | `struct Box<T> { v: heap T }; fn f(b: Box<heap U>) {}` | 报 `E0305` | 改为 `struct Box<T: Boxable>` 后，`Box<heap U>` / `Box<U?>` 报 `E0515`；`Box<Slot>`（具名包装 `i64?`）零诊断通过 |
| 7 | `p07_struct_box_view` | `struct Box<T> { v: heap T }; fn f(b: Box<str>) {}` | 🔴 检查器 **0 诊断放行**（健全性漏洞） | 定义处缺 `Boxable` 报 `E0515`；补 `<T: Boxable>` 后 `Box<str>` 报 `E0515` |
| 8 | `p08_struct_vec_view` | `struct Bag<T> { items: Vec<T> }; fn f(b: Bag<str>) {}` | 🔴 检查器 **0 诊断放行**（健全性漏洞） | 定义处缺 `Owned` 报 `E0515`；补 `<T: Owned>` 后 `Bag<str>` 报 `E0515` |
| 9 | `p14_box_str_uaf` | 经 `Box<str>` 返回悬垂 `heap str` 并读 `(*b.v).len()` | 🔴 检查器 **0 诊断放行**；`jrt` 实测触发 **`[UAF]`** | 检查器报 `E0515` 拒绝（绕过检查器送 `jrt` 仍稳定触发 `[UAF]`，完成反例运行级验证） |
| 10 | `p09_alias_opt_borrow` | `type Opt<T> = T?; fn f(x: Opt<borrow S>)` | 报 `E0305` | 保持报 `E0305`（不退化） |
| 11 | `p10_owned_not_registered` | `fn f<T: Owned>(x: T) -> i64 { return 0 }` | 报 `E0347`（未声明） | 零诊断通过；调用 `f(1)`、`f(new heap 1)` 通；调用 `f("hi")` 报 `E0515` |
| 12 | `p11_concrete_heap_str` | `fn f(x: heap str) -> i64` | 报 `E0203` | 保持报 `E0203`（具体类型诊断不变） |
| 13 | `p12_concrete_vec_str` | `val v: Vec<str> = Vec.new()` | 报 `E0203` | 按 Q2-A（推荐）：`checkGenericTypeArgs` 抑制 `E0515`，由 `checkViewContainer` 单一报 `E0203`（零双报） |
| 14 | `r02` 帧内 `Vec<borrow S>`（正例） | `val v: Vec<borrow S> = Vec.new()` | 零诊断通过 | 零诊断通过（`borrow S` 满足 `Owned`，`next/05 §5.3` 非树宿主不含 `Vec`） |
| 15 | `r08` / `w07` 用户 trait 超 trait（Q7-B′） | `trait Rep: Owned { fn all(self) -> Vec<Self> }`（签名 + 默认体）；`fn g<T: Rep>(x: T) -> Vec<T>`；反例 `impl Rep for str`、`trait Rep: A`、`trait Rep: Eq` | 裸 `r08` 零诊断；`w07` 报 `E0105` | 按 **Q7-B′（推荐）**：裸 `trait Rep { fn all(self) -> Vec<Self> }` 定义处报 `E0515`（提示写 `trait Rep: Owned`）；写 `trait Rep: Owned` 后签名、默认体及 `<T: Rep>` 调用方均零诊断；`impl Rep for str` 报 `E0515`；`trait Rep: A` / `trait Rep: Eq` 仍报 `E0105` |
| 16 | 泛型类型别名（正例） | `pub type V<T> = Vec<T>`（`E0345-N81..N85/P31..P33`）；`E0515-P24` | 零诊断通过 | 别名定义处豁免零诊断通过；展开为 `V<str>` 时按 Q2/Q4 拦截 |
| 17 | 泛型 `T?` 位置（`mem.take` / `E0305-N3/N12`） | `pub fn take<T>(mut dest: T?) -> T?`；`struct N<T> { x: T? }; N<borrow S>` | `mem.take` 零诊断；`N<borrow S>` 报 `E0305` | 保持不变（B1 方案 b：`T?` 不要求标记特征，`borrow? S` 继续报 `E0305`） |
| 18 | 约束别名组合 + 裸泛型接视图 + 类型集 + `impl` 拒绝 + 纯 `.jni` | `type Key = Owned + Eq + Hash`、`type RepOwned = Rep + Owned`（`w01`）；`same<T: Eq>("a", "b")`；`g3<T: Int>(Vec<T>)`（`E0349-P5`）；`impl Owned for S {}`；纯 `.jni` 调 `save<T: Boxable>` | `w01`/前二通、`impl` 报 `E0347`、纯 `.jni` 不可验 | 约束别名减少调用方组合样板（注：受 `P-32 #4A` 禁泛型形参限制，不替代 trait 默认体的 Q7-B′）；`impl Owned/Boxable` 报 `E0513`；纯 `.jni` 调 `save("hi")` 报 `E0515` |
| 19 | **层 2 留待 `D127` / `D232`（显式非本单范围）** | `r06`（体内 `T?` 配 `borrow S`）、`r12`（`H<G>` `TreeOnly`）、`v01`（`N<handle S>` → `handle? S`）、`v02`（`N<dyn Sh>` → `dyn Sh?`） | 现状均 **0 诊断漏报** | **本提案不宣称关闭**：`r06`/`r12` 留在收窄后的 **`D127`**，`v01`/`v02` 登记在 **`D232`** 独立解决（统一码口径见 Q4） |

---

## 5. 落地触点清单

拍板后同批切换以下触点，不留中间态：

### 5.1 规范与真值源（回应评审 B2、M2、M4、A.4 #8、C.3 #4、C.6 #1–#2）
- **`library/builtin/marker.jni`**（真值源）：新增 `Owned`（或 Q8 拍板名）与 `Boxable: Owned`，以及 Q1-A 拍板后的 `Send: Owned`、`Sync: Owned`、`SharedValue: Owned`（`TrivialCopy` 视 `G-32` 裁定同步处理）；
- **`library/builtin/vec.jni`**：更新 `pub struct Vec<T: Owned>`、`impl<T: Owned> Vec<T>`、**`impl<T: Owned> Default for Vec<T>`**、**`impl<T: Owned + Clone> Clone for Vec<T>`**；
- **`library/builtin/slots.jni`**：更新 `pub enum SlotPut<T: Owned>`、**`impl<T: Owned + Eq> Eq for SlotPut<T>`**、**`impl<T: Owned + Eq + Hash> Hash for SlotPut<T>`**、**`impl<T: Owned + Clone> Clone for SlotPut<T>`**、`pub struct SlotBuf<T: Owned>`、`impl<T: Owned> SlotBuf<T>`；
- **`library/builtin/domains.jni`**：更新 `struct OwnedHandle<T: Boxable>`、`impl<T: Boxable> OwnedHandle<T>`、`struct WeakHandle<T: Boxable>`、`impl<T: Boxable> WeakHandle<T>`、**`impl<T: Boxable> Eq for WeakHandle<T>`**、**`impl<T: Boxable> Default for WeakHandle<T>`**、**`impl<T: Boxable> Clone for WeakHandle<T>`**、`struct BorrowGuard<T: Boxable>`、`struct BorrowMutGuard<T: Boxable>`；
- **运行 `node compiler/src/jenny.ts builtin-sync`**：重新生成 `compiler/src/sema/builtins.gen.ts`、`compiler/src/sema/builtins_ast.gen.ts` 与 `docs/design/specs/next/10_builtins_registry.md` 汇总表；
- **`docs/design/specs/next/00_syntax_and_control_flow.md`**：
  - **§1.7.1 第 3–5 条**：泛型定义处对引用构造器直接内层检查 `Boxable`（报 `E0515`）、删除第 5 条隐式派生事实进 `.jnsum`/`--ai-json`（关闭 `D125`）、明确 `E0305` 留给“无约束泛型类型别名展开 + 泛型外层 `T?` 实例化违例”（依 Q4 定码）、泛型类型别名体定义处豁免；核对保留 §1.7.1 标题行的 `台账 D126` 标注（属具体矩阵 `E0203` 与 `--allow-vnext` 行，与本提案正交）；
  - **附录 A `TraitDecl` 旁注（第 598 行附近）**：按 Q7-B′ 更新超 trait 子句说明——内建蓝图照旧放行，用户 `trait` 仅允许本提案放开的内建自动标记特征作超 trait，其余仍报 `E0105`；
- **`docs/design/specs/next/01_traits_and_generics.md`**：
  - **§1.1.1（第 55 行 & 第 59 行）**：按 Q7-B′ 更新第 55 行“用户代码不开放超 trait”表述为“用户代码仅允许内建自动标记作超 trait（Q7-B′），禁止用户 trait 与协议 trait 继承”；在第 59 行第 3 条“允许的成员”内建标记列表中补入 `Owned` / `Boxable`；
  - **§1.2（第 77 行）**：补入 `Owned` 与 `Boxable` 标记特征及归纳表，同步更新第 77 行超 trait 边界表述；
  - **§3.1 第 4 条（第 409 行）**：对齐 `fn boxed<T: Boxable>` 示例，删除“派生事实进入蓝图摘要”，写明定义处 `Boxable` 与层 2 实例化后复查的分工；
  - **§4.1 第 4 条（第 521 行）**：将“容器/引用内层视图与引用构造器直接嵌套”移出“推迟到实例化后检查”名单；明确保留 `T?` 外层、`ArenaStorable`、`TreeOnly`、`DomainBound`、`E0213`、`typeid<T>` 在两阶段名单内；
- **`docs/design/archive/v0.2-working-specs/proposals/builtin_traits_operators_and_preparsed_ast_proposal.md` 附录 C.3 `#18`**：拍板后在 `#18` 旁加注“对 `#18` 加内建自动标记例外（`P-33` Q7-B′，用户 2026-11-22 同意方向，随 `P-33` 拍板生效）”；
- **`docs/design/specs/core/02_ownership_and_borrowing.md` §1 第 28 行**：更新泛型形参描述，引用 `Owned`/`Boxable` 标记约束，并将“实例化后复检”对齐到 `next/01 §4.1` 第 4 条新口径（`core/02 §1` 第 32 行与 `core/03 §3.3` 第 131 行冲突另由 `G-32` 裁定同步处理）；
- **`docs/design/specs/core/01_types.md` §8**、**`core/03 §1.3`**、**`core/04 §5.1`**（移除引用构造器派生约束事实进 `.jnsum` 条目）；
- **`docs/design/specs/next/08_diagnostics_registry.md`**：更新 `E0515`、`E0305`、`E0513`；若 Q5-A 拍板，在 `E0343` 中**新增独立分句**明确“自动标记特征（`AUTO_MARKER_TRAITS`）无方法表，不可作 `dyn` 特征对象”（详见 §8 Q5 厘清说明），运行 `diag-sync`。

### 5.2 编译器（回应评审 C.6 #1–#3、C.3 #4）
- **`compiler/src/syntax/core_decl/index.ts:346`**（Q7-B′）：放宽超 trait `E0105` 判定，对用户 `trait` 仅放行本提案允许的内建自动标记特征（推荐仅 `Owned` / `Boxable`），`:` 右侧出现用户 trait、内建协议 trait（如 `Eq`）或约束别名照旧报 `E0105`（`w07`）；
- **`compiler/src/verify/bound_alias.ts`** 与 **`E40` 守卫 `bound_entry_guard.ts`**（Q7-B′）：超 trait 闭包在 `BASE_BUILTIN_INDEX.traitSupertraits` 之外新增“用户 trait 声明的标记超 trait”来源，同步更新第 161 行“唯一读取”注释与 `E40` 守卫口径；约束别名成员继续直接消费 `builtin-sync` 生成的 `AUTO_MARKER_TRAITS`；
- **`compiler/src/verify/predicates.ts`**：新增/暴露 `isOwnedType`（`¬isView`）与 `isBoxableType`（`¬isView ∧ ¬isRefCtor ∧ ¬isNullable`），与 `isView` 共用同一套结构递归（不建平行判定）；
- **`compiler/src/verify/decl_check/bounds.ts`**：
  - `satisfiesTrait` 增加 `Owned` 与 `Boxable` 分支，并**同批修复 `D231`**——补齐 `Send` / `Sync` / `SharedValue` / `UniqueMove` 四个自动标记分支，直接复用 `predicates.ts` 的 `send` / `sync` 与所有权分类判定（不建平行判定；支持具体类型、经 `bound_alias.ts` 展开的形参闭包、类型集逐候选与关联类型）；
  - `walkTypes` 检查 `RefType`（`heap`/`handle`/`borrow` 等）的泛型形参内层要求 `Boxable`（否则报 `E0515`），同时检查具名泛型类型（`Vec<T>`、`SlotBuf<T>`、`SlotPut<T>` 及用户 `struct Box<T: Boxable>`）的类型实参满足声明约束；**显式跳过 `TypeAliasDecl` 右侧模板体**（泛型别名定义处豁免，展开点全检）；
  - `checkGenericTypeArgs` 按 Q2-A 落实去重：对 `Vec`/`SlotBuf`/`SlotPut` 的具体视图实参抑制 `E0515`，由 `checkViewContainer` 唯一产出 `E0203`；
  - 若 Q5-A 拍板，在 `walkTypes` 的 `inDynTarget` 分支拦截 `AUTO_MARKER_TRAITS` 报 `E0343`（与现有 `ba !== undefined && inDynTarget` 同处）；
  - 保留 `expandTypeAlias` 与外层 `T?` 实例化点的 `E0305` 检查；
- **`compiler/src/verify/decl_check/decl_rules.ts`** / **`codes.ts`**：
  - `impl` 检查（Q7-B′）：对 `impl Tr for X` 校验 `X` 满足 `Tr` 声明的全部标记超 trait，不满足报 `E0515`（如 `impl Rep for str`）；
  - 确认 `E0513` 自动拦截 `impl Owned` / `impl Boxable`；补充 `E0515` 针对 `Owned`/`Boxable` 的定制原因、修复建议（`<T: Owned>`/`<T: Boxable>`/`trait Rep: Owned`）与约束别名组合提示；
- **`compiler/src/verify/ownership_checker.ts`**：修复 `checkViewContainer`（`:2546`–`:2575`）使其读取 `paramAnswer("isView")` / `Owned` / `Boxable` 约束，对已满足约束的类型形参放行，不再一刀切按 `viewParams` 误报 `E0203`（同时根治 `p04` 独立缺陷）；
- **`compiler/src/verify/decl_check/check.ts`**（`NewExpr`）：确保无显式类型标注的 `new heap own x` / `new handle own x`（`x: T`）同样在定义处检查 `T: Boxable`。

### 5.3 存量语料迁移、新增语料与台账处置（回应评审 C.3 #3、C.6 #1–#3）
- **存量改写（5 个文件，详见 §2 宽口径清单）**：
  - `compiler/tests/spec_corpus/E0305/E0305-{N1,N2,P1,P2}.jn`（4 个）：迁为泛型类型别名形态保留 `E0305` 覆盖，并把 `struct Box<T: Boxable>` 对应正反例补入 `E0515/`；
  - `compiler/tests/spec_corpus/E0517/E0517-N4.jn`（1 个）：`impl<T> W<Vec<T>>` → `impl<T: Owned> W<Vec<T>>`；
- **零改动保活清单（33 个文件，验收回归必查）**：
  - `T?` 位置（13 个）：`library/std/mem/mod.{jni,jn}`、`E0305-{N3,N12,N13,N14}`、`W0304-P6`、`E0345-{P42,P44,P77,N104,N252}`、`E0347-N39`；
  - 泛型类型别名（19 个）：`E0305-{N10,N11}`、`E0515-P24`、`E0345-{N81..N85,P31..P33}`（16 个文件）；
  - 类型集自动满足（1 个）：`E0349-P5`；
- **新增语料**：
  - 覆盖 §4 表 1～18 全部正反例 + 五维探针（本地、成员导入、模块限定、跨包同名、纯 `.jni` 蓝图）+ `p14_box_str_uaf` 绕检运行级验证；
  - **Q7-B′ 语料**：正例（`trait Rep: Owned` 签名与默认体用 `Vec<Self>`、`<T: Rep>` 调用方免写）+ 反例（`impl Rep for str` 报 `E0515`、`trait Rep: A` / `trait Rep: Eq` 报 `E0105`）；
  - **约束别名组合语料**（C.6 #2）：`type Key = Owned + Eq + Hash`、`type RepOwned = Rep + Owned`；
  - **`D231` 同批修复语料**（C.6 #3）：`Send` / `Sync` / `SharedValue` / `UniqueMove` 的正反例，覆盖具体类型、类型形参约束闭包、类型集逐候选；
  - **Q5-A 语料**（若拍板）：`dyn Owned` / `dyn Boxable` / `dyn Send` 报 `E0343`（对照 `dyn Eq` / `dyn Sh` 合法）；
- **台账处置（[`docs/ledger/compiler.md`](../../../../ledger/compiler.md)）**：
  - **关闭 `D125`**（由 `P-33` 废除引用构造器隐式派生事实）；
  - **关闭 `D128`**（**明确记录：由 `P-33` 取代 2026-11-16 用户对 `D128` 的裁定 A**，改为定义处要求 `T: Boxable`）；
  - **同批关闭 `D231`**（`Send`/`Sync`/`SharedValue`/`UniqueMove` 在 `satisfiesTrait` 中补齐结构归纳分支）；
  - **更新并继续开放 `D127`**（范围收窄为“两阶段良构谓词与外层 `T?` 的实例化后函数体复查”，承接 `r06` 与 `r12`，**不随 `P-33` 关闭**）；
  - **保持开放 `D232`**（`T?` 实例化点代入 `handle?`（`v01`）与 `dyn?`（`v02`）漏报，**不随 `P-33` 关闭**）。

---

## 6. 实施拆分与排期

本提案改动边界收敛（零文法变动、零新诊断码、复用 `P-31`/`P-32` 现成基础设施），**无需拆多片**，拍板后开**单个编排切片 `T-YYYYMMDD-p33-owned-boxable`**（`step0_required: true`，放进 Wave 0 第 2 编码单，排在 `S2.3 Arena` 之前，并同批修复 `D231`）：
- 第 0 步：核对全仓 `satisfiesTrait`（含 `D231`）/ `walkTypes` / `checkViewContainer` / `bound_alias.ts` & `E40` / `core_decl/index.ts:346` / `builtin-sync` / 条件 `impl` 触点与 `impact-predict`；
- 实施：真值源 `.jni`（含条件 `impl`）+ `builtin-sync` + `diag-sync` + 编译器 + 5 处存量迁移 + 新增正反例与撤回变异；
- 验收：`regress --full`（40/40）、`--catalog`、33 个零改动保活核验、留出五维探针与新种子 Fuzz。

---

## 7. 回测清单反查（[`regression_catalog.md`](../../../specs/tests/regression_catalog.md) §2）

| 触及规范位置 | 须回测公理 | 须回测套件 |
| :--- | :--- | :--- |
| `next/00 §1.7.1 / 附录 A TraitDecl` | `A4`、`A6`、`A12` | `E1`、`E14`、`E15`、`E16`（`E0105`/`E0304`/`E0305`/`E0515`）、`E27`、`E28` |
| `next/01 §1.1 / §1.1.1 / §1.2 / §3.1 / §4.1`（标记特征、超 trait、约束别名与两阶段谓词） | `A4`、`A12`、`A14`（含 K5 J9、J14） | `E9`、`E14`、`E16`（`E0343`/`E0513`/`E0515`）、`E25`、`E29`、`E40` |
| `core/02 §1`、`core/03 §1.3`（泛型形参与容器视图禁令） | `A4`、`A6` | `E14`、`E16`（`E0203`）、`E27`、`E32` |
| `core/04 §5.1`（删隐式派生事实条目） | `A14` | `E14`、`E15`、`E25` |
| `next/08`、`next/10`（诊断与内建真值源） | `A1`、`A4`、`A12` | `E2`、`E11`、`E26` |

---

## 8. 待裁定项汇总（经独立核对后一次呈报用户拍板）

> **前置方向与裁定替换确认**：拍板本提案即确认——① 采纳方案 α（层 1 定义处 `Owned` + `Boxable: Owned` 闭环，层 2 维持两阶段复查并将 `D127` 收窄继续开放、`D232` 继续开放）；② **取代 2026-11-16 用户对 `D128` 的裁定 A**；③ 采纳 B1 方案 (b)（`T?` 不要求标记特征）；④ **同批修复 `D231`**（补齐 `Send`/`Sync`/`SharedValue`/`UniqueMove` 的 `satisfiesTrait` 结构归纳分支）。

| # | 问题 | 候选方案 | 推荐 |
| :-: | :--- | :--- | :---: |
| **G-32** *(前置规范矛盾)* | **`core/02 §1` 第 32 行（视图不属于 `TrivialCopy`）vs `core/03 §3.3` 第 131 行（纯视图 `[]T`/`str` 是 `TrivialCopy`）以哪条为准？**（见 [`spec_gap_ledger.md`](../../../../ledger/spec_gap_ledger.md) `G-32`） | **A（推荐，对齐现行编译器 `r01`）**：以 `core/02 §1` 为准（视图与四特征正交，不属于 `TrivialCopy`，回改 `core/03 §3.3` 第 131 行表述；随之可将 `TrivialCopy: Owned` 并入 Q1-A）。<br>**B**：以 `core/03 §3.3` 为准（纯视图属于 `TrivialCopy`，改编译器放行 `r01`，且 `TrivialCopy` 不得蕴含 `Owned`）。 | **A** |
| **Q1** | **`Send` / `Sync` / `SharedValue` 是否自动蕴含 `Owned`？**（`TrivialCopy` 依 `G-32` 裁定同步决定；调用点由同批修复的 `D231` 打通） | **A（推荐）**：在 `library/builtin/marker.jni` 中为 `Send`、`Sync`、`SharedValue` 声明 `: Owned` 超 trait（经 `bound_alias.ts` 唯一入口自动闭合，与 `predicates.ts` 现有 `paramAnswer("isView")` 完全一致；若 `G-32` 取 A 则同批加上 `TrivialCopy: Owned`）。<br>**B**：不设超 trait，仅保留 `Boxable: Owned`。 | **A** |
| **Q2** | **具体类型写成 `Vec<str>` / `SlotBuf<str>`（无泛型形参）时报什么码？** | **A（推荐）**：保留 `E0203_VIEW_STRUCT_ESCAPE`（与 `heap str` 对称，零改动既有 `E0203` 语料与 `E27`/`E28`）；去重落点定在 `checkGenericTypeArgs`（对内建容器的具体视图实参抑制 `E0515`，由 `checkViewContainer` 单一产出 `E0203`，零双报）。<br>**B**：`Vec<str>` 统一改为报 `E0515`，同步迁移既有 `E0203` 语料与矩阵预期。 | **A** |
| **Q3** | **`shared(mode) T`（`v0.4` 延迟特性）允许 `T?`（锁保护可空槽），如何与 `Boxable` 衔接？** | **A（推荐）**：本提案锁定 `Boxable` 服务 `heap` / `handle(own)` / `handle` / `borrow` / `gc` / `arena` 六族；`shared(mode) T` 继续受 `E0109` 门禁保护，待 `v0.4` 放开时单独按 `Send`/`Sync` + 非引用构造器校验（保留 `shared(mutex) i64?` 表达力）。<br>**B**：同步禁止 `shared(mode) T?`，全引用构造器统一要求 `Boxable`。 | **A** |
| **Q4** *(合并 C.2 N1)* | **所有“实例化后才出现的组合违例”（含泛型别名展开撞视图 `HB<str>`，以及层 2 `T?` 代入产生的 `handle?` / `dyn?`）统一报什么码？**（`arena?` 随 `S2.3` 对齐） | **A1（推荐）**：全部实例化后组合违例（别名展开 `HB<str>`/`HB<S?>`/`HB<heap U>`/`Opt<borrow S>` 与 `T?` 代入 `borrow?`/`handle?`/`dyn?`）统一用 **`E0305`** 一码收口（注：`v01` `handle?` 与 `v02` `dyn?` 的实现修复归 `D232`，按本项裁定定码）。<br>**B**：按源码具体类型原码分报（`HB<str>` 报 `E0203`、`handle?` 报 `E0301`、`dyn?` 报 `E0302`，仅直接嵌套与 `borrow?` 报 `E0305`）。 | **A1（统一 `E0305`）** |
| **Q5** *(厘清 C.3 #4)* | **是否新增独立规则禁止全部 `AUTO_MARKER_TRAITS` 用作 `dyn` 特征对象（如 `dyn Owned`、`dyn Boxable`、`dyn Send`）？**<br>*核查厘清*：实查 `bounds.ts:835-870` 与 `next/08` 第 121 行，现行 `E0343` 的 `dyn` 禁令仅针对**约束别名**（`P-32 #5A`），`D224` 仅禁裸 trait 名进值位而不禁 `dyn Trait`（故 `v03` `dyn Eq`、`v04` `dyn Sh`、`r10` `dyn Send` 均零诊断）。本项确属**新增规则**，非现行规范与编译器不一致。 | **A（推荐）**：在本提案中**新增明确规则**禁止全部 `AUTO_MARKER_TRAITS`（`Owned`/`Boxable`/`TrivialCopy`/`SharedValue`/`UniqueMove`/`Send`/`Sync`）用作 `dyn` 特征对象；在 `next/08` `E0343` 中新增独立分句，于 `bounds.ts` `inDynTarget` 拦截并补齐正反例语料。<br>**B**：本提案暂不拦截 `dyn <AutoMarker>`，另行登记台账择期处理。 | **A** |
| **Q6** *(与 Q7 联动呈报)* | **是否采纳“签名良构蕴含约束”**（例如 `fn sum<T: Add>(v: Vec<T>)` 是否因签名出现 `Vec<T>` 而自动蕴含 `T: Owned`，免写 `T: Owned + Add`）？<br>*与 Q7 组合说明*：**Q6-A + Q7-B′（推荐组合）** 高度一致——函数与用户 `trait` 均把约束显式写在声明头上（`<T: Owned>` / `trait Rep: Owned`），零隐含推导；常用调用方组合样板可用约束别名（`type Key = Owned + Eq + Hash`）缩减。 | **A（推荐，先严后松）**：**不隐式推导**，全部约束在 `<T: ...>` 上显式写出（签名与函数体完全对称、零隐含规则；日后若需放宽为 B 属 100% 向后兼容）。<br>**B**：仅从**签名**中出现的良构类型（`Vec<T>` / `heap T` 等）自动蕴含对应 `Owned` / `Boxable` 约束（保持 `.jni` 独立性、减少样板，但存在签名免标而函数体须标的不对称）。 | **A** |
| **Q7** *(与 Q6 联动，回应 C.2 N2 & C.6 #1)* | **用户 `trait` 中 `Self` 出现在 `Vec<Self>` / `heap Self`（如 `r08` `trait Rep { fn all(self) -> Vec<Self> }`，含默认方法体）如何约束？**（注：已按 C.6 #1 删除原隐式方案 Q7-A） | **B′（推荐；用户 2026-11-22 已同意此推荐方向）**：对 `P-31 #18` 加**内建自动标记例外**——用户 `trait` 超 trait 子句只允许写内建自动标记（`trait Rep: Owned`、`trait Store: Boxable`，允许 `+` 组合；`:` 右侧出现用户 trait、`Eq` 或约束别名仍报 `E0105`）；`impl Rep for X` 校验 `X` 满足标记（否则报 `E0515`）；`<T: Rep>` 经闭包推出 `T: Owned`，签名与默认方法体均成立。<br>• *附子项（推荐先开两项）*：本提案超 trait 白名单仅先放开 **`Owned` / `Boxable`**（`Send`/`Sync`/`TrivialCopy`/`SharedValue`/`UniqueMove` 待有需求再议）。<br>**C（备选）**：不放宽 `#18`；`impl` 处检查，调用方须显式写 `<T: Rep + Owned>`（默认方法体仍受限；约束别名因 `P-32 #4A` 禁泛型形参不能替代默认体约束）。 | **B′** *(仅先开 `Owned`/`Boxable`)* |
| **Q8** *(回应 A.4 #1 & C.4)* | **“非视图（`¬IsView`）”标记特征的命名取哪一个？**（`borrow U`、锁守卫满足该特征，`Owned` 易与 `own` / `OwnedHandle` / `UniqueMove` 混淆） | **A（`NonView`，推荐）**：直白精确对应 `¬IsView`，`borrow U: NonView` 与锁守卫均零反直觉，与 `own` / `OwnedHandle` 零混淆。<br>**B（`Owned`）**：贴近社区习惯，但存在 `borrow U: Owned` 的术语张力。<br>**C（`Storable`）**：强调“可存入容器”，简洁但需区分 `ArenaStorable`。 | **A（`NonView`）** |

---

## 9. 增补：`ArenaStorable` 标记特征（v2，2026-11-23 已拍板，待随 `S2.3-1` 落地）

> **状态：** **已拍板（2026-11-23，见[附录 I](#附录-i9-v2-定点复核通过与拍板结论2026-11-23)）**：`v1`（`99fe73f1`）经独立评审（附录 G，`agy-code`）须修订 → `v2`（`bfd29c3c`）逐项处理（对账表见附录 H）→ 经 `agy-code` 定点复核通过 → 用户对 §9.8 A1～A5 拍板“全部按推荐”。本节是对 §1～§8（已拍板、已落地）的增补，不改动已拍板内容；随 `S2.3-1`（Arena 静态检查）同批落地（规范、真值源与编译器同批切换，不动 `S2.3-0` 交接单）。
> **作者：** `claude-acceptance`（2026-11-23，用户要求“在 P-33 里加一节”）。
> **实测基线：** `develop` = `3028aa88`。
> **前提：** 本节以 [P-07 §3.3](./compile_time_spin_and_syntax_tail_proposal.md)（2026-11-23 附录 J 确认整节合入，随 `S2.3-0` 先于 `S2.3-1` 进入规范卷）为准，尤其是 §3.3.3“裁撤冻结 `Vec`、非平凡对象”。

### 9.1 动机

1. **现状：`ArenaStorable` 只是编译器内部谓词，签名里写不出来。** 规范定义在 [next/04 §6.2](../specs/next/04_arena.md) 末段（结构归纳），编译器实现在 `compiler/src/verify/predicates.ts` 的 `arenaStorable`；`library/builtin/marker.jni` 没有这个名字。实测 `fn f<T: ArenaStorable>(x: T)` 报 `E0347_UNDECLARED_NAME`。
2. **泛型里依赖“实例化后复查”，而这套机制还有缺口。** [next/01 §4.1](../specs/next/01_traits_and_generics.md) 第 4 条把 `ArenaStorable` 列为两阶段谓词：泛型定义处遇到无约束形参，`paramAnswer("arenaStorable")` 答“推迟”（只有约束含 `SharedValue` 时答“否”），留到实例化后检查。函数体内的实例化后复查正是 P-33 层 2 留给 `D127` 的部分，至今未实现。`S2.3-1` 放开 Arena 门禁后，泛型函数体里把 `T` 分配进 Arena 的写法会漏检。
3. **漏检的后果是 L0 问题。** Arena 整块释放、不逐个析构（next/04 §2）。不满足 `ArenaStorable` 的值（`String`、`Vec<U>`、`heap U`、主柄 `handle(own) U`、强 `gc U` 等）进了 Arena，会泄漏所拥有的资源，或在域销毁后留下悬空的 `gc` 引用。
4. **与 P-33 同一思路。** `NonView` / `Boxable` 把“能否装进容器 / 引用构造器”写成签名约束、在定义处检查；`ArenaStorable` 是同一类问题，照搬即可。

### 9.2 声明与判定

在 `library/builtin/marker.jni` 新增内建自动标记特征：

```jenny_decl
@builtin(marker_trait, auto_derive = "true")
pub trait ArenaStorable: TrivialCopy {}
```

- **超 trait 取 `TrivialCopy`（附录 G B2）：** P-07 §3.3.3 规定裁撤冻结 `Vec` 后 `ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`。`marker.jni` 已有 `TrivialCopy: NonView`，所以声明 `ArenaStorable: TrivialCopy`，经 `bound_alias.ts` 的内建超 trait 闭包同时得到 `TrivialCopy` 与 `NonView`。这样泛型体里对 `T: ArenaStorable` 的值按位复制（`alloc_slice_fill(n, x)`、`s[i]` 读取、`new arena(a)` 分配）不会被 next/01 §4.1 K1 的保守假设（`UniqueMove ∧ NeedsDrop`）误报 `E0211`；`paramAnswer` 中依赖 `TrivialCopy` 的 `needsDrop`、`mayContainStrongGc`、`treeOnly` 也随之答“否”。反方向不成立：`raw U`、`void`、`never` 是 `TrivialCopy` 但不满足 `ArenaStorable`。
- **判定（附录 G B1，对齐 P-07 §3.3.3）：** 直接复用 `predicates.ts` 的 `arenaStorable` 结构归纳，不建平行判定。
  - **基例：** 标量、`literal`、`arena U`、`arena str`、`arena []U`、`arena(mut) []U`、弱柄 `handle U`、`gc(weak) U`、内建具名错误；
  - **按成员递归：** struct / enum / 元组 / 定长数组 / `T?` / `T ! E` / `Range<T>` / `RangeInclusive<T>` / `SlotPut<T>`，当且仅当全部成员满足；
  - **不满足：** `Vec<U>`（`NeedsDrop`，P-07 §3.3.3 裁撤冻结 `Vec`，报 `E0327`）、视图（`literal` 除外）、`String`、`heap`、`borrow`、`shared`、强 `gc`、主柄 `handle(own) U`、`raw U`、`void`、`never`、自定义 `drop` 的类型。
  - 落地时随 P-07 §3.3.5 一起删除 `predicates.ts` 的 `FROZEN_STORABLE`，并翻转 `compiler/tests/predicates/run_tests.ts` 中 `Vec<i64>` 的断言。
- **形参判定（附录 G M1 第 2 条）：** `paramAnswer("arenaStorable")` 改为：约束闭包含 `ArenaStorable` 答“是”，否则答“否”（不再答“推迟”）。`bounds.ts` 的 `evalAutoMarker` 以 `!== "no"` 判满足，所以无约束形参必须答“否”才会在定义处报缺约束。`compiler/tests/predicates/run_tests.ts` 中无约束 `T` 的 `arenaStorable` 预期同步改为 `"no"`。
- **与其他标记的关系：** 不蕴含 `Boxable`（`arena U`、弱柄、`gc(weak) U` 满足 `ArenaStorable` 但本身是引用构造器）；与 `SharedValue` 互斥。
- **用户不能手写 `impl`**（`E0513`），**不能作 `dyn`**（P-33 Q5 规则，`E0343`）。
- **ABI 与字典（附录 G Minor 2）：** `ArenaStorable` 没有方法表，不改动 `JnTypeDict` 布局，不增加 `JnWitnessDict` 形参（同 §3.6 对 `NonView` / `Boxable` 的说明）。

### 9.3 约束落点与诊断口径

| 位置 | 对 `T` 的要求 | 说明 |
| :--- | :--- | :--- |
| `arena T` / `arena(mut) T` / `arena('a) T` 类型，含 `new arena(a) T` 的 `T` | `Boxable + ArenaStorable` | `Boxable`：引用构造器直接内层不得为视图、引用构造器或 `T?`；`ArenaStorable`：对象随 Arena 整块释放 |
| `arena []T` / `arena(mut) []T` / `arena('a) []T` 的元素 `T` | `ArenaStorable` | **`arena` 后接切片时不查 `Boxable`、不报 `E0203`**，转而检查元素（附录 G M1 第 1 条）：现行 `bounds.ts` 的 `checkRefCtorInnerBoxable` 与 `type_utils.ts` 的 `nestedRefAfterSubst` 只豁免了 `arena str`，要补 `arena []T`。元素可以是 `arena U`、弱柄、`T?` |
| `BumpArena` 内建泛型方法（`alloc_slice`、`alloc_slice_fill`、`alloc_slice_mut`、`empty_slice` 等，蓝图由 `S2.3-0` 新建） | 签名写 `<T: ArenaStorable>` | 调用点按签名校验 |
| 泛型形参 `T` | 约束闭包含 `ArenaStorable`（及位置要求的 `Boxable`） | 无约束形参在定义处报缺约束；类型集逐候选判定；关联类型写 `type Item: ArenaStorable` |
| 泛型类型别名体 | 定义处豁免 | `bounds.ts` 的 `inGenericAliasBody` 豁免名单从 `NonView` / `Boxable` 扩到 `ArenaStorable`；展开点按替换后的类型检查（见下） |

**诊断口径（附录 G M1 第 3、4 条）：**
1. **泛型情形报 `E0515`：** 定义处缺约束、调用点泛型实参（含推断）不满足，报 `E0515_TRAIT_BOUND_UNSATISFIED`，消息点名原因（需要析构 / 含强 `gc` / 是视图 / 是主柄 / 是 `Vec`），给出改写建议。同一个 `arena T` 同时缺 `Boxable` 与 `ArenaStorable` 时**合并报一条**，提示补 `<T: Boxable + ArenaStorable>`（可用约束别名 `type ArenaObj = Boxable + ArenaStorable`）。
2. **具体类型维持 `E0327_ARENA_TYPE_NOT_STORABLE`：** 源码写出的具体类型不满足，包括 `BumpArena` 泛型方法的类型实参是具体类型时（如 `a.alloc_slice_fill(n, s)`，`s: String`），报 `E0327`，不报 `E0515`。同一语句里同一个具体类型已在类型标注处报过 `E0327` 时，调用点不再重复报：`val s: arena []String = a.empty_slice()` 只在标注处报一条。
3. **与组合矩阵的优先级：** `arena (heap U)`、`arena (i64?)`、`arena dyn Tr` 已报 `E0304` 时，不再叠报 `E0327` / `E0515`。具体 `arena []str` 按 P-07 §3.3.2 报 `E0327`，不报 `E0203`。
4. **泛型别名展开：**

   | 写法 | 报码 |
   | :--- | :--- |
   | `type AP<T> = arena T`，展开 `AP<String>` | `E0327`（具体类型不满足 `ArenaStorable`） |
   | 展开 `AP<str>`、`AP<heap U>`、`AP<i64?>` | `E0305`（组合矩阵，附录 F Q4-A1） |
   | `type AS<T> = arena []T`，展开 `AS<String>`、`AS<str>` | `E0327` |
   | 泛型函数体内写 `AP<U>`，`U` 无约束 | `E0515` |

### 9.4 对两阶段名单与 `D127` 的影响

- next/01 §4.1 第 4 条把 `ArenaStorable` 移出“推迟到实例化后检查”的名单；next/04 §6.2 末段“泛型实例化后再检查一次”改为“泛型形参经 `ArenaStorable` 约束在定义处检查”。
- `D127` 的范围再缩小一项（剩 `TreeOnly`、`DomainBound`、`E0213`、`typeid<T>` 与外层 `T?`），在台账 `D127` 状态列追加说明。

### 9.5 L0 纸面推演

**目标：** 通过 `check` 的程序不能经泛型把不满足 `ArenaStorable` 的值放进 Arena（作为 `arena T` 的对象，或 `arena []T` 的元素）。

沿用 P-33 §3.5 层 1 的路径逐条闭合：

1. **泛型结构体 / 枚举字段**（`struct Node<T: …> { p: arena T }`、`{ s: arena []T }`）：定义处 `walkTypes` 对 `arena T` 要求 `Boxable + ArenaStorable`、对 `arena []T` 要求 `ArenaStorable`，缺约束报 `E0515`；实例化点 `checkGenericTypeArgs` 按声明约束校验实参。
2. **泛型函数 / 方法 / trait 默认体**：签名与函数体内的类型位置、`new arena(a)` 表达式、`BumpArena` 泛型方法调用都在定义处检查；调用方逐跳按被调签名校验。约束由签名逐跳传递，不需要函数体复查。
3. **泛型 `impl` 与关联类型**：`impl` 目标与方法体同样在定义处检查；关联类型出现在 `arena A.Item` 时要求 trait 声明 `type Item: ArenaStorable`，实现方绑定的类型由 `D222` 关联类型约束检查。
4. **用户 trait 中的 `Self`**：若 A4 取 A，`trait Node: ArenaStorable` 使 `Self: ArenaStorable`（经闭包也得 `TrivialCopy`、`NonView`），`impl Node for X` 在 `impl` 处校验 `X`。
5. **泛型类型别名**：别名体定义处豁免，展开点按替换后的类型检查（9.3 第 4 条表）。
6. **泛型函数作值**：作值点绑定类型实参后照常校验约束。
7. **`arena []T` 元素路径**（新增）：`a.alloc_slice*` / `a.empty_slice` 的签名约束 `<T: ArenaStorable>`，以及 `arena []T` 类型位置的元素检查，两处都不依赖实例化后复查。

**与层 2 的边界（附录 G Minor 3）：** `T: ArenaStorable` 可以实例化为无品牌 `arena U` 或弱柄 `handle U`。泛型里写 `T?`（或 `arena [](T?)`）代入它们时会得到 `arena? U`（`E0331`）或 `handle? U`（`E0301`），这属于外层 `T?` 的实例化违例，仍归层 2（`E0305` / `D232`，`arena?` 随 `S2.3` 对齐，附录 F Q4），不是 `ArenaStorable` 的职责。

**结论：** 七条路径全部在定义处或调用点按签名闭合，具体类型由 `E0327` 兜底。

### 9.6 正反例（落地后期望；现状均被 `E0109` 门禁拦住）

| # | 场景 | 落地后期望 |
| :-: | :--- | :--- |
| 1 | 泛型函数把 `T` 分配为 `arena T`，签名只写 `<T>` | 定义处报一条 `E0515`，提示补 `<T: Boxable + ArenaStorable>` |
| 2 | 补齐约束后，以 `i64`、具名 `struct Pair { a: i64, b: arena U }` 调用（附录 G M2） | 零诊断，`jrt` 真执行并断言值 |
| 3 | 同上，以弱柄 `handle U` 调用 | 调用点报 `E0515`（弱柄是引用构造器，不满足 `Boxable`）；包进具名 `struct` 后可以 |
| 4 | 只要求 `<T: ArenaStorable>` 的切片 API（`a.alloc_slice_fill(n, h)`，`h: handle U`） | 零诊断（元素不要求 `Boxable`） |
| 5 | 以 `String`、`Vec<i64>`、主柄、`heap U`、强 `gc U` 调用第 2 行的泛型函数 | 调用点报 `E0515`，消息点名原因 |
| 6 | 具体类型：`new arena(a)` 一个含 `String` 字段的结构体；`val s: arena []String = a.empty_slice()` | 维持 `E0327`，各只报一条，不叠报 `E0515` |
| 7 | `<T: Int>` 类型集形参分配进 Arena | 零诊断（候选全员满足） |
| 8 | `<T: TrivialCopy>` 形参分配进 Arena | 报 `E0515`（`TrivialCopy` 不蕴含 `ArenaStorable`） |
| 9 | `<T: ArenaStorable>` 形参在泛型体内按值复制（`val y = x`、`a.alloc_slice_fill(n, x)`） | 零诊断（经超 trait 得到 `TrivialCopy`，不报 `E0211`） |
| 10 | `impl ArenaStorable for S {}` / `dyn ArenaStorable` | `E0513` / `E0343` |
| 11 | 只给 `.jni` 的 `pub fn put<T: Boxable + ArenaStorable>(…)`，调用方传 `String` | 调用点报 `E0515`（纯 `.jni` 可验） |
| 12 | `arena [](arena U)`、`arena [](i64?)` | 合法 |
| 13 | 别名展开：`AP<String>`、`AP<str>`、`AS<String>`、体内 `AP<U>` | 依次 `E0327`、`E0305`、`E0327`、`E0515` |

### 9.7 落地触点（附录 G M3）

- **真值源：** `marker.jni` 新增 `ArenaStorable: TrivialCopy`；`S2.3-0` 新建的 Arena 内建蓝图给泛型方法加 `<T: ArenaStorable>`；跑 `builtin-sync`。
- **解析器（A4 取 A 时）：** `compiler/src/syntax/core_decl/index.ts` 的 `USER_ALLOWED_SUPERTRAIT_MARKERS` 加入 `ArenaStorable`，同步 `E0105` 提示文案。
- **检查器：**
  - `verify/predicates.ts`：`paramAnswer("arenaStorable")` 看约束闭包；删除 `FROZEN_STORABLE`（与 P-07 §3.3.5 同一触点）；
  - `verify/decl_check/bounds.ts`：`evalAutoMarker` 增加 `ArenaStorable` 分支（`satisfiesTrait` 已按 `AUTO_MARKER_TRAITS` 自动分发）；`autoMarkerFailMsg` 补原因文案；`inGenericAliasBody` 豁免扩到 `ArenaStorable`；`checkRefCtorInnerBoxable` 对 `arena` 后接切片的豁免与元素检查；
  - `verify/decl_check/type_utils.ts`：`nestedRefAfterSubst` 豁免 `arena []T`；
  - `verify/decl_check/check.ts`：`new arena` 表达式的约束检查；
  - `verify/decl_check/codes.ts`：`E0343`、`E0513`、`E0515` 的修复提示；
  - 9.3 诊断口径中的去重规则。
- **规范卷：** next/00 §1.7.1 第 3 条（`arena` 族内层要求）；next/01 §1.1 / §1.1.1（标记特征清单与用户超 trait 白名单）、§1.2、§4.1 第 4 条（移出两阶段名单）、§4.3 谓词表注明“可作约束”；next/04 §6.2 末段；next/08 `E0327`、`E0343`（自动标记由 7 项变为 8 项）、`E0513`、`E0515`；next/10 标记特征清单与 `BumpArena` 方法签名；P-31 附录 C.3 #18 注记（A4 取 A 时）。
- **测试与语料：** `compiler/tests/predicates/run_tests.ts` 两处预期翻转；9.6 全部正反例 + 五维探针；现有 `E0327-N1` / `P1` 结果不变。
- **台账：** `D127` 状态追加“`ArenaStorable` 移出，范围再缩小”。

### 9.8 待裁定

| # | 问题 | 候选 | 推荐 |
| :-: | :--- | :--- | :---: |
| **A1** | 是否把 `ArenaStorable` 做成内建自动标记特征（`ArenaStorable: TrivialCopy`），取代泛型下的两阶段检查 | A：采纳；B：维持两阶段，先修 `D127` 的对应部分 | **A** |
| **A2** | `arena T` 的内层要求 | A：`Boxable + ArenaStorable` 分别检查、同位置双缺合并报一条（本节写法）；B：另定义组合标记 | **A** |
| **A3** | 诊断码口径 | A：泛型情形报 `E0515`，具体类型（含 `BumpArena` 泛型方法的具体实参）维持 `E0327`，按 9.3 去重；B：一律 `E0327` | **A** |
| **A4** | P-33 Q7-B′ 的用户超 trait 白名单是否加入 `ArenaStorable`（允许写 `trait Node: ArenaStorable`） | A：加入；B：不加入 | **A** |
| **A5** | 实施时机 | A：随 `S2.3-1` 同批（规范与编译器一起切换）；B：`S2.3-1` 之前单独一单 | **A** |

---

## 附录 A：独立评审（`claude-acceptance`，2026-11-22）

对象：`v1`（提交 `a6591e58`）。实测编译器为 `a6591e58`，与提案基线 `16ab9c22` 的编译器相同。评审探针与输出见 [`docs/tests/2026-11-22_p33_review_probes/`](../../../../tests/2026-11-22_p33_review_probes/results.txt)。

### A.1 复测与核对

- 提案的 14 个探针全部复跑，诊断码、退出码与 `results.txt` 一致；`p14_box_str_uaf` 的 `run` 仍报 `[UAF]`。§1.1 第 1、2 条现状属实。
- `.jnsum`：`compiler/src/` 里只有 `module/package.ts` 第 14 行的注释提到它，没有读写实现。§1.1 第 3 条属实。
- 路线 α 依赖的基础设施确实存在。现行 `E0515` 在定义处已覆盖以下位置：泛型结构体字段（`r03`）、函数体局部类型标注（`r04`）、推断出的方法调用实参（`r05`）、泛型调用转发（`r11`）。关联类型约束 `type Out: Eq` 也能解析（`r09`）。“定义处检查 + 逐跳按签名传递”在机制上可行。
- 方向认可：把“不得为视图 / 不得作为引用构造器内层”写进签名，比 `D125` 的隐式派生更符合 `.jni` 先行的工作流。下面的问题都是**覆盖面与断言准确性**的问题，不否定方向。

### A.2 Blocker

**B1：`T?` 这一维没有任何约束承接，收窄 `E0305` 后会重新漏报；§3.5 “不可能构造出 `borrow? U`” 不成立。**

- `Owned` / `Boxable` 只管 `Vec<T>` 和 `heap T` 这类“引用构造器 / 容器的内层”，管不到“`T` 出现在 `?` 下面”。`T := borrow S` 时，`T?` 代入后是 `borrow? S`（next/00 §1.7.1 第 1 条 `P20-R6` 明令禁止）。同理，`T := handle S` 时代入后是 `handle? S`（应报 `E0301`）。
- 现行语料靠实例化点的 `E0305` 拦截这类情况，而且它们**都不是别名**：`E0305-N3`（结构体字段 `T?`）、`N12`（显式实参）、`N13`（推断实参，返回 `T?`）、`N14`（方法显式实参）。§3.4 第 3 条把 `E0305` “收窄至泛型类型别名展开”，§5.3 也只迁移 `N1`/`N2`/`P1`/`P2`，这四条会失去规则依据。
- 函数体里的同类问题现状就漏报，提案没有覆盖：`r06` 中 `fn g<T>(own x: T) { val y: T? = null }` 以 `g<borrow S>` 调用，结果零错误（只有 `W0201`）。它与 `p02` 同属 `D127` 这一类，但 `Boxable` 关不掉。
- 涉及面不小：std 的 `mem.take<T>(mut dest: T?) -> T?`，以及 `W0304-P6`、`E0345-P42`、`E0345-P44` 等正例都写了泛型 `T?`。
- 要求：给出 `T?` 位置的方案，并说明它与“定义处全检”的关系。候选方案：
  - (a) 再加一个标记特征（如“可空可包”，排除 `borrow`、弱柄 `handle` 等），写 `T?` 时要求这个约束；
  - (b) 规定 `T?` 的外层 `?` 对 `borrow` / `handle` 实参在实例化点照报 `E0305`，并承认这一类仍需实例化后复查（函数体也要复查）；
  - (c) 别的方案。

  无论选哪种，都要同步修改 §3.4 第 3 条、§3.5 的目标陈述、§5.3 的迁移清单，以及 `D127` 的关闭口径。

**B2：“彻底废除 `D127` 体内二次复查 / 纯 `.jni` 即可 100% 验真”与 next/01 §4.1 现行的两阶段规则冲突，提案没有处理。**

- next/01 §4.1 “抽象形参判定层级”第 4 条明确规定以下类型良构谓词“涉及形参的部分推迟到实例化后检查”：`ArenaStorable`、`TreeOnly` 非树宿主禁令、`DomainBound`、构造器组合矩阵、`E0213`、`Send` / `Sync`、`typeid<T>` 的 `¬IsView`。本提案只把其中“组合矩阵 + 视图”这一项改成了定义处约束，其余各项仍然需要实例化后复查，函数体也不例外。
- 实测反例：`r12` 中 `struct H<T> { h: handle(own) T }` 以 `H<G>` 实例化，`G` 含 `borrow S` 字段，结果零诊断。句柄载荷是非树宿主（next/05 §5.3），按规范应报 `E0335`。
  - 按 §3.2，`G` 不是视图、不是引用构造器、也不可空，所以满足 `Boxable`。提案落地后 `struct H<T: Boxable>` 照样放行 `H<G>`；写成 `fn save<T: Boxable>(own x: T)`，在体内对 `x` 做 `new handle` 也一样。
  - 这类问题仍然需要“实例化后复查，含函数体”这套机制，而这正是 `D127` 要建的。
- 要求（二选一，写清楚）：
  - **方案 1：缩小目标。** 本提案只关闭“视图 + 引用构造器嵌套”两类；`D127` 改写为“其余良构谓词的实例化后函数体复查”继续开放，不关闭；§3.5 的结论和 §1.1 第 3 条的“纯 `.jni` 100% 验真”相应降级。
  - **方案 2：扩大范围。** 同批给 `TreeOnly` / `ArenaStorable` / `DomainBound` 也设计签名级约束（例如 `OwnedHandle<T: Boxable + ¬TreeOnly>` 一类的表达），并改写 next/01 §4.1 第 4 条。
- 不论选哪个，§5.1 都要把 **next/01 §4.1 第 4 条**（构造器组合矩阵从“推迟到实例化”名单中移出）列为触点。§2 表中 `S2.3 ArenaStorable` “无缝并入”目前也没有设计，应改为待办。

### A.3 Major

**M1：Q1 推荐的 `TrivialCopy: Owned` 踩在一处现行规范矛盾上，须先登记、请用户裁定。**

- core/02 §1 第 32 行规定“视图与四特征正交”：视图不属于 `TrivialCopy`。core/03 §3.3 第 131 行（D10 / `P-25`）却写着“纯视图 `[]T` / `str`……都是 `TrivialCopy`”。
- 编译器按 core/02 实现：`r01` 中 `str` 不满足 `T: TrivialCopy`，报 `E0515`。但 `predicates.ts` 的 `paramAnswer` 有意**没有**让 `TrivialCopy` 排除视图（`arenaStorable` 分支的注释写着“TrivialCopy 仍可实例化为视图”）。
- §3.3 “任何视图都不是 `TrivialCopy`”的断言，以及 Q1-A 对 `TrivialCopy` 的处理，都依赖这处矛盾怎么裁定。
- 要求：
  - 按铁律 1 把这处矛盾登记为 B 级规范缺陷（台账），请用户裁定；
  - 在裁定前，Q1-A 只覆盖 `Send` / `Sync` / `SharedValue`。这三项与 `paramAnswer("isView")` 现有的判定一致。

**M2：用户 trait 写不出 `Self: Owned`，现有合法的 trait 签名会被误拒。**

- `r08`：`trait Rep { fn all(self) -> Vec<Self> }` 现在零诊断。提案落地后，`Self` 没有 `Owned` 约束，会在定义处报 `E0515`。而 P-31 `#18` 不允许用户代码声明超 trait，作者没有办法补上这个约束。
- 要求：给出 `Self` 的处理方案（例如允许用户 trait 以内建标记作超 trait，或规定 `Self` 在签名里出现于 `Vec<Self>` / `heap Self` 时，视为 `impl` 侧的义务，在 `impl` 处检查）。同时把 next/01 §1.1 / P-31 `#18` 列为触点，并加入待裁定项。

**M3：存量影响统计不准，泛型别名的处理没有写清。**

- 用宽口径重扫（`library/std`、`benchmarks/seed_10`、`spec_corpus` 中的泛型声明，形参落在 `Vec` / `SlotBuf` / `SlotPut` / 引用构造器 / `?` / `Self` 下），受影响的远不止 5 个文件：
  - `E0305-N3`、`N10`～`N14`（`T?` 与别名）；
  - `E0345-N81`～`N85`、`E0345-P31`～`P33` 的跨模块 `pub type V<T> = Vec<T>`（共 16 个文件）；
  - std 的 `mem.take`（`T?`，见 B1）。
- 别名是否受 §3.4 / §5.2 “`walkTypes` 检查具名泛型类型实参满足声明约束”的约束，提案没有写明：
  - 如果受约束，`type V<T> = Vec<T>` 会在定义处报 `E0515`，16 个正例被破坏；
  - 如果不受约束（按路径 4 只在展开点检查），要在规则里写明“别名体豁免定义处约束检查”，并说明别名形参能不能写 `<T: Owned>`。
- 要求：重做影响清单（列出文件和处置方式），补上别名规则。§2 “历史迁移成本近乎为零”也要相应修正。

**M4：内建蓝图触点漏了条件实现，没有讨论“签名良构蕴含约束”。**

- 提案只改 `impl<T: Owned> Vec<T>`。但 `vec.jni` 还有 `impl<T> Default for Vec<T>`、`impl<T: Clone> Clone for Vec<T>`；`slots.jni` 还有 `impl<T: Eq> Eq for SlotPut<T>`、`Hash`、`Clone`；`domains.jni` 还有 `WeakHandle<T>` 的 `Eq`、`Default`、`Clone`。这些在新规则下也都要加 `Owned` / `Boxable`，否则内建蓝图自己就会违反规则。
- 更一般地，`fn sum<T: Add>(v: Vec<T>)` 之类的签名今后都要写成 `T: Owned + Add`。可选的减负方案是“签名良构蕴含约束”：形参类型 `Vec<T>` 出现在签名里，就视为声明了 `T: Owned`。这仍然只依赖签名，不破坏 `.jni` 独立性。是否采纳涉及 A 维度的取舍，建议作为新增待裁定项 Q6，交用户裁定。

### A.4 Minor

1. **`Owned` 的语义描述过宽。** §3.1 写的是“可安全存入……比局部栈帧更长寿的拥有型存储”，但 `borrow U`（guard）、锁守卫、`arena('a) U`、弱柄 `handle U` 都满足 `Owned`，它们的长寿存储另由 `TreeOnly`、`E0709` 等规则管。建议改为“非视图（`¬IsView`）；能否长期持有另由 …… 谓词裁定”。这个名字本身也容易和 `own` 形参模式、`OwnedHandle`、`UniqueMove` 混淆（`borrow U` 满足 `Owned` 尤其反直觉），建议在待裁定项里加一个命名选项（如 `NonView` / `Storable`）。
2. **§3.2 引用构造器行的说法与实测不符。** 该行说“`Vec<borrow U>` 由 `TreeOnly` 规则单独拦截（`E0335`）”，但 `r02` 的 `Vec<borrow S>` 零诊断。next/05 §5.3 列出的非树宿主不含 `Vec`，帧内局部容器本来就合法。请删掉这句或改为与规范一致。
3. **Q5 的前提与实测不符。** Q5 说“与现行 `TrivialCopy` / `Send` / `Sync` 相同，禁止 `dyn`”，但 `r10` 中 `fn f(x: dyn Send)` 零诊断，规范也没有找到对应条文。请改为“现行未拦截，本提案新增此规则”，并列出码和语料；或者把它另行登记为台账项。
4. **`p04` 的误拒是独立缺陷，不依赖 Q1。** `paramAnswer("isView")` 已经把 `Send` / `Sync` / `SharedValue` 视为排除视图；误报出在 `ownership_checker.checkViewContainer` 用 `viewParams` 一刀切，没有读约束。建议在正反例表第 4 行注明这一点。
5. **§3.2 自称“覆盖 Jenny 全部类型构造”，但漏了若干项：** `T ! E`、`Range<T>`、`void` / `never`、锁守卫 / 互斥体 / 通道端点 / `BumpArena` / `FiberScope`、`Self`。建议补行，或在表末写明“其余按 `predicates.ts` `isView` 判定”。
6. **Q2-A 要写明去重规则。** `vec.jni` 写成 `Vec<T: Owned>` 后，具体的 `Vec<str>` 会同时触发 `checkGenericTypeArgs` 的 `E0515` 和 `checkViewContainer` 的 `E0203`。请写明保留哪一个、由哪一处去重。
7. **推翻既有用户裁定要写明。** `D128` 在 2026-11-16 已由用户裁定取 A（“未约束 `T` 的 `heap T` 定义处放行，实例化点报 `E0305`”）。本提案的方向与它相反。拍板结论里应明确写“取代 2026-11-16 `D128` 裁定 A”，台账关闭理由也要对应。
8. **§5.1 的规范触点不全。** 除 B2 提到的 next/01 §4.1 第 4 条外，next/01 §3.1 第 4 条（第 409 行）、core/02 §1 第 28 行（泛型形参“实例化后复检”）都要随之改写；next/00 §1.7.1 的标题行“编译器待补，台账 `D126`”也要核对是否受影响。

### A.5 对待裁定项的意见

| # | 意见 |
| :-: | :--- |
| Q1 | `Send` / `Sync` / `SharedValue: Owned` 同意 A；`TrivialCopy` 等 M1 的矛盾裁定后再定 |
| Q2 | 同意 A，补上去重规则（A.4 第 6 条） |
| Q3 | 同意 A |
| Q4 | 同意 A1，但前提是 B1 先给出“非别名的 `T?`”方案；否则 `E0305` 的定位还没确定 |
| Q5 | 同意禁止，但前提改写为“新增规则”（A.4 第 3 条） |
| 新增 | Q6：是否采纳“签名良构蕴含约束”（M4）；Q7：用户 trait 中 `Self` 的约束方式（M2）；Q8：`Owned` 是否改名（A.4 第 1 条） |

### A.6 结论

- **本轮不通过，修订后复核。** 方向（签名显式约束，取代隐式派生）合理，可行性有实测支撑。
- 但 B1（`T?` 无承接）与 B2（其余两阶段谓词仍需体内复查）说明“一次性关闭 `D125` / `D127` / `D128`”和“纯 `.jni` 100% 验真”这两个核心承诺目前不成立。
- B1、B2、M1～M4 修订后附对账表，由验收线做定点复核，再把待裁定项一次交用户。

---

## 附录 B：`v2` 修订对账表（`agy-code`，2026-11-22）

对应附录 A 独立评审意见（`2 Blocker / 4 Major / 8 Minor` + `A.5` 待裁定项），逐项落实位置如下（附录 A 原文一字未改）：

| 评审项 | 级别 | 处置方案 | `v2` 落点 |
| :--- | :---: | :--- | :--- |
| **B1**（`T?` 无约束承接、`E0305-N3/N12-N14`、`r06`、`mem.take`） | Blocker | 采纳 **方案 (b)**：`T?` 不要求标记特征（零改动保活 `mem.take`、`W0304-P6`、`E0345-P42/P44`）；`E0305` 明确留用覆盖**两类**（无约束泛型别名展开 + 泛型外层 `T?` 实例化违例）；函数体内 `r06` 归入收窄后继续开放的 `D127` | §1.2 分层表、§2 宽口径清单、§3.4 第 3 条、§3.5 层 2 边界、§4 表 #17/#19、§5.3、§8 前置确认 |
| **B2**（`next/01 §4.1` 第 4 条两阶段谓词、`r12` `H<G>` `TreeOnly`、`D127` 关闭口径） | Blocker | 采纳 **方案 1（诚实收窄为两层模型）**：层 1（`P-33` 闭环视图存储与引用构造器直接内层，关闭 `D125`/`D128`）；层 2（`T?` 外层、`TreeOnly` `r12`、`ArenaStorable`、`DomainBound`、`E0213`、`typeid<T>` 保留在两阶段模型，**`D127` 收窄继续开放不关闭**）；删去“纯 `.jni` 100% 验真全部谓词”与“`S2.3 ArenaStorable` 无缝并入”（改为后续待办）；补列 `next/01 §4.1` 第 4 条触点 | 卷首、§1.2、§2 表、§3.4 第 3 条、§3.5、§4 表 #19、§5.1、§5.3、§8 |
| **M1**（`TrivialCopy` 与 `IsView` 跨卷矛盾） | Major | 按铁律 1 在 [`docs/ledger/spec_gap_ledger.md`](../../../../ledger/spec_gap_ledger.md) 登记 B 级规范缺陷 **`G-32`**（`core/02 §1` 第 32 行 vs `core/03 §3.3` 第 131 行，状态 `待裁定`）；**Q1-A 移除 `TrivialCopy`**，仅覆盖与 `paramAnswer("isView")` 一致的 `Send` / `Sync` / `SharedValue` | 卷首、§3.2、§3.3、§5.1、§8 `G-32` & Q1、`spec_gap_ledger.md` |
| **M2**（用户 `trait` `Self` 无法写超 trait，`r08`） | Major | 新增 **Q7**（推荐 **Q7-A**：严守 `P-31 #18`，`Vec<Self>`/`heap Self` 定义处放行并转为 `impl` 侧义务，`<T: Tr>` 继承；备选 Q7-B 局部放宽内建标记作用户超 trait）；补列 `next/01 §1.1` / `P-31 #18` 触点 | §3.2 `Self` 行、§3.5 路径 4、§4 表 #15、§5.1、§8 Q7 |
| **M3**（宽口径存量影响与泛型类型别名豁免规则） | Major | 补明**泛型类型别名体豁免定义处 `Owned`/`Boxable` 约束检查**（`walkTypes` 跳过 `TypeAliasDecl` 右侧模板体，展开点全检；别名无 `<T: Bound>` 语法）；重做 §2 宽口径五类影响表（5 处改写 + 9 处 `T?` 零改 + 18 处别名零改 + `std`/`seed_10` 零改） | §2 影响表、§3.2 别名行、§3.4 第 4 条、§3.5 路径 5、§4 表 #16、§5.2、§5.3 |
| **M4**（内建条件 `impl` 漏列 + “签名良构蕴含约束”） | Major | 补全 `vec.jni`（`Default`/`Clone`）、`slots.jni`（`SlotPut` 的 `Eq`/`Hash`/`Clone`）、`domains.jni`（`WeakHandle` 的 `Eq`/`Default`/`Clone`）全部条件 `impl` 触点；新增 **Q6** 讨论是否采纳“签名良构蕴含约束”（推荐 A 先严后松） | §3.4 第 1 条、§5.1、§8 Q6 |
| **A.4 #1**（`Owned` 语义描述过宽与命名张力） | Minor | 收窄语义为精确的 `¬IsView(T)`（长寿/非树宿主另由 `TreeOnly`/`DomainBound`/`E0709` 裁定）；新增 **Q8** 给出 `NonView` / `Owned` / `Storable` 命名选项并明示 `borrow U: Owned` 张力 | §3.1、§8 Q8 |
| **A.4 #2**（`Vec<borrow U>` 与 `r02` 实测不符） | Minor | 删去“`Vec<borrow U>` 由 `TreeOnly` 拦截 `E0335`”，改写为帧内局部 `Vec<borrow U>` 合法（对齐 `r02` 与 `next/05 §5.3`），新增 §4 表 #14 | §3.2 引用构造器行、§4 表 #14 |
| **A.4 #3**（Q5 `dyn Send` 实测 `r10` 未拦截） | Minor | 重写 Q5 为**新增规则**（实测 `r10` 现行零诊断、规范无明文），明确复用 `E0343` 并补语料（或 Q5-B 另记台账） | §3.1、§5.1、§5.2、§8 Q5 |
| **A.4 #4**（`p04` 属 `checkViewContainer` 独立缺陷） | Minor | 在 §1.1 第 2 条、§4 表 #4 与 §5.2 显式注明 `p04` 为 `checkViewContainer` 未读 `paramAnswer("isView")` 约束的独立缺陷，不依赖 Q1 | §1.1 第 2 条、§4 表 #4、§5.2 |
| **A.4 #5**（§3.2 缺行） | Minor | 补入 `T ! E`、`Range<T>`/`RangeInclusive<T>`、`void`/`never`、锁守卫/`Mutex`/通道/`BumpArena`/`FiberScope`、`Self` 行，并在表末加“其余按 `predicates.ts` 统一归纳”兜底句 | §3.2 |
| **A.4 #6**（Q2-A `E0515`/`E0203` 去重落点） | Minor | 写明单一去重规则：`checkGenericTypeArgs` 对 `Vec`/`SlotBuf`/`SlotPut` 的具体视图实参抑制 `E0515`，由 `checkViewContainer` 唯一产出 `E0203`（零双报） | §3.4 第 3 条、§4 表 #13、§5.2、§8 Q2 |
| **A.4 #7**（推翻 2026-11-16 `D128` 裁定 A） | Minor | 在卷首、§1.2、§5.3 台账处置与 §8 前置确认中均明确标出“取代 2026-11-16 用户对 `D128` 的裁定 A” | 卷首、§1.2、§5.3、§8 |
| **A.4 #8**（§5.1 规范触点漏项与 `D126` 核对） | Minor | 补齐 `next/01 §4.1` 第 4 条、`next/01 §3.1` 第 4 条（第 409 行）、`core/02 §1` 第 28 行；实查 `compiler.md` 确认 `next/00 §1.7.1` 标题行的 `D126` 属具体矩阵 `E0203` 与 `--allow-vnext` 行、不受影响，明确保留 | §5.1 |

---

## 附录 C：`v2` 定点复核（`claude-acceptance`，2026-11-22）

对象：`v2`（提交 `10628e70`）。编译器与 `a6591e58` 相同。新增 4 个复核探针 `v01`～`v04`，与附录 A 探针放在同一目录（[`results.txt`](../../../../tests/2026-11-22_p33_review_probes/results.txt) 末尾“定点复核增补”）。

### C.1 逐项核对

| 附录 A 条目 | 结论 | 说明 |
| :--- | :---: | :--- |
| B1 | 关闭（附带 C.2 N1） | 取方案 (b)，`T?` 与 `E0305` 的分工写清楚了，`r06` 明确交给 `D127`。但“`handle?` / `dyn?` 也由 `E0305` 继续拦截”一说与实测不符，见 N1 |
| B2 | 关闭 | 两层分工表、§3.5 层 2 边界、§4 表第 19 行、`D127` 收窄继续开放、next/01 §4.1 第 4 条触点都已补上，不再声称全部闭合 |
| M1 | 关闭 | `G-32` 已登记到 `spec_gap_ledger.md`（待裁定），Q1-A 已移除 `TrivialCopy` |
| M2 | 部分关闭，转 C.2 N2 | 已新增 Q7，但推荐的 Q7-A 本身有问题 |
| M3 | 关闭（附带 C.3 第 3 条） | 别名体豁免规则写明了，影响表分了五类；“零改动保活清单”还缺几个文件 |
| M4 | 关闭 | 条件 `impl` 全部列出；新增 Q6 |
| A.4 #1～#8 | 关闭（#5 附带 C.3 第 1、2 条） | 附录 A 原文核对过，未被改动（只多了分隔线） |

### C.2 新发现（Major）

**N1：层 2 关于 `E0305` 现状覆盖面的说法与实测不符，新暴露的漏报要登记。**

- §1.2 层 2、§3.4 第 3 条第 2 小项写“`T := handle S` → `handle? S`、`T := dyn P` → `dyn? P` 继续在实例化点报 `E0305`”。实测：
  - `v01`：`struct N<T> { x: T? }; fn f(n: N<handle S>)`，零诊断。代入后是 `handle? S`，源码直接写出时应报 `E0301`。
  - `v02`：同一结构以 `N<dyn Sh>` 实例化，零诊断。代入后是 `dyn Sh?`，源码直接写出时应报 `E0302`。
  - 现在只有 `borrow?` 在签名和字段位置被拦住（`E0305-N3`、`N12`～`N14`）。
- 另外，next/00 §1.7.1 只规定 `borrow?` 在泛型代入后报 `E0305`。`handle?` / `dyn?` 代入后报什么码，规范没有写；`arena?` 现行是 `E0331`，而且 `arena` 还在门禁内。提案把这几种情况都归到 `E0305`，缺少规范依据。
- 要求：
  - 把层 2 的说法改成实测口径：现状只拦 `borrow?`；`handle?`、`dyn?` 在实例化点漏报；
  - 把这两处漏报登记到台账，可以并入收窄后的 `D127`，也可以另立条目，但要写明不随 `P-33` 关闭；
  - 代入后报什么码，要么增加一项待裁定（可与 Q4 合并：所有“实例化后才出现的组合违例”是否都用 `E0305` 收口），要么写明沿用规范现有的哪一条；
  - `arena?` 的写法改为“随 `S2.3` 定”。

**N2：Q7-A 引入了一条隐式约束，与 Q6-A “不隐式推导”的理由互相矛盾，机制也没有写全。**

- 不一致：
  - Q6-A 拒绝“签名里出现 `Vec<T>` 就自动蕴含 `T: Owned`”，理由是“零隐含规则”。
  - Q7-A 却规定 trait 签名里出现 `Vec<Self>` 时，自动给 trait 登记 `Self: Owned` 义务，而且 `<T: Rep>` 自动继承。这比 Q6-B 还隐蔽：调用方写的是 `<T: Rep>`，得到的却是 `T: Rep + Owned`，要读完 trait 的全部方法签名才知道。
  - 两项分开裁定，可能得到“函数不推导、trait 推导”这种不对称的组合。
- 来源范围没有写：如果 trait **默认方法体**里出现的 `Vec<Self>` / `heap Self` 也会产生这项义务，就又成了“从实现体隐式派生事实”，与本提案取代 `D125` 的初衷冲突。
- 实现触点缺失：`<T: Rep>` 要继承 `Owned`，约束闭包就得从用户 trait 的签名里取超 trait。这是 `bound_alias.ts` 现在“只读 `BASE_BUILTIN_INDEX.traitSupertraits`”之外的第二个来源，`E40` 守卫（`bound_entry_guard.ts`）也受影响。§5.2 没有列出这两处。
- 要求（任选其一）：
  - **(1) 推荐：** 把 Q7 的推荐改为 Q7-B，即只对内建自动标记放宽 `#18`，允许用户写 `trait Rep: Owned`。这样约束写在声明上，与 Q6-A 的显式取向一致，闭包来源仍然只有超 trait 声明这一处。
  - **(2)** 保留 Q7-A，但必须写明三点：义务只从 trait **声明签名**里产生，默认方法体中出现的 `Self` 位置要在定义处报 `E0515`，提示改写；`--ai-json` 和诊断要展示派生出的义务；§5.2 补上 `bound_alias.ts` / `E40` 触点。
  - 无论选哪个，Q6 和 Q7 都要放在一起呈报，并说明两者的组合关系。

### C.3 Minor

1. **§3.2 `void` / `never` 一行与定义矛盾。** `Owned` 定义为 `¬IsView`，而 `predicates.ts` 中 `isView(void)` 为假，这一行却标 ❌。建议改为“不适用：非值类型，由 `D123` / `E0315` 等规则单独拒绝”，以免违背“与 `isView` 共用同一结构递归”。
2. **§3.2 锁守卫一行写着“`MutexGuard` 等属 `TreeOnly`”，与实现不符。** `predicates.ts` 中 `treeOnly` 对 `LOCK_GUARDS` 返回否，注释是“锁守卫未列入基例”；内建里也没有叫 `MutexGuard` 的类型（实际是 `OsMutexGuard`、`AsyncMutexGuard` 等）。请改为“锁守卫非 `TreeOnly`，逃逸由 `E0709` 管”。
3. **“零改动保活清单”（§5.3）有遗漏：**
   - `E0349-P5`：`fn g3<T: Int>(c: Vec<T>)`，类型集自动满足 `Owned` 的关键正例，必须列入；
   - `E0345-P77`、`E0345-N252`、`E0345-N104`、`E0347-N39`：泛型 `T?`；
   - `E0515-P24`：`type Opt = T?`。

   §2 小结里的“另有 27 个”请按补全后的清单重新计数。
4. **Q5 复用 `E0343` 要说清口径。** next/08 中 `E0343` 的说明里有“trait 名（如 `Eq`、`Send`）……用于……`dyn`”，但实测 `dyn Eq`（`v03`）、`dyn Send`（`r10`）、用户 trait `dyn Sh`（`v04`）都是零诊断。请先确认这句说明本意指什么：
   - 如果它本来就禁止 `dyn <trait 名>` 中的某一类，`r10` 就是现行规范与编译器不一致，应登记台账，而不是“新增规则”；
   - 如果它不涵盖 `dyn`，Q5-A 要同时修改 `E0343` 的说明，把“自动标记特征不可作 `dyn`”写成一个独立分句。

### C.4 对待裁定项的意见

| # | 意见 |
| :-: | :--- |
| `G-32` | 同意 A（以 core/02 为准，与编译器 `r01` 一致） |
| Q1 | 同意 A；`G-32` 取 A 后再并入 `TrivialCopy` |
| Q2 | 同意 A |
| Q3 | 同意 A |
| Q4 | 同意 A1；建议按 N1 把“实例化后才出现的 `handle?` / `dyn?`”一并纳入，统一定码 |
| Q5 | 方向同意 A，口径按 C.3 第 4 条先厘清 |
| Q6 | 同意 A |
| Q7 | ~~倾向 B~~ → 改推荐 **Q7-B′**（只允许内建自动标记作用户 trait 的超 trait；用户 2026-11-22 同意此推荐方向），见 C.6 第 1 条 |
| Q8 | 倾向 A（`NonView`）：`borrow U`、锁守卫满足它都不会让人误读，与 `own` / `OwnedHandle` 也不冲突 |

### C.5 结论

- **附录 A 的 2 个 Blocker、4 个 Major 都已关闭**（M2 转为 N2 继续跟踪），方向和分层边界清楚。
- 新发现 2 个 Major（N1 漏报与说法不符，N2 Q7-A 的隐式约束）和 4 个 Minor，都属于文字、登记和推荐取向的修正，不影响主体设计。
- 修订后附对账表，验收线逐项核对即可，**不需要再做全面复核**。核对通过后，`G-32` 与 Q1～Q8 一次交用户拍板。

### C.6 复核后补充（与用户讨论后，2026-11-22）

复核后与用户讨论 Q7，又做了一组对照探针（[`results.txt`](../../../../tests/2026-11-22_p33_review_probes/results.txt) 末尾“复核补充探针”，`w01`～`w10`）。共三件事，修订时与 C.2、C.3 一并处理。

**1. Q7 改推荐 Q7-B′：用户 trait 的超 trait 子句只允许写内建自动标记（用户 2026-11-22 同意此推荐方向，正式拍板随整案）。**

- 为什么需要在声明处约束：`trait Rep { fn all(self) -> Vec<Self> }` 的定义处检查，以及 `<T: Rep>` 调用方拿到的 `Vec<T>`，都需要知道 `Self: Owned`。这条事实只有写在 trait 声明上，签名和默认方法体才都能用，调用方也不用重复写。
- P-31 #18（附录 C.3）不开放用户超 trait，理由是开放后要连带定下约束传导、循环检测、菱形继承、`dyn` 子转超与虚表布局。超 trait 只限内建标记时：
  - 标记没有方法，不会有菱形继承的方法冲突；
  - 标记不进虚表，也不能作 `dyn`（Q5），没有子转超问题；
  - 用户 trait 不可能出现在 `:` 右侧，不会成环；
  - 剩下的只有约束传导，是在现有 `Ord: Eq` 闭包机制上加一个来源。
- 这也正是 #18 预留的“出现 `+` 做不到的需求时再走提案开放”：在 trait 声明处约束 `Self`，是 `+` 做不到的第三种情形。
- 规则：
  - `trait Rep: Owned { … }`、`trait Rep: Boxable { … }`（`+` 组合多个标记）合法；
  - `:` 右侧出现用户 trait、内建协议 trait（`Eq` 等）或约束别名，照旧报 `E0105`（`w07`），#18 对 trait 继承的禁令不变；
  - `impl Rep for X` 在 `impl` 处检查 `X` 满足全部标记超 trait，不满足报 `E0515`（如 `impl Rep for str`）；
  - `<T: Rep>` 经约束闭包推出 `T: Owned`；trait 签名与默认方法体内 `Self: Owned` 成立。
- 子问题：除 `Owned` / `Boxable` 外，`Send` / `Sync` / `TrivialCopy` / `SharedValue` / `UniqueMove` 是否也允许作用户 trait 的超 trait？建议本提案只开 `Owned` / `Boxable`，其余等有需求再议。`Send` 等还取决于第 3 条 `D231` 修复。
- 触点（补进 §5）：
  - `compiler/src/syntax/core_decl/index.ts:346`：放宽 `E0105` 判定，只放行 `AUTO_MARKER_TRAITS` 中允许的标记；
  - `verify/bound_alias.ts`：超 trait 闭包在 `BASE_BUILTIN_INDEX.traitSupertraits` 之外，加上“用户 trait 声明的标记超 trait”这一来源，第 161 行的“唯一读取”注释与 `E40` 守卫（`bound_entry_guard.ts`）同步改口径；
  - `decl_check` 的 `impl` 检查：对 trait 的标记超 trait 做满足性校验；
  - 规范：next/00 `TraitDecl` 旁注、next/01 §1.1（第 55 行）与 §1.2 第 77 行“用户代码不开放超 trait”的表述、P-31 附录 C.3 #18（拍板结论里写明“对 #18 加内建标记例外，用户 2026-11-22 同意”）；
  - 语料：正例（签名与默认体用 `Vec<Self>`、`<T: Rep>` 调用方免写）、反例（`impl Rep for str`、`trait Rep: A`、`trait Rep: Eq`）。
- 删去 Q7-A。原 Q7-B（放宽 #18）由 Q7-B′ 取代。方案 C（`impl` 处检查、调用方自写 `<T: Rep + Owned>`）作为备选保留在 Q7。

**2. 约束别名作为组合约束的补充写法。**

- 实测：`type RepEq = Rep + Eq` 用作 `<T: RepEq>` 后调用 `x.all()`，零诊断（`w01`）；`type RepSend = Rep + Send` 也能正确展开，诊断标注来源别名（`w02`，失败原因见第 3 条）。
- 要求：
  - next/01 §1.1 第 3 条“允许的成员”中，内建标记的列表补上 `Owned` / `Boxable`；
  - `bound_alias.ts` 读的是 `builtin-sync` 生成的 `AUTO_MARKER_TRAITS`，不需另改，但要补一条语料（如 `type Key = Owned + Eq + Hash`、`type RepOwned = Rep + Owned`）；
  - `E0515` 的修复提示在缺 `Owned` / `Boxable` 时，点名可加的约束，并提示可用约束别名组合。
- 定位：采纳 Q7-B′ 后，“trait 声明处约束 `Self`”的主路径是超 trait。约束别名用于减少调用方的组合约束样板（如 `HashMap` 键的 `Owned + Eq + Hash`）。它的局限在 §4 或 §8 写明：别名不能带泛型形参（P-32 #4A），帮不了 trait 默认方法体。

**3. `D231`：`Send` / `Sync` / `SharedValue` / `UniqueMove` 约束现在无法被任何类型满足（已登记台账 [`D231`](../../../../ledger/compiler.md)，Major）。**

- 实测：`T: Send` 配 `i64`（`w03`）、配纯标量结构体（`w04`）都报 `E0515`；`T: Sync` 配 `i64`（`w08`）、`T: SharedValue` 配 `String`（`w09`）、`T: UniqueMove` 配 `Vec<i64>`（`w10`）同样报错。对照 `T: TrivialCopy` 配 `i64` 零诊断（`w05`）。
- 原因：`decl_check/bounds.ts` 的 `satisfiesTrait` 只给 `TrivialCopy` 设了内建分支（第 290 行起），其余自动标记走“查找 `impl`”路径。自动标记禁止手写 `impl`，所以永远不满足。
- 对 P-33 的影响：
  - Q1-A（`Send` / `Sync` / `SharedValue: Owned`）在约束闭包层面成立，但调用点会被 `D231` 拦下；
  - §4 表第 4 行“`fn mk<T: Send>() -> Vec<T>` 零诊断通过”只在定义处成立，任何调用都会失败；
  - P-33 要在同一个 `satisfiesTrait` 里加 `Owned` / `Boxable` 分支，与 `D231` 是同一个触点。
- 要求：把 `D231` 列为 P-33 实施单的**同批修复项**（建议），或前置依赖。修法是按 `predicates.ts` 的 `send` / `sync` 与所有权分类判定，不另建平行判定；补正反例语料，覆盖具体类型、类型形参约束闭包、类型集逐候选。§4 表第 4 行和 §5.2 相应改写。

**修订要求汇总：** C.2 的 N1、N2（N2 按本节第 1 条落实为 Q7-B′），C.3 的 4 条 Minor，加上本节第 2、3 条。修订后附对账表，验收线逐项核对，然后把 `G-32` 与 Q1～Q8（Q7 按 B′ 写，附 C 作备选）一次交用户拍板。

---

## 附录 D：`v3` 修订对账表（`agy-code`，2026-11-22）

对应附录 C（含 C.6 复核后补充）全部意见，逐项落实位置如下（附录 A、B、C 原文一字未改）：

| 复核项 | 级别 | 处置方案 | `v3` 落点 |
| :--- | :---: | :--- | :--- |
| **C.2 N1**（`handle?` / `dyn?` 实测漏报、`arena?` 归 `S2.3`、统一码口径） | Major | ① 按实测改写层 2 口径：现状仅拦签名/字段位 `borrow?`（`E0305-N3/N12-N14`），`handle?`（`v01`）与 `dyn?`（`v02`）现状零诊断漏报，`arena?` 改为“随 `S2.3` 定”；② 在 [`docs/ledger/compiler.md`](../../../../ledger/compiler.md) 新登记 **`D232`**（记录 `v01`/`v02` 漏报，明确**不随 `P-33` 关闭**）；③ 将“实例化后才出现的 `handle?`/`dyn?` 报何码”并入 **Q4**（推荐 A1 统一 `E0305` 收口） | 卷首、§1.2、§3.4 #3、§3.5 层 2、§4 #19、§5.3、§8 Q4、`compiler.md` `D232` |
| **C.2 N2 + C.6 #1**（删 Q7-A、改推荐 **Q7-B′**、Q6+Q7 联动、补齐全部触点） | Major | 删除原隐式方案 Q7-A；Q7 改推荐 **Q7-B′**（用户 `trait` 超 trait 只允许内建自动标记，推荐先开 `Owned`/`Boxable`，`:` 右侧出现用户 trait / `Eq` / 约束别名照旧 `E0105`，用户 2026-11-22 已同意方向），保留 **Q7-C** 作备选；说明 **Q6-A + Q7-B′** 的显式一致性；补全 `core_decl/index.ts:346`、`bound_alias.ts` & `E40` 守卫、`decl_rules.ts` `impl` 检查、`next/00 TraitDecl`、`next/01 §1.1.1/#55` & `§1.2/#77`、`P-31` 附录 C.3 `#18` 触点及正反例语料 | §2 表、§3.1、§3.2 `Self` 行、§3.5 路径 4、§4 #15、§5.1–§5.3、§6、§8 Q6 & Q7 |
| **C.6 #2**（约束别名补充写法与局限） | 补充 | `next/01 §1.1.1` 第 3 条（第 59 行）内建标记成员补 `Owned`/`Boxable`；`E0515` 缺失提示补充约束别名组合建议；§5.3 补 `type Key = Owned + Eq + Hash` / `type RepOwned = Rep + Owned` 语料；§4 #18 与 §8 写明约束别名受 `P-32 #4A` 限制不替代 trait 默认体约束 | §2、§3.4 #2、§4 #18、§5.1–§5.3、§8 Q6/Q7 |
| **C.6 #3**（`D231` 同批修复） | 补充 | 将 **`D231`**（`Send`/`Sync`/`SharedValue`/`UniqueMove` 在 `satisfiesTrait` 中恒不满足）列为 `P-33` 实施单**同批修复项**（直接复用 `predicates.ts` `send`/`sync` 与所有权分类，不建平行判定）；改写 §4 #4 说明定义处 + 调用点全打通；§5.3 补齐四项标记正反例语料与关闭台账 | 卷首、§1.1 #2、§1.2、§3.3、§4 #4、§5.2、§5.3、§6、§8 前置确认 & Q1 |
| **C.3 #1**（§3.2 `void`/`never` 与 `isView` 矛盾） | Minor | 将 `void`/`never` 行改为“不适用（非值类型，由 `D123`/`E0315` 单独拒绝）”，与 `predicates.ts` `isView(void) = false` 保持零矛盾 | §3.2 `void`/`never` 行 |
| **C.3 #2**（§3.2 锁守卫 `MutexGuard` 与 `TreeOnly` 不符） | Minor | 改为实际内建名 `OsMutexGuard`、`AsyncMutexGuard` 等，并修正为“非 `TreeOnly`，逃逸由 `E0709` 管” | §3.2 锁守卫行 |
| **C.3 #3**（零改动保活清单补齐 6 文件与重计数） | Minor | 补入 `E0349-P5`（类型集）、`E0345-{P77,N104,N252}` + `E0347-N39`（`T?`）、`E0515-P24`（别名），§2 统计更新为“5 个需改写 + **33 个**零改动保活”（13 + 19 + 1） | §2 影响表与小结、§5.3 零改动保活清单 |
| **C.3 #4**（Q5 复用 `E0343` 口径厘清） | Minor | 实查 `bounds.ts:835-870` 确认现行 `E0343` 仅禁约束别名进 `dyn`（`P-32 #5A`）、不禁 `dyn Trait`（`v03`/`v04`/`r10` 均零诊断）；明确 Q5-A 为**新增规则**，须在 `next/08` `E0343` 新增独立分句并在 `bounds.ts` `inDynTarget` 拦截 `AUTO_MARKER_TRAITS` | §5.1、§5.2、§8 Q5 |
| **C.4 Q8**（命名推荐收口） | 意见 | 将 Q8 推荐栏收口为 **A（`NonView`）**，保留 `Owned` / `Storable` 供用户最终裁定 | §8 Q8 |

---

## 附录 E：`v3` 逐项核对（`claude-acceptance`，2026-11-22）

对象：`v3`（提交 `6e75a569`）。对照附录 D 对账表逐项核对正文，并检查同一提交中的台账、提案总表、执行计划。附录 A～C 与上一版逐字比对，没有被改动。

### E.1 逐项结论

| 复核项 | 结论 | 核对要点 |
| :--- | :---: | :--- |
| C.2 N1 | 通过 | 层 2 已按实测改写（§1.2、§3.4 第 3 条、§4 表第 19 行）：现状只拦签名和字段位的 `borrow?`，`v01` / `v02` 漏报，`arena?` 随 `S2.3` 定；`D232` 已登记，明确不随 P-33 关闭；实例化后的组合违例报什么码并入 Q4 |
| C.2 N2 + C.6 #1 | 通过 | Q7-A 已删，Q7 推荐 B′，C 留作备选；§3.1 规则完整；§5.1、§5.2 的触点（`core_decl/index.ts:346`、`bound_alias.ts` 与 `E40` 守卫、`impl` 检查、next/00 `TraitDecl` 旁注、next/01 第 55、59、77 行、P-31 #18 加注）与语料已补；Q6 与 Q7 一并呈报，并写明组合关系 |
| C.6 #2 | 通过 | 约束别名的成员白名单、`E0515` 修复提示、语料与局限（P-32 #4A、不替代默认方法体约束）都已写入 |
| C.6 #3 | 通过 | `D231` 列为同批修复项（卷首、§1.2、§4 表第 4 行、§5.2、§5.3、§6、§8 前置确认）；修法复用 `predicates.ts`，不建平行判定 |
| C.3 #1 | 通过 | `void` / `never` 改为“不适用” |
| C.3 #2 | 通过 | 锁守卫一行改用实际类型名，写明“非 `TreeOnly`，逃逸由 `E0709` 管” |
| C.3 #3 | 通过 | 保活清单按文件逐一核对：`T?` 13 个、别名 19 个、类型集 1 个，共 33 个，与附录 C 宽口径扫描结果一致 |
| C.3 #4 | 通过 | 实查 `bounds.ts:835-870`，结论正确：现行 `E0343` 的 `dyn` 禁令只针对约束别名，`D224` 只禁 trait 名进值位；Q5-A 属新增规则，`E0343` 要加独立分句 |
| C.4 Q8 | 通过 | 推荐改为 A（`NonView`） |

### E.2 核对时顺手处理与备注

1. **已直接修正：** 台账 `D232` 的复现栏写的探针名是 `v01_opt_handle_inst`、`v02_opt_dyn_inst`，实际文件是 `v01_opt_handle.jn`、`v02_opt_dyn.jn`。验收线已在 `docs/ledger/compiler.md` 中改正，属文字修订，不影响内容。
2. **留给 `D232` 实施时注意：** 如果 Q4 取 A1，`E0305` 会同时承接 `handle?` 与 `dyn?`，而现行 `E0305` 的说明和修复提示（“引用构造器直接嵌套或直接内层为 `T?`”）没有覆盖 `dyn?`。`D232` 落地时要同步修改 next/08 中 `E0305` 的说明和 `codes.ts` 的修复提示。这不影响 P-33 本身。

### E.3 结论

- **核对通过**，不需要再修订。
- 可以把以下各项一次交用户拍板：`G-32`、Q1～Q8，以及 §8 开头的前置确认（方案 α、取代 `D128` 裁定 A、B1 方案 (b)、`D231` 同批修复）。
- 验收线对各项的意见与 §8 的推荐一致：`G-32` A、Q1 A、Q2 A、Q3 A、Q4 A1、Q5 A、Q6 A、Q7 B′（只先开 `Owned` / `Boxable`）、Q8 A（`NonView`）。

---

## 附录 F：拍板结论

**2026-11-22，用户拍板：“全部按推荐”。** §8 的前置确认和 `G-32`、Q1～Q8 全部按推荐，与验收线意见（附录 E.3）一致。

**前置确认：**
1. 采纳方案 α。层 1（容器的非视图要求、引用构造器的直接内层要求）在定义处靠签名闭环；层 2 维持两阶段检查，`D127` 收窄后继续开放，`D232` 继续开放。
2. **取代 2026-11-16 用户对 `D128` 的裁定 A。** 未约束的 `T` 不再在定义处放行 `heap T`，改为要求 `T: Boxable`，统一报 `E0515`。
3. 采纳 B1 方案 (b)：`T?` 不要求标记特征。
4. `D231` 与本提案同批修复。

| # | 事项 | 拍板 |
| :-: | :--- | :--- |
| `G-32` | 视图是否属于 `TrivialCopy` | **A**：以 core/02 §1 为准，视图不属于 `TrivialCopy`。随实施单回改 core/03 §3.3 第 131 行；`predicates.ts` 的 `paramAnswer("isView")` 改为让 `TrivialCopy` 也排除视图 |
| Q1 | 哪些内建标记蕴含“非视图” | **A**，并因 `G-32` 取 A 一并纳入 `TrivialCopy`：`marker.jni` 中 `Send`、`Sync`、`SharedValue`、`TrivialCopy` 都声明 `: NonView` |
| Q2 | 具体类型 `Vec<str>` 等报什么码 | **A**：保留 `E0203`；`checkGenericTypeArgs` 对内建容器的具体视图实参不报 `E0515`，避免双报 |
| Q3 | `shared(mode) T` 的衔接 | **A**：`Boxable` 服务 `heap` / `handle(own)` / `handle` / `borrow` / `gc` / `arena`；`shared` 待 v0.4 放开时单独校验 |
| Q4 | 实例化后才出现的组合违例报什么码 | **A1**：别名展开以及 `T?` 代入产生的 `borrow?` / `handle?` / `dyn?` 统一报 `E0305`。`handle?` / `dyn?` 的实现修复归 `D232`，届时同步修改 `E0305` 的说明和修复提示（附录 E.2 第 2 条）；`arena?` 随 `S2.3` 对齐 |
| Q5 | 内建自动标记能否作 `dyn` | **A**：新增规则，全部 `AUTO_MARKER_TRAITS` 不可作 `dyn`；在 `E0343` 中加独立分句并补语料 |
| Q6 | 签名良构是否蕴含约束 | **A**：不隐式推导，约束一律在声明头上显式写出 |
| Q7 | 用户 trait 声明处如何约束 `Self` | **B′**：对 P-31 #18 加内建自动标记例外。用户 trait 的超 trait 子句只允许写 `NonView` / `Boxable`（可用 `+` 组合）；写用户 trait、协议 trait 或约束别名照旧报 `E0105`；`impl` 处校验实现类型满足这些标记，不满足报 `E0515`；`<T: Tr>` 经约束闭包推出对应标记 |
| Q8 | “非视图”标记的命名 | **A：`NonView`**。本提案正文中的 `Owned` 在落地时一律按 `NonView` 实施（`marker.jni`、`Vec<T: NonView>`、`Boxable: NonView`、诊断文案、语料、规范卷），正文不再逐处改写 |

**落地：**
- 单个实施单（Wave 0 第 2 编码单，排在 `S2.3 Arena` 之前，`step0_required: true`），按 §5 触点清单同批切换规范、真值源、生成物、编译器、语料，并同批修复 `D231`。另加三项：
  - 回改 core/03 §3.3 第 131 行（`G-32`）；
  - 修改 `paramAnswer("isView")`，让 `TrivialCopy` 排除视图；
  - 在 P-31 附录 C.3 #18 旁注明例外（本次已加注）。
- 实施单关闭 `D125`、`D128`、`D231`、`G-32`；`D127`（收窄后）、`D232` 继续开放。
- 交接单由验收线起草。

---

## 附录 G：§9 独立评审（`agy-code`，2026-11-23）

- **评审对象**：§9 增补《`ArenaStorable` 标记特征》（提交 `99fe73f1`，作者 `claude-acceptance`；按 `spec_change_sop.md` §3 第 2 步由作者之外的 Agent 完成独立评审）。
- **核对基线**：`develop` = `99fe73f1`；对照已确认整节合入 `S2.3-0` 的 [`P-07` §3.3](./compile_time_spin_and_syntax_tail_proposal.md)（附录 J）、[`T-20261122-s2-3-0-arena-spec`](../../../../handoff/T-20261122-s2-3-0-arena-spec.md)、[`next/00`](../specs/next/00_syntax_and_control_flow.md) / [`next/01`](../specs/next/01_traits_and_generics.md) / [`next/04`](../specs/next/04_arena.md) / [`next/08`](../specs/next/08_diagnostics_registry.md) / [`next/10`](../specs/next/10_builtins_registry.md)，以及编译器实现（[`library/builtin/marker.jni`](../../../../../library/builtin/marker.jni)、[`predicates.ts`](../../../../../compiler/src/verify/predicates.ts)、[`bound_alias.ts`](../../../../../compiler/src/verify/bound_alias.ts)、[`bounds.ts`](../../../../../compiler/src/verify/decl_check/bounds.ts)、[`type_utils.ts`](../../../../../compiler/src/verify/decl_check/type_utils.ts)、[`check.ts`](../../../../../compiler/src/verify/decl_check/check.ts)、[`codes.ts`](../../../../../compiler/src/verify/decl_check/codes.ts)、[`ownership_checker.ts`](../../../../../compiler/src/verify/ownership_checker.ts)、[`core_decl/index.ts`](../../../../../compiler/src/syntax/core_decl/index.ts)）。
- **结论**：**方向完全认可，但现稿须修订后再拍板（2 Blocker / 3 Major / 3 Minor）**。把 `ArenaStorable` 做成内建自动标记特征并在泛型定义处闭环检查，与 `P-33`（`NonView`/`Boxable`）同一套基础设施、纯 `.jni` 跨模块自足，可绕开 `D127` 函数体实例化复查缺口封堵 L0 风险；但现稿未对齐已拍板裁撤冻结 `Vec` 的 `P-07 §3.3.3`，由此连带遗漏 `: TrivialCopy` 超 trait，并存在触点与示例错误。

### G.1 Blocker（拍板前必改）

1. **B1：§9.2 / §9.3 与已确认合入 `S2.3-0` 的 `P-07 §3.3.3` 正面冲突——保留了已裁撤的“冻结 `Vec<U>`”并漏掉新基例 `arena []U` / `arena(mut) []U`**
   - 现稿 §9.2 仍把“冻结 `Vec<U>` 当且仅当 `U` 满足”写入 `ArenaStorable` 定义，§9.3 仍单列“冻结进 Arena 的 `Vec<U>`”一行，且 §9.2 归纳基例漏写 `arena []U` 与 `arena(mut) []U`。
   - [`P-07` §3.3.3](./compile_time_spin_and_syntax_tail_proposal.md)（2026-11-02 裁定同意、2026-11-23 附录 J 确认整节随 `S2.3-0` 先于 `S2.3-1` 并入规范卷）已正式裁撤冻结 `Vec` 与非平凡 Arena 对象：`Vec<U>` 按 `NeedsDrop` 一律不满足 `ArenaStorable`（报 `E0327`），归纳基例加入 `arena []U` 与 `arena(mut) []U` 并移除 `Vec<U>`。
   - **要求**：删去 §9.2 / §9.3 的冻结 `Vec<U>` 条文，明确 `Vec<U>` 不满足 `ArenaStorable`，基例补齐 `arena []U` / `arena(mut) []U`；§9.7 补列清理 `predicates.ts` 的 `FROZEN_STORABLE` 及翻转 `compiler/tests/predicates/run_tests.ts` 中 `Vec<i64>` 断言。

2. **B2：超 trait 仅声明 `ArenaStorable: NonView` 而非 `ArenaStorable: TrivialCopy`，导致泛型 Arena 函数在所有权层不可用且破坏谓词一致性**
   - 按 `P-07 §3.3.3` 裁撤冻结 `Vec` 后，逐项核对 `predicates.ts` 的 `arenaStorable` 与 `classifyStorage`，全语言任意类型严格成立 $\text{ArenaStorable}(T) \Longrightarrow \text{TrivialCopy}(T) \land \neg\text{IsView}(T)$（反向不成立，反例为 `raw U` / `void` / `never`）。因 `marker.jni` 已有 `pub trait TrivialCopy: NonView {}`，声明 **`pub trait ArenaStorable: TrivialCopy {}`** 经 `bound_alias.ts` 传递闭包即可自动同时蕴含 `TrivialCopy` 与 `NonView`。
   - 若仅写 `: NonView`：
     - `ownership_checker.ts` 与 `next/01 §4.1` K1 会将 `T: ArenaStorable` 按最保守假设判为 `UniqueMove ∧ NeedsDrop`，导致泛型体内的 `a.alloc_slice_fill(n, x)`、`s[i]` 读取、`*p` 解引用、`new arena(a) x` 等按值复制操作全部报 `E0211_IMPLICIT_MOVE_FORBIDDEN`；若被迫改写 `own x: T`，调用方传任意合法 `ArenaStorable` 实参又会全员报 `W0203_REDUNDANT_OWN`；
     - `predicates.ts` 的 `paramAnswer` 中 `needsDrop`、`mayContainStrongGc`、`treeOnly` 均依赖 `TrivialCopy`，仅写 `: NonView` 会把 `T: ArenaStorable` 误判为 `needsDrop = YES`、`mayContainStrongGc = DEF`、`treeOnly = DEF`。
   - **要求**：§9.2 声明改为 `pub trait ArenaStorable: TrivialCopy {}`，说明经传递闭包自动蕴含 `TrivialCopy` 与 `NonView` 并同步更新 §9.6 / §9.7。

### G.2 Major（须在修订稿中补清）

1. **M1：`arena []T` 分流、`strictParams` 严格性、诊断码去重路径与泛型别名展开存在 4 处缺口**
   - **`arena []T` 豁免缺漏**：现行 `bounds.ts` 的 `checkRefCtorInnerBoxable` 与 `type_utils.ts` 的 `nestedRefAfterSubst` 只豁免了 `arena str`，未豁免 `arena []T` / `arena(mut) []T`（`TypeSlice`）；须补明 `arena` 遇 `TypeSlice` 豁免 `Boxable`/`E0203`、转而对元素 `T` 检查 `ArenaStorable`（泛型缺约束报 `E0515`，具体类型违例报 `E0327`）。
   - **`evalAutoMarker` 的 `!== "no"` 严格性**：`bounds.ts` `satisfiesTrait` 以 `evalAutoMarker(...) !== "no"` 判满足（`deferred` 视为满足，防未知名/自递归级联误报）。§9.7 须写明 `paramAnswer("arenaStorable")` 对无 `ArenaStorable` 约束的形参返回 **`"no"`**（而非 `"deferred"`），并同步翻转 `compiler/tests/predicates/run_tests.ts` 对无约束 `T` 的预期。
   - **§9.3 “`checkGenericTypeArgs` 去重”写错落点**：`arena T` / `arena []T` 是 `TypeRef` 构造器，不走 `checkGenericTypeArgs`（`P-33 Q2-A` 针对的是 `Vec<str>` 泛型结构体）。须改为明确以下三条口径：
     1. 同一 `arena T` 同时缺 `Boxable` 与 `ArenaStorable` 时合并报**一条** `E0515`（与 §9.6 #1 一致）；
     2. `arena (heap U)` / `arena (i64?)` / `arena dyn Tr` 已报 `E0304` 时不叠报 `E0327`/`E0515`；具体 `arena []str` 按 `P-07 §3.3.2` 报 `E0327`（非 `E0203`）；
     3. `BumpArena` 内建泛型方法（`alloc_slice*`、`empty_slice`）传入具体非法类型时明确报码（如调用点报 `E0515`），并说明 `val s: arena []String = a.empty_slice()` 如何避免左侧 `E0327` 与右侧 `E0515` 同行双报。
   - **泛型类型别名展开**：`bounds.ts` `inGenericAliasBody` 豁免须扩至 `ArenaStorable`；明确 `type AP<T> = arena T` 展开 `AP<String>` 报 `E0327`（`AP<str>`/`AP<heap U>`/`AP<i64?>` 按 Q4-A1 报 `E0305`），`type AS<T> = arena []T` 展开 `AS<String>`/`AS<str>` 报 `E0327`，在泛型函数体写 `AP<U>`（无约束 `U`）报 `E0515`。

2. **M2：§9.6 正反例表第 2 项与 §9.2 自身规则矛盾**
   - §9.6 #2 写“补齐 `<T: Boxable + ArenaStorable>` 后，以 `i64`、**弱柄**、`struct { a: i64, b: arena U }` 调用 → 零诊断”。
   - 弱柄 `handle U` 是引用构造器，**不满足 `Boxable`**（§9.2 已明言），传给 `<T: Boxable + ArenaStorable>` 必须报 `E0515`；弱柄仅能传给只要求 `<T: ArenaStorable>` 的切片 API（如 `alloc_slice_fill` / `arena []T`），或经具名 `struct` 包装后再传 `arena T`。
   - 同时 Jenny 无匿名 `struct { ... }` 类型，示例应改写为具名 `struct`（[`lessons.md`](../../../../rules/lessons.md) 第 9 条）。

3. **M3：§9.7 落地触点清单漏列 6 处必改文件或点名不准**
   - 解析器白名单（若 A4 选 A）：[`compiler/src/syntax/core_decl/index.ts`](../../../../../compiler/src/syntax/core_decl/index.ts) 的 `USER_ALLOWED_SUPERTRAIT_MARKERS` 与 `E0105` 提示文案；
   - 检查器：`bounds.ts` 应加分支的是 **`evalAutoMarker`**（`satisfiesTrait` 已由 `AUTO_MARKER_TRAITS` 自动分发）；另漏列 `bounds.ts` 的 `autoMarkerFailMsg` / `inGenericAliasBody` / `checkRefCtorInnerBoxable`、`check.ts` 的 `new arena` 入口、`codes.ts` 中 `E0343` / `E0513` / `E0515` 的 `FIX` 文案；
   - 规范卷：漏列 [`next/00`](../specs/next/00_syntax_and_control_flow.md) §1.7.1 第 3 条、[`next/01`](../specs/next/01_traits_and_generics.md) §1.1.1、[`next/08`](../specs/next/08_diagnostics_registry.md) 的 `E0343` / `E0513`（7 项扩为 8 项）、[`next/10`](../specs/next/10_builtins_registry.md)（标记清单与 `BumpArena` 方法签名），以及 `P-31 附录 C.3 #18` 注记（若 A4 选 A）。

### G.3 Minor（建议一并补齐）

1. **§9.2 复合类型与排除项对齐 `predicates.ts`**：补写 `T ! E`、`Range<T>` / `RangeInclusive<T>` / `SlotPut<T>` 按成员递归，并明确 `void` / `never` / `raw U` 为 `TrivialCopy ∧ ¬ArenaStorable`。
2. **§9.2 补充 ABI / 字典无影响声明**：明示 `ArenaStorable` 无方法表，不改动 `JnTypeDict` 十元组布局、不增 `JnWitnessDict` 形参（同 §3.6）。
3. **§9.5 L0 纸面推演补齐关键边界**：逐条展开 6 条路径 + `arena []T` 元素路径，并明确层 2 `T?` 交互边界——`T: ArenaStorable` 可实例化为无品牌 `arena U` 或弱柄 `handle U`，故泛型内 `T?`（或 `arena [](T?)`）在代入它们时会形成 `arena? U`（`E0331`）或 `handle? U`（`E0301`），仍归层 2 `E0305` / `D232` 与 `S2.3` `arena?` 对齐（见附录 F Q4），不属 `ArenaStorable` 职责。

### G.4 对 §9.8 待裁定项 A1～A5 的评审建议

| # | 事项 | 原提案推荐 | 评审建议 | 关键理由 |
| :-: | :--- | :-: | :-: | :--- |
| **A1** | 把 `ArenaStorable` 做成内建自动标记特征取代泛型两阶段检查 | A | **同意 A（修订 B1/B2 后）** | 复用 `P-33` 基础设施，纯 `.jni` 跨模块自足，绕开 `D127` 函数体复查缺口封堵 L0 风险 |
| **A2** | `arena T` 内层拆作 `Boxable + ArenaStorable` vs 新建组合标记 | A | **同意 A** | 两约束正交且各有独立消费方；高频组合可用约束别名 `type ArenaObj = Boxable + ArenaStorable`；同位置双缺合并报一条 `E0515` |
| **A3** | 泛型报 `E0515`、具体类型维持 `E0327` vs 一律 `E0327` | A | **同意 A（按 M1 #3 写实去重）** | 与 Q2-A 一致并保既有 `E0327` 语料；修订稿须按 `TypeRef` / `new arena` / `BumpArena` 泛型方法三条路径写实去重 |
| **A4** | `Q7-B′` 用户 trait 超 trait 白名单加入 `ArenaStorable` | A | **同意 A** | Arena 节点类 trait 有刚需（且经 `: TrivialCopy` 自动获 `TrivialCopy`/`NonView`）；补列 `core_decl/index.ts` 触点 |
| **A5** | 实施时机：随 `S2.3-1` 同批 vs 之前单开一单 | A | **同意 A** | 不可把 `marker.jni` 提前放进 `S2.3-0` 而不改编译器（否则窗口期内可解析但 `evalAutoMarker` 缺分支，违反同批切换铁律）；保持 `S2.3-0` 交接单不动，整套随 `S2.3-1` 落地最稳妥 |

---

## 附录 H：§9 `v2` 修订对账表（`claude-acceptance`，2026-11-23）

对照附录 G 逐项处理；附录 G 原文未改。实测核对：P-07 §3.3.3 原文确有“裁撤冻结 `Vec`”“基例加 `arena []U` 与 `arena(mut) []U`”“此后 `ArenaStorable(T) ⟹ TrivialCopy(T) ∧ ¬IsView(T)`”三句；`fn f<T: TrivialCopy>` 以弱柄 `handle S` 与含弱柄的具名结构体调用零诊断（弱柄是 `TrivialCopy`）；`USER_ALLOWED_SUPERTRAIT_MARKERS`、`evalAutoMarker`、`autoMarkerFailMsg`、`inGenericAliasBody`、`checkRefCtorInnerBoxable`、`FROZEN_STORABLE` 均在评审所指位置。

| 附录 G 条目 | 处置 | `v2` 落点 |
| :--- | :--- | :--- |
| B1 冻结 `Vec` 与 P-07 §3.3.3 冲突 | 接受。删去冻结 `Vec`，写明 `Vec<U>` 不满足（`E0327`），基例补 `arena []U` / `arena(mut) []U`；触点补删除 `FROZEN_STORABLE` 与翻转 `Vec<i64>` 断言 | 卷首前提、9.1 第 3 条、9.2 判定、9.6 #5、9.7 |
| B2 超 trait 应为 `TrivialCopy` | 接受。改为 `ArenaStorable: TrivialCopy`，说明闭包同时得到 `TrivialCopy` 与 `NonView`、对 K1 复制判定与 `paramAnswer` 的影响 | 9.2、9.5 第 4 条、9.6 #9、9.7、9.8 A1 |
| M1-1 `arena []T` 豁免 `Boxable` | 接受 | 9.3 表第 2 行、9.7 |
| M1-2 `paramAnswer` 无约束答“否” | 接受，并写明 `evalAutoMarker` 的 `!== "no"` 口径与测试翻转 | 9.2 形参判定、9.7 |
| M1-3 去重落点写错 | 接受。改写为三条口径：合并报一条、具体类型（含 `BumpArena` 泛型方法的具体实参）报 `E0327` 且同语句不重复、`E0304` 优先 | 9.3 诊断口径第 1～3 条、9.6 #1/#6 |
| M1-4 泛型别名展开 | 接受，列出四种展开的报码 | 9.3 诊断口径第 4 条、9.6 #13、9.7 |
| M2 §9.6 #2 与规则矛盾、匿名 struct | 接受。#2 改具名 `struct Pair`，弱柄单列为 #3（报 `E0515`）与 #4（切片 API 合法） | 9.6 #2～#4 |
| M3 触点漏列 | 接受，补齐解析器白名单、`evalAutoMarker` 等检查器函数、`type_utils.ts`、`codes.ts`、next/00、next/01 §1.1.1、next/08（7→8 项）、next/10、P-31 #18 注记 | 9.7 |
| Minor 1 复合类型与排除项 | 接受 | 9.2 判定 |
| Minor 2 ABI / 字典无影响 | 接受 | 9.2 末条 |
| Minor 3 L0 推演展开与 `T?` 边界 | 接受。展开为七条路径（新增 `arena []T` 元素路径），写明 `T?` 代入 `arena U` / 弱柄归层 2 | 9.5 |
| G.4 对 A1～A5 的意见 | 与评审建议一致，均推荐 A | 9.8 |

---

## 附录 I：§9 `v2` 定点复核通过与拍板结论（2026-11-23）

### I.1 定点复核（`agy-code`，2026-11-23）

- **复核对象**：§9 `v2`（提交 `bfd29c3c`）及附录 H 对账表。
- **核对结论**：**核对通过（PASS）**。附录 G 的全部 2 Blocker（B1 裁撤冻结 `Vec` 并补 `arena []U` / `arena(mut) []U` 基例、B2 `ArenaStorable: TrivialCopy`）、3 Major（M1 四项细则、M2 正反例弱柄分拆与具名 `struct Pair`、M3 全量触点补齐）与 3 Minor 均已闭环；附录 G 原文未改动，`docs_audit.ts` 失效链接 `0` 个。仅修正 §9.2 公式排版转义字符一处（不涉语义）。

### I.2 用户拍板结论（2026-11-23）

**2026-11-23，用户拍板：“全部按推荐”。** §9.8 A1～A5 全部采纳推荐项 **A**：

| # | 事项 | 拍板 |
| :-: | :--- | :--- |
| **A1** | 将 `ArenaStorable` 做成内建自动标记特征取代泛型两阶段检查 | **A**：在 `marker.jni` 新增 `pub trait ArenaStorable: TrivialCopy {}`（经传递闭包同时蕴含 `TrivialCopy` 与 `NonView`），泛型定义处按签名闭环检查，移出两阶段名单并同步收窄台账 `D127` |
| **A2** | `arena T` 的内层要求 | **A**：`Boxable + ArenaStorable` 分别检查，同一位置双缺时合并报一条 `E0515`（提示补 `<T: Boxable + ArenaStorable>`，可用约束别名）；`arena []T` 豁免 `Boxable` 仅查元素 `ArenaStorable` |
| **A3** | 诊断码口径 | **A**：泛型缺约束与泛型实参不满足报 `E0515`；具体类型（含 `BumpArena` 泛型方法的具体实参）维持 `E0327`，按 §9.3 四条口径执行去重、`E0304` 优先与泛型别名展开报码 |
| **A4** | `P-33 Q7-B′` 用户 trait 超 trait 白名单是否加入 `ArenaStorable` | **A**：加入白名单（`USER_ALLOWED_SUPERTRAIT_MARKERS` 扩为 `NonView` / `Boxable` / `ArenaStorable`），允许 `trait Node: ArenaStorable` |
| **A5** | 实施时机 | **A**：规范卷、真值源、生成物、解析器/检查器与语料整体随 `S2.3-1` 同批切换；保持 [`T-20261122-s2-3-0-arena-spec`](../../../../handoff/T-20261122-s2-3-0-arena-spec.md) 交接单不动 |
