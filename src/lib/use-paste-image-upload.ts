"use client";

import { useEffect, useRef } from "react";

/**
 * 管理后台「粘贴上传图片」通用 hook（2026-12-05）
 *
 * 背景：后台产品编辑 / 知识库封面 / 上传页原来只能点「上传」选文件；
 * 写文案时经常是截图或从网页复制的图片，希望能直接 Ctrl+V。
 *
 * 用法：
 *   usePasteImageUpload({
 *     sku: () => currentSku,                 // 可选：有 SKU 时图片存到 /uploads/<SKU>/N.jpg
 *     onUploaded: (url) => { ... },          // 每成功上传一张回调一次
 *     onBusyChange: setBusy,                 // 上传中状态（用于 UI 提示）
 *     onError: setError,                     // 失败提示
 *   });
 *
 * 行为：
 * - 监听整页 document 的 paste；只有剪贴板里确实有图片时才 preventDefault 并上传，
 *   纯文本粘贴（textarea 里输入内容）不受影响；
 * - 支持一次粘贴多张；去重（同一事件里 items 与 files 可能重复同一个文件）；
 * - 上传走现有的 /api/admin/upload（同源 cookie 鉴权、自动加水印）。
 */

export interface ClipboardItemLike {
  kind?: string;
  type?: string;
  getAsFile?: () => File | null;
}

export interface ClipboardDataLike {
  items?: ArrayLike<ClipboardItemLike> | null;
  files?: ArrayLike<File> | null;
}

/** 从 paste 事件的 clipboardData 中提取图片文件（纯函数，便于单测） */
export function extractClipboardImages(
  data: ClipboardDataLike | null | undefined
): File[] {
  if (!data) return [];
  const files: File[] = [];
  const seen = new Set<string>();
  const push = (file: File | null | undefined) => {
    if (!file) return;
    if (!file.type || !file.type.startsWith("image/")) return;
    const key = `${file.name}:${file.size}:${file.type}:${file.lastModified}`;
    if (seen.has(key)) return;
    seen.add(key);
    files.push(file);
  };

  const items = data.items ? Array.from(data.items) : [];
  for (const item of items) {
    if (!item) continue;
    if (item.kind !== "file") continue;
    if (!item.type || !item.type.startsWith("image/")) continue;
    try {
      push(item.getAsFile ? item.getAsFile() : null);
    } catch {
      /* 某些浏览器在非用户手势下 getAsFile 会抛错，忽略 */
    }
  }

  // 兼容不提供 items、只提供 files 的浏览器/旧版 Edge
  const fileList = data.files ? Array.from(data.files) : [];
  for (const f of fileList) push(f);

  return files;
}

export interface PasteUploadOptions {
  /** 目标 SKU：字符串或 getter；空值则上传到 /uploads/<timestamp>.jpg */
  sku?: string | (() => string | undefined | null);
  /** 每成功上传一张图片回调一次，参数为可直接使用的 URL（如 /uploads/XXX/1.jpg） */
  onUploaded: (url: string) => void;
  /** 上传开始/结束时回调，用于 UI 显示「正在上传粘贴的图片…」 */
  onBusyChange?: (busy: boolean) => void;
  /** 失败回调（网络错误 / 401 / 服务端 500 等） */
  onError?: (message: string) => void;
  /** 关闭监听（例如页面未登录时） */
  enabled?: boolean;
}

export function usePasteImageUpload(options: PasteUploadOptions): void {
  const busyRef = useRef(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const enabled = options.enabled !== false;

  useEffect(() => {
    if (!enabled) return;

    const handlePaste = async (event: ClipboardEvent) => {
      if (busyRef.current) return;
      const files = extractClipboardImages(
        event.clipboardData as unknown as ClipboardDataLike
      );
      if (files.length === 0) return;

      // 只有在确实要处理图片时才阻止默认行为：纯文本粘贴保持原样
      event.preventDefault();

      busyRef.current = true;
      const { sku, onUploaded, onBusyChange, onError } = optionsRef.current;
      onBusyChange?.(true);

      try {
        for (const file of files) {
          const formData = new FormData();
          formData.append("file", file);

          const skuValue =
            typeof sku === "function" ? sku() : sku;
          if (skuValue && String(skuValue).trim()) {
            formData.append("sku", String(skuValue).trim());
          }

          let res: Response;
          try {
            res = await fetch("/api/admin/upload", { method: "POST", body: formData });
          } catch (err) {
            onError?.(err instanceof Error ? err.message : "粘贴图片上传失败（网络错误）");
            continue;
          }

          if (!res.ok) {
            onError?.(
              res.status === 401
                ? "登录已过期，请重新登录后台后再粘贴上传"
                : `粘贴图片上传失败（HTTP ${res.status}）`
            );
            continue;
          }

          const data = await res.json().catch(() => null);
          if (data && typeof data.url === "string" && data.url) {
            onUploaded(data.url);
          } else {
            onError?.("上传成功但接口没有返回图片地址");
          }
        }
      } finally {
        busyRef.current = false;
        onBusyChange?.(false);
      }
    };

    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [enabled]);
}
