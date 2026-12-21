import type { Job } from './types.js';

const UA = 'kiptum-brain-jobscout/0.1 (personal job search)';
const DAY = 86_400_000;

export const htmlToText = (html: string) =>
  html
    .replace(/<(br|\/p|\/li|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

const clip = (s: string, n = 2500) => (s.length > n ? s.slice(0, n) + '…' : s);

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.json();
}

const recent = (iso: string, days: number) => !iso || Date.now() - Date.parse(iso) < days * DAY;

/** Remotive: software-dev category. Their API asks for ≤4 calls/day and attribution. */
async function remotive(days: number): Promise<Job[]> {
  const data = await getJson('https://remotive.com/api/remote-jobs?category=software-dev&limit=150');
  return (data.jobs ?? []).filter((j: any) => recent(j.publication_date, days)).map((j: any): Job => ({
    id: `remotive:${j.id}`, source: 'Remotive', title: j.title, company: j.company_name, url: j.url,
    location: j.candidate_required_location ?? '', salaryText: j.salary ?? '', posted: j.publication_date,
    tags: j.tags ?? [], description: clip(htmlToText(j.description ?? '')),
  }));
}

/** Himalayas: newest jobs, cursor-paginated. */
async function himalayas(days: number): Promise<Job[]> {
  const out: Job[] = [];
  let cursor = '';
  for (let page = 0; page < 8; page++) {
    const data = await getJson(`https://himalayas.app/jobs/api?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    const jobs = data.jobs ?? [];
    let old = false;
    for (const j of jobs) {
      const posted = j.pubDate ? new Date(typeof j.pubDate === 'number' ? j.pubDate * 1000 : j.pubDate).toISOString() : '';
      if (!recent(posted, days)) { old = true; continue; }
      if (!(j.parentCategories ?? []).some((c: string) => /engineer|develop|software|data|devops|it/i.test(c))) continue;
      const usdYear = j.currency === 'USD' && j.minSalary
        ? (j.salaryPeriod === 'monthly' ? j.minSalary * 12 : j.salaryPeriod === 'hourly' ? j.minSalary * 2000 : j.minSalary) : undefined;
      out.push({
        id: `himalayas:${j.guid ?? j.applicationLink}`, source: 'Himalayas', title: j.title, company: j.companyName,
        url: j.applicationLink ?? j.guid, location: (j.locationRestrictions ?? []).join(', ') || 'Worldwide',
        salaryText: j.minSalary ? `${j.currency ?? ''} ${j.minSalary}-${j.maxSalary ?? ''} / ${j.salaryPeriod ?? 'year'}` : '',
        salaryMinUsdYear: usdYear, posted, tags: [...(j.categories ?? []), ...(j.seniority ?? [])],
        description: clip(htmlToText(j.description ?? j.excerpt ?? '')),
      });
    }
    if (old || !data.nextCursor || !jobs.length) break;
    cursor = data.nextCursor;
  }
  return out;
}

/** Jobicy: engineering jobs. Asks for attribution and links to the original URL. */
async function jobicy(days: number): Promise<Job[]> {
  const data = await getJson('https://jobicy.com/api/v2/remote-jobs?count=100&industry=dev');
  return (data.jobs ?? []).filter((j: any) => recent(j.pubDate, days)).map((j: any): Job => ({
    id: `jobicy:${j.id}`, source: 'Jobicy', title: htmlToText(j.jobTitle ?? ''), company: j.companyName, url: j.url,
    location: j.jobGeo ?? '', posted: j.pubDate ? new Date(j.pubDate).toISOString() : '',
    salaryText: j.annualSalaryMin ? `${j.salaryCurrency ?? ''} ${j.annualSalaryMin}-${j.annualSalaryMax ?? ''} / year` : '',
    salaryMinUsdYear: j.salaryCurrency === 'USD' ? Number(j.annualSalaryMin) || undefined : undefined,
    tags: [...(j.jobIndustry ?? []), j.jobLevel].filter(Boolean),
    description: clip(htmlToText(j.jobDescription ?? j.jobExcerpt ?? '')),
  }));
}

/** Remote OK: first array element is the legal notice. Requires attribution + link back. */
async function remoteok(days: number): Promise<Job[]> {
  const data = await getJson('https://remoteok.com/api');
  return (Array.isArray(data) ? data.slice(1) : []).filter((j: any) => j.id && recent(j.date, days)).map((j: any): Job => ({
    id: `remoteok:${j.id}`, source: 'Remote OK', title: j.position, company: j.company, url: j.url,
    location: j.location || 'Worldwide', posted: j.date,
    salaryText: j.salary_min ? `USD ${j.salary_min}-${j.salary_max} / year` : '',
    salaryMinUsdYear: Number(j.salary_min) || undefined, tags: j.tags ?? [],
    description: clip(htmlToText(j.description ?? '')),
  }));
}

export const SOURCES: Record<string, (days: number) => Promise<Job[]>> = {
  Remotive: remotive, Himalayas: himalayas, Jobicy: jobicy, 'Remote OK': remoteok,
};

export async function fetchAllBoards(days = 3): Promise<{ jobs: Job[]; errors: string[] }> {
  const errors: string[] = [];
  const results = await Promise.all(Object.entries(SOURCES).map(([name, fn]) =>
    fn(days).catch(e => { errors.push(`${name}: ${e.message}`); return [] as Job[]; })));
  return { jobs: results.flat(), errors };
}
