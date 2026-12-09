# 新汇率计算器

在 uTools 中并排换算多种法币、加密资产和贵金属。在任意一行输入金额，该币种就成为基准，其他行同步更新。可按名称或代码添加币种，调整小数位、排序，并一键复制结果。

复制金额（例如 `276.43`）后唤起 uTools，选择「换算货币金额」，即可按当前基准币种换算。也可以直接输入 `100 USD CNY` 指定币种。

![深色模式下输入 20 美元，同时查看人民币、欧元、港币、日元和土耳其里拉的折算金额](marketplace/0.1.0/01-multi-currency.jpg)

<details>
<summary>展开查看切换基准币种、搜索币种和黄金换算的实机截图</summary>

**切换基准币种** · 在人民币一行输入 1000，其他币种的金额随即更新。

![人民币金额输入框显示 1000，人民币已成为基准币种](marketplace/0.1.0/02-edit-amount.jpg)

**搜索币种** · 输入「元」可以添加澳元、加元，也可以跳到表中的人民币一行。

![搜索框下方列出匹配的币种，并标明可添加或定位](marketplace/0.1.0/03-search-currencies.jpg)

**换算黄金与比特币** · 以黄金（XAU）为基准，同时查看比特币（BTC）和法币的折算金额，以及各行的报价日期。

![黄金、比特币及多种法币在同一张换算表中显示](marketplace/0.1.0/04-gold-and-bitcoin.jpg)

</details>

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
