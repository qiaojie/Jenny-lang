# T-20261111-s2-1c-acceptance-4：S2.1c T3b 独立验收（第 1 轮）

- **Agent：** claude-acceptance
- **状态：** ✅ 完成（T3b 未通过，已派返工；`D83` 等用户定）
- **来源：** 用户 2026-11-11“T3b 已实施”
- **报告：** [`2026-11-11_s2_1c_t3b_acceptance.md`](../../tests/2026-11-11_s2_1c_t3b_acceptance.md)
- **分支：** `S2.1c`，基准 `fd4f8ae`

## 做了什么

1. 读实施日志（G0 核对表、修复表、`FC-1`～`FC-8` 落地位置、与设计卡的偏差）。
2. 导出副本上跑 G4、新种子 fuzz、补丁指标、`skip_gate --census`。
3. 独立搭包结构做留出探针：两个依赖包同写 `module json`、别名 `aj` / `sj`；菱形（同包 / 异包）；传递依赖；清单校验 8 项；符号链接。可疑项在基线 `fcea5e3` 的导出副本上对照，并做“别名等于模块名”的对照版。
4. 复现 `E24` 的缺陷并在 `07fa541` 的导出副本上确认是原有的。
5. 登记台账、写返工交接文档、追加验收结论、更新 `MEMORY.md` 与落盘计划。

## 实测

- `regress --full` 35 / 36（`E24` 红；118.2 秒）；`--catalog` 309 = 309；`fuzz --n 3000 --seed 20261118` 类型缺陷 1（同一漏洞，最小化后是 `fn ge<F>(own f: F) -> F { return true }`）；补丁指标不变。
- `typeid<sj.Value>() == sj.tid()`：T3b 后断言失败（碰撞版、对照版都失败），基线对照版通过。
- `gid<aj.Value>() == typeid<aj.Value>()`：断言失败，基线同样失败；本地类型通过。
- `aj.Sh.Circle(4)`、`aj.Err.Bad.error_code()`（别名不等于模块名）：`unrunnable`“未定义的名字 aj”。
- `aj.Value { a: 7 }`：`unrunnable`，基线相同（`D84`）。
- 其余 20 组探针符合预期。

## 没做 / 交接

- 没有读完 `compiler/src` 的全部 diff（+1044 / −410，`package.ts` 占一半）；本轮以行为探针为主，`package.ts` 的重写只核对了防线清单对应的行为。第 2 轮验收时补读 `typeid` 与 `gen` 相关的改动。
- 没有重做撤回变异（实施方 9 刀）。
- 没有测 Windows 路径归一、依赖环。
- 下一步：用户定 `D83`；T3b 返工后第 2 轮验收。
