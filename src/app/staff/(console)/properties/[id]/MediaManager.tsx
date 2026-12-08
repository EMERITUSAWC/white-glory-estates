"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { btn, btnQuiet, field, label } from "@/components/ui";
import type { MediaItem } from "@/lib/media/service";
import { addVideoAction, coverAction, moveAction, removeMediaAction, updateMediaAction, uploadPhotoAction, type Result } from "./media-actions";

type Upload = { name: string; state: "waiting" | "uploading" | "done" | "error"; message?: string };

export function MediaManager({ propertyId, items, canManage }: { propertyId: string; items: MediaItem[]; canManage: boolean }) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [videoUrl, setVideoUrl] = useState("");
  const [videoCaption, setVideoCaption] = useState("");

  async function uploadAll(files: FileList | null) {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    setBusy(true);
    setNotice(null);
    setUploads(list.map((f) => ({ name: f.name, state: "waiting" })));
    // One at a time, so a phone on a slow connection is never sending more than one photo.
    for (let i = 0; i < list.length; i++) {
      setUploads((u) => u.map((x, k) => (k === i ? { ...x, state: "uploading" } : x)));
      const fd = new FormData();
      fd.set("file", list[i]);
      let r: Result;
      try {
        r = await uploadPhotoAction(propertyId, fd);
      } catch {
        r = { ok: false, error: "The upload was interrupted. Try that photo again." };
      }
      setUploads((u) => u.map((x, k) => (k === i ? { ...x, state: r.ok ? "done" : "error", message: r.error } : x)));
    }
    setBusy(false);
    if (fileInput.current) fileInput.current.value = "";
    router.refresh();
  }

  function run(fn: () => Promise<Result>, after?: () => void) {
    setNotice(null);
    startTransition(async () => {
      const r = await fn();
      if (!r.ok) setNotice(r.error ?? "That did not work.");
      else after?.();
      router.refresh();
    });
  }

  const photos = items.filter((i) => i.kind === "photo");
  const videos = items.filter((i) => i.kind === "video");

  return (
    <section className="rounded-lg border border-line bg-ivory p-5" aria-labelledby="media-h">
      <h2 id="media-h" className="text-2xl">Photos and video</h2>
      <p className="mt-1 text-sm text-charcoal-soft">
        {photos.length} {photos.length === 1 ? "photo" : "photos"}, {videos.length} {videos.length === 1 ? "video" : "videos"}. The cover photo is the first one people see.
      </p>

      {notice ? <p role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">{notice}</p> : null}

      {items.length === 0 ? <p className="mt-4 text-sm">No photos yet.{canManage ? " Add the first one below." : ""}</p> : null}

      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
        {items.map((m, idx) => (
          <li key={m.id} className="rounded-md border border-line bg-white p-3">
            {m.kind === "photo" && m.urls ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={m.urls.medium} alt={m.altText || "Property photo"} width={m.width ?? undefined} height={m.height ?? undefined} className="aspect-[3/2] w-full rounded object-cover" loading="lazy" />
            ) : (
              <div className="flex aspect-[3/2] w-full items-center justify-center rounded bg-forest-100 text-sm">
                <a href={m.video?.watchUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
                  {m.video?.provider === "vimeo" ? "Vimeo" : "YouTube"} video
                </a>
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              {m.isCover ? <span className="rounded bg-forest-800 px-2 py-0.5 text-xs text-ivory">Cover</span> : null}
              <span className="text-charcoal-soft">{m.caption || m.altText || (m.kind === "video" ? "Video" : "No description")}</span>
            </div>
            {canManage ? (
              <>
                <MediaText propertyId={propertyId} item={m} disabled={pending} onSave={(alt, cap) => run(() => updateMediaAction(propertyId, m.id, alt, cap))} />
                <div className="mt-3 flex flex-wrap gap-2">
                  {m.kind === "photo" && !m.isCover ? <button type="button" disabled={pending} className={btnQuiet} onClick={() => run(() => coverAction(propertyId, m.id))}>Make cover</button> : null}
                  <button type="button" disabled={pending || idx === 0} className={btnQuiet} onClick={() => run(() => moveAction(propertyId, m.id, "up"))} aria-label="Move earlier">Earlier</button>
                  <button type="button" disabled={pending || idx === items.length - 1} className={btnQuiet} onClick={() => run(() => moveAction(propertyId, m.id, "down"))} aria-label="Move later">Later</button>
                  <button
                    type="button"
                    disabled={pending}
                    className={btnQuiet}
                    onClick={() => {
                      if (window.confirm("Delete this from the property? This cannot be undone.")) run(() => removeMediaAction(propertyId, m.id));
                    }}
                  >
                    Delete
                  </button>
                </div>
              </>
            ) : null}
          </li>
        ))}
      </ul>

      {canManage ? (
        <div className="mt-6 space-y-6 border-t border-line pt-5">
          <div>
            <label htmlFor="photo-files" className={label}>Add photos</label>
            <input
              id="photo-files"
              ref={fileInput}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={(e) => uploadAll(e.target.files)}
              className={field}
            />
            <p className="mt-1 text-xs text-charcoal-soft">JPEG, PNG or WebP, up to 12 MB each, at least 600 by 400 pixels. Location details in the photo are removed.</p>
            {uploads.length ? (
              <ul className="mt-3 space-y-1 text-sm" aria-live="polite">
                {uploads.map((u, i) => (
                  <li key={i}>
                    {u.name}: {u.state === "waiting" ? "waiting" : u.state === "uploading" ? "uploading" : u.state === "done" ? "added" : <span className="text-red-800">{u.message}</span>}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => addVideoAction(propertyId, videoUrl, videoCaption), () => {
                setVideoUrl("");
                setVideoCaption("");
              });
            }}
            className="space-y-3"
          >
            <div>
              <label htmlFor="video-url" className={label}>Add a video link</label>
              <input id="video-url" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="Paste a YouTube or Vimeo link" inputMode="url" className={field} />
            </div>
            <div>
              <label htmlFor="video-caption" className={label}>Video description (optional)</label>
              <input id="video-caption" value={videoCaption} onChange={(e) => setVideoCaption(e.target.value)} maxLength={300} className={field} />
            </div>
            <button disabled={pending || !videoUrl.trim()} className={btn}>Add video</button>
          </form>
        </div>
      ) : null}
    </section>
  );
}

function MediaText({ item, disabled, onSave }: { propertyId: string; item: MediaItem; disabled: boolean; onSave: (alt: string, caption: string) => void }) {
  const [alt, setAlt] = useState(item.altText);
  const [caption, setCaption] = useState(item.caption);
  const changed = alt !== item.altText || caption !== item.caption;
  return (
    <div className="mt-3 space-y-2">
      {item.kind === "photo" ? (
        <div>
          <label className="block text-xs font-medium" htmlFor={`alt-${item.id}`}>Describe the photo (for people who cannot see it)</label>
          <input id={`alt-${item.id}`} value={alt} maxLength={200} onChange={(e) => setAlt(e.target.value)} className={field} />
        </div>
      ) : null}
      <div>
        <label className="block text-xs font-medium" htmlFor={`cap-${item.id}`}>Caption</label>
        <input id={`cap-${item.id}`} value={caption} maxLength={300} onChange={(e) => setCaption(e.target.value)} className={field} />
      </div>
      {changed ? <button type="button" disabled={disabled} className={btnQuiet} onClick={() => onSave(alt, caption)}>Save text</button> : null}
    </div>
  );
}
