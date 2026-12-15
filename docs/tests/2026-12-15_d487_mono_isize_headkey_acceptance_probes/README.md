# D487 验收留出探针（`T-20261215-d487-mono-isize-headkey`）

- **作者**：`claude-acceptance`（2026-12-16 独立验收）
- **报告**：[`../2026-12-15_d487_mono_isize_headkey_acceptance.md`](../2026-12-15_d487_mono_isize_headkey_acceptance.md)

## 用法

```bash
# 正例矩阵（64 位 jrt ↔ C99 实跑 + 活块审计；32 位 targetPtrBytes: 4 单态化与 C99 代码生成断言）
node docs/tests/2026-12-15_d487_mono_isize_headkey_acceptance_probes/run_probes.ts <仓库根目录>
# 范围外 / 基线既有缺陷探针（D488 / D489 / D490）
bash docs/tests/2026-12-15_d487_mono_isize_headkey_acceptance_probes/defect/run_defects.sh <仓库根目录>
```

两个脚本都按传入的仓库根目录动态加载编译器，可在待验树与 merge-base 基线副本各跑一遍对照。

## 正例矩阵（`h01`～`h10`）

| 编号 | 维度 | 内容 | 64 位期望 | 32 位断言 |
| :-- | :-- | :-- | :-- | :-- |
| H01 | 本地 | 与 `std.math` 同构：`isize { 16 }.is_power_of_two()`、`isize { 17 }.next_power_of_two() == 32`（`Self?`）、默认方法 `usize.has_next()`、`dyn Pw2` 擦除 `usize` | 111132 | `i32`/`u32` 实例与 `jn_vt_u32_Pw2` 虚表；无 `i64`/`u64` |
| H02 | 成员导入 | `import d487h2.ext.{Bits}`，跨模块扩展 Trait 实例方法与 `isize.mk` / `usize.mk` 静态关联函数 | 7139 | `i32`/`u32` 的 `hi`/`mk` |
| H03 | 模块限定 | `m.Sz.mk(...)`（`pub type Sz = isize`）、`m.Us.mk(...)`、`dyn m.Vv` | 338 | `i32`/`u32` 的 `mk`/`vv` 与两张虚表 |
| H04 | 同名异源 | 两模块同名 Trait `Tag` 分别 `impl` 给 `i64`/`i32` 与 `u64`/`u32`，经 `isize`/`usize`/`i64` 调用 | 100100200 | `i32:Tag~s1`、`u32:Tag~s2`、`i64:Tag~s1`；无 `u64` |
| H05 | 配对 `.jni`/`.jn` | 蓝图 `jenny_decl` 声明 `impl Pw for i64/i32` 无体桩，`.jn` 实现，经 `isize` 调用 | 1032 | `i32:Pw` 两方法；无 `i64` |
| H06 | 泛型 | `fn twice<T: Step>(x: T)` 以 `isize`/`usize` 实例化、`Holder<usize>` 方法体内调用 | 13007013 | `i32`/`u32` 的 `step`；无 `i64`/`u64` |
| H07 | 对抗·重叠 | 同一 Trait 同时 `impl … for isize` 与 `impl … for i64` | 应报 `E0317` | 32 位合法：`i32:Ov` 与 `i64:Ov` 各一份 |
| H08 | 对抗·字长负例 | 仅 `impl … for i64`，`isize` 调实例方法与静态关联函数 | 65 | 32 位须报 `E0339` |
| H09 | `len()` 派生 | `s.len().as<usize>()` 调 `half`/`dbl`，与 `u64` 混用 | 4206099 | `u32` 的 `half`/`dbl` 与 `u64:dbl`；无 `u64:half` |
| H10 | 方法级泛型静态 | `isize.pick(isize { 10 }, true)` 与 `i64.pick(20, 5)` | 1121 | `i32:Pk#pick<bool>` 与 `i64:Pk#pick<i64>` |

## 缺陷探针（`defect/`）

| 文件 | 台账 | 说明 |
| :-- | :-- | :-- |
| `f1_jrt32_*.jn` | `D488` | `jrt` 在 `--target-bits=32` 下按固定 64 位处理 `isize`（3 条基线既有；`f1_jrt32_isize_i64_dual_impl.jn` 是本单让它显现出来的） |
| `f2_c99_dyn_trait_self_*.jn` | `D489` | Trait 含提及 `Self` 签名的方法时，C99 `dyn` 擦除报 `LAYOUT_UNRESOLVED`（基线既有，和 `isize` 无关） |
| `f3_dyn_from_*.jn` | `D490` | `u64 { 64 }` 直接擦除进栈 `dyn`：检查器放行，`jrt` 报 UAF；结构体同形写法报 `E0207` 作对照（基线既有） |
