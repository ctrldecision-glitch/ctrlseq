import { recoverPaidNotifications } from '../functions/api/payments/[[path]]';
import type { Env } from '../functions/api/payments/[[path]]';

export default {
  async scheduled(_event: unknown, env: Pick<Env, 'DB'>) {
    const result = await recoverPaidNotifications(env);
    // Counts only. Customer data and credentials stay out of logs.
    console.log(JSON.stringify({ notificationRecovery: result }));
  },
};
