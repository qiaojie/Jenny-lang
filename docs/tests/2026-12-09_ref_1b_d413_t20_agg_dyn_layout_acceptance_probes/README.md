# Ref-1b（D413 / T20）独立验收留出探针（`T-20261209-ref-1b-d413-t20-agg-dyn-layout`）

> 报告：[`2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance.md`](../2026-12-09_ref_1b_d413_t20_agg_dyn_layout_acceptance.md)。全部探针由 `claude-acceptance` 在实施完成后独立编写，实施方事先不可见。

## 复现方式

在仓库根目录执行（多模块包目录进入该目录后用其中的 `case.jn`）：

```bash
node compiler/src/jenny.ts check <f>                                                         # 反例：看诊断码
node compiler/src/jenny.ts run <f> --fn <入口>                                               # jrt 参考执行（assert 判定）
node compiler/src/jenny.ts run <f> --fn <入口> --backend=c99 --sanitize=asan,ubsan,lsan --rt-audit=alloc   # C99 + 消毒器 + 活块审计
node compiler/src/jenny.ts check --target-bits=32 h01b_local_32.jn                           # 32 位前端定长数组核验
```

正例入口内带 `assert`，两后端都必须通过；C99 打印返回值。

## 清单

| 编号 | 文件 | 维度 | 覆盖点 | 期望 |
| :-- | :-- | :-- | :-- | :-- |
| H01 | `h01_local.jn` | 本作用域 | 字段类型经别名为 `dyn`、嵌套聚合 `Outer { p: Pair, k: u8 }`、`[3](dyn Show, u8)`、多变体 `enum E2`、泛型 `sz<T>` / `al<T>` 以含 `dyn` 聚合实例化、`const BUF_LEN = sizeof<Hb>()`、`[sizeof<Pair>()]u8` 真实缓冲区；真实构造并读取含 `dyn` 字段 / 载荷 / 分量 / 数组元素的值 | `h01_layout`=184、`h01_values`=5245，双后端一致、活块 0 |
| H01b | `h01b_local_32.jn` | 32 位 | 同组聚合在 `--target-bits=32` 下按定长数组长度精确核验（`2P = 8B / align 4B`）；C99 32 位发射常数核对（本机缺 32 位 C 头文件，无法原生实跑） | check 零诊断；C99 发射 `8u` / `12u` / `36u` / `16u` |
| H02/H03 | `h02_modules/` | 成员导入 / 模块限定 | `import case.shapes.{Pair, Hb, Ed, DynAlias, PairAlias}` 与 `shapes.Pair` / `shapes.Hb` / `[2]shapes.DynAlias`；本模块用他模块 `dyn` 别名组新聚合 | `member_import`=7204、`qualified`=6410 |
| H04 | `h04_same_name/` | 同名异源 | 本模块、`ga`、`gb` 各有 `struct Pair`（元组含两个 `dyn` / 单 `dyn` 字段 / 纯值），各按自身定义求布局 | `same_name`=162443 |
| H05 | `h05_jni_pair/` | `.jni` / `.jn` 配对 | 蓝图声明含 `dyn` 字段 `struct Slot` / 载荷 `enum Probe` 与 `pub const SLOT_SIZE = sizeof<Slot>()`；`jenny_test` 蓝图测试；调用方按值传递含 `dyn` 聚合 | `paired`=27242；`test lib.jni` 双后端 1/1 |
| H06 | `h06_slice_result.jn` | 同源顺手路径 | `[]dyn Show` 切片形参遍历（`layout.ts` `TypeSlice` 元素）、`dyn Show ! QErr` 返回（`TypeResult` ok 载荷）、`sizeof<[]dyn Show>()` / `sizeof<dyn Show ! QErr>()` | `h06`=43543（基线 C99 报 `LAYOUT_UNRESOLVED`） |
| N1～N10 | `neg/` | 反例 | 可空裸 `dyn`（`E0302`）；含 `dyn` 元组 / enum / 泛型实例化的 `typeid`（`E0340`）；`heap Pair`、`Vec<dyn Show>`（`E0203`）；`Wrap<mut dyn Show>` 作泛型实参（`E0515`）；别名链顶层裸 `mut dyn`、泛型实参经别名为裸 `dyn`、数组长度位裸 `mut dyn`（`E0340`） | 全部拒绝，新旧树诊断码一致 |
