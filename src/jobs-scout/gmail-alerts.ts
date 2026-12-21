import { googleConfigured, readEmail, searchEmail } from '../integrations/google.js';

/**
 * Job-alert emails from boards that have no public API (LinkedIn, BrighterMonday, Fuzu, MyJobMag, Indeed, Glassdoor…).
 * Subscribe to their alerts with your Gmail and the scout will read them.
 */
export const ALERT_QUERY =
  '(from:(jobalerts-noreply@linkedin.com OR jobs-noreply@linkedin.com OR brightermonday OR fuzu OR myjobmag OR indeed OR glassdoor OR jobwebkenya OR corporatestaffing) OR subject:("job alert" OR "jobs for you" OR "new jobs")) newer_than:2d';

export async function recentAlertEmails(): Promise<{ id: string; from: string; subject: string; body: string }[]> {
  if (!googleConfigured()) return [];
  const list = await searchEmail(ALERT_QUERY, 10);
  return Promise.all(list.map(async m => ({ id: m.id, ...(await readEmail(m.id)) })));
}
