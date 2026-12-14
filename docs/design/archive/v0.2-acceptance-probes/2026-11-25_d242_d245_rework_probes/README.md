# T-20261125-d242-d245-decl-rules 复核验收留出探针

- **验收报告：** [`2026-11-25_d242_d245_decl_rules_acceptance_rework.md`](../2026-11-25_d242_d245_decl_rules_acceptance_rework.md)
- **跑法：** `node compiler/src/jenny.ts check <文件> --allow-vnext`；目录探针对 `case.jn` 运行（带 `Tapestry.toml` 按包装载）。
- **对照：** `base` = merge-base `dd856477` 导出副本；`head` = 验收对象 `2cc95923` 导出副本。下表码数均为 2026-11-26 实测。

| 探针 | 维度 | 期望 | base | head | 结论 |
| :-- | :-- | :-- | :-- | :-- | :-- |
| `a1_self_method.jn` | A 本地：`impl` 内 `self` 同型结构 / 枚举 / 泛型结构 / 泛型枚举 | 零诊断 | 0 | 0 | ✅ |
| `a2_alias_generic.jn` | A 本地：别名实参 `Box<I>`、别名被测值 `OI`、嵌套同型、`*h` 显式脱壳、泛型载荷同型 | 零诊断 | 0 | 0 | ✅ |
| `a3_neg_nested_variant.jn` | A 嵌套：`Opt<Other>` 配 `Opt.V(Node{..})` | `E0345` | 0 | `E0345` | ✅ |
| `a4_neg_tuple_payload.jn` | A 嵌套：元组变体载荷 `i64` 配结构模式 | `E0345` | 0 | `E0345` | ✅ |
| `a5_neg_str.jn` | A：`str` 配结构模式 | `E0345` | 0 | `E0345` | ✅ |
| `a6_neg_gc.jn` | A：`gc Node`（Q1 口径） | `E0345` | 0 | `E0345` | ✅ |
| `a7_neg_tparam_field.jn` | A：泛型 `impl` 内字段类型为 `T`（Q3 口径） | `E0345` | 0 | `E0345` | ✅ |
| `a8_anyerr_catch.jn` | A：`catch` 绑定 `AnyError` 配具名变体、`err(..)` 同型 | 零诊断 | 0 | 0 | ✅ |
| `a9_xpkg_enum_pos/` | A 成员导入 + 模块限定 + 跨包同名：同源枚举变体 | 零诊断 | 0 | 0 | ✅ |
| `a10_xpkg_enum_neg/` | A 跨包同名异源：`pkga.E` 配 `pkgb.E.B` | `E0345` | `E0345`（原 D64 ①） | `E0345` | ✅ |
| `a11_paired_pos/` | A 配对 `.jni`：蓝图声明枚举 / 结构同型匹配 | 零诊断 | 0 | 0 | ✅ |
| `a11_paired_neg/` | A 配对 `.jni`：`Node` 配 `E.B` | `E0345` | 0 | `E0345` | ✅ |
| `a12_self_mismatch_neg.jn` | A：`impl Node` 内 `self` 配 `Other{..}` | `E0345` | 0 | `E0345` | ✅ |
| `a13_dyn_concrete_pos.jn` | A：`dyn` 向下转型 `Node(n)`（D92 正例不受 Q2 影响） | 零诊断 | 0 | 0 | ✅ |
| `c1_local_shadow_pos.jn` | C：局部与 `@tls static` 同名 | `E0316`（遮蔽禁止，非本单） | `E0316` | `E0316` | ✅ 结论不变 |
| `c2_compound_assign_neg.jn` | C 本地：`T_DOC.n += 1` | `E0106` | `E0348` | `E0106` | ✅ |
| `c3_global_static_assign_neg.jn` | C 本地：全局 `static G` 整体重赋值 | `E0106` | `E0312`+`E0348` | `E0106` | ✅ |
| `c4_mut_borrow_param_neg.jn` | C 本地：`bump(mut T_DOC)` | `E0106` | `E0106` | `E0106` | ✅ |
| `c5_xmod_member_import_own_neg/` | C 成员导入：`eat(own T_DOC)` | `E0211` | 0 | `E0211` | ✅ |
| `c8_xmod_member_import_assign_neg/` | C 成员导入：`T_DOC = ..` | `E0106` | 0 | `E0106` | ✅ |
| `c9_xmod_drop_take_neg/` | C 成员导入：`drop T_DOC`、`T_DOC.take()` | `E0211`×2 | `E0348` | `E0211`×2 | ✅ |
| `c11_local_trivial_own.jn` | C 对照：平凡结构体 `own T_DOC`（`TrivialCopy`，`own` 是空操作） | 零错误 | 0 | 0 | ✅ 记录 |
| **`c6_xmod_qualified_own_neg/`** | **C 模块限定：`eat(own pkga.T_DOC)`** | **`E0211`** | 0 | **0** | ❌ **漏报** |
| **`c7_xmod_qualified_assign_neg/`** | **C 模块限定：`pkga.T_DOC.n = 2`** | **`E0106`** | 0 | **0** | ❌ **漏报** |
| **`c10_xmod_qualified_take_neg/`** | **C 模块限定：`pkga.T_DOC.take()`（`own self`）** | **`E0211`** | 0 | **0** | ❌ **漏报** |
| **`c12_sibling_qualified_neg/`** | **C 同包兄弟模块限定：`ext.T_DOC.n = 2`、`ext.G = ..`、`own ext.T_DOC`、`ext.T_DOC.take()`** | **`E0106`×2 + `E0211`×2** | `E0312` | **`E0312`** | ❌ **漏报（四格全漏）** |
| **`c13_xmod_qualified_mut_neg/`** | **C 模块限定：`pkga.T_DOC.inc()`（`mut self`）；`bump(mut pkga.T_DOC)`** | **`E0106`×2** | `E0106`×1 | **`E0106`×1** | ❌ **`mut self` 一格漏报** |
| `d1_alias_neg.jn` | D：`shared(mutex) D`（别名指向含 `BumpArena` 结构） | `E0704` | 0 | `E0704` | ✅ |
| `d2_enum_payload_neg.jn` | D：枚举载荷含 `BumpArena` | `E0704` | 0 | `E0704` | ✅ |
| `d3_vec_handle_neg.jn` | D：`Vec<handle S>` | `E0704` | 0 | `E0704` | ✅ |
| `d4_send_pos.jn` | D：`Vec<String>`、`i64` 载荷枚举、别名 Send 结构、`rwlock` 平凡结构 | 零诊断 | 0 | 0 | ✅ |
| `d5_tls_shared_nonsend_pos.jn` | B：`@tls static` 持含 `BumpArena` 结构 | 零诊断 | `E0713` | 0 | ✅ |

**漏报格的共同根因：** 模块限定写法 `pkga.T_DOC` / `ext.T_DOC` 的根名是模块名（`pkga` / `ext`），而 Q5 连带修复只按裸名查静态集合——`ownership_checker.ts` 的 `checkAssign`（`this.model.statics?.has(st.base)`）与 `ownPlace`（`this.model.statics?.has(path.name)`）、`decl_check` 的 `lookupLocalOrStatic(dc, t.base, env)` 都拿到模块名，查不到静态，按 `lookup === null` 静默放行。成员导入（`import pkga.{T_DOC}`）走裸名，因此正常。
