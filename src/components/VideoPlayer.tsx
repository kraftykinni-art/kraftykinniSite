import type { MediaVideo } from '../data/media';

interface VideoPlayerProps {
  video: MediaVideo;
  /** Tailwind max-width class for the player. Videos are vertical (9:16). */
  maxWidthClass?: string;
}

/**
 * Self-hosted silent video. Nothing is downloaded until the visitor presses
 * play (preload="none"); the poster image is shown meanwhile. No autoplay.
 * The video file must be served from cdn.kraftykinni.in, which the
 * Content-Security-Policy allows through media-src.
 */
export default function VideoPlayer({ video, maxWidthClass = 'max-w-[300px]' }: VideoPlayerProps) {
  return (
    <figure className={`w-full ${maxWidthClass} my-6`}>
      <video
        controls
        playsInline
        preload="none"
        poster={video.poster}
        width={video.width}
        height={video.height}
        aria-label={video.name}
        className="w-full h-auto rounded-2xl bg-brand-offwhite shadow-md"
        style={{ aspectRatio: `${video.width} / ${video.height}` }}
      >
        <source src={video.src} type="video/mp4" />
        {video.description}
      </video>
      <figcaption className="mt-3 text-sm text-brand-charcoal/70 italic text-center">{video.caption}</figcaption>
    </figure>
  );
}
