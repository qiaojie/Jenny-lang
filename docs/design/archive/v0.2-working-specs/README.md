# ⚠️ 已归档：Jenny v0.2 规范工作底稿与已完成提案（冻结，禁止修改）

> **归档时间**：2026-12-04（任务 `T-20261202-spec-archive-v02`）
> **底稿基准**：`develop` 提交 `3f0f8bbcf0c7fc828153b9acf1b7dae67bd8dda2`（Wave 3 `S2.8-Z` 与 `Builtin-Prep-3` 均已验收合入）
> **归档原因**：`v0.2` 同步语言语义与内建底座已定型，正式规范将按新章节大纲重新誊写（[归档方案](../../../plan/2026-12-02_spec_archive_and_clean_rewrite_plan.md)）。带演进批注的工作底稿与旧节号锚点冻结在此，供历史记录查证。
> **现行规范**：仍以[规范总索引](../../specs/README.md)为准。誊写与切流完成之前，`docs/design/specs/` 下的原卷继续生效并继续演进，**本目录不随之更新**。

## 目录内容

| 子目录 | 内容 |
| :--- | :--- |
| [`specs/`](./specs/) | 基准提交上的[总索引](./specs/README.md)与 20 份分卷原文：`core/` 6 份、`surface/` 3 份、`next/` 11 份（含诊断、属性、内建三个登记卷） |
| [`proposals/`](./proposals/) | 20 份已完成或撤回的提案 |

### 归档提案

| 编号 | 提案 | 归档时状态 |
| :--- | :--- | :--- |
| `P-03` | [`stdlib_collections_cmp_and_mem_proposal.md`](./proposals/stdlib_collections_cmp_and_mem_proposal.md) | Part A 落地；尾项移交后归档 |
| `P-05` | [`string_encoding_ascii_tag_and_utf16_proposal.md`](./proposals/string_encoding_ascii_tag_and_utf16_proposal.md) | §3.1 合入；尾项移交后归档 |
| `P-07` | [`compile_time_spin_and_syntax_tail_proposal.md`](./proposals/compile_time_spin_and_syntax_tail_proposal.md) | 主体落地；§2.1–2.2 由 `P-30` 接管 |
| `P-13` | [`package_and_module_system_proposal.md`](./proposals/package_and_module_system_proposal.md) | 已验收落地 |
| `P-14` | [`builtin_types_jni_blueprint_proposal.md`](./proposals/builtin_types_jni_blueprint_proposal.md) | 已验收落地 |
| `P-15` | [`operators_and_overloading_proposal.md`](./proposals/operators_and_overloading_proposal.md) | 已验收落地 |
| `P-17` | [`const_and_executable_builtin_jni_proposal.md`](./proposals/const_and_executable_builtin_jni_proposal.md) | 已验收落地 |
| `P-20` | [`handle_unique_ownership_and_weak_split_proposal.md`](./proposals/handle_unique_ownership_and_weak_split_proposal.md) | 已验收落地 |
| `P-22` | [`checker_fail_closed_soundness_proposal.md`](./proposals/checker_fail_closed_soundness_proposal.md) | 已验收落地 |
| `P-24` | [`impl_target_patterns_and_disjoint_specialization_proposal.md`](./proposals/impl_target_patterns_and_disjoint_specialization_proposal.md) | 已验收落地 |
| `P-25` | [`view_conversion_and_dyn_origin_proposal.md`](./proposals/view_conversion_and_dyn_origin_proposal.md) | 已验收落地 |
| `P-26` | [`struct_field_visibility_proposal.md`](./proposals/struct_field_visibility_proposal.md) | 已验收落地 |
| `P-27` | [`nullable_slice_syntax_proposal.md`](./proposals/nullable_slice_syntax_proposal.md) | 已验收落地 |
| `P-28` | [`explicit_deref_place_proposal.md`](./proposals/explicit_deref_place_proposal.md) | 已验收落地 |
| `P-31` | [`builtin_traits_operators_and_preparsed_ast_proposal.md`](./proposals/builtin_traits_operators_and_preparsed_ast_proposal.md) | 已验收落地 |
| `P-32` | [`trait_bound_alias_proposal.md`](./proposals/trait_bound_alias_proposal.md) | 已验收落地 |
| `P-33` | [`owned_and_boxable_marker_traits_proposal.md`](./proposals/owned_and_boxable_marker_traits_proposal.md) | 已验收落地 |
| `P-34` | [`arena_brand_parameterized_types_proposal.md`](./proposals/arena_brand_parameterized_types_proposal.md) | 撤回（由 `P-35` 取代） |
| `P-35` | [`brandless_arena_and_safe_direct_access_proposal.md`](./proposals/brandless_arena_and_safe_direct_access_proposal.md) | 已验收落地 |
| `P-37` | [`builtin_stdlib_foundation_supplement_proposal.md`](./proposals/builtin_stdlib_foundation_supplement_proposal.md) | 已验收落地 |

## 使用纪律

1. **只读**：本目录任何文件不得修改、删除或移出，也不再追加文件（[归档 SOP](../../../rules/archive_sop.md) §6）。语言规则要演进，改现行规范。
2. **只作查证**：历史记录（日志、验收报告、备忘、归档计划、已闭环交接单、纸面推演）里的规范链接指向这里的 `specs/`，节号锚点按当时原文保留。判断现行行为不要引用本目录。
3. **`specs/` 是原样副本，内部链接不保证有效**：卷与卷之间的相对链接可用；指向 `proposal/`、`tests/`、`runtime/`、计划与设计备忘等本目录之外的相对链接是归档前语境，多数已失效，不回填修复。
4. **`proposals/` 在迁入时改过链接**：指向规范卷的链接改指本目录 `specs/`，其余按新位置重算；此后链接目标再移动也不回填。
