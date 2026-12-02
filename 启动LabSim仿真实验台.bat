@echo off
chcp 65001 >nul
title LabSim-Studio 物联网与计组虚拟仿真实验台
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js ^(https://nodejs.org/^) 后再双击运行。
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo [首次运行] 正在自动安装前端依赖，请稍候...
    call npm install
    if errorlevel 1 (
        echo [错误] 依赖安装失败，请检查网络后重试。
        pause
        exit /b 1
    )
)

echo.
echo ============================================================
echo   LabSim-Studio 物联网与计组虚拟仿真实验台 正在启动...
echo   - F-table 物联网实验台（3号识别箱 31 项实验 + 1/2号箱预留）
echo   - TEC-XP-II 计组 1:1 自由连线仿真实验台
echo   浏览器将自动打开：http://127.0.0.1:5173/
echo   使用完毕直接关闭本窗口即可停止服务。
echo ============================================================
echo.

call npm run dev -- --open
pause
