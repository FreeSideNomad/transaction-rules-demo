import type { AccountEngineApi } from './account-api';
import type { EngineApi } from './engine-api';

export function createAccountEngineApi(engine: EngineApi): AccountEngineApi {
  return {
    describeType: configuration => engine.call('describe_account_type', { configuration }),
    open: ({ configuration, product_revision }, inputs) => engine.call('open_account', { configuration, product_revision, inputs }),
    terms: ({ configuration, product_revision }, state, date) => engine.call('inspect_account_terms', { configuration, product_revision, state, date }),
    inspect: ({ configuration, product_revision }, state) => engine.call('inspect_account', { configuration, product_revision, state }),
    preview: ({ configuration, product_revision }, state, action) => engine.call('preview_account', { configuration, product_revision, state, action }),
  };
}
