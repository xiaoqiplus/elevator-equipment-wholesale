import { prisma } from "@/lib/prisma";
import { checkAdminAuth } from "@/lib/admin-auth";
import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/products/bulk-descriptions —— 批量改产品描述（2026-11-28）
 *
 * 背景：产品标题英文化之后，仍有约 530 条 description 是瑞典语，需要批量译成英文。
 * 单条 PUT 会撞 Hostinger 限速，因此复用 bulk-rename 的模式：一次最多 250 条，
 * 只改 description 字段。
 *
 * 请求：{ "updates": [ { "sku": "KM964619G24", "description": "..." }, ... ] }
 * 响应：{ "ok": true, "updated": 250, "notFound": [] }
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

  const cleaned: { sku: string; description: string }[] = [];
  for (const u of updates) {
    if (!u || typeof u.sku !== "string" || typeof u.description !== "string") {
      return NextResponse.json({ error: "每条必须是 {sku:string, description:string}" }, { status: 400 });
    }
    const sku = u.sku.trim();
    const description = u.description.replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\s+/g, " ").trim();
    if (!sku || !description) {
      return NextResponse.json({ error: `sku/description 不能为空：${JSON.stringify(u).slice(0, 120)}` }, { status: 400 });
    }
    if (description.length > 1000) {
      return NextResponse.json({ error: `描述过长（>1000）：${sku}` }, { status: 400 });
    }
    cleaned.push({ sku, description });
  }

  let updated = 0;
  const notFound: string[] = [];
  for (const { sku, description } of cleaned) {
    const res = await prisma.product.updateMany({ where: { sku }, data: { description } });
    if (res.count > 0) updated += res.count;
    else notFound.push(sku);
  }

  return NextResponse.json({ ok: true, updated, notFound });
}
