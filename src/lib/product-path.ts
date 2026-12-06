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
  let decoded = original;
  try {
    decoded = decodeURIComponent(original);
  } catch {
    decoded = original;
  }
  const trimmed = decoded.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/[\s/\\]+/g, "-");
  // 归一结果和原始值不同（编码过/含空格或斜杠）就返回候选，让调用方再查一次
  return normalized !== original ? normalized : null;
}

/**
 * 旧产品 URL 的路径归一（2026-12-06，middleware 用）
 *
 * Google/外链里仍留着历史编码形式：
 *   /products/QE-O-HAA180DA2%20     （尾随空格）
 *   /products/MP310SCE08%2F09       （编码斜杠）
 * Next 的路由在匹配前不会替我们把它们还原成单个动态段，结果直接 404。
 * 这里在 middleware 里先解码、把空格/斜杠统一成 `-`，再 308 到规范地址。
 *
 * 仅处理 /products/ 前缀且带 `%` 的路径；其它路径返回 null。
 */
export function normalizeLegacyProductPath(pathname: string): string | null {
  const prefix = "/products/";
  if (!pathname.startsWith(prefix)) return null;
  if (!pathname.includes("%")) return null;
  const rawTail = pathname.slice(prefix.length);
  if (!rawTail) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawTail);
  } catch {
    return null;
  }
  const normalized = decoded.trim().replace(/[\s/\\]+/g, "-");
  if (!normalized) return null;
  const nextPath = `${prefix}${normalized}`;
  return nextPath === pathname ? null : nextPath;
}
