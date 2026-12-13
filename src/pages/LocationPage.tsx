import { Helmet } from 'react-helmet-async';
import { Link, useLocation, Navigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { Sparkles, MapPin, ArrowRight } from 'lucide-react';
import { workshopsData } from '../data/workshops';
import { KRAFTYKINNI_SAME_AS } from '../data/siteConstants';
import { cityLanding } from '../data/cityLanding';
import Testimonials from '../components/Testimonials';
import GoogleReviews from '../components/GoogleReviews';
import KeyTakeaways from '../components/KeyTakeaways';
import ContactFooter from '../components/ContactFooter';
import HeroImageCollage from '../components/HeroImageCollage';
import { useBookNow } from '../hooks/useBookNow';

// Real workshop photos (already used on the homepage/workshop pages) picked per
// city for hero visual variety — not new assets, just a different real mix each.
const heroImageIds: Record<string, [string, string, string, string]> = {
  delhi:   ['lippan-art', 'mandala-art', 'block-printing', 'clay-art'],
  gurgaon: ['boho-canvas', 'mandala-art', 'block-printing', 'lippan-art'],
  noida:   ['mandala-art', 'tote-bag-painting', 'clay-art', 'lippan-art'],
};

const locationData = {
  delhi: {
    slug: 'workshops-in-delhi',
    city: 'Delhi',
    headline: 'Art Workshops in Delhi',
    heroPink: 'Book a Session Today',
    metaTitle: 'Art Workshops in Delhi | Corporate & School | Kraftykinni',
    metaDescription: `Art workshops across Delhi for corporate teams, schools & private events. ${workshopsData.length} activities, all materials included. Fevicryl artist. ₹600–₹800/person.`,
    keywords: 'art workshop in Delhi, DIY workshop Delhi, creative workshop Delhi, corporate art workshop Delhi, craft class Delhi, team building art Delhi',
    intro: 'Delhi is home to some of the most active corporate campuses, schools, and private event venues in India — and Kraftykinni runs art workshops across all three segments. We conduct guided art and DIY workshops at corporate offices in Connaught Place, Bhikaji Cama Place, and Nehru Place, at schools and colleges across North Delhi, South Delhi, Dwarka, and Rohini, and at private venues for birthdays, kitty parties, and bachelorettes.\n\nEvery session is led by Shramita Govil, Fevicryl Certified Artist, who brings all materials directly to your space. You provide the venue, tables, and chairs — we handle everything else, from setup to facilitation to cleanup. Sessions run 1.5 to 2.5 hours and every participant leaves with a finished piece of artwork.\n\nWhether you are an HR manager planning a team-building day, a school teacher organising an annual day activity, or a family hosting a birthday in South Delhi, Kraftykinni has run workshops for your exact situation — across Delhi, many times over. Pricing starts at ₹600 per person with all materials included.',
    areas: ['Connaught Place', 'South Delhi', 'Dwarka', 'Rohini', 'Lajpat Nagar', 'Saket', 'Vasant Kunj', 'Nehru Place'],
    localSchema: { addressLocality: 'New Delhi', addressRegion: 'Delhi', postalCode: '110001' },
    keyTakeaways: [
      `All ${workshopsData.length} signature activities available across Delhi`,
      '₹600–₹800 per person depending on group size, minimum 20 participants',
      'Covers Connaught Place, South Delhi, Dwarka, Rohini, Nehru Place, and more',
      "7 days' notice and a 50% deposit confirm your booking",
    ],
    faqs: [
      { q: 'Do you conduct art workshops across all areas of Delhi?', a: 'Yes — Kraftykinni travels to your location anywhere in Delhi, including South Delhi, North Delhi, Dwarka, Rohini, Connaught Place, Saket, Vasant Kunj, and Nehru Place. If your area is not listed, reach out and we will confirm availability.' },
      { q: 'What art workshops are available in Delhi?', a: `All ${workshopsData.length} Kraftykinni signature activities are available in Delhi: Lippan Art, Mandala Art, Tie & Dye, Boho Canvas Art, Wall & Rope Art, Block Printing, Clay Art, Glass Painting, Texture Art, Tote Bag Painting, Bottle Lamp Art, MDF Fridge Magnet, Trinket Tray Painting, Canvas Pouch Painting, Botanical Dyeing Printing, Rock Painting, Umbrella Painting, Cap Painting, Canvas Pearl Art, Clay Mirror Art, and Mirror Painting.` },
      { q: 'What is the cost of an art workshop in Delhi?', a: 'Pricing starts at ₹800 per person for groups of 20–50, ₹700 per person for 50–100 participants, and ₹600 per person for groups of 100+. All art materials, facilitation, setup, and cleanup are included. There are no hidden charges.' },
      { q: 'What occasions are art workshops suitable for in Delhi?', a: 'Kraftykinni runs workshops for corporate team-building days, employee engagement events, school annual days, college fests, birthday parties, kitty parties, bachelorette parties, and private social gatherings. Any group occasion with 20 or more participants is a good fit.' },
      { q: 'How far in advance should I book an art workshop in Delhi?', a: 'A minimum of 7 days advance notice is required to arrange materials and confirm logistics. For large groups of 150+ or multi-activity sessions, 10–14 days is preferred. A 50% deposit confirms your booking.' },
      { q: 'Do participants need any prior art experience?', a: 'No prior art experience is needed. Every Kraftykinni session is guided step by step by Shramita Govil. Participants of all skill levels — including those who say they cannot draw — finish with a completed artwork they are proud of.' },
      { q: 'What is the minimum group size for an art workshop in Delhi?', a: 'The minimum group size is 20 participants. We cater to groups up to 200+ in a single session, with additional facilitators brought in for very large groups.' },
      { q: 'What is the best area in Delhi for an art workshop venue?', a: 'For corporate groups, offices in Connaught Place, Nehru Place, and Bhikaji Cama Place are our most frequent locations — workshops happen directly on your office floor, no external venue needed. For private events, Hauz Khas, Saket, and South Delhi homes are most common. For schools, we regularly work across Vasant Kunj, Dwarka, and Rohini.' },
      { q: 'Do you conduct art workshops in East Delhi and North Delhi?', a: 'Yes — Kraftykinni covers all of Delhi, including East Delhi and North Delhi. Distance within the city is not a constraint. Send your location and we will confirm availability within 24 hours.' },
      { q: 'Can you accommodate a mixed group of children and adults in Delhi?', a: 'Yes — Mandala Art, Tote Bag Painting, and Canvas Pouch Painting work well for mixed-age groups. These are popular for family birthday parties where children and adults participate together. Shramita adjusts the facilitation pace to suit the group.' },
    ],
  },
  gurgaon: {
    slug: 'workshops-in-gurgaon',
    city: 'Gurgaon',
    headline: 'Art Workshops in Gurgaon',
    heroPink: 'For Corporate Teams & Events',
    metaTitle: 'Art Workshops in Gurgaon | Team Building | Kraftykinni',
    metaDescription: `Corporate art workshops and team building in Gurgaon. Office or off-site, plus school sessions. ${workshopsData.length} activities, all materials included. ₹600–₹800/person.`,
    keywords: 'art workshop Gurgaon, corporate art workshop Gurgaon, team building workshop Gurgaon, creative workshop Gurugram, DIY workshop Gurugram',
    intro: "Gurgaon's corporate ecosystem is exactly where Kraftykinni thrives. We regularly conduct corporate art workshops for teams in Gurgaon's major business hubs — from DLF Cyber City to Udyog Vihar and MG Road. Companies in Gurgaon choose Kraftykinni for quarterly team-building events, employee appreciation days, onboarding workshops, and annual day activities. We bring all art supplies directly to your Gurgaon office or preferred venue — no logistics burden on your HR team.",
    areas: ['DLF Cyber City', 'Udyog Vihar', 'MG Road', 'Sohna Road', 'Golf Course Road', 'Sector 29', 'Sector 56', 'Manesar'],
    localSchema: { addressLocality: 'Gurgaon', addressRegion: 'Haryana', postalCode: '122001' },
    keyTakeaways: [
      'Covers DLF Cyber City, Udyog Vihar, MG Road, Golf Course Road, and Sohna Road',
      '₹600–₹800 per person, all materials included',
      'Lippan Art, Boho Canvas, Block Printing, and Mandala Art are top picks',
      "7 days' notice and a 50% deposit confirm a date",
    ],
    faqs: [
      { q: 'Do you conduct art workshops in Gurgaon offices?', a: 'Yes — Kraftykinni travels to your Gurgaon office with all materials. We regularly conduct workshops at offices in DLF Cyber City, Udyog Vihar, MG Road, and Golf Course Road.' },
      { q: 'What is the cost of a corporate art workshop in Gurgaon?', a: 'Pricing starts at ₹800 per person for groups of 20–50, ₹700 per person for 50–100, and ₹600 per person for 100+ participants. All materials are included.' },
      { q: 'How far in advance should I book a Gurgaon workshop?', a: 'A minimum of 7 days advance notice is required. A 50% deposit secures the date. We confirm availability within 24 hours of your enquiry.' },
      { q: 'What activities work best for corporate teams in Gurgaon?', a: 'The most popular activities for Gurgaon corporate teams are Lippan Art, Boho Canvas Art, Block Printing, and Mandala Art — all produce a finished piece in 90 minutes and require no prior art experience.' },
    ],
  },
  noida: {
    slug: 'workshops-in-noida',
    city: 'Noida',
    headline: 'Art Workshops in Noida',
    heroPink: 'Corporate & School Sessions',
    metaTitle: 'Art Workshops in Noida | Corporate & School | Kraftykinni',
    metaDescription: `Art workshops in Noida and Greater Noida for corporate teams, schools & private events. ${workshopsData.length} activities, all materials included. ₹600–₹800/person.`,
    keywords: 'art workshop Noida, corporate art workshop Noida, team building workshop Noida, craft workshop Noida, DIY workshop Greater Noida',
    intro: 'Noida has rapidly grown into one of the most active corporate and educational hubs in the NCR, and Kraftykinni serves both. We conduct corporate art workshops for companies across Sector 62, Sector 16, and Film City Road, as well as school and college workshops for institutions in Noida and Greater Noida. Our workshops at Amity University are among our most frequently repeated — a testament to how well our sessions work for student groups.',
    areas: ['Sector 62', 'Sector 16', 'Film City Road', 'Sector 18', 'Expressway', 'Greater Noida', 'Knowledge Park', 'Sector 125'],
    localSchema: { addressLocality: 'Noida', addressRegion: 'Uttar Pradesh', postalCode: '201301' },
    keyTakeaways: [
      'Covers Sector 62, Sector 16, Film City Road, Greater Noida, and Knowledge Park',
      '₹600–₹800 per person, minimum group size of 20',
      'Regular facilitator for Amity University student events',
      "7 days' notice and a 50% deposit confirm your booking",
    ],
    faqs: [
      { q: 'Do you conduct art workshops in Noida and Greater Noida?', a: 'Yes — Kraftykinni travels to offices, schools, and event venues across Noida and Greater Noida, including Sector 62, Sector 16, Film City Road, Knowledge Park, and along the Expressway.' },
      { q: 'What is the cost of an art workshop in Noida?', a: 'Pricing starts at ₹800 per person for groups of 20–50, ₹700 per person for 50–100, and ₹600 per person for 100+ participants. All materials are included. No hidden charges.' },
      { q: 'Do you work with colleges and universities in Noida?', a: 'Yes — Amity University is one of Kraftykinni\'s most repeat clients. We work with colleges and universities across the Knowledge Park and Sector 125 belt for fests, orientation days, and student events.' },
      { q: 'How far in advance should I book a workshop in Noida?', a: 'Minimum 7 days advance notice is required. A 50% deposit confirms the booking. Shramita responds to enquiries within 24 hours.' },
    ],
    whoWeWorkWith: {
      heading: 'Who We Work With in Noida',
      intro: 'Noida combines a large IT and media sector with one of the densest concentrations of colleges and universities in North India — both are core Kraftykinni clients.',
      segments: [
        {
          label: 'IT & Media Companies',
          body: 'Teams based in Sector 62 and Film City Road book us for team-building days and employee wellness events. The Sector 62 tech cluster has a strong appetite for structured creative activities as a break from screen-heavy work.',
        },
        {
          label: 'Colleges & Universities',
          body: 'Amity University is one of our most repeat clients — we have run multiple art workshops for their student groups across different faculties and events. We also work with institutions in the Knowledge Park and Sector 125 belt.',
        },
        {
          label: 'Greater Noida Events',
          body: 'Private events and school annual days in Greater Noida and along the Expressway are a growing part of our Noida calendar. Distance is not an issue — we bring all materials and manage the full session.',
        },
      ],
    },
    testimonial: {
      quote: 'This workshop felt like therapy! Working with clay was incredibly soothing, and the environment was so positive. It\'s a great way to unwind and reconnect with your creative side.',
      author: 'Navneet Arya',
      context: 'Wellness Workshop, Noida',
    },
  },
};

// Augment Delhi and Gurgaon data with their city-specific sections
(locationData.delhi as typeof locationData.noida).whoWeWorkWith = {
  heading: 'Who We Work With in Delhi',
  intro: "Delhi's workshop calendar is shaped by its scale — large corporate offices in Connaught Place and Nehru Place, hundreds of schools across North, South, and West Delhi, and a private events scene that runs year-round.",
  segments: [
    {
      label: 'Corporate Teams',
      body: 'HR managers at companies based in Connaught Place, Bhikaji Cama Place, and Nehru Place book us for quarterly team events, onboarding days, and annual day activities. We carry all supplies to your office floor — no external venue needed.',
    },
    {
      label: 'Schools & Colleges',
      body: 'We regularly work with schools across South Delhi, Dwarka, and Rohini for annual days, art days, and orientation programmes. Sessions scale from 30 students to over 300, and every student takes finished artwork home.',
    },
    {
      label: 'Private Events',
      body: 'Birthday parties, kitty parties, and bachelorette celebrations in South Delhi and central Delhi are a regular part of our calendar. Groups of 15 to 60 guests, at your home or a rented venue.',
    },
  ],
};
(locationData.delhi as typeof locationData.noida).testimonial = {
  quote: 'The workshop was an absolute hit with our students! Shramita\'s energy and creativity made it a memorable experience. Everyone walked away with something beautiful they made themselves.',
  author: 'Aparajita',
  context: 'School Workshop, Delhi',
};

// Delhi-only: venue spotlight section
(locationData.delhi as any).delhiVenues = {
  heading: 'Where We Conduct Workshops in Delhi',
  venues: [
    {
      name: 'Corporate Offices',
      desc: 'Offices in Connaught Place, Bhikaji Cama Place, and Nehru Place are our most frequent Delhi bookings. We set up on your conference room floor or office cafeteria — setup takes 20 minutes, we handle all cleanup.',
    },
    {
      name: 'Schools & Colleges',
      desc: 'We work with schools across Vasant Kunj, Dwarka, Rohini, and Saket for annual days and art sessions. Groups of 30 to 300+ students in assembly halls or classrooms — we scale to any size.',
    },
    {
      name: 'Private Homes & Event Venues',
      desc: 'Birthday parties, kitty parties, and bachelorettes in South Delhi, Hauz Khas, and central Delhi. At your home, a rented farmhouse, or a café — we adapt to any space you have.',
    },
  ],
};

// Delhi-only: client highlight linking to existing blog post
(locationData.delhi as any).delhiClients = {
  heading: 'A Session That Shows What We Do',
  highlight: 'Jaypee Public School booked a full-school Bottle Lamp Art session with Kraftykinni — 150+ students creating upcycled glass bottle lamps in a single afternoon. Each student took home a finished, display-worthy lamp. The upcycling theme aligned with the school\'s sustainability focus.',
  blogLink: '/blog/bottle-lamp-art-workshop-school-delhi-ncr',
  blogLabel: 'Read the full Jaypee School case study →',
};
(locationData.gurgaon as typeof locationData.noida).whoWeWorkWith = {
  heading: 'Who We Work With in Gurgaon',
  intro: "Gurgaon's corporate density makes it our most active market for team workshops. DLF Cyber City, DLF Cyber Park, and Udyog Vihar host hundreds of companies that run regular employee engagement events — we serve all of them.",
  segments: [
    {
      label: 'Corporate HR & Admin Teams',
      body: 'Most of our Gurgaon bookings come from HR managers at companies in DLF Cyber City and Udyog Vihar planning quarterly team-building days, employee appreciation events, and onboarding sessions. We set up at your office — no external venue required.',
    },
    {
      label: 'Offsite & Annual Day Events',
      body: 'For companies hosting off-site retreats on Golf Course Road or in Sector 29 banquet halls, we work well as the structured activity anchor — 90 minutes of guided art, followed by whatever your evening plans are.',
    },
    {
      label: 'Schools in Gurgaon',
      body: 'We work with schools along Sohna Road and across Sectors 49 and 56 for annual days and craft weeks. Student groups from 50 to 200+ are accommodated in a single session.',
    },
  ],
};
(locationData.gurgaon as typeof locationData.noida).testimonial = {
  quote: 'Kraftykinni brought such a creative, refreshing energy to our corporate event. The team loved every moment and the art they created was stunning. Highly recommended!',
  author: 'Gurjeet',
  context: 'Corporate Team Event, Gurgaon',
};

// Internal "Related reading" links per city (mirrored in EXTRA_INTERNAL_LINKS in scripts/prerender.mjs).
const relatedReading: Record<keyof typeof locationData, { to: string; label: string }[]> = {
  delhi: [
    { to: '/blog/art-workshop-ideas-birthday-party-delhi-ncr', label: 'Art workshop ideas for birthday parties in Delhi NCR' },
    { to: '/employee-engagement-activities-gurgaon', label: 'Employee engagement activities in Gurgaon' },
    { to: '/employee-engagement-activities-noida', label: 'Employee engagement activities in Noida' },
  ],
  gurgaon: [
    { to: '/blog/live-block-printing-jaquar-event-gurgaon', label: 'Case study: live block printing at Jaquar Group, Gurgaon' },
    { to: '/blog/art-workshop-ideas-birthday-party-delhi-ncr', label: 'Art workshop ideas for birthday parties in Delhi NCR' },
    { to: '/employee-engagement-activities-gurgaon', label: 'Employee engagement activities in Gurgaon' },
  ],
  noida: [
    { to: '/blog/art-workshop-ideas-birthday-party-delhi-ncr', label: 'Art workshop ideas for birthday parties in Delhi NCR' },
    { to: '/employee-engagement-activities-noida', label: 'Employee engagement activities in Noida' },
  ],
};

const slugToKey: Record<string, keyof typeof locationData> = {
  'workshops-in-delhi':   'delhi',
  'workshops-in-gurgaon': 'gurgaon',
  'workshops-in-noida':   'noida',
};

export default function LocationPage() {
  const { pathname } = useLocation();
  const bookNow = useBookNow();
  // Strip leading slash to get the slug, e.g. "/workshops-in-delhi" → "workshops-in-delhi"
  const locationSlug = pathname.replace(/^\//, '').replace(/\/$/, '');
  const key = slugToKey[locationSlug];
  if (!key) return <Navigate to="/404" replace />;

  const loc = locationData[key];
  const canonical = `https://kraftykinni.in/${loc.slug}`;
  // Block 5: audience sections + 2 extra FAQs live in src/data/cityLanding.ts
  // (mirrored into scripts/prerender.mjs from the same file).
  const landing = cityLanding[key];
  const allFaqs = [...(loc as typeof locationData.delhi).faqs, ...landing.faqs];

  return (
    <>
      <Helmet>
        <title>{loc.metaTitle}</title>
        <meta name="description" content={loc.metaDescription} />
        <meta name="keywords" content={loc.keywords} />
        <link rel="canonical" href={canonical} />
        <meta property="og:title" content={loc.metaTitle} />
        <meta property="og:description" content={loc.metaDescription} />
        <meta property="og:url" content={canonical} />
        <meta property="og:type" content="website" />
        <meta property="og:image" content="https://cdn.kraftykinni.in/og-corporate.jpg" />
        <meta property="og:site_name" content="Kraftykinni" />
        <meta property="og:locale" content="en_IN" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:image" content="https://cdn.kraftykinni.in/og-corporate.jpg" />
        <script type="application/ld+json">{JSON.stringify({
          '@context': 'https://schema.org', '@type': 'LocalBusiness',
          name: 'Kraftykinni', description: loc.metaDescription,
          url: 'https://kraftykinni.in', telephone: '+919599622210', email: 'kraftykinni@gmail.com',
          address: { '@type': 'PostalAddress', ...loc.localSchema, addressCountry: 'IN' },
          areaServed: { '@type': 'City', name: loc.city },
          priceRange: '₹600 - ₹800 per person',
          sameAs: KRAFTYKINNI_SAME_AS,
        })}</script>
        <script type="application/ld+json">{JSON.stringify({
          '@context': 'https://schema.org', '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://kraftykinni.in/' },
            { '@type': 'ListItem', position: 2, name: `Art Workshops in ${loc.city}`, item: canonical },
          ],
        })}</script>
        <script type="application/ld+json">{JSON.stringify({
          '@context': 'https://schema.org', '@type': 'FAQPage',
          mainEntity: allFaqs.map(({ q, a }) => ({
            '@type': 'Question', name: q,
            acceptedAnswer: { '@type': 'Answer', text: a },
          })),
        })}</script>
      </Helmet>

      <main className="pt-24 bg-brand-offwhite">

        {/* Breadcrumb */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 pb-2">
          <nav className="flex items-center gap-2 text-sm text-gray-400" aria-label="Breadcrumb">
            <Link to="/" className="hover:text-brand-pink transition-colors">Home</Link>
            <span>/</span>
            <span className="text-brand-charcoal font-medium">Art Workshops in {loc.city}</span>
          </nav>
        </div>

        {/* Hero */}
        <section className="py-16 bg-brand-offwhite relative overflow-hidden">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
              <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7 }}>
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-gray-200 shadow-sm mb-8">
                  <MapPin size={16} className="text-brand-pink" />
                  <span className="text-xs font-bold uppercase tracking-widest text-brand-charcoal">Kraftykinni · {loc.city}</span>
                </div>
                <h1 className="font-serif text-5xl md:text-6xl font-bold text-brand-slate leading-tight mb-6">
                  {loc.headline} — <br /><span className="text-brand-pink italic">{loc.heroPink}</span>
                </h1>
                <p className="text-lg text-gray-600 font-light leading-relaxed mb-10">{loc.intro}</p>
                <div className="flex flex-col sm:flex-row gap-4">
                  <button onClick={bookNow}
                    className="inline-flex items-center justify-center gap-2 bg-brand-pink hover:bg-brand-pink-light text-white px-8 py-4 rounded-full text-base font-medium transition-all hover:shadow-lg hover:-translate-y-1">
                    Book a Workshop in {loc.city} <ArrowRight size={18} />
                  </button>
                  <Link to="/corporate-art-workshops"
                    className="inline-flex items-center justify-center gap-2 bg-white hover:bg-gray-50 text-brand-charcoal border border-gray-200 px-8 py-4 rounded-full text-base font-medium transition-all">
                    Corporate Workshops
                  </Link>
                </div>
              </motion.div>

              <HeroImageCollage
                images={heroImageIds[key].map((id) => {
                  const w = workshopsData.find((w) => w.id === id)!;
                  return { src: w.image, alt: `${w.title} workshop in ${loc.city}` };
                }) as [
                  { src: string; alt: string },
                  { src: string; alt: string },
                  { src: string; alt: string },
                  { src: string; alt: string },
                ]}
              />
            </div>
          </div>
        </section>

        {/* Areas */}
        <section className="py-16 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="font-serif text-3xl font-bold text-brand-slate mb-4">
              Areas We Cover in <span className="text-brand-pink italic">{loc.city}</span>
            </h2>
            <p className="text-gray-600 font-light mb-8">We travel to your office, school, or event venue. If your area isn't listed, reach out — we cover all of {loc.city}.</p>
            <div className="flex flex-wrap gap-3">
              {loc.areas.map((area) => (
                <span key={area} className="px-5 py-2.5 bg-brand-offwhite text-brand-charcoal rounded-full border border-gray-200 text-sm font-medium">
                  <MapPin size={13} className="inline text-brand-pink mr-1.5" />{area}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* City-specific: Who We Work With */}
        {(loc as typeof locationData.noida).whoWeWorkWith && (
          <section className="py-20 bg-brand-offwhite">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <div className="mb-10">
                <span className="text-xs font-bold uppercase tracking-widest text-brand-pink">In {loc.city}</span>
                <h2 className="font-serif text-3xl font-bold text-brand-slate mt-2 mb-3">
                  {(loc as typeof locationData.noida).whoWeWorkWith.heading}
                </h2>
                <p className="text-gray-600 font-light leading-relaxed max-w-2xl">
                  {(loc as typeof locationData.noida).whoWeWorkWith.intro}
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {(loc as typeof locationData.noida).whoWeWorkWith.segments.map((seg) => (
                  <div key={seg.label} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-7">
                    <div className="text-xs font-bold uppercase tracking-widest text-brand-pink mb-3">{seg.label}</div>
                    <p className="text-brand-charcoal font-light leading-relaxed text-sm">{seg.body}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* City-specific: Testimonial pull-quote */}
        {(loc as typeof locationData.noida).testimonial && (
          <section className="py-12 bg-white">
            <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
              <blockquote className="relative">
                <span className="absolute -top-4 left-0 text-7xl text-brand-pink/15 font-serif leading-none select-none">&ldquo;</span>
                <p className="font-serif text-xl md:text-2xl text-brand-slate font-medium leading-snug mb-5 relative z-10">
                  "{(loc as typeof locationData.noida).testimonial.quote}"
                </p>
                <footer className="text-sm text-gray-400">
                  <strong className="text-brand-charcoal font-semibold">{(loc as typeof locationData.noida).testimonial.author}</strong>
                  <span className="mx-2">·</span>
                  {(loc as typeof locationData.noida).testimonial.context}
                </footer>
              </blockquote>
            </div>
          </section>
        )}

        {/* Delhi-only: Venue spotlight section */}
        {(loc as any).delhiVenues && (
          <section className="py-20 bg-brand-offwhite">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
              <h2 className="font-serif text-3xl font-bold text-brand-slate text-center mb-12">
                Where We Conduct <span className="text-brand-pink italic">Workshops in Delhi</span>
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {(loc as any).delhiVenues.venues.map((v: { name: string; desc: string }) => (
                  <div key={v.name} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-7">
                    <div className="flex items-center gap-3 mb-3">
                      <MapPin size={18} className="text-brand-pink flex-shrink-0" />
                      <span className="text-xs font-bold uppercase tracking-widest text-brand-pink">{v.name}</span>
                    </div>
                    <p className="text-brand-charcoal font-light leading-relaxed text-sm">{v.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Delhi-only: Client highlight + blog link */}
        {(loc as any).delhiClients && (
          <section className="py-16 bg-white">
            <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
              <h2 className="font-serif text-2xl font-bold text-brand-slate mb-4">
                {(loc as any).delhiClients.heading}
              </h2>
              <p className="text-gray-600 font-light leading-relaxed mb-5">
                {(loc as any).delhiClients.highlight}
              </p>
              <Link
                to={(loc as any).delhiClients.blogLink}
                className="inline-flex items-center gap-2 text-brand-pink font-medium text-sm hover:underline underline-offset-4"
              >
                {(loc as any).delhiClients.blogLabel}
              </Link>
            </div>
          </section>
        )}

        {/* Block 5: audience sections (students, kids, adults, corporate) with group size and price.
            Text lives in src/data/cityLanding.ts and is mirrored in scripts/prerender.mjs. */}
        <section className="py-20 bg-brand-offwhite" aria-labelledby="audiences-heading">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="mb-10 max-w-2xl">
              <span className="text-xs font-bold uppercase tracking-widest text-brand-pink">In {loc.city}</span>
              <h2 id="audiences-heading" className="font-serif text-3xl font-bold text-brand-slate mt-2 mb-3">
                {landing.heading}
              </h2>
              <p className="text-gray-600 font-light leading-relaxed">{landing.intro}</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {landing.audiences.map((a) => (
                <div key={a.key} className="flex flex-col bg-white rounded-2xl border border-gray-100 shadow-sm p-7">
                  <div className="text-xs font-bold uppercase tracking-widest text-brand-pink mb-3">{a.label}</div>
                  <h3 className="font-serif text-xl font-bold text-brand-slate mb-3">{a.title}</h3>
                  <p className="text-brand-charcoal font-light leading-relaxed text-sm mb-5">{a.body}</p>
                  <dl className="mt-auto grid grid-cols-1 gap-3 rounded-xl bg-brand-offwhite p-4 text-sm">
                    <div>
                      <dt className="text-xs font-bold uppercase tracking-widest text-gray-400">Group size</dt>
                      <dd className="font-medium text-brand-charcoal">{a.groupSize}</dd>
                    </div>
                    <div>
                      <dt className="text-xs font-bold uppercase tracking-widest text-gray-400">Price</dt>
                      <dd className="font-medium text-brand-charcoal">{a.price}</dd>
                    </div>
                  </dl>
                  {a.note && <p className="mt-3 text-xs text-gray-500">{a.note}</p>}
                  {a.link && (
                    <Link to={a.link.to} className="mt-4 text-sm font-medium text-brand-pink hover:underline underline-offset-4">
                      {a.link.label} →
                    </Link>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Activities */}
        <section className="py-24 bg-brand-offwhite">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="text-center mb-16">
              <h2 className="font-serif text-4xl font-bold text-brand-slate mb-4">
                Activities Available in <span className="text-brand-pink italic">{loc.city}</span>
              </h2>
              <p className="text-brand-slate/70 max-w-2xl mx-auto">All {workshopsData.length} signature workshop activities are available in {loc.city}. Click any activity to learn more.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {workshopsData.map((w, i) => (
                <motion.div key={w.id} initial={{ opacity: 0, scale: 0.97 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true, margin: '-40px' }} transition={{ duration: 0.4, delay: i * 0.04 }}>
                  <Link to={`/workshops/${w.id}`} className="group block bg-white rounded-3xl overflow-hidden shadow-sm hover:shadow-xl transition-all border border-gray-100">
                    <div className="aspect-[4/3] overflow-hidden">
                      <img src={w.image} alt={`${w.title} workshop in ${loc.city}`} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" loading="lazy" decoding="async" />
                    </div>
                    <div className="p-6">
                      <h3 className="font-serif text-xl font-bold text-brand-slate mb-2">{w.title}</h3>
                      <p className="text-sm text-brand-slate/60 mb-3">{w.duration}</p>
                      <span className="text-brand-pink font-medium text-sm group-hover:underline underline-offset-4">View Details →</span>
                    </div>
                  </Link>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Why us */}
        <section className="py-16 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
              <div>
                <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-brand-offwhite border border-gray-200 mb-6">
                  <Sparkles size={16} className="text-brand-pink" />
                  <span className="text-xs font-bold uppercase tracking-widest text-brand-charcoal">Why choose us</span>
                </div>
                <h2 className="font-serif text-3xl md:text-4xl font-bold text-brand-slate mb-6">
                  The Most <span className="text-brand-pink italic">Trusted Art Workshop</span> in {loc.city}
                </h2>
                <p className="text-gray-600 font-light leading-relaxed mb-6">
                  Kraftykinni has conducted workshops for corporate teams, schools, and private groups across {loc.city}. Clients choose us because the experience is effortless — we arrive prepared, facilitate with energy and care, and leave no mess behind.
                </p>
                <p className="text-gray-600 font-light leading-relaxed mb-8">
                  Our facilitator Shramita Govil is a Fevicryl-certified artist with 50+ workshops and 1,500+ participants across Delhi NCR.
                </p>
                <button onClick={bookNow}
                  className="inline-flex items-center gap-2 bg-brand-pink hover:bg-brand-pink-light text-white px-8 py-4 rounded-full text-base font-medium transition-all hover:shadow-lg hover:-translate-y-1">
                  Book in {loc.city} <ArrowRight size={18} />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-4">
                {[
                  { num: '50+', label: 'Workshops in Delhi NCR' },
                  { num: '1500+', label: 'Happy participants' },
                  { num: String(workshopsData.length), label: 'Signature activities' },
                  { num: '₹600', label: 'Starting per person' },
                ].map((s) => (
                  <div key={s.label} className="p-8 bg-brand-offwhite rounded-2xl border border-gray-100 shadow-sm text-center">
                    <p className="font-serif text-3xl font-bold text-brand-slate mb-1">{s.num}</p>
                    <p className="text-xs font-medium text-gray-400 uppercase tracking-widest">{s.label}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* City FAQ section — renders visible content matching FAQPage schema */}
        <section className="py-20 bg-brand-offwhite">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="font-serif text-3xl font-bold text-brand-slate text-center mb-10">
              Frequently Asked <span className="text-brand-pink italic">Questions</span>
            </h2>
            <div className="space-y-4">
              {allFaqs.map((faq, i) => (
                <motion.div
                  key={faq.q}
                  initial={{ opacity: 0, y: 10 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.4, delay: Math.min(i, 6) * 0.07 }}
                  className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6"
                >
                  <h3 className="font-semibold text-brand-slate mb-2 text-base leading-snug">{faq.q}</h3>
                  <p className="text-gray-600 font-light text-sm leading-relaxed">{faq.a}</p>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Related reading */}
        <section className="py-12 bg-white">
          <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
            <h2 className="font-serif text-2xl font-bold text-brand-slate mb-5">
              Related <span className="text-brand-pink italic">reading</span>
            </h2>
            <ul className="space-y-3">
              {relatedReading[key].map((item) => (
                <li key={item.to}>
                  <Link to={item.to} className="text-brand-pink font-medium text-sm hover:underline underline-offset-4">
                    {item.label} →
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Cross-location links */}
        <section className="py-12 bg-brand-offwhite">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
            <p className="text-sm font-medium text-gray-500 mb-6 uppercase tracking-widest">Also available in</p>
            <div className="flex flex-wrap justify-center gap-4">
              {Object.values(locationData).filter((l) => l.city !== loc.city).map((l) => (
                <Link key={l.slug} to={`/${l.slug}`}
                  className="px-6 py-3 bg-white hover:bg-brand-pink/5 text-brand-charcoal hover:text-brand-pink border border-gray-200 rounded-full text-sm font-medium transition-all">
                  Art Workshops in {l.city} →
                </Link>
              ))}
              <Link to="/corporate-art-workshops"
                className="px-6 py-3 bg-white hover:bg-brand-pink/5 text-brand-charcoal hover:text-brand-pink border border-gray-200 rounded-full text-sm font-medium transition-all">
                Corporate Workshops →
              </Link>
            </div>
          </div>
        </section>

        <KeyTakeaways points={(loc as typeof locationData.noida).keyTakeaways} />
        <Testimonials />
        <GoogleReviews location="city_reviews" />

      </main>
      <ContactFooter />
    </>
  );
}
