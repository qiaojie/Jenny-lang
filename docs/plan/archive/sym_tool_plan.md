# 符号查看工具 `sym.ts` 计划

> **状态**：✅ 已验收（2026-11-03，claude-acceptance，[交接文档](../../handoff/T-20261103-sym-tool.md)）；效果评估待下一个任务实测
> **所属**：工具小切片，不改语言规则，不进门禁
> **分工**：实施线实施，本线验收

---

## 目标与不做

**目标：** 减少“先 `grep` 定位，下一轮再 `read`”的轮次。R6 这一轮 237 轮里，读 TS 代码和按符号 `grep` 约 95 轮，其中 28 次是这种配对。

**不做：**
- 不建索引、不常驻、不加依赖。
- 不做类型解析，只按名字匹配，同名方法可能误报，输出里要能看出位置。
- 暂不接入 CodeGraph：改 `decl_check.ts` 一行要重建 41 秒，等该文件拆小或机器升级后再评估。

## 改动

新增 `compiler/tools/sym.ts`，基于项目已有的 `typescript` 解析，每次现查：

```bash
node tools/sym.ts compat typeOf assertBool          # 输出各符号的完整定义，带文件和起止行
node tools/sym.ts assertBool compat --callers       # 输出调用点：所在函数和行号
node tools/sym.ts typeOf --in decl_check            # 只查文件名含 decl_check 的文件
node tools/sym.ts typeOf --sig                      # 只输出签名和位置，不输出函数体
```

- 覆盖具名函数、方法，以及写在大函数内部的函数和箭头函数。
- 扫描 `src`、`runtime`、`tools`，跳过 `node_modules`、`archive`、`*.gen.ts`。
- 单个定义超过 200 行时只输出前 200 行和起止行，避免上下文暴涨；加 `--full` 才输出全部。
- 未知参数报错退出 2；找不到符号时明确提示并退出 1。

## 验收

1. 原型已测过的符号全部定位正确：`compat`、`assertBool`、`typeOf`（同名都要列出）、`instantiateSig`、`iterCallSig`、`forOwn`、`emitGenericMethodCall`、`exprDeclType`。
2. `--callers` 与 `grep` 对照：`assertBool` 5 个调用点、`compat` 25 个调用点（以当前代码为准重新核对）。
3. 单次查询 2 秒内，内存峰值 300 MB 内（原型 0.6～0.9 秒、约 190 MB）。
4. 有 `tsc` 检查，`regress` 29/29 不变。

## 效果评估

写进 `/jenny-slice` 后，下一批对比：读 TS 和按符号 `grep` 的轮次占比、总轮数、压缩次数。估算能省 12～20% 的轮次（待实测）；如果没有明显下降，或者上下文增长更快，就调整输出方式或撤掉。

## 附：评估依据（2026-11-03，`f8c3956`）

| 项 | CodeGraph 1.6.2 | `sym.ts` 原型 |
| :--- | :--- | :--- |
| 首次建索引 | 约 55 秒，约 390 MB | 不需要 |
| 改 `decl_check.ts` 后同步 | 41 秒，约 240 MB | 不需要 |
| 改其他文件后同步 | 1～3 秒 | 不需要 |
| 单次查询 | 0.4 秒 | 0.6～0.9 秒 |
| 调用方 | 函数级 | 函数和行号 |
| 依赖 | 第三方包 288 MB | 项目已有的 `typescript` |
