# 第 0 步复核探针：`T-20261125-d242-d245-decl-rules`

- **基线 `HEAD`：** `3f6feb03`（`origin/develop` `dd856477`）
- **用途：** 固化第 0 步正交扫描与导出副本原型实测的代表性探针，供核对线与裁定复核；编码实现阶段将按一分支一文件拆为正式规范语料。
- **用法：**

  ```bash
  for f in docs/tests/2026-11-26_d242_d245_step0/*.jn; do
    echo "=== $f ==="
    node compiler/src/jenny.ts check "$f" --allow-vnext
  done
  ```

| 探针文件 | 覆盖子项 / 议题 | 基线实测（`--allow-vnext`） |
| :--- | :--- | :--- |
| [`a_handle_struct.jn`](./a_handle_struct.jn) | A 项 Q1：`handle` / `handle(own)` 匹配结构模式 | 0 诊断（漏报） |
| [`a_dyn_variant.jn`](./a_dyn_variant.jn) | A 项 Q2：`dyn Tr` 匹配单元 / 一元 / 二元枚举变体 | `f_unit` / `f_two` 0 诊断（漏报）；`f_one` 误当向下转型报 `E0211` + 2×`E0345` |
| [`a_tparam_struct.jn`](./a_tparam_struct.jn) | A 项 Q3：裸类型形参 `T` 与类型集形参 `T: Ints` 匹配结构模式 | 0 诊断（漏报） |
| [`a_nested_heap_borrow.jn`](./a_nested_heap_borrow.jn) | A 项 Q4：嵌套 `heap` / `borrow` 隐式解构及异型 `heap Other` 匹配 `Node` | `f_heap_some` / `f_borrow_nested` 0 诊断（漏报）；`f_heap_other` 报 `E0216` |
| [`a_generic_and_result.jn`](./a_generic_and_result.jn) | A 项：泛型模式显式实参不符 + `Result` `err(E2.A)` | 全部 0 诊断（漏报） |
| [`c_static_access.jn`](./c_static_access.jn) | B/C 项 + 静态绑定只读连带项 | `rd` 报 `E0348`、`wr_mut` 报 `E0106+E0348`、`wr_assign`/`wr_field` 报 `E0348`（缺 `E0106`）、`bad_own`/`bad_drop` 0 诊断（漏报 `E0211`） |
| [`d_shared_modes.jn`](./d_shared_modes.jn) | D 项：各 `shared(mode)` 持 `!Send` 与 `Send` / `FiberLocal` 对照 | 全部 0 诊断（5 处 `!Send` 漏报 `E0704`） |
