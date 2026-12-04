# `arena('a) T` 品牌指针统一 16B 布局化简提案（移除 D.9 字段 8B 瘦存储分裂）

> **状态**：已落地（2026-10-30，规范切片 M-S2，日志见 [`2026-10-30_memory_simplification_landing.md`](../../log/2026-10-30_memory_simplification_landing.md)、回测见 [`2026-10-30_memory_simplification_landing_regression.md`](../../tests/2026-10-30_memory_simplification_landing_regression.md)，待验收线独立验收）。草案曾按 [2026-10-30 评审报告](../../tests/2026-10-30_memory_simplification_proposals_review.md) 修订
> **提出日期**：2026-10-29（2026-10-30 修订）
> **遵循宪章**：[`AGENTS.md`](../../../AGENTS.md) §3.3（改语言的流程）、§4（v2.0 教训，尤其第 1 条先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化、R-D 不做过度承诺）
> **关联规划**：[`next_full_implementation_plan.md`](../next_full_implementation_plan.md)（阶段 2 S2.3 `next/04` Arena 实现前置）

---

## 1. 背景与动机（按评审报告 §5.1 修订）

在 [`next/04 Arena`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md) 第六轮拍板中，同时引入了两项正交的设计：
1. **品牌参数类型染色（`BumpArena<'a>` / `arena('a) T`，附录 D.10）**：通过名义品牌 `'a` 在编译期静态证明指针非空且与所属 `BumpArena<'a>` 同源同寿，从而免除 `.get()?` 调用、支持 `p.field` 零开销直接访问；
2. **品牌瘦指针字段存储（附录 D.9，§0.1 第 26 条）**：为了在结构体字段与容器元素里省 8 字节，规定 `arena('a) T` 的物理表示是“**（类型 × 存储语境）的二元函数**”——**在局部变量、参数、返回值等边界 ABI 上是 16B `{ idx: u32, gen: u32, obj: *T }`，但在结构体字段与容器元素存储语境下压缩为 8B `{ obj: *T }`（`arena('a) str` 压缩为 16B `{ ptr, len }`），并在加载到边界时动态补全 `(idx, gen)` 展宽回 16B**。

经 [2026-10-30 提案评审](../../tests/2026-10-30_memory_simplification_proposals_review.md) §5.1 核实：虽然对于普通结构体字段读取 `n.parent`（其中基指针 `n: arena('a) Node` 在局部/参数边界上已是 16B，且同一品牌 `'a` 下全部指针属于同一个 arena），编译器可以从基指针 `n` 本身借用 `(idx, gen)` 完成逐级展宽，但 **D.9“字段/元素 8B 瘦存储”依然带来了两项确凿的 R-A / R-B 规则代价**：

### 1.1 代价一：物理表示成为“（类型 × 存储语境）的二元函数”，需完备枚举展宽 / 收窄点（R-A / R-B）

- 同一个类型 `arena('a) T` 在结构体字段与容器元素中 `sizeof = 8B`，而在局部变量、函数参数、返回值中 `sizeof = 16B`（`arena('a) str` 在字段中 16B、在边界上 24B）；
- 类型大小与布局随存储语境分裂，迫使规范与编译器必须**完备枚举每一处“字段存储语境 ↔ 边界语境”的隐式展宽与收窄点**（[`next/04` 附录 B 第 23 条](../../design/archive/v0.2-working-specs/specs/next/04_arena.md) 已将其列为待办风险项：解引用、字段读取、字段写入、模式匹配解构、元组/枚举构造、泛型单态化等），一旦漏列某处语法位置就会产生 ABI 位宽错位，是典型的 R-A / R-B 形态。

### 1.2 代价二：容器与切片元素没有基指针可借，被迫引入 `F-06` 禁令与 $O(n)$ `to_fat()`

- 当 `arena('a) T` 作为容器元素（如 `Vec<arena('a) Node>`）或切片元素（`[]arena('a) Node`）时，容器或切片本身并不是一个携带 `'a` 品牌的 16B `arena('a)` 基指针；
- 若容器内每个元素按 8B 瘦格式存放：
  1. 一旦容器离开品牌宿主或擦除品牌为 `Vec<arena Node>`，既没有基指针可借用 `(idx, gen)`，内存中 8B 的元素步长也与边界 ABI 16B 的元素步长物理不兼容，无法零拷贝退化或取 `[]arena('a) Node` 切片；
  2. 为修补这一缺口，[`next/04 §0.1` 第 26 条 / 附录 D.9](../../design/archive/v0.2-working-specs/specs/next/04_arena.md) 不得不引入特殊禁令 **`F-06`（瘦元素容器禁离品牌宿主）**，规定 `Vec<arena('a) T>` 禁止返回或 `own` 移出宿主，并额外发明 `.to_fat()` 方法做 $O(n)$ 堆重分配与逐元素展宽拷贝。

### 1.3 静态免检证明（品牌 `'a`）与物理位宽（8B vs 16B）完全正交

- 品牌参数 `'a` 解决的核心痛点是：**让自引用图 / AST 节点遍历可以写 `node.left.val` 而不必每步写 `node.left.get()?.val` 且零运行期表项检查**；
- 这一核心收益 **100% 来自类型系统对品牌 `'a` 的静态存活与非空证明**，与指针在字段里占 8B 还是 16B 无关。去掉 8B 字段瘦存储分裂后，直接字段访问 `p.field` 依然直接解引用 `p.obj->field`（0 查表、0 分支）。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../../AGENTS.md)、R-D）

- **A（编码心智负担最低）**：**显著降低**。删除“瘦元素容器禁离品牌宿主（`F-06`）”与 `.to_fat()` 转换方法；`arena('a) T` 在任何位置（局部变量、参数、结构体字段、枚举载荷、容器元素、切片）都是同一个 16B 类型。
- **B（编译期形式化安全）**：**100% 保持不变，且消除语境展宽/收窄枚举负担**。
  - 品牌 `'a` 的全部静态性质保留：`BumpArena<'a>` 每求值新鲜铸造（`F-01`）、宿主 `arena` 字段写一次三件套（`F-02` / `E0333`）、宿主禁部分解构（`F-05` / `E0334`）、单品牌宿主（`E0332`）、跨品牌失配报错（`E0321`）、未品牌转品牌须显式 `x.narrow_to(host)?`（`E0330`）；
  - 品牌擦除 `arena('a) T <: arena T`（及可空 `arena('a)? T <: arena T`）在任何位置（包括 `Vec<arena('a) T>` 整体或切片）都是 **100% 零指令位恒等退化**。
- **C（性能目标与代价，遵循 R-D，评审报告 §5.2、§5.3）**：
  - **正向收益**：字段加载与品牌擦除无需拼装 `(idx, gen)`，容器离开宿主无需 $O(n)$ `to_fat()` 重分配拷贝；在品牌作用域内直接访问 `p.field` 依然直接读取 `p.obj->field`（0 表查询、0 分支）；
  - **C 侧空间代价**：在以 arena 为主的 AST、图等负载中，节点内的品牌指针字段从 8B 变为 16B（`arena('a) str` 字段从 16B 变为 24B）；
  - **内存占用与缓存吞吐变化：目标值（待实测，阶段 4 S4.2 C99 后端实测回填）**；
  - 注：因为 `sizeof` 进入类型布局与 ABI，指针位宽改变属于可观察变化，不能由后端做所谓“透明压缩”；未来若经阶段 4 实测确需压缩，须另立规范提案（评审报告 §5.3）。

---

## 3. 核心设计变更

### 3.1 物理表示全语境统一（删除 D.9 瘦指针分叉）

| 类型 | 全语境统一物理表示（局部 / 参数 / 字段 / 容器元素） | 可空表示与编码 | 说明 |
| :--- | :--- | :--- | :--- |
| `arena T` / `arena(mut) T` | **16B `{ idx: u32, gen: u32, obj: *T }`** | 内建可空（以 **`idx = u32::MAX`** 编码 `null`），写 `arena? T` 报 `E0331` | 访问前须 `get()` / `get_opt()` / `get_mut()`（除非局部推导免检） |
| `arena('a) T` / `arena(mut, 'a) T` | **16B `{ idx: u32, gen: u32, obj: *T }`** | 本身非空；可空写 **`arena('a)? T`**（同样以 **`idx = u32::MAX`** 编码 `null`，仍为 **16B 零膨胀**） | 品牌作用域内直接 `.field` 访问（直接解引用 `obj`，免查表） |
| `arena str` | **24B `{ idx: u32, gen: u32, ptr: *const u8, len: u64 }`** | 内建可空（以 **`idx = u32::MAX`** 编码 `null`），写 `arena? str` 报 `E0331` | 读取时校验表项代际号 |
| `arena('a) str` | **24B `{ idx: u32, gen: u32, ptr: *const u8, len: u64 }`** | 本身非空；可空写 **`arena('a)? str`**（以 **`idx = u32::MAX`** 编码 `null`，**24B 零膨胀**） | 品牌作用域内直接读取 |

### 3.2 配套简化的规则

1. **删除“表示 =（类型 × 存储语境）二元函数”与字段 8B 特例**：
   - `sizeof(arena('a) T)` 與 `sizeof(arena('a)? T)` 在一切存储语境下恒为 **16B**；`sizeof(arena('a) str)` 与 `sizeof(arena('a)? str)` 在一切存储语境下恒为 **24B**；
   - 删除 [`next/04` 附录 B 第 23 条](../../design/archive/v0.2-working-specs/specs/next/04_arena.md)“品牌展宽与收窄点的完备枚举”待办项。
2. **非空与可空品牌擦除在位模式上均 100% 恒等（评审报告 §5.4）**：
   - 非空品牌擦除 `arena('a) T <: arena T`（及 `arena('a) str <: arena str`）是位恒等映射（No-op）；
   - 可空品牌指针 `arena('a)? T` 的 `null` 编码从原 D.9 的“瘦存储 `obj = 0`”统一为 **`idx = u32::MAX`**（与 `arena T` 的内建 `null` 编码完全相同），因此**可空品牌擦除 `arena('a)? T <: arena T`（及 `arena('a)? str <: arena str`）在非空值与 `null` 值上同样是 100% 位恒等映射（No-op）**。
3. **删除 `F-06`“瘦元素容器禁离品牌宿主”与 `.to_fat()` API**：
   - `Vec<arena('a) T>` 中的元素本身已是完整的 16B `{ idx, gen, obj }`；离开品牌宿主或擦除品牌时直接零开销退化为 `Vec<arena T>`，无需任何运行期转换。
4. **保留 `x.narrow_to(host_or_arena)?`（`E0330_ARENA_NARROW_REQUIRES_CALL`）**：
   - 将未品牌的 `x: arena T` 赋给带品牌的 `arena('a) T` 位置时，若编译期不能静态证明同源，仍须显式调用 `x.narrow_to(a)?`（运行期校验 `x` 非空、未失效且 `x.idx == a.idx && x.gen == a.gen`，通过后返回同一 16B 位模式的 `arena('a) T`，失败返回 `ArenaError.Invalid` / `ArenaError.BrandMismatch`），保证品牌 `'a` 的“非空 + 同源”静态不变量 100% 严密。

---

## 4. 受影响的规范卷与文件清单

| 类别 | 文件路径 |具体修改位置与内容 |
| :--- | :--- | :--- |
| **L0 公理卷** | [`docs/design/specs/core/00_memory_model.md`](../../design/archive/v0.2-working-specs/specs/core/00_memory_model.md) | 1. **§1 域表 Arena 行**：删去“字段存储瘦指针 8B / 16B”表述；<br>2. **§3.2 表示矩阵**：`arena('a) T` 与 `arena('a) str` 行删去“字段存储语境 8B / 16B”分裂，统一为全语境 16B / 24B；<br>3. **§8 可空统一表（第 194 行）**：`arena('a)? T` 空值表示从“瘦存储 `obj = 0` / 边界 `idx = u32::MAX`”统一为全语境 `idx = u32::MAX`（16B / 24B 零膨胀，擦除为 `arena T` 在 `null` 上同样位恒等）。 |
| **vNext Arena 卷** | [`docs/design/specs/next/04_arena.md`](../../design/archive/v0.2-working-specs/specs/next/04_arena.md) | 1. **页首决策摘要 & §0.1 第 11 / 26 / 43 条**：废止 D.9 字段 8B 瘦指针存储、`F-06` 瘦元素容器禁离品牌宿主与 `.to_fat()`，保留品牌染色（D.10）与 `narrow_to`（`E0330`）；<br>2. **§3.1 物理表示 & §4.5 / §4.6 / §6.5**：统一 `arena('a) T` 为 16B、`arena('a) str` 为 24B，`arena('a)? T` 以 `idx = u32::MAX` 编码 `null`；<br>3. **附录 B 第 23 条 & 附录 D.7 / D.9 / D.10**：关闭附录 B 第 23 条（无语境位宽分裂），附录 D.9 标为已被统一 16B 布局取代。 |
| **整体实施计划** | [`docs/plan/next_full_implementation_plan.md`](../next_full_implementation_plan.md) | **§4.3 S2.3**：明确 `next/04` Arena 按全语境统一 16B / 24B 布局实现。 |

---

## 5. 回测计划与落地顺序（[`AGENTS.md §3.3` 第 4–5 条](../../../AGENTS.md)，评审报告 §6.2、§6.3）

### 5.1 按 [`regression_catalog.md`](../../design/specs/tests/regression_catalog.md) §2 反查的公理与 §3 用例回测

1. **§2 位置反查结果**：
   - 本提案触及 `core/00 §1 / §3.2 / §8`、`next/04 §0.1 / §3.1 / §4.5 / §4.6 / §6.5 / 附录 B / 附录 D`；
   - 反查需回测的公理：**`A5`、`A9`、`A11`、`A12`、`A15`**。
2. **§3 用例与纸面推演核对**：
   - **35 号语料（E14）**：核对 `A11-N1`（`E0322`）、`A11-P1`（`ArenaError.Invalid`）、`A12-N1`（`E0327`）、`A15-N1`（`E0329`），确认全部用例语法与期望不变；
   - **34 号（`34-F1`–`34-F5`）与 K5 论证稿 §4（`J2`、`J6`、`J14`）**：按原出处推导链重推——`J14`（品牌 × 冷 `Fiber`）与品牌擦除在统一 16B 布局下不再依赖宿主加载展宽，推导链直接成立，在落地日志中登记；
   - **规范语料（E16）**：核对 `compiler/tests/spec_corpus/` 下 `E0321`–`E0325`、`E0327`–`E0334` 全部用例（`F-06` 未单独分配诊断码），现行/vnext 码集合与语料条数不变。

### 5.2 `regress.ts` 可执行套件基线预期

- 落地切片执行 `node compiler/tools/regress.ts` 全套 E1–E24：
  - `E1`–`E14`、`E16`–`E24` 基线数字**全部保持不变**；
  - `E15`（`spec_audit.ts`）：若 `next/04` 删去 `.to_fat()` 示例块，在落地日志中记录 D4/D5 块数变化并同步更新 `regression_catalog.md §1 E15`。

### 5.3 落地顺序（评审报告 §6.3）

- 本提案（P-A）作为**独立的规范切片**落地，不夹在代码实现切片中，由验收线独立验收；
- 必须在阶段 2 **`S2.3`（Arena 胖指针、品牌与 KR 守卫）开工前**完成落地，确保 `S2.3` 直接按统一 16B / 24B 布局实现。
