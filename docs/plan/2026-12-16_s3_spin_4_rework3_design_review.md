# S3-Spin-4 第 3 轮返工修复卡：独立快审意见

> 评审方：`claude-acceptance`（Opus High，严格只读）
> 核验范围：基于 `HEAD = 98e10a20e` 静态核对源码，未运行程序或改动文件。

## 结论：`REWORK`（只退修复卡，修法方向认可；吸收 B1～B3 与随单订正即可直接启动，不必再送审）

## 阻塞项（B1～B3 同根：依赖模块仅以合并文件 `dep.file` 传入，其 `span.file` 取自 `.jn`，`.endsWith(".jni")` 全部找不到）

1. **B1 跨模块契约静默丢失**：`bpContractsByKey` 只扫 `.jni`，切换原始 `.jn` 占位后跨模块契约全丢。
2. **B2 定义侧解析丢失蓝图导入**：`getDefDeclRefs` 的 `sameModBps` 只认 `.jni`，跨模块时 `.jni`-only 导入会报 `E0347`。
3. **B3 `T is P` 静默选错分支**：`resolveBareNameDeclKeyInMod` 只查 `defFile`（`.jni`-only 类型 `P` 查不到恒为假），且导入分支 `endsWith(":" + name)` 遇同名异源会取错。

**统一修法（已完整写入修复卡 v2）**：在 `collectTemplates` 内为每个模块确定蓝图视图（有 `.jni` 用 `.jni`，否则用合并文件），契约收集、`getDefDeclRefs`（契约自身 `declRefs` 取自合并文件解析）、`resolveBareNameDeclKeyInMod`（查定义模块全集 + 精确导入路径）、有效可见性四处共用。

## 10 条随单订正（已全部写入修复卡 v2）

1. S8 `typeParams`/`typeArgs` 先用 Map 按名覆写去重，避免 `findIndex` 外层压倒内层；
2. S8 检出重绑新名被契约内部局部绑定捕获时报 `E0355`（FC-R11）；
3. `collectTemplates` `else` 分支同步 `maxVis` 更新 `prev.templateVis`；
4. F16 完整展开调用方与定义方别名（如 `type SI = lib.P`）；
5. F16 将 `StructDecl.members` 中的 `ConstDecl` 一并收入 `constMemberByHead`；
6. F16 不排除 `CallExpr.callee`（防函数类型私有常量漏报）；
7. F16 修正 `E0518` 措辞（在访问处报，非禁止声明）；
8. F16 折叠路径 `@spin if T.C` / `[T.C]i64` 已报 `E0344` 失败关闭，无需处理；
9. F17 姊妹键 `spin_weaver.ts:441` `canonicalTypeArgKey` 的 `TypeFn` 补错误域序列化；
10. 删去清点表第 6 行“顺手”扩展常量表（`decl_index.ts:420` 已有 `constPrivateConsts`，保持同口径）。

## 单外事项（不扩本单，记入日志需留意事项）

- `buildTraitContractRebindOptions` 未把方法级常量形参放进 `paramRename`（建议与 `D493` 同批排查）；
- `blueprint_signature.ts` 自身 `ser` 存在 `[]i64?` 歧义（`:214`, `:222`），留待核实后另登台账。
