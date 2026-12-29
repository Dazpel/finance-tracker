'use client';

import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { redactUrl } from './redactUrl';

// Both scripts report the full page URL. Outside the component so the reference is stable.
const redactEvent = <T extends { url: string }>(event: T): T => ({ ...event, url: redactUrl(event.url) });

// A client component because the layout, a server component, cannot pass functions as props.
export default function VercelInsights() {
  return (
    <>
      <SpeedInsights beforeSend={redactEvent} />
      <Analytics beforeSend={redactEvent} />
    </>
  );
}
