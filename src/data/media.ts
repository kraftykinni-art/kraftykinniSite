// Photos and videos for the site (rope art and boho canvas).
//
// Single source for both the React pages and scripts/prerender.mjs. The data
// between the @prerender markers is a plain object literal (no TypeScript, no
// variables, no template strings) so the prerender script can read the same
// copy. To add a file: upload it to the CDN root first, then add an entry here.
//
// Videos are silent (audio removed) so no music licence is carried onto the
// website. Descriptions only state what is visible in the footage.

export interface MediaPhoto {
  id: string;
  src: string;
  alt: string;
  caption: string;
  width: number;
  height: number;
}

export interface MediaVideo {
  id: string;
  src: string;
  poster: string;
  width: number;
  height: number;
  durationSeconds: number;
  name: string;
  description: string;
  caption: string;
  uploadDate: string; // ISO 8601 — the date the video was first published on this site
}

export const siteMedia: { photos: MediaPhoto[]; videos: MediaVideo[] } = /* @prerender:start */ {
  photos: [
    {
      id: "rope-art-sun-face-on-easel",
      src: "https://cdn.kraftykinni.in/rope-art-sun-face-on-easel-kraftykinni.webp",
      alt: "Rope art wall hanging with a painted sun-and-moon face, displayed on a small wooden easel next to a green plant",
      caption: "A sun-and-moon face painted on coiled cotton rope",
      width: 675,
      height: 1200,
    },
    {
      id: "rope-art-blue-and-red-botanical-wall-hangings",
      src: "https://cdn.kraftykinni.in/rope-art-blue-and-red-botanical-wall-hangings-kraftykinni.webp",
      alt: "Two painted rope art wall hangings, one in blue and white with a leaf sprig and moon, the other in red and orange with a black flower, sun and leaf",
      caption: "Two rope art designs built from leaf, flower and sun motifs",
      width: 1200,
      height: 675,
    },
    {
      id: "rope-art-finished-pieces-on-table",
      src: "https://cdn.kraftykinni.in/rope-art-finished-pieces-on-table-kraftykinni.webp",
      alt: "A table of finished painted rope art wall hangings in different colours and patterns, with paints and brushes beside them",
      caption: "Finished rope art pieces laid out together, each painted differently",
      width: 1200,
      height: 675,
    },
    {
      id: "rope-art-group-holding-finished-pieces",
      src: "https://cdn.kraftykinni.in/rope-art-group-holding-finished-pieces-kraftykinni.webp",
      alt: "A group of people in an office holding up painted rope art pieces, with a table of paints and materials in front of them",
      caption: "A group holding up painted rope art pieces",
      width: 1100,
      height: 618,
    },
    {
      id: "rope-art-orange-flower-piece",
      src: "https://cdn.kraftykinni.in/rope-art-orange-flower-piece-kraftykinni.webp",
      alt: "A woman in an office holding up a round rope art piece painted with an orange and pink flower on a teal border",
      caption: "An orange and pink flower on a teal border",
      width: 618,
      height: 1100,
    },
    {
      id: "rope-art-pink-sky-piece",
      src: "https://cdn.kraftykinni.in/rope-art-pink-sky-piece-kraftykinni.webp",
      alt: "A woman holding up a round rope art piece painted with a pink and purple sky and dark teal trees, with painting supplies on a table behind her",
      caption: "A pink and purple sky over dark teal trees",
      width: 618,
      height: 1100,
    },
    {
      id: "rope-art-monstera-leaf-piece",
      src: "https://cdn.kraftykinni.in/rope-art-monstera-leaf-piece-kraftykinni.webp",
      alt: "A man holding up a small round rope art piece painted with a teal monstera leaf on a white background",
      caption: "A teal monstera leaf on white rope",
      width: 618,
      height: 1100,
    },
    {
      id: "rope-art-teal-arch-piece",
      src: "https://cdn.kraftykinni.in/rope-art-teal-arch-piece-kraftykinni.webp",
      alt: "A woman holding up a small round rope art piece painted with a teal arch, a sun and a black leaf sprig",
      caption: "A teal arch, a sun and a leaf sprig on a small round piece",
      width: 825,
      height: 1100,
    },
    {
      id: "rope-art-party-group-with-finished-pieces",
      src: "https://cdn.kraftykinni.in/rope-art-party-group-with-finished-pieces-kraftykinni.webp",
      alt: "A group of guests at a private party in Noida holding up their painted rope art pieces",
      caption: "A private party group with their painted rope art pieces",
      width: 663,
      height: 1100,
    },
    {
      id: "boho-canvas-on-easel",
      src: "https://cdn.kraftykinni.in/boho-canvas-on-easel-kraftykinni.webp",
      alt: "A boho-style abstract painting on canvas with black-outlined leaves and flowers, an orange circle and teal, pink and green colour blocks, displayed on a small wooden easel",
      caption: "A boho canvas painting with outlined leaves and bold colour blocks",
      width: 1000,
      height: 1000,
    },
    {
      id: "boho-canvas-nine-tile-grid",
      src: "https://cdn.kraftykinni.in/boho-canvas-nine-tile-grid-kraftykinni.webp",
      alt: "Nine small boho-style canvas paintings in a three by three grid, each with a black leaf sprig, sun, arch or dot pattern in warm and cool colour blocks",
      caption: "Nine boho canvas designs side by side",
      width: 1200,
      height: 1097,
    },
  ],
  videos: [
    {
      id: "jaquar-live-station",
      src: "https://cdn.kraftykinni.in/jaquar-live-block-printing-kraftykinni.mp4",
      poster: "https://cdn.kraftykinni.in/jaquar-live-block-printing-kraftykinni-poster.webp",
      width: 478,
      height: 850,
      durationSeconds: 23,
      name: "Live block printing station at Jaquar Group's event",
      description: "Guests block printing at the Kraftykinni live station during Jaquar Group's Canvas: India Reimagined event.",
      caption: "Inside the live block printing station",
      uploadDate: "2026-12-13",
    },
    {
      id: "rope-art-sun-face-wall-hanging",
      src: "https://cdn.kraftykinni.in/rope-art-sun-face-wall-hanging-process-kraftykinni.mp4",
      poster: "https://cdn.kraftykinni.in/rope-art-sun-face-wall-hanging-poster-kraftykinni.webp",
      width: 478,
      height: 850,
      durationSeconds: 20,
      name: "Rope art sun-and-moon face wall hanging, step by step",
      description: "A silent time-lapse of a rope art wall hanging. Cotton rope is glued onto a round board in a coil, a sun-and-moon face is outlined and painted in orange, red, yellow and blue, and the finished piece is shown on a small wooden easel.",
      caption: "From bare board to painted sun-and-moon face (silent video, 20 seconds)",
      uploadDate: "2026-12-10T00:00:00+05:30",
    },
    {
      id: "rope-art-rainbow-arch-panels",
      src: "https://cdn.kraftykinni.in/rope-art-rainbow-arch-panels-process-kraftykinni.mp4",
      poster: "https://cdn.kraftykinni.in/rope-art-rainbow-arch-panels-poster-kraftykinni.webp",
      width: 478,
      height: 850,
      durationSeconds: 21,
      name: "Rope art rainbow arch panels, step by step",
      description: "A silent time-lapse of rope art made on rectangular boards. Cotton rope is glued down into arch shapes and spirals, painted in blue, teal, white and brown, and the finished arch panels are shown together.",
      caption: "Rainbow arches painted on coiled rope (silent video, 21 seconds)",
      uploadDate: "2026-12-10T00:00:00+05:30",
    },
    {
      id: "rope-art-leaf-and-sunrise-wall-hangings",
      src: "https://cdn.kraftykinni.in/rope-art-leaf-and-sunrise-wall-hangings-process-kraftykinni.mp4",
      poster: "https://cdn.kraftykinni.in/rope-art-leaf-and-sunrise-wall-hangings-poster-kraftykinni.webp",
      width: 478,
      height: 850,
      durationSeconds: 21,
      name: "Rope art wall hangings with leaf and sunrise designs, step by step",
      description: "A silent time-lapse of round rope art wall hangings. Cotton rope is glued around round boards in coils, a stack of finished rope bases is shown, and painted pieces are revealed: a sunrise over hills with a leaf, a multicolour wave pattern and a green circle with a leafy sprig.",
      caption: "Coiling and painting round rope art pieces (silent video, 21 seconds)",
      uploadDate: "2026-12-10T00:00:00+05:30",
    },
    {
      id: "rope-art-toucan-and-leaf-wall-hangings",
      src: "https://cdn.kraftykinni.in/rope-art-toucan-and-leaf-wall-hangings-process-kraftykinni.mp4",
      poster: "https://cdn.kraftykinni.in/rope-art-toucan-and-leaf-wall-hangings-poster-kraftykinni.webp",
      width: 478,
      height: 850,
      durationSeconds: 32,
      name: "Rope art toucan and leaf wall hangings, step by step",
      description: "A silent time-lapse of rope art. Round boards of different sizes are prepared, cotton rope is coiled into a flat spiral, an orange piece is outlined with a marker, and finished pieces are shown: a toucan on a branch, a leaf on an orange background and multicolour wave patterns.",
      caption: "A toucan, a leaf and colour waves on coiled rope (silent video, 32 seconds)",
      uploadDate: "2026-12-10T00:00:00+05:30",
    },
  ],
} /* @prerender:end */;

export function mediaPhotos(ids: string[]): MediaPhoto[] {
  return ids.map((id) => {
    const item = siteMedia.photos.find((p) => p.id === id);
    if (!item) throw new Error(`media.ts: no photo with id "${id}"`);
    return item;
  });
}

export function mediaVideo(id: string): MediaVideo {
  const item = siteMedia.videos.find((v) => v.id === id);
  if (!item) throw new Error(`media.ts: no video with id "${id}"`);
  return item;
}

export function mediaVideos(ids: string[]): MediaVideo[] {
  return ids.map(mediaVideo);
}

/** ISO 8601 duration, e.g. 32 -> "PT32S", 95 -> "PT1M35S". */
export function isoDuration(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `PT${m ? `${m}M` : ''}${s || !m ? `${s}S` : ''}`;
}

/** Google VideoObject structured data for a video that is playable on the page. */
export function videoObjectSchema(video: MediaVideo, pageUrl: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: video.name,
    description: video.description,
    thumbnailUrl: [video.poster],
    uploadDate: video.uploadDate,
    duration: isoDuration(video.durationSeconds),
    contentUrl: video.src,
    width: video.width,
    height: video.height,
    publisher: {
      '@type': 'Organization',
      name: 'Kraftykinni',
      url: 'https://kraftykinni.in',
      logo: { '@type': 'ImageObject', url: 'https://cdn.kraftykinni.in/logo.jpeg' },
    },
    mainEntityOfPage: pageUrl,
  };
}
