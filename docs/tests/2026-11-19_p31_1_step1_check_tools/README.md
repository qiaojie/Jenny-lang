# `P31-1` 第 1 步核对工具

[第 1 步核对](../2026-11-19_p31_1_step1_check.md) §6 用的两个比较脚本。最终验收时用同一套脚本复核。

```bash
# 两份导出副本：git archive <rev> | tar -x -C <dir>，并链接 compiler/node_modules
cd <当前副本>/compiler && node <本目录>/gen_compare.ts <基准副本根> <当前副本根>
node <本目录>/table_compare.mjs <基准 next/10> <当前 next/10>
```

- `gen_compare.ts`：`builtins.gen.ts` 逐导出项、方法逐字段、类型逐名逐字段比较。
- `table_compare.mjs`：next/10 四张表，合并行按类型族（12 标量、8 整数等）展开后逐格比较。占位类型名 `Self` / `S` / `I` / `F` 替换成具体类型后再比。
