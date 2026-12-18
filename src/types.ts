export interface User {
  login: string;
  type?: string;
}
export interface PullRequest {
  number?: number;
  state: string;
  draft: boolean;
  user: User;
  requested_reviewers: User[];
}
export interface Event {
  number?: number;
  pull_request?: PullRequest;
  repository?: { owner: { login: string }; name: string };
}
export interface Review {
  user: User | null;
  state: string;
  author_association: string;
}
export interface Config {
  owners: string[];
  team?: string;
  candidates: string[];
  mode: 'native' | 'direct';
  dryRun: boolean;
  ownerCount: number;
  additionalCount: number;
  waitSeconds: number;
}
export interface Plan {
  waiting: false;
  owners: string[];
  additional: string[];
  requests: string[];
}
export interface Result {
  owners: string[];
  additional: string[];
  requests: string[];
  status: 'requested' | 'planned' | 'unchanged' | 'skipped';
}
export interface Client {
  request<T>(method: string, path: string, body?: unknown): Promise<T>;
  list<T>(path: string): Promise<T[]>;
}
