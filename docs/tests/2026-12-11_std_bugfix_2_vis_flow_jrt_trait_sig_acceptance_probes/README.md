# T-20261211-std-bugfix-2-vis-flow-jrt-trait-sig 独立验收留出探针

报告：[`../2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance.md`](../2026-12-11_std_bugfix_2_vis_flow_jrt_trait_sig_acceptance.md) §4（H01–H21）。

重放：`bash run_probes.sh <仓库根目录>`，分别对待验树与 merge-base 基线副本各跑一次后对照（脚本结束时清理 `.jenny-cache/`）。

| 目录 | 对象 |
| :-- | :-- |
| `d458/` | `std` pkg 子模块跨包封装（无清单 / 有清单、成员导入、依赖包重导出、同包互见） |
| `d460/` | 前向引用与递归 / 互递归 `FlowImpl` 不动点（自由函数、impl 方法、闭包、`jenny_test` 助手） |
| `d453/` | 调用签名按 `declKey` 查找；`d467_*` 为新登记 `D467`（类型层既有误拒）的成对同构探针 |
| `d463/` | jrt 函数值与用户包 / `std` 私有同名函数隔离（双后端对拍 `101223091`） |
| `d464/`、`d464x/`、`d464p/` | Trait 契约织入：形参互换改名、泛型 Trait、关联函数、`dyn`、默认方法、同名异源 Trait、配对 `.jni` 契约 + 跨模块 impl |
| `e0507/` | `E0507` / `E0508` 形参改名后按位置比较 |
