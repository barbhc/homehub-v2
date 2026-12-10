import { PlayIcon } from "lucide-react"
import type { GuideVideo } from "@/integrations/types"
import { lengthLabel } from "@/modules/guides"

/**
 * The maker's video, played inside Homehub. Until the person taps play this
 * is a slim bar and NOTHING loads from YouTube (no frame, no thumbnail); the
 * frame comes from youtube-nocookie.com, the one host the CSP allows for it.
 * `start` re-seeks by reloading the frame at that second.
 */
export function VideoBar({ video, start, playing, onPlay }: { video: GuideVideo; start: number; playing: boolean; onPlay: () => void }) {
  const meta = [video.channel, lengthLabel(video.length_seconds)].filter(Boolean).join(" · ")
  if (!playing) {
    return (
      <button type="button" onClick={onPlay} className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left" style={{ background: "var(--hh-hero-card)" }} data-testid="guide-video-play">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full" style={{ background: "var(--hh-teal-fill)" }}>
          <PlayIcon className="size-5 translate-x-0.5" style={{ color: "var(--hh-on-fill)" }} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[0.875rem] font-bold leading-snug" style={{ color: "var(--hh-on-fill)" }}>Watch: {video.title}</span>
          {meta && <span className="block text-[0.75rem]" style={{ color: "var(--hh-on-fill)" }}>{meta}</span>}
        </span>
      </button>
    )
  }
  return (
    <div className="aspect-video w-full overflow-hidden rounded-2xl" style={{ background: "var(--hh-hero)" }}>
      <iframe
        key={start}
        title={video.title || "The maker's video"}
        className="size-full"
        src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.youtube_id)}?start=${Math.floor(start)}&autoplay=1&playsinline=1&rel=0`}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  )
}
