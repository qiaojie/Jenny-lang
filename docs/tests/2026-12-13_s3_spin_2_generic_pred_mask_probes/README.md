# S3-Spin-2 独立验收留出探针（2026-12-13，claude-acceptance）

报告：[`../2026-12-13_s3_spin_2_generic_pred_mask_acceptance.md`](../2026-12-13_s3_spin_2_generic_pred_mask_acceptance.md)（§2 逐条列期望与实测）。

| 子目录 | 内容 |
| :--- | :--- |
| `own/` | 分支所有权精化正反例（`n*` 期望报错，`p*` 期望通过并带 jrt 断言） |
| `names/` | 名字解析、遮蔽、非法目标与谓词、值位定型、混合条件（`a*`、`b*`） |
| `pair/` | 包内 `.jni` / `.jn` 配对 + 成员导入 + 模块限定 + 类型别名（入口 `case.jn`） |
| `rt/` | jrt ↔ C99 运行期对拍；`r6` / `r7` 复现基线既有 `D472`（C99 编译失败） |
| `xcheck/` | 31 类型谓词分流 / 完整掩码矩阵（`gen.jn`、`mask.jn`），`types.json` 是生成用类型表 |
| `h02_nested_dict.jn` | 运行期组合字典（`Wrap<T>` / `Vec<T>` / `heap T` / `T?`）掩码断言 |

复现：在 `compiler/` 下 `node src/jenny.ts check|run <文件>`；C99 端加 `--backend=c99 --all --sanitize=asan,ubsan,lsan` 或 `--rt-audit=alloc`。`vr.sh <文件> <函数>` 依次跑 check / jrt / C99（环境变量 `JC` 指向 compiler 目录）。
