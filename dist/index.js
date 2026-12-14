import { appendFileSync, readFileSync } from 'node:fs';
import { GitHubClient, options, run } from './action.js';
const input = (name) => (process.env[`INPUT_${name.replaceAll(' ', '_').toUpperCase()}`] || '').trim();
function requiredEnv(name) {
    const value = process.env[name];
    if (!value)
        throw new Error(`Missing runner environment variable: ${name}.`);
    return value;
}
try {
    const token = input('token');
    if (!token)
        throw new Error('A GitHub token is required.');
    const result = await run({
        event: JSON.parse(readFileSync(requiredEnv('GITHUB_EVENT_PATH'), 'utf8')),
        eventName: requiredEnv('GITHUB_EVENT_NAME'),
        config: options(input),
        client: new GitHubClient({ token, apiUrl: process.env.GITHUB_API_URL }),
    });
    const outputs = {
        'code-owner-reviewers': JSON.stringify(result.owners),
        'additional-reviewers': JSON.stringify(result.additional),
        'requested-reviewers': JSON.stringify(result.requests),
        status: result.status,
    };
    for (const [name, value] of Object.entries(outputs)) {
        appendFileSync(requiredEnv('GITHUB_OUTPUT'), `${name}=${value}\n`);
    }
    console.log(`Codeowner Plus: ${result.status}; ${result.requests.length} new review request(s).`);
}
catch (error) {
    // Do not print API response bodies, tokens, event contents, or reviewer identities.
    const message = (error instanceof Error ? error.message : 'Unknown action failure')
        .replaceAll('%', '%25')
        .replaceAll('\r', '%0D')
        .replaceAll('\n', '%0A');
    console.error(`::error::${message}`);
    process.exitCode = 1;
}
