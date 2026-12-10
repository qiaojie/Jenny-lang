# Ref-3（`backend/c99/emit_expr.ts` 拆 4 模块 + 破三角值循环）独立验收留出探针

报告：[`../2026-12-10_ref_3_c99_emit_expr_split_acceptance.md`](../2026-12-10_ref_3_c99_emit_expr_split_acceptance.md)

本单是纯结构重构，判定口径是**与 merge-base 基线完全一致**：`jenny check --ai-json` 输出、`jenny run --fn main`（jrt）输出与退出码、`jenny run --fn main --backend=c99` 输出与退出码逐字节相同，且 5 种配置下生成的 C99 产物哈希相同。另外每个执行类正例都用 `assert` 锁住手算的结果值，C99 侧还打印返回值，两个后端互相对拍。

| 文件 | 维度 | 内容 | 期望（基线 = 待验） |
| :--- | :--- | :--- | :--- |
| `H01_local.jn` | 1 本作用域 | 同一程序覆盖拆出的 4 个模块：`emit_coerce`（`ToDyn`、`ToHeapDyn`、`NullLift`、`ResultLift`、整数拓宽、`as` 转型）、`emit_call`（自由函数、方法、关联函数、栈 / `heap` 闭包、`@operator("+")`、枚举元组变体）、`emit_agg`（结构体 / 元组 / 数组构造、字段、下标、可空字段 `??`）、`emit_expr`（短路、`if`、`match`、`?`、`catch`） | jrt 通过；C99 打印 `1803`，退出码 0 |
| `H02_pkg/src/main.jn` | 2 成员导入（+5 配对） | `import pk.m1.{Shape, Rect, Num, Op, ParseError, eval, parse, maybe, mk_adder}`；`m1` 是 `.jni` / `.jn` 配对模块 | jrt 通过；C99 打印 `1691` |
| `H02_pkg/src/qual.jn` | 3 模块限定路径 | `m1.Rect {..}`、`m1.Num.make`、`m1.Op.Lit(..)`、类型位 `dyn m1.Shape`、错误类型 `m1.ParseError` | jrt 通过；C99 打印 `1691` |
| `H04_samename/src/main.jn` | 4 同名异源 | 本模块 `Num` / `Rect` / `eval` / `maybe` 与 `m1` 同名不同义；本模块 `impl Num.twice` 与 `m1.Num.twice` 同名 | jrt 通过；C99 打印 `259` |
| `H04b_shadow/src/main.jn` | 4 成对遮蔽版 | 与 `H04_samename` 只差闭包形参名 `maybe`（遮蔽顶层 `fn maybe`） | 只多一条 `E0316`（与改名版其余结论一致），两个后端都拒绝执行 |
| `H05_adv_recursion.jn` | 对抗 | 走 `C99EmitOps` 回调的最深互递归：`struct invariant`（`emit_common` 经回调调 `emitExpr`）、`match` / `if` 表达式分支里的 `continue` / `break` / `return`、`catch` 处理块早退、闭包里嵌闭包和 `match`、方法链 / 数组下标 / 字段链 | jrt 通过；C99 打印 `10042` |
| `H06_invariant_fail.jn` | 反例 | `invariant self.v >= 0` 被 `bump(-5)` 打破 | 两个后端都报 `CONTRACT_VIOLATION`（invariant），C99 退出码 1 |

在 `H02_pkg/` 一个包里放同名 `impl Num` 的文件会触发包级 `E0317`（IT-4 判定范围是包），所以 `H04` / `H04b` 各自单独成包，并复制同一份 `m1`。

## 复现

```bash
# 在仓库根执行；<基线仓库根> 为 merge-base 导出副本（需挂 compiler/node_modules）
bash docs/tests/2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/scripts/run_probes.sh <基线仓库根> "$PWD"
```

## `scripts/`（验收线审计脚本）

| 脚本 | 用途 |
| :--- | :--- |
| `fn_compare.ts` | 用 TS AST 取基线 `emit_{expr,stmt,domains}.ts` 的全部顶层声明（145 个），与拆后 7 个发射文件里的同名声明逐个比较；只允许两种差异：去掉 / 加上 `export`，以及 `ctx.emitOps.<名>(` 改回直接调用 `<名>(`。另外单独列出“只有空白差异”的声明 |
| `import_resolve.ts` | 核对拆后每个导入名解析到的定义模块与基线相同（防止搬家后同名符号改从别的模块导入） |
| `emit_hash.ts` | 用指定仓库的编译器对文件清单逐个生成 C99 产物，5 种配置（`main` 64 位、`all_fns` 64 位、`tests` 64 位、`all_fns` 32 位、`all_fns` 64 位 + `release` / 黄金流 / 分配与 GC 审计 / 去行号 / 严格句柄），输出产物哈希或“错误码 + 消息哈希”；哈希前把 `<编译器仓库根>/library/` 换成 `<LIB>/` |
| `run_probes.sh` | 本目录探针的基线与待验对拍 |

全仓批量对拍（报告 §2.3）的命令：

```bash
find "$PWD" -name '*.jn' -not -path '*/node_modules/*' -not -path '*/perf_probes/*' | sort > /tmp/all.txt
node <本目录>/scripts/emit_hash.ts <基线仓库根> /tmp/all.txt > /tmp/base.tsv
node <本目录>/scripts/emit_hash.ts "$PWD" /tmp/all.txt > /tmp/cur.tsv
diff /tmp/base.tsv /tmp/cur.tsv
# 注意：library/ 下的文件对两个编译器来说路径归属不同（一边算 std，一边不算），
# 要改用各自仓库里的 library/ 副本作为输入再比较（报告 §2.3 已这样做）。
```
