# 白银之城 · 破幕卷宗

《白银之城》本机离线抽卡统计与档案工具，所有抽卡记录仅保存在本机。

> **参考与致谢**：本项目的主界面档案布局、视觉层次、概率分位模型与数据格式参考了 [silverpalace-archive](https://github.com/silverpalace-archive/silverpalace-archive.github.io)，零证书单域名 PAC 抓链与互导格式参考了 [silverpalace-toolkit](https://github.com/AixLnyt/silverpalace-toolkit)，特此致谢。

![白银之城 · 破幕卷宗界面预览](screenshots/preview.jpg)

## 快速开始

- **便携版**：解压后直接双击 `start.cmd`，程序会自动在浏览器中打开本地页面。
- **源码运行**（Windows + Python 3.11+）：安装 `requirements.txt` 后执行 `python app.py`（源码仓库不含预置游戏立绘、官方 UI 装饰素材与远端更新源，可在弹窗「图鉴更新 → 高级设置」中按需配置自定义更新源或导入离线包）。

## 主要功能

- **多视图档案与分享长图**：支持深色 / 浅色双主题，提供首屏五星图鉴与大立绘/动机正反面舞台、5 池破幕保底分析、剧目档期、全量明细检索与多模式高清长图导出（破幕海报 / 剧目档期 / 常规统计）。
- **出金记录**：头像数字为实际出金间隔，银星表示相邻五星属于同一轮 UP 保底。歪金不重置保底，UP 颜色和均值按整轮抽数计算；本轮已歪时，「距上金」只计最近一次出金后的抽数。
- **多种数据获取方式**：支持授权后一键读取本机游戏登录态同步全部 5 个卡池，也支持零证书 PAC 抓链或直接粘贴官方链接拉取。
- **多账号与本地备份**：支持管理多个区服与账号档案，同步、导入或删号前自动在 `data/backups/` 生成本地备份；兼容 JSON、toolkit v1.0/v1.1 与 CSV 互导。
- **按需图鉴更新**：版本更新出新角色或动机后，可在弹窗「图鉴更新」中手动在线更新或导入本地更新包。

### 分享长图预览（点击展开）

<details>
<summary><strong>破幕海报（总览 + 全池）</strong></summary>

<p align="center"><img src="screenshots/revelation.jpg" width="680" alt="破幕海报长图预览"></p>

</details>

<details>
<summary><strong>剧目档期（时间轴）</strong></summary>

<p align="center"><img src="screenshots/calendar.jpg" width="680" alt="剧目档期长图预览"></p>

</details>

<details>
<summary><strong>常规统计 · 卡片式（全池）</strong></summary>

<p align="center"><img src="screenshots/standard-card.jpg" width="680" alt="常规统计 · 卡片式长图预览"></p>

</details>

<details>
<summary><strong>常规统计 · 列表式（全池）</strong></summary>

<p align="center"><img src="screenshots/standard-list.jpg" width="680" alt="常规统计 · 列表式长图预览"></p>

</details>

<details>
<summary><strong>数据同步、导入导出与图鉴更新操作页（4 页签）</strong></summary>

<table>
  <tr>
    <th align="center" width="50%">本地 HeSDK 一键同步（含自动识别与目录选择）</th>
    <th align="center" width="50%">零证书单域名 PAC 抓链 / 粘贴链接</th>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><img src="screenshots/sync-hesdk.jpg" width="100%" alt="本地 HeSDK 同步界面预览"></td>
    <td align="center" valign="top" width="50%"><img src="screenshots/sync-pac.jpg" width="100%" alt="零证书 PAC 抓链界面预览"></td>
  </tr>
  <tr>
    <th align="center" width="50%">手动导入、自动备份与多格式导出</th>
    <th align="center" width="50%">在线图鉴热更新与离线更新包导入</th>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%"><img src="screenshots/sync-io.jpg" width="100%" alt="导入导出与自动备份界面预览"></td>
    <td align="center" valign="top" width="50%"><img src="screenshots/sync-update.jpg" width="100%" alt="图鉴更新界面预览"></td>
  </tr>
</table>

</details>

## 数据与隐私

- 仅在本机回环地址（`127.0.0.1`）运行，不向任何第三方上传抽卡记录。
- 登录凭证仅在用户主动授权同步时于本机内存中读取，不写入磁盘、数据库或备份文件。
- 所有本地数据保存在程序目录的 `data/` 下，删除程序文件夹即可完整卸载。

## 免责声明与版权说明

- **非官方工具**：本项目为个人/爱好者自用离线统计工具，与《白银之城》（*Silver Palace*）开发商及发行商（乐元素 / Elementa Games）无任何从属、授权或合作关系。
- **游戏素材与商标版权**：工具展示所涉及的角色立绘、动机原画、界面纹样、图标、名称及相关设定等全部知识产权均归原权利人所有，仅作个人记录展示用途，严禁用于任何商业行为或二次盈利分发；如权利人认为存在不当使用，联系后将第一时间移除对应内容。
- **接口与风险提示**：数据同步依赖游戏客户端本地缓存及官方未公开网页接口，官方更新、改版或调整策略均可能导致同步功能失效；本项目仅做只读查询、不修改游戏文件或内存，但请自行评估是否符合游戏服务条款并承担相应使用风险。
- **统计口径说明**：页面中的概率预估、手气评级与折算数值仅为基于公开规律与历史记录的参考模型，不代表官方实际概率公示或保底承诺。

## 开源协议

- 本项目**原创代码**采用 [GNU General Public License v3.0 (GPL-3.0)](LICENSE) 协议开源。
- **素材除外说明**：GPL-3.0 协议**仅适用于本项目原创源码**，不包含《白银之城》游戏名称、商标、角色立绘、动机原画、界面纹样、图标及游戏文本等任何第三方内容；上述资产版权均归原权利人所有，不在开源授权范围内。
