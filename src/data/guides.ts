// Digital guides sold through Gumroad. One entry per product.
//
// TO GO LIVE: create the product on Gumroad, copy its link
// (looks like https://yourname.gumroad.com/l/block-printing-at-home)
// and paste it into gumroadUrl below. While gumroadUrl is empty the
// page shows a disabled "Coming soon" button instead of a dead link.
//
// Image files live on the CDN under /guides/block-printing/ (see CDN_BASE).

export const CDN_BASE = 'https://cdn.kraftykinni.in/guides/block-printing';

export const BLOCK_PRINTING_GUIDE = {
  slug: 'block-printing-guide',
  title: 'Block Printing at Home',
  subtitle: 'Your first print, step by step',
  gumroadUrl: 'https://kraftykinni.gumroad.com/l/block-printing-at-home',
  price: '5.99', // number only, used in the Product schema
  currency: 'USD',
  priceLabel: '$5.99', // what visitors see on the button
  pages: 29,
  lessons: 7,
  projects: 2,
  images: {
    cover: `${CDN_BASE}/cover-page.webp`,
    og: `${CDN_BASE}/block-printing-guide-og.webp`,
    previews: [
      { src: `${CDN_BASE}/preview-what-you-need.webp`, alt: 'Guide page: Lesson 1, what you need' },
      { src: `${CDN_BASE}/preview-repeat-patterns.webp`, alt: 'Guide page: Lesson 5, repeat patterns' },
      { src: `${CDN_BASE}/preview-dry-set-wash.webp`, alt: 'Guide page: Lesson 7, dry, set and wash' },
      { src: `${CDN_BASE}/preview-make-your-own-stamp.webp`, alt: 'Guide page: make your own stamp' },
    ],
  },
} as const;

// ─── Boho Wall Art at Home (canvas + coiled rope) ───────────────────────────
// Image files live on the CDN under /guides/boho-wall-art/. Upload the six
// WebP files listed below before deploying, or the page will show no images.

export const BOHO_CDN_BASE = 'https://cdn.kraftykinni.in/guides/boho-wall-art';

export const BOHO_WALL_ART_GUIDE = {
  slug: 'boho-wall-art-guide',
  campaign: 'boho-wall-art-guide', // utm_campaign on Gumroad analytics
  title: 'Boho Wall Art at Home',
  subtitle: 'Paint on canvas and coiled rope',
  gumroadUrl: 'https://kraftykinni.gumroad.com/l/boho-wall-art-guide',
  price: '5.99', // number only, used in the Product schema
  currency: 'USD',
  priceLabel: '$5.99', // what visitors see on the button
  pages: 28,
  lessons: 7,
  projects: 2,
  images: {
    cover: `${BOHO_CDN_BASE}/cover-page.webp`, // 909 x 1286, guide cover
    og: `${BOHO_CDN_BASE}/boho-wall-art-guide-og.webp`, // 1200 x 630, social share
    previews: [
      { src: `${BOHO_CDN_BASE}/preview-materials.webp`, alt: 'Guide page: Lesson 1, materials and shopping list' },
      { src: `${BOHO_CDN_BASE}/preview-colour-palettes.webp`, alt: 'Guide page: Lesson 2, colour palettes' },
      { src: `${BOHO_CDN_BASE}/preview-canvas-project.webp`, alt: 'Guide page: project 1, abstract leaf canvas' },
      { src: `${BOHO_CDN_BASE}/preview-rope-project.webp`, alt: 'Guide page: project 2, painted rope wall hanging' },
    ],
  },
} as const;

export function isGuideLive(url: string): boolean {
  return url.startsWith('https://');
}

// Adds UTM tags so Gumroad analytics can show which button a visitor came from.
// The clean product URL (G.gumroadUrl) is still used in the Product schema.
// `campaign` defaults to the block printing guide so existing callers are unchanged.
export function guideBuyUrl(url: string, where: string, campaign = 'block-printing-guide'): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}utm_source=kraftykinni.in&utm_medium=website&utm_campaign=${encodeURIComponent(campaign)}&utm_content=${encodeURIComponent(where)}`;
}
