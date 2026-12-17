import { createRestAccountApi } from './account-rest-api';
import { workerFetch } from './worker-fetch';

export { createRestAccountApi };

const base = new URL(import.meta.env.BASE_URL, window.location.origin);
export const browserAccountApi = createRestAccountApi(base, workerFetch);
