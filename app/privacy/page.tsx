import Link from 'next/link';
import { BRAND, pageTitle } from '@/lib/brand';

export const metadata = { title: pageTitle('Privacy') };

const C = {
  bg:      'var(--color-bg)',
  card:    'var(--color-card)',
  border:  'var(--color-border)',
  muted:   'var(--color-muted)',
  body:    'var(--color-body)',
  ink:     'var(--color-ink)',
  accent:  'var(--color-accent)',
};

/*
 * Plain-language privacy page. Every sentence here must stay TRUE of the
 * code and database: if a feature starts storing something new, this page
 * changes in the same PR.
 */
const PROMISES: [string, string][] = [
  ['No accounts', `${BRAND.name} has no sign-up and no login. We never ask for your name, email or phone number.`],
  ['No stored location history', 'Your GPS stays on your phone. We never save where you have been.'],
  ['Anonymous aggregate statistics only', 'We count how many searches go between stations each hour. Counts only: no coordinates, no IP address, nothing that points to you.'],
  ['Data Privacy Act of 2012 (RA 10173)', 'We handle data in line with the Philippine Data Privacy Act, collecting as little as the app needs to work.'],
];

const DETAILS: { title: string; items: React.ReactNode[] }[] = [
  {
    title: 'What we keep',
    items: [
      <><strong>Search counts.</strong> When you plan a route we add 1 to a counter for the starting station, the ending station and the hour. That is all.</>,
      <><strong>Issue reports.</strong> If you use &ldquo;Report an issue&rdquo;, we store the route or stop, the issue type, your optional note and the time. Please don&apos;t include personal details in the note.</>,
    ],
  },
  {
    title: 'Live position (only if you turn it on)',
    items: [
      <>During a trip you can choose <strong>Share position</strong> to help show where trains and the EDSA Carousel are. It is off by default and lasts for that one trip.</>,
      <>Positions go to a temporary cache that <strong>deletes them after 3 minutes</strong>. They are never written to our database and never shown individually.</>,
      <>Each ping carries a random code made for that trip and thrown away when it ends. It is not an account or device ID.</>,
    ],
  },
  {
    title: 'Short-lived technical data',
    items: [
      <>Your IP address is used for a few minutes to stop abuse (rate limiting), then expires. It is never saved with anything else.</>,
      <>When you drop a pin, its rough address is cached for a few days so we don&apos;t look it up twice. The cache has no link to who asked.</>,
    ],
  },
  {
    title: 'Services we use',
    items: [
      <>Supabase (database), Upstash Redis (cache), Vercel (hosting), OpenFreeMap / OpenStreetMap (maps), Open-Meteo (rain advisory for one fixed Metro Manila point). Tapping a Waze or Grab link opens that app with your destination.</>,
      <>No ads, no ad trackers, no third-party analytics. We never sell data.</>,
    ],
  },
  {
    title: 'Your rights',
    items: [
      <>Under RA 10173 you can ask what we hold, and ask us to correct or delete it. Because there are no accounts and nothing is linked to a person, there is normally nothing to find. You can still reach us at <a href="mailto:theasuansing29@gmail.com" style={{ color: C.accent }}>theasuansing29@gmail.com</a>.</>,
    ],
  },
];

export default function PrivacyPage() {
  return (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: 'Inter,-apple-system,sans-serif' }}>
      <div style={{ maxWidth: 640, margin: '0 auto', padding: '40px 16px 80px' }}>
        <Link href="/planner" style={{ textDecoration: 'none', fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em', color: C.accent }}>
          {BRAND.name}<span style={{ color: C.ink }}>.</span>
        </Link>

        <h1 style={{ margin: '28px 0 6px', fontSize: 'var(--text-2xl)', fontWeight: 800, color: C.ink, letterSpacing: '-0.02em' }}>Privacy</h1>
        <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Updated November 2026 · In plain language</p>

        <div style={{ margin: '24px 0 32px', background: C.card, border: `1px solid ${C.border}`, borderRadius: 'var(--radius-lg)', padding: '6px 18px' }}>
          {PROMISES.map(([title, body], i) => (
            <div key={title} style={{ padding: '14px 0', borderTop: i === 0 ? 'none' : `1px solid ${C.border}` }}>
              <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: C.ink }}>{title}</p>
              <p style={{ margin: '4px 0 0', fontSize: 14, color: C.body, lineHeight: 1.6 }}>{body}</p>
            </div>
          ))}
        </div>

        {DETAILS.map(({ title, items }) => (
          <section key={title} style={{ marginBottom: 26 }}>
            <h2 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 700, color: C.ink }}>{title}</h2>
            <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14, color: C.body, lineHeight: 1.6 }}>
              {items.map((item, i) => <li key={i}>{item}</li>)}
            </ul>
          </section>
        ))}

        <Link href="/planner" style={{
          display: 'inline-block', marginTop: 8, padding: '12px 22px', borderRadius: 'var(--radius-pill)',
          background: C.accent, color: '#FFFFFF', fontSize: 14, fontWeight: 700, textDecoration: 'none',
        }}>
          Back to {BRAND.name}
        </Link>
      </div>
    </div>
  );
}
