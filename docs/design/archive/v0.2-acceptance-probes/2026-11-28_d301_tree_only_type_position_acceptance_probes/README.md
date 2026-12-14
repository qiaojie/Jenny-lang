# D301 类型位置验收留出探针（claude-acceptance，2026-11-28）

待验提交 `016cb9be`（实施 `971c8f19`），基线为 merge-base 副本 `15e8dc6b`。`G` 一律是 `struct G { g: borrow S }`（`TreeOnly`）。运行方式：`node compiler/src/jenny.ts check [--allow-vnext] <文件>`（文件头写了 `vnext: true` 的加 `--allow-vnext`）。

| 探针 | 维度 | 期望 | 本单实测 | 基线 |
| :-- | :-- | :-- | :-- | :-- |
| `a01_nullable_inner.jn` | 本地·边界 | `gc G?` / `handle G?` 被 `E0304` 拦，不叠报 `E0335` | 2× `E0304` ✅ | 同 |
| `a02_nested_payload.jn` | 本地·复合载荷 | `gc W` / `handle (i64, G)` / `gc Vec<G>` 各 1 条 `E0335` | 3× `E0335` ✅ | 0 |
| `a03_expr_positions.jn` | 本地·表达式类型位 | 调用类型实参 `id<gc G>`、`heap fn(gc G)` 各 1 条 | 2× `E0335` ✅ | 0 |
| `a04_trait_sig.jn` | 本地·trait 签名 | 1 条 `E0335` | ✅ | 0 |
| `a05_enum_payload.jn` | 本地·枚举载荷 | 1 条 `E0335` | ✅ | 0 |
| `a06_tl_generic_alias.jn` | 本地·泛型别名 | `TL<handle S>` 实例化点 1 条 `E0713` | ✅ | — |
| `a07_tl_nested.jn` | 本地·嵌套载荷 | `ThreadLocal<Vec<handle S>>`、`ThreadLocal<(i64, gc S)>` 各 1 条 `E0713` | ✅ | 0 |
| `a08_controls.jn` | 对照正例 | 零诊断 | 零诊断 ✅ | 零诊断 |
| `a09_generic_param_open.jn` | 泛型 | 开放 `gc T` 定义处不报，`H<G>` 实例化点 1 条，`H<S>` 不报 | 1× `E0335` ✅ | 同 |
| `a10_same_line_two.jn` | 去重边界 | 同一行有两处不同违例（`gc? G` 标注 + 无标注 `new handle G`） | 只报 1 条（同行去重吞掉第二条，程序仍被拒，见报告“需留意”） | — |
| `a11_tl_local_alias_shadow.jn` | 同名异源 | 本地 `type ThreadLocal<T>` 遮蔽内建，不报 `E0713` | 零诊断 ✅ | 零诊断 |
| `a12_static_tl_novnext.jn` | Q1 口径 | 不加 `--allow-vnext`：`E0109` + `E0713` 两条（与基线同） | ✅ | 同 |
| `a13_alias_nullable_payload.jn` | 别名藏 `T?` | `type GN = G?` 后 `gc GN` / `handle GN` 被 `E0304` 拦，不零诊断 | 2× `E0304` ✅ | 同 |
| `p01_xmod/src/m_member.jn` | 成员导入 | `gc G`、`AG`、`GA<G>`、`HG` 各 1 条 `E0335` | 4 条 ✅ | 1（只有 `GA<G>`） |
| `p01_xmod/src/m_qual.jn` | 模块限定 | `gc a.G`、`a.AG`、`a.GA<a.G>`、`handle a.G` 各 1 条 | 4 条 ✅ | 1 |
| `p01_xmod/src/m_samename.jn` | 同名异源 | 本地 `G`、`b.G` 无 guard 不报；`gc a.G` 报 1 条 | 1 条 ✅ | 0 |
| `p01_xmod/src/m_tl_user.jn` | 同名异源 | 导入用户 `b.ThreadLocal`，`ThreadLocal<handle S>` 不报 `E0713` | 零诊断 ✅ | 零诊断 |
| `p01_xmod/src/m_tl_qual.jn` | 同名异源·限定 | `b.ThreadLocal<handle S>` 不报 | 零诊断 ✅ | 零诊断 |
| `p01_xmod/src/m_tl_paired.jni` + `.jn` | 配对 `.jni/.jn` | 蓝图字段 `ThreadLocal<handle S>` 1 条 `E0713`；实现里局部 `handle(own)? G` 1 条 `E0335` | 2 条 ✅（`--allow-vnext`） | 0 |
| `p01_xmod/src/a.jni` | 定义处 | `pub type AG = gc G`、`pub type HG = handle(own) G` 定义处各 1 条 | 2 条 ✅ | — |
