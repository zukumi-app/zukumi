import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.ts';
import { AuditModule } from '../audit/audit.module.ts';
import { BusModule } from '../bus/bus.module.ts';
import { DocumentModule } from '../document/document.module.ts';
import { IdentityModule } from '../identity/identity.module.ts';
import { StorageUsage } from '../media/storage-usage.ts';
import { AdministrativeChange } from './administrative-change.ts';
import { AuditNames } from './audit-names.ts';
import { AuditReader } from './audit-reader.ts';
import { ManagedAccounts, managedAccountsNeeds } from './managed-accounts.ts';
import { OrganizationController } from './organization.controller.ts';
import { OrganizationSettingsStore } from './organization-settings.ts';
import { PersonalDataExport, personalDataExportNeeds } from './personal-data-export.ts';
import { PersonalDataController } from './personal-data.controller.ts';
import { QuotasController } from './quotas.controller.ts';

@Module({
  imports: [AccessModule, AuditModule, BusModule, DocumentModule, IdentityModule],
  controllers: [OrganizationController, PersonalDataController, QuotasController],
  providers: [
    personalDataExportNeeds,
    managedAccountsNeeds,
    AdministrativeChange,
    AuditNames,
    AuditReader,
    ManagedAccounts,
    OrganizationSettingsStore,
    PersonalDataExport,
    StorageUsage,
  ],
})
export class AdministrationModule {}
