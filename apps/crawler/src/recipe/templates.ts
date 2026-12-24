/** 四个内置模板：只给结构，不含真实站点 */
export const RECIPE_TEMPLATES: Record<string, string> = {
  'generic-list': `# 普通列表页模板：page 分页 + css 取字段
id: template-generic-list
name: 普通列表页模板
match: "https://example.com/list/*"
engine: http
list:
  url: "https://example.com/list?page={page}"
  item: ".item"
  pagination: { type: "page", max: 20 }
fields:
  title: { from: "css", selector: ".title", type: "text" }
  year: { from: "css", selector: ".year", type: "number" }
normalize:
  target: "Movie"
  map: { title: "zhName", year: "releaseYear" }
rate: { concurrency: 2, delayMs: 800 }
`,
  'json-api': `# 公开 JSON API 模板：from: api + 路径映射
id: template-json-api
name: JSON API 模板
engine: http
list:
  url: "https://example.com/api/items?page={page}"
  item: "data.items"
  pagination: { type: "page", max: 10 }
fields:
  title: { from: "api", path: "name" }
  year: { from: "api", path: "year" }
normalize:
  target: "Movie"
rate: { concurrency: 2, delayMs: 800 }
`,
  'jsonld-page': `# 结构化详情页模板：列表 css + 字段 jsonld
id: template-jsonld-page
name: 结构化详情页模板
engine: http
list:
  url: "https://example.com/detail?page={page}"
  item: "article"
  pagination: { type: "page", max: 1 }
fields:
  title: { from: "css", selector: "h1" }
  year: { from: "jsonld", path: "datePublished" }
normalize:
  target: "TVSeries"
rate: { concurrency: 1, delayMs: 1000 }
`,
  'cursor-list': `# 游标列表模板：cursor 分页 + 终止条件
id: template-cursor-list
name: 游标列表模板
engine: http
list:
  url: "https://example.com/feed?cursor={cursor}"
  item: ".card"
  pagination: { type: "cursor", endSelector: ".no-more" }
fields:
  title: { from: "css", selector: ".card-title" }
normalize:
  target: "Movie"
rate: { concurrency: 2, delayMs: 600 }
`,
}

export const TEMPLATE_NAMES = Object.keys(RECIPE_TEMPLATES)
