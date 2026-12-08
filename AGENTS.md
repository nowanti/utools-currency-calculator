# 新汇率计算器

- 插件清单位于 `public/plugin.json`。汇率源与缓存位于 `src/providers.js` 和 `src/data.js`，币种搜索及换算逻辑位于 `src/model.js`。
- 以 Frankfurter 的 `/v2/currencies` 响应为完整目录。缺少报价的币种仍可搜索。交叉换算的两条报价必须同源且同日。
- 修改后运行 `npm test` 和 `npm run build`。安装与运行方式见 [README](README.md)。
- 涉及宿主 API 时，查阅 [uTools 8+ 官方文档](https://www.u-tools.cn/docs/) 和 [官方 AI 开发指引](https://www.u-tools.cn/docs/ai/plugin-dev-skill.html)。
