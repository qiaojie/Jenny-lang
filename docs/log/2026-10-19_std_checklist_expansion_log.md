# 2026-10-19 `std` 清单补全开发日志

> 计划：[`../plan/std_checklist_expansion_plan.md`](../plan/archive/std_checklist_expansion_plan.md) · 验收：[`../tests/std_checklist_expansion_report.md`](../tests/archive/std_checklist_expansion_report.md)

## 关键决策
1. **只补 Plan 层**：本轮仅创建/更新 `CHECKLIST.md`，不写 `.jni` / `.jn`，所有新条目均为 `[ ]`。
2. **`std-check` 子域发现改为目录扫描**：原 [`bindgen_and_pack.ts`](../../compiler/archive/typescript/src/spindle/bindgen_and_pack.ts) `cmdStdCheck` 硬编码 10 个子域，新子域会被静默忽略；改为扫描 `library/std/*/CHECKLIST.md`，已知子域保持层级顺序，未知子域按字母序追加。
3. **`slice` / `hash` 独立成子域**（Layer 1），而不是塞进 `collections`：`slice` 是 `[]T` 的通用操作，`hash` 要被 `collections::hash_map` 在 Stage 3 通过 `BuildHasher` 切换到 `siphash`。
4. **字符串缺口**：新增 `chars`（字符分类 + UTF-8）、`search`（子串搜索/分割/替换/修剪）、`parse`（数值与布尔解析、字符串化）、`cstr`（NUL 结尾字符串，FFI 用）；`fmt` 补 `put_f64_prec`、`put_char`、`put_debug_str`、`put_pad_center_str`。
5. **`fn_key` 唯一性**：`std-check` 以签名 `(` 之前的文本作 key，故自由函数加前缀（`slice_*`、`str_*`、`f64_*`），方法用类型前缀。`fnv1a_hash` 留在 `StringBuf`，新 `hash::fnv` 用 `fnv1a_32` / `fnv1a_64`。

## 摩擦点
- 并行子 Agent 无法互相看到命名，只能靠“前缀 + 事后全局查重”：用 PowerShell 扫描全部 `CHECKLIST.md` 的 `fn_key`，**0 个跨子域重复**。

## 本轮刻意未做
`HashSet` / `BTreeMap` / `BTreeSet` / `BinaryHeap`、`iter` 适配器、基础 trait（`Clone` / `Default` / `From` / `Into`）、`Box` / `Rc` / `Arc` / `Cell`。
