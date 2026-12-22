import { eveningWrap, morningBrief, paydayReminder, weeklyReview } from '../jobs/jobs.js';
import { scanJobs } from '../jobs-scout/scout.js';
import { sendScanResults } from '../jobs-scout/notify.js';
import { followupNudge } from '../jobs/followup-nudge.js';

const jobs: Record<string, () => Promise<string>> = {
  brief: morningBrief, wrap: eveningWrap, review: weeklyReview, payday: paydayReminder, nudge: () => followupNudge(false),
  jobs: async () => { const r = await scanJobs(); await sendScanResults(r, false); return `fetched ${r.fetched}, scored ${r.scored}, leads ${r.leads.length}${r.errors.length ? '\nerrors: ' + r.errors.join('; ') : ''}`; },
};
const name = process.argv[2] ?? '';
if (!jobs[name]) { console.error(`Usage: tsx src/scripts/run-job.ts <${Object.keys(jobs).join('|')}>`); process.exit(1); }
console.log(await jobs[name]());
process.exit(0);
