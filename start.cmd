@echo off
setlocal EnableExtensions
chcp 65001 >nul 2>&1
cd /d "%~dp0"

set "PY_EXE="

rem 0. 优先使用发布包内置轻量 Python 便携环境（免安装、零杀软误报）
if exist "%~dp0runtime\python\python.exe" (
    call :probe_python "%~dp0runtime\python\python.exe"
)

rem 1. 其次使用项目内 .venv 虚拟环境
if not defined PY_EXE (
    if exist "%~dp0.venv\Scripts\python.exe" (
        call :probe_python "%~dp0.venv\Scripts\python.exe"
    )
)

rem 2. 其次尝试 Windows Python Launcher (py -3.11 / py -3)
if not defined PY_EXE (
    where py >nul 2>&1
    if not errorlevel 1 (
        for /f "usebackq delims=" %%I in (`py -3.11 -c "import sys; print(sys.executable)" 2^>nul`) do (
            if not defined PY_EXE call :probe_python "%%I"
        )
        if not defined PY_EXE (
            for /f "usebackq delims=" %%I in (`py -3 -c "import sys; print(sys.executable)" 2^>nul`) do (
                if not defined PY_EXE call :probe_python "%%I"
            )
        )
    )
)

rem 3. 最后尝试 PATH 中的 python
if not defined PY_EXE (
    for /f "usebackq delims=" %%I in (`python -c "import sys; print(sys.executable)" 2^>nul`) do (
        if not defined PY_EXE call :probe_python "%%I"
    )
)

if not defined PY_EXE (
    echo [错误] 未检测到可用的 Python 3.11 或更高版本。
    echo.
    echo 可选解决方案：
    echo   1. 安装 Python 3.11+（安装时勾选 "Add python.exe to PATH"）：https://www.python.org/downloads/
    echo   2. 在项目目录创建虚拟环境：py -3.11 -m venv .venv
    echo   3. 或直接使用内置轻量 Python 便携发布包（含 runtime\python\python.exe）
    echo.
    pause
    exit /b 1
)

rem 检查运行时最小依赖
"%PY_EXE%" -c "import requests, cryptography" >nul 2>&1
if errorlevel 1 (
    echo [提示] 检测到当前 Python 环境缺少运行时依赖（requests / cryptography）：
    echo        "%PY_EXE%"
    echo.
    if not exist "%~dp0requirements.txt" (
        echo [错误] 未找到 requirements.txt，请手动执行：
        echo        "%PY_EXE%" -m pip install "requests>=2.31.0" "cryptography>=41.0.0"
        pause
        exit /b 1
    )
    echo 手动安装命令：
    echo   "%PY_EXE%" -m pip install -r "%~dp0requirements.txt"
    echo.
    choice /C YN /M "是否立即自动安装上述运行时依赖"
    if errorlevel 2 (
        echo 已取消安装。完成依赖安装后重新运行 start.cmd 即可启动。
        pause
        exit /b 1
    )
    echo.
    echo 正在安装运行时依赖...
    "%PY_EXE%" -m pip install -r "%~dp0requirements.txt"
    if errorlevel 1 (
        echo.
        echo [错误] 依赖安装失败，请检查网络、代理设置或 pip 权限。
        pause
        exit /b 1
    )
    "%PY_EXE%" -c "import requests, cryptography" >nul 2>&1
    if errorlevel 1 (
        echo.
        echo [错误] 依赖安装完成但导入校验仍失败，请检查当前 Python 环境。
        pause
        exit /b 1
    )
    echo [完成] 运行时依赖安装成功。
    echo.
)

"%PY_EXE%" "%~dp0app.py" --port 0 %*
set "EXIT_CODE=%errorlevel%"
if not "%EXIT_CODE%"=="0" (
    echo.
    echo [提示] 程序异常退出（退出码 %EXIT_CODE%）。
    pause
)
exit /b %EXIT_CODE%

:probe_python
if "%~1"=="" exit /b 1
"%~1" -c "import sys; sys.exit(0 if sys.version_info >= (3, 11) else 1)" >nul 2>&1
if not errorlevel 1 set "PY_EXE=%~1"
exit /b 0
