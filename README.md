# 新汇率计算器

在 uTools 中并排换算多种法币、加密资产和贵金属。在任意一行输入金额，该币种就成为基准，其他行同步更新。可按名称或代码添加币种，调整小数位、排序，并一键复制结果。

## 在 uTools 里试用

使用 Node.js 22.12 或更高版本，在仓库根目录运行以下命令。

```sh
npm ci
npm run build
```

1. 打开「uTools 开发者工具」，新建名为「新汇率计算器」的项目。
2. 选择本仓库构建出的 `dist/plugin.json`，点击「安装（开发模式）」和「打开」。
3. 之后在 uTools 输入「新汇率计算器」「汇率计算器」「汇率换算」「汇率」或 `hl` 即可唤起，也可以直接输入 `100 USD CNY`。[uTools 官方安装说明](https://www.u-tools.cn/docs/getting-started/create-plugin.html)

本地开发可用 `npm run dev` 在浏览器预览，`npm test` 运行测试。

## 汇率数据

币种列表动态读取 Frankfurter 的完整目录。插件直接从 Frankfurter 和欧洲央行获取参考报价，在本地用同一来源、同一日期的数据换算，界面显示实际报价日期。首次成功获取后，断网可继续使用缓存。汇率请求只获取报价和币种目录，不包含输入金额、搜索词或收藏列表。[Frankfurter 币种目录](https://api.frankfurter.dev/v2/currencies) · [ECB 数据接口](https://data.ecb.europa.eu/help/api/overview)

国旗和代币图标随插件打包，可离线显示。[第三方图标来源与许可](public/licenses/currency-icons.txt)
