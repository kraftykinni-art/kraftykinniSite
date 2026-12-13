import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { ArrowRight, Download, BookOpen, Check } from 'lucide-react';
import ContactFooter from '../components/ContactFooter';
import { useBookNow } from '../hooks/useBookNow';
import { trackGuideClick } from '../utils/analytics';
import { BOHO_WALL_ART_GUIDE as G, isGuideLive, guideBuyUrl } from '../data/guides';

const PAGE_URL = 'https://kraftykinni.in/boho-wall-art-guide';
const TITLE = 'Boho Wall Art at Home: Beginner PDF Guide | Kraftykinni';
const DESCRIPTION =
  'A 28-page beginner PDF guide to boho wall art at home: an 8 x 8 inch leaf canvas and a painted coiled rope wall hanging. By Kraftykinni, Delhi NCR.';

const projects = [
  {
    name: 'Project 1: Abstract leaf canvas',
    size: '8 × 8 inch canvas',
    text: 'Sketch wavy shapes in pencil, fill them with earthy colour, add black leaves once the paint is touch-dry, then finish with white dots and curved lines. Each stage is shown from the same angle.',
  },
  {
    name: 'Project 2: Painted rope wall hanging',
    size: '8 inch round board, about 12 m of 3 mm cotton rope',
    text: 'Glue and coil cotton rope into a round base, then paint it with a sun, leaves or arches. Photos from real rope sessions show each step, and the guide gives rope amounts for 6, 8, 10 and 12 inch boards.',
  },
];

const inside = [
  'A printable quick-start page and the 5 beginner mistakes to avoid',
  'Lesson 1: materials and a shopping list, with rope amounts for 6 to 12 inch boards',
  'Lesson 2: three colour palettes (earthy, ocean and sunset)',
  'Lesson 3: simple shapes to practise, including leaves, arches, a sun and dots',
  'Lesson 4: four composition layouts',
  'Lesson 5 and project 1: the abstract leaf canvas, step by step',
  'Lesson 6: preparing a coiled rope base',
  'Lesson 7 and project 2: the painted rope wall hanging',
  'More design ideas: arches, a sun face and a landscape',
  'Finishing, hanging and care, plus troubleshooting and beginner questions',
  'Printable circle and square practice templates',
];

const goodFit = [
  'You have never painted, or never worked with rope, and want clear steps.',
  'You want boho wall décor you made yourself for your own home or as a gift.',
  'You want to try canvas and rope art at home before joining a workshop.',
  'You are a parent or teacher planning a relaxed art afternoon, with adults handling any cutting.',
];

const notFit = [
  'You want video lessons. The guide is a text-and-photo PDF with no videos.',
  'You want someone to guide you live. For that, see the boho canvas and rope art workshops.',
  'You expect paints, canvas, rope or boards to come with it. The guide is a PDF only, so you buy the materials yourself.',
];

const faqs = [
  {
    q: 'What do I get?',
    a: `One PDF (A4, ${G.pages} pages) that you download straight after paying. Read it on a phone or tablet, or print the quick-start page and the practice templates.`,
  },
  {
    q: 'Do I need any art experience?',
    a: 'No. The guide starts with simple shapes and colour palettes, then takes you through the canvas and the rope piece one step at a time.',
  },
  {
    q: 'What materials do I need?',
    a: 'Acrylic paints, flat and fine brushes, a square canvas, 3 mm cotton rope, a round MDF board, an adhesive such as Fevicol or a clear craft glue, scissors and a pencil. The guide has a full shopping list. Brand names there are examples, not recommendations.',
  },
  {
    q: 'Which board and canvas sizes does it use?',
    a: 'The projects use an 8 × 8 inch canvas and an 8 inch round board with about 12 m of 3 mm rope. The guide also gives rope amounts for 6, 10 and 12 inch boards if you want a smaller or larger piece.',
  },
  {
    q: 'How long does the paint take to dry?',
    a: 'Allow roughly 10 to 15 minutes for acrylic paint to become touch-dry between layers. The guide shows where to wait so black leaves do not smudge into wet colour.',
  },
  {
    q: 'Is this a video course?',
    a: 'No. It is a text-and-photo PDF guide with no videos. If you would rather learn in person, Kraftykinni runs boho canvas and rope art workshops in Delhi, Gurgaon and Noida.',
  },
  {
    q: 'Are the paints, canvas, rope and boards included?',
    a: 'No. The guide is a PDF only. No physical kit or materials are shipped, so you buy the supplies yourself using the shopping list inside.',
  },
  {
    q: 'Is it safe for children?',
    a: 'It is written for beginners of any age, but children should be supervised and adults should do any cutting.',
  },
  {
    q: 'Can I look inside before buying?',
    a: 'Yes. This page shows four sample pages: materials, colour palettes, the canvas project and the rope project.',
  },
  {
    q: 'Is this the same as your workshops?',
    a: 'It is the home version of the ideas behind our Boho Canvas and Wall Rope Art workshops. It is a PDF without live guidance, while the workshops are led in person by Shramita Govil for groups in Delhi, Gurgaon and Noida.',
  },
  {
    q: 'Are the pictures real?',
    a: 'Some images in the guide are AI-generated illustrations, and the last page of the guide lists which ones. The rope steps are frames from real Kraftykinni sessions.',
  },
  {
    q: 'Who sells and delivers it?',
    a: 'Payment and delivery are handled by Gumroad, so you will pay on Gumroad’s page and receive the PDF from them by email. Refunds follow the policy shown on the product page.',
  },
  {
    q: 'Can I print it or share it?',
    a: 'You can print it for your own use. Please do not share or resell the file.',
  },
];

// Hides a picture (and its caption) if the CDN file is missing, so a missing upload never shows a broken-image icon.
function GuideImage({ src, alt, width, height, eager = false, className = '' }: {
  src: string; alt: string; width: number; height: number; eager?: boolean; className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  return (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export default function BohoWallArtGuidePage() {
  const bookNow = useBookNow();
  const live = isGuideLive(G.gumroadUrl);

  const onBuy = (where: string) => trackGuideClick(G.slug, where);

  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://kraftykinni.in/' },
      { '@type': 'ListItem', position: 2, name: 'Boho Wall Art Guide (PDF)', item: PAGE_URL },
    ],
  };

  // Product schema only once there is a real link to buy from. No rating or review
  // data is included because the product has none yet.
  const productSchema = live
    ? {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: `${G.title}: ${G.subtitle}`,
        description: DESCRIPTION,
        image: G.images.og,
        brand: { '@type': 'Brand', name: 'Kraftykinni' },
        offers: {
          '@type': 'Offer',
          url: G.gumroadUrl,
          price: G.price,
          priceCurrency: G.currency,
          availability: 'https://schema.org/InStock',
        },
      }
    : null;

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };

  const BuyButton = ({ where, className = '' }: { where: string; className?: string }) =>
    live ? (
      <a
        href={guideBuyUrl(G.gumroadUrl, where, G.campaign)}
        target="_blank"
        rel="noopener"
        onClick={() => onBuy(where)}
        className={`inline-flex items-center justify-center gap-2 bg-brand-pink hover:bg-brand-pink-light text-white px-8 py-4 rounded-full text-base font-medium transition-all hover:shadow-lg hover:-translate-y-1 ${className}`}
      >
        <Download size={18} /> Get the guide · {G.priceLabel}
      </a>
    ) : (
      <span
        aria-disabled="true"
        className={`inline-flex items-center justify-center gap-2 bg-gray-200 text-gray-500 px-8 py-4 rounded-full text-base font-medium cursor-not-allowed ${className}`}
      >
        Coming soon
      </span>
    );

  return (
    <>
      <Helmet>
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <link rel="canonical" href={PAGE_URL} />
        <meta name="robots" content="index, follow" />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={TITLE} />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:url" content={PAGE_URL} />
        <meta property="og:image" content={G.images.og} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:image" content={G.images.og} />
        <script type="application/ld+json">{JSON.stringify(breadcrumbSchema)}</script>
        <script type="application/ld+json">{JSON.stringify(faqSchema)}</script>
        {productSchema && <script type="application/ld+json">{JSON.stringify(productSchema)}</script>}
      </Helmet>

      <main className="pt-28 bg-brand-offwhite">
        {/* Hero */}
        <section className="pb-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
            <div>
              <nav className="flex items-center gap-2 text-sm text-gray-400 mb-6" aria-label="Breadcrumb">
                <Link to="/" className="hover:text-brand-pink transition-colors">Home</Link>
                <span>/</span>
                <span className="text-brand-charcoal font-medium">Boho Wall Art Guide (PDF)</span>
              </nav>
              <p className="text-xs font-bold uppercase tracking-widest text-brand-pink mb-3">Beginner PDF guide</p>
              <h1 className="font-serif text-4xl md:text-5xl font-bold text-brand-slate mb-4">
                Boho Wall Art <span className="text-brand-pink italic">at Home</span>
              </h1>
              <p className="text-lg text-gray-600 font-light leading-relaxed mb-6">
                {G.subtitle}. Make an 8 × 8 inch leaf canvas and a painted rope wall hanging, with
                {' '}{G.lessons} lessons and {G.projects} projects in a {G.pages}-page PDF. No experience needed.
              </p>
              <ul className="space-y-2 mb-8 text-gray-600 text-sm">
                <li className="flex items-center gap-2"><Check size={16} className="text-brand-pink" /> Instant PDF download</li>
                <li className="flex items-center gap-2"><Check size={16} className="text-brand-pink" /> Three colour palettes, practice shapes and printable templates</li>
                <li className="flex items-center gap-2"><Check size={16} className="text-brand-pink" /> Written by a Fevicryl Certified Artist</li>
              </ul>
              <BuyButton where="guide_hero" />
              <p className="text-xs text-gray-400 mt-3">Secure checkout and delivery by Gumroad.</p>
            </div>
            <div className="flex justify-center">
              <GuideImage
                src={G.images.cover}
                alt="Cover of the Boho Wall Art at Home beginner guide"
                width={909}
                height={1286}
                eager
                className="w-72 md:w-80 h-auto rounded-2xl shadow-xl border border-gray-100"
              />
            </div>
          </div>
        </section>

        {/* At a glance */}
        <section className="pb-16">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
            <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
              {[
                { k: 'Format', v: `PDF, A4, ${G.pages} pages` },
                { k: 'Inside', v: `${G.lessons} lessons, ${G.projects} projects` },
                { k: 'Price', v: G.priceLabel },
                { k: 'Delivery', v: 'Download after paying on Gumroad' },
              ].map((row) => (
                <div key={row.k} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                  <dt className="text-xs font-bold uppercase tracking-widest text-brand-pink mb-1">{row.k}</dt>
                  <dd className="text-sm text-brand-charcoal">{row.v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Two projects */}
        <section className="py-16 bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="font-serif text-3xl font-bold text-brand-slate text-center mb-10">
              Two pieces you will <span className="text-brand-pink italic">finish</span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {projects.map((p) => (
                <div key={p.name} className="bg-brand-offwhite rounded-2xl border border-gray-100 p-6">
                  <h3 className="font-semibold text-brand-charcoal mb-1">{p.name}</h3>
                  <p className="text-xs font-bold uppercase tracking-widest text-brand-pink mb-3">{p.size}</p>
                  <p className="text-gray-600 font-light leading-relaxed">{p.text}</p>
                </div>
              ))}
            </div>
            <div className="text-center mt-10">
              <BuyButton where="guide_projects" />
            </div>
          </div>
        </section>

        {/* What's inside */}
        <section className="py-16">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="font-serif text-3xl font-bold text-brand-slate mb-8 flex items-center gap-3">
              <BookOpen className="text-brand-pink" size={28} /> What’s inside
            </h2>
            <ul className="space-y-3">
              {inside.map((item) => (
                <li key={item} className="flex items-start gap-3 text-gray-600 font-light">
                  <Check size={18} className="text-brand-pink mt-1 shrink-0" /> {item}
                </li>
              ))}
            </ul>
            <p className="text-sm text-gray-400 mt-6">
              Paint and adhesive brands vary, so the guide tells you to follow the label on your own products.
            </p>
          </div>
        </section>

        {/* Who this is for */}
        <section className="py-16 bg-white">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="font-serif text-3xl font-bold text-brand-slate text-center mb-10">
              Who this guide is <span className="text-brand-pink italic">for</span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="bg-brand-offwhite rounded-2xl border border-gray-100 shadow-sm p-6">
                <h3 className="font-semibold text-brand-charcoal mb-4">A good fit if</h3>
                <ul className="space-y-3">
                  {goodFit.map((item) => (
                    <li key={item} className="flex items-start gap-3 text-gray-600 font-light">
                      <Check size={18} className="text-brand-pink mt-1 shrink-0" /> {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="bg-brand-offwhite rounded-2xl border border-gray-100 shadow-sm p-6">
                <h3 className="font-semibold text-brand-charcoal mb-4">Not the right fit if</h3>
                <ul className="space-y-3 text-gray-600 font-light list-disc pl-5">
                  {notFit.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <div className="flex flex-col gap-2 mt-4">
                  <Link to="/workshops/boho-canvas" className="inline-flex items-center gap-2 text-brand-pink font-medium hover:underline underline-offset-4">
                    See the Boho Canvas workshop <ArrowRight size={16} />
                  </Link>
                  <Link to="/workshops/wall-rope-art" className="inline-flex items-center gap-2 text-brand-pink font-medium hover:underline underline-offset-4">
                    See the Wall Rope Art workshop <ArrowRight size={16} />
                  </Link>
                </div>
              </div>
            </div>
            <div className="text-center mt-10">
              <BuyButton where="guide_who_for" />
            </div>
          </div>
        </section>

        {/* Look inside */}
        <section className="py-16">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="font-serif text-3xl font-bold text-brand-slate text-center mb-10">
              Look <span className="text-brand-pink italic">inside</span>
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {G.images.previews.map((p) => (
                <figure key={p.src}>
                  <GuideImage
                    src={p.src}
                    alt={p.alt}
                    width={909}
                    height={1286}
                    className="w-full h-auto rounded-xl shadow-md border border-gray-100"
                  />
                  <figcaption className="text-xs text-gray-500 mt-2 text-center">
                    {p.alt.replace('Guide page: ', '')}
                  </figcaption>
                </figure>
              ))}
            </div>
            <div className="text-center mt-10">
              <BuyButton where="guide_preview" />
            </div>
          </div>
        </section>

        {/* Author */}
        <section className="py-16 bg-white">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
            <h2 className="font-serif text-3xl font-bold text-brand-slate mb-4">
              From the <span className="text-brand-pink italic">Kraftykinni</span> studio
            </h2>
            <p className="text-gray-600 font-light leading-relaxed mb-6">
              Kraftykinni runs art workshops for companies, schools and private groups in Delhi, Gurgaon and Noida,
              led by Shramita Govil, a Fevicryl Certified Artist. This guide brings the ideas behind our Boho Canvas
              and Wall Rope Art workshops to your table at home. For more rope designs, see our{' '}
              <Link to="/blog/rope-art-ideas-boho-wall-hangings" className="text-brand-pink hover:underline underline-offset-4">
                rope art ideas
              </Link>.
            </p>
            <button
              onClick={bookNow}
              className="inline-flex items-center gap-2 text-brand-pink font-medium hover:underline underline-offset-4"
            >
              Prefer to learn live? Book a workshop <ArrowRight size={16} />
            </button>
          </div>
        </section>

        {/* FAQ */}
        <section className="py-16">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="font-serif text-3xl font-bold text-brand-slate mb-8">Questions</h2>
            <div className="space-y-6">
              {faqs.map((f) => (
                <div key={f.q}>
                  <h3 className="font-semibold text-brand-charcoal mb-1">{f.q}</h3>
                  <p className="text-gray-600 font-light leading-relaxed">{f.a}</p>
                </div>
              ))}
            </div>
            <div className="text-center mt-10">
              <BuyButton where="guide_faq" />
            </div>
            <p className="text-sm text-gray-400 mt-10">
              See our <Link to="/terms-of-service" className="text-brand-pink hover:underline">Terms</Link> and{' '}
              <Link to="/privacy-policy" className="text-brand-pink hover:underline">Privacy Policy</Link>.
            </p>
          </div>
        </section>
      </main>

      <ContactFooter />
    </>
  );
}
