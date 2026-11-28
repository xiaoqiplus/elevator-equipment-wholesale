import { prisma } from "@/lib/prisma";
import { checkAdminAuth } from "@/lib/admin-auth";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/products/bulk-rename —— 批量改产品标题（2026-11-28）
 *
 * 背景：产品库里有约 2000 条标题是瑞典语（从竞品站抓来），需要批量译成英文。
 * 单条 PUT 要 2000 次请求，在 Hostinger 共享主机上会撞限速、而且中途失败难续跑；
 * 这个接口一次最多接受 250 条 {sku, name}，只改 name 字段，便于分 8~9 批安全落地。
 *
 * 安全：与其它 /api/admin/* 一样走 checkAdminAuth()（HMAC cookie）；
 * 只允许改 name，不接受其它字段，避免被拿来改价格/图片/分类。
 *
 * 请求：{ "updates": [ { "sku": "KM964619G24", "name": "KONE Contactor Board ..." }, ... ] }
 * 响应：{ "ok": true, "updated": 250, "notFound": ["SKU1", ...] }
 */
const MAX_UPDATES_PER_CALL = 250;

export async function POST(req: NextRequest) {
  if (!checkAdminAuth(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let data: any;
  try {
    data = await req.json();
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 });
  }

  const updates = data?.updates;
  if (!Array.isArray(updates) || updates.length === 0) {
    return NextResponse.json({ error: "updates 必须是非空数组" }, { status: 400 });
  }
  if (updates.length > MAX_UPDATES_PER_CALL) {
    return NextResponse.json(
      { error: `单次最多 ${MAX_UPDATES_PER_CALL} 条，本次 ${updates.length} 条` },
      { status: 400 }
    );
  }

  // 先整体校验，任何一条不合法就整批拒绝（避免半批写入后不好核对）
  const cleaned: { sku: string; name: string }[] = [];
  for (const u of updates) {
    if (!u || typeof u.sku !== "string" || typeof u.name !== "string") {
      return NextResponse.json({ error: "每条必须是 {sku:string, name:string}" }, { status: 400 });
    }
    const sku = u.sku.trim();
    const name = u.name.replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " ").trim();
    if (!sku || !name) {
      return NextResponse.json({ error: `sku/name 不能为空：${JSON.stringify(u).slice(0, 120)}` }, { status: 400 });
    }
    if (name.length > 200) {
      return NextResponse.json({ error: `标题过长（>200）：${sku}` }, { status: 400 });
    }
    cleaned.push({ sku, name });
  }

  let updated = 0;
  const notFound: string[] = [];
  for (const { sku, name } of cleaned) {
    const res = await prisma.product.updateMany({ where: { sku }, data: { name } });
    if (res.count > 0) updated += res.count;
    else notFound.push(sku);
  }

  return NextResponse.json({ ok: true, updated, notFound });
}
