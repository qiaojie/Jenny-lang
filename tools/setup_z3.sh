#!/usr/bin/env bash
# ============================================================================
# setup_z3.sh —— 安装 Jenny 形式化验证通道（jenny verify）所需的 Z3 求解器
#
# 设计依据：docs/design/tools/formal_verifier_mvp_design.md §5.3（Z3 探测顺序与
#           最低版本要求 >= 4.12.0；FVM-2 起实施与独立验收环境须预装）
#
# 做的事（可重复执行，已装的部分自动跳过）：
#   1. 平台与依赖检查：识别 Linux(x86_64/aarch64) / macOS(x86_64/arm64)，
#      Linux 额外校验本机 glibc 版本是否满足官方预编译包要求。
#   2. 下载并校验：从 GitHub Z3Prover/z3 Release 下载对应 zip，按内置表校验 sha256，
#      解压到 <prefix>/<包名>（保留整个目录以确保动态库完整），并把 z3 软链到 <bin-dir>/z3。
#   3. 环境变量（非 --system 模式）：写 ~/.config/jenny/z3_env.sh（导出 JENNY_SMT_BIN 并
#      将 <bin-dir> 前置加入 PATH），并在 ~/.profile 与 ~/.bashrc 末尾各加一行 source（幂等）。
#   4. 自检：校验 z3 --version >= 4.12.0，并用 z3 -in -smt2 跑最小增量栈（push/pop +
#      random-seed/timeout/rlimit），要求 ① 矛盾目标返 unsat，② 可满足目标返 sat 且带模型。
#
# 用法：
#   bash tools/setup_z3.sh [选项]
#     --version <ver>      Z3 版本（默认 5.4.1，满足 >= 4.12.0 且兼容 Ubuntu 24.04 glibc 2.39）
#     --prefix <dir>       安装目录（默认 ~/.local/share/z3）
#     --bin-dir <dir>      可执行软链目录（默认 ~/.local/bin）
#     --system             系统级安装（等价于 --prefix /opt/z3 --bin-dir /usr/local/bin --no-profile，
#                          需 root 或免密 sudo；编排器隔离工作区与所有子进程均可直接命中）
#     --repo-cache         额外软链到 <repo>/.jenny-cache/tools/z3（不入库）
#     --asset <filename>   自定义版本或平台时指定 Release 资产文件名（如 z3-5.4.1-x64-glibc-2.39.zip）
#     --sha256 <hex>       自定义版本/资产时提供 zip 的 sha256（不在内置表里的组合必须提供）
#     --force              忽略已有安装，强制重新下载安装
#     --no-profile         不改 ~/.profile / ~/.bashrc（仍写 ~/.config/jenny/z3_env.sh）
#     --skip-selftest      跳过自检
#     -h, --help           显示帮助
#
# 依赖：bash、curl、sha256sum（或 shasum）、unzip（或 python3）。二进制装在仓库外，不入库。
# ============================================================================
set -euo pipefail

VERSION="5.4.1"
PREFIX="${HOME}/.local/share/z3"
BIN_DIR="${HOME}/.local/bin"
SYSTEM_INSTALL=0
REPO_CACHE=0
CUSTOM_ASSET=""
CUSTOM_SHA=""
FORCE=0
NO_PROFILE=0
SKIP_SELFTEST=0

MIN_MAJOR=4
MIN_MINOR=12

# 已核对的官方 Release zip sha256（2026-12-13 从 GitHub Z3Prover/z3 Release API 资产 digest 核对）
known_sha() {  # $1 = 版本（不含 z3-），$2 = 资产文件名
  case "$1/$2" in
    5.4.1/z3-5.4.1-x64-glibc-2.39.zip)   echo "b548bac48ef2452b4e09ea2945cf4b011d5f43fcf39e4799df268ee7e0769d85" ;;
    5.4.1/z3-5.4.1-arm64-glibc-2.38.zip) echo "9e8f781f15a423ede5bd491b665966dbb607d9f9c4f9f9b502116f271d1b050f" ;;
    5.4.1/z3-5.4.1-x64-osx-13.3.zip)     echo "79e93b0564b82bf2c1b355df130bab543b1ff88d597c985632770fea05f1b249" ;;
    5.4.1/z3-5.4.1-arm64-osx-13.3.zip)   echo "a4a878121e81dfc297d027dd0b51dc4f08feb4296d6ecace42bfbc87a29d6d58" ;;
    *) echo "" ;;
  esac
}

log()  { printf '[setup_z3] %s\n' "$*"; }
warn() { printf '[setup_z3] 警告：%s\n' "$*" >&2; }
die()  { printf '[setup_z3] 失败：%s\n' "$*" >&2; exit 1; }
need_arg() { [ $# -ge 2 ] && [ -n "$2" ] || die "$1 需要参数"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --version) need_arg "$@"; VERSION="${2#z3-}"; shift 2 ;;
    --prefix) need_arg "$@"; PREFIX="$2"; shift 2 ;;
    --bin-dir) need_arg "$@"; BIN_DIR="$2"; shift 2 ;;
    --system)
      SYSTEM_INSTALL=1
      PREFIX="/opt/z3"
      BIN_DIR="/usr/local/bin"
      NO_PROFILE=1
      shift
      ;;
    --repo-cache) REPO_CACHE=1; shift ;;
    --asset) need_arg "$@"; CUSTOM_ASSET="$2"; shift 2 ;;
    --sha256) need_arg "$@"; CUSTOM_SHA="$2"; shift 2 ;;
    --force) FORCE=1; shift ;;
    --no-profile) NO_PROFILE=1; shift ;;
    --skip-selftest) SKIP_SELFTEST=1; shift ;;
    -h|--help) sed -n '2,34p' "$0"; exit 0 ;;
    *) die "未知参数：$1（--help 查看用法）" ;;
  esac
done

command -v curl >/dev/null || die "缺少 curl"
if command -v sha256sum >/dev/null; then
  SHA_CMD="sha256sum"
elif command -v shasum >/dev/null; then
  SHA_CMD="shasum -a 256"
else
  die "缺少 sha256sum / shasum"
fi
sha_of() { $SHA_CMD "$1" | awk '{print $1}'; }

if command -v unzip >/dev/null; then
  UNZIP_MODE="unzip"
elif command -v python3 >/dev/null; then
  UNZIP_MODE="python3"
else
  die "缺少 unzip 或 python3（用于解压官方 zip 包）"
fi

OS="$(uname -s)"
ARCH="$(uname -m)"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# 判断写入目录是否需要提权
need_root_for_dir() {  # $1 = 目标路径
  local d="$1"
  while [ ! -e "$d" ] && [ "$d" != "/" ]; do
    d="$(dirname "$d")"
  done
  [ ! -w "$d" ]
}

as_maybe_root() {  # $1 = 目标目录，其余为命令
  local target="$1"; shift
  if [ "$(id -u)" -eq 0 ] || ! need_root_for_dir "$target"; then
    "$@"
  elif command -v sudo >/dev/null && sudo -n true 2>/dev/null; then
    sudo -n "$@"
  elif command -v sudo >/dev/null; then
    sudo "$@"
  else
    die "无写权限且不可用 sudo：$target（可去掉 --system 改用默认用户目录安装）"
  fi
}

# 解析版本号并判断是否 >= min_major.min_minor
ver_ge() {  # $1 = "X.Y(.Z)"  $2 = min_major  $3 = min_minor
  local maj min
  maj="$(printf '%s' "$1" | cut -d. -f1)"
  min="$(printf '%s' "$1" | cut -d. -f2)"
  [ -n "$maj" ] && [ -n "$min" ] || return 1
  case "$maj$min" in *[!0-9]*) return 1 ;; esac
  if [ "$maj" -gt "$2" ]; then return 0; fi
  if [ "$maj" -eq "$2" ] && [ "$min" -ge "$3" ]; then return 0; fi
  return 1
}

z3_version_of() {  # $1 = z3 可执行文件路径；成功输出 X.Y.Z
  local out
  out="$("$1" --version 2>&1 || true)"
  printf '%s\n' "$out" | sed -n 's/.*Z3 version \([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\).*/\1/p' | head -1
}

z3_ok() {  # $1 = z3 路径
  [ -n "$1" ] && [ -x "$1" ] || return 1
  local v; v="$(z3_version_of "$1")"
  [ -n "$v" ] && ver_ge "$v" "$MIN_MAJOR" "$MIN_MINOR"
}

# ---------------------------------------------------------------------------
# 1. 确定目标 Release 资产与 glibc 兼容性
# ---------------------------------------------------------------------------
ASSET="$CUSTOM_ASSET"
REQ_GLIBC=""
if [ -z "$ASSET" ]; then
  case "$OS/$ARCH" in
    Linux/x86_64|Linux/amd64)
      ASSET="z3-${VERSION}-x64-glibc-2.39.zip"
      REQ_GLIBC="2.39"
      ;;
    Linux/aarch64|Linux/arm64)
      ASSET="z3-${VERSION}-arm64-glibc-2.38.zip"
      REQ_GLIBC="2.38"
      ;;
    Darwin/x86_64)
      ASSET="z3-${VERSION}-x64-osx-13.3.zip"
      ;;
    Darwin/arm64|Darwin/aarch64)
      ASSET="z3-${VERSION}-arm64-osx-13.3.zip"
      ;;
    *)
      die "暂不支持自动选择平台 $OS/$ARCH（Windows 请从 GitHub Release 下载 z3-${VERSION}-x64-win.zip；其他平台请配合 --asset 与 --sha256 指定）"
      ;;
  esac
else
  REQ_GLIBC="$(printf '%s' "$ASSET" | sed -n 's/.*glibc-\([0-9][0-9]*\.[0-9][0-9]*\).*/\1/p')"
fi

PKG_DIR="${ASSET%.zip}"
TARGET_DIR="$PREFIX/$PKG_DIR"
TARGET_BIN="$TARGET_DIR/bin/z3"
LINK_BIN="$BIN_DIR/z3"

if [ "$OS" = "Linux" ] && [ -n "$REQ_GLIBC" ] && command -v ldd >/dev/null; then
  HOST_GLIBC="$(ldd --version 2>&1 | head -1 | sed -n 's/.* \([0-9][0-9]*\.[0-9][0-9]*\)$/\1/p')"
  if [ -n "$HOST_GLIBC" ]; then
    req_maj="${REQ_GLIBC%%.*}"; req_min="${REQ_GLIBC#*.}"
    if ! ver_ge "$HOST_GLIBC" "$req_maj" "$req_min"; then
      die "本机 glibc ($HOST_GLIBC) 低于目标包 $ASSET 要求 ($REQ_GLIBC)；请改用匹配的旧版 Z3 或通过 --asset/--sha256 指定兼容包"
    fi
  fi
fi

# ---------------------------------------------------------------------------
# 2. 下载、校验并安装 Z3
# ---------------------------------------------------------------------------
NEED_INSTALL=1
if [ "$FORCE" -eq 0 ] && z3_ok "$TARGET_BIN"; then
  log "已有 $TARGET_BIN（Z3 $(z3_version_of "$TARGET_BIN")），跳过下载（--force 可重装）"
  NEED_INSTALL=0
fi

TMP_DIR=""
cleanup() { [ -n "$TMP_DIR" ] && rm -rf "$TMP_DIR" || true; }
trap cleanup EXIT

if [ "$NEED_INSTALL" -eq 1 ]; then
  EXPECT_SHA="$CUSTOM_SHA"
  [ -n "$EXPECT_SHA" ] || EXPECT_SHA="$(known_sha "$VERSION" "$ASSET")"
  [ -n "$EXPECT_SHA" ] || die "组合 $VERSION / $ASSET 不在内置校验表里，请用 --sha256 提供期望值"

  TMP_DIR="$(mktemp -d)"
  ZIP_PATH="$TMP_DIR/$ASSET"
  URL="https://github.com/Z3Prover/z3/releases/download/z3-${VERSION}/${ASSET}"

  log "下载 $ASSET（来源：$URL）……"
  curl -fsSL --retry 3 -o "$ZIP_PATH" "$URL" || die "下载失败：$URL"

  GOT_SHA="$(sha_of "$ZIP_PATH")"
  [ "$GOT_SHA" = "$EXPECT_SHA" ] || die "$ASSET sha256 不符（期望 $EXPECT_SHA，实际 $GOT_SHA）"
  log "sha256 校验通过：$GOT_SHA"

  EXTRACT_ROOT="$TMP_DIR/extracted"
  mkdir -p "$EXTRACT_ROOT"
  if [ "$UNZIP_MODE" = "unzip" ]; then
    unzip -q -o "$ZIP_PATH" -d "$EXTRACT_ROOT"
  else
    python3 -m zipfile -e "$ZIP_PATH" "$EXTRACT_ROOT"
  fi

  # 定位解压后的顶层目录（兼容直接包含 bin/z3 或包一层 <PKG_DIR>/bin/z3）
  SRC_DIR=""
  if [ -f "$EXTRACT_ROOT/$PKG_DIR/bin/z3" ]; then
    SRC_DIR="$EXTRACT_ROOT/$PKG_DIR"
  elif [ -f "$EXTRACT_ROOT/bin/z3" ]; then
    SRC_DIR="$EXTRACT_ROOT"
  else
    found_z3="$(find "$EXTRACT_ROOT" -maxdepth 3 -type f -path '*/bin/z3' | head -1 || true)"
    [ -n "$found_z3" ] || die "解压后未找到 bin/z3"
    SRC_DIR="$(dirname "$(dirname "$found_z3")")"
  fi

  chmod +x "$SRC_DIR/bin/z3"
  find "$SRC_DIR/bin" -maxdepth 1 -type f \( -name '*.so*' -o -name '*.dylib' \) -exec chmod 755 {} + 2>/dev/null || true

  as_maybe_root "$PREFIX" mkdir -p "$PREFIX"
  as_maybe_root "$PREFIX" rm -rf "${TARGET_DIR}.new"
  as_maybe_root "$PREFIX" cp -a "$SRC_DIR" "${TARGET_DIR}.new"
  as_maybe_root "$PREFIX" rm -rf "$TARGET_DIR"
  as_maybe_root "$PREFIX" mv "${TARGET_DIR}.new" "$TARGET_DIR"
  log "已解压安装至 $TARGET_DIR"
fi

[ -x "$TARGET_BIN" ] || die "安装后找不到可执行文件：$TARGET_BIN"
as_maybe_root "$PREFIX" ln -sfn "$PKG_DIR" "$PREFIX/current"
as_maybe_root "$BIN_DIR" mkdir -p "$BIN_DIR"
as_maybe_root "$BIN_DIR" ln -sfn "$TARGET_BIN" "$LINK_BIN"
log "已创建软链：$LINK_BIN -> $TARGET_BIN"

if [ "$REPO_CACHE" -eq 1 ]; then
  CACHE_DIR="$REPO_ROOT/.jenny-cache/tools"
  mkdir -p "$CACHE_DIR"
  ln -sfn "$TARGET_BIN" "$CACHE_DIR/z3"
  log "已创建仓库缓存软链：$CACHE_DIR/z3 -> $TARGET_BIN"
fi

# ---------------------------------------------------------------------------
# 3. 环境变量（用户目录安装模式）
# ---------------------------------------------------------------------------
ENV_DIR="${HOME}/.config/jenny"
ENV_FILE="${ENV_DIR}/z3_env.sh"
if [ "$SYSTEM_INSTALL" -eq 0 ]; then
  mkdir -p "$ENV_DIR"
  {
    echo "# 由 tools/setup_z3.sh 生成（$(date +%F)）；Jenny 形式化验证通道 Z3 环境"
    echo "export JENNY_SMT_BIN=\"$LINK_BIN\""
    echo "case \":\$PATH:\" in *\":$BIN_DIR:\"*) ;; *) export PATH=\"$BIN_DIR:\$PATH\" ;; esac"
  } > "$ENV_FILE"
  log "已写 $ENV_FILE"
  if [ "$NO_PROFILE" -eq 0 ]; then
    MARK="# jenny-z3-env (tools/setup_z3.sh)"
    for rc in "$HOME/.profile" "$HOME/.bashrc"; do
      [ -f "$rc" ] || [ "$rc" = "$HOME/.profile" ] || continue
      if ! grep -qF "$MARK" "$rc" 2>/dev/null; then
        printf '\n%s\n[ -f "%s" ] && . "%s"\n' "$MARK" "$ENV_FILE" "$ENV_FILE" >> "$rc"
        log "已在 $rc 末尾加入 source 行"
      fi
    done
  fi
fi

# ---------------------------------------------------------------------------
# 4. 自检：版本 >= 4.12.0 + SMT-LIB2 增量栈（unsat 正例 + sat 反例带模型）
# ---------------------------------------------------------------------------
if [ "$SKIP_SELFTEST" -eq 1 ]; then
  log "按 --skip-selftest 跳过自检"
else
  Z3_VER_STR="$("$LINK_BIN" --version 2>&1 || true)"
  Z3_VER="$(z3_version_of "$LINK_BIN")"
  [ -n "$Z3_VER" ] || die "自检失败：无法从 \`$LINK_BIN --version\` 解析版本号（输出：$Z3_VER_STR）"
  ver_ge "$Z3_VER" "$MIN_MAJOR" "$MIN_MINOR" || die "自检失败：Z3 版本 $Z3_VER 低于最低要求 ${MIN_MAJOR}.${MIN_MINOR}.0"

  smt_out="$(
    "$LINK_BIN" -in -smt2 <<'EOF'
(set-logic ALL)
(set-option :random-seed 0)
(set-option :timeout 5000)
(set-option :rlimit 500000)
(declare-const x Int)
(push 1)
(assert (and (>= x 0) (< x 0)))
(check-sat)
(pop 1)
(push 1)
(assert (and (>= x 0) (not (< x 100))))
(check-sat)
(get-model)
(pop 1)
EOF
  )" || die "自检失败：执行 SMT-LIB2 增量栈探针返回非零退出码"

  first_line="$(printf '%s\n' "$smt_out" | sed -n '1p' | tr -d '\r')"
  second_line="$(printf '%s\n' "$smt_out" | sed -n '2p' | tr -d '\r')"
  if [ "$first_line" != "unsat" ] || [ "$second_line" != "sat" ] || ! printf '%s' "$smt_out" | grep -q "define-fun x"; then
    printf '%s\n' "$smt_out" >&2
    die "自检失败：期望先 unsat 后 sat 并输出 x 的反例模型，实际输出如上"
  fi
  log "自检通过：$Z3_VER_STR；增量栈 push/pop、rlimit、unsat/sat 与 get-model 均正常"
fi

# 检查当前 PATH 中是否有旧版 z3 遮蔽
PATH_Z3="$(command -v z3 2>/dev/null || true)"
if [ -n "$PATH_Z3" ] && [ "$PATH_Z3" != "$LINK_BIN" ] && ! z3_ok "$PATH_Z3"; then
  warn "当前 PATH 中的 $PATH_Z3 版本过旧（$(z3_version_of "$PATH_Z3")），请确保 $BIN_DIR 位于 PATH 靠前位置或使用 JENNY_SMT_BIN=$LINK_BIN"
fi

if [ "$SYSTEM_INSTALL" -eq 1 ]; then
  log "完成（系统级安装）：$LINK_BIN"
else
  log "完成。新开终端生效，或执行：. \"$ENV_FILE\""
  log "  JENNY_SMT_BIN=$LINK_BIN"
fi
