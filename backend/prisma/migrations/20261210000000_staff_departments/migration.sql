ALTER TABLE "StaffProfile" ADD COLUMN "department" TEXT;
ALTER TABLE "StaffProfile" ADD COLUMN "permissions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "User" ADD COLUMN "createdByStaffDepartment" TEXT;
