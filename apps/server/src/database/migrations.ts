import type { Migration } from 'kysely/migration';
import { accounts } from './migrations/0001_accounts.ts';
import { boards } from './migrations/0002_boards.ts';
import { documents } from './migrations/0003_documents.ts';
import { applicationRole } from './migrations/0004_application_role.ts';
import { boardSettings } from './migrations/0005_board_settings.ts';
import { media } from './migrations/0006_media.ts';
import { administration } from './migrations/0007_administration.ts';
import { removedText } from './migrations/0008_removed_text.ts';
import { sharing } from './migrations/0010_sharing.ts';
import { exportRight } from './migrations/0011_export_right.ts';
import { nameOrder } from './migrations/0012_name_order.ts';
import { workshop } from './migrations/0020_workshop.ts';
import { votes } from './migrations/0021_votes.ts';
import { reactions } from './migrations/0022_reactions.ts';
import { reports } from './migrations/0024_reports.ts';
import { serverChanges } from './migrations/0030_server_changes.ts';
import { rounds } from './migrations/0031_rounds.ts';
import { roundEverywhere } from './migrations/0032_round_everywhere.ts';
import { incognito } from './migrations/0033_incognito.ts';
import { keeperRole } from './migrations/0040_keeper_role.ts';
import { audit } from './migrations/0041_audit.ts';
import { talk } from './migrations/0042_talk.ts';
import { guestRetention } from './migrations/0049_guest_retention.ts';
import { boardLife } from './migrations/0050_board_life.ts';
import { favorites } from './migrations/0051_favorites.ts';
import { versions } from './migrations/0052_versions.ts';
import { boardEvents } from './migrations/0053_board_events.ts';
import { teams } from './migrations/0060_teams.ts';
import { requests } from './migrations/0061_requests.ts';
import { boardText } from './migrations/0062_board_text.ts';
import { organizationRights } from './migrations/0063_organization_rights.ts';
import { eraseBoards } from './migrations/0070_erase_boards.ts';
import { eraseAccounts } from './migrations/0071_erase_accounts.ts';
import { unusedBoards } from './migrations/0072_unused_boards.ts';
import { requestRetention } from './migrations/0073_request_retention.ts';
import { reportDetails } from './migrations/0080_report_details.ts';
import { withheld } from './migrations/0081_withheld.ts';
import { withheldRetention } from './migrations/0082_withheld_retention.ts';
import { unusedPictures } from './migrations/0090_unused_pictures.ts';
import { periods } from './migrations/0091_periods.ts';
import { leftFiles } from './migrations/0092_left_files.ts';
import { ownTemplates } from './migrations/0093_own_templates.ts';
import { boardCreation } from './migrations/0094_board_creation.ts';
import { assigning } from './migrations/0095_assigning.ts';
import { invitationCount } from './migrations/0096_invitation_count.ts';
import { objectInfo } from './migrations/0097_object_info.ts';
import { objectsFromTemplates } from './migrations/0098_objects_from_templates.ts';
import { teamLooks } from './migrations/0099_team_looks.ts';
import { sealedSettings } from './migrations/0100_sealed_settings.ts';
import { leftTraces } from './migrations/0101_left_traces.ts';
import { providerSignIn } from './migrations/0110_provider_sign_in.ts';
import { linkTerms } from './migrations/0111_link_terms.ts';
import { providerGrants } from './migrations/0112_provider_grants.ts';
import { longerLinks } from './migrations/0113_longer_links.ts';
import { groupsDecide } from './migrations/0114_groups_decide.ts';
import { keepWhatIsKnown } from './migrations/0115_keep_what_is_known.ts';
import { recovery } from './migrations/0120_recovery.ts';
import { accountPictures } from './migrations/0130_account_pictures.ts';
import { formerLanguage } from './migrations/0131_former_language.ts';
import { withdrawnNotes } from './migrations/0132_withdrawn_notes.ts';
import { givenRights } from './migrations/0133_given_rights.ts';
import { noteWriters } from './migrations/0134_note_writers.ts';
import { pointerChoice } from './migrations/0135_pointer_choice.ts';
import { keptRequests } from './migrations/0136_kept_requests.ts';
import { roundHistory } from './migrations/0137_round_history.ts';
import { keeperLimits } from './migrations/0138_keeper_limits.ts';
import { unusedLinks } from './migrations/0139_unused_links.ts';
import { earlyOrders } from './migrations/0140_early_orders.ts';
import { endedPeriods } from './migrations/0141_ended_periods.ts';
import { overdueDeletions } from './migrations/0142_overdue_deletions.ts';
import { confirmedAddress } from './migrations/0143_confirmed_address.ts';
import { outgoingMail } from './migrations/0144_outgoing_mail.ts';
import { plugins } from './migrations/0145_plugins.ts';
import { restoredReactions } from './migrations/0146_restored_reactions.ts';
import { assigningFromTheStart } from './migrations/0147_assigning_from_the_start.ts';

export type Migrations = Readonly<Record<string, Migration>>;

/** All migrations by name. They run in alphabetical order, so names start with a number. */
export const migrations: Migrations = {
  '0001_accounts': accounts,
  '0002_boards': boards,
  '0003_documents': documents,
  '0004_application_role': applicationRole,
  '0005_board_settings': boardSettings,
  '0006_media': media,
  '0007_administration': administration,
  '0008_removed_text': removedText,
  '0010_sharing': sharing,
  '0011_export_right': exportRight,
  '0012_name_order': nameOrder,
  '0020_workshop': workshop,
  '0021_votes': votes,
  '0022_reactions': reactions,
  '0024_reports': reports,
  '0030_server_changes': serverChanges,
  '0031_rounds': rounds,
  '0032_round_everywhere': roundEverywhere,
  '0033_incognito': incognito,
  '0040_keeper_role': keeperRole,
  '0041_audit': audit,
  '0042_talk': talk,
  '0049_guest_retention': guestRetention,
  '0050_board_life': boardLife,
  '0051_favorites': favorites,
  '0052_versions': versions,
  '0053_board_events': boardEvents,
  '0060_teams': teams,
  '0061_requests': requests,
  '0062_board_text': boardText,
  '0063_organization_rights': organizationRights,
  '0070_erase_boards': eraseBoards,
  '0071_erase_accounts': eraseAccounts,
  '0072_unused_boards': unusedBoards,
  '0073_request_retention': requestRetention,
  '0080_report_details': reportDetails,
  '0081_withheld': withheld,
  '0082_withheld_retention': withheldRetention,
  '0090_unused_pictures': unusedPictures,
  '0091_periods': periods,
  '0092_left_files': leftFiles,
  '0093_own_templates': ownTemplates,
  '0094_board_creation': boardCreation,
  '0095_assigning': assigning,
  '0096_invitation_count': invitationCount,
  '0097_object_info': objectInfo,
  '0098_objects_from_templates': objectsFromTemplates,
  '0099_team_looks': teamLooks,
  '0100_sealed_settings': sealedSettings,
  '0101_left_traces': leftTraces,
  '0110_provider_sign_in': providerSignIn,
  '0111_link_terms': linkTerms,
  '0112_provider_grants': providerGrants,
  '0113_longer_links': longerLinks,
  '0114_groups_decide': groupsDecide,
  '0115_keep_what_is_known': keepWhatIsKnown,
  '0120_recovery': recovery,
  '0130_account_pictures': accountPictures,
  '0131_former_language': formerLanguage,
  '0132_withdrawn_notes': withdrawnNotes,
  '0133_given_rights': givenRights,
  '0134_note_writers': noteWriters,
  '0135_pointer_choice': pointerChoice,
  '0136_kept_requests': keptRequests,
  '0137_round_history': roundHistory,
  '0138_keeper_limits': keeperLimits,
  '0139_unused_links': unusedLinks,
  '0140_early_orders': earlyOrders,
  '0141_ended_periods': endedPeriods,
  '0142_overdue_deletions': overdueDeletions,
  '0143_confirmed_address': confirmedAddress,
  '0144_outgoing_mail': outgoingMail,
  '0145_plugins': plugins,
  '0146_restored_reactions': restoredReactions,
  '0147_assigning_from_the_start': assigningFromTheStart,
};
