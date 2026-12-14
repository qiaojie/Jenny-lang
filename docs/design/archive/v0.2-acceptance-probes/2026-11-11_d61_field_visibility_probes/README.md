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

## v2（P-26 `v2` 修订，基线 `42a920b`）

`v2/` 子目录，供提案 `v2` 的 §1.2、§1.3、§1.5、§2、§6 与附录 D 复现：

- `fx/app/`：行探针夹具。`app` 包依赖 `lib` 包；`lib.a` 是被访问的类型（私有 / `pkg` / `pub` 字段、函数字段 `Runner`、类型集候选 `S1`～`S3`、带默认值的 `D` / `Fl`、变体载荷带修饰符的 `VE`、唯一所有者字段 `Hb` / `Hq`）；`lib.pa`、`lib.ps` 是配对 `.jni` / `.jn` 双端声明（`ps` 两边字段不同，本模块单检会报错，这是有意的）；`lib.pj` 是 `.jni` 里无修饰符 `struct` 与 `.jn` 里未声明的 `pub struct`；`app.sib` 是同包另一模块。
- `rows.txt`、`run_rows.py`：每行一个程序；`python3 v2/run_rows.py <编译器目录>` 逐行写 `fx/app/app.jn` 跑 `jenny check`，跑完把 `app.jn` 还原成 `module app`。体为 `@self <路径>` 的行改为本模块单检。`results_v2_current.txt` 是 `42a920b` 上的输出（57 行）。
- `run_jrt.sh`：§1.3 覆写 `pub` heap 字段、`pub` heap? 字段 `.take()` 两行在 `jrt` 上跑；`results_v2_jrt.txt` 是输出。
- `m2c_variant_default.jn`：变体载荷默认值没有生效的复现件（`jenny run … --fn main` 报 `READ_UNINIT`）。
- `decl_check_hooks_v2.patch`：对 `42a920b` 的 `compiler/src/verify/decl_check.ts` 的完整插桩（`v1` 的读、写、构造三类 + 函数字段调用、类型集投影、结构体模式）。**只用于导出副本，不进仓库源码。**
- `d61_impact_v2.ts`：`d61_impact.ts` 加按种类汇总；`rows_v2.json` 是 834 个单元的结果。
- `d61_decls_v2.ts`：声明侧统计（递归扫描依赖包子目录、配对 `.jni` / `.jn` 去重），直接在仓库上跑：`cd compiler && node ../docs/tests/2026-11-11_d61_field_visibility_probes/v2/d61_decls_v2.ts`。

影响面复现：

```bash
git archive 42a920b compiler library benchmarks docs/design/specs | tar -x -C <dir>
ln -s <repo>/compiler/node_modules <dir>/compiler/node_modules
cd <dir> && patch -p1 < <本目录>/v2/decl_check_hooks_v2.patch
cp <本目录>/d61_impact.ts <本目录>/d61_probe.ts <本目录>/v2/d61_impact_v2.ts <dir>/compiler/tools/
cd <dir>/compiler && node tools/d61_impact_v2.ts > rows_v2.json
```
