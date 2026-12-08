"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { currentUserId } from "@/lib/auth/cookies";
import { PermissionDenied } from "@/lib/rbac/access";
import { ContentError, publishVersion, saveVersion, unpublishPage } from "@/lib/content/service";
import { CMS_PAGES, isPageSlug } from "@/lib/content/constants";

export type ContentState = { error?: string; ok?: string; values?: Record<string, string> } | undefined;

async function actor() {
  const userId = await currentUserId();
  if (!userId) redirect("/staff/login");
  return { userId };
}
const text = (f: FormData, k: string) => String(f.get(k) ?? "");
function fail(e: unknown, values?: Record<string, string>): ContentState {
  if (e instanceof PermissionDenied) return { error: "Your role is not allowed to do that.", values };
  if (e instanceof ContentError) return { error: e.message, values };
  console.error(e);
  return { error: "Something went wrong. Nothing was saved.", values };
}
function refresh(slug: string) {
  revalidatePath("/staff/content");
  revalidatePath(`/staff/content/${slug}`);
  if (isPageSlug(slug)) revalidatePath(CMS_PAGES[slug].path);
  revalidatePath("/", "layout");
  revalidatePath("/sitemap.xml");
}

export async function saveVersionAction(slug: string, _: ContentState, f: FormData): Promise<ContentState> {
  const values = { title: text(f, "title"), description: text(f, "description"), body: text(f, "body"), changeNote: text(f, "changeNote") };
  try {
    const v = await saveVersion(db, await actor(), slug, values);
    refresh(slug);
    return { ok: `Saved as version ${v.versionNo}. It is not live yet.`, values };
  } catch (e) {
    return fail(e, values);
  }
}

export async function publishAction(slug: string, versionNo: number, _: ContentState, f: FormData): Promise<ContentState> {
  try {
    await publishVersion(db, await actor(), slug, versionNo, text(f, "reviewedBy"));
  } catch (e) {
    return fail(e);
  }
  refresh(slug);
  redirect(`/staff/content/${slug}?notice=live&n=${versionNo}`);
}

export async function unpublishAction(slug: string, _: ContentState, __: FormData): Promise<ContentState> {
  try {
    await unpublishPage(db, await actor(), slug);
  } catch (e) {
    return fail(e);
  }
  refresh(slug);
  redirect(`/staff/content/${slug}?notice=down`);
}
