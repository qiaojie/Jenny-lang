# S2.6-2a 返工复核留出探针（claude-acceptance，2026-12-01）

用法同首轮探针目录：设 `CD=<compiler 目录>`，在本目录执行 `node <脚本>.ts`。
`r_default_method_cross_pkg.ts` 需要 `/tmp/acc2a/pkg/{q,m,s}` 三个临时包（布局见复核报告 §3.2，参照 `spec_corpus/E0106/E0106-P22`），用环境变量 `VS=q,m,s` 选包。
`mutations_b1_b9.py <临时副本 compiler 目录> <原 lower 目录/>`：返工项撤回变异，只在临时副本里跑。

| 文件 | 作用 |
| :--- | :--- |
| `r_default_method_per_impl.ts` | 多 impl（Self 含 / 不含 gc、覆写）、泛型 trait 实参、默认方法内 gc 接收者与 mut 实参：逐 impl 计划和守卫跟 gen.ts 对照 |
| `r_default_method_cross_pkg.ts` | 跨包 trait 默认方法：模块限定（`impl a.Tr`）、成员导入（`import lib.a.{Tr, N}`）、同名异源（本地 `Tr` 与 `a.Tr` 并存） |
| `r_default_method_paired_jni.ts` | 配对 `.jni`/`.jn`：trait 默认方法声明在蓝图里 |
| `r_distinguish_b5_b9.ts` | 区分变异 B5（闭包环境按 impl 隔离）和 B9（默认方法 KA 守卫槽）的程序 |
| `r_distinguish_b6_b7.ts` | 区分变异 B6（`handle(own)` drop 传递）和 B7（viaDefault 调用侧 self 模态）的程序 |
