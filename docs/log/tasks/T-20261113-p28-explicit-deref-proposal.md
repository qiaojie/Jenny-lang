# T-20261113-p28-explicit-deref-proposal：起草 `P-28` 显式顶层解引用与整点位投影运算符（`*expr`）提案 `v1`

- **Agent：** `antigravity`
- **状态：** `🔎 自检通过，待独立评审与用户拍板`
- **来源：** 用户直接交代（补齐跨内存域顶层整对象脱壳传参与原位覆写缺口，按 [`spec_change_sop.md`](../../rules/spec_change_sop.md) §3 第 1 步起草提案）
- **分支和起点：** `develop`，`d6218bae`

## 做了什么

1. **起草 [`P-28 v1`](../../design/archive/v0.2-working-specs/proposals/explicit_deref_place_proposal.md) 并登记 [`proposal/README.md`](../../design/specs/proposal/README.md)（提案总数 27 → 28）：**
   - 给出 A/B/C 取舍与三方案对比（前缀 `*expr` vs 内建 `.deref()` 方法族 vs 废除 `E0216`），保留 `E0216`（禁止调用点隐式脱壳）与“不引入一般位置局部借用引用”。
   - 规定 `UnaryExpr`（第 2 级前缀 `*`）与递归 `LValue` 文法修改，完整定义全内存域（`heap`、窄化 `heap?`、`borrow`/`borrow(mut)`、`gc`、已证与未证 `arena`、`raw` 及禁止直接 `*` 的类型）× 六种使用位置的语义矩阵、写权限继承、`own *p` 消费式拆盒、`*e = rhs` 原位三步覆写、`Origin`/`FlowImpl` 映射与 L0 根公理（$\Omega_1 \sim \Omega_4$）纸面推演。
   - 列出 `E0216` 修复建议闭环、35 行正反例对账表、真值源与编译器全触点清单、按路线图阶段拆分方案及 `Q1`～`Q7` 共 7 项待裁定问题。
2. **附带检出并登记 `develop`（`d6218bae`）现存 3 项 `heap T` 边界健全性/一致性缺陷（见提案 §1.4）：**
   - **`S-1`（P0 类型健全性洞，`decl_check.ts:5782`）：** `val k: i64 = own p`（`p: heap Node`）与返回位 `return p` 在 `check` 下 0 诊断放行，`jrt` 崩溃 `illtyped: box 不能定型为 i64`；`val x: Node = own p` / `sink_node(own p)` 静默绕过 `E0216`。
   - **`S-2`（P0 内存 UAF 洞，`ownership_checker.ts:2540`）：** `var p: heap Node` 被存活视图冻结期调 `mut self` 方法因 `receiverIsStar` 误跳过 `checkFrozen` 而 0 诊断放行，`jrt` 触发 `violation [UAF] 字符串缓冲已释放`。
   - **`S-3`（P1 只读契约击穿，`ownership_checker.ts:2540`）：** 默认只读形参 `p: heap Node` 调 `mut self` 方法 0 诊断放行并静默篡改调用方堆对象；全仓 `1334` 个 `.jn`/`.jni` 文件中 `val ... = new heap` 共 `19` 处，其中调 `mut self` 方法为 `0` 处。

## 提交

- `f16863cd`：`[antigravity] docs(spec): P-28 显式顶层解引用与整点位投影运算符（*expr）提案 v1`（查询：`git log --grep='^Task: T-20261113-p28-explicit-deref-proposal'`）

## 验证

- **现状实测：** 在独立临时目录对 `develop`（`d6218bae`）运行 `41` 组 `jenny check` / `--allow-vnext` / `jenny run` 探针，提案 §1.4 与 §5 全部“现状”列均来自实测输出。
- **链接与真值源门禁（提交态 `f16863cd`）：**
  - `node compiler/tools/docs_links.ts`：找不到目标 `114` 处（与起点 `d6218bae` 基线一致，0 新增断链）；
  - `node compiler/src/jenny.ts diag-check`、`grammar-check`、`attr-check`、`builtin-check`：全部退出码 `0`。

## 没做 / 交接

- 拍板前未修改任何现行规范卷（`core/*`、`surface/*`、`next/00..10`）与编译器代码。
- **下一步：** 由用户（或独立评审线）评审 [`P-28 v1`](../../design/archive/v0.2-working-specs/proposals/explicit_deref_place_proposal.md) 并对 §10 `Q1`～`Q7` 作出裁定；建议按 `Q6` 优先或同批堵上 `S-1`～`S-3`。
