# Ref-1a（D424 / T22）独立验收留出探针（`T-20261209-ref-1a-d424-t22-todyn`）

> 报告：[`2026-12-09_ref_1a_d424_t22_todyn_acceptance.md`](../2026-12-09_ref_1a_d424_t22_todyn_acceptance.md)。全部探针由 `claude-acceptance` 在实施完成后独立编写，实施方事先不可见。

## 复现方式

在仓库根目录执行（多模块包目录用其中的 `case.jn`）：

```bash
node compiler/src/jenny.ts check <f>                                                         # 反例：看诊断码
node compiler/src/jenny.ts run <f> --fn <入口>                                               # jrt 参考执行（assert 判定）
node compiler/src/jenny.ts run <f> --fn <入口> --backend=c99 --sanitize=asan,ubsan,lsan --rt-audit=alloc   # C99 + 消毒器 + 活块审计
```

正例入口（下表“期望”列的函数名）内带 `assert`，两后端都必须通过；C99 打印返回值。不要用 `--all`：带参辅助函数会被 `jrt` 记为 unrunnable。

## 清单

| 编号 | 文件 | 维度 | 覆盖点 | 期望 |
| :-- | :-- | :-- | :-- | :-- |
| H01 | `h01_local.jn` | 本作用域 | `heap T` 借用擦除进 `dyn Tr` / `mut dyn Tr`：自由函数、`mut dyn → dyn` 降级转发、结构体 `dyn` 字段、`if` / `match` 臂叶子（两种具体类型）、`??` / `catch` 叶子、闭包捕获体、方法实参 | `h01_basic`=3612、`h01_shells`=160、`h01_closure_method`=2112222，双后端一致、活块 0 |
| H02/H03 | `h02_modules/` | 成员导入 / 类型别名 / 模块限定 | `import case.ops.{Shape, Cell, measure}`、`type HC = heap Cell`、`type DS = dyn ops.Shape` 结构体字段、`heap ops.Cell`、`impl ops.Shape for Sq`、跨模块 `mut dyn` 形参 | `member_import`=48、`qualified`=227 |
| H04 | `h04_same_name/` | 同名异源 / 成对同构 | 两个模块各自的 `trait Shape` / `struct Cell` 分别擦除；形参名遮蔽版与改名版结论一致 | `same_name`=91410 |
| H05 | `h05_jni_pair/` | `.jni` / `.jn` 配对 | `.jni` 签名 `dyn` / `mut dyn` 形参与 `impl Gauge` 方法；调用方方法实参、闭包体、带 `invariant` 的结构体擦除 | `paired`=141428（基线 C99 编译失败） |
| N1～N17 | `neg/` | 健全性反例 | 视图存活期间 `own` 移走 / 重赋值 / 原地改写（`E0202`）；返回局部 / `own` 形参 / 语句临时的 `dyn` 视图，含 `if` / `match` / `??` / 结构体字段（`E0207`）；同调用 `dyn` 与 `mut dyn` 别名（`E0106`）；无 `impl`（`E0512`）；跨 trait `heap dyn`（`E0345`）；`heap T → T` 脱壳（`E0216`）；同名异源跨模块（`E0512`） | 全部拒绝，码见报告 §3.2 |
| G1 | `gap/g1_generic_erasure_e0512.jn` | 范围外 | 泛型形参 `T: Tr`（栈 `T` 与 `heap T`）在泛型体内擦除为 `dyn Tr` 报 `E0512`，基线相同 | 告知（规范只写具体类型擦除） |
| G2 | `gap/g2_heap_t_param_infer.jn` | 范围外 | `heap T` 泛型形参推不出 `T`（`E0345`），基线相同 | 已登记 `D438` |
