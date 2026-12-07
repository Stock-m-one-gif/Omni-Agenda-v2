export const STAGING_WORKER: string;
export const STAGING_ORIGIN: string;
export function stagingWorkerConfig(env: NodeJS.ProcessEnv): {
  name: string;
  workers_dev: boolean;
  preview_urls: boolean;
  routes: string[];
  vars: Record<string, string>;
};
