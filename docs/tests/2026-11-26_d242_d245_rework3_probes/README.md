# T-20261125-d242-d245-decl-rules 第 4 轮复核（返工 3）留出探针

- **验收报告：** [`2026-11-26_d242_d245_decl_rules_acceptance_rework2.md`](../2026-11-26_d242_d245_decl_rules_acceptance_rework2.md)
- **跑法：** `node compiler/src/jenny.ts check <文件> --allow-vnext`；目录探针对 `case.jn` 运行。
- **对照：** `base` = merge-base `dd856477`；`head` = 验收对象 `97499e90`。下表为 2026-11-26 实测。

| 探针 | 内容 | 期望 | base | head | 结论 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| `s1_own_init_capture.jn` | `fn[own x = d]`：拥有局部移交后再用 / 只读形参 / 正例 / 临时值初值 | `E0201` + `E0211`，两个正例零诊断 | 0 | `E0201` + `E0211` | ✅（基线漏报，返工 3 顺带改正；非静态无语料锁定 → **D273**） |
| `s2_static_view_return.jn` | 从静态取 `str` / `[]i64` 视图返回，对照只读形参 | 零诊断（与形参同口径） | 0 | 0 | ✅ |
| `s3_shared_static_uses.jn` | 全局 `shared(mutex)` 静态：返回、只读传参、`val` 复制、`take(own G)` | 仅 `take(own G)` 报 `E0211`（非拥有绑定不可 `own`） | 0 | `E0211`×1 | ✅ |
| `s4_closure_borrow_capture_pos.jn` | 闭包默认借用捕获静态、无清单闭包体读静态、循环 / 分支读静态 | 零诊断（静态不算隐式捕获 `E0212`） | `E0348`×2 | 0 | ✅ |
| `s5_branch_drop_neg.jn` | 分支里 `drop T_DOC`、循环里 `own T_DOC` | `E0211`×2，合流后静态状态不变 | 0 | `E0211`×2 | ✅ |
| `s6_xmod_own_init_capture/` | `fn[own x = pkga.T_DOC]`、成员导入 `fn[own x = T_DOC]` | `E0211`×2 | 0 | `E0211`×2 | ✅ |
| `s7_xpkg_samename/` | 跨包同名静态 `pkga.T`（TrivialCopy）与 `pkgb.T`（含 `Vec`）按值读出 | 仅 `pkgb.T` 报 `E0211`×1，不串号 | 0 | `E0211`×1（`pkgb.T`） | ✅ |
| `s8_paired_jni/` | 配对 `.jni` / `.jn`：`return T_DOC`；只读用法 | `E0211`×1 | 0 | `E0211`×1 | ✅ |

前两轮留出探针（[`2026-11-25_d242_d245_rework_probes/`](../2026-11-25_d242_d245_rework_probes/README.md)、[`2026-11-26_d242_d245_rework2_probes/`](../2026-11-26_d242_d245_rework2_probes/README.md)）在 `97499e90` 上全部重跑：F1 / F2 各格均与只读形参口径一致。仅 `r14_own_pattern.jn`（`val` 解构 `own` 字段模式）仍零诊断，属已登记的范围外缺陷 D272。
