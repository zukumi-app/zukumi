import { fileURLToPath } from 'node:url';
import { createClock } from './clock.ts';
import { ConfigurationError, readSetupConfiguration } from './config.ts';
import { setRolePassword } from './database/application-role.ts';
import { connect } from './database/database.ts';
import { migrations } from './database/migrations.ts';
import { migrate } from './database/migrator.ts';
import {
  createDemoAreas,
  createDemoContent,
  createDemoPortraits,
  createTestPeople,
} from './demo/demo-content.ts';
import { createDemoLinks } from './demo/demo-links.ts';
import { prepareOrganization } from './identity/prepare-organization.ts';
import { refuseDemoPeople } from './identity/refuse-demo-people.ts';
import { createLogger, describeError } from './log.ts';
import { indexMissing } from './search/index-boards.ts';
import { keepWebFiles } from './web-files/keep-web-files.ts';

const logger = createLogger();
// Same relative place in the repository and in the image.
const webRoot = fileURLToPath(new URL('../../web/.output/public/', import.meta.url));

try {
  const {
    databaseUrl,
    rolePasswords,
    hasDemoContent,
    hasDemoLinks,
    hasDemoAreas,
    hasTestPeople,
    auditMonths,
    firstOwnerEmail = null,
    webFilesDirectory,
  } = readSetupConfiguration(process.env);
  // Before any new instance starts, so that both versions find the files of the other one.
  if (webFilesDirectory !== undefined) {
    logger.log('web files kept', await keepWebFiles(webRoot, webFilesDirectory, new Date()));
  }
  const database = connect(databaseUrl);
  try {
    const applied = await migrate(database, migrations);
    logger.log('migration completed', { applied });
    for (const [role, password] of rolePasswords) await setRolePassword(database, role, password);
    if (hasDemoContent) {
      const boards = await createDemoContent(database, createClock());
      await createDemoPortraits(database);
      logger.log('demo content completed', { boards });
    } else {
      await refuseDemoPeople(database);
    }
    if (!(await prepareOrganization(database, firstOwnerEmail))) {
      logger.warn('nobody owns this installation yet', {
        next: 'sign in with the address in FIRST_OWNER_EMAIL, which the sign-in service has to verify',
      });
    }
    if (hasDemoAreas) {
      logger.log('demo areas completed', {
        boards: await createDemoAreas(database, createClock()),
      });
    }
    if (hasTestPeople) await createTestPeople(database, createClock());
    if (hasDemoLinks) await createDemoLinks(database, createClock());
    await database.updateTable('organization').set({ audit_months: auditMonths }).execute();
    logger.log('search index completed', { ...(await indexMissing(database, createClock())) });
  } finally {
    await database.destroy();
  }
} catch (error) {
  const reason =
    error instanceof ConfigurationError
      ? { keys: error.keys, reason: error.reason }
      : describeError(error);
  logger.fatal('migration failed', reason);
  process.exitCode = 1;
}
