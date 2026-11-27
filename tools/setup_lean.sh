#!/usr/bin/env bash
# ============================================================================
# setup_lean.sh —— 安装形式化验证线 Lean 4 轨的运行环境（elan + formal/lean-toolchain 指定的工具链）
#
# 设计依据：docs/design/tools/formal_pipeline_integration_design.md §4.2（X1–X5：lake build /
#           jenny_proto 探针 / 公理审计 / 向量导出，用户 2026-11-27 拍板 Q1）
#
# 做的事（可重复执行，已装的部分自动跳过）：
#   1. elan：已有 elan 则跳过；否则下载固定版本的 elan 安装器（按内置表校验 sha256），
#      执行 elan-init -y --default-toolchain none。elan 默认会在 ~/.profile 等文件里加
#      . "$HOME/.elan/env"（--no-profile 时不改）。
#   2. 工具链：读取仓库 formal/lean-toolchain（或 --toolchain 指定），未安装则 elan toolchain install。
#   3. 自检：在临时目录编译一个最小 Lean 文件，要求 #print axioms 正常输出（秒级）。
#   4. 可选 --build：在 formal/ 下跑 lake build 与 lake exe jenny_proto，要求输出含 PROBES PASSED
#      （2026-11-27 实测：首次全量构建约 2 分钟，内存峰值约 0.9 GB）。
#
# 用法：
#   bash tools/setup_lean.sh [选项]
#     --toolchain <name>   工具链（默认读 formal/lean-toolchain，如 leanprover/lean4:v4.35.0）
#     --elan-version <v>   elan 安装器版本（默认 v4.2.4，仅限内置校验表中的版本）
#     --no-profile         不让 elan 修改 ~/.profile 等文件（需自行把 ~/.elan/bin 加入 PATH）
#     --skip-selftest      跳过最小 Lean 文件自检
#     --build              额外在 formal/ 下跑 lake build + jenny_proto 探针（须在仓库内运行）
# 依赖：bash、curl、tar、sha256sum（或 shasum）。工具链装在 ~/.elan（或 $ELAN_HOME），不入库。
# ============================================================================
set -euo pipefail

ELAN_VERSION="v4.2.4"
TOOLCHAIN=""
NO_PROFILE=0
SKIP_SELFTEST=0
DO_BUILD=0

# elan 安装器 sha256（与 GitHub 发布资产 digest 一致；x86_64 Linux 于 2026-11-27 下载实测核对）
known_sha() {  # $1 = 版本，$2 = 目标三元组
  case "$1/$2" in
    v4.2.4/x86_64-unknown-linux-gnu)  echo "42b94d4244e8353142c456ec0e4ca6528fd898a6c604d4059f494e706e431f63" ;;
    v4.2.4/aarch64-unknown-linux-gnu) echo "05febd124d84ebf994b2e7479922a5650b1e950c17ae3bd1ddd776b65bb72bf9" ;;
    v4.2.4/x86_64-apple-darwin)       echo "8a340b309d8ed2e96f930761fa223b3af57a38f5d253b53ac90293c9516f8cd4" ;;
    v4.2.4/aarch64-apple-darwin)      echo "7ad829861392c718dfebde3a83b5c8508df47be02af68894b094b0b3952616e5" ;;
    *) echo "" ;;
  esac
}

log()  { printf '[setup_lean] %s\n' "$*"; }
die()  { printf '[setup_lean] 失败：%s\n' "$*" >&2; exit 1; }
need_arg() { [ $# -ge 2 ] && [ -n "$2" ] || die "$1 需要参数"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --toolchain) need_arg "$@"; TOOLCHAIN="$2"; shift 2 ;;
    --elan-version) need_arg "$@"; ELAN_VERSION="$2"; shift 2 ;;
    --no-profile) NO_PROFILE=1; shift ;;
    --skip-selftest) SKIP_SELFTEST=1; shift ;;
    --build) DO_BUILD=1; shift ;;
    -h|--help) sed -n '2,27p' "$0"; exit 0 ;;
    *) die "未知参数：$1（--help 查看用法）" ;;
  esac
done

command -v curl >/dev/null || die "缺少 curl"
command -v tar >/dev/null || die "缺少 tar"
if command -v sha256sum >/dev/null; then SHA_CMD="sha256sum"
elif command -v shasum >/dev/null; then SHA_CMD="shasum -a 256"
else die "缺少 sha256sum / shasum"; fi
sha_of() { $SHA_CMD "$1" | awk '{print $1}'; }

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
FORMAL_DIR="$REPO_ROOT/formal"
if [ -z "$TOOLCHAIN" ]; then
  [ -f "$FORMAL_DIR/lean-toolchain" ] || die "找不到 $FORMAL_DIR/lean-toolchain；脚本不在仓库内运行时请用 --toolchain 指定"
  TOOLCHAIN="$(tr -d '[:space:]' < "$FORMAL_DIR/lean-toolchain")"
fi
[ -n "$TOOLCHAIN" ] || die "工具链名为空"

ELAN_HOME="${ELAN_HOME:-$HOME/.elan}"
ELAN="$ELAN_HOME/bin/elan"

# ---------------------------------------------------------------------------
# 1. elan
# ---------------------------------------------------------------------------
if [ -x "$ELAN" ]; then
  log "已有 $("$ELAN" --version 2>/dev/null | head -1)（$ELAN），跳过安装"
elif command -v elan >/dev/null; then
  ELAN="$(command -v elan)"
  log "已有 $("$ELAN" --version 2>/dev/null | head -1)（$ELAN），跳过安装"
else
  case "$(uname -s)/$(uname -m)" in
    Linux/x86_64|Linux/amd64)   TRIPLE="x86_64-unknown-linux-gnu" ;;
    Linux/aarch64|Linux/arm64)  TRIPLE="aarch64-unknown-linux-gnu" ;;
    Darwin/x86_64)              TRIPLE="x86_64-apple-darwin" ;;
    Darwin/arm64|Darwin/aarch64) TRIPLE="aarch64-apple-darwin" ;;
    *) die "不支持的平台：$(uname -s)/$(uname -m)（Windows 请改用官方 elan-init.ps1）" ;;
  esac
  EXPECT="$(known_sha "$ELAN_VERSION" "$TRIPLE")"
  [ -n "$EXPECT" ] || die "elan $ELAN_VERSION / $TRIPLE 不在内置校验表里"
  tmp="$(mktemp -d)"
  url="https://github.com/leanprover/elan/releases/download/${ELAN_VERSION}/elan-${TRIPLE}.tar.gz"
  log "下载 elan $ELAN_VERSION（$TRIPLE）……"
  curl -fsSL --retry 3 -o "$tmp/elan.tar.gz" "$url" || die "下载失败：$url"
  got="$(sha_of "$tmp/elan.tar.gz")"
  [ "$got" = "$EXPECT" ] || { rm -rf "$tmp"; die "elan 安装器 sha256 不符（期望 $EXPECT，实际 $got）"; }
  tar -xzf "$tmp/elan.tar.gz" -C "$tmp"
  init_args=(-y --default-toolchain none)
  [ "$NO_PROFILE" -eq 1 ] && init_args+=(--no-modify-path)
  "$tmp/elan-init" "${init_args[@]}"
  rm -rf "$tmp"
  [ -x "$ELAN" ] || die "elan-init 执行后找不到 $ELAN"
  log "elan 就绪：$("$ELAN" --version | head -1)"
fi

# elan-init 只改 ~/.profile 等登录脚本；交互式非登录 bash（多数终端）读 ~/.bashrc，这里补一行（带标记，不重复加）
if [ "$NO_PROFILE" -eq 0 ] && [ -f "$HOME/.bashrc" ] && ! grep -q '\.elan/bin\|\.elan/env' "$HOME/.bashrc"; then
  printf '\n# jenny-lean-env (tools/setup_lean.sh)\n[ -f "%s/env" ] && . "%s/env"\n' "$ELAN_HOME" "$ELAN_HOME" >> "$HOME/.bashrc"
  log "已在 $HOME/.bashrc 末尾加入 elan 环境行"
fi

# ---------------------------------------------------------------------------
# 2. 工具链
# ---------------------------------------------------------------------------
if "$ELAN" toolchain list 2>/dev/null | awk '{print $1}' | grep -qxF "$TOOLCHAIN"; then
  log "已有工具链 $TOOLCHAIN，跳过安装"
else
  log "安装工具链 $TOOLCHAIN（首次下载较大，请稍候）……"
  "$ELAN" toolchain install "$TOOLCHAIN"
fi
LEAN_BIN="$ELAN_HOME/bin/lean"
LAKE_BIN="$ELAN_HOME/bin/lake"
[ -x "$LEAN_BIN" ] || LEAN_BIN="$(dirname "$ELAN")/lean"
[ -x "$LAKE_BIN" ] || LAKE_BIN="$(dirname "$ELAN")/lake"
log "Lean：$("$LEAN_BIN" "+$TOOLCHAIN" --version | head -1)"

# ---------------------------------------------------------------------------
# 3. 自检：最小 Lean 文件 + #print axioms
# ---------------------------------------------------------------------------
if [ "$SKIP_SELFTEST" -eq 1 ]; then
  log "按 --skip-selftest 跳过自检"
else
  T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
  cat > "$T/SelfTest.lean" <<'EOF'
theorem jenny_selftest (n : Nat) : n + 0 = n := rfl
#print axioms jenny_selftest
EOF
  out="$(cd "$T" && "$LEAN_BIN" "+$TOOLCHAIN" SelfTest.lean 2>&1)" || { printf '%s\n' "$out" >&2; die "自检失败：最小 Lean 文件未通过编译"; }
  printf '%s' "$out" | grep -q "does not depend on any axioms" || { printf '%s\n' "$out" >&2; die "自检失败：#print axioms 输出不符合预期"; }
  log "自检通过：最小定理编译成功，#print axioms 正常"
fi

# ---------------------------------------------------------------------------
# 4. 可选：formal/ 全量构建 + 探针
# ---------------------------------------------------------------------------
if [ "$DO_BUILD" -eq 1 ]; then
  [ -f "$FORMAL_DIR/lakefile.toml" ] || die "--build 须在仓库内运行（找不到 $FORMAL_DIR/lakefile.toml）"
  log "formal/：lake build ……"
  build_out="$(cd "$FORMAL_DIR" && "$LAKE_BIN" build 2>&1)" || { printf '%s\n' "$build_out" | tail -30 >&2; die "lake build 失败"; }
  if printf '%s' "$build_out" | grep -q "warning:"; then
    printf '%s\n' "$build_out" | grep -n "warning:" | head -10 >&2; die "lake build 有 warning（X2 要求 0 warning）"
  fi
  printf '%s\n' "$build_out" | tail -1
  probe_out="$(cd "$FORMAL_DIR" && "$LAKE_BIN" exe jenny_proto 2>&1)" || { printf '%s\n' "$probe_out" | tail -20 >&2; die "jenny_proto 退出码非 0"; }
  printf '%s' "$probe_out" | grep -q "PROBES PASSED" || { printf '%s\n' "$probe_out" | tail -20 >&2; die "jenny_proto 输出不含 PROBES PASSED"; }
  log "formal/ 构建与探针通过：$(printf '%s\n' "$probe_out" | grep -m1 'PROBES PASSED' | sed 's/^ *//')"
fi

log "完成。新开终端生效，或执行：. \"$ELAN_HOME/env\""
