# 任务日志：`T-20261202-p36-p37-redteam-review`（`P-36` 与 `P-37` 独立红队实测评审、`v2` 闭环修订与定点复核）

- **日期**：2026-12-02
- **Agent**：`agy-code`（主控修订）+ 2 个独立红队评审子智能体（`P-36` / `P-37` 隔离实测评审与定点复核）
- **基线**：`develop` @ `63bfac16`

## 1. 独立红队实测评审与新检出台账

1. **`P-36`（含 `BI1` 与接口规划清单）红队评审**：
   - 复测 `P1`～`P6`/`P4b` 并新建 17 组多模块/跨包探针（`R01`～`R17`），检出 4 Blocker / 6 Major / 4 Minor；
   - 原子领号登记 [`compiler.md`](../../ledger/compiler.md)：
     - **`D339`（🔴 Major）**：`predicates.ts` `WHITE_BOX` 按裸名硬编码 `"VecDeque"`/`"HashMap"`/`"LruCache"` 致含 `handle(own)` 容器误判 `Send = yes`；`effect_inferencer.ts` 丢弃非 `STD_TAGS` 的 `std.*` 调用边致能力与域局部事实漏传导；
     - **`D340`（🟡 Minor）**：配对 `.jni`+`.jn` 双固有 `impl` 触发 `mergePairedAst` `TyCoverageError` ICE、私有 `import` 跨包泄漏 `Trait impl`、存量 `std/mem/mod.jni` 测试段裸调 `swap` 缺 `e.inst` 阻断下游 `run`；
     - **`D341`（🟡 Minor）**：`[]T`/`[N]T` 扩展 Trait 分派与 `BUILTIN_HOSTS` 默认方法查找未接通、模块限定函数值 `mod.fn` 发射未实现。
2. **`P-37` 内建底座红队评审**：
   - 复测 10 份基线探针并新建 10 组对抗与全仓扫描探针（`R-01`～`R-10`），检出 4 Blocker / 4 Major / 3 Minor；
   - 原子领号登记 [`compiler.md`](../../ledger/compiler.md)：
     - **`D337`（🔴 Major）**：单点切片下标 `sliceExpr[i]` 派生的模式/位置借用绑定（含内联临时切片得空锁 `{}`）、栈 `dyn` 擦除与复合包裹/闭包捕获初值漏将 `Origin(sliceExpr)` 纳入 `elemFrozen` 触发 `[UAF]`/`[STALE_REF]`/`illtyped`；
     - **`D338`（🔴 Major）**：`decl_check` 内建方法调用从不检查 `BuiltinSig.typeParamBounds`，且只读 `@operator("[]")` 作 `f(mut s[0])` 漏检 `index_mut_place`。
   - 关键对抗探针已永久归档至 [`docs/design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/`](../../design/archive/v0.2-acceptance-probes/2026-12-02_p36_p37_review_probes/README.md)。

## 2. `v2` 修订闭环、定点复核与用户拍板定案

- [`P-36` (`v2` + 附录 D)](../../design/archive/v0.2-landed-proposals/stdlib_architecture_and_rust_parity_proposal.md)、[`P-37` (`v2` + 附录 D)](../../design/archive/v0.2-working-specs/proposals/builtin_stdlib_foundation_supplement_proposal.md)、[`BI1`](../../ledger/builtin_inherent_impl.md)、[`ai_friction.md` (`AF1`)](../../ledger/ai_friction.md)、[`builtin_gaps.md`](../../ledger/builtin_gaps.md)、[模块接口清单 `v2`](../../plan/2026-12-01_std_modules_and_interfaces_plan.md)、[第一阶段建设计划](../../plan/archive/2026-11-28_phase1_std_construction_plan.md)、[`todo.md`](../../plan/todo.md) 与 [提案总索引](../../design/specs/proposal/README.md) 均已完成定点复核（附录 C 均 0 Blocker / 0 Major 通过）并写入 2026-12-02 用户正式拍板结论（附录 D）：
  - `P36-Q3` 选**方案 C**（字符串 5 项 + `char` 4 项下沉 `library/builtin/` 随 `Builtin-Prep-2` 落地，其余走 `std` 扩展 Trait + 自由函数双轨）；
  - `P37-Q1` 选 **`1A`**（`as_slice` 维持 `D233 Q1=A` 跟随宿主可变权限不打 `!ro`，新增 `as_mut_slice` 并在 [`ai_friction.md`](../../ledger/ai_friction.md#af1) 登记 `AF1` 留待 `Orch-Std-4` / `Wave 1A` 观察语法摩擦）；
  - 其余 `P36-Q1`～`Q12` 与 `P37-Q2`～`Q9` 全部按推荐方案拍板定案。
- 自检实测：`P-36 v2`（46 声明 0 诊断）、`BI1`（0 诊断）、`P-37 v2`（6 段 0 `E0105` 语法错）、四份台账追加守卫 `0` 违规、全量相对链接校验 `0` 断链。
