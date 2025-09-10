/*
  Warnings:

  - You are about to drop the column `roleId` on the `users` table. All the data in the column will be lost.

*/
-- DropForeignKey
ALTER TABLE `users` DROP FOREIGN KEY `users_roleId_fkey`;

-- DropIndex
DROP INDEX `users_roleId_idx` ON `users`;

-- AlterTable
ALTER TABLE `users` DROP COLUMN `roleId`,
    ADD COLUMN `photo` TEXT NULL,
    ADD COLUMN `role` VARCHAR(50) NOT NULL DEFAULT 'user';

-- CreateIndex
CREATE INDEX `users_role_idx` ON `users`(`role`);
