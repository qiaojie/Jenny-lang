# 开发日志：表面统一 S5——语义规则回填与规范示例补标注（2026-10-25）

> 计划：[`../plan/surface_unification_s5_plan.md`](../plan/archive/surface_unification_s5_plan.md)（结果见 §9）；总计划：[`../plan/surface_unification_migration_plan.md`](../plan/archive/surface_unification_migration_plan.md)；提交 `192258e`。

## 1. 范围变更

用户裁定（2026-10-25）：编译器检查先推迟，等规范稳定后再补；当前编译器主要用来检验规范是否有缺口。S5 因此收窄为：

- 13 卷规范写入四提案 v3.1 的语义规则；
- 注册表状态更新；
- **只**给规范示例补标注。

construct / drop 两个检查器、seed_10 与编译器测试语料的补标注全部推迟。S5 计划 §4 的判定口径保留下来，作为将来实现的依据。

## 2. 规范回填要点

| 卷 | 写入内容 |
| :--- | :--- |
| next/00 | §1.7.1 构造器组合矩阵；§2.1 规则一（声明处类型可见）/ 规则二（字面量不设默认类型）；§6.1 捕获借用绑定存其所借地址（S-13）；§6.2 公理 3 注 `drop p`；附录 B.2 第 10–11 条（已知文法缺口） |
| core/00–04 | 创建 / 释放写法与持有矩阵补三列；core/01 字面量定型、类型构造、数组构造（删 `[v; N]`）；core/02 §2.2.1 `new` 接管操作数、§3.4 `drop x` 与析构钩子八条（E0219–E0222、S-4 / S-14）；core/03 spawn_local 例外；core/04 派生约束事实 |
| surface/01、03 | 声明处类型可见替换原“局部变量双向类型推导”；`new` 表达式与“释放 vs 取出” |
| next/01、02 | 容器是值；帧固定（S-2 (a)）、取消步骤 (a′)（S-3）、§4 改为 `fiber.scope` 作用域函数 |
| next/03、04 | `gc` 绑定的 `drop` 只放词法根；池载荷含 `gc` 的边移除；arena 结果类型只由 `a` 的类型决定、品牌化结果必须标注 |
| next/05 | 槽存储地址稳定（S-6，A-15 新增）；`invalidate` 恰好一次协议；`Destroying` 协议（借用计数非零的槽泄漏并给诊断，S-5 / A-9）；guard 的 `drop`；A-14 改述 |
| next/07 | 元素限定 `TrivialCopy ∧ ¬IsView`、求值次序、E0309 / E0310 / W0303；附录第 3 条后半、第 4 条关闭 |

## 3. 摩擦点与处理

1. **新链接少一级 `../`**：从 `mvp/specs/core/` 到 next 要三级。审计 D1 从 8 升到 20 时发现，统一 sed 修正后回到 8。
2. **示例缺陷**：core/03 正例 1 的 `slice_of` 返回 `str ! StrError`，原示例直接绑定为 `str`，与 core/04 的错误传播规则不符；补标注时一并加上 `?`。按 AGENTS §4 第 9 条视为规范缺陷修复。
3. **next/06 第 35–36 行没有补标注**：`^Node.from` / `*Node.from` 是命名统一 N2 有意保留的旧记号候选形态（史证），不改。
4. **S4 的差分测试依赖活语料**：S5 修改语料后，S4 的迁移差分必然漂移。现改为两份冻结快照之间比较（pre-surface-unification → post_s4），S5 新增 `compareAnnotationOnly`（decl 只许 `x` → `x: T`，type 流只许插入，其余流 / ABI / 围栏外盘点逐项相等）。
5. **补标注计数口径**：脚本列出 48 处，其中 46 处已补。结构差分只计 23 处，因为解析失败段（主要是 core/02–04 的锚点块，依赖未定义名字或 `...`）不产出 decl 流。这两个数不矛盾。
6. **审计漂移**：
   - D3 34 → 37：next/02 §4 新示例使用 `async fn` 与 `fn(mut s: FiberScope)`，两者都是已登记的文法缺口（审计 🟠-3、next/00 B.2 第 11 条）；
   - D4 73 → 74、D5 169 → 180：见计划 §9。

## 4. 验收

8 套件全绿（surface 22），`grammar-check` / `diag-check` 通过，seed_10 20/20。相对 post_s4 的差异有 5 条，全部登记在 `compiler/tests/surface/accepted_diffs_s5.json`。

## 5. 遗留

- 编译器语义检查：组合矩阵、规则一 / 二、construct / drop 检查器、18 码的触发与文案。规范稳定后另立切片；
- seed_10 与编译器测试语料的补标注，随编译器检查一起做；
- `async fn` 产生式与 `fn` 类型形参模式：next/00 B.2 第 11 条、审计 🟠-3。
