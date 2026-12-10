# Ref-4b（`backend/lower/` 4 个巨型闭包函数拆解）独立验收留出探针

报告：[`../2026-12-10_ref_4b_lower_mega_fns_acceptance.md`](../2026-12-10_ref_4b_lower_mega_fns_acceptance.md)

本单是纯结构重构，判定口径是**与 merge-base 基线完全一致**：`jenny check --ai-json` 输出、`jenny run --fn main`（jrt）输出与退出码、`jenny run --fn main --backend=c99` 输出与退出码逐字节相同；`--dump-lower` 摘要、C99 产物（`main` / `tests` 入口 × 64 / 32 位 × `cyclic` / `rc_only`）和 `lowerModuleGc` 确定性快照的哈希也相同。执行类正例都用 `assert` 锁住手算结果，C99 侧打印返回值，两个后端互相对拍。

| 文件 | 维度 | 内容 | 期望（基线 = 待验） |
| :--- | :--- | :--- | :--- |
| `H07_local.jn` | 1 本作用域 | 一个程序覆盖 4 个拆出的阶段：`gc_roots`（gc 直接槽、结构体字段 / 枚举载荷 / heap 闭包环境 / `Vec` 元素复合根、作用域出口 drop 钩子、`for` 遍历 gc 元素）、`gc_guards`（经 gc 路径调 `mut self` 方法、trait 默认方法按 impl 展开）、`layout`（混合对齐结构体、带载荷枚举、可空、结果类型、定长数组、元组、切片）、`mono`（泛型结构体 / 泛型函数两次单态化） | jrt 通过；C99 打印 `1761108`，退出码 0 |
| `H08_pkg/src/main.jn` | 2 成员导入（+5 配对） | `import pq.m2.{Counter, Leaf, Holder, Slot, Score, slot_val, mk, adder}`；`m2` 是 `.jni` / `.jn` 配对模块，trait 默认方法体写在蓝图里，`add` 带 `ensures` | jrt 通过；C99 打印 `185` |
| `H08_pkg/src/qual.jn` | 3 模块限定路径 | `m2.Holder`、`m2.Counter.make`、`m2.Slot.Full(..)`、`new gc m2.Counter {..}`、类型位 `gc m2.Counter` | jrt 通过；C99 打印 `189` |
| `H09_samename/src/main.jn` | 4 同名异源 | 本模块 `Counter` / `Slot` / `Score` / `slot_val` 与 `m2` 同名不同义（字段、载荷、默认方法体都不同），同一程序里两套都用 | jrt 通过；C99 打印 `1069` |
| `H09b_shadow/src/main.jn` | 4 成对遮蔽版 | 与 `H09_samename` 只差闭包形参名 `m2`（遮蔽导入的模块名） | 只多一条 `E0316`，两个后端都拒绝执行 |

另外复用 Ref-3 验收的 7 个探针（[`../2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/`](../2026-12-10_ref_3_c99_emit_expr_split_acceptance_probes/README.md)，含 `invariant` 反例 `H06`），一起对拍。`H08` / `H09` / `H09b` 各自单独成包（复制同一份 `m2`），避免同包同名 `impl` 触发包级 `E0317`。

## 复现

```bash
# 在仓库根执行；<基线仓库根> 为 merge-base 导出副本（需挂 compiler/node_modules）
bash docs/tests/2026-12-10_ref_4b_lower_mega_fns_acceptance_probes/scripts/run_probes.sh <基线仓库根> "$PWD"
```

## `scripts/`（验收线审计脚本）

| 脚本 | 用途 |
| :--- | :--- |
| `run_probes.sh` | 本目录 5 个入口 + Ref-3 的 7 个入口的基线 / 待验对拍（check / jrt / C99 运行 + `lower_hash.ts`） |
| `lower_hash.ts` | 用指定仓库的编译器对入口清单逐个取 `--dump-lower`（64 / 32 位）、C99 产物（`main` / `tests` 入口 × 64 / 32 位 × `cyclic` / `rc_only`）与 `lowerModuleGc` 快照（`cyclic` / `rc_only`）的哈希；哈希前把命令行给出的各仓库根换成 `<root>`。两侧必须读**同一份输入路径**（多模块程序的名字修饰哈希含入口绝对路径） |
| `corpus_hash.ts` | 全语料（规范语料 + `seed_10` + 35 号，共 3,327 单元）采集：JS 后端产物、不支持清单、GC 守卫审计报告、jrt 侧 `lowerModuleGc` 快照；接受且磁盘可定位的单元另取 `--dump-lower`、C99（`main` 入口）与 `lowerModuleGc` 快照 |
| `fn_len.mjs` | 用 TS AST 列出 `backend/lower/` 每个文件的最长函数与超 500 行函数数（在仓库根执行，`node <本目录>/scripts/fn_len.mjs compiler/src/backend/lower`） |

全量对拍（报告 §2.2）的做法：先用 `corpus_hash.ts` 在两棵树上各跑一遍（各自读自己树里的语料）；有差异的单元再把入口换成同一份路径，用 `lower_hash.ts` 复核。C99 全量发射（报告 §2.3）用 `lower_hash.ts` 跑“全部 `benchmarks/**/*.jni` + 规范语料中 `--dump-lower` 成功的接受单元”共 856 个入口。
