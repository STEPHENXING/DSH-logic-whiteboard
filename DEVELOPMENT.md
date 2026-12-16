# 在 Windows 继续开发

解压后用编辑器打开 Source 文件夹。这里是独立 Git 仓库，默认分支为 main，保留合并历史和 codex/session-git 分支。没有配置远程。不要把 Source 复制到 DSH 的插件安装目录。

## 构建和测试

安装 Git for Windows 和 Node.js 22.13+，在源码根目录打开 PowerShell。构建插件和运行后端测试只需要 Node.js 和 Git。

```powershell
git status --short --branch
git log --oneline --graph --all
node build.cjs
node dev/test.cjs --core
```

要运行界面测试，首次使用时安装开发依赖和 Chromium。安装依赖需要联网，插件本身不依赖 Playwright。

```powershell
npm.cmd install --prefix dev --no-package-lock
node dev/node_modules/playwright/cli.js install chromium --only-shell
node dev/test.cjs
```

已有本地安装时，环境变量 BOARD_PLAYWRIGHT 可指定 playwright 包目录，BOARD_CHROMIUM 可指定浏览器可执行文件。默认套件使用临时目录和测试数据，不会调用真实模型。Git 测试在临时仓库中创建测试提交。测试失败时会返回非零退出码。

test-lineage.cjs 单独读取原开发机的 Codex 和 Antigravity 样本，在新电脑需先更换开头的会话 ID。它不计入默认套件。smoke 系列和带 --live 的测试可能创建真实会话、调用模型或产生费用，运行前请先阅读对应脚本。

## 改代码后重新打包

```powershell
node build.cjs
node dev/test.cjs
powershell.exe -NoProfile -File .\package.ps1
```

每一步成功后再继续。package.ps1 将纯安装 ZIP 和 SHA-256 文件写到源码的上一级目录，并在临时配置中验证安装与停用。相同版本再次打包会替换同名安装包。给其他人分发前请更新 package.json 的版本号，仅分享纯安装包可避免分发源码和 Git 作者信息。压缩包自带的安装文件对应交付版本，改完源码后请使用重新构建的包。

## 代码入口

| 内容 | 文件 |
| --- | --- |
| 面板加载和前端构建 | shell.js、build.cjs、board.html、style.css、notes.js（外框注释，回归用例 test-notes.cjs） |
| 画布、节点、详情和会话关系 | board.js、nodes.js、details.js、lineage.js |
| 收束、抽取和分支任务 | merge.js、jobs.js、shared.cjs、synthesis.mjs、bridge.mjs |
| 本机会话索引和存储 | host.mjs、worker.cjs、catalog.js、ag-native.cjs |
| Git 图、会话归因和跨仓库关联 | trace-ui.js、trace.css、trace.mjs、trace-db.cjs、record-git.mjs |
| 安装和白名单 | install.cjs、package.ps1 |

client.js 是生成文件。修改前端源文件后运行构建，并将生成结果和源码一起保留。使用说明见 README.md。白板数据、会话记录、授权信息和原机器的 Git 关联数据库都不会随源码迁移。

### 前台会话登记
Hotkey.cs 在安装暂存目录编译。Windows 快捷键通过独立窗口消息循环持有，只读取目标应用前台文档的可访问性路由。hotkey.cjs 管理本地助手、Codex 短口令管道、版本锁与同步。placement.cjs 由宿主与面板共享。node test-hotkey.cjs 与 node test-register.cjs 覆盖离线链路。手工按键测试请在 DSH 完全退出后运行 node smoke-current.cjs，使用独立临时白板，按回车结束。测试过程不修改实际白板。运行时主目录的 quick-host.id 只用于定位同用户本机管道，勿随包分发。
