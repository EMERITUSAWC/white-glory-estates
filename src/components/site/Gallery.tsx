"use client";
import { useState } from "react";

export type GalleryPhoto = { id: string; thumb: string; medium: string; large: string; width: number | null; height: number | null; alt: string };
export type GalleryVideo = { id: string; provider: string; watchUrl: string; embedUrl: string; caption: string };

export function Gallery({ title, photos, videos, closed }: { title: string; photos: GalleryPhoto[]; videos: GalleryVideo[]; closed: boolean }) {
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState<string | null>(null);
  const cur = photos[i];
  const go = (d: number) => setI((n) => (n + d + photos.length) % photos.length);
  return (
    <div>
      {cur ? (
        <div
          className="relative overflow-hidden rounded-lg bg-forest-950"
          role="group"
          aria-roledescription="carousel"
          aria-label={`Photos of ${title}`}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") go(-1);
            if (e.key === "ArrowRight") go(1);
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={cur.id}
            src={cur.large}
            srcSet={`${cur.medium} 960w, ${cur.large} 1920w`}
            sizes="(min-width: 1024px) 760px, 100vw"
            alt={cur.alt || `${title}, photo ${i + 1} of ${photos.length}`}
            width={cur.width ?? undefined}
            height={cur.height ?? undefined}
            fetchPriority={i === 0 ? "high" : undefined}
            className={`mx-auto max-h-[70vh] w-full object-contain ${closed ? "grayscale-[25%]" : ""}`}
          />
          {photos.length > 1 && (
            <>
              <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-ivory/90 px-4 py-3 text-lg text-forest-900 hover:bg-ivory">‹</button>
              <button type="button" onClick={() => go(1)} aria-label="Next photo" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-ivory/90 px-4 py-3 text-lg text-forest-900 hover:bg-ivory">›</button>
              <p className="absolute bottom-3 right-3 rounded bg-forest-950/80 px-2.5 py-1 text-xs text-ivory" aria-live="polite">{i + 1} of {photos.length}</p>
            </>
          )}
        </div>
      ) : (
        <div className="flex aspect-[16/9] items-center justify-center rounded-lg bg-forest-100 text-charcoal-soft">Photos coming soon</div>
      )}
      {photos.length > 1 && (
        <ul className="mt-3 flex gap-2 overflow-x-auto pb-2" aria-label="Choose a photo">
          {photos.map((p, n) => (
            <li key={p.id} className="shrink-0">
              <button type="button" onClick={() => setI(n)} aria-label={`Show photo ${n + 1}`} aria-current={n === i ? "true" : undefined} className={`block overflow-hidden rounded-md border-2 ${n === i ? "border-gold" : "border-transparent opacity-80 hover:opacity-100"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.thumb} alt="" width={96} height={72} loading="lazy" className="h-[72px] w-24 object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {videos.length > 0 && (
        <div className="mt-6 space-y-4">
          <h2 className="text-2xl text-forest-800">Video</h2>
          {videos.map((v) => (
            <figure key={v.id}>
              {playing === v.id ? (
                <iframe
                  src={`${v.embedUrl}${v.embedUrl.includes("?") ? "&" : "?"}autoplay=1`}
                  title={v.caption || `Video of ${title}`}
                  allow="autoplay; fullscreen; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="aspect-video w-full rounded-lg border-0"
                />
              ) : (
                <button type="button" onClick={() => setPlaying(v.id)} className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-lg bg-forest-900 text-ivory hover:bg-forest-800">
                  <span className="text-xl font-medium">Play video</span>
                  <span className="max-w-md px-4 text-center text-xs text-ivory/70">This loads the video from {v.provider === "vimeo" ? "Vimeo" : "YouTube"}, which may set its own cookies.</span>
                </button>
              )}
              {v.caption && <figcaption className="mt-2 text-sm text-charcoal-soft">{v.caption}</figcaption>}
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
