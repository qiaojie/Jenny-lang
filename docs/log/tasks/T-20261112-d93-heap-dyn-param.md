# T-20261112-d93-heap-dyn-param：`heap dyn` 作形参的误报与向下转型的剩余项（`D93`、`D92` 保留项）

- **Agent：** claude-code
- **状态：** 🔎 自检通过，待独立验收
- **来源：** [交接文档](../../handoff/T-20261112-d93-heap-dyn-param.md)；[T6 验收报告](../../tests/2026-11-12_s2_1c_t6_acceptance.md) §7.3、§7.4；[台账](../../tests/2026-11-06_r15_deferred_issues.md) `D92`、`D93`
- **分支和起点：** 新分支 `D93`，从 `develop` `238e0e4a` 拉出
- **提交：** `968cded8`（修复 + 语料 + 台账状态 + 回测清单 E16 行）；本日志与汇总见 `git log --grep='^Task: T-20261112-d93-heap-dyn-param'`
- **不动：** 向下转型的其它规则；`dyn` 的其它擦除规则。规范正文没改——`next/01` §2.3 第 355 行的 `D92 ①` 条文写的是“具体类型”，本来就包括内建与标量。

## 1. 现状与根因（起点 `238e0e4a`，`jenny check`）

| 项 | 探针 | 现状 |
| :-- | :-- | :-- |
| D93 | `f(d)`（只读）、`f(mut d)`、`f(own d)`、`return own d`、`val e: heap dyn Show = own d`、`H { d: own d }`、`f(d)` 到 `heap? dyn Show` 形参 | 8 个探针全报 `E0203` |
| D93 | 栈 `dyn Show` 传进 `heap dyn` 形参；`[]i64` 切片传进 `heap dyn` | 报 `E0203` + `E0345`（正确，对照组） |
| D93 | `heap fn` 形参传 `heap fn` 值；`[2]heap dyn` 数组形参 | 零诊断（本来就对，对照组） |
| D92 保留项 | `heap dyn Show` 上 `if d is i64(x)`（`i64` 没实现 `Show`）；`match` 臂 `String(s)`；栈 `dyn` 上 `f64(x)`；`Vec<i64>(v)` | 都零诊断 |

**D93 根因：** `checkErasureLeaf` 里的 `rejectHeapViewErasure` 先把实参类型外层的 `heap` / `gc` 剥掉再问内层是不是视图；`heap dyn Show` 剥成 `dyn Show`，而裸 `dyn` 是栈借用胖指针（视图），于是已经是 `heap dyn` 的值被当成了视图。只有一处判定点，所有入口（实参、`return`、绑定初值、字段、`heap?` 形参）都经 `assertCompat` 的叶子走到这里，所以改一处。

**D92 保留项根因：** `checkPatternShape` 的向下转型分支用 `idx.structs.has(cn) || idx.enums.has(cn)` 限定要判的具体类型，内建与标量不在其内，`satisfiesTrait` 本身对它们是会判的（标量、`str` / `String`、泛型内建都走 `traitImplFor`）。

## 2. 修复表

| 项 | 修法 | 修法性质 | 新增语料 |
| :-- | :-- | :-- | :-- |
| **D93** | `rejectHeapViewErasure`：外层是 `heap` / `gc` 且内层是 `dyn` 时，值自己就是堆（托管）盒，返回“不是视图”；其余（裸 `dyn`、切片、`str` 等视图）仍按原路径 | 根本（单一判定点，没有加第二处判定） | `E0203-P6`（正）、`E0203-N8`（成对反例） |
| **D92 保留项** | 向下转型的 trait 实现判定，把限定条件从“已声明的结构体 / 枚举”放宽到“名字能解析为已声明或内建类型（`resolveTypeName(cn) === "declared"`）且不是泛型占位”；仍复用 `satisfiesTrait`，泛型形参与外部不透明名不判 | 根本（复用既有判定，只放宽适用范围） | `E0345-N149`、`N150`（`match` / `f64` / `Vec<i64>` 三处）、`E0345-P49`（正） |

同类路径核对：D93 的 8 个入口（只读、`mut`、`own`、`return`、绑定、字段、`heap?`、`heap fn`、数组元素）改后全部零诊断；`gc dyn` 与 `heap dyn` 走同一个判定（`gc` 要 `--allow-vnext`，本任务没有单独造 `gc dyn` 的语料）。D92 的四个入口（`is`、`match`、栈 `dyn`、泛型内建）改后全部报 `E0345`，给了 `impl Show for i64` / `String` / `Vec<i64>` 之后零诊断。

## 3. G2：先红

先写探针、后改的代码（探针 8 红已在改前实测）。语料补进之后，在起点 `decl_check.ts` 的导出副本上跑 `spec_corpus --strict`：**4 条红**（`E0203-P6`、`E0345-P49` 多报 `E0203`；`E0345-N149`、`N150` 缺 `E0345`）；`E0203-N8` 在修前修后都过（成对反例，本来就该报）。

## 4. 提交态自检（G4，`968cded8` 导出副本）

| 项 | 结果 |
| :-- | :-- |
| `node tools/regress.ts --full` | **36 / 36**，`--cross-check` 826 条 × 3 方式差异 0 |
| `node tools/regress.ts --catalog` | 出处 309 个 ID，清单 309 个 ID，一致 |
| `spec_corpus --strict` | 826 条：run 763 / 763，gap 59，known 4（起点 821 条，+5） |
| `fuzz.ts --n 3000 --seed 20261701`（新种子） | 健全性缺陷 0（内存）/ 0（类型）；R5b 变异后不可达语句变多的变异体 0 |
| 补丁指标（`patch_census.py`，对起点） | S 47、F 21、T 6、R 262、W 99、K 34、G 9，**与起点完全相同**，增减 0 |
| 运行断言 | `E0203-P6`、`E0345-P49` 的 `go` 真执行通过（只读 / `mut` / `own` 传参、`own` 返回、结构体字段持有；`mut` 传参改后 `jenny run --fn main` 也通过） |

**撤回变异（导出副本，每个根因一刀）：**

| 变异 | 结果 |
| :-- | :-- |
| 撤回 D93 的 `inner.kind === "TypeDyn"` 早返回 | `E0203-P6`、`E0345-P49` 红（2 条，多报 `E0203`） |
| 撤回 D92 保留项的放宽（回到只判结构体 / 枚举） | `E0345-N149`、`N150` 红（2 条，缺 `E0345`） |

## 5. 修法性质

根本 2 项、补丁 0 项、临时措施 0 项；补丁指标增减 0。

## 6. 新发现（请验收线核实后登记台账）

**`jrt` 对标量作向下转型目标不命中：** `impl Show for i64`、`val b: heap dyn Show = new heap 5` 后 `b.show() == 5` 成立，但 `if b is i64(x)` 不命中（`f(b)` 落到 `return -1`，原期望 `1005`）。结构体、枚举的向下转型命中正常（`E0319-P6`）。这是运行期的原有限制，不在本任务范围（“不改向下转型的其它规则”），所以 `E0345-P49` 只断言结构体命中与 `b.show()`，没有断言标量命中；检查器那一侧（本任务）已经按规范判 trait 实现。

## 7. 没做 / 交接

- 提交号：`968cded8`。声称关闭的发现项：`D93`（全部）、`D92`（保留项，至此 `D92` 全部做完）；两项状态在台账里写“已修，自检通过，待验收线关闭”。
- 回测清单：这条分支基于 `develop`，`develop` 上 E15 / E34 / E36 三行的基线本来就没随 `S2.2-0` 更新（`S2.2` 侧已更新）；本任务只更新 E16 一行（821 → 826，加说明）。与 `S2.2` 合流后 E16 行会再有一次文本冲突，由后合入的一方按“基线以合流实测为准”处理。
- 没有 `gc dyn` 的单独语料（需要 `--allow-vnext`），与 `heap dyn` 共用同一处判定。
- 不推送；下一步交 `claude-acceptance` 验收，关闭 `D92`、`D93`。
