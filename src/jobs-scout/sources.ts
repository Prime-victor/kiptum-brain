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

async function getText(url: string, timeout = 30_000): Promise<string> {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

/** Tiny RSS reader: each <item> as a map of its child tags (CDATA unwrapped). */
function rssItems(xml: string): Record<string, string>[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, body]) => Object.fromEntries(
    [...body.matchAll(/<([\w:]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)].map(([, tag, v]) =>
      [tag, v.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').trim()]),
  ));
}
const isoDate = (s?: string) => { const t = Date.parse(s ?? ''); return Number.isNaN(t) ? '' : new Date(t).toISOString(); };
const unescapeXml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** We Work Remotely: public RSS per category (robots.txt allows it). Title is "Company: Role". */
const WWR_CATEGORIES = ['remote-full-stack-programming-jobs', 'remote-front-end-programming-jobs', 'remote-back-end-programming-jobs', 'remote-devops-sysadmin-jobs'];
async function weworkremotely(days: number): Promise<Job[]> {
  const out: Job[] = [];
  for (const cat of WWR_CATEGORIES) {
    for (const it of rssItems(await getText(`https://weworkremotely.com/categories/${cat}.rss`))) {
      const posted = isoDate(it.pubDate);
      if (!recent(posted, days)) continue;
      const full = unescapeXml(it.title ?? '');
      const i = full.indexOf(': ');
      const url = unescapeXml(it.guid || it.link || '').split('?')[0];
      out.push({
        id: `wwr:${url.split('/').pop()}`, source: 'We Work Remotely', url, posted,
        company: i > 0 ? full.slice(0, i) : '', title: i > 0 ? full.slice(i + 2) : full,
        location: it.region || 'Remote', salaryText: '',
        tags: [it.category, it.type, ...(it.skills ?? '').split(/,\s*|\sand\s/)].filter(Boolean),
        description: clip(htmlToText(unescapeXml(it.description ?? ''))),
      });
    }
  }
  return out;
}

/**
 * Annex Careers (Annex Technologies' own Kenyan job board; it also gathers Greenhouse,
 * BrighterMonday and others). Its backend is on Render's free tier, so allow for a slow cold start.
 */
async function annexCareers(days: number): Promise<Job[]> {
  const out: Job[] = [];
  for (let page = 1; page <= 5; page++) {
    const data = JSON.parse(await getText(`https://annex-careers.onrender.com/api/jobs?per_page=100&page=${page}&sort_by=posted_date&sort_order=desc`, 90_000));
    const jobs: any[] = data.jobs ?? [];
    for (const j of jobs) {
      const posted = j.posted_date ? isoDate(j.posted_date) : isoDate(j.first_seen_at);
      if (j.kind && j.kind !== 'job') continue;
      if (!recent(posted, days)) continue;
      const salary = j.salary_min ? `${j.salary_currency ?? ''} ${j.salary_min}${j.salary_max ? `-${j.salary_max}` : ''}`.trim() : '';
      out.push({
        id: `annex:${j.id}`, source: 'Annex Careers', title: j.title ?? '', company: j.company ?? '',
        url: j.apply_url || j.url || `https://careers.annex-technologies.com/jobs/${j.id}`,
        location: j.location || (j.remote ? 'Remote' : ''), salaryText: salary, posted,
        salaryMinUsdYear: j.salary_currency === 'USD' && j.salary_min ? Number(j.salary_min) || undefined : undefined,
        tags: [j.tags, j.job_type, j.experience_level, j.source].filter(Boolean).map(String),
        description: clip(htmlToText(j.description ?? '')),
      });
    }
    if (page >= (data.pages ?? 1) || jobs.length === 0) break;
  }
  return out;
}

/** MyJobMag Kenya: its public job feed (latest ~100, all industries; the role filter drops the rest). */
async function myjobmag(days: number): Promise<Job[]> {
  return rssItems(await getText('https://www.myjobmag.co.ke/jobsxml.xml')).flatMap((it): Job[] => {
    const posted = isoDate(it.pubDate);
    if (!recent(posted, days)) return [];
    const url = unescapeXml(it.link ?? '');
    const m = (it.title ?? '').match(/^(.*?)\s+at\s+(.+)$/);
    return [{
      id: `myjobmag:${url.match(/id=(\d+)/)?.[1] ?? url}`, source: 'MyJobMag', url, posted,
      title: it.position || m?.[1]?.trim() || it.title || '', company: it.company || m?.[2]?.trim() || '', location: it.location ? `${it.location}, Kenya` : 'Kenya',
      salaryText: '', tags: [it.industry].filter(Boolean),
      description: clip(htmlToText(it.description ?? '')),
    }];
  });
}

export const SOURCES: Record<string, (days: number) => Promise<Job[]>> = {
  Remotive: remotive, Himalayas: himalayas, Jobicy: jobicy, 'Remote OK': remoteok,
  'We Work Remotely': weworkremotely, 'Annex Careers': annexCareers, MyJobMag: myjobmag,
};

export async function fetchAllBoards(days = 3): Promise<{ jobs: Job[]; errors: string[] }> {
  const errors: string[] = [];
  const results = await Promise.all(Object.entries(SOURCES).map(([name, fn]) =>
    fn(days).catch(e => { errors.push(`${name}: ${e.message}`); return [] as Job[]; })));
  return { jobs: results.flat(), errors };
}
