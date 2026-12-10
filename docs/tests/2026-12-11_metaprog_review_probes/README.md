# 2026-12-11 元编程三件套独立红队评审探针（claude-acceptance）

服务于 [`T-20261211-metaprog-proposals-review`](../../handoff/T-20261211-metaprog-proposals-review.md)：`P-16 v2` 附录 A、`P-29b v1` 附录 A、`P-30 v2` 附录 G。基线为 `develop` @ `df7d0c6eb`。

## 复现

```bash
cd compiler
node src/jenny.ts check ../docs/tests/2026-12-11_metaprog_review_probes/<探针>.jn
node src/jenny.ts run   ../docs/tests/2026-12-11_metaprog_review_probes/<探针>.jn --fn main                  # jrt
node src/jenny.ts run   ../docs/tests/2026-12-11_metaprog_review_probes/<探针>.jn --fn main --backend=c99    # C99
# xm/ 为多模块包：check 时只保留 main_ok.jn 或 main_err.jn 之一，并改名为 main.jn
clang -m32 -std=c11 -fsyntax-only ../docs/tests/2026-12-11_metaprog_review_probes/td.c && clang -m64 -std=c11 -fsyntax-only ../docs/tests/2026-12-11_metaprog_review_probes/td.c
```

## 实测结果（2026-12-11）

| 探针 | 内容 | 结果 | 用于 |
| :--- | :--- | :--- | :--- |
| `p01` | `(i64?)?` 声明与赋值 | check 零诊断；jrt 运行通过；**C99 `C_COMPILE_FAILED`**（`opt_opt_i64` 与 `opt_i64` 赋值不兼容） | P-16 B2-2 |
| `p01b` | 同上，断言不塌缩语义（期望 `r = 101`） | **jrt 实得 `r = 11`：`some(null)` 赋给外层后 `== null` 为真（塌缩）** | P-16 B2-2 |
| `p02` | `mem.take` 作用于 `(String?)?` | check 零诊断；jrt 运行通过；**C99 `C_COMPILE_FAILED`** | P-16 B2-2 |
| `p02b` | 同上，断言 `take` 返回 `some(null)`（期望 `r = 11`） | **jrt 实得 `r = 10`：返回值 `== null`** | P-16 B2-2 |
| `p03` | `x ?? raise JE.Missing` | `E0105`（期望表达式，得到 `raise`） | P-16 B2-3 |
| `p04` | 含 `[]Meta` 字段的结构体取 `typeid` | `E0340`（视图类型） | P-16 B1 |
| `p05` | 同类结构体作 `const` | `E0344` | P-16 B1 |
| `p06` | `Vec<同类结构体>` | `E0203`（`Vec<视图类型>`） | P-16 B1 |
| `p07` | `mut ...xs: i64` | `E0105` | P-29b M1 |
| `p08` | 调用点 `g(...t)` | `E0105` | P-29b M1 |
| `p09` | `<...T, U>` | `E0105`（包须在末尾） | P-29b M2 |
| `p10` | `<...T: Eq>` | `E0105`（包不允许约束） | P-29b M2 |
| `p11` | `<const N: isize, ...T>` | `E0117` | P-29b M2 |
| `p12` | 用户 `fn f<...T>` | `E0117` | P-29b M2 |
| `p13` | `own` 形参 `i64` 再 `own` 转传 | `W0203` | P-16 m4 / P-29b M4 / P-30 G.3-5 |
| `p14` | 未导入 `std.mem` 直接写 `std.mem.take` | `E0348` | P-16 M2 / P-30 G.3-4 |
| `p14b` | 导入后同写法 | 零诊断 | 对照 |
| `p15` | `out: mut dyn W` 形参 | 零诊断（已不受门禁） | 背景 |
| `p16` | `Pair<i64> { ... }` 构造头带类型实参 | 零诊断 | 背景 |
| `p17` | `(i64)` 分组类型 | 零诊断 | 背景（`($f.type)?` 可解析） |
| `p18` | 显式泛型调用 `mk<String>(1)` | 零诊断 | 背景（`decode_struct<User>(...)` 合法） |
| `p19` | 非独占位置擦除为 `mut dyn` 漏写 `mut` | `E0106`（另有与本题无关的 `E0108`） | P-16 M4 |
| `p20` | `val key: str = p.read_key()?` 后 `p.parse(mut)` | 两处 `E0202`（另有无关 `E0108`） | P-16 M4 |
| `p21` | 结构体字面量中途 `?? return` | jrt 通过；C99 `--rt-audit=alloc` 存活分配 0 | 背景（部分构造清理无泄漏） |
| `p22` | `<...A, ...B>` | `E0105`（至多一个包） | P-29b M2 |
| `p23` | 用户 `struct Bad<...T>` | `E0117` | P-29b M2 |
| `p24` | 用户函数名 `typeinfo<T>()` | 零诊断（上下文关键字落地后的兼容风险） | P-16 M1 |
| `p25` | 同构变参 `fn f(...xs: i64)` 调用 `f(1, 2)` | 声明零诊断；调用 `E0346`（签名要求 0 个，变参被静默丢弃） | P-29b M6 |
| `xm/main_ok` | 跨模块构造，省略**有默认值**的私有字段 | 零诊断 | P-16 M3 |
| `xm/main_err` | 跨模块构造，省略**无默认值**的私有字段 | `E0519` | P-16 M3 |
| `td.c` | `jn_type_dict_t` 追加 `uint32_t pred_mask` 的尺寸与偏移 | `clang -m64`：80B / 偏移 76；`clang -m32`、`gcc -m32`：56B / 偏移 52，静态断言全过 | P-30 G.2 |
