"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { getStorage } from "@/lib/storage";
import { addPhoto, addVideo, MediaError, moveMedia, removeMedia, setCover, updateMedia } from "@/lib/media/service";
import { DocumentError, removeDocument, uploadDocument } from "@/lib/documents/service";

export type Result = { ok: boolean; error?: string };

async function actor() {
  const userId = await currentUserId();
  if (!userId) redirect("/staff/login");
  return { userId };
}

function problem(e: unknown): Result {
  if (e instanceof PermissionDenied) return { ok: false, error: "Your role is not allowed to do that." };
  if (e instanceof MediaError || e instanceof DocumentError) return { ok: false, error: e.message };
  console.error(e);
  return { ok: false, error: "Something went wrong. Nothing was saved." };
}

const refresh = (propertyId: string) => revalidatePath(`/staff/properties/${propertyId}`);

async function fileFrom(f: FormData) {
  const file = f.get("file");
  if (!(file instanceof File) || file.size === 0) return null;
  return { name: file.name, body: Buffer.from(await file.arrayBuffer()) };
}

/** One photo per call. The page sends several photos one after another so each stays under the size limit. */
export async function uploadPhotoAction(propertyId: string, f: FormData): Promise<Result> {
  const me = await actor();
  try {
    const file = await fileFrom(f);
    if (!file) return { ok: false, error: "Choose a photo first." };
    await addPhoto(db, getStorage(), me, propertyId, { body: file.body });
    refresh(propertyId);
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

export async function addVideoAction(propertyId: string, url: string, caption: string): Promise<Result> {
  const me = await actor();
  try {
    await addVideo(db, me, propertyId, { url, caption });
    refresh(propertyId);
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

export async function updateMediaAction(propertyId: string, mediaId: string, altText: string, caption: string): Promise<Result> {
  const me = await actor();
  try {
    await updateMedia(db, me, mediaId, { altText, caption });
    refresh(propertyId);
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

export async function coverAction(propertyId: string, mediaId: string): Promise<Result> {
  const me = await actor();
  try {
    await setCover(db, me, mediaId);
    refresh(propertyId);
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

export async function moveAction(propertyId: string, mediaId: string, direction: "up" | "down"): Promise<Result> {
  const me = await actor();
  try {
    await moveMedia(db, me, mediaId, direction === "up" ? "up" : "down");
    refresh(propertyId);
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

export async function removeMediaAction(propertyId: string, mediaId: string): Promise<Result> {
  const me = await actor();
  try {
    await removeMedia(db, getStorage(), me, mediaId);
    refresh(propertyId);
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

export async function uploadDocumentAction(propertyId: string, f: FormData): Promise<Result> {
  const me = await actor();
  try {
    const file = await fileFrom(f);
    if (!file) return { ok: false, error: "Choose a file first." };
    await uploadDocument(db, getStorage(), me, propertyId, {
      docType: String(f.get("docType") ?? ""),
      originalName: file.name,
      body: file.body,
      note: String(f.get("note") ?? ""),
    });
    refresh(propertyId);
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}

export async function removeDocumentAction(propertyId: string, documentId: string, reason: string): Promise<Result> {
  const me = await actor();
  try {
    await removeDocument(db, me, documentId, reason);
    refresh(propertyId);
    return { ok: true };
  } catch (e) {
    return problem(e);
  }
}
