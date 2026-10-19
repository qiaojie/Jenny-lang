# `std::process` 子域意图蓝图与四阶段 API 检查清单 (`std/process/CHECKLIST.md`)

> **所属层级**：Layer 3（子进程管理与进程退出层）  
> **父级总纲**：[`../CHECKLIST.md`](../CHECKLIST.md) · **包含模块**：[`command.jni`](./command.jni)、[`exit.jni`](./exit.jni)  
> **自动审计**：`node compiler/src/jenny.ts std-check --domain process`

---

## 1. 子域设计意图与边界 (`Domain Intent & Invariants`)

`std::process` 提供对操作系统进程的受控访问，所有创建/等待/终止进程的 API 必须声明 `effects [Process]`：
1. **`std::process::command`**：`Command` 构建器（程序、参数、环境、工作目录、管道配置）+ `Child` 句柄（`spawn`/`wait`/`kill`/管道读写）；`Child` 以 `own self` 等待，避免僵尸进程与重复回收；
2. **`std::process::exit`**：`ExitCode` 值类型与 `exit`/`abort` 终止语义；`exit` 保证先运行已注册的清理，`abort` 立即终止且不清理。

构建器阶段（仅配置字段）为纯函数；一旦触达操作系统（`spawn`、`wait`、`kill`、`exit`）必须带 `[Process]`。管道的字节读写额外声明 `[IO]`。失败统一为 `pub error ProcessError { ... }`。

---

## 2. 模块阶段完备度汇总 (`Module Stage Summary`)

| 模块 ID | 蓝图文件 | Stage 1 (骨架) | Stage 2 (核心 API) | Stage 3 (扩展) | Stage 4 (v1.0 加固) | 模块总进度 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: |
| **`std::process::command`** | [`command.jni`](./command.jni) | `10 / 10` ✅ | `7 / 7` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | **23 / 23** (`100.0%`) |
| **`std::process::exit`** | [`exit.jni`](./exit.jni) | `7 / 7` ✅ | `4 / 4` ✅ | `2 / 2` ✅ | `1 / 1` ✅ | **14 / 14** (`100.0%`) |
| **子域合计** | **2 个模块** | **`17 / 17` (100%)** | **`11 / 11` (100%)** | **`6 / 6` (100%)** | **`3 / 3` (100%)** | **37 / 37** (`100.0%`) |

---

## 3. `std::process::command` 四阶段 API 清单 (`23 / 23`)

### ✅ Stage 1：最小契约骨架 (`10 / 10` 已完成)
* `[x]` `Command.new(program: str) -> Command` — *契约：`requires program.len() > 0`，仅构建配置不启动进程（纯函数）*
* `[x]` `Command.arg(mut self, a: str) -> i64` — *契约：追加一个参数，不经 shell 解析，杜绝注入（纯函数）*
* `[x]` `Command.args(mut self, list: []str) -> i64` — *契约：按序追加全部参数（纯函数）*
* `[x]` `Command.env_var(mut self, key: str, val: str) -> i64` — *契约：仅对子进程生效，不修改当前进程环境（纯函数）*
* `[x]` `Command.current_dir(mut self, dir: PathBuf) -> i64` — *契约：仅对子进程生效（纯函数）*
* `[x]` `Command.stdout_piped(mut self) -> i64` — *契约：将子进程 stdout 重定向到管道（纯函数）*
* `[x]` `Command.spawn(own self) -> Child ! ProcessError` — *契约：消费构建器，程序不存在 else `ProcessError.NotFound`；副作用：[Process]*
* `[x]` `Child.wait(own self) -> ExitStatus ! ProcessError` — *契约：消费句柄并回收子进程；副作用：[Process]*
* `[x]` `Child.id(self) -> i64` — *契约：`ensures result > 0`（纯函数）*
* `[x]` `ExitStatus.code(self) -> i64?` — *契约：被信号终止时返回 `none`（纯函数）*

### ✅ Stage 2：生产核心方法面补齐 (`7 / 7` 已完成)
> **意图说明**：补齐 stdin/stderr 管道配置、非阻塞轮询、强制终止、管道读写与一键执行并收集输出。
* `[x]` `Command.stdin_piped(mut self) -> i64` — *契约：将子进程 stdin 重定向到管道（纯函数）*
* `[x]` `Command.stderr_piped(mut self) -> i64` — *契约：将子进程 stderr 重定向到管道（纯函数）*
* `[x]` `Child.try_wait(mut self) -> ExitStatus? ! ProcessError` — *契约：非阻塞，仍运行返回 `none`；副作用：[Process]*
* `[x]` `Child.kill(mut self) -> i64 ! ProcessError` — *契约：对已退出的进程幂等；副作用：[Process]*
* `[x]` `Child.write_stdin(mut self, data: str) -> i64 ! ProcessError` — *契约：`requires` stdin 已配置为管道 else `ProcessError.PipeNotConfigured`；副作用：[Process]、[IO]*
* `[x]` `Child.read_stdout(mut self, mut buf: RawBuf, max: i64) -> i64 ! ProcessError` — *契约：`ensures result >= 0 && result <= max`，0 表示 EOF；副作用：[Process]、[IO]*
* `[x]` `Command.output(own self) -> Output ! ProcessError` — *契约：等待结束并收集 stdout/stderr 与状态；副作用：[Process]、[IO]*

### ✅ Stage 3：状态判定、超时与输入关闭 (`4 / 4` 已完成)
* `[x]` `ExitStatus.success(self) -> bool` — *契约：`ensures result == (self.code() == some(0))`（纯函数）*
* `[x]` `Child.close_stdin(mut self) -> i64 ! ProcessError` — *契约：关闭管道使子进程读到 EOF；副作用：[Process]、[IO]*
* `[x]` `Child.wait_timeout(mut self, ms: i64) -> ExitStatus? ! ProcessError` — *契约：`requires ms >= 0 else ProcessError.InvalidArgument`，超时返回 `none`；副作用：[Process]*
* `[x]` `Command.status(own self) -> ExitStatus ! ProcessError` — *契约：继承父进程 stdio，运行至结束；副作用：[Process]*

### ✅ Stage 4：v1.0 加固：进程组与信号 (`2 / 2` 已完成)
* `[x]` `Command.new_process_group(mut self) -> i64` — *契约：子进程独立进程组，便于整体终止（纯函数）*
* `[x]` `Child.send_signal(mut self, sig: i64) -> i64 ! ProcessError` — *契约：`requires sig > 0 else ProcessError.InvalidArgument`；副作用：[Process]*

---

## 4. `std::process::exit` 四阶段 API 清单 (`14 / 14`)

### ✅ Stage 1：最小契约骨架 (`7 / 7` 已完成)
* `[x]` `ExitCode.success() -> ExitCode` — *契约：`ensures result.as_i64() == 0`（纯函数）*
* `[x]` `ExitCode.failure() -> ExitCode` — *契约：`ensures result.as_i64() == 1`（纯函数）*
* `[x]` `ExitCode.from_i64(code: i64) -> ExitCode ! ProcessError` — *契约：`requires code >= 0 && code <= 255 else ProcessError.InvalidExitCode`（纯函数）*
* `[x]` `ExitCode.as_i64(self) -> i64` — *契约：`ensures result >= 0 && result <= 255`（纯函数）*
* `[x]` `ExitCode.is_success(self) -> bool` — *契约：`ensures result == (self.as_i64() == 0)`（纯函数）*
* `[x]` `Process.exit(code: ExitCode) -> never` — *契约：运行已注册的清理钩子后终止进程，永不返回；副作用：[Process]*
* `[x]` `Process.abort() -> never` — *契约：立即异常终止，不运行清理钩子，永不返回；副作用：[Process]*

### ✅ Stage 2：生产核心方法面补齐 (`4 / 4` 已完成)
> **意图说明**：补齐进程标识、退出钩子注册与错误即退出的便捷封装。
* `[x]` `Process.id() -> i64` — *契约：`ensures result > 0`；副作用：[Process]*
* `[x]` `Process.at_exit(hook: fn() -> i64) -> i64 ! ProcessError` — *契约：钩子按注册逆序执行，仅在 `exit` 路径触发；副作用：[Process]*
* `[x]` `Process.exit_with_message(msg: str, code: ExitCode) -> never` — *契约：先向 stderr 写入 `msg` 再 `exit`；副作用：[Process]、[IO]*
* `[x]` `ExitCode.equals(self, other: ExitCode) -> bool` — *契约：自反、对称、传递（纯函数）*

### ✅ Stage 3：约定退出码与错误映射 (`2 / 2` 已完成)
* `[x]` `ExitCode.usage_error() -> ExitCode` — *契约：`ensures result.as_i64() == 2`（纯函数）*
* `[x]` `ExitCode.from_error(e: AnyError) -> ExitCode` — *契约：错误到退出码的稳定映射，永不返回 0（纯函数）*

### ✅ Stage 4：v1.0 加固：panic 退出策略 (`1 / 1` 已完成)
* `[x]` `Process.set_panic_exit_code(code: ExitCode) -> i64 ! ProcessError` — *契约：配置 panic 终止时使用的退出码；副作用：[Process]*
