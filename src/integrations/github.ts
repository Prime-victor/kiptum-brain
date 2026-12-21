import { Octokit } from '@octokit/rest';
import { config } from '../config.js';

export const githubConfigured = () => Boolean(config.githubToken);

let kit: Octokit | undefined;
const gh = () => {
  if (!githubConfigured()) throw new Error('GitHub is not connected yet. Add GITHUB_TOKEN to .env.');
  return (kit ??= new Octokit({ auth: config.githubToken, userAgent: 'kiptum-brain' }));
};

let login: string | undefined;
export async function me() {
  return (login ??= (await gh().users.getAuthenticated()).data.login);
}

/** Things on GitHub that need the user: review requests, assigned issues/PRs, unread notifications. */
export async function githubInbox() {
  const user = await me();
  const q = async (query: string) =>
    (await gh().search.issuesAndPullRequests({ q: query, per_page: 15, sort: 'updated' })).data.items.map(i => ({
      title: i.title, url: i.html_url, repo: i.repository_url.split('/').slice(-2).join('/'), updated: i.updated_at,
    }));
  const [reviewRequests, assigned, myOpenPRs, notifications] = await Promise.all([
    q(`is:open is:pr review-requested:${user} archived:false`),
    q(`is:open assignee:${user} archived:false`),
    q(`is:open is:pr author:${user} archived:false`),
    gh().activity.listNotificationsForAuthenticatedUser({ per_page: 20 }).then(r => r.data.map(n => ({
      title: n.subject.title, type: n.subject.type, repo: n.repository.full_name, reason: n.reason, updated: n.updated_at,
    }))).catch(() => []),
  ]);
  return { user, reviewRequests, assigned, myOpenPRs, notifications };
}

/** What the user did on GitHub since a given ISO date (commits pushed, PRs, issues). */
export async function githubActivity(sinceISO: string) {
  const user = await me();
  const events = await gh().activity.listEventsForAuthenticatedUser({ username: user, per_page: 100 });
  return events.data
    .filter(e => e.created_at && e.created_at >= sinceISO)
    .map(e => {
      const p: any = e.payload;
      let what: string = e.type ?? '';
      if (e.type === 'PushEvent') what = `pushed ${p.size ?? p.commits?.length ?? ''} commit(s): ${(p.commits ?? []).map((c: any) => c.message.split('\n')[0]).slice(0, 3).join('; ')}`;
      else if (e.type === 'PullRequestEvent') what = `${p.action} PR: ${p.pull_request?.title}`;
      else if (e.type === 'IssuesEvent') what = `${p.action} issue: ${p.issue?.title}`;
      else if (e.type === 'CreateEvent') what = `created ${p.ref_type} ${p.ref ?? ''}`;
      return { repo: e.repo.name, what, at: e.created_at };
    });
}
