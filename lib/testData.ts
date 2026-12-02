// Which member numbers the ล้างข้อมูลทดสอบ tool may touch.
//
// The tool deletes every trace of a member — roster row, LINE link,
// transactions, service requests — and nothing can bring them back. It is
// meant for the accounts staff test the bot with (TEST9999), so the server
// refuses anything else: one mistyped real member number must never be
// enough to wipe a member's records.
export const TEST_MEMBER_PREFIX = "TEST";

export function isTestMemberNumber(memberNumber: string): boolean {
  return /^TEST[0-9A-Z_-]*$/i.test(memberNumber.trim());
}
