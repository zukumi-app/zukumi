import { expect } from '@playwright/test';
import { test } from '../fixtures.ts';
import { needsStack } from '../stack.ts';

if (needsStack) {
  for (const path of ['/health/live', '/health/ready', '/%68ealth/ready', '/HEALTH/ready']) {
    test(`with ${path} from outside should reveal nothing`, async ({ request }) => {
      const response = await request.get(path);

      expect(response.status()).toBe(404);
    });
  }
}
