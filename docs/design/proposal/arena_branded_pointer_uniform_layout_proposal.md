# `arena('a) T` 品牌指针统一 16B 布局化简提案（移除 D.9 字段 8B 瘦存储分裂）

> **状态**：草案（待用户拍板）
> **提出日期**：2026-10-29
> **遵循宪章**：[`AGENTS.md`](../../AGENTS.md) §3.3（改语言的流程）、§4 第 1–3 条（先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化）
> **关联规划**：[`next_full_implementation_plan.md`](./next_full_implementation_plan.md)（阶段 2 S2.3 `next/04` Arena 实现前置）

---

## 1. 背景与动机

在 [`next/04 Arena`](../design/specs/next/04_arena.md) 第六轮拍板中，同时引入了两项设计：
1. **品牌参数类型染色（`BumpArena<'a>` / `arena('a) T`，附录 D.10）**：通过名义品牌 `'a` 在编译期静态证明指针非空且与所属 `BumpArena<'a>` 同源同寿，从而免除 `.get()?` 调用、支持 `p.field` 零开销直接访问；
2. **品牌瘦指针字段存储（附录 D.9，第 26 条）**：为了在结构体字段里省 8 字节，规定 `arena('a) T` 的物理表示是“**（类型 × 存储语境）的二元函数**”——**在局部变量、参数、返回值等边界 ABI 上是 16B `{ idx: u32, gen: u32, obj: *T }`，但在结构体字段存储语境下压缩为 8B `{ obj: *T }`（`arena('a) str` 压缩为 16B `{ ptr, len }`），并在读取加载时从宿主 `self.arena` 动态补全 `(idx, gen)` 展宽回 16B**。

在为阶段 2（S2.3 Arena 落地）做代码生成审视时，我们发现 **D.9“字段 8B 瘦存储 + 加载展宽”存在 3 个严重的结构性冲突与规则膨胀**：

### 1.1 代码生成死角：非宿主节点（如 `Node`）的字段读取时根本拿不到 `self.arena`

看 [`next/04` 附录 D.1 / D.10](../design/specs/next/04_arena.md) 的核心示例：
```jenny fragment
struct Node {
    parent: arena('a) Node
    childs: arena('a) Vec<arena('a) Node>
}
struct Document {
    arena: BumpArena<'a>
    root: arena('a) Node
}
```
- `Document` 是拥有 `arena: BumpArena<'a>` 字段的品牌宿主，但 **`Node` 本身是分配在 arena 内部的节点，它并没有 `arena: BumpArena<'a>` 字段**！
- 当代码持有 `n: arena('a) Node` 并读取 `val p: arena('a) Node = n.parent`（或将 `n.parent` 传参、展宽为 `arena Node`）时：如果 `Node.parent` 在内存里只有 8B `obj`，读取点手头只有 `n`（甚至在只接收 `n: arena('a) Node` 的辅助函数里），上下文里根本没有 `self.arena`！
- 要想在读取 `n.parent` 时拼出 16B 的 `(idx, gen, obj)`，要么被迫从外层一路隐式传递 `(idx, gen)`，要么根本无法从 `8B` 展宽为 `16B`——**实际上，因为 `n` 本身若已是 16B 才能从 `n` 读 `(idx, gen)`，一旦放进容器或独立 struct，来源链就会断裂**。

### 1.2 破坏泛型单态化与容器布局一致性（催生 `F-06` 瘦元素容器禁令与 `to_fat()`）

- 在泛型容器 `Vec<arena('a) Node>` 或 `HashMap<String, arena('a) Node>` 中，容器的元素槽位是“字段/元素存储语境”还是“边界语境”？
- 因为 D.9 把容器元素也算作 8B 瘦存储，导致：
  1. 从 `vec[i]` 取出的元素或 `vec.as_slice() -> []arena('a) Node` 无法直接产生 16B 元素的切片视图（因为内存里每个元素只有 8B，而切片消费者按边界 ABI 期望 16B！）；
  2. 被迫在 [`next/04 §0.1` 第 26 条 / 附录 D.9](../design/specs/next/04_arena.md) 发明一条特殊禁令 **`F-06`（瘦元素容器禁离品牌宿主）**，规定 `Vec<arena('a) T>` 不能返回或 `own` 移出宿主，并额外发明一个 `.to_fat()` 方法做 $O(n)$ 堆重分配拷贝转换！

### 1.3 混淆了“静态免检证明（品牌 `'a`）”与“物理位宽微优化（8B 瘦指针）”

- 品牌参数 `'a` 解决的核心痛点是：**让自引用图/AST 节点遍历可以写 `node.left.val` 而不必每步写 `node.left.get()?.val` 且零运行期表项检查**；
- 这一核心收益 **100% 来自类型系统对品牌 `'a` 的静态存活与非空证明**，与指针在字段里占 8B 还是 16B 毫无关系！为了省 8 字节字段空间而让同一个类型在字段与变量中拥有不同 `sizeof`，完全违背了 [`AGENTS.md §4` 第 3 条（R-B）](../../AGENTS.md)。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../AGENTS.md)）

- **A（编码心智负担最低）**：**显著降低**。删除“瘦元素容器禁离品牌宿主”与 `.to_fat()` 逃生舱；`arena('a) T` 在任何位置（局部变量、参数、结构体字段、容器元素、切片）都是同一个 16B 类型。
- **B（编译期形式化安全）**：**100% 保持不变，且消除加载展宽死角**。
  - 品牌 `'a` 的全部静态性质保留：`BumpArena<'a>` 每求值新鲜铸造（`F-01`）、宿主 `arena` 字段写一次三件套（`F-02` / `E0333`）、宿主禁部分解构（`F-05` / `E0334`）、单品牌宿主（`E0332`）、跨品牌失配报错（`E0321`）、未品牌转品牌须显式 `x.narrow_to(host)?`（`E0330`）；
  - 品牌字段 `arena('a) T` 转为未品牌 `arena T`（擦除品牌）在任何位置（包括 `Vec<arena('a) T>` 整体或切片）都是 **100% 零指令同构退化**。
- **C（性能目标）**：
  - **指令路径更快**：字段加载与品牌擦除不再需要拼装 `(idx, gen)`，容器不再需要 $O(n)$ `to_fat()` 重分配；在品牌作用域内直接访问 `p.field` 依然直接读取 `p.obj->field`（0 表查询、0 分支）；
  - **空间代价**：arena 节点内的指针字段从 8B 变为标准 16B（与普通 `arena T` 一致）。若未来 C99 后端在全程序确定性布局下想做指针压缩，可作为纯后端 L2 透明优化，不进入语言规范。

---

## 3. 核心设计变更

### 3.1 物理表示全语境统一（删除 D.9 瘦指针分叉）

| 类型 | 全语境统一物理表示（局部 / 参数 / 字段 / 容器元素） | 可空表示 | 说明 |
| :--- | :--- | :--- | :--- |
| `arena T` / `arena(mut) T` | **16B `{ idx: u32, gen: u32, obj: *T }`** | 内建可空（`idx = u32::MAX`），`arena? T` 报 `E0331` | 访问前须 `get()` / `get_opt()` / `get_mut()`（除非局部推导免检） |
| `arena('a) T` / `arena(mut, 'a) T` | **16B `{ idx: u32, gen: u32, obj: *T }`** | 本身非空；可空写 **`arena('a)? T`**（以 `idx = u32::MAX` 编码 `null`，仍为 **16B 零膨胀**） | 品牌作用域内直接 `.field` 访问（直接解引用 `obj`，免查表） |
| `arena str` | **24B `{ idx: u32, gen: u32, ptr: *const u8, len: u64 }`** | 内建可空（`idx = u32::MAX`），`arena? str` 报 `E0331` | 读取时校验表项代际号 |
| `arena('a) str` | **24B `{ idx: u32, gen: u32, ptr: *const u8, len: u64 }`** | 本身非空；可空写 **`arena('a)? str`**（`idx = u32::MAX`，**24B 零膨胀**） | 品牌作用域内直接读取 |

### 3.2 配套简化的规则

1. **删除“表示 =（类型 × 存储语境）二元函数”与字段 8B 特例**：
   - `sizeof(arena('a) T)` 恒为 16B，`sizeof(arena('a) str)` 恒为 24B；
   - 品牌擦除 `arena('a) T <: arena T`（以及 `arena('a)? T <: arena T`）在值和位模式上是 **100% 恒等映射（No-op）**。
2. **删除 `F-06`“瘦元素容器禁离品牌宿主”与 `.to_fat()` API**：
   - `Vec<arena('a) T>` 中的元素本身已是完整的 16B `{ idx, gen, obj }`；离开品牌宿主或擦除品牌时直接退化为 `Vec<arena T>`，无需任何运行期转换。
3. **保留 `x.narrow_to(host_or_arena)?`（`E0330_ARENA_NARROW_REQUIRES_CALL`）**：
   - 将未品牌的 `x: arena T` 赋给带品牌的 `arena('a) T` 位置时，若编译期不能静态证明同源，仍须显式调用 `x.narrow_to(a)?`（运行期校验 `x` 非空、未失效且 `x.idx == a.idx && x.gen == a.gen`，通过后返回同一 16B 位模式的 `arena('a) T`，失败返回 `ArenaError.Invalid` / `ArenaError.BrandMismatch`），保证品牌 `'a` 的“非空 + 同源”静态不变量 100% 严密。

---

## 4. 受影响的规范卷与文件清单

| 类别 | 文件路径 | 修改内容 |
| :--- | :--- | :--- |
| **L0 公理卷** | [`docs/design/specs/core/00_memory_model.md`](../design/specs/core/00_memory_model.md) | §1 Arena 行、§3.2 表示矩阵 `arena('a) T` 与 `arena('a) str` 行、§8 可空统一表第 194 行：删去“字段存储语境 8B / 16B”分裂，统一为 16B / 24B |
| **vNext Arena 卷** | [`docs/design/specs/next/04_arena.md`](../design/specs/next/04_arena.md) | 页首、§0.1 第 11 / 26 / 43 条、§3.1、§4.5、§4.6、§6.5、附录 D.7 / D.9 / D.10：废止 D.9 8B 瘦指针存储与 `F-06` 瘦元素容器禁令 / `to_fat()`，保留品牌染色（D.10）与 `narrow_to`（`E0330`） |
| **整体实施计划** | [`docs/plan/next_full_implementation_plan.md`](./next_full_implementation_plan.md) | S2.3 `next/04` 实现范围按统一 16B / 24B 布局执行 |

---

## 5. 合并时机评估

- **对当前已实现代码的影响**：**0 行代码冲突**（`next/04` Arena 排在阶段 2 的 S2.3 切片，当前仅解析器支持 `arena('a) T` 类型语法，尚未实现布局与代码生成）。
- **推荐合并窗口**：与 [`string_two_state_simplification_proposal.md`](./string_two_state_simplification_proposal.md)、[`async_frame_non_moving_proposal.md`](./async_frame_non_moving_proposal.md) **同批在当前窗口（S1.1 收口切入 S1.2 前）合入规范**，确保阶段 2 S2.3 开工时直接照统一 16B 布局实现。
