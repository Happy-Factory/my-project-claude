-- Records who created a project; only that user may delete it. Existing projects get no creator
-- and so cannot be deleted through the API until one is set.

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "createdById" UUID;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
