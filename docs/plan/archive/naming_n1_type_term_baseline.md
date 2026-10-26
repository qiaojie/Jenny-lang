# 命名统一 N1：规范化类型项导出与迁移前基线

> **状态**：**完成**（2026-10-24）——前置修复 `f03ce04`、实现 `2ac4f10`、tag `pre-naming-unification`；日志 [`../log/2026-10-24_naming_n1.md`](../../log/2026-10-24_naming_n1.md)。
> **上游**：[`./naming_unification_proposal.md`](../backlog/naming_unification_proposal.md) §8.1 N1（差分路线，拍板 `a0e963b`）；N0 收口 `361310e`。
> **下游**：N2 一次性迁移后，用同一导出器导出新语料，与本基线做结构差分（N3）。

---

## 1. 目标

给现行编译器加一个**与拼写无关**的类型项投影，把迁移面上的每个“存储/引用构造位点”投影成语义项，导出全量语料基线，打 tag `pre-naming-unification`。N3 判据：迁移后语料的语义项序列与基线逐段相等，差异逐条有据。

## 2. 语料摸底（实测）

| 语料 | 段数 | 干净解析 | 迁移面覆盖 |
| :--- | :--- | :--- | :--- |
| `benchmarks/seed_10/` 20 文件 | 30 | 30 | 几乎只有 `*T` / `T?`（旧非 `*` 记号仅 3 处） |
| `compiler/tests/{lexer,parser}/corpus/` | 4 文件 | `bad_sample.jn` 故意含错 | 少量 |
| `docs/design/{mvp,next}/specs/` 中 ```` ```jenny ```` 围栏 | 52 | **8** | 主要的 Handle / Shared / gc / arena 用例 |

规范代码块失败几乎都是片段写法（顶层语句、`...` 省略、引号文字），与记号无关。结论：

- 规范代码块按**容错解析**导出（解析器恢复后的 AST），并记录诊断数；
- 另建**专用映射语料** `compiler/tests/naming/corpus_old.jn`，覆盖提案 §4 每一行可被现行文法表达的旧记号，必须零诊断解析。它是映射正确性的主证据。

## 3. 投影设计

模块 `compiler/src/frontend/type_terms.ts`：

- `typeTerm(t: TypeExpr): string`：结构递归，输出规范语义项。构造器统一写成 `ctor[params](inner)`：
  - `*T` → `heap(T)`；`^T` → `gc(T)`；`weak ^T` → `gc[weak](T)`；`*in(x) T` → `arena(T)`（区域名不进语义项，与新记号 `arena T` 对齐）；
  - `Handle<T>` → `handle(T)`；`BorrowGuard<T>` → `borrow(T)`；`MutBorrowGuard<T>` → `borrow[mut](T)`；
  - `Shared<T>` / `Shared<T, ReadOnly>` → `shared(T)`；`Shared<T, Mutex|RwLock|Atomic>` → `shared[mutex|rwlock|atomic](T)`；`Shared<Atomic<T>>` → `shared[atomic](T)`（规范形，提案 §4.2）；`WeakShared<T[, M]>` → `shared[(m,)weak](T)`；
  - `*dyn P` / `^dyn P` → `heap(dyn P)` / `gc(dyn P)`；`*fn(..)` / `^fn(..)` → `heap(fn(..)->R)` / `gc(fn(..)->R)`；`mut dyn P` → `dyn[mut] P`；
  - `T?` → `?(T)`；单元素圆括号 `(T)` 视为分组（透明），以承接 `*(T?)` ≡ `heap(?(T))`；
  - 其余（具名/泛型/投影、数组、切片、元组、`T ! E`）按结构原样输出。
- `collectTermSites(file: ModuleFile)`：按源序收集位点，每个位点 `{ line, term }`：
  - 每个**最外层** TypeExpr（不重复收集其子类型）；
  - 分配字面量 `alloc heap|gc|arena C`；
  - 闭包轨道 `closure stack|heap|gc|arena`；
  - Shared 工厂调用 `factory shared.<name>`（`new_rw` 投影为已确认的 `new_rwlock`，提案 §6.3 A）。
- `compareExports(baseline, current)`：逐文件、逐段比较项序列与诊断数，返回不一致清单（含两侧行号）。

投影表即已拍板的映射。N2 扩展同一模块识别新拼写，两侧投影到同一语义项。

## 4. 交付物

1. `src/frontend/type_terms.ts`（投影、位点收集、比较）；
2. CLI `node src/jenny.ts type-terms <file...> [--json]`；
3. `tests/naming/corpus_old.jn` 专用映射语料；
4. `tests/naming/export_baseline.ts`：遍历语料清单，写出 `tests/naming/baseline/pre_naming_unification.json`；
5. `tests/naming/run_tests.ts`：映射逐行单测；专用语料零诊断；基线与当前导出相等（N2 前防漂移）；`compareExports` 对篡改样本能检出并点名；
6. tag `pre-naming-unification` 打在 N1 的 `feat(compiler)` 提交上（本地，不推送）。

## 5. 约束与准出

- 不改 EBNF、不改解析行为、不动现有诊断；七套件与 `grammar-check` 保持全绿，seed_10 20/20；
- 段以“文件 + 段序号”定位：**N2 迁移提交不得增删代码块**，新增示例放到 N3 之后的提交；
- 现行文法表达不了的旧写法（如 `*raw T`）不进专用语料，日志登记。
