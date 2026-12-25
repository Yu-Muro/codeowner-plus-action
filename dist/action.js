import { integer, plan, usernames } from './planner.js';
export class GitHubApiError extends Error {
    status;
    constructor(method, status) {
        super(`GitHub API ${method} failed with HTTP ${status}. Check token permissions and reviewer access.`);
        this.name = 'GitHubApiError';
        this.status = status;
    }
}
export class GitHubClient {
    base;
    token;
    fetch;
    constructor({ token, apiUrl = 'https://api.github.com', fetchImpl = fetch, }) {
        const url = new URL(apiUrl);
        if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
            throw new Error('The GitHub API URL must be an HTTPS URL without credentials, query, or fragment.');
        }
        this.base = apiUrl.replace(/\/$/, '');
        this.token = token;
        this.fetch = fetchImpl;
    }
    async request(method, path, body) {
        const response = await this.fetch(`${this.base}${path}`, {
            method,
            headers: {
                Authorization: `Bearer ${this.token}`,
                Accept: 'application/vnd.github+json',
                'X-GitHub-Api-Version': '2022-11-28',
                'Content-Type': 'application/json',
                'User-Agent': 'codeowner-plus-action',
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(30000),
            redirect: 'error',
        });
        if (!response.ok) {
            throw new GitHubApiError(method, response.status);
        }
        return (response.status === 204 ? null : await response.json());
    }
    async list(path) {
        const result = [];
        for (let page = 1;; page++) {
            const rows = await this.request('GET', `${path}?per_page=100&page=${page}`);
            result.push(...rows);
            if (rows.length < 100)
                return result;
        }
    }
}
export function options(input) {
    const mode = input('mode') || 'native';
    if (mode !== 'native' && mode !== 'direct')
        throw new Error('mode must be native or direct.');
    const dryRun = input('dry-run') || 'false';
    if (!['true', 'false'].includes(dryRun))
        throw new Error('dry-run must be true or false.');
    const owners = usernames(input('code-owner-reviewers'));
    const team = input('code-owner-team');
    if (team && !/^[a-z0-9-]+\/[a-z0-9_-]+$/i.test(team))
        throw new Error('code-owner-team must use org/team format.');
    if (!owners.length && !team)
        throw new Error('Provide code-owner-reviewers or code-owner-team.');
    const candidates = usernames(input('reviewers'));
    const additionalCount = integer(input('additional-reviewer-count') || '2', 'additional-reviewer-count', 0, 15);
    if (additionalCount && !candidates.length)
        throw new Error('Provide additional reviewer candidates.');
    const ownerCount = integer(input('code-owner-count') || '1', 'code-owner-count', 1, 15);
    if (ownerCount + additionalCount > 15)
        throw new Error('The total reviewer target must not exceed 15.');
    return {
        owners,
        team,
        candidates,
        mode,
        dryRun: dryRun === 'true',
        ownerCount,
        additionalCount,
        waitSeconds: integer(input('wait-seconds') || '60', 'wait-seconds', 0, 300),
    };
}
export async function run({ event, eventName, config, client, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), random = Math.random, }) {
    if (!['pull_request', 'pull_request_target'].includes(eventName)) {
        throw new Error('Use a pull_request or pull_request_target workflow.');
    }
    const prEvent = event.pull_request;
    if (!prEvent || !event.repository)
        throw new Error('A pull request event payload is required.');
    const owner = event.repository.owner.login;
    const repo = event.repository.name;
    const number = prEvent.number ?? event.number;
    if (number === undefined || !Number.isSafeInteger(number) || number < 1)
        throw new Error('Invalid pull request number.');
    const repositoryPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    const base = `${repositoryPath}/pulls/${number}`;
    let current = await client.request('GET', base);
    const skipped = () => current.draft || current.state !== 'open';
    const empty = { owners: [], additional: [], requests: [] };
    if (skipped())
        return { ...empty, status: 'skipped' };
    let owners = config.owners;
    if (config.team) {
        const [org, team] = config.team.split('/');
        if (org.toLowerCase() !== owner.toLowerCase())
            throw new Error('The code-owner team must belong to the repository organization.');
        const members = await client.list(`/orgs/${encodeURIComponent(org)}/teams/${encodeURIComponent(team)}/members`);
        owners = [...new Set([...owners, ...members.map((member) => member.login.toLowerCase())])];
    }
    const collaboratorCache = new Map();
    const isTrusted = async (review) => {
        const user = review.user;
        if (!user ||
            user.type === 'Bot' ||
            user.login.toLowerCase() === current.user.login.toLowerCase() ||
            !['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED'].includes(review.state))
            return false;
        if (['OWNER', 'MEMBER', 'COLLABORATOR'].includes(review.author_association))
            return true;
        const login = user.login.toLowerCase();
        if (collaboratorCache.has(login))
            return collaboratorCache.get(login) === true;
        try {
            await client.request('GET', `${repositoryPath}/collaborators/${encodeURIComponent(login)}`);
            collaboratorCache.set(login, true);
            return true;
        }
        catch (error) {
            if (!(error instanceof GitHubApiError) || error.status !== 404)
                throw error;
            collaboratorCache.set(login, false);
            return false;
        }
    };
    for (let elapsed = 0;; elapsed += 5) {
        if (elapsed > 0)
            current = await client.request('GET', base);
        if (skipped())
            return { ...empty, status: 'skipped' };
        const reviews = await client.list(`${base}/reviews`);
        const trustedReviews = [];
        for (const review of reviews) {
            if (await isTrusted(review))
                trustedReviews.push(review);
        }
        const reviewersFor = (states) => trustedReviews.flatMap((review) => {
            const user = review.user;
            return user && user.type !== 'Bot' && states.includes(review.state) ? [user.login] : [];
        });
        const reviewed = reviewersFor(['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED']);
        const ownerReviewed = reviewersFor(['APPROVED', 'CHANGES_REQUESTED']);
        const result = plan({
            ...config,
            owners,
            author: current.user.login,
            requested: current.requested_reviewers
                .filter((user) => user.type !== 'Bot')
                .map((user) => user.login),
            reviewed,
            ownerReviewed,
            fallback: elapsed >= config.waitSeconds,
            random,
        });
        if (result.waiting) {
            if (elapsed >= config.waitSeconds) {
                throw new Error('Timed out waiting for an eligible code-owner reviewer. Check the owner pool. If only a team review request exists, enable team auto assignment to select individual reviewers or use mode=direct. No review requests were changed.');
            }
            await sleep(Math.min(5, config.waitSeconds - elapsed) * 1000);
            continue;
        }
        if (!result.requests.length)
            return { ...result, status: 'unchanged' };
        if (config.dryRun)
            return { ...result, status: 'planned' };
        await client.request('POST', `${base}/requested_reviewers`, { reviewers: result.requests });
        return { ...result, status: 'requested' };
    }
}
