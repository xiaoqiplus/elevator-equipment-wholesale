/**
 * 产品规范路径的**唯一真源**（2026-11-18 抽出）
 *
 * 背景：SKU 是外部导入的，历史上出现过空格、斜杠等保留字符。
 * 列表页/详情页/搜索页原来都裸拼 `/products/${sku}`，于是页面上真的会出现
 *   href="/products/QE-K-KM611085H01 "   （尾随空格）
 *   href="/products/MP310SCE08/09"      （斜杠，变成两段路径）
 * 这类链接点进去 100% 404，Google 顺着它们抓一遍就记进「未找到（404）」。
 *
 * 所有对外输出产品 URL 的地方都必须走这个函数，禁止再裸拼。
 * 注意：encodeURIComponent('MP310SCE08/09') = 'MP310SCE08%2F09'，
 * 但实测 hcdn/Next 对 %2F 仍返回 404 —— 这种 SKU 必须去后台改名（空格/斜杠改 `-`），
 * 编码只是防御，不是根治。
 */
export function productPath(sku: string): string {
  return `/products/${encodeURIComponent(sku)}`;
}

/**
 * 旧 SKU 兼容归一（2026-12-06）
 *
 * 历史上有一批导入的 SKU 含空格/斜杠（如 `QE-O-HAA180DA2 `、`MP310SCE08/09`），
 * 这些 SKU 已在 2026-12-06 统一改成 `-` 连接的 URL 安全写法。旧 URL
 * （带 %20、带空格、带 /）仍可能被 Google/外链请求；详情页在 DB 查不到时，
 * 用这里归一后再查一次，命中就 308 到新的规范地址。
 *
 * 返回 null 表示「归一后和原值一样」，不需要再查。
 */
export function normalizeLegacySku(raw: string): string | null {
  const original = String(raw ?? "");
  const trimmed = original.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/[\s/\\]+/g, "-");
  // 只要归一结果和原始值不同（去尾随空格/斜杠/连续空格），就返回候选让调用方再查一次
  return normalized !== original ? normalized : null;
}
