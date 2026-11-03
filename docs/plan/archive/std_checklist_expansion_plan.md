# `std` 标准库清单补全计划：缺失子域 + `slice` / `hash` + 字符串补缺

> **目标**：让 `library/std/**/CHECKLIST.md` 在“规划层（Plan Checklist）”覆盖 v0.2 `Jenny-Std` 对标 Rust `std` 的完整范围。本轮**只补清单（Plan 层）**，不写 `.jni` / `.jn`。
> **父级**：[`../../library/std/CHECKLIST.md`](../../../library/std/CHECKLIST.md)

## 1. 范围

### 1.1 新建子域（共 11 个新子域）
| 层级 | 子域 | 模块 | 主要副作用 |
| :--- | :--- | :--- | :--- |
| Layer 0 | `std::prim` | `limits`, `cast`, `endian`, `scalar` | 无（纯标量原语） |
| Layer 0 | `std::spin` | `reflect`, `tokens`, `emit` | 无（纯编译期） |
| Layer 1 | `std::math` | `int`, `float` | 无 |
| Layer 1 | `std::slice` | `ops`, `sort`, `search` | 无 |
| Layer 1 | `std::hash` | `hasher`, `fnv`, `siphash` | 无 |
| Layer 2 | `std::rand` | `seeded`, `entropy` | `entropy` 为 `IO` |
| Layer 3 | `std::time` | `duration`, `instant`, `clock` | `instant`/`clock` 为 `IO` |
| Layer 3 | `std::fs` | `file`, `dir`, `meta` | `FileSystem` |
| Layer 3 | `std::env` | `args`, `vars` | `Env` |
| Layer 3 | `std::process` | `command`, `exit` | `Process` |
| Layer 3 | `std::net` | `addr`, `tcp`, `udp` | `Net` |

### 1.2 `std::str` 补缺（分析结论）
现有 `str_view` / `string_buf` / `fmt` 仅覆盖“视图 + 构建 + 格式化”。对标 Rust `str` / `char` / `CStr` 后缺口为：

| 缺口 | 新模块 | 说明 |
| :--- | :--- | :--- |
| 字符分类与 UTF-8 编解码 | `std::str::chars` | `char` 分类（ASCII/Unicode 基本平面）、`len_utf8`、`encode/decode`、`is_char_boundary`、`from_utf8` 校验 |
| 子串搜索 / 分割 / 替换 / 修剪 | `std::str::search` | `find` / `rfind` / `contains` / `split` / `splitn` / `lines` / `split_whitespace` / `replace` / `trim_*` / `strip_prefix/suffix` / `repeat` / `join` |
| 数值与布尔解析、字符串化 | `std::str::parse` | `parse_i64/u64/f64/bool`、`to_string`、`FromStr` / `ToStr` 契约 |
| FFI 以 NUL 结尾的字符串 | `std::str::cstr` | `CStr` / `CString`，与 `std::ffi::c_abi` 配合 |

`fmt` 的浮点格式化（`put_f64`）与 `{:?}` 式调试输出在 `std::str::fmt` 现有清单 Stage 3/4 之外再补条目。

### 1.3 本轮不做（已知后续缺口）
`HashSet` / `BTreeMap` / `BTreeSet` / `BinaryHeap`、`iter` 适配器、`Clone`/`Default`/`From`/`Into` 基础 trait、`Box`/`Rc`/`Arc`/`Cell`。待用户确认范围后另起计划。

## 2. 约束（`spindle std-check` 解析器不变量）
- 模块标题必须为 `## N. \`std::<domain>::<mod>\` 四阶段 API 清单 (...)`；
- 阶段标题必须含 `Stage 1`~`Stage 4`；
- 条目格式 `* \`[ ]\` \`sig\` — *契约：...*`，签名取到 `(` 之前作为 `fn_key`；
- 同一子域内 API 不重复，且不与其他子域重复（如 `fnv1a_hash` 归 `std::hash::fnv`，`StringBuf.fnv1a_hash` 不再扩展）；
- 所有新条目初始为 `[ ]`，`Stage 1` 目标 7~14 个 CRUD/原语，保持“最小正交，不堆冗余”。

## 3. 模块拆分与交付物
1. 各新子域 `library/std/<domain>/CHECKLIST.md`（10 个）；
2. 更新 `library/std/str/CHECKLIST.md`（新增 4 个模块）；
3. 更新根 `library/std/CHECKLIST.md`（分层索引表、合计、命令名修正为 `node compiler/src/jenny.ts std-check`）；
4. 修改 `compiler/src/spindle/bindgen_and_pack.ts`：`std-check` 的子域列表由硬编码改为扫描 `library/std/*/CHECKLIST.md`；
5. 日志 [`../log/2026-10-19_std_checklist_expansion_log.md`](../../log/2026-10-19_std_checklist_expansion_log.md)、验收 [`../tests/std_checklist_expansion_report.md`](../../tests/archive/std_checklist_expansion_report.md)。

## 4. 验收指标
- `node compiler/src/jenny.ts std-check` 能解析全部新子域，`planned_apis` 总数 = 旧 558 + 新增条数，旧 `169` 已实现数不变；
- 无重复 `fn_key`（同模块内）；
- 根清单统计表与 `std-check` 输出一致。
