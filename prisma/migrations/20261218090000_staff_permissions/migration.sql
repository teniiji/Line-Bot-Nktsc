-- Which dashboard tabs a member of staff may see or edit (lib/permissions.ts).
ALTER TABLE "StaffUser" ADD COLUMN "permissions" JSONB;
