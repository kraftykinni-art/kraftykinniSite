/**
 * prerender.mjs  (v3 — cloaking fix + trailing-slash enforcement)
 *
 * Changes from v2:
 *  - REMOVED the hidden #crawler-content div (position:absolute; left:-9999px).
 *    That pattern is a cloaking risk — Google executes JS and sees both the hidden
 *    text AND the React-rendered content, which violates Google's cloaking policy.
 *  - Injects a semantic HTML shell into #root — visible to crawlers and replaced
 *    by React when JavaScript loads
 *  - Added a small inline <script> to each pre-rendered page that strips a trailing
 *    slash from the URL via history.replaceState (no reload). This prevents
 *    /page/ and /page being treated as separate URLs in GSC.
 *  - Updated corporate page title + description for better CTR
 *    ("corporate art workshop" was at position 2.42 with 0 clicks — title fix)
 *  - Regenerates public/sitemap.xml with a per-page lastmod (blog posts use updatedDate/publishDate).
 *
 * Run automatically via `npm run build` → postbuild hook.
 */

import fs   from 'fs';
import path from 'path';
import vm   from 'vm';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir   = path.resolve(__dirname, '..', 'dist');
const publicDir = path.resolve(__dirname, '..', 'public');
const template  = path.join(distDir, 'index.html');

if (!fs.existsSync(template)) {
  console.error('❌  dist/index.html not found — run `npm run build` first.');
  process.exit(1);
}

const baseHtml = fs.readFileSync(template, 'utf-8');

// Build date — used both as the sitemap lastmod AND as a genuine, auto-updating
// freshness signal ("Last updated") in every page's static HTML shell. Real
// because it reflects the actual last build/deploy date, not a hardcoded string.
const today = new Date().toISOString().slice(0, 10);

// ─── Site-wide navigation + footer links, injected into EVERY route's
// static shell. Without this, only the route's own bodyContent was visible
// to non-JS crawlers (AI bots included) — the real <Navbar>/<ContactFooter>
// React components never render under <noscript>, so pages had zero
// internal links, no ARIA landmarks, and no About/Contact/Privacy links
// detectable by static crawlers. This single block fixes all of that,
// site-wide, in one place. ──────────────────────────────────────────────────
const SITE_NAV_LINKS = `
    <nav aria-label="Site navigation">
      <a href="/">Home</a> ·
      <a href="/corporate-art-workshops">Corporate Workshops</a> ·
      <a href="/school-art-workshops">School Workshops</a> ·
      <a href="/private-art-workshops">Private Events</a> ·
      <a href="/workshops-in-delhi">Workshops in Delhi</a> ·
      <a href="/workshops-in-gurgaon">Workshops in Gurgaon</a> ·
      <a href="/workshops-in-noida">Workshops in Noida</a> ·
      <a href="/blog">Blog</a> ·
      <a href="/about">About</a>
    </nav>`;

function siteFooterLinks(lastMod) {
  return `
    <footer>
      <p><strong>Contact:</strong> <a href="mailto:kraftykinni@gmail.com">kraftykinni@gmail.com</a> | <a href="tel:+919599622210">+91 9599622210</a></p>
      <p><strong>Service area:</strong> Delhi, Gurgaon, Noida and online pan-India</p>
      <p><strong>Pricing:</strong> ₹600–₹800 per person, all materials included</p>
      <p>Led by Shramita Govil, a Fevicryl Certified Artist, with 50+ workshops and 1,500+ participants.</p>
      <p><strong>Workshops:</strong>
        <a href="/workshops/lippan-art">Lippan Art</a> ·
        <a href="/workshops/mandala-art">Mandala Art</a> ·
        <a href="/workshops/tie-and-dye">Tie &amp; Dye</a> ·
        <a href="/workshops/boho-canvas">Boho Canvas</a> ·
        <a href="/workshops/bottle-lamp-art">Bottle Lamp Art</a> ·
        <a href="/workshops/block-printing">Block Printing</a> ·
        <a href="/workshops/clay-art">Clay Art</a> ·
        <a href="/workshops/glass-painting">Glass Painting</a> ·
        <a href="/workshops/texture-art">Texture Art</a> ·
        <a href="/workshops/tote-bag-painting">Tote Bag Painting</a> ·
        <a href="/workshops/trinket-tray">Trinket Tray</a> ·
        <a href="/workshops/mdf-fridge-magnet">MDF Fridge Magnet</a> ·
        <a href="/workshops/canvas-pouch">Canvas Pouch</a> ·
        <a href="/workshops/wall-rope-art">Wall &amp; Rope Art</a>
      </p>
      <p>
        <a href="/block-printing-guide">Block Printing Guide (PDF)</a> ·
        <a href="/boho-wall-art-guide">Boho Wall Art Guide (PDF)</a> ·
        <a href="/about">About Kraftykinni</a> ·
        <a href="/#contact">Contact / Book a Workshop</a> ·
        <a href="/privacy-policy">Privacy Policy</a> ·
        <a href="/blog">Blog</a>
      </p>
      <p>Last updated: <time datetime="${lastMod}">${lastMod}</time></p>
    </footer>`;
}

// ─── Trailing-slash fix script (injected into every pre-rendered page) ────────
// Runs synchronously before React boots so the URL is clean before any
// analytics, history listeners or React Router reads window.location.
const SLASH_FIX_SCRIPT = `<script>(function(){var p=location.pathname;if(p.length>1&&p.slice(-1)==='/'){history.replaceState(null,null,p.slice(0,-1)+location.search+location.hash)}})()</script>`;

// Removes SSR-prerendered data-rh tags so React Helmet can add its own without
// creating duplicate title / description / canonical tags in the rendered DOM.
const DATA_RH_CLEANUP_SCRIPT = `<script>document.querySelectorAll('[data-rh]').forEach(function(e){e.remove()})</script>`;

// ─── Real workshop data, parsed from src/data/workshops.ts ────────────────────
// Several workshop pages' noscript bodyContent below predate the FAQ/benefits
// data that now lives in workshops.ts, so they were missing FAQ sections and
// heading depth entirely. Rather than hand-copy that content (and have it
// drift out of sync over time), we parse the real file directly — same
// technique used for the RSS feed further down — and use it to append a
// "Workshop Benefits" list + the real "Frequently Asked Questions" section
// to any page missing one. Nothing here is invented; every word already
// exists in workshops.ts as the single source of truth for this data.
function parseWorkshopsData() {
  const workshopsPath = path.resolve(__dirname, '..', 'src', 'data', 'workshops.ts');
  if (!fs.existsSync(workshopsPath)) return {};
  const src = fs.readFileSync(workshopsPath, 'utf-8');
  const chunks = src.split(/\n {4}id: '/).slice(1);

  const byId = {};
  for (const chunk of chunks) {
    const idMatch = chunk.match(/^([^']+)'/);
    if (!idMatch) continue;
    const id = idMatch[1];

    const titleMatch = chunk.match(/\n {4}title:\s*'([^']*)',/);
    const title = titleMatch ? titleMatch[1] : id;

    const benefitsMatch = chunk.match(/benefits:\s*\[([\s\S]*?)\n {4}\],/);
    const benefits = benefitsMatch
      ? [...benefitsMatch[1].matchAll(/(['"])([\s\S]*?)\1,/g)].map((m) => m[2])
      : [];

    const faqBlockMatch = chunk.match(/faq:\s*\[([\s\S]*?)\n {4}\],\n {2}\},/);
    const faq = [];
    if (faqBlockMatch) {
      const faqRe = /q:\s*(['"])([\s\S]*?)\1,\s*a:\s*(['"])([\s\S]*?)\3,/g;
      let m;
      while ((m = faqRe.exec(faqBlockMatch[1])) !== null) {
        faq.push({ q: m[2].replace(/\\'/g, "'"), a: m[4].replace(/\\'/g, "'") });
      }
    }
    const howToStepsMatch = chunk.match(/howToSteps:\s*\[([\s\S]*?)\n {4}\],/);
    const howToSteps = [];
    if (howToStepsMatch) {
      const stepRe = /name:\s*(['"])([\s\S]*?)\1,\s*text:\s*(['"])([\s\S]*?)\3,/g;
      let step;
      while ((step = stepRe.exec(howToStepsMatch[1])) !== null) {
        howToSteps.push({ name: step[2], text: step[4] });
      }
    }
    const categoryMatch = chunk.match(/\n {4}category:\s*'([^']*)',/);
    byId[id] = { title, category: categoryMatch ? categoryMatch[1] : '', benefits, faq, howToSteps };
  }
  return byId;
}

const WORKSHOPS_DATA = parseWorkshopsData();
// Single source for "N workshop activities" copy sitewide — keeps every
// hardcoded mention in sync with workshops.ts instead of drifting (as the
// old literal "13" did once Wall & Rope Art and later workshops were added).
const TOTAL_WORKSHOPS = Object.keys(WORKSHOPS_DATA).length;

// ─── Block 5: city landing copy + case studies ───────────────────────────────
// src/data/cityLanding.ts and src/data/caseStudies.ts are the single source for
// both the React pages and this plain-HTML copy. Each file keeps its data as a
// plain literal between `/* @prerender:start */` and `/* @prerender:end */`;
// we evaluate exactly that literal (no TypeScript inside it), so the two copies
// cannot drift apart.
function loadPrerenderLiteral(fileName) {
  const filePath = path.resolve(__dirname, '..', 'src', 'data', fileName);
  const src = fs.readFileSync(filePath, 'utf-8');
  const m = src.match(/\/\* @prerender:start \*\/([\s\S]*?)\/\* @prerender:end \*\//);
  if (!m) {
    console.error(`❌  ${fileName}: @prerender:start / @prerender:end markers not found.`);
    process.exit(1);
  }
  try {
    return vm.runInNewContext(`(${m[1]})`);
  } catch (err) {
    console.error(`❌  ${fileName}: the data between the @prerender markers must be a plain object/array literal (${err.message}).`);
    process.exit(1);
  }
}
const CITY_LANDING = loadPrerenderLiteral('cityLanding.ts');
const CASE_STUDIES = loadPrerenderLiteral('caseStudies.ts');

const escHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ─── Rope art photos and videos (src/data/media.ts) ──────────────────────────
// Same single-source pattern as the literals above. The React pages and this
// plain-HTML copy both read the same entries, so captions, alt text and the
// VideoObject structured data cannot drift apart.
const MEDIA = loadPrerenderLiteral('media.ts');
function mediaItem(kind, id) {
  const item = MEDIA[kind].find((x) => x.id === id);
  if (!item) {
    console.error(`❌  media.ts: no ${kind} entry with id "${id}".`);
    process.exit(1);
  }
  return item;
}
function isoDuration(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const sec = totalSeconds % 60;
  return `PT${m ? `${m}M` : ''}${sec || !m ? `${sec}S` : ''}`;
}
// Must match videoObjectSchema() in src/data/media.ts.
function videoSchemaFor(id, pageUrl) {
  const v = mediaItem('videos', id);
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: v.name,
    description: v.description,
    thumbnailUrl: [v.poster],
    uploadDate: v.uploadDate,
    duration: isoDuration(v.durationSeconds),
    contentUrl: v.src,
    width: v.width,
    height: v.height,
    publisher: {
      '@type': 'Organization',
      name: 'Kraftykinni',
      url: 'https://kraftykinni.in',
      logo: { '@type': 'ImageObject', url: 'https://cdn.kraftykinni.in/logo.jpeg' },
    },
    mainEntityOfPage: pageUrl,
  };
}
function videoHtml(id) {
  const v = mediaItem('videos', id);
  return `<figure><video controls playsinline preload="none" poster="${v.poster}" width="${v.width}" height="${v.height}"><source src="${v.src}" type="video/mp4">${escHtml(v.description)}</video><figcaption>${escHtml(v.caption)}</figcaption></figure>`;
}
function photoHtml(id) {
  const p = mediaItem('photos', id);
  return `<figure><img src="${p.src}" alt="${escHtml(p.alt)}" width="${p.width}" height="${p.height}" loading="lazy"><figcaption>${escHtml(p.caption)}</figcaption></figure>`;
}

// Audience sections (students, kids, adults, corporate) for one city route.
function cityAudiencesHtml(cityKey) {
  const c = CITY_LANDING[cityKey];
  if (!c) throw new Error(`cityLanding.ts has no entry for "${cityKey}"`);
  const blocks = c.audiences.map((a) =>
    `<h3>${escHtml(a.title)}</h3>` +
    `<p>${escHtml(a.body)}</p>` +
    `<ul><li><strong>Group size:</strong> ${escHtml(a.groupSize)}</li><li><strong>Price:</strong> ${escHtml(a.price)}</li></ul>` +
    (a.note ? `<p>${escHtml(a.note)}</p>` : '') +
    (a.link ? `<p><a href="${a.link.to}">${escHtml(a.link.label)}</a></p>` : '')
  ).join('');
  return `<h2>${escHtml(c.heading)}</h2><p>${escHtml(c.intro)}</p>${blocks}`;
}

// The two extra FAQs, placed inside each city route's existing FAQ section so
// parseFaqFromBody() adds them to the FAQPage schema too.
function cityFaqHtml(cityKey) {
  const c = CITY_LANDING[cityKey];
  if (!c) throw new Error(`cityLanding.ts has no entry for "${cityKey}"`);
  return c.faqs.map((f) => `<h3>${escHtml(f.q)}</h3><p>${escHtml(f.a)}</p>`).join('');
}

// Case-study cards for one audience ('corporate' | 'school').
function caseStudiesHtml(audience) {
  return CASE_STUDIES.filter((s) => s.audience === audience).map((s) =>
    `<h3>${escHtml(s.client)}: ${escHtml(s.activity)}</h3>` +
    `<p>${escHtml(s.summary)}</p>` +
    `<ul><li><strong>Group size:</strong> ${escHtml(s.groupSize)}</li><li><strong>Duration:</strong> ${escHtml(s.duration)}</li><li><strong>Venue:</strong> ${escHtml(s.venue)}</li></ul>` +
    `<p><a href="/blog/${s.postSlug}">Read the full case study</a></p>`
  ).join('');
}

// Returns a "Workshop Benefits" list + full "Frequently Asked Questions"
// section for a given workshop id, or '' if the id/data isn't found.
function workshopFaqHtml(id) {
  const data = WORKSHOPS_DATA[id];
  if (!data) return '';
  let html = '';
  if (data.benefits.length) {
    html += `<h2>Workshop Benefits</h2><ul>${data.benefits.map((b) => `<li>${b}</li>`).join('')}</ul>`;
  }
  if (data.faq.length) {
    html += '<h2>Frequently Asked Questions</h2>';
    html += data.faq.map((f) => `<h3>${f.q}</h3><p>${f.a}</p>`).join('');
  }
  return html;
}

// ─── Real blog post data, parsed from src/data/blogPosts.ts ───────────────────
// Same rationale as parseWorkshopsData() above — used to build the blog index
// page's link list below, and reused again by the RSS generator further down.
function parseBlogPosts() {
  const blogDataPath = path.resolve(__dirname, '..', 'src', 'data', 'blogPosts.ts');
  if (!fs.existsSync(blogDataPath)) return [];
  const blogSrc = fs.readFileSync(blogDataPath, 'utf-8');
  const chunks = blogSrc.split(/\n {4}slug: '/).slice(1);

  function grabField(chunk, field) {
    const re = new RegExp(`${field}:\\s*\\n?\\s*(['"])([\\s\\S]*?)\\1,`);
    const m = chunk.match(re);
    return m ? m[2] : null;
  }

  return chunks
    .map((chunk) => {
      const slugMatch = chunk.match(/^([^']+)'/);
      if (!slugMatch) return null;
      return {
        slug: slugMatch[1],
        title: grabField(chunk, 'title'),
        publishDate: grabField(chunk, 'publishDate'),
        updatedDate: grabField(chunk, 'updatedDate'),
        relatedWorkshop: grabField(chunk, 'relatedWorkshop'),
        excerpt: grabField(chunk, 'excerpt'),
        category: grabField(chunk, 'category'),
      };
    })
    .filter((p) => p && p.title && p.publishDate)
    .sort((a, b) => (a.publishDate < b.publishDate ? 1 : -1)); // newest first
}

const ALL_BLOG_POSTS = parseBlogPosts();
// Future-dated posts stay hidden until their publishDate arrives (same rule as
// the client in src/data/blogPosts.ts). They are dropped from routes, sitemap
// and RSS below. Rebuild on or after the publish date to release them.
const BLOG_POSTS = ALL_BLOG_POSTS.filter((p) => p.publishDate <= today);
const UNPUBLISHED_SLUGS = new Set(ALL_BLOG_POSTS.filter((p) => p.publishDate > today).map((p) => p.slug));
for (const study of CASE_STUDIES) {
  if (!ALL_BLOG_POSTS.some((p) => p.slug === study.postSlug)) {
    console.error(`❌  caseStudies.ts: "${study.id}" links to /blog/${study.postSlug}, which is not in blogPosts.ts.`);
    process.exit(1);
  }
  if (UNPUBLISHED_SLUGS.has(study.postSlug)) {
    console.error(`❌  caseStudies.ts: "${study.id}" links to /blog/${study.postSlug}, which is not published yet.`);
    process.exit(1);
  }
}
if (UNPUBLISHED_SLUGS.size) {
  console.log(`⏳  ${UNPUBLISHED_SLUGS.size} scheduled blog post(s) not yet published: ${[...UNPUBLISHED_SLUGS].join(', ')}\n`);
}

// ─── Per-page "last modified" dates ──────────────────────────────────────────
// Blog posts: updatedDate if set, otherwise publishDate (from blogPosts.ts).
// /blog index: the newest post date. Every other page: PAGE_LASTMOD below.
// When you materially edit a non-blog page, set its date here. Pages not
// listed use PAGE_LASTMOD_DEFAULT.
const PAGE_LASTMOD_DEFAULT = '2026-10-26';
const PAGE_LASTMOD = {
  '/corporate-art-workshops': '2026-12-13', // Jaquar case study linked
  '/workshops-in-gurgaon': '2026-12-13', // Jaquar case study linked
  '/workshops/block-printing': '2026-12-13', // Jaquar case study linked
  // '/about': '2026-10-26',
  '/workshops/wall-rope-art': '2026-12-13', // link to the boho wall art PDF guide added
  '/workshops/boho-canvas': '2026-12-13', // link to the boho wall art PDF guide added
  '/boho-wall-art-guide': '2026-12-13', // new PDF guide page
  '/corporate-art-workshops': '2026-12-11', // Noida rope art case study card added
};
function lastModFor(routePath) {
  const m = routePath.match(/^\/blog\/(.+)$/);
  if (m) {
    const post = BLOG_POSTS.find((x) => x.slug === m[1]);
    if (post) return post.updatedDate || post.publishDate;
  }
  if (routePath === '/blog' && BLOG_POSTS.length) {
    return BLOG_POSTS.map((x) => x.updatedDate || x.publishDate).sort().pop();
  }
  return PAGE_LASTMOD[routePath] || PAGE_LASTMOD_DEFAULT;
}

// Builds the full linked post list for the /blog index page's noscript
// content — real titles, excerpts, and links, sourced from BLOG_POSTS above.
function blogIndexListHtml() {
  if (!BLOG_POSTS.length) return '';
  return `<ol>${BLOG_POSTS.map(
    (p) => `<li><a href="/blog/${p.slug}">${p.title}</a> — ${p.excerpt || ''}</li>`
  ).join('')}</ol>`;
}

// ─── Route metadata + visible noscript body content ──────────────────────────

const allRoutes = [
  // ── Homepage ─────────────────────────────────────────────────────────────
  // Included so the pre-rendered dist/index.html gets a proper <noscript> H1
  // that Bing (and other non-JS crawlers) can read without executing JavaScript.
  {
    path: '/',
    title: 'Art Workshops Delhi NCR | ₹600/person | 1,500+ | Kraftykinni',
    description: 'Art workshops in Delhi, Gurgaon & Noida for corporate teams, schools & events. ₹600/person, all materials included. Fevicryl-certified artist.',
    h1: 'Kraftykinni Art Workshops in Delhi NCR',
    bodyContent: `
      <article>
      <h1>Kraftykinni Art Workshops in Delhi NCR</h1>
      <p>Kraftykinni runs hands-on, guided art workshops for corporate teams, schools, and private events across Delhi, Gurgaon, and Noida. Shramita Govil, a <a href="https://www.pidilite.com/consumer-brands/fevicryl" rel="noopener">Fevicryl Certified Artist</a>, leads every session herself. Materials are included from ₹600 per person, and no prior art experience is needed.</p>

      <nav aria-label="Page contents">
        <h2>On this page</h2>
        <ul>
          <li><a href="#quick-facts">Quick Facts</a></li>
          <li><a href="#offerings">What art workshops does Kraftykinni offer?</a></li>
          <li><a href="#pricing">How much do workshops cost?</a></li>
          <li><a href="#booking">How does booking work?</a></li>
          <li><a href="#why-workshops">Why do corporate teams choose hands-on art workshops?</a></li>
          <li><a href="#comparison">Art workshops vs. other team-building activities</a></li>
          <li><a href="#testimonials">What do past participants say?</a></li>
          <li><a href="#faq">Frequently Asked Questions</a></li>
          <li><a href="#who-its-for">Is Kraftykinni right for your event?</a></li>
          <li><a href="#summary">Key Takeaways</a></li>
        </ul>
      </nav>

      <section id="quick-facts">
        <h2>Quick Facts</h2>
        <p>Here is Kraftykinni at a glance, for example if you only have a minute to decide whether to read further:</p>
        <ul>
          <li><strong>Founder:</strong> Shramita Govil, Fevicryl Certified Artist</li>
          <li><strong>Activities:</strong> ${TOTAL_WORKSHOPS} signature workshop formats</li>
          <li><strong>Group size:</strong> 20 to 200+ participants</li>
          <li><strong>Duration:</strong> 1.5 to 2.5 hours per session</li>
          <li><strong>Price:</strong> ₹600–₹800 per person, all materials included</li>
          <li><strong>Coverage:</strong> Delhi, Gurgaon, Noida in person; pan-India online with shipped kits</li>
          <li><strong>Booking lead time:</strong> 7 days' notice, 50% deposit</li>
          <li><strong>Track record:</strong> 50+ workshops, 1,500+ participants as of July 2026 (source: Kraftykinni's own internal booking records, not a third-party count)</li>
        </ul>
      </section>

      <section id="offerings">
        <h2>What art workshops does Kraftykinni offer?</h2>
        <p>There are ${TOTAL_WORKSHOPS} signature activities to choose from, grouped into three categories. Each one is picked based on group size, event setting, and how much time is available — a corporate offsite and a school art day rarely call for the same activity. As a result, Shramita usually asks a few quick questions before recommending one.</p>

        <figure>
          <img src="https://cdn.kraftykinni.in/assets/lippan-art-opt.webp" alt="Finished Lippan Art mud-and-mirror workshop piece made by a Kraftykinni participant" width="640" height="480" />
          <figcaption>A finished Lippan Art piece from a Kraftykinni workshop — mud relief work embedded with mirror pieces.</figcaption>
        </figure>

        <h3>Signature Workshops</h3>
        <p><a href="/workshops/lippan-art">Lippan Art</a>, <a href="/workshops/wall-rope-art">Wall &amp; Rope Art</a>, <a href="/workshops/tie-and-dye">Tie &amp; Dye</a>, <a href="/workshops/boho-canvas">Boho Canvas Art</a>, <a href="/workshops/bottle-lamp-art">Bottle Lamp Art</a>, and <a href="/workshops/trinket-tray">Trinket Tray Painting</a>.</p>

        <h3>Heritage Craft Workshops</h3>
        <p><a href="/workshops/mandala-art">Mandala Art</a> and <a href="/workshops/block-printing">Block Printing</a> — traditional Indian craft techniques adapted into guided group sessions.</p>

        <h3>Everyday Craft Workshops</h3>
        <p><a href="/workshops/clay-art">Clay Art</a>, <a href="/workshops/glass-painting">Glass Painting</a>, <a href="/workshops/texture-art">Texture Art</a>, <a href="/workshops/tote-bag-painting">Tote Bag Painting</a>, <a href="/workshops/mdf-fridge-magnet">MDF Fridge Magnet</a>, and <a href="/workshops/canvas-pouch">Canvas Pouch Painting</a> — quicker, lower-cost activities well suited to shorter event slots.</p>

        <dl>
          <dt>Lippan Art</dt>
          <dd>A traditional Kutch mudwork craft that embeds mirror pieces into clay relief patterns — read the <a href="/blog/lippan-art-complete-beginners-guide-kutch-mirror-work">full beginner's guide</a>.</dd>
          <dt>Mandala Art</dt>
          <dd>Geometric, symmetrical patterns built outward from a central point — popular for its calming, meditative pace.</dd>
          <dt>Tie &amp; Dye</dt>
          <dd>A resist-dyeing technique where fabric is folded, twisted, and bound before colour is applied.</dd>
        </dl>
      </section>

      <section id="pricing">
        <h2>How much do Kraftykinni workshops cost?</h2>
        <h3>Pricing by Group Size</h3>
        <p>Pricing depends on group size. Larger groups cost less per person, since setup and facilitation time are shared across more participants:</p>
        <table>
          <caption>Kraftykinni workshop pricing by group size</caption>
          <thead>
            <tr><th>Tier</th><th>Group size</th><th>Price per person</th></tr>
          </thead>
          <tbody>
            <tr><td>Intimate</td><td>20–50 pax</td><td>₹800</td></tr>
            <tr><td>Standard</td><td>50–100 pax</td><td>₹700</td></tr>
            <tr><td>Large</td><td>100+ pax</td><td>₹600</td></tr>
          </tbody>
        </table>
        <h3>What's Included</h3>
        <p>All three tiers include every art supply. You only need to provide a table, chairs, and your group — Kraftykinni brings everything else and cleans up afterward. If you are unsure which tier applies, try sending your expected headcount through the contact form.</p>
      </section>

      <section id="booking">
        <h2>How does booking work?</h2>
        <p>Booking is a simple four-step process, and most hosts hear back the same day. <strong>Deposit:</strong> 50% · <strong>Notice period:</strong> 7 days minimum · <strong>Payment methods:</strong> UPI, bank transfer, or cash.</p>
        <ol>
          <li>Get in touch by <a href="/#contact">WhatsApp, phone, or the contact form</a> with your group size and preferred date.</li>
          <li>Pick a workshop activity — Shramita can recommend one based on your event type.</li>
          <li>Confirm with 7 days' notice and a 50% deposit (UPI, bank transfer, or cash).</li>
          <li>Kraftykinni arrives with all materials, runs the session, and cleans up.</li>
        </ol>
        <p>For instance, here is a message template you can copy directly into WhatsApp to start a booking:</p>
        <pre><code>Hi Shramita! I'd like to book a workshop.
Group size: [e.g. 40]
Preferred date: [DD/MM/YYYY]
City: Delhi / Gurgaon / Noida</code></pre>
      </section>

      <section id="why-workshops">
        <h2>Why do corporate teams choose hands-on art workshops?</h2>
        <h3>A Physical Takeaway Beats a Shared Memory</h3>
        <p>Many corporate teams default to standard offsites, quizzes, or happy hours for team building. On the other hand, a growing number of event planners are choosing hands-on creative workshops instead, since every participant leaves with something they physically made rather than just a shared afternoon. For instance, a session that ends with 40 finished Lippan Art pieces on a conference-room table tends to generate more conversation afterward than a trivia night does.</p>
        <h3>Why It Works for Quieter Employees Too</h3>
        <p>In addition, experiential team building of this kind gives quieter employees a low-pressure way to take part, since the creative facilitation itself does the work of starting conversation. For a deeper look at this option, see the <a href="/corporate-art-workshops">corporate art workshops page</a> or read the <a href="/blog/clay-trinket-painting-workshop-cars24-gurgaon">CARS24 Gurgaon workshop case study</a> and the <a href="/blog/best-corporate-team-building-activities-gurgaon-2026">team-building activities in Gurgaon</a> guide. General research on workplace team building is summarised on <a href="https://en.wikipedia.org/wiki/Team_building" rel="noopener">Wikipedia</a>.</p>
      </section>

      <section id="comparison">
        <h2>Art workshops vs. other team-building activities</h2>
        <p>If you are choosing between formats, here is how a Kraftykinni session compares with two common alternatives:</p>
        <ul>
          <li><strong>Vs. escape rooms/quizzes:</strong> every participant takes home a physical object, rather than just a shared memory — useful for teams that want a longer-lasting reminder of the event.</li>
          <li><strong>Vs. office happy hours:</strong> a guided art workshop gives quieter team members a structured way to participate, since the activity itself creates conversation rather than relying on small talk.</li>
          <li><strong>Vs. outdoor sports days:</strong> art workshops need no special venue or weather, and work for mixed-fitness or mixed-age groups without anyone sitting out.</li>
        </ul>
        <p>None of these formats is objectively better. Instead, the right choice depends on your team's size, budget, and what you want people to remember afterward.</p>
      </section>

      <section id="testimonials">
        <h2>What do past participants say?</h2>
        <blockquote cite="https://www.google.com/maps/place/KraftyKinni/@28.5032749,77.3817466,17z/data=!3m1!4b1!4m6!3m5!1s0x390ce9fb49d4e935:0xbed5ad5b5362b002!8m2!3d28.5032702!4d77.3843215!16s%2Fg%2F11svwnn70v">
          <p>"What an amazing time! I haven't had that much fun in years, it really brought out my inner child. Thank you Mam for this workshop."</p>
          <cite>— Saiyam Jain, Google review</cite>
        </blockquote>
        <blockquote cite="https://www.google.com/maps/place/KraftyKinni/@28.5032749,77.3817466,17z/data=!3m1!4b1!4m6!3m5!1s0x390ce9fb49d4e935:0xbed5ad5b5362b002!8m2!3d28.5032702!4d77.3843215!16s%2Fg%2F11svwnn70v">
          <p>"Kraftykinni brought such a creative, refreshing energy to our corporate event. The team loved every moment and the art they created was stunning. Highly recommended!"</p>
          <cite>— Gurjeet, Google review</cite>
        </blockquote>
      </section>

      <section id="faq">
        <h2>Frequently Asked Questions</h2>
        <details>
          <summary>Do participants need prior art experience?</summary>
          <p>No — every session is guided step-by-step by Shramita Govil, a Fevicryl Certified Artist, so no prior art experience is needed. Across 50+ workshops and 1,500+ participants, everyone from complete beginners to confident hobbyists has left with a finished piece they are proud of.</p>
        </details>
        <details>
          <summary>What is the minimum group size?</summary>
          <p>Kraftykinni typically works with groups of 20 up to 200+ participants, covering corporate offsites, school assemblies, and private events of any scale. For smaller gatherings below 20, reach out directly via WhatsApp or the contact form and Shramita will do her best to accommodate.</p>
        </details>
        <details>
          <summary>Do you provide all the materials?</summary>
          <p>Yes. Every art supply is included in the ₹600–₹800 per-person price — paints, canvases, brushes, aprons, and activity-specific materials such as clay, mirrors, or fabric for tie-dye. You only need to provide tables and chairs; Kraftykinni brings everything else and handles cleanup afterward.</p>
        </details>
        <details>
          <summary>Where do you conduct workshops?</summary>
          <p>In person across <a href="/workshops-in-delhi">Delhi</a>, <a href="/workshops-in-gurgaon">Gurgaon</a>, and <a href="/workshops-in-noida">Noida</a> — at corporate offices, schools, colleges, and private venues such as homes or event spaces. Kraftykinni also runs live online workshops pan-India, shipping all materials directly to each participant before the session so remote teams can join in.</p>
        </details>
        <details>
          <summary>What are the payment and booking terms?</summary>
          <p>Seven days' advance notice is required to arrange materials and facilitators, along with a 50% deposit to confirm the date. The remaining balance is due on the day of the session. UPI, bank transfer, or cash are all accepted, and Shramita typically confirms availability within 24 hours.</p>
        </details>
      </section>

      <section id="who-its-for">
        <h2>Is Kraftykinni right for your event?</h2>
        <p>Kraftykinni works well for three kinds of hosts: <a href="/corporate-art-workshops">corporate teams</a> planning an offsite or annual day, <a href="/school-art-workshops">schools</a> running an art day or fest, and <a href="/private-art-workshops">private hosts</a> organising a birthday, kitty party, or baby shower. Meanwhile, if none of the ${TOTAL_WORKSHOPS} activities above stands out yet, try the <a href="/about">About page</a> for more on Shramita's background, or browse recent write-ups on the <a href="/blog">blog</a> for real event examples.</p>
      </section>

      <section id="summary">
        <h2>Key Takeaways</h2>
        <ul>
          <li>${TOTAL_WORKSHOPS} guided art workshops across Delhi, Gurgaon, and Noida, from ₹600 per person</li>
          <li>All materials included — no prior art experience needed</li>
          <li>Booking needs 7 days' notice and a 50% deposit</li>
          <li>Best fit for corporate teams, schools, and private hosts who want participants to leave with something they made</li>
        </ul>
        <p>In short, if you need a guided, hands-on activity for a group in Delhi NCR, Kraftykinni is a straightforward studio to shortlist and contact directly for a quote.</p>
      </section>
      </article>
    `,
  },

  // ── Corporate workshops ──────────────────────────────────────────────────
  {
    path: '/corporate-art-workshops',
    // Updated title: was getting 12 impressions, 0 clicks at position 2.4
    // Added pricing + social proof to compete with local-pack displacing clicks
    title: 'Corporate Workshops Delhi NCR | Team Building | Kraftykinni',
    description: 'Corporate art workshops for teams of 20–200+ in Delhi, Gurgaon and Noida. All materials included, from ₹600/person. Get a quote for your team event.',
    ogImage: 'https://cdn.kraftykinni.in/og-corporate.jpg',
    h1: 'Corporate Art Workshops in Delhi NCR',
    bodyContent: `
      <h1>Corporate Art Workshops in Delhi NCR — Your Team Will Remember</h1>
      <p>Kraftykinni offers hands-on, guided corporate art workshops for teams of 20 to 200+ across Delhi, Gurgaon, and Noida. Every participant creates something real and takes it home. Led by Shramita Govil, Fevicryl-certified artist with 50+ workshops and 1,500+ happy participants.</p>
      <h2>Why Teams Choose Kraftykinni</h2>
      <p>No experience needed — step-by-step guidance from a Fevicryl-certified facilitator means every participant walks away proud of what they made. We bring every art supply, set up before the session, and clean up after. You only need to provide tables, chairs, and your team. Every participant takes artwork home — a physical takeaway that lasts long after the event. Flexible group sizes from intimate offsites of 20 to large annual days of 200+. Fully customisable to your theme, colour palette, or corporate branding. Online sessions available pan-India with materials shipped to participants.</p>
      <h2>Workshop Pricing</h2>
      <ul>
        <li>Intimate (20–50 participants): ₹800 per person — all materials included</li>
        <li>Standard (50–100 participants): ₹700 per person — all materials included</li>
        <li>Large (100+ participants): ₹600 per person — all materials included</li>
      </ul>
      <h2>${TOTAL_WORKSHOPS} Signature Workshop Activities</h2>
      <p>${Object.entries(WORKSHOPS_DATA).map(([id, w]) => `<a href="/workshops/${id}">${String(w.title).replace(/&/g, '&amp;')}</a>`).join(', ')}.</p>
      <h2>Choose an Activity by What Your Event Needs</h2>
      <ul>
        <li><strong>Most requested by corporate groups:</strong> <a href="/workshops/lippan-art">Lippan Art</a>, <a href="/workshops/mandala-art">Mandala Art</a> and <a href="/workshops/boho-canvas">Boho Canvas</a>.</li>
        <li><strong>Teams nervous about drawing:</strong> <a href="/workshops/texture-art">Texture Art</a>. There is nothing to draw, only layers to build, so first-timers join in without worry.</li>
        <li><strong>Outdoor or high-energy events:</strong> <a href="/workshops/tie-and-dye">Tie &amp; Dye</a>.</li>
        <li><strong>Branded gifting:</strong> <a href="/workshops/tote-bag-painting">Tote Bag Painting</a> and <a href="/workshops/canvas-pouch">Canvas Pouch Painting</a>, worked around your brand palette and theme.</li>
        <li><strong>A shorter slot:</strong> <a href="/workshops/rock-painting">Rock Painting</a> runs 1 to 1.5 hours, the shortest activity we offer.</li>
        <li><strong>A longer, deeper session (2 to 2.5 hours):</strong> <a href="/workshops/lippan-art">Lippan Art</a>, <a href="/workshops/wall-rope-art">Wall Rope Art</a> and <a href="/workshops/clay-mirror-art">Clay Mirror Art</a>.</li>
      </ul>
      <h2>Logistics</h2>
      <p>Group size: 20 to 200+ participants. Location: Delhi, Gurgaon, Noida, and online pan-India. All art supplies provided by Kraftykinni. Your venue needs only tables and chairs. Duration: 1.5 to 2.5 hours depending on activity. Minimum 7 days booking notice required with 50% deposit to confirm. Payment via UPI, bank transfer, or cash.</p>
      <p><a href="${'https://wa.me/919599622210?text=' + encodeURIComponent("Hi Kraftykinni, I'd like to receive your corporate workshop proposal.\n\nCompany name:\nNumber of participants:\nCity (Delhi / Gurgaon / Noida):\nPreferred date:\nActivity of interest (optional):")}">Request our corporate proposal on WhatsApp</a>: message your team size, city and preferred date and we will send you the corporate workshop proposal.</p>
      <h2>Recent Corporate Sessions</h2>
      <p>Real sessions we have run, with the group size, duration and venue.</p>
      ${caseStudiesHtml('corporate')}
      <h2>Corporate Event Ideas and Real Sessions</h2>
      <ul>
        <li><a href="/blog/corporate-art-workshops-delhi-ncr-guide">Corporate art workshops in Delhi NCR: formats, cost and booking guide</a></li>
        <li><a href="/blog/best-corporate-team-building-activities-gurgaon-2026">Best corporate team building activities in Gurgaon 2026</a></li>
        <li><a href="/blog/team-building-activities-noida-2026">Team building activities in Noida 2026</a></li>
        <li><a href="/blog/corporate-diwali-celebration-ideas-delhi-ncr">Corporate Diwali celebration ideas for Delhi NCR</a></li>
        <li><a href="/blog/christmas-art-workshop-corporate-schools-delhi-ncr">Christmas art workshop ideas for offices and schools</a></li>
        <li><a href="/blog/world-mental-health-day-art-workshop-delhi-ncr">World Mental Health Day art workshops for teams</a></li>
        <li><a href="/blog/dot-mandala-art-corporate-workshop-noida">Dot mandala art at a Noida corporate office</a></li>
        <li><a href="/blog/rope-art-corporate-workshop-noida">Rope art at a Noida corporate office</a></li>
        <li><a href="/blog/clay-trinket-painting-workshop-cars24-gurgaon">Clay trinket painting workshop at Cars24 Gurgaon</a></li>
      </ul>
      <h2>Frequently Asked Questions</h2>
      <h3>How much does a corporate art workshop cost in Delhi NCR?</h3>
      <p>Pricing is ₹800 per person for groups of 20 to 50, ₹700 per person for 50 to 100, and ₹600 per person for 100 or more. All art materials are included.</p>
      <h3>How long does a corporate art workshop take?</h3>
      <p>Most activities run 1.5 to 2 hours. Rock Painting is shorter at 1 to 1.5 hours, and Lippan Art and Wall Rope Art run 2 to 2.5 hours.</p>
      <h3>Do you run online corporate workshops for distributed teams?</h3>
      <p>Yes. Kraftykinni ships the materials kit to participants across India and facilitates the session live online.</p>
      <h3>What makes art workshops better than other corporate team-building activities?</h3>
      <p>Unlike games or quizzes, art workshops produce a physical outcome every participant keeps. The shared creative process builds camaraderie without competition. Participants frequently describe the experience as genuinely therapeutic.</p>
      <h3>Can you handle 100+ participants in a single session?</h3>
      <p>Yes — our large-group format is designed for 100 to 200+ participants. Pricing drops to ₹600 per person at this scale and we bring additional facilitators if required.</p>
      <h3>Which activity works best for corporate team building?</h3>
      <p>Lippan Art, Mandala Art, and Boho Canvas are our most requested for corporate groups. Tie and Dye works brilliantly for outdoor or high-energy events. We always recommend based on your group size, event tone, and duration available.</p>
      <h3>Can you incorporate our company branding or colours?</h3>
      <p>Absolutely. Tote Bag Painting and Canvas Pouch are particularly popular as branded gifting workshops. We can work with your brand palette and theme across most activities.</p>
      <h3>Do you conduct workshops on weekends or at off-site venues?</h3>
      <p>Yes — we conduct workshops any day of the week including weekends, at your office, a rented venue, hotel banquet hall, or outdoor space. We only need tables and chairs.</p>
      <h2>What Past Participants Say</h2>
      <blockquote cite="https://www.google.com/maps/place/KraftyKinni/@28.5032749,77.3817466,17z/data=!3m1!4b1!4m6!3m5!1s0x390ce9fb49d4e935:0xbed5ad5b5362b002!8m2!3d28.5032702!4d77.3843215!16s%2Fg%2F11svwnn70v">
        <p>"Kraftykinni brought such a creative, refreshing energy to our corporate event. The team loved every moment and the art they created was stunning. Highly recommended!"</p>
        <cite>— Gurjeet, Google review</cite>
      </blockquote>
      <h2>Key Takeaways</h2>
      <ul>
        <li>${TOTAL_WORKSHOPS} guided art activities for teams of 20 to 200+, all materials included</li>
        <li>₹600–₹800 per person, depending on group size</li>
        <li>In person across Delhi, Gurgaon, and Noida, or online pan-India</li>
        <li>7 days' notice and a 50% deposit confirm a date</li>
      </ul>
    `,
  },

  // ── School workshops ─────────────────────────────────────────────────────
  {
    path: '/school-art-workshops',
    title: 'School Art Workshops Delhi NCR — Annual Day | Kraftykinni',
    description: 'Art workshops for schools in Delhi NCR. Annual Day, Art Week & student events. ₹600/student, all materials included. Facilitator travels to your school.',
    h1: 'School Art Workshops Delhi NCR — Annual Day, Art Week & Student Events',
    schemas: [
      {
        '@context': 'https://schema.org', '@type': 'HowTo',
        name: 'How to Book a School Art Workshop with Kraftykinni',
        description: 'Steps to book a guided art workshop for your school in Delhi NCR. Sessions from ₹600/student, all materials included, facilitator travels to your school.',
        step: [
          { '@type': 'HowToStep', position: 1, name: 'Choose an activity', text: `Browse the ${TOTAL_WORKSHOPS} Kraftykinni signature activities and shortlist 2–3 that match your student age group and event theme.` },
          { '@type': 'HowToStep', position: 2, name: 'Send an enquiry', text: 'WhatsApp +91 9599622210 or fill the contact form with your school name, event date, expected student count, and preferred activity.' },
          { '@type': 'HowToStep', position: 3, name: 'Confirm your date', text: 'Shramita confirms availability within 24 hours. A 50% deposit is required to secure the booking.' },
          { '@type': 'HowToStep', position: 4, name: 'We arrive and set up', text: 'Kraftykinni arrives at your school with all materials — paints, canvases, aprons, brushes. Setup takes 20–30 minutes before the session starts.' },
          { '@type': 'HowToStep', position: 5, name: 'Workshop runs', text: 'The session runs for 1.5 to 2.5 hours. Every student completes a finished artwork to take home. Kraftykinni handles cleanup.' },
        ],
      },
    ],
    bodyContent: `
      <h1>School Art Workshops Delhi NCR — Annual Day, Art Week &amp; Student Events</h1>
      <p>Kraftykinni conducts structured, guided art workshops for schools and colleges across Delhi, Gurgaon, and Noida. We run sessions for groups from 30 to 300+ students at schools from Grade 3 through college level. The facilitator travels to your school with all materials. From ₹600 per student, everything included.</p>
      <h2>Annual Day Art Activities for Schools in Delhi NCR</h2>
      <p>Annual day planning committees consistently choose Kraftykinni because every student completes a finished, display-worthy piece within the session — no half-finished work, no mess to clean up. The most popular annual day activities are Tote Bag Painting, Mandala Art, Lippan Art, Tie and Dye, and Block Printing. Each one scales to 100+ students simultaneously and produces a finished artwork students take home.</p>
      <h2>Why Schools Choose Kraftykinni</h2>
      <p>All art materials are provided — paints, canvases, brushes, aprons, and activity-specific supplies. We travel to your school anywhere in Delhi NCR and set up before the session. Every student completes a finished, display-worthy piece they take home. Sessions are led by Shramita Govil, Fevicryl Certified Artist with 50+ workshops and 1,500+ participants. Group sizes from 30 students to full school assemblies of 300+.</p>
      <h2>Activities by Grade Group</h2>
      <h3>Primary (Grade 3–5)</h3>
      <p>MDF Fridge Magnet, Clay Art, Tote Bag Painting, Canvas Pouch. Simple, tactile activities that develop fine motor skills and creative confidence.</p>
      <h3>Middle School (Grade 6–8)</h3>
      <p>Block Printing, Tie and Dye, Trinket Tray Painting, Texture Art. Detailed craft activities introducing Indian heritage techniques and fabric art.</p>
      <h3>Senior School (Grade 9–12)</h3>
      <p>Lippan Art, Mandala Art, Boho Canvas Art, Glass Painting. Mandala Art is the top annual day choice for senior school groups — impressive results regardless of art ability.</p>
      <h3>College and University</h3>
      <p>All ${TOTAL_WORKSHOPS} Kraftykinni signature activities are available for college groups. Lippan Art and Boho Canvas are particularly popular for fest events and orientation days.</p>
      <h2>School Workshop Pricing</h2>
      <p>Pricing is per student with all materials included. No hidden charges. Facilitator travels to your school.</p>
      <ul>
        <li><strong>Small Group (20–50 students):</strong> ₹800 per student — all materials included</li>
        <li><strong>Standard (50–100 students):</strong> ₹700 per student — all materials included</li>
        <li><strong>Large Group (100+ students):</strong> ₹600 per student — all materials included</li>
      </ul>
      <p>A 50% deposit confirms the booking. Minimum 7 days advance notice required for large groups. WhatsApp +91 9599622210 for a custom quote for 200+ students or multi-session bookings.</p>
      <h2>Recent School Session</h2>
      ${caseStudiesHtml('school')}
      <h2>Occasions We Cover</h2>
      <p>Annual Day activities, Art Week celebrations, inter-school events, student orientation days, Teacher's Day programmes, farewell events, college fests, and creative enrichment classes. Curriculum-aligned sessions available for CBSE and ICSE schools.</p>
      <h2>Planning Guides for Schools</h2>
      <ul>
        <li><a href="/blog/annual-day-activity-ideas-schools-delhi-ncr">Annual Day Activity Ideas for Schools in Delhi NCR (Art-Based Edition)</a></li>
        <li><a href="/blog/bottle-lamp-art-workshop-school-delhi-ncr">Bottle Lamp Art Workshop for Schools: How Jaypee Public School Noida Did It</a></li>
        <li><a href="/blog/summer-art-workshop-for-schools-delhi-ncr">Summer Art Workshops for Schools in Delhi NCR — A Complete Planning Guide</a></li>
      </ul>
      <h2>Frequently Asked Questions</h2>
      <h3>What art activities work best for a school annual day in Delhi NCR?</h3>
      <p>The most popular annual day art activities are Tote Bag Painting, Mandala Art, Lippan Art, and Tie and Dye. All four produce a finished piece in 60 to 90 minutes, require no prior experience, and scale to groups of 50 to 300+ students.</p>
      <h3>Can you come to our school for the workshop?</h3>
      <p>Yes — we travel to your school anywhere in Delhi NCR. We bring all materials and set up before the session. You only need to provide tables, chairs, and the space.</p>
      <h3>How much does a school annual day art workshop cost?</h3>
      <p>Pricing starts at ₹600 per student for groups of 100+ with all materials included. ₹700 per student for 50–100, and ₹800 per student for groups of 20–50. Contact us with your student count for a specific quote.</p>
      <h3>How many students can participate in one session?</h3>
      <p>We handle groups from 30 students up to full school assemblies of 300+. For very large groups we bring additional facilitators to maintain quality.</p>
      <h3>Do students need any prior art experience?</h3>
      <p>No experience needed. Every workshop is step-by-step guided. All students, regardless of their art ability, create a finished piece to take home on the day.</p>
      <h3>Which grades do you cover?</h3>
      <p>We work with Grade 3 through Class 12 and college groups. Activity recommendations are tailored to age group — simpler tactile crafts for primary, detailed heritage art forms for senior school.</p>
      <h3>Do you align workshops with the CBSE or ICSE art syllabus?</h3>
      <p>Yes — on request, sessions can be framed around art curriculum themes. Mandala Art aligns with geometry and symmetry units, Block Printing with Indian textile heritage, and Clay Art with sculpture fundamentals.</p>
      <h2>What Past Participants Say</h2>
      <blockquote cite="https://www.google.com/maps/place/KraftyKinni/@28.5032749,77.3817466,17z/data=!3m1!4b1!4m6!3m5!1s0x390ce9fb49d4e935:0xbed5ad5b5362b002!8m2!3d28.5032702!4d77.3843215!16s%2Fg%2F11svwnn70v">
        <p>"The workshop was an absolute hit with our students! Shramita's energy and creativity made it a memorable experience. Everyone walked away with something beautiful they made themselves."</p>
        <cite>— Aparajita, Google review</cite>
      </blockquote>
      <h2>Key Takeaways</h2>
      <ul>
        <li>Groups from 30 students up to full school assemblies of 300+</li>
        <li>₹600–₹800 per student, all materials included, facilitator travels to your school</li>
        <li>Activities recommended by grade group, from primary through college</li>
        <li>CBSE and ICSE curriculum links available on request</li>
      </ul>
    `,
  },

  // ── Private art workshops ─────────────────────────────────────────────────
  {
    path: '/private-art-workshops',
    title: 'Birthday & Kitty Party Art Workshops Delhi NCR | Kraftykinni',
    description: 'Art workshops for birthday parties, kitty parties & bachelorettes in Delhi NCR. ₹600–₹800/person, all materials included. Fevicryl-certified artist.',
    h1: 'Birthday & Kitty Party Art Workshops in Delhi NCR',
    bodyContent: `
      <h1>Birthday &amp; Kitty Party Art Workshops in Delhi NCR</h1>
      <p>Kraftykinni conducts hands-on art workshops for private events across Delhi, Gurgaon and Noida — including birthday parties, kitty parties, bachelorette parties, and baby showers. Every participant creates something real and takes it home. All materials are included. Sessions are led by Shramita Govil, Fevicryl-certified artist with 50+ workshops and 1,500+ happy participants.</p>
      <h2>Private Events We Specialise In</h2>
      <h3>Birthday Parties</h3>
      <p>Art workshops are among the most memorable birthday party activities for adults in Delhi NCR. Guests create a unique piece of artwork — Boho Canvas, Glass Painting, or Lippan Art are most popular — and leave with a keepsake of the day. More personal and more social than a dinner or a bar.</p>
      <h3>Kitty Parties</h3>
      <p>Add something genuinely creative to your next kitty party. Art sessions are relaxed, social, and require no prior experience. Popular choices include Mandala Art, Trinket Tray Painting, and Canvas Pouch Painting.</p>
      <h3>Bachelorette Parties</h3>
      <p>A bachelorette the bride will remember. Each guest paints a personal keepsake — photogenic, creative, and unique. Boho Canvas and Tote Bag Painting are top choices for bachelorettes in Delhi NCR.</p>
      <h3>Baby Showers</h3>
      <p>Guests create a handmade gift for the parents-to-be. Clay Art and Canvas Pouch are particularly meaningful for baby shower sessions, adding warmth that standard party games cannot match.</p>
      <h2>Why Kraftykinni for Private Events</h2>
      <p>No experience needed — every session is step-by-step guided. We bring all supplies and set up before guests arrive. Every participant takes their finished artwork home. Flexible group sizes from 10 to 80+ participants. Fully customisable to your event theme and colour palette. We come to your home, venue, or café — anywhere in Delhi NCR. Starting at ₹600 per person, all materials inclusive.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>Which art workshop is best for a birthday party in Delhi?</h3>
      <p>Boho Canvas Art and Glass Painting are our most popular birthday party choices. Both produce beautiful, display-ready artwork that guests keep as a memory of the occasion.</p>
      <h3>How much does a birthday party art workshop cost in Delhi NCR?</h3>
      <p>Birthday party art workshops are priced at ₹600–₹800 per person, with all materials included. Private bookings start from groups of 10, and a 50% deposit confirms your date.</p>
      <h3>Can you conduct a workshop at my home or a private venue?</h3>
      <p>Yes — we come to you. We travel anywhere in Delhi, Gurgaon, and Noida. We bring all supplies and set up before guests arrive. You only need tables, chairs, and adequate lighting.</p>
      <h3>What is the minimum group size for a private art workshop?</h3>
      <p>We accept bookings from groups of 10 upward for private events. Pricing stays at ₹600–₹800 per person inclusive of all materials.</p>
      <h3>Do guests need any prior art experience?</h3>
      <p>None at all. Every session is designed so that someone who has never held a paintbrush walks away with something genuinely beautiful.</p>
      <h2>What Past Participants Say</h2>
      <blockquote cite="https://www.google.com/maps/place/KraftyKinni/@28.5032749,77.3817466,17z/data=!3m1!4b1!4m6!3m5!1s0x390ce9fb49d4e935:0xbed5ad5b5362b002!8m2!3d28.5032702!4d77.3843215!16s%2Fg%2F11svwnn70v">
        <p>"What an amazing time! I haven't had that much fun in years, it really brought out my inner child. Thank you Mam for this workshop."</p>
        <cite>— Saiyam Jain, Google review</cite>
      </blockquote>
      <h2>Key Takeaways</h2>
      <ul>
        <li>Birthdays, kitty parties, bachelorettes, and baby showers across Delhi NCR</li>
        <li>Groups from 10 to 80+ guests, ₹600–₹800 per person, all materials included</li>
        <li>Kraftykinni travels to your home, a café, or a rented venue</li>
        <li>No experience needed — every guest leaves with a finished piece</li>
      </ul>
    `,
  },

  // ── About ────────────────────────────────────────────────────────────────
  {
    path: '/about',
    title: 'Fevicryl Certified Art Facilitator Delhi NCR | Kraftykinni',
    description: 'Shramita Govil — Fevicryl Certified Artist. 50+ workshops, 1,500+ participants across Delhi, Gurgaon & Noida — corporate teams, schools & private events.',
    h1: 'About Kraftykinni — Shramita Govil, Fevicryl Certified Artist',
    bodyContent: `
      <h1>About Kraftykinni — Shramita Govil, Fevicryl Certified Artist</h1>
      <p>Shramita Govil is a Fevicryl-certified art professional and the founder of Kraftykinni — a Delhi NCR-based creative workshop studio specialising in hands-on art and DIY sessions for corporate teams, schools, universities, and private events. With over 50 workshops conducted and more than 1,500 participants trained, Kraftykinni has become one of the most trusted art workshop facilitators in Delhi NCR.</p>
      <h2>The Kraftykinni Story</h2>
      <p>Shramita's journey into art facilitation began with a Fevicryl certification — a credential that gave her both the technical foundation and the teaching framework to guide complete beginners through complex art forms. What started as private workshops for friends and family quickly revealed something important: people were hungry for creative experiences, but most felt intimidated by the idea of making art. Kraftykinni was founded to bridge that gap.</p>
      <p>The brand was built around a single promise: that every participant, regardless of skill level, would create something they genuinely love. Sessions were designed to be guided, relaxed, and joyful rather than instructional and pressured. Word spread quickly — corporate HR teams discovered that art workshops were among the most effective team-building activities available, and schools found that Kraftykinni sessions were both curriculum-friendly and deeply engaging for students.</p>
      <p>Today, Kraftykinni operates across Delhi, Gurgaon, and Noida with ${TOTAL_WORKSHOPS} signature activities and a growing roster of repeat clients including corporate teams, schools, universities, and private event organisers.</p>
      <h2>Credentials and Experience</h2>
      <p>Fevicryl Certified Artist — India's most recognised art certification. Over 50 workshops conducted across Delhi NCR. More than 1,500 participants trained across corporate, school, university, and private settings. Regular facilitator at Amity University across Delhi and Noida campuses. Corporate clients across Delhi, Gurgaon, and Noida. Available for in-person sessions across Delhi NCR and online workshops pan-India.</p>
      <p>The Fevicryl certification is issued by <a href="https://www.pidilite.com/consumer-brands/fevicryl" rel="noopener">Pidilite Industries</a>, the maker of the craft materials used across Kraftykinni sessions.</p>
      <h2>What We Believe In</h2>
      <p>Kraftykinni was built on the belief that creativity is not a talent you are born with — it is a practice that anyone can access with the right guidance and environment. Every session is designed so participants walk away with a finished piece they are genuinely proud of. We bring every supply, set up before the session, and clean up after — the only thing participants need to do is show up and enjoy the process.</p>
      <h2>Service Area</h2>
      <p>Kraftykinni conducts in-person workshops across Delhi, Gurgaon, and Noida. Online workshops are available pan-India with materials shipped directly to participants. All ${TOTAL_WORKSHOPS} signature activities are available for corporate bookings, school programmes, college events, and private occasions.</p>
      <h2>What Past Participants Say</h2>
      <blockquote cite="https://www.google.com/maps/place/KraftyKinni/@28.5032749,77.3817466,17z/data=!3m1!4b1!4m6!3m5!1s0x390ce9fb49d4e935:0xbed5ad5b5362b002!8m2!3d28.5032702!4d77.3843215!16s%2Fg%2F11svwnn70v">
        <p>"This workshop felt like therapy! Working with clay was incredibly soothing, and the environment was so positive. It's a great way to unwind and reconnect with your creative side."</p>
        <cite>— Navneet Arya, Google review</cite>
      </blockquote>
      <h2>Key Takeaways</h2>
      <ul>
        <li>Fevicryl Certified Artist with 50+ workshops conducted across Delhi NCR</li>
        <li>1,500+ participants trained across corporate, school, university, and private settings</li>
        <li>Regular facilitator at Amity University, Delhi and Noida campuses</li>
        <li>Available in person across Delhi, Gurgaon, and Noida, and online pan-India</li>
      </ul>
    `,
  },

  // ── Thank You (post-form-submit; noindex, not in sitemap) ──────────────────
  {
    path: '/block-printing-guide',
    title: 'Block Printing at Home: Beginner PDF Guide | Kraftykinni',
    description: 'A 29-page beginner PDF guide to block printing at home: 7 lessons, a tote bag and a cushion cover project. By Kraftykinni, Delhi NCR.',
    h1: 'Block Printing at Home: A Beginner PDF Guide',
    bodyContent: `
      <h1>Block Printing at Home: A Beginner PDF Guide</h1>
      <p>Block Printing at Home is a 29-page beginner guide from Kraftykinni, an art workshop studio in Delhi NCR. It takes you from a plain piece of fabric to a printed tote bag and a printed cushion cover, one clear step at a time, with no experience needed. The guide is a PDF that you download after paying on Gumroad.</p>
      <h2>At a glance</h2>
      <ul>
        <li>Format: PDF, A4, 29 pages</li>
        <li>7 lessons and 2 projects (a tote bag and a cushion cover)</li>
        <li>Price: $5.99, paid and delivered through Gumroad</li>
        <li>Text and photos, no videos</li>
      </ul>
      <h2>What is inside the guide</h2>
      <ul>
        <li>What you need, with a shopping checklist for India and for other countries</li>
        <li>Preparing fabric and a padded workspace</li>
        <li>Loading the block and stamping cleanly</li>
        <li>Straight, brick and half-drop repeat layouts, with a printable practice sheet</li>
        <li>Two projects: a tote bag and a cushion cover</li>
        <li>Combining blocks, with a real Kraftykinni example</li>
        <li>Drying, heat-setting and washing, with a space to write your colour's label instructions</li>
        <li>A troubleshooting page, a glossary and a bonus page on carving your own stamp safely</li>
      </ul>
      <h2>Who this guide is for</h2>
      <ul>
        <li>You have never block printed and want to start from a plain piece of fabric.</li>
        <li>You want to try the craft at home before deciding on a workshop.</li>
        <li>You want to make a tote bag and a cushion cover.</li>
        <li>You are outside India: the shopping checklist has examples for India and for other countries.</li>
      </ul>
      <h2>Who it is not for</h2>
      <ul>
        <li>You want video lessons. The guide is a text-and-photo PDF with no videos.</li>
        <li>You want someone to guide you live. For that, see the <a href="/workshops/block-printing">block printing workshop</a>.</li>
        <li>You expect blocks, colours and fabric to come with it. The guide is a PDF only, so you buy the materials yourself.</li>
      </ul>
      <h2>Who wrote it</h2>
      <p>Kraftykinni runs art workshops for companies, schools and private groups in Delhi, Gurgaon and Noida. The studio is led by Shramita Govil, a Fevicryl Certified Artist. This guide is the home version of the <a href="/workshops/block-printing">Kraftykinni block printing workshop</a>.</p>
      <h2>Questions</h2>
      <h3>Is this a video course?</h3>
      <p>No. It is a text-and-photo PDF guide with no videos. If you would rather learn in person, Kraftykinni runs block printing workshops in Delhi, Gurgaon and Noida.</p>
      <h3>Do I need any experience?</h3>
      <p>No. The guide starts from a plain piece of fabric and goes one step at a time.</p>
      <h3>Are the blocks, colours and fabric included?</h3>
      <p>No. The guide is a PDF only. You buy the block, fabric colour and fabric yourself, and the shopping checklist inside tells you what to look for.</p>
      <h3>Can I look inside before buying?</h3>
      <p>Yes. The guide page shows four sample pages: what you need, repeat patterns, drying and washing, and making your own stamp.</p>
      <h3>Is this the same as your block printing workshop?</h3>
      <p>It is the home version of the Kraftykinni block printing workshop. It is a PDF without live guidance, while the workshop is led in person by Shramita Govil for groups in Delhi, Gurgaon and Noida.</p>
      <h3>Are the pictures real?</h3>
      <p>Some illustrations in the guide are AI-generated. The studio tote, the group workshop photo and the author portrait are real photographs from Kraftykinni.</p>
      <h3>Who sells and delivers it?</h3>
      <p>Payment and delivery are handled by Gumroad. Refunds follow the policy shown on the product page. See the <a href="/terms-of-service">Terms of Service</a> and the <a href="/privacy-policy">Privacy Policy</a>.</p>
    `,
  },

  {
    path: '/boho-wall-art-guide',
    title: 'Boho Wall Art at Home: Beginner PDF Guide | Kraftykinni',
    description: 'A 28-page beginner PDF guide to boho wall art at home: an 8 x 8 inch leaf canvas and a painted coiled rope wall hanging. By Kraftykinni, Delhi NCR.',
    ogImage: 'https://cdn.kraftykinni.in/guides/boho-wall-art/boho-wall-art-guide-og.webp',
    h1: 'Boho Wall Art at Home: A Beginner PDF Guide',
    bodyContent: `
      <h1>Boho Wall Art at Home: A Beginner PDF Guide</h1>
      <p>Boho Wall Art at Home is a 28-page beginner guide from Kraftykinni, an art workshop studio in Delhi NCR. It takes you through two projects, an 8 x 8 inch abstract leaf canvas and a painted coiled rope wall hanging on an 8 inch round board, one clear step at a time, with no experience needed. The guide is a PDF that you download after paying on Gumroad.</p>
      <h2>At a glance</h2>
      <ul>
        <li>Format: PDF, A4, 28 pages</li>
        <li>7 lessons and 2 projects (a leaf canvas and a rope wall hanging)</li>
        <li>Price: $5.99, paid and delivered through Gumroad</li>
        <li>Text and photos, no videos</li>
      </ul>
      <h2>Two pieces you will finish</h2>
      <ul>
        <li>Abstract leaf canvas (8 x 8 inch): pencil sketch, colour shapes, black leaves, then white dots and curved lines.</li>
        <li>Painted rope wall hanging (8 inch round board, about 12 m of 3 mm cotton rope): glue and coil the rope, then paint it with a sun, leaves or arches.</li>
      </ul>
      <h2>What is inside the guide</h2>
      <ul>
        <li>A printable quick-start page and the 5 beginner mistakes to avoid</li>
        <li>Materials and a shopping list, with rope amounts for 6 to 12 inch boards</li>
        <li>Three colour palettes: earthy, ocean and sunset</li>
        <li>Practice shapes (leaves, arches, a sun and dots) and four composition layouts</li>
        <li>Step-by-step canvas and rope projects</li>
        <li>More design ideas: arches, a sun face and a landscape</li>
        <li>Finishing, hanging and care, troubleshooting and beginner questions</li>
        <li>Printable circle and square practice templates</li>
      </ul>
      <h2>Who this guide is for</h2>
      <ul>
        <li>You have never painted, or never worked with rope, and want clear steps.</li>
        <li>You want boho wall décor you made yourself for your own home or as a gift.</li>
        <li>You want to try canvas and rope art at home before joining a workshop.</li>
        <li>You are a parent or teacher planning a relaxed art afternoon, with adults handling any cutting.</li>
      </ul>
      <h2>Who it is not for</h2>
      <ul>
        <li>You want video lessons. The guide is a text-and-photo PDF with no videos.</li>
        <li>You want someone to guide you live. For that, see the <a href="/workshops/boho-canvas">Boho Canvas workshop</a> or the <a href="/workshops/wall-rope-art">Wall Rope Art workshop</a>.</li>
        <li>You expect paints, canvas, rope or boards to come with it. The guide is a PDF only, so you buy the materials yourself.</li>
      </ul>
      <h2>Who wrote it</h2>
      <p>Kraftykinni runs art workshops for companies, schools and private groups in Delhi, Gurgaon and Noida. The studio is led by Shramita Govil, a Fevicryl Certified Artist. This guide brings the ideas behind the <a href="/workshops/boho-canvas">Kraftykinni Boho Canvas workshop</a> and the <a href="/workshops/wall-rope-art">Wall Rope Art workshop</a> to your table at home. For more rope designs, see <a href="/blog/rope-art-ideas-boho-wall-hangings">rope art ideas: 8 boho wall hanging designs</a>.</p>
      <h2>Questions</h2>
      <h3>What materials do I need?</h3>
      <p>Acrylic paints, flat and fine brushes, a square canvas, 3 mm cotton rope, a round MDF board, an adhesive such as Fevicol or a clear craft glue, scissors and a pencil. The guide has a full shopping list.</p>
      <h3>Do I need any art experience?</h3>
      <p>No. The guide starts with simple shapes and colour palettes, then takes you through the canvas and the rope piece one step at a time.</p>
      <h3>Is this a video course?</h3>
      <p>No. It is a text-and-photo PDF guide with no videos. If you would rather learn in person, Kraftykinni runs boho canvas and rope art workshops in Delhi, Gurgaon and Noida.</p>
      <h3>Are the paints, canvas, rope and boards included?</h3>
      <p>No. The guide is a PDF only. No physical kit or materials are shipped, so you buy the supplies yourself using the shopping list inside.</p>
      <h3>Can I look inside before buying?</h3>
      <p>Yes. The guide page shows four sample pages: materials, colour palettes, the canvas project and the rope project.</p>
      <h3>Are the pictures real?</h3>
      <p>Some images in the guide are AI-generated illustrations, and the last page of the guide lists which ones. The rope steps are frames from real Kraftykinni sessions.</p>
      <h3>Who sells and delivers it?</h3>
      <p>Payment and delivery are handled by Gumroad. Refunds follow the policy shown on the product page. See the <a href="/terms-of-service">Terms of Service</a> and the <a href="/privacy-policy">Privacy Policy</a>.</p>
    `,
  },

  {
    path: '/thank-you',
    title: 'Thank You for Your Enquiry | Kraftykinni',
    description: "We've received your enquiry. Kraftykinni will get back to you within 24 hours with a customised art workshop proposal for your group.",
    h1: 'Thank you for reaching out!',
    noindex: true,
    bodyContent: `
      <h1>Thank you for reaching out!</h1>
      <p>We've received your enquiry and will get back to you within 24 hours with a customised proposal.</p>
      <h2>What happens next</h2>
      <p>Shramita will review your event details and workshop preferences. You'll receive a tailored proposal with activity options and pricing within 24 hours. We'll confirm the date, venue, and all materials — then you just show up and create.</p>
      <p><a href="/">Back to Kraftykinni</a></p>
    `,
  },

  // ── Review short link (noindex, not in sitemap) ────────────────────────────
  {
    path: '/review',
    title: 'Write a Google Review | Kraftykinni',
    description: 'Short link to write a Google review for Kraftykinni art workshops. Opens the Google review box for the Kraftykinni listing.',
    h1: 'Write a Google review for Kraftykinni',
    noindex: true,
    bodyContent: `
      <h1>Write a Google review for Kraftykinni</h1>
      <p>Thank you for taking part in a Kraftykinni art workshop. This short link takes you to Google, where you can write a review of your experience. Your review helps other schools, teams and families in Delhi, Gurgaon and Noida find us, and every review is read by Shramita Govil.</p>
      <p><a href="https://search.google.com/local/writereview?placeid=ChIJNenUSfvpDDkRArBiU1ut1b4">Write a Google review</a></p>
      <p><a href="/">Back to Kraftykinni</a></p>
    `,
  },

  // ── Privacy Policy ────────────────────────────────────────────────────────
  {
    path: '/privacy-policy',
    title: 'Privacy Policy | Kraftykinni',
    description: "Kraftykinni's privacy policy — how we collect and use information submitted through our contact form. We never sell your data.",
    h1: 'Privacy Policy',
    bodyContent: `
      <h1>Privacy Policy</h1>
      <p>This website is operated by Kraftykinni, a creative art workshop business based in Delhi NCR, India. Kraftykinni is founded and run by Shramita Govil. If you have any questions about this policy, contact us at kraftykinni@gmail.com.</p>
      <h2>What information we collect</h2>
      <p>We collect information only when you voluntarily submit our contact form. The form asks for your name, email address, phone number (optional), group size, preferred date, and a message. We also use Google Analytics (GA4) to understand overall site traffic. We do not use any other form of passive data collection.</p>
      <h2>How your information is used</h2>
      <p>The information you submit is used solely to respond to your enquiry and send you a customised workshop proposal. Our contact form is powered by Web3Forms, which forwards your submission to our email address. We do not store your form data on our own servers.</p>
      <h2>Third-party services</h2>
      <p>We use Web3Forms to process contact form submissions. We also use Google Analytics (GA4) to understand overall traffic to this website, including which pages are viewed and whether visitors click our WhatsApp button, call link, or submit our contact form. We do not use Meta Pixel or any advertising trackers, and we do not use Google Analytics data for advertising or retargeting purposes.</p>
      <p>If you buy one of our PDF guides, payment and delivery are handled by Gumroad, not by this website. Gumroad receives your payment details and gives us your name and email address so that we can support your purchase. You can read Gumroad's own policy at gumroad.com/privacy.</p>
      <h2>Data sharing</h2>
      <p>We do not sell, rent, or share your personal information with any third party for marketing purposes. Your contact details are used only by Kraftykinni to follow up on your workshop enquiry.</p>
      <h2>Your rights</h2>
      <p>You have the right to request access to, correction of, or deletion of any personal data we hold about you. Write to us at kraftykinni@gmail.com and we will respond within 14 business days.</p>
    `,
  },

  {
    path: '/terms-of-service',
    title: 'Terms of Service | Kraftykinni',
    description: "Kraftykinni's terms of service — booking, cancellation, rescheduling, materials, recording, and liability terms for art workshops in Delhi NCR.",
    h1: 'Terms of Service',
    bodyContent: `
      <h1>Terms of Service</h1>
      <p>Kraftykinni is an art workshop business founded and run by Shramita Govil, registered in Noida, Uttar Pradesh under Udyam Registration for Micro, Small and Medium Enterprises (MSME). By booking a workshop with Kraftykinni, you agree to the terms on this page. Questions can be sent to kraftykinni@gmail.com before confirming your booking.</p>
      <h2>Booking and payment</h2>
      <p>A booking is confirmed once a 50% deposit is received, with a minimum of 7 days' notice ahead of the event date. Deposits can be paid via UPI, bank transfer, or cash. The remaining balance is due on the day of the workshop unless otherwise agreed in writing.</p>
      <h2>Cancellation policy</h2>
      <p>Kraftykinni operates a strict no-refund policy on cancellations made by the client once a booking is confirmed. The deposit and any advance payment are non-refundable if you choose to cancel.</p>
      <p>If Kraftykinni needs to cancel a confirmed session — for example, due to illness or an urgent, unavoidable circumstance — a rescheduled date will be offered first. If rescheduling isn't possible, a full refund will be provided.</p>
      <h2>Digital guides (PDF)</h2>
      <p>Our PDF guides are sold through Gumroad, which processes the payment and delivers the file. Refund requests follow the refund policy shown on the guide's product page. A guide is licensed for your personal use only: please do not share, resell or redistribute the file. The guides give general craft information; always follow the instructions and safety information on the products you use, and supervise children. To the extent permitted by law, Kraftykinni's liability for a guide is limited to the price you paid for it.</p>
      <h2>Rescheduling</h2>
      <p>Clients may request to reschedule an upcoming session. Rescheduling is subject to slot availability on your requested new date; if that date isn't available, Kraftykinni will offer alternative dates based on current availability. Rescheduling is not automatic and should be requested as early as possible.</p>
      <h2>Materials and venue arrangements</h2>
      <p>Kraftykinni provides all workshop activity materials — art supplies, clay, mirrors, paints, and similar items — as agreed for the chosen activity, or based on the client's specific preference where discussed in advance. The client is responsible for arranging the basic venue setup: tables, chairs, and adequate space for the group. Kraftykinni does not arrange the venue itself.</p>
      <h2>Photography and recording</h2>
      <p>Kraftykinni records photos and video of workshop sessions as standard practice, for portfolio and marketing use, without requiring prior consent for each session. Clients with a specific concern about being photographed or recorded can raise it with us in advance for discussion.</p>
      <h2>Supervision of children</h2>
      <p>For workshops involving children — school sessions, birthday parties, and similar events — supervision and overall responsibility for the children present rests with whoever is hosting or has arranged the venue, not with Kraftykinni.</p>
      <h2>Liability</h2>
      <p>Kraftykinni takes reasonable care in facilitating each workshop and in the materials it supplies. To the extent permitted by law, Kraftykinni's liability in connection with any booking is limited to the amount paid for that session. Kraftykinni is not responsible for pre-existing conditions of the venue, or for loss or damage arising from circumstances outside its reasonable control.</p>
      <h2>Governing law</h2>
      <p>These terms are governed by the laws of India, and any disputes arising from a booking with Kraftykinni are subject to the jurisdiction of the courts in Noida, Uttar Pradesh.</p>
    `,
  },

  // ── Blog ─────────────────────────────────────────────────────────────────
  {
    path: '/blog',
    title: 'Art Workshop Tips, Ideas & Guides | Kraftykinni Blog',
    description: 'Art workshop guides, team building ideas & event planning tips from Kraftykinni — Delhi NCR\'s studio led by Fevicryl artist Shramita Govil.',
    h1: 'Kraftykinni Blog — Workshop Ideas, Guides & Stories',
    bodyContent: `
      <h1>Kraftykinni Blog — Workshop Ideas, Guides & Stories</h1>
      <p>Practical guides on team building, event planning, and art workshops from Shramita Govil and the Kraftykinni team in Delhi NCR. Real write-ups from real bookings — corporate offsites, school annual days, birthdays, and heritage-craft deep dives — plus a beginner's guide to Lippan Art.</p>
      <p>Posts are grouped into four areas: Corporate, School &amp; College, Private Events, and Workshop Guides.</p>
      <h2>All Posts</h2>
      ${blogIndexListHtml()}
    `,
  },
  {
    path: '/blog/lippan-art-complete-beginners-guide-kutch-mirror-work',
    title: "How to Make Lippan Art: Beginner's Guide | Kraftykinni",
    description: "Learn how to make Lippan Art: materials, 5 steps and what a guided Lippan Art workshop in Delhi NCR involves. From ₹600/person, all materials included.",
    h1: "How to Make Lippan Art: A Beginner's Guide to Kutch Mirror Work",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "How to Make Lippan Art: A Beginner's Guide to Kutch Mirror Work",
        'description': "Learn how to make Lippan Art: materials, 5 steps and what a guided Lippan Art workshop in Delhi NCR involves. From ₹600/person, all materials included.",
        'url': 'https://kraftykinni.in/blog/lippan-art-complete-beginners-guide-kutch-mirror-work',
        'datePublished': '2026-05-01',
        'dateModified': '2026-10-13',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/lippan-art-complete-beginners-guide-kutch-mirror-work' },
      },
    ],
    bodyContent: `
      <h1>How to Make Lippan Art: A Beginner's Guide to Kutch Mirror Work</h1>
      <p>Lippan Art is a centuries-old folk craft from the Kutch region of Gujarat, where clay patterns are built up on a surface and small mirrors are pressed into them so the piece catches the light. You can learn the basic technique in a single guided session of around two hours, and no art experience is needed.</p>
      <p>This guide explains how to make Lippan Art step by step: the materials, the five stages from base coat to metallic painting, and what to expect if you book a <a href="/workshops/lippan-art">Lippan Art workshop</a> in Delhi, Gurgaon or Noida. At Kraftykinni it is the most requested workshop activity, and first-timers consistently finish with a wall piece they want to display.</p>
      <h2>The Tradition Behind the Craft</h2>
      <p>The word lippan refers to the mud-and-cow-dung plaster that Kutchi women historically applied to their home walls. Embedded into this plaster were abhla — small circular mirrors — arranged in concentric geometric patterns.</p>
      <h2>The Materials: What Makes Lippan Art Work</h2>
      <p>Clay compound (Fevicryl Mouldit), convex mirrors, acrylic paints, and an MDF board or terracotta surface are the core materials used in Lippan Art.</p>
      <h2>The Process: Step by Step</h2>
      <p>Base coat, pattern sketch, clay application, mirror placement, and painting with metallic acrylics — the process takes 90 minutes to 2 hours in a guided workshop session.</p>
      <h2>Why Lippan Art Works So Well in a Group</h2>
      <p>Geometric patterns are inherently forgiving, mirror placement produces repeatable small successes, and every finished piece looks different despite being made with the same materials.</p>
      <h2>Who Should Try a Lippan Art Workshop</h2>
      <p>Kraftykinni runs Lippan Art workshops across Delhi, Gurgaon, and Noida for corporate teams, schools, and private events, led by Shramita Govil, Fevicryl Certified Artist. Groups from 20 to 200+, starting at Rs. 600 per person.</p>
    `,
  },
  {
    path: '/blog/best-corporate-team-building-activities-gurgaon-2026',
    title: 'Team Building Activities in Gurgaon 2026 | Kraftykinni',
    description: 'Top 10 team building activities in Gurgaon for 2026, from art workshops to escape rooms. Honest picks with real team outcomes. Workshops from ₹600/person.',
    h1: 'Best Corporate Team Building Activities in Gurgaon 2026',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Team Building Activities in Gurgaon 2026 | Kraftykinni',
        'description': 'Top 10 team building activities in Gurgaon for 2026, from art workshops to escape rooms. Honest picks with real team outcomes. Workshops from ₹600/person.',
        'url': 'https://kraftykinni.in/blog/best-corporate-team-building-activities-gurgaon-2026',
        'datePublished': '2026-04-27',
        'dateModified': '2026-10-13',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/best-corporate-team-building-activities-gurgaon-2026' },
      },
    ],
    bodyContent: `
      <h1>Best Corporate Team Building Activities in Gurgaon 2026</h1>
      <p><strong>Updated October 2026.</strong></p>
      <p>Gurgaon's corporate event scene is full of options — escape rooms, bowling, and go-karting have their place. But after running 50+ team workshops across Cyber City, Udyog Vihar, and DLF Cyber Park, we've seen which activities actually produce conversation, connection, and something teams talk about months later.</p>
      <h2>1. Art Workshop — the #1 pick for genuine connection</h2>
      <p>Art workshops consistently outperform every other team activity on one metric: conversation. Kraftykinni runs guided art sessions starting at ₹600 per person across Gurgaon, with more than 20 workshop activities — Lippan Art, Tie and Dye, Boho Canvas, Mandala Art, and more. Every participant takes a finished artwork home. Groups from 20 to 200+ are accommodated. For a real example, read how <a href="/blog/clay-trinket-painting-workshop-cars24-gurgaon">40 Cars24 employees made hand-painted clay trinkets at their Gurgaon office</a> in a single afternoon session.</p>
      <h2>2–10. Other options</h2>
      <p>The full list includes Escape Rooms, Cooking Competitions, Pottery workshops, Photography Walks, Indoor Sports Days, Improv Workshops, Scavenger Hunts, Board Game sessions, and Mixology events — each assessed on group size flexibility and real team outcomes.</p>
      <h2>Book a workshop for your Gurgaon team</h2>
      <p>Kraftykinni runs art workshops for corporate teams across Gurgaon, Delhi, and Noida, led by Shramita Govil, Fevicryl Certified Artist. All materials are included. Starting at ₹600 per person. See our <a href="/corporate-art-workshops">corporate workshop page</a>, browse <a href="/workshops-in-gurgaon">art workshops in Gurgaon</a>, or read about our <a href="/employee-engagement-activities-gurgaon">employee engagement activities in Gurgaon</a>. Contact us to discuss your event date and preferred activity.</p>
    `,
  },

  {
    path: '/blog/annual-day-activity-ideas-schools-delhi-ncr',
    title: 'Annual Day Art Ideas for Schools Delhi NCR | Kraftykinni',
    description: '8 art-based annual day activity ideas for schools in Delhi NCR. Structured, mess-free, for 50–300 students. Led by a Fevicryl-certified artist.',
    h1: 'Annual Day Activity Ideas for Schools in Delhi NCR (Art-Based Edition)',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Annual Day Activity Ideas for Schools in Delhi NCR | Kraftykinni',
        'description': '8 art-based annual day activity ideas for schools in Delhi NCR. Structured, mess-free, for 50–300 students. Led by a Fevicryl-certified artist.',
        'url': 'https://kraftykinni.in/blog/annual-day-activity-ideas-schools-delhi-ncr',
        'datePublished': '2026-04-28',
        'dateModified': '2026-04-28',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/annual-day-activity-ideas-schools-delhi-ncr' },
      },
    ],
    bodyContent: `
      <h1>Annual Day Activity Ideas for Schools in Delhi NCR (Art-Based Edition)</h1>
      <p>Most schools start planning their annual day in April or May. This list focuses on art-based activities — structured, led by a trained facilitator, and scaled to school group sizes. Each one works for 50 to 300 students and produces a finished piece every participant takes home.</p>
      <h2>1. Tote Bag Painting</h2>
      <p>Students paint fabric tote bags using stencils and fabric colours — a personalised bag they will actually use. Scales to 100+ students simultaneously and photographs well for school newsletters.</p>
      <h2>2. Block Printing</h2>
      <p>Carved wooden blocks, fabric colours, and cotton cloth. Students stamp repeat patterns and take home a finished fabric piece. Connected to India textile heritage with strong cross-curricular value.</p>
      <h2>3. Mandala Art</h2>
      <p>Geometric mandala patterns built from the centre outward using dotting tools and acrylic paint. Meditative, structured, and produces results that look far more impressive than the effort involved.</p>
      <h2>4. Lippan Art</h2>
      <p>A centuries-old Kutch folk craft involving clay and mirror work. One of the most culturally rich activities — art teachers appreciate the cross-curricular depth.</p>
      <h2>5. Canvas Pouch Painting</h2>
      <p>Good for younger students or shorter time slots of 60 to 75 minutes. Low-pressure, immediately usable, affordable to run at scale.</p>
      <h2>6. Tie and Dye</h2>
      <p>Vibrant, energetic, and genuinely exciting. The reveal moment when bindings come off is always memorable. No two pieces ever turn out identically.</p>
      <h2>7. Clay Art</h2>
      <p>The most tactile activity on this list. Students build small decorative pieces with air-dry clay — forgiving material that works across a wide skill range.</p>
      <h2>8. Glass Painting</h2>
      <p>Transparent glass paint on tiles or bottles creates stained-glass-style pieces. Works well as a competition format.</p>
      <h2>Book an art workshop for your school annual day</h2>
      <p>Kraftykinni runs structured art workshops for schools across Delhi, Gurgaon, and Noida, led by Shramita Govil, Fevicryl Certified Artist. All materials included. Groups from 30 to 300+ students. Starting at Rs 600 per student. Contact us to discuss your annual day date.</p>
    `,
  },

  {
    path: '/blog/art-workshop-ideas-birthday-party-delhi-ncr',
    title: 'Birthday Party Art Workshop Ideas Delhi NCR | Kraftykinni',
    description: 'Planning a birthday party in Delhi NCR? Art workshops let every guest create and take home a keepsake. ₹600/person, all materials included.',
    h1: 'Art Workshop Ideas for Birthday Parties in Delhi NCR',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Art Workshop Ideas for Birthday Parties Delhi NCR | Kraftykinni',
        'description': 'Planning a birthday party in Delhi NCR? Art workshops let every guest create and take home a keepsake. ₹600/person, all materials included.',
        'url': 'https://kraftykinni.in/blog/art-workshop-ideas-birthday-party-delhi-ncr',
        'datePublished': '2026-04-29',
        'dateModified': '2026-04-29',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/art-workshop-ideas-birthday-party-delhi-ncr' },
      },
    ],
    bodyContent: `
      <h1>Art Workshop Ideas for Birthday Parties in Delhi NCR</h1>
      <p>An art workshop changes the structure of a birthday party. Instead of a room full of people waiting for the food or half-listening to music, you get 15 to 40 people deeply absorbed in the same task — talking, comparing, helping each other, laughing at their own results. Every guest walks out with a finished artwork in hand, something they made that evening.</p>
      <h2>Best Activities for a Birthday Party</h2>
      <h3>Lippan Art</h3>
      <p>The standout choice for adult birthday parties. Participants press clay patterns and embed decorative mirrors onto a board — the finished piece is display-worthy and deeply conversational. Works for groups of 15 to 60.</p>
      <h3>Tote Bag Painting</h3>
      <p>Relaxed, easy, and always a hit. Guests paint fabric tote bags using acrylic colours and stencils. Works for mixed-age groups of 20 to 100.</p>
      <h3>Mandala Art</h3>
      <p>The right choice for milestone birthdays and wellness-themed celebrations. Meditative, absorbing, and produces impressive results regardless of artistic background.</p>
      <h3>Tie and Dye</h3>
      <p>High energy, vibrant, and exciting. The reveal moment when the ties come undone is genuinely dramatic. Best for younger adult groups and bachelorette parties.</p>
      <h3>Canvas Pouch Painting</h3>
      <p>The compact option for tighter budgets. Guests paint a small canvas pouch — practical, personal, and usable every day.</p>
      <h2>Book an Art Workshop for Your Birthday Party in Delhi NCR</h2>
      <p>Kraftykinni runs private art workshops for birthday parties, kitty parties, bachelorette celebrations, and baby showers across Delhi, Gurgaon, and Noida, led by Shramita Govil, Fevicryl Certified Artist. Starting at ₹600 per person, all materials included. Contact us via WhatsApp or the contact form to discuss your date.</p><p>Planning a party for children? See how three recent <a href="/blog/kids-birthday-party-art-workshop-delhi-noida">kids' birthday art workshops in Delhi and Noida</a> worked, from ages 4 to 11.</p>
    `,
  },
  {
    path: '/blog/bottle-lamp-art-workshop-school-delhi-ncr',
    title: 'Bottle Lamp Art Workshop for Schools Delhi NCR | Kraftykinni',
    description: 'How Jaypee Public School Noida ran Bottle Lamp Art for 150+ students using Fevicryl Mouldit. A school art activity guide for Delhi NCR.',
    h1: 'Bottle Lamp Art Workshop for Schools: How Jaypee Public School Noida Did It',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Bottle Lamp Art Workshop for Schools Delhi NCR | Kraftykinni',
        'description': 'How Jaypee Public School Noida ran Bottle Lamp Art for 150+ students using Fevicryl Mouldit. A school art activity guide for Delhi NCR.',
        'url': 'https://kraftykinni.in/blog/bottle-lamp-art-workshop-school-delhi-ncr',
        'datePublished': '2026-05-02',
        'dateModified': '2026-05-02',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/bottle-lamp-art-workshop-school-delhi-ncr' },
      },
    ],
    bodyContent: `
      <h1>Bottle Lamp Art Workshop for Schools: How Jaypee Public School Noida Did It</h1>
      <p>The Hindustan Times Lit Fest Preview at Jaypee Public School, Greater Noida, needed an art activity that would run simultaneously for over 150 students — clear steps, no prior skill required, and a finished piece every student could carry home. The answer was Bottle Lamp Art: glass bottles transformed into decorative lamps using Fevicryl Mouldit epoxy compound and Acrylic Colours.</p>
      <h2>What is Bottle Lamp Art?</h2>
      <p>Bottle Lamp Art transforms a plain glass bottle into a textured, painted decorative lamp. The surface is built up using Fevicryl Mouldit — a two-part epoxy compound — to create raised patterns directly on the bottle. Once set, the surface is painted with Fevicryl Acrylic Colours and finished with metallic accents. Mouldit sets fast enough that students complete a full piece in one 90-minute session, with no overnight drying required.</p>
      <h2>Materials Used</h2>
      <p>Fevicryl Mouldit two-part epoxy compound and Fevicryl Acrylic Colours are the core materials. All supplies — bottles, Mouldit, paints, brushes, aprons, and newspaper workspace covers — are provided by Kraftykinni. Schools supply only the venue, tables, and chairs.</p>
      <h2>How the Session Ran — Step by Step</h2>
      <p>Stage 1: Base coat on the entire bottle surface (10 minutes). Stage 2: Mouldit pattern application — flowers, geometric lines, spirals, or sculptural motifs (25 minutes). Stage 3: Detail painting in contrasting Acrylic Colours while Mouldit sets (20 minutes). Stage 4: Gold and silver highlight touches and group display photograph (15 minutes). Every student completed a finished piece in 90 minutes.</p>
      <h2>Why Bottle Lamp Art Works at Scale for Schools</h2>
      <p>Bottle Lamp Art is self-paced — faster workers add more intricate detail, slower workers produce cleaner shapes. Both look intentional. The bottle shape guides design decisions for students who say they cannot draw. The upcycling angle adds purpose that works especially well for sustainability-themed events, Earth Day programmes, and environment club activities. For school art workshops across Delhi NCR, it ranks alongside Mandala Art and Tote Bag Painting as one of the most reliable large-group formats.</p>
      <h2>Book a Bottle Lamp Art Workshop for Your School</h2>
      <p>Bottle Lamp Art is one of Kraftykinni's signature school workshop activities, conducted by Shramita Govil, Fevicryl Certified Artist. Groups from 30 to 300+ students. Pricing from ₹600 per student, all materials included. Available across Delhi, Gurgaon, and Noida. WhatsApp +91 9599622210 or book via kraftykinni.in/school-workshops.</p>
    `,
  },


  {
    path: '/blog/mothers-day-art-workshop-gift-delhi-ncr',
    title: "Mother's Day Art Workshop Gift Ideas Delhi NCR | Kraftykinni",
    description: "Skip the flowers. Gift a Mother's Day art workshop in Delhi NCR. Lippan Art, Bottle Lamp, Clay — ₹600/person, all materials included.",
    h1: "Mother's Day Art Workshop Gift Ideas in Delhi NCR — Make Something She'll Keep",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Mother's Day Art Workshop Gift Ideas Delhi NCR | Kraftykinni",
        'description': "Skip the flowers. Gift a Mother's Day art workshop in Delhi NCR. Lippan Art, Bottle Lamp, Clay — ₹600/person, all materials included.",
        'url': 'https://kraftykinni.in/blog/mothers-day-art-workshop-gift-delhi-ncr',
        'datePublished': '2026-05-05',
        'dateModified': '2026-05-05',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/mothers-day-art-workshop-gift-delhi-ncr' },
      },
    ],
    bodyContent: `
      <h1>Mother's Day Art Workshop Gift Ideas in Delhi NCR — Make Something She'll Keep</h1>
      <p>Flowers wilt by Tuesday. But a Lippan Art plaque with "MOM" raised in gold on teal clay goes on the shelf and stays there. This Mother's Day (May 10, 2026), give her an experience she makes with her own hands — a guided art workshop in Delhi, Gurgaon, or Noida that produces a keepsake she takes home and keeps for years.</p>
      <h2>Why an Art Workshop Works as a Mother's Day Gift</h2>
      <p>In a guided art session, she is not a passive recipient — she is shaping clay, placing mirrors, painting a bottle, mixing colours. The process itself is the experience: absorbing, tactile, and genuinely calming. The finished piece she takes home carries the memory of the afternoon. Kraftykinni sessions accommodate groups from 10 to 100+ with all materials included from Rs 600 per person.</p>
      <h2>Best Workshops for Mother's Day</h2>
      <p>Lippan Art: a Kutch folk craft where raised clay patterns and embedded mirrors create a striking wall piece. Kraftykinni creates custom MOM and Maa motif Lippan plaques as keepsakes. Bottle Lamp Art: participants paint a glass bottle with an Indian motif, sunset scene, or floral design. Clay Art: tactile and therapeutic, producing handmade sculpted keepsakes in a single 1.5 to 2 hour session.</p>
      <h2>Private Mother's Day Workshops in Delhi NCR</h2>
      <p>Kraftykinni runs private sessions for groups of 15 to 100+ at a venue of your choice — home, community hall, club, or residential complex. All sessions facilitated by Shramita Govil, Fevicryl Certified Artist. Pricing from Rs 600 per person, all materials included. Online workshops with shipped kits available pan-India. WhatsApp +91 9599622210 to book.</p>
    `,
  },

  {
    path: '/blog/clay-trinket-painting-workshop-cars24-gurgaon',
    title: 'Clay Trinket Workshop — Cars24 Gurgaon | Kraftykinni',
    description: '40 Cars24 employees made hand-painted clay trinkets using Fevicryl Mouldit at their Gurgaon office. A relaxed, creative corporate team session.',
    h1: 'Clay Trinket Painting Workshop at Cars24 Gurgaon — 40 Participants, One Relaxing Afternoon',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Clay Trinket Painting Workshop — Cars24 Gurgaon | Kraftykinni',
        'description': '40 Cars24 employees made hand-painted clay trinkets using Fevicryl Mouldit at their Gurgaon office. A relaxed, creative corporate team session.',
        'url': 'https://kraftykinni.in/blog/clay-trinket-painting-workshop-cars24-gurgaon',
        'datePublished': '2026-04-29',
        'dateModified': '2026-04-29',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/clay-trinket-painting-workshop-cars24-gurgaon' },
      },
    ],
    bodyContent: `<h1>Clay Trinket Painting Workshop at Cars24 Gurgaon — 40 Participants, One Relaxing Afternoon</h1>
      <p>On 29 April 2026, 40 Cars24 employees in Gurgaon sat down at tables covered in newspaper, picked up brushes, and spent two hours making hand-painted clay trinkets. They had no art experience requirement. They had Fevicryl Mouldit clay, a set of acrylic colours, and a facilitator walking them through every step. By the end, every single person left holding something they made themselves.</p>
      <h2>What is Clay Trinket Painting?</h2>
      <p>Clay Trinket Painting is a Kraftykinni workshop where participants shape and paint small decorative objects using Fevicryl Mouldit air-dry clay. Mouldit is a professional-grade modelling compound that air-dries to a firm, paintable surface — no kiln, no specialist equipment required. Participants shape their trinket — a heart, a circle, a free-form dish — let it set slightly, then paint it with Fevicryl acrylic colours using fine brushes. The result is a small, personal, handmade object that feels genuinely crafted, not like a generic craft kit.</p>
      <h2>How the Cars24 Session Ran</h2>
      <p>Shramita arrived at the Cars24 Gurgaon office with all materials: Fevicryl Mouldit clay packs, acrylic colour sets, brushes, water cups, palette plates, and newspaper table covers. Setup took 20 minutes. Participants were seated in groups of four to five at tables — a layout that naturally encouraged conversation and colour-sharing without forcing interaction. Shramita opened with a five-minute demonstration: how to condition the clay, how to shape it without cracking, how to create smooth edges. Then the room got to work. What followed was two hours of focused, low-pressure creativity. Some participants painted detailed patterns — cherries, strawberries, geometric lines. Others went abstract. A few spent the first 20 minutes shaping their clay with obvious care before picking up a brush. Nobody asked whether they were doing it right.</p>
      <h2>What 40 Corporate Participants Made</h2>
      <p>Heart-shaped trinket dishes with floral and fruit motifs. Round coaster-style pieces with landscape paintings. Abstract colour-block objects. Character illustrations on clay surfaces. Every participant's trinket was different because every decision — the shape, the palette, the subject — was entirely theirs. That is the consistent outcome of Clay Trinket Painting: 40 people in the same room with the same materials, and 40 completely distinct finished objects.</p>
      <h2>Why It Worked for a Corporate Team</h2>
      <p>Corporate art workshops work because they lower the social stakes. There is no scoreboard, no performance, no seniority. When a director and a junior analyst are both trying to figure out how to paint a strawberry on a clay heart, hierarchy disappears. The shared technical challenge — and the shared mild confusion — levels the room. By the time people are comparing finished pieces, they have been talking naturally for two hours. That is what team-building actually looks like when it works. Cars24 ran this session mid-week, and the feedback from participants was consistent: it was relaxing in a way they did not expect a work activity to be. The combination of working with clay (tactile, grounding) and painting (focused, absorbing) produces a genuine decompression effect. Participants described it as calming without being passive — they were making something real.</p>
      <h2>Book a Similar Workshop for Your Team</h2>
      <p>Kraftykinni runs Clay Trinket Painting sessions for corporate groups across Delhi, Gurgaon, and Noida, led by Shramita Govil, Fevicryl Certified Artist. All materials are provided and included in the price. Shramita handles setup and cleanup — your team just needs tables, chairs, and two hours. Groups from 20 to 200+. Pricing from Rs 600 per person. WhatsApp +91 9599622210 or visit kraftykinni.in to book.</p>
    `,
  },

  {
    path: '/blog/summer-art-workshop-for-schools-delhi-ncr',
    title: 'Summer Art Workshops for Schools Delhi NCR | Kraftykinni',
    description: 'Planning a summer art workshop for your school in Delhi NCR? Covers activities, age groups & sizes. Facilitator travels to you. ₹600/student.',
    h1: 'Summer Art Workshops for Schools in Delhi NCR — A Complete Planning Guide',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Summer Art Workshops for Schools Delhi NCR | Kraftykinni',
        'description': 'Planning a summer art workshop for your school in Delhi NCR? Covers activities, age groups & sizes. Facilitator travels to you. ₹600/student.',
        'url': 'https://kraftykinni.in/blog/summer-art-workshop-for-schools-delhi-ncr',
        'datePublished': '2026-05-08',
        'dateModified': '2026-05-08',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/summer-art-workshop-for-schools-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Summer Art Workshops for Schools in Delhi NCR — A Complete Planning Guide</h1>
      <p>Summer is the one window in the school calendar where there's room to try something outside the syllabus. No exam pressure, smaller groups, and students who actually want to be there — the conditions for a genuinely great workshop are perfect. Over the past two years, Kraftykinni has run summer art workshops at schools across Delhi, Gurgaon, and Noida — from single half-day sessions for 30 students to multi-day programmes for 300+ across different grade batches.</p>
      <h2>Why a Summer Workshop Is Different from a Regular School Art Session</h2>
      <p>The best school art workshops happen when students are not being assessed. Summer workshops remove that pressure entirely. Students attend because they want to, and the facilitator is an external artist rather than the class teacher. Both conditions change the energy in the room significantly.</p>
      <h2>Photo Frame Craft — the Standout Summer Activity for Schools</h2>
      <p>Photo frame making has become one of the most requested summer activities for schools in Delhi NCR. Every student works with craft materials — popsicle sticks, acrylic colours, Fevicryl clay, mirrors, and decorative elements — to build and personalise a photo frame they can place their own photograph in. The result is functional, personal, and immediately meaningful.</p>
      <h2>Lippan Art — the Top Pick for Senior School Groups (Classes 7–12)</h2>
      <p>For senior school groups, Lippan Art consistently produces the strongest outcomes. The craft requires patience and precision, which engages older students differently from a painting task. The finished pieces look genuinely impressive — the mirror-work effect is dramatic and display-ready.</p>
      <h2>Mandala Art — the Ideal Activity for Mixed-Ability Groups</h2>
      <p>Mandala Art works well for summer school workshops because it democratises artistic ability. Students build concentric geometric patterns using dotting tools and acrylic paint. The activity is genuinely meditative, and teachers frequently comment that they see usually restless students become completely absorbed.</p>
      <h2>Bottle Lamp Art — the High-Impact Activity for School Events</h2>
      <p>Students decorate glass bottles using Fevicryl Mouldit clay and acrylic colours, transforming them into decorative lamps. The upcycling narrative gives teachers a curriculum connection point. At Jaypee Public School in Noida, 150+ students completed Bottle Lamp Art pieces in a single afternoon session.</p>
      <h2>Tie & Dye — the Activity That Works for Any Age</h2>
      <p>For primary school students (Class 3 and below), Tie & Dye is the most reliable choice. The moment of reveal — when students untie their fabric and see what they have created — is one of the most reliably joyful moments in a school workshop context.</p>
      <h2>Book a Summer Workshop for Your School</h2>
      <p>Kraftykinni runs summer art workshops for schools across Delhi, Gurgaon, and Noida, led by Shramita Govil, Fevicryl Certified Artist. All materials are included. Groups from 30 students to full school batches of 300+. Starting at ₹600 per student. WhatsApp +91 9599622210 or visit kraftykinni.in/school-workshops to enquire.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What is the best summer art activity for school students in Delhi NCR?</h3>
      <p>For primary school students (Class 3–5), Tie & Dye and Photo Frame Craft work best. For middle and senior school students (Class 6–12), Lippan Art and Mandala Art consistently produce the most impressive finished pieces.</p>
      <h3>How much does a summer art workshop for a school cost in Delhi NCR?</h3>
      <p>Kraftykinni charges ₹600 to ₹800 per student with all materials included. Smaller batches of 30–50 students are priced at ₹800 per student; batches of 50–100 at ₹700; batches above 100 at ₹600.</p>
      <h3>Can Kraftykinni conduct a summer workshop at our school premises?</h3>
      <p>Yes. All materials, table covers, aprons, and cleanup supplies are transported and managed by the facilitator. You only need to provide tables, chairs, and the space.</p>
      <h3>How far in advance should we book a summer school workshop?</h3>
      <p>May and early June are the busiest months. For dates in this period, booking 4–6 weeks in advance is strongly recommended.</p>
      <h3>What grade levels are suitable for a school summer art workshop?</h3>
      <p>Kraftykinni runs workshops for students from Class 3 through Class 12 and college groups. Activity recommendations are tailored by age group.</p>
      <h3>Can a summer art workshop be integrated into an existing school summer camp programme?</h3>
      <p>Yes — many schools in Delhi NCR use Kraftykinni for one or two art sessions within a broader summer camp timetable. Sessions run for 90 minutes per batch.</p>
    `,
  },

  {
    path: '/blog/fathers-day-gift-ideas-art-workshop-delhi-ncr-2026',
    title: "Father's Day Art Workshop Gift Ideas 2026 | Kraftykinni",
    description: "Handmade Father's Day gift workshops in Delhi NCR — Clay Magnet, Bottle Art & Clay Trinket. Guided sessions from ₹600/person, all materials included.",
    h1: "Father's Day Gift Ideas 2026 — Handmade Art Workshops in Delhi NCR",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Father's Day Art Workshop Gift Ideas 2026 | Kraftykinni",
        'description': "Handmade Father's Day gift workshops in Delhi NCR — Clay Magnet, Bottle Art & Clay Trinket. Guided sessions from ₹600/person, all materials included.",
        'url': 'https://kraftykinni.in/blog/fathers-day-gift-ideas-art-workshop-delhi-ncr-2026',
        'datePublished': '2026-05-18',
        'dateModified': '2026-05-18',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/fathers-day-gift-ideas-art-workshop-delhi-ncr-2026' },
      },
    ],
    bodyContent: `<h1>Father's Day Gift Ideas 2026 — Handmade Art Workshops in Delhi NCR</h1>
      <p>A tie he won't wear. A grooming kit he has three of. A "World's Best Dad" mug that joins the other two in the back of the cupboard. Father's Day is 15 June 2026. Kraftykinni workshops solve this in two ways: you can create a handmade gift for him — a Fevicryl Mouldit Clay Fridge Magnet, Father's Day Special Bottle Art piece, Clay Bottle Art décor, or a handmade Clay Trinket — in a guided session. Or you can gift him the experience itself: a shared afternoon where Dad gets to make something with his own hands.</p>
      <h2>Why a Handmade Gift Lands Differently on Father's Day</h2>
      <p>Most Father's Day gifts are purchases — perfectly fine, and perfectly forgettable inside two weeks. A handmade gift carries something different: the visible fact that someone spent time and attention making it. The imperfection is part of the message. Kraftykinni sessions produce exactly this kind of object. They're not craft kits where you assemble pre-cut pieces. You shape the clay, apply the Mouldit, mix the colours, and make the decisions. The result is yours — and when you give it to your father, he knows it too.</p>
      <h2>Best Kraftykinni Workshops for Father's Day Gifts</h2>
      <p>Four activities produce the strongest Father's Day results — each for different reasons and different creative abilities.</p>
      <h3>1. Fevicryl Mouldit Clay Fridge Magnet — a handmade keepsake Dad will actually keep</h3>
      <p>Participants use Fevicryl Mouldit clay and acrylic colours to create customised fridge magnets with personalised Father's Day themes and messages — "Dad", hearts, flowers, messages, or decorative elements that reflect your father's personality. Beginner-friendly, relaxing, and highly personalised. Duration: 60 to 90 minutes. Works well for personal sessions and private groups of 15–60 participants.</p>
      <h3>2. Father's Day Special Bottle Art — creative handmade bottle décor for Dad</h3>
      <p>Father's Day Special Bottle Art transforms ordinary bottles into beautiful handmade art pieces using paints, textures, and decorative detailing. Participants paint and customise bottles with Father's Day themes, messages, and personalised creative designs. Every participant creates their own unique design, making each bottle a one-of-a-kind Father's Day keepsake.</p>
      <h3>3. Clay Bottle Art — artistic handmade bottle decoration workshop</h3>
      <p>Clay Bottle Art combines bottle decoration with creative clay detailing techniques to produce aesthetic handmade décor pieces. Participants work with clay textures, acrylic colours, and artistic embellishments to transform simple bottles into personalised Father's Day creations. Duration: 1.5 to 2 hours with all materials included.</p>
      <h3>4. Clay Trinket — a small handmade Father's Day keepsake</h3>
      <p>Clay Trinket workshops create small handmade decorative keepsakes for Father's Day gifting. Participants learn simple clay crafting techniques to create personalised trinkets using textures, colours, and creative decorative elements. Works especially well for children, beginners, school workshops, and family-friendly Father's Day events.</p>
      <h2>How to Book a Father's Day Workshop in Delhi NCR</h2>
      <p>Kraftykinni runs private Father's Day workshop sessions for groups of 10 to 100+ participants across Delhi, Gurgaon, and Noida. Sessions come to you — at home, at a residential club, at an office, or at any hired venue. All materials are brought and set up by the facilitator. Pricing from ₹600 per person with all materials included. All sessions are led by Shramita Govil, Fevicryl Certified Artist. WhatsApp +91 9599622210 to book. Minimum 7 days notice required; 2–3 weeks recommended for June dates.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What are the best handmade Father's Day gift ideas from an art workshop in Delhi NCR?</h3>
      <p>The most popular handmade Father's Day gifts from Kraftykinni workshops are Fevicryl Mouldit Clay Fridge Magnets, Father's Day Special Bottle Art pieces, Clay Bottle Art décor, and handmade Clay Trinkets. All can be made in a single guided session of 90 minutes to 2 hours, with all materials included from ₹600 per person.</p>
      <h3>Can I book a private Father's Day art workshop for a family group in Delhi NCR?</h3>
      <p>Yes. Kraftykinni runs private sessions for groups from 10 to 100+ participants at your home, club, residential society, or any venue in Delhi, Gurgaon, or Noida. All materials are brought to you. WhatsApp +91 9599622210 with your date, group size, and preferred activity. Minimum 7 days notice required.</p>
      <h3>How much does a Father's Day art workshop cost in Delhi NCR?</h3>
      <p>Kraftykinni Father's Day workshops start at ₹600 per person with all materials included — clay, paints, brushes, workspace covers, and a take-home finished piece. Private groups of 10–25 participants are the most popular format for families.</p>
    `,
  },

  {
    path: '/blog/world-environment-day-upcycled-bottle-art-workshop-delhi-ncr',
    title: 'World Environment Day 2026 Bottle Art | Kraftykinni',
    description: 'Celebrate World Environment Day 2026 with upcycled bottle art. Turn old bottles into mandala planters and décor. Workshops across Delhi NCR.',
    h1: 'World Environment Day 2026 — How Upcycled Bottle Art Makes Sustainability Hands-On',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'World Environment Day 2026 — How Upcycled Bottle Art Makes Sustainability Hands-On',
        'description': 'Celebrate World Environment Day 2026 with upcycled bottle art. Turn old bottles into mandala planters and décor. Workshops across Delhi NCR.',
        'url': 'https://kraftykinni.in/blog/world-environment-day-upcycled-bottle-art-workshop-delhi-ncr',
        'datePublished': '2026-05-30',
        'dateModified': '2026-05-30',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/world-environment-day-upcycled-bottle-art-workshop-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>World Environment Day 2026 — How Upcycled Bottle Art Makes Sustainability Hands-On</h1>
      <p>World Environment Day falls on 5 June every year — and for most people, it goes by as a scroll through green-tinted social posts and a mental note to do something more sustainable. Kraftykinni offers a different kind of celebration: one where you sit down with a discarded bottle, a brush, and some paint — and turn the thing you were about to throw away into something you actually want to keep.</p>
      <h2>Why Bottle Art Is the Right Activity for Environment Day</h2>
      <p>Bottle art workshops start with what most people would call waste: old glass bottles, empty jam jars, used plastic containers. By the end of 90 minutes, every participant has a decorated planter, a vase, or a home décor piece sitting in front of them. The material transformation is visible and immediate — a hands-on demonstration of upcycling that no presentation can replicate. For schools, it connects craft to the Environment Day lesson naturally. For corporate teams, it works as a CSR or sustainability week activity that runs indoors and produces a take-home piece. For private groups, it is a meaningful afternoon that leaves everyone with something made from something they would have discarded.</p>
      <h2>What Upcycled Bottle Art Looks Like in Practice</h2>
      <p>Dot mandala bottle planters — small black-painted bottles with hand-dotted mandala patterns in jewel colours, topped with greenery — are one of Kraftykinni's most requested Environment Day formats. The technique is the same dot-mandala method used in Mandala Art workshops, applied to a three-dimensional surface. The results are striking enough to sit on a desk or windowsill permanently.</p>
      <h2>Message Bottles — Making Sustainability Personal</h2>
      <p>Message bottle art gives every piece a personal dimension. Participants paint a word or phrase onto the bottle surface — "Home Sweet Home", "Love", "Family" — and the message becomes part of the design. Because no two people paint the same way, no two bottles ever look identical. Jute twine and dried flower finishing details move the result from craft project to something that could sit on a café shelf or a living room sideboard.</p>
      <h2>The Workshops Kraftykinni Runs for Environment Day</h2>
      <p>Kraftykinni runs two primary formats for World Environment Day: Bottle Art Workshop (90 minutes, groups of 20 to 200+) where participants decorate upcycled bottles using Fevicryl colours, lettering, and decorative finishes; and Dot Mandala Planter Workshop (step-by-step guided, no experience needed, groups of 30 to 150). Both are led by Shramita Govil, Fevicryl Certified Artist, and available across Delhi, Gurgaon, and Noida, and online pan-India with shipped material kits. Pricing from ₹600 per person, all materials included.</p>
      <h2>How to Book for World Environment Day 2026</h2>
      <p>World Environment Day is 5 June 2026. Minimum 7 days advance notice required; 2 to 3 weeks strongly recommended for June dates. WhatsApp +91 9599622210 with your date, location, group size, and preferred activity. Confirmation within 24 hours.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What craft activity is best for World Environment Day for a school in Delhi NCR?</h3>
      <p>Upcycled bottle art and dot mandala planter workshops are the strongest options for Environment Day school events. Both use discarded bottles as the creative material, giving the session a direct sustainability message. Groups of 30 to 300 students across Delhi, Gurgaon, and Noida. All materials included from ₹600 per student.</p>
      <h3>Can Kraftykinni run an Environment Day workshop at our corporate office in Delhi NCR?</h3>
      <p>Yes. Kraftykinni runs corporate bottle art and dot mandala workshops for Environment Day CSR events at offices across Delhi, Gurgaon, and Noida. Group sizes from 20 to 200+. Starting at ₹600 per person, all materials included. WhatsApp +91 9599622210 with your date and group size.</p>
      <h3>What is upcycled bottle art and how is it sustainable?</h3>
      <p>Upcycled bottle art transforms discarded glass or plastic bottles into decorated home décor, planters, or vases using paint, clay, and craft materials. The bottle you would throw away becomes the art piece you take home — a practical, hands-on demonstration of the reduce-reuse-recycle principle.</p>
      <h3>How much does a World Environment Day art workshop cost in Delhi NCR?</h3>
      <p>Kraftykinni Environment Day workshops start at ₹600 per person for groups of 100 and above, ₹700 for groups of 50 to 100, and ₹800 for groups of 20 to 50. All materials included. No additional venue or logistics charges.</p>
    `,
  },

  {
    path: '/blog/independence-day-bottle-art-workshop-delhi-ncr',
    title: 'Independence Day Bottle Art Workshop Delhi NCR | Kraftykinni',
    description: 'Celebrate Independence Day 2026 with tricolour bottle art and Har Ghar Tiranga jars. Hands-on workshops for schools, offices and families across Delhi NCR.',
    h1: 'Independence Day 2026 — Tricolour Bottle Art & Har Ghar Tiranga Workshops in Delhi NCR',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Independence Day 2026 — Tricolour Bottle Art & Har Ghar Tiranga Workshops in Delhi NCR',
        'description': 'Celebrate Independence Day 2026 with tricolour bottle art and Har Ghar Tiranga jars. Hands-on workshops for schools, offices and families across Delhi NCR.',
        'url': 'https://kraftykinni.in/blog/independence-day-bottle-art-workshop-delhi-ncr',
        'datePublished': '2026-07-24',
        'dateModified': '2026-07-24',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/independence-day-bottle-art-workshop-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Independence Day 2026 — Tricolour Bottle Art & Har Ghar Tiranga Workshops in Delhi NCR</h1>
      <p>Independence Day this year falls on a Saturday — which gives schools, offices, and families a rare window to turn the flag hoisting and patriotic songs into something people actually make with their hands. Kraftykinni's Independence Day bottle art takes an ordinary bottle or jar, adds tricolour paint, a monument mural, or a Har Ghar Tiranga-style tag, and hands people a finished piece by the end of the session.</p>
      <h2>Why Bottle Art Works So Well for Independence Day</h2>
      <p>Independence Day events tend to default to a flag hoisting and a patriotic playlist — fine, but rarely something a participant keeps. Bottle art changes that: a group sits down with paints and a plain bottle, and 60 to 90 minutes later everyone has a tricolour vase, a monument-mural bottle, or a set of Har Ghar Tiranga jars in front of them. For schools, it works as a class activity or a station at a bigger 15 August celebration. For corporate teams, a session at the town hall fits naturally alongside the flag hoisting without needing outdoor space. For private groups, housing societies and family gatherings get a genuinely festive activity where the tricolour theme does the decorating for you.</p>
      <h2>What Independence Day Bottle Art Looks Like in Practice</h2>
      <p>Monument-mural bottles use an arch or monument silhouette painted in blue against a bright orange-and-white bottle, finished with a small flag on a stick and a "Proud to Be Indian" tag, with silver-dipped dried flowers for a gift-worthy finish. Har Ghar Tiranga jars take their name from India's flag campaign: three small bottles in saffron, white, and green get polka dots and a hand-painted flower, then a round tag reading हर, घर, and तिरंगा, so the three jars read as one phrase when displayed together.</p>
      <h2>The Workshops Kraftykinni Runs for Independence Day</h2>
      <p>Independence Day bottle art runs as part of Kraftykinni's existing Bottle Lamp Art workshop, adapted with a tricolour theme for the season, using Fevicryl acrylic colours and finishing elements like dried flowers, twine, and flags. A single-bottle session runs 60 to 90 minutes; a three-jar Har Ghar Tiranga set runs closer to 90 minutes. Both formats work for groups of 15 to 200+ across Delhi, Gurgaon, and Noida, led by Shramita Govil, Fevicryl Certified Artist, with online kits available pan-India.</p>
      <h2>How to Book for Independence Day 2026</h2>
      <p>Independence Day is 15 August 2026. Minimum 7 days advance notice required; 2 to 3 weeks recommended given seasonal demand. WhatsApp +91 9599622210 with your date, location, group size, and preferred format. Confirmation within 24 hours.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What craft activity works best for Independence Day in a Delhi NCR school?</h3>
      <p>Tricolour monument-mural bottle art and Har Ghar Tiranga jar sets are the strongest options, producing a finished take-home piece within a single art period. Groups of 20 to 300+ across Delhi, Gurgaon, and Noida, from ₹600 per student.</p>
      <h3>Can Kraftykinni run an Independence Day workshop at our corporate office in Delhi NCR?</h3>
      <p>Yes. Kraftykinni runs corporate Independence Day bottle art sessions at offices across Delhi, Gurgaon, and Noida. Group sizes from 20 to 200+, starting at ₹600 per person, all materials included. WhatsApp +91 9599622210 with your date and group size.</p>
      <h3>What is Har Ghar Tiranga bottle art?</h3>
      <p>Har Ghar Tiranga bottle art takes its name from India's "every home, a tricolour" flag campaign. Participants paint three small bottles — saffron, white, and green — with a hand-painted flower and a Hindi tag, so the set together reads हर घर तिरंगा.</p>
      <h3>How much does an Independence Day art workshop cost in Delhi NCR?</h3>
      <p>Kraftykinni Independence Day workshops start at ₹600 per person for groups of 100+, ₹700 for groups of 50 to 100, and ₹800 for groups of 20 to 50. All materials included, no additional venue or logistics charges.</p>
    `,
  },

  {
    path: '/blog/raksha-bandhan-mdf-fridge-magnet-workshop-delhi-ncr',
    title: 'Raksha Bandhan MDF Fridge Magnet Workshop | Kraftykinni',
    description: 'Celebrate Raksha Bandhan 2026 with hand-painted MDF fridge magnet gifts for siblings. Personalised workshops for schools, offices, families in Delhi NCR.',
    h1: 'Raksha Bandhan 2026 — Hand-Painted MDF Fridge Magnet Gifts for Siblings in Delhi NCR',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Raksha Bandhan 2026 — Hand-Painted MDF Fridge Magnet Gifts for Siblings in Delhi NCR',
        'description': 'Celebrate Raksha Bandhan 2026 with hand-painted MDF fridge magnet gifts for siblings. Personalised workshops for schools, offices, families in Delhi NCR.',
        'url': 'https://kraftykinni.in/blog/raksha-bandhan-mdf-fridge-magnet-workshop-delhi-ncr',
        'datePublished': '2026-07-25',
        'dateModified': '2026-07-25',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/raksha-bandhan-mdf-fridge-magnet-workshop-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Raksha Bandhan 2026 — Hand-Painted MDF Fridge Magnet Gifts for Siblings in Delhi NCR</h1>
      <p>Raksha Bandhan this year falls on Friday, 28 August — a little over four weeks from now, and enough runway for a gift that takes more than a five-minute online order. Kraftykinni's Raksha Bandhan MDF plaque workshop gives siblings a different kind of rakhi gift: a hand-painted wooden plaque or fridge magnet, personalised with a name, a private joke, or a message a store-bought rakhi hamper never quite manages.</p>
      <h2>Why a Hand-Painted Plaque Beats a Store-Bought Rakhi Gift</h2>
      <p>Most Raksha Bandhan gifts follow the same script: a rakhi, sweets, an envelope — fine, but rarely something the sibling actually made. A Kraftykinni MDF plaque workshop changes that: participants paint a message onto a plain wooden shape themselves. For schools, a pre-Raksha Bandhan art period turns a classroom craft session into a real Rakhi gift. For corporate teams, a plaque or fridge magnet session doubles as a festive employee engagement activity in the run-up to 28 August. For private groups, sisters and brothers can turn gift-shopping into an afternoon spent painting together.</p>
      <h2>What Raksha Bandhan Plaque Art Looks Like in Practice</h2>
      <p>One of the most requested formats is the sibling-on-a-sofa design — two painted figures wrestling over a TV remote, painted in warm orange and teal with polka-dot upholstery detail. It reads as affectionate teasing rather than generic décor, and it's usually the plaque siblings laugh at hardest when they unwrap it.</p>
      <h2>The Tom & Jerry Bond Plaque</h2>
      <p>A teal rectangular plaque reading "Tom & Jerry Bond — We Love, Fight, Care" pairs two painted figures holding hands with a caption that sums up most sibling relationships in five words. Because every piece is hand-painted, no two plaques look identical even when participants choose the same quote.</p>
      <h2>Making It a Family Set</h2>
      <p>For siblings with more than one brother or sister to acknowledge, a circular hoop-style plaque reading "We don't need a superhero, we have a little brother" — painted across a teal-to-blue ombré background with three figures — works well as one keepsake representing the whole sibling group.</p>
      <h2>The Workshop Kraftykinni Runs for Raksha Bandhan</h2>
      <p>Kraftykinni runs this as part of its existing MDF Fridge Magnet workshop, adapted with Raksha Bandhan quotes and sibling-themed illustrations. Participants paint with Fevicryl acrylic colours on pre-cut MDF shapes using stencils or freehand lettering — no experience needed. Sessions are led by Shramita Govil, Fevicryl Certified Artist. Each participant typically finishes 2 to 3 pieces in a 1 to 2 hour session, for groups of 20 to 200+ across Delhi, Gurgaon, and Noida, with online kits shipped pan-India. All materials included.</p>
      <h2>How to Book for Raksha Bandhan 2026</h2>
      <p>Raksha Bandhan 2026 is 28 August 2026. Minimum 7 days advance notice required; 2 to 3 weeks recommended for dates near 28 August. WhatsApp +91 9599622210 with your date, location, group size, and preferred format. Confirmation within 24 hours.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What craft activity works best for Raksha Bandhan in a Delhi NCR school?</h3>
      <p>Hand-painted MDF plaques and fridge magnets are the strongest options, letting students personalise a wooden plaque for a sibling within a single art period. Groups of 20 to 300+ across Delhi, Gurgaon, and Noida, from ₹600 per student.</p>
      <h3>Can Kraftykinni run a Raksha Bandhan workshop at our corporate office in Delhi NCR?</h3>
      <p>Yes. Kraftykinni runs corporate MDF plaque and fridge magnet sessions for Raksha Bandhan at offices across Delhi, Gurgaon, and Noida. Group sizes from 20 to 200+, starting at ₹600 per person, all materials included. WhatsApp +91 9599622210 with your date and group size.</p>
      <h3>Can MDF plaques be personalised with a sibling's name or a specific message?</h3>
      <p>Yes. Participants paint any message or illustration they choose, including a sibling's name or a private joke, guided by stencils or freehand lettering. Popular formats include quote plaques, couch-scene magnets, and multi-figure hoop designs.</p>
      <h3>How much does a Raksha Bandhan art workshop cost in Delhi NCR?</h3>
      <p>Kraftykinni Raksha Bandhan workshops start at ₹600 per person for groups of 100+, ₹700 for groups of 50 to 100, and ₹800 for groups of 20 to 50. All materials included, no additional venue or logistics charges.</p>
    `,
  },

  {
    path: '/blog/friendship-day-photo-magnet-workshop-delhi-ncr',
    title: 'Friendship Day Photo Magnet Workshop | Kraftykinni',
    description: 'Celebrate Friendship Day 2026 with hand-painted photo magnets for best friends. Personalised MDF magnet workshops in Delhi, Gurgaon and Noida.',
    h1: 'Friendship Day 2026 — Hand-Painted Photo Magnets for Best Friends in Delhi NCR',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Friendship Day 2026 — Hand-Painted Photo Magnets for Best Friends in Delhi NCR',
        'description': 'Celebrate Friendship Day 2026 with hand-painted photo magnets for best friends. Personalised MDF magnet workshops in Delhi, Gurgaon and Noida.',
        'url': 'https://kraftykinni.in/blog/friendship-day-photo-magnet-workshop-delhi-ncr',
        'datePublished': '2026-07-28',
        'dateModified': '2026-07-28',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/friendship-day-photo-magnet-workshop-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Friendship Day 2026 — Hand-Painted Photo Magnets for Best Friends in Delhi NCR</h1>
      <p>Friendship Day falls on Sunday, 2 August this year — less than a week away. Kraftykinni's photo magnet workshop gives a friend group a different kind of gift: a hand-painted MDF magnet with an actual photo of the two of you set into a painted frame, made by hand rather than picked off a shelf.</p>
      <h2>Why a Photo Magnet Beats a Store-Bought Friendship Band</h2>
      <p>Most Friendship Day gifts follow the same script: a band, a card, a box of chocolates — fine, but none of it something either friend actually made. A Kraftykinni photo magnet workshop changes that: participants paint a frame around a printed photo of themselves and a friend, finished with hand-sculpted details. For schools and colleges, a pre-Friendship Day art period turns a classroom craft session into a real gift. For corporate teams, a photo magnet session doubles as a festive employee engagement activity around 2 August. For private groups, a friend circle can turn Friendship Day plans into an afternoon of painting together.</p>
      <h2>Works for Any Duo</h2>
      <p>The format isn't limited to one photo style — a round frame with a polka-dot border and a hand-sculpted rose works just as well for any pair, with painting choices entirely up to whoever's holding the brush.</p>
      <h2>The Batch Reunion Magnet</h2>
      <p>For friend groups from school or college, a themed magnet works particularly well — a circular frame with a "Class Of" illustration and hand-sculpted details around the edge, a popular pick when a batch of friends wants one keepsake that nods to where the friendship started.</p>
      <h2>Personalising With a Name</h2>
      <p>Not every piece needs a photo. A name, a heart, and a few hand-sculpted flowers on a painted MDF base is its own kind of Friendship Day keepsake, useful when a friend prefers a nameplate-style gift over a photo piece.</p>
      <h2>The Workshop Kraftykinni Runs for Friendship Day</h2>
      <p>Kraftykinni runs this as part of its existing MDF Fridge Magnet workshop, adapted with photo transfers and Friendship Day details. Participants paint pre-cut MDF shapes with Fevicryl acrylic colours and finish them with hand-sculpted clay details — no experience needed. Sessions are led by Shramita Govil, Fevicryl Certified Artist. Each participant typically finishes 1 to 2 pieces in a 1 to 2 hour session, for groups of 20 to 200+ across Delhi, Gurgaon, and Noida, with online kits shipped pan-India.</p>
      <h2>How to Book for Friendship Day 2026</h2>
      <p>Friendship Day 2026 is 2 August 2026 — less than a week away. WhatsApp +91 9599622210 as soon as possible with your date, location, group size, and the photos you'd like used; confirmation within 24 hours on whether it can be arranged in time.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What craft activity works best for Friendship Day in Delhi NCR?</h3>
      <p>Hand-painted MDF photo magnets are the strongest option — friends personalise a wooden magnet with a printed photo within a single session. Groups of 20 to 200+ across Delhi, Gurgaon, and Noida, from ₹600 per person.</p>
      <h3>Can Kraftykinni run a Friendship Day workshop at our corporate office in Delhi NCR?</h3>
      <p>Yes. Kraftykinni runs corporate photo magnet sessions for Friendship Day at offices across Delhi, Gurgaon, and Noida. Group sizes from 20 to 200+, starting at ₹600 per person, all materials included. WhatsApp +91 9599622210 with your date and group size.</p>
      <h3>Can the magnet include an actual photo of us?</h3>
      <p>Yes. Each photo magnet is built around a printed photo set into a hand-painted MDF frame. It helps to share the image you want used when you confirm your booking so it is ready in time.</p>
      <h3>How much does a Friendship Day photo magnet workshop cost in Delhi NCR?</h3>
      <p>Kraftykinni Friendship Day workshops start at ₹600 per person for groups of 100+, ₹700 for groups of 50 to 100, and ₹800 for groups of 20 to 50. All materials included, no additional venue or logistics charges.</p>
    `,
  },

  {
    path: '/blog/dot-mandala-art-corporate-workshop-noida',
    title: 'Dot Mandala Art Corporate Workshop | Kraftykinni',
    description: 'A 20-person team in Noida Sector 90 traded desks for dot mandala art with Kraftykinni — a relaxed, no-experience corporate reset. See how the session ran.',
    h1: 'Dot Mandala Art at a Noida Corporate Office — 20 People, One Desk-Side Afternoon',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Dot Mandala Art at a Noida Corporate Office — 20 People, One Desk-Side Afternoon',
        'description': 'A 20-person team in Noida Sector 90 traded desks for dot mandala art with Kraftykinni — a relaxed, no-experience corporate reset. See how the session ran.',
        'url': 'https://kraftykinni.in/blog/dot-mandala-art-corporate-workshop-noida',
        'datePublished': '2026-08-02',
        'dateModified': '2026-08-02',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/dot-mandala-art-corporate-workshop-noida' },
      },
    ],
    bodyContent: `<h1>Dot Mandala Art at a Noida Corporate Office — 20 People, One Desk-Side Afternoon</h1>
      <p>Last week, a 20-person team at an office in Noida Sector 90 didn't head offsite for their team activity. Kraftykinni brought the studio to them, straight to the office floor — keyboards pushed back, laptops closed, desks covered in palettes, dotting tools, and blank round wooden discs. By 3:00 PM they were managers, analysts, and developers. By 3:30 PM they were just people trying to keep their dot spacing even.</p>
      <h2>What Is Dot Mandala Art?</h2>
      <p>Dot Mandala Art is a variation of Kraftykinni's Mandala Art workshop built entirely from dots rather than brush strokes. Participants use fine dotting tools and acrylic paints to build symmetrical, radiating patterns one dot at a time on a round wooden or MDF base. It is slower and more meditative than free-hand painting, which is exactly why it works as a corporate reset — there is no fast way to rush a dot mandala. No prior art experience is needed.</p>
      <h2>How the Session Ran</h2>
      <p>The session ran desk-side rather than in a separate breakout room — set up directly at the team's own workstations with all materials included, no offsite venue or added logistics. The results captured very different personalities in the room: carefully detailed dot mandalas, a few serene landscape pieces, and one deeply stressed-out cartoon character that had the whole floor laughing. Every finished piece was different, even though everyone started with the same blank base and the same technique.</p>
      <h2>Why It Works as a Corporate Reset</h2>
      <p>There is something genuinely disarming about watching corporate hierarchy fall away the moment everyone is handed a paintbrush and a set of dots to fill in. For that hour, nobody was checking their inbox. "Burnout" is talked about often in workplace circles, usually as something solved with more rest — but sometimes the better reset for an overworked mind is doing something completely different with your hands for an hour, with a real object to show for it at the end.</p>
      <h2>Book a Desk-Side Dot Mandala Session for Your Team</h2>
      <p>Kraftykinni runs Dot Mandala Art as a desk-side or boardroom corporate session, led by Shramita Govil, Fevicryl Certified Artist, with no offsite venue required. Groups from 20 to 200+, across Delhi, Gurgaon, and Noida. Pricing starts at ₹600 per person, all materials included. WhatsApp +91 9599622210 to book or check availability.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What is Dot Mandala Art?</h3>
      <p>A version of mandala painting built entirely from dots rather than brush strokes, using fine dotting tools and acrylic paint on a round wooden or MDF base. It requires patience rather than prior art skill.</p>
      <h3>Can Kraftykinni run a Dot Mandala Art workshop at our office in Noida?</h3>
      <p>Yes. Kraftykinni runs desk-side and boardroom Dot Mandala Art sessions for corporate teams across Noida, Delhi, and Gurgaon, working directly at your existing office space. A recent session ran for a 20-person team at a Noida Sector 90 office.</p>
      <h3>Do participants need any art experience?</h3>
      <p>No. The activity is guided step by step and relies on repetition rather than freehand drawing skill.</p>
      <h3>How long does a Dot Mandala Art corporate session take?</h3>
      <p>A desk-side session can run in about an hour, or 1.5 to 2 hours for a fuller workshop format with a demonstration and more detailed pieces.</p>
      <h3>What does a Dot Mandala Art corporate workshop cost in Noida?</h3>
      <p>Pricing starts at ₹600 per person for groups of 100+, ₹700 for 50–100, and ₹800 for groups of 20–50. All materials included, no separate venue charge since sessions run at your own office.</p>
    `,
  },

  {
    path: '/blog/block-printing-workshop-delhi-israeli-family',
    title: 'Block Printing Workshop Delhi: Israel to India | Kraftykinni',
    description: 'A private block printing workshop in Delhi for a mother-daughter duo from Israel: the craft, the story and the fabric they took home. Book with us.',
    h1: 'A Block Printing Workshop in Delhi, for a Mother and Daughter Visiting from Israel',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'A Block Printing Workshop in Delhi, for a Mother and Daughter Visiting from Israel',
        'description': 'A private block printing workshop in Delhi for a mother-daughter duo from Israel — the craft, the story, and the fabric they took home. Book with Kraftykinni.',
        'url': 'https://kraftykinni.in/blog/block-printing-workshop-delhi-israeli-family',
        'datePublished': '2026-07-19',
        'dateModified': '2026-07-19',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/block-printing-workshop-delhi-israeli-family' },
      },
    ],
    bodyContent: `<h1>A Block Printing Workshop in Delhi, for a Mother and Daughter Visiting from Israel</h1>
      <p>Most Kraftykinni sessions are booked for a birthday, a school event, or a corporate offsite. This one was different. A mother and daughter, visiting India from Israel, reached out specifically to learn the traditional art of Indian block printing — and asked if we could teach them privately, in their hotel room, before they flew home. We said yes, and spent an afternoon sitting on the floor of their room surrounded by carved wooden blocks, small pots of colour, and a long spread of plain white fabric.</p>
      <h2>A Workshop Built Around Two People, Not Twenty</h2>
      <p>Kraftykinni sessions usually run for groups of 20, 50, sometimes 200. This one was for two — a mother and her daughter, with one facilitator and the time to explain the craft properly. This kind of one-on-one or small private session sits alongside Kraftykinni's usual private art workshops — the same craft, the same materials, just scaled down to fit a family, a couple, or a small group of friends rather than an event.</p>
      <h2>What Block Printing Actually Is</h2>
      <p>Block printing is one of India's oldest textile traditions, practised for centuries across Rajasthan and Gujarat — Bagru and Sanganer near Jaipur, and the Ajrakh work of Kutch, among others. Each pattern is carved by hand into a block of wood, usually teak or sheesham, with a separate block cut for every colour in the design. The block is pressed onto a pad loaded with fabric-safe colour, then stamped onto the cloth with even, direct pressure. The real skill is in repetition: consistent spacing and alignment across the whole length of fabric.</p>
      <h2>The Paint Drop That Almost Ruined a Hotel Bedsheet</h2>
      <p>They were doing so well until a single bright drop of paint landed right on the hotel's white bedsheet. For a second, everyone froze, then came the shared panic of scrubbing it clean before the hotel staff noticed. The stress turned into a proper laughing fit almost immediately after, and it set the tone for the rest of the session.</p>
      <h2>A Fabric Piece Worth Carrying Home to Israel</h2>
      <p>By the end of the afternoon, the plain white fabric was covered in leaf motifs and small flowers — a full repeating pattern built stamp by stamp across the entire length. Sharing a piece of Indian craft heritage with someone from across the world, and watching it travel back to Israel in a suitcase, is one of the more rewarding parts of running Kraftykinni.</p>
      <h2>Why Private Sessions Work Well for Visitors to India</h2>
      <p>A private session fits around a travel itinerary rather than the other way round, and it can run wherever the guest already is — a hotel room, a serviced apartment, or a private residence. It works well for families, small friend groups, or a parent and child looking for a hands-on introduction to an Indian craft.</p>
      <h2>Book a Private Block Printing Workshop in Delhi NCR</h2>
      <p>Kraftykinni runs private block printing sessions across Delhi, Gurgaon, and Noida. Larger private group bookings (10+ participants) start at ₹600–₹800 per person, all materials included. For a smaller or custom session, WhatsApp +91 9599622210 with your dates, location, and group size. To try the technique at home first, there is a <a href="/block-printing-guide">29-page beginner PDF guide to block printing at home</a>.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>Can tourists visiting Delhi book a private block printing workshop?</h3>
      <p>Yes. Kraftykinni runs private block printing sessions for visitors to Delhi NCR, including at hotels and private residences. WhatsApp +91 9599622210 with your dates, location, and group size.</p>
      <h3>What is block printing and where does it come from in India?</h3>
      <p>Block printing is a centuries-old Indian textile craft using hand-carved wooden blocks to stamp patterns onto fabric, strongly associated with Bagru and Sanganer in Rajasthan and Ajrakh printing from Kutch in Gujarat.</p>
      <h3>How long does a private block printing session take?</h3>
      <p>A private block printing session typically runs 1.5 to 2.5 hours, including an introduction to the technique, guided practice, and time to complete a full patterned piece.</p>
      <h3>How much does a private block printing workshop cost in Delhi NCR?</h3>
      <p>Larger private group bookings (10+ participants) start at ₹600–₹800 per person, all materials included. For smaller or custom sessions, WhatsApp +91 9599622210 for a quote.</p>
    `,
  },

  // ── Workshop detail pages ─────────────────────────────────────────────────
  {
    path: '/workshops/lippan-art',
    title: 'Lippan Art Workshop Delhi NCR — ₹600/person | Kraftykinni',
    description: 'Lippan Art workshop in Delhi NCR: Kutch clay & mirror work, no experience needed. 2–2.5 hours, groups of 20–200+. ₹600–₹800/person, materials included.',
    h1: 'Lippan Art Workshop in Delhi NCR',
    bodyContent: `<h1>Lippan Art Workshop in Delhi NCR</h1><p>Lippan Art is a centuries-old folk craft from the Kutch region of Gujarat where artisans use clay and mirror work to create intricate wall decorations. In our Lippan Art workshop, participants experience this meditative craft firsthand — shaping clay patterns, embedding mirrors, and creating a piece of genuine Indian heritage they can take home. It is one of our most requested activities for corporate teams and school groups alike.</p><p>Materials for the session include <a href="https://www.pidilite.com/consumer-brands/fevicryl" rel="noopener">Fevicryl</a> craft clay and acrylic colours — the certified product line Shramita Govil trained on.</p><h2>What you make</h2><p>A finished Lippan Art wall piece with clay patterning and embedded mirrors — a unique, display-ready piece of folk art.</p><h2>Who it is for</h2><p>Perfect for corporate team-building events, school art days, college fests, and private parties. No prior art experience needed. Duration: 2 to 2.5 hours. Group size: 20 to 200+ participants. Location: Delhi, Gurgaon, Noida and online pan-India. All materials included. Pricing from ₹600 per person.</p><h2>Why this activity works for corporate teams</h2><p>The meditative, repetitive nature of shaping clay and placing mirrors creates a calm, focused atmosphere — a rare and valuable contrast to the pace of corporate life. Every participant produces a strikingly beautiful piece, regardless of prior art experience. Lippan Art is one of the highest-rated activities in participant feedback across all ${TOTAL_WORKSHOPS} Kraftykinni workshops.</p>${workshopFaqHtml('lippan-art')}`,
  },
  {
    path: '/workshops/mandala-art',
    title: 'Mandala Art Workshop Delhi NCR — ₹600/person | Kraftykinni',
    description: 'Mandala Art workshop in Delhi NCR: meditative painting for teams, schools & events. No experience needed, 1.5–2 hours. ₹600–₹800/person, all materials.',
    h1: 'Mandala Art Workshop in Delhi NCR',
    bodyContent: `<h1>Mandala Art Workshop in Delhi NCR</h1><p>Mandala art is one of the most universally loved art forms — symmetrical, meditative, and endlessly satisfying to create. Our Mandala Art workshops guide participants through building their own mandala from the centre outward, using dotting tools, colours, and repetitive patterns that calm the mind and engage full attention. Popular as a corporate wellness activity and equally loved by school students.</p><p>According to <a href="https://en.wikipedia.org/wiki/Mandala" rel="noopener">Wikipedia</a>, the mandala's radial, symmetrical design has long been used across Hindu and Buddhist traditions as a focus for meditation — the same repetitive, centring quality that makes it work well as a group wellness activity.</p><h2>What you make</h2><p>A colourful, symmetric mandala artwork on canvas or paper — a beautiful piece to display or gift.</p><h2>Who it is for</h2><p>Ideal for corporate wellness sessions, mental health awareness events, school art days, and team-building retreats. Duration: 1.5 to 2 hours. Pricing from ₹600 per person. All materials included.</p><h2>Why mandala art works as a corporate activity</h2><p>Scientific research consistently links repetitive pattern-making with reduced cortisol levels and improved focus. For HR teams planning a wellness day, a mindfulness workshop, or simply a positive break from the work week, Mandala Art delivers measurable impact alongside a beautiful physical takeaway.</p>${workshopFaqHtml('mandala-art')}`,
  },
  {
    path: '/workshops/tie-and-dye',
    title: 'Tie & Dye Workshop Delhi NCR — Team Activity | Kraftykinni',
    description: 'Tie & Dye workshop in Delhi NCR. High-energy fabric dyeing for teams, schools & events. Wearable takeaway. All materials included. ₹600–₹800/person.',
    h1: 'Tie & Dye Workshop in Delhi NCR',
    bodyContent: `<h1>Tie and Dye Workshop in Delhi NCR</h1><p>Tie and Dye is the workshop that fills a room with laughter, colour, and energy. Participants fold, twist, and bind fabric before applying vibrant dyes — and every single piece turns out uniquely different. Because the outcome is a wearable item — a t-shirt, dupatta, or tote — participants carry the memory of the event into their daily lives long after the workshop ends.</p><p>Resist-dyeing traditions span centuries across multiple cultures — from Indian <em>bandhani</em> to Japanese <em>shibori</em> — as documented on <a href="https://en.wikipedia.org/wiki/Tie-dye" rel="noopener">Wikipedia</a>.</p><h2>What you make</h2><p>A one-of-a-kind tie-dye fabric item — t-shirt, tote bag, or dupatta — to wear and keep.</p><h2>Who it is for</h2><p>Best for high-energy corporate events, college fests, team outings, and large group gatherings of 50 to 200+ people. Duration: 1.5 to 2 hours. All materials included. Pricing from ₹600 per person.</p><h2>Why Tie and Dye is popular for large corporate events</h2><p>Unlike most art activities, Tie and Dye creates visible, energetic activity across a room. The process is visual, tactile, and social — groups naturally interact and compare results. For annual day events, outdoor corporate events, and high-energy onboarding programmes, Tie and Dye is consistently the highest-energy option in the Kraftykinni catalogue.</p>${workshopFaqHtml('tie-and-dye')}`,
  },
  {
    path: '/workshops/boho-canvas',
    title: 'Boho Art on Canvas: Group Workshop, Delhi NCR | Kraftykinni',
    description: 'Paint boho art on canvas in a guided group workshop: earthy tones, layered shapes, no drawing skills needed. Delhi, Gurgaon, Noida. From ₹600/person.',
    h1: 'Boho Canvas Art Workshop in Delhi NCR',
    bodyContent: `<h1>Boho Canvas Art Workshop in Delhi NCR</h1><p>Boho Canvas Art combines warm earthy tones, abstract composition, and layered textures into a painting style that looks impressive but requires no drawing skills. Participants learn to blend colours, layer shapes, and create the bohemian aesthetic that has become one of the most popular contemporary art styles for home décor. Each canvas is unique to the person who painted it.</p><p>Materials for the session include <a href="https://www.pidilite.com/consumer-brands/fevicryl" rel="noopener">Fevicryl</a> acrylic colours, the certified product line Shramita Govil trained on.</p><h2>What you make</h2><p>A finished boho-style canvas painting in earthy, warm tones — ready to hang at home or gift.</p><h2>Who it is for</h2><p>Popular choice for corporate team events, art days at schools and colleges, and private birthday or kitty parties. Duration: 1.5 to 2 hours. All materials included. Pricing from ₹600 per person.</p><h2>A closer look</h2><p>Finished Boho Canvas pieces from Kraftykinni.</p>${photoHtml('boho-canvas-nine-tile-grid')}${photoHtml('boho-canvas-on-easel')}<p>Want to try it at home first? See the <a href="/boho-wall-art-guide">Boho Wall Art at Home PDF guide</a>.</p>${workshopFaqHtml('boho-canvas')}`,
  },
  {
    path: '/workshops/bottle-lamp-art',
    title: 'Bottle Lamp Art Workshop Delhi NCR — Upcycled | Kraftykinni',
    description: 'Bottle Lamp Art workshop in Delhi NCR. Transform glass bottles into glowing lamps. Corporate & school sessions. All materials included. ₹600–₹800/person.',
    h1: 'Bottle Lamp Art Workshop in Delhi NCR',
    bodyContent: `<h1>Bottle Lamp Art Workshop in Delhi NCR</h1><p>Bottle Lamp Art is one of our most magical workshops — participants paint and decorate glass bottles, which are then fitted with fairy lights to create glowing home décor pieces. It blends sustainability through upcycling, creativity, and a deeply satisfying result. When the lights come on at the end of the session, the room transforms.</p><p>Turning a used bottle into a lamp is a small-scale example of <a href="https://en.wikipedia.org/wiki/Upcycling" rel="noopener">upcycling</a> — transforming a waste item into something of higher value rather than discarding it.</p><h2>What you make</h2><p>A hand-painted glass bottle lamp with fairy lights — a glowing, functional piece of home décor.</p><h2>Who it is for</h2><p>Great for corporate gifting events, school craft days, private parties, and eco-themed corporate events. Duration: 1.5 to 2 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('bottle-lamp-art')}`,
  },
  {
    path: '/workshops/block-printing',
    title: 'Block Printing Workshop Delhi NCR — Heritage | Kraftykinni',
    description: 'Block Printing workshop in Delhi NCR. Learn traditional Indian block printing on fabric. Corporate & school sessions. Materials included. ₹600–₹800/person.',
    h1: 'Block Printing Workshop in Delhi NCR',
    bodyContent: `<h1>Block Printing Workshop in Delhi NCR</h1>
      <p>Block Printing is one of India's most treasured textile traditions, originating in Rajasthan and Gujarat over 500 years ago. Participants learn to apply fabric colours using carved wooden blocks to create repeat patterns on cloth — a rhythmic, meditative process that produces strikingly beautiful results. Popular both as a cultural heritage activity and as a stress-relief exercise for corporate teams.</p>
      <h2>The History of Block Printing in India</h2>
      <p>Indian block printing traces its roots to 12th-century Rajasthan, where artisans in towns like Bagru, Sanganer, and Barmer developed distinct regional styles using hand-carved teak blocks. The craft flourished under Mughal patronage and became a key export commodity during the colonial period — European demand for Indian printed textiles directly influenced global fashion for over two centuries.</p>
      <p>Today, block printing remains a living craft tradition. Jaipur's printing districts still produce hand-block-printed fabric at commercial scale, using the same basic techniques participants learn in a Kraftykinni workshop. Running a block printing session in Delhi NCR is not just a craft activity — it is a direct connection to one of India's most significant industrial and artistic heritage traditions.</p>
      <p>Globally, the wider craft of <a href="https://en.wikipedia.org/wiki/Woodblock_printing" rel="noopener">woodblock printing</a> is documented as one of the oldest textile and print techniques, used across Asia and Europe long before it became a defining feature of Rajasthani textile tradition.</p>
      <h2>What You Make</h2>
      <p>A block-printed fabric item — tote bag, cotton dupatta, or fabric panel — in traditional or contemporary patterns. Participants choose from a selection of pre-carved wooden and foam blocks, select their fabric colour palette, and build up a repeat pattern across their fabric. Because hand-stamping naturally varies in pressure and alignment, every piece is genuinely unique — no two participants produce an identical result even using the same block.</p>
      <p>Fabric colours dry within 15 to 20 minutes and are heat-set, meaning the printed fabric is wash-fast and suitable for regular use. Participants can handle and fold their finished pieces before the session ends.</p>
      <h2>Who Benefits Most</h2>
      <p>Block Printing is the top heritage craft choice for corporate cultural events, India-themed office programmes, and school heritage day activities. For corporates, it combines the engagement of a hands-on creative activity with genuine cultural depth — participants leave knowing something real about Indian textile history, not just with a craft souvenir. For schools, it provides a natural cross-curricular link to history, geography, and social studies units on Indian heritage crafts.</p>
      <p>The rhythmic stamping process is deeply calming — it is one of the most frequently cited activities for stress relief in post-workshop feedback. Groups that arrive stressed or distracted consistently settle into focused, quiet engagement within the first 10 minutes of stamping.</p>
      <h2>Internal Link — Corporate Art Workshops</h2>
      <p>Block Printing is one of ${TOTAL_WORKSHOPS} activities available through Kraftykinni's <a href="/corporate-art-workshops">corporate art workshop</a> programme. It is particularly popular for India Heritage Day events, cultural immersion programmes, and sustainability-themed corporate days.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What is Block Printing?</h3>
      <p>A traditional Indian textile art form from Rajasthan and Gujarat, where carved wooden or foam blocks are dipped in fabric colour and stamped onto cloth to create repeat patterns. One of India's oldest craft traditions, still commercially practised in Jaipur and Sanganer.</p>
      <h3>What do participants make in a Block Printing workshop?</h3>
      <p>A block-printed fabric item — tote bag, cotton dupatta, or fabric panel. Every piece is unique because hand-stamping produces natural variation in pressure and alignment.</p>
      <h3>Is Block Printing suitable for corporate team-building?</h3>
      <p>Yes — it is one of the top heritage craft activities for corporate cultural programmes in Delhi NCR. The rhythmic stamping process is calming, the Indian craft context provides cultural depth, and every participant takes home a finished fabric piece.</p>
      <h3>How long does a Block Printing workshop take?</h3>
      <p>1.5 to 2 hours — introduction to history and technique, facilitator demonstration, hands-on stamping, and a drying phase before participants pack their finished pieces.</p>
      <h3>What is the cost of a Block Printing workshop in Delhi NCR?</h3>
      <p>₹600 per person for groups of 100+, ₹700 per person for 50–100, and ₹800 per person for groups of 20–50. All materials — blocks, fabric colours, fabric items, and aprons — are included.</p>`,
  },
  {
    path: '/workshops/clay-art',
    title: 'Clay Art Workshop Delhi NCR — Sculpting | Kraftykinni',
    description: 'Clay Art workshop in Delhi NCR. Hands-on clay sculpting for corporate teams, schools & events. All materials included. ₹600–₹800/person.',
    h1: 'Clay Art Workshop in Delhi NCR',
    bodyContent: `<h1>Clay Art Workshop in Delhi NCR</h1><p>Working with clay is one of the most grounding, stress-relieving creative experiences available. Our Clay Art workshops guide participants through sculpting small 3D objects — decorative bowls, figures, jewellery holders, or fridge magnets — using air-dry clay. The tactile nature of the material engages the nervous system and produces a state of calm focus that participants often describe as genuinely therapeutic.</p><p>Hand-building and shaping clay is one of humanity's oldest crafts — <a href="https://en.wikipedia.org/wiki/Pottery" rel="noopener">pottery</a> dates back thousands of years, and the same tactile, repetitive shaping process is still valued today for its calming effect.</p><h2>What you make</h2><p>A handcrafted clay sculpture or functional object — air-dried and ready to take home.</p><h2>Who it is for</h2><p>Ideal for corporate wellness days, school art sessions, stress management workshops, and mindfulness events. Duration: 1.5 to 2 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('clay-art')}`,
  },
  {
    path: '/workshops/glass-painting',
    title: 'Glass Painting Workshop Delhi NCR — For Teams | Kraftykinni',
    description: 'Glass Painting workshop in Delhi NCR. Learn glass painting in a guided group session. Corporate, school & events. All materials included. ₹600–₹800/person.',
    h1: 'Glass Painting Workshop in Delhi NCR',
    bodyContent: `<h1>Glass Painting Workshop in Delhi NCR</h1><p>Glass Painting produces some of the most visually spectacular results of any workshop activity — translucent colours that glow when light passes through them. Participants paint directly onto glass surfaces using special glass paints, creating geometric or floral patterns that look stunning on display. It is a medium that most people have never tried, which makes the experience feel novel and memorable.</p><p>The technique draws on <a href="https://en.wikipedia.org/wiki/Reverse_glass_painting" rel="noopener">reverse glass painting</a>, a centuries-old art form practised from Europe to India, prized for its glowing, translucent colour effect.</p><h2>What you make</h2><p>A hand-painted glass piece — a frame, bottle, or panel — with translucent painted designs.</p><h2>Who it is for</h2><p>Popular at corporate events, school art days, and private parties. Duration: 1.5 to 2 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('glass-painting')}`,
  },
  {
    path: '/workshops/texture-art',
    title: 'Texture Art Workshop: Tissue Paper, Delhi NCR | Kraftykinni',
    description: 'Learn texture art with tissue paper, acrylic paste and paint in a guided group workshop. Beginner-friendly, 1.5–2 hours, from ₹600/person in Delhi NCR.',
    h1: 'Texture Art Workshop in Delhi NCR',
    bodyContent: `<h1>Texture Art Workshop in Delhi NCR</h1>
      <p>Texture Art uses layered materials — tissue paper, acrylic paste, fabric scraps, and paint — to build deeply tactile canvases with real physical dimension. Because the process is abstract and exploratory, there is no wrong way to do it, making it ideal for participants who feel intimidated by art. The results consistently surprise people — what begins as a messy layering process resolves into rich, gallery-quality wall art.</p>
      <h2>What is Texture Art?</h2>
      <p>Texture Art is a mixed-media painting technique that builds up layers of material on a canvas to create physical dimension and depth. Unlike flat painting, Texture Art uses acrylic paste, tissue paper, palette knives, and fabric elements to create surfaces you can feel as well as see. The technique originated in contemporary Western abstract art but has become one of the most accessible beginner workshop formats because the abstract nature of the outcome means every piece looks intentional and beautiful — regardless of the maker's skill level.</p>
      <p>In a Kraftykinni session, Shramita Govil guides participants through the layering process step by step: base coat application, tissue layering, paste build-up, colour washing, and final detailing. The session runs 1.5 to 2 hours and every participant completes a finished, display-ready canvas to take home.</p>
      <h2>What You Make</h2>
      <p>A layered, textured mixed-media canvas — unique, abstract, and display-ready. Dimensions are typically A3 (30cm × 42cm) or canvas board. Because every participant builds their own layers independently, no two canvases in the same session look alike. The finished pieces are suitable for framing and home display.</p>
      <h2>Why Texture Art Works for Corporate Teams</h2>
      <p>Texture Art is one of the top three corporate activities in the Kraftykinni catalogue. The reason is straightforward: it removes the fear of drawing. In representational art workshops, participants who feel they cannot draw become anxious. In Texture Art, there is nothing to draw — only layers to build. The result is that even the most self-described non-creative participants engage fully and produce something they are genuinely proud of. HR managers running team-building days consistently report that Texture Art generates more spontaneous conversation and laughter than structured team games, because the shared medium removes hierarchy — the CEO's canvas looks as interesting as the intern's.</p>
      <h2>Who It Is For</h2>
      <p>Texture Art is suitable for corporate team-building and creative thinking days, school art days for senior students (Grade 8 onward), college fests, birthday parties, kitty parties, and private creative events. Duration: 1.5 to 2 hours. Groups from 20 to 200+. All materials included. Pricing from ₹600 per person.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>Is Texture Art suitable for beginners?</h3>
      <p>Yes — it is one of the most beginner-friendly activities in the Kraftykinni catalogue. Because the process is abstract and layered, there is no wrong way to do it. Every participant produces a unique, gallery-quality result regardless of art experience.</p>
      <h3>What materials are used in a Texture Art workshop?</h3>
      <p>Tissue paper, acrylic paste, acrylic paints, palette knives, and mixed media elements including fabric scraps and texture gels. All materials are included. No prior supplies needed from participants.</p>
      <h3>How long does a Texture Art workshop take?</h3>
      <p>1.5 to 2 hours. This includes a guided layering demonstration, hands-on creation time, and a final detailing phase. Every participant completes a finished canvas to take home on the day.</p>
      <h3>What is the cost of a Texture Art workshop in Delhi NCR?</h3>
      <p>Pricing starts at ₹600 per person for groups of 100+, ₹700 for 50–100, and ₹800 per person for groups of 20–50. All art materials and facilitation included. Kraftykinni travels to your venue anywhere in Delhi, Gurgaon, or Noida.</p>
      <h3>Is Texture Art suitable for corporate team-building?</h3>
      <p>Yes — it is among the top three activities booked by corporate HR teams. The abstract process encourages creative thinking without the pressure of representational art, making it ideal for teams where participants feel self-conscious about drawing.</p>`,
  },
  {
    path: '/workshops/tote-bag-painting',
    title: 'Tote Bag Painting Workshop Delhi NCR — ₹600 | Kraftykinni',
    description: 'Tote Bag Painting workshop in Delhi NCR. Custom branding for corporate events. Eco-friendly, functional takeaway. All materials included. ₹600–₹800/person.',
    h1: 'Tote Bag Painting Workshop in Delhi NCR',
    bodyContent: `<h1>Tote Bag Painting Workshop in Delhi NCR</h1><p>Tote Bag Painting is one of our most sustainable and practically useful workshops. Each participant paints their own cotton tote bag using fabric paints and stencils, creating a personalised, eco-friendly bag they will actually use. For corporates, we can incorporate brand elements or event themes — making it an excellent branded gifting workshop. Pricing from ₹600 per person, all materials included.</p><p>The <a href="https://en.wikipedia.org/wiki/Tote_bag" rel="noopener">tote bag</a> itself is widely promoted as a reusable alternative to single-use plastic bags, part of why it works well as a sustainability-themed corporate takeaway.</p><h2>What you make</h2><p>A hand-painted cotton tote bag with personalised or themed designs — durable, usable, and eco-friendly. Fabric paint dries within 15 to 20 minutes, so every participant can handle and pack their tote before the workshop ends.</p><h2>Custom Branding for Corporate Events</h2><p>Tote Bag Painting is the only Kraftykinni activity where company branding can be incorporated directly onto the artwork. We can pre-print your logo or event theme on the bags before the session — participants then personalise them further with their own painted designs. The result is a branded gifting piece that is genuinely handmade, not a generic promotional item. HR teams running CSR days, sustainability events, or onboarding programmes have used this format to create takeaways that employees actually keep and use — providing ongoing brand visibility long after the event ends.</p><h2>Why Tote Bag Painting Works for Corporate Gifting</h2><p>Most corporate event takeaways are forgotten within a week. A hand-painted tote bag is different: it is functional, eco-friendly, and visibly personal. Participants use it for groceries, commuting, and errands — which means your brand remains visible for months. It is the most environmentally conscious activity in the Kraftykinni catalogue, making it the top choice for sustainability-themed events, Earth Day programmes, and CSR workshops across Delhi NCR.</p><h2>Who it is for</h2><p>Excellent for corporate gifting events, sustainability-themed workshops, school annual days, and private parties. Duration: 1.5 to 2 hours. Groups from 20 to 200+. Pricing from ₹600 per person.</p><h2>Frequently Asked Questions</h2><h3>Can you add our company logo to the tote bags?</h3><p>Yes — Kraftykinni can pre-print your company logo or event theme on the bags before the workshop. Participants then add their own painted designs around the branding, creating a personalised gifting piece.</p><h3>What fabric and paint is used?</h3><p>We use plain cotton canvas tote bags and professional-grade fabric acrylic colours. The paint is non-toxic, water-resistant once dry, and safe for daily use. Stencils and fine brushes are provided for all skill levels.</p><h3>Is the painted design washable?</h3><p>Yes — fabric acrylic paint is wash-fast once fully dry and heat-set. We recommend a gentle first hand-wash before machine washing, and turning the bag inside out for subsequent washes.</p>`,
  },
  {
    path: '/workshops/trinket-tray',
    title: 'Trinket Tray Painting Workshop Delhi NCR | Kraftykinni',
    description: 'Trinket Tray Painting workshop in Delhi NCR. Paint your own decorative desk tray. Corporate & school sessions. All materials included. ₹600–₹800/person.',
    h1: 'Trinket Tray Painting Workshop in Delhi NCR',
    bodyContent: `<h1>Trinket Tray Painting Workshop in Delhi NCR</h1><p>Trinket Tray Painting gives participants a plain MDF or ceramic tray and the freedom to transform it into something beautiful. Using acrylic paints, brushes, and simple decorative techniques, each tray becomes a unique piece of functional desk art. It is a quick, satisfying activity that produces immediate results.</p><p>Materials include <a href="https://www.pidilite.com/consumer-brands/fevicryl" rel="noopener">Fevicryl</a> acrylic paints on an MDF base, the same certified product line Shramita Govil trained on.</p><h2>What you make</h2><p>A hand-painted trinket or jewellery tray — colourful, functional, and personalised.</p><h2>Who it is for</h2><p>Great for corporate events, school workshops, office parties, and bridal events. Duration: 1.5 to 2 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('trinket-tray')}`,
  },
  {
    path: '/workshops/mdf-fridge-magnet',
    title: 'MDF Fridge Magnet Workshop Delhi NCR | Kraftykinni',
    description: 'MDF Fridge Magnet painting workshop in Delhi NCR. Fun, quick craft for corporate teams, schools & events. All materials included. ₹600–₹800/person.',
    h1: 'MDF Fridge Magnet Painting Workshop in Delhi NCR',
    bodyContent: `<h1>MDF Fridge Magnet Painting Workshop in Delhi NCR</h1><p>The MDF Fridge Magnet workshop is proof that great art does not need a large canvas. Participants paint and personalise small MDF shapes — animals, letters, frames, or abstract forms — which become fridge magnets they take home. The activity is quick, cheerful, and produces a result that participants see every single day when they open their fridge.</p><p><a href="https://en.wikipedia.org/wiki/Refrigerator_magnet" rel="noopener">Refrigerator magnets</a> have been a household fixture since the 1920s, valued as both everyday tools and keepsakes — exactly the everyday-use appeal this workshop is built around.</p><h2>What you make</h2><p>A set of hand-painted MDF fridge magnets — personalised, colourful, and daily-use.</p><h2>Who it is for</h2><p>Perfect for quick corporate engagement sessions, school craft days, large events with tight schedules, and children's parties. Duration: 1.5 to 2 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('mdf-fridge-magnet')}`,
  },
  {
    path: '/workshops/canvas-pouch',
    title: 'Canvas Pouch Painting Workshop Delhi NCR | Kraftykinni',
    description: 'Canvas Pouch Painting workshop in Delhi NCR. Personalise your own canvas pouch with fabric paints. Corporate, school & events. All materials included.',
    h1: 'Canvas Pouch Painting Workshop in Delhi NCR',
    bodyContent: `<h1>Canvas Pouch Painting Workshop in Delhi NCR</h1><p>Canvas Pouch Painting lets participants personalise a compact fabric pouch using fabric paints, fine brushes, and stencils. The smaller canvas encourages precision and detailed work — participants focus deeply on their design and leave with a pouch they actually use for makeup, stationery, or accessories.</p><p>Materials include <a href="https://www.pidilite.com/consumer-brands/fevicryl" rel="noopener">Fevicryl</a> fabric colours, the certified product line Shramita Govil trained on.</p><h2>What you make</h2><p>A hand-painted canvas pouch — personalised with the participant's own design and ready for daily use.</p><h2>Who it is for</h2><p>Ideal for corporate gifting events, school sessions, college workshops, and intimate private parties. Duration: 1.5 to 2 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('canvas-pouch')}`,
  },
  {
    path: '/workshops/wall-rope-art',
    title: 'Rope Art Workshop Delhi NCR: Wall Hanging | Kraftykinni',
    description: 'Make rope art in a guided group workshop: coil cotton rope into a wall hanging and paint it with boho motifs. 2–2.5 hours, from ₹600/person, Delhi NCR.',
    ogImage: 'https://cdn.kraftykinni.in/assets/wall-rope-art-opt.webp',
    schemas: ['rope-art-leaf-and-sunrise-wall-hangings', 'rope-art-sun-face-wall-hanging'].map((id) => videoSchemaFor(id, 'https://kraftykinni.in/workshops/wall-rope-art')),
    h1: 'Wall Rope Art Workshop in Delhi NCR',
    bodyContent: `<h1>Wall Rope Art Workshop in Delhi NCR</h1><p>Wall Rope Art is one of our most visually striking workshops — participants coil natural cotton rope into circular forms and paint them with earthy botanical motifs, sunrise scenes, and boho-inspired designs that become show-stopping wall décor. The combination of tactile rope-work and freehand painting makes it uniquely satisfying: part sculpture, part canvas. Every piece is different, and every participant walks away genuinely surprised by what they have created.</p><p>The rope-coiling technique is related to <a href="https://en.wikipedia.org/wiki/Macram%C3%A9" rel="noopener">macramé</a>, a centuries-old knotting craft traditionally used for wall hangings, plant holders, and home décor.</p><h2>What you make</h2><p>A hand-coiled rope wall hanging painted with earthy botanical and boho motifs — unique, display-ready home décor.</p><h2>Who it is for</h2><p>Ideal for corporate team-building events, school art days, private parties, and bachelorette events where a distinctive, Instagram-worthy takeaway is desired. Duration: 2 to 2.5 hours. Groups from 20 to 200+. All materials included. Pricing from ₹600 per person.</p><h2>Why this activity works for corporate teams</h2><p>The two-stage process — coiling then painting — keeps participants engaged for the full session. The coiling phase is meditative and collaborative; the painting phase is expressive and personal. No two finished pieces look the same, which sparks genuine conversation and creative pride across the group.</p><h2>See it made</h2><p>Watch how Wall Rope Art pieces come together, from bare board to finished wall hanging.</p>${videoHtml('rope-art-leaf-and-sunrise-wall-hangings')}${videoHtml('rope-art-sun-face-wall-hanging')}${['rope-art-group-holding-finished-pieces', 'rope-art-finished-pieces-on-table', 'rope-art-sun-face-on-easel', 'rope-art-blue-and-red-botanical-wall-hangings', 'rope-art-orange-flower-piece', 'rope-art-pink-sky-piece', 'rope-art-monstera-leaf-piece', 'rope-art-teal-arch-piece', 'rope-art-party-group-with-finished-pieces'].map(photoHtml).join('')}<p><a href="/blog/rope-art-ideas-boho-wall-hangings">Rope art ideas: 8 boho wall hanging designs</a></p><p>Want to try it at home first? See the <a href="/boho-wall-art-guide">Boho Wall Art at Home PDF guide</a>.</p><h2>Frequently Asked Questions</h2><h3>What is Wall Rope Art?</h3><p>Wall Rope Art is a craft technique where natural cotton rope is coiled and glued into a circular form, then painted with earthy colours, botanical motifs, and boho-inspired designs. The finished piece is a unique wall hanging that combines the texture of natural rope with hand-painted artwork.</p><h3>Do I need any art experience to participate?</h3><p>No experience is required. Shramita guides participants through the coiling technique and the painting process step by step. The rope provides a natural, forgiving surface to paint on — even participants who consider themselves non-artists consistently produce beautiful results.</p><h3>How long does a Wall Rope Art workshop take?</h3><p>A Wall Rope Art session runs for 2 to 2.5 hours, including a demonstration of the coiling technique, guided painting of botanical and boho motifs, a drying period, and fitting of the jute hanging cord so the piece is ready to display immediately.</p>`,
  },

  // ── Botanical Dyeing Printing ────────────────────────────────────────────
  {
    path: '/workshops/botanical-dyeing-printing',
    title: 'Botanical Dyeing Printing Workshop Delhi NCR | Kraftykinni',
    description: 'Botanical Dyeing Printing workshop in Delhi NCR. Hammer real flowers onto fabric or paper for a unique keepsake. Materials included. ₹600–₹800/person.',
    h1: 'Botanical Dyeing Printing Workshop in Delhi NCR',
    bodyContent: `<h1>Botanical Dyeing Printing Workshop in Delhi NCR</h1><p>Botanical Dyeing Printing — also known as flower pounding or botanical hammer printing — transfers the real colour and shape of fresh flowers directly onto fabric or paper, with no paint involved. Participants arrange petals and leaves onto their surface, then gently hammer each one to release its natural pigment, leaving a delicate, one-of-a-kind print behind.</p><p>The technique of pressing flowers to preserve their colour and shape for decorative work dates back to 16th-century Japan, where it developed into the art form known as <a href="https://en.wikipedia.org/wiki/Oshibana" rel="noopener">oshibana</a>.</p><h2>What you make</h2><p>A hand-pressed botanical print on fabric or paper — made entirely from real flowers and leaves, unique and one-of-a-kind.</p><h2>Who it is for</h2><p>Ideal for private events, birthday parties, kitty parties, and corporate wellness or sustainability-themed days. Duration: 1.5 to 2 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('botanical-dyeing-printing')}`,
  },

  // ── Rock Painting ────────────────────────────────────────────────────────
  {
    path: '/workshops/rock-painting',
    title: 'Rock Painting Workshop Delhi NCR | Kraftykinni',
    description: 'Rock Painting workshop in Delhi NCR. Paint smooth stones into colourful mini landscapes and patterns. All materials included. ₹600–₹800/person.',
    h1: 'Rock Painting Workshop in Delhi NCR',
    bodyContent: `<h1>Rock Painting Workshop in Delhi NCR</h1><p>Rock Painting gives each participant a smooth stone and a set of acrylic paints, and asks for nothing more than a little focus. Popular designs range from miniature mountain-and-sunset landscapes to abstract dot patterns and geometric line work. Because the canvas is small, the activity moves quickly — most participants finish a first piece well within the hour.</p><h2>What you make</h2><p>One or more hand-painted decorative stones — mini landscape scenes, geometric patterns, or abstract designs, ready to display or gift.</p><h2>Who it is for</h2><p>Great for large school groups, quick corporate engagement sessions, kids' birthday parties, and any event where a fast, low-mess activity is needed. Duration: 1 to 1.5 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('rock-painting')}`,
  },

  // ── Umbrella Painting ────────────────────────────────────────────────────
  {
    path: '/workshops/umbrella-painting',
    title: 'Umbrella Painting Workshop Delhi NCR | Kraftykinni',
    description: 'Umbrella Painting workshop in Delhi NCR. Hand-paint a plain umbrella with florals or bold designs. All materials included. ₹600–₹800/person.',
    h1: 'Umbrella Painting Workshop in Delhi NCR',
    bodyContent: `<h1>Umbrella Painting Workshop in Delhi NCR</h1><p>Umbrella Painting hands participants a plain umbrella canopy and fabric paints, and lets them cover it edge to edge with florals, patterns, or bold freehand designs. The curved, panelled surface is larger and more forgiving than a canvas, so even a simple design reads as intentional once it wraps around the umbrella.</p><p>Materials include <a href="https://www.pidilite.com/consumer-brands/fevicryl" rel="noopener">Fevicryl</a> fabric colours, the certified product line Shramita Govil trained on.</p><h2>What you make</h2><p>A hand-painted fabric umbrella with a personalised floral or pattern design — genuinely usable and display-worthy.</p><h2>Who it is for</h2><p>A standout monsoon-season activity for private parties, corporate wellness days, and college fests. Duration: 2 to 2.5 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('umbrella-painting')}`,
  },

  // ── Cap Painting ─────────────────────────────────────────────────────────
  {
    path: '/workshops/cap-painting',
    title: 'Cap Painting Workshop Delhi NCR — ₹600/person | Kraftykinni',
    description: 'Cap Painting workshop in Delhi NCR: hand-paint a plain cotton cap with florals or your own design. 1.5–2 hours, materials included. ₹600–₹800/person.',
    h1: 'Cap Painting Workshop in Delhi NCR',
    bodyContent: `<h1>Cap Painting Workshop in Delhi NCR</h1><p>Cap Painting gives each participant a plain cotton cap and fabric paints to build a personalised design across the panel and brim — florals, lettering, abstract colour blocks, or a favourite motif. The compact surface keeps the session quick and focused, and the finished cap is something participants actually wear afterward.</p><p>Materials include <a href="https://www.pidilite.com/consumer-brands/fevicryl" rel="noopener">Fevicryl</a> fabric colours, the certified product line Shramita Govil trained on.</p><h2>What you make</h2><p>A hand-painted cotton cap with a personalised design — wearable, durable, and ready to use immediately.</p><h2>Who it is for</h2><p>Popular for college fests, corporate gifting days, birthday parties, and school craft sessions. Duration: 1.5 to 2 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('cap-painting')}`,
  },

  // ── Canvas Pearl Art ─────────────────────────────────────────────────────
  {
    path: '/workshops/canvas-pearl-art',
    title: 'Canvas Pearl Art Workshop Delhi NCR | Kraftykinni',
    description: 'Canvas Pearl Art workshop in Delhi NCR. Build radiating pearl patterns on a black canvas for an elegant wall piece. Materials included. ₹600–₹800/person.',
    h1: 'Canvas Pearl Art Workshop in Delhi NCR',
    bodyContent: `<h1>Canvas Pearl Art Workshop in Delhi NCR</h1><p>Canvas Pearl Art adapts the traditional string-and-nail technique — normally built with thread wound around pins — using pearls glued directly onto a black canvas instead. Participants build radiating, spiral, or symmetrical patterns one pearl at a time, working outward from a central point.</p><p>The technique draws on <a href="https://en.wikipedia.org/wiki/String_art" rel="noopener">string art</a>, where thread wound around a grid of points builds geometric patterns — this workshop swaps thread for pearls glued directly onto the canvas.</p><h2>What you make</h2><p>A hand-built canvas pearl art piece — an elegant, display-ready wall piece with a radiating or spiral pearl pattern on a black background.</p><h2>Who it is for</h2><p>A premium option for private events, corporate gifting, bridal showers, and anyone wanting a genuinely elegant keepsake activity. Duration: 2 to 2.5 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('canvas-pearl-art')}`,
  },

  // ── Clay Mirror Art ──────────────────────────────────────────────────────
  {
    path: '/workshops/clay-mirror-art',
    title: 'Clay Mirror Art Workshop Delhi NCR | Kraftykinni',
    description: 'Clay Mirror Art workshop in Delhi NCR. Sculpt a floral clay frame around a mirror for a genuinely usable keepsake. Materials included. ₹600–₹800/person.',
    h1: 'Clay Mirror Art Workshop in Delhi NCR',
    bodyContent: `<h1>Clay Mirror Art Workshop in Delhi NCR</h1><p>Clay Mirror Art gives each participant a small mirror and a set of air-dry clay to build an entirely hand-sculpted floral frame around it. Participants shape individual petals, leaves, and blooms, then arrange and press them around the mirror's edge one piece at a time. Unlike a purely decorative craft, the finished mirror is genuinely functional — something participants actually use at home, not just set on a shelf.</p><p>Hand-building and shaping clay is one of humanity's oldest crafts — <a href="https://en.wikipedia.org/wiki/Pottery" rel="noopener">pottery</a> dates back thousands of years and is still valued today for the same tactile, repetitive shaping process.</p><h2>What you make</h2><p>A hand-sculpted clay flower mirror frame — a genuinely usable mirror with a fully personalised floral border.</p><h2>Who it is for</h2><p>Ideal for private events, corporate gifting, school craft days, and anyone wanting a functional keepsake rather than a purely decorative one. Duration: 2 to 2.5 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('clay-mirror-art')}`,
  },

  // ── Mirror Painting ──────────────────────────────────────────────────────
  {
    path: '/workshops/mirror-painting',
    title: 'Mirror Painting Workshop Delhi NCR | Kraftykinni',
    description: 'Mirror Painting workshop in Delhi NCR. Hand-paint an illustrated scene directly onto a mirror for wall-ready décor. Materials included. ₹600–₹800/person.',
    h1: 'Mirror Painting Workshop in Delhi NCR',
    bodyContent: `<h1>Mirror Painting Workshop in Delhi NCR</h1><p>Mirror Painting has participants paint an illustrated scene — botanical motifs, woodland characters, or bold pattern work — directly onto the surface of a mirror using fine brushes and glass-safe paints. The reflective background behind the painted design gives even a simple illustration real visual depth, and the finished piece works equally well as a wall-mounted mirror or a piece of standalone décor.</p><p>The technique draws on <a href="https://en.wikipedia.org/wiki/Reverse_glass_painting" rel="noopener">reverse glass painting</a>, a centuries-old art form practised from Europe to India, prized for its glowing, translucent colour effect.</p><h2>What you make</h2><p>A hand-painted illustrated mirror — a wall-ready piece that is genuinely functional as well as decorative.</p><h2>Who it is for</h2><p>Great for private events, school art days, corporate gifting, and anyone wanting a decorative piece that doubles as a usable mirror. Duration: 1.5 to 2 hours. All materials included. Pricing from ₹600 per person.</p>${workshopFaqHtml('mirror-painting')}`,
  },

  // ── Employee Engagement Gurgaon ──────────────────────────────────────────
  {
    path: '/employee-engagement-activities-gurgaon',
    title: 'Employee Engagement Activities Gurgaon | Kraftykinni',
    description: 'Guided art workshops for employee engagement in Gurgaon. Teams of 20–200+, all materials supplied, at your Cyber City or Udyog Vihar office. ₹600/person.',
    h1: 'Employee Engagement Activities in Gurgaon',
    ogImage: 'https://cdn.kraftykinni.in/og-corporate.jpg',
    bodyContent: `
      <h1>Employee Engagement Activities in Gurgaon — Art Workshops by Kraftykinni</h1>
      <p>Kraftykinni runs guided art workshops for employee engagement across Gurgaon — at DLF Cyber City, Udyog Vihar, MG Road, and Golf Course Road offices. All materials included, all supplies brought to your venue. Groups of 20 to 200+. Starting at ₹600 per person.</p>
      <h2>Why Art Workshops for Employee Engagement?</h2>
      <p>Art workshops sit in a category most team activities don't reach: collaborative and creative without being competitive. There's no scoring, no elimination, and no performance pressure. The shared creative process produces genuine conversation across hierarchies, and every participant walks out with a physical artwork they made themselves — a rare outcome from a corporate event.</p>
      <h2>Popular Use Cases in Gurgaon</h2>
      <h3>Quarterly Team-Building Events</h3>
      <p>The most common booking format. HR teams across DLF Cyber City and Udyog Vihar run these quarterly to maintain team cohesion. A 90-minute guided art session fills an afternoon slot without requiring an external venue.</p>
      <h3>Employee Appreciation Days</h3>
      <p>A creative session signals investment in your people. Employees frequently describe it as "the first company event I actually enjoyed." The artwork they take home is a daily reminder of the gesture.</p>
      <h3>Annual Day Activities</h3>
      <p>For large annual days at hotels or banquet halls in Gurgaon, art workshops are an effective structured activity before or after the formal programme. Groups of 100 to 200+ accommodated.</p>
      <h3>Onboarding & New Hire Orientation</h3>
      <p>A creative session on day one signals company culture and breaks the ice across cohorts far more effectively than a team quiz.</p>
      <h2>Pricing</h2>
      <ul>
        <li>20–50 participants: ₹800 per person — all materials included</li>
        <li>50–100 participants: ₹700 per person — all materials included</li>
        <li>100+ participants: ₹600 per person — all materials included</li>
      </ul>
      <h2>Top Activities for Corporate Engagement</h2>
      <p>Lippan Art (most requested for corporate groups), Mandala Art (ideal for mindfulness days), Tie & Dye (high energy, great for large groups), Boho Canvas (popular at off-site retreats), Tote Bag Painting (doubles as a branded takeaway), Clay Art (ideal for wellness sessions).</p>
      <h2>Frequently Asked Questions</h2>
      <h3>Can you handle 100+ participants at our Gurgaon office?</h3>
      <p>Yes. Standard format handles 20 to 200+ participants. For groups above 60, we bring additional facilitators. Pricing drops to Rs 600 per person at 100+ scale.</p>
      <h3>Do you come to DLF Cyber City / Udyog Vihar?</h3>
      <p>Yes — we travel to your office across all of Gurgaon including DLF Cyber City, Udyog Vihar, DLF Cyber Park, MG Road, Golf Course Road, and Sohna Road. You do not need to book an external venue.</p>
      <h2>What Past Participants Say</h2>
      <blockquote cite="https://www.google.com/maps/place/KraftyKinni/@28.5032749,77.3817466,17z/data=!3m1!4b1!4m6!3m5!1s0x390ce9fb49d4e935:0xbed5ad5b5362b002!8m2!3d28.5032702!4d77.3843215!16s%2Fg%2F11svwnn70v">
        <p>"Such a cool and engaging workshop! The energy was great, and it kept me interested from start to finish. Would definitely join again."</p>
        <cite>— Daily Uplift, Google review</cite>
      </blockquote>
      <h2>Key Takeaways</h2>
      <ul>
        <li>Groups of 20 to 200+ at Gurgaon offices, ₹600–₹800 per person</li>
        <li>Popular for quarterly team days, appreciation days, onboarding, and annual days</li>
        <li>Lippan Art, Mandala Art, and Tie &amp; Dye are the most-requested activities</li>
        <li>All materials brought directly to DLF Cyber City, Udyog Vihar, and nearby offices</li>
      </ul>
    `,
  },

  // ── Employee Engagement Noida ─────────────────────────────────────────────
  {
    path: '/employee-engagement-activities-noida',
    title: 'Employee Engagement Activities Noida | Kraftykinni',
    description: 'Guided art workshops for employee engagement in Noida. Teams of 20–150+, all materials supplied, at your Sector 62 or Sector 90 office. ₹600/person.',
    h1: 'Employee Engagement Activities in Noida',
    ogImage: 'https://cdn.kraftykinni.in/og-corporate.jpg',
    bodyContent: `
      <h1>Employee Engagement Activities in Noida — Art Workshops by Kraftykinni</h1>
      <p>Kraftykinni runs guided art workshops for employee engagement across Noida — at Sector 62, Sector 16, Sector 90, and Film City Road offices, as well as Knowledge Park and Sector 125 institutions. All materials included, all supplies brought to your venue. Groups of 20 to 150+. Starting at ₹600 per person.</p>
      <h2>Why Art Workshops for Employee Engagement?</h2>
      <p>Art workshops sit in a category most team activities don't reach: collaborative and creative without being competitive. There's no scoring, no elimination, and no performance pressure. The shared creative process produces genuine conversation across hierarchies, and every participant walks out with a physical artwork they made themselves — a rare outcome from a corporate event.</p>
      <h2>Popular Use Cases in Noida</h2>
      <h3>Quarterly Team-Building Events</h3>
      <p>The most common booking format. HR teams across Sector 62 and Film City Road run these quarterly to maintain team cohesion. A 90-minute guided art session fills an afternoon slot without requiring an external venue.</p>
      <h3>Desk-Side Corporate Resets</h3>
      <p>Not every session needs a conference room. Kraftykinni has run guided sessions directly at participants' desks during a work shift — a low-disruption way to give a team a genuine mental break without pulling them off-site.</p>
      <h3>Employee Appreciation Days</h3>
      <p>A creative session signals investment in your people. Employees frequently describe it as "the first company event I actually enjoyed." The artwork they take home is a daily reminder of the gesture.</p>
      <h3>Annual Day & Fest Activities</h3>
      <p>For large annual days and college fests in Noida, art workshops are an effective structured activity before or after the formal programme. Groups of 100 to 150+ accommodated.</p>
      <h3>Onboarding & New Hire Orientation</h3>
      <p>A creative session on day one signals company culture and breaks the ice across cohorts far more effectively than a team quiz.</p>
      <h2>Pricing</h2>
      <ul>
        <li>20–50 participants: ₹800 per person — all materials included</li>
        <li>50–100 participants: ₹700 per person — all materials included</li>
        <li>100+ participants: ₹600 per person — all materials included</li>
      </ul>
      <h2>Top Activities for Corporate Engagement</h2>
      <p>Lippan Art (most requested for corporate groups), Mandala Art (ideal for mindfulness days), Tie & Dye (high energy, great for large groups), Boho Canvas (popular at off-site retreats), Tote Bag Painting (doubles as a branded takeaway), Clay Art (ideal for wellness sessions).</p>
      <h2>Frequently Asked Questions</h2>
      <h3>Can you handle 100+ participants at our Noida office?</h3>
      <p>Yes. Standard format handles 20 to 150+ participants. For groups above 60, we bring additional facilitators. Pricing drops to Rs 600 per person at 100+ scale.</p>
      <h3>Do you come to Sector 62 / Sector 90?</h3>
      <p>Yes — we travel to your office across all of Noida including Sector 62, Sector 16, Sector 90, Film City Road, Sector 18, Knowledge Park, Sector 125, and Greater Noida. You do not need to book an external venue.</p>
      <h3>Do you also work with colleges and universities in Noida?</h3>
      <p>Yes — Amity University is one of our most frequently repeated bookings, alongside other institutions across the Knowledge Park and Sector 125 belt.</p>
      <h2>A Session That Shows What We Do</h2>
      <p>A 20-person team at a Sector 90 office — in the Bhutani Alphathum corridor — traded desks for dot mandala art during a single 3:00–3:30pm shift window, building symmetrical patterns, landscapes, and even a stressed-cartoon piece, one dot at a time. <a href="/blog/dot-mandala-art-corporate-workshop-noida">Read the full Sector 90 case study</a>.</p>
      <h2>What Past Participants Say</h2>
      <blockquote cite="https://www.google.com/maps/place/KraftyKinni/@28.5032749,77.3817466,17z/data=!3m1!4b1!4m6!3m5!1s0x390ce9fb49d4e935:0xbed5ad5b5362b002!8m2!3d28.5032702!4d77.3843215!16s%2Fg%2F11svwnn70v">
        <p>"The workshop was an absolute hit with our students! Shramita's energy and creativity made it a memorable experience. Everyone walked away with something beautiful they made themselves."</p>
        <cite>— Aparajita, Amity University, Google review</cite>
      </blockquote>
      <h2>Key Takeaways</h2>
      <ul>
        <li>Groups of 20 to 150+ at Noida offices, colleges, and universities, ₹600–₹800 per person</li>
        <li>Popular for quarterly team days, desk-side resets, onboarding, and annual days/fests</li>
        <li>Lippan Art, Mandala Art, and Tie &amp; Dye are the most-requested activities</li>
        <li>All materials brought directly to Sector 62, Sector 90, Film City Road, and nearby offices</li>
      </ul>
    `,
  },

  // ── Location pages ────────────────────────────────────────────────────────
  {
    path: '/workshops-in-delhi',
    title: 'Art Workshops in Delhi | Corporate & School | Kraftykinni',
    description: `Art workshops across Delhi for corporate teams, schools & private events. ${TOTAL_WORKSHOPS} activities, all materials included. Fevicryl artist. ₹600–₹800/person.`,
    h1: 'Art Workshops in Delhi',
    bodyContent: `<h1>Art Workshops in Delhi — Book a Session Today</h1>
      <p>Delhi is home to some of the most active corporate campuses, schools, and private event venues in India — and Kraftykinni runs art workshops across all three segments. We conduct guided art and DIY workshops at corporate offices in Connaught Place, Bhikaji Cama Place, and Nehru Place, at schools and colleges across North Delhi, South Delhi, Dwarka, and Rohini, and at private venues for birthdays, kitty parties, and bachelorettes.</p>
      <p>Every session is led by Shramita Govil, Fevicryl Certified Artist, who brings all materials directly to your space. You provide the venue, tables, and chairs — we handle everything else, from setup to facilitation to cleanup. Sessions run 1.5 to 2.5 hours and every participant leaves with a finished piece of artwork.</p>
      <p>Whether you are an HR manager planning a team-building day, a school teacher organising an annual day activity, or a family hosting a birthday in South Delhi, Kraftykinni has run workshops for your exact situation — across Delhi, many times over. Pricing starts at ₹600 per person with all materials included.</p>
      <h2>Areas We Cover in Delhi</h2>
      <p>Connaught Place, Bhikaji Cama Place, South Delhi, Dwarka, Rohini, Lajpat Nagar, Saket, Vasant Kunj, Nehru Place, and all areas across Delhi. We travel to your office, school, or event venue — anywhere in the city.</p>
      <h2>All ${TOTAL_WORKSHOPS} Activities Available in Delhi</h2>
      <p>Lippan Art, Mandala Art, Tie and Dye, Boho Canvas Art, Wall &amp; Rope Art, Bottle Lamp Art, Block Printing, Clay Art, Glass Painting, Texture Art, Tote Bag Painting, Trinket Tray Painting, MDF Fridge Magnet, Canvas Pouch Painting, Botanical Dyeing Printing, Rock Painting, Umbrella Painting, Cap Painting, Canvas Pearl Art, Clay Mirror Art, Mirror Painting.</p>
      <h2>Pricing for Art Workshops in Delhi</h2>
      <ul>
        <li><strong>Small Group (20–50 people):</strong> ₹800 per person — all materials included</li>
        <li><strong>Standard (50–100 people):</strong> ₹700 per person — all materials included</li>
        <li><strong>Large Group (100+ people):</strong> ₹600 per person — all materials included</li>
      </ul>
      <p>A 50% deposit confirms the booking. Minimum 7 days advance notice required.</p>
      ${cityAudiencesHtml('delhi')}
      <h2>Frequently Asked Questions</h2>
      <h3>Do you conduct art workshops across all areas of Delhi?</h3>
      <p>Yes — Kraftykinni travels to your location anywhere in Delhi, including South Delhi, North Delhi, Dwarka, Rohini, Connaught Place, Saket, Vasant Kunj, and Nehru Place. If your area is not listed, reach out and we will confirm availability.</p>
      <h3>What art workshops are available in Delhi?</h3>
      <p>All ${TOTAL_WORKSHOPS} Kraftykinni signature activities are available in Delhi: Lippan Art, Mandala Art, Tie &amp; Dye, Boho Canvas Art, Wall &amp; Rope Art, Block Printing, Clay Art, Glass Painting, Texture Art, Tote Bag Painting, Bottle Lamp Art, MDF Fridge Magnet, Trinket Tray Painting, Canvas Pouch Painting, Botanical Dyeing Printing, Rock Painting, Umbrella Painting, Cap Painting, Canvas Pearl Art, Clay Mirror Art, and Mirror Painting.</p>
      <h3>What is the cost of an art workshop in Delhi?</h3>
      <p>Pricing starts at ₹800 per person for groups of 20–50, ₹700 per person for 50–100 participants, and ₹600 per person for groups of 100+. All art materials, facilitation, setup, and cleanup are included. There are no hidden charges.</p>
      <h3>What occasions are art workshops suitable for in Delhi?</h3>
      <p>Kraftykinni runs workshops for corporate team-building days, employee engagement events, school annual days, college fests, birthday parties, kitty parties, bachelorette parties, and private social gatherings. Any group occasion with 20 or more participants is a good fit.</p>
      <h3>How far in advance should I book an art workshop in Delhi?</h3>
      <p>A minimum of 7 days advance notice is required to arrange materials and confirm logistics. For large groups of 150+ or multi-activity sessions, 10–14 days is preferred. A 50% deposit confirms your booking.</p>
      <h3>Do participants need any prior art experience?</h3>
      <p>No prior art experience is needed. Every Kraftykinni session is guided step by step by Shramita Govil. Participants of all skill levels — including those who say they cannot draw — finish with a completed artwork they are proud of.</p>
      <h3>What is the minimum group size for an art workshop in Delhi?</h3>
      <p>The minimum group size is 20 participants. We cater to groups up to 200+ in a single session, with additional facilitators brought in for very large groups to maintain quality guidance for every participant.</p>
      <h3>What is the best area in Delhi for an art workshop venue?</h3>
      <p>For corporate groups, offices in Connaught Place, Nehru Place, and Bhikaji Cama Place are our most frequent locations — workshops happen directly on your office floor, no external venue needed. For private events, Hauz Khas, Saket, and South Delhi homes are most common. For schools, we regularly work across Vasant Kunj, Dwarka, and Rohini.</p>
      <h3>Do you conduct art workshops in East Delhi and North Delhi?</h3>
      <p>Yes — Kraftykinni covers all of Delhi, including East Delhi and North Delhi. Distance within the city is not a constraint. Send your location and we will confirm availability within 24 hours.</p>
      <h3>Can you accommodate a mixed group of children and adults in Delhi?</h3>
      <p>Yes — Mandala Art, Tote Bag Painting, and Canvas Pouch Painting work well for mixed-age groups. These are popular for family birthday parties where children and adults participate together. Shramita adjusts the facilitation pace to suit the group.</p>
      ${cityFaqHtml('delhi')}
      <h2>Where We Conduct Workshops in Delhi</h2>
      <p><strong>Corporate Offices:</strong> Offices in Connaught Place, Bhikaji Cama Place, and Nehru Place are our most frequent Delhi bookings. We set up on your conference room floor or cafeteria — setup takes 20 minutes and we handle all cleanup.</p>
      <p><strong>Schools &amp; Colleges:</strong> We work with schools across Vasant Kunj, Dwarka, Rohini, and Saket for annual days and art sessions. Groups of 30 to 300+ students in assembly halls or classrooms.</p>
      <p><strong>Private Homes &amp; Event Venues:</strong> Birthday parties, kitty parties, and bachelorettes in South Delhi, Hauz Khas, and central Delhi. At your home, a rented farmhouse, or a café — we adapt to any space.</p>
      <h2>A Session That Shows What We Do</h2>
      <p>Jaypee Public School booked a full-school Bottle Lamp Art session with Kraftykinni — 150+ students creating upcycled glass bottle lamps in a single afternoon. Each student took home a finished, display-worthy lamp. The upcycling theme aligned with the school's sustainability focus. <a href="/blog/bottle-lamp-art-workshop-school-delhi-ncr">Read the full Jaypee School case study</a>.</p>
      <h2>What Past Participants Say</h2>
      <blockquote cite="https://www.google.com/maps/place/KraftyKinni/@28.5032749,77.3817466,17z/data=!3m1!4b1!4m6!3m5!1s0x390ce9fb49d4e935:0xbed5ad5b5362b002!8m2!3d28.5032702!4d77.3843215!16s%2Fg%2F11svwnn70v">
        <p>"Our students were completely engaged throughout the session. Shramita made it so easy and fun — even the shy kids opened up. We'd love to have Kraftykinni back again!"</p>
        <cite>— Shivani, Google review</cite>
      </blockquote>
      <h2>Key Takeaways</h2>
      <ul>
        <li>All ${TOTAL_WORKSHOPS} signature activities available across Delhi</li>
        <li>₹600–₹800 per person depending on group size, minimum 20 participants</li>
        <li>Covers Connaught Place, South Delhi, Dwarka, Rohini, Nehru Place, and more</li>
        <li>7 days' notice and a 50% deposit confirm your booking</li>
      </ul>`,
  },
  {
    path: '/workshops-in-gurgaon',
    title: 'Art Workshops in Gurgaon | Team Building | Kraftykinni',
    description: `Corporate art workshops and team building in Gurgaon. Office or off-site, plus school sessions. ${TOTAL_WORKSHOPS} activities, all materials included. ₹600–₹800/person.`,
    h1: 'Art Workshops in Gurgaon',
    bodyContent: `<h1>Art Workshops in Gurgaon — For Corporate Teams and Events</h1>
      <p>Gurgaon's corporate ecosystem is exactly where Kraftykinni thrives. We regularly conduct corporate art workshops for teams in Gurgaon's major business hubs — from DLF Cyber City to Udyog Vihar, MG Road, Sohna Road, and Golf Course Road. Companies in Gurgaon choose Kraftykinni for quarterly team-building events, employee appreciation days, onboarding workshops, and annual day activities. We bring all art supplies directly to your Gurgaon office or preferred venue — no logistics burden on your HR team.</p>
      <h2>Neighbourhoods We Cover in Gurgaon</h2>
      <p><strong>DLF Cyber City</strong> — the most frequent booking location. We regularly run workshops for tech and consulting companies in Cyber City's office towers. Setup works in standard conference rooms and cafeteria spaces.</p>
      <p><strong>Udyog Vihar</strong> — large manufacturing and services companies with teams of 100+ are a core segment. Block Printing and Tie &amp; Dye are the top choices for larger Udyog Vihar groups.</p>
      <p><strong>MG Road and IFFCO Chowk</strong> — retail and hospitality sector offices. Smaller, more intimate sessions of 20–40 participants.</p>
      <p><strong>Golf Course Road and Sohna Road</strong> — financial services and startup offices. Lippan Art and Boho Canvas are the most requested activities in this corridor.</p>
      <p><strong>Sector 29, Sector 56, and Manesar</strong> — including co-working spaces and industrial campuses. We cater to all group sizes across these areas.</p>
      <h2>All ${TOTAL_WORKSHOPS} Activities Available in Gurgaon</h2>
      <p>Lippan Art, Mandala Art, Tie and Dye, Boho Canvas Art, Wall &amp; Rope Art, Bottle Lamp Art, Block Printing, Clay Art, Glass Painting, Texture Art, Tote Bag Painting, Trinket Tray Painting, MDF Fridge Magnet, Canvas Pouch Painting, Botanical Dyeing Printing, Rock Painting, Umbrella Painting, Cap Painting, Canvas Pearl Art, Clay Mirror Art, Mirror Painting.</p>
      <h2>Employee Engagement in Gurgaon</h2>
      <p>Art workshops are one of the highest-rated <a href="/employee-engagement-activities-gurgaon">employee engagement activities in Gurgaon</a>. Post-event surveys consistently show that participants rate art sessions above conventional team games and off-site dinners for connection and enjoyment. The session structure — everyone making something at the same table — removes hierarchy and creates natural conversation between people who rarely interact across departments.</p>
      <h2>Pricing</h2>
      <ul>
        <li><strong>Small Group (20–50 people):</strong> ₹800 per person — all materials included</li>
        <li><strong>Standard (50–100 people):</strong> ₹700 per person — all materials included</li>
        <li><strong>Large Group (100+ people):</strong> ₹600 per person — all materials included</li>
      </ul>
      ${cityAudiencesHtml('gurgaon')}
      <h2>Frequently Asked Questions</h2>
      <h3>Do you conduct art workshops at Gurgaon offices?</h3>
      <p>Yes — Kraftykinni travels to your Gurgaon office with all materials. We regularly run workshops at offices in DLF Cyber City, Udyog Vihar, MG Road, Golf Course Road, and Sohna Road. Setup takes 20–30 minutes and we handle all cleanup after the session.</p>
      <h3>What is the cost of a corporate art workshop in Gurgaon?</h3>
      <p>Pricing starts at ₹800 per person for groups of 20–50, ₹700 per person for 50–100, and ₹600 per person for 100+ participants. All materials are included. There are no additional travel or setup charges within Gurgaon.</p>
      <h3>What activities work best for corporate teams in Gurgaon?</h3>
      <p>The most popular activities for Gurgaon corporate teams are Lippan Art, Boho Canvas Art, Block Printing, and Mandala Art. All four produce a finished piece in 90 minutes and require no prior art experience. Tie &amp; Dye is the top choice for large groups of 100+.</p>
      <h3>How far in advance should I book a workshop in Gurgaon?</h3>
      <p>Minimum 7 days advance notice is required to arrange materials and confirm logistics. A 50% deposit secures the date. Shramita confirms availability within 24 hours of your enquiry.</p>
      <h3>Can you run a workshop at an off-site venue in Gurgaon?</h3>
      <p>Yes — we work at office cafeterias, hotel banquet rooms, co-working spaces, and outdoor terrace venues across Gurgaon. You only need to provide tables, chairs, and a flat work surface. We bring everything else.</p>
      ${cityFaqHtml('gurgaon')}
      <h2>What Past Participants Say</h2>
      <blockquote cite="https://www.google.com/maps/place/KraftyKinni/@28.5032749,77.3817466,17z/data=!3m1!4b1!4m6!3m5!1s0x390ce9fb49d4e935:0xbed5ad5b5362b002!8m2!3d28.5032702!4d77.3843215!16s%2Fg%2F11svwnn70v">
        <p>"My child had a lovely experience at the magnet art workshop. Shramita is a lovely and humble host and children were really enjoying. Her skill set is worth appreciating."</p>
        <cite>— Rishabh Garg, Google review</cite>
      </blockquote>
      <h2>Key Takeaways</h2>
      <ul>
        <li>Covers DLF Cyber City, Udyog Vihar, MG Road, Golf Course Road, and Sohna Road</li>
        <li>₹600–₹800 per person, all materials included</li>
        <li>Lippan Art, Boho Canvas, Block Printing, and Mandala Art are top picks</li>
        <li>7 days' notice and a 50% deposit confirm a date</li>
      </ul>`,
  },
  {
    path: '/workshops-in-noida',
    title: 'Art Workshops in Noida | Corporate & School | Kraftykinni',
    description: `Art workshops in Noida and Greater Noida for corporate teams, schools & private events. ${TOTAL_WORKSHOPS} activities, all materials included. ₹600–₹800/person.`,
    h1: 'Art Workshops in Noida',
    bodyContent: `<h1>Art Workshops in Noida — Corporate and School Sessions</h1>
      <p>Noida has rapidly grown into one of the most active corporate and educational hubs in the NCR, and Kraftykinni serves both. We conduct corporate art workshops for companies across Sector 62, Sector 16, and Film City Road, as well as school and college workshops for institutions in Noida and Greater Noida. Our workshops at Amity University are among our most frequently repeated.</p>
      <h2>Areas We Cover in Noida</h2>
      <p>Sector 62, Sector 16, Film City Road, Sector 18, Expressway, Greater Noida, Knowledge Park, Sector 125, and all areas across Noida and Greater Noida.</p>
      <h2>All ${TOTAL_WORKSHOPS} Activities Available in Noida</h2>
      <p>Lippan Art, Mandala Art, Tie and Dye, Boho Canvas Art, Wall &amp; Rope Art, Bottle Lamp Art, Block Printing, Clay Art, Glass Painting, Texture Art, Tote Bag Painting, Trinket Tray Painting, MDF Fridge Magnet, Canvas Pouch Painting, Botanical Dyeing Printing, Rock Painting, Umbrella Painting, Cap Painting, Canvas Pearl Art, Clay Mirror Art, Mirror Painting.</p>
      <h2>Employee Engagement in Noida</h2>
      <p>Art workshops are one of the highest-rated <a href="/employee-engagement-activities-noida">employee engagement activities in Noida</a>. Post-event surveys consistently show that participants rate art sessions above conventional team games and off-site dinners for connection and enjoyment. The session structure — everyone making something at the same table — removes hierarchy and creates natural conversation between people who rarely interact across departments.</p>
      <h2>Pricing for Art Workshops in Noida</h2>
      <ul>
        <li><strong>Small Group (20–50 people):</strong> ₹800 per person — all materials included</li>
        <li><strong>Standard (50–100 people):</strong> ₹700 per person — all materials included</li>
        <li><strong>Large Group (100+ people):</strong> ₹600 per person — all materials included</li>
      </ul>
      <p>A 50% deposit confirms the booking. Minimum 7 days advance notice required.</p>
      ${cityAudiencesHtml('noida')}
      <h2>Frequently Asked Questions</h2>
      <h3>Do you conduct art workshops across all areas of Noida?</h3>
      <p>Yes — Kraftykinni travels to your location anywhere in Noida and Greater Noida, including Sector 62, Sector 16, Film City Road, Sector 18, the Expressway corridor, Knowledge Park, and Sector 125. If your area is not listed, reach out and we will confirm availability.</p>
      <h3>What is the cost of an art workshop in Noida?</h3>
      <p>Pricing starts at ₹800 per person for groups of 20–50, ₹700 per person for 50–100 participants, and ₹600 per person for groups of 100+. All art materials, facilitation, setup, and cleanup are included.</p>
      <h3>Do you work with universities and colleges in Noida?</h3>
      <p>Yes — Amity University is one of our most frequently repeated bookings, alongside other colleges and schools across Noida and Greater Noida. Sessions are adapted for student groups, college fests, and orientation events.</p>
      <h3>How far in advance should I book an art workshop in Noida?</h3>
      <p>A minimum of 7 days advance notice is required to arrange materials and confirm logistics. A 50% deposit confirms your booking.</p>
      <h3>Do participants need any prior art experience?</h3>
      <p>No prior art experience is needed. Every Kraftykinni session is guided step by step by Shramita Govil, Fevicryl Certified Artist. Participants of all skill levels finish with a completed artwork they are proud of.</p>
      <h3>What is the minimum group size for an art workshop in Noida?</h3>
      <p>The minimum group size is 20 participants, with sessions scaling up to 200+ in a single booking. Additional facilitators are brought in for larger groups.</p>
      ${cityFaqHtml('noida')}
      <h2>What Past Participants Say</h2>
      <blockquote cite="https://www.google.com/maps/place/KraftyKinni/@28.5032749,77.3817466,17z/data=!3m1!4b1!4m6!3m5!1s0x390ce9fb49d4e935:0xbed5ad5b5362b002!8m2!3d28.5032702!4d77.3843215!16s%2Fg%2F11svwnn70v">
        <p>"This workshop felt like therapy! Working with clay was incredibly soothing, and the environment was so positive. It's a great way to unwind and reconnect with your creative side."</p>
        <cite>— Navneet Arya, Google review</cite>
      </blockquote>
      <h2>Key Takeaways</h2>
      <ul>
        <li>Covers Sector 62, Sector 16, Film City Road, Greater Noida, and Knowledge Park</li>
        <li>₹600–₹800 per person, minimum group size of 20</li>
        <li>Regular facilitator for Amity University student events</li>
        <li>7 days' notice and a 50% deposit confirm your booking</li>
      </ul>`,
  },

  {
    path: '/blog/janmashtami-krishna-art-workshop-delhi-ncr',
    title: 'Janmashtami Craft Workshop Ideas Delhi NCR | Kraftykinni',
    description: 'Celebrate Janmashtami 2026 with hand-painted Dahi Handi matkis and mirror-work Radha Krishna trinket trays. School and private workshops across Delhi NCR.',
    h1: 'Janmashtami 2026 — Dahi Handi Matki Painting and Radha Krishna Trinket Trays in Delhi NCR',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Janmashtami 2026 — Dahi Handi Matki Painting and Radha Krishna Trinket Trays in Delhi NCR',
        'description': 'Celebrate Janmashtami 2026 with hand-painted Dahi Handi matkis and mirror-work Radha Krishna trinket trays. School and private workshops across Delhi NCR.',
        'url': 'https://kraftykinni.in/blog/janmashtami-krishna-art-workshop-delhi-ncr',
        'datePublished': '2026-08-13',
        'dateModified': '2026-08-13',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/janmashtami-krishna-art-workshop-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Janmashtami 2026 — Dahi Handi Matki Painting and Radha Krishna Trinket Trays in Delhi NCR</h1>
      <p>Every year in the days before Janmashtami, Delhi NCR classrooms and living rooms turn into miniature Vrindavans — peacock feathers, mini matkis, and Radha-Krishna cutouts start appearing well before the festival itself. Krishna Janmashtami falls on Friday, 4 September 2026, and it remains one of the busiest festival-craft windows on the Kraftykinni calendar. This year Kraftykinni is running two Janmashtami-themed variations of its regular workshops: a hand-painted Dahi Handi matki, and a mirror-embellished Radha Krishna trinket tray, both built on techniques Shramita Govil, a Fevicryl Certified Artist, already teaches year-round.</p>
      <h2>Dahi Handi Matki Painting — A Clay Art Variation</h2>
      <p>The Dahi Handi — the pot Krishna is said to have raided for butter as a child — is the most recognisable symbol of Janmashtami. Participants start with a plain clay pot and build it up with acrylic paint, hand-lettering such as "Radhe Krishna," a string of beads, and cotton stuffed at the rim to represent the makhan spilling out, finished with a peacock feather and a small Krishna-and-cow figurine. Sessions run 1.5 to 2 hours, no sculpting experience needed.</p>
      <h2>Radha Krishna Mirror Trinket Tray — A Trinket Tray Painting Variation</h2>
      <p>This option builds on the regular Trinket Tray Painting workshop. Participants paint a Radha Krishna scene at the centre of a round MDF tray, bordered by a lotus-petal frame finished with small mirror pieces, echoing the mirror-inlay technique from the Lippan Art workshop. It runs as a guided, step-by-step session, and the finished tray doubles as a jewellery or desk tray for the rest of the year.</p>
      <h2>Why Janmashtami Craft Works Well for Schools and Home Puja</h2>
      <p>For schools, a hands-on craft period complements dress-up and storytelling and sends every child home with something they made. For private bookings, a hand-painted matki or trinket tray gives families a puja-ready decoration without needing to source one from a shop.</p>
      <h2>Book a Janmashtami Workshop in Delhi NCR</h2>
      <p>Kraftykinni runs both workshops for schools, housing societies, and private bookings across Delhi, Gurgaon, and Noida ahead of Janmashtami on 4 September 2026. Pricing starts at ₹600 per person for groups of 100+, ₹700 for 50–100, and ₹800 for groups of 20–50, all materials included. WhatsApp +91 9599622210 to book.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>When is Janmashtami in 2026?</h3>
      <p>Krishna Janmashtami falls on Friday, 4 September 2026. Booking a festival craft session a week or two ahead is recommended.</p>
      <h3>What is Dahi Handi Matki Painting?</h3>
      <p>A Janmashtami variation of the Clay Art workshop, where participants hand-paint a plain clay pot with festival motifs to recreate the Dahi Handi.</p>
      <h3>What is the Radha Krishna Trinket Tray workshop?</h3>
      <p>A themed version of the Trinket Tray Painting workshop — a hand-painted Radha Krishna scene with a mirror-embellished lotus border on a round MDF tray.</p>
      <h3>Are these workshops suitable for schools?</h3>
      <p>Yes. Both formats run in 1.5 to 2 hours, fit comfortably into a school festival period, and need no prior art experience.</p>
      <h3>How do I book a Janmashtami workshop before September 4?</h3>
      <p>WhatsApp +91 9599622210 with your preferred date, location, and group size. Booking a week or two ahead is recommended.</p>
    `,
  },

  {
    path: '/blog/ganesh-chaturthi-clay-ganpati-idol-workshop-delhi-ncr',
    title: 'Ganesh Chaturthi Clay Idol Workshop Delhi NCR | Kraftykinni',
    description: 'Celebrate Ganesh Chaturthi 2026 with a hand-painted eco-friendly clay Ganpati idol from Kraftykinni. School, corporate and private workshops in Delhi NCR.',
    h1: 'Ganesh Chaturthi 2026 — Eco-Friendly Clay Ganpati Idol Painting Workshops in Delhi NCR',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Ganesh Chaturthi 2026 — Eco-Friendly Clay Ganpati Idol Painting Workshops in Delhi NCR',
        'description': 'Celebrate Ganesh Chaturthi 2026 with a hand-painted eco-friendly clay Ganpati idol from Kraftykinni. School, corporate and private workshops in Delhi NCR.',
        'url': 'https://kraftykinni.in/blog/ganesh-chaturthi-clay-ganpati-idol-workshop-delhi-ncr',
        'datePublished': '2026-08-14',
        'dateModified': '2026-08-14',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/ganesh-chaturthi-clay-ganpati-idol-workshop-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Ganesh Chaturthi 2026 — Eco-Friendly Clay Ganpati Idol Painting Workshops in Delhi NCR</h1>
      <p>Every September, Delhi NCR balconies and puja corners fill up with Ganpati idols bought in a hurry from the nearest stall — usually Plaster of Paris, usually painted in the same handful of factory colours. Ganesh Chaturthi falls on Monday, 14 September 2026, and this year Kraftykinni is running it differently: a hands-on workshop where participants paint their own eco-friendly clay Ganpati idol from a plain, unpainted base. The workshop is a variation of Kraftykinni's regular Clay Art workshop, led by Shramita Govil, a Fevicryl Certified Artist, running for schools, housing societies, corporate CSR days, and private home-puja bookings across Delhi, Gurgaon, and Noida.</p>
      <h2>Why Clay, Not Plaster of Paris</h2>
      <p>Kraftykinni's Ganpati idols are made from natural clay rather than Plaster of Paris — clay dissolves cleanly during visarjan, while POP idols do not break down the same way and are widely discouraged for that reason. Participants start with a plain, unpainted clay idol rather than a template that is already coloured in, so every finished Ganpati looks slightly different.</p>
      <h2>How the Painting Session Works</h2>
      <p>Each participant works on their own plain clay idol using acrylic paints, fine brushes, and metallic gold detailing for the crown, jewellery, and dhoti. Shramita demonstrates the base colours and traditional detailing first, then participants build up their own idol at their own pace, finishing with small extras like a garland, a modak, or a mouse at the base. A session runs 1.5 to 2 hours, no prior experience needed, and every participant leaves with their own finished, immersion-ready idol.</p>
      <h2>Ganesh Wall Hangings — An MDF Fridge Magnet Variation</h2>
      <p>Kraftykinni also runs a Ganesh wall-hanging format built on the same technique as the MDF Fridge Magnet workshop — a hand-cut MDF shape, hand-painted rather than moulded. The base is cut into a small plaque with a Ganesh face and trunk in profile, finished with acrylic colour, a pearl bead border, a jute hanging cord strung with wooden beads, and a small brass bell. It works as a door or entrance hanging through the festival and stays up as a keepsake afterward.</p>
      <h2>Ganesh Tealight Holders — A Trinket Tray Painting Variation</h2>
      <p>The second add-on format builds on the Trinket Tray Painting workshop, using the same round MDF base and mirror-inlay technique from Lippan Art. Participants paint a Ganesh silhouette on a small stand, then finish a round base with a mirror-cutwork border, with a tealight seated at the centre — a quicker table-top piece that suits kitty parties and festive evenings.</p>
      <h2>Who These Workshops Are For</h2>
      <p>Schools use the clay idol session as a Ganesh Chaturthi craft period paired with a short story of Ganesha's birth, with the wall hanging as a quicker add-on for younger grades. Housing societies and RWAs book the idol session ahead of their society's Ganpati sthapana, often adding the tealight holder as a shorter evening craft slot. Corporate teams increasingly book the clay idol workshop as a CSR or sustainability-linked activity, since the "no Plaster of Paris" choice gives a wellness day a genuine, tangible angle. Private bookings tend to be families wanting a hand-painted idol for home puja, sometimes with the wall hanging or tealight holder added on.</p>
      <h2>Book a Ganesh Chaturthi Workshop in Delhi NCR</h2>
      <p>Kraftykinni runs the eco-friendly Clay Ganpati idol workshop, along with the MDF wall hanging and mirror-work tealight holder formats, for schools, housing societies, corporate CSR days, and private bookings across Delhi, Gurgaon, and Noida, ahead of Ganesh Chaturthi on 14 September 2026. Sessions run 1.5 to 2 hours, with pricing starting at ₹600 per person for groups of 100+, ₹700 for 50–100, and ₹800 for groups of 20–50 — all materials included. WhatsApp +91 9599622210 to check availability.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>When is Ganesh Chaturthi in 2026?</h3>
      <p>Ganesh Chaturthi falls on Monday, 14 September 2026. Schools, housing societies, and families in Delhi NCR typically book festival craft sessions in the two weeks before the date.</p>
      <h3>Why use a clay Ganpati idol instead of Plaster of Paris?</h3>
      <p>Clay idols dissolve cleanly during visarjan, while Plaster of Paris idols do not break down the same way and are widely discouraged for that reason. Kraftykinni's clay idols are genuinely immersion-safe, not just decorative.</p>
      <h3>What does the Ganesh Chaturthi clay idol workshop actually involve?</h3>
      <p>Participants hand-paint their own plain, unpainted clay Ganpati idol using acrylic paints and metallic gold detailing, guided step by step by Shramita Govil, a Fevicryl Certified Artist. Sessions run 1.5 to 2 hours.</p>
      <h3>What other Ganesh Chaturthi craft formats does Kraftykinni offer besides the clay idol?</h3>
      <p>Kraftykinni also runs a hand-painted MDF Ganesh wall hanging (a variation of the MDF Fridge Magnet workshop) and a mirror-work Ganesh tealight holder (a variation of Trinket Tray Painting), both as shorter add-on activities alongside the main clay idol session.</p>
      <h3>Can this be booked as a corporate CSR activity?</h3>
      <p>Yes. Companies book the eco-friendly clay Ganpati idol workshop as a CSR or sustainability-linked activity ahead of Ganesh Chaturthi, replacing a Plaster of Paris purchase with a hands-on, immersion-safe alternative the team makes themselves.</p>
      <h3>How much does a Ganesh Chaturthi workshop cost in Delhi NCR?</h3>
      <p>Pricing starts at ₹600 per person for groups of 100+, ₹700 per person for 50–100, and ₹800 per person for groups of 20–50. All materials are included, with no separate venue charge since Kraftykinni travels to your location.</p>
    `,
  },

  {
    path: '/blog/trending-art-craft-workshops-delhi-ncr',
    title: "What's Trending in Art & Craft Workshops? | Kraftykinni",
    description: "What's trending in art and craft workshops in 2026 — personalization, mindful crafts, eco-friendly materials — from Kraftykinni's Delhi NCR sessions.",
    h1: "What's Trending in Art & Craft Workshops in Delhi NCR Right Now (2026)",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "What's Trending in Art & Craft Workshops in Delhi NCR Right Now (2026)",
        'description': "What's trending in art and craft workshops in 2026 — personalization, mindful crafts, eco-friendly materials — from Kraftykinni's Delhi NCR sessions.",
        'url': 'https://kraftykinni.in/blog/trending-art-craft-workshops-delhi-ncr',
        'datePublished': '2026-09-04',
        'dateModified': '2026-09-04',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/trending-art-craft-workshops-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>What's Trending in Art & Craft Workshops in Delhi NCR Right Now (2026)</h1>
      <p>If you've searched for what's trending in art and craft lately, the honest answer isn't a single new craft — it's a shift in what people want the craft to do for them. Across the workshops Kraftykinni has run through 2026, three things keep repeating: participants want something personal, not generic; something slow, not another five-minute activity; and something made from materials that don't feel wasteful. Everything below comes from actual sessions Kraftykinni has run this year, not a trend report.</p>
      <h2>Personalization Has Replaced Generic Craft Kits</h2>
      <p>The single biggest shift this year has been away from "everyone paints the same template" toward pieces built around a specific person or relationship. For Friendship Day, Kraftykinni's MDF Fridge Magnet workshop turned into a personalized photo-magnet session — participants brought a photo of a friend and painted a magnet built around that exact picture. The same shift showed up for Raksha Bandhan, where siblings painted magnets referencing real in-jokes rather than a standard rakhi motif.</p>
      <h2>Slow, Meditative Crafts Are Winning Over Quick DIY</h2>
      <p>The second shift is toward activities that take genuine, unhurried time rather than another 20-minute craft. Dot Mandala Art is the clearest example — at a recent corporate session in Noida, a 20-person team spent an hour building symmetrical patterns one dot at a time at their own desks. There's no way to rush a dot mandala, and that's the point: it forces a real pause in a way a five-minute craft can't.</p>
      <h2>Eco-Conscious Materials Are Now a Default Expectation</h2>
      <p>A few years ago, "eco-friendly craft" was a request schools or CSR teams made specifically for Environment Day. In 2026, it's closer to a default expectation. Kraftykinni's Clay Art workshop now runs an eco-friendly clay Ganpati idol format for Ganesh Chaturthi — natural clay instead of Plaster of Paris, so the idol dissolves cleanly at visarjan instead of sitting in a landfill. The same instinct drives the upcycled bottle art sessions Kraftykinni runs through the year.</p>
      <h2>Heritage Indian Crafts Are Finding a Wider Audience</h2>
      <p>The third pattern is renewed interest in traditional Indian craft techniques — not as a museum topic, but as something people actually want to sit down and learn. Lippan Art, the mirror-inlay mud work that originates from Kutch, Gujarat, remains one of Kraftykinni's most-searched workshops on its own. Block printing has drawn interest from an unexpected direction too — a recent session welcomed an Israeli family learning the technique together.</p>
      <h2>What This Means for Corporate Teams Booking in Gurgaon and Delhi</h2>
      <p>For corporate teams, all three shifts point the same way: art workshops are being booked less as generic entertainment and more as a deliberate reset — personalized, unhurried, and increasingly tied to a real CSR or wellness goal. That's especially visible in Gurgaon, where Kraftykinni continues to see steady enquiry volume for corporate team-building sessions that run desk-side rather than needing a separate offsite venue.</p>
      <h2>Book a Workshop Built Around Where Craft Is Headed</h2>
      <p>Kraftykinni runs all of the formats mentioned here — Dot Mandala Art, personalized MDF magnets and trinket trays, eco-friendly clay idols, Lippan Art, and block printing — for corporate teams, schools, and private events across Delhi, Gurgaon, and Noida. Every session is led by Shramita Govil, a Fevicryl Certified Artist, with pricing starting at ₹600 per person for groups of 100+, ₹700 for 50–100, and ₹800 for 20–50, all materials included. WhatsApp +91 9599622210 to check availability.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What is trending in art and craft right now?</h3>
      <p>In 2026, three trends are driving most craft workshop bookings: personalization (custom photo magnets and named keepsakes over generic templates), slow and meditative formats like Dot Mandala Art over quick five-minute crafts, and eco-conscious materials such as natural clay idols and upcycled bottle art. Kraftykinni, a Delhi NCR art workshop studio, has run all three formats across corporate, school, and private bookings through 2026.</p>
      <h3>What are the most popular creative workshops in Delhi NCR right now?</h3>
      <p>Dot Mandala Art, personalized MDF photo-magnet workshops, and heritage crafts like Lippan Art and block printing are among the most-booked creative workshops in Delhi NCR in 2026, based on Kraftykinni's own session bookings.</p>
      <h3>Are DIY workshops still popular in Delhi NCR?</h3>
      <p>Yes. What has changed in 2026 is the format: participants increasingly prefer personalized, unhurried sessions like Dot Mandala Art or custom photo-magnet painting over quick generic craft activities.</p>
      <h3>What's a good corporate team-building activity trend in Gurgaon?</h3>
      <p>Desk-side or boardroom art workshops that double as a wellness reset are the strongest corporate team-building trend in Gurgaon right now — Dot Mandala Art in particular, since it needs no offsite venue and gives every participant a finished piece.</p>
      <h3>Does Kraftykinni use eco-friendly materials?</h3>
      <p>Yes. Kraftykinni's Ganesh Chaturthi workshop uses natural clay idols instead of Plaster of Paris, and its Environment Day sessions turn upcycled bottles into painted planters and décor.</p>
    `,
  },

  {
    path: '/blog/corporate-diwali-celebration-ideas-delhi-ncr',
    title: 'Corporate Diwali Activities Delhi NCR 2026 | Kraftykinni',
    description: 'Planning a corporate Diwali in Delhi, Gurgaon or Noida? 9 hands-on Diwali art activities, pricing and group-size guidance for 20-200+ employees.',
    h1: 'Corporate Diwali Celebration Ideas for Delhi NCR: 9 Creative Activities Employees Actually Enjoy',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Corporate Diwali Celebration Ideas for Delhi NCR: 9 Creative Activities Employees Actually Enjoy',
        'description': 'Planning a corporate Diwali celebration in Delhi, Gurgaon or Noida? 9 hands-on Diwali art activities, pricing, group-size guidance and how Kraftykinni runs them for 20-200+ employees.',
        'url': 'https://kraftykinni.in/blog/corporate-diwali-celebration-ideas-delhi-ncr',
        'datePublished': '2026-09-11',
        'dateModified': '2026-09-12',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/corporate-diwali-celebration-ideas-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Corporate Diwali Celebration Ideas for Delhi NCR: 9 Creative Activities Employees Actually Enjoy</h1>
      <p><strong>Updated 26 October 2026.</strong> Diwali is on Sunday, 8 November, and corporate Diwali workshops need at least 10 days' advance booking. That makes 29 October the last date to book a session that falls on or before Diwali itself.</p>
      <p>Diwali falls on Sunday, 8 November 2026. Beyond décor, sweets and games, hands-on creative activities give employees something to actually participate in — and something they take home. Kraftykinni runs corporate Diwali art workshops for 20–200+ employees, all-beginner-friendly, with materials included, across Delhi, Gurgaon, and Noida, led by Shramita Govil, a Fevicryl Certified Artist.</p>
      <h2>What Makes a Good Corporate Diwali Activity</h2>
      <p>Easy to join with no prior art experience needed; scalable from 20 to 150+ people; time-efficient at 60–120 minutes; inclusive; take-home; office-friendly with minimal mess; and photogenic for internal comms.</p>
      <h2>9 Corporate Diwali Art Activities for Employees</h2>
      <p>For most corporate teams, we recommend the Lippan Ganesha Canvas Art, Diya Painting or the Lippan Mirror Tealight Holder first — they combine easy participation with a genuinely useful take-home piece.</p>
      <h3>1. Lippan Ganesha Canvas Art</h3>
      <p>Our flagship Diwali format — a mirror-inlay Ganesha built on canvas using the Lippan Art technique from Kutch, Gujarat, set against a hand-blended festive background. 90–120 minutes, groups of 20–100.</p>
      <h3>2. Diya Painting</h3>
      <p>Our most-requested format — hand-painted clay diyas with acrylic colours, floral motifs and metallic detailing, using the Clay Art technique. 60–75 minutes, groups of 30–200+.</p>
      <h3>3. Diwali Jar Painting (Tealight Jars)</h3>
      <p>Employees hand-paint a stained-glass-style mosaic design onto a glass jar, using the Glass Painting technique, then fit it with a warm tealight for a group lights-on reveal. 75–90 minutes, groups of 20–150.</p>
      <h3>4. Lippan Mirror Tealight Holder</h3>
      <p>A round mirror-inlay plate built around a central tealight, using the Lippan Art technique. A premium alternative for offices that already ran diya painting last year. 75–90 minutes, groups of 20–100.</p>
      <h3>5. Lippan Mirror Décor Plate</h3>
      <p>A circular mandala of mirror pieces built up on a coloured base, using the Lippan Art technique in a faster, simpler format than the flagship canvas. 60–75 minutes, groups of 20–150.</p>
      <h3>6. Mini Lippan Art Wall Hanging</h3>
      <p>A small tasselled, mirror-inlay wall hanging using the Lippan Art technique in miniature — a lighter, more compact take-home piece for shorter time slots. 60–75 minutes, groups of 20–150.</p>
      <h3>7. Madhubani Art Coasters</h3>
      <p>Employees hand-paint a Madhubani folk-art design — elephants, fish and birds are popular motifs — onto a set of wooden coasters, a functional keepsake with a genuine cultural-heritage story. 60–90 minutes, groups of 20–150.</p>
      <h3>8. Shubh-Labh Hanging Basket</h3>
      <p>Employees paint a small jute-handled hanging basket with the traditional "Shubh" and "Labh" script and fill it with festive artificial flowers — one of Diwali's most recognisable auspicious phrases, symbolising good fortune and gain. 60–75 minutes, groups of 20–150.</p>
      <h3>9. Riddhi-Siddhi Hanging Basket</h3>
      <p>The same jute-handled hanging basket format, painted with "Riddhi" and "Siddhi" — the auspicious pairing for prosperity and spiritual accomplishment. Often run alongside the Shubh-Labh basket as a matching pair, or offered as a design choice. 60–75 minutes, groups of 20–150.</p>
      <h2>Which Diwali Activity Fits Your Team</h2>
      <p>20–40 employees: Lippan Ganesha Canvas Art or Lippan Mirror Tealight Holder. 50–100 employees: Diwali Jar Painting or Diya Painting. 100–200+ employees: Diya Painting, Madhubani Art Coasters or Mini Lippan Art Wall Hanging. Premium experience: Lippan Ganesha Canvas Art. Short 60-minute slot: Diya Painting or Mini Lippan Art Wall Hanging. Cultural/heritage angle: Madhubani Art Coasters. Auspicious festive symbolism: Shubh-Labh Hanging Basket or Riddhi-Siddhi Hanging Basket. Something different from last year: Diwali Jar Painting or Lippan Mirror Décor Plate.</p>
      <h2>What a Corporate Diwali Workshop Costs in Delhi NCR</h2>
      <p>Standard pricing is ₹800 per person for groups of 20–50, ₹700 for 50–100, and ₹600 for 100+, all materials included. Diwali-specific formats with mirror inlay work — the Lippan Ganesha Canvas Art and Lippan Mirror Tealight Holder — are typically priced toward the upper end of that range or slightly above it, depending on materials.</p>
      <h2>How a Kraftykinni Corporate Diwali Workshop Works</h2>
      <p>You pick the activity, group size, date and theme in advance. On the day, Kraftykinni brings all materials and sets up at your office; Shramita Govil runs a short demonstration then guides participants step-by-step. Employees take their finished piece home, and setup/cleanup is handled by Kraftykinni.</p>
      <h2>Why Art Works Especially Well for Corporate Diwali</h2>
      <p>Kraftykinni has run 50+ corporate workshops for 1,500+ participants across Delhi, Gurgaon, and Noida. Every session is designed for beginners and scales from 20 to 200+ participants with full setup and cleanup handled on-site.</p>
      <h2>Corporate Diwali Activities in Gurgaon and Noida</h2>
      <p>Gurgaon: Cyber City, Udyog Vihar, Golf Course Road, Sohna Road, DLF Cyber Park — the Lippan Ganesha Canvas Art, Lippan Mirror Tealight Holder and Mini Lippan Art Wall Hanging work well for this MNC-heavy market. Noida: Sectors 62, 63, 135, 142, 16/18 — Diya Painting, Diwali Jar Painting and Madhubani Art Coasters suit Noida's larger, price-sensitive office events.</p>
      <h2>Planning Timeline for Your Office Diwali Workshop</h2>
      <p>6–8 weeks before: shortlist activity and vendor. 4–6 weeks: confirm participant count and format. 2–3 weeks: lock in materials, branding, logistics. 10 days: the last date we can take a booking. 1 week: confirm attendance and venue setup. Event day: Kraftykinni handles setup and facilitation on-site.</p>
      <h2>Booking Late? Your Last-Minute Diwali Options</h2>
      <p>Corporate Diwali workshops need at least 10 days' advance booking. With Diwali on Sunday, 8 November, the last date to book a session on or before Diwali is 29 October.</p>
      <p>If you are close to that cut-off, choose a format that fits a short slot, such as Diya Painting or the Mini Lippan Art Wall Hanging, both 60–75 minutes. If you have already missed it, a celebration date after Diwali can still be booked with 10 days' notice. WhatsApp +91 9599622210 with your date, headcount and location, and we will confirm what is available.</p>
      <h2>Who Else Books a Diwali Workshop</h2>
      <p>Schools run diya painting or Madhubani coasters as a Diwali craft period. Cafés book jar painting or diya painting as a festive pop-up. Colleges book a live workshop stall for their annual Diwali Mela. Event managers book Kraftykinni as the craft-activity vendor for a client's Diwali event.</p>
      <p>Running Diwali for a school, college, café, residential society or home group rather than an office? Read our <a href="/blog/diwali-art-workshop-schools-societies-delhi-ncr">Diwali art workshop guide for schools, societies and home groups</a>.</p>
      <h2>Get a Corporate Diwali Quote</h2>
      <p>Tell us your employee count, location, and preferred date, and we'll recommend a workshop that fits your team, timing and budget. WhatsApp +91 9599622210 with your details and which of the nine formats you'd like to run. Corporate Diwali bookings need at least 10 days' advance notice.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>When is Diwali in 2026?</h3>
      <p>Diwali (Lakshmi Puja) falls on Sunday, 8 November 2026. Most corporate offices in Delhi NCR book their celebration workshop through October and into early November.</p>
      <h3>How far in advance do I need to book a corporate Diwali workshop?</h3>
      <p>At least 10 days in advance. With Diwali on 8 November 2026, the last date to book a session on or before Diwali is 29 October. Sessions after Diwali can be booked with the same 10 days of notice.</p>
      <h3>What are the best Diwali activities for corporate offices in Delhi NCR?</h3>
      <p>The Lippan Ganesha Canvas Art, Diya Painting and the Lippan Mirror Tealight Holder are the top recommendations, combining easy participation with a genuinely useful take-home piece.</p>
      <h3>How much does a corporate Diwali art workshop cost?</h3>
      <p>₹800 per person for groups of 20–50, ₹700 for 50–100, and ₹600 for 100+, all materials included. Diwali-specific mirror-inlay formats sit toward the upper end of that range.</p>
      <h3>Which Diwali activity works best for 100+ employees?</h3>
      <p>Diya Painting, Madhubani Art Coasters, and the Mini Lippan Art Wall Hanging all scale comfortably to 100–300+ participants in a single session.</p>
      <h3>Can the workshop be conducted at our Gurgaon or Noida office?</h3>
      <p>Yes. Kraftykinni travels to your office across Delhi, Gurgaon, and Noida and handles all setup and cleanup on-site.</p>
      <h3>Do employees need previous art experience?</h3>
      <p>No. Every format is designed for complete beginners, guided step-by-step by Shramita Govil, a Fevicryl Certified Artist.</p>
      <h3>What is the difference between the Shubh-Labh and Riddhi-Siddhi hanging baskets?</h3>
      <p>Both use the same jute-handled hanging basket format and take a similar 60–75 minutes. The difference is the painted script and meaning — Shubh-Labh symbolises good fortune and gain, while Riddhi-Siddhi symbolises prosperity and spiritual accomplishment. Many offices run both so employees can pick a design.</p>
      <h3>Can the artwork be customised to our company colours or branding?</h3>
      <p>Yes, particularly the Lippan Ganesha Canvas Art and the hanging basket formats, where colours or the Hindi script can be adjusted. Other formats can include light branding on request.</p>
      <h3>How long does a corporate Diwali workshop take?</h3>
      <p>Most formats run 60 to 90 minutes. Diya Painting and the Mini Lippan Art Wall Hanging are fastest at 60–75 minutes; the Lippan Ganesha Canvas Art and Lippan Mirror Tealight Holder run closer to 90–120 minutes.</p>
      <h3>Do you run Diwali craft workshops for schools, cafés or colleges too?</h3>
      <p>Yes. Schools book diya painting or Madhubani coasters, cafés run festive pop-up sessions, and colleges book a live workshop stall for their annual Diwali Mela. Event managers can also book Kraftykinni as the craft-activity vendor for a client's Diwali event.</p>
    `,
  },

  {
    path: '/blog/navratri-tie-dye-trinket-tray-workshop-delhi-ncr',
    title: 'Navratri Workshop Ideas Delhi NCR 2026 | Kraftykinni',
    description: 'Navratri 2026 workshop ideas: a 9-colours Tie & Dye session for corporate teams and a garba trinket tray for schools. Delhi, Gurgaon, Noida.',
    h1: 'Navratri 2026 Workshop Ideas — Tie & Dye "9 Colours" Sessions and Garba Trinket Trays in Delhi NCR',
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': 'Navratri 2026 Workshop Ideas — Tie & Dye "9 Colours" Sessions and Garba Trinket Trays in Delhi NCR',
        'description': 'Navratri 2026 office and school workshop ideas: a 9-colours Tie & Dye session for corporate teams and a garba trinket tray for schools. Delhi, Gurgaon, Noida.',
        'url': 'https://kraftykinni.in/blog/navratri-tie-dye-trinket-tray-workshop-delhi-ncr',
        'datePublished': '2026-09-25',
        'dateModified': '2026-09-25',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/navratri-tie-dye-trinket-tray-workshop-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Navratri 2026 Workshop Ideas — Tie & Dye "9 Colours" Sessions and Garba Trinket Trays in Delhi NCR</h1>
      <p>Most Delhi NCR offices already do some version of the "9 colours of Navratri" tradition — wearing the colour assigned to each of the nine days. Navratri Ghatasthapana falls on Sunday, 11 October 2026, and Kraftykinni is running two festival-timed workshops this year: a Tie & Dye session built around the 9-colours idea for corporate teams, and a garba-ready Trinket Tray for schools and private bookings, both variations of workshops Shramita Govil, a Fevicryl Certified Artist, runs year-round.</p>
      <h2>"9 Colours of Navratri" Tie & Dye — A Corporate Workshop</h2>
      <p>Using the regular Tie & Dye workshop format, participants fold, twist, and bind a plain t-shirt, tote bag, or dupatta before applying dye in that day's Navratri colour, so the take-home piece ties directly to the festival. Sessions run 1.5 to 2 hours and scale from 20 to 200+ participants.</p>
      <h2>Garba Trinket Tray — A Practical Take on Trinket Tray Painting</h2>
      <p>A themed version of the Trinket Tray Painting workshop. Participants paint a plain MDF tray with bold colours, mirror-work borders, or Navratri-colour patterns, creating somewhere for bangles and jewellery to land during garba and dandiya nights, and an everyday jewellery or desk tray afterward.</p>
      <h2>Why This Works for Offices and Schools</h2>
      <p>For offices, it replaces a passive colour-of-the-day tradition with an active one and photographs well for internal comms. For schools, a garba trinket tray session fits well as a pre-festival craft period and sends students home with something practical rather than a decoration.</p>
      <h2>Book a Navratri Workshop in Delhi NCR</h2>
      <p>Kraftykinni runs both workshops for corporate teams, schools, and private bookings across Delhi, Gurgaon, and Noida ahead of Navratri on 11 October 2026. Pricing starts at ₹600 per person for groups of 100+, ₹700 for 50–100, and ₹800 for groups of 20–50, all materials included. WhatsApp +91 9599622210 to book.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>When is Navratri in 2026?</h3>
      <p>Navratri Ghatasthapana falls on Sunday, 11 October 2026. Booking a festival workshop two to three weeks ahead is recommended.</p>
      <h3>What is the "9 Colours of Navratri" Tie & Dye workshop?</h3>
      <p>A Navratri variation of the Tie & Dye workshop, where participants dye a t-shirt, tote bag, or dupatta in that day's assigned Navratri colour.</p>
      <h3>What is the Garba Trinket Tray workshop?</h3>
      <p>A themed version of the Trinket Tray Painting workshop — a hand-painted MDF tray to hold bangles and jewellery during garba and dandiya nights.</p>
      <h3>Is the Tie & Dye workshop suitable for large offices?</h3>
      <p>Yes. It scales from 20 to 200+ participants, runs 1.5 to 2 hours, and needs no prior experience.</p>
      <h3>How do I book a Navratri workshop before October 11?</h3>
      <p>WhatsApp +91 9599622210 with your preferred date, location, and group size. Booking two to three weeks ahead is recommended.</p>
    `,
  },

  {
    path: '/blog/daughters-day-personalised-gifts-workshop-delhi-ncr',
    title: "Daughter's Day Gift Ideas Delhi NCR | Kraftykinni",
    description: 'Daughter\'s Day gift ideas in Delhi NCR: handmade, personalised custom canvas art, clay keepsakes and made-to-order nameplates.',
    h1: "Daughter's Day — Personalised Craft Gifts and Keepsakes in Delhi NCR",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Daughter's Day — Personalised Craft Gifts and Keepsakes in Delhi NCR",
        'description': "Handmade, personalised Daughter's Day gift ideas from Kraftykinni — custom canvas art, clay keepsakes, and made-to-order nameplates.",
        'url': 'https://kraftykinni.in/blog/daughters-day-personalised-gifts-workshop-delhi-ncr',
        'datePublished': '2026-09-24',
        'dateModified': '2026-09-24',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/daughters-day-personalised-gifts-workshop-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Daughter's Day — Personalised Craft Gifts and Keepsakes in Delhi NCR</h1>
      <p>India's Daughter's Day falls on the last Sunday of September every year. Kraftykinni puts together a few handmade alternatives to flowers or a card, split across two ways of getting one: a guided private workshop session, or a made-to-order custom piece.</p>
      <h2>A Personalised Canvas Piece — Boho Canvas Art</h2>
      <p>The regular Boho Canvas Art workshop is normally an abstract, earthy-tone painting format, but for a private Daughter's Day booking it can be taken further into a fully personalised portrait piece — a hand-painted character built specifically for the person receiving it. A private session runs 1.5 to 2 hours with no drawing experience needed.</p>
      <h2>A Clay Keepsake — Personalised Photo Charm</h2>
      <p>Built on the regular Clay Art workshop, this variation sculpts a small hand-painted clay frame around a chosen photo, finished with decorative details like a heart accent — a handmade alternative to a printed photo frame.</p>
      <h2>Made-to-Order: Personalised Name Letters and Monogram Wall Hangings</h2>
      <p>These are made-to-order pieces, not a group workshop. Personalised wooden name letters, each hand-painted with its own pattern, spell out a name for wall display. A monogram wall hanging builds a small hand-painted scene inside a single initial. Pricing depends on the number of letters, size, and design detail — WhatsApp Kraftykinni directly with the name or initial you'd like for a custom quote.</p>
      <h2>Book a Workshop or Order a Custom Piece</h2>
      <p>For the Boho Canvas Art or Clay Art sessions, private bookings in Delhi, Gurgaon, and Noida start at ₹600–800 per person depending on group size, all materials included. For a made-to-order nameplate or monogram wall hanging, message the same number directly with the name/initial and design you have in mind. WhatsApp +91 9599622210 either way.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>When is Daughter's Day?</h3>
      <p>India's Daughter's Day falls on the last Sunday of September every year.</p>
      <h3>Can the Boho Canvas Art workshop be personalised into a portrait, not just an abstract design?</h3>
      <p>Yes — for private bookings, the format can be adapted into a fully personalised character or portrait piece rather than the usual abstract composition.</p>
      <h3>What is the personalised clay photo charm?</h3>
      <p>A variation of the Clay Art workshop where a small hand-painted clay frame is sculpted around a chosen photo, finished with details like a heart accent.</p>
      <h3>Are the personalised name letters and monogram wall hangings a workshop I can book?</h3>
      <p>No — these are made-to-order pieces Kraftykinni creates individually, not a group workshop. WhatsApp +91 9599622210 directly with the name or initial and design you'd like.</p>
      <h3>How do I book a Daughter's Day workshop or order a custom piece?</h3>
      <p>WhatsApp +91 9599622210. For the Boho Canvas Art or Clay Art private workshops, share your preferred date, location, and group size. For a custom nameplate or monogram wall hanging, share the name/initial and design you want instead.</p>
    `,
  },

  {
    path: '/blog/world-mental-health-day-art-workshop-delhi-ncr',
    title: "World Mental Health Day Art Workshop Delhi NCR | Kraftykinni",
    description: "World Mental Health Day is 10 October. Guided mandala, clay and Lippan art breaks for teams, schools and adults in Delhi, Gurgaon and Noida. Book now.",
    h1: "World Mental Health Day 2026: Art Workshops for Stress Relief in Delhi NCR",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "World Mental Health Day 2026: Art Workshops for Stress Relief in Delhi NCR",
        'description': "World Mental Health Day is 10 October. Guided mandala, clay and Lippan art breaks for teams, schools and adults in Delhi, Gurgaon and Noida. Book now.",
        'url': 'https://kraftykinni.in/blog/world-mental-health-day-art-workshop-delhi-ncr',
        'datePublished': '2026-09-29',
        'dateModified': '2026-09-29',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/world-mental-health-day-art-workshop-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>World Mental Health Day 2026: Art Workshops for Stress Relief in Delhi NCR</h1>
      <p>World Mental Health Day is observed every year on 10 October — this year that is Saturday, 10 October 2026. For most workplaces and schools it passes with a poster, an email, or a short talk. Kraftykinni's take is simpler: give people a genuine, screen-free hour to slow down, use their hands, and sit next to each other without a meeting agenda.</p>
      <p>This post covers what a guided art break can and cannot do, which Kraftykinni workshops suit that purpose best, and how teams, schools and adults across Delhi, Gurgaon and Noida can book one. A quick note up front: these are creative sessions, not therapy or treatment, and they are not a substitute for professional mental health support.</p>
      <h2>This Year's Theme: Lived Experiences Heard</h2>
      <p>The World Federation for Mental Health has set the 2026 theme as <a href="https://wfmh.global/news/2026.26-08-11_world-mental-health-day-2026">"Lived Experiences Heard: Real Voices, Real Change"</a>. It is a theme about listening to people's own accounts of what they go through, rather than talking over them.</p>
      <p>An art session cannot do that work on its own. What it can do is create a low-pressure setting where colleagues, classmates or friends are side by side, hands busy, and conversation happens naturally instead of being forced. Many people find it easier to talk while they are doing something with their hands, and a group art activity gives that setting without anyone being put on the spot.</p>
      <h2>Why a Hands-On Creative Break Helps People Slow Down</h2>
      <p>Most working days are made of screens, notifications and back-to-back calls. A guided art session is close to the opposite: one task, one surface, materials in front of you, and no way to multitask. Slow, repetitive, tactile work — placing dots, pressing clay, coiling rope — gives attention somewhere gentle to rest, and many participants describe coming out of a session calmer and more talkative than they went in.</p>
      <p>Kraftykinni's sessions are built around that idea. There is no grading, no prior experience needed, and every participant ends the hour with a finished object of their own. That low-stakes, visible result is a large part of why people leave a session feeling lighter rather than drained.</p>
      <h2>Dot Mandala Art — A Desk-Side Reset for Teams</h2>
      <p>If you want a single workshop for World Mental Health Day, <a href="/workshops/mandala-art">Dot Mandala Art</a> is the most natural fit. Participants use fine dotting tools and acrylic paint to build a symmetrical pattern one dot at a time on a round wooden base. It cannot be rushed, which is exactly why it works as a pause.</p>
      <p>Kraftykinni ran this format for a 20-person team at an office in Noida Sector 90, set up desk-side so nobody had to travel anywhere. Laptops were closed, the floor got quieter, and by the end managers and analysts were comparing dot spacing rather than checking inboxes. The full account is in the <a href="/blog/dot-mandala-art-corporate-workshop-noida">Noida dot mandala case study</a>.</p>
      <p>The sessions are guided step by step, so participants with no art background still finish a complete, symmetric piece. Sessions can run in about an hour for a focused break, or up to 1.5 to 2 hours with a demonstration and more detailed designs.</p>
      <h2>Clay Art — Tactile and Grounding</h2>
      <p>For groups that prefer to work with their hands rather than a brush, <a href="/workshops/clay-art">Clay Art</a> is a good alternative. Participants shape and paint small air-dry clay pieces using Fevicryl Mouldit, and the physical act of pressing, rolling and shaping tends to be absorbing in a way that screen work is not. It suits school groups, adult hobby sessions and corporate teams equally, and it needs no experience.</p>
      <p>Many participants say the tactile side is what they enjoy most, and the session ends with a keepsake they made themselves rather than something bought.</p>
      <h2>Lippan Art and Wall Rope Art — Slow, Repetitive, Absorbing</h2>
      <p>Two of Kraftykinni's heritage-style workshops are especially good for a calm, unhurried session. In <a href="/workshops/lippan-art">Lippan Art</a>, participants build raised clay patterns and place small mirrors by hand, following the Kutch folk tradition. In <a href="/workshops/wall-rope-art">Wall Rope Art</a>, cotton rope is coiled into a spiral and painted, which is repetitive and focused in a similar way.</p>
      <p>Both formats reward patience over skill, and both leave participants with a piece they can hang at home or at their desk.</p>
      <h2>Who These Sessions Are For</h2>
      <p><strong>Corporate teams.</strong> A desk-side or boardroom session is an easy way to mark World Mental Health Day without booking an offsite. Kraftykinni brings all materials and handles setup and cleanup, for groups from 20 to 200+. See the <a href="/corporate-art-workshops">corporate art workshops page</a>, or the pages for <a href="/employee-engagement-activities-gurgaon">employee engagement in Gurgaon</a> and <a href="/employee-engagement-activities-noida">employee engagement in Noida</a>.</p>
      <p><strong>Schools.</strong> Mental Health Day is a good prompt for a calm, non-competitive creative period in place of a regular class. Students can work on Mandala, Clay or Rope Art in a guided format that suits mixed abilities. Details are on the <a href="/school-art-workshops">school art workshops page</a>.</p>
      <p><strong>Adults, friends and kitty parties.</strong> Not everyone has a company or a school to organise this for them. A small private session for friends, a community group or a kitty party is a relaxed way to spend a Saturday, and no drawing experience is needed. See the <a href="/private-art-workshops">private art workshops page</a>.</p>
      <h2>A 10-Minute Dot Pattern You Can Try at Your Desk</h2>
      <p>You do not need a workshop to try the basic idea. Here is a short, free version you can do today with a pen and a sheet of paper:</p>
      <ol><li>Draw a small circle in the middle of the page and fill it with a few evenly spaced dots.</li><li>Draw a ring of dots around it, keeping the spacing as even as you can.</li><li>Keep adding rings outward, changing the dot size or the spacing on each ring.</li><li>Breathe slowly, and only focus on the next dot — not on how the whole thing will look.</li><li>Stop after ten minutes, whether or not it is finished.</li></ol>
      <h2>Book a World Mental Health Day Session</h2>
      <p>Kraftykinni runs Dot Mandala Art, Clay Art, Lippan Art and Wall Rope Art sessions across Delhi, Gurgaon and Noida. Corporate pricing starts at ₹600 per person for groups of 100+, ₹700 per person for 50–100, and ₹800 per person for 20–50, all materials included. Private and school bookings start at ₹600–800 per person depending on group size.</p>
      <p>Because 10 October is a Saturday, most offices and schools will want a session in the days around it. Booking a week or two ahead is recommended. To check availability, WhatsApp <strong>+91 9599622210</strong> with your preferred date, location and group size.</p>
      <h2>If You Need More Than a Creative Break</h2>
      <p>An art session can be a good pause, but it is not treatment. If you or someone you know is struggling with low mood, anxiety, or thoughts of self-harm, please speak to a qualified professional or a trusted person. In India, Tele-MANAS offers free, confidential, 24/7 support in multiple languages on <strong>14416</strong> (or 1800-891-4416).</p>
      <h2>Frequently Asked Questions</h2>
      <h3>When is World Mental Health Day 2026?</h3>
      <p>World Mental Health Day is observed every year on 10 October. In 2026 it falls on Saturday, 10 October.</p>
      <h3>What is the theme of World Mental Health Day 2026?</h3>
      <p>The World Federation for Mental Health has set the 2026 theme as "Lived Experiences Heard: Real Voices, Real Change".</p>
      <h3>Can an art workshop help with stress?</h3>
      <p>Many people find a guided, screen-free art session a calming break, because slow and repetitive making gives attention somewhere gentle to rest. It is a relaxing activity, not a medical treatment, and it does not replace professional support.</p>
      <h3>Do I need art experience to join a wellbeing workshop?</h3>
      <p>No. Kraftykinni sessions are guided step by step and rely on patience rather than drawing skill, so participants with no art background finish a complete piece.</p>
      <h3>Which Kraftykinni workshop is best for a calming team activity?</h3>
      <p>Dot Mandala Art is the most popular choice for a calm team reset because it is slow, structured and easy to run desk-side. Clay Art, Lippan Art and Wall Rope Art are also good, tactile options.</p>
      <h3>Can Kraftykinni run a session at our office or school in Delhi, Gurgaon or Noida?</h3>
      <p>Yes. Kraftykinni brings all materials and runs sessions at your office, school or venue across Delhi, Gurgaon and Noida. WhatsApp +91 9599622210 with your date, location and group size.</p>
      <h3>Is an art workshop a substitute for therapy?</h3>
      <p>No. Art sessions are creative and relaxing, but they are not therapy or treatment. If you are struggling, please speak to a qualified professional. In India, Tele-MANAS offers free 24/7 support on 14416.</p>
    `,
  },

  {
    path: '/blog/diwali-art-workshop-schools-societies-delhi-ncr',
    title: "Diwali Art Workshop Delhi NCR: Schools, Groups | Kraftykinni",
    description: "Book a Diwali art workshop in Delhi NCR for schools, colleges, cafés, societies and home groups. Diya painting, Lippan and Madhubani, ₹600–₹800/person.",
    h1: "Diwali Art Workshop in Delhi NCR for Schools, Colleges, Cafés and Home Groups",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Diwali Art Workshop in Delhi NCR for Schools, Colleges, Cafés and Home Groups",
        'description': "Book a Diwali art workshop in Delhi NCR for schools, colleges, cafés, societies and home groups. Diya painting, Lippan and Madhubani, ₹600–₹800/person.",
        'url': 'https://kraftykinni.in/blog/diwali-art-workshop-schools-societies-delhi-ncr',
        'datePublished': '2026-10-03',
        'dateModified': '2026-10-03',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/diwali-art-workshop-schools-societies-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Diwali Art Workshop in Delhi NCR for Schools, Colleges, Cafés and Home Groups</h1>
      <p>Diwali falls on Sunday, 8 November 2026. If you are organising a Diwali art workshop in Delhi NCR for a school, a college fest, a café, a residential society or a group of friends and family, this guide covers the three Diwali formats Kraftykinni runs for these groups: Diya Painting, the Lippan Mirror Tealight Holder and Madhubani Art Coasters.</p>
      <p>Every session is guided step by step by <a href="/about">Shramita Govil</a>, a Fevicryl Certified Artist, with all materials included and no prior art experience needed. Looking for an office celebration instead? See our guide to <a href="/blog/corporate-diwali-celebration-ideas-delhi-ncr">Diwali workshop ideas for offices</a>.</p>
      <h2>Who Books a Diwali Art Workshop</h2>
      <p><strong>Schools</strong> run Diya Painting or Madhubani Art Coasters as a Diwali craft period. Kraftykinni's school workshops cover students from Grade 3 through college level, and the facilitator travels to your school. The <a href="/school-art-workshops">school art workshops page</a> has group formats and pricing.</p>
      <p><strong>Colleges</strong> book a live Diya Painting or coaster-painting stall as part of an annual Diwali Mela.</p>
      <p><strong>Cafés</strong> book Diya Painting or Diwali Jar Painting as a festive pop-up session for customers, a sip-and-craft format alongside chai and Diwali snacks.</p>
      <p><strong>Residential societies and community groups</strong> book a private session at a club, community hall or residential complex, so neighbours can make something together for Diwali.</p>
      <p><strong>Home groups of 10 or more</strong>, whether family, friends or a kitty party, book a session in a living room or a rented venue. Kraftykinni brings all the supplies and you provide tables, chairs and good lighting. Details are on the <a href="/private-art-workshops">private art workshops page</a>.</p>
      <h2>Three Diwali Art Workshop Formats for Schools and Groups</h2>
      <p>These are the same three formats that appear in our guide for offices, with notes here for schools, colleges, cafés, societies and home groups. In each one, every participant finishes a piece to take home.</p>
      <h2>1. Diya Painting</h2>
      <p><strong>Duration:</strong> 60–75 minutes · <strong>Take-home:</strong> Yes</p>
      <p>Participants hand-paint clay diyas with acrylic colours, floral motifs and metallic detailing, using the same <a href="/workshops/clay-art">Clay Art</a> technique. There is no wheel and no kiln, and every design comes out different. It is our most-requested Diwali format, and at 60–75 minutes it is one of the shorter ones, which suits a school period or a stall at a college Diwali Mela.</p>
      <h2>2. Lippan Mirror Tealight Holder</h2>
      <p><strong>Duration:</strong> 75–90 minutes · <strong>Take-home:</strong> Yes</p>
      <p>Participants build a round mirror-inlay plate around a central tealight, using the same <a href="/workshops/lippan-art">Lippan Art</a> technique, the mud-and-mirror inlay work from Kutch, Gujarat. It is a good option when a group has already done diya painting before and wants something that still feels festive but different.</p>
      <h2>3. Madhubani Art Coasters</h2>
      <p><strong>Duration:</strong> 60–90 minutes · <strong>Take-home:</strong> Yes</p>
      <p>Participants hand-paint a Madhubani folk-art design onto a set of wooden coasters. Elephants, fish and birds are popular motifs. It gives a school or college group a cultural-heritage angle, along with a functional piece that people actually use at home.</p>
      <h2>Which Diwali Format Fits Your Group</h2>
      <p>A quick way to narrow the three down:</p>
      <ul><li>School Diwali craft period → Diya Painting or Madhubani Art Coasters</li><li>College Diwali Mela stall → Diya Painting or Madhubani Art Coasters</li><li>Café festive pop-up → Diya Painting or Diwali Jar Painting</li><li>Residential society or home group that wants a display piece → Lippan Mirror Tealight Holder</li><li>Shorter slot → Diya Painting (60–75 minutes)</li><li>Cultural or heritage angle → Madhubani Art Coasters</li><li>Did diya painting last year → Lippan Mirror Tealight Holder</li></ul>
      <h2>Group Size, Pricing and Notice for Diwali Workshops</h2>
      <p>The terms depend on who is booking.</p>
      <p><strong>Schools and colleges:</strong> groups from 20 students up to 200+. Pricing is ₹800 per student for 20–50 students, ₹700 for 50–100 and ₹600 for 100+, all materials included. Minimum 7 days' advance notice, with a 50% deposit to confirm the booking.</p>
      <p><strong>Residential societies and home groups (private bookings):</strong> groups from 10 participants upward. Pricing is ₹600–₹800 per person regardless of group size, all materials included. Minimum 5 days' notice, with a 50% deposit to confirm your date.</p>
      <p><strong>Cafés:</strong> share your date and the expected number of participants when you enquire, and we will confirm the details for a pop-up session.</p>
      <p>The final quote depends on the format, group size and materials you choose.</p>
      <h2>Booking Deadlines for Diwali 2026</h2>
      <p>Diwali is on Sunday, 8 November 2026. The notice periods above count back from your event date, not from Diwali itself. A session held on Diwali Sunday needs a private booking by <strong>Tuesday, 3 November</strong> (5 days' notice) or a school or college booking by <strong>Sunday, 1 November</strong> (7 days' notice).</p>
      <p>Those are minimums, not recommendations. Weekend dates fill first, and for private groups we suggest booking about two weeks ahead for a Saturday. For Saturday, 7 November, that means enquiring by around 24 October.</p>
      <h2>How a Diwali Art Workshop Works</h2>
      <p><strong>Before the event</strong>: you choose the format, group size, date and venue.</p>
      <p><strong>On the day</strong>: Kraftykinni brings all the materials. <a href="/about">Shramita Govil</a> demonstrates the technique and then guides everyone step by step. For private bookings you only need to provide tables, chairs and adequate lighting.</p>
      <p><strong>At the end</strong>: every participant finishes a piece to take home. Kraftykinni has run 50+ workshops for 1,500+ participants across Delhi, Gurgaon and Noida.</p>
      <h2>Book a Diwali Art Workshop</h2>
      <p>To check availability, WhatsApp <strong>+91 9599622210</strong> with your school, society, café or group name, the expected number of participants, your location (Delhi, Gurgaon or Noida), your preferred date and which of the three formats you would like to run.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>When is Diwali in 2026?</h3>
      <p>Diwali (Lakshmi Puja) falls on Sunday, 8 November 2026.</p>
      <h3>What is the minimum group size for a Diwali art workshop?</h3>
      <p>Schools and colleges book from 20 students upward. Private groups such as residential societies and home groups book from 10 participants upward.</p>
      <h3>How much does a Diwali art workshop cost for schools, societies and home groups?</h3>
      <p>For schools and colleges, pricing is ₹800 per student for 20–50 students, ₹700 for 50–100 and ₹600 for 100+. For private groups it is ₹600–₹800 per person regardless of group size. All materials are included, and the final quote depends on the format and materials.</p>
      <h3>How much notice do you need for a Diwali workshop?</h3>
      <p>Schools and colleges need a minimum of 7 days' notice. Private bookings need a minimum of 5 days' notice. A 50% deposit confirms the booking. Weekend dates fill first, so book earlier where you can.</p>
      <h3>Which Diwali workshop is best for school students?</h3>
      <p>Schools typically run Diya Painting or Madhubani Art Coasters as a Diwali craft period. Diya Painting takes 60–75 minutes and Madhubani Art Coasters take 60–90 minutes.</p>
      <h3>Do participants need art experience?</h3>
      <p>No. Every session is guided step by step by Shramita Govil, a Fevicryl Certified Artist, and every participant finishes a piece to take home.</p>
      <h3>Can the workshop be held at our school, society or home?</h3>
      <p>Yes. Kraftykinni brings all materials and runs sessions across Delhi, Gurgaon and Noida. For private bookings you need to provide tables, chairs and adequate lighting.</p>
      <h3>I am organising Diwali for an office. Is this the right page?</h3>
      <p>This guide is for schools, colleges, cafés, societies and home groups. For an office celebration, read our separate guide to Diwali workshop ideas for offices, linked at the top of this post.</p>
    `,
  },

  {
    path: '/blog/corporate-art-workshops-delhi-ncr-guide',
    title: "Corporate Art Workshops: A Delhi NCR Guide | Kraftykinni",
    description: "What a corporate art workshop is, how a session runs, formats, group sizes of 20–200+, cost from ₹600/person and how to book in Delhi, Gurgaon and Noida.",
    h1: "Corporate Art Workshops in Delhi NCR: A Complete Guide to Formats, Cost and Booking",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Corporate Art Workshops in Delhi NCR: A Complete Guide to Formats, Cost and Booking",
        'description': "What a corporate art workshop is, how a session runs, formats, group sizes of 20–200+, cost from ₹600/person and how to book in Delhi, Gurgaon and Noida.",
        'url': 'https://kraftykinni.in/blog/corporate-art-workshops-delhi-ncr-guide',
        'datePublished': '2026-10-01',
        'dateModified': '2026-10-01',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/corporate-art-workshops-delhi-ncr-guide' },
      },
    ],
    bodyContent: `<h1>Corporate Art Workshops in Delhi NCR: A Complete Guide to Formats, Cost and Booking</h1>
      <p>A corporate art workshop is a guided creative session where a team sits down together and each person makes a finished piece of artwork to keep. No drawing skill is needed, because a facilitator walks the whole group through the technique step by step.</p>
      <p>This guide explains what a session looks like, the formats Kraftykinni runs, group sizes, cost and how booking works for teams in Delhi, Gurgaon and Noida. If you are ready to request a quote, our <a href="/corporate-art-workshops">corporate art workshops</a> page has the full activity list.</p>
      <h2>What Is a Corporate Art Workshop?</h2>
      <p>In a corporate art workshop, a team makes something with its hands, together, in one sitting. Everyone works on the same activity, such as painting a canvas, building a mirror-inlay piece or block-printing fabric. Everyone finishes with an object they made and take home.</p>
      <p>Companies book these sessions for team-building days, employee engagement events, festival celebrations, wellbeing days and large annual days. You may also see them called corporate craft workshops or art workshops for corporates. The format is the same: a facilitated, beginner-friendly session with all materials supplied.</p>
      <h2>What Happens in a Session</h2>
      <p>A Kraftykinni session follows the same simple pattern regardless of the activity:</p>
      <ol><li>Kraftykinni brings every art supply and sets up before the session. Your venue only needs tables and chairs.</li><li>Shramita Govil, a Fevicryl Certified Artist, demonstrates the technique to the whole group.</li><li>Participants work step by step with guidance. No prior art experience is assumed.</li><li>Every participant finishes a piece and takes it home.</li><li>Kraftykinni cleans up afterwards.</li></ol>
      <h2>Corporate Art Workshop Formats</h2>
      <p>Sessions run between 1 and 2.5 hours depending on the activity. Here are the formats grouped by the duration listed on each workshop page.</p>
      <p><strong>1 to 1.5 hours:</strong> <a href="/workshops/rock-painting">Rock Painting</a>.</p>
      <p><strong>1.5 to 2 hours:</strong> <a href="/workshops/mandala-art">Mandala Art</a>, <a href="/workshops/tie-and-dye">Tie &amp; Dye</a>, <a href="/workshops/boho-canvas">Boho Canvas Art</a>, <a href="/workshops/bottle-lamp-art">Bottle Lamp Art</a>, <a href="/workshops/block-printing">Block Printing</a>, <a href="/workshops/clay-art">Clay Art</a>, <a href="/workshops/glass-painting">Glass Painting</a>, <a href="/workshops/texture-art">Texture Art</a>, <a href="/workshops/tote-bag-painting">Tote Bag Painting</a>, <a href="/workshops/trinket-tray">Trinket Tray Painting</a>, <a href="/workshops/mdf-fridge-magnet">MDF Fridge Magnet</a>, <a href="/workshops/canvas-pouch">Canvas Pouch Painting</a>, <a href="/workshops/botanical-dyeing-printing">Botanical Dyeing Printing</a>, <a href="/workshops/cap-painting">Cap Painting</a> and <a href="/workshops/mirror-painting">Mirror Painting</a>.</p>
      <p><strong>2 to 2.5 hours:</strong> <a href="/workshops/lippan-art">Lippan Art</a>, <a href="/workshops/wall-rope-art">Wall Rope Art</a>, <a href="/workshops/umbrella-painting">Umbrella Painting</a>, <a href="/workshops/canvas-pearl-art">Canvas Pearl Art</a> and <a href="/workshops/clay-mirror-art">Clay Mirror Art</a>.</p>
      <h2>How to Choose a Format</h2>
      <p>Kraftykinni recommends an activity based on your group size, the tone of the event and the time you have. As a starting point:</p>
      <ul><li>Most requested for corporate groups → Lippan Art, Mandala Art or Boho Canvas Art</li><li>Outdoor or high-energy events → Tie &amp; Dye</li><li>Branded gifting → Tote Bag Painting or Canvas Pouch Painting</li><li>A calm desk-side reset → Dot Mandala Art, a variation of Mandala Art</li><li>A short slot → Rock Painting, or a desk-side Dot Mandala session of about an hour</li></ul>
      <h2>Real Examples From Delhi NCR Offices</h2>
      <p><strong>Gurgaon:</strong> 40 Cars24 employees made hand-painted clay trinkets with Fevicryl Mouldit at their office in a session of about two hours. Read the full <a href="/blog/clay-trinket-painting-workshop-cars24-gurgaon">Cars24 Gurgaon case study</a>.</p>
      <p><strong>Noida:</strong> a 20-person team at a Sector 90 office ran a desk-side Dot Mandala Art session at their own workstations, with no offsite venue. Read the <a href="/blog/dot-mandala-art-corporate-workshop-noida">Noida dot mandala case study</a>.</p>
      <p>Looking for a ranked list of team activities rather than an explainer? Our guide to <a href="/blog/best-corporate-team-building-activities-gurgaon-2026">team building activities in Gurgaon</a> compares art workshops with other options. Teams planning broader programmes can also see the pages on <a href="/employee-engagement-activities-gurgaon">employee engagement activities in Gurgaon</a> and <a href="/employee-engagement-activities-noida">employee engagement activities in Noida</a>.</p>
      <h2>Group Size and Venue</h2>
      <p>Kraftykinni's corporate sessions are for teams of 20 to 200+ participants across Delhi, Gurgaon and Noida. The large-group format is designed for 100 to 200+ participants, and additional facilitators are brought in if required.</p>
      <p>Sessions can run at your office, a rented venue, a hotel banquet hall or an outdoor space, on any day of the week including weekends. For distributed teams, Kraftykinni also runs live online sessions pan-India, with the materials shipped to each participant.</p>
      <h2>What a Corporate Art Workshop Costs</h2>
      <p>Pricing is per person and scales with group size, with all materials included:</p>
      <p><strong>₹800 per person</strong> for groups of 20–50, <strong>₹700</strong> for 50–100 and <strong>₹600</strong> for 100+.</p>
      <p>Final pricing depends on customisation. Most activities can be aligned to your brand palette or event theme, and Tote Bag Painting and Canvas Pouch Painting are particularly popular as branded gifting workshops.</p>
      <h2>How Booking Works</h2>
      <p>Booking a corporate art workshop takes four steps:</p>
      <ol><li>Share your team size, location, preferred date and the activity you have in mind.</li><li>Kraftykinni recommends a format that fits your group size, event tone and time available.</li><li>Confirm the date with a minimum of 7 days' notice and a 50% deposit. UPI, bank transfer and cash are accepted.</li><li>On the day, Kraftykinni brings the materials, runs the session and cleans up.</li></ol>
      <h2>Plan a Corporate Art Workshop for Your Team</h2>
      <p>See the activities, pricing and logistics on our <a href="/corporate-art-workshops">corporate art workshops</a> page. To check availability, WhatsApp <strong>+91 9599622210</strong> with your team size, location (Delhi, Gurgaon or Noida), preferred date and the activity you would like to run.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What is a corporate art workshop?</h3>
      <p>A corporate art workshop is a guided creative session where a team makes a finished piece of artwork together, led by a facilitator. Kraftykinni supplies all materials, and every participant takes their piece home.</p>
      <h3>How long does a corporate art workshop take?</h3>
      <p>Most activities run 1.5 to 2.5 hours depending on the format. Rock Painting is shorter at 1 to 1.5 hours, and a desk-side Dot Mandala session can run in about an hour for a focused group activity.</p>
      <h3>How many people can join a corporate art workshop?</h3>
      <p>Kraftykinni runs corporate sessions for 20 to 200+ participants. The large-group format is designed for 100 to 200+ participants, with additional facilitators brought in if required.</p>
      <h3>Do employees need art experience?</h3>
      <p>No. Every session is guided step by step by a Fevicryl Certified Artist, so participants of any ability finish a piece they are proud of.</p>
      <h3>How much does a corporate art workshop cost in Delhi NCR?</h3>
      <p>Pricing is ₹800 per person for groups of 20–50, ₹700 for 50–100 and ₹600 for 100+, all materials included. Final pricing depends on customisation.</p>
      <h3>Can the workshop be held at our office, off-site or online?</h3>
      <p>Yes. Sessions run at your office, a rented venue, a hotel banquet hall or an outdoor space, on any day including weekends. Live online sessions are available pan-India with materials shipped to each participant.</p>
      <h3>Can we add our company branding?</h3>
      <p>Yes. Kraftykinni can work with your brand palette and theme across most activities, and Tote Bag Painting and Canvas Pouch Painting are particularly popular as branded gifting workshops.</p>
      <h3>How far in advance should we book?</h3>
      <p>A minimum of 7 days' notice is required, along with a 50% deposit to confirm the date.</p>
    `,
  },
  {
    path: '/blog/mandala-art-workshop-delhi-ncr-beginners-guide',
    title: "Mandala Art Workshop Delhi NCR: Beginner Guide | Kraftykinni",
    description: "New to mandala art? See how a guided mandala workshop works in Delhi NCR: no experience needed, 1.5–2 hours, ₹600–₹800/person, all materials included.",
    h1: "Mandala Art Workshop in Delhi NCR: A Beginner's Guide to Making Your First Mandala",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Mandala Art Workshop in Delhi NCR: A Beginner's Guide to Making Your First Mandala",
        'description': "New to mandala art? See how a guided mandala workshop works in Delhi NCR: no experience needed, 1.5–2 hours, ₹600–₹800/person, all materials included.",
        'url': 'https://kraftykinni.in/blog/mandala-art-workshop-delhi-ncr-beginners-guide',
        'datePublished': '2026-10-06',
        'dateModified': '2026-10-06',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/mandala-art-workshop-delhi-ncr-beginners-guide' },
      },
    ],
    bodyContent: `<h1>Mandala Art Workshop in Delhi NCR: A Beginner's Guide to Making Your First Mandala</h1>
      <p>If you have never picked up a dotting tool, a mandala workshop is one of the easiest places to start. You build a symmetrical pattern from the centre outward, one repeated shape at a time, and a facilitator guides you through every step. No drawing skill is needed.</p>
      <p>This beginner's guide explains what mandala art is, how a Kraftykinni session runs, what you take home and how to book a <a href="/workshops/mandala-art">Mandala Art workshop</a> for your team, school or group in Delhi, Gurgaon and Noida.</p>
      <h2>What Is Mandala Art?</h2>
      <p>Mandala art is the practice of creating symmetrical, circular patterns that radiate outward from a central point, using repeating shapes, dots and colours. The word mandala comes from Sanskrit and means "circle".</p>
      <p>In Kraftykinni's workshop, participants build their own mandala from the centre outward with dotting tools and brushes. Because the pattern is structured and repetitive, it gives you a clear next step at every point, which is why beginners tend to feel at ease with it.</p>
      <h2>Mandala Art vs Dot Mandala Art</h2>
      <p>The two names are closely related. Dot Mandala Art is a variation of the Mandala Art workshop that is built entirely from dots rather than brush strokes. Participants use fine dotting tools and acrylic paint to build the pattern one dot at a time, on a round wooden or MDF base rather than canvas.</p>
      <p>It is slower and more meditative than free-hand painting, because a dot mandala cannot be rushed. You can read how this played out for a real team in our <a href="/blog/dot-mandala-art-corporate-workshop-noida">Noida dot mandala case study</a>.</p>
      <h2>Do You Need Art Experience?</h2>
      <p>No. Shramita Govil, a Fevicryl Certified Artist, guides the group step by step from the very first dot. The structured, symmetrical nature of mandala art means every participant ends up with a finished piece, whatever their background in art.</p>
      <h2>What Happens in a Mandala Art Session</h2>
      <p>A session runs for 1.5 to 2 hours and moves at a relaxed pace. Participants work at their own speed and finish when they are satisfied with the piece.</p>
      <ol><li>A brief introduction to the art form.</li><li>A guided demonstration of the technique.</li><li>Hands-on creation, building your mandala from the centre outward with dotting tools, colours and repeating patterns.</li><li>Kraftykinni brings all materials, and every participant takes their finished mandala home.</li></ol>
      <h2>What You Take Home</h2>
      <p>Every participant completes a colourful, symmetric mandala on canvas or paper. It is display-ready, so it works as a piece for a desk or a wall, or as a gift. The dot mandala format is painted on a round wooden base instead.</p>
      <p>Because each person chooses their own colours and patterns, no two finished pieces look alike, even when the whole group starts from the same technique.</p>
      <h2>Who Books a Mandala Art Workshop</h2>
      <p>The workshop is a popular pick for corporate wellness sessions, mental health awareness events, school art days and team-building retreats. Many HR teams book it as a calm, screen-free break during busy periods.</p>
      <p>A guided art break gives people a slow, hands-on hour. It is a creative session, not therapy or treatment, and it does not replace professional mental health support. For ideas around that theme, see our guide to <a href="/blog/world-mental-health-day-art-workshop-delhi-ncr">art workshops for stress relief in Delhi NCR</a>. Teams can see how the formats compare on our <a href="/corporate-art-workshops">corporate art workshops</a> page.</p>
      <h2>Group Size, Cost and Booking</h2>
      <p>Kraftykinni runs Mandala Art workshops for groups of 20 to 200+ participants across Delhi, Gurgaon and Noida, at your venue. Pricing is ₹600–₹800 per person with all materials included. Online Mandala Art sessions with shipped kits are also available pan-India.</p>
      <p>For corporate bookings, Kraftykinni asks for a minimum of 7 days' notice and a 50% deposit to confirm the date.</p>
      <h2>Book a Mandala Art Workshop</h2>
      <p>To check availability, WhatsApp <strong>+91 9599622210</strong> with your group size, location (Delhi, Gurgaon or Noida), preferred date and whether you would like Mandala Art or the dot mandala format. You can also read more about <a href="/about">Shramita Govil and Kraftykinni</a>.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What is a mandala art workshop?</h3>
      <p>A mandala art workshop is a guided session where participants build a symmetrical, circular pattern from the centre outward using dotting tools, brushes and colours. Kraftykinni supplies all materials and every participant takes their finished piece home.</p>
      <h3>Do I need any art experience to join?</h3>
      <p>No. Shramita Govil guides the group step by step from the first dot, so every participant finishes a piece regardless of their artistic background.</p>
      <h3>How long is the Mandala Art workshop?</h3>
      <p>Sessions run for 1.5 to 2 hours, including a brief introduction, a guided demonstration and hands-on creation time.</p>
      <h3>What is the difference between mandala art and dot mandala art?</h3>
      <p>Dot Mandala Art is a variation of Mandala Art built entirely from dots rather than brush strokes, painted with dotting tools on a round wooden or MDF base.</p>
      <h3>How much does a mandala art workshop cost in Delhi NCR?</h3>
      <p>Pricing is ₹600–₹800 per person with all materials included.</p>
      <h3>How many people can join?</h3>
      <p>Kraftykinni runs Mandala Art workshops for 20 to 200+ participants across Delhi, Gurgaon and Noida. Online sessions with shipped kits are also available pan-India.</p>
    `,
  },

  {
    path: '/blog/texture-art-workshop-delhi-ncr-beginners-guide',
    title: "Texture Art Workshop Delhi NCR: Beginner Guide | Kraftykinni",
    description: "What is a texture art workshop? 6 steps, 1.5–2 hours, no experience needed. Layered canvas for teams in Delhi NCR from ₹600/person, all materials included.",
    h1: "Texture Art Workshop in Delhi NCR: A Beginner's Guide to Layered Mixed-Media Canvas",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Texture Art Workshop in Delhi NCR: A Beginner's Guide to Layered Mixed-Media Canvas",
        'description': "What is a texture art workshop? 6 steps, 1.5–2 hours, no experience needed. Layered canvas for teams in Delhi NCR from ₹600/person, all materials included.",
        'url': 'https://kraftykinni.in/blog/texture-art-workshop-delhi-ncr-beginners-guide',
        'datePublished': '2026-10-09',
        'dateModified': '2026-10-09',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/texture-art-workshop-delhi-ncr-beginners-guide' },
      },
    ],
    bodyContent: `<h1>Texture Art Workshop in Delhi NCR: A Beginner's Guide to Layered Mixed-Media Canvas</h1>
      <p>Texture Art builds a canvas in layers. Instead of painting a picture, you press tissue paper and fabric scraps into acrylic paste, then add colour on top, so the surface has real physical depth. Because the result is abstract, there is no wrong way to do it, which makes it a good first art workshop for people who feel nervous about painting.</p>
      <p>This guide explains how the Kraftykinni <a href="/workshops/texture-art">Texture Art workshop</a> works: the materials, the steps, the time it takes and how groups in Delhi, Gurgaon and Noida can book it.</p>
      <h2>What Is Texture Art?</h2>
      <p>Texture Art is a mixed-media painting technique where layers of materials, including tissue paper, acrylic paste, fabric scraps and paint, are built up on a canvas to create physical depth and dimension. The results are abstract and tactile, even for people who have never painted before.</p>
      <h2>Materials Provided</h2>
      <p>All materials are provided and included in the price, so participants do not need to bring anything:</p>
      <ul><li>Canvas boards</li><li>Acrylic paste</li><li>Tissue paper</li><li>Fabric scraps</li><li>Acrylic colours</li><li>Palette knives</li><li>Brushes</li></ul>
      <h2>How a Texture Art Session Works, Step by Step</h2>
      <p>The session runs for 1.5 to 2 hours. Shramita Govil, a Fevicryl Certified Artist, walks the group through each layer:</p>
      <ol><li><strong>Gather your materials.</strong> Everything is laid out at your station, with no prep needed.</li><li><strong>Apply the first texture layer.</strong> Use a palette knife to spread acrylic paste across the canvas in broad strokes. Uneven strokes add character.</li><li><strong>Add tissue and fabric layers.</strong> Tear tissue paper into irregular pieces and press them into the wet paste to make wrinkled, raised surfaces. Some areas are dense and others sparse, which builds contrast.</li><li><strong>Build depth with paint.</strong> Apply acrylic colours over the textured surface with a palette knife and brush. The colour settles differently on raised and recessed areas.</li><li><strong>Add finishing details.</strong> Refine with highlight colours, edge detailing or extra texture. Shramita helps you judge when the piece feels complete.</li><li><strong>Take your canvas home.</strong> The finished canvas is display-ready once dry.</li></ol>
      <h2>Why Texture Art Suits Beginners</h2>
      <p>The process is abstract and exploratory, so there is no wrong outcome to worry about. Participants who feel intimidated by art often relax once they see the layers taking shape, and no prior painting experience is needed.</p>
      <p>Every canvas is different. Because the process is abstract, no two participants end up with the same piece, which makes each one a personal keepsake.</p>
      <h2>Who Books a Texture Art Workshop</h2>
      <p>Texture Art is a popular choice for corporate creative-thinking sessions, team-building workshops and employee engagement events. It also suits school art days and private events where participants want something visually striking.</p>
      <p>If you are comparing formats for a team, our <a href="/corporate-art-workshops">corporate art workshops</a> page lists the full set of activities.</p>
      <h2>Group Size, Cost and Booking</h2>
      <p>Kraftykinni runs Texture Art workshops for groups of 20 to 200+ participants at your venue across Delhi, Gurgaon and Noida, with pricing of ₹600–₹800 per person and all materials included. Participants only need comfortable clothes they do not mind getting a little paint on.</p>
      <p>To check availability, WhatsApp <strong>+91 9599622210</strong> with your group size, location, preferred date and the activity you would like. You can read more about <a href="/about">Shramita Govil and Kraftykinni</a>.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What is Texture Art?</h3>
      <p>Texture Art is a mixed-media painting technique where layers of tissue paper, acrylic paste, fabric scraps and paint are built up on a canvas to create physical depth. The results are abstract and tactile.</p>
      <h3>Do I need painting experience to join?</h3>
      <p>No. The process is abstract and exploratory, so there is no wrong outcome. Shramita Govil guides everyone through each layer from the beginning.</p>
      <h3>What materials are included?</h3>
      <p>Canvas boards, acrylic paste, tissue paper, fabric scraps, acrylic colours, palette knives and brushes are all provided and included in the price.</p>
      <h3>How long does the Texture Art workshop last?</h3>
      <p>The session runs for 1.5 to 2 hours, including a brief introduction, a guided demonstration and hands-on creation time at your own pace.</p>
      <h3>Can Texture Art be booked for a corporate group?</h3>
      <p>Yes. Kraftykinni accommodates groups of 20 to 200+ participants and runs sessions at client venues across Delhi, Gurgaon and Noida.</p>
      <h3>What do participants take home?</h3>
      <p>Every participant takes home their own finished Texture Art canvas, a unique layered piece that is display-ready once dry.</p>
    `,
  },
  {
    path: '/blog/boho-wall-art-workshop-delhi-ncr',
    title: "Boho Wall Art Workshop Delhi NCR: 3 Formats | Kraftykinni",
    description: "Compare three boho wall décor workshops in Delhi NCR: Wall Rope Art, Canvas Pearl Art and Boho Canvas. Duration, materials, group size, ₹600–₹800/person.",
    h1: "Boho Wall Art Workshops in Delhi NCR: Wall Rope Art vs Canvas Pearl Art vs Boho Canvas",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Boho Wall Art Workshops in Delhi NCR: Wall Rope Art vs Canvas Pearl Art vs Boho Canvas",
        'description': "Compare three boho wall décor workshops in Delhi NCR: Wall Rope Art, Canvas Pearl Art and Boho Canvas. Duration, materials, group size, ₹600–₹800/person.",
        'url': 'https://kraftykinni.in/blog/boho-wall-art-workshop-delhi-ncr',
        'datePublished': '2026-10-04',
        'dateModified': '2026-10-04',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/boho-wall-art-workshop-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Boho Wall Art Workshops in Delhi NCR: Wall Rope Art vs Canvas Pearl Art vs Boho Canvas</h1>
      <p>If you want a workshop that ends with something to hang on the wall, Kraftykinni offers three boho-style options: Wall Rope Art, Canvas Pearl Art and Boho Canvas Art. All three are guided step by step by Shramita Govil, a Fevicryl Certified Artist, with every material supplied.</p>
      <p>This guide compares them side by side, using the details from each workshop page, so you can pick the one that fits your group, your time and your budget. Pricing is the same for all three: ₹600–₹800 per person.</p>
      <h2>Wall Rope Art: Coiled Rope, Painted by Hand</h2>
      <p><a href="/workshops/wall-rope-art">Wall Rope Art</a> is part sculpture, part canvas. Participants coil natural cotton rope into a circular form on a base board, then paint it with earthy botanical motifs, sunrise scenes and boho-inspired designs.</p>
      <p><strong>Duration:</strong> 2 to 2.5 hours, including the coiling demonstration, guided painting, a drying period and fitting the hanging cord.</p>
      <p><strong>Materials provided:</strong> natural cotton rope, a base board, strong adhesive, acrylic paints in an earthy palette, fine and flat brushes and a jute hanging cord.</p>
      <p><strong>You take home:</strong> a circular rope wall hanging painted with your own design, ready to hang on a nail or hook.</p>
      <p><strong>Group size:</strong> 20 to 200+ participants.</p>
      <p>For eight design ideas with step-by-step videos, see our <a href="/blog/rope-art-ideas-boho-wall-hangings">rope art ideas guide</a>.</p>
      <h2>Canvas Pearl Art: Pearls on Black Canvas</h2>
      <p><a href="/workshops/canvas-pearl-art">Canvas Pearl Art</a> adapts the traditional string-and-nail technique. Instead of thread wound around pins, participants glue pearls directly onto a black canvas, building radiating, spiral or symmetrical patterns one pearl at a time from a central point.</p>
      <p><strong>Duration:</strong> 2 to 2.5 hours, because a full pearl pattern takes more time than a painted piece.</p>
      <p><strong>Materials provided:</strong> a black canvas, decorative pearls in varying sizes, adhesive and a marked guide for the radiating pattern.</p>
      <p><strong>You take home:</strong> a pearl pattern on black canvas, a display-ready wall piece with a more elegant, premium look than the other two.</p>
      <p><strong>Group size:</strong> 15 to 100+ participants.</p>
      <h2>Boho Canvas Art: Earthy, Abstract Painting</h2>
      <p><a href="/workshops/boho-canvas">Boho Canvas Art</a> is an abstract painting style in warm earthy tones such as terracotta, ochre, cream and sage, layered with loose shapes and simple texture techniques. It looks sophisticated but needs no drawing skills.</p>
      <p><strong>Duration:</strong> 1.5 to 2 hours, the shortest of the three.</p>
      <p><strong>Materials provided:</strong> a stretched canvas, acrylic paints in an earthy palette, brushes of various sizes, palette knives and optional texture elements such as dried flowers or twine.</p>
      <p><strong>You take home:</strong> a finished boho-style canvas painting, unique to each participant and ready to hang or gift.</p>
      <p><strong>Group size:</strong> 20 to 200+ participants.</p>
      <h2>Side-by-Side Comparison</h2>
      <p>Here is how the three workshops compare on the points that usually decide a booking:</p>
      <ul><li><strong>Shortest session:</strong> Boho Canvas Art (1.5 to 2 hours). Wall Rope Art and Canvas Pearl Art both run 2 to 2.5 hours.</li><li><strong>Most hands-on building:</strong> Wall Rope Art, where you coil the rope yourself before painting it.</li><li><strong>Most elegant, premium look:</strong> Canvas Pearl Art, with pearls on a black background.</li><li><strong>Most free-form and forgiving:</strong> Boho Canvas Art, because the style has no strict rules about placement or precision.</li><li><strong>Largest groups:</strong> Wall Rope Art and Boho Canvas Art run for 20 to 200+ participants. Canvas Pearl Art runs for 15 to 100+.</li></ul>
      <h2>Which Boho Wall Art Workshop Should You Choose?</h2>
      <p>Choose <strong>Boho Canvas Art</strong> if you have the shortest time slot or a mixed group of complete beginners. Choose <strong>Wall Rope Art</strong> if you want a more tactile, craft-led session with a hanging piece at the end. Choose <strong>Canvas Pearl Art</strong> if you want a refined keepsake and your group is 15 to 100+, and you have 2 to 2.5 hours for patient, detailed work.</p>
      <p>All three need no prior art experience.</p>
      <h2>Booking for Teams, Schools and Private Groups</h2>
      <p>Corporate and school groups can see the wider activity list on our <a href="/corporate-art-workshops">corporate art workshops</a> page. For birthdays, kitty parties and other private events, see our <a href="/private-art-workshops">private art workshops</a> page, which covers groups of 10 to 80+ at ₹600–₹800 per person with all materials included.</p>
      <p>Kraftykinni brings the materials and runs the session at your venue across Delhi, Gurgaon and Noida. To check availability, WhatsApp <strong>+91 9599622210</strong> with your group size, location, preferred date and the workshop you would like.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What is the difference between Wall Rope Art and Boho Canvas Art?</h3>
      <p>Wall Rope Art is a coiled cotton rope wall hanging that you build and then paint, and it runs 2 to 2.5 hours. Boho Canvas Art is an abstract painting on a stretched canvas in earthy tones, and it runs 1.5 to 2 hours.</p>
      <h3>How long does each boho wall art workshop take?</h3>
      <p>Boho Canvas Art runs 1.5 to 2 hours. Wall Rope Art and Canvas Pearl Art each run 2 to 2.5 hours.</p>
      <h3>Do I need art experience for these workshops?</h3>
      <p>No. Shramita Govil guides every session step by step, and none of the three requires prior art experience.</p>
      <h3>What is the group size for each workshop?</h3>
      <p>Wall Rope Art and Boho Canvas Art accommodate 20 to 200+ participants. Canvas Pearl Art accommodates 15 to 100+.</p>
      <h3>How much does a boho wall art workshop cost in Delhi NCR?</h3>
      <p>Pricing is ₹600–₹800 per person with all materials included.</p>
      <h3>Can I book one of these workshops for a private party?</h3>
      <p>Yes. Private groups of 10 to 80+ can book at ₹600–₹800 per person, with all materials included. See the private art workshops page for details.</p>
    `,
  },
  {
    path: '/blog/rope-art-ideas-boho-wall-hangings',
    title: "Rope Art Ideas: 8 Boho Wall Hanging Designs | Kraftykinni",
    description: "Eight rope art ideas for boho wall hangings, from sun faces to rainbow arches, with step-by-step videos. Try it in a Delhi NCR workshop from ₹600/person.",
    h1: "Rope Art Ideas: 8 Boho Wall Hanging Designs and How They Are Made",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Rope Art Ideas: 8 Boho Wall Hanging Designs and How They Are Made",
        'description': "Eight rope art ideas for boho wall hangings, from sun faces to rainbow arches, with step-by-step videos. Try it in a Delhi NCR workshop from ₹600/person.",
        'url': 'https://kraftykinni.in/blog/rope-art-ideas-boho-wall-hangings',
        'datePublished': '2026-12-10',
        'dateModified': '2026-12-11',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/rope-art-ideas-boho-wall-hangings' },
      },
      ...['rope-art-sun-face-wall-hanging', 'rope-art-leaf-and-sunrise-wall-hangings', 'rope-art-rainbow-arch-panels', 'rope-art-toucan-and-leaf-wall-hangings'].map((id) => videoSchemaFor(id, 'https://kraftykinni.in/blog/rope-art-ideas-boho-wall-hangings')),
    ],
    bodyContent: `<h1>Rope Art Ideas: 8 Boho Wall Hanging Designs and How They Are Made</h1>
      <p>A round board, a roll of cotton rope and some glue are where every piece in this guide starts. The rope is coiled outwards from the centre until the board is covered, and then the painting begins.</p>
      <p>That is rope art: a wall hanging built from coiled cotton rope and painted by hand. Below are eight designs from Kraftykinni's rope art videos, grouped by style, along with the steps that turn a bare board into a finished piece. If you would rather make one with guidance, the <a href="/workshops/wall-rope-art">Wall Rope Art workshop</a> in Delhi NCR teaches the same method.</p>
      <h2>What Is Rope Art?</h2>
      <p>Rope art is a craft where natural cotton rope is coiled and glued onto a flat board, then painted with colour blocks, motifs and fine outlines. The coils give the surface a ridged texture, and the rope takes paint well, which gives a layered, handmade finish. The finished piece hangs on a nail or hook like a framed artwork.</p>
      <p>Macramé, the knotting craft often used for wall hangings, is the better-known relative. Rope art uses no knots: the rope lies flat in a spiral, or in shapes such as arches, and the design is added with paint.</p>
      <p>Boho designs lean on suns, leaves, arches and earthy colours, and rope suits all of them. These are the eight designs covered below.</p>
      <ol><li>Sun-and-moon face</li><li>Sunrise over hills with a leaf</li><li>Multicolour waves</li><li>Green circle with a leafy sprig</li><li>Rainbow arches in blue, teal and brown</li><li>Blue eye-style circle</li><li>Toucan on a branch</li><li>Black leaf on a solid orange circle</li></ol>
      <h2>How a Rope Art Wall Hanging Is Made</h2>
      <p>Every video in this guide follows the same sequence, whether the board is round or rectangular.</p>
      <ol><li><strong>Start with a base board.</strong> The videos use round boards, and one set of pieces is made on rectangular boards.</li><li><strong>Glue and coil the rope.</strong> Cotton rope is glued onto the board in a tight spiral from the centre, or laid down in arch shapes on a rectangular board. In the workshop this step takes about 20 to 25 minutes.</li><li><strong>Let the base set.</strong> The glued rope needs a short time to dry and bond to the board before it is painted.</li><li><strong>Paint colour blocks, then details.</strong> Broad colour goes on first. Fine brushes or a marker then add outlines and small details.</li><li><strong>Add a hanging cord.</strong> In the workshop a jute hanging cord is fitted, so the piece can go straight onto a nail or hook.</li></ol>
      <h2>Sun-and-Moon Faces</h2>
      <p>A face split into a sun half and a moon half is one of the most recognisable rope art designs, and the video below shows how it is built. The face is outlined in black on the plain cream rope first, then filled in with orange, red, yellow and blue, with a sunburst of colour around one side.</p>
      ${videoHtml('rope-art-sun-face-wall-hanging')}
      <h2>Leaves, Sunrises and Colour Waves</h2>
      <p>Round pieces suit simple landscape scenes. The leaf-and-sunrise video below shows several: a sun rising over layered hills with a black leaf sprig, a pattern of flowing multicolour waves, and a green circle with a leafy sprig at the centre.</p>
      <p>These match the motifs the Wall Rope Art workshop introduces: sunrise arcs, leaf sprays and circular colour blocks. In a session, Shramita Govil introduces the painting motifs and helps each participant choose a design.</p>
      ${videoHtml('rope-art-leaf-and-sunrise-wall-hangings')}
      ${photoHtml('rope-art-blue-and-red-botanical-wall-hangings')}
      <h2>Rainbow Arches and Eye-Style Circles</h2>
      <p>Arches are the most direct boho shape. On rectangular boards the rope is glued down in nested arch outlines, and each band is then painted in its own shade: navy, turquoise, white and a tan brown in the video below. The same video shows a blue circle with a pale centre, painted on a panel of flowing rope lines. The photo below shows a smaller round piece with a teal arch, a sun and a black leaf sprig.</p>
      ${videoHtml('rope-art-rainbow-arch-panels')}
      ${photoHtml('rope-art-teal-arch-piece')}
      <h2>Birds and Bold Single Motifs</h2>
      <p>Rope can carry more than patterns. The last video shows a toucan perched on a branch, surrounded by leaves and red dots, and a black leaf sprig on a bright orange circle with a yellow centre. The leaf piece shows how little a design needs: one background colour and one motif. A teal monstera leaf on white rope, shown in the photo below, is another single-motif design.</p>
      ${videoHtml('rope-art-toucan-and-leaf-wall-hangings')}
      ${photoHtml('rope-art-monstera-leaf-piece')}
      <h2>Choosing Colours for a Boho Look</h2>
      <p>The Wall Rope Art workshop uses a curated earthy palette of cream, terracotta, teal, ochre and deep green. The videos show that the same rope also takes bright orange, red and green, so a piece can be as muted or as bold as you like.</p>
      ${photoHtml('rope-art-finished-pieces-on-table')}
      <h2>Try Rope Art in a Group Workshop</h2>
      <p>Kraftykinni's <a href="/workshops/wall-rope-art">Wall Rope Art workshop</a> runs for 2 to 2.5 hours and covers the coiling demonstration, guided painting, drying time and fitting the hanging cord. It is led by <a href="/about">Shramita Govil</a>, a Fevicryl Certified Artist, and no art experience is needed. Groups of 20 to 200+ are accommodated across Delhi, Gurgaon and Noida at ₹600–₹800 per person, with all materials included.</p>
      <p>Teams can see the wider list of formats on the <a href="/corporate-art-workshops">corporate art workshops</a> page, read how a <a href="/blog/rope-art-corporate-workshop-noida">20-person Noida team's rope art session</a> went, and use the <a href="/blog/boho-wall-art-workshop-delhi-ncr">boho wall art comparison</a> to see how rope art differs from Canvas Pearl Art and Boho Canvas. To check availability, WhatsApp <strong>+91 9599622210</strong> with your group size, location and preferred date.</p>
      ${photoHtml('rope-art-group-holding-finished-pieces')}
      <h2>Frequently Asked Questions</h2>
      <h3>What is rope art?</h3>
      <p>Rope art is a wall hanging made by gluing natural cotton rope onto a board in coils and painting it with colour blocks, motifs and fine outlines.</p>
      <h3>Is rope art the same as macramé?</h3>
      <p>No. Macramé is a knotting craft. Rope art uses no knots: the rope is coiled flat and glued onto a board, and the design is painted on top.</p>
      <h3>What materials are used for rope art?</h3>
      <p>Natural cotton rope, a base board, strong adhesive, acrylic paints, brushes and a jute hanging cord. In Kraftykinni workshops all of these are supplied.</p>
      <h3>How long does a rope art workshop take?</h3>
      <p>The Wall Rope Art workshop runs for 2 to 2.5 hours, including a coiling demonstration, guided painting, drying time and fitting the hanging cord.</p>
      <h3>Do I need art experience to make rope art?</h3>
      <p>No. In the Kraftykinni workshop, Shramita Govil guides the coiling and painting step by step, and the rope gives a forgiving surface to paint on.</p>
      <h3>Where can I do a rope art workshop in Delhi NCR?</h3>
      <p>Kraftykinni runs Wall Rope Art workshops across Delhi, Gurgaon and Noida, at ₹600–₹800 per person with all materials included.</p>
    `,
  },
  {
    path: '/blog/live-block-printing-jaquar-event-gurgaon',
    title: "Live Block Printing at Jaquar's Event, Gurgaon | Kraftykinni",
    description: "How Kraftykinni ran a live block printing station at Jaquar Group's Canvas: India Reimagined event in Manesar, Gurgaon. About 100 guests printed.",
    h1: "Live Block Printing at Jaquar Group's Canvas: India Reimagined Event",
    ogImage: 'https://cdn.kraftykinni.in/jaquar-live-block-printing-kraftykinni-share.webp',
    schemas: [
      { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: "Live Block Printing at Jaquar Group's Canvas: India Reimagined Event", description: "How Kraftykinni ran a live block printing station at Jaquar Group's Canvas: India Reimagined event in Manesar, Gurgaon. About 100 guests printed.", image: 'https://cdn.kraftykinni.in/jaquar-live-block-printing-kraftykinni-share.webp', url: 'https://kraftykinni.in/blog/live-block-printing-jaquar-event-gurgaon', datePublished: '2026-12-13', dateModified: '2026-12-13',
        author: { '@type': 'Person', name: 'Shramita Govil', url: 'https://kraftykinni.in/about' },
        publisher: { '@type': 'Organization', name: 'Kraftykinni', url: 'https://kraftykinni.in', logo: { '@type': 'ImageObject', url: 'https://cdn.kraftykinni.in/logo.jpeg' } },
        mainEntityOfPage: { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/live-block-printing-jaquar-event-gurgaon' } },
      { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: [{"@type": "Question", "name": "Can block printing run as a live station at a corporate event?", "acceptedAnswer": {"@type": "Answer", "text": "Yes. Kraftykinni ran one at Jaquar Group's event in Manesar, Gurgaon, where close to 100 guests printed."}}, {"@type": "Question", "name": "What do guests take home from the station?", "acceptedAnswer": {"@type": "Answer", "text": "Guests printed on handkerchiefs or canvas pouches, whichever they chose, and took their piece home as a keepsake. If someone was not comfortable printing, we made one for them the way they wanted it."}}, {"@type": "Question", "name": "What does a live block printing station cost?", "acceptedAnswer": {"@type": "Answer", "text": "Pricing is ₹600–₹800 per person. For larger groups it can be discussed over a call and agreed with you."}}, {"@type": "Question", "name": "How early should we book?", "acceptedAnswer": {"@type": "Answer", "text": "Corporate bookings need at least 7 days' notice and a 50% deposit. For a large or premium event, contact us earlier: preparation for this one started almost a month ahead."}}] },
      videoSchemaFor('jaquar-live-station', 'https://kraftykinni.in/blog/live-block-printing-jaquar-event-gurgaon'),
    ],
    bodyContent: `<h1>Live Block Printing at Jaquar Group's Canvas: India Reimagined Event</h1>
      <p>On 27 and 28 November 2026, Kraftykinni ran a live block printing station at Jaquar Group's <strong>Canvas: India Reimagined</strong> event at its headquarters in Manesar, Gurgaon. Around 600 people were at the event, and close to 100 of them printed at our station.</p>
      <img src="https://cdn.kraftykinni.in/jaquar-block-printing-guests-printing-kraftykinni.webp" alt="Guests block printing at the Kraftykinni live station" loading="lazy">
      <h2>Quick Facts</h2>
      <p><strong>Client:</strong> Jaquar Group</p>
      <p><strong>Venue:</strong> Jaquar Group headquarters, Manesar, Gurgaon</p>
      <p><strong>Event dates:</strong> 27 and 28 November 2026</p>
      <p><strong>Activity:</strong> Live <a href="/workshops/block-printing">block printing</a> station</p>
      <p><strong>Guests who printed:</strong> close to 100</p>
      <p><strong>Station time:</strong> about 3 to 4 hours per day</p>
      <p><strong>Printed on:</strong> handkerchiefs and canvas pouches</p>
      <p><strong>Our team:</strong> 4 people</p>
      <h2>The Brief: Premium and Perfect</h2>
      <p>The client wanted everything premium and perfect. The booking was confirmed just 10 to 15 days before the event, although our preparation had started almost a month before it.</p>
      <img src="https://cdn.kraftykinni.in/jaquar-block-printing-canvas-2026-venue-kraftykinni.webp" alt="Canvas 2026 installation lit up at the Jaquar Group venue" loading="lazy">
      <h2>Preparation Behind the Counter</h2>
      <p>We booked the raw material through one of our vendors. The first delivery was not the way we wanted it, so we sent it back to the vendor to be made right. It was a challenging few weeks, and that check mattered.</p>
      <img src="https://cdn.kraftykinni.in/jaquar-block-printing-station-setup-kraftykinni.webp" alt="Carved wooden blocks, paint bottles and the Kraftykinni Block Printing Live Station sign" loading="lazy">
      <h2>At the Live Station</h2>
      <p>A live station works differently from a seated workshop: guests walk up during the event, pick up a carved wooden block and print. Our team of four looked after the counter.</p>
      <p>Guests printed on handkerchiefs or canvas pouches, whichever they chose, and took their piece home as a keepsake. If someone was not comfortable printing, we made one for them the way they wanted it.</p>
      <p>We reached at around 3 PM. From setup to the end of the activity took about 5 to 6 hours, with the station running for 3 to 4 hours each day.</p>
      <img src="https://cdn.kraftykinni.in/jaquar-block-printing-guest-stamping-kraftykinni.webp" alt="A guest pressing a wooden block to print" loading="lazy">
      <img src="https://cdn.kraftykinni.in/jaquar-block-printing-counter-fabrics-kraftykinni.webp" alt="A guest at the block printing counter with printed fabrics hanging behind" loading="lazy">
      <img src="https://cdn.kraftykinni.in/jaquar-block-printing-finished-print-kraftykinni.webp" alt="A printed fabric square with blue, red and black block patterns held up at the event" loading="lazy">
      ${videoHtml('jaquar-live-station')}
      <p><a href="https://www.instagram.com/reel/DgzkahVTKao/" target="_blank" rel="noopener noreferrer">Watch the video with audio on Instagram</a></p>
      <h2>What We Heard Afterwards</h2>
      <p>The event was booked through an event planner, who shared this feedback with us:</p>
      <p><strong>"The block printing activity was an absolute hit at the event, and everyone loved it, including the clients."</strong></p>
      <img src="https://cdn.kraftykinni.in/jaquar-block-printing-team-at-counter-kraftykinni.webp" alt="The Kraftykinni team at the block printing counter" loading="lazy">
      <h2>Plan a Live Station for Your Event</h2>
      <p>Send us your event date, venue, expected number of guests and theme. See <a href="/corporate-art-workshops">corporate art workshops</a> for other formats, or <a href="/workshops-in-gurgaon">workshops in Gurgaon</a> for local bookings.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>Can block printing run as a live station at a corporate event?</h3>
      <p>Yes. Kraftykinni ran one at Jaquar Group's event in Manesar, Gurgaon, where close to 100 guests printed.</p>
      <h3>What do guests take home from the station?</h3>
      <p>Guests printed on handkerchiefs or canvas pouches, whichever they chose, and took their piece home as a keepsake. If someone was not comfortable printing, we made one for them the way they wanted it.</p>
      <h3>What does a live block printing station cost?</h3>
      <p>Pricing is ₹600–₹800 per person. For larger groups it can be discussed over a call and agreed with you.</p>
      <h3>How early should we book?</h3>
      <p>Corporate bookings need at least 7 days' notice and a 50% deposit. For a large or premium event, contact us earlier: preparation for this one started almost a month ahead.</p>
    `,
  },
  {
    path: '/blog/rope-art-corporate-workshop-noida',
    title: "Rope Art Corporate Workshop in Noida | Kraftykinni",
    description: "A 20-person team at a Noida office painted rope art wall hangings in a 2-hour Kraftykinni workshop. See the pieces they made and how to plan one.",
    h1: "Rope Art at a Noida Corporate Office: 20 People, 2 Hours",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Rope Art at a Noida Corporate Office: 20 People, 2 Hours",
        'description': "A 20-person team at a Noida office painted rope art wall hangings in a 2-hour Kraftykinni workshop. See the pieces they made and how to plan one.",
        'url': 'https://kraftykinni.in/blog/rope-art-corporate-workshop-noida',
        'datePublished': '2026-12-11',
        'dateModified': '2026-12-11',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/rope-art-corporate-workshop-noida' },
      },
    ],
    bodyContent: `<h1>Rope Art at a Noida Corporate Office: 20 People, 2 Hours</h1>
      <p>A team of 20 at a corporate office in Noida spent two hours painting rope art wall hangings with Kraftykinni. By the end, everyone was holding up a finished piece, and the pieces on the table and in the group photo are all different.</p>
      <p>This is a look at what that session produced and how a <a href="/workshops/wall-rope-art">Wall Rope Art workshop</a> works for a team at its own office.</p>
      ${photoHtml('rope-art-group-holding-finished-pieces')}
      <h2>The Session at a Glance</h2>
      <p>The details of the session:</p>
      <ul><li><strong>Group:</strong> 20 people from a corporate team</li><li><strong>Location:</strong> an office in Noida (client name withheld)</li><li><strong>Duration:</strong> 2 hours</li><li><strong>Workshop:</strong> Wall Rope Art, painted round rope wall hangings</li><li><strong>Setup:</strong> paints, brushes and materials laid out on shared tables by the office windows</li></ul>
      <h2>What the Team Made</h2>
      <p>Each person painted a round piece of coiled cotton rope, and the table shows how differently the same base can turn out. There is a blue eye design, a pink sky over dark trees, an orange flower on a teal border, a pink piece with a black leaf sprig and a small house with a ladder, a black piece with a lilac plant, and an orange piece with a blue star-shaped pattern.</p>
      <p>Some pieces are botanical and others are graphic or abstract. No two pieces on the table match.</p>
      ${photoHtml('rope-art-finished-pieces-on-table')}
      <h2>How a Rope Art Session Runs</h2>
      <p>In a standard Wall Rope Art session, participants work through a coiling demonstration, guided painting, drying time and fitting a jute hanging cord. Shramita Govil introduces the painting motifs and guides participants through each stage, and all materials are provided.</p>
      <p>For a corporate group, the activity runs at the team's own office, so there is no travel and no offsite booking to arrange. In this session the paints and materials were set out on tables, and participants painted side by side while their pieces took shape.</p>
      ${photoHtml('rope-art-pink-sky-piece')}
      <h2>Why Rope Art Suits Team Events</h2>
      <p>Rope art ends with an object each person can hang on a wall: a handmade circular piece they take home. The coiled rope takes paint well, which gives first-time painters a textured, layered result, and no art experience is needed. The same format runs for groups from 20 to 200+ participants.</p>
      <h2>Planning a Rope Art Session for Your Team</h2>
      <p>Kraftykinni runs Wall Rope Art for corporate teams across Delhi, Gurgaon and Noida at ₹600–₹800 per person, with all materials included. Sessions run for 2 to 2.5 hours.</p>
      <p>The <a href="/corporate-art-workshops">corporate art workshops</a> page lists the other formats, and the <a href="/blog/rope-art-ideas-boho-wall-hangings">rope art design ideas guide</a> previews what your team could paint. To check availability, WhatsApp <strong>+91 9599622210</strong> with your group size, location and preferred date.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>How long does a corporate rope art workshop take?</h3>
      <p>The Wall Rope Art workshop runs for 2 to 2.5 hours. The Noida session described here ran for 2 hours.</p>
      <h3>How many people can join a rope art workshop?</h3>
      <p>Groups of 20 to 200+ participants. This Noida session had 20 people.</p>
      <h3>Do employees need art experience for rope art?</h3>
      <p>No. Shramita Govil guides participants through the coiling and painting step by step, and the rope gives a forgiving surface to paint on.</p>
      <h3>Does Kraftykinni run rope art workshops at our office?</h3>
      <p>Yes. Kraftykinni runs corporate workshops at client offices across Delhi, Gurgaon and Noida, as it did for this Noida team.</p>
    `,
  },
  {
    path: '/blog/team-building-activities-noida-2026',
    title: "Team Building Activities in Noida 2026 | Kraftykinni",
    description: "Planning team building in Noida? See 5 occasions that suit art workshops, which format fits your team, group sizes of 20–150+ and costs from ₹600/person.",
    h1: "Team Building Activities in Noida 2026: Occasions, Formats and Costs for Corporate Teams",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Team Building Activities in Noida 2026: Occasions, Formats and Costs for Corporate Teams",
        'description': "Planning team building in Noida? See 5 occasions that suit art workshops, which format fits your team, group sizes of 20–150+ and costs from ₹600/person.",
        'url': 'https://kraftykinni.in/blog/team-building-activities-noida-2026',
        'datePublished': '2026-10-11',
        'dateModified': '2026-10-11',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/team-building-activities-noida-2026' },
      },
    ],
    bodyContent: `<h1>Team Building Activities in Noida 2026: Occasions, Formats and Costs for Corporate Teams</h1>
      <p>Team building in Noida usually has to fit a tight brief: a fixed slot in the calendar, a mixed group of colleagues and little appetite for logistics. A guided art workshop is one option that meets that brief, because the facilitator brings every supply and the session runs at your own office or venue.</p>
      <p>This guide covers the occasions when teams in Noida book art workshops, which format suits which group, and what it costs. It draws on Kraftykinni's work with Noida offices and colleges. For the full service page, see our <a href="/employee-engagement-activities-noida">employee engagement activities in Noida</a>.</p>
      <h2>1. Quarterly Team-Building Events</h2>
      <p>This is the most common booking format. HR teams across Sector 62 and Film City Road run these quarterly to keep teams connected between performance cycles. A 90-minute guided art session fills an afternoon slot without requiring an external venue.</p>
      <h2>2. Desk-Side Resets During the Workday</h2>
      <p>Not every session needs a conference room. Kraftykinni has run guided sessions directly at participants' desks during a work shift, which gives a team a mental break without taking them off-site.</p>
      <p>A 20-person team at an office in Noida Sector 90 did exactly this with Dot Mandala Art, at their own workstations with no venue change. Read the full account in our <a href="/blog/dot-mandala-art-corporate-workshop-noida">Noida dot mandala case study</a>.</p>
      <h2>3. Employee Appreciation Days</h2>
      <p>When you want to signal investment in your people rather than just entertainment, a creative session can work well. Every participant takes home the artwork they made, which stays with them after the event.</p>
      <h2>4. Annual Days and Fests</h2>
      <p>For large annual days and college fests in Noida, an art workshop is a structured activity to run before or after the formal programme. Groups of 100 to 150+ are accommodated, with additional facilitators brought in at no extra logistics cost.</p>
      <h2>5. Onboarding and New-Hire Orientation</h2>
      <p>A creative session on day one gives a new cohort something to do together instead of a quiz or a slide deck. Because there is no scoring or competition, newer joiners can take part on equal footing with the rest of the team.</p>
      <h2>Which Format Fits Your Noida Team?</h2>
      <p>All sessions are guided step by step by Shramita Govil, a Fevicryl Certified Artist, and no art experience is needed. As a starting point:</p>
      <ul><li><strong>Most requested for corporate groups:</strong> <a href="/workshops/lippan-art">Lippan Art</a></li><li><strong>Mindfulness and wellness days:</strong> <a href="/workshops/mandala-art">Mandala Art</a></li><li><strong>High energy and large groups:</strong> <a href="/workshops/tie-and-dye">Tie &amp; Dye</a></li><li><strong>Off-site retreats:</strong> <a href="/workshops/boho-canvas">Boho Canvas Art</a></li><li><strong>A branded takeaway:</strong> <a href="/workshops/tote-bag-painting">Tote Bag Painting</a></li><li><strong>Decompression and wellness days:</strong> <a href="/workshops/clay-art">Clay Art</a></li></ul>
      <h2>Teams of 20 to 50</h2>
      <p>For smaller teams working in a fixed time slot or a smaller conference room, Mandala Art and Lippan Art are the top picks, because they do not need a large open floor. Boho Canvas and Tie &amp; Dye suit larger, higher-energy groups better. Kraftykinni will recommend a format based on your group's profile and the tone of the event.</p>
      <h2>Group Size, Cost and Notice</h2>
      <p>For Noida offices, colleges and universities, Kraftykinni runs sessions for 20 to 150+ participants. Above 60 participants, additional facilitators are brought in. All art supplies are included, and you provide tables and chairs.</p>
      <p>Pricing is per person: <strong>₹800</strong> for groups of 20–50, <strong>₹700</strong> for 50–100 and <strong>₹600</strong> for 100+. A 50% deposit confirms the date, and the minimum notice is 7 days.</p>
      <h2>Where in Noida</h2>
      <p>Kraftykinni travels to your office or event venue across Noida, including Sector 62, Sector 16, Sector 90, Film City Road, Sector 18, Knowledge Park, Sector 125 and Greater Noida. You do not need to book an external venue.</p>
      <h2>Colleges and Universities in Noida</h2>
      <p>Amity University in Noida is one of Kraftykinni's most frequently repeated bookings, with sessions for orientation programmes, fests, annual days and student wellness days for groups of 40 to 150+. The activities run there include Lippan Art, Mandala Art and Tote Bag Painting.</p>
      <h2>Book a Team Building Workshop in Noida</h2>
      <p>Browse <a href="/workshops-in-noida">art workshops in Noida</a> or see our wider <a href="/corporate-art-workshops">corporate art workshops</a> page. Teams in Gurgaon can read our guide to <a href="/blog/best-corporate-team-building-activities-gurgaon-2026">team building activities in Gurgaon</a>. To check availability, WhatsApp <strong>+91 9599622210</strong> with your group size, Noida location, preferred date and the activity you have in mind.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What is a good team building activity for a Noida office?</h3>
      <p>A guided art workshop that runs at your own office is a good fit when you want a structured, non-competitive activity with a physical takeaway. Kraftykinni brings every supply and cleans up afterwards.</p>
      <h3>How many people can join a team building workshop in Noida?</h3>
      <p>Kraftykinni runs sessions for 20 to 150+ participants at Noida offices, colleges and universities. Additional facilitators are brought in for larger groups.</p>
      <h3>How much does a team building art workshop cost in Noida?</h3>
      <p>Pricing is ₹800 per person for groups of 20–50, ₹700 for 50–100 and ₹600 for 100+, with all art materials included.</p>
      <h3>Can the workshop run at our desks or office in Noida?</h3>
      <p>Yes. Kraftykinni has run sessions directly at participants' desks during a work shift, as well as at offices and venues across Noida, including Sector 62 and Sector 90.</p>
      <h3>How far in advance should we book a Noida team building session?</h3>
      <p>A minimum of 7 days' notice is required, with a 50% deposit to confirm the date.</p>
    `,
  },
  {
    path: '/blog/painting-workshop-for-adults-delhi-ncr-groups',
    title: "Painting Workshop for Adults in Delhi NCR | Kraftykinni",
    description: "Painting workshop for adults in Delhi NCR: canvas, glass, mirror and tote options for groups of 10+. No experience needed. ₹600–₹800/person, all inclusive.",
    h1: "Painting Workshop for Adults in Delhi NCR: Ideas for Groups of 10 or More",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Painting Workshop for Adults in Delhi NCR: Ideas for Groups of 10 or More",
        'description': "Painting workshop for adults in Delhi NCR: canvas, glass, mirror and tote options for groups of 10+. No experience needed. ₹600–₹800/person, all inclusive.",
        'url': 'https://kraftykinni.in/blog/painting-workshop-for-adults-delhi-ncr-groups',
        'datePublished': '2026-10-07',
        'dateModified': '2026-10-07',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/painting-workshop-for-adults-delhi-ncr-groups' },
      },
    ],
    bodyContent: `<h1>Painting Workshop for Adults in Delhi NCR: Ideas for Groups of 10 or More</h1>
      <p>A painting workshop for adults works best when it asks for no skill and still ends with something worth keeping. Kraftykinni runs guided painting sessions for groups of 10 or more across Delhi, Gurgaon and Noida, led step by step by Shramita Govil, a Fevicryl Certified Artist, with every material supplied.</p>
      <p>This guide compares the painting formats on offer, explains which suits which occasion and covers the practical details of booking. Pricing is ₹600–₹800 per person, all inclusive.</p>
      <h2>Who Books Painting Workshops for Adults</h2>
      <p>Private groups book these sessions for birthday parties, kitty parties, bachelorettes and baby showers, and for friend or family get-togethers. Kraftykinni comes to your home, a banquet hall, a café or any space you have booked, so nobody has to travel. For a wider look at party formats, see our guide to <a href="/blog/art-workshop-ideas-birthday-party-delhi-ncr">art workshop ideas for a birthday party in Delhi NCR</a>.</p>
      <h2>Painting Formats to Choose From</h2>
      <p>All of these are painting-led and need no prior experience. Durations are the ones listed on each workshop page:</p>
      <ul><li><strong><a href="/workshops/boho-canvas">Boho Canvas Art</a></strong> (1.5–2 hours): an abstract painting in warm earthy tones such as terracotta, ochre, cream and sage. It needs no drawing skills.</li><li><strong><a href="/workshops/glass-painting">Glass Painting</a></strong> (1.5–2 hours): translucent paints applied to glass frames or panels with outliner pens, giving designs that glow when light passes through.</li><li><strong><a href="/workshops/mirror-painting">Mirror Painting</a></strong> (1.5–2 hours): an illustrated scene painted directly onto a mirror with glass-safe paints, so the piece is both functional and decorative.</li><li><strong><a href="/workshops/mandala-art">Mandala Art</a></strong> (1.5–2 hours): a symmetric mandala built from the centre outward with dotting tools and brushes.</li><li><strong><a href="/workshops/texture-art">Texture Art</a></strong> (1.5–2 hours): a layered, abstract mixed-media canvas using tissue paper, acrylic paste and paint.</li><li><strong><a href="/workshops/tote-bag-painting">Tote Bag Painting</a></strong> (1.5–2 hours): a cotton tote you paint with a personal or themed design and can use afterwards.</li><li><strong><a href="/workshops/canvas-pouch">Canvas Pouch Painting</a></strong> (1.5–2 hours): a compact fabric pouch painted with fabric paints, brushes and stencils.</li><li><strong><a href="/workshops/rock-painting">Rock Painting</a></strong> (1–1.5 hours): smooth stones painted with acrylics, the quickest option on this list.</li></ul>
      <h2>Which Painting Workshop Suits Which Occasion</h2>
      <p>Kraftykinni recommends a format based on your group size, age range and how hands-on you want the session to be. As a starting point:</p>
      <ul><li><strong>Birthday parties:</strong> Boho Canvas Art and Glass Painting are the most popular choices, because both produce display-ready artwork guests keep as a memory.</li><li><strong>Themed events such as bachelorettes and baby showers:</strong> Tote Bag Painting and Canvas Pouch Painting are particularly easy to theme, and colour palettes and personal touches can be worked in.</li><li><strong>A calmer, focused session:</strong> Mandala Art, where the structured pattern gives you a clear next step at every point.</li><li><strong>A short slot:</strong> Rock Painting, which runs 1 to 1.5 hours.</li></ul>
      <h2>Do Adults Need Painting Experience?</h2>
      <p>No. Every session is guided step by step, so someone who has never held a paintbrush can finish a piece they are happy with. Guests take their artwork home at the end.</p>
      <h2>Group Size, Cost and Booking</h2>
      <p>Private bookings are for groups of 10 to 80+ participants, at ₹600–₹800 per person with all art supplies included. Sessions run 1.5 to 2.5 hours depending on the activity. For groups under 10, get in touch to discuss options.</p>
      <p>Kraftykinni needs a minimum of 5 days' notice and a 50% deposit to confirm the date. For weekend dates, especially Saturdays, book about 2 weeks ahead because slots fill quickly. Your space only needs tables, chairs and adequate lighting. Online sessions with kits shipped pan-India are also available.</p>
      <h2>Booking for a Workplace Group Instead?</h2>
      <p>For office teams of 20 or more, see our <a href="/corporate-art-workshops">corporate art workshops</a> page, where pricing scales with group size. Private groups can read more on our <a href="/private-art-workshops">private art workshops</a> page.</p>
      <h2>Book a Painting Workshop for Your Group</h2>
      <p>To check availability, WhatsApp <strong>+91 9599622210</strong> with your group size, location (Delhi, Gurgaon or Noida), preferred date and the painting format you have in mind. You can also read more about <a href="/about">Shramita Govil and Kraftykinni</a>.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>Is there a painting workshop for adults in Delhi NCR?</h3>
      <p>Yes. Kraftykinni runs guided painting workshops for adult groups of 10 or more across Delhi, Gurgaon and Noida, including Boho Canvas Art, Glass Painting, Mirror Painting and Tote Bag Painting.</p>
      <h3>Do adults need any painting experience?</h3>
      <p>No. Every session is guided step by step by a Fevicryl Certified Artist, so complete beginners finish a piece they can take home.</p>
      <h3>What is the minimum group size for a private painting workshop?</h3>
      <p>Kraftykinni accepts private bookings from groups of 10 upward. For groups under 10, get in touch to discuss options.</p>
      <h3>How much does an adult painting workshop cost?</h3>
      <p>Pricing is ₹600–₹800 per person, all inclusive, regardless of group size.</p>
      <h3>Can the workshop be held at my home?</h3>
      <p>Yes. Kraftykinni comes to your home, a banquet hall, a café or any venue you have booked, and only needs tables, chairs and adequate lighting.</p>
    `,
  },
  {
    path: '/blog/kids-birthday-party-art-workshop-delhi-noida',
    title: "Kids Birthday Art Parties Delhi & Noida | Kraftykinni",
    description: "See how 3 kids' birthday parties in Delhi and Noida used clay mirror art, DIY spinner kits and fridge magnets. ₹600–₹800/person, all materials included.",
    h1: "Kids' Birthday Art Workshops in Delhi NCR: 3 Real Parties",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Kids' Birthday Art Workshops in Delhi NCR: 3 Real Parties",
        'description': "See how 3 kids' birthday parties in Delhi and Noida used clay mirror art, DIY spinner kits and fridge magnets. ₹600–₹800/person, all materials included.",
        'url': 'https://kraftykinni.in/blog/kids-birthday-party-art-workshop-delhi-noida',
        'datePublished': '2026-10-25',
        'dateModified': '2026-10-25',
        'image': ['https://cdn.kraftykinni.in/kids-birthday-clay-mirror-art-finished-mirror-delhi-kraftykinni.webp', 'https://cdn.kraftykinni.in/kids-birthday-clay-mirror-art-dreamcatcher-setup-delhi-kraftykinni.webp', 'https://cdn.kraftykinni.in/kids-birthday-diy-spinner-photo-frame-kits-delhi-kraftykinni.webp', 'https://cdn.kraftykinni.in/kids-birthday-diy-spinner-painting-delhi-home-kraftykinni.webp', 'https://cdn.kraftykinni.in/kids-birthday-clay-fridge-magnet-painting-noida-kraftykinni.webp', 'https://cdn.kraftykinni.in/kids-birthday-party-art-workshop-noida-home-kraftykinni.webp'],
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'jobTitle': 'Fevicryl Certified Artist', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/kids-birthday-party-art-workshop-delhi-noida' },
        'about': {
          '@type': 'Service',
          'name': "Kids' birthday art workshops",
          'provider': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in' },
          'areaServed': [{ '@type': 'City', 'name': 'Delhi' }, { '@type': 'City', 'name': 'Noida' }, { '@type': 'City', 'name': 'Gurgaon' }],
          'offers': { '@type': 'Offer', 'priceCurrency': 'INR', 'priceSpecification': { '@type': 'PriceSpecification', 'priceCurrency': 'INR', 'minPrice': 600, 'maxPrice': 800, 'unitText': 'per person, all materials included' } },
        },
      },
    ],
    bodyContent: `<h1>Kids' Birthday Art Workshops in Delhi NCR: 3 Real Parties</h1>
      <p>The best art activity for a kids' birthday party in Delhi NCR depends on age. Clay fridge magnets suit ages 4 to 7, while Clay Mirror Art and DIY spinner and photo frame kits suit ages 10 to 11. All run at ₹600–₹800 per person, materials included.</p>
      <p>Between 17 and 24 October 2026, Kraftykinni ran all three for 54 children: two parties in Delhi and one in Noida, each lasting 2 hours. This post records what we ran, what the children made and how the format changed with age, group size and venue. If you are planning a birthday for adults, see our guide to <a href="/blog/art-workshop-ideas-birthday-party-delhi-ncr">art workshop ideas for a birthday party in Delhi NCR</a>.</p>
      <h2>Which Art Activity Suits Which Age for a Kids' Birthday Party?</h2>
      <p>These are the age groups we worked with this month. For other ages, message us and we will suggest a format.</p>
      <ul><li><strong>Ages 4 to 7:</strong> Clay Fridge Magnet. A small piece, painted and decorated by each child on their own sheet.</li><li><strong>Ages 10 to 11, build and paint:</strong> DIY kits with a colour-mixing spinner and a photo frame. Structured, with a chart to follow.</li><li><strong>Ages 10 to 11, sculpt:</strong> Clay Mirror Art, where children shape clay letters and flowers around a mirror.</li></ul>
      <h2>The Three Parties at a Glance</h2>
      <p>Here are the three October 2026 parties side by side:</p>
      <ul><li><strong>17 October, Delhi (at home):</strong> DIY spinner and photo frame kits. A boy's birthday, 20 children aged 10 to 11, 2 hours.</li><li><strong>18 October, Delhi (Diggin café, Connaught Place):</strong> Clay Mirror Art. A girl's birthday, 10 children aged 10 to 11, 2 hours.</li><li><strong>24 October, Noida (at home):</strong> Clay Fridge Magnet. 24 children aged 4 to 7, 2 hours.</li></ul>
      <h2>Delhi, 17 October: DIY Spinner and Photo Frame Kits at a Football-Themed Home Party</h2>
      <p>The first party was a boy's birthday at home in Delhi, with 20 guests aged 10 to 11 and a blue-and-white football theme. Instead of one shared project, every child got a personal kit, packed and labelled with the birthday child's name before the guests sat down.</p>
      <figure><img src="https://cdn.kraftykinni.in/kids-birthday-diy-spinner-photo-frame-kits-delhi-kraftykinni.webp" alt="Personalised DIY kit bags with wooden pieces and tempera colours laid out for a kids' birthday workshop in Delhi — Kraftykinni" width="800" height="1311" loading="lazy" /><figcaption>Personalised kits, packed and labelled before the 17 October party in Delhi.</figcaption></figure>
      <h2>How the Kit Worked for 10 to 11 Year Olds</h2>
      <p>Each kit held wooden pieces to paint and assemble, tempera colours with a brush and a colour-mixing chart. Children painted a colour-wheel spinner and decorated a photo frame, using the chart to mix their own shades instead of only using colours straight from the pot. At this age, a small rule to follow gives children something to work out as well as something to paint.</p>
      <p>Floor seating on a mat worked well for 20 children. They sat in a loose circle and compared results as they went. Each child took home the finished spinner and frame, so the kit doubled as the return gift.</p>
      <figure><img src="https://cdn.kraftykinni.in/kids-birthday-diy-spinner-painting-delhi-home-kraftykinni.webp" alt="Children painting colour-wheel spinners on a mat at a football-themed birthday party in Delhi — Kraftykinni" width="800" height="1298" loading="lazy" /><figcaption>Painting colour-wheel spinners at the Delhi home party on 17 October: 20 children, 2 hours.</figcaption></figure>
      <h2>Delhi, 18 October: Clay Mirror Art at Diggin Café, Connaught Place</h2>
      <p>The second party was a girl's birthday at the Diggin café in Connaught Place, central Delhi, for 10 guests aged 10 to 11. The tables were set in the café's seating area before the guests arrived, with a mirror, packs of air-dry clay in assorted colours, glue and a dreamcatcher kit at each place. The dreamcatcher kit is part of Kraftykinni's standard setup for this workshop.</p>
      <figure><img src="https://cdn.kraftykinni.in/kids-birthday-clay-mirror-art-dreamcatcher-setup-delhi-kraftykinni.webp" alt="Café table laid with mirrors, coloured air-dry clay packs and dreamcatcher kits for a kids' birthday Clay Mirror Art workshop in Delhi — Kraftykinni" width="800" height="1149" loading="lazy" /><figcaption>The table at Diggin, Connaught Place, laid with mirrors, clay and dreamcatcher kits before the 18 October party.</figcaption></figure>
      <h2>What the Children Made: Clay Mirror Art</h2>
      <p><a href="/workshops/clay-mirror-art">Clay Mirror Art</a> is a sculpting workshop. Children shape air-dry clay into letters, flowers and small motifs, then press them around the edge of a mirror. At this party the pieces included clay lettering, sunflowers and other flowers, and small fruit and animal shapes.</p>
      <p>The finished mirror is usable, not only decorative, so it works as the return gift. The party ran for 2 hours, and the workshop page lists 2 to 2.5 hours.</p>
      <p>If you are planning a party at a café, check with the venue in advance that an outside activity is allowed, and ask for a long table or a clear block of seating. Kraftykinni handles setup, facilitation and cleanup.</p>
      <figure><img src="https://cdn.kraftykinni.in/kids-birthday-clay-mirror-art-finished-mirror-delhi-kraftykinni.webp" alt="Finished mirror with clay lettering, a sunflower and fruit motifs made by a child at a birthday workshop in Delhi — Kraftykinni" width="800" height="1423" loading="lazy" /><figcaption>A finished clay-lettered mirror from the 18 October party: 10 children, 2 hours.</figcaption></figure>
      <h2>Noida, 24 October: Clay Fridge Magnets at a Home Party for 24 Children Aged 4 to 7</h2>
      <p>The third party was at a home in Noida, for 24 guests aged 4 to 7, with a pink-and-gold balloon backdrop. Each child worked on their own coloured sheet laid on the floor, which marks out a personal space and protects the surface underneath.</p>
      <p>Children painted and decorated round fridge magnets with brushes and clay details. A magnet is small, so younger children can finish it in one sitting, and it ends up somewhere they see every day. Related workshop pages: <a href="/workshops/mdf-fridge-magnet">MDF Fridge Magnet</a> and <a href="/workshops/clay-art">Clay Art</a>.</p>
      <figure><img src="https://cdn.kraftykinni.in/kids-birthday-clay-fridge-magnet-painting-noida-kraftykinni.webp" alt="Top-down view of children painting round fridge magnets on coloured sheets at a kids' birthday workshop in Noida — Kraftykinni" width="800" height="1413" loading="lazy" /><figcaption>Painting fridge magnets on individual coloured sheets at the Noida party on 24 October.</figcaption></figure>
      <h2>Keeping 24 Children Aged 4 to 7 Focused</h2>
      <p>For the youngest and largest group we kept the setup simple: one sheet and one set of materials per child, everything within reach, and the birthday decorations as the backdrop. The session ran for 2 hours, and each child took their magnet home at the end of the party.</p>
      <figure><img src="https://cdn.kraftykinni.in/kids-birthday-party-art-workshop-noida-home-kraftykinni.webp" alt="Children painting fridge magnets on coloured sheets at a pink-and-gold birthday party at home in Noida — Kraftykinni" width="800" height="1398" loading="lazy" /><figcaption>The Noida home party on 24 October: 24 children aged 4 to 7, 2 hours.</figcaption></figure>
      <h2>Materials We Used and How Children Used Them</h2>
      <p>The clay parties used Fevicryl Mouldit and Super Clay, two air-dry modelling clays that are generally safe to use. Painting used acrylic paints, and the DIY kits also included tempera colours.</p>
      <p>Children used all materials under the facilitator's guidance throughout. If a child has allergies or skin sensitivities, tell us when you book so we can plan around it.</p>
      <h2>What a Parent Said</h2>
      <p>One parent left a five-star Google review after a recent party: “Kinni managed each and every kid nicely… Thank you so much for all the efforts.” (Shaily Chaudhary, Google review)</p>
      <h2>Home, Café or Hall: What You Need to Provide</h2>
      <p>At home, floor seating on a mat worked for both the 20-child and the 24-child party. A café or hired hall needs tables and chairs with surface space for each child and, as above, the venue's agreement. Kraftykinni brings the materials in every case and handles setup, facilitation and cleanup.</p>
      <h2>Where Kraftykinni Hosts Kids' Birthday Workshops</h2>
      <p>Kraftykinni runs kids' birthday workshops across Delhi, Gurgaon and Noida, at your home, a farmhouse, a club, a café or a hired venue. For area details, see our pages for <a href="/workshops-in-delhi">workshops in Delhi</a>, <a href="/workshops-in-gurgaon">workshops in Gurgaon</a> and <a href="/workshops-in-noida">workshops in Noida</a>.</p>
      <h2>Pricing and Booking</h2>
      <p>Pricing is ₹600–₹800 per person with all materials included: ₹800 for groups of 15 to 50, ₹700 for 50 to 100 and ₹600 for groups above 100. Worked examples at the ₹800 rate:</p>
      <ul><li><strong>20 children:</strong> ₹16,000</li><li><strong>24 children:</strong> ₹19,200</li><li><strong>For groups under 15:</strong> message us for a quote.</li></ul>
      <h2>Booking Notice</h2>
      <p>A minimum of 7 days' notice and a 50% deposit confirm the date. For weekend dates between November and February, the peak party season, book three to four weeks ahead.</p>
      <h2>Book a Kids' Birthday Art Workshop</h2>
      <p>Every session is led by Shramita Govil, a Fevicryl Certified Artist. To check availability, WhatsApp <strong>+91 9599622210</strong> with the date, city, venue, number of children and their ages. You can also read about <a href="/private-art-workshops">private art workshops</a> or learn more about <a href="/about">Shramita Govil and Kraftykinni</a>.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What is the best art activity for a kids' birthday party in Delhi NCR?</h3>
      <p>It depends on the ages. Clay fridge magnets suit guests aged 4 to 7, while Clay Mirror Art and DIY kits with a colour-mixing spinner and photo frame suit guests aged 10 to 11. Kraftykinni runs all three across Delhi, Gurgaon and Noida.</p>
      <h3>How much does a kids' birthday art workshop cost in Delhi NCR?</h3>
      <p>Pricing is ₹600–₹800 per person with all materials included: ₹800 for groups of 15 to 50, ₹700 for 50 to 100 and ₹600 above 100. For example, 20 children at ₹800 comes to ₹16,000.</p>
      <h3>How many children can join a birthday workshop?</h3>
      <p>Kraftykinni's recent parties had 10, 20 and 24 children, each lasting 2 hours. Private bookings run from 10 participants up to 80 or more.</p>
      <h3>What age group are the birthday workshops suitable for?</h3>
      <p>Kraftykinni's recent birthday parties had guests aged 4 to 11. The craft is chosen by age, so tell us the ages when you enquire.</p>
      <h3>Can the workshop be held at home or at a café?</h3>
      <p>Yes. Kraftykinni has run kids' birthday workshops at homes in Delhi and Noida and at a café in Connaught Place, Delhi. For a café, check with the venue that an outside activity is allowed.</p>
      <h3>What space does a kids' birthday workshop need?</h3>
      <p>Tables and chairs, or floor seating on a mat, with surface space for each child. Both October home parties used floor seating. Kraftykinni brings the materials and handles setup, facilitation and cleanup.</p>
      <h3>Are the materials safe for children?</h3>
      <p>Kraftykinni uses Fevicryl Mouldit and Super Clay air-dry clays and acrylic paints, which are generally safe to use, and children work under the facilitator's guidance throughout. If your child has allergies or skin sensitivities, tell us when you book.</p>
      <h3>Can the workshop replace return gifts?</h3>
      <p>Yes. Each child takes home what they made, such as a spinner and photo frame, a clay mirror or a fridge magnet, so no separate return gift is needed.</p>
      <h3>How far in advance should I book a kids' birthday workshop?</h3>
      <p>A minimum of 7 days' notice and a 50% deposit are required. For weekend dates between November and February, book three to four weeks ahead.</p>
    `,
  },
  {
    path: '/blog/tote-bag-painting-workshop-delhi-ncr-guide',
    title: "Tote Bag Painting Workshop Delhi NCR Guide | Kraftykinni",
    description: "Tote bag painting workshop in Delhi NCR: how a session runs, branding options, 1.5–2 hours, groups of 20–200+, from ₹600/person, all materials included.",
    h1: "Tote Bag Painting Workshop in Delhi NCR: How a Session Works, Branding Options and Booking",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Tote Bag Painting Workshop in Delhi NCR: How a Session Works, Branding Options and Booking",
        'description': "Tote bag painting workshop in Delhi NCR: how a session runs, branding options, 1.5–2 hours, groups of 20–200+, from ₹600/person, all materials included.",
        'url': 'https://kraftykinni.in/blog/tote-bag-painting-workshop-delhi-ncr-guide',
        'datePublished': '2026-10-12',
        'dateModified': '2026-10-12',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/tote-bag-painting-workshop-delhi-ncr-guide' },
      },
    ],
    bodyContent: `<h1>Tote Bag Painting Workshop in Delhi NCR: How a Session Works, Branding Options and Booking</h1>
      <p>In a tote bag painting workshop, each participant paints a plain cotton tote bag with fabric colours, and leaves with a personalised bag they can use the next day. It is one of Kraftykinni's most practical formats, because the finished piece is something people carry rather than something they store.</p>
      <p>This guide explains how a session runs, how stencils and freehand painting work, how company branding can be added and what booking involves for groups in Delhi, Gurgaon and Noida. The full workshop page is <a href="/workshops/tote-bag-painting">Tote Bag Painting</a>.</p>
      <h2>What Happens in a Tote Bag Painting Workshop</h2>
      <p>Sessions run for 1.5 to 2 hours and are guided by Shramita Govil, a Fevicryl Certified Artist:</p>
      <ol><li>Each participant receives a plain cotton tote bag.</li><li>Shramita guides the group through design layout, colour mixing and fabric painting techniques.</li><li>Participants paint their bag with fabric colours, fine brushes and stencils.</li><li>Fabric paint dries within 15 to 20 minutes, so participants can handle and pack their tote before the session ends.</li></ol>
      <h2>Materials Included</h2>
      <p>Everything is supplied and included in the per-person price: tote bags, fabric paints, brushes, stencils and palette boards.</p>
      <h2>Stencils or Freehand?</h2>
      <p>No painting experience is needed. Participants who prefer a guided design can use stencils, and those who want to paint freehand get support from Shramita. Both approaches produce good results, so a mixed group can work side by side.</p>
      <h2>Adding Company Branding</h2>
      <p>For corporate events, Kraftykinni can pre-print your company logo or event branding on the bags before the workshop. Participants then personalise the bag further with their own painted design, which gives you a branded gift that is also handmade. Brand elements and event themes can also be worked into the design without printing.</p>
      <p>Tote Bag Painting and Canvas Pouch Painting are the two formats Kraftykinni recommends most often for branded gifting. For a wider look at formats, see our guide to <a href="/blog/corporate-art-workshops-delhi-ncr-guide">corporate art workshops in Delhi NCR</a>.</p>
      <h2>A Sustainability-Themed Option</h2>
      <p>Each participant creates a reusable cotton bag, which suits sustainability or eco-themed events by reducing dependence on single-use plastic bags while also producing a personal piece of art.</p>
      <h2>Who Books a Tote Bag Painting Workshop</h2>
      <p>The page lists corporate gifting events, sustainability-themed workshops, school events and private parties. Schools use it as a classroom or annual-day activity, which is covered in our guide to <a href="/blog/annual-day-activity-ideas-schools-delhi-ncr">annual day activity ideas for schools in Delhi NCR</a>. For birthday and group celebrations, see our <a href="/blog/art-workshop-ideas-birthday-party-delhi-ncr">birthday party workshop ideas</a>, and for school bookings visit <a href="/school-art-workshops">school art workshops</a>.</p>
      <h2>Group Size, Cost and Booking</h2>
      <p>Kraftykinni runs Tote Bag Painting for groups of 20 to 200+ across Delhi, Gurgaon and Noida, at your venue. Pricing is ₹600–₹800 per person with all materials included. For corporate groups it is <strong>₹800</strong> for 20–50 people, <strong>₹700</strong> for 50–100 and <strong>₹600</strong> for 100+.</p>
      <p>Corporate bookings need a minimum of 7 days' notice and a 50% deposit to confirm the date. Private groups of 10 or more can book too, with a minimum of 5 days' notice, through our <a href="/private-art-workshops">private art workshops</a> page.</p>
      <h2>Book a Tote Bag Painting Workshop</h2>
      <p>See our <a href="/corporate-art-workshops">corporate art workshops</a> page for the wider activity list. To check availability, WhatsApp <strong>+91 9599622210</strong> with your group size, location, preferred date and whether you would like branding on the bags. You can also read more about <a href="/about">Shramita Govil and Kraftykinni</a>.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What happens in a Tote Bag Painting workshop?</h3>
      <p>Each participant receives a plain cotton tote bag and paints it with fabric colours, fine brushes and stencils, guided by Shramita Govil through layout, colour mixing and fabric painting techniques. They take the bag home to use.</p>
      <h3>Can we add corporate branding to the tote bags?</h3>
      <p>Yes. Kraftykinni can pre-print your company logo or event branding on the bags before the workshop, and participants then add their own painted design.</p>
      <h3>Do participants need painting experience?</h3>
      <p>No. Stencils are available for guided designs, and Shramita supports anyone who wants to paint freehand.</p>
      <h3>How long does the workshop last?</h3>
      <p>Sessions run for 1.5 to 2 hours. Fabric paint dries within 15 to 20 minutes, so participants can pack their tote before the session ends.</p>
      <h3>How much does a tote bag painting workshop cost?</h3>
      <p>Pricing is ₹600–₹800 per person with all materials included. For corporate groups it is ₹800 for 20–50, ₹700 for 50–100 and ₹600 for 100+.</p>
      <h3>Can it be booked for a group across Delhi NCR?</h3>
      <p>Yes. Kraftykinni runs Tote Bag Painting for groups of 20 to 200+ across Delhi, Gurgaon and Noida, with all materials included.</p>
    `,
  },
  {
    path: '/blog/block-printing-workshop-delhi-ncr-guide',
    title: "Block Printing Workshop Delhi NCR Guide | Kraftykinni",
    description: "Block printing workshop in Delhi NCR: how a session runs, what you print, 1.5–2 hours, groups of 20–200+, from ₹600 per person, all materials included.",
    h1: "Block Printing Workshop in Delhi NCR: How a Session Works, What You Print and Booking",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Block Printing Workshop in Delhi NCR: How a Session Works, What You Print and Booking",
        'description': "Block printing workshop in Delhi NCR: how a session runs, what you print, 1.5–2 hours, groups of 20–200+, from ₹600 per person, all materials included.",
        'url': 'https://kraftykinni.in/blog/block-printing-workshop-delhi-ncr-guide',
        'image': 'https://cdn.kraftykinni.in/assets/block-printing-opt.webp',
        'datePublished': '2026-10-14',
        'dateModified': '2026-10-14',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/block-printing-workshop-delhi-ncr-guide' },
      },
    ],
    bodyContent: `<h1>Block Printing Workshop in Delhi NCR: How a Session Works, What You Print and Booking</h1>
      <p>In a block printing workshop, each participant loads a carved wooden block with fabric colour and stamps it onto cloth, building a repeat pattern by hand. The rhythm of loading, pressing and lifting is relaxing, and the result is a fabric piece people actually use.</p>
      <p>This guide explains how a Kraftykinni session runs, what you print, who books it and what booking involves in Delhi, Gurgaon and Noida. The full workshop page is <a href="/workshops/block-printing">Block Printing</a>. If you would rather start at home, there is also a <a href="/block-printing-guide">29-page beginner PDF guide to block printing at home</a>.</p>
      <h2>Materials Included</h2>
      <p>Kraftykinni supplies everything and sets it up at each workstation before the session begins: carved wooden blocks, fabric colours, printing pads and a fabric item to print on. Blocks come in traditional geometric, floral and paisley designs.</p>
      <h2>How a Block Printing Session Works</h2>
      <p>Sessions run for 1.5 to 2 hours and are guided by Shramita Govil, a Fevicryl Certified Artist:</p>
      <ol><li><strong>Choose a block and colours.</strong> Pick a geometric, floral or paisley block, and Shramita helps you choose a palette that suits the fabric.</li><li><strong>Load the block.</strong> Press it firmly and evenly onto the printing pad for an even coat of colour. Shramita demonstrates the right pressure and angle.</li><li><strong>Stamp the fabric.</strong> Press the inked block onto the fabric, hold for a moment and lift cleanly in one motion.</li><li><strong>Build the repeat pattern.</strong> Keep stamping in a grid or a freeform layout with consistent spacing. You can combine several blocks and colours.</li><li><strong>Heat-set the colour.</strong> Once the design is finished, the colour is heat-set so the fabric is washable and durable.</li></ol>
      <h2>What You Take Home</h2>
      <p>Each participant takes home a block-printed fabric item, usually a tote bag, dupatta or fabric panel, in traditional or contemporary patterns. Because the colour is heat-set, the piece is washable and ready to use or wear.</p>
      <h2>Do You Need Experience?</h2>
      <p>No. The technique is straightforward: load the block, press firmly and lift cleanly. Shramita demonstrates first and then guides everyone through spacing, pattern repetition and colour combinations.</p>
      <h2>Who Books a Block Printing Workshop</h2>
      <p>It suits corporate cultural events, school heritage days, college fests and team-building sessions. Companies also book it as a wellness activity, because the stamping rhythm is calming. See <a href="/corporate-art-workshops">corporate art workshops</a> and <a href="/school-art-workshops">school art workshops</a> for group formats. For a large event, see our <a href="/blog/live-block-printing-jaquar-event-gurgaon">live block printing station for Jaquar Group</a>.</p>
      <p>Private groups book it too. For a real example, read about a <a href="/blog/block-printing-workshop-delhi-israeli-family">private block printing workshop in Delhi for a mother and daughter visiting from Israel</a>.</p>
      <h2>Group Size, Cost and Booking</h2>
      <p>Kraftykinni runs Block Printing for groups of 20 to 200+ across Delhi, Gurgaon and Noida, at your venue. Pricing is ₹600–₹800 per person with all materials included. For corporate groups it is <strong>₹800</strong> for 20–50 people, <strong>₹700</strong> for 50–100 and <strong>₹600</strong> for 100+.</p>
      <p>Corporate bookings need a minimum of 7 days' notice and a 50% deposit to confirm the date. Private groups of 10 or more can book with a minimum of 5 days' notice through our <a href="/private-art-workshops">private art workshops</a> page.</p>
      <h2>Book a Block Printing Workshop</h2>
      <p>To check availability, WhatsApp <strong>+91 9599622210</strong> with your group size, location, preferred date and which fabric item you would like to print. You can also read more about <a href="/about">Shramita Govil and Kraftykinni</a>.</p>
      <p>To try the technique at home first, there is a <a href="/block-printing-guide">29-page beginner PDF guide to block printing at home</a>.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What happens in a Block Printing workshop?</h3>
      <p>Participants choose a carved wooden block, load it with fabric colour on a printing pad and stamp a repeat pattern onto fabric, guided by Shramita Govil. The colour is then heat-set so the piece is washable.</p>
      <h3>How long does the workshop last?</h3>
      <p>Sessions run for 1.5 to 2 hours, including a demonstration and hands-on stamping time to complete the fabric piece.</p>
      <h3>What does each participant take home?</h3>
      <p>A block-printed fabric item, usually a tote bag, dupatta or fabric panel. It is heat-set, washable and ready to use.</p>
      <h3>Do participants need any prior experience?</h3>
      <p>No. Shramita demonstrates the technique and guides participants through spacing, pattern repetition and colour combinations.</p>
      <h3>How much does a block printing workshop cost?</h3>
      <p>Pricing is ₹600–₹800 per person with all materials included. For corporate groups it is ₹800 for 20–50, ₹700 for 50–100 and ₹600 for 100+.</p>
      <h3>Can it be booked for a group across Delhi NCR?</h3>
      <p>Yes. Kraftykinni runs Block Printing for groups of 20 to 200+ across Delhi, Gurgaon and Noida, and brings blocks, colours, printing pads and fabric items to your venue.</p>
    `,
  },

  // ── Seasonal posts (Children's Day, Christmas, Lohri, Republic Day) ──────
  {
    path: '/blog/childrens-day-art-workshop-schools-delhi-ncr',
    title: "Children's Day Art Workshop Delhi NCR Schools | Kraftykinni",
    description: "Children's Day (14 November) art workshop ideas for Delhi NCR schools: clay, fridge magnets, tote bags and more. From ₹600/student, materials included.",
    h1: "Children's Day Art Workshop Ideas for Schools in Delhi NCR",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Children's Day Art Workshop Ideas for Schools in Delhi NCR",
        'description': "Children's Day (14 November) art workshop ideas for Delhi NCR schools: clay, fridge magnets, tote bags and more. From ₹600/student, materials included.",
        'url': 'https://kraftykinni.in/blog/childrens-day-art-workshop-schools-delhi-ncr',
        'datePublished': '2026-10-26',
        'dateModified': '2026-10-26',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/childrens-day-art-workshop-schools-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Children's Day Art Workshop Ideas for Schools in Delhi NCR</h1>
      <p>Children's Day is celebrated on 14 November across India, and in 2026 it falls on a Saturday, so schools planning something around it should settle the date early. Most schools fill the occasion with performances, games and treats. A guided art session adds something every child actually makes and takes home.</p>
      <p>Kraftykinni runs these sessions at schools across Delhi, Gurgaon and Noida. The facilitator brings every material, sets up, runs the session and clears up afterwards, so the school only needs to provide a space and a time slot.</p>
      <h2>Why an Art Workshop Works for Children's Day</h2>
      <p>Children's Day events often turn out to be something children watch or receive. An art workshop reverses that: every student is the maker. Sessions are guided step by step by <a href="/about">Shramita Govil</a>, a Fevicryl Certified Artist, and are designed for beginners, so no child needs prior art experience to finish a piece.</p>
      <p>Because every student takes their piece home, the day leaves behind something they can show their family, not just a memory of the event.</p>
      <h2>Workshop Formats That Suit a Children's Day Session</h2>
      <p>These formats come from the regular Kraftykinni workshop menu. Durations are the ones listed on each workshop page, and all materials are included.</p>
      <ul><li>Clay Art: a hand-built air-dry clay piece (1.5–2 hours)</li><li>MDF Fridge Magnets: a set of hand-painted magnets (1.5–2 hours)</li><li>Tote Bag Painting: a hand-painted cotton tote (1.5–2 hours)</li><li>Canvas Pouch: a personalised hand-painted pouch (1.5–2 hours)</li><li>Rock Painting: one or more painted stones (1–1.5 hours), the shortest format and the best fit for a shorter slot</li></ul>
      <h2>Pricing and Group Sizes</h2>
      <p>School sessions cost ₹800 per person for groups of 20–50, ₹700 for 50–100 and ₹600 for 100+, all materials included, with no extra venue or logistics charge because the facilitator travels to you. Groups run from 20 to 200+ students, and our team can coordinate batch size and timing with your school.</p>
      <p>See the <a href="/school-art-workshops">school art workshops</a> page for how a school booking works, or the <a href="/workshops/clay-art">Clay Art</a> and <a href="/workshops/tote-bag-painting">Tote Bag Painting</a> pages for details of two popular formats.</p>
      <h2>How to Book for Children's Day</h2>
      <p>Kraftykinni recommends a minimum of 7 days' advance notice for all bookings, and 2 to 3 weeks for dates close to a major occasion because of seasonal demand. Booking early gives you the widest choice of dates and formats.</p>
      <p>WhatsApp <strong>+91 9599622210</strong> with your location (Delhi, Gurgaon or Noida), group size, preferred date and format. We confirm within 24 hours.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What art activity works best for Children's Day in a school?</h3>
      <p>Clay Art, MDF fridge magnets, tote bag painting and canvas pouches all work well because every student finishes a piece to take home. Rock Painting is the shortest format at 1 to 1.5 hours, which suits a shorter slot.</p>
      <h3>How much does a Children's Day art workshop cost for a school?</h3>
      <p>School workshops cost ₹800 per student for groups of 20–50, ₹700 for 50–100 and ₹600 for 100+, all materials included. The facilitator travels to your school, so there is no extra venue charge.</p>
      <h3>Do students need any art experience?</h3>
      <p>No. Every session is designed for beginners and guided step by step by Shramita Govil, a Fevicryl Certified Artist.</p>
      <h3>How early should a school book a Children's Day workshop?</h3>
      <p>Kraftykinni needs a minimum of 7 days' notice, and recommends 2 to 3 weeks for dates close to 14 November because of seasonal demand.</p>
    `,
  },

  {
    path: '/blog/childrens-day-art-workshop-gurgaon-kia-showroom',
    title: "Children's Day Art Workshop in Gurgaon | Kraftykinni",
    description: "Kraftykinni ran 4 kids' art workshops for 20 children at the Allied Kia showroom in Gurgaon on Children's Day. See the crafts and plan your own event.",
    h1: "Children's Day Art Workshop in Gurgaon: 4 Crafts at a Kia Showroom",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Children's Day Art Workshop in Gurgaon: 4 Crafts at a Kia Showroom",
        'description': "Kraftykinni ran 4 kids' art workshops for 20 children at the Allied Kia showroom in Gurgaon on Children's Day. See the crafts and plan your own event.",
        'url': 'https://kraftykinni.in/blog/childrens-day-art-workshop-gurgaon-kia-showroom',
        'datePublished': '2026-11-17',
        'dateModified': '2026-11-17',
        'image': ["https://cdn.kraftykinni.in/childrens-day-art-workshop-kia-showroom-gurgaon-kraftykinni.webp", "https://cdn.kraftykinni.in/cap-painting-workshop-kids-gurgaon-kraftykinni.webp", "https://cdn.kraftykinni.in/finished-hand-painted-cap-childrens-day-gurgaon-kraftykinni.webp", "https://cdn.kraftykinni.in/canvas-painting-workshop-for-kids-gurgaon-kraftykinni.webp", "https://cdn.kraftykinni.in/kids-with-finished-ice-cream-canvas-paintings-gurgaon-kraftykinni.webp", "https://cdn.kraftykinni.in/sunflower-fridge-magnet-painting-workshop-kids-gurgaon-kraftykinni.webp", "https://cdn.kraftykinni.in/hand-painted-sunflower-canvas-pouch-kids-workshop-kraftykinni.webp", "https://cdn.kraftykinni.in/sorento-car-colouring-activity-childrens-day-gurgaon.webp", "https://cdn.kraftykinni.in/little-makers-big-drives-sorento-art-childrens-day-gurgaon.webp", "https://cdn.kraftykinni.in/parent-personalising-painted-cap-art-workshop-gurgaon-kraftykinni.webp"],
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'jobTitle': 'Fevicryl Certified Artist', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/childrens-day-art-workshop-gurgaon-kia-showroom' },
        'about': {
          '@type': 'Service',
          'name': "Kids' art workshops",
          'provider': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in' },
          'areaServed': [{ '@type': 'City', 'name': 'Gurgaon' }, { '@type': 'City', 'name': 'Delhi' }, { '@type': 'City', 'name': 'Noida' }],
        },
      },
    ],
    bodyContent: `<h1>Children's Day Art Workshop in Gurgaon: 4 Crafts at a Kia Showroom</h1>
      <p>On Children's Day, the Allied Kia showroom in Gurgaon had paint tubs on black-covered tables, pastel balloon columns at the entrance and about 20 children bent over caps, canvases and sunflowers. Some were painting. Some were colouring in Sorento cars. A few parents had picked up brushes too.</p>
      <p>Kraftykinni ran four art workshops at the showroom on 14 November 2026: <a href="/workshops/cap-painting">cap painting</a>, <a href="/workshops/canvas-pearl-art">canvas painting</a>, a <a href="/workshops/mdf-fridge-magnet">sunflower fridge magnet</a> and a <a href="/workshops/canvas-pouch">canvas pouch</a>. Around 20 children aged 8 to 12 took part over a 2-hour session, as part of Kia's "Little Makers, Big Drives!" Children's Day celebration. This post records what each workshop involved and what a showroom or brand can take from it when planning a similar event.</p>
      <h2>Children's Day Art Workshop at a Kia Showroom: Quick Facts</h2>
      <ul><li><strong>Date:</strong> 14 November 2026 (Children's Day)</li><li><strong>Venue:</strong> Allied Kia showroom, Gurgaon (Gurugram)</li><li><strong>Participants:</strong> about 20 children, aged 8 to 12</li><li><strong>Duration:</strong> 2 hours</li><li><strong>Four crafts:</strong> cap painting, canvas painting, sunflower fridge magnet, canvas pouch</li><li><strong>Also on the day:</strong> Kia's own "My Sorento, My Masterpiece!" colouring activity, where Kraftykinni helped with colours and colour filling</li></ul>
      <figure><img src="https://cdn.kraftykinni.in/childrens-day-art-workshop-kia-showroom-gurgaon-kraftykinni.webp" alt="Children painting and colouring at tables during the Children's Day art workshop at the Allied Kia showroom in Gurgaon — Kraftykinni" width="1200" height="800" loading="lazy" /><figcaption>About 20 children, aged 8 to 12, worked across four crafts during the 2-hour session.</figcaption></figure>
      <h2>Workshop 1: Cap Painting</h2>
      <p>Each child got a plain white cap, fabric paints and a palette. The brief was simple: make it yours. Several children worked panel by panel, so the finished caps carry blocks of maroon, blue and light blue instead of one muddy wash. Names went on the peak or on a small tag.</p>
      <p>A curved fabric surface is harder than paper, which is part of why children enjoy it. The finished cap is something they can wear again. For teams, colleges and older groups, the same format runs as our <a href="/workshops/cap-painting">cap painting workshop</a>.</p>
      <figure><img src="https://cdn.kraftykinni.in/cap-painting-workshop-kids-gurgaon-kraftykinni.webp" alt="Girl painting a white cap with maroon paint at a cap painting workshop for kids in Gurgaon — Kraftykinni" width="800" height="533" loading="lazy" /><figcaption>Painting a cap one panel at a time.</figcaption></figure>
      <h2>The Finished Caps</h2>
      <p>A painted cap is a good first fabric project for 8 to 12 year olds because the result is wearable straight away, and the panels give a natural way to divide the colours.</p>
      <figure><img src="https://cdn.kraftykinni.in/finished-hand-painted-cap-childrens-day-gurgaon-kraftykinni.webp" alt="Child holding a finished hand-painted cap with her name on the peak after the Children's Day workshop in Gurgaon — Kraftykinni" width="800" height="533" loading="lazy" /><figcaption>A finished cap with colour-blocked panels and a name tag.</figcaption></figure>
      <h2>Workshop 2: Canvas Painting, Ice-Cream Edition</h2>
      <p>The canvas workshop used small canvases with an outlined ice-cream design: stacked scoops, cones and a scatter of stars. Children chose their own flavours, so the finished canvases range from classic pink and chocolate to blue-and-orange scoops no ice-cream shop has ever sold.</p>
      <p>An outlined design gives younger participants a clear edge to paint inside, while the older ones in the 8 to 12 range can add shading, patterns and borders. For a longer canvas session, see our <a href="/workshops/canvas-pearl-art">canvas pearl art workshop</a>.</p>
      <figure><img src="https://cdn.kraftykinni.in/canvas-painting-workshop-for-kids-gurgaon-kraftykinni.webp" alt="Child painting an ice-cream design on a small canvas at a kids canvas painting workshop in Gurgaon — Kraftykinni" width="800" height="533" loading="lazy" /><figcaption>Painting the ice-cream canvas with a brush and a small palette.</figcaption></figure>
      <h2>The Finished Ice-Cream Canvases</h2>
      <p>Five children held up their finished canvases at the end of the session. Each canvas is small enough to stand on a desk or shelf.</p>
      <figure><img src="https://cdn.kraftykinni.in/kids-with-finished-ice-cream-canvas-paintings-gurgaon-kraftykinni.webp" alt="Five children holding finished ice-cream canvas paintings at the Kia showroom in Gurgaon — Kraftykinni" width="800" height="533" loading="lazy" /><figcaption>Finished ice-cream canvases, each with different flavours and colours.</figcaption></figure>
      <h2>Workshop 3: Sunflower Fridge Magnet</h2>
      <p>The sunflower magnet is a single-sitting craft. Children coloured a scalloped sunflower with markers, giving it a yellow and red centre, and finished it as a fridge magnet. A craft that finishes in one sitting suits a showroom event, where families move between activities and photo corners.</p>
      <p>The same idea works for other occasions. We have run it for <a href="/blog/friendship-day-photo-magnet-workshop-delhi-ncr">Friendship Day</a> and <a href="/blog/raksha-bandhan-mdf-fridge-magnet-workshop-delhi-ncr">Raksha Bandhan</a>, and you can read the details on the <a href="/workshops/mdf-fridge-magnet">fridge magnet workshop page</a>.</p>
      <figure><img src="https://cdn.kraftykinni.in/sunflower-fridge-magnet-painting-workshop-kids-gurgaon-kraftykinni.webp" alt="Two children colouring sunflower fridge magnets with markers at the Children's Day workshop in Gurgaon — Kraftykinni" width="800" height="533" loading="lazy" /><figcaption>Colouring the sunflower magnets with markers.</figcaption></figure>
      <h2>Workshop 4: Sunflower Canvas Pouch</h2>
      <p>For the pouch, children decorated a canvas pouch with sunflowers and wrote their own name on it. It is the most personal of the four pieces, and children were happy to pose with it in front of the Children's Day backdrop. See how we run this craft on the <a href="/workshops/canvas-pouch">canvas pouch painting workshop</a> page.</p>
      <figure><img src="https://cdn.kraftykinni.in/hand-painted-sunflower-canvas-pouch-kids-workshop-kraftykinni.webp" alt="Boy holding a hand-painted sunflower canvas pouch with his name after the kids workshop in Gurgaon — Kraftykinni" width="478" height="850" loading="lazy" /><figcaption>A finished sunflower canvas pouch with the child's name.</figcaption></figure>
      <h2>Alongside Kia's "My Sorento, My Masterpiece!" Colouring</h2>
      <p>Kia ran its own colouring activity on the day. Children received outline sheets of the Sorento and coloured them with markers and crayons. The finished sheets were bold: a rainbow Sorento, a purple one, a green one, a red one with an orange roof.</p>
      <p>Kraftykinni supported this activity with colours and colour filling, so children who wanted help with a tricky section or a bigger palette had an artist next to them.</p>
      <figure><img src="https://cdn.kraftykinni.in/sorento-car-colouring-activity-childrens-day-gurgaon.webp" alt="Children colouring Sorento car outline sheets during Kia's My Sorento My Masterpiece activity at the Gurgaon showroom — Kraftykinni" width="800" height="533" loading="lazy" /><figcaption>Colouring the Sorento outline sheets at a round table.</figcaption></figure>
      <h2>The Finished Sorento Sheets</h2>
      <p>Children held up their coloured sheets in front of the "Little Makers, Big Drives!" backdrop at the end of the session. Each sheet carried its own colour choices, from a rainbow body to a plain black one.</p>
      <figure><img src="https://cdn.kraftykinni.in/little-makers-big-drives-sorento-art-childrens-day-gurgaon.webp" alt="Children holding coloured Sorento sheets in front of the Little Makers Big Drives Children's Day backdrop in Gurgaon — Kraftykinni" width="800" height="533" loading="lazy" /><figcaption>Finished Sorento sheets in front of the Children's Day backdrop.</figcaption></figure>
      <h2>Parents and Kia Staff Joined In</h2>
      <p>Parents and Kia staff joined in between activities, and one parent painted a cap alongside the children. That is a good sign for anyone planning a family event: the crafts suit adults as well, and no art experience is needed.</p>
      <figure><img src="https://cdn.kraftykinni.in/parent-personalising-painted-cap-art-workshop-gurgaon-kraftykinni.webp" alt="Parent personalising a white cap with a red marker at the art workshop in Gurgaon — Kraftykinni" width="800" height="533" loading="lazy" /><figcaption>A parent writing a name on a cap during the session.</figcaption></figure>
      <h2>Why Art Workshops Suit Showroom and Brand Events</h2>
      <p>A showroom event has a different rhythm from a classroom. Families arrive at different times, children are of mixed ages and there is a brand message to carry. Art workshops fit that rhythm for three reasons.</p>
      <ul><li><strong>One sitting, one finished piece.</strong> Every craft above can be finished in the session, so no child waits on another and nobody leaves with half a project.</li><li><strong>A wide age range works.</strong> At 8 to 12, some children want a clear outline and others want free design. Offering four crafts lets each child pick a pace that suits them.</li><li><strong>Adults can join.</strong> Parents and staff took part, and no experience is needed for any of these crafts.</li></ul>
      <h2>Planning a Children's Day or Brand Event Art Workshop</h2>
      <p>The same approach works for <a href="/corporate-art-workshops">corporate art workshops</a> and <a href="/school-art-workshops">school art workshops</a>. If you run a school and want formats for 14 November, read our <a href="/blog/childrens-day-art-workshop-schools-delhi-ncr">Children's Day art workshop ideas for schools</a>.</p>
      <p>Kraftykinni, led by <a href="/about">Shramita Govil, Fevicryl Certified Artist</a>, runs kids' art workshops across <a href="/workshops-in-gurgaon">Gurgaon</a>, Delhi and Noida for showrooms, schools, housing societies, birthday parties and corporate events. Tell us the date, venue, number of children and age group, and we will suggest the right mix of crafts. WhatsApp <strong>+91 9599622210</strong> with your details and we confirm within 24 hours.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What is a Children's Day art workshop?</h3>
      <p>A Children's Day art workshop is a hands-on creative session held around 14 November in India, where children paint or make small crafts they can take home. At the Allied Kia showroom in Gurgaon, Kraftykinni ran four crafts for about 20 children aged 8 to 12 in 2 hours.</p>
      <h3>Which crafts did Kraftykinni run at the Kia showroom in Gurgaon?</h3>
      <p>Four crafts: cap painting, canvas painting with an ice-cream design, a sunflower fridge magnet and a sunflower canvas pouch. Kraftykinni also supported Kia's own Sorento colouring activity with colours and colour filling.</p>
      <h3>What age group suits a Children's Day art workshop?</h3>
      <p>The Gurgaon session was designed for children aged 8 to 12. Outlined designs help younger children, while older children can add shading, patterns and personal details.</p>
      <h3>How long does a Children's Day art workshop take?</h3>
      <p>The Allied Kia session ran for 2 hours with all four crafts available. Each craft can be finished in a single sitting.</p>
      <h3>Can a showroom, school or society book a kids art workshop in Gurgaon?</h3>
      <p>Yes. Kraftykinni runs kids' art workshops for showrooms, schools, housing societies, birthday parties and corporate events across Gurgaon, Delhi and Noida. Share the date, venue, group size and age range to plan the crafts.</p>
      <h3>Can parents join a kids art workshop?</h3>
      <p>Yes. At the Kia showroom, parents and Kia staff joined in between activities, and no art experience was needed.</p>
    `,
  },

  {
    path: '/blog/block-printing-tote-bag-workshop-british-high-commission',
    title: "Block Printing Tote Bag Workshop Delhi | Kraftykinni",
    description: "Kraftykinni ran a block printing tote bag workshop for kids and adults at the British High Commission, New Delhi. See the totes, method and how to book.",
    h1: "Block Printing Tote Bag Workshop in Delhi: Kids and Adults at the British High Commission",
    schemas: [
      {
        "@context": "https://schema.org",
        "@type": "BlogPosting",
        "headline": "Block Printing Tote Bag Workshop in Delhi: Kids and Adults at the British High Commission",
        "description": "Kraftykinni ran a block printing tote bag workshop for kids and adults at the British High Commission, New Delhi. See the totes, method and how to book.",
        "url": "https://kraftykinni.in/blog/block-printing-tote-bag-workshop-british-high-commission",
        "datePublished": "2026-11-21",
        "dateModified": "2026-11-21",
        "image": [
          "https://cdn.kraftykinni.in/block-printing-tote-bag-workshop-british-high-commission-delhi-kraftykinni.webp",
          "https://cdn.kraftykinni.in/hand-block-printed-tote-bag-ganesha-elephant-paisley-delhi-kraftykinni.webp",
          "https://cdn.kraftykinni.in/block-printed-tote-bag-teal-paisley-mandala-border-delhi-kraftykinni.webp",
          "https://cdn.kraftykinni.in/adult-inking-wooden-block-tote-bag-printing-workshop-new-delhi-kraftykinni.webp",
          "https://cdn.kraftykinni.in/loading-fabric-colour-on-wooden-block-tote-workshop-delhi-kraftykinni.webp",
          "https://cdn.kraftykinni.in/planning-block-print-border-layout-tote-bag-workshop-delhi-kraftykinni.webp",
          "https://cdn.kraftykinni.in/shramita-govil-guiding-children-block-printing-tote-workshop-delhi-kraftykinni.webp"
        ],
        "author": {
          "@type": "Person",
          "name": "Shramita Govil",
          "jobTitle": "Fevicryl Certified Artist",
          "url": "https://kraftykinni.in/about"
        },
        "publisher": {
          "@type": "Organization",
          "name": "Kraftykinni",
          "url": "https://kraftykinni.in",
          "logo": {
            "@type": "ImageObject",
            "url": "https://cdn.kraftykinni.in/logo.jpeg"
          }
        },
        "mainEntityOfPage": {
          "@type": "WebPage",
          "@id": "https://kraftykinni.in/blog/block-printing-tote-bag-workshop-british-high-commission"
        },
        "about": {
          "@type": "Service",
          "name": "Block printing workshop",
          "provider": {
            "@type": "Organization",
            "name": "Kraftykinni",
            "url": "https://kraftykinni.in"
          },
          "areaServed": [
            {
              "@type": "City",
              "name": "Delhi"
            },
            {
              "@type": "City",
              "name": "Gurgaon"
            },
            {
              "@type": "City",
              "name": "Noida"
            }
          ]
        }
      },
      {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
          {
            "@type": "Question",
            "name": "What is a block printing workshop?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "A block printing workshop teaches you to print patterns on fabric with carved wooden blocks and fabric colour. At the Kraftykinni session at the British High Commission in New Delhi on 15 November 2026, about ten participants printed cotton tote bags with paisley, mandala, elephant, Ganesha and border blocks."
            }
          },
          {
            "@type": "Question",
            "name": "Can children and adults do block printing together?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Yes. At the British High Commission session, four to five children and about the same number of adults used the same blocks and colours at the same tables. Adults planned borders and layouts, and children printed more freely with help from the artist."
            }
          },
          {
            "@type": "Question",
            "name": "Do you need art experience for a block printing workshop?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "No. The designs are carved into the blocks, so participants choose, colour and place them. Kraftykinni's artist shows the press-and-lift technique at the start."
            }
          },
          {
            "@type": "Question",
            "name": "Can you wash a block-printed tote bag?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Yes, with care. This session did not include heat-setting, so let the print dry flat for at least 24 hours, wait about a week before the first wash, then hand wash in cool water, inside out, and dry in shade. Check the instructions on the fabric colour you used."
            }
          },
          {
            "@type": "Question",
            "name": "How do you heat-set a block print?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Once the print is fully dry, lay a thin cotton cloth over it and press with a warm iron on the cotton setting, following the instructions on your fabric colour."
            }
          },
          {
            "@type": "Question",
            "name": "Can Kraftykinni run a block printing workshop at an embassy, school or office in Delhi?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Yes. Kraftykinni brings the blocks, colours, brushes and tote bags and runs the session at your venue in Delhi, Gurgaon or Noida, as it did at the British High Commission in New Delhi."
            }
          },
          {
            "@type": "Question",
            "name": "How much does a block printing workshop in Delhi cost?",
            "acceptedAnswer": {
              "@type": "Answer",
              "text": "Kraftykinni workshops are priced from ₹600 to ₹800 per person, with all materials included."
            }
          }
        ]
      }
    ],
    bodyContent: `<h1>Block Printing Tote Bag Workshop in Delhi: Kids and Adults at the British High Commission</h1>
      <p>On 15 November 2026, a hall at the British High Commission in New Delhi became a block printing studio. Carved wooden blocks sat beside sponge pads, small jars of fabric colour lined the tables, and about ten people, half of them children, pressed paisleys, mandalas and elephants onto plain cotton tote bags.</p>
      <p>Kraftykinni ran this <a href="/workshops/block-printing">block printing workshop</a> as a relaxed, just-for-fun event with no theme and no targets: a table of blocks, colours and bags, and time to enjoy them. Four to five children and about the same number of adults took part. This post records what everyone made, how the session worked, and how to look after a block-printed tote when it has not been heat-set.</p>
      <figure><img src="https://cdn.kraftykinni.in/block-printing-tote-bag-workshop-british-high-commission-delhi-kraftykinni.webp" alt="Finished block-printed tote bag beside a participant holding up his elephant-and-flower tote at the block printing workshop at the British High Commission, New Delhi — Kraftykinni" width="1200" height="632" loading="lazy" /><figcaption>A finished tote, left, and a participant holding up his elephant-and-flower tote, right.</figcaption></figure>
      <h2>Block Printing Tote Bag Workshop at the British High Commission: Quick Facts</h2>
      <ul><li>Date: 15 November 2026</li><li>Venue: British High Commission, New Delhi</li><li>Participants: about 10 people, with 4 to 5 children and about the same number of adults</li><li>Craft: hand block printing on cotton tote bags</li><li>Occasion: a relaxed, just-for-fun event</li><li>Materials: carved wooden blocks, sponge pads, fabric colours and brushes, all supplied by Kraftykinni</li><li>Experience needed: none</li><li>Led by: Shramita Govil, Fevicryl Certified Artist</li></ul>
      <h2>What Is Block Printing, and Why Print on a Tote Bag?</h2>
      <p>Block printing is a textile technique in which a pattern is carved into a wooden block, coated with colour and pressed onto fabric. In India it is closely tied to Rajasthan and Gujarat, where printing towns such as Sanganer and Bagru built whole industries around it. Because the same block is pressed again and again, one small carving becomes a repeating border, a scatter of motifs or a pattern that covers a whole cloth.</p>
      <p>A cotton tote is a good first surface. It is flat, it takes fabric colour well, and a finished bag gets used straight away, so the print does not end up in a drawer. The blocks at this session carried the motifs most associated with Indian textiles: paisley, round mandalas, elephants, Ganesha, leaves and lattice borders. For a fuller account of how we teach the craft to teams and schools, read our <a href="/blog/block-printing-workshop-delhi-ncr-guide">block printing workshop guide</a>.</p>
      <h2>How the Session Worked</h2>
      <p>Everyone worked at long tables covered in dark cloth, with a tote bag laid flat in front of them. Each person had a cup of water, a brush, small jars of fabric colour and a choice of blocks. The steps were the same for adults and children.</p>
      <figure><img src="https://cdn.kraftykinni.in/adult-inking-wooden-block-tote-bag-printing-workshop-new-delhi-kraftykinni.webp" alt="Adult loading a wooden block with fabric colour at the block printing tote bag workshop in New Delhi — Kraftykinni" width="800" height="1116" loading="lazy" /><figcaption>Loading a wooden block with colour while a printed tote waits on the table.</figcaption></figure>
      <ol><li>Pick a block and a colour. Choices included paisley, mandala, elephant, Ganesha, leaf and border blocks.</li><li>Load the block. Colour went onto the carved face with a brush, or the block was pressed onto a sponge pad loaded with colour.</li><li>Press and lift. A firm, even press followed by a straight lift gives a clean print. Sliding the block smudges the outline.</li><li>Build the layout. Many adults printed a border first and then set a larger motif in the centre.</li><li>Let the colour dry. Fabric colour needs time to dry before the bag is folded or carried.</li></ol>
      <h2>What the Adults Printed</h2>
      <p>The adults printed with a plan, and the bags show it. One tote is built as a grid, with rows of elephants and flowers, bands of orange lattice border and a line of paisleys along the bottom edge. It is the bag held up in the photo at the top of this post.</p>
      <p>A third bag, shown below, is full of sunburst and mandala blocks in orange and gold, two Ganesha motifs, an elephant, leaves and paisleys, framed by green paisley borders at the top and bottom. Several of its motifs fade from orange into green or yellow. That fade comes from loading more than one colour onto a block or sponge pad before pressing, and it is one of the easiest ways to make a print look hand-finished.</p>
      <figure><img src="https://cdn.kraftykinni.in/hand-block-printed-tote-bag-ganesha-elephant-paisley-delhi-kraftykinni.webp" alt="Hand block-printed tote bag with Ganesha, elephant, mandala and paisley motifs in orange, green and red from a block printing workshop in New Delhi — Kraftykinni" width="800" height="970" loading="lazy" /><figcaption>A tote printed with Ganesha, elephant, mandala, leaf and paisley blocks.</figcaption></figure>
      <h2>The Teal Border Tote</h2>
      <p>One bag took a different route. Its maker stamped a dense blue lattice border around all four edges of the front, set a round mandala block in the centre and placed four teal paisleys around it. The handles, just out of frame, carry a repeated red floral motif. Treating the border as a frame is worth copying: it makes a plain tote look finished before the centre is even printed.</p>
      <p>Look closely at the paisley in the upper right. It is paler than the other three because less colour reached the block. In hand block printing that kind of variation is expected, and it is why every bag comes out different.</p>
      <figure><img src="https://cdn.kraftykinni.in/block-printed-tote-bag-teal-paisley-mandala-border-delhi-kraftykinni.webp" alt="Block-printed tote bag with teal paisleys, a central mandala and a blue lattice border from a block printing workshop in Delhi — Kraftykinni" width="800" height="967" loading="lazy" /><figcaption>Teal paisleys and a central mandala inside a blue lattice border.</figcaption></figure>
      <h2>A Paisley Ring in Blue and Red</h2>
      <p>One participant chose a simple layout: four blue paisleys set in a ring, with four small red flowers between them. A ring built from one repeated block is a friendly pattern for a first print, and the plain cloth around it lets the motif stand out. The photo shows the next colour being loaded onto a block while the finished motifs already sit on the bag.</p>
      <figure><img src="https://cdn.kraftykinni.in/loading-fabric-colour-on-wooden-block-tote-workshop-delhi-kraftykinni.webp" alt="Participant loading a block with red fabric colour beside a tote bag printed with blue paisleys and red flowers at a block printing workshop in New Delhi — Kraftykinni" width="800" height="1088" loading="lazy" /><figcaption>Loading a block with red colour beside a tote printed with blue paisleys and red flowers.</figcaption></figure>
      <h2>Planning the Layout Before the First Print</h2>
      <p>Several bags began with a border, and the smaller motifs followed. The bag in progress below has green paisley borders along its top and bottom edges and a column of paisleys, sunbursts and leaves down the left side, with the right half still empty. Another bag used three vertical orange lattice bands, with rows of small motifs between them.</p>
      <p>A simple rule helps beginners: print the border or bands first, then fill the spaces. A block is easier to place against a line than into empty cloth, and the bag stays balanced as it fills up.</p>
      <figure><img src="https://cdn.kraftykinni.in/planning-block-print-border-layout-tote-bag-workshop-delhi-kraftykinni.webp" alt="Participant loading a brush with colour beside a tote bag printed with green borders and a column of paisley and sunburst motifs at a block printing workshop in New Delhi — Kraftykinni" width="800" height="893" loading="lazy" /><figcaption>A tote in progress: borders first, then the motifs.</figcaption></figure>
      <h2>How the Children Joined In</h2>
      <p>The children worked at the same tables, with the same blocks and colours, and printed more freely. Their totes are bright and layered, with stamped shapes, brushed colour and overlapping prints in red, green and blue. Kraftykinni's artist moved between the tables to help the younger children with brushes and blocks.</p>
      <p>That is the main reason block printing suits a mixed group. An adult can plan a border and a layout, while a very young child can press a block as hard as she likes, and both leave with a bag that is clearly their own. The session was led by <a href="/about">Shramita Govil</a>.</p>
      <figure><img src="https://cdn.kraftykinni.in/shramita-govil-guiding-children-block-printing-tote-workshop-delhi-kraftykinni.webp" alt="Shramita Govil helping young children with brushes and blocks at the block printing tote bag workshop at the British High Commission, New Delhi — Kraftykinni" width="800" height="1261" loading="lazy" /><figcaption>Helping the youngest participants with brushes and blocks.</figcaption></figure>
      <h2>Washing a Block-Printed Tote That Is Not Heat-Set</h2>
      <p>Heat-setting, which usually means ironing the dried print, was not part of this session, so participants took their bags home with the colour air-drying. If you have printed a tote this way, a few habits protect it. These are general guidelines for water-based fabric colours, so check the instructions on the colour you used.</p>
      <ul><li>Let the print dry flat for at least 24 hours before you fold or pack the bag.</li><li>To heat-set later, wait until the print is fully dry, lay a thin cotton cloth over it and press with a warm iron on the cotton setting, following the instructions on your fabric colour.</li><li>Hold off on the first wash for about a week, then hand wash in cool water, inside out, with mild soap.</li><li>Do not scrub the print, and avoid bleach and tumble drying. Dry the bag in shade.</li><li>For a bag that only carries light loads, spot-cleaning with a damp cloth is often enough.</li></ul>
      <h2>Why Block Printing Works for Mixed Groups of Adults and Children</h2>
      <p>This was a small, relaxed session, and it showed why block printing fits family days, community events and informal get-togethers.</p>
      <ul><li>One craft, any age. The same block serves a child pressing once and an adult building a full pattern.</li><li>No drawing skill needed. The design is already carved, so participants choose, colour and place it.</li><li>A bag people use. A finished tote has an everyday job, so the print does not end up on a shelf.</li><li>Easy to run in a hall. The set-up is tables, cloth, water cups, blocks and colours, and this session ran in an ordinary hall.</li></ul>
      <h2>Book a Block Printing Workshop in Delhi NCR</h2>
      <p>Kraftykinni runs block printing for <a href="/corporate-art-workshops">corporate teams</a>, schools and <a href="/private-art-workshops">private groups</a> across <a href="/workshops-in-delhi">Delhi</a>, Gurgaon and Noida, in offices, halls, homes and community venues. Tote bag printing is part of our <a href="/workshops/block-printing">block printing workshop</a>. If you prefer brushes to blocks, see our <a href="/workshops/tote-bag-painting">tote bag painting workshop</a> and its <a href="/blog/tote-bag-painting-workshop-delhi-ncr-guide">tote bag painting guide</a>. A one-to-one version is described in our post on a <a href="/blog/block-printing-workshop-delhi-israeli-family">private block printing session for a family visiting from Israel</a>, and you can try the craft at home with the <a href="/block-printing-guide">Block Printing at Home guide</a>.</p>
      <p>Workshops are priced from ₹600 to ₹800 per person with all materials included, and no experience is needed. Tell us the date, venue and the number of adults and children, and WhatsApp <strong>+91 9599622210</strong>. We confirm within 24 hours. Sessions are led by <a href="/about">Shramita Govil, Fevicryl Certified Artist</a>.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What is a block printing workshop?</h3>
      <p>A block printing workshop teaches you to print patterns on fabric with carved wooden blocks and fabric colour. At the Kraftykinni session at the British High Commission in New Delhi on 15 November 2026, about ten participants printed cotton tote bags with paisley, mandala, elephant, Ganesha and border blocks.</p>
      <h3>Can children and adults do block printing together?</h3>
      <p>Yes. At the British High Commission session, four to five children and about the same number of adults used the same blocks and colours at the same tables. Adults planned borders and layouts, and children printed more freely with help from the artist.</p>
      <h3>Do you need art experience for a block printing workshop?</h3>
      <p>No. The designs are carved into the blocks, so participants choose, colour and place them. Kraftykinni's artist shows the press-and-lift technique at the start.</p>
      <h3>Can you wash a block-printed tote bag?</h3>
      <p>Yes, with care. This session did not include heat-setting, so let the print dry flat for at least 24 hours, wait about a week before the first wash, then hand wash in cool water, inside out, and dry in shade. Check the instructions on the fabric colour you used.</p>
      <h3>How do you heat-set a block print?</h3>
      <p>Once the print is fully dry, lay a thin cotton cloth over it and press with a warm iron on the cotton setting, following the instructions on your fabric colour.</p>
      <h3>Can Kraftykinni run a block printing workshop at an embassy, school or office in Delhi?</h3>
      <p>Yes. Kraftykinni brings the blocks, colours, brushes and tote bags and runs the session at your venue in Delhi, Gurgaon or Noida, as it did at the British High Commission in New Delhi.</p>
      <h3>How much does a block printing workshop in Delhi cost?</h3>
      <p>Kraftykinni workshops are priced from ₹600 to ₹800 per person, with all materials included.</p>
    `,
  },

  {
    path: '/blog/christmas-art-workshop-corporate-schools-delhi-ncr',
    title: "Christmas Art Workshop Delhi NCR | Kraftykinni",
    description: "Christmas art workshop ideas for Delhi NCR offices and schools: bottle lamps, glass painting, clay and tote bags. From ₹600/person, materials included.",
    h1: "Christmas Art Workshop Ideas for Offices and Schools in Delhi NCR",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Christmas Art Workshop Ideas for Offices and Schools in Delhi NCR",
        'description': "Christmas art workshop ideas for Delhi NCR offices and schools: bottle lamps, glass painting, clay and tote bags. From ₹600/person, materials included.",
        'url': 'https://kraftykinni.in/blog/christmas-art-workshop-corporate-schools-delhi-ncr',
        'datePublished': '2026-11-30',
        'dateModified': '2026-12-01',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/christmas-art-workshop-corporate-schools-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Christmas Art Workshop Ideas for Offices and Schools in Delhi NCR</h1>
      <p>Christmas on 25 December falls on a Friday in 2026, which puts the build-up in the last weeks of the year, when offices wind down and schools hold their winter celebrations. A guided art workshop turns that moment into a hands-on activity where everyone leaves with a piece they made themselves.</p>
      <p>Kraftykinni runs these sessions at offices and schools across Delhi, Gurgaon and Noida. The facilitator brings all materials, sets up, runs the session and handles cleanup.</p>
      <figure><img src="https://cdn.kraftykinni.in/christmas-gnome-fridge-magnet-painting-workshop-delhi-kraftykinni.webp" alt="Christmas gnome fridge magnets with Merry Christmas lettering and names by Kraftykinni, Delhi NCR" width="717" height="880" loading="lazy" /><figcaption>Christmas gnome fridge magnets personalised with names.</figcaption></figure>
      <h2>Why an Art Workshop Fits a Year-End Celebration</h2>
      <p>Year-end events tend to centre on food, music and gifts that people receive. An art workshop asks everyone to make something instead, and it works for mixed groups because no prior art experience is needed. Sessions are led by <a href="/about">Shramita Govil</a>, a Fevicryl Certified Artist, and every participant takes their finished piece home.</p>
      <p>For offices, that doubles as a team activity and a personal keepsake. For schools, it gives a class a calm, creative period in the middle of a busy celebration week.</p>
      <h2>Workshop Formats That Suit Christmas</h2>
      <p>These formats come from the regular Kraftykinni workshop menu. Each can be themed with festive colours and motifs, so mention the look you want when you enquire.</p>
      <ul><li>Bottle Lamp Art: a hand-painted glass bottle lamp with fairy lights (1.5–2 hours)</li><li>Glass Painting: a hand-painted frame, bottle or panel with translucent designs (1.5–2 hours)</li><li>Clay Art: a hand-built air-dry clay piece (1.5–2 hours)</li><li>Tote Bag Painting: a hand-painted cotton tote (1.5–2 hours)</li><li>MDF Fridge Magnets: a set of hand-painted magnets (1.5–2 hours)</li></ul>
      <p>For a team that wants something wearable or useful, a painted tote is a safe pick: the lettering carries the design, so first-time painters get a good result.</p>
      <figure><img src="https://cdn.kraftykinni.in/christmas-tote-bag-painting-workshop-delhi-ncr-kraftykinni.webp" alt="Christmas tote bag painting design idea: reindeer antlers, red nose and Merry Christmas lettering on a cotton tote" width="736" height="1104" loading="lazy" /><figcaption>Design idea: reindeer antlers, a red nose and festive lettering.</figcaption></figure>
      <p>For a calmer session, glass painting suits a small jar: snowy hills, tiny pine trees and a tealight inside.</p>
      <figure><img src="https://cdn.kraftykinni.in/christmas-jar-painting-tealight-workshop-delhi-ncr-kraftykinni.webp" alt="Christmas glass jar painting design idea: snowy hills and pine trees around a lit tealight" width="736" height="981" loading="lazy" /><figcaption>Design idea: snowy hills and pine trees on a glass jar.</figcaption></figure>
      <h2>Pricing and Group Sizes</h2>
      <p>Pricing is ₹800 per person for groups of 20–50, ₹700 for 50–100 and ₹600 for 100+, all materials included, with no extra venue or logistics charge because the facilitator travels to you. Groups run from 20 to 200+ participants.</p>
      <p>See the <a href="/corporate-art-workshops">corporate art workshops</a> page for office bookings and the <a href="/school-art-workshops">school art workshops</a> page for schools. You can also read how <a href="/workshops/bottle-lamp-art">Bottle Lamp Art</a> works step by step. For nine more festive craft ideas, including painted caps, totes, tealight jars and fridge magnets, see our <a href="/blog/christmas-craft-workshop-ideas-delhi-ncr">Christmas craft workshop ideas</a>.</p>
      <h2>How to Book for Christmas</h2>
      <p>Kraftykinni recommends a minimum of 7 days' advance notice for all bookings, and 2 to 3 weeks for dates close to Christmas because December calendars fill quickly.</p>
      <p>WhatsApp <strong>+91 9599622210</strong> with your location (Delhi, Gurgaon or Noida), group size, preferred date and format. We confirm within 24 hours.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What are good Christmas activity ideas for an office in Delhi NCR?</h3>
      <p>A guided art workshop works well for a year-end office celebration. Bottle Lamp Art, Glass Painting, Clay Art, Tote Bag Painting and MDF fridge magnets all give each person a finished piece to take home.</p>
      <h3>Can the workshop be themed for Christmas?</h3>
      <p>Yes. The formats can be given festive colours and motifs. Tell us the look you want when you enquire and we will plan the session around it.</p>
      <h3>How much does a Christmas art workshop cost?</h3>
      <p>Pricing is ₹800 per person for groups of 20–50, ₹700 for 50–100 and ₹600 for 100+, all materials included.</p>
      <h3>Can Kraftykinni run a Christmas workshop at a school?</h3>
      <p>Yes. Kraftykinni runs workshops at schools across Delhi, Gurgaon and Noida, with the facilitator bringing all materials and handling setup and cleanup.</p>
    `,
  },

  {
    path: '/blog/christmas-craft-workshop-ideas-delhi-ncr',
    title: "Christmas Craft Workshop Ideas Delhi NCR | Kraftykinni",
    description: "9 Christmas craft workshop ideas for Delhi NCR schools, offices and parties: caps, totes, magnets, jars and more. From ₹600/person, materials included.",
    h1: "9 Christmas Craft Workshop Ideas for Delhi NCR Schools, Offices and Parties",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "9 Christmas Craft Workshop Ideas for Delhi NCR Schools, Offices and Parties",
        'description': "9 Christmas craft workshop ideas for Delhi NCR schools, offices and parties: caps, totes, magnets, jars and more. From ₹600/person, materials included.",
        'url': 'https://kraftykinni.in/blog/christmas-craft-workshop-ideas-delhi-ncr',
        'datePublished': '2026-12-01',
        'dateModified': '2026-12-01',
        'image': ['https://cdn.kraftykinni.in/christmas-gnome-fridge-magnet-painting-workshop-delhi-kraftykinni.webp'],
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'jobTitle': 'Fevicryl Certified Artist', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/christmas-craft-workshop-ideas-delhi-ncr' },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        'mainEntity': [
          { '@type': 'Question', 'name': "What are good Christmas craft activities for kids in Delhi NCR?", 'acceptedAnswer': { '@type': 'Answer', 'text': "Fridge magnets, ornaments and mini canvases suit children well because the pieces are small and finish within a session. Kraftykinni has run fridge magnet sessions for children aged 4 to 7, and runs all workshops for schools and parties in Delhi, Gurgaon and Noida." } },
          { '@type': 'Question', 'name': "What Christmas workshop ideas work for an office team?", 'acceptedAnswer': { '@type': 'Answer', 'text': "Cap painting, tote bag painting and canvas pouch painting work well for offices because participants use the finished piece after the event. Logos or event themes can be pre-printed on caps and totes before the session." } },
          { '@type': 'Question', 'name': "How much does a Christmas craft workshop cost in Delhi NCR?", 'acceptedAnswer': { '@type': 'Answer', 'text': "Kraftykinni charges ₹800 per person for groups of 20 to 50, ₹700 for 50 to 100 and ₹600 for 100 or more, with all materials included." } },
          { '@type': 'Question', 'name': "How early should I book a Christmas workshop?", 'acceptedAnswer': { '@type': 'Answer', 'text': "Book at least 7 days ahead, and 2 to 3 weeks ahead for dates close to Christmas, which falls on Friday 25 December in 2026. A 50% deposit confirms the date." } },
          { '@type': 'Question', 'name': "Do participants need art experience for a Christmas craft workshop?", 'acceptedAnswer': { '@type': 'Answer', 'text': "No. Stencils are available for guided designs, and the facilitator helps anyone who prefers to paint freehand." } },
          { '@type': 'Question', 'name': "How long does a Christmas craft workshop take?", 'acceptedAnswer': { '@type': 'Answer', 'text': "Sessions run 1.5 to 2 hours. Fabric paint dries within 15 to 20 minutes, so fabric pieces such as caps, totes and pouches are ready to take home by the end of the session." } },
          { '@type': 'Question', 'name': "Can Kraftykinni run a Christmas workshop at a school, office or home?", 'acceptedAnswer': { '@type': 'Answer', 'text': "Yes. The facilitator travels to your venue in Delhi, Gurgaon or Noida, brings all materials, runs the session and handles setup and cleanup." } },
          { '@type': 'Question', 'name': "Can the designs be personalised with names or a company logo?", 'acceptedAnswer': { '@type': 'Answer', 'text': "Yes. Names can be added to pieces such as fridge magnets, and company logos or event branding can be pre-printed on caps and tote bags before the session." } }
        ],
      },
    ],
    bodyContent: `<h1>9 Christmas Craft Workshop Ideas for Delhi NCR Schools, Offices and Parties</h1>
      <p>Christmas Day falls on Friday 25 December in 2026, which leaves schools, offices and families a little under four weeks to plan something beyond food and music. Kraftykinni's Christmas craft workshops in Delhi NCR give every participant a festive piece to make and take home: painted caps, tote bags, canvas pouches, fridge magnets, tealight jars and more. <a href="/about">Shramita Govil</a>, a Fevicryl Certified Artist, brings all materials and runs the session at your venue in Delhi, Gurgaon or Noida.</p>
      <p>This guide covers nine Christmas craft ideas, what each one involves, which groups it suits and what it costs. Pricing starts at ₹600 per person with all materials included.</p>
      <h2>Which Christmas Craft Suits Which Group?</h2>
      <p>Use these pairings as a starting point. Any craft can be adapted to a different group, so message us if your group does not fit neatly into one line.</p>
      <ul><li><strong>Younger children (ages 4 to 7):</strong> fridge magnets. Kraftykinni has run magnet sessions for this age group.</li><li><strong>Older children and teens:</strong> mini canvases, jar painting and candle decoration, which reward more detailed work.</li><li><strong>Office teams and year-end parties:</strong> caps, tote bags and canvas pouches, which people keep using after the event.</li><li><strong>School classes:</strong> fridge magnets, ornaments or mini canvases, small pieces that fit a single class period.</li><li><strong>Family and private gatherings:</strong> candle decoration, jar painting and handkerchiefs, which double as gifts.</li></ul>
      <h2>1. Christmas Fridge Magnet Painting</h2>
      <p>Each participant paints a small square magnet with a festive character, "Merry Christmas" lettering and a name. The magnets pictured show a gnome in a Santa-style hat, dotted snow, snowflakes and a small flower with leaves.</p>
      <p>Magnets suit tight schedules because the pieces are small. The <a href="/workshops/mdf-fridge-magnet">MDF Fridge Magnet workshop</a> can be completed in as little as one hour for a simpler design, and a name on each magnet makes it easy to hand out as a class keepsake or return gift.</p>
      <ul><li><strong>You make:</strong> a set of two to three painted fridge magnets</li><li><strong>Best for:</strong> school classes, children's parties and short office sessions</li></ul>
      <figure><img src="https://cdn.kraftykinni.in/christmas-gnome-fridge-magnet-painting-workshop-delhi-kraftykinni.webp" alt="Christmas gnome fridge magnets with Merry Christmas lettering, names and snowflake details by Kraftykinni, Delhi NCR" width="717" height="880" loading="lazy" /><figcaption>Christmas gnome fridge magnets personalised with names.</figcaption></figure>
      <h2>2. Christmas Cap Painting</h2>
      <p>Participants paint a plain cotton cap with fabric colours and fine brushes. Christmas motifs that translate well to a cap include a Santa hat, a checked bow, snowflakes and small hearts, as in the design idea shown.</p>
      <p>The <a href="/workshops/cap-painting">Cap Painting workshop</a> runs 1.5 to 2 hours. Fabric paint dries within 15 to 20 minutes, so the cap is wearable before the session ends. Offices can pre-print a logo or event theme on the caps, and participants then add their own painted designs.</p>
      <ul><li><strong>You make:</strong> a hand-painted cotton cap</li><li><strong>Best for:</strong> office year-end events, college fests and gifting sessions</li></ul>
      <figure><img src="https://cdn.kraftykinni.in/christmas-cap-painting-workshop-delhi-ncr-kraftykinni.webp" alt="Christmas cap painting design idea: white cap with a Santa hat, red checked bow and snowflakes" width="736" height="736" loading="lazy" /><figcaption>Design idea: a Santa hat, checked bow and snowflakes on a white cap.</figcaption></figure>
      <h2>3. Christmas Tote Bag Painting</h2>
      <p>Each person paints a cotton tote with fabric colours and stencils. A simple layout works best for first-time painters. The design idea shown uses reindeer antlers, a red nose and "Merry Christmas" lettering, so the lettering carries the design and the rest is two simple shapes.</p>
      <p>The <a href="/workshops/tote-bag-painting">Tote Bag Painting workshop</a> suits year-end parties because the finished bag is reusable. Stencils are available for anyone who prefers a guided design.</p>
      <ul><li><strong>You make:</strong> a hand-painted cotton tote bag</li><li><strong>Best for:</strong> office teams, school events and gifting</li></ul>
      <figure><img src="https://cdn.kraftykinni.in/christmas-tote-bag-painting-workshop-delhi-ncr-kraftykinni.webp" alt="Christmas tote bag painting design idea: reindeer antlers, red nose and Merry Christmas lettering on a cotton tote" width="736" height="1104" loading="lazy" /><figcaption>Design idea: reindeer antlers, a red nose and festive lettering.</figcaption></figure>
      <p>For younger children, a ready-printed outline to colour in is another option. The design idea shown is a tote with a Santa and gift outline and a "hohoho" line, filled in with a small set of paints and a brush.</p>
      <figure><img src="https://cdn.kraftykinni.in/christmas-santa-tote-bag-painting-kit-delhi-ncr-kraftykinni.webp" alt="Christmas tote bag design idea: Santa and gift outline to colour in, shown with a small paint set and brush" width="502" height="627" loading="lazy" /><figcaption>Design idea: a Santa outline tote to colour in, with paints and a brush.</figcaption></figure>
      <h2>4. Christmas Canvas Pouch Painting</h2>
      <p>A canvas pouch is compact, so the activity rewards neat, detailed work. The six layouts in the design idea shown follow one formula: "Merry Christmas" lettering in two colours plus a single festive motif, such as a Santa hat, antlers, a tree or holly.</p>
      <p>The <a href="/workshops/canvas-pouch">Canvas Pouch Painting workshop</a> uses fabric paints, fine brushes and stencils. The finished pouch works for stationery, makeup or small accessories.</p>
      <ul><li><strong>You make:</strong> a hand-painted canvas pouch</li><li><strong>Best for:</strong> corporate gifting, school sessions and small private parties</li></ul>
      <figure><img src="https://cdn.kraftykinni.in/christmas-canvas-pouch-painting-workshop-delhi-ncr-kraftykinni.webp" alt="Six Christmas canvas pouch painting design ideas with Merry Christmas lettering, Santa hats, antlers, a tree and holly" width="736" height="980" loading="lazy" /><figcaption>Design ideas: six Merry Christmas lettering layouts for a pouch.</figcaption></figure>
      <h2>5. Christmas Mini Canvas Painting</h2>
      <p>Small canvases suit a quieter, more concentrated session. The design idea shown puts a snowman face on each canvas, varied by background (a night sky with snow dots, deep red with gold dots and a star) and by hat, scarf and nose. Simple shapes, mostly a white circle plus a few details, keep it approachable for beginners.</p>
      <p>Because each canvas is small, a group can paint different characters and display them together. If your group leans towards adults, see our guide to a <a href="/blog/painting-workshop-for-adults-delhi-ncr-groups">painting workshop for adults in Delhi NCR</a>.</p>
      <ul><li><strong>You make:</strong> a small painted canvas with a Christmas character</li><li><strong>Best for:</strong> older children, adult hobbyists and family gatherings</li></ul>
      <figure><img src="https://cdn.kraftykinni.in/christmas-mini-canvas-painting-workshop-delhi-ncr-kraftykinni.webp" alt="Christmas mini canvas painting design idea: three snowman faces painted on small canvases displayed on tabletop easels" width="736" height="552" loading="lazy" /><figcaption>Design idea: three snowman faces on mini canvases.</figcaption></figure>
      <h2>6. Christmas Jar Painting With a Tealight</h2>
      <p>Participants paint a small glass jar into a winter scene: white snowy hills along the base, tiny pine trees and a scatter of snow dots. A tealight placed inside lights the scene from within, much like a snow globe.</p>
      <p>The method draws on the <a href="/workshops/glass-painting">Glass Painting workshop</a>, which uses outliner pens for fine lines and glass paints for fills.</p>
      <ul><li><strong>You make:</strong> a hand-painted glass jar with a snowy tree scene</li><li><strong>Best for:</strong> older children, teens and adults, and as a gift</li></ul>
      <figure><img src="https://cdn.kraftykinni.in/christmas-jar-painting-tealight-workshop-delhi-ncr-kraftykinni.webp" alt="Christmas jar painting design idea: glass jar painted with snowy hills and pine trees holding a lit tealight" width="736" height="981" loading="lazy" /><figcaption>Design idea: snowy hills and pine trees on a glass jar.</figcaption></figure>
      <h2>7. Christmas Candle Decoration</h2>
      <p>Plain white candles are the base. Participants decorate them with acrylic colours and fine brushes, adding small hand-painted motifs. Festive options include Christmas trees, stars, berries, cherries, flowers and scattered dots. The example shown is a row of white taper candles, each with a different pattern, so no two look alike.</p>
      <p>Decorated candles make a table centrepiece or a gift. If you want a Christmas-only palette of red, green and gold, tell us when you enquire and we will plan the colours around it.</p>
      <ul><li><strong>You make:</strong> hand-painted candles, decorated with acrylic colours</li><li><strong>Best for:</strong> family and private gatherings, friends' get-togethers and gifting</li></ul>
      <figure><img src="https://cdn.kraftykinni.in/christmas-candle-painting-workshop-delhi-ncr-kraftykinni.webp" alt="Christmas candle decoration design idea: white taper candles hand-painted with cherries, trees, flowers and dots" width="1074" height="1317" loading="lazy" /><figcaption>Design idea: white taper candles painted with trees, cherries, flowers and dots.</figcaption></figure>
      <h2>8. Christmas Handkerchief Painting and Customising</h2>
      <p>A plain white cotton handkerchief becomes a gift when it carries a hand-painted holly sprig or a name. The design idea shown is a set of hand-painted floral handkerchiefs, each a single sprig or bloom. The same single-motif approach suits holly leaves with red berries, with a name added in red or green.</p>
      <p>Because each handkerchief carries one simple motif, it suits beginners and works as a gift for family or colleagues.</p>
      <ul><li><strong>You make:</strong> a hand-painted or name-customised handkerchief</li><li><strong>Best for:</strong> family gifting, office gift exchanges and private gatherings</li></ul>
      <figure><img src="https://cdn.kraftykinni.in/christmas-handkerchief-painting-workshop-delhi-ncr-kraftykinni.webp" alt="Hand-painted floral handkerchiefs shown as a design idea for Christmas handkerchief painting with holly and names" width="736" height="981" loading="lazy" /><figcaption>Design idea: single-motif hand-painted handkerchiefs.</figcaption></figure>
      <p>Names work well too. The example shown pairs a holly sprig with a name in red on a white handkerchief; in the workshop the name is painted with fabric colours.</p>
      <figure><img src="https://cdn.kraftykinni.in/christmas-name-handkerchief-customisation-delhi-ncr-kraftykinni.webp" alt="Christmas handkerchief design idea: white handkerchief with a green holly sprig, red berries and a name in red" width="736" height="736" loading="lazy" /><figcaption>Design idea: a holly sprig with a name on a white handkerchief.</figcaption></figure>
      <h2>9. Christmas Ornament Making</h2>
      <p>Round ornaments with character faces suit a tree or a classroom display. The design idea shown has Santa, a snowman, an elf, a reindeer, a penguin and a polar bear, each tied with a ribbon. Every face is built from a few simple shapes, so children can repeat the method and give each character their own look.</p>
      <p>Each child can make a few characters to hang at home or give to relatives.</p>
      <ul><li><strong>You make:</strong> a set of round character ornaments tied with ribbon</li><li><strong>Best for:</strong> school classes, children's parties and family gatherings</li></ul>
      <figure><img src="https://cdn.kraftykinni.in/christmas-ornament-making-workshop-delhi-ncr-kraftykinni.webp" alt="Christmas ornament making design idea: round ornaments with Santa, snowman, elf, reindeer, penguin and polar bear faces tied with ribbon" width="736" height="864" loading="lazy" /><figcaption>Design idea: round character ornaments tied with ribbon.</figcaption></figure>
      <h2>How Long Do Christmas Craft Workshops Take and What Do They Cost?</h2>
      <p>Kraftykinni sessions run 1.5 to 2 hours, and simpler designs such as fridge magnets can be shorter. Pricing is ₹800 per person for groups of 20 to 50, ₹700 for 50 to 100 and ₹600 for 100 or more, with all materials included. Groups run from 20 to 200+ participants, and there is no extra venue or logistics charge because the facilitator travels to you.</p>
      <p>For office bookings see our <a href="/corporate-art-workshops">corporate art workshops</a> page, for classes see <a href="/school-art-workshops">school art workshops</a>, and for birthdays and family gatherings see <a href="/private-art-workshops">private art workshops</a>. For a shorter overview aimed at offices and schools, read our <a href="/blog/christmas-art-workshop-corporate-schools-delhi-ncr">Christmas art workshop ideas</a>.</p>
      <h2>How to Book a Christmas Craft Workshop in Delhi, Gurgaon or Noida</h2>
      <p>Book at least 7 days ahead, and 2 to 3 weeks ahead for dates close to 25 December, because December calendars fill quickly. A 50% deposit confirms your date.</p>
      <p>WhatsApp <strong>+91 9599622210</strong> with your location (<a href="/workshops-in-delhi">Delhi</a>, <a href="/workshops-in-gurgaon">Gurgaon</a> or <a href="/workshops-in-noida">Noida</a>), group size, preferred date and the craft you have in mind. We confirm within 24 hours.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What are good Christmas craft activities for kids in Delhi NCR?</h3>
      <p>Fridge magnets, ornaments and mini canvases suit children well because the pieces are small and finish within a session. Kraftykinni has run fridge magnet sessions for children aged 4 to 7, and runs all workshops for schools and parties in Delhi, Gurgaon and Noida.</p>
      <h3>What Christmas workshop ideas work for an office team?</h3>
      <p>Cap painting, tote bag painting and canvas pouch painting work well for offices because participants use the finished piece after the event. Logos or event themes can be pre-printed on caps and totes before the session.</p>
      <h3>How much does a Christmas craft workshop cost in Delhi NCR?</h3>
      <p>Kraftykinni charges ₹800 per person for groups of 20 to 50, ₹700 for 50 to 100 and ₹600 for 100 or more, with all materials included.</p>
      <h3>How early should I book a Christmas workshop?</h3>
      <p>Book at least 7 days ahead, and 2 to 3 weeks ahead for dates close to Christmas, which falls on Friday 25 December in 2026. A 50% deposit confirms the date.</p>
      <h3>Do participants need art experience for a Christmas craft workshop?</h3>
      <p>No. Stencils are available for guided designs, and the facilitator helps anyone who prefers to paint freehand.</p>
      <h3>How long does a Christmas craft workshop take?</h3>
      <p>Sessions run 1.5 to 2 hours. Fabric paint dries within 15 to 20 minutes, so fabric pieces such as caps, totes and pouches are ready to take home by the end of the session.</p>
      <h3>Can Kraftykinni run a Christmas workshop at a school, office or home?</h3>
      <p>Yes. The facilitator travels to your venue in Delhi, Gurgaon or Noida, brings all materials, runs the session and handles setup and cleanup.</p>
      <h3>Can the designs be personalised with names or a company logo?</h3>
      <p>Yes. Names can be added to pieces such as fridge magnets, and company logos or event branding can be pre-printed on caps and tote bags before the session.</p>
    `,
  },

  {
    path: '/blog/lohri-celebration-art-workshop-corporate-delhi-ncr',
    title: "Lohri Art Workshop for Offices Delhi NCR | Kraftykinni",
    description: "Lohri celebration ideas for Delhi NCR offices: diya painting, mandala art, block printing and tie & dye. From ₹600/person, materials included.",
    h1: "Lohri Celebration Ideas: Art Workshops for Offices in Delhi NCR",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Lohri Celebration Ideas: Art Workshops for Offices in Delhi NCR",
        'description': "Lohri celebration ideas for Delhi NCR offices: diya painting, mandala art, block printing and tie & dye. From ₹600/person, materials included.",
        'url': 'https://kraftykinni.in/blog/lohri-celebration-art-workshop-corporate-delhi-ncr',
        'datePublished': '2026-12-18',
        'dateModified': '2026-12-18',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/lohri-celebration-art-workshop-corporate-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Lohri Celebration Ideas: Art Workshops for Offices in Delhi NCR</h1>
      <p>Lohri is celebrated on 13 January, and in 2027 it falls on a Wednesday. It is a harvest festival marked by bonfires, music and shared food, and many offices in Delhi NCR mark it with a team lunch or a small gathering. A guided art workshop adds an activity where everyone takes part rather than only watching or eating.</p>
      <p>Kraftykinni sets up at your office across Delhi, Gurgaon and Noida, so an indoor session works even when January mornings are cold.</p>
      <h2>Why an Art Workshop Works for Lohri</h2>
      <p>Lohri celebrations at work usually centre on food and conversation. A workshop gives teams a shared task, and because every format is designed for beginners, colleagues at every level can join in. Sessions are led by <a href="/about">Shramita Govil</a>, a Fevicryl Certified Artist, and each participant takes their finished piece home.</p>
      <p>It also works in a short window: formats run from 1.5 to 2 hours, so the session fits into a half-day celebration.</p>
      <h2>Workshop Formats That Suit Lohri</h2>
      <p>These formats come from the regular Kraftykinni workshop menu. All materials are included.</p>
      <ul><li>Diya Painting using the Clay Art technique: hand-painted clay diyas with acrylic colours</li><li>Mandala Art: a colourful symmetric mandala on canvas or paper (1.5–2 hours)</li><li>Block Printing: a block-printed fabric item such as a tote bag or dupatta (1.5–2 hours)</li><li>Tie & Dye: a one-of-a-kind tie-dye fabric item (1.5–2 hours)</li></ul>
      <h2>Pricing and Group Sizes</h2>
      <p>Pricing is ₹800 per person for groups of 20–50, ₹700 for 50–100 and ₹600 for 100+, all materials included, with no extra venue or logistics charge because the facilitator travels to you. Groups run from 20 to 200+ employees.</p>
      <p>See the <a href="/corporate-art-workshops">corporate art workshops</a> page for how an office booking works, or the <a href="/workshops/mandala-art">Mandala Art</a> and <a href="/workshops/block-printing">Block Printing</a> pages for two popular formats.</p>
      <h2>How to Book for Lohri</h2>
      <p>Kraftykinni recommends a minimum of 7 days' advance notice for all bookings, and 2 to 3 weeks for dates close to a festival. Bookings made before the winter break give you the widest choice of dates.</p>
      <p>WhatsApp <strong>+91 9599622210</strong> with your location (Delhi, Gurgaon or Noida), group size, preferred date and format. We confirm within 24 hours.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What are good Lohri activity ideas for an office in Delhi NCR?</h3>
      <p>A guided art workshop is a good fit. Diya Painting, Mandala Art, Block Printing and Tie & Dye are all beginner-friendly, and every employee takes home a finished piece.</p>
      <h3>How long does a Lohri art workshop take?</h3>
      <p>Most formats run 1.5 to 2 hours, so a session fits into a half-day celebration.</p>
      <h3>How much does a corporate Lohri workshop cost?</h3>
      <p>Pricing is ₹800 per person for groups of 20–50, ₹700 for 50–100 and ₹600 for 100+, all materials included.</p>
      <h3>Can the workshop be held at our office?</h3>
      <p>Yes. Kraftykinni travels to your office across Delhi, Gurgaon and Noida and handles setup and cleanup on site.</p>
    `,
  },

  {
    path: '/blog/republic-day-art-workshop-schools-delhi-ncr',
    title: "Republic Day Art Workshop Delhi NCR Schools | Kraftykinni",
    description: "Republic Day art workshop ideas for Delhi NCR schools: tricolour bottle art, tote bags, canvas pouches and rock painting. From ₹600/student.",
    h1: "Republic Day Art Workshop Ideas for Schools in Delhi NCR",
    schemas: [
      {
        '@context': 'https://schema.org',
        '@type': 'BlogPosting',
        'headline': "Republic Day Art Workshop Ideas for Schools in Delhi NCR",
        'description': "Republic Day art workshop ideas for Delhi NCR schools: tricolour bottle art, tote bags, canvas pouches and rock painting. From ₹600/student.",
        'url': 'https://kraftykinni.in/blog/republic-day-art-workshop-schools-delhi-ncr',
        'datePublished': '2027-01-02',
        'dateModified': '2027-01-02',
        'author': { '@type': 'Person', 'name': 'Shramita Govil', 'url': 'https://kraftykinni.in/about' },
        'publisher': { '@type': 'Organization', 'name': 'Kraftykinni', 'url': 'https://kraftykinni.in', 'logo': { '@type': 'ImageObject', 'url': 'https://cdn.kraftykinni.in/logo.jpeg' } },
        'mainEntityOfPage': { '@type': 'WebPage', '@id': 'https://kraftykinni.in/blog/republic-day-art-workshop-schools-delhi-ncr' },
      },
    ],
    bodyContent: `<h1>Republic Day Art Workshop Ideas for Schools in Delhi NCR</h1>
      <p>Republic Day is on 26 January, and in 2027 it falls on a Tuesday. Schools usually mark it with a flag hoisting, songs and speeches. A guided art workshop adds an activity where every student makes something to take home.</p>
      <p>Kraftykinni runs these sessions at schools across Delhi, Gurgaon and Noida. The facilitator brings all materials, sets up, runs the session and handles cleanup.</p>
      <h2>Why an Art Workshop Works for Republic Day</h2>
      <p>Republic Day programmes are often something students watch or perform in. An art workshop lets every student take part by making their own piece. Sessions are guided step by step by <a href="/about">Shramita Govil</a>, a Fevicryl Certified Artist, and are designed for beginners.</p>
      <p>If you ran a tricolour activity for Independence Day, our <a href="/blog/independence-day-bottle-art-workshop-delhi-ncr">Independence Day bottle art guide</a> shows the formats that carry over to 26 January.</p>
      <h2>Workshop Formats That Suit Republic Day</h2>
      <p>These formats come from the regular Kraftykinni workshop menu. Each can be given a tricolour or patriotic theme, so mention the look you want when you enquire.</p>
      <ul><li>Bottle Art: a hand-painted bottle in tricolour or monument-mural designs, adapted from Bottle Lamp Art</li><li>Tote Bag Painting: a hand-painted cotton tote (1.5–2 hours)</li><li>Canvas Pouch: a personalised hand-painted pouch (1.5–2 hours)</li><li>Rock Painting: one or more painted stones (1–1.5 hours), the shortest format</li></ul>
      <h2>Pricing and Group Sizes</h2>
      <p>School sessions cost ₹800 per person for groups of 20–50, ₹700 for 50–100 and ₹600 for 100+, all materials included, with no extra venue or logistics charge because the facilitator travels to you. Groups run from 20 to 200+ students, and our team can coordinate batch size and timing with your school.</p>
      <p>See the <a href="/school-art-workshops">school art workshops</a> page for how a school booking works, or the <a href="/workshops/bottle-lamp-art">Bottle Lamp Art</a> page for the base format behind our bottle art.</p>
      <h2>How to Book for Republic Day</h2>
      <p>Kraftykinni recommends a minimum of 7 days' advance notice for all bookings, and 2 to 3 weeks for dates close to a major occasion because of seasonal demand. Schools reopening after the winter break should book early.</p>
      <p>WhatsApp <strong>+91 9599622210</strong> with your location (Delhi, Gurgaon or Noida), group size, preferred date and format. We confirm within 24 hours.</p>
      <h2>Frequently Asked Questions</h2>
      <h3>What art activity works best for Republic Day in a school?</h3>
      <p>Tricolour bottle art, tote bag painting, canvas pouches and rock painting all let every student finish a piece to take home. Rock Painting is the shortest format at 1 to 1.5 hours.</p>
      <h3>How much does a Republic Day art workshop cost for a school?</h3>
      <p>School workshops cost ₹800 per student for groups of 20–50, ₹700 for 50–100 and ₹600 for 100+, all materials included.</p>
      <h3>Do students need any art experience?</h3>
      <p>No. Every session is designed for beginners and guided step by step by Shramita Govil, a Fevicryl Certified Artist.</p>
      <h3>How early should a school book a Republic Day workshop?</h3>
      <p>Kraftykinni needs a minimum of 7 days' notice, and recommends 2 to 3 weeks for dates close to 26 January because of seasonal demand.</p>
    `,
  },
];

// ─── Internal links mirrored into the plain-HTML copy (Block 4) ───────────────
// Keep in sync with the React pages: WorkshopDetailPage.tsx (related workshops),
// BlogPostPage.tsx (related workshop) and LocationPage/Corporate/Private pages.
function relatedWorkshopsFor(id) {
  const ids = Object.keys(WORKSHOPS_DATA);
  const idx = ids.indexOf(id);
  if (idx === -1) return [];
  const rotated = [...ids.slice(idx + 1), ...ids.slice(0, idx)];
  const sameCategory = rotated.filter((x) => WORKSHOPS_DATA[x].category === WORKSHOPS_DATA[id].category).slice(0, 2);
  const others = rotated.filter((x) => !sameCategory.includes(x)).slice(0, 2);
  return [...sameCategory, ...others];
}

const BIRTHDAY_LINK = ['/blog/art-workshop-ideas-birthday-party-delhi-ncr', 'Art workshop ideas for birthday parties in Delhi NCR'];
const KIDS_BIRTHDAY_LINK = ['/blog/kids-birthday-party-art-workshop-delhi-noida', "Kids' birthday art workshops in Delhi NCR: 3 real parties"];
const EE_GURGAON_LINK = ['/employee-engagement-activities-gurgaon', 'Employee engagement activities in Gurgaon'];
const EE_NOIDA_LINK = ['/employee-engagement-activities-noida', 'Employee engagement activities in Noida'];
const EXTRA_INTERNAL_LINKS = {
  '/workshops-in-delhi':   { heading: 'Related reading', links: [BIRTHDAY_LINK, EE_GURGAON_LINK, EE_NOIDA_LINK] },
  '/workshops-in-gurgaon': { heading: 'Related reading', links: [['/blog/live-block-printing-jaquar-event-gurgaon', 'Case study: live block printing at Jaquar Group, Gurgaon'], BIRTHDAY_LINK, EE_GURGAON_LINK] },
  '/workshops-in-noida':   { heading: 'Related reading', links: [BIRTHDAY_LINK, EE_NOIDA_LINK] },
  '/corporate-art-workshops': { heading: 'Employee engagement by city', links: [EE_GURGAON_LINK, EE_NOIDA_LINK] },
  '/private-art-workshops':   { heading: 'Planning a birthday party?', links: [BIRTHDAY_LINK, KIDS_BIRTHDAY_LINK] },
};
const linkListHtml = (links) => `<ul>${links.map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('')}</ul>`;

function internalLinksHtmlFor(routePath) {
  const wm = routePath.match(/^\/workshops\/(.+)$/);
  if (wm && WORKSHOPS_DATA[wm[1]]) {
    const rel = relatedWorkshopsFor(wm[1]);
    if (!rel.length) return '';
    const study = wm[1] === 'block-printing' ? '<p><a href="/blog/live-block-printing-jaquar-event-gurgaon">Case study: live block printing at Jaquar Group, Gurgaon</a></p>' : '';
    return study + `<h2>Related Workshops</h2>${linkListHtml(rel.map((x) => [`/workshops/${x}`, WORKSHOPS_DATA[x].title]))}`;
  }
  const bm = routePath.match(/^\/blog\/(.+)$/);
  if (bm) {
    const post = BLOG_POSTS.find((x) => x.slug === bm[1]);
    if (post?.relatedWorkshop && WORKSHOPS_DATA[post.relatedWorkshop]) {
      return `<p><strong>Related workshop:</strong> <a href="/workshops/${post.relatedWorkshop}">${WORKSHOPS_DATA[post.relatedWorkshop].title}</a></p>`;
    }
    return '';
  }
  const extra = EXTRA_INTERNAL_LINKS[routePath];
  return extra ? `<h2>${extra.heading}</h2>${linkListHtml(extra.links)}` : '';
}

// Drop routes for blog posts that are not published yet, and make every blog
// BlogPosting schema use the post's real dateModified (updatedDate/publishDate
// from blogPosts.ts) instead of a hand-typed date.
const routes = allRoutes
  .filter((r) => !(r.path.startsWith('/blog/') && UNPUBLISHED_SLUGS.has(r.path.slice('/blog/'.length))))
  .map((r) => {
    if (r.path.startsWith('/blog/') && Array.isArray(r.schemas)) {
      for (const s of r.schemas) {
        if (s['@type'] === 'BlogPosting') s['dateModified'] = lastModFor(r.path);
      }
    }
    const extraLinks = internalLinksHtmlFor(r.path);
    if (extraLinks && typeof r.bodyContent === 'string') {
      r.bodyContent = `${r.bodyContent}\n      ${extraLinks}`;
    }
    return r;
  });

// ─── Markdown twins (Markdown Negotiation for AI agents) ────────────────────
// Every prerendered route also gets a flat-file Markdown twin at the same
// path with a .md extension (homepage → index.md). A Cloudflare Worker in
// front of GitHub Pages (see docs/cloudflare-agent-readiness-worker.js) serves
// this twin instead of the .html file when a request's Accept header prefers
// text/markdown — this is what agents/crawlers actually parse most cleanly.

function stripTags(str) {
  return String(str)
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function htmlToMarkdown(html) {
  if (!html) return '';
  let md = html;
  md = md.replace(/<nav[\s\S]*?<\/nav>/g, '');
  md = md.replace(/<footer[\s\S]*?<\/footer>/g, '');
  md = md.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/g, (_, t) => `\n# ${stripTags(t)}\n`);
  md = md.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/g, (_, t) => `\n## ${stripTags(t)}\n`);
  md = md.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/g, (_, t) => `\n### ${stripTags(t)}\n`);
  md = md.replace(/<h4[^>]*>([\s\S]*?)<\/h4>/g, (_, t) => `\n#### ${stripTags(t)}\n`);
  md = md.replace(/<a\s+[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g, (_, href, text) => {
    const url = href.startsWith('http') ? href : `https://kraftykinni.in${href}`;
    return `[${stripTags(text)}](${url})`;
  });
  md = md.replace(/<strong[^>]*>([\s\S]*?)<\/strong>/g, (_, t) => `**${stripTags(t)}**`);
  md = md.replace(/<b>([\s\S]*?)<\/b>/g, (_, t) => `**${stripTags(t)}**`);
  md = md.replace(/<em[^>]*>([\s\S]*?)<\/em>/g, (_, t) => `*${stripTags(t)}*`);
  md = md.replace(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/g, (_, t) => `\n> ${stripTags(t)}\n`);
  md = md.replace(/<li[^>]*>([\s\S]*?)<\/li>/g, (_, t) => `- ${stripTags(t)}\n`);
  md = md.replace(/<\/?(ul|ol)[^>]*>/g, '\n');
  md = md.replace(/<time[^>]*>([\s\S]*?)<\/time>/g, (_, t) => stripTags(t));
  md = md.replace(/<p[^>]*>([\s\S]*?)<\/p>/g, (_, t) => `\n${stripTags(t)}\n`);
  md = stripTags(md);
  md = md.replace(/\n{3,}/g, '\n\n').trim();
  return md;
}

// Site-wide "more pages" list, built once from the real routes array so it
// always matches whatever pages actually exist — no separate list to drift.
const NAV_MD = routes
  .map((r) => `- [${r.title.split(' | ')[0]}](https://kraftykinni.in${r.path})`)
  .join('\n');

function buildMarkdownDoc(route) {
  const canonical = `https://kraftykinni.in${route.path}`;
  const bodyMd = htmlToMarkdown(route.bodyContent) || `# ${route.h1 || route.title}`;
  return `---
title: ${route.title}
description: ${route.description}
canonical: ${canonical}
last_updated: ${lastModFor(route.path)}
---

${bodyMd}

---

**Contact:** kraftykinni@gmail.com | +91 9599622210
**Service area:** Delhi, Gurgaon, Noida and pan-India (materials shipped)
**Pricing:** ₹600–₹800 per person, all materials included

## More pages on this site
${NAV_MD}
`;
}

// ─── HTML injection helper ────────────────────────────────────────────────────

// Same canonical social-profile list published in index.html's LocalBusiness
// sameAs — duplicated here (plain Node ESM can't import the .ts source of
// truth at src/data/siteConstants.ts) so every auto-generated schema below
// can link back to the same verified accounts.
const KRAFTYKINNI_SAME_AS = [
  'https://www.instagram.com/kraftykinni',
  'https://www.linkedin.com/in/kraftykinni/',
  'https://www.youtube.com/@kraftykinni',
  'https://in.pinterest.com/KraftyKinni/',
];

// Maps a route path to its breadcrumb label (+ optional parent path/name,
// defaulting to a direct Home > Page trail). Mirrors the BreadcrumbList
// already coded client-side in each page's <Helmet> (see src/pages/*.tsx),
// so non-JS crawlers see the same navigational trail as JS-rendering ones.
const BREADCRUMB_LABELS = {
  '/corporate-art-workshops': 'Corporate Art Workshops',
  '/school-art-workshops': 'School Workshops',
  '/private-art-workshops': 'Private Art Workshops',
  '/about': 'About',
  '/block-printing-guide': 'Block Printing Guide (PDF)',
  '/privacy-policy': 'Privacy Policy',
  '/terms-of-service': 'Terms of Service',
  '/blog': 'Blog',
  '/thank-you': 'Thank You',
  '/review': 'Write a Google Review',
  '/employee-engagement-activities-gurgaon': {
    name: 'Employee Engagement Activities Gurgaon',
    parentPath: '/corporate-art-workshops',
    parentName: 'Corporate Art Workshops',
  },
  '/employee-engagement-activities-noida': {
    name: 'Employee Engagement Activities Noida',
    parentPath: '/corporate-art-workshops',
    parentName: 'Corporate Art Workshops',
  },
  '/workshops-in-delhi': 'Art Workshops in Delhi',
  '/workshops-in-gurgaon': 'Art Workshops in Gurgaon',
  '/workshops-in-noida': 'Art Workshops in Noida',
};

function buildBreadcrumbSchema(route, workshopData) {
  const routePath = route.path;
  const listItem = (position, name, itemPath) => ({
    '@type': 'ListItem', position, name, item: `https://kraftykinni.in${itemPath}`,
  });

  if (routePath === '/') {
    return {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: [listItem(1, 'Home', '/')],
    };
  }

  const trail = [listItem(1, 'Home', '/')];

  if (routePath.startsWith('/workshops/')) {
    trail.push(listItem(2, 'Workshops', '/corporate-art-workshops'));
    trail.push(listItem(3, workshopData?.title || route.h1, routePath));
  } else if (routePath.startsWith('/blog/')) {
    trail.push(listItem(2, 'Blog', '/blog'));
    trail.push(listItem(3, route.h1 || route.title, routePath));
  } else {
    const entry = BREADCRUMB_LABELS[routePath];
    if (!entry) return null; // no defined trail for this route — skip rather than guess
    if (typeof entry === 'string') {
      trail.push(listItem(2, entry, routePath));
    } else {
      trail.push(listItem(2, entry.parentName, entry.parentPath));
      trail.push(listItem(3, entry.name, routePath));
    }
  }

  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: trail };
}

// ─── SEO length guard (replaces the old silent "..." truncation) ─────────────
// Titles must be <= 60 characters and meta descriptions <= 155 characters, as
// they will actually appear in <title> / <meta name="description">. Instead of
// cutting text off with "...", the build now fails and lists every offender so
// the copy gets rewritten properly.
const MAX_TITLE = 60;
const MAX_DESCRIPTION = 155;

// Short titles get a brand suffix (same rule injectMeta has always applied).
function pageTitleFor(title) {
  return title.length < 30 ? `${title} | Kraftykinni Art Workshops` : title;
}

function assertSeoLengths(routeList) {
  const offenders = [];
  for (const route of routeList) {
    const finalTitle = pageTitleFor(route.title);
    if (finalTitle.length > MAX_TITLE) {
      offenders.push({ path: route.path, field: 'title', length: finalTitle.length, max: MAX_TITLE, text: finalTitle });
    }
    if (route.description.length > MAX_DESCRIPTION) {
      offenders.push({ path: route.path, field: 'description', length: route.description.length, max: MAX_DESCRIPTION, text: route.description });
    }
  }
  if (offenders.length) {
    console.error(`\n❌  SEO length check failed: ${offenders.length} offender(s)\n`);
    for (const o of offenders) {
      console.error(`  ${o.path}\n    ${o.field}: ${o.length} chars (max ${o.max}, over by ${o.length - o.max})\n    "${o.text}"\n`);
    }
    process.exit(1);
  }
  console.log(`✅  SEO length check: 0 offenders across ${routeList.length} routes (titles <= ${MAX_TITLE}, descriptions <= ${MAX_DESCRIPTION}).\n`);
}

// Auto-parses an FAQPage schema straight out of a route's own visible
// bodyContent, so the schema can never drift out of sync with what a reader
// (or non-JS crawler) actually sees on the page. Handles both FAQ markup
// patterns used across routes: `<h3>Q</h3><p>A</p>` (corporate/school/
// private/location/employee-engagement pages) and `<details><summary>Q</summary><p>A</p></details>`
// (homepage). Returns [] when a page has no "Frequently Asked Questions" section.
function parseFaqFromBody(bodyContent) {
  if (!bodyContent) return [];
  const sectionMatch = bodyContent.match(/Frequently Asked Questions<\/h2>([\s\S]*?)(?:<h2|$)/);
  if (!sectionMatch) return [];
  const block = sectionMatch[1];
  const faqs = [];

  const h3Re = /<h3[^>]*>([\s\S]*?)<\/h3>\s*<p[^>]*>([\s\S]*?)<\/p>/g;
  let m;
  while ((m = h3Re.exec(block)) !== null) {
    faqs.push({ q: stripTags(m[1]), a: stripTags(m[2]) });
  }

  const detailsRe = /<summary[^>]*>([\s\S]*?)<\/summary>\s*<p[^>]*>([\s\S]*?)<\/p>/g;
  while ((m = detailsRe.exec(block)) !== null) {
    faqs.push({ q: stripTags(m[1]), a: stripTags(m[2]) });
  }

  return faqs;
}

function injectMeta(html, route) {
  const { path: routePath, title, description, h1, bodyContent, ogImage } = route;
  const canonical = `https://kraftykinni.in${routePath}`;
  const pageTitle = pageTitleFor(title);
  // No silent truncation any more: assertSeoLengths() (run before any file is
  // written) fails the build if a title is over 60 or a description is over 155
  // characters, so what is written here is always exactly what was authored.
  const boundedTitle = pageTitle;
  const boundedDescription = description;
  const workshopId = routePath.startsWith('/workshops/') ? routePath.split('/')[2] : null;
  const workshopData = workshopId ? WORKSHOPS_DATA[workshopId] : null;
  const generatedSchemas = [];

  if (routePath === '/') {
    generatedSchemas.push({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'Kraftykinni',
      url: 'https://kraftykinni.in/',
      potentialAction: {
        '@type': 'SearchAction',
        target: 'https://www.google.com/search?q=site%3Akraftykinni.in+{search_term_string}',
        'query-input': 'required name=search_term_string',
      },
    });
  }

  generatedSchemas.push({
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: boundedTitle,
    description: boundedDescription,
    url: canonical,
    dateModified: lastModFor(route.path),
    inLanguage: 'en-IN',
    isPartOf: { '@type': 'WebSite', name: 'Kraftykinni', url: 'https://kraftykinni.in/' },
  });

  if (workshopData?.faq?.length) {
    generatedSchemas.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: workshopData.faq.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      })),
    });
  }

  if (workshopData?.howToSteps?.length) {
    generatedSchemas.push({
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: `How to create ${title}`,
      description: `Step-by-step instructions for the ${title} at Kraftykinni.`,
      step: workshopData.howToSteps.map((step, index) => ({
        '@type': 'HowToStep',
        position: index + 1,
        name: step.name,
        text: step.text,
      })),
    });
  }

  // Auto-parsed FAQPage schema for any route whose bodyContent has a visible
  // "Frequently Asked Questions" section but wasn't already covered by the
  // workshopData-driven branch above. Single source of truth = the visible
  // HTML, so schema and displayed text can never drift apart. Fixes the
  // audit finding of FAQPage schema missing on corporate/school/private/
  // location/employee-engagement pages.
  if (!workshopData?.faq?.length) {
    const parsedFaq = parseFaqFromBody(bodyContent);
    if (parsedFaq.length) {
      generatedSchemas.push({
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: parsedFaq.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: { '@type': 'Answer', text: item.a },
        })),
      });
    }
  }

  // Breadcrumb trail — mirrors the client-side BreadcrumbList already coded
  // in each page's React <Helmet> (see src/pages/*.tsx) so non-JS crawlers
  // see the same navigational structure as JS-rendering ones.
  const breadcrumbSchema = buildBreadcrumbSchema(route, workshopData);
  if (breadcrumbSchema) generatedSchemas.push(breadcrumbSchema);

  // Article schema — gives every real content page citable-article metadata
  // (author, publisher, dates) for AI answer engines, unless it already ships
  // a more specific BlogPosting schema (blog posts) or is a noindex utility
  // page (/thank-you).
  if (!route.noindex && !(route.schemas || []).some((s) => s['@type'] === 'BlogPosting')) {
    generatedSchemas.push({
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: boundedTitle,
      description: boundedDescription,
      url: canonical,
      dateModified: lastModFor(route.path),
      inLanguage: 'en-IN',
      author: { '@type': 'Person', name: 'Shramita Govil', url: 'https://kraftykinni.in/about' },
      publisher: {
        '@type': 'Organization',
        name: 'Kraftykinni',
        url: 'https://kraftykinni.in',
        logo: { '@type': 'ImageObject', url: 'https://cdn.kraftykinni.in/logo.jpeg' },
        sameAs: KRAFTYKINNI_SAME_AS,
      },
      mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
      image: ogImage || 'https://cdn.kraftykinni.in/logo.jpeg',
    });
  }

  // Update meta tags
  // Strip ALL existing <title> tags (with or without attributes) — prevents duplicate title issue
  html = html.replace(/<title[^>]*>[^<]*<\/title>/g, '');
  // Remove non-standard <meta name="title"> — BingMaster counts it as a second title tag
  html = html.replace(/<meta name="title"[^>]*>/g, '');
  // Inject the page title with data-rh="true" so React-Helmet updates (not duplicates) it on hydration
  html = html.replace('</head>', `  <title data-rh="true">${boundedTitle}</title>\n  </head>`);
  // All injected meta tags carry data-rh="true" so React-Helmet replaces them on mount
  // rather than appending new tags alongside them (which causes the 2× description / canonical issue)
  // NOTE: index.html carries data-rh="true" as the first attribute on both tags,
  // so the old narrower patterns never matched.  These attribute-order-agnostic
  // regexes fix the canonical-mismatch and duplicate-description bugs.
  html = html.replace(/<meta\b[^>]*\bname="description"[^>]*>/, `<meta data-rh="true" name="description" content="${boundedDescription}">`);
  html = html.replace(/<link\b[^>]*\brel="canonical"[^>]*>/, `<link data-rh="true" rel="canonical" href="${canonical}" />`);
  // hreflang tags are self-referencing per page (see index.html comment) — keep
  // them in sync with canonical so every route points to itself, not home.
  html = html.replace(/<link rel="alternate" hreflang="en-in" href="[^"]*" \/>/, `<link rel="alternate" hreflang="en-in" href="${canonical}" />`);
  html = html.replace(/<link rel="alternate" hreflang="x-default" href="[^"]*" \/>/, `<link rel="alternate" hreflang="x-default" href="${canonical}" />`);
  html = html.replace(/<meta property="og:title" content="[^"]*">/, `<meta data-rh="true" property="og:title" content="${boundedTitle}">`);
  html = html.replace(/<meta property="og:description" content="[^"]*">/, `<meta data-rh="true" property="og:description" content="${boundedDescription}">`);
  html = html.replace(/<meta property="og:url" content="[^"]*">/, `<meta data-rh="true" property="og:url" content="${canonical}">`);
  html = html.replace(/<meta name="twitter:title" content="[^"]*">/, `<meta data-rh="true" name="twitter:title" content="${boundedTitle}">`);
  html = html.replace(/<meta name="twitter:description" content="[^"]*">/, `<meta data-rh="true" name="twitter:description" content="${boundedDescription}">`);

  // Override the default "index, follow" robots meta for routes that shouldn't
  // be indexed (currently just /thank-you — a post-form-submit page).
  if (route.noindex) {
    html = html.replace(/<meta name="robots" content="[^"]*">/, `<meta data-rh="true" name="robots" content="noindex, nofollow">`);
  }

  // Update og:image / twitter:image if route specifies a custom image
  if (ogImage) {
    html = html.replace(/<meta property="og:image" content="[^"]*">/, `<meta data-rh="true" property="og:image" content="${ogImage}">`);
    html = html.replace(/<meta property="og:image:width" content="[^"]*">/, `<meta data-rh="true" property="og:image:width" content="1200">`);
    html = html.replace(/<meta property="og:image:height" content="[^"]*">/, `<meta data-rh="true" property="og:image:height" content="630">`);
    html = html.replace(/<meta name="twitter:card" content="[^"]*">/, `<meta data-rh="true" name="twitter:card" content="summary_large_image">`);
    html = html.replace(/<meta name="twitter:image" content="[^"]*">/, `<meta data-rh="true" name="twitter:image" content="${ogImage}">`);
  }

  // Inject per-route JSON-LD schemas into <head>
  const schemas = [...generatedSchemas, ...(route.schemas || [])];
  if (schemas.length > 0) {
    const schemaScripts = schemas
      .map(s => `  <script type="application/ld+json">${JSON.stringify(s)}</script>`)
      .join('\n');
    html = html.replace('</head>', `${schemaScripts}\n  </head>`);
  }

  // Inject trailing-slash fix script into <head> (runs before React boots)
  html = html.replace('</head>', `  ${SLASH_FIX_SCRIPT}\n  </head>`);
  // Remove SSR-prerendered data-rh tags before React mounts — prevents duplicate
  // title / description / canonical tags for JS crawlers (Bing, Googlebot).
  html = html.replace('</head>', `  ${DATA_RH_CLEANUP_SCRIPT}\n  </head>`);

  // Build a real HTML shell inside #root. This is intentionally visible rather
  // than hidden or wrapped in noscript: crawlers that do not execute JavaScript
  // must receive meaningful page content before React replaces the shell.
  const staticShell = `
    <div style="font-family:sans-serif;max-width:900px;margin:40px auto;padding:0 20px;line-height:1.7;color:#333;">
      ${SITE_NAV_LINKS}
      <main>
        ${bodyContent || `<h1>${h1}</h1><p>Please enable JavaScript to view this page.</p>`}
      </main>
      ${siteFooterLinks(lastModFor(route.path))}
    </div>`;

  // Remove the original homepage shell from the base template and insert the
  // route-specific static content instead.
  html = html.replace(
    /<div id="root">[\s\S]*?<\/div>/,
    `<div id="root">${staticShell}</div>`
  );

  return html;
}

// ─── 1. Pre-render routes ────────────────────────────────────────────────────

assertSeoLengths(routes);

let created = 0;

for (const route of routes) {
  const html = injectMeta(baseHtml, route);

  // ─── Flat-file output (critical for GitHub Pages) ──────────────────────
  // GitHub Pages redirects /about → /about/ ONLY when the sole match on
  // disk is a folder (about/index.html). It serves /about directly — with
  // NO redirect — when about.html exists as a flat file. Since every
  // route.path here is already non-trailing-slash (matching React Router,
  // every internal <Link>, and the canonical/sitemap convention), writing
  // flat files means the canonical URL always returns 200 with zero
  // redirect hops. This is what was producing the GSC "Page with redirect"
  // + intermittent 404 reports: dist/<route>/index.html only satisfies the
  // *trailing-slash* URL directly; the non-slash URL everyone actually
  // links to had to be redirected first.
  let filePath;
  if (route.path === '/') {
    filePath = path.join(distDir, 'index.html');
  } else {
    filePath = path.join(distDir, `${route.path}.html`); // e.g. /workshops/lippan-art -> dist/workshops/lippan-art.html
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }

  fs.writeFileSync(filePath, html, 'utf-8');

  // Markdown twin — same path, .md extension (homepage → index.md)
  const mdPath = route.path === '/'
    ? path.join(distDir, 'index.md')
    : path.join(distDir, `${route.path}.md`);
  fs.mkdirSync(path.dirname(mdPath), { recursive: true });
  fs.writeFileSync(mdPath, buildMarkdownDoc(route), 'utf-8');

  console.log(`✅  ${route.path === '/' ? '/' : route.path + '.html'}  (+ .md twin)`);
  created++;
}

// Route count for scripts/validate-prerender.mjs, so adding or scheduling blog
// posts never needs a hand-edited number there.
fs.writeFileSync(path.join(distDir, 'prerender-manifest.json'), JSON.stringify({ routeCount: created }) + '\n', 'utf-8');

console.log(`\n🎉  Pre-rendered ${created} routes.`);
console.log('    Each page has:\n' +
            '      • Unique title + meta injected\n' +
            '      • Trailing-slash fix script in <head>\n' +
            '      • semantic HTML shell for non-JS crawlers\n' +
            '      • No hidden cloaking divs\n');

// ─── 2. Regenerate sitemap.xml ────────────────────────────────────────────────
// (today was computed once near the top of this file, and reused above as the
// "Last updated" freshness signal injected into every page's noscript footer)

const sitemapEntries = [
  { loc: '/',                              priority: '1.0', changefreq: 'monthly' },
  { loc: '/corporate-art-workshops',       priority: '0.9', changefreq: 'monthly' },
  { loc: '/school-art-workshops',              priority: '0.8', changefreq: 'monthly' },
  { loc: '/private-art-workshops',         priority: '0.9', changefreq: 'monthly' },
  { loc: '/workshops/lippan-art',          priority: '0.8', changefreq: 'monthly' },
  { loc: '/workshops/mandala-art',         priority: '0.8', changefreq: 'monthly' },
  { loc: '/workshops/tie-and-dye',         priority: '0.8', changefreq: 'monthly' },
  { loc: '/workshops/boho-canvas',         priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/bottle-lamp-art',     priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/clay-art',            priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/glass-painting',      priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/texture-art',         priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/block-printing',      priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/tote-bag-painting',   priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/trinket-tray',        priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/mdf-fridge-magnet',   priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/canvas-pouch',        priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/wall-rope-art',       priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/botanical-dyeing-printing', priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/rock-painting',       priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/umbrella-painting',   priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/cap-painting',        priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/canvas-pearl-art',    priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/clay-mirror-art',     priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops/mirror-painting',     priority: '0.7', changefreq: 'monthly' },
  { loc: '/workshops-in-delhi',            priority: '0.8', changefreq: 'monthly' },
  { loc: '/workshops-in-gurgaon',          priority: '0.8', changefreq: 'monthly' },
  { loc: '/workshops-in-noida',            priority: '0.8', changefreq: 'monthly' },
  { loc: '/employee-engagement-activities-gurgaon', priority: '0.8', changefreq: 'monthly' },
  { loc: '/employee-engagement-activities-noida', priority: '0.8', changefreq: 'monthly' },
  { loc: '/about',                         priority: '0.6', changefreq: 'yearly'  },
  { loc: '/block-printing-guide',          priority: '0.6', changefreq: 'monthly' },
  { loc: '/boho-wall-art-guide',           priority: '0.6', changefreq: 'monthly' },
  { loc: '/privacy-policy',               priority: '0.2', changefreq: 'yearly'  },
  { loc: '/terms-of-service',             priority: '0.2', changefreq: 'yearly'  },
  { loc: '/blog',                          priority: '0.7', changefreq: 'weekly'  },
  { loc: '/blog/lippan-art-complete-beginners-guide-kutch-mirror-work', priority: '0.7', changefreq: 'monthly' },
  { loc: '/blog/bottle-lamp-art-workshop-school-delhi-ncr', priority: '0.7', changefreq: 'monthly' },
  { loc: '/blog/best-corporate-team-building-activities-gurgaon-2026', priority: '0.7', changefreq: 'monthly' },
  { loc: '/blog/annual-day-activity-ideas-schools-delhi-ncr', priority: '0.7', changefreq: 'monthly' },
  { loc: '/blog/art-workshop-ideas-birthday-party-delhi-ncr', priority: '0.7', changefreq: 'monthly' },
  { loc: '/blog/mothers-day-art-workshop-gift-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/clay-trinket-painting-workshop-cars24-gurgaon', priority: '0.7', changefreq: 'monthly' },
  { loc: '/blog/summer-art-workshop-for-schools-delhi-ncr', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/fathers-day-gift-ideas-art-workshop-delhi-ncr-2026', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/world-environment-day-upcycled-bottle-art-workshop-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/block-printing-workshop-delhi-israeli-family', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/independence-day-bottle-art-workshop-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/raksha-bandhan-mdf-fridge-magnet-workshop-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/friendship-day-photo-magnet-workshop-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/dot-mandala-art-corporate-workshop-noida', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/janmashtami-krishna-art-workshop-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/ganesh-chaturthi-clay-ganpati-idol-workshop-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/trending-art-craft-workshops-delhi-ncr', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/corporate-diwali-celebration-ideas-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/navratri-tie-dye-trinket-tray-workshop-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/daughters-day-personalised-gifts-workshop-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/world-mental-health-day-art-workshop-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/diwali-art-workshop-schools-societies-delhi-ncr', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/corporate-art-workshops-delhi-ncr-guide', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/mandala-art-workshop-delhi-ncr-beginners-guide', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/texture-art-workshop-delhi-ncr-beginners-guide', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/boho-wall-art-workshop-delhi-ncr', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/rope-art-ideas-boho-wall-hangings', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/live-block-printing-jaquar-event-gurgaon', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/rope-art-corporate-workshop-noida', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/team-building-activities-noida-2026', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/painting-workshop-for-adults-delhi-ncr-groups', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/kids-birthday-party-art-workshop-delhi-noida', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/tote-bag-painting-workshop-delhi-ncr-guide', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/block-printing-workshop-delhi-ncr-guide', priority: '0.8', changefreq: 'monthly' },
  { loc: '/blog/childrens-day-art-workshop-schools-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/childrens-day-art-workshop-gurgaon-kia-showroom', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/block-printing-tote-bag-workshop-british-high-commission', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/christmas-art-workshop-corporate-schools-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/christmas-craft-workshop-ideas-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/lohri-celebration-art-workshop-corporate-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
  { loc: '/blog/republic-day-art-workshop-schools-delhi-ncr', priority: '0.8', changefreq: 'yearly' },
];

// Scheduled (future-dated) posts are left out until their publishDate has passed.
const publishedSitemapEntries = sitemapEntries.filter(
  ({ loc }) => !(loc.startsWith('/blog/') && UNPUBLISHED_SLUGS.has(loc.slice('/blog/'.length))),
);

const base = 'https://kraftykinni.in';

const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${publishedSitemapEntries.map(({ loc, priority, changefreq }) => `  <url>
    <loc>${base}${loc}</loc>
    <lastmod>${lastModFor(loc)}</lastmod>
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`).join('\n')}
</urlset>
`;

fs.writeFileSync(path.join(publicDir, 'sitemap.xml'), sitemapXml, 'utf-8');
fs.writeFileSync(path.join(distDir,   'sitemap.xml'), sitemapXml, 'utf-8');
console.log(`🗺️   Sitemap regenerated (${publishedSitemapEntries.length} URLs, per-page lastmod)\n`);

// ─── 3. Generate rss.xml from BLOG_POSTS (parsed near the top of this file,
// and already reused by the /blog index page above) ───────────────────────────
function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

if (BLOG_POSTS.length) {
  const rssItems = BLOG_POSTS
    .map((post) => {
      const url = `${base}/blog/${post.slug}`;
      const pubDate = new Date(post.publishDate).toUTCString();
      return `    <item>
      <title>${escapeXml(post.title)}</title>
      <link>${url}</link>
      <guid>${url}</guid>
      <pubDate>${pubDate}</pubDate>
      <description>${escapeXml(post.excerpt || '')}</description>
    </item>`;
    })
    .join('\n');

  const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
  <title>Kraftykinni Blog</title>
  <link>${base}/blog</link>
  <description>Art workshop guides, event write-ups, and craft tips from Kraftykinni — Delhi NCR.</description>
  <language>en-in</language>
  <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${rssItems}
</channel>
</rss>
`;

  fs.writeFileSync(path.join(publicDir, 'rss.xml'), rssXml, 'utf-8');
  fs.writeFileSync(path.join(distDir, 'rss.xml'), rssXml, 'utf-8');
  console.log(`📰  RSS feed generated with ${BLOG_POSTS.length} posts (rss.xml)\n`);
} else {
  console.warn('⚠️   src/data/blogPosts.ts not found or empty — skipped RSS generation.');
}

// ─── 4. Generate llms.txt (site-wide agent/LLM entry point) ─────────────────
// llms.txt is an informal, still-evolving community convention (not an IETF
// or W3C standard) — a plain-Markdown index that points agents/LLMs at the
// site's real content instead of making them scrape rendered HTML. Safe to
// publish because every fact below already lives in the site/skill content.
const llmsTxt = `# Kraftykinni

> Hands-on creative art workshops for corporate teams, schools & private events across Delhi, Gurgaon and Noida, India. Guided by Shramita Govil, Fevicryl Certified Artist. ₹600–₹800 per person, all materials included.

Contact: kraftykinni@gmail.com | +91 9599622210
Booking: 7 days advance notice, 50% deposit confirms a booking, minimum 20 participants (scales to 200+)

## Pages
${routes.filter((r) => !r.noindex).map((r) => `- [${r.title.split(' | ')[0]}](https://kraftykinni.in${r.path === '/' ? '/index' : r.path}.md): ${r.description}`).join('\n')}

## Agent resources
- Any page above is also available as clean Markdown at the same URL with a .md extension, or via \`Accept: text/markdown\`
- Agent Skills index: https://kraftykinni.in/.well-known/agent-skills/index.json
- Sitemap: https://kraftykinni.in/sitemap.xml
- RSS feed: https://kraftykinni.in/rss.xml
`;

fs.writeFileSync(path.join(publicDir, 'llms.txt'), llmsTxt, 'utf-8');
fs.writeFileSync(path.join(distDir, 'llms.txt'), llmsTxt, 'utf-8');
console.log('🤖  llms.txt regenerated\n');
