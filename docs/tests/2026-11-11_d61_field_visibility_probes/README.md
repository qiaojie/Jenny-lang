# D61 字段可见性：测量复现件（P-26 附录 A）

- `decl_check_hooks.patch`：对 `3dcf00e` 的 `compiler/src/verify/decl_check.ts` 的插桩补丁（字段访问、赋值目标、字面量构造三处记录到 `globalThis.__d61`）。**只用于导出副本，不进仓库源码。**
- `d61_impact.ts`：对规范语料、35 号、`seed_10`、`library/builtin`、`library/std`、`benchmarks/stage*` 共 774 个单元逐一跑检查器，汇总跨模块字段使用；输出 JSON（`rows.json` 是本次结果）。
- `d61_specfences.ts`：`docs/design/specs` 下围栏示例的 `struct` 与字段修饰符统计。
- `d61_probe.ts`：对单个文件跑检查器并打印钩子记录。
- `probes/`：P-26 §1.2、§6 各行用的探针单元。`t6/` 是 §6 的逐行探针：入口 `app/app.jn` 每次只放一行，写法见提案 §6 表；每行的做法是 `printf 'module app\nimport lib.a\nimport lib2.b\n<写法>\n' > app/app.jn` 后 `node src/jenny.ts check app/app.jn`。

复现：

```bash
git archive 3dcf00e compiler library benchmarks docs/design/specs | tar -x -C <dir>
ln -s <repo>/compiler/node_modules <dir>/compiler/node_modules
cd <dir> && patch -p1 < <本目录>/decl_check_hooks.patch
cp <本目录>/d61_*.ts <dir>/compiler/tools/
cd <dir>/compiler && node tools/d61_impact.ts > rows.json
```
